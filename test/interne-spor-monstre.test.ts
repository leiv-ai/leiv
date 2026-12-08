/**
 * Vakten mot interne spor (scripts/offentlig/interne-spor.mjs): mønstrene, unntakene, navnet på det private repoet og
 * eksportskriptet (scripts/offentlig/lag-forste-commit.sh) i et lite git-repo med --prov --uten-npm.
 * Kravet om 0 treff i hele repoet står i interne-spor-repo.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

type Post = { fil: string; linje: number; kategori: string; treff: string; grunn?: string };
type Resultat = { funn: Post[]; unntatt: Post[] };
const V = (await import("../scripts/offentlig/interne-spor.mjs")) as {
  sokTekst: (fil: string, tekst: string) => Resultat;
  sok: (valg: { rot: string; privat?: string[]; stier?: string[]; miljo?: Record<string, string | undefined> }) => Resultat & {
    merknader: string[];
  };
  repoNavn: (tekst: string) => { eier: string; navn: string } | undefined;
  privateMonstre: (oppgitt?: string[], miljo?: Record<string, string | undefined>) => { monstre: { monster: RegExp }[]; merknader: string[] };
};

const ROT = path.resolve(import.meta.dirname, "..");
const SKRIPT = path.join(ROT, "scripts/offentlig");
// Bygd opp av biter, så markørene ikke virker på denne filen.
const AV = "interne-spor: " + "av";
const PA = "interne-spor: " + "på";

const funn = (tekst: string, fil = "src/x.ts") => V.sokTekst(fil, tekst).funn.map((f) => f.treff);

// interne-spor: av (eksemplene må inneholde det vakten leter etter)
const MED_TREFF = [
  // Stor forbokstav
  " * - Kontrakten 5.5: svar og videresending i en e-postkobling.",
  "// Kontrollen K4 og K5: paragrafnumre med bindestrek.",
  "/* Kontrakten for figurer, 3.1, 3.2 og 6.3: de fire nye steglinjene. */",
  "// Funn K3 er rettet",
  // Sluttgjennomgangen
  'test("sluttgjennomgangen G2: les_fil på en FIFO svarer med en feil", () => {',
  "// Sluttgjennomgangen F2: aldri i en case.",
  "// «token» er et fagord (sluttgjennomgangen F6).",
  "// som i gjennomgangen K7",
  // Andre korte ID-er
  " * - K1 ende til ende: Claude Code får lang tidsfrist.",
  'test("forberedCaseokt: tittelen og feilene (X8 i funksjonen)", () => {',
  " * («egendefinert/<modell>», før N24) gjelder det første endepunktet.",
  " * Gir null når den ikke kan lytte (se S4).",
  "/** Punktene i «Slik virker kurset» (læreplanen 8.3). */",
  "// Oppdiktede navn (caseplan 1.5).",
  // Unntaket for læringsutbytte og Apple gjelder ikke andre ID-er
  "Se S-K3 og G1",
  "// Rettet etter funn S-K4 (G2 i kurset)",
  "(S-K1, M4) på Apple-maskiner",
  "// Vis til læringsutbyttet (K1, F1, G1) i alt du lager.",
  // Grennavn
  "git push origin claude/norsk-ai-agent-harness-q2hiw0",
  "refs/heads/claude/fiks-noe-viktig",
  "https://github.com/eier/repo/tree/claude/fiks-noe",
  "grenen `claude/fiks-noe`",
  // Stier fra maskinene
  "/home/user/prosjekt/src",
  "/home/fabian/Kode",
  "/Users/fabian/Kode",
  String.raw`C:\Users\fabian\leiv`,
  String.raw`"C:\\Users\\fabian\\leiv"`,
  "/tmp/claude-0/x",
  "Claude-Session: https://claude.ai/code/session_01AbCdEfGhIjKlMn",
];

const UTEN_TREFF = [
  "=SUMMER(C2:C10)",
  "kontrollsiffer(d, V2)",
  "Mac med Apple-brikke (M1–M4)",
  "Apple M1",
  "~/.claude/settings.json",
  "https://docs.anthropic.com/en/docs/claude-code/settings",
  "/Users/kari/Leiv",
  "/home/x/.leiv",
  String.raw`C:\Users\ola\Leiv\fig.png`,
  String.raw`"C:\\Users\\O'Brien"`,
  "Punkt 2 og 4 handler om casene.",
  "Les sensorveiledningen før du starter.",
  "Ark i A4-format",
  "Se kolonne B i tabellen.",
];
// interne-spor: på

test("kildehenvisningen til en Rust-pakke er unntatt bare i den konkrete lisensraden", () => {
  const fil = "vendor/lisenser/grafikk/KILDER.md";
  const pakkenavn = "scr" + "atch";
  const rad = fs.readFileSync(path.join(ROT, fil), "utf8").split("\n").find(s => s.startsWith(`| \`${pakkenavn}\` |`))!;
  assert.equal(V.sokTekst(fil, rad).unntatt.length, 4);
  assert.deepEqual(funn(rad, fil), []);
  assert.ok(funn(rad, "docs/notat.md").length);
  assert.ok(funn(rad + " " + pakkenavn, fil).length);
  assert.ok(funn(rad.replace("1.0.9", "1.0.10"), fil).length);
});

test("vakten finner henvisningene, også med stor forbokstav, sluttgjennomgangen og korte ID-er uten parentes", () => {
  for (const linje of MED_TREFF) assert.ok(funn(linje).length > 0, `skulle gitt treff: ${linje}`);
});

test("vakten gir ikke treff på vanlig tekst, regneark, oppdiktede brukernavn eller Apples brikker", () => {
  for (const linje of UTEN_TREFF) assert.deepEqual(funn(linje), [], `skulle ikke gitt treff: ${linje}`);
});

test("læringsutbyttet K1, F1 og G1 er unntatt bare i kurs/, og bare når selve treffet er K, F eller G med tall", () => {
  // interne-spor: av
  const linje = "Vis til læringsutbyttet (K1, F1, G1) i alt du lager.";
  const annenId = "Læringsutbyttet G1 er nådd (S-K3).";
  // interne-spor: på
  const kurs = V.sokTekst("kurs/09-fu-undervisning-og-vurdering.md", linje);
  assert.deepEqual(kurs.funn, []);
  assert.equal(kurs.unntatt.length, 1);
  assert.ok(funn(linje, "src/kurscaser.ts").length > 0, "utenfor kurs/ gjelder ikke unntaket");
  assert.ok(funn(annenId, "kurs/x.md").length > 0, "andre ID-er på samme linje er ikke unntatt");
});

test("markørene hopper bare over linjene mellom seg, og bare i vaktens egne filer", () => {
  const spor = "/home/" + "user/x";
  const tekst = [`// ${AV}`, spor, `// ${PA}`, spor].join("\n");
  const vakt = V.sokTekst("scripts/offentlig/interne-spor.mjs", tekst);
  assert.deepEqual(vakt.funn.map((f) => f.linje), [4], "linjen etter «på» kontrolleres");
  assert.equal(vakt.unntatt.length, 1);
  assert.equal(V.sokTekst("src/x.ts", tekst).funn.length, 2, "markørene virker ikke i andre filer");
  const utenPa = V.sokTekst("scripts/offentlig/interne-spor.mjs", [`// ${AV}`, spor, spor].join("\n"));
  assert.equal(utenPa.funn.length, 2, "en «av» uten «på» hopper ikke over resten av filen");
});

test("repoNavn forstår GitHub-adresser, SSH med alias og eier/navn, men ikke en lokal sti", () => {
  assert.deepEqual(V.repoNavn("https://github.com/kari/leiv.git"), { eier: "kari", navn: "leiv" });
  assert.deepEqual(V.repoNavn("git@github.com:kari/leiv.git"), { eier: "kari", navn: "leiv" });
  assert.deepEqual(V.repoNavn("git@github-privat:kari/prosjekt.git"), { eier: "kari", navn: "prosjekt" });
  assert.deepEqual(V.repoNavn("kari/prosjekt"), { eier: "kari", navn: "prosjekt" });
  assert.equal(V.repoNavn("/srv/git/prosjekt"), undefined);
  assert.equal(V.repoNavn("../prosjekt"), undefined);
});

test("det private repoet: «leiv» blir aldri et mønster, og en ukjent adresse gir en merknad i stedet for en feil", () => {
  const fork = V.privateMonstre(["https://github.com/kari/leiv.git"], {});
  assert.equal(fork.monstre.length, 1, "bare eieren av forken");
  assert.ok(!fork.monstre.some((m) => m.monster.test("Leiv er en norsk harness")));
  assert.deepEqual(V.privateMonstre(["leiv-ai/leiv"], {}).monstre, []);
  const ukjent = V.privateMonstre(["/srv/git/prosjekt"], {});
  assert.deepEqual(ukjent.monstre, []);
  assert.equal(ukjent.merknader.length, 1);
  assert.equal(V.privateMonstre([], { LEIV_PRIVAT_REPO: "eier/hemmelig-prosjekt" }).monstre.length, 2);
});

test("vakten leser ikke origin: en fork gir ingen treff for navnet sitt", (t) => {
  if (spawnSync("git", ["--version"]).status !== 0) return t.skip("git finnes ikke");
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-vakt-"));
  try {
    execFileSync("git", ["init", "-q", mappe]);
    execFileSync("git", ["-C", mappe, "remote", "add", "origin", "https://github.com/kari/leiv.git"]);
    fs.writeFileSync(path.join(mappe, "README.md"), "# Leiv\n\nLeiv er en norsk harness for KI-agenter.\n");
    execFileSync("git", ["-C", mappe, "add", "README.md"]);
    const r = V.sok({ rot: mappe, miljo: {} });
    assert.deepEqual(r.funn, []);
    assert.deepEqual(r.merknader, []);
  } finally {
    fs.rmSync(mappe, { recursive: true, force: true });
  }
});

test("uten git kan vakten få en fil som argument, og en sti som ikke finnes, gir en norsk feilmelding", () => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-vakt-"));
  try {
    fs.writeFileSync(path.join(mappe, "notat.md"), "/home/" + "user/x\n");
    const r = V.sok({ rot: mappe, stier: ["notat.md"], miljo: {} });
    assert.equal(r.funn.length, 1);
    assert.throws(() => V.sok({ rot: mappe, stier: ["finnes-ikke.md"], miljo: {} }), /Finner ikke «finnes-ikke\.md»/);
  } finally {
    fs.rmSync(mappe, { recursive: true, force: true });
  }
});

/* ---------- Eksportskriptet ---------- */

// Isoler de små prøverepoene fra brukerens Git- og eksportoppsett.
const GITMILJO = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  LEIV_PRIVAT_REPO: "",
  LEIV_GITLEAKS_FIKSTURER: "",
  LEIV_GITLEAKS_OPPSETT: "",
};

function bashKanKjore(): boolean {
  if (process.platform === "win32") return false;
  const r = spawnSync("bash", ["-c", 'echo "${BASH_VERSINFO[0]} ${BASH_VERSINFO[1]}"'], { encoding: "utf8" });
  if (r.status !== 0) return false;
  const [stor, liten] = r.stdout.trim().split(" ").map(Number);
  return stor > 4 || (stor === 4 && liten >= 4);
}

/** Et lite kilderepo med begge skriptene og filene i `filer`. Filer i `tvungen` legges til selv om de er ignorert. */
function lagKilde(mappe: string, filer: Record<string, string>, tvungen: string[] = []): void {
  fs.mkdirSync(path.join(mappe, "scripts/offentlig"), { recursive: true });
  for (const f of ["interne-spor.mjs", "lag-forste-commit.sh"]) fs.copyFileSync(path.join(SKRIPT, f), path.join(mappe, "scripts/offentlig", f));
  for (const [navn, innhold] of Object.entries(filer)) {
    fs.mkdirSync(path.dirname(path.join(mappe, navn)), { recursive: true });
    fs.writeFileSync(path.join(mappe, navn), innhold);
  }
  const git = (...a: string[]) => execFileSync("git", ["-C", mappe, ...a], { env: GITMILJO });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  if (tvungen.length) git("add", "-f", ...tvungen);
  git("-c", "user.name=Prøve", "-c", "user.email=prove@example.invalid", "commit", "-q", "--no-gpg-sign", "-m", "prøve");
}

function kjor(kilde: string, args: string[], miljo: Record<string, string> = {}) {
  return spawnSync("bash", [path.join(kilde, "scripts/offentlig/lag-forste-commit.sh"), ...args], {
    encoding: "utf8",
    env: { ...GITMILJO, ...miljo },
  });
}

test("eksportskriptet: ukjent i roten, UTENFOR og ignorerte filer stopper, og det nye repoet har én commit", { timeout: 60_000 }, (t) => {
  if (!bashKanKjore()) return t.skip("krever bash 4.4 eller nyere");
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-eksport-"));
  try {
    const kilde = path.join(mappe, "kilde");
    lagKilde(
      kilde,
      {
        "README.md": "# Prøve\n",
        "package.json": '{"version":"1.2.3"}\n',
        ".gitignore": "*.log\n",
        "notat.txt": "skal ikke med\n",
        "ui/src/stiler/_gammel-referanse.css": "body {}\n",
        "docs/spor.log": "sporet, men ignorert\n",
        // interne-spor: av
        "docs/intern.md": "Se Kontrakten 5.5.\n",
        // interne-spor: på
      },
      ["docs/spor.log"],
    );
    const ut = path.join(mappe, "ut");
    const r = kjor(kilde, ["--prov", "--uten-npm", "HEAD", ut]);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /Ukjent i roten.*notat\.txt/);
    assert.match(r.stdout, /Skal ikke med, men finnes i commiten: ui\/src\/stiler\/_gammel-referanse\.css/);
    assert.match(r.stdout, /ble ikke lagt til, fordi \.gitignore utelater dem/);
    assert.match(r.stdout, /FEIL: Interne spor/);
    assert.match(r.stdout, /npm-stegene er ikke kjørt/);
    assert.match(r.stdout, /Slett mappene før du kjører skriptet på nytt/);
    assert.equal(execFileSync("git", ["-C", ut, "rev-list", "--count", "HEAD"], { encoding: "utf8" }).trim(), "1");
    const filer = execFileSync("git", ["-C", ut, "ls-files"], { encoding: "utf8" }).split("\n");
    assert.ok(filer.includes("README.md") && filer.includes("scripts/offentlig/interne-spor.mjs"));
    assert.ok(!filer.includes("notat.txt") && !filer.includes("ui/src/stiler/_gammel-referanse.css"));
    assert.match(fs.readFileSync(`${ut}-kontroll/interne-spor.txt`, "utf8"), /docs\/intern\.md/);

    const igjen = kjor(kilde, ["--prov", "--uten-npm", "HEAD", ut]);
    assert.equal(igjen.status, 1);
    assert.match(igjen.stdout, /finnes og er ikke tom/);
  } finally {
    fs.rmSync(mappe, { recursive: true, force: true });
  }
});

test("eksportskriptet: film/ blir utelatt, og lyd fra andre stopper eksporten", { timeout: 60_000 }, (t) => {
  if (!bashKanKjore()) return t.skip("krever bash 4.4 eller nyere");
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-eksport-"));
  // Navnet på musikkbiblioteket settes sammen her, så denne filen selv ikke stopper eksporten.
  const bibliotek = ["Pixa", "bay"].join("");
  try {
    const kilde = path.join(mappe, "kilde");
    lagKilde(kilde, {
      "README.md": "# Leiv\n",
      "package.json": '{"version":"1.2.3"}\n',
      "BRUKERVILKAR.md": "# Vilkår\n",
      "film/README.md": "Reklamefilmen\n",
      "film/lyd/kilde/musikk.mp3": "ikke ekte lyd\n",
      "ui/src/snutt/lyd/01-film.webm": "kursmusikk laget for Leiv\n",
      "docs/lyd/spor.wav": "ikke ekte lyd\n",
      "THIRD_PARTY_NOTICES.md": `Musikk fra ${bibliotek}.\n`,
    });
    const ut = path.join(mappe, "ut");
    const r = kjor(kilde, ["--prov", "--uten-npm", "HEAD", ut]);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.doesNotMatch(r.stdout, /Ukjent i roten/);
    assert.equal(fs.existsSync(path.join(ut, "film")), false);
    assert.ok(fs.existsSync(path.join(ut, "BRUKERVILKAR.md")));
    assert.match(r.stdout, /\.\/docs\/lyd\/spor\.wav\n\s+FEIL: Lyd- eller filmfiler utenfor ui\/src\/snutt\/lyd/);
    assert.doesNotMatch(r.stdout, /01-film\.webm/);
    assert.match(r.stdout, /\.\/THIRD_PARTY_NOTICES\.md\n\s+FEIL: Filer som nevner /);
  } finally {
    fs.rmSync(mappe, { recursive: true, force: true });
  }
});

test("eksportskriptet: et rent tre gir 0 interne spor, og uten --prov kreves en noreply-adresse", { timeout: 60_000 }, (t) => {
  if (!bashKanKjore()) return t.skip("krever bash 4.4 eller nyere");
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-eksport-"));
  try {
    const kilde = path.join(mappe, "kilde");
    lagKilde(kilde, { "README.md": "# Leiv\n", "package.json": '{"version":"1.2.3-beta.4"}\n', "overlevering/notat.md": "Internt\n" });
    const ut = path.join(mappe, "ut");
    const r = kjor(kilde, ["--prov", "--uten-npm", "HEAD", ut]);
    assert.match(r.stdout, /OK: Interne spor/, r.stdout + r.stderr);
    assert.match(r.stdout, /Interne spor: 0 treff/);
    assert.equal(fs.existsSync(path.join(ut, "overlevering")), false);
    assert.ok(fs.existsSync(path.join(kilde, "overlevering/notat.md")));
    assert.match(r.stdout, /Ikke klar\. 1 feil/, "bare npm-stegene mangler");
    assert.equal(execFileSync("git", ["-C", ut, "log", "-1", "--format=%s"], { encoding: "utf8" }).trim(), "Leiv 1.2.3-beta.4");

    const ekte = kjor(kilde, ["HEAD", path.join(mappe, "ut2")], { LEIV_NAVN: "Leiv", LEIV_EPOST: "kari@example.com" });
    assert.equal(ekte.status, 1);
    assert.match(ekte.stdout, /LEIV_EPOST må være en noreply-adresse/);
  } finally {
    fs.rmSync(mappe, { recursive: true, force: true });
  }
});
