import { Fragment, useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { api, type Laermappestatus, type Laermapperesultat, type SporId } from "../../api";
import { Modal, kortSti } from "../../komponenter/Felles";
import { IkonMappe } from "../../komponenter/Ikoner";
import { useHoldInnenfor } from "../../komponenter/InfoKnapp";
import { MappeVelger } from "../../komponenter/MappeVelger";
import { laerKlarTekst, laermappetilstand, tekst, tekstdeler, visLaerkort, type Tekstnokkel } from "../../kurscase";
import { skrivebord } from "../../skrivebord";

/*
 * Lær-mappen: kortet «Lag en Lær-mappe?» på sporsiden, mappeknappen med
 * popoveren i verktøyraden, og dialogen som «Start case» viser når casen trenger mappen. Den eneste stien grensesnittet
 * sender, er forelderen brukeren velger. Resten regner serveren ut.
 */

type Kropp = { forelder?: string; gjenopprett?: true; caser?: string[] };

const lagLaermappe = (kropp: Kropp) => api.send<Laermapperesultat>("/kurs/laermappe", kropp);

/** Antallet casemapper som finnes etter at mappen er laget. */
const antallEtter = (r: Laermapperesultat) => (r.laermappe.valgt ? r.laermappe.antall : r.laget.length + r.fantes.length);

/** Dialoger legges rett i <body>, så de ligger over alt og ikke påvirkes av sidens oppsett. */
const iBody = (node: ReactNode) => (typeof document === "undefined" ? node : createPortal(node, document.body));

/**
 * Velger forelderen til Lær-mappen: operativsystemets mappevelger i skrivebordsappen, ellers Leivs egen (MappeVelger),
 * som starter i hjemmemappen. Gir null når brukeren avbryter.
 */
function useForelderVelger(hjem?: string) {
  const [venter, settVenter] = useState<{ svar: (sti: string | null) => void } | null>(null);
  const velg = useCallback((): Promise<string | null> => {
    const app = skrivebord();
    if (app) return app.velgMappe().catch(() => null);
    return new Promise((svar) => settVenter({ svar }));
  }, []);
  const ferdig = (sti: string | null) => {
    venter?.svar(sti);
    settVenter(null);
  };
  const velger = venter ? iBody(<MappeVelger start={hjem ?? ""} velg={(sti) => ferdig(sti)} lukk={() => ferdig(null)} />) : null;
  return { velg, velger };
}

/** Stien i mono, kortet med ~ for hjemmemappen, og hele stien i `title`. */
function Sti({ sti, hjem }: { sti: string; hjem?: string }) {
  return (
    <span className="ku-laer-sti" title={sti}>
      {kortSti(sti, hjem)}
    </span>
  );
}

/** En tekst fra kurscase-tekst.json der {sti} er stien i mono. */
function MedSti({ nokkel, sti, hjem }: { nokkel: Tekstnokkel; sti: string; hjem?: string }) {
  return (
    <>
      {tekstdeler(nokkel).map((d, i) =>
        typeof d === "string" ? <Fragment key={i}>{d}</Fragment> : d.plass === "sti" ? <Sti key={i} sti={sti} hjem={hjem} /> : null,
      )}
    </>
  );
}

const stiFor = (l: Laermappestatus) => (l.valgt ? l.sti : l.forslag);

/* ---------- Kortet på sporsiden ---------- */

/**
 * «Lag en Lær-mappe?» over «Start med …» når en retning er valgt og mappen verken er laget eller avslått. Etter «Lag
 * mappen» blir kortet én dempet linje som står til brukeren forlater siden. Etter «Ikke nå» forsvinner det.
 */
export function Laermappekort({ laermappe, valgt, hjem, oppdater, etterAvsla }: {
  laermappe: Laermappestatus;
  valgt: SporId | null;
  hjem?: string;
  oppdater: (l: Laermappestatus) => void;
  /** Kortet er borte: fokus til «Start med …» (ellers faller det til <body>). */
  etterAvsla: () => void;
}) {
  const [klar, settKlar] = useState<number | null>(null);
  const [opptatt, settOpptatt] = useState<"lag" | "avsla" | "annet" | null>(null);
  const [feil, settFeil] = useState("");
  const [apneFeil, settApneFeil] = useState("");
  const linje = useRef<HTMLParagraphElement>(null);
  const tittelId = useId();
  const { velg, velger } = useForelderVelger(hjem);

  useEffect(() => {
    if (klar !== null) linje.current?.focus({ preventScroll: true });
  }, [klar]);

  const lag = async (hvem: "lag" | "annet", kropp: Kropp) => {
    settOpptatt(hvem);
    settFeil("");
    try {
      const r = await lagLaermappe(kropp);
      oppdater(r.laermappe);
      settKlar(antallEtter(r));
    } catch (e) {
      settFeil((e as Error).message);
    } finally {
      settOpptatt(null);
    }
  };

  const avsla = async () => {
    settOpptatt("avsla");
    settFeil("");
    try {
      const r = await api.send<{ laermappe: Laermappestatus }>("/kurs/laermappe", { avsla: true });
      oppdater(r.laermappe);
      etterAvsla();
    } catch (e) {
      settFeil((e as Error).message);
      settOpptatt(null);
    }
  };

  const annetSted = async () => {
    if (opptatt) return;
    const forelder = await velg();
    if (forelder) await lag("annet", { forelder });
  };

  const apne = async () => {
    settApneFeil("");
    try {
      await api.send("/kurs/laermappe/apne");
    } catch (e) {
      settApneFeil((e as Error).message);
    }
  };

  if (klar !== null) {
    return (
      <div className="ku-laer-klar">
        <p ref={linje} tabIndex={-1}>
          <IkonMappe str={16} />
          <span>{laerKlarTekst(klar)}</span>
          <button type="button" className="knapp lenke" onClick={() => void apne()}>
            {tekst("apneMappen")}
          </button>
        </p>
        {apneFeil && (
          <p className="feilmelding ku-laer-feil" role="alert">
            {apneFeil}
          </p>
        )}
      </div>
    );
  }
  if (!visLaerkort(laermappe, valgt) || laermappe.valgt) return null;

  return (
    <section className="kort ku-laer" aria-labelledby={tittelId}>
      <span className="ku-laer-ikon" aria-hidden="true">
        <IkonMappe str={20} />
      </span>
      <div className="ku-laer-innhold">
        <h2 id={tittelId} className="ku-laer-tittel">
          {tekst("laerTittel")}
        </h2>
        <p className="ku-laer-linje">
          <MedSti nokkel="laerLinje" sti={laermappe.forslag} hjem={hjem} />
        </p>
        <div className="ku-laer-knapper">
          <button type="button" className="knapp primar" aria-busy={opptatt === "lag" || undefined} onClick={() => !opptatt && void lag("lag", {})}>
            {opptatt === "lag" && <span className="spinner" aria-hidden="true" />}
            {tekst("laerLag")}
          </button>
          <button type="button" className="knapp tekst" aria-busy={opptatt === "avsla" || undefined} onClick={() => !opptatt && void avsla()}>
            {tekst("laerIkkeNa")}
          </button>
          <button type="button" className="knapp lenke ku-laer-annet" aria-busy={opptatt === "annet" || undefined} onClick={() => void annetSted()}>
            {tekst("laerAnnetSted")}
          </button>
        </div>
        {feil && (
          <p className="feilmelding ku-laer-feil" role="alert">
            {feil}
          </p>
        )}
      </div>
      {velger}
    </section>
  );
}

/* ---------- Mappeknappen og popoveren ---------- */

/**
 * Mappeknappen i verktøyraden på sporsiden. Popoveren viser stien med «Åpne mappen» og «Velg et annet sted», eller
 * «Lag mappen» når den ikke er laget, eller «Lag den på nytt» når den er borte. Esc lukker og gir fokus til knappen.
 */
export function Laermappeknapp({ laermappe, hjem, oppdater }: { laermappe: Laermappestatus; hjem?: string; oppdater: (l: Laermappestatus) => void }) {
  const [apen, settApen] = useState(false);
  const [opptatt, settOpptatt] = useState(false);
  const [feil, settFeil] = useState("");
  const [gamleBlir, settGamleBlir] = useState(false);
  const rot = useRef<HTMLSpanElement>(null);
  const knapp = useRef<HTMLButtonElement>(null);
  const boble = useRef<HTMLDivElement>(null);
  const id = useId();
  const { velg, velger } = useForelderVelger(hjem);
  const tilstand = laermappetilstand(laermappe);
  useHoldInnenfor(boble, apen);

  const lukk = useCallback((fokus: boolean) => {
    settApen(false);
    settFeil("");
    settGamleBlir(false);
    if (fokus) knapp.current?.focus();
  }, []);

  // Første knapp i popoveren får fokus når den åpnes, og når innholdet byttes (knappen du sto på, er borte).
  useEffect(() => {
    if (apen) boble.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [apen, tilstand]);

  // Klikk utenfor lukker, men ikke mens mappevelgeren er åpen (den ligger over alt).
  const velgerApen = Boolean(velger);
  useEffect(() => {
    if (!apen || velgerApen) return;
    const ute = (e: PointerEvent) => {
      if (rot.current && !rot.current.contains(e.target as Node)) lukk(false);
    };
    document.addEventListener("pointerdown", ute, true);
    return () => document.removeEventListener("pointerdown", ute, true);
  }, [apen, velgerApen, lukk]);

  const send = async (kropp: Kropp, nyttSted = false) => {
    settOpptatt(true);
    settFeil("");
    try {
      const r = await lagLaermappe(kropp);
      const forrige = laermappe;
      oppdater(r.laermappe);
      settGamleBlir(nyttSted && forrige.valgt && forrige.finnes && r.laermappe.valgt && r.laermappe.sti !== forrige.sti);
    } catch (e) {
      settFeil((e as Error).message);
    } finally {
      settOpptatt(false);
    }
  };

  const annetSted = async () => {
    if (opptatt) return;
    const forelder = await velg();
    if (forelder) await send({ forelder }, true);
  };

  const apne = async () => {
    settFeil("");
    try {
      await api.send("/kurs/laermappe/apne");
    } catch (e) {
      settFeil((e as Error).message);
    }
  };

  // Mappen kan være slettet eller flyttet siden kurset ble lastet: statusen hentes på nytt når popoveren åpnes.
  const vis = () => {
    settApen(true);
    api
      .hent<{ laermappe?: Laermappestatus }>("/kurs")
      .then((d) => d.laermappe && oppdater(d.laermappe))
      .catch(() => {});
  };

  return (
    <span className="ku-laer-knapp" ref={rot}>
      <button
        ref={knapp}
        type="button"
        className={`knapp tekst ikonknapp liten${apen ? " aktiv" : ""}`}
        aria-label={tekst("laerKnapp")}
        title={tekst("laerKnapp")}
        aria-expanded={apen}
        aria-controls={apen ? id : undefined}
        onClick={() => (apen ? lukk(false) : vis())}
        onKeyDown={(e) => {
          if (e.key === "Escape" && apen) {
            e.stopPropagation();
            lukk(true);
          }
        }}
      >
        <IkonMappe str={17} />
      </button>
      {apen && (
        <div
          ref={boble}
          id={id}
          className="popover ku-laer-pop"
          role="dialog"
          aria-label={tekst("laerKnapp")}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              lukk(true);
            }
          }}
        >
          {tilstand === "finnes" && laermappe.valgt ? (
            <>
              <p className="ku-laer-pop-sti">
                <Sti sti={laermappe.sti} hjem={hjem} />
              </p>
              <div className="ku-laer-pop-knapper">
                <button type="button" className="knapp liten" onClick={() => void apne()}>
                  {tekst("apneMappen")}
                </button>
                <button type="button" className="knapp lenke" aria-busy={opptatt || undefined} onClick={() => void annetSted()}>
                  {tekst("laerAnnetSted")}
                </button>
              </div>
              {gamleBlir && <p className="ku-laer-pop-merk">{tekst("laerGamleBlir")}</p>}
            </>
          ) : tilstand === "mangler" && laermappe.valgt ? (
            <>
              <p className="ku-laer-pop-linje">
                <MedSti nokkel="laerManglerLinje" sti={laermappe.sti} hjem={hjem} />
              </p>
              <div className="ku-laer-pop-knapper">
                <button type="button" className="knapp liten primar" aria-busy={opptatt || undefined} onClick={() => !opptatt && void send({ gjenopprett: true })}>
                  {tekst("laerLagIgjen")}
                </button>
                <button type="button" className="knapp lenke" onClick={() => void annetSted()}>
                  {tekst("laerAnnetSted")}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="ku-laer-pop-linje">{tekst("laerIkkeLaget")}</p>
              <div className="ku-laer-pop-knapper">
                <button type="button" className="knapp liten primar" aria-busy={opptatt || undefined} onClick={() => !opptatt && void send({})}>
                  {tekst("laerLag")}
                </button>
              </div>
            </>
          )}
          {feil && (
            <p className="feilmelding ku-laer-feil" role="alert">
              {feil}
            </p>
          )}
        </div>
      )}
      {velger}
    </span>
  );
}

/* ---------- Dialogen ved «Start case» ---------- */

/**
 * «Lag en Lær-mappe?» (mappen er ikke laget, eller brukeren sa «Ikke nå») eller «Fant ikke Lær-mappen» (den er borte).
 * Lager Lær-mappen og casemappene i `caser`, og gir resultatet til `ferdig`, så «Start case» fortsetter av seg selv.
 * Feil står som én linje i dialogen, og dialogen blir stående.
 */
export function LaermappeDialog({ type, laermappe, hjem, caser, ferdig, lukk }: {
  type: "ny" | "mangler";
  laermappe: Laermappestatus;
  hjem?: string;
  caser: string[];
  ferdig: (r: Laermapperesultat) => void;
  lukk: () => void;
}) {
  const [opptatt, settOpptatt] = useState<"lag" | "annet" | null>(null);
  const [feil, settFeil] = useState("");
  const { velg, velger } = useForelderVelger(hjem);

  const send = async (hvem: "lag" | "annet", kropp: Kropp) => {
    settOpptatt(hvem);
    settFeil("");
    try {
      const r = await lagLaermappe({ ...kropp, caser });
      settOpptatt(null);
      ferdig(r);
    } catch (e) {
      settFeil((e as Error).message);
      settOpptatt(null);
    }
  };

  const annetSted = async () => {
    if (opptatt) return;
    const forelder = await velg();
    if (forelder) await send("annet", { forelder });
  };

  const ny = type === "ny";
  return (
    <>
      {iBody(
        <Modal
          tittel={tekst(ny ? "laerTittel" : "laerManglerTittel")}
          lukk={lukk}
          bredde={480}
          klasse="ku-laer-dialog"
          fot={
            <>
              <button type="button" className="knapp lenke ku-laer-dialog-annet" aria-busy={opptatt === "annet" || undefined} onClick={() => void annetSted()}>
                {tekst("laerAnnetSted")}
              </button>
              <span className="mellom" />
              <button type="button" className="knapp tekst" onClick={lukk}>
                {tekst("avbryt")}
              </button>
              <button
                type="button"
                className="knapp primar"
                autoFocus
                aria-busy={opptatt === "lag" || undefined}
                onClick={() => !opptatt && void send("lag", ny ? {} : { gjenopprett: true })}
              >
                {opptatt === "lag" && <span className="spinner" aria-hidden="true" />}
                {tekst(ny ? "laerLag" : "laerLagIgjen")}
              </button>
            </>
          }
        >
          <p className="ku-laer-dialog-linje">
            <MedSti nokkel={ny ? "laerDialogLinje" : "laerManglerLinje"} sti={stiFor(laermappe)} hjem={hjem} />
          </p>
          {feil && (
            <p className="feilmelding ku-laer-feil" role="alert">
              {feil}
            </p>
          )}
        </Modal>,
      )}
      {velger}
    </>
  );
}
