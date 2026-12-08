import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject, type SVGProps } from "react";
import { api, type Oktsammendrag, type Prosjekt, type Status } from "../api";
import type { Navigasjon } from "../App";
import { formaterDato, kortSti } from "../komponenter/Felles";
import { BekreftSlettProsjekt } from "../komponenter/Prosjekthandlinger";
import { MappeVelger } from "../komponenter/MappeVelger";
import { InfoKnapp } from "../komponenter/InfoKnapp";
import { IkonHoyre, IkonMappe, IkonPil, IkonSlett } from "../komponenter/Ikoner";

/* Små lokale ikoner (samme strek som Ikoner.tsx). */
function Strek({ children, ...p }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg className="ikon" width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
      {children}
    </svg>
  );
}
const IkonPrikker = () => (
  <Strek>
    <circle cx="5.5" cy="12" r="1.1" fill="currentColor" />
    <circle cx="12" cy="12" r="1.1" fill="currentColor" />
    <circle cx="18.5" cy="12" r="1.1" fill="currentColor" />
  </Strek>
);
const IkonBlyant = () => <Strek><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></Strek>;

/** Prosjektside (DESIGN.md §5.5): `id` «ny» = opprett, ellers prosjektvisning. */
export function ProsjektSide({ id, status, nav, okter, sidenavn }: { id: string; status: Status; nav: Navigasjon; okter: Oktsammendrag[]; sidenavn?: string }) {
  return id === "ny" ? <NyttProsjekt status={status} nav={nav} /> : <ProsjektVisning id={id} status={status} nav={nav} okter={okter} sidenavn={sidenavn} />;
}

/* ====================================================================
   Nytt prosjekt: navn, mappe, instrukser (valgfritt) → Opprett
   ==================================================================== */
function NyttProsjekt({ status, nav }: { status: Status; nav: Navigasjon }) {
  const [navn, settNavn] = useState("");
  const [mappe, settMappe] = useState(status.konfig.arbeidsmappe);
  const [instruks, settInstruks] = useState("");
  const [velgMappe, settVelgMappe] = useState(false);
  const [lagrer, settLagrer] = useState(false);
  const [feil, settFeil] = useState("");
  const idNavn = useId();
  const idInstruks = useId();
  const mappeknapp = useRef<HTMLButtonElement>(null);

  const kanOpprette = !!navn.trim() && !!mappe && !lagrer;

  const opprett = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!kanOpprette) return;
    settLagrer(true);
    settFeil("");
    try {
      const p = await api.send<Prosjekt>("/prosjekter", { navn: navn.trim(), mappe, ...(instruks.trim() ? { instruks: instruks.trim() } : {}) });
      nav.oppdaterProsjekter();
      nav.ga({ side: "prosjekt", id: p.id });
    } catch (err) {
      settFeil((err as Error).message);
      settLagrer(false);
    }
  };

  return (
    <div className="side">
      <form className="pr-innhold" onSubmit={opprett}>
        <h1 className="pr-tittel">Nytt prosjekt</h1>

        <div className="pr-skjema">
          <div>
            <label className="pr-etikett" htmlFor={idNavn}>Navn</label>
            <input id={idNavn} className="felt" value={navn} onChange={(e) => settNavn(e.target.value)} maxLength={120} autoFocus autoComplete="off" />
          </div>

          <div>
            <span className="pr-etikett" id={`${idNavn}-mappe`}>Mappe</span>
            <button
              ref={mappeknapp}
              type="button"
              className="pr-mappevalg"
              onClick={() => settVelgMappe(true)}
              title={mappe}
              aria-labelledby={`${idNavn}-mappe ${idNavn}-sti`}
            >
              <IkonMappe />
              <span className="pr-mappevalg-sti" id={`${idNavn}-sti`}>{mappe ? kortSti(mappe, status.hjemmemappe) : "Velg"}</span>
              <span className="pr-mappevalg-bytt" aria-hidden="true">Bytt</span>
            </button>
          </div>

          <div>
            <div className="pr-etikett-rad">
              <label className="pr-etikett" htmlFor={idInstruks}>Instrukser</label>
              <InfoKnapp etikett="Om instrukser" klasse="pr-info">
                Gjelder alle samtaler i prosjektet, f.eks. «Svar alltid på nynorsk.»
              </InfoKnapp>
            </div>
            <textarea
              id={idInstruks}
              className="felt pr-instruks-felt"
              value={instruks}
              onChange={(e) => settInstruks(e.target.value)}
              placeholder="Valgfritt"
              maxLength={20000}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void opprett();
              }}
            />
          </div>

          {feil && <div className="feilmelding" role="alert">{feil}</div>}

          <div className="pr-skjema-knapper">
            <button type="button" className="knapp tekst" onClick={() => (history.length > 1 ? history.back() : nav.ga({ side: "samtale" }))}>
              Avbryt
            </button>
            <button type="submit" className="knapp primar" disabled={!kanOpprette}>
              {lagrer && <span className="spinner pr-knapp-spinner" aria-hidden="true" />}
              Opprett
            </button>
          </div>
        </div>
      </form>

      {velgMappe && (
        <MappeVelger
          start={mappe || status.hjemmemappe}
          sist={!mappe}
          velg={(sti) => {
            settMappe(sti);
            settVelgMappe(false);
            requestAnimationFrame(() => mappeknapp.current?.focus());
          }}
          lukk={() => {
            settVelgMappe(false);
            requestAnimationFrame(() => mappeknapp.current?.focus());
          }}
        />
      )}
    </div>
  );
}

/* ====================================================================
   Prosjektvisning: navn, mappe, ny samtale, instrukser, samtaler, ⋯
   ==================================================================== */
function ProsjektVisning({ id, status, nav, okter, sidenavn }: { id: string; status: Status; nav: Navigasjon; okter: Oktsammendrag[]; sidenavn?: string }) {
  const [prosjekt, settProsjekt] = useState<Prosjekt | null>(null);
  const [lastefeil, settLastefeil] = useState(false);
  const [feil, settFeil] = useState("");
  const [nyttNavn, settNyttNavn] = useState<string | null>(null);
  const [velgMappe, settVelgMappe] = useState(false);
  const [bekreftSlett, settBekreftSlett] = useState(false);
  const navneknapp = useRef<HTMLButtonElement>(null);
  const merKnapp = useRef<HTMLButtonElement>(null);
  const tilMer = () => requestAnimationFrame(() => merKnapp.current?.focus());
  const lagreInstrukser = useRef<LagreUtkast | null>(null);

  useEffect(() => {
    let aktiv = true;
    nav.oppdaterOkter();
    api
      .hent<Prosjekt>(`/prosjekter/${encodeURIComponent(id)}`)
      .then((p) => aktiv && settProsjekt(p))
      .catch(() => aktiv && settLastefeil(true));
    return () => {
      aktiv = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nav lages på nytt ved hver tegning i App
  }, [id]);

  // Navnet kan også endres fra sidepanelet mens denne siden er åpen.
  useEffect(() => {
    if (!sidenavn) return;
    settProsjekt((p) => p && p.navn !== sidenavn ? { ...p, navn: sidenavn } : p);
  }, [sidenavn]);

  const samtaler = useMemo(
    () => okter.filter((o) => o.prosjektId === id).sort((a, b) => b.oppdatert.localeCompare(a.oppdatert)),
    [okter, id],
  );

  const endre = useCallback(
    async (endring: Partial<Pick<Prosjekt, "navn" | "mappe" | "instruks">>) => {
      settFeil("");
      try {
        const p = await api.send<Prosjekt>(`/prosjekter/${encodeURIComponent(id)}`, endring, "PATCH");
        settProsjekt(p);
        nav.oppdaterProsjekter();
        return true;
      } catch (e) {
        settFeil((e as Error).message);
        return false;
      }
    },
    [id, nav],
  );

  // Enter, Esc og blur kan alle avslutte navneredigeringen – bare den første teller.
  const redigerer = useRef(false);
  const startRedigering = () => {
    if (!prosjekt) return;
    redigerer.current = true;
    settNyttNavn(prosjekt.navn);
  };
  const avsluttRedigering = async (lagre: boolean) => {
    if (!redigerer.current) return;
    redigerer.current = false;
    const navn = nyttNavn?.trim();
    settNyttNavn(null);
    if (lagre && prosjekt && navn && navn !== prosjekt.navn) await endre({ navn });
    requestAnimationFrame(() => navneknapp.current?.focus());
  };

  if (lastefeil) {
    return (
      <div className="side">
        <div className="pr-innhold">
          <p className="pr-tom">Fant ikke prosjektet.</p>
        </div>
      </div>
    );
  }
  if (!prosjekt) return <div className="side" aria-busy="true" />;

  return (
    <div className="side">
      <div className="pr-innhold">
        <header className="pr-hode">
          <div className="pr-hode-tekst">
            {nyttNavn !== null ? (
              <input
                className="pr-navnefelt"
                value={nyttNavn}
                aria-label="Navn på prosjektet"
                autoFocus
                maxLength={120}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => settNyttNavn(e.target.value)}
                onBlur={() => void avsluttRedigering(true)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void avsluttRedigering(true);
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    void avsluttRedigering(false);
                  }
                }}
              />
            ) : (
              <h1 className="pr-tittel">
                <button ref={navneknapp} type="button" className="pr-navneknapp" onClick={startRedigering} title="Endre navn">
                  {prosjekt.navn}
                </button>
              </h1>
            )}
            <div className="pr-mappe" title={prosjekt.mappe}>
              <IkonMappe />
              <span>{kortSti(prosjekt.mappe, status.hjemmemappe)}</span>
            </div>
          </div>
          <ProsjektMeny
            knapp={merKnapp}
            nyttNavn={startRedigering}
            byttMappe={() => settVelgMappe(true)}
            slett={() => settBekreftSlett(true)}
          />
        </header>

        <StartFelt
          navn={prosjekt.navn}
          start={async (tekst) => {
            // Instruksene hentes når turen starter: lagre et ulagret utkast først, ellers får samtalen dem ikke.
            if ((await lagreInstrukser.current?.()) === false) return;
            nav.nySamtaleMed(tekst, id, { send: true });
          }}
        />

        <Instrukser instruks={prosjekt.instruks ?? ""} lagre={(instruks) => endre({ instruks })} lagreUtkast={lagreInstrukser} />

        {feil && <div className="feilmelding pr-feil" role="alert">{feil}</div>}

        {samtaler.length > 0 && (
          <section className="pr-samtaler" aria-labelledby="pr-samtaler-tittel">
            <h2 className="pr-seksjon" id="pr-samtaler-tittel">Samtaler</h2>
            <ul className="pr-liste">
              {samtaler.map((o) => (
                <li key={o.id}>
                  <a className="pr-rad" href={`#/samtale/${encodeURIComponent(o.id)}`} title={o.tittel}>
                    <span className="pr-rad-tittel">{o.tittel}</span>
                    <time dateTime={o.oppdatert} title={new Date(o.oppdatert).toLocaleString("nb-NO")}>{formaterDato(o.oppdatert)}</time>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {velgMappe && (
        <MappeVelger
          start={prosjekt.mappe}
          velg={(sti) => {
            settVelgMappe(false);
            tilMer();
            if (sti !== prosjekt.mappe) void endre({ mappe: sti });
          }}
          lukk={() => {
            settVelgMappe(false);
            tilMer();
          }}
        />
      )}

      {bekreftSlett && (
        <BekreftSlettProsjekt
          prosjekt={prosjekt}
          lukk={() => {
            settBekreftSlett(false);
            tilMer();
          }}
          slettet={() => {
            settBekreftSlett(false);
            nav.oppdaterProsjekter();
            nav.oppdaterOkter();
            nav.ga({ side: "samtale" });
          }}
        />
      )}
    </div>
  );
}

/* ---------- Skrivefelt-lignende inndata som starter en ny samtale i prosjektet ---------- */
function StartFelt({ navn, start }: { navn: string; start: (tekst: string) => void | Promise<void> }) {
  const [tekst, settTekst] = useState("");
  const felt = useRef<HTMLTextAreaElement>(null);

  // Voks med teksten (maks ca. åtte linjer).
  useEffect(() => {
    const t = felt.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${Math.min(t.scrollHeight, 220)}px`;
  }, [tekst]);

  const send = (e?: FormEvent) => {
    e?.preventDefault();
    void start(tekst.trim());
  };
  const tom = !tekst.trim();

  return (
    <form className="pr-start" onSubmit={send} onClick={(e) => e.target === e.currentTarget && felt.current?.focus()}>
      <textarea
        ref={felt}
        className="pr-start-felt"
        rows={1}
        value={tekst}
        onChange={(e) => settTekst(e.target.value)}
        placeholder={`Hva skal vi jobbe med i ${navn}?`}
        aria-label={`Ny samtale i ${navn}`}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) send(e);
        }}
      />
      <button type="submit" className={`pr-send${tom ? " tom" : ""}`} aria-label={tom ? "Ny samtale" : "Start"} title={tom ? "Ny samtale i prosjektet" : "Start (Enter)"}>
        <IkonPil />
      </button>
    </form>
  );
}

/* ---------- Instrukser: sammenfoldet, lagres med PATCH ---------- */
/** Lagrer et ulagret utkast (venter på en lagring som pågår). Gir false hvis lagringen feilet. */
type LagreUtkast = () => Promise<boolean>;

/**
 * Utkastet lagres med «Lagre», Ctrl/Cmd+Enter og når fokus forlater instruksene (også når siden lukkes),
 * så det ikke forsvinner stille. Esc og «Avbryt» forkaster det. `lagreUtkast` lar prosjektsiden lagre
 * utkastet før den starter en ny samtale.
 */
function Instrukser({ instruks, lagre, lagreUtkast }: {
  instruks: string;
  lagre: (instruks: string) => Promise<boolean>;
  lagreUtkast: RefObject<LagreUtkast | null>;
}) {
  const [apen, settApen] = useState(false);
  const [utkast, settUtkast] = useState(instruks);
  const [lagrer, settLagrer] = useState(false);
  const [lagret, settLagret] = useState(false);
  const id = useId();
  const felt = useRef<HTMLTextAreaElement>(null);

  // Siste verdier til lagringen, som også kan kalles utenfra og når komponenten forsvinner.
  const siste = useRef({ utkast, instruks, lagre });
  siste.current = { utkast, instruks, lagre };
  const pagaende = useRef<Promise<boolean> | null>(null);
  const sendt = useRef<string | null>(null);
  const montert = useRef(true);

  // Ny lagret verdi: ta den inn i feltet – men ikke over tekst som er skrevet etter at lagringen startet.
  useEffect(() => {
    settUtkast((u) => (sendt.current === null || u === sendt.current ? instruks : u));
    sendt.current = null;
  }, [instruks]);
  useEffect(() => {
    if (!lagret) return;
    const t = setTimeout(() => settLagret(false), 1600);
    return () => clearTimeout(t);
  }, [lagret]);

  const endret = utkast.trim() !== instruks.trim();
  const forsteLinje = instruks.trim().split("\n")[0];

  const lagreNa = useCallback(async (): Promise<boolean> => {
    if (pagaende.current) await pagaende.current;
    const { utkast: tekst, instruks: lagretTekst, lagre: send } = siste.current;
    if (tekst.trim() === lagretTekst.trim()) return true;
    sendt.current = tekst;
    const p = send(tekst);
    pagaende.current = p;
    if (montert.current) settLagrer(true);
    const ok = await p;
    pagaende.current = null;
    if (!ok) sendt.current = null;
    if (montert.current) {
      settLagrer(false);
      if (ok) settLagret(true);
    }
    return ok;
  }, []);

  useEffect(() => {
    montert.current = true;
    lagreUtkast.current = lagreNa;
    return () => {
      montert.current = false;
      lagreUtkast.current = null;
      // Siden lukkes (navigasjon uten blur): ta vare på utkastet.
      const { utkast: tekst, instruks: lagretTekst, lagre: send } = siste.current;
      if (!pagaende.current && tekst.trim() !== lagretTekst.trim()) void send(tekst);
    };
  }, [lagreNa, lagreUtkast]);

  const forkast = () => settUtkast(instruks);

  return (
    <section className="pr-instrukser">
      <button
        type="button"
        className="pr-fold"
        aria-expanded={apen}
        aria-controls={id}
        title="Gjelder alle samtaler i prosjektet"
        onClick={() => {
          settApen((v) => !v);
          if (!apen) requestAnimationFrame(() => felt.current?.focus());
        }}
      >
        <IkonHoyre />
        <span>Instrukser</span>
        {!apen && forsteLinje && <span className="pr-fold-hint">{forsteLinje}</span>}
      </button>
      {apen && (
        <div
          id={id}
          className="pr-instruks"
          onBlur={(e) => {
            // Lagre når fokus går ut av instruksene – ikke når det flytter seg til «Avbryt» eller «Lagre».
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void lagreNa();
          }}
        >
          <textarea
            ref={felt}
            className="felt pr-instruks-felt"
            value={utkast}
            onChange={(e) => settUtkast(e.target.value)}
            placeholder="F.eks. «Svar alltid på nynorsk.»"
            aria-label="Instrukser"
            maxLength={20000}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void lagreNa();
              } else if (e.key === "Escape" && endret) {
                e.preventDefault();
                forkast();
              }
            }}
          />
          {(endret || lagret) && (
            <div className="pr-instruks-knapper">
              {endret ? (
                <>
                  {/* mousedown flytter ikke fokus, så et klikk på Avbryt lagrer ikke utkastet først (Safari gir ingen relatedTarget). */}
                  <button type="button" className="knapp tekst liten" onMouseDown={(e) => e.preventDefault()} onClick={forkast}>Avbryt</button>
                  <button type="button" className="knapp primar liten" onClick={() => void lagreNa()} disabled={lagrer} title="Lagre (Ctrl Enter)">
                    Lagre
                  </button>
                </>
              ) : (
                <span className="pr-lagret" role="status">Lagret</span>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/* ---------- ⋯-meny: Endre navn, Bytt mappe, Slett prosjekt ---------- */
function ProsjektMeny({ knapp, nyttNavn, byttMappe, slett }: {
  knapp: RefObject<HTMLButtonElement | null>;
  nyttNavn: () => void;
  byttMappe: () => void;
  slett: () => void;
}) {
  const [apen, settApen] = useState(false);
  const ramme = useRef<HTMLDivElement>(null);
  const liste = useRef<HTMLDivElement>(null);

  const lukk = useCallback(
    (tilbake = true) => {
      settApen(false);
      if (tilbake) requestAnimationFrame(() => knapp.current?.focus());
    },
    [knapp],
  );

  useEffect(() => {
    if (!apen) return;
    requestAnimationFrame(() => liste.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus());
    const klikk = (e: MouseEvent) => {
      if (ramme.current && !ramme.current.contains(e.target as Node)) lukk(false);
    };
    document.addEventListener("mousedown", klikk);
    return () => document.removeEventListener("mousedown", klikk);
  }, [apen, lukk]);

  const tast = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!apen) return;
    const punkter = Array.from(liste.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
    const i = punkter.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const neste = e.key === "ArrowDown" ? (i + 1) % punkter.length : (i - 1 + punkter.length) % punkter.length;
      punkter[neste]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      punkter[e.key === "Home" ? 0 : punkter.length - 1]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      lukk();
    } else if (e.key === "Tab") lukk(false);
  };

  const velg = (handling: () => void) => () => {
    lukk(false);
    handling();
  };

  return (
    <div className="pr-meny-ramme" ref={ramme} onKeyDown={tast}>
      <button
        ref={knapp}
        type="button"
        className={`knapp tekst ikonknapp liten pr-mer${apen ? " aktiv" : ""}`}
        aria-label="Mer"
        title="Mer"
        aria-haspopup="menu"
        aria-expanded={apen}
        onClick={() => (apen ? lukk(false) : settApen(true))}
      >
        <IkonPrikker />
      </button>
      {apen && (
        <div className="popover pr-meny" role="menu" aria-label="Prosjekt" ref={liste}>
          <button type="button" role="menuitem" onClick={velg(nyttNavn)}>
            <IkonBlyant /> Endre navn
          </button>
          <button type="button" role="menuitem" onClick={velg(byttMappe)}>
            <IkonMappe /> Bytt mappe
          </button>
          <div className="pr-meny-skille" role="separator" />
          <button type="button" role="menuitem" className="pr-meny-slett" onClick={velg(slett)}>
            <IkonSlett /> Slett prosjekt
          </button>
        </div>
      )}
    </div>
  );
}
