/**
 * Bredde og høyde fra filhodet til et bilde (PNG, JPEG, GIF, WebP, BMP og SVG), så grensesnittet kan sette av plass før
 * bildet lastes, og siden ikke hopper. Leser bare noen få kilobyte.
 */
import fs from "node:fs";
import { endelse } from "./filtyper.js";

export interface Bildemaal {
  bredde: number;
  hoyde: number;
}

/** Største mål som regnes som rimelige (et feil hode gir ellers enorme tall). */
const MAKS_SIDE = 1_000_000;

function les(fd: number, posisjon: number, lengde: number): Buffer {
  const buf = Buffer.alloc(lengde);
  const n = fs.readSync(fd, buf, 0, lengde, posisjon);
  return buf.subarray(0, n);
}

const gyldig = (b: number, h: number): Bildemaal | undefined =>
  Number.isFinite(b) && Number.isFinite(h) && b > 0 && h > 0 && b <= MAKS_SIDE && h <= MAKS_SIDE ? { bredde: Math.round(b), hoyde: Math.round(h) } : undefined;

/** Målene, eller undefined når de ikke kan leses. Kaster aldri. */
export function lesBildemaal(fd: number, navn: string, storrelse: number): Bildemaal | undefined {
  try {
    const e = endelse(navn);
    if (e === "svg") return svgMaal(les(fd, 0, Math.min(storrelse, 64 * 1024)).toString("utf8"));
    const hode = les(fd, 0, Math.min(storrelse, 64));
    if (hode.length >= 24 && hode.readUInt32BE(0) === 0x89504e47 && hode.toString("latin1", 12, 16) === "IHDR") {
      return gyldig(hode.readUInt32BE(16), hode.readUInt32BE(20));
    }
    if (hode.length >= 10 && hode.toString("latin1", 0, 4) === "GIF8") return gyldig(hode.readUInt16LE(6), hode.readUInt16LE(8));
    if (hode.length >= 26 && hode.toString("latin1", 0, 2) === "BM") return gyldig(Math.abs(hode.readInt32LE(18)), Math.abs(hode.readInt32LE(22)));
    if (hode.length >= 30 && hode.toString("latin1", 0, 4) === "RIFF" && hode.toString("latin1", 8, 12) === "WEBP") return webpMaal(hode);
    if (hode.length >= 4 && hode[0] === 0xff && hode[1] === 0xd8) return jpegMaal(fd, storrelse);
  } catch {}
  return undefined;
}

function webpMaal(h: Buffer): Bildemaal | undefined {
  const type = h.toString("latin1", 12, 16);
  if (type === "VP8X") return gyldig(1 + h.readUIntLE(24, 3), 1 + h.readUIntLE(27, 3));
  if (type === "VP8L" && h[20] === 0x2f) {
    const b = h.readUInt32LE(21);
    return gyldig(1 + (b & 0x3fff), 1 + ((b >> 14) & 0x3fff));
  }
  if (type === "VP8 " && h.readUIntBE(23, 3) === 0x9d012a) return gyldig(h.readUInt16LE(26) & 0x3fff, h.readUInt16LE(28) & 0x3fff);
  return undefined;
}

/** Går gjennom segmentene til første SOF-markør (EXIF kan ligge foran, så hodet kan være langt). */
function jpegMaal(fd: number, storrelse: number): Bildemaal | undefined {
  let pos = 2;
  for (let i = 0; i < 200 && pos + 9 < storrelse && pos < 4 * 1024 * 1024; i++) {
    const m = les(fd, pos, 10);
    if (m.length < 4 || m[0] !== 0xff) return undefined;
    const markor = m[1]!;
    if (markor === 0xff) {
      pos += 1;
      continue;
    }
    // SOF0–SOF15, men ikke DHT (C4), JPG (C8) eller DAC (CC).
    if (markor >= 0xc0 && markor <= 0xcf && markor !== 0xc4 && markor !== 0xc8 && markor !== 0xcc) {
      if (m.length < 9) return undefined;
      return gyldig(m.readUInt16BE(7), m.readUInt16BE(5));
    }
    if (markor === 0xd9 || markor === 0xda) return undefined;
    pos += 2 + m.readUInt16BE(2);
  }
  return undefined;
}

/** Tall i SVG-lengder: px eller uten enhet, og pt, pc, mm, cm og in omregnet til px. Prosent og em gir undefined. */
function svgLengde(v: string | undefined): number | undefined {
  const m = /^\s*([0-9]*\.?[0-9]+(?:e[+-]?\d+)?)\s*(px|pt|pc|mm|cm|in)?\s*$/i.exec(v ?? "");
  if (!m) return undefined;
  const tall = Number(m[1]);
  const faktor: Record<string, number> = { px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 };
  return tall * (faktor[(m[2] ?? "px").toLowerCase()] ?? 1);
}

/** width og height på rotelementet, eller viewBox. Bare én av width og height: den andre etter forholdet i viewBox. */
export function svgMaal(tekst: string): Bildemaal | undefined {
  const rot = /<svg\b([^>]*)>/i.exec(tekst.replace(/<!--[\s\S]*?-->/g, ""))?.[1];
  if (rot === undefined) return undefined;
  const attr = (navn: string) => new RegExp(`(?:^|\\s)${navn}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(rot)?.slice(1).find((x) => x !== undefined);
  const b = svgLengde(attr("width"));
  const h = svgLengde(attr("height"));
  const vb = attr("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  const vbOk = vb && vb.length === 4 && vb.every(Number.isFinite) && vb[2]! > 0 && vb[3]! > 0;
  if (b && h) return gyldig(b, h);
  if (vbOk) {
    const [, , vbb, vbh] = vb as [number, number, number, number];
    if (b) return gyldig(b, (b * vbh) / vbb);
    if (h) return gyldig((h * vbb) / vbh, h);
    return gyldig(vbb, vbh);
  }
  return undefined;
}
