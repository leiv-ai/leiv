/* Kontekstpanelet (DESIGN.md §5.4): Modell, Mappe, Tilgang, Vedlegg, Verktøy og Tillatelser som enkle
   seksjoner med små overskrifter. Ingen kort-rammer og ingen forklarende tekst – detaljer i title og ⓘ.
   Tilgang viser «Spør først» eller «Full tilgang» med «Bytt», som gjør det samme som valget i skrivefeltet:
   full tilgang krever bekreftelsen «Gi Leiv full tilgang?» (Komponist åpner den). Verktøy-bryterne er ikke
   tillatelser: de bestemmer bare hvilke verktøy Leiv kan bruke (ⓘ ved overskriften).
   Rammen (fast kolonne, overlegg eller bunnark) eies av Samtale.tsx; stilen ligger i kontekst.css. */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { api, filtype, formaterStorrelse, type Filoppforing, type Verktoygruppe } from "../../api";
import { formaterDato } from "../Felles";
import {
  IkonEpost, IkonFil, IkonGlobus, IkonHake, IkonKalender, IkonKobling, IkonKryss, IkonLas, IkonLasOpp, IkonLov, IkonMappe, IkonNettleser, IkonPluss,
  IkonBokmerke, IkonTerminal, IkonVask,
} from "../Ikoner";
import { InfoKnapp } from "../InfoKnapp";
import { TILGANGSFORKLARING, TILGANGSNAVN, VERKTOY_FORKLARING, annenTilgang } from "./tilgangsvalg";
import { VIS_HELE_KOMMANDOEN, beskrivTillatelse, type Tillatelsesikon } from "./tillatelser";
import { StedIkon, fangTab, modellinfo, stedTekst } from "./ModellVelger";
import { VERKTOY_KORT, VerktoyIkon } from "./Komponist";
import type { KontekstPanelProps } from "./typer";
import { kontekstTelling, useMinneoversikt } from "../../minne";
import { KONTEKST } from "../../minnetekster";
import "../../stiler/minne.css";

const ANTALL_FILER = 5;

/* Filnavnet som knapp. Stilen står her, så kontekst.css ikke må endres. */
const VIS_FIL_STIL: React.CSSProperties = { padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" };
const ALLE_FILER_STIL: React.CSSProperties = { margin: "2px 0 0 34px", padding: 0, fontSize: 13, fontWeight: 500 };

/* ---------- Små hjelpere ---------- */

const sisteLedd = (sti: string) => sti.split(/[\\/]/).filter(Boolean).pop() ?? sti;

function Filtype({ navn }: { navn: string }) {
  const t = filtype(navn);
  return (
    <span className={`filtype ${t.klasse}`} role="img" aria-label={t.navn}>
      {t.kort}
    </span>
  );
}

/** Ikonet til en «Tillat alltid»-rad. Teksten kommer fra `beskrivTillatelse` (tillatelser.ts). */
const TILLATELSESIKON: Record<Tillatelsesikon, ReactNode> = {
  fil: <IkonFil str={16} />,
  mappe: <IkonMappe str={16} />,
  endre: <IkonVask str={16} />,
  kommando: <IkonTerminal str={16} />,
  nett: <IkonGlobus str={16} />,
  epost: <IkonEpost str={16} />,
  nettleser: <IkonNettleser str={16} />,
  kalender: <IkonKalender str={16} />,
  lov: <IkonLov str={16} />,
  vask: <IkonVask str={16} />,
  kobling: <IkonKobling str={16} />,
  minne: <IkonBokmerke str={16} />,
};

/** De nyeste filene i arbeidsmappen. Hentes på nytt når mappen eller filversjonen endres. */
function useNyesteFiler(mappe: string, versjon: number) {
  const [svar, settSvar] = useState<{ mappe: string; filer: Filoppforing[]; feil: boolean } | null>(null);
  useEffect(() => {
    if (!mappe) return;
    let avbrutt = false;
    api.hent<{ filer: Filoppforing[] }>(`/filer?mappe=${encodeURIComponent(mappe)}&maks=${ANTALL_FILER}`).then(
      (d) => !avbrutt && settSvar({ mappe, filer: d.filer ?? [], feil: false }),
      () => !avbrutt && settSvar({ mappe, filer: [], feil: true }),
    );
    return () => {
      avbrutt = true;
    };
  }, [mappe, versjon]);
  // Behold forrige liste mens samme mappe hentes på nytt (ingen blinking etter hver tur).
  const gjeldende = svar?.mappe === mappe ? svar : null;
  return { filer: gjeldende?.filer ?? [], feil: gjeldende?.feil ?? false, laster: !!mappe && !gjeldende };
}

/* ---------- Byggeklosser ---------- */

function Seksjon({ tittel, info, children }: { tittel: string; info?: string; children: ReactNode }) {
  const id = useId();
  const overskrift = (
    <h3 id={id} className="kt-overskrift">
      {tittel}
    </h3>
  );
  return (
    <section className="kt-seksjon" aria-labelledby={id}>
      {info ? (
        <div className="kt-overskrift-rad">
          {overskrift}
          <InfoKnapp etikett={`Om ${tittel.toLocaleLowerCase("nb")}`} klasse="kt-info">
            {info}
          </InfoKnapp>
        </div>
      ) : (
        overskrift
      )}
      {children}
    </section>
  );
}

/** Rad med ikon, ett–to ord og en bryter. Hele raden er klikkbar (label rundt knappen). */
function Bryterrad({ ikon, navn, pa, fast, title, endre }: {
  ikon: ReactNode;
  navn: string;
  pa: boolean;
  fast?: boolean;
  title: string;
  endre: () => void;
}) {
  return (
    <label className={`kt-rad kt-bryterrad${pa ? "" : " av"}${fast ? " fast" : ""}`} title={title}>
      <span className="kt-ikon">{ikon}</span>
      <span className="kt-navn">{navn}</span>
      <button
        type="button"
        role="switch"
        aria-checked={pa}
        aria-label={navn}
        aria-disabled={fast || undefined}
        className="bryter"
        onClick={() => !fast && endre()}
      />
    </label>
  );
}

/** «Om deg»: det Leiv vet om brukeren i samtalen. Av og på styres av gruppen «Om meg og minne» under Verktøy. */
function OmDeg({ prosjektId, lokal, av }: { prosjektId?: string; lokal: boolean; av: boolean }) {
  const o = useMinneoversikt();
  const t = o ? kontekstTelling(o, { prosjektId, lokal }) : undefined;
  const tekst = av ? KONTEKST.av : !t ? "" : t.omMeg || t.antall ? KONTEKST.bruker(t.omMeg, t.antall) : KONTEKST.ingenting;
  return (
    <Seksjon tittel={KONTEKST.tittel} info={KONTEKST.info}>
      <div className="kt-rad kt-om-deg">
        <span className="kt-ikon">
          <IkonBokmerke str={16} />
        </span>
        <span className="kt-navn mi-kt-navn">{tekst || <span className="spinner" aria-label="Henter" />}</span>
        <a className="knapp tekst liten kt-handling" href="#/innstillinger/minne">
          {KONTEKST.seOgEndre}
        </a>
      </div>
      {!av && t && t.lokaleIkkeHit > 0 && <p className="kt-linje mi-kt-linje">{KONTEKST.lokaleIkkeHit(t.lokaleIkkeHit)}</p>}
    </Seksjon>
  );
}

/* =====================================================================
   Kontekstpanelet
   ===================================================================== */
/** Filer i Kontekst › Mappe: klikk på navnet viser filen, og «Alle filer». */
export interface KontekstFilvalg {
  visFil?: (f: Filoppforing) => void;
  alleFiler?: () => void;
}

export function KontekstPanel(p: KontekstPanelProps & KontekstFilvalg) {
  const rot = useRef<HTMLElement>(null);
  const tittelId = useId();
  const { filer, feil, laster } = useNyesteFiler(p.arbeidsmappe, p.filversjon);
  const ventende = new Set(p.ventendeStier);
  const info = p.modell ? modellinfo(p.modell, p.status) : undefined;

  const endreGruppe = (gid: string, pa: boolean) =>
    p.settAvslatteVerktoy(pa ? p.avslatteVerktoy.filter((x) => x !== gid) : [...new Set([...p.avslatteVerktoy, gid])]);

  // Som overlegg/ark er rammen en dialog: hold Tab innenfor.
  const tast = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Tab") return;
    const dialog = rot.current?.closest<HTMLElement>('[role="dialog"]');
    if (dialog) fangTab(e, dialog);
  };

  return (
    <aside ref={rot} className="kontekstpanel" aria-labelledby={tittelId} onKeyDown={tast}>
      <header className="kt-hode">
        <h2 id={tittelId}>Kontekst</h2>
        <button type="button" className="knapp tekst ikonknapp liten kt-lukk" aria-label="Lukk" title="Lukk" onClick={p.lukk}>
          <IkonKryss str={16} />
        </button>
      </header>

      <div className="kt-kropp">
        {/* ----- Modell ----- */}
        <Seksjon tittel="Modell">
          {info ? (
            <>
              <div className={`kt-rad${info.tilgjengelig ? "" : " utilgjengelig"}`}>
                <span className="kt-ikon" title={stedTekst(info)}>
                  <StedIkon lokal={info.lokal} borealis={info.borealis} str={16} />
                </span>
                <span className="kt-navn" title={[info.modell.navn, info.under, stedTekst(info)].filter(Boolean).join("\n")}>
                  {info.navn}
                  <span className="kt-tillegg">{info.tilgjengelig ? (info.lokal ? "Lokalt" : "Sky") : "Utilgjengelig"}</span>
                </span>
                <button type="button" className="knapp tekst liten kt-handling" onClick={p.byttModell} title="Bytt modell">
                  Bytt
                </button>
              </div>
              {/* Styrken og Ultracode for samtalen. Ingen linje uten styrke. */}
              {p.styrkelinje && <p className="kt-linje kt-styrke">{p.styrkelinje}</p>}
            </>
          ) : (
            <div className="kt-rad">
              <span className="kt-navn dempet">Ingen modell</span>
              <a className="knapp tekst liten kt-handling" href="#/innstillinger/modeller">
                Legg til
              </a>
            </div>
          )}
        </Seksjon>

        {/* ----- Mappe ----- */}
        <Seksjon tittel="Mappe">
          <div className="kt-rad">
            <span className="kt-ikon">
              <IkonMappe str={16} />
            </span>
            <span className="kt-navn" title={p.arbeidsmappe}>
              {sisteLedd(p.arbeidsmappe)}
            </span>
            <button type="button" className="knapp tekst liten kt-handling" onClick={p.apneMappevelger} title="Bytt mappe">
              Bytt
            </button>
          </div>
          {laster && filer.length === 0 ? (
            <div className="kt-linje" aria-label="Henter filer">
              <span className="spinner" />
            </div>
          ) : feil ? (
            <p className="kt-linje">Fant ikke mappen</p>
          ) : filer.length === 0 ? (
            <p className="kt-linje">Ingen filer</p>
          ) : (
            <ul className="kt-liste" aria-label="Nyeste filer">
              {filer.map((f) => {
                const lagtVed = ventende.has(f.sti);
                return (
                  <li key={f.sti} className={`kt-rad kt-fil${p.visFil ? " kan-vises" : ""}`}>
                    <Filtype navn={f.navn} />
                    {p.visFil ? (
                      <button
                        type="button"
                        className="kt-navn kt-vis-fil"
                        style={VIS_FIL_STIL}
                        aria-label={`Vis ${f.navn}`}
                        title={`${f.sti}\n${formaterStorrelse(f.storrelse)} · ${formaterDato(f.endret)}`}
                        onClick={() => p.visFil?.(f)}
                      >
                        {f.navn}
                      </button>
                    ) : (
                      <span className="kt-navn" title={`${f.sti}\n${formaterStorrelse(f.storrelse)} · ${formaterDato(f.endret)}`}>
                        {f.navn}
                      </span>
                    )}
                    {lagtVed ? (
                      <span className="kt-lagt-ved" role="img" aria-label={`${f.navn} er lagt ved`} title="Lagt ved">
                        <IkonHake str={16} />
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="knapp tekst ikonknapp liten kt-legg-ved"
                        aria-label={`Legg ved ${f.navn}`}
                        title="Legg ved"
                        onClick={() => p.leggVedFraMappe(f)}
                      >
                        <IkonPluss str={16} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {p.alleFiler && !feil && (
            <button type="button" className="knapp lenke liten kt-alle-filer" style={ALLE_FILER_STIL} onClick={p.alleFiler}>
              Alle filer
            </button>
          )}
        </Seksjon>

        {/* ----- Tilgang («Spør først» / «Full tilgang») ----- */}
        <Seksjon tittel="Tilgang">
          <div className={`kt-rad kt-tilgang${p.tilgang === "full" ? " full" : ""}`}>
            <span className="kt-ikon">{p.tilgang === "full" ? <IkonLasOpp str={16} /> : <IkonLas str={16} />}</span>
            <span className="kt-navn" title={TILGANGSFORKLARING[p.tilgang]}>
              {TILGANGSNAVN[p.tilgang]}
            </span>
            <button
              type="button"
              className="knapp tekst liten kt-handling"
              aria-label={p.tilgang === "full" ? "Bytt til Spør først" : "Bytt til Full tilgang"}
              title={p.tilgang === "full" ? "Gå tilbake til Spør først" : "Gi Leiv full tilgang"}
              onClick={() => p.endreTilgang(annenTilgang(p.tilgang))}
            >
              Bytt
            </button>
          </div>
        </Seksjon>

        {/* ----- Om deg («Om meg» og det Leiv husker) ----- */}
        <OmDeg prosjektId={p.prosjektId} lokal={info?.lokal ?? true} av={p.avslatteVerktoy.includes("minne")} />

        {/* ----- Vedlegg i samtalen ----- */}
        {p.vedleggISamtalen.length > 0 && (
          <Seksjon tittel="Vedlegg">
            <ul className="kt-liste">
              {p.vedleggISamtalen.map((v) => (
                <li key={v.sti} className="kt-rad kt-fil">
                  <Filtype navn={v.navn} />
                  <span className="kt-navn" title={v.sti}>
                    {v.navn}
                  </span>
                </li>
              ))}
            </ul>
          </Seksjon>
        )}

        {/* ----- Verktøy ----- */}
        <Seksjon tittel="Verktøy" info={VERKTOY_FORKLARING}>
          <div className="kt-liste">
            {p.grupper.map((g) => {
              const pa = !!g.fast || !p.avslatteVerktoy.includes(g.id);
              return (
                <Bryterrad
                  key={g.id}
                  ikon={<VerktoyIkon g={g} />}
                  navn={VERKTOY_KORT[g.id] ?? g.navn}
                  pa={pa}
                  fast={g.fast}
                  title={g.fast ? `${g.beskrivelse}\nAlltid på` : `${g.beskrivelse}\n${pa ? "På" : "Av"}`}
                  endre={() => endreGruppe(g.id, !pa)}
                />
              );
            })}
          </div>
        </Seksjon>

        {/* ----- Tillatelser («Tillat alltid i denne samtalen») ----- */}
        {p.alltidTillatt.length > 0 && (
          <Seksjon tittel="Tillatelser">
            <ul className="kt-liste">
              {p.alltidTillatt.map((n) => {
                const t = beskrivTillatelse(n);
                // Kommandoen ordrett og arbeidsmappen, når nøkkelen har dem (tillatelser.ts). Aldri NUL-tegnet i nøkkelen.
                const detalj = t.detalj ?? n.replace(/\u0000/g, " ");
                return (
                  <li key={n} className="kt-rad">
                    <span className="kt-ikon">{TILLATELSESIKON[t.ikon]}</span>
                    <span className={`kt-navn${t.merke ? " kt-med-merke" : ""}`} title={`Tillatt alltid i denne samtalen${t.merke ? ` (${t.merke})` : ""}\n${detalj}`}>
                      {t.merke ? <span className="kt-navn-tekst">{t.navn}</span> : t.navn}
                      {/* «kan kjøre programmer»: valget gjelder en kommando som gjør mer enn å lese og vise filer. */}
                      {t.merke && <span className="kt-merke">{t.merke}</span>}
                      {/* Hele kommandoen uten mus: et felt som kan åpnes med tastatur og berøring. */}
                      {t.hel !== undefined && (
                        <details className="kt-hel">
                          <summary>{VIS_HELE_KOMMANDOEN}</summary>
                          <pre>{t.hel}</pre>
                        </details>
                      )}
                    </span>
                    <button type="button" className="knapp tekst liten kt-handling" aria-label={`Trekk tilbake: ${t.navn}`} onClick={() => p.trekkTilbake(n)}>
                      Trekk tilbake
                    </button>
                  </li>
                );
              })}
            </ul>
          </Seksjon>
        )}
      </div>
    </aside>
  );
}
