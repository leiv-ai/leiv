import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { abonnementTillatt, api, Apifeil, erLokal, minneApi, type Konfig, type Malform, type OmMeg, type Status, type Tilgang } from "../api";
import { Bryter, Fremdrift, KopierKnapp, Modal, Ordmerke, kortSti } from "../komponenter/Felles";
import { InfoKnapp } from "../komponenter/InfoKnapp";
import { Nokkelinfo } from "../komponenter/Nokkelinfo";
import { MappeVelger } from "../komponenter/MappeVelger";
import { Endepunktskjema } from "../komponenter/ModellOppsett";
import { BorealisStorrelser } from "../komponenter/BorealisStorrelser";
import { LastNedOllama, LastNedOllamaVisning, useLastNedOllama } from "../komponenter/LastNedOllama";
import { OLLAMATEKSTER, prosenttekst } from "../ollamanedlasting";
import { fokusNarBorte } from "../fokus";
import { Nordlys } from "../komponenter/Nordlys";
import { IkonAdvarsel, IkonHake, IkonKurs, IkonLas, IkonLasOpp, IkonLov, IkonMappe, IkonNettleser, IkonSamtale, IkonTerminal } from "../komponenter/Ikoner";
import { PYTHONTEKSTER, prosent as pythonprosent, pythonvalg } from "../python";
import {
  HANDLINGSTEKST, INNLOGGINGSTEKST, INSTALLASJONSTEKST, KNAPPETEKSTER, TILBYDER_FOR_AGENT, lyttPaAgenter, prosent, statustekst, useAgentoppsett,
  type AgentId, type Agentoppsett,
} from "../kontoer";
import { nokkelstatus } from "../komponenter/nokkelstatus";
import { FULL_TILGANG_MERKNAD } from "../komponenter/samtale/tilgangsvalg";
import { hentModellkatalog, lagreTilbydernokkel, velgKatalogmodell, type Katalogmodell, type Modellkatalog, type TilbyderId } from "../modellkatalog";
import { kortModellnavn } from "../modellnavn";
import {
  ANDRE_TILBYDERE, AUTOVASKTEKSTER, FORESLATT_MAPPE, LOKALTEKSTER, MAC_TILLATELSER, NETTLESERTEKSTER, NOKKELLENKER, NOKKELSIDER, NOKKELTEKSTER, NOKKELTILBYDERE, RAD_OM_ARBEIDSMAPPE, TEKSTER, TRINN, arbeidsmappeAdvarsel, borealisIBruk,
  borealisvalg, foreslattMappeVisning, harModellFra, kanFortsette, modellsammendrag, nettleservalg, skalSlaPaAutoVask, skalSlaPaBorealis, tilbyderFor, visAutoVask,
} from "../oppstart";
import { skrivebord } from "../skrivebord";
import { Datalinje, Minnehjelp } from "../komponenter/Datalinje";
import { Erfaringsrad, Omfeltet } from "../komponenter/OmMeg";
import { harOmMeg, hentMinne, useMinneoversikt } from "../minne";
import { ERFARINGSFELT, TEKSTFELT, VEIVISER } from "../minnetekster";

export { TEKSTER, TRINN, kanFortsette };

/* =====================================================================
   Oppstartsveiviseren: nordlyset ligger fast bak
   alle trinnene. De første fire introduksjonssidene leder inn i oppsettet.
   ===================================================================== */

const MODELLER = 1;
const MODELLVALG = 2;
const ARBEIDSMAPPE = 3;
const KI = 4;
const BOREALIS = 5;
const OM_DEG = 6;
const KLAR = 7;

type Variant = "27b" | "4b";
type Borealismodus = "valg" | "ollama" | "laster" | "ferdig" | "avslatt";

/** «15,7 GB» – norsk desimalkomma. */
const gb = (n: number) => `${n.toLocaleString("nb-NO", { maximumFractionDigits: 1 })} GB`;

export function Veiviser({ status, oppdater, ferdig, lukkIntroduksjon }: {
  status: Status; oppdater: () => Promise<unknown>; ferdig: (tilKurs: boolean) => void; lukkIntroduksjon?: () => void;
}) {
  const [trinn, settTrinn] = useState(0);
  const [lengst, settLengst] = useState(0);
  const [lagrerMappe, settLagrerMappe] = useState(false);
  /** En lokal modell er markert i Lokal modell-kortet, men ikke koblet til. */
  const [lokalMarkert, settLokalMarkert] = useState(false);
  const borealis = useBorealis(status, oppdater);
  // Nedlastingen av Ollama (felles for KI- og Borealis-trinnet). Brukeren kan gå videre imens.
  const ollamaNed = useLastNedOllama();
  // En gammel feil fra Borealis-trinnet (for eksempel «Leiv finner fortsatt ikke Ollama.») gjelder ikke lenger når
  // nedlastingen av Ollama starter. Ellers står den under fremdriften og i brikken.
  const { nullstillFeil } = borealis;
  useEffect(() => {
    if (ollamaNed.arbeider) nullstillFeil();
  }, [ollamaNed.arbeider, nullstillFeil]);
  const lov = useLovdata(status, oppdater);
  const nettleser = useLeivsNettleser(oppdater);
  const python = useLeivsPython(oppdater);
  const omDeg = useOmDeg();
  const visKontovalg = lengst >= KI;
  // Byggeinnstillingen: når `abonnement` er av, vises ingen valg for Claude Code eller Codex, og agentene sjekkes ikke.
  const abonnement = abonnementTillatt(status);
  const katalog = useKatalog(visKontovalg);
  const rull = useRef<HTMLDivElement>(null);
  const forrigeTrinn = useRef(trinn);

  // Når en agent blir klar, legges modellen til (B sin rute). Kroken lever her, så installasjon og innlogging
  // fortsetter når brukeren går videre i veiviseren.
  const konfigRef = useRef(status.konfig);
  konfigRef.current = status.konfig;
  const leggTilAgent = useCallback(
    async (id: AgentId) => {
      const tilbyder = TILBYDER_FOR_AGENT[id];
      if (harModellFra(konfigRef.current, tilbyder)) return;
      try {
        // Virker modellen ikke ennå (409 «utilgjengelig»), er den likevel lagt til: velgKatalogmodell gir da svaret.
        await velgKatalogmodell({ tilbyder, standard: !konfigRef.current.standardModell });
      } catch (e) {
        // Katalogen svarer ikke: legg til abonnementet slik Leiv gjorde før. Aldri ved 409: da finnes modellen allerede.
        if (!(e instanceof Apifeil && e.status === 409)) {
          await api.send("/modeller", { type: id, navn: id === "codex" ? "ChatGPT (abonnement)" : "Claude (abonnement)" }).catch(() => {});
        }
      }
      await oppdater();
      void katalog.hent();
    },
    [oppdater, katalog.hent],
  );
  const claude = useAgentoppsett("claude-code", { aktiv: visKontovalg && abonnement, vedKlar: () => void leggTilAgent("claude-code") });
  const codex = useAgentoppsett("codex", { aktiv: visKontovalg && abonnement, vedKlar: () => void leggTilAgent("codex") });

  const ga = (t: number) => {
    if (lagrerMappe) return;
    const n = Math.max(0, Math.min(t, TRINN.length - 1));
    settTrinn(n);
    settLengst((l) => Math.max(l, n));
  };
  const neste = () => ga(trinn + 1);

  // Nytt trinn: til toppen, og fokus på overskriften så skjermlesere leser den.
  useEffect(() => {
    if (forrigeTrinn.current === trinn) return;
    forrigeTrinn.current = trinn;
    rull.current?.scrollTo({ top: 0 });
    rull.current?.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
  }, [trinn]);

  const agenter = [claude.agent, codex.agent].flatMap((a) => (a ? [a] : []));
  const kan = kanFortsette(status.konfig, katalog.katalog, agenter);
  const ingenBorealis = status.anbefaling.niva === "ingen";
  // På Borealis-trinnet er «Installer» / «Ikke nå» selve handlingen – da trengs ikke «Neste». Mens Ollama lastes ned,
  // vises «Neste» likevel: nedlastingen fortsetter, og brikken i toppen viser fremdriften på de andre trinnene.
  const visNeste = trinn !== BOREALIS || borealis.modus !== "valg" || ingenBorealis || status.borealis.installert || ollamaNed.arbeider;
  // «Fortsett» er låst: med en markert lokal modell sier teksten hva som mangler (trykk Bruk).
  const last = lokalMarkert ? TEKSTER.fortsettBruk : TEKSTER.fortsettLast;
  const introduksjon = trinn <= ARBEIDSMAPPE;
  const delsider = introduksjon ? TRINN.slice(0, KI) : TRINN.slice(KI);

  return (
    <div className="veiviser">
      <Nordlys dempet={trinn > 0} />
      <div className="vv-rull" ref={rull}>
        {trinn === 0 ? (
          <Velkommen neste={neste} lukk={lukkIntroduksjon} />
        ) : (
          <>
            <header className="vv-topp">
              <span className="vv-topp-merke" aria-label="Leiv" role="img">
                <Ordmerke hoyde={28} />
              </span>
              <Nedlastinger trinn={trinn} borealis={borealis} agenter={[claude, codex]} ga={ga} />
              <ol className="vv-prikker" aria-label={introduksjon ? "Introduksjon" : "Oppsett"}>
                {delsider.map((t, j) => {
                  const i = introduksjon ? j : j + KI;
                  return (
                    <li key={t}>
                      <button
                        type="button"
                        className={i === trinn ? "aktiv" : i < trinn ? "ferdig" : ""}
                        onClick={() => ga(i)}
                        disabled={i > lengst || lagrerMappe}
                        aria-current={i === trinn ? "step" : undefined}
                        aria-label={`Trinn ${j + 1} av ${delsider.length}: ${t}`}
                        title={t}
                      />
                    </li>
                  );
                })}
              </ol>
            </header>

            <main className="vv-trinn" key={trinn}>
              {introduksjon && <p className="vv-trinntall">Introduksjon · {trinn + 1} av 4</p>}
              {trinn === MODELLER && (
                <>
                  <h1 tabIndex={-1}>Hva gjør en KI-modell?</h1>
                  <p className="vv-setning">Modellen tolker oppgaven, foreslår hva Leiv skal gjøre, og skriver svar til deg.</p>
                  <p className="vv-setning">{abonnement ? "Du kan bruke et abonnement eller betale for bruken med en API-nøkkel. Nøkkelen knytter bruken til kontoen din. Prisen avhenger ofte av antall små tekstbiter, kalt «tokens», i oppgaven og svaret." : NOKKELTEKSTER.modeller}</p>
                  <p className="vv-setning">{LOKALTEKSTER.modeller}</p>
                </>
              )}
              {trinn === MODELLVALG && (
                <>
                  <h1 tabIndex={-1}>Hvilke modeller kan jeg bruke?</h1>
                  {abonnement && (
                    <p className="vv-setning"><strong>Abonnement.</strong> {status.maskinvare.plattform === "win32" ? "På Windows kan du bruke et Claude-abonnement. ChatGPT-abonnement via Codex er foreløpig sperret her." : "Du kan koble til et ChatGPT- eller Claude-abonnement som støtter dette."}</p>
                  )}
                  <p className="vv-setning"><strong>API-nøkkel.</strong> {abonnement ? "Du kan bruke en nøkkel fra for eksempel Google eller Mistral. Med en skymodell får leverandøren teksten du sender til modellen." : NOKKELTEKSTER.api}</p>
                  <p className="vv-setning"><strong>På egen maskin.</strong> {LOKALTEKSTER.valg}</p>
                </>
              )}
              {trinn === KI && <Kitrinn status={status} oppdater={oppdater} katalog={katalog} claude={claude} codex={codex} leggTilAgent={leggTilAgent} vedLokalMarkert={settLokalMarkert} abonnement={abonnement} />}
              {trinn === BOREALIS && <Borealistrinn status={status} b={borealis} neste={neste} />}
              {trinn === ARBEIDSMAPPE && <Arbeidsmappetrinn status={status} oppdater={oppdater} opptatt={lagrerMappe} settOpptatt={settLagrerMappe} />}
              {trinn === OM_DEG && <OmDegtrinn o={omDeg} />}
              {trinn === KLAR && (
                <Klar lov={lov} ferdig={ferdig} status={status} borealis={borealis} nettleser={nettleser} python={python} tilKi={() => ga(KI)} tilBorealis={() => ga(BOREALIS)} omMegTom={omDeg.tom} />
              )}

              <footer className="vv-fot">
                <button type="button" className="knapp tekst" disabled={lagrerMappe} onClick={() => ga(trinn - 1)}>
                  Tilbake
                </button>
                <span className="mellom" style={{ flex: 1 }} />
                {lukkIntroduksjon && trinn < ARBEIDSMAPPE && (
                  <button type="button" className="knapp tekst" onClick={lukkIntroduksjon}>Lukk introduksjonen</button>
                )}
                {trinn === KI && (
                  <button type="button" className="knapp tekst" onClick={neste} title={TEKSTER.senereTittel}>
                    {TEKSTER.senere}
                  </button>
                )}
                {trinn === OM_DEG && (
                  <button type="button" className="knapp tekst" onClick={neste}>
                    {VEIVISER.hoppOver}
                  </button>
                )}
                {trinn === KI ? (
                  <button
                    type="button"
                    id={FORTSETT_ID}
                    className="knapp primar"
                    aria-disabled={!kan || undefined}
                    aria-describedby={kan ? undefined : "vv-last"}
                    onClick={() => kan && neste()}
                    title={kan ? undefined : last}
                  >
                    {TEKSTER.fortsett}
                  </button>
                ) : trinn === OM_DEG ? (
                  <button
                    type="button"
                    id={NESTE_ID}
                    className="knapp primar"
                    disabled={omDeg.lagrer}
                    onClick={async () => {
                      if (await omDeg.lagre()) neste();
                    }}
                  >
                    {VEIVISER.neste}
                  </button>
                ) : trinn < TRINN.length - 1 ? (
                  visNeste && (
                    <button type="button" id={NESTE_ID} className="knapp primar" disabled={lagrerMappe} onClick={trinn === ARBEIDSMAPPE && lukkIntroduksjon ? lukkIntroduksjon : neste}>
                      {trinn === ARBEIDSMAPPE && lukkIntroduksjon ? "Tilbake til innstillinger" : "Neste"}
                    </button>
                  )
                ) : (
                  <button type="button" id={NESTE_ID} className="knapp primar" onClick={() => ferdig(false)}>
                    Start
                  </button>
                )}
                {trinn === KI && !kan && (
                  <p className="vv-last" id="vv-last" aria-live="polite">
                    {last}
                  </p>
                )}
              </footer>
            </main>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------- Nedlastinger som pågår, øverst i midten ---------- */

function Nedlastinger({ trinn, borealis, agenter, ga }: { trinn: number; borealis: Borealisinstallasjon; agenter: Agentoppsett[]; ga: (t: number) => void }) {
  const brikker: ReactNode[] = [];
  const ollama = useLastNedOllama().tilstand;
  if (ollama.fase === "arbeider" && trinn !== BOREALIS && trinn !== KI) {
    brikker.push(
      <button key="ollama" type="button" className="vv-nedlasting" onClick={() => ga(BOREALIS)} title={ollama.tekst}>
        <span className="prikk nordlys" aria-hidden="true" />
        Ollama
        <span className="tall">{ollama.andel === null ? "…" : prosenttekst(ollama.andel)}</span>
      </button>,
    );
  }
  for (const o of agenter) {
    const a = o.agent;
    if (trinn === KI || !a || (a.tilstand !== "installerer" && a.tilstand !== "logger-inn")) continue;
    const p = prosent(a.fremdrift);
    brikker.push(
      <button key={a.id} type="button" className="vv-nedlasting" onClick={() => ga(KI)} title={a.fremdrift?.tekst ?? statustekst(a)}>
        <span className="prikk nordlys" aria-hidden="true" />
        {a.navn}
        <span className="tall">{a.tilstand === "logger-inn" ? "logger inn" : p === null ? "…" : `${p} %`}</span>
      </button>,
    );
  }
  if (borealis.modus === "laster" && trinn !== BOREALIS) {
    brikker.push(
      <button key="borealis" type="button" className="vv-nedlasting" onClick={() => ga(BOREALIS)} title="Laster ned NB Borealis">
        <span className="prikk nordlys" aria-hidden="true" />
        Borealis
        <span className="tall">{Math.round(borealis.andel * 100)} %</span>
      </button>,
    );
  } else if (borealis.feil && trinn !== BOREALIS) {
    brikker.push(
      <button key="borealis" type="button" className="vv-nedlasting" onClick={() => ga(BOREALIS)} title={borealis.feil}>
        <span className="prikk rod" aria-hidden="true" />
        Borealis
        <span className="skjult-tekst">: installasjonen feilet</span>
      </button>,
    );
  }
  return <div className="vv-nedlastinger">{brikker}</div>;
}

/* ---------- 0. Velkommen ---------- */

function Velkommen({ neste, lukk }: { neste: () => void; lukk?: () => void }) {
  const [smal, settSmal] = useState(() => typeof matchMedia === "function" && matchMedia("(max-width: 560px)").matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia("(max-width: 560px)");
    const ved = () => settSmal(mq.matches);
    mq.addEventListener("change", ved);
    return () => mq.removeEventListener("change", ved);
  }, []);
  return (
    <main className="vv-velkommen">
      <h1 className="vv-ordmerke vv-tonar" aria-label="Leiv" tabIndex={-1}>
        <Ordmerke hoyde={smal ? 64 : 96} />
      </h1>
      <p className="vv-trinntall">Introduksjon · 1 av 4</p>
      <p className="vv-undertekst vv-tonar t2">{TEKSTER.undertekst}</p>
      <p className="vv-forklaring">{TEKSTER.agentforklaring}</p>
      {skrivebord()?.plattform === "darwin" && (
        <details className="vv-mac-tillatelser">
          <summary>{MAC_TILLATELSER.overskrift}</summary>
          <ul>
            <li><strong>Mapper.</strong> {MAC_TILLATELSER.mapper}</li>
            <li><strong>Mikrofon.</strong> {MAC_TILLATELSER.mikrofon}</li>
            <li><strong>Terminal.</strong> {MAC_TILLATELSER.terminal}</li>
            <li><strong>Uventede forespørsler.</strong> {MAC_TILLATELSER.avslag}</li>
          </ul>
          <p>{MAC_TILLATELSER.innstillinger}</p>
        </details>
      )}
      <button type="button" className="knapp primar vv-tonar t3" onClick={neste}>
        {TEKSTER.komIGang}
      </button>
      {lukk && <button type="button" className="knapp tekst" onClick={lukk}>Lukk introduksjonen</button>}
      <InfoKnapp etikett="Om navnet" klasse="vv-hjorne">
        {TEKSTER.omNavnet}
      </InfoKnapp>
    </main>
  );
}

/* ---------- 1. KI ---------- */

export type Katalogtilstand = ReturnType<typeof useKatalog>;

/** Modellkatalogen (B). Hentes på nytt når agenter eller katalogen endrer seg. `feil`: ruten svarer ikke. */
function useKatalog(aktiv: boolean) {
  const [katalog, settKatalog] = useState<Modellkatalog | null>(null);
  const [feil, settFeil] = useState(false);
  const hent = useCallback(async (frisk = false) => {
    try {
      settKatalog(await hentModellkatalog({ frisk }));
      settFeil(false);
    } catch {
      settFeil(true);
    }
  }, []);
  useEffect(() => {
    if (!aktiv) return;
    void hent();
    return lyttPaAgenter(() => void hent());
  }, [aktiv, hent]);
  return { katalog, feil, hent };
}

/** KI-trinnet. Eksportert for testene (test/ui-abonnement.test.ts). */
export function Kitrinn({ status, oppdater, katalog, claude, codex, leggTilAgent, vedLokalMarkert, abonnement }: {
  status: Status;
  oppdater: () => Promise<unknown>;
  katalog: Katalogtilstand;
  claude: Agentoppsett;
  codex: Agentoppsett;
  leggTilAgent: (id: AgentId) => Promise<void>;
  vedLokalMarkert?: (markert: boolean) => void;
  /** Utgaven har Claude Code og Codex (private testbygg). Ellers er API-nøkler og lokale modeller hovedvalgene. */
  abonnement: boolean;
}) {
  const [andre, settAndre] = useState(false);
  const [egetEndepunkt, settEgetEndepunkt] = useState(false);

  // Tilbake fra nettleseren (innlogget i terminalen eller et annet vindu): sjekk agentene på nytt.
  useEffect(() => {
    const ved = () => {
      if (abonnement && !claude.arbeider) void claude.oppdater(true);
      if (abonnement && !codex.arbeider) void codex.oppdater(true);
      void katalog.hent();
    };
    window.addEventListener("focus", ved);
    return () => window.removeEventListener("focus", ved);
  }, [abonnement, claude, codex, katalog.hent]);

  /**
   * Legger til en modell fra katalogen og oppdaterer status og katalog. Virker modellen ikke ennå, blir den ikke standard
   * (409 fra serveren), men den er lagt til. Det vises ikke som en feil (velgKatalogmodell gir svaret med `ikkeStandard`).
   */
  const velg = async (tilbyder: TilbyderId, modell?: string) => {
    await velgKatalogmodell({ tilbyder, modell, standard: !status.konfig.standardModell });
    await oppdater();
    void katalog.hent();
  };

  const endepunkt = egetEndepunkt && (
    <Modal tittel="Eget endepunkt" lukk={() => settEgetEndepunkt(false)} bredde={460} klasse="mo-dialog">
      <Endepunktskjema
        ferdig={async () => {
          await oppdater();
          void katalog.hent();
          settEgetEndepunkt(false);
        }}
      />
    </Modal>
  );

  // Offentlige utgaver: API-nøklene (Anthropic, OpenAI, Google, Mistral, OpenRouter) og lokal modell er hovedvalgene.
  if (!abonnement) {
    return (
      <>
        <h1 tabIndex={-1}>{TEKSTER.kiTittel}</h1>
        <p className="vv-setning">{NOKKELTEKSTER.forklaring}</p>
        <p className="vv-setning">{NOKKELTEKSTER.anbefaling}</p>
        <ul className="vv-ki" aria-label="KI">
          <Lokalkort status={status} oppdater={oppdater} katalog={katalog} velg={velg} vedMarkert={vedLokalMarkert} />
        </ul>
        <ul className="vv-ki vv-andre" aria-label={NOKKELTEKSTER.nokler}>
          {NOKKELTILBYDERE.map((t) => (
            <Andretilbyder key={t} tilbyder={t} konfig={status.konfig} katalog={katalog.katalog} velg={velg} />
          ))}
          <li className="vv-andre-bunn">
            <button type="button" className="knapp tekst liten" onClick={() => settEgetEndepunkt(true)}>
              {TEKSTER.egetEndepunkt}
            </button>
          </li>
        </ul>
        <div className="vv-ki-under">
          <p className="vv-ki-merknad">
            {NOKKELTEKSTER.merknad}
            <InfoKnapp etikett="Om API-nøkler">
              <Nokkelinfo />
            </InfoKnapp>
          </p>
        </div>
        {endepunkt}
      </>
    );
  }

  return (
    <>
      <h1 tabIndex={-1}>{TEKSTER.kiTittel}</h1>
      <ul className="vv-ki" aria-label="KI">
        <Abonnementskort hvilket="claude" oppsett={claude} konfig={status.konfig} leggTil={() => leggTilAgent("claude-code")} />
        <Abonnementskort hvilket="chatgpt" oppsett={codex} konfig={status.konfig} leggTil={() => leggTilAgent("codex")} />
        <Nokkelkort tilbyder="gemini" konfig={status.konfig} katalog={katalog.katalog} velg={velg} />
        <Lokalkort status={status} oppdater={oppdater} katalog={katalog} velg={velg} vedMarkert={vedLokalMarkert} />
      </ul>
      <div className="vv-ki-under">
        <button type="button" className="knapp tekst vv-andre-knapp" aria-expanded={andre} aria-controls="vv-andre" onClick={() => settAndre((v) => !v)}>
          {KNAPPETEKSTER.andre.tekst}
        </button>
        <p className="vv-ki-merknad">
          {TEKSTER.kiMerknad}
          <InfoKnapp etikett="Om innloggingen">{TEKSTER.kiInfo}</InfoKnapp>
        </p>
      </div>
      {andre && (
        <ul className="vv-ki vv-andre" id="vv-andre" aria-label={KNAPPETEKSTER.andre.tekst}>
          {ANDRE_TILBYDERE.map((t) => (
            <Andretilbyder key={t} tilbyder={t} konfig={status.konfig} katalog={katalog.katalog} velg={velg} />
          ))}
          <li className="vv-andre-bunn">
            <button type="button" className="knapp tekst liten" onClick={() => settEgetEndepunkt(true)}>
              {TEKSTER.egetEndepunkt}
            </button>
          </li>
        </ul>
      )}
      {endepunkt}
    </>
  );
}

/** «Fortsett» på KI-trinnet. Fokus går hit når et kort blir klart og knappen brukeren trykket på, forsvinner. */
const FORTSETT_ID = "vv-fortsett";
/** «Neste» (eller «Start» på Klar) på de andre trinnene. */
const NESTE_ID = "vv-neste";

/**
 * Knapper som forsvinner når handlingen lykkes («Slå på», «Bruk ~/Leiv», Avbryt): fokus går da til «Neste»/«Start»,
 * ellers til trinnets overskrift (som for «Bruk» på KI-trinnet). Se fokusNarBorte i ../fokus.
 */
const fokusVidere = (knapp: HTMLElement | null) =>
  fokusNarBorte(knapp, () => document.getElementById(NESTE_ID) ?? document.getElementById(FORTSETT_ID) ?? document.querySelector<HTMLElement>(".vv-trinn h1"));

/**
 * Når et kort blir klart, foldes det sammen og knappen («Bruk», «Bruk nøkkelen») forsvinner. Fokus ville da falt til
 * <body>. Var fokuset i kortet (eller allerede borte), går det til «Fortsett».
 */
function useFokusNarKlar(klar: boolean) {
  const kort = useRef<HTMLLIElement>(null);
  const varKlar = useRef(klar);
  useEffect(() => {
    const ble = klar && !varKlar.current;
    varKlar.current = klar;
    if (!ble) return;
    const aktiv = document.activeElement;
    if (aktiv && aktiv !== document.body && !kort.current?.contains(aktiv)) return;
    requestAnimationFrame(() => {
      const naa = document.activeElement;
      if (naa && naa !== document.body && !kort.current?.contains(naa)) return;
      document.getElementById(FORTSETT_ID)?.focus();
    });
  }, [klar]);
  return kort;
}

/** Esc lukker et kort som brukeren har foldet ut, og setter fokus tilbake på raden. */
function useUtfolding() {
  const [apen, settApen] = useState(false);
  const rad = useRef<HTMLButtonElement>(null);
  const vedTast = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !apen || e.defaultPrevented) return;
    e.preventDefault();
    settApen(false);
    rad.current?.focus();
  };
  return { apen, settApen, rad, vedTast };
}

/** Raden øverst i kortet: én knapp. Høyre side viser tilstanden og handlingen. */
function Kortrad({ navn, under, status, handling, handlingDempet, onClick, rad, utvidet, tittel, klar, sjekker, prosentvis }: {
  navn: string;
  under?: string;
  status?: ReactNode;
  handling?: string;
  handlingDempet?: boolean;
  onClick?: () => void;
  rad?: React.RefObject<HTMLButtonElement | null>;
  utvidet?: boolean;
  tittel?: string;
  klar?: boolean;
  sjekker?: boolean;
  prosentvis?: boolean;
}) {
  const innhold = (
    <>
      <span className="vv-ki-tekst">
        <strong>{navn}</strong>
        {under && <small>{under}</small>}
      </span>
      {status && (
        <span className={`vv-ki-status${klar ? " klar" : ""}${prosentvis ? " prosent" : ""}`} aria-live="polite">
          {sjekker && <span className="spinner" aria-hidden="true" />}
          {klar && <IkonHake className="ikon" />}
          <span className="tekst">{status}</span>
        </span>
      )}
      {handling && <span className={`vv-ki-handling${handlingDempet ? " dempet" : ""}`}>{handling}</span>}
    </>
  );
  if (!onClick) {
    return (
      <div className="vv-ki-rad" title={tittel}>
        {innhold}
      </div>
    );
  }
  return (
    <button ref={rad} type="button" className="vv-ki-rad" onClick={onClick} title={tittel} aria-expanded={utvidet}>
      {innhold}
    </button>
  );
}

function Abonnementskort({ hvilket, oppsett, konfig, leggTil }: {
  hvilket: "claude" | "chatgpt";
  oppsett: Agentoppsett;
  konfig: Konfig;
  leggTil: () => Promise<void>;
}) {
  const tekst = KNAPPETEKSTER[hvilket];
  const id: AgentId = hvilket === "claude" ? "claude-code" : "codex";
  const a = oppsett.agent;
  const [legger, settLegger] = useState(false);
  const lagtTil = harModellFra(konfig, TILBYDER_FOR_AGENT[id]);

  let status: ReactNode = null;
  let handling: string | undefined;
  let kjor: (() => void) | undefined;
  let tittel: string | undefined;
  let klar = false;
  let sjekker = false;
  if (!a) {
    if (oppsett.feil) {
      status = "Kunne ikke sjekke";
      handling = HANDLINGSTEKST["sjekk-igjen"];
      tittel = oppsett.feil;
      kjor = () => void oppsett.oppdater(true);
    } else {
      status = "Sjekker …";
      sjekker = true;
    }
  } else {
    switch (a.tilstand) {
      case "sjekker":
        status = "Sjekker …";
        sjekker = true;
        break;
      case "ma-installeres":
        status = "Må installeres";
        handling = HANDLINGSTEKST.installer;
        tittel = INSTALLASJONSTEKST[id];
        kjor = () => void oppsett.kjor("installer");
        break;
      case "installerer": {
        const p = prosent(a.fremdrift);
        status = p === null ? "Installerer …" : `${p} %`;
        sjekker = p === null;
        break;
      }
      case "ikke-innlogget":
        status = "Ikke logget inn";
        handling = HANDLINGSTEKST["logg-inn"];
        kjor = () => void oppsett.kjor("logg-inn");
        break;
      case "logger-inn":
        status = "Logger inn …";
        sjekker = true;
        break;
      case "klar":
        klar = true;
        status = statustekst(a);
        tittel = a.innlogging?.epost;
        if (!lagtTil) {
          handling = legger ? "…" : "Bruk";
          kjor = async () => {
            if (legger) return;
            settLegger(true);
            await leggTil();
            settLegger(false);
          };
        }
        break;
      case "trenger-tilsyn":
        status = "Trenger tilsyn";
        if (a.handling) {
          handling = HANDLINGSTEKST[a.handling];
          kjor = () => void oppsett.kjor();
        }
        break;
      case "ukjent":
        status = "Kunne ikke sjekke";
        handling = HANDLINGSTEKST["sjekk-igjen"];
        tittel = a.feil;
        kjor = () => void oppsett.kjor("sjekk-igjen");
        break;
    }
  }
  if (oppsett.arbeider && a && a.tilstand !== "installerer" && a.tilstand !== "logger-inn") {
    // Mellom installasjon og innlogging (eller rett etter trykket): vis at noe skjer.
    status = "Arbeider …";
    sjekker = true;
    handling = undefined;
    kjor = undefined;
  }

  const utfoldet = a && (a.tilstand === "installerer" || a.tilstand === "logger-inn" || (a.tilstand === "trenger-tilsyn" && a.advarsler.length > 0));
  const kort = useFokusNarKlar(klar && lagtTil);
  return (
    <li ref={kort}>
      <Kortrad navn={tekst.tekst} under={tekst.under} status={status} handling={handling} onClick={kjor} tittel={tittel} klar={klar} sjekker={sjekker} prosentvis={a?.tilstand === "installerer"} />
      {utfoldet && a && (
        <div className="vv-ki-ut">
          {a.tilstand === "installerer" && (
            <>
              <div className="vv-ki-linje">
                <Fremdrift andel={(prosent(a.fremdrift) ?? 0) / 100} nordlys etikett={`Installerer ${a.navn}`} />
                <button type="button" className="knapp tekst liten" onClick={oppsett.avbryt}>
                  Avbryt
                </button>
              </div>
              {a.fremdrift?.tekst && <p className="vv-ki-steg" title={a.fremdrift.tekst} style={{ margin: "8px 0 0" }}>{a.fremdrift.tekst}</p>}
            </>
          )}
          {a.tilstand === "logger-inn" && <Innlogging oppsett={oppsett} chatgpt={hvilket === "chatgpt"} />}
          {a.tilstand === "trenger-tilsyn" && <p style={{ margin: 0 }}>{a.advarsler[0]?.melding}</p>}
        </div>
      )}
      {a && oppsett.feil && !oppsett.arbeider && (
        <p className="vv-ki-feil" role="alert">
          <span>{oppsett.feil}</span>
          <button type="button" className="knapp liten" onClick={() => void oppsett.kjor()}>
            Prøv igjen
          </button>
        </p>
      )}
    </li>
  );
}

/** Innloggingen pågår: lenken til leverandørens side, Avbryt og (ChatGPT) engangskode. */
function Innlogging({ oppsett, chatgpt }: { oppsett: Agentoppsett; chatgpt: boolean }) {
  const a = oppsett.agent;
  if (!a) return null;
  const side = a.innloggingsside;
  const kode = a.enhetskode;
  return (
    <>
      {kode ? (
        <>
          <div className="vv-kode">
            <code>{kode.kode}</code>
            <KopierKnapp tekst={kode.kode} />
          </div>
          <div className="vv-ki-linje">
            <a href={kode.url} target="_blank" rel="noreferrer">
              {new URL(kode.url).host}
            </a>
          </div>
          <p style={{ margin: "8px 0 0", color: "var(--dempet)", fontSize: 12.5 }}>{INNLOGGINGSTEKST.kodeGjelder}</p>
        </>
      ) : (
        <>
          <p>{INNLOGGINGSTEKST.fullfor}</p>
          <div className="vv-ki-linje">
            {side && (
              <a className="knapp liten primar" href={side.url} target="_blank" rel="noreferrer" title={chatgpt ? undefined : INNLOGGINGSTEKST.visesKode}>
                {INNLOGGINGSTEKST.apne}
              </a>
            )}
            {side && <span className="vv-ki-vert">{side.vert}</span>}
            <span style={{ flex: 1 }} />
            <button type="button" className="knapp tekst liten" onClick={oppsett.avbryt}>
              Avbryt
            </button>
          </div>
          {chatgpt && (
            <button type="button" className="knapp lenke liten" style={{ marginTop: 8, paddingLeft: 0 }} onClick={() => void oppsett.kjor("logg-inn", { metode: "enhetskode" })}>
              {INNLOGGINGSTEKST.engangskode}
            </button>
          )}
        </>
      )}
    </>
  );
}

/** Kort for en API-tilbyder med nøkkel: «Bruk Gemini». */
function Nokkelkort({ tilbyder, konfig, katalog, velg }: {
  tilbyder: "gemini";
  konfig: Konfig;
  katalog: Modellkatalog | null;
  velg: (t: TilbyderId, modell?: string) => Promise<void>;
}) {
  const u = useUtfolding();
  const t = katalog?.tilbydere.find((x) => x.id === tilbyder);
  const lagtTil = harModellFra(konfig, tilbyder);
  const harNokkel = !!t?.nokkel;
  const klar = lagtTil && (t ? t.tilgjengelig : true);
  const [feil, settFeil] = useState("");
  const kort = useFokusNarKlar(klar);

  let status: string | undefined;
  let handling: string | undefined;
  let kjor: (() => void) | undefined = () => u.settApen((v) => !v);
  if (klar) {
    status = "Klar";
    kjor = undefined;
  } else if (harNokkel) {
    // Samme tekst som Kontoer: «Fra GEMINI_API_KEY» til nøkkelen er testet, «Nøkkelen i GEMINI_API_KEY ble avvist» etterpå.
    status = nokkelstatus(t, "").tekst;
    handling = "Bruk";
    kjor = () =>
      void velg(tilbyder).catch((e: Error) => {
        settFeil(e.message);
      });
  } else {
    handling = u.apen ? "Lukk" : "Legg til nøkkel";
  }
  return (
    <li ref={kort} onKeyDown={u.vedTast}>
      <Kortrad
        navn={KNAPPETEKSTER.gemini.tekst}
        under={KNAPPETEKSTER.gemini.under}
        status={status}
        klar={klar}
        handling={handling}
        handlingDempet={u.apen}
        onClick={kjor}
        rad={u.rad}
        utvidet={!klar && !harNokkel ? u.apen : undefined}
      />
      {u.apen && !klar && !harNokkel && (
        <div className="vv-ki-ut">
          <Nokkelskjema
            etikett={`${TEKSTER.geminiNokkel} for Gemini`}
            lagre={async (nokkel) => {
              await lagreTilbydernokkel(tilbyder, nokkel);
              await velg(tilbyder);
            }}
          />
          <div className="vv-ki-linje">
            <a href={NOKKELSIDER.gemini} target="_blank" rel="noreferrer">
              {TEKSTER.geminiLenke}
            </a>
          </div>
          <p className="vv-ki-merknad" style={{ marginTop: 6 }}>
            {TEKSTER.geminiBetaling}
            <InfoKnapp etikett="Hvorfor betaling?">{TEKSTER.geminiInfo} <a href={NOKKELSIDER.geminiVilkar} target="_blank" rel="noreferrer">Vilkår fra Google</a></InfoKnapp>
          </p>
        </div>
      )}
      {feil && (
        <p className="vv-ki-feil" role="alert">
          {feil}
        </p>
      )}
    </li>
  );
}

/** Passordfelt og [Bruk nøkkelen]. Avvist nøkkel gir én rød linje. */
function Nokkelskjema({ etikett, lagre, knapp = TEKSTER.brukNokkel, autoFokus = true }: { etikett: string; lagre: (nokkel: string) => Promise<void>; knapp?: string; autoFokus?: boolean }) {
  const [nokkel, settNokkel] = useState("");
  const [sender, settSender] = useState(false);
  const [feil, settFeil] = useState("");
  const felt = useRef<HTMLInputElement>(null);
  return (
    <>
      <form
        className="vv-ki-nokkel"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!nokkel.trim() || sender) return;
          settSender(true);
          settFeil("");
          try {
            await lagre(nokkel.trim());
            settNokkel("");
          } catch (err) {
            settFeil((err as Error).message);
            // Knappen var låst mens nøkkelen ble testet: fokus tilbake til feltet, så nøkkelen kan rettes.
            requestAnimationFrame(() => felt.current?.focus());
          } finally {
            settSender(false);
          }
        }}
      >
        <input
          ref={felt}
          className="felt"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={TEKSTER.geminiNokkel}
          aria-label={etikett}
          value={nokkel}
          onChange={(e) => settNokkel(e.target.value)}
          autoFocus={autoFokus}
        />
        <button type="submit" className="knapp primar liten" disabled={!nokkel.trim() || sender}>
          {sender ? <span className="spinner" aria-label="Tester nøkkelen" /> : knapp}
        </button>
      </form>
      {feil && (
        <p className="vv-ki-feil" role="alert" style={{ padding: "0 0 8px" }}>
          {feil}
        </p>
      )}
    </>
  );
}

const LOKALE: TilbyderId[] = ["borealis", "ollama", "lmstudio"];

/** «Lokal modell»: modeller i Ollama og LM Studio (og NB Borealis når den er installert). */
function Lokalkort({ status, oppdater, katalog, velg, vedMarkert }: {
  status: Status;
  oppdater: () => Promise<unknown>;
  katalog: Katalogtilstand;
  velg: (t: TilbyderId, modell?: string) => Promise<void>;
  vedMarkert?: (markert: boolean) => void;
}) {
  const u = useUtfolding();
  const [valgt, settValgt] = useState("");
  const [sender, settSender] = useState(false);
  const [feil, settFeil] = useState("");
  const [reserve, settReserve] = useState<Katalogmodell[] | null>(null);
  const [sjekker, settSjekker] = useState(false);
  const k = katalog.katalog;
  const ollamaNed = useLastNedOllama().tilstand;

  // Katalogen svarer ikke: les modellene i Ollama direkte, som før.
  useEffect(() => {
    if (!katalog.feil || !status.ollama.tilgjengelig) return;
    api
      .hent<{ modeller: { name: string }[] }>("/ollama/modeller")
      .then((r) =>
        settReserve(
          r.modeller.map((m) => ({
            nokkel: `ollama/${m.name}`,
            tilbyder: /borealis/i.test(m.name) ? "borealis" : "ollama",
            modell: m.name,
            navn: m.name.replace(/^hf\.co\/[^/]+\//, ""),
            lab: "annen",
            verktoy: true,
          })),
        ),
      )
      .catch(() => settReserve([]));
  }, [katalog.feil, status.ollama.tilgjengelig]);

  const modeller = (k ? k.modeller.filter((m) => LOKALE.includes(m.tilbyder) && (m.tilbyder !== "borealis" || k.tilbydere.find((t) => t.id === "borealis")?.tilgjengelig)) : reserve ?? [])
    .slice()
    .sort((a, b) => Number(b.tilbyder === "borealis") - Number(a.tilbyder === "borealis"));
  const tjenere = k
    ? k.tilbydere.filter((t) => (t.id === "ollama" || t.id === "lmstudio") && t.tilgjengelig)
    : status.ollama.tilgjengelig
      ? [{ id: "ollama" as const, navn: "Ollama" }]
      : [];
  const ollama = k?.tilbydere.find((t) => t.id === "ollama");
  const lagt = status.konfig.modeller.find((m) => LOKALE.includes(tilbyderFor(m)) && erLokal(m));
  const klar = !!lagt && (!k || k.tilbydere.some((t) => t.id === tilbyderFor(lagt) && t.tilgjengelig));
  const kort = useFokusNarKlar(klar);
  // En modell er markert (den første er forhåndsvalgt), men ikke koblet til: «Fortsett» sier «Trykk Bruk …».
  const markert = u.apen && !klar && modeller.length > 0;
  useEffect(() => vedMarkert?.(markert), [markert, vedMarkert]);
  useEffect(() => () => vedMarkert?.(false), [vedMarkert]);
  const antall = (id: TilbyderId) => modeller.filter((m) => m.tilbyder === id || (id === "ollama" && m.tilbyder === "borealis")).length;

  let statusTekst: string;
  let handling: string | undefined = u.apen ? "Lukk" : undefined;
  if (klar) statusTekst = lagt ? kortModellnavn(lagt.navn) : "Klar";
  else if (modeller.length) {
    statusTekst = `Fant ${tjenere.map((t) => `${t.navn} (${antall(t.id)})`).join(" og ") || "modeller"}`;
    handling ??= "Velg";
  } else if (tjenere.length) {
    statusTekst = `${tjenere.map((t) => t.navn).join(" og ")} kjører, ingen modeller`;
    handling ??= "Vis";
  } else if (ollamaNed.fase === "arbeider") {
    // Brikken i toppen er skjult på dette trinnet, så kortet viser nedlastingen også når det er lukket.
    statusTekst = `Laster ned Ollama … ${prosenttekst(ollamaNed.andel)}`.trim();
    handling ??= "Vis";
  } else {
    statusTekst = TEKSTER.ingenLokal;
    handling ??= "Vis";
  }

  const sjekkIgjen = async () => {
    settSjekker(true);
    await Promise.all([katalog.hent(true), oppdater()]);
    settSjekker(false);
  };
  const bruk = async () => {
    const m = modeller.find((x) => x.nokkel === (valgt || modeller[0]?.nokkel));
    if (!m) return;
    settSender(true);
    settFeil("");
    try {
      if (k) await velg(m.tilbyder, m.modell);
      else {
        await api.send("/modeller", { type: "ollama", navn: `${m.navn} (lokal)`, modell: m.modell });
        await oppdater();
      }
      u.settApen(false);
    } catch (e) {
      settFeil((e as Error).message);
    } finally {
      settSender(false);
    }
  };
  // Ollama finnes ikke (og er ikke bare stoppet): «Last ned Ollama for meg» på Mac og Windows.
  const lastNedSelv = !tjenere.length && ollama?.handling !== "start" && Boolean(status.ollama.instruks.lastNedForDeg);

  return (
    <li ref={kort} onKeyDown={u.vedTast}>
      <Kortrad
        navn={KNAPPETEKSTER.lokal.tekst}
        under={KNAPPETEKSTER.lokal.under}
        status={statusTekst}
        klar={klar}
        handling={klar ? undefined : handling}
        handlingDempet={u.apen}
        onClick={klar ? undefined : () => u.settApen((v) => !v)}
        rad={u.rad}
        utvidet={klar ? undefined : u.apen}
      />
      {u.apen && !klar && (
        <div className="vv-ki-ut">
          {modeller.length > 0 ? (
            <>
              <ul className="vv-ki-modeller" role="radiogroup" aria-label="Lokale modeller">
                {modeller.map((m, i) => (
                  <li key={m.nokkel}>
                    <label>
                      <input type="radio" name="vv-lokal" checked={(valgt || modeller[0]?.nokkel) === m.nokkel} onChange={() => settValgt(m.nokkel)} autoFocus={i === 0} />
                      {m.navn}
                      <small>{m.tilbyder === "lmstudio" ? "LM Studio" : m.tilbyder === "borealis" ? "Nasjonalbiblioteket" : "Ollama"}</small>
                    </label>
                  </li>
                ))}
              </ul>
              <button type="button" className="knapp primar liten" onClick={() => void bruk()} disabled={sender}>
                {sender ? <span className="spinner" aria-label="Legger til" /> : "Bruk"}
              </button>
            </>
          ) : (
            <>
              {!tjenere.length && (
                <div className="vv-ki-linje">
                  {/* Med «Last ned Ollama for meg» under står lenken til ollama.com under «Andre måter». */}
                  {!status.ollama.instruks.lastNedForDeg && (
                    <a href={NOKKELSIDER.ollama} target="_blank" rel="noreferrer">
                      Last ned Ollama
                    </a>
                  )}
                  <a href={NOKKELSIDER.lmstudio} target="_blank" rel="noreferrer">
                    Last ned LM Studio
                  </a>
                </div>
              )}
              {lastNedSelv && <LastNedOllama instruks={status.ollama.instruks} etterpa={sjekkIgjen} klasse="vv-lno" />}
              <div className="vv-ki-linje">
                {ollama?.handling === "start" && (
                  <button
                    type="button"
                    className="knapp liten"
                    onClick={async () => {
                      settSjekker(true);
                      await api.send("/modellkatalog/ollama/start").catch((e: Error) => settFeil(e.message));
                      await sjekkIgjen();
                    }}
                  >
                    Start Ollama
                  </button>
                )}
                <button type="button" className="knapp liten" onClick={() => void sjekkIgjen()} disabled={sjekker}>
                  {sjekker ? <span className="spinner" aria-label="Sjekker" /> : HANDLINGSTEKST["sjekk-igjen"]}
                </button>
              </div>
              <p style={{ margin: "10px 0 0", color: "var(--dempet)", fontSize: 12.5 }}>
                {LOKALTEKSTER.hjelp} {TEKSTER.borealisSenere}
              </p>
            </>
          )}
          {feil && (
            <p className="vv-ki-feil" role="alert" style={{ padding: "8px 0 0" }}>
              {feil}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

type Nokkeltilbyder = (typeof ANDRE_TILBYDERE)[number] | (typeof NOKKELTILBYDERE)[number];
const ANDRE_NAVN: Record<Nokkeltilbyder, string> = { anthropic: "Anthropic API", openai: "OpenAI API", gemini: NOKKELTEKSTER.gemini, mistral: "Mistral", openrouter: "OpenRouter" };
const ANDRE_NOKKELSIDE: Record<Nokkeltilbyder, string> = {
  anthropic: NOKKELSIDER.anthropic,
  openai: NOKKELSIDER.openai,
  gemini: NOKKELSIDER.gemini,
  mistral: NOKKELSIDER.mistral,
  openrouter: NOKKELSIDER.openrouter,
};

/** Én rad under «Andre valg» eller «API-nøkler»: passordfelt, lenken til nøkkelsiden og [Bruk]. */
function Andretilbyder({ tilbyder, konfig, katalog, velg }: {
  tilbyder: Nokkeltilbyder;
  konfig: Konfig;
  katalog: Modellkatalog | null;
  velg: (t: TilbyderId, modell?: string) => Promise<void>;
}) {
  const t = katalog?.tilbydere.find((x) => x.id === tilbyder);
  // «Google Gemini» både i trinn 3 og her, så det er lett å se at de henger sammen.
  const navn = tilbyder === "gemini" ? ANDRE_NAVN.gemini : t?.navn ?? ANDRE_NAVN[tilbyder];
  const side = t?.nokkelside ?? ANDRE_NOKKELSIDE[tilbyder];
  const lagtTil = harModellFra(konfig, tilbyder);
  const klar = lagtTil && (t ? t.tilgjengelig : true);
  const kort = useFokusNarKlar(klar);
  return (
    <li ref={kort}>
      <div className="vv-andre-hode">
        <strong>{navn}</strong>
        {klar ? (
          <span className="vv-ok">
            <IkonHake str={15} /> Klar
          </span>
        ) : (
          side && (
            <a href={side} target="_blank" rel="noreferrer">
              {NOKKELLENKER[tilbyder]}
            </a>
          )
        )}
      </div>
      {!klar && (
        <Nokkelskjema
          etikett={`API-nøkkel for ${navn}`}
          knapp="Bruk"
          autoFokus={false}
          lagre={async (nokkel) => {
            await lagreTilbydernokkel(tilbyder, nokkel);
            await velg(tilbyder);
          }}
        />
      )}
      {!klar && tilbyder === "gemini" && (
        <p className="vv-ki-merknad">
          {TEKSTER.geminiKort}
          <InfoKnapp etikett="Om Gemini API">
            {TEKSTER.geminiBetaling} {TEKSTER.geminiInfo} <a href={NOKKELSIDER.geminiVilkar} target="_blank" rel="noreferrer">Vilkår fra Google</a>
          </InfoKnapp>
        </p>
      )}
    </li>
  );
}

/* ---------- 2. NB Borealis ---------- */

/** Installasjonen bor i veiviseren, så nedlastingen fortsetter (og vises) når man går videre. */
function useBorealis(status: Status, oppdater: () => Promise<unknown>) {
  // Installert, men «Ikke nå» før: vis «Hoppet over» med «Slå på», ikke «NB Borealis er klar».
  const [modus, settModus] = useState<Borealismodus>(
    status.borealis.installert ? (status.konfig.borealis.avslatt && !status.konfig.borealis.aktiv ? "avslatt" : "ferdig") : status.konfig.borealis.avslatt ? "avslatt" : "valg",
  );
  // Anbefalt størrelse først. 27B kan likevel velges på maskiner der den er krevende (24 GB).
  const [variant, settVariant] = useState<Variant>(status.anbefaling.niva === "27b" || status.anbefaling.niva === "27b-tregt" ? "27b" : "4b");
  const [andel, settAndel] = useState(0);
  const [bytes, settBytes] = useState<{ ferdig: number; total: number } | null>(null);
  const [statusTekst, settStatusTekst] = useState("");
  const [feil, settFeil] = useState("");
  const [logg, settLogg] = useState("");
  const [ollamaKjorer, settOllamaKjorer] = useState(false);
  const [bytterModell, settBytterModell] = useState(false);
  // Avbryt lukker forbindelsen. Serveren stopper da nedlastingen i Ollama og beholder modellen som var valgt fra før.
  const stopp = useRef<AbortController | null>(null);
  const [avbrutt, settAvbrutt] = useState(false);
  const avbryt = useCallback(() => stopp.current?.abort(), []);
  // «Vask svar automatisk med NB Borealis» (konfigfeltet autoVask, som i Innstillinger). `autoVaskVist`: verdien
  // brukeren ser mens serveren lagrer. `valgtSelv`: hun har brukt bryteren, så Leiv endrer den ikke etterpå.
  // `slattPaAvLeiv`: Leiv slo den på da nedlastingen startet, og slår den av igjen hvis nedlastingen ikke blir ferdig.
  const [autoVaskVist, settAutoVaskVist] = useState<boolean | undefined>();
  const autoVask = autoVaskVist ?? status.konfig.autoVask;
  const autoVaskValgtSelv = useRef(false);
  const autoVaskSlattPaAvLeiv = useRef(false);
  const autoVaskLagring = useRef(0);
  const lagreAutoVask = async (v: boolean) => {
    const nr = ++autoVaskLagring.current;
    settAutoVaskVist(v);
    try {
      await api.send("/konfig", { autoVask: v });
      await oppdater();
    } catch (e) {
      settFeil((e as Error).message);
    } finally {
      // Bare den siste lagringen gir slipp på verdien. Etter en feil viser bryteren igjen det som er lagret.
      if (nr === autoVaskLagring.current) settAutoVaskVist(undefined);
    }
  };
  const endreAutoVask = (v: boolean) => {
    autoVaskValgtSelv.current = true;
    autoVaskSlattPaAvLeiv.current = false;
    void lagreAutoVask(v);
  };
  /** Nedlastingen ble avbrutt eller feilet: det Leiv slo på da den startet, slås av igjen. */
  const angreAutoVask = () => {
    if (!autoVaskSlattPaAvLeiv.current || autoVaskValgtSelv.current) return;
    autoVaskSlattPaAvLeiv.current = false;
    void lagreAutoVask(false);
  };
  // Fra første linje i installer til nedlastingen er ferdig: et nytt trykk (for eksempel «sjekk igjen» mens /status
  // svarer) skal ikke starte en nedlasting til, som Avbryt ikke ville nå.
  const opptatt = useRef(false);

  /**
   * Laster ned NB Borealis. Svarer ikke Ollama, vises «Installer Ollama og NB Borealis for meg» i stedet. `meldIkkeFunnet`:
   * brukeren trykket «Jeg har installert Ollama selv, sjekk igjen», og skal få svar også når Ollama fortsatt mangler.
   */
  const installer = async (v: Variant = variant, valg: { meldIkkeFunnet?: boolean } = {}) => {
    if (opptatt.current) return;
    opptatt.current = true;
    try {
      await lastNed(v, valg);
    } finally {
      opptatt.current = false;
    }
  };

  const lastNed = async (v: Variant, valg: { meldIkkeFunnet?: boolean }) => {
    settFeil("");
    settAvbrutt(false);
    if (!status.ollama.tilgjengelig) {
      const ny = await api.hent<Status>("/status").catch(() => null);
      if (!ny?.ollama.tilgjengelig) {
        if (valg.meldIkkeFunnet) settFeil(OLLAMATEKSTER.finnerIkke);
        // Statusen oppdateres, så trinnet viser nedlastingen av Ollama (og ikke en gammel «Ollama kjører»).
        await oppdater().catch(() => {});
        return settModus("ollama");
      }
    }
    // Etter Avbryt går trinnet tilbake dit det var: valget, eller «klar» når en annen størrelse var installert fra før.
    const forrige = modus === "laster" ? "valg" : modus;
    const k = new AbortController();
    stopp.current = k;
    settModus("laster");
    // Brukeren valgte å installere NB Borealis: automatisk språkvask slås på (se skalSlaPaAutoVask).
    if (skalSlaPaAutoVask({ installertFraFor: status.borealis.installert, autoVask, valgtSelv: autoVaskValgtSelv.current })) {
      autoVaskSlattPaAvLeiv.current = true;
      void lagreAutoVask(true);
    }
    settAndel(0);
    settBytes(null);
    settStatusTekst("");
    let slutt = false;
    try {
      await api.strom<{ type: string; status?: string; total?: number; completed?: number; melding?: string }>("/borealis/installer", { variant: v }, (h) => {
        if (k.signal.aborted) return;
        if (h.type === "fremdrift") {
          if (h.total && h.completed !== undefined) {
            settAndel(h.completed / h.total);
            settBytes({ ferdig: h.completed, total: h.total });
          }
          if (h.status) settStatusTekst(h.status);
        } else if (h.type === "feil") {
          slutt = true;
          settFeil(h.melding ?? "Installasjonen feilet.");
          settModus("valg");
          angreAutoVask();
        } else if (h.type === "ferdig") {
          slutt = true;
          autoVaskSlattPaAvLeiv.current = false;
          settModus("ferdig");
        }
      }, k.signal);
      if (k.signal.aborted) {
        settAvbrutt(true);
        settModus(forrige);
        angreAutoVask();
      } else if (!slutt) {
        settFeil("Nedlastingen stoppet. Prøv igjen.");
        settModus("valg");
        angreAutoVask();
      }
      await oppdater();
    } catch (e) {
      if (k.signal.aborted) {
        settAvbrutt(true);
        settModus(forrige);
        await oppdater().catch(() => {});
      } else {
        settFeil((e as Error).message);
        settModus("valg");
      }
      angreAutoVask();
    } finally {
      stopp.current = null;
    }
  };

  const installerOllama = async () => {
    settLogg("");
    settFeil("");
    settOllamaKjorer(true);
    let ok = false;
    try {
      await api.strom<{ type: string; tekst?: string; melding?: string }>("/ollama/installer", {}, (h) => {
        if (h.type === "logg") settLogg((l) => l + (h.tekst ?? ""));
        else if (h.type === "feil") settFeil(h.melding ?? "Installasjonen feilet.");
        else if (h.type === "ferdig") ok = true;
      });
    } catch (e) {
      settFeil((e as Error).message);
    }
    settOllamaKjorer(false);
    if (ok) void installer();
  };

  const avsla = async () => {
    settFeil("");
    settAvbrutt(false);
    try {
      await api.send("/borealis/avsla");
      await oppdater();
      settModus("avslatt");
      return true;
    } catch (e) {
      settFeil((e as Error).message);
      return false;
    }
  };

  // Borealis finnes allerede i Ollama: slå den på og bruk modellen som er installert (som CLI-veiviseren).
  // Serveren godtar bare et borealisModell-navn som finnes i Ollama (ellers 400 og ingenting lagres, feilteksten vises).
  // Uten navn bruker serveren den installerte modellen.
  const brukModell = async (navn?: string): Promise<boolean> => {
    settFeil("");
    settAvbrutt(false);
    settBytterModell(true);
    try {
      await api.send("/konfig", { borealisAktiv: true, ...(navn ? { borealisModell: navn } : {}) });
      await oppdater();
      settModus("ferdig");
      return true;
    } catch (e) {
      settFeil((e as Error).message);
      return false;
    } finally {
      settBytterModell(false);
    }
  };
  const slaPa = async (): Promise<boolean> => brukModell(status.borealis.modell);

  const nullstillFeil = useCallback(() => settFeil(""), []);

  return {
    modus, variant, settVariant, andel, bytes, statusTekst, feil, logg, ollamaKjorer, bytterModell, brukModell, installer, installerOllama, avsla, slaPa, nullstillFeil, avbryt, avbrutt,
    autoVask, endreAutoVask,
  };
}

export type Borealisinstallasjon = ReturnType<typeof useBorealis>;

export function Borealistrinn({ status, b, neste }: { status: Status; b: Borealisinstallasjon; neste: () => void }) {
  const m = status.maskinvare;
  const a = status.anbefaling;
  const ingen = a.niva === "ingen";
  const { kan27b, krevende27b } = borealisvalg(m.minneGB, a.niva, status.borealisKrav["27b"].minneGB);
  const nokDisk27b = m.ledigDiskGB === 0 || m.ledigDiskGB >= status.borealisKrav["27b"].diskGB;
  const krav = status.borealisKrav[b.variant];
  const { kommando, lastNedForDeg } = status.ollama.instruks;
  const ollamaNed = useLastNedOllama();
  const o = ollamaNed.tilstand;
  // Ollama mangler: «Installer Ollama og NB Borealis for meg» i stedet for «Installer». Når Ollama svarer, starter
  // nedlastingen av Borealis (b.installer) av seg selv. Svarer Ollama allerede, vises valget som vanlig.
  const trengerOllama = !status.borealis.installert && !ingen && (b.modus === "ollama" || b.modus === "valg") && !status.ollama.tilgjengelig;
  // Ollama ble lastet ned i denne økten, og nå kommer NB Borealis: trinn 2 av 2.
  const trinn2 = b.modus === "laster" && o.fase === "ferdig" && o.bestilt === "begge";
  // «Jeg har installert Ollama selv, sjekk igjen»: under «Andre måter», og rett under knappen etter en feil.
  const etterFeil = Boolean(b.feil) || o.fase === "feil";
  const sjekkIgjen = (
    <button type="button" className="knapp tekst" onClick={() => void b.installer(undefined, { meldIkkeFunnet: true })} disabled={b.ollamaKjorer}>
      {OLLAMATEKSTER.sjekkIgjen}
    </button>
  );
  const velger = (b.modus === "valg" || b.modus === "avslatt" || b.modus === "ollama") && !status.borealis.installert;
  const storrelseKjent = Object.values(status.borealis.varianter ?? {}).includes(status.borealis.modell ?? "");
  const klar = b.modus === "ferdig" && borealisIBruk(status);
  const autoVaskId = useId();

  // «NB Borealis er klar» skal stemme: finnes Borealis i Ollama uten å være slått på, slås den på når trinnet vises.
  const slattPa = useRef(false);
  useEffect(() => {
    if (b.modus !== "ferdig" || slattPa.current || !skalSlaPaBorealis(status)) return;
    if (a.niva !== "27b" && a.niva !== "27b-tregt" && status.borealis.varianter?.["27b"] === status.borealis.modell) return;
    slattPa.current = true;
    void b.slaPa();
  }, [a.niva, b, status]);

  const tittel =
    klar
      ? "NB Borealis er klar"
      : b.modus === "laster"
        ? "Laster ned NB Borealis"
        : ollamaNed.arbeider && trengerOllama
          ? o.bestilt === "begge" ? "Laster ned Ollama og NB Borealis" : "Laster ned Ollama"
        : status.borealis.installert
          ? "Slå på NB Borealis?"
          : ingen
            ? "NB Borealis"
            : "Installer NB Borealis?";
  const setning =
    klar
      ? "Leiv bruker den til språkvask."
      : b.modus === "laster" || (ollamaNed.arbeider && trengerOllama)
        ? OLLAMATEKSTER.gaVidere
        : ingen
          ? a.forklaring
          : "Nasjonalbibliotekets språkmodell gir godt norsk – og kjører på maskinen din.";

  return (
    <>
      <h1 tabIndex={-1}>{tittel}</h1>
      <p className="vv-setning" title={b.modus === "ferdig" ? status.borealis.modell : undefined}>
        {setning}
      </p>

      {status.borealis.installert && (
        <BorealisStorrelser status={status} opptatt={b.bytterModell || b.modus === "laster"} velg={(v, navn) => {
          b.settVariant(v);
          if (navn) void b.brukModell(navn);
          else void b.installer(v);
        }} />
      )}
      {velger && (
        <div className="vv-maskinrad">
          {kan27b && nokDisk27b && (
            <div className="segment" role="group" aria-label="Modellstørrelse">
              {(["27b", "4b"] as Variant[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={b.variant === v}
                  onClick={() => b.settVariant(v)}
                  title={
                    v === "27b"
                      ? `NB Borealis 27B – best kvalitet. ${gb(status.borealisKrav["27b"].nedlastingGB)} nedlasting, krever minst ${status.borealisKrav["27b"].minneGB} GB minne.`
                      : `NB Borealis 4B – raskere og mindre. ${gb(status.borealisKrav["4b"].nedlastingGB)} nedlasting, krever ${status.borealisKrav["4b"].minneGB} GB minne.`
                  }
                >
                  {v === "27b" ? "Stor (27B)" : "Liten (4B)"}
                </button>
              ))}
            </div>
          )}
          <p className="vv-maskin" title={`${a.forklaring} ${a.krav}`}>
            <span><b className="tall">{gb(m.minneGB)}</b> minne</span>
            {m.gpuMinneGB > 0 && <span title={m.gpuNavn}><b className="tall">{gb(m.gpuMinneGB)}</b> grafikkort</span>}
            <span><b className="tall">{gb(m.ledigDiskGB)}</b> ledig disk</span>
            {/* Med Ollama i tillegg når Ollama mangler og Leiv kan laste den ned. */}
            <span><b className="tall">{gb(krav.nedlastingGB + (trengerOllama && lastNedForDeg ? lastNedForDeg.gb : 0))}</b> nedlasting</span>
          </p>
        </div>
      )}
      {velger && b.variant === "27b" && krevende27b && (
        <p className="vv-krevende" role="note">
          <IkonAdvarsel str={16} className="ikon" />
          <span>{TEKSTER.borealisKrevende}</span>
        </p>
      )}

      {(b.modus === "valg" || b.modus === "ollama") && !status.borealis.installert && !ingen && !trengerOllama && (
        <>
          <p className="vv-sporsmal">Vi ser at du ikke har denne modellen fra før. Vil du installere?</p>
          <div className="vv-handling">
            <button type="button" className="knapp primar" onClick={() => void b.installer()}>
              Installer
            </button>
            <button type="button" className="knapp tekst" onClick={async () => (await b.avsla()) && neste()}>
              Ikke nå
            </button>
          </div>
        </>
      )}

      {b.modus === "avslatt" && !storrelseKjent && (!ingen || status.borealis.installert) && (
        <div className="vv-handling">
          <span className="vv-dempet">Hoppet over.</span>
          {status.borealis.installert ? (
            <button
              type="button"
              className="knapp liten"
              onClick={async (e) => {
                const knapp = e.currentTarget;
                if (await b.slaPa()) fokusVidere(knapp);
              }}
              title={status.borealis.modell}
            >
              Slå på
            </button>
          ) : (
            <button type="button" className="knapp liten" onClick={() => void b.installer()}>
              Installer
            </button>
          )}
        </div>
      )}

      {trengerOllama && (
        <>
          {/* Ikke når Ollama er installert, men ikke svarer (kode «start»), og ikke mens den lastes ned. */}
          {!ollamaNed.arbeider && o.kode !== "start" && <p className="vv-sporsmal">NB Borealis trenger programmet Ollama, som ikke er installert ennå.</p>}
          <LastNedOllamaVisning
            n={ollamaNed}
            instruks={status.ollama.instruks}
            borealis={{ variant: b.variant, nedlastingGB: krav.nedlastingGB }}
            etterpa={() => b.installer()}
            klasse="vv-lno"
            ekstra={
              !ollamaNed.arbeider && (
                <>
                  {etterFeil && sjekkIgjen}
                  <button type="button" className="knapp tekst" onClick={async () => (await b.avsla()) && neste()} disabled={b.ollamaKjorer}>
                    Ikke nå
                  </button>
                </>
              )
            }
            andre={
              <>
                {/* Homebrew eller winget, for den som har det. Knappen over virker uten dem. */}
                {kommando && (
                  <button type="button" className="knapp liten" onClick={() => void b.installerOllama()} disabled={b.ollamaKjorer} title={kommando.visning}>
                    {b.ollamaKjorer ? <><span className="spinner" /> Installerer …</> : `Installer med ${kommando.visning.startsWith("brew") ? "Homebrew" : "winget"}`}
                  </button>
                )}
                {!etterFeil && sjekkIgjen}
              </>
            }
          />
          {b.logg && <pre className="vv-terminal">{b.logg}</pre>}
        </>
      )}

      {trinn2 && (
        <>
          <p className="lno-tekst lno-dempet" style={{ marginTop: 12 }}>{OLLAMATEKSTER.klar}</p>
          <p className="lno-tekst lno-trinn">{OLLAMATEKSTER.trinn2}</p>
        </>
      )}
      {b.modus === "laster" && (
        <div className="vv-fremdrift" title={b.statusTekst || undefined}>
          <Fremdrift andel={b.andel} nordlys etikett="Laster ned NB Borealis" />
          <span className="tall">
            {Math.round(b.andel * 100)} %{b.bytes ? ` · ${gb(b.bytes.ferdig / 1e9)} av ${gb(b.bytes.total / 1e9)}` : ""}
          </span>
          <button
            type="button"
            className="knapp liten"
            onClick={(e) => {
              fokusVidere(e.currentTarget);
              b.avbryt();
            }}
          >
            {OLLAMATEKSTER.avbryt}
          </button>
        </div>
      )}
      {/* Samme innstilling som «Vask svar automatisk» i Innstillinger. Står ikke når Borealis ikke er installert. */}
      {visAutoVask(b.modus, status) && (
        <div className="in-rad vv-autovask">
          <span className="in-navn-tekst">
            <label htmlFor={autoVaskId}>{AUTOVASKTEKSTER.navn}</label>
            <span className="in-beskrivelse" id={`${autoVaskId}-forklaring`}>{AUTOVASKTEKSTER.forklaring}</span>
          </span>
          <Bryter id={autoVaskId} pa={b.autoVask} endre={b.endreAutoVask} etikett={AUTOVASKTEKSTER.navn} beskrevetAv={`${autoVaskId}-forklaring`} />
        </div>
      )}

      {/* Står alltid, så skjermlesere leser opp meldingen når den kommer. */}
      <div role="status">{b.avbrutt && b.modus !== "laster" && <p className="lno-tekst lno-dempet">{OLLAMATEKSTER.borealisAvbrutt}</p>}</div>

      {b.feil && (
        <p className="vv-feil" role="alert">
          {b.feil}
        </p>
      )}
    </>
  );
}

/* ---------- 3. Arbeidsmappe ---------- */

function Arbeidsmappetrinn({ status, oppdater, opptatt, settOpptatt }: {
  status: Status; oppdater: () => Promise<unknown>; opptatt: boolean; settOpptatt: (verdi: boolean) => void;
}) {
  const k = status.konfig;
  const [velg, settVelg] = useState<"arbeidsmappe" | "forelder" | null>(null);
  const [bekreftFull, settBekreftFull] = useState(false);
  const [feil, settFeil] = useState("");
  const [kvittering, settKvittering] = useState("");
  const app = skrivebord();
  const lagre = async (endring: { arbeidsmappe?: string; tilgang?: Tilgang; malform?: Malform }): Promise<boolean> => {
    settFeil("");
    try {
      await api.send("/konfig", endring);
      await oppdater();
      return true;
    } catch (e) {
      settFeil((e as Error).message);
      return false;
    }
  };
  const lagreMappevalg = async (sti: string, opprett: boolean) => {
    if (opprett) {
      const ny = await api.send<{ sti: string }>("/mapper/arbeidsmappe", { forelder: sti });
      await oppdater();
      settKvittering(`Arbeidsmappen er opprettet: ${kortSti(ny.sti, status.hjemmemappe)}`);
    } else if (await lagre({ arbeidsmappe: sti })) {
      settKvittering(`Valgt arbeidsmappe: ${kortSti(sti, status.hjemmemappe)}`);
    }
  };
  const velgArbeidsmappe = async (opprett: boolean, valgtSti?: string) => {
    settKvittering("");
    settFeil("");
    settVelg(null);
    settOpptatt(true);
    try {
      if (valgtSti) await lagreMappevalg(valgtSti, opprett);
      else if (opprett && app?.dokumentmappe) await lagreMappevalg(await app.dokumentmappe(), true);
      else if (!opprett && app) {
        const sti = await app.velgMappe();
        if (sti) await lagreMappevalg(sti, false);
      } else {
        settVelg(opprett ? "forelder" : "arbeidsmappe");
      }
    } catch (e) {
      settFeil(e instanceof Apifeil ? e.message : "Leiv får ikke åpnet mappen. Velg en annen arbeidsmappe.");
    } finally {
      settOpptatt(false);
    }
  };
  const hjemme = k.arbeidsmappe === status.hjemmemappe;
  // Serveren sier fra når mappen inneholder Leivs egen datamappe. Da foreslås ~/Leiv.
  const advarsel = arbeidsmappeAdvarsel(status);
  const brukForslag = async (knapp: HTMLElement) => {
    settFeil("");
    try {
      const { sti } = await api.send<{ sti: string }>("/mapper", { forelder: status.hjemmemappe, navn: FORESLATT_MAPPE });
      if (await lagre({ arbeidsmappe: sti })) fokusVidere(knapp);
    } catch (e) {
      settFeil((e as Error).message);
    }
  };
  const forslag = foreslattMappeVisning(status.hjemmemappe);
  const visForslag = Boolean(advarsel) && kortSti(k.arbeidsmappe, status.hjemmemappe) !== forslag;

  return (
    <>
      <h1 tabIndex={-1}>Hvor skal Leiv jobbe?</h1>
      <p className="vv-setning">{RAD_OM_ARBEIDSMAPPE}</p>
      <p className="vv-setning">Vil du opprette en arbeidsmappe som heter «Leiv» under Dokumenter? Systemet kan be om tilgang til Dokumenter. Du kan avslå og velge en mappe et annet sted.</p>
      <div className="vv-handling">
        <button type="button" className="knapp liten" disabled={opptatt} onClick={() => void velgArbeidsmappe(true)}>
          Opprett en mappe i Dokumenter
        </button>
        <button type="button" className="knapp liten" disabled={opptatt} onClick={() => void velgArbeidsmappe(false)}>
          Velg en annen mappe
        </button>
      </div>
      <p className="vv-kvittering" role="status">{opptatt ? "Venter på mappevalget …" : kvittering}</p>

      <ul className="vv-rader">
        <li className="vv-rad">
          <span className="vv-rad-navn">Mappe</span>
          <span className="vv-rad-verdi vv-sti" title={k.arbeidsmappe}>
            <IkonMappe str={16} />
            <span>{kortSti(k.arbeidsmappe, status.hjemmemappe)}</span>
            {hjemme && !advarsel && (
              <span className="vv-advarsel" role="img" aria-label="Hele hjemmemappen – en egen mappe er tryggere" title="Hele hjemmemappen – en egen mappe er tryggere">
                <IkonAdvarsel str={16} />
              </span>
            )}
          </span>
        </li>
        <li className="vv-rad">
          <span className="vv-rad-navn">Tilgang</span>
          <span className="vv-rad-verdi">
            <span className="segment" role="group" aria-label="Tilgang">
              <button
                type="button"
                aria-pressed={k.tilgang === "spor-forst"}
                onClick={() => void lagre({ tilgang: "spor-forst" })}
                title="Leiv leser fritt, men spør før den endrer filer eller kjører kommandoer"
              >
                <IkonLas /> Spør først
              </button>
              <button
                type="button"
                className="vv-full"
                aria-pressed={k.tilgang === "full"}
                onClick={() => k.tilgang !== "full" && settBekreftFull(true)}
                title="Leiv jobber uten å spørre"
              >
                <IkonLasOpp /> Full tilgang
              </button>
            </span>
          </span>
        </li>
        <li className="vv-rad">
          <span className="vv-rad-navn">Målform</span>
          <span className="vv-rad-verdi">
            <span className="segment" role="group" aria-label="Målform">
              {(["bokmål", "nynorsk"] as Malform[]).map((m) => (
                <button key={m} type="button" aria-pressed={k.malform === m} onClick={() => void lagre({ malform: m })}>
                  {m === "bokmål" ? "Bokmål" : "Nynorsk"}
                </button>
              ))}
            </span>
          </span>
        </li>
      </ul>
      {advarsel && (
        <div className="vv-krevende vv-mappevarsel" role="note">
          <IkonAdvarsel str={16} className="ikon" />
          <span>{advarsel}</span>
          {visForslag && (
            <button type="button" className="knapp liten" onClick={(e) => void brukForslag(e.currentTarget)}>
              Bruk {forslag}
            </button>
          )}
        </div>
      )}
      {feil && (
        <p className="vv-feil" role="alert">
          {feil}
        </p>
      )}

      {velg && (
        <MappeVelger
          start={status.hjemmemappe}
          huskValg={velg !== "forelder"}
          tittel={velg === "forelder" ? "Velg Dokumenter for å opprette Leiv-mappen" : "Velg arbeidsmappe"}
          lukk={() => settVelg(null)}
          velg={(sti) => void velgArbeidsmappe(velg === "forelder", sti)}
        />
      )}
      {bekreftFull && (
        <FullTilgang
          mappe={kortSti(k.arbeidsmappe, status.hjemmemappe)}
          avbryt={() => settBekreftFull(false)}
          bekreft={() => {
            settBekreftFull(false);
            void lagre({ tilgang: "full" });
          }}
        />
      )}
    </>
  );
}

function FullTilgang({ mappe, bekreft, avbryt }: { mappe: string; bekreft: () => void; avbryt: () => void }) {
  const avbrytKnapp = useRef<HTMLButtonElement>(null);
  const forrige = useRef<Element | null>(null);
  const avbrytRef = useRef(avbryt);
  useLayoutEffect(() => {
    avbrytRef.current = avbryt;
  });
  // Esc avbryter, Tab holdes i dialogen, og fokus går tilbake dit det var.
  useEffect(() => {
    forrige.current = document.activeElement;
    const dialog = avbrytKnapp.current?.closest<HTMLElement>('[role="dialog"]') ?? null;
    dialog?.setAttribute("aria-label", "Gi Leiv full tilgang?");
    avbrytKnapp.current?.focus();
    const tast = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        avbrytRef.current();
      } else if (e.key === "Tab" && dialog) {
        const f = [...dialog.querySelectorAll<HTMLElement>("button:not(:disabled), a[href], input, [tabindex]:not([tabindex='-1'])")];
        if (!f.length) return;
        const [forst, sist] = [f[0], f[f.length - 1]];
        if (e.shiftKey && document.activeElement === forst) {
          e.preventDefault();
          sist.focus();
        } else if (!e.shiftKey && document.activeElement === sist) {
          e.preventDefault();
          forst.focus();
        } else if (!dialog.contains(document.activeElement)) {
          e.preventDefault();
          forst.focus();
        }
      }
    };
    document.addEventListener("keydown", tast);
    return () => {
      document.removeEventListener("keydown", tast);
      (forrige.current as HTMLElement | null)?.focus?.();
    };
  }, []);
  return (
    <Modal
      tittel="Gi Leiv full tilgang?"
      lukk={avbryt}
      bredde={440}
      fot={
        <>
          <button ref={avbrytKnapp} type="button" className="knapp tekst" onClick={avbryt}>
            Avbryt
          </button>
          <button type="button" className="knapp fare" onClick={bekreft}>
            Gi full tilgang
          </button>
        </>
      }
    >
      <p className="vv-dialogtekst">Uten å spørre kan Leiv da:</p>
      <ul className="vv-dialogliste">
        <li>
          Lage, endre og slette filer i <strong>{mappe}</strong>
        </li>
        <li>Kjøre kommandoer</li>
      </ul>
      <p className="vv-dialogtekst">{FULL_TILGANG_MERKNAD}</p>
    </Modal>
  );
}

/* ---------- 4. Klar ---------- */

function useLovdata(status: Status, oppdater: () => Promise<unknown>) {
  const [tilstand, settTilstand] = useState<"av" | "laster" | "ferdig">(status.lovdata.lastetNed ? "ferdig" : "av");
  const [feil, settFeil] = useState("");
  const lastNed = async () => {
    settTilstand("laster");
    settFeil("");
    let ok = false;
    try {
      await api.strom<{ type: string; melding?: string }>("/lov/oppdater", {}, (h) => {
        if (h.type === "ferdig") ok = true;
        else if (h.type === "feil") settFeil(h.melding ?? "Nedlastingen feilet.");
      });
    } catch (e) {
      settFeil((e as Error).message);
    }
    settTilstand(ok ? "ferdig" : "av");
    if (ok) void oppdater();
  };
  return { tilstand, feil, lastNed };
}

/**
 * Bryteren for Leivs nettleser på Klar. Den lagrer konfigfeltet `leivsNettleser` («av», eller null for på). `vist`: verdien
 * brukeren ser mens serveren lagrer, som bryteren for automatisk språkvask i Borealis-trinnet.
 */
function useLeivsNettleser(oppdater: () => Promise<unknown>) {
  const [vist, settVist] = useState<boolean | undefined>();
  const [feil, settFeil] = useState("");
  const lagring = useRef(0);
  const endre = async (v: boolean) => {
    const nr = ++lagring.current;
    settVist(v);
    settFeil("");
    try {
      await api.send("/konfig", { leivsNettleser: v ? null : "av" });
      await oppdater();
    } catch (e) {
      settFeil((e as Error).message);
    } finally {
      // Bare den siste lagringen gir slipp på verdien. Etter en feil viser bryteren igjen det som er lagret.
      if (nr === lagring.current) settVist(undefined);
    }
  };
  return { vist, feil, endre };
}

export type Leivsnettleserbryter = ReturnType<typeof useLeivsNettleser>;

/**
 * Bryteren for Python for Leiv på Klar. Den lagrer konfigfeltet `leivsPython` («ja» eller «nei»). Serveren installerer i
 * bakgrunnen når brukeren trykker Start og bryteren er på. Eksisterende brukere ser aldri raden og får ingen installasjon.
 */
function useLeivsPython(oppdater: () => Promise<unknown>) {
  const [vist, settVist] = useState<boolean | undefined>();
  const [feil, settFeil] = useState("");
  const lagring = useRef(0);
  const endre = async (v: boolean) => {
    const nr = ++lagring.current;
    settVist(v);
    settFeil("");
    try {
      await api.send("/konfig", { leivsPython: v ? "ja" : "nei" });
      await oppdater();
    } catch (e) {
      settFeil((e as Error).message);
    } finally {
      if (nr === lagring.current) settVist(undefined);
    }
  };
  return { vist, feil, endre };
}

export type Leivspythonbryter = ReturnType<typeof useLeivsPython>;

export function Klar({ lov, ferdig, status, borealis, nettleser, python, tilKi, tilBorealis, omMegTom }: {
  /** «Om meg» er tomt: linjen om at det kan fylles ut senere. */
  omMegTom: boolean;
  lov: ReturnType<typeof useLovdata>;
  ferdig: (tilKurs: boolean) => void;
  status: Status;
  borealis: Borealisinstallasjon;
  /** Bryteren for Leivs nettleser. Uten den viser raden bare det som er lagret. */
  nettleser?: Leivsnettleserbryter;
  /** Bryteren for Python for Leiv. Uten den viser raden bare det som er lagret. */
  python?: Leivspythonbryter;
  tilKi: () => void;
  tilBorealis: () => void;
}) {
  const nettleserId = useId();
  const vistNettleser = nettleser?.vist;
  const nv = nettleservalg({
    nettleser: status.nettleser,
    konfig: { leivsNettleser: vistNettleser === undefined ? status.konfig.leivsNettleser : vistNettleser ? undefined : "av" },
  });
  const pythonId = useId();
  const vistPython = python?.vist;
  const pv = pythonvalg({
    python: status.python,
    konfig: { leivsPython: vistPython === undefined ? status.konfig.leivsPython : vistPython ? "ja" : "nei" },
  });
  const k = status.konfig;
  const modell = k.modeller.find((m) => m.id === k.standardModell) ?? k.modeller[0];
  const iBruk = borealisIBruk(status);
  const borealisTekst =
    borealis.modus === "laster"
      ? `Laster ned · ${Math.round(borealis.andel * 100)} %`
      : status.borealis.installert
        ? `${status.borealis.modell?.replace(/^hf\.co\/[^/]+\//, "") ?? "Installert"}${iBruk ? (borealis.autoVask ? ` · ${AUTOVASKTEKSTER.klar}` : "") : " · av"}`
        : "Ikke installert";

  return (
    <>
      <h1 tabIndex={-1}>{modell ? "Alt er klart" : "Nesten klart"}</h1>

      <ul className="vv-rader">
        <li className="vv-rad">
          <span className="vv-rad-ikon"><IkonSamtale /></span>
          <span className="vv-rad-tekst" title={abonnementTillatt(status) ? "Leiv trenger en språkmodell for å svare: et abonnement, en API-nøkkel eller en lokal modell." : NOKKELTEKSTER.trengerModell}>
            <strong>Modell</strong>
            <small>{modell ? modellsammendrag(modell.navn, erLokal(modell)) : "Ingen koblet til"}</small>
          </span>
          {!modell && (
            <button type="button" className="knapp liten primar" onClick={tilKi}>
              Koble til
            </button>
          )}
        </li>
        <li className="vv-rad">
          <span className="vv-rad-ikon"><span className="prikk nordlys" aria-hidden="true" /></span>
          <span className="vv-rad-tekst" title="Nasjonalbibliotekets språkmodell. Kjører på maskinen.">
            <strong>NB Borealis</strong>
            <small>{borealisTekst}</small>
          </span>
          {iBruk ? (
            <span className="vv-ok"><IkonHake str={16} /> Klar</span>
          ) : status.borealis.installert ? (
            <button
              type="button"
              className="knapp liten"
              onClick={async (e) => {
                const knapp = e.currentTarget;
                if (await borealis.slaPa()) fokusVidere(knapp);
              }}
            >
              Slå på
            </button>
          ) : (
            borealis.modus !== "laster" && (
              <button type="button" className="knapp liten" onClick={tilBorealis}>
                Installer
              </button>
            )
          )}
        </li>
        <li className="vv-rad">
          <span className="vv-rad-ikon"><IkonMappe /></span>
          <span className="vv-rad-tekst" title={k.arbeidsmappe}>
            <strong>Arbeidsmappe</strong>
            <small>{kortSti(k.arbeidsmappe, status.hjemmemappe)} · {k.tilgang === "full" ? "full tilgang" : "spør først"}</small>
          </span>
        </li>
        {/* Leivs nettleser: på som standard. Koblingen legges til når brukeren trykker Start. */}
        {nv.type !== "skjult" && (
          <li className="vv-rad vv-nettleser">
            <span className="vv-rad-ikon"><IkonNettleser /></span>
            <span className="vv-rad-tekst">
              <strong>{nv.type === "bryter" ? <label htmlFor={nettleserId}>{NETTLESERTEKSTER.navn}</label> : NETTLESERTEKSTER.navn}</strong>
              <small id={`${nettleserId}-forklaring`}>
                {nv.type === "mangler" ? NETTLESERTEKSTER.mangler : nv.type === "ikke-lagt-til" ? NETTLESERTEKSTER.ikkeLagtTil : NETTLESERTEKSTER.forklaring}
              </small>
            </span>
            {nv.type === "bryter" && (
              <Bryter
                id={nettleserId}
                pa={nv.pa}
                endre={(v) => void nettleser?.endre(v)}
                etikett={NETTLESERTEKSTER.navn}
                beskrevetAv={`${nettleserId}-forklaring`}
              />
            )}
            {nv.type === "lagt-til" && <span className="vv-ok"><IkonHake str={16} /> {NETTLESERTEKSTER.lagtTil}</span>}
          </li>
        )}
        {/* Python for Leiv: på som standard. Serveren laster ned i bakgrunnen når brukeren trykker Start. */}
        {pv.type !== "skjult" && (
          <li className="vv-rad vv-python" title={PYTHONTEKSTER.kilde}>
            <span className="vv-rad-ikon"><IkonTerminal /></span>
            <span className="vv-rad-tekst">
              <strong>{pv.type === "bryter" ? <label htmlFor={pythonId}>{PYTHONTEKSTER.navn}</label> : PYTHONTEKSTER.navn}</strong>
              {pv.type === "bryter" && <small id={`${pythonId}-forklaring`}>{PYTHONTEKSTER.forklaring(pv.mb)}</small>}
              {pv.type === "laster-ned" && <small>{PYTHONTEKSTER.lasterNed} · {pythonprosent(pv.andel)}</small>}
            </span>
            {pv.type === "bryter" && (
              <Bryter
                id={pythonId}
                pa={pv.pa}
                endre={(v) => void python?.endre(v)}
                etikett={PYTHONTEKSTER.navn}
                beskrevetAv={`${pythonId}-forklaring`}
              />
            )}
            {pv.type === "installert" && <span className="vv-ok"><IkonHake str={16} /> {PYTHONTEKSTER.installert}</span>}
          </li>
        )}
        <li className="vv-rad">
          <span className="vv-rad-ikon"><IkonLov /></span>
          <span className="vv-rad-tekst" title="Gjeldende lover fra Lovdata, så Leiv kan slå opp eksakt lovtekst – også uten nett. Norsk lisens for offentlige data.">
            <strong>Lovverket</strong>
            <small>Lovdata · 6 MB</small>
          </span>
          {lov.tilstand === "ferdig" ? (
            <span className="vv-ok"><IkonHake str={16} /> Lastet ned</span>
          ) : (
            <button type="button" className="knapp liten" onClick={() => void lov.lastNed()} disabled={lov.tilstand === "laster"}>
              {lov.tilstand === "laster" ? <><span className="spinner" /> Laster …</> : "Last ned"}
            </button>
          )}
        </li>
        <li className="vv-rad">
          <span className="vv-rad-ikon"><IkonKurs /></span>
          <span className="vv-rad-tekst" title="Velg mellom Personlig assistent, Forskning og utdanning og Administrativt arbeid">
            <strong>Kurs</strong>
            <small>Tre retninger med øvelser</small>
          </span>
          <button type="button" className="knapp liten" onClick={() => ferdig(true)}>
            Åpne
          </button>
        </li>
      </ul>
      {omMegTom && <p className="vv-setning mi-vv-klar">{VEIVISER.klarLinje}</p>}
      {lov.feil && (
        <p className="vv-feil" role="alert">
          {lov.feil}
        </p>
      )}
      {nettleser?.feil && (
        <p className="vv-feil" role="alert">
          {nettleser.feil}
        </p>
      )}
      {python?.feil && (
        <p className="vv-feil" role="alert">
          {python.feil}
        </p>
      )}
    </>
  );
}

/* ---------- 4. Om deg (valgfritt) ---------- */

/** Feltene i veiviseren. Resten av «Om meg» står i Innstillinger og røres ikke herfra. */
const VEIVISERFELT = ["navn", "jobb", ...ERFARINGSFELT] as const;

/**
 * Tilstanden for trinnet «Om deg». Den lever i Veiviser, så «Neste» i bunnen kan lagre. «Hopp over» lagrer ingenting, og
 * uten valg forblir minnet «ikke valgt ennå»: da spør Leiv første gang den vil huske noe.
 */
function useOmDeg() {
  const o = useMinneoversikt();
  const fraServer = (om: OmMeg) => Object.fromEntries(VEIVISERFELT.flatMap((f) => (om[f] ? [[f, om[f]]] : []))) as OmMeg;
  const [skjema, settSkjema] = useState<OmMeg | null>(() => (o ? fraServer(o.omMeg) : null));
  const [laering, settLaering] = useState<"pa" | "av" | undefined>();
  const [feil, settFeil] = useState<{ felt?: string; tekst: string } | null>(null);
  const [lagrer, settLagrer] = useState(false);
  useEffect(() => {
    if (!o || skjema) return;
    settSkjema(fraServer(o.omMeg));
  }, [o, skjema]);

  const endre = (f: (typeof VEIVISERFELT)[number], v: string | undefined) => {
    if (feil?.felt === f) settFeil(null);
    settSkjema((s) => ({ ...s, [f]: v }));
  };

  const lagre = async (): Promise<boolean> => {
    settFeil(null);
    settLagrer(true);
    try {
      const forrige = o?.omMeg ?? {};
      const beholdt = Object.fromEntries(Object.entries(forrige).filter(([k, v]) => k !== "endret" && !(VEIVISERFELT as readonly string[]).includes(k) && typeof v === "string" && v.trim()));
      const fylt = Object.fromEntries(Object.entries(skjema ?? {}).filter(([, v]) => typeof v === "string" && v.trim()));
      const nytt = { ...beholdt, ...fylt } as OmMeg;
      const { endret: _endret, ...gammel } = forrige;
      if (JSON.stringify(Object.entries(nytt).sort()) !== JSON.stringify(Object.entries(gammel).filter(([, v]) => v).sort())) await minneApi.lagreOmMeg(nytt);
      if (laering) await minneApi.innstillinger({ laering });
      void hentMinne();
      return true;
    } catch (e) {
      const felt = e instanceof Apifeil && typeof e.data.felt === "string" ? e.data.felt : undefined;
      settFeil({ felt, tekst: (e as Error).message });
      return false;
    } finally {
      settLagrer(false);
    }
  };

  // Det som er lagret, ikke det som står i feltene («Hopp over» lagrer ingenting).
  const tom = !harOmMeg(o?.omMeg ?? {});
  return { o, skjema, endre, laering, settLaering, feil, lagrer, lagre, tom };
}

function OmDegtrinn({ o: d }: { o: ReturnType<typeof useOmDeg> }) {
  const sporsmal = useId();
  if (!d.o || !d.skjema) {
    return (
      <>
        <h1 tabIndex={-1}>{VEIVISER.tittel}</h1>
        <span className="spinner" aria-label="Henter" />
      </>
    );
  }
  const grenser = d.o.grenser.omMeg;
  const feltFeil = (f: string) => (d.feil?.felt === f ? d.feil.tekst : undefined);
  return (
    <>
      <h1 tabIndex={-1}>{VEIVISER.tittel}</h1>
      <p className="vv-setning">{VEIVISER.ingress}</p>

      <div className="mi-vv-skjema">
        {TEKSTFELT.filter((t) => t.felt === "navn" || t.felt === "jobb").map((t) => (
          <Omfeltet key={t.felt} {...t} verdi={d.skjema?.[t.felt] ?? ""} maks={grenser[t.felt]} feil={feltFeil(t.felt)} endre={(v) => d.endre(t.felt as "navn" | "jobb", v)} />
        ))}
        {ERFARINGSFELT.map((f) => (
          <Erfaringsrad key={f} felt={f} verdi={d.skjema?.[f]} endre={(v) => d.endre(f, v)} />
        ))}

        <div className="mi-vv-sporsmal">
          <div className="mi-vv-minnevalg">
            <span className="mi-etikett" id={sporsmal}>{VEIVISER.sporsmal}</span>
            <Minnehjelp />
          </div>
          <div className="segment" role="group" aria-labelledby={sporsmal}>
            {(
              [
                ["pa", VEIVISER.jaHusk],
                ["av", VEIVISER.neiTakk],
              ] as const
            ).map(([v, t]) => (
              <button key={v} type="button" aria-pressed={d.laering === v} onClick={() => d.settLaering(d.laering === v ? undefined : v)}>
                {t}
              </button>
            ))}
          </div>
          <p className="mi-dempet">{VEIVISER.under}</p>
        </div>
      </div>

      {d.feil && !d.feil.felt && (
        <p className="vv-feil" role="alert">
          {d.feil.tekst}
        </p>
      )}
      <Datalinje mottaker={d.o.mottaker} klasse="mi-vv-data" />
    </>
  );
}

