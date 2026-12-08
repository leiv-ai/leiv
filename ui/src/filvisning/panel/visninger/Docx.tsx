/*
 * Word i panelet.
 * - «Lesevisning» med docx-preview på en side på høyst 720 px. Teksten følger temaet, og bildene får hvit bakgrunn.
 * - Når LibreOffice finnes: segmentet «Lesevisning | Sidevisning», der Sidevisning er PDF-en fra LibreOffice.
 * - docx-preview får trygge valg (ingen altChunk, ikke eksperimentelt). Etterpå fjernes `href` fra lenker som ikke er
 *   http, https, mailto eller #, og eksterne lenker åpnes med `apneEksternt`, aldri ved å navigere bort fra Leiv.
 *   Sidens CSP stopper skript og inline-hendelser uansett (teknikk 2.4).
 * - Bildene får alt-teksten fra Word (`wp:docPr/@descr`), ellers `alt=""` (docxalt.ts).
 */
import { useEffect, useRef, useState } from "react";
import { apneEksternt } from "../../../skrivebord";
import { antallTekst, endelse, visningsnavn } from "../../filtyper";
import { forhandsvis } from "../../klient";
import { filvisningsstatus } from "../../lysbilder";
import type { Filvisningsstatus, Forhandsvisning } from "../../typer";
import { Henter, Kontrollrad, Segment, Tilstandslinje, useBytes, useRulling, type Visningsprops } from "../felles";
import { forStorTekst, tryggLenke } from "../hjelpere";
import { PdfRamme } from "./Pdf";
import { sjekkZip } from "../zipgrense";
import { merkBilder, settAltTekst } from "../docxalt";

export const LESEVISNING_TITTEL = "Lesevisning – utseendet kan avvike fra Word";
const MAKS_BYTES = 50 * 1024 * 1024;

/** Valgene til docx-preview (trygge, se øverst). */
const DOCX_VALG = {
  inWrapper: true,
  ignoreWidth: true,
  ignoreHeight: true,
  breakPages: false,
  experimental: false,
  renderAltChunks: false,
  ignoreLastRenderedPageBreak: true,
  useBase64URL: true,
  renderComments: false,
  renderChanges: false,
  className: "docx",
};


/**
 * Stilene docx-preview lager (`<style>` med stilnavn og verdier fra dokumentet), avgrenset til dokumentet.
 *
 * docx-preview setter stilnavn og verdier fra Word-filen rett inn i CSS-teksten (bare mellomrom og punktum gjøres om).
 * Et stilnavn som «x{}body{…}» gir da en regel for hele Leiv: et dokument i arbeidsmappen kunne skjult eller endret
 * godkjenningskortene, eller byttet skriften i hele grensesnittet, mens det sto åpent i Filer. Her tolker nettleseren
 * stilarket først, og hver regel legges inn igjen inne i `omfang { … }` (CSS-nesting). Da gjelder den bare elementer
 * inne i dokumentet. Regler med `&` (som kunne nådd `omfang` selv og søsknene), @font-face (en skrift med samme navn
 * som Leivs ville gjelde overalt), @import, @keyframes og andre globale regler tas ikke med. Mangler støtten i
 * nettleseren, fjernes stilene (dokumentet vises uten dem).
 */
export function avgrensStiler(rot: ParentNode, omfang: string): void {
  const kanNoste = typeof CSSStyleSheet === "function" && typeof CSS !== "undefined" && CSS.supports?.("selector(&)");
  for (const el of rot.querySelectorAll("style")) {
    if (!kanNoste) {
      el.remove();
      continue;
    }
    const ark = new CSSStyleSheet();
    try {
      ark.replaceSync(el.textContent ?? "");
    } catch {
      el.remove();
      continue;
    }
    el.textContent = [...ark.cssRules]
      .filter(tillattRegel)
      .map((r) => `${omfang} {\n${r.cssText}\n}`)
      .join("\n");
  }
}

/** Vanlige regler og @media med vanlige regler inni, uten `&`. */
function tillattRegel(r: CSSRule): boolean {
  if (r instanceof CSSStyleRule) return !r.selectorText.includes("&") && [...r.cssRules].every(tillattRegel);
  if (r instanceof CSSMediaRule) return [...r.cssRules].every(tillattRegel);
  return false;
}

/** Fjerner `href` fra lenker som ikke er trygge (javascript:, file:, relative …). */
export function rensLenker(rot: ParentNode): number {
  let fjernet = 0;
  for (const a of rot.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href") ?? "";
    if (!tryggLenke(href)) {
      a.removeAttribute("href");
      fjernet++;
    }
  }
  return fjernet;
}

type Modus = "les" | "side";

function useSidevisning(oktId: string, sti: string, rot: string, versjon: string, aktiv: boolean) {
  const [f, settF] = useState<{ versjon: string; fv?: Forhandsvisning; feil?: boolean; lager?: boolean }>({ versjon: "" });
  useEffect(() => {
    if (!aktiv) return;
    const k = new AbortController();
    settF((g) => ({ ...g, lager: true, feil: false }));
    forhandsvis(
      oktId,
      { sti, rot, sider: "ingen" },
      (h) => {
        if (h.type === "klar") settF({ versjon, fv: h.forhandsvisning });
        else if (h.type === "feil") settF((g) => ({ ...g, lager: false, feil: true }));
      },
      k.signal,
    ).catch(() => !k.signal.aborted && settF((g) => ({ ...g, lager: false, feil: true })));
    return () => k.abort();
  }, [oktId, sti, rot, versjon, aktiv]);
  return f;
}

function Lesevisning({ info, last, posisjon, settPosisjon, feilet }: Pick<Visningsprops, "info" | "last" | "posisjon" | "settPosisjon" | "feilet">) {
  const bytes = useBytes(info, last);
  const flate = useRef<HTMLDivElement>(null);
  const rull = useRef<HTMLDivElement>(null);
  const [tegnet, settTegnet] = useState(false);
  const [feil, settFeil] = useState(false);

  useEffect(() => {
    if (bytes.status !== "klar" || !flate.current) return;
    let aktiv = true;
    const mal = flate.current;
    // Tegnes i en ny beholder og byttes inn når den er ferdig, så det gamle står til det nye er klart.
    const ny = document.createElement("div");
    // Grensene for utpakket størrelse sjekkes før docx-preview pakker ut filen (en zip-bombe krasjet ellers fanen).
    void sjekkZip(bytes.verdi)
      .then(() => import("docx-preview"))
      .then(async (m) => {
        // Som renderAsync, men med XML-en tatt vare på (keepOrigin), så bildene kan få alt-teksten fra Word.
        const dokument = await m.parseAsync(bytes.verdi, { ...DOCX_VALG, keepOrigin: true } as Parameters<typeof m.parseAsync>[1]);
        const alt = merkBilder(dokument);
        ny.replaceChildren(...(await m.renderDocument(dokument, DOCX_VALG)));
        return alt;
      })
      .then((alt) => {
        if (!aktiv) return;
        settAltTekst(ny, alt);
        rensLenker(ny);
        avgrensStiler(ny, ".fv-docx");
        mal.replaceChildren(...ny.childNodes);
        settTegnet(true);
      })
      .catch(() => {
        if (!aktiv) return;
        settFeil(true);
        feilet();
      });
    return () => {
      aktiv = false;
    };
  }, [bytes, feilet]);

  useEffect(() => {
    if (bytes.status === "feil") feilet();
  }, [bytes.status, feilet]);
  useRulling(rull, posisjon, settPosisjon, tegnet);

  // Eksterne lenker åpnes i nettleseren (https), aldri i Leivs vindu.
  const klikk = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a");
    if (!a) return;
    const href = a.getAttribute("href") ?? "";
    if (href.startsWith("#")) return;
    e.preventDefault();
    if (/^https:/i.test(href)) apneEksternt(href);
  };

  if (feil || bytes.status === "feil") return <Tilstandslinje tekst="Kunne ikke vise filen" />;
  return (
    // tabIndex: et dokument uten lenker har ellers ingenting som kan få fokus, og kan ikke rulles med tastaturet.
    <div className="fv-docx-rull" ref={rull} tabIndex={0} role="region" aria-label={visningsnavn(info.navn)}>
      {!tegnet && <Henter />}
      <div ref={flate} className="fv-docx" onClick={klikk} />
    </div>
  );
}

export default function Docx(p: Visningsprops) {
  const { info, oktId, settMeta } = p;
  const erDocx = endelse(info.navn) === "docx";
  const [status, settStatus] = useState<Filvisningsstatus | null>(null);
  const [modus, settModus] = useState<Modus | null>(null);
  useEffect(() => {
    let aktiv = true;
    void filvisningsstatus().then((s) => aktiv && settStatus(s));
    return () => {
      aktiv = false;
    };
  }, []);
  const lo = Boolean(status?.libreoffice);
  const valgt: Modus = modus ?? (erDocx ? "les" : "side");
  const side = useSidevisning(oktId, info.sti, info.rot, info.versjon, valgt === "side" && lo);

  useEffect(() => {
    if (valgt === "les") settMeta({ tittel: LESEVISNING_TITTEL });
    else settMeta({ saeregent: side.fv?.sider ? antallTekst("docx", side.fv.sider) : undefined });
  }, [valgt, side.fv, settMeta]);

  if (info.storrelse > MAKS_BYTES && valgt === "les") return <Tilstandslinje tekst={forStorTekst(info.storrelse)} />;
  if (!status) return <Henter />;
  if (!erDocx && !lo) return <Tilstandslinje tekst="Kan ikke vises her" />;

  return (
    <div className="fv-docxvisning">
      {lo && erDocx && (
        <Kontrollrad>
          <Segment
            etikett="Visning"
            valg={[
              ["les", "Lesevisning"],
              ["side", "Sidevisning"],
            ]}
            verdi={valgt}
            sett={settModus}
          />
        </Kontrollrad>
      )}
      {valgt === "les" ? (
        <Lesevisning {...p} />
      ) : side.fv?.pdf ? (
        <div className="fv-pdfvisning">
          <PdfRamme url={side.fv.pdf.url} side={p.posisjon.side} tittel={visningsnavn(info.navn)} />
        </div>
      ) : side.feil ? (
        <Tilstandslinje tekst="Kunne ikke vise filen" />
      ) : (
        <Tilstandslinje spinner tekst="Lager forhåndsvisning …" />
      )}
    </div>
  );
}
