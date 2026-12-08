/**
 * Kodesignaturen på Leivs egne kopier av Claude Code og Codex. Kontrollsummen viser at fila er hel, men den kommer fra samme
 * server som fila. Signaturen viser hvem som har laget den:
 * - Mac: `codesign --verify --strict` med kravet om Apples Developer ID-kjede og leverandørens Team ID.
 * - Windows: `Get-AuthenticodeSignature` må gi «Valid», og sertifikatet må være utstedt til leverandøren.
 * - Linux: Leiv kontrollerer ingen signatur her ennå, bare kontrollsummen. Leverandørene signerer Linux-utgivelsene i
 *   andre formater (OpenPGP for manifestet til Claude Code og Sigstore for Codex), og dem kan ikke Leiv kontrollere
 *   uten nye avhengigheter.
 * Leiv kjører ikke programmet (heller ikke `--version`) før signaturen er godkjent. Identitetene er lest fra
 * leverandørenes egne utgivelser (Claude Code 2.1.330, Codex 0.172.0 og PortableGit 2.56.1).
 *
 * Ollama (se src/ollamanedlasting.ts) er lest fra utgivelsen v0.40.21 på github.com/ollama/ollama (4.12.2026):
 * - Mac: `Ollama-darwin.zip` › `Ollama.app/Contents/MacOS/Ollama` er signert med «Developer ID Application: Infra
 *   Technologies, Inc (3MU9H2V9Y9)», utstedt av Apples «Developer ID Certification Authority». Infra Technologies er
 *   selskapet bak Ollama, og Team ID-en står også i kodekatalogen (TeamIdentifier=3MU9H2V9Y9).
 * - Windows: `OllamaSetup.exe` er signert med et sertifikat fra DigiCert der både CN og O er «Ollama Inc.». Ollamas eget
 *   installasjonsskript (scripts/install.ps1) og oppdatereren (app/updater/updater_windows.go) godtar også bare
 *   «Ollama Inc.», og leser O i Subject. Leiv krever derfor både CN og O (`windowsO`): et vanlig kodesigneringssertifikat
 *   der bare CN er «Ollama Inc.», godtas ikke.
 * - Mac: med `notarisert` kjører Leiv også `spctl --assess --type execute` (Gatekeeper) før karantenemerket fjernes, så
 *   notariseringen og tilbakekallingen av sertifikatet blir kontrollert, som når brukeren åpner en app fra nettet.
 *
 * `signaturkontroll` skiller mellom en signatur som er feil (`kjorte: true`), og en kontroll som ikke fikk kjørt
 * (`kjorte: false`, for eksempel når PowerShell er sperret eller codesign ikke svarer). Brukeren skal ikke få høre at
 * en fil ikke er fra leverandøren når Leiv bare ikke fikk kontrollert den.
 */
import path from "node:path";
import type { AgentId } from "./typer.js";
import { TIDSGRENSER, kjorProgram, type Kjoreresultat } from "./prosess.js";
import { system32, windowsprogram } from "../systemprogram.js";

/** Hvem som har signert: agentene, Git for Windows (bare Windows, se installerGit) og Ollama (se ollamanedlasting.ts). */
export type Utgiverid = AgentId | "git" | "ollama";

/** `windowsO`: organisasjonen (O) i sertifikatets Subject må også stemme, ikke bare navnet (CN). */
export const UTGIVER: Record<Utgiverid, { navn: string; teamId: string; windows: string; windowsO?: string }> = {
  "claude-code": { navn: "Anthropic", teamId: "Q6L2SF6YDW", windows: "Anthropic, PBC" },
  codex: { navn: "OpenAI", teamId: "2DC432GLL2", windows: "OpenAI OpCo, LLC" },
  // Git for Windows signeres av vedlikeholderen. Leiv henter det bare på Windows, så det har ingen Team ID.
  git: { navn: "Git for Windows-prosjektet", teamId: "", windows: "Johannes Schindelin" },
  // Ollamas Developer ID står på selskapsnavnet Infra Technologies, Inc. Windows-sertifikatet står på Ollama Inc.
  ollama: { navn: "Ollama", teamId: "3MU9H2V9Y9", windows: "Ollama Inc.", windowsO: "Ollama Inc." },
};

/** Om Leiv kan kontrollere signaturen på denne plattformen. */
export const kanKontrollereSignatur = (plattform: NodeJS.Platform = process.platform): boolean => plattform === "darwin" || plattform === "win32";

/** Kravet codesign kontrollerer: Developer ID-kjeden fra Apple og leverandørens Team ID i sertifikatet. */
export function macKrav(teamId: string): string {
  return (
    "anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists and " +
    `certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "${teamId}"`
  );
}

/**
 * PowerShell-skriptet som leser signaturene, én linje per fil: status, navnet (CN) og hele Subject, skilt med «|».
 * Stiene kommer i miljøvariabelen LEIV_SIGNERT_FIL (én per linje), aldri i selve skriptet.
 */
export const WINDOWS_SIGNATURSKRIPT = [
  "foreach ($f in ($env:LEIV_SIGNERT_FIL -split \"`n\")) {",
  "  $s = Get-AuthenticodeSignature -LiteralPath $f",
  "  $n = if ($s.SignerCertificate) { $s.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false) } else { '' }",
  "  $d = if ($s.SignerCertificate) { $s.SignerCertificate.Subject } else { '' }",
  "  \"$($s.Status)|$n|$d\"",
  "}",
].join("\n");

/** Så mange filer kontrolleres i hvert PowerShell-kall (miljøvariabelen har en største lengde). */
const FILER_PER_KALL = 40;

/**
 * Microsofts C++-kjøretid følger uendret med i Codex-pakken for Windows (`vcruntime140.dll`) og er signert av Microsoft,
 * ikke av OpenAI. Bare filer med disse navnene godtas med Microsofts signatur.
 */
const MICROSOFT_KJORETID = /^(vcruntime|msvcp|concrt|vccorlib)\d+(_\w+)?\.dll$/i;

export type Signaturkjorer = (fil: string, argumenter: string[], valg: { env?: NodeJS.ProcessEnv; cwd?: string }) => Promise<Pick<Kjoreresultat, "kode" | "stdout" | "stderr">>;

const standardKjorer: Signaturkjorer = (fil, argumenter, valg) => kjorProgram(fil, argumenter, { ...valg, tidsgrenseMs: TIDSGRENSER.versjonEtterInstallasjon });

/** Et felt (for eksempel «O») i et Subject som «CN=Ollama Inc., O="Ollama, Inc.", C=CA». Verdier i anførselstegn kan ha komma. */
export function dnFelt(subject: string, felt: string): string | null {
  const re = /\s*([^=,]+)=("(?:[^"]|"")*"|[^,]*)\s*(?:,|$)/gy;
  let m: RegExpExecArray | null;
  while ((m = re.exec(subject)) && m[0]) {
    if (m[1]!.trim().toUpperCase() === felt.toUpperCase()) {
      const v = m[2]!.trim();
      return v.startsWith('"') ? v.slice(1, -1).replace(/""/g, '"') : v;
    }
  }
  return null;
}

/** Hvorfor kontrollen ikke godkjente filene. `kjorte: false`: kontrollen fikk ikke kjørt, så Leiv vet ikke om fila er ekte. */
export interface Signaturavvik {
  feil: string;
  kjorte: boolean;
}

type Signaturvalg = { plattform?: NodeJS.Platform; kjor?: Signaturkjorer; env?: NodeJS.ProcessEnv; dypt?: boolean; notarisert?: boolean };

/**
 * Hvorfor signaturen på en av filene ikke er godkjent, eller null når alle er godkjent (eller ikke kan kontrolleres på
 * plattformen, se `kanKontrollereSignatur`).
 */
export async function signaturfeil(id: Utgiverid, filer: string | string[], valg: Signaturvalg = {}): Promise<string | null> {
  return (await signaturkontroll(id, filer, valg))?.feil ?? null;
}

/** Som `signaturfeil`, men skiller en feil signatur fra en kontroll som ikke fikk kjørt. */
export async function signaturkontroll(id: Utgiverid, filer: string | string[], valg: Signaturvalg = {}): Promise<Signaturavvik | null> {
  const plattform = valg.plattform ?? process.platform;
  const kjor = valg.kjor ?? standardKjorer;
  const env = valg.env ?? process.env;
  const u = UTGIVER[id];
  const liste = typeof filer === "string" ? [filer] : filer;
  if (!kanKontrollereSignatur(plattform) || liste.length === 0) return null;
  // Én sti per linje til PowerShell: et linjeskift i et filnavn kunne flyttet svarene over på feil fil.
  if (liste.some((f) => /[\r\n]/.test(f))) return { feil: "Et filnavn har linjeskift.", kjorte: true };
  if (plattform === "darwin") {
    if (!u.teamId) return { feil: `codesign: ingen kjent Team ID for ${u.navn}`, kjorte: false };
    for (const fil of liste) {
      // `dypt`: en hel app (Ollama.app). Da kontrolleres også hvert program og bibliotek inne i appen (`--deep`), ikke bare
      // forseglingen av appen.
      const r = await kjor("/usr/bin/codesign", ["--verify", ...(valg.dypt ? ["--deep"] : []), "--strict", "-R", `=${macKrav(u.teamId)}`, fil], { env });
      // codesign gir 1 når signaturen er feil eller mangler, og 3 når kravet ikke er oppfylt. Andre koder (og tidsavbrudd)
      // betyr at kontrollen ikke fikk kjørt.
      if (r.kode !== 0) return { feil: `codesign: ${(r.stderr || r.stdout).trim().slice(0, 200) || `kode ${r.kode}`}`, kjorte: r.kode === 1 || r.kode === 3 };
      if (valg.notarisert) {
        // Gatekeeper: notarisert av Apple, og sertifikatet er ikke tilbakekalt. spctl gir 3 når appen avvises.
        const g = await kjor("/usr/sbin/spctl", ["--assess", "--type", "execute", fil], { env });
        if (g.kode !== 0) return { feil: `spctl: ${(g.stderr || g.stdout).trim().slice(0, 200) || `kode ${g.kode}`}`, kjorte: g.kode === 3 };
      }
    }
    return null;
  }
  const skript = Buffer.from(WINDOWS_SIGNATURSKRIPT, "utf16le").toString("base64");
  for (let i = 0; i < liste.length; i += FILER_PER_KALL) {
    const del = liste.slice(i, i + FILER_PER_KALL);
    const r = await kjor(windowsprogram("powershell.exe", env), ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", skript], {
      env: { ...env, LEIV_SIGNERT_FIL: del.join("\n") },
      cwd: system32(env),
    });
    // Én linje per fil, i samme rekkefølge. Mangler en linje (for eksempel fordi fila ikke finnes), er det en feil.
    const linjer = r.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-del.length);
    if (r.kode !== 0 || linjer.length !== del.length) return { feil: `Authenticode: ${linjer.at(-1)?.split("|")[0] || `kode ${r.kode}`}`, kjorte: false };
    for (const [i, linje] of linjer.entries()) {
      const [status = "", navn = "", ...resten] = linje.split("|");
      const subject = resten.join("|");
      const kjoretid = navn === "Microsoft Corporation" && MICROSOFT_KJORETID.test(path.win32.basename(del[i]!));
      const godkjentNavn = kjoretid || (navn === u.windows && (!u.windowsO || dnFelt(subject, "O") === u.windowsO));
      if (status !== "Valid" || !godkjentNavn) return { feil: `Authenticode: ${status || "ukjent"}${navn ? ` (${navn})` : ""}`, kjorte: true };
    }
  }
  return null;
}
