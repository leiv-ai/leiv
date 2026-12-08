import { useEffect, useRef, useState } from "react";
import { api, type Status } from "../api";
import { KopierKnapp, Modal } from "../komponenter/Felles";
import { IkonHake, IkonHoyre, IkonOppdater, IkonSok } from "../komponenter/Ikoner";
import { InfoKnapp } from "../komponenter/InfoKnapp";
import { lovId, paragrafId, treffNokkel } from "../komponenter/lovtreff";
import { delLovtekst } from "../lovtekst";

interface Treff {
  lov: string;
  korttittel: string;
  /** Visningsformen: «§ 14», «artikkel 30», «EMK artikkel 10». */
  paragraf: string;
  /** Rå id slik den er lagret («§14», «v22c/a30», «emkn/a10»). Sendes som p når den finnes. */
  id?: string;
  /** Entydig nøkkel for loven, også når to lover har samme refid (Grunnloven bokmål/nynorsk). Sendes som lov. */
  lovnokkel?: string;
  overskrift: string;
  utdrag: string;
  lenke: string;
  merknad: string;
}
interface Paragraf {
  lov: string;
  korttittel: string;
  paragraf: string;
  overskrift: string;
  tekst: string;
  lenke: string;
  sistEndret: string;
  merknad: string;
}

/** Datoen i Lovdatas «Sist endret»-felt: «2026-07-01», eller «LOV-… fra 01.07.2026». */
function endringsdato(verdi: string): Date | null {
  const norsk = [...verdi.matchAll(/(\d{1,2})\.(\d{1,2})\.(\d{4})/g)].pop();
  if (norsk) return new Date(Number(norsk[3]), Number(norsk[2]) - 1, Number(norsk[1]));
  const iso = /(?:^|[^\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/.exec(verdi);
  return iso ? new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])) : null;
}

/** Kort linje om siste endring i loven («Endret 1. juli 2026»), detaljer i `title`. */
function endringstekst(p: Paragraf): { tekst: string; title: string } {
  const d = p.sistEndret ? endringsdato(p.sistEndret) : null;
  if (!d) return { tekst: "", title: p.sistEndret ? `${p.lov}\nSist endret: ${p.sistEndret}` : p.lov };
  const dato = d.toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" });
  const idag = new Date();
  idag.setHours(0, 0, 0, 0);
  return d > idag
    ? { tekst: `Endres ${dato}`, title: `${p.lov}\nSiste endring trer i kraft ${dato}` }
    : { tekst: `Endret ${dato}`, title: `${p.lov}\nSiste endring trådte i kraft ${dato}` };
}

/** Datoen loven ble vedtatt, fra Lovdata-lenken (lovdata.no/lov/2025-06-20-81/§56). Skiller gamle og nye lover med samme navn. */
function lovdato(lenke: string): Date | null {
  const m = /lovdata\.no\/(?:lov|forskrift)\/(\d{4})-(\d{2})-(\d{2})/.exec(lenke);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/** Kort merke for lover som ikke (helt) er i kraft, ut fra merknaden fra serveren. */
function kraftmerke(merknad: string): string {
  if (/^IKKE I KRAFT/i.test(merknad)) return "Ikke i kraft";
  if (/^Delvis i kraft/i.test(merknad)) return "Delvis i kraft";
  return "Merk";
}

export function Lovsok({ status, oppdater }: { status: Status; oppdater: () => Promise<unknown> }) {
  const [q, settQ] = useState("");
  const [treff, settTreff] = useState<Treff[] | null>(null);
  const [sokt, settSokt] = useState("");
  const [soker, settSoker] = useState(false);
  const [feil, settFeil] = useState("");
  const [laster, settLaster] = useState(false);
  const [logglinje, settLogglinje] = useState("");
  const [vis, settVis] = useState<Paragraf | null>(null);
  /** Feil fra et treff som ikke kunne åpnes. Står under treffet brukeren klikket på, ikke nederst på siden. */
  const [apneFeil, settApneFeil] = useState<{ nokkel: string; melding: string } | null>(null);
  const [oppdatert, settOppdatert] = useState("");
  const felt = useRef<HTMLInputElement>(null);
  const lov = status.lovdata;

  const sok = async () => {
    const tekst = q.trim();
    if (!tekst) return;
    settFeil("");
    settApneFeil(null);
    settSoker(true);
    try {
      const r = await api.hent<{ treff: Treff[] | { feil: string } }>(`/lov/sok?q=${encodeURIComponent(tekst)}`);
      if (Array.isArray(r.treff)) {
        settTreff(r.treff);
        settSokt(tekst);
      } else settFeil(r.treff.feil);
    } catch (e) {
      settFeil((e as Error).message);
    } finally {
      settSoker(false);
    }
  };
  const lastNed = async () => {
    settLaster(true);
    settFeil("");
    settLogglinje("");
    settOppdatert("");
    let antall: number | undefined;
    let ferdig = false;
    await api
      .strom<{ type: string; tekst?: string; melding?: string; antallLover?: number }>("/lov/oppdater", {}, (h) => {
        if (h.type === "logg" && h.tekst?.trim()) settLogglinje(h.tekst.trim().split("\n").pop() ?? "");
        if (h.type === "feil") settFeil(h.melding ?? "Nedlastingen feilet.");
        if (h.type === "ferdig") {
          ferdig = true;
          antall = h.antallLover;
        }
      })
      .catch((e: Error) => settFeil(e.message));
    settLaster(false);
    settLogglinje("");
    await oppdater();
    if (ferdig) settOppdatert(antall ? `${antall.toLocaleString("nb-NO")} lover er oppdatert.` : "Lovdata er oppdatert.");
  };
  // Bekreftelsen står en stund og forsvinner av seg selv.
  useEffect(() => {
    if (!oppdatert) return;
    const t = setTimeout(() => settOppdatert(""), 12_000);
    return () => clearTimeout(t);
  }, [oppdatert]);
  const apne = async (t: Treff) => {
    settApneFeil(null);
    try {
      const r = await api.hent<Paragraf | { feil: string }>(`/lov/paragraf?lov=${encodeURIComponent(lovId(t))}&p=${encodeURIComponent(paragrafId(t))}`);
      if ("feil" in r) settApneFeil({ nokkel: treffNokkel(t), melding: r.feil });
      else settVis(r);
    } catch (e) {
      settApneFeil({ nokkel: treffNokkel(t), melding: (e as Error).message });
    }
  };

  const hentet = lov.hentet ? new Date(lov.hentet).toLocaleDateString("nb-NO") : "";

  return (
    <div className="side">
      <div className="sd-innhold">
        <div className="sd-topp">
          <h1 className="sd-tittel">
            Lovsøk
            <InfoKnapp etikett="Om lovsøk">
              Gjeldende lover fra Lovdatas åpne datasett (NLOD 2.0). Søket skjer lokalt og finner både bokmål og nynorsk.
              {lov.lastetNed && (
                <>
                  <br />
                  {lov.antallLover} lover · hentet {hentet}
                </>
              )}
            </InfoKnapp>
          </h1>
          {lov.lastetNed && (
            <button
              type="button"
              className="knapp tekst ikonknapp liten"
              onClick={lastNed}
              disabled={laster}
              aria-label="Oppdater lovdata"
              title={`Oppdater lovdata${hentet ? ` (hentet ${hentet})` : ""}`}
            >
              {laster ? <span className="spinner" /> : <IkonOppdater />}
            </button>
          )}
        </div>

        {!lov.lastetNed ? (
          <div className="sd-tomrom">
            <p>Lovdata er ikke lastet ned.</p>
            <button type="button" className="knapp primar" onClick={lastNed} disabled={laster} title="Om lag 6 MB · Norsk lisens for offentlige data (NLOD 2.0)">
              {laster ? (
                <>
                  <span className="spinner" /> Laster ned
                </>
              ) : (
                "Last ned"
              )}
            </button>
            {logglinje && <p className="lo-logg mono" aria-live="polite">{logglinje}</p>}
          </div>
        ) : (
          <>
            <form
              className="lo-sok"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                void sok();
              }}
            >
              <IkonSok className="lo-sok-ikon" />
              <input
                ref={felt}
                type="search"
                className="lo-sok-felt"
                aria-label="Søk i lovene"
                placeholder="Søk i lovene …"
                title="F.eks. «begrunnelse enkeltvedtak», «innsyn interne dokument» eller «oppsigelse saklig»"
                value={q}
                onChange={(e) => settQ(e.target.value)}
                autoFocus
              />
              <button type="submit" className="lo-sok-knapp" disabled={!q.trim() || soker} aria-label="Søk" title="Søk">
                {soker ? <span className="spinner" /> : <IkonHoyre />}
              </button>
            </form>

            {laster && logglinje && <p className="lo-logg mono" aria-live="polite">{logglinje}</p>}
            <p className="lo-oppdatert" role="status">
              {oppdatert && (
                <>
                  <IkonHake str={15} /> {oppdatert}
                </>
              )}
            </p>

            {treff && (
              <div className="lo-treff" aria-live="polite">
                {treff.length === 0 ? (
                  <p className="sd-tom">Ingen treff.</p>
                ) : (
                  <>
                    <p className="skjult-tekst">{treff.length} treff på «{sokt}»</p>
                    <ul className="lo-liste">
                      {treff.map((t) => {
                        const d = lovdato(t.lenke);
                        return (
                        <li key={treffNokkel(t)}>
                          <button type="button" className="lo-rad" onClick={() => apne(t)}>
                            <span className="lo-hode">
                              <span className="lo-lov" title={t.lov}>{t.korttittel || t.lov}</span>
                              {d && (
                                <span className="lo-aar" title={`${t.lov}\nLov av ${d.toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" })}`}>
                                  {d.getFullYear()}
                                </span>
                              )}
                              <span className="lo-paragraf">{t.paragraf}</span>
                              {t.overskrift && <span className="lo-overskrift">{t.overskrift}</span>}
                              {t.merknad && (
                                <span className="etikett varsel" title={t.merknad}>
                                  {kraftmerke(t.merknad)}
                                </span>
                              )}
                            </span>
                            <span className="lo-utdrag">{t.utdrag}</span>
                          </button>
                          {apneFeil?.nokkel === treffNokkel(t) && (
                            <p className="lo-apnefeil" role="alert">
                              {apneFeil.melding}
                            </p>
                          )}
                        </li>
                        );
                      })}
                    </ul>
                  </>
                )}
              </div>
            )}
          </>
        )}
        {feil && <p className="sd-feil" role="alert">{feil}</p>}
      </div>

      {vis && (
        <Modal
          tittel={`${vis.korttittel || vis.lov} ${vis.paragraf}`}
          lukk={() => settVis(null)}
          bredde={720}
          klasse="lo-modal"
          fot={
            <>
              <span className="lo-kilde" title={endringstekst(vis).title}>
                {[lovdato(vis.lenke) && `Lov av ${lovdato(vis.lenke)!.toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" })}`, endringstekst(vis).tekst]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <KopierKnapp tekst={`${vis.korttittel} ${vis.paragraf}${vis.overskrift ? ` (${vis.overskrift})` : ""}\n\n${vis.tekst}\n\nKilde: ${vis.lenke}`} etikett="Kopier" />
              <a className="knapp liten" href={vis.lenke} target="_blank" rel="noreferrer" title="Åpne i Lovdata">
                Lovdata
              </a>
            </>
          }
        >
          {vis.overskrift && <h4 className="lo-modal-overskrift">{vis.overskrift}</h4>}
          {vis.merknad && <p className="lo-merknad">{vis.merknad}</p>}
          <Lovtekst tekst={vis.tekst} />
        </Modal>
      )}
    </div>
  );
}

/** Paragrafteksten med luft mellom leddene og innrykk på bokstav- og nummerpunktene. */
function Lovtekst({ tekst }: { tekst: string }) {
  return (
    <div className="lo-tekst">
      {delLovtekst(tekst).map((ledd, i) => (
        <p key={i} className="lo-ledd">
          {ledd.map((l, j) =>
            l.merke ? (
              <span key={j} className="lo-punkt">
                <span className="lo-punktmerke">{l.merke}</span>
                <span>{l.tekst}</span>
              </span>
            ) : (
              <span key={j} className="lo-linje">{l.tekst}</span>
            ),
          )}
        </p>
      ))}
    </div>
  );
}
