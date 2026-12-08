/*
 * PDF i panelet: Chromiums egen PDF-visning i en <iframe>, uten `sandbox`-
 * attributt (det stopper visningen). Filsvaret har selv `CSP: sandbox`. Søk, markering og zoom følger med. Høyden
 * fyller panelet. Antall sider kommer fra forhåndsvisningen på serveren når den finnes.
 *
 * Skript i PDF-en: PDF-visningen i skrivebordsappen har ingen skriptmotor. En vanlig nettleser kan derimot kjøre skript i
 * PDF-en (for eksempel vise en dialog over Leiv). I nettleseren viser panelet derfor bilder av sidene, som Leiv lager med
 * pdf.js uten å kjøre skript, når Leiv kan lage dem. Nettleserens egen PDF-visning (med søk og markering) er et valg, og
 * den brukes når Leiv ikke kan lage bilder.
 */
import { useEffect, useState } from "react";
import { skrivebord } from "../../../skrivebord";
import { antallTekst, visningsnavn } from "../../filtyper";
import { forhandsvis } from "../../klient";
import { filvisningsstatus } from "../../lysbilder";
import type { Filinfo, Filvisningsstatus, Forhandsvisning } from "../../typer";
import { Henter, Kontrollrad, Segment, Tilstandslinje, type Visningsprops } from "../felles";

/** Panelet viser bilder av sidene i stedet for nettleserens PDF-visning (bare utenfor skrivebordsappen). */
export function sidebilderForPdf(app: unknown = skrivebord()): boolean {
  return !app;
}

/** Adressen med side og bredde: `#page=4&view=FitH`. */
export function pdfAdresse(url: string, side?: number): string {
  return `${url}#page=${Math.max(1, Math.round(side ?? 1))}&view=FitH`;
}

/** Antall sider, fra serveren (`sider: "ingen"`). Undefined når det ikke kan regnes ut. */
function useAntallSider(oktId: string, info: Filinfo): number | undefined {
  const [n, settN] = useState<number | undefined>();
  useEffect(() => {
    const k = new AbortController();
    forhandsvis(oktId, { sti: info.sti, rot: info.rot, sider: "ingen" }, (h) => h.type === "klar" && settN(h.forhandsvisning.sider), k.signal).catch(() => {});
    return () => k.abort();
  }, [oktId, info.sti, info.rot, info.versjon]);
  return n;
}

export function PdfRamme({ url, side, tittel }: { url: string; side?: number; tittel: string }) {
  return <iframe className="fv-pdf" src={pdfAdresse(url, side)} title={tittel} />;
}

function PdfVisning({ info, oktId, posisjon, settMeta }: Visningsprops) {
  const sider = useAntallSider(oktId, info);
  useEffect(() => {
    settMeta({ saeregent: sider ? antallTekst("pdf", sider) : undefined });
  }, [sider, settMeta]);
  return (
    <div className="fv-pdfvisning">
      <PdfRamme url={info.url} side={posisjon.side} tittel={visningsnavn(info.navn)} />
    </div>
  );
}

type Sidetilstand = { tilstand: "henter"; ferdig?: number; av?: number } | { tilstand: "klar"; fv: Forhandsvisning } | { tilstand: "feil" };

/** Bilder av alle sidene (høyst de 100 første) fra forhåndsvisningen på serveren. */
function useSidebilder(oktId: string, info: Filinfo, pa: boolean): Sidetilstand {
  const [t, settT] = useState<Sidetilstand>({ tilstand: "henter" });
  useEffect(() => {
    if (!pa) return;
    settT({ tilstand: "henter" });
    const k = new AbortController();
    forhandsvis(
      oktId,
      { sti: info.sti, rot: info.rot, sider: "alle" },
      (h) => {
        if (h.type === "fremdrift") settT({ tilstand: "henter", ferdig: h.ferdig, av: h.av });
        else if (h.type === "klar") settT({ tilstand: "klar", fv: h.forhandsvisning });
        else settT({ tilstand: "feil" });
      },
      k.signal,
    ).catch(() => !k.signal.aborted && settT({ tilstand: "feil" }));
    return () => k.abort();
  }, [oktId, info.sti, info.rot, info.versjon, pa]);
  return t;
}

function Sidebilder({ t, navn }: { t: Sidetilstand; navn: string }) {
  if (t.tilstand === "feil") return <Tilstandslinje tekst="Kunne ikke vise filen" />;
  if (t.tilstand === "henter") return t.av ? <Tilstandslinje spinner tekst={`Lager forhåndsvisning … ${t.ferdig ?? 0} av ${t.av}`} /> : <Henter />;
  const { bilder, sider } = t.fv;
  const mangler = bilder.length < sider || bilder.some((b) => !b);
  return (
    <div className="fv-pdfsider">
      {bilder.map((b, i) =>
        b ? <img key={i} className="fv-pdfside" src={b.url} width={b.bredde} height={b.hoyde} alt={`${navn}, side ${i + 1} av ${sider}`} loading="lazy" decoding="async" draggable={false} /> : null,
      )}
      {mangler && <Tilstandslinje dempet tekst="Resten av sidene vises i PDF-visning." />}
    </div>
  );
}

/** I en vanlig nettleser: bilder av sidene når Leiv kan lage dem, og nettleserens PDF-visning som valg. */
function PdfINettleser(p: Visningsprops) {
  const { info, oktId, posisjon, settMeta } = p;
  const [status, settStatus] = useState<Filvisningsstatus | undefined>();
  const [modus, settModus] = useState<"sider" | "pdf">("sider");
  useEffect(() => {
    let aktiv = true;
    void filvisningsstatus().then((s) => aktiv && settStatus(s));
    return () => {
      aktiv = false;
    };
  }, []);
  const bilder = Boolean(status?.rastrering);
  const t = useSidebilder(oktId, info, bilder && modus === "sider");
  const sider = t.tilstand === "klar" ? t.fv.sider : undefined;
  useEffect(() => {
    if (bilder && modus === "sider") settMeta({ saeregent: sider ? antallTekst("pdf", sider) : undefined });
  }, [bilder, modus, sider, settMeta]);

  if (!status) return <Henter />;
  if (!bilder) return <PdfVisning {...p} />;
  return (
    <div className="fv-docxvisning">
      <Kontrollrad>
        <Segment
          etikett="Visning"
          valg={[
            ["sider", "Bilder av sidene"],
            ["pdf", "PDF-visning"],
          ]}
          verdi={modus}
          sett={settModus}
        />
      </Kontrollrad>
      {modus === "sider" ? (
        <Sidebilder t={t} navn={visningsnavn(info.navn)} />
      ) : (
        <div className="fv-pdfvisning">
          <PdfRamme url={info.url} side={posisjon.side} tittel={visningsnavn(info.navn)} />
        </div>
      )}
    </div>
  );
}

export default function Pdf(p: Visningsprops) {
  return sidebilderForPdf() ? <PdfINettleser {...p} /> : <PdfVisning {...p} />;
}
