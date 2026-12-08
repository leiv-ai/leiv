/*
 * Grenser for zip-filer (docx, xlsx, ods) før de gis til docx-preview og SheetJS i grensesnittet. Samme
 * grenser som `lesZip` på serveren: høyst 50 MB per del, 200 MB utpakket til sammen og
 * 10 000 deler.
 *
 * Bibliotekene pakker ut hele filen i minnet uten grenser. En zip-bombe på 400 kB (én del som pakkes ut til 400 MB)
 * fikk fanen til å krasje, og i skrivebordsappen hele vinduet. Panelet husker fanene sine, så det kunne skje igjen ved
 * neste oppstart. Her pakkes hver del faktisk ut (DecompressionStream) og telles, uten å lagre noe, og tellingen
 * stopper ved grensen. Da stoppes også en fil som oppgir feil størrelse i zip-katalogen.
 */

export const ZIP_GRENSER = Object.freeze({ perDel: 50 * 1024 * 1024, samlet: 200 * 1024 * 1024, antall: 10_000 });

export class Zipfeil extends Error {
  constructor(melding: string) {
    super(melding);
    this.name = "Zipfeil";
  }
}

/** Om dataene begynner som en zip-fil («PK\x03\x04»). En xls-fil (BIFF) er ikke en zip. */
export function erZip(data: ArrayBuffer | Uint8Array): boolean {
  const b = data instanceof Uint8Array ? data : new Uint8Array(data);
  return b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
}

/**
 * Kaster `Zipfeil` når zip-filen er ødelagt, har for mange deler eller pakkes ut til mer enn grensene. Leser zip-katalogen
 * på slutten (også zip64) og pakker ut hver del med deflate-raw for å telle bytene.
 */
export async function sjekkZip(data: ArrayBuffer | Uint8Array, grenser: { perDel: number; samlet: number; antall: number } = ZIP_GRENSER): Promise<void> {
  const b = data instanceof Uint8Array ? data : new Uint8Array(data);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const odelagt = () => new Zipfeil("Zip-filen er ødelagt.");
  const u32 = (p: number) => {
    if (p < 0 || p + 4 > b.length) throw odelagt();
    return v.getUint32(p, true);
  };
  const u16 = (p: number) => {
    if (p < 0 || p + 2 > b.length) throw odelagt();
    return v.getUint16(p, true);
  };
  const u64 = (p: number) => {
    if (p < 0 || p + 8 > b.length) throw odelagt();
    const n = v.getBigUint64(p, true);
    if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw odelagt();
    return Number(n);
  };

  // Slutten av katalogen (EOCD) ligger i de siste 22 + 65 535 bytene.
  let slutt = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xffff); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      slutt = i;
      break;
    }
  }
  if (slutt < 0) throw odelagt();
  let antall = u16(slutt + 10);
  let katalog = u32(slutt + 16);
  // Zip64: lokatoren står rett foran EOCD og peker på zip64-EOCD.
  if (slutt >= 20 && u32(slutt - 20) === 0x07064b50) {
    const z = u64(slutt - 12);
    if (u32(z) !== 0x06064b50) throw odelagt();
    antall = u64(z + 32);
    katalog = u64(z + 48);
  }
  if (antall > grenser.antall) throw new Zipfeil("Zip-filen har for mange deler.");

  let pos = katalog;
  let samlet = 0;
  for (let n = 0; n < antall; n++) {
    if (u32(pos) !== 0x02014b50) throw odelagt();
    const metode = u16(pos + 10);
    let komprimert = u32(pos + 20);
    let utpakket = u32(pos + 24);
    const navnlengde = u16(pos + 28);
    const ekstralengde = u16(pos + 30);
    const kommentarlengde = u16(pos + 32);
    let lokal = u32(pos + 42);
    // Zip64-feltet (id 1) har bare verdiene som står som 0xffffffff, i denne rekkefølgen.
    let e = pos + 46 + navnlengde;
    const ekstraSlutt = e + ekstralengde;
    while (e + 4 <= ekstraSlutt) {
      const id = u16(e);
      const lengde = u16(e + 2);
      if (id === 1) {
        let p = e + 4;
        if (utpakket === 0xffffffff) (utpakket = u64(p)), (p += 8);
        if (komprimert === 0xffffffff) (komprimert = u64(p)), (p += 8);
        if (lokal === 0xffffffff) lokal = u64(p);
      }
      e += 4 + lengde;
    }
    pos = ekstraSlutt + kommentarlengde;

    if (u32(lokal) !== 0x04034b50) throw odelagt();
    const start = lokal + 30 + u16(lokal + 26) + u16(lokal + 28);
    if (start + komprimert > b.length) throw odelagt();
    const rest = Math.min(grenser.perDel, grenser.samlet - samlet);
    const storrelse = metode === 0 ? komprimert : metode === 8 ? await utpakketStorrelse(b.subarray(start, start + komprimert), rest, utpakket) : utpakket;
    if (storrelse > rest) throw new Zipfeil("Zip-filen er for stor når den pakkes ut.");
    samlet += storrelse;
  }
}

/**
 * Antallet bytes en deflate-del pakkes ut til, men aldri mer enn litt over `maks` (tellingen stopper der). Uten
 * DecompressionStream, eller når strømmen feiler før grensen, gjelder størrelsen zip-katalogen oppgir (om den er
 * større).
 */
async function utpakketStorrelse(del: Uint8Array, maks: number, oppgitt: number): Promise<number> {
  if (typeof DecompressionStream !== "function") return oppgitt;
  let n = 0;
  const leser = new Blob([del as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  try {
    for (;;) {
      const { done, value } = await leser.read();
      if (done) return n;
      n += value.byteLength;
      if (n > maks) {
        void leser.cancel().catch(() => {});
        return n;
      }
    }
  } catch {
    return Math.max(n, oppgitt);
  }
}
