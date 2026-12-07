import { execFile } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import net from "node:net";
import { promisify } from "node:util";

const kjor = promisify(execFile);
const krev = createRequire(import.meta.url);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const b64 = /^[A-Za-z0-9+/]{43}=$/;
const eldreAktiv = "Avslutt den eldre Leiv-appen. Har du startet Leiv som bakgrunnstjeneste, kjør «leiv autostart av» i terminalen før du åpner den nye versjonen.";
const feil = "Leiv får ikke åpnet nøkkellageret. Bruk samme Mac-konto som før, lås opp nøkkelringen og prøv igjen.";
export interface Apphvelv { id: string; nokkel: string }
type Innhold = Apphvelv & { rydde: boolean };
type Hvelvtrinn = "kontomappe" | "systemnøkkelring" | "modullasting" | "opprette postobjekt" | "lese nøkkelringpost" | "skrive nøkkelringpost" |
  "bekrefte nøkkelringpost" | "profillås" | "kontolås" | "tidligere profil" | "innpakking" | "lagring" | "lesekontroll";
type Hvelvsteg = (steg: Hvelvtrinn, kategori?: ReturnType<typeof feilkategori>) => void;
type Systemlager = (id: string, meld?: Hvelvsteg) => Pick<import("@napi-rs/keyring").AsyncEntry, "getSecret" | "setSecret">;
export function macSystemlager(ressurser: string): Systemlager {
  const fil = path.join(ressurser, "app.asar.unpacked", "kjoretid", "plattform.cjs");
  return (id, meld) => {
    meld?.("modullasting");
    const plattform: typeof import("../kjoretid/plattform.cjs") = krev(fil);
    const { AsyncEntry } = plattform.lastNokkelring();
    meld?.("opprette postobjekt");
    return new AsyncEntry("no.leiv.app.profilomslag", id);
  };
}
type Migrering = (handling: "les" | "slett", id: string) => Promise<Buffer>;
class Hvelvfrist extends Error {}

/** OS- og modulfeil kan inneholde stier. Bare de faste kategoriene kan logges. */
function feilkategori(e: unknown) {
  if (e instanceof Hvelvfrist) return "tidsavbrudd";
  if (!(e instanceof Error)) return "operasjonen feilet";
  const kode = (e as NodeJS.ErrnoException).code;
  if (kode === "MODULE_NOT_FOUND" || kode === "ERR_MODULE_NOT_FOUND") return "modulen mangler";
  if (kode === "ERR_DLOPEN_FAILED") return "biblioteket ble avvist";
  if (e.name === "AbortError") return "tidsavbrudd";
  if (/-25308\b|interaction is not allowed/i.test(e.message)) return "brukerbekreftelse utilgjengelig";
  if (/-25293\b|authorization denied|authentication failed/i.test(e.message)) return "tilgang avvist";
  if (/-25294\b|-25295\b|-25307\b|no such keychain|keychain.*not.*found/i.test(e.message)) return "nøkkelring mangler";
  if (/-25291\b|no storage access|couldn't access platform secure storage/i.test(e.message)) return "nøkkelring utilgjengelig";
  return "operasjonen feilet";
}

export function migreringFraBeta(ressurser: string): Migrering {
  return async (handling, id) => {
    try {
      const { stdout } = await kjor(path.join(ressurser, "hvelv", "leiv-migrering"), [handling, id], {
        encoding: "buffer", timeout: 30_000, maxBuffer: 1024, env: {}, cwd: "/",
      });
      return stdout;
    } catch { throw new Error(feil); }
  };
}

function les(fil: string): Buffer | undefined {
  let fd: number;
  try { fd = fs.openSync(fil, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return; throw e; }
  try {
    const info = fs.fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1 || info.size > 16_384 || info.uid !== process.getuid?.()) throw new Error(feil);
    return fs.readFileSync(fd);
  } finally { fs.closeSync(fd); }
}

function synkroniserMappe(sti: string): void {
  const fd = fs.openSync(sti, "r");
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

function skriv(fil: string, data: Buffer | string): void {
  const temp = path.join(path.dirname(fil), ".hvelv-" + randomUUID());
  const fd = fs.openSync(temp, "wx", 0o600);
  try {
    try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    fs.renameSync(temp, fil);
    synkroniserMappe(path.dirname(fil));
  } finally { fs.rmSync(temp, { force: true }); }
}

async function sjekkTidligereProfil(mappe: string, harId: boolean): Promise<void> {
  const tmp = path.join(mappe, "tmp");
  let porter: string[] = [];
  try {
    if (!fs.lstatSync(tmp).isDirectory()) throw new Error(feil);
    porter = fs.readdirSync(tmp).filter(navn => /^nokkel-\d{1,5}$/.test(navn));
  } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
  for (const fil of porter) {
    const port = Number(fil.slice(7));
    if (port < 1 || port > 65535) continue;
    const ledig = await new Promise<boolean>((resolve) => {
      const sokkel = net.connect(port, "127.0.0.1");
      sokkel.on("error", (e: NodeJS.ErrnoException) => resolve(e.code === "ECONNREFUSED"));
      sokkel.once("connect", () => { sokkel.destroy(); resolve(false); });
      sokkel.setTimeout(1000, () => { sokkel.destroy(); resolve(false); });
    });
    if (!ledig) throw new Error(eldreAktiv);
  }
  if (harId) return;
  const aktuelle = fs.readdirSync(mappe).filter(navn => /^nokler\.json(?:$|\.)/.test(navn)).map(navn => path.join(mappe, navn));
  for (const fil of [...aktuelle, ...porter.map(navn => path.join(tmp, navn))]) {
    const fd = fs.openSync(fil, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
      if (!fs.fstatSync(fd).isFile()) throw new Error(feil);
      const prefiks = Buffer.alloc(13);
      fs.readSync(fd, prefiks);
      if (prefiks.toString() === "Leiv-hvelv-1:") throw new Error(feil);
    } finally { fs.closeSync(fd); }
  }
}

async function medLas<T>(fil: string, arbeid: () => Promise<T>): Promise<T> {
  const las = krev("proper-lockfile") as {
    lock(fil: string, valg: { realpath: boolean; stale: number; retries: object }): Promise<() => Promise<void>>;
  };
  const frigi = await las.lock(fil, { realpath: false, stale: 600_000, retries: { retries: 25, minTimeout: 40, maxTimeout: 200 } });
  try { return await arbeid(); } finally { await frigi(); }
}

const merke = Buffer.from("Leiv-apphvelv-1\n", "ascii");
const hodelengde = merke.length + 2 * 37;

function lesHode(data: Buffer): { profil: string; omslag: string } {
  if (!data.subarray(0, merke.length).equals(merke) || data.length <= hodelengde + 28) throw new Error(feil);
  const [profil, omslag, hale] = data.subarray(merke.length, hodelengde).toString("utf8").split("\n");
  if (hale !== "" || !uuid.test(profil) || !uuid.test(omslag)) throw new Error(feil);
  return { profil, omslag };
}

function pakkUt(data: Buffer, nokkel: Buffer, profil: string): Innhold {
  const siffer = createDecipheriv("aes-256-gcm", nokkel, data.subarray(hodelengde, hodelengde + 12));
  siffer.setAAD(data.subarray(0, hodelengde));
  siffer.setAuthTag(data.subarray(hodelengde + 12, hodelengde + 28));
  const tekst = Buffer.concat([siffer.update(data.subarray(hodelengde + 28)), siffer.final()]);
  try {
    const innhold: Innhold = JSON.parse(tekst.toString("utf8"));
    if (!innhold || innhold.id !== profil || !b64.test(innhold.nokkel) || typeof innhold.rydde !== "boolean") throw new Error(feil);
    return innhold;
  } finally { tekst.fill(0); }
}

function lagre(nokkel: Buffer, omslag: string, fil: string, innhold: Innhold, meld?: Hvelvsteg): void {
  meld?.("innpakking");
  const hode = Buffer.concat([merke, Buffer.from(`${innhold.id}\n${omslag}\n`, "ascii")]);
  const iv = randomBytes(12);
  const siffer = createCipheriv("aes-256-gcm", nokkel, iv);
  siffer.setAAD(hode);
  const kryptert = Buffer.concat([siffer.update(JSON.stringify(innhold), "utf8"), siffer.final()]);
  meld?.("lagring");
  skriv(fil, Buffer.concat([hode, iv, siffer.getAuthTag(), kryptert]));
  meld?.("lesekontroll");
  const lest = pakkUt(les(fil)!, nokkel, innhold.id);
  if (lest.nokkel !== innhold.nokkel || lest.rydde !== innhold.rydde) throw new Error(feil);
}

async function medOsfrist<T>(jobb: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const kontroll = new AbortController();
  let tid: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([jobb(kontroll.signal), new Promise<never>((_, avvis) => {
      tid = setTimeout(() => { avvis(new Hvelvfrist()); kontroll.abort(); }, 12_000);
    })]);
  } finally { clearTimeout(tid); }
}

async function omslagsnokkel(lager: Systemlager, id: string, finnes: boolean, meld: Hvelvsteg): Promise<Buffer> {
  const post = lager(id, meld);
  const lesPost = async () => {
    const bytes = await medOsfrist(s => post.getSecret(s));
    if (bytes === null) return null;
    try {
      if (bytes.length !== 32) throw new Error(feil);
      return Buffer.from(bytes);
    } finally { bytes.fill(0); }
  };
  meld("lese nøkkelringpost");
  const lagret = await lesPost();
  if (lagret) {
    if (finnes) return lagret;
    lagret.fill(0);
    throw new Error(feil);
  }
  if (finnes) throw new Error(feil);
  // Ved et avbrutt OS-kall bruker neste førsteoppretting en ny UUID. Et forsinket skriv kan derfor aldri erstatte en nøkkel i bruk.
  const ny = randomBytes(32);
  try {
    meld("skrive nøkkelringpost");
    await medOsfrist(s => post.setSecret(ny, s));
    meld("bekrefte nøkkelringpost");
    const tilbake = await lesPost();
    if (!tilbake || !timingSafeEqual(ny, tilbake)) {
      tilbake?.fill(0);
      throw new Error(feil);
    }
    return tilbake;
  } finally { ny.fill(0); }
}

/** Profilkopier som deler UUID, finner sin tidligere nøkkel i det samme kontolageret. */
export async function hentApphvelv(mappe: string, kontomappe: string, lager: Systemlager, migrer: Migrering, rapporter?: Hvelvsteg): Promise<Apphvelv> {
  const idfil = path.join(mappe, "nokkelring.id");
  const konvolutt = path.join(mappe, "apphvelv.bin");
  let trinn: Hvelvtrinn = "kontomappe";
  const meld = (neste: Hvelvtrinn) => { trinn = neste; rapporter?.(neste); };
  try {
    meld?.("kontomappe");
    fs.mkdirSync(mappe, { recursive: true, mode: 0o700 });
    if (fs.mkdirSync(kontomappe, { recursive: true, mode: 0o700 })) synkroniserMappe(path.dirname(kontomappe));
    const info = fs.lstatSync(kontomappe);
    if (!info.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0) throw new Error(feil);
    meld?.("profillås");
    return await medLas(idfil, async () => {
      const forrigeId = les(idfil)?.toString("utf8");
      if (forrigeId !== undefined && !uuid.test(forrigeId)) throw new Error(feil);
      const fil = les(konvolutt);
      const lokaltHode = fil && lesHode(fil);
      const id = forrigeId ?? lokaltHode?.profil ?? randomUUID();
      if (lokaltHode && lokaltHode.profil !== id) throw new Error(feil);
      const kontofil = path.join(kontomappe, id + ".bin");
      meld?.("kontolås");
      return medLas(kontofil, async () => {
        const beskyttet = les(kontofil);
        const kontohode = beskyttet && lesHode(beskyttet);
        if (kontohode && (kontohode.profil !== id || (lokaltHode && lokaltHode.omslag !== kontohode.omslag))) throw new Error(feil);
        let nytt: Innhold | undefined;
        if (!fil && !beskyttet) {
          meld?.("tidligere profil");
          await sjekkTidligereProfil(mappe, forrigeId !== undefined);
          const profilnokkel = forrigeId ? await migrer("les", id) : randomBytes(32);
          try {
            if (profilnokkel.length !== 32) throw new Error(feil);
            nytt = { id, nokkel: profilnokkel.toString("base64"), rydde: forrigeId !== undefined };
          } finally { profilnokkel.fill(0); }
        }
        const omslag = kontohode?.omslag ?? lokaltHode?.omslag ?? randomUUID();
        meld?.("systemnøkkelring");
        const nokkel = await omslagsnokkel(lager, omslag, Boolean(fil || beskyttet), meld);
        try {
          const lokal = fil && pakkUt(fil, nokkel, id);
          let konto = beskyttet ? pakkUt(beskyttet, nokkel, id) : lokal ?? nytt;
          if (!konto || (lokal && konto.nokkel !== lokal.nokkel)) throw new Error(feil);
          if (!beskyttet) lagre(nokkel, omslag, kontofil, konto, meld);
          if (!fil) lagre(nokkel, omslag, konvolutt, konto, meld);
          if (!forrigeId) skriv(idfil, id);
          if (konto.rydde) {
            // Begge kopier er lest tilbake. Etter et avbrudd fortsetter oppryddingen fra kontokopien.
            await migrer("slett", id);
            konto = { ...konto, rydde: false };
            lagre(nokkel, omslag, kontofil, konto, meld);
            lagre(nokkel, omslag, konvolutt, konto, meld);
          } else if (lokal?.rydde) {
            lagre(nokkel, omslag, konvolutt, konto, meld);
          }
          return { id, nokkel: konto.nokkel };
        } finally { nokkel.fill(0); }
      });
    });
  } catch (e) {
    rapporter?.(trinn, feilkategori(e));
    if (e instanceof Error && e.message === eldreAktiv) throw e;
    throw new Error(feil);
  }
}
