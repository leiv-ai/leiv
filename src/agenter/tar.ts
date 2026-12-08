/**
 * En liten tar-leser i JavaScript for Codex-pakken. Systemets `tar` brukes ikke: `tar`
 * fra Git for Windows tolker `C:\…` som en ekstern vert, og en egen leser lar Leiv kontrollere hver sti før noe skrives.
 *
 * - Godtar vanlige filer og mapper (ustar, GNU lange navn og pax-hoder). Kjørerettighetene tas fra tar-hodet.
 * - Avviser absolutte stier, `..`, `\` og NUL i navn, harde lenker, enheter, og symbolske lenker som er absolutte eller
 *   inneholder `..` (de kan da ikke peke ut av mappen). Symbolske lenker godtas ikke på Windows.
 * - Kontrollsummen i hvert hode sjekkes. Høyst `maksFiler` oppføringer og `maksBytes` totalt.
 */
import fs from "node:fs";
import path from "node:path";

export class Tarfeil extends Error {
  constructor(melding: string) {
    super(melding);
    this.name = "Tarfeil";
  }
}

class Leser {
  private buf: Buffer = Buffer.alloc(0);
  private slutt = false;
  constructor(private readonly it: AsyncIterator<Buffer | Uint8Array | string>) {}

  private async fyll(n: number): Promise<void> {
    while (this.buf.length < n && !this.slutt) {
      const r = await this.it.next();
      if (r.done) this.slutt = true;
      else {
        const bit = typeof r.value === "string" ? Buffer.from(r.value) : Buffer.from(r.value.buffer, r.value.byteOffset, r.value.byteLength);
        this.buf = this.buf.length ? Buffer.concat([this.buf, bit]) : bit;
      }
    }
  }

  /** Nøyaktig n byte, eller null ved slutten av strømmen (før noe er lest). */
  async les(n: number): Promise<Buffer | null> {
    await this.fyll(n);
    if (this.buf.length === 0) return null;
    if (this.buf.length < n) throw new Tarfeil("Arkivet er avkortet.");
    const b = this.buf.subarray(0, n);
    this.buf = this.buf.subarray(n);
    return b;
  }

  async *biter(n: number): AsyncGenerator<Buffer> {
    let igjen = n;
    while (igjen > 0) {
      if (!this.buf.length) await this.fyll(1);
      if (!this.buf.length) throw new Tarfeil("Arkivet er avkortet.");
      const b = this.buf.subarray(0, Math.min(igjen, this.buf.length));
      this.buf = this.buf.subarray(b.length);
      igjen -= b.length;
      yield b;
    }
  }

  async hopp(n: number): Promise<void> {
    for await (const _ of this.biter(n));
  }
}

const tekst = (b: Buffer, fra: number, lengde: number) => {
  const del = b.subarray(fra, fra + lengde);
  const slutt = del.indexOf(0);
  return (slutt >= 0 ? del.subarray(0, slutt) : del).toString("utf8");
};

/** Tall i tar-hodet: oktalt, eller base 256 når øverste bit er satt (store filer). */
function tall(b: Buffer, fra: number, lengde: number): number {
  const del = b.subarray(fra, fra + lengde);
  if (del[0]! & 0x80) {
    let v = 0;
    for (let i = 1; i < del.length; i++) v = v * 256 + del[i]!;
    return v;
  }
  const t = tekst(b, fra, lengde).trim();
  if (!t) return 0;
  if (!/^[0-7]+$/.test(t)) throw new Tarfeil("Ugyldig tall i tar-hodet.");
  return Number.parseInt(t, 8);
}

function sjekksum(hode: Buffer): boolean {
  const lagret = tall(hode, 148, 8);
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : hode[i]!;
  return sum === lagret;
}

function lesPax(data: Buffer): Record<string, string> {
  const ut: Record<string, string> = {};
  let i = 0;
  while (i < data.length) {
    const mellomrom = data.indexOf(0x20, i);
    if (mellomrom < 0) break;
    const lengde = Number.parseInt(data.subarray(i, mellomrom).toString("ascii"), 10);
    if (!Number.isFinite(lengde) || lengde <= 0) break;
    const post = data.subarray(mellomrom + 1, i + lengde - 1).toString("utf8");
    const lik = post.indexOf("=");
    if (lik > 0) ut[post.slice(0, lik)] = post.slice(lik + 1);
    i += lengde;
  }
  return ut;
}

/** Den relative stien inne i arkivet, eller null for roten («./»). Kaster for stier som kan gå ut av mappen. */
export function tryggSti(navn: string): string | null {
  if (navn.includes("\0") || navn.includes("\\")) throw new Tarfeil(`Ugyldig filnavn i arkivet: ${JSON.stringify(navn)}.`);
  if (navn.startsWith("/") || /^[A-Za-z]:/.test(navn)) throw new Tarfeil(`Arkivet inneholder en absolutt sti: ${navn}.`);
  const deler = navn.split("/").filter((d) => d !== "" && d !== ".");
  if (deler.some((d) => d === "..")) throw new Tarfeil(`Arkivet inneholder en sti som går ut av mappen: ${navn}.`);
  return deler.length ? deler.join("/") : null;
}

/** En symbolsk lenke godtas bare når den er relativ og ikke inneholder `..`. */
export function tryggLenke(mal: string): boolean {
  if (!mal || mal.includes("\0") || mal.includes("\\") || mal.startsWith("/") || /^[A-Za-z]:/.test(mal)) return false;
  return !mal.split("/").some((d) => d === "..");
}

export interface Utpakking {
  filer: number;
  bytes: number;
}

/**
 * Pakker ut en tar-strøm (allerede gunzippet) til `mal`, som må finnes og være tom. Kaster `Tarfeil` ved alt som er
 * ugyldig. Mappen ryddes ikke her: den som kaller, sletter staging-mappen.
 */
export async function pakkUtTar(
  kilde: AsyncIterable<Buffer | Uint8Array | string>,
  mal: string,
  valg: { maksFiler?: number; maksBytes?: number; plattform?: NodeJS.Platform; signal?: AbortSignal } = {},
): Promise<Utpakking> {
  const maksFiler = valg.maksFiler ?? 20_000;
  const maksBytes = valg.maksBytes ?? 4 * 1024 ** 3;
  const plattform = valg.plattform ?? process.platform;
  const rot = path.resolve(mal);
  const leser = new Leser(kilde[Symbol.asyncIterator]());
  let filer = 0;
  let bytes = 0;
  let langtNavn: string | undefined;
  let langLenke: string | undefined;
  let pax: Record<string, string> = {};

  const fullSti = (rel: string) => {
    const f = path.resolve(rot, ...rel.split("/"));
    if (f !== rot && !f.startsWith(rot + path.sep)) throw new Tarfeil(`Arkivet inneholder en sti som går ut av mappen: ${rel}.`);
    return f;
  };
  const fjernHvisFinnes = (f: string) => {
    try {
      const st = fs.lstatSync(f);
      if (st.isDirectory() && !st.isSymbolicLink()) throw new Tarfeil(`Arkivet har både en mappe og en fil med navnet ${path.relative(rot, f)}.`);
      fs.rmSync(f, { force: true });
    } catch (e) {
      if (e instanceof Tarfeil) throw e;
    }
  };

  for (;;) {
    if (valg.signal?.aborted) throw new Tarfeil("Avbrutt.");
    const hode = await leser.les(512);
    if (!hode) break;
    if (hode.every((b) => b === 0)) break;
    if (!sjekksum(hode)) throw new Tarfeil("Arkivet er skadet (feil kontrollsum i et tar-hode).");
    const type = String.fromCharCode(hode[156]!);
    let storrelse = tall(hode, 124, 12);
    if (pax.size !== undefined && /^\d+$/.test(pax.size)) storrelse = Number(pax.size);
    const fyll = (512 - (storrelse % 512)) % 512;

    if (type === "L" || type === "K" || type === "x" || type === "g") {
      if (storrelse > 1024 * 1024) throw new Tarfeil("For stort hode i arkivet.");
      const data = (await leser.les(storrelse + fyll)) ?? Buffer.alloc(0);
      const innhold = data.subarray(0, storrelse);
      if (type === "L") langtNavn = tekst(innhold, 0, innhold.length);
      else if (type === "K") langLenke = tekst(innhold, 0, innhold.length);
      else if (type === "x") pax = lesPax(innhold);
      continue;
    }

    const ustar = tekst(hode, 257, 6) === "ustar";
    const prefiks = ustar ? tekst(hode, 345, 155) : "";
    const raatNavn = pax.path ?? langtNavn ?? (prefiks ? `${prefiks}/${tekst(hode, 0, 100)}` : tekst(hode, 0, 100));
    const lenke = pax.linkpath ?? langLenke ?? tekst(hode, 157, 100);
    const modus = tall(hode, 100, 8);
    langtNavn = undefined;
    langLenke = undefined;
    pax = {};

    if (++filer > maksFiler) throw new Tarfeil("Arkivet har for mange filer.");
    const rel = tryggSti(raatNavn);

    if (type === "5") {
      if (rel) fs.mkdirSync(fullSti(rel), { recursive: true });
      await leser.hopp(storrelse + fyll);
      continue;
    }
    if (!rel) throw new Tarfeil("Arkivet har en fil uten navn.");
    const f = fullSti(rel);

    if (type === "0" || type === "\0" || type === "7") {
      bytes += storrelse;
      if (bytes > maksBytes) throw new Tarfeil("Arkivet er for stort.");
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fjernHvisFinnes(f);
      const fh = await fs.promises.open(f, "wx", (modus & 0o755) | 0o600);
      try {
        for await (const bit of leser.biter(storrelse)) await fh.write(bit);
      } finally {
        await fh.close();
      }
      if (plattform !== "win32") fs.chmodSync(f, (modus & 0o755) | 0o600);
      await leser.hopp(fyll);
      continue;
    }
    if (type === "2") {
      if (plattform === "win32") throw new Tarfeil(`Arkivet inneholder en symbolsk lenke (${rel}), som ikke støttes på Windows.`);
      if (!tryggLenke(lenke)) throw new Tarfeil(`Arkivet inneholder en symbolsk lenke som peker ut av mappen: ${rel} → ${lenke}.`);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fjernHvisFinnes(f);
      fs.symlinkSync(lenke, f);
      await leser.hopp(storrelse + fyll);
      continue;
    }
    throw new Tarfeil(type === "1" ? `Arkivet inneholder en hard lenke (${rel}).` : `Arkivet inneholder en oppføring av typen «${type}» (${rel}), som ikke godtas.`);
  }
  return { filer, bytes };
}
