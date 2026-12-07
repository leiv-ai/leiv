/*
 * Fanen «Alle filer».
 * - Øverst «Søk i filene».
 * - «I denne samtalen»: filer som ble laget, endret eller lagt ved, nyeste først, med «Ny» eller «Endret».
 * - Arbeidsmappen (overskriften er mappenavnet): mapper først, så filer etter sist endret. Mapper foldes ut på stedet.
 * - Hver rad har ikon, navn og tid («14:32», «i går», «28. nov.»). Klikk viser filen i en ny fane.
 * - Sperrede filer vises aldri (serveren tar dem ikke med). Kan en fil i listen likevel ikke vises (en hardlenke, eller den
 *   er slettet siden), står grunnen under raden.
 */
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { api, type Filoppforing } from "../../api";
import { IkonMappe, IkonPil2, IkonSok } from "../../komponenter/Ikoner";
import { filnavn, ikonklasse, visningsnavn } from "../filtyper";
import { hentMappe } from "../klient";
import type { Filfeilkode, Mappeinnhold } from "../typer";
import { Henter } from "./felles";
import { filfeiltekst } from "./hjelpere";
import { tidTekst } from "./oppsett";

/** Svaret fra `vis`: om filen ble vist, og ellers hvorfor ikke (`feil` mangler når selve oppslaget mislyktes). */
export type Visresultat = { vist: true } | { vist: false; feil?: Filfeilkode };
type Vis = (sti: string) => Promise<Visresultat> | void;

/** En fil i samtalen (fra turene og vedleggene). */
export interface Samtalefil {
  sti: string;
  navn: string;
  endret: string;
  status?: "ny" | "endret";
}

const sisteLedd = (sti: string) => sti.split(/[\\/]/).filter(Boolean).pop() ?? sti;

function Filrad({ navn, tid, status, apne, innrykk = 0 }: { navn: string; tid?: string; status?: "ny" | "endret"; apne: () => Promise<Visresultat> | void; innrykk?: number }) {
  const ikon = ikonklasse(navn);
  const [melding, settMelding] = useState<string | undefined>();
  const klikk = () => {
    settMelding(undefined);
    void apne()?.then((r) => settMelding(r.vist ? undefined : filfeiltekst(r.feil)));
  };
  return (
    <li>
      <button type="button" className="fv-filrad" style={innrykk ? { paddingLeft: 10 + innrykk * 18 } : undefined} onClick={klikk} title={visningsnavn(navn)}>
        <span className={`filtype ${ikon.klasse}`} aria-hidden="true">
          {ikon.kort}
        </span>
        <span className="fv-filrad-navn">{visningsnavn(navn)}</span>
        {status && <span className="fv-status">{status === "ny" ? "Ny" : "Endret"}</span>}
        {tid && <span className="fv-filrad-tid">{tid}</span>}
      </button>
      {/* Skjermlesere får grunnen fra panelets kunngjøring (FilerPanel). */}
      {melding && (
        <p className="fv-filrad-melding" style={innrykk ? { paddingLeft: 42 + innrykk * 18 } : undefined}>
          {melding}
        </p>
      )}
    </li>
  );
}

function Mapperad({ navn, sti, oktId, innrykk, vis, versjon }: { navn: string; sti: string; oktId: string; innrykk: number; vis: Vis; versjon: number }) {
  const [apen, settApen] = useState(false);
  return (
    <li>
      <button type="button" className="fv-filrad mappe" style={{ paddingLeft: 10 + innrykk * 18 }} aria-expanded={apen} onClick={() => settApen(!apen)} title={visningsnavn(sti)}>
        <span className="fv-mappeikon" aria-hidden="true">
          <IkonMappe str={14} />
        </span>
        <span className="fv-filrad-navn">{visningsnavn(navn)}</span>
        <IkonPil2 str={14} className={`ikon fv-mappepil${apen ? " apen" : ""}`} />
      </button>
      {apen && <Mappeliste oktId={oktId} sti={sti} innrykk={innrykk + 1} vis={vis} versjon={versjon} />}
    </li>
  );
}

function sorterInnhold(m: Mappeinnhold): Mappeinnhold {
  const tid = (s: string) => Date.parse(s) || 0;
  return { ...m, mapper: [...m.mapper].sort((a, b) => a.navn.localeCompare(b.navn, "nb")), filer: [...m.filer].sort((a, b) => tid(b.endret) - tid(a.endret) || a.navn.localeCompare(b.navn, "nb")) };
}

function useMappe(oktId: string, sti: string, versjon: number) {
  const [m, settM] = useState<{ sti: string; innhold?: Mappeinnhold; feil?: boolean } | null>(null);
  useEffect(() => {
    let aktiv = true;
    hentMappe(oktId, sti).then(
      (innhold) => aktiv && settM({ sti, innhold: sorterInnhold(innhold) }),
      () => aktiv && settM((f) => (f?.sti === sti && f.innhold ? f : { sti, feil: true })),
    );
    return () => {
      aktiv = false;
    };
  }, [oktId, sti, versjon]);
  return m?.sti === sti ? m : null;
}

function Mappeliste({ oktId, sti, innrykk, vis, versjon }: { oktId: string; sti: string; innrykk: number; vis: Vis; versjon: number }) {
  const m = useMappe(oktId, sti, versjon);
  if (!m) return <div className="fv-alle-linje"><span className="spinner" aria-label="Henter" /></div>;
  if (m.feil || !m.innhold) return <p className="fv-alle-linje">Fant ikke mappen</p>;
  if (!m.innhold.mapper.length && !m.innhold.filer.length) return innrykk ? <p className="fv-alle-linje" style={{ paddingLeft: 10 + innrykk * 18 }}>Tom mappe</p> : null;
  return (
    <ul className="fv-filliste">
      {m.innhold.mapper.map((d) => (
        <Mapperad key={d.sti} navn={d.navn} sti={d.sti} oktId={oktId} innrykk={innrykk} vis={vis} versjon={versjon} />
      ))}
      {m.innhold.filer.map((f) => (
        <Filrad key={f.sti} navn={f.navn} tid={tidTekst(f.endret)} apne={() => vis(f.sti)} innrykk={innrykk} />
      ))}
    </ul>
  );
}

export function AlleFiler({
  oktId,
  arbeidsmappe,
  iSamtalen,
  vis,
  versjon,
}: {
  oktId: string;
  arbeidsmappe: string;
  iSamtalen: Samtalefil[];
  /** Viser filen (stien relativt til arbeidsmappen) i en ny fane. */
  vis: Vis;
  versjon: number;
}) {
  const [sok, settSok] = useState("");
  const [treff, settTreff] = useState<Filoppforing[] | null>(null);
  const rot = useMappe(oktId, "", versjon);
  const samtaleId = useId();
  const mappeId = useId();
  const q = sok.trim().toLocaleLowerCase("nb");

  // Søk i hele arbeidsmappen (serveren går gjennom mappen med grenser og sperrer).
  useEffect(() => {
    if (!q) {
      settTreff(null);
      return;
    }
    let aktiv = true;
    const t = setTimeout(() => {
      api
        .hent<{ filer: Filoppforing[] }>(`/filer?mappe=${encodeURIComponent(arbeidsmappe)}&sok=${encodeURIComponent(sok.trim())}&maks=30`)
        .then((r) => aktiv && settTreff(r.filer))
        .catch(() => aktiv && settTreff([]));
    }, 150);
    return () => {
      aktiv = false;
      clearTimeout(t);
    };
  }, [q, sok, arbeidsmappe]);

  const samtale = useMemo(() => {
    const tid = (s: string) => Date.parse(s) || 0;
    const sett = new Map<string, Samtalefil>();
    for (const f of [...iSamtalen].sort((a, b) => tid(b.endret) - tid(a.endret))) if (!sett.has(f.sti)) sett.set(f.sti, f);
    const liste = [...sett.values()];
    return q ? liste.filter((f) => f.navn.toLocaleLowerCase("nb").includes(q)) : liste;
  }, [iSamtalen, q]);

  const visSti = useCallback((sti: string) => vis(sti), [vis]);
  const tom = !q && !samtale.length && rot?.innhold && !rot.innhold.filer.length && !rot.innhold.mapper.length;
  const ingenTreff = q && treff !== null && !samtale.length && !treff.length;

  return (
    <div className="fv-alle">
      <label className="fv-sok">
        <IkonSok str={16} />
        <input type="search" className="fv-sok-felt" placeholder="Søk i filene" aria-label="Søk i filene" value={sok} onChange={(e) => settSok(e.target.value)} />
      </label>

      {tom ? (
        <p className="fv-alle-tom">Ingen filer ennå</p>
      ) : ingenTreff ? (
        <p className="fv-alle-tom">Ingen treff</p>
      ) : (
        <>
          {samtale.length > 0 && (
            <section aria-labelledby={samtaleId}>
              <h3 id={samtaleId} className="fv-alle-overskrift">
                I denne samtalen
              </h3>
              <ul className="fv-filliste">
                {samtale.map((f) => (
                  <Filrad key={f.sti} navn={f.navn} status={f.status} tid={tidTekst(f.endret)} apne={() => visSti(f.sti)} />
                ))}
              </ul>
            </section>
          )}
          <section aria-labelledby={mappeId}>
            <h3 id={mappeId} className="fv-alle-overskrift" title={visningsnavn(arbeidsmappe)}>
              {q ? "Treff" : visningsnavn(sisteLedd(arbeidsmappe))}
            </h3>
            {q ? (
              treff === null ? (
                <Henter />
              ) : (
                <ul className="fv-filliste">
                  {treff.map((f) => (
                    <Filrad key={f.sti} navn={f.sti.includes("/") ? f.sti : filnavn(f.sti)} tid={tidTekst(f.endret)} apne={() => visSti(f.sti)} />
                  ))}
                </ul>
              )
            ) : (
              <Mappeliste oktId={oktId} sti="" innrykk={0} vis={visSti} versjon={versjon} />
            )}
          </section>
        </>
      )}
    </div>
  );
}
