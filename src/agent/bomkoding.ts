/**
 * Tekst i UTF-16 og UTF-32 med BOM. Samme dekoding i personvernsjekken (src/agent/personvern.ts), i `les_fil`
 * (`lesDokument` i src/agent/dokumenter.ts) og i `les_tabell` (src/figur/tabell.ts). Uten andre avhengigheter, så
 * figurbarnet kan bruke den.
 */

/** Kodingene Leiv kjenner igjen på BOM-en i starten av en fil. */
export type Bomkoding = "utf-32le" | "utf-32be" | "utf-16le" | "utf-16be";

/**
 * Kodingen BOM-en i starten av `data` viser til, eller undefined uten BOM. UTF-32 sjekkes først: BOM-en for UTF-32LE
 * (FF FE 00 00) begynner med BOM-en for UTF-16LE (FF FE).
 */
export function kodingFraBom(data: Uint8Array): Bomkoding | undefined {
  if (data.length >= 4 && data[0] === 0xff && data[1] === 0xfe && data[2] === 0 && data[3] === 0) return "utf-32le";
  if (data.length >= 4 && data[0] === 0 && data[1] === 0 && data[2] === 0xfe && data[3] === 0xff) return "utf-32be";
  if (data.length >= 2 && data[0] === 0xff && data[1] === 0xfe) return "utf-16le";
  if (data.length >= 2 && data[0] === 0xfe && data[1] === 0xff) return "utf-16be";
  return undefined;
}

/**
 * Tekst i UTF-16 eller UTF-32 dekodet, uten BOM-tegnet. `start` er posisjonen i fila til den første byten i `data` (når
 * slutten av en fil er lest), så dekodingen begynner på et helt tegn. Ugyldige tegn blir U+FFFD.
 */
export function dekodBom(data: Uint8Array, koding: Bomkoding, start = 0): string {
  const bredde = koding.startsWith("utf-32") ? 4 : 2;
  const fra = (bredde - (start % bredde)) % bredde;
  const del = data.subarray(fra, fra + Math.floor((data.length - fra) / bredde) * bredde);
  // TextDecoder tar bort BOM-tegnet.
  if (bredde === 2) return new TextDecoder(koding).decode(del);
  const visning = new DataView(del.buffer, del.byteOffset, del.byteLength);
  let tekst = "";
  for (let i = 0; i < del.length; i += 4) {
    const kode = visning.getUint32(i, koding === "utf-32le");
    if (i === 0 && start === 0 && kode === 0xfeff) continue;
    tekst += kode > 0x10ffff || (kode >= 0xd800 && kode <= 0xdfff) ? "�" : String.fromCodePoint(kode);
  }
  return tekst;
}

/**
 * Teksten i en fil med BOM for UTF-16 eller UTF-32, slik `les_fil` og `les_tabell` leser den. Undefined uten BOM, og når
 * teksten har NUL eller ugyldige tegn: da er fila ikke vanlig tekst i den kodingen (for eksempel en binær fil som
 * tilfeldigvis begynner med de samme bytene).
 */
export function bomtekst(data: Uint8Array): string | undefined {
  const koding = kodingFraBom(data);
  if (!koding) return undefined;
  const tekst = dekodBom(data, koding);
  return /[\u0000�]/.test(tekst) ? undefined : tekst;
}

/** Teksten kodet i `koding`, med BOM foran, så en fil som er endret, beholder kodingen den hadde (`rediger_fil`). */
export function kodMedBom(tekst: string, koding: Bomkoding): Uint8Array {
  const punkter = [..."﻿" + tekst].map((c) => c.codePointAt(0)!);
  if (koding.startsWith("utf-32")) {
    const ut = new Uint8Array(punkter.length * 4);
    const v = new DataView(ut.buffer);
    punkter.forEach((p, i) => v.setUint32(i * 4, p, koding === "utf-32le"));
    return ut;
  }
  const enheter: number[] = [];
  for (const p of punkter) {
    if (p > 0xffff) enheter.push(0xd800 + ((p - 0x10000) >> 10), 0xdc00 + ((p - 0x10000) & 0x3ff));
    else enheter.push(p);
  }
  const ut = new Uint8Array(enheter.length * 2);
  const v = new DataView(ut.buffer);
  enheter.forEach((e, i) => v.setUint16(i * 2, e, koding === "utf-16le"));
  return ut;
}
