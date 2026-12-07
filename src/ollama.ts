import { systemmiljo } from "../kjoretid/node.mjs";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import path from "node:path";
import { BOREALIS_FESTET, erLoopbackUrl, normaliserOllamaUrl, type Borealisfeste } from "./konfig.js";
import { erNettverksfeil, kontrollerModellsvar, lokalFetch, nettverksfeil, stoppetAvBrukeren } from "./leverandorer/nettverk.js";
import { kontrollerLokalTjeneste, sjekkTjenesteeier } from "./lokaltjeneste.js";
import { signaturkontroll } from "./agenter/signatur.js";
import { installertOllama, type InstallertOllama } from "./ollamasted.js";

/**
 * Adressen Leiv bruker mot Ollama, eller null når den ikke er på denne maskinen. Samme regel som modellkatalogen: Leiv
 * spør bare Ollama på 127.0.0.1, localhost eller ::1 (som på personvernsiden). Status, modellisten,
 * nedlasting og språkvask følger denne, så de viser det samme og ikke sender noe ut av maskinen.
 */
export function lokalOllamaUrl(url: string): string | null {
  const n = normaliserOllamaUrl(url);
  return erLoopbackUrl(n) ? n : null;
}

/** Feilmeldingen når Ollama-adressen ikke er på denne maskinen. */
export const OLLAMA_IKKE_LOKAL = "Leiv bruker bare Ollama på denne maskinen (127.0.0.1). Endre Ollama-adressen eller OLLAMA_HOST.";

export const OLLAMA_MODELL_IKKE_LOKAL = "Ollama-modellen kjører i skyen. Velg en modell som er lastet ned på maskinen.";
export const OLLAMA_LOKAL_MODELL_UTILGJENGELIG =
  "Ollama fant ikke en lokal utgave av modellen. Velg en modell som er lastet ned på maskinen, eller oppdater Ollama.";

/** Ollama bruker :cloud og tagger som slutter på -cloud for modeller som kjører et annet sted. */
export function harOllamaSkytagg(modell: string): boolean {
  const navn = modell.trim().replace(/:local$/i, "");
  return /:\s*(?:cloud|[^:/]+-cloud)$/i.test(navn.slice(navn.lastIndexOf("/") + 1));
}

/**
 * Modellnavnet med tagg, slik Ollama leser det: et navn uten tagg betyr «:latest» («llama3.2» er «llama3.2:latest»).
 * Taggen står etter det siste kolonet i det siste leddet, så porten i «localhost:5000/llama3.2» er ingen tagg. Et navn
 * med digest («@sha256:…») står uendret.
 */
export function ollamaNavnMedTagg(modell: string): string {
  const navn = modell.trim();
  if (!navn || navn.includes("@") || navn.slice(navn.lastIndexOf("/") + 1).includes(":")) return navn;
  return `${navn}:latest`;
}

/** Om to modellnavn er samme modell for Ollama, når et navn uten tagg regnes som «:latest». */
export function sammeOllamaModell(a: string, b: string): boolean {
  return ollamaNavnMedTagg(a) === ollamaNavnMedTagg(b);
}

/**
 * Be Ollama uttrykkelig kjøre modellen på maskinen. Også en modell med et vanlig navn kan peke på
 * en annen tjeneste. Med :local avviser Ollama slike modeller når den tar imot forespørselen.
 */
export function lokalOllamaModell(modell: string): string {
  const navn = modell.trim();
  if (harOllamaSkytagg(navn)) throw new Error(OLLAMA_MODELL_IKKE_LOKAL);
  return /:local$/i.test(navn) ? navn : `${navn}:local`;
}

export interface OllamaModell {
  name: string;
  size: number;
  details?: { parameter_size?: string };
  modified_at?: string;
  /** sha256 for manifestet til modellen i Ollama. */
  digest?: string;
  remote_host?: string;
  remote_model?: string;
}

/**
 * true når Ollama svarer på adressen. En Ollama som kjører under en annen brukerkonto på maskinen, regnes som ikke
 * tilgjengelig (se src/lokaltjeneste.ts).
 */
export async function ollamaTilgjengelig(adresse: string): Promise<boolean> {
  const url = lokalOllamaUrl(adresse);
  if (!url) return false;
  if ((await sjekkTjenesteeier(url)).vurdering === "avvis") return false;
  try {
    const r = await fetch(`${url}/api/version`, { redirect: "error", signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch {
    return false;
  }
}

export async function ollamaModeller(adresse: string): Promise<OllamaModell[]> {
  const url = lokalOllamaUrl(adresse);
  if (!url) return [];
  if ((await sjekkTjenesteeier(url)).vurdering === "avvis") return [];
  try {
    const r = await fetch(`${url}/api/tags`, { redirect: "error", signal: AbortSignal.timeout(4000) });
    if (!r.ok) return [];
    const data = (await r.json()) as { models?: OllamaModell[] };
    return (data.models ?? []).filter((m) => typeof m.name === "string" && !harOllamaSkytagg(m.name) && !m.remote_host && !m.remote_model);
  } catch {
    return [];
  }
}

/** Finner en installert Borealis-modell, hvis brukeren allerede har en. */
export function finnBorealis(modeller: OllamaModell[]): OllamaModell | undefined {
  const kandidater = modeller.filter((m) => m.name.toLowerCase().includes("borealis"));
  // Foretrekk den største (27B fremfor 4B).
  return kandidater.sort((a, b) => b.size - a.size)[0];
}

export interface Nedlastingsstatus {
  status: string;
  total?: number;
  completed?: number;
  error?: string;
}

/**
 * Laster ned en modell via Ollama og rapporterer fremdrift. For modellene i `BOREALIS_FESTET` kontrolleres versjonen
 * etterpå (se `kontrollerManifest`), og en modell som ikke stemmer, fjernes igjen og gir en feil.
 */
export async function lastNedModell(
  adresse: string,
  modell: string,
  fremdrift: (s: Nedlastingsstatus) => void,
  signal?: AbortSignal,
): Promise<void> {
  const url = lokalOllamaUrl(adresse);
  if (!url) throw new Error(OLLAMA_IKKE_LOKAL);
  await kontrollerLokalTjeneste(url, "Ollama");
  const r = await fetch(`${url}/api/pull`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: modell, stream: true }),
    redirect: "error",
    signal,
  });
  if (!r.ok || !r.body) throw new Error(`Ollama svarte med ${r.status}: ${await r.text()}`);
  const dekoder = new TextDecoder();
  let buffer = "";
  for await (const bit of r.body as unknown as AsyncIterable<Uint8Array>) {
    buffer += dekoder.decode(bit, { stream: true });
    let i: number;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const linje = buffer.slice(0, i).trim();
      buffer = buffer.slice(i + 1);
      if (!linje) continue;
      const s = JSON.parse(linje) as Nedlastingsstatus;
      if (s.error) throw new Error(s.error);
      fremdrift(s);
    }
  }
  await kontrollerManifest(url, modell);
}

/**
 * Kontrollerer manifestet eller innholdet i den nedlastede Borealis-versjonen før Leiv tar den i bruk.
 * Når kontrollen feiler, ber Leiv Ollama rydde opp og sjekker at slettingen lyktes.
 */
async function kontrollerManifest(url: string, modell: string): Promise<void> {
  const feste = BOREALIS_FESTET[modell];
  if (!feste) return;

  let grunn: string;
  try {
    if (await stemmerMedFeste(url, modell, feste)) return;
    grunn = `${modell} fra Hugging Face er ikke den versjonen Leiv kjenner (kontrollsummen stemmer ikke).`;
  } catch {
    grunn = `Leiv kunne ikke kontrollere den nedlastede versjonen av ${modell}.`;
  }

  const slettet = await fetch(`${url}/api/delete`, {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: modell, name: modell }),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  }).then(async (svar) => {
    await svar.body?.cancel().catch(() => {});
    return svar.ok || svar.status === 404;
  }).catch(() => false);

  if (slettet) throw new Error(`${grunn} Leiv har fjernet den igjen og tar den ikke i bruk. Prøv å laste den ned på nytt.`);
  throw new Error(`${grunn} Ollama kunne ikke fjerne modellen. Fjern den i Ollama før du prøver igjen.`);
}

/** true når `modell` i Ollama på `url` er versjonen i `feste` (se `kontrollerManifest`). */
export async function stemmerMedFeste(url: string, modell: string, feste: Borealisfeste): Promise<boolean> {
  const navn = modell.toLowerCase();
  const tags = await fetch(`${url}/api/tags`, { redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (!tags.ok) throw new Error(`Ollama svarte med ${tags.status} da Leiv skulle kontrollere ${modell}.`);
  const modeller = ((await tags.json()) as { models?: (OllamaModell & { model?: string })[] }).models ?? [];
  const funnet = modeller.find((m) => m.name?.toLowerCase() === navn || m.model?.toLowerCase() === navn);
  if (!funnet) return false;
  if (funnet.digest?.toLowerCase() === feste.manifest) return true;
  const vis = await fetch(`${url}/api/show`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: modell }),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (vis.status === 404) return false;
  if (!vis.ok) throw new Error(`Ollama svarte med ${vis.status} da Leiv skulle kontrollere ${modell}.`);
  const info = (await vis.json()) as { modelfile?: unknown; template?: unknown };
  if (typeof info.modelfile !== "string" || typeof info.template !== "string") return false;
  const lag = new Set(
    info.modelfile
      .split("\n")
      .map((l) => /^FROM\s+\S*sha256[-:]([0-9a-f]{64})\s*$/i.exec(l.trim())?.[1]?.toLowerCase())
      .filter((x): x is string => Boolean(x)),
  );
  const mal = crypto.createHash("sha256").update(info.template, "utf8").digest("hex");
  return lag.size === 2 && lag.has(feste.vekter) && lag.has(feste.bildedel) && mal === feste.mal;
}

/** Feilteksten i et svar fra Ollama ({"error": "…"}), kortet ned. */
export function ollamaFeiltekst(tekst: string): string {
  try {
    const f = (JSON.parse(tekst) as { error?: unknown }).error;
    if (typeof f === "string" && f.trim()) return f.trim().slice(0, 300);
  } catch {
    // ikke JSON
  }
  return tekst.trim().slice(0, 300) || "ukjent feil";
}

/**
 * Enkel, ikke-strømmende chat mot Ollama. Brukes til språkvask. Ollama sender ikke svaret før hele teksten er skrevet, så
 * forespørselen får samme lange tidsgrense som lokale modeller i samtalen (`lokalFetch`). Nettverksfeil og tidsavbrudd gir
 * samme norske tekst som i samtalen (`nettverksfeil`, koden `lokal-nede` eller `lokal-treg`). Stopp kastes uendret.
 */
export async function ollamaChat(
  adresse: string,
  modell: string,
  meldinger: { role: "system" | "user" | "assistant"; content: string }[],
  signal?: AbortSignal,
): Promise<string> {
  const url = lokalOllamaUrl(adresse);
  if (!url) throw new Error(OLLAMA_IKKE_LOKAL);
  // Teksten sendes bare til en Ollama som kjører under brukerens egen konto eller som systemtjeneste.
  await kontrollerLokalTjeneste(url, "Ollama");
  const tidsgrense = lokalFetch();
  const norsk = (e: unknown, underveis: boolean) =>
    stoppetAvBrukeren(signal) || !erNettverksfeil(e) ? e : nettverksfeil(url, "ollama", underveis, { feil: e, tidsgrenseMs: tidsgrense.tidsgrenseMs });
  let r: Response;
  try {
    r = await fetch(`${url}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: lokalOllamaModell(modell),
        messages: meldinger,
        stream: false,
        options: { temperature: 0.2 },
        keep_alive: "15m",
      }),
      signal,
      redirect: "manual",
      ...tidsgrense.init,
    } as RequestInit);
    await kontrollerModellsvar(r, true);
  } catch (e) {
    throw norsk(e, false);
  }
  if (r.status === 404) {
    await r.body?.cancel().catch(() => {});
    throw new Error(OLLAMA_LOKAL_MODELL_UTILGJENGELIG);
  }
  if (!r.ok) throw new Error(`Ollama svarte med feil ${r.status}: ${ollamaFeiltekst(await r.text().catch(() => ""))}`);
  let data: { message?: { content?: string } };
  try {
    data = (await r.json()) as typeof data;
  } catch (e) {
    if (e instanceof SyntaxError) throw new Error("Ollama sendte et svar som ikke kunne leses. Prøv igjen.");
    throw norsk(e, true);
  }
  return data.message?.content ?? "";
}

/* ---------- Installasjon av Ollama ---------- */

export interface Installasjonsinstruks {
  /** Kommandoen Leiv kan kjøre for deg (hvis mulig på din plattform). */
  kommando?: { fil: string; argumenter: string[]; visning: string };
  /**
   * Leiv kan laste ned Ollamas egen utgivelse fra GitHub, kontrollere den og installere den for deg (Mac og Windows, se
   * src/ollamanedlasting.ts). `omtrentlig` er størrelsen på nedlastingen i klartekst, og `gb` det samme som tall.
   */
  lastNedForDeg?: { omtrentlig: string; gb: number };
  /** Manuell veiledning på norsk. */
  manuelt: string;
  lenke: string;
}

export function ollamaInstruks(plattform: NodeJS.Platform): Installasjonsinstruks {
  const lenke = "https://ollama.com/download";
  if (plattform === "linux") {
    // Leiv kjører ikke et installasjonsskript rett fra nettet (curl | sh), der ingenting kontrolleres før det kjører med
    // administratorrettigheter. Brukeren installerer selv, med pakkebehandleren eller veiledningen fra Ollama.
    return {
      manuelt:
        "Installer Ollama med pakkebehandleren til Linux-distribusjonen din, eller følg veiledningen på ollama.com/download/linux. Leiv kjører ikke installasjonsskript fra nettet.",
      lenke: "https://ollama.com/download/linux",
    };
  }
  if (plattform === "darwin") {
    return {
      kommando: { fil: "brew", argumenter: ["install", "ollama"], visning: "brew install ollama" },
      // Ollama-darwin.zip i v0.40.21 er 234 MB.
      lastNedForDeg: { omtrentlig: "cirka 250 MB", gb: 0.23 },
      manuelt: "Leiv kan laste ned Ollama for deg. Du kan også laste ned Ollama for macOS fra ollama.com, åpne filen og dra Ollama til Programmer.",
      lenke,
    };
  }
  if (plattform === "win32") {
    return {
      kommando: {
        fil: "winget",
        argumenter: ["install", "--id", "Ollama.Ollama", "-e", "--accept-source-agreements", "--accept-package-agreements"],
        visning: "winget install --id Ollama.Ollama -e",
      },
      // OllamaSetup.exe i v0.40.21 er 2,0 GB (med bibliotekene for grafikkort).
      lastNedForDeg: { omtrentlig: "cirka 2 GB", gb: 2 },
      manuelt: "Leiv kan laste ned Ollama for deg. Du kan også laste ned Ollama for Windows fra ollama.com og kjøre installasjonsprogrammet.",
      lenke,
    };
  }
  return { manuelt: "Last ned Ollama fra ollama.com.", lenke };
}

/** Kjører installasjonskommandoen og strømmer utdata. Krever brukerens samtykke først. */
export function installerOllama(
  instruks: Installasjonsinstruks,
  utdata: (tekst: string) => void,
): Promise<number> {
  return new Promise((resolve, reject) => {
    if (!instruks.kommando) return reject(new Error("Automatisk installasjon støttes ikke på denne plattformen."));
    // Homebrew samler inn bruksstatistikk som standard. Leiv slår den av for installasjonen den starter.
    const env = { ...systemmiljo(process.env), HOMEBREW_NO_ANALYTICS: "1" };
    const p = spawn(instruks.kommando.fil, instruks.kommando.argumenter, { stdio: ["ignore", "pipe", "pipe"], env });
    p.stdout.on("data", (d) => utdata(String(d)));
    p.stderr.on("data", (d) => utdata(String(d)));
    p.on("error", reject);
    p.on("close", (kode) => resolve(kode ?? 1));
  });
}

/**
 * Miljøet Ollama-tjenesten (og på Windows installasjonsprogrammet, som starter Ollama-appen) startes med. Bare
 * systemvariablene et program trenger (`systemmiljo`), så nøklene Leiv og brukeren har i miljøet ikke følger med, heller
 * ikke når brukeren har slått på «La kommandoer bruke nøkler fra miljøet»: Ollama trenger ingen av dem, og tjenesten går
 * lenge og lytter på nettet. OLLAMA_MODELS beholdes når den er en absolutt sti, så modellene brukeren allerede har lastet
 * ned, blir funnet. OLLAMA_NO_CLOUD=1 slår av skymodeller, og OLLAMA_HOST settes til adressen Leiv bruker, når den er på
 * maskinen. Ellers følger ikke OLLAMA_HOST med, og Ollama lytter på standardadressen.
 */
export function ollamamiljo(adresse?: string, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const modeller = env.OLLAMA_MODELS;
  const ut: NodeJS.ProcessEnv = {
    ...systemmiljo(env),
    ...(modeller && path.isAbsolute(modeller) ? { OLLAMA_MODELS: modeller } : {}),
    OLLAMA_NO_CLOUD: "1",
  };
  const url = adresse ? lokalOllamaUrl(adresse) : null;
  if (url) ut.OLLAMA_HOST = new URL(url).host;
  return ut;
}

/** Om Leiv kan starte en installert Ollama: signaturen må være Ollamas for appen og på Windows (se src/ollamasted.ts). */
export async function kanStarteOllama(funnet: InstallertOllama, kontroll = signaturkontroll): Promise<boolean> {
  return funnet.kontroll === "eier" || (await kontroll("ollama", [funnet.program])) === null;
}

/**
 * Prøver å starte Ollama-tjenesten i bakgrunnen hvis den er installert, men ikke kjører. Uten `program` brukes Ollama
 * fra stedene i src/ollamasted.ts (appen, %LOCALAPPDATA%\Programs\Ollama eller PATH), og signaturen kontrolleres først
 * der den skal. Leiv starter ikke «ollama» fra PATH uten kontroll. Med `program` er kontrollen allerede gjort
 * (`lastNedOllama`).
 */
export async function startOllamaTjeneste(valg: { program?: string; adresse?: string } = {}): Promise<boolean> {
  try {
    let program = valg.program;
    if (!program) {
      const funnet = installertOllama();
      if (!funnet || !(await kanStarteOllama(funnet))) return false;
      program = funnet.program;
    }
    const p = spawn(program, ["serve"], { detached: true, stdio: "ignore", windowsHide: true, env: ollamamiljo(valg.adresse) });
    p.on("error", () => {});
    p.unref();
    return true;
  } catch {
    return false;
  }
}

/**
 * Starter Ollama når Leiv starter, så NB Borealis virker etter en omstart av maskinen. Ollama som Leiv har installert på
 * Mac, startes som tjeneste (`Contents/Resources/ollama serve`), ikke som app, og får derfor ikke noe innloggingsobjekt
 * som starter den igjen. Bare når Borealis er slått på, adressen er på maskinen, Ollama ikke svarer allerede og Ollama
 * er installert på et sted Leiv godtar (src/ollamasted.ts). Signaturen kontrolleres i `startOllamaTjeneste`.
 */
export async function startOllamaVedOppstart(
  borealis: { aktiv: boolean; ollamaUrl: string },
  avh: { svarer?: (url: string) => Promise<boolean>; installert?: () => boolean; start?: (valg: { adresse: string }) => Promise<boolean> } = {},
): Promise<boolean> {
  const { svarer = ollamaTilgjengelig, installert = () => installertOllama() !== null, start = startOllamaTjeneste } = avh;
  if (!borealis.aktiv || !lokalOllamaUrl(borealis.ollamaUrl)) return false;
  if (!installert() || (await svarer(borealis.ollamaUrl))) return false;
  return start({ adresse: borealis.ollamaUrl });
}
