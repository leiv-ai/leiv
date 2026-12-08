/*
 * Deler som figurkortet og HTML-kortet har felles: foten (et filkort med «Vis» og
 * knappene), kilden med farger, «Kopier bilde» fra en PNG-adresse og «Lagre bilde» av en ramme i skrivebordsappen.
 */
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { delILinjer, escapeHtml, fargeleggNaa, lastFarger, type Fargelegg } from "../../../filvisning/farger";
import { ikonklasse, visningsnavn } from "../../../filvisning/filtyper";
import { useFilvisning } from "../../../filvisning/kontekst";
import type { Filinfo } from "../../../filvisning/typer";
import { skrivebord } from "../../../skrivebord";

/* ---------- Foten ---------- */

export function Kortfot({ info, meta, children }: { info: Filinfo; meta: string; children?: ReactNode }) {
  const fv = useFilvisning();
  const metaId = useId();
  const ikon = ikonklasse(info.navn);
  const navn = visningsnavn(info.navn);
  const vises = Boolean(fv.vises && fv.vises.rot === info.rot && fv.vises.sti === info.sti);
  return (
    <div className={`svar-filkort svar-kortfot${vises ? " vises" : ""}`}>
      <button type="button" className="svar-filkort-vis" aria-label={`Vis ${navn}`} aria-describedby={metaId} title={visningsnavn(info.sti)} onClick={() => fv.vis(info)} />
      <span className={`filtype ${ikon.klasse}`} aria-hidden="true">
        {ikon.kort}
      </span>
      <span className="svar-filkort-tekst">
        <span className="svar-filkort-navn">{navn}</span>
        <span className="svar-filkort-meta" id={metaId}>
          {meta}
        </span>
      </span>
      <span className="svar-filkort-status" aria-hidden="true">
        {vises ? "Vises" : "Vis"}
      </span>
      {children}
    </div>
  );
}

/* ---------- Kilden med farger ---------- */

/** Farger fra highlight.js (lastes når de trengs). Undefined til de er lastet. */
export function useFarger(): Fargelegg | undefined {
  const [f, settF] = useState<Fargelegg | undefined>(() => fargeleggNaa());
  useEffect(() => {
    if (f) return;
    let aktiv = true;
    lastFarger()
      .then((ny) => aktiv && settF(() => ny))
      .catch(() => {});
    return () => {
      aktiv = false;
    };
  }, [f]);
  return f;
}

/**
 * Kilden som kode med farger, som i panelet (highlight.js escaper teksten). `linjer` viser bare de første linjene.
 * Teksten er aldri HTML i Leivs side: den står som tekst i <pre>.
 */
export function Kildeutdrag({ tekst, sprak, linjer, etikett, klasse = "" }: { tekst: string; sprak: string; linjer?: number; etikett: string; klasse?: string }) {
  const farge = useFarger();
  const html = useMemo(() => {
    const alle = tekst.replace(/\r\n?/g, "\n").split("\n");
    const vist = (linjer ? alle.slice(0, linjer) : alle.slice(0, 2000)).map((l) => l.slice(0, 400));
    const farget = farge && tekst.length < 200_000 ? farge(vist.join("\n"), sprak) : undefined;
    const deler = farget !== undefined ? delILinjer(farget) : vist.map(escapeHtml);
    return vist.map((_, i) => `<span class="svar-kilde-l">${deler[i] ?? ""}</span>`).join("\n");
  }, [tekst, sprak, linjer, farge]);
  return (
    <pre
      className={`svar-kilde${farge ? " hljs" : ""}${klasse ? ` ${klasse}` : ""}`}
      tabIndex={linjer ? -1 : 0}
      aria-label={etikett}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/* ---------- Utklippstavlen og «Lagre bilde» ---------- */

/** «Kopier bilde» fra en PNG-adresse (hentes uten nøkkel). Gir false når det ikke gikk. */
export async function kopierPng(adresse: Promise<string>): Promise<boolean> {
  try {
    if (typeof ClipboardItem === "undefined") return false;
    // ClipboardItem med et løfte holder brukerens klikk «aktivt» mens bildet lages og hentes.
    const png = adresse
      .then((url) => fetch(url, { credentials: "omit" }))
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`Feil ${r.status}`))))
      .then((b) => (b.type === "image/png" ? b : new Blob([b], { type: "image/png" })));
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    return true;
  } catch {
    return false;
  }
}

interface Bildebro {
  lagreBildeAvRamme?(rekt: { x: number; y: number; bredde: number; hoyde: number }, navn: string): Promise<{ ok: boolean; feil?: string }>;
}

/** Finnes «Lagre bilde» (bare i skrivebordsappen)? */
export const kanLagreBilde = () => typeof (skrivebord() as Bildebro | undefined)?.lagreBildeAvRamme === "function";

/**
 * «Lagre bilde» av en HTML-side (bare i appen): hovedprosessen tar et skjermbilde av rektangelet der rammen står og
 * lagrer det i Nedlastinger. Rammen er ikke med i flyten.
 */
export async function lagreBildeAv(el: Element | null, navn: string): Promise<boolean> {
  const bro = skrivebord() as Bildebro | undefined;
  if (!el || !bro?.lagreBildeAvRamme) return false;
  const r = el.getBoundingClientRect();
  try {
    const svar = await bro.lagreBildeAvRamme({ x: Math.round(r.left), y: Math.round(r.top), bredde: Math.round(r.width), hoyde: Math.round(r.height) }, navn);
    return svar.ok;
  } catch {
    return false;
  }
}
