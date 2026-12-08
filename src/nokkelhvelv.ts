import { createCipheriv, createDecipheriv, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { lastNokkelring } from "../kjoretid/plattform.cjs";
import { createRequire } from "node:module";
import { DATAMAPPE, gjeldendeDatamappe, skrivAtomisk, stier } from "./stier.js";

const krev = createRequire(import.meta.url);
const referansefil = path.join(DATAMAPPE, "nokkelring.id");
const merke = "Leiv-hvelv-1:";
const referanse = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export class NokkelhvelvFeil extends Error {}
const lagerfeil = "Leiv får ikke åpnet det sikre nøkkellageret. Lås opp nøkkelringen for brukeren din og prøv igjen. På Linux trenger du en nøkkelring med Secret Service.";
const lesefeil = "Leiv kunne ikke lese de beskyttede opplysningene. Behold datamappen og bruk samme brukerkonto og nøkkelring som før.";
const trengerOppgradering = "Avslutt den eldre Leiv-appen. Har du startet Leiv som bakgrunnstjeneste med «leiv autostart», kjør «leiv autostart av» i terminalen. Start deretter den nye versjonen for å oppgradere nøkkellageret.";

function sjekkProfil(): void {
  if (DATAMAPPE !== gjeldendeDatamappe()) throw new NokkelhvelvFeil("Datamappen er endret siden Leiv startet. Start Leiv på nytt før du bruker nøkkellageret.");
}

function sjekkTmpmappe(): void {
  try {
    if (!fs.lstatSync(stier.tmp).isDirectory()) throw new NokkelhvelvFeil("Leiv kan ikke bruke den midlertidige mappen i datamappen. Den må være en vanlig mappe.");
  } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
}

function filerITmpmappe(): string[] {
  sjekkTmpmappe();
  try { return fs.readdirSync(stier.tmp); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return []; throw e; }
}

function lesHvisFinnes(fil: string): string | undefined {
  sjekkProfil();
  if (path.dirname(fil) === stier.tmp) sjekkTmpmappe();
  try {
    const info = fs.lstatSync(fil);
    if (!info.isFile() || info.nlink !== 1) throw new NokkelhvelvFeil(lesefeil);
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(fil));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new NokkelhvelvFeil(lesefeil);
  }
}

export function medHvelvlas<T>(fil: string, jobb: () => T): T {
  sjekkProfil();
  if (path.dirname(fil) === stier.tmp) sjekkTmpmappe();
  fs.mkdirSync(path.dirname(fil), { recursive: true, mode: 0o700 });
  const las = krev("proper-lockfile") as { lockSync(fil: string, valg: { realpath: boolean; stale: number }): () => void };
  let frigi: () => void;
  try { frigi = las.lockSync(fil, { realpath: false, stale: 600_000 }); }
  catch { throw new NokkelhvelvFeil("Leiv får ikke endret nøkkellageret nå. Prøv igjen om litt."); }
  try { return jobb(); } finally { frigi(); }
}

// Bare den tilfeldige krypteringsnøkkelen lagres i systemets nøkkelring. Opplysningene kan dermed være større enn én nøkkelringoppføring.
let bufret: { id: string; nokkel: Buffer } | undefined;
export function mottaApphvelv(id: string, tekst: string): void {
  if (bufret || !referanse.test(id) || lesHvisFinnes(referansefil) !== id || !/^[A-Za-z0-9+/]{43}=$/.test(tekst)) {
    throw new NokkelhvelvFeil(lesefeil);
  }
  bufret = { id, nokkel: Buffer.from(tekst, "base64") };
}

function nokkelFor(id: string, opprett = false): Buffer {
  if (!referanse.test(id)) throw new NokkelhvelvFeil(lesefeil);
  if (bufret?.id === id) return bufret.nokkel;
  if (fs.existsSync(path.join(DATAMAPPE, "apphvelv.bin"))) throw new NokkelhvelvFeil("Nøklene til denne profilen åpnes i Leiv-appen.");
  try {
    if (process.env.NAPI_RS_NATIVE_LIBRARY_PATH) throw new Error();
    const { Entry } = lastNokkelring();
    const oppforing = new Entry("no.leiv.app.nokkelhvelv", id, { linux: { store: "secret-service" } });
    const ny = opprett ? randomBytes(32) : undefined;
    if (ny) oppforing.setSecret(ny);
    const nokkel = Buffer.from(oppforing.getSecret() ?? []);
    if (nokkel.length !== 32 || (ny && !timingSafeEqual(ny, nokkel))) throw new Error();
    bufret = { id, nokkel };
    return nokkel;
  } catch { throw new NokkelhvelvFeil(lagerfeil); }
}

function hvelvId(): string {
  const gammel = lesHvisFinnes(referansefil);
  if (gammel !== undefined) return gammel;
  return medHvelvlas(referansefil, () => {
    const finnes = lesHvisFinnes(referansefil);
    if (finnes !== undefined) return finnes;
    const id = randomUUID();
    nokkelFor(id, true);
    skrivAtomisk(referansefil, id, 0o600);
    return id;
  });
}

export function skrivBeskyttet(fil: string, tekst: string): void {
  const id = hvelvId();
  const iv = randomBytes(12);
  const siffer = createCipheriv("aes-256-gcm", nokkelFor(id), iv);
  siffer.setAAD(Buffer.from(path.basename(fil)));
  const data = Buffer.concat([siffer.update(tekst, "utf8"), siffer.final()]);
  skrivAtomisk(fil, merke + Buffer.concat([iv, siffer.getAuthTag(), data]).toString("base64"), 0o600);
}

function apne(fil: string, tekst: string): string {
  const id = lesHvisFinnes(referansefil);
  if (!id || !tekst.startsWith(merke)) throw new NokkelhvelvFeil(lesefeil);
  const nokkel = nokkelFor(id);
  try {
    const data = Buffer.from(tekst.slice(merke.length), "base64");
    if (data.length < 28) throw new Error();
    const siffer = createDecipheriv("aes-256-gcm", nokkel, data.subarray(0, 12), { authTagLength: 16 });
    siffer.setAAD(Buffer.from(path.basename(fil)));
    siffer.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([siffer.update(data.subarray(28)), siffer.final()]).toString("utf8");
  } catch { throw new NokkelhvelvFeil(lesefeil); }
}

export function lesBeskyttet(fil: string): string | undefined {
  const tekst = lesHvisFinnes(fil);
  return tekst === undefined ? undefined : apne(fil, tekst);
}

type Nokler = Record<string, string>;
function tolkNokler(tekst: string): Nokler {
  let data: unknown;
  try { data = JSON.parse(tekst); } catch { throw new NokkelhvelvFeil(lesefeil); }
  if (!data || typeof data !== "object" || Array.isArray(data) || Object.values(data).some((v) => typeof v !== "string")) throw new NokkelhvelvFeil(lesefeil);
  return Object.assign(Object.create(null) as Nokler, data);
}

function konverter(fil: string): void {
  const tekst = lesHvisFinnes(fil);
  if (tekst === undefined || tekst.startsWith(merke)) return;
  // En tidligere utgave kan ha beholdt en uleselig kopi. Beskytt også kopien, med alle opprinnelige tegn i behold.
  skrivBeskyttet(fil, tekst);
}

function portErLedig(port: number): Promise<boolean> {
  return new Promise((svar) => {
    const sokkel = net.createConnection({ host: "127.0.0.1", port });
    sokkel.once("error", (e: NodeJS.ErrnoException) => svar(e.code === "ECONNREFUSED"));
    sokkel.once("connect", () => { sokkel.destroy(); svar(false); });
    sokkel.setTimeout(1000, () => { sokkel.destroy(); svar(false); });
  });
}

/** Kalles før noen agent starter. En eldre tjeneste må slippe profilen før den første filen byttes. */
export async function beskyttTidligereNokler(): Promise<void> {
  sjekkProfil();
  const midlertidige = filerITmpmappe();
  for (const navn of midlertidige) {
    const treff = /^nokkel-(\d+)$/.exec(navn);
    if (!treff) continue;
    const port = Number(treff[1]);
    const token = lesHvisFinnes(path.join(stier.tmp, navn));
    if (port > 0 && port <= 65535 && token !== undefined && !token.startsWith(merke) && !(await portErLedig(port))) {
      throw new NokkelhvelvFeil(trengerOppgradering);
    }
  }
  for (const navn of fs.readdirSync(DATAMAPPE)) {
    if (navn === "nokler.json" || navn.startsWith("nokler.json.odelagt-") || /^nokler\.json\.\d+\.[0-9a-f]{12}\.tmp$/.test(navn)) {
      const fil = path.join(DATAMAPPE, navn);
      if (!lesHvisFinnes(fil)?.startsWith(merke)) medHvelvlas(stier.nokler, () => konverter(fil));
    }
  }
  // Tokenet opprettes på nytt for hver server. Vern også om filer fra eldre utgaver som ble avbrutt.
  for (const navn of midlertidige) {
    if (/^nokkel-\d+(?:\.\d+\.[0-9a-f]{12}\.tmp)?$/.test(navn)) {
      const fil = path.join(stier.tmp, navn);
      if (!lesHvisFinnes(fil)?.startsWith(merke)) medHvelvlas(fil, () => konverter(fil));
    }
  }
}

/** Eldre MCP-oppsett kan inneholde passord. Behold dem mens den gamle Leiv-serveren fortsatt lytter. */
export async function ryddTidligereMcpFiler(): Promise<void> {
  sjekkProfil();
  const navn = filerITmpmappe();
  const gamle = navn.filter(n => n.startsWith("mcp-") && n.endsWith(".json") && referanse.test(n.slice(4, -5)));
  if (!gamle.length) return;
  const porter = new Set(navn.filter(n => /^nokkel-\d+$/.test(n)).map(n => Number(n.slice(7))).filter(p => p > 0 && p <= 65535));
  const filer = new Map<string, fs.Stats>();
  for (const n of gamle) {
    const fil = path.join(stier.tmp, n);
    try {
      const info = fs.lstatSync(fil);
      if (!info.isFile() || info.nlink !== 1) continue;
      filer.set(fil, info);
      let url: unknown;
      try { url = JSON.parse(fs.readFileSync(fil, "utf8"))?.mcpServers?.leiv?.env?.LEIV_URL; }
      catch (e) { if (!(e instanceof SyntaxError)) throw e; }
      const treff = typeof url === "string" && /^http:\/\/127\.0\.0\.1:(\d+)$/.exec(url);
      if (treff && Number(treff[1]) > 0 && Number(treff[1]) <= 65535) porter.add(Number(treff[1]));
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
  }
  for (const port of porter) {
    if (!(await portErLedig(port))) return;
  }
  for (const [fil, forrige] of filer) {
    try {
      const naa = fs.lstatSync(fil);
      if (naa.dev === forrige.dev && naa.ino === forrige.ino && naa.ctimeMs === forrige.ctimeMs) fs.unlinkSync(fil);
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
  }
}

export function lesLagredeNokler(): Nokler {
  const tekst = lesHvisFinnes(stier.nokler);
  if (tekst === undefined) return Object.create(null) as Nokler;
  if (tekst.startsWith(merke)) return tolkNokler(apne(stier.nokler, tekst));
  throw new NokkelhvelvFeil(trengerOppgradering);
}

export function endreLagredeNokler(endre: (nokler: Nokler) => void): void {
  medHvelvlas(stier.nokler, () => {
    const nokler = lesLagredeNokler();
    const tidligere = JSON.stringify(nokler);
    endre(nokler);
    const etter = JSON.stringify(nokler);
    if (etter !== tidligere) skrivBeskyttet(stier.nokler, etter);
  });
}

export function fjernTidligereKopier(sok: string): void {
  for (const navn of fs.readdirSync(DATAMAPPE)) {
    if (!navn.startsWith("nokler.json.odelagt-")) continue;
    const fil = path.join(DATAMAPPE, navn);
    medHvelvlas(stier.nokler, () => {
      konverter(fil);
      if (lesBeskyttet(fil)?.includes(sok)) fs.rmSync(fil);
    });
  }
}
