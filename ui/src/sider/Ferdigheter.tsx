import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api, type Ferdighet } from "../api";
import { ferdighetsmerke } from "../ferdigheter";
import type { Navigasjon } from "../App";
import { Markdown, Modal } from "../komponenter/Felles";
import { IkonFerdighet, IkonFil, IkonListe, IkonLov, IkonSok, IkonVask } from "../komponenter/Ikoner";
import { InfoKnapp } from "../komponenter/InfoKnapp";

const KATEGORIER: Record<string, { navn: string; ikon: ReactNode }> = {
  jus: { navn: "Jus", ikon: <IkonLov /> },
  forvaltning: { navn: "Forvaltning", ikon: <IkonFil /> },
  skriving: { navn: "Skriving", ikon: <IkonVask /> },
  arbeid: { navn: "Arbeid", ikon: <IkonListe /> },
  annet: { navn: "Annet", ikon: <IkonFerdighet /> },
};
const REKKEFOLGE = Object.keys(KATEGORIER);

function Merke({ f }: { f: Ferdighet }) {
  const m = ferdighetsmerke(f);
  return m ? (
    <span className="etikett marine" title={m.forklaring}>
      {m.tekst}
    </span>
  ) : null;
}

/** Valgene til `nav.nySamtaleMed`, med ferdigheten som skal ligge som brikke over skrivefeltet. */
type Startvalg = Parameters<Navigasjon["nySamtaleMed"]>[2] & { ferdighet?: string };

export function Ferdigheter({ nav }: { nav: Navigasjon }) {
  const [liste, settListe] = useState<Ferdighet[] | null>(null);
  const [valgt, settValgt] = useState<{ ferdighet: Ferdighet; innhold: string } | null>(null);
  const [filter, settFilter] = useState("");
  const [feil, settFeil] = useState("");
  // Ferdighetene fra arbeidsmappen (.leiv/ferdigheter) kan være laget av andre. Agenten får dem bare når du slår dem på.
  const [fraMappen, settFraMappen] = useState<{ slattPa: boolean } | null>(null);

  useEffect(() => {
    api
      .hent<{ ferdigheter: Ferdighet[]; arbeidsmappen?: { slattPa: boolean } }>("/ferdigheter")
      .then((r) => {
        settListe(r.ferdigheter);
        settFraMappen(r.arbeidsmappen ?? null);
      })
      .catch((e: Error) => {
        settListe([]);
        settFeil(e.message);
      });
  }, []);

  const harFraMappen = (liste ?? []).some((f) => f.kilde === "prosjekt");
  const slaPa = (slattPa: boolean) =>
    api
      .send<{ arbeidsmappen: { slattPa: boolean } }>("/ferdigheter/arbeidsmappen", { slattPa })
      .then((r) => settFraMappen(r.arbeidsmappen))
      .catch((e: Error) => settFeil(e.message));

  const grupper = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const treff = (liste ?? []).filter((x) => !f || `${x.tittel} ${x.beskrivelse} ${x.navn}`.toLowerCase().includes(f));
    const g = new Map<string, Ferdighet[]>();
    for (const x of treff) g.set(x.kategori, [...(g.get(x.kategori) ?? []), x]);
    const plass = (k: string) => (REKKEFOLGE.includes(k) ? REKKEFOLGE.indexOf(k) : REKKEFOLGE.length);
    return [...g.entries()].sort(([a], [b]) => plass(a) - plass(b));
  }, [liste, filter]);

  const apne = (navn: string) =>
    api
      .hent<{ ferdighet: Ferdighet; innhold: string }>(`/ferdigheter/${encodeURIComponent(navn)}`)
      .then(settValgt)
      .catch((e: Error) => settFeil(e.message));

  // Som snarveiene og /-menyen: ferdigheten blir en brikke over et tomt skrivefelt.
  const bruk = (f: Ferdighet) => {
    const valg: Startvalg = { ferdighet: f.navn };
    settValgt(null);
    nav.nySamtaleMed("", undefined, valg);
  };

  return (
    <div className="side">
      <div className="sd-innhold">
        <div className="sd-topp">
          <h1 className="sd-tittel">
            Ferdigheter
            <InfoKnapp etikett="Om ferdigheter">
              Instrukser Leiv henter når en oppgave passer. Lag egne i <code>~/.leiv/ferdigheter</code> eller i prosjektmappen under <code>.leiv/ferdigheter</code>.
            </InfoKnapp>
          </h1>
          <label className="sd-sok">
            <IkonSok str={16} />
            <span className="skjult-tekst">Søk i ferdigheter</span>
            <input type="search" placeholder="Søk" value={filter} onChange={(e) => settFilter(e.target.value)} />
          </label>
        </div>

        {harFraMappen && fraMappen && (
          <p className="fe-mappe">
            <span>
              {fraMappen.slattPa
                ? "Agenten kan bruke ferdighetene merket «Arbeidsmappe» på egen hånd."
                : "Ferdighetene merket «Arbeidsmappe» kan være laget av andre. Agenten får dem bare når du velger en selv med «Bruk»."}
            </span>
            <button type="button" className="knapp tekst liten" onClick={() => slaPa(!fraMappen.slattPa)}>
              {fraMappen.slattPa ? "Slå av" : "La agenten bruke dem"}
            </button>
          </p>
        )}
        {liste && !grupper.length && <p className="sd-tom">{filter ? "Ingen treff." : "Ingen ferdigheter."}</p>}
        {grupper.map(([kategori, ferdigheter]) => {
          const k = KATEGORIER[kategori] ?? { navn: kategori, ikon: <IkonFerdighet /> };
          return (
            <section key={kategori} className="fe-gruppe" aria-label={k.navn}>
              <h2 className="sd-undertittel">{k.navn}</h2>
              <ul className="fe-liste">
                {ferdigheter.map((f) => (
                  <li key={f.navn}>
                    <button type="button" className="fe-rad" title={f.beskrivelse || f.tittel} onClick={() => apne(f.navn)}>
                      <span className="fe-ikon" aria-hidden="true">
                        {k.ikon}
                      </span>
                      <span className="fe-navn">{f.tittel}</span>
                      <Merke f={f} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        {feil && <p className="sd-feil">{feil}</p>}
      </div>

      {valgt && (
        <Modal
          tittel={valgt.ferdighet.tittel}
          lukk={() => settValgt(null)}
          bredde={760}
          klasse="fe-modal"
          fot={
            <button type="button" className="knapp primar" title="Start en ny samtale med denne ferdigheten" onClick={() => bruk(valgt.ferdighet)}>
              Bruk
            </button>
          }
        >
          <Markdown tekst={valgt.innhold.replace(/^\s*#\s+[^\n]*\n/, "")} />
          {(valgt.ferdighet.kilder || !!valgt.ferdighet.advarsler?.length) && (
            <p className="fe-kilder">
              {valgt.ferdighet.kilder && `Kilder: ${valgt.ferdighet.kilder}`}
              {valgt.ferdighet.kilder && !!valgt.ferdighet.advarsler?.length && <br />}
              {!!valgt.ferdighet.advarsler?.length && `Leiv kunne ikke lese alt i toppen av SKILL.md. ${valgt.ferdighet.advarsler.join(" ")}`}
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
