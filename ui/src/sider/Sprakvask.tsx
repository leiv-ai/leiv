import { useEffect, useState, type RefObject } from "react";
import { api, type Malform, type Status, type Vaskeresultat } from "../api";
import { KopierKnapp } from "../komponenter/Felles";
import { IkonAdvarsel, IkonHake } from "../komponenter/Ikoner";
import { meldKonfigEndret, startOllama, useModellkatalog } from "../modellkatalog";
import { erUendret, tolkVaskefeil, uvasket, type Vaskefeil } from "../sprakvask";
import { useSprakvask } from "../useSprakvask";

type Stil = "klarspråk" | "formell" | "uformell";

export interface Sprakvaskutkast {
  tekst: string;
  mal: Malform;
  stil: Stil;
}

/** ⌘ Enter på Mac, Ctrl Enter ellers. */
const ER_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const SNARVEI = ER_MAC ? "⌘ Enter" : "Ctrl Enter";

const STILER: { verdi: Stil; navn: string }[] = [
  { verdi: "klarspråk", navn: "Klarspråk" },
  { verdi: "formell", navn: "Formell" },
  { verdi: "uformell", navn: "Uformell" },
];

export function Sprakvask({ status, utkast }: { status: Status; utkast: RefObject<Sprakvaskutkast | null> }) {
  const [tekst, settTekst] = useState(() => utkast.current?.tekst ?? "");
  const [mal, settMal] = useState<Malform>(() => utkast.current?.mal ?? status.konfig.malform);
  const [stil, settStil] = useState<Stil>(() => utkast.current?.stil ?? "klarspråk");
  useEffect(() => {
    utkast.current = tekst ? { tekst, mal, stil } : null;
  }, [utkast, tekst, mal, stil]);
  const [resultat, settResultat] = useState<Vaskeresultat | null>(null);
  /** Teksten som ble sendt til vasken, så siden kan si fra når Borealis ikke endret noe. */
  const [vasketFra, settVasketFra] = useState("");
  const { start, stopp, vasker, stoppet } = useSprakvask();
  const [feil, settFeil] = useState("");
  // Borealis-statusen fra /api/status: `ollama` er false når Ollama ikke svarer (da er `installert` også false).
  const [borealis, settBorealis] = useState(status.borealis);
  useEffect(() => settBorealis(status.borealis), [status.borealis]);
  // Statusen fra App kan være gammel (Ollama kan ha stoppet etter at siden ble lastet): hent den på nytt når siden åpnes.
  useEffect(() => {
    api
      .hent<Status>("/status")
      .then((s) => settBorealis(s.borealis))
      .catch(() => {});
  }, []);
  /** Vasken kunne ikke gjøres. «Ollama kjører ikke» vises som linjen med [Start Ollama] øverst, alt annet som tekst. */
  const vaskefeil = (f: Vaskefeil) => {
    if (f.kode === "ollama-nede") {
      settBorealis((b) => ({ ...b, ollama: false, installert: false }));
      settFeil("");
    } else settFeil(f.tekst);
  };
  const [starter, settStarter] = useState(false);
  const [startfeil, settStartfeil] = useState("");
  const tilgjengelig = borealis.installert;
  // Katalogen skiller «Kjører ikke» fra «Ikke installert» for Ollama. Uten katalog antas Ollama å være installert.
  const { katalog } = useModellkatalog();
  const ollamaMangler = katalog?.tilbydere.find((t) => t.id === "ollama")?.handling === "last-ned";

  /** Starter Ollama og sjekker på nytt. Status hentes også i App (via konfig-hendelsen), så andre sider får den nye. */
  const startOgSjekk = async () => {
    if (starter) return;
    settStarter(true);
    settStartfeil("");
    try {
      await startOllama().catch(() => undefined);
      const s = await api.hent<Status>("/status");
      settBorealis(s.borealis);
      meldKonfigEndret(s.konfig);
      if (!s.borealis.ollama) settStartfeil("Ollama svarer fortsatt ikke.");
    } catch (e) {
      settStartfeil((e as Error).message);
    } finally {
      settStarter(false);
    }
  };

  const vask = async () => {
    if (!tekst.trim() || vasker || !tilgjengelig) return;
    settFeil("");
    try {
      const r = await start(tekst, { mal, stil });
      if (!r) return;
      const ikke = uvasket(r);
      if (ikke) {
        settResultat(null);
        vaskefeil(ikke);
      } else {
        settVasketFra(tekst);
        settResultat(r);
      }
    } catch (e) {
      settResultat(null);
      vaskefeil(tolkVaskefeil(e));
    }
  };

  return (
    <div className="side">
      <div className="sd-innhold bredest">
        <div className="sd-topp">
          <h1 className="sd-tittel">Språkvask</h1>
          <div className="va-valg">
            {tilgjengelig && <a className="knapp tekst liten" href="#/innstillinger/sprak">Bytt modellstørrelse</a>}
            <div className="segment" role="group" aria-label="Målform">
              {(["bokmål", "nynorsk"] as Malform[]).map((m) => (
                <button key={m} type="button" aria-pressed={mal === m} onClick={() => settMal(m)}>
                  {m === "bokmål" ? "Bokmål" : "Nynorsk"}
                </button>
              ))}
            </div>
            <div className="segment" role="group" aria-label="Stil">
              {STILER.map((s) => (
                <button key={s.verdi} type="button" aria-pressed={stil === s.verdi} onClick={() => settStil(s.verdi)}>
                  {s.navn}
                </button>
              ))}
            </div>
          </div>
        </div>

        {!borealis.ollama && ollamaMangler ? (
          <p className="va-mangler">
            <span className="prikk av" aria-hidden="true" /> Ollama er ikke installert. <a href="#/innstillinger/sprak">Installer</a>
          </p>
        ) : !borealis.ollama ? (
          <p className="va-mangler" role="status">
            <span className="prikk av" aria-hidden="true" /> {startfeil || "Ollama kjører ikke."}
            <button type="button" className="knapp liten" onClick={() => void startOgSjekk()} aria-disabled={starter || undefined}>
              {starter && <span className="spinner" aria-hidden="true" />} {startfeil ? "Prøv igjen" : "Start Ollama"}
            </button>
          </p>
        ) : (
          !tilgjengelig && (
            <p className="va-mangler">
              <span className="prikk av" aria-hidden="true" /> NB Borealis er ikke installert. <a href="#/innstillinger/sprak">Installer</a>
            </p>
          )
        )}

        <div className="va-felt">
          <textarea
            className="va-boks va-inn"
            aria-label="Tekst"
            placeholder="Lim inn tekst …"
            value={tekst}
            onChange={(e) => settTekst(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void vask();
              }
            }}
          />
          <div className={`va-boks va-ut${resultat && !resultat.vasket ? " tom" : ""}`} role="region" aria-label="Vasket tekst" aria-live="polite" aria-busy={vasker}>
            {vasker ? (
              <span className="va-arbeider">
                <span className="nordlyslinje aktiv" />
              </span>
            ) : resultat ? (
              resultat.vasket && erUendret(vasketFra, resultat.tekst) ? (
                <div className="va-uendret">
                  <IkonHake str={18} />
                  <p>
                    <strong>Ingenting å endre</strong>
                    <span>NB Borealis lot teksten stå som den er.</span>
                  </p>
                </div>
              ) : resultat.vasket ? (
                <>
                  <div className="va-resultat">{resultat.tekst}</div>
                  <div className="va-verktoy">
                    {resultat.modell && <span className="prikk nordlys" role="img" title={`${resultat.modell} · lokal`} aria-label={`Vasket med ${resultat.modell}`} />}
                    <KopierKnapp tekst={resultat.tekst} ikon />
                  </div>
                </>
              ) : (
                <span className="va-melding">{uvasket(resultat)?.tekst}</span>
              )
            ) : null}
          </div>
        </div>

        <div className="va-bunn">
          {resultat && resultat.advarsler.length > 0 ? (
            <p className="va-advarsel" title={resultat.advarsler.join("\n")}>
              <IkonAdvarsel str={15} /> Kontroller: {resultat.advarsler.join(" · ")}
            </p>
          ) : (
            <span />
          )}
          <button
            type="button"
            className="knapp primar"
            onClick={vasker ? stopp : vask}
            disabled={!vasker && (!tekst.trim() || !tilgjengelig)}
            title={vasker ? undefined : tilgjengelig ? `Vask med NB Borealis (${SNARVEI}) – teksten forlater ikke maskinen` : borealis.ollama ? "Krever NB Borealis" : "Krever at Ollama kjører"}
            aria-keyshortcuts={vasker ? undefined : ER_MAC ? "Meta+Enter" : "Control+Enter"}
          >
            {vasker ? "Stopp språkvask" : "Vask"}
          </button>
        </div>
        {stoppet && <p className="va-melding" role="status">Språkvasken er stoppet.</p>}
        {feil && <p className="sd-feil" role="alert">{feil}</p>}
      </div>
    </div>
  );
}
