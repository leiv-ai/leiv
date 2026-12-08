import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import {
  api, Apifeil, filtype, type Casefremdrift, type Casefremdriftpost, type Casesammendrag, type Casestatus, type Casesvar,
  type Laermappestatus, type Laermapperesultat,
} from "../../api";
import { Modal } from "../../komponenter/Felles";
import { IkonHake, IkonHoyre } from "../../komponenter/Ikoner";
import {
  caseAdresse, caseAnker, dataMerke, filbrikker, fremdriftFor, harCasemappe, kortOvertittel, kortvisning, startTekst,
  startplan, statuslinje, tekst,
} from "../../kurscase";
import { svgId, vardeform } from "./landskapsgeometri";
import { LaermappeDialog } from "./Laermappe";

/*
 * Casekortet på modulsiden: overtittel med tid og merket for dataene, tittel, kort
 * tekst, filene, «Start case», statuslinjen og ⋯ med «Åpne mappen» og «Tilbakestill case».
 * «Start case» sørger for at casemappen finnes og går til forsiden med #/?case=<id>&del=<n>. Ingenting sendes.
 */

/**
 * Statusen for en case. Kort som spør samtidig (de fire delkortene i modul 12), deler ett kall. Når svaret er kommet,
 * spør neste kort på nytt, så statusen aldri er gammel.
 */
const statuskall = new Map<string, Promise<Casesvar>>();
function hentStatus(id: string, ny = false): Promise<Casesvar> {
  const pagar = statuskall.get(id);
  if (pagar && !ny) return pagar;
  const svar = api.hent<Casesvar>(`/kurs/caser/${encodeURIComponent(id)}`);
  statuskall.set(id, svar);
  const ferdig = () => {
    if (statuskall.get(id) === svar) statuskall.delete(id);
  };
  svar.then(ferdig, ferdig);
  return svar;
}

/** Den lille ⋯-menyen: piltaster, Home/End og Enter. Esc og Tab lukker, og Esc gir fokus tilbake til knappen. */
function CaseMeny({ apneMappen, tilbakestill, knapp }: { apneMappen: () => void; tilbakestill: () => void; knapp: RefObject<HTMLButtonElement | null> }) {
  const [apen, settApen] = useState(false);
  const ramme = useRef<HTMLDivElement>(null);
  const liste = useRef<HTMLDivElement>(null);
  const id = useId();

  const lukk = useCallback(
    (fokus: boolean) => {
      settApen(false);
      if (fokus) knapp.current?.focus();
    },
    [knapp],
  );

  useEffect(() => {
    if (!apen) return;
    liste.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    const ute = (e: PointerEvent) => {
      if (ramme.current && !ramme.current.contains(e.target as Node)) lukk(false);
    };
    document.addEventListener("pointerdown", ute, true);
    return () => document.removeEventListener("pointerdown", ute, true);
  }, [apen, lukk]);

  const tast = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!apen) return;
    const alle = [...(liste.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const i = alle.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      alle[e.key === "ArrowDown" ? (i + 1) % alle.length : (i - 1 + alle.length) % alle.length]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      alle[e.key === "Home" ? 0 : alle.length - 1]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      lukk(true);
    } else if (e.key === "Tab") lukk(false);
  };

  const velg = (handling: () => void) => {
    lukk(true);
    handling();
  };

  return (
    <div className="ku-case-meny" ref={ramme} onKeyDown={tast}>
      <button
        ref={knapp}
        type="button"
        className={`knapp tekst ikonknapp liten${apen ? " aktiv" : ""}`}
        aria-label={tekst("mer")}
        title={tekst("mer")}
        aria-haspopup="menu"
        aria-expanded={apen}
        aria-controls={apen ? id : undefined}
        onClick={() => (apen ? lukk(false) : settApen(true))}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5.5" cy="12" r="1.6" />
          <circle cx="12" cy="12" r="1.6" />
          <circle cx="18.5" cy="12" r="1.6" />
        </svg>
      </button>
      {apen && (
        <div className="popover ku-case-menyliste" role="menu" id={id} aria-label={tekst("mer")} ref={liste}>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => velg(apneMappen)}>
            {tekst("apneMappen")}
          </button>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => velg(tilbakestill)}>
            {tekst("tilbakestill")}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Flisen til venstre i casekortet: en rygg og en varde på
 * natthimmelen. Varden lyser grønt når casen er prøvd, som vardene i landskapet. Pynt (aria-hidden). Id-en til gløden er
 * unik for hvert kort (useId), så fire kort på samme side ikke deler den.
 */
export function Vardeflis({ tent }: { tent: boolean }) {
  const glod = `ku-glod-${svgId(useId())}`;
  const { kropp, fuger } = vardeform(22, 34, 0.62);
  return (
    <svg viewBox="0 0 44 44" width="44" height="44" focusable="false">
      {tent && (
        <defs>
          <radialGradient id={glod}>
            <stop offset="0" stopOpacity=".6" style={{ stopColor: "var(--ls-tent)" }} />
            <stop offset=".35" stopOpacity=".2" style={{ stopColor: "var(--ls-glod)" }} />
            <stop offset="1" stopOpacity="0" style={{ stopColor: "var(--ls-glod)" }} />
          </radialGradient>
        </defs>
      )}
      <path d="M0 44V35C10 33 18 34 26 33C34 32 40 31 44 30V44Z" className="ls-s" />
      <path d="M0 35C10 33 18 34 26 33C34 32 40 31 44 30" className="ls-k" fill="none" strokeOpacity=".35" strokeWidth=".8" />
      {tent && <circle cx="22" cy="24.7" r="23.6" fill={`url(#${glod})`} />}
      {tent ? <path d={kropp} className="ls-t" /> : <path d={kropp} className="ls-g" strokeOpacity=".7" strokeWidth=".8" />}
      {fuger && <path d={fuger} fill="none" className={tent ? undefined : "ls-k"} stroke={tent ? "#0B3B2A" : undefined} strokeOpacity={tent ? 0.6 : 0.38} strokeWidth=".6" strokeLinecap="round" />}
    </svg>
  );
}

export function Casekort({ id, del, sammendrag, laermappe, hjem, casefremdrift, oppdaterLaermappe, oppdaterCasefremdrift }: {
  id: string;
  del?: number;
  /** Casen fra GET /api/kurs. Mangler den, finnes ikke casen. */
  sammendrag?: Casesammendrag;
  laermappe: Laermappestatus;
  hjem?: string;
  casefremdrift: Casefremdrift;
  oppdaterLaermappe: (l: Laermappestatus) => void;
  oppdaterCasefremdrift: (id: string, post: Casefremdriftpost | null) => void;
}) {
  const v = sammendrag ? kortvisning(sammendrag, del) : undefined;
  const tittelId = useId();
  const anker = caseAnker(id, del);
  const [status, settStatus] = useState<Casestatus>();
  const [tilbakestilt, settTilbakestilt] = useState(false);
  const [opptatt, settOpptatt] = useState(false);
  const [feil, settFeil] = useState("");
  const [dialog, settDialog] = useState<"ny" | "mangler" | null>(null);
  const [tilbakestiller, settTilbakestiller] = useState<{ opptatt: boolean; feil: string } | null>(null);
  const merKnapp = useRef<HTMLButtonElement>(null);

  // Statusen (filene og fremdriften) hentes når kortet vises og Lær-mappen er valgt. Feiler kallet, vises ingen status.
  const valgt = laermappe.valgt;
  const finnes = Boolean(v);
  const oppdaterStatus = useCallback(
    async (ny = false) => {
      try {
        const s = await hentStatus(id, ny);
        settStatus(s.status);
        oppdaterCasefremdrift(id, s.fremdrift);
      } catch {
        settStatus(undefined);
      }
    },
    [id, oppdaterCasefremdrift],
  );
  useEffect(() => {
    if (valgt && finnes) void oppdaterStatus();
  }, [valgt, finnes, oppdaterStatus]);

  if (!sammendrag || !v) {
    return <p className="ku-case-tom" id={anker}>{tekst("fantIkke")}</p>;
  }

  const merke = dataMerke(sammendrag.data, sammendrag.kilder);
  const filer = filbrikker(v.filer);
  const linje = statuslinje(status, fremdriftFor(casefremdrift, id, del), tilbakestilt);

  const ga = () => {
    location.hash = caseAdresse(id, del);
  };

  const start = async () => {
    if (opptatt) return;
    settFeil("");
    const plan = startplan(laermappe);
    if (plan !== "videre") return settDialog(plan === "dialog-ny" ? "ny" : "mangler");
    settOpptatt(true);
    try {
      // Lager casemappen hvis den mangler. En casemappe som finnes, røres ikke.
      const r = await api.send<Laermapperesultat>("/kurs/laermappe", { caser: [id] });
      oppdaterLaermappe(r.laermappe);
      ga();
    } catch (e) {
      if (e instanceof Apifeil && e.status === 409 && e.data.kode === "mangler" && laermappe.valgt) {
        oppdaterLaermappe({ ...laermappe, finnes: false, antall: 0 });
        settDialog("mangler");
      } else settFeil((e as Error).message);
    } finally {
      settOpptatt(false);
    }
  };

  const etterDialog = (r: Laermapperesultat) => {
    oppdaterLaermappe(r.laermappe);
    settDialog(null);
    ga();
  };

  const apneMappen = async () => {
    settFeil("");
    try {
      await api.send(`/kurs/caser/${encodeURIComponent(id)}/apne`);
    } catch (e) {
      settFeil((e as Error).message);
    }
  };

  const tilbakestill = async () => {
    if (tilbakestiller?.opptatt) return;
    settTilbakestiller({ opptatt: true, feil: "" });
    try {
      const r = await api.send<{ status: Casestatus; arkiv: string }>(`/kurs/caser/${encodeURIComponent(id)}/tilbakestill`);
      settStatus(r.status);
      settTilbakestilt(true);
      settTilbakestiller(null);
      void oppdaterStatus(true);
    } catch (e) {
      // 409 «Leiv jobber i casen nå …» eller «En fil i casen er åpen …»: teksten står i dialogen, og dialogen blir stående.
      settTilbakestiller({ opptatt: false, feil: (e as Error).message });
    }
  };

  return (
    <aside className="ku-case" id={anker} tabIndex={-1} aria-labelledby={tittelId}>
      <span className="ku-case-merke ku-nattbilde" aria-hidden="true">
        <Vardeflis tent={Boolean(linje.provd)} />
      </span>
      <div className="ku-case-over">
        <span>{kortOvertittel(v)}</span>
        <span className="etikett ku-case-data" title={merke.tittel}>
          {merke.tekst}
        </span>
      </div>
      <p className="ku-case-tittel" id={tittelId}>
        {v.tittel}
      </p>
      <p className="ku-case-kort">{v.kort}</p>
      {v.filer.length > 0 && (
        <ul className="ku-case-filer" aria-label={tekst("filene")}>
          {filer.vis.map((f) => {
            const t = filtype(f.navn);
            return (
              <li key={f.sti} className="brikke ku-case-fil" title={`kilde/${f.sti}`}>
                <span className={`filtype ${t.klasse}`} aria-hidden="true">
                  {t.kort}
                </span>
                <span className="navn">{f.navn}</span>
              </li>
            );
          })}
          {filer.flere > 0 && (
            <li className="ku-case-flere" title={filer.flereTittel}>
              {filer.flereTekst}
            </li>
          )}
        </ul>
      )}
      <div className="ku-case-rad">
        <button
          type="button"
          className="knapp ku-case-start"
          aria-label={tekst("startEtikett", { tittel: v.del ? `${v.casetittel} · ${v.tittel}` : v.tittel })}
          title={tekst("startTittel")}
          aria-busy={opptatt || undefined}
          onClick={() => void start()}
        >
          {startTekst(v.del)} <IkonHoyre str={15} />
        </button>
        <span className="ku-case-status" aria-live="polite">
          {linje.provd && (
            <span className="ku-case-provd">
              <IkonHake str={13} aria-hidden="true" />
              <span>{linje.provd.tekst}</span>
              {linje.provd.samtale && (
                <>
                  <span aria-hidden="true"> · </span>
                  <a href={`#/samtale/${encodeURIComponent(linje.provd.samtale)}`}>{tekst("apneSamtalen")}</a>
                </>
              )}
            </span>
          )}
          {linje.provd && linje.merknad && <span aria-hidden="true"> · </span>}
          {linje.merknad && (
            <span className="ku-case-merknad" title={linje.merknad.tittel}>
              {linje.merknad.tekst}
            </span>
          )}
        </span>
        {harCasemappe(status) && <CaseMeny knapp={merKnapp} apneMappen={() => void apneMappen()} tilbakestill={() => settTilbakestiller({ opptatt: false, feil: "" })} />}
      </div>
      {feil && (
        <p className="feilmelding ku-case-feil" role="alert">
          {feil}
        </p>
      )}

      {dialog && (
        <LaermappeDialog
          type={dialog}
          laermappe={laermappe}
          hjem={hjem}
          caser={[id]}
          ferdig={etterDialog}
          lukk={() => settDialog(null)}
        />
      )}

      {tilbakestiller &&
        createPortal(
          <Modal
            tittel={tekst("tilbakestillTittel")}
            lukk={() => settTilbakestiller(null)}
            bredde={460}
            klasse="ku-case-dialog"
            fot={
              <>
                <button type="button" className="knapp tekst" onClick={() => settTilbakestiller(null)}>
                  {tekst("avbryt")}
                </button>
                <button
                  type="button"
                  className="knapp primar"
                  autoFocus
                  aria-busy={tilbakestiller.opptatt || undefined}
                  onClick={() => void tilbakestill()}
                >
                  {tilbakestiller.opptatt && <span className="spinner" aria-hidden="true" />}
                  {tekst("tilbakestillKnapp")}
                </button>
              </>
            }
          >
            <p className="ku-case-dialog-tekst">{tekst("tilbakestillTekst")}</p>
            {tilbakestiller.feil && (
              <p className="feilmelding ku-case-feil" role="alert">
                {tilbakestiller.feil}
              </p>
            )}
          </Modal>,
          document.body,
        )}
    </aside>
  );
}
