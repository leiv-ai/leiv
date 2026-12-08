#!/usr/bin/env bash
# Lager den første commiten i det offentlige repoet (github.com/leiv-ai/leiv) fra én bestemt commit her.
# Treet hentes med «git archive» fra commiten, aldri fra arbeidsmappen, og bare det som står på
# positivlisten, tas med. Så kontrolleres alt i en ren klon. Skriptet pusher aldri.
#
# Bruk: scripts/offentlig/lag-forste-commit.sh [--prov] [--uten-npm] <sha> [utmappe]
#
#   <sha>        Commiten treet hentes fra.
#   utmappe      Hvor det nye repoet lages. Standard: leiv-offentlig ved siden av dette repoet.
#                Skriptet bruker også <utmappe>-kontroll (rapporter) og <utmappe>-prove (den rene klonen).
#                Alle tre må være tomme eller ikke finnes. Skriptet sletter <utmappe>-prove når alt er grønt.
#   --prov       Prøvekjøring: stopper ikke ved første feil, men viser alle til slutt. Commiten signeres ikke.
#   --uten-npm   Hopp over npm ci, sjekk, test, bygg, audit og språkvask (bare for å prøve skriptet selv).
#
# Miljø:
#   LEIV_NAVN, LEIV_EPOST    Forfatteren av commiten: en vedlikeholderkonto med noreply-adresse (påkrevd uten --prov).
#   LEIV_MEDFORFATTERE       Valgfritt. Medforfattere, én per linje: «Navn <id+brukernavn@users.noreply.github.com>».
#                          Hver blir en linje «Co-authored-by:» i commit-meldingen. Bare noreply-adresser godtas.
#   LEIV_COMMITTER_NAVN, LEIV_COMMITTER_EPOST
#                          Valgfritt. Den som committer, når det er en annen enn forfatteren (for eksempel kontoen
#                          som signerer). Standard: forfatteren.
#   LEIV_PRIVAT_REPO         Det private repoet vakten skal lete etter. Standard: origin i dette repoet.
#   LEIV_GITLEAKS_OPPSETT    Valgfritt oppsett for gitleaks (for eksempel unntak for kjente testnøkler).
#   LEIV_GITLEAKS_FIKSTURER  Valgfri fil med ett kontrollert testtreff per linje: «Git-objekthash sti:regel:linje».
#                          Finn hashen med «git hash-object --no-filters <fil>». Unntaket krever uendret testfil.
#
# Krever bash 4.4 eller nyere. På Mac følger bash 3.2 med. Installer en nyere med «brew install bash».
set -euo pipefail

if [ "${BASH_VERSINFO[0]}" -lt 4 ] || { [ "${BASH_VERSINFO[0]}" -eq 4 ] && [ "${BASH_VERSINFO[1]}" -lt 4 ]; }; then
  echo "Skriptet krever bash 4.4 eller nyere, men dette er bash $BASH_VERSION." >&2
  echo "På Mac følger bash 3.2 med. Installer en nyere med «brew install bash», og kjør skriptet med den:" >&2
  echo "  \"\$(brew --prefix)/bin/bash\" $0 …" >&2
  exit 2
fi

HER=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
KILDE=$(git -C "$HER" rev-parse --show-toplevel)

PROV=0
UTEN_NPM=0
ARGS=()
for a in "$@"; do
  case "$a" in
    --prov) PROV=1 ;;
    --uten-npm) UTEN_NPM=1 ;;
    -h|--hjelp) awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "${BASH_SOURCE[0]}"; exit 0 ;;
    -*) echo "Ukjent valg: $a" >&2; exit 2 ;;
    *) ARGS+=("$a") ;;
  esac
done
[ "${#ARGS[@]}" -ge 1 ] || { echo "Bruk: $0 [--prov] [--uten-npm] <sha> [utmappe]" >&2; exit 2; }
SHA=$(git -C "$KILDE" rev-parse --verify "${ARGS[0]}^{commit}")
UT=${ARGS[1]:-$(dirname "$KILDE")/leiv-offentlig}
UT=$(mkdir -p "$(dirname "$UT")" && cd "$(dirname "$UT")" && pwd)/$(basename "$UT")
KONTROLL="$UT-kontroll"   # rapporter som skal leses for hånd, utenfor det nye repoet
PROVE="$UT-prove"         # den rene klonen der bygg og tester kjøres
FIKSTURER=${LEIV_GITLEAKS_FIKSTURER:-}
if [ -n "$FIKSTURER" ] && [[ "$FIKSTURER" != /* ]]; then FIKSTURER="$PWD/$FIKSTURER"; fi

# Positivliste: bare dette i roten tas med.
# BRUKERVILKAR.md, SYSTEM_PROMPT.md, LICENSE og THIRD_PARTY_NOTICES.md pakkes også i appen (electron-builder.yml).
MED=(.editorconfig .gitattributes .github .gitignore AGENTS.md BRUKERVILKAR.md CITATION.cff CLAUDE.md CODE_OF_CONDUCT.md
     CONTRIBUTING.md LICENSE README.md README.en.md SECURITY.md SYSTEM_PROMPT.md THIRD_PARTY_NOTICES.md
     app build docs electron-builder.yml ferdigheter kjoretid kurs package-lock.json package.json
     scripts sprakvask.json src test tsconfig.json ui vendor)
# Kataloger som kan finnes i kilden, men aldri tas med: internt materiale (overlevering) og reklamefilmen med musikk
# fra andre (film, med film/lyd/kilde).
INTERNT=(overlevering film)
# Skal ikke finnes i commiten.
UTENFOR=(ui/src/stiler/_gammel-referanse.css .claude CLAUDE.local.md .env .npmrc)

FEIL=()
LAGET=0   # 1 når utmappene er laget
slett_for_neste() {
  if [ "$LAGET" = 1 ]; then
    echo "Slett mappene før du kjører skriptet på nytt:"
    echo "  rm -rf \"$UT\" \"$KONTROLL\" \"$PROVE\""
  fi
}
stopp() {
  echo
  echo "Stoppet: $1"
  echo "Ingenting er pushet. Rett feilen i kilderepoet, lag en ny commit og kjør skriptet på nytt."
  slett_for_neste
  exit 1
}
feil() {
  echo "  FEIL: $1"
  FEIL+=("$1")
  [ "$PROV" = 1 ] || stopp "$1"
}
steg() {
  local navn=$1
  shift
  echo
  echo "==> $navn"
  if "$@"; then echo "  OK: $navn"; else feil "$navn"; fi
}

lag_fiksturfilter() {
  local sum treff ekstra sti faktisk
  while read -r sum treff ekstra || [ -n "$sum$treff$ekstra" ]; do
    if [ -z "$sum$treff$ekstra" ]; then continue; fi
    if [ -n "$ekstra" ] || ! [[ "$sum" =~ ^([0-9a-f]{40}|[0-9a-f]{64})$ && "$treff" =~ ^(test/[A-Za-z0-9_./-]+):[A-Za-z0-9_-]+:[1-9][0-9]*$ ]]; then
      echo "Ugyldig linje i listen over testfiksturer. Bruk «Git-objekthash sti:regel:linje»." >&2
      return 1
    fi
    sti=${BASH_REMATCH[1]}
    if [[ "/$sti/" =~ /\.{1,2}/ ]] || ! git ls-files --error-unmatch -- "$sti" >/dev/null 2>&1; then
      echo "Fiksturfilen finnes ikke blant de sporede testfilene: $sti" >&2
      return 1
    fi
    if ! faktisk=$(git hash-object --no-filters -- "$sti") || [ "$faktisk" != "$sum" ]; then
      echo "Fiksturfilen er endret. Kontroller treffet på nytt: $sti" >&2
      return 1
    fi
    printf '%s\n' "$treff"
  done < "$1"
}

echo "Første commit for leiv-ai/leiv fra $SHA"
echo "Nytt repo: $UT"
[ "$PROV" = 1 ] && echo "Prøvekjøring: alle feil vises til slutt, og commiten signeres ikke."

# 1. Roten inneholder bare kjente oppføringer, og ingenting fra UTENFOR er med.
echo
echo "==> Roten og positivlisten"
mapfile -t ROT < <(git -C "$KILDE" ls-tree --name-only "$SHA")
# Katalogene i INTERNT kan ligge i kilden. Bare MED blir arkivert.
mapfile -t UKJENT < <(comm -23 <(printf '%s\n' "${ROT[@]}" | sort) <(printf '%s\n' "${MED[@]}" "${INTERNT[@]}" | sort))
for f in "${INTERNT[@]}"; do
  if git -C "$KILDE" cat-file -e "$SHA:$f" 2>/dev/null && [ "$(git -C "$KILDE" cat-file -t "$SHA:$f")" != tree ]; then
    feil "$f i kilden må være en katalog"
  fi
done
if [ "${#UKJENT[@]}" -gt 0 ]; then
  feil "Ukjent i roten (bestem om det skal med, og legg det i så fall inn i MED): ${UKJENT[*]}"
fi
for f in "${UTENFOR[@]}"; do
  if git -C "$KILDE" cat-file -e "$SHA:$f" 2>/dev/null; then feil "Skal ikke med, men finnes i commiten: $f"; fi
done
mapfile -t TA_MED < <(comm -12 <(printf '%s\n' "${ROT[@]}" | sort) <(printf '%s\n' "${MED[@]}" | sort))

# 2. Treet fra commiten, uten det som ikke skal med.
if [ -e "$UT" ] && [ -n "$(ls -A "$UT")" ]; then stopp "$UT finnes og er ikke tom. Velg en annen mappe eller slett den selv."; fi
for m in "$KONTROLL" "$PROVE"; do
  if [ -e "$m" ] && [ -n "$(ls -A "$m")" ]; then stopp "$m finnes og er ikke tom."; fi
done
mkdir -p "$UT" "$KONTROLL" "$PROVE"
LAGET=1
UNNTA=()
for f in "${UTENFOR[@]}"; do UNNTA+=(":(exclude)$f"); done
git -C "$KILDE" archive --format=tar "$SHA" -- "${TA_MED[@]}" "${UNNTA[@]}" | tar -x -C "$UT"
for f in "${INTERNT[@]}"; do [ ! -e "$UT/$f" ] || stopp "Internt materiale i eksporten: $f"; done
echo "  Hentet $(find "$UT" -type f | wc -l) filer fra $SHA."

# 3. Filene: symlenker, store filer og filnavn som tyder på nøkler eller interne rapporter.
cd "$UT"
echo
echo "==> Filnavn, symlenker og store filer"
if find . -type l | grep .; then feil "Symlenker i treet"; fi
if find . -type f -size +8M | grep .; then feil "Filer over 8 MB"; fi
# Unntak: de to selvlagde testsertifikatene for STARTTLS mot 127.0.0.1 (se test/fikstur/epost-tjener/README.md).
if find . -type f \( -iname '*RAPPORT*.md' -o -iname 'RETTING-*' -o -iname 'GJENTEST-*' -o -iname '*TRUSSEL*' \
    -o -name '*.pem' -o -name '*.key' -o -name '*.p12' -o -name '*.pfx' -o -name '.env*' -o -name '.npmrc' \) \
    ! -path './test/fikstur/epost-tjener/lokal-tls.pem' ! -path './test/fikstur/epost-tjener/annen-tls.pem' | grep .; then
  feil "Filnavn som tyder på nøkler eller interne rapporter"
fi
# Lyd og film: bare musikken til kursfilmene, som er laget for Leiv (ui/src/snutt/lyd, se docs/utvikling.md). Musikk
# med lisens fra andre, som Pixabay-musikken i reklamefilmen, skal ikke med i det offentlige repoet.
if find . -type f \( -iname '*.mp3' -o -iname '*.wav' -o -iname '*.m4a' -o -iname '*.aac' -o -iname '*.flac' -o -iname '*.ogg' \
    -o -iname '*.oga' -o -iname '*.opus' -o -iname '*.aif' -o -iname '*.aiff' -o -iname '*.mp4' -o -iname '*.m4v' -o -iname '*.mov' \
    -o -iname '*.mkv' -o -iname '*.avi' -o -iname '*.webm' \) ! -path './ui/src/snutt/lyd/*.webm' | grep .; then
  feil "Lyd- eller filmfiler utenfor ui/src/snutt/lyd"
fi
if grep -rIil --exclude-dir=.git pixabay . | grep -vx './scripts/offentlig/lag-forste-commit.sh'; then
  feil "Filer som nevner Pixabay (musikken i reklamefilmen skal ikke med)"
fi

# 4. Én commit, uten øktlenker og interne grennavn.
echo
echo "==> Commiten"
git init -q -b main
git add -A
# git add følger .gitignore i treet. En fil som er sporet i kilderepoet, men ignorert her, ville falt bort uten varsel.
IGNORERT=$(git ls-files --others --ignored --exclude-standard)
if [ -n "$IGNORERT" ]; then
  printf '%s\n' "$IGNORERT" | head -20
  feil "Filer fra commiten ble ikke lagt til, fordi .gitignore utelater dem. Fjern dem fra kilderepoet eller rett .gitignore"
fi
if [ "$PROV" = 1 ]; then
  NAVN=${LEIV_NAVN:-Prøvekjøring}
  EPOST=${LEIV_EPOST:-prove@example.invalid}
  SIGNER=(--no-gpg-sign)
else
  NAVN=${LEIV_NAVN:?Sett LEIV_NAVN til navnet på vedlikeholderkontoen}
  EPOST=${LEIV_EPOST:?Sett LEIV_EPOST til noreply-adressen til vedlikeholderkontoen}
  case "$EPOST" in
    *@users.noreply.github.com) ;;
    *) stopp "LEIV_EPOST må være en noreply-adresse fra GitHub (…@users.noreply.github.com), ikke $EPOST." ;;
  esac
  SIGNER=(-S)
fi
VERSJON=$(node -p "require('./package.json').version ?? ''" 2>/dev/null) || stopp "Kunne ikke lese versjonen i package.json"
if ! [[ "$VERSJON" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$ ]]; then
  stopp "Versjonen i package.json er ugyldig"
fi
MELDING="Leiv $VERSJON"
MEDFORFATTERE=()
while IFS= read -r linje; do
  [ -z "${linje//[[:space:]]/}" ] && continue
  if ! [[ "$linje" =~ ^[^\<\>@]+\ \<[0-9]+\+[A-Za-z0-9-]+@users\.noreply\.github\.com\>$ ]]; then
    stopp "LEIV_MEDFORFATTERE: «$linje» må ha formen «Navn <id+brukernavn@users.noreply.github.com>»."
  fi
  MEDFORFATTERE+=("Co-authored-by: $linje")
done <<< "${LEIV_MEDFORFATTERE:-}"
if [ "${#MEDFORFATTERE[@]}" -gt 0 ]; then
  MELDING+=$'\n\n'"$(printf '%s\n' "${MEDFORFATTERE[@]}")"
fi
COMMITTER_NAVN=${LEIV_COMMITTER_NAVN:-$NAVN}
COMMITTER_EPOST=${LEIV_COMMITTER_EPOST:-$EPOST}
GIT_AUTHOR_NAME="$NAVN" GIT_AUTHOR_EMAIL="$EPOST" GIT_COMMITTER_NAME="$COMMITTER_NAVN" GIT_COMMITTER_EMAIL="$COMMITTER_EPOST" \
  git -c core.hooksPath=/dev/null -c commit.template= commit -q "${SIGNER[@]}" -m "$MELDING"
if [ "$(git rev-list --count HEAD)" != 1 ] || [ -n "$(git tag)" ] || [ "$(git branch --format='%(refname:short)')" != main ]; then
  feil "Repoet skal ha nøyaktig én commit, bare grenen main og ingen tagger"
fi
if git log -1 --format=%B | grep -Ei 'claude-session|claude\.ai/code|session_0'; then
  feil "Commit-meldingen har øktlenker"
fi
# Bare medforfatterne fra LEIV_MEDFORFATTERE er lov som trailere.
if [ "$(git log -1 --format=%B | grep -i '^co-authored-by:' || true)" != "$(printf '%s\n' ${MEDFORFATTERE[@]+"${MEDFORFATTERE[@]}"} | sed '/^$/d')" ] \
  || git log -1 --format='%(trailers:only,unfold)' | grep -viE '^(co-authored-by: |$)' >/dev/null; then
  feil "Commit-meldingen har andre trailere enn medforfatterne"
fi
echo "  $(git log -1 --format='%h %s (forfatter %an <%ae>, committer %cn <%ce>)')"

# 5. Kontrollene i en ren klon.
git clone -q "$UT" "$PROVE/leiv"
cd "$PROVE/leiv"
export LEIV_HJEM="$PROVE/hjem"   # testene og språkvasken skal ikke røre brukerens ~/.leiv

# Vakten fra klonen, så det er vakten som blir offentlig, som kontrollerer. Det private repoet oppgis for seg, fordi
# klonen ikke vet hva kilderepoet heter. En adresse vakten ikke forstår, gir en merknad i rapporten.
PRIVAT=()
if [ -n "${LEIV_PRIVAT_REPO:-}" ]; then PRIVAT=(--privat-repo "$LEIV_PRIVAT_REPO")
elif ORIGIN=$(git -C "$KILDE" remote get-url origin 2>/dev/null); then PRIVAT=(--privat-repo "$ORIGIN"); fi
if [ -f scripts/offentlig/interne-spor.mjs ]; then
  steg "Interne spor (rapport: $KONTROLL/interne-spor.txt)" \
    bash -c 'LEIV_PRIVAT_REPO= node scripts/offentlig/interne-spor.mjs --rot . "${@:2}" > "$1"; kode=$?; grep -E "^(Interne spor|Merk):" "$1"; exit $kode' \
    _ "$KONTROLL/interne-spor.txt" ${PRIVAT[@]+"${PRIVAT[@]}"}
else
  feil "Vakten (scripts/offentlig/interne-spor.mjs) finnes ikke i commiten"
fi

echo
echo "==> E-postadresser utenfor .example (les gjennom for hånd)"
git grep -IhoE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' | grep -vE '\.(example|invalid|test|localhost)$|@example\.(com|org|net)$|noreply' | sort -u \
  > "$KONTROLL/epost-utenfor-example.txt" || true
echo "  $(wc -l < "$KONTROLL/epost-utenfor-example.txt") adresser i $KONTROLL/epost-utenfor-example.txt"

if command -v gitleaks > /dev/null; then
  OPPSETT=()
  if [ -n "${LEIV_GITLEAKS_OPPSETT:-}" ]; then OPPSETT=(--config "$LEIV_GITLEAKS_OPPSETT"); fi
  if [ -n "$FIKSTURER" ]; then
    FILTER="$KONTROLL/gitleaks-fiksturer.ignore"
    if lag_fiksturfilter "$FIKSTURER" > "$FILTER"; then
      OPPSETT+=(--gitleaks-ignore-path "$FILTER")
    else
      feil "Kunne ikke kontrollere listen over testfiksturer"
    fi
  fi
  # Nyere versjoner av gitleaks har «dir», eldre har bare «detect». «help dir» virker ikke som prøve, for det gir
  # kode 0 også når «dir» mangler.
  if gitleaks dir --help > /dev/null 2>&1; then
    steg "gitleaks" gitleaks dir . --redact --no-banner ${OPPSETT[@]+"${OPPSETT[@]}"}
  else
    steg "gitleaks" gitleaks detect --no-git --source . --redact --no-banner ${OPPSETT[@]+"${OPPSETT[@]}"}
  fi
else
  echo
  if [ "$UTEN_NPM" = 0 ] || [ -n "$FIKSTURER" ]; then
    feil "Installer gitleaks før du kjører hele eksportkontrollen"
  else
    echo "==> Prøven med --uten-npm er ufullstendig. Gitleaks er ikke installert."
  fi
fi

if [ "$UTEN_NPM" = 1 ]; then
  echo
  echo "==> npm-stegene er hoppet over (--uten-npm)."
  FEIL+=("npm-stegene er ikke kjørt (--uten-npm)")
else
  FILER=()
  for f in README.md SECURITY.md CONTRIBUTING.md CODE_OF_CONDUCT.md BRUKERVILKAR.md docs/*.md ferdigheter/*/SKILL.md; do
    [ -f "$f" ] && FILER+=(--fil "$f")
  done
  # Uten LEIV_ABONNEMENT fra skallet: et eksportert «paa» skal ikke havne i bygget (src/bygginnstillinger.ts).
  steg "npm ci" env -u LEIV_ABONNEMENT npm ci --no-audit --no-fund
  steg "npm run sjekk" env -u LEIV_ABONNEMENT npm run sjekk
  steg "npm test" env -u LEIV_ABONNEMENT npm test
  steg "npm run bygg" env -u LEIV_ABONNEMENT npm run bygg
  steg "Kontroller byggeinnstillingene" node scripts/bygginnstillinger.mjs --kontroller dist
  steg "npm audit --omit=dev" npm audit --omit=dev
  steg "npm audit: Electron og bibliotekene i grensesnittet" bash -c 'npm audit --package-lock-only --json | node scripts/pakker-i-appen.mjs'
  steg "npm audit: talepakken" npm audit --package-lock-only --prefix src/tale/talepakke
  steg "npm audit: npm som følger med appen" bash -c 'npm audit --package-lock-only --json | node scripts/npm-som-folger-med.mjs'
  steg "Python-pakker for katalogkoblingene" node scripts/pythonpakker-kjente-feil.mjs
  steg "Språkvask: kurs/" npm run sprakvask -- --sjekk
  steg "Språkvask: README, docs og ferdigheter" npm run sprakvask -- --sjekk "${FILER[@]}"
  echo
  echo "==> Arbeidsmappen etter testene"
  if [ -n "$(git status --porcelain)" ]; then git status --short | head -20; feil "Testene eller bygget la igjen filer som ikke er ignorert"; fi
fi

# 6. Oppsummering og neste steg.
echo
if [ "${#FEIL[@]}" -gt 0 ]; then
  echo "Ikke klar. ${#FEIL[@]} feil:"
  for f in "${FEIL[@]}"; do echo "  - $f"; done
  echo
  echo "Ingenting er pushet. Det nye repoet ligger i $UT, den rene klonen i $PROVE og rapportene i $KONTROLL."
  slett_for_neste
  exit 1
fi
rm -rf "$PROVE"
cat <<NESTE
Klar: $UT har én commit ($(git -C "$UT" log -1 --format=%h)) fra $SHA. Ingenting er pushet.

Neste steg:
  1. Les $KONTROLL/epost-utenfor-example.txt og se gjennom treet.
  2. Opprett leiv-ai/leiv som privat repo, og slå på innstillingene for sikkerhet, regelsett og miljøet «utgivelse».
  3. Push den ene commiten:
       git -C $UT remote add origin git@github.com:leiv-ai/leiv.git
       git -C $UT push -u origin main
  4. Se til at CI er grønn og at hemmelighetsskanningen har 0 varsler. Kjør Skrivebordsapp for hånd med plattform Mac, og prøv appen på en ekte Mac.
  5. Gjør repoet offentlig, publiser utgivelsen og prøv nedlastingsknappene i README.
NESTE
