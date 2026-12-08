/*
 * Kode og tekst i panelet: IBM Plex Mono 12.5 px, linjehøyde 1.65,
 * linjenumre i en dempet renne (aria-hidden) og farger fra farger.ts. «Bryt linjer» er av for kode og på for tekst og
 * logg (og på mobil). Bare lesing.
 *
 * Grenser: over 1 MB hentes de første 1 MB, over 10 000 linjer vises de første 10 000, og farger bare under 200 kB.
 * Linjene som ble endret siden forrige versjon, er svakt markert til brukeren ruller eller klikker i filen.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { delILinjer, escapeHtml, fargeleggNaa, lastFarger, sprakNavn, type Fargelegg } from "../../farger";
import { formaterTall, typenavn, visningsnavn } from "../../filtyper";
import { Henter, Kontrollrad, Tilstandslinje, useRulling, useTekst, type Visningsprops } from "../felles";
import { MAKS_FARGER_BYTES, MAKS_LINJER, endredeLinjer, somLinjer } from "../hjelpere";

export default function Kode({
  info,
  posisjon,
  settPosisjon,
  settMeta,
  last,
  mobil,
  feilet,
  sprak: gittSprak,
  foran,
  etter,
}: Visningsprops & {
  sprak?: string;
  /** Først i raden for kontroller (segmentet til figurer og HTML), så hver visning har én rad. */
  foran?: React.ReactNode;
  /** Sist i raden («Bare i appen»). */
  etter?: React.ReactNode;
}) {
  const tekst = useTekst(info, last);
  const sprak = sprakNavn(gittSprak ?? info.sprak);
  const erTekst = info.visning === "tekst" || !sprak;
  const [bryt, settBryt] = useState(() => mobil || erTekst);
  const [farge, settFarge] = useState<Fargelegg | undefined>(() => fargeleggNaa());
  const rull = useRef<HTMLDivElement>(null);
  const forrige = useRef<{ url: string; linjer: string[] } | null>(null);
  const [endret, settEndret] = useState<Set<number>>(() => new Set());

  const klar = tekst.status === "klar" ? tekst : undefined;
  const alle = useMemo(() => (klar ? somLinjer(klar.verdi.tekst) : []), [klar]);
  const linjer = alle.length > MAKS_LINJER ? alle.slice(0, MAKS_LINJER) : alle;
  const avkortet = alle.length > MAKS_LINJER || Boolean(klar?.verdi.avkortet);
  const medFarger = Boolean(sprak && info.storrelse < MAKS_FARGER_BYTES);

  useEffect(() => {
    if (!medFarger || farge) return;
    let aktiv = true;
    lastFarger()
      .then((f) => aktiv && settFarge(() => f))
      .catch(() => {});
    return () => {
      aktiv = false;
    };
  }, [medFarger, farge]);

  // Endrede linjer: sammenlign med forrige versjon av samme fil.
  useEffect(() => {
    if (!klar) return;
    if (forrige.current && forrige.current.url !== klar.url) settEndret(endredeLinjer(forrige.current.linjer, linjer));
    forrige.current = { url: klar.url, linjer };
    // Bare når en ny versjon er hentet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [klar?.url]);

  useEffect(() => {
    // En avkortet fil har flere linjer enn de som vises. Metalinjen sier det med en gang, ikke bare nederst i filen.
    if (klar) settMeta({ saeregent: avkortet ? `Viser de første ${formaterTall(linjer.length)} linjene` : `${formaterTall(linjer.length)} ${linjer.length === 1 ? "linje" : "linjer"}` });
  }, [klar, linjer.length, avkortet, settMeta]);
  useEffect(() => {
    if (tekst.status === "feil") feilet();
  }, [tekst.status, feilet]);

  useRulling(rull, posisjon, settPosisjon, Boolean(klar));
  // Markeringen av endrede linjer forsvinner når brukeren ruller eller klikker i filen.
  useEffect(() => {
    const e = rull.current;
    if (!e || !endret.size) return;
    const fjern = () => settEndret(new Set());
    const t = setTimeout(() => {
      e.addEventListener("scroll", fjern, { once: true, passive: true });
      e.addEventListener("pointerdown", fjern, { once: true });
    }, 300);
    return () => {
      clearTimeout(t);
      e.removeEventListener("scroll", fjern);
      e.removeEventListener("pointerdown", fjern);
    };
  }, [endret]);

  const html = useMemo(() => {
    if (!klar) return "";
    const farget = medFarger && farge && sprak ? farge(linjer.join("\n"), sprak) : undefined;
    const deler = farget !== undefined ? delILinjer(farget) : linjer.map(escapeHtml);
    let ut = "";
    for (let i = 0; i < linjer.length; i++) {
      ut += `<span class="fv-kode-l${endret.has(i) ? " endret" : ""}"><span class="fv-kode-nr" aria-hidden="true">${i + 1}</span><span class="fv-kode-t">${deler[i] ?? ""}</span></span>`;
    }
    return ut;
  }, [klar, linjer, medFarger, farge, sprak, endret]);

  if (tekst.status === "henter") return <Henter />;
  if (tekst.status === "feil") return <Tilstandslinje tekst="Kunne ikke vise filen" />;

  const siffer = String(linjer.length).length;
  const etikett = `${visningsnavn(info.navn)}, ${typenavn(info.navn)}, ${formaterTall(linjer.length)} ${linjer.length === 1 ? "linje" : "linjer"}`;
  return (
    <div className="fv-kodevisning">
      <Kontrollrad>
        {foran}
        <label className="bryter-ramme fv-bryt">
          <button type="button" role="switch" className="bryter" aria-checked={bryt} onClick={() => settBryt(!bryt)} />
          Bryt linjer
        </label>
        {etter}
      </Kontrollrad>
      <div className="fv-kode-rull" ref={rull}>
        <pre
          className={`fv-kode${bryt ? " bryt" : ""}${medFarger && farge ? " hljs" : ""}`}
          tabIndex={0}
          aria-label={etikett}
          style={{ "--fv-nr-bredde": `${Math.max(2, siffer)}ch` } as React.CSSProperties}
          dangerouslySetInnerHTML={{ __html: html }}
        />
        {avkortet && <p className="fv-avkortet">Viser de første {formaterTall(linjer.length)} linjene</p>}
      </div>
    </div>
  );
}
