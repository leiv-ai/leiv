/*
 * Handlingene på bilder og filkort i svaret: Åpne og Vis i Finder (bare i
 * skrivebordsappen), Kopier sti og Kopier bilde. «Last ned» er en vanlig lenke med `download` til den signerte
 * adressen: i appen legger hovedprosessen kopien i Nedlastinger og varsler siden (Nedlastingsmelding.tsx viser meldingen).
 */
import { apneFil } from "../../../filvisning/klient";
import type { Apnehandling, Filinfo } from "../../../filvisning/typer";

/** Samme regler som panelet: «Åpne» og «Vis i Finder» finnes bare i skrivebordsappen. */
export { iAppen, visIMappeTekst } from "../../../filvisning/handlinger";

/** Åpner filen i standardprogrammet, eller viser den i mappen, via serveren og skrivebordsappen. */
export async function apneIProgram(oktId: string | undefined, info: Filinfo, handling: Apnehandling): Promise<void> {
  if (!oktId) return;
  try {
    await apneFil(oktId, { sti: info.sti, rot: info.rot, handling });
  } catch (e) {
    console.warn("Kunne ikke åpne filen", e);
  }
}

/** Kopierer tekst til utklippstavlen. Gir false når det ikke gikk. */
export async function kopierTekst(tekst: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(tekst);
    return true;
  } catch {
    return false;
  }
}

/** PNG av et bilde (SVG, JPEG og WebP tegnes på et lerret først, fordi utklippstavlen bare tar PNG). */
async function somPng(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob;
  const url = URL.createObjectURL(blob);
  try {
    const bilde = new Image();
    bilde.src = url;
    await bilde.decode();
    const lerret = document.createElement("canvas");
    lerret.width = bilde.naturalWidth || 1200;
    lerret.height = bilde.naturalHeight || 800;
    const ctx = lerret.getContext("2d");
    if (!ctx) throw new Error("Ingen tegneflate");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, lerret.width, lerret.height);
    ctx.drawImage(bilde, 0, 0, lerret.width, lerret.height);
    return await new Promise<Blob>((ok, feil) => lerret.toBlob((b) => (b ? ok(b) : feil(new Error("Ingen PNG"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** «Kopier bilde»: legger bildet på utklippstavlen som PNG. Gir false når det ikke gikk. */
export async function kopierBilde(info: Filinfo): Promise<boolean> {
  try {
    if (typeof ClipboardItem === "undefined") return false;
    // ClipboardItem med et løfte holder brukerens klikk «aktivt» i Safari mens bildet hentes.
    const png = fetch(info.url, { credentials: "omit" })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`Feil ${r.status}`))))
      .then(somPng);
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    return true;
  } catch {
    return false;
  }
}
