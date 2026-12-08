import { Activity, useEffect, useRef, useState, type ReactNode } from "react";
import { abonnementTillatt, api, type Malform, type Status, type Tilgang } from "../api";
import { Bryter, Fremdrift, Modal, kortSti } from "../komponenter/Felles";
import { IkonChip, IkonHoyre, IkonSky, IkonVenstre } from "../komponenter/Ikoner";
import { skrivebord } from "../skrivebord";
import { apneTilbakemelding } from "../tilbakemelding-apne";
import { Kontoer, Testvarsel } from "../komponenter/Kontoer";
import { MappeVelger } from "../komponenter/MappeVelger";
import { ModellOppsett } from "../komponenter/ModellOppsett";
import { BorealisStorrelser, type Borealisvariant } from "../komponenter/BorealisStorrelser";
import { LastNedOllamaVisning, useLastNedOllama } from "../komponenter/LastNedOllama";
import { mengdetekst, OLLAMATEKSTER } from "../ollamanedlasting";
import { fokusNarBorte } from "../fokus";
import { RAD_OM_ARBEIDSMAPPE, arbeidsmappeAdvarsel } from "../oppstart";
import { OmMeg } from "../komponenter/OmMeg";
import { Minneliste } from "../komponenter/Minneliste";
import { DATA_TITTEL, MINNE, OM_MEG } from "../minnetekster";
import { FULL_TILGANG_MERKNAD, TILGANGSFORKLARING, TILGANG_STANDARD_MERKNAD } from "../komponenter/samtale/tilgangsvalg";
import { FULL_TILGANG_PERSONVERN } from "../komponenter/samtale/personverntekst";
import { Vilkar, useVilkar } from "./Vilkar";
import { PythonInnstillinger } from "../komponenter/PythonInnstillinger";
import { PYTHONTEKSTER } from "../python";
import { VILKARTEKSTER, godtattTekst } from "../vilkar";
import {
  INGEN_TALE, TALEMODELL_INFO, formaterMB, lagreTale, modellKlar, nedlastingMB, nettleserMottaker, nettleserTale, taleSted, taleberedskap, useTale, useTaleinstallasjon,
  useTalestatus, type Talemodell, type Talemotor, type Talestatus,
} from "../tale";

const TEMAER = [
  { id: "modeller", navn: "KI-modeller", innhold: "Standardmodell, styrke og nye modeller" },
  { id: "kontoer", navn: "Kontoer", innhold: "API-nøkler" },
  { id: "mappe", navn: "Mappe og tilgang", innhold: "Arbeidsmappe og godkjenning av endringer" },
  { id: "om-meg", navn: OM_MEG.tittel, innhold: "Hva Leiv skal vite om deg" },
  { id: "minne", navn: MINNE.tittel, innhold: "Se og endre det Leiv husker" },
  { id: "sprak", navn: "Språk og Borealis", innhold: "Målform og automatisk språkvask" },
  { id: "tale", navn: "Tale", innhold: "Diktering og mikrofon" },
  { id: "python", navn: PYTHONTEKSTER.tema, innhold: PYTHONTEKSTER.temaInnhold },
  { id: "utseende", navn: "Utseende", innhold: "Lyst eller mørkt tema" },
  { id: "varsler", navn: "Varsler", innhold: "Prøv et varsel fra Leiv" },
  { id: "om", navn: "Om Leiv", innhold: "Utviklerne, navnet, kontakt, vilkår, versjon og introduksjon" },
] as const;
type TemaId = typeof TEMAER[number]["id"];
const ALIAS: Record<string, TemaId> = {
  meg: "om-meg", profil: "om-meg", "om-deg": "om-meg", husk: "minne", hukommelse: "minne",
  konto: "kontoer", innlogging: "kontoer", claude: "kontoer", chatgpt: "kontoer", gemini: "kontoer", nokler: "kontoer", api: "kontoer",
  varsel: "varsler", borealis: "sprak", "sprak-og-borealis": "sprak", mikrofon: "tale", stemme: "tale", tilgang: "mappe", arbeidsmappe: "mappe", tema: "utseende",
  pip: "python", pakker: "python",
};

export function Innstillinger({ status, oppdater, del }: { status: Status; oppdater: () => Promise<unknown>; del?: string }) {
  const k = status.konfig;
  const temasti = del && (ALIAS[del] ?? del);
  // Eldre servere sier ingenting om Python. Da vises ikke temaet.
  const temaer = TEMAER.filter((t) => t.id !== "python" || status.python);
  const seksjon = temaer.find((t) => t.id === temasti);
  const id = seksjon?.id;
  const sistApnet = useRef<TemaId | undefined>(undefined);
  const side = useRef<HTMLDivElement>(null);
  const [velgMappe, settVelgMappe] = useState(false);
  const [bekreftFull, settBekreftFull] = useState(false);
  // Det gjeldende temaet står på <html> (satt ved oppstart eller her), også når lagringen er blokkert.
  const [tema, settTema] = useState(() => typeof document === "undefined" ? "auto" : document.documentElement.dataset.tema ?? "auto");
  const [laster, settLaster] = useState<{ andel: number; tekst: string; lastet?: number; totalt?: number } | null>(null);
  const [bytterModell, settBytterModell] = useState(false);
  // Avbryt lukker forbindelsen. Serveren stopper da nedlastingen i Ollama og beholder modellen som var valgt fra før.
  const stoppBorealis = useRef<AbortController | null>(null);
  const [borealisAvbrutt, settBorealisAvbrutt] = useState(false);
  const [feil, settFeil] = useState<{ tema?: TemaId; tekst: string } | null>(null);

  useEffect(() => {
    const tilbakeTil = sistApnet.current;
    sistApnet.current = id;
    settVelgMappe(false);
    settBekreftFull(false);
    const ramme = requestAnimationFrame(() => {
      if (!side.current) return;
      document.title = `${seksjon?.navn ?? "Innstillinger"} – Leiv`;
      // En direktelenke til et minne kan allerede ha satt fokus i redigeringsfeltet.
      if (id && side.current.querySelector(`#${id}`)?.contains(document.activeElement)) return;
      side.current.scrollTop = 0;
      const rad = !id && tilbakeTil ? side.current.querySelector<HTMLElement>(`[data-tema-id="${tilbakeTil}"]`) : null;
      const mal = rad ?? side.current.querySelector("h1");
      mal?.focus({ preventScroll: true });
      rad?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(ramme);
  }, [id, seksjon]);

  const lagre = async (endring: Record<string, unknown>) => {
    settFeil(null);
    try {
      await api.send("/konfig", endring);
      await oppdater();
    } catch (e) {
      settFeil({ tema: id, tekst: (e as Error).message });
    }
  };
  const byttTema = (t: string) => {
    settTema(t);
    // Temaet byttes også når lagringen er blokkert (privat modus o.l.); da huskes det bare ikke.
    if (t === "auto") delete document.documentElement.dataset.tema;
    else document.documentElement.dataset.tema = t;
    try {
      if (t === "auto") localStorage.removeItem("leiv-tema");
      else localStorage.setItem("leiv-tema", t);
    } catch {}
  };
  const velgBorealis = async (variant: Borealisvariant, installert?: string) => {
    settFeil(null);
    settBorealisAvbrutt(false);
    settBytterModell(true);
    try {
      if (installert) {
        await lagre({ borealisAktiv: true, borealisModell: installert });
        return;
      }
      const k = new AbortController();
      stoppBorealis.current = k;
      settLaster({ andel: 0, tekst: "Starter …" });
      let ferdig = false;
      await api.strom<{ type: string; status?: string; total?: number; completed?: number; melding?: string }>("/borealis/installer", { variant }, (h) => {
        if (k.signal.aborted) return;
        if (h.type === "fremdrift") settLaster({ andel: h.total ? (h.completed ?? 0) / h.total : 0, tekst: h.status ?? "", ...(h.total ? { lastet: h.completed ?? 0, totalt: h.total } : {}) });
        if (h.type === "feil") throw new Error(h.melding ?? "Installasjonen feilet.");
        if (h.type === "ferdig") ferdig = true;
      }, k.signal);
      if (k.signal.aborted) settBorealisAvbrutt(true);
      else if (!ferdig) throw new Error("Nedlastingen stoppet. Prøv igjen.");
      await oppdater();
    } catch (e) {
      if (stoppBorealis.current?.signal.aborted) {
        settBorealisAvbrutt(true);
        await oppdater().catch(() => {});
      } else settFeil({ tema: "sprak", tekst: (e as Error).message });
    } finally {
      stoppBorealis.current = null;
      settLaster(null);
      settBytterModell(false);
    }
  };

  // I skrivebordsappen: operativsystemets mappevelger. Ellers Leivs egen.
  const byttMappe = async () => {
    const app = skrivebord();
    if (!app) return settVelgMappe(true);
    const sti = await app.velgMappe().catch(() => null);
    if (sti) void lagre({ arbeidsmappe: sti });
  };

  const b = status.borealis;
  // Serveren sier fra når arbeidsmappen inneholder Leivs egen datamappe.
  const mappeAdvarsel = arbeidsmappeAdvarsel(status);
  const ollamaNed = useLastNedOllama();
  // Størrelsen «Installer Ollama og NB Borealis for meg» laster ned: 27B bare når maskinen har minne nok til den.
  const forslagVariant: Borealisvariant = status.anbefaling.niva === "27b" ? "27b" : "4b";
  const borealisTittel = b.installert
    ? `${b.modell ?? "NB Borealis"}${b.storrelseGB ? ` · ${b.storrelseGB} GB` : ""} · lokal`
    : "Norsk språkmodell fra Nasjonalbiblioteket. Kjører lokalt med Ollama.";

  const innhold: Record<TemaId, ReactNode> = {
    "kontoer": <Kontoer status={status} oppdater={oppdater} />,
    "modeller": <ModellOppsett status={status} oppdater={oppdater} />,
    "om-meg": <OmMeg />,
    "minne": <Minneliste />,
    "sprak": (
      <>
        <Rad navn="Målform" title="Språket Leiv skriver på som standard">
          <div className="segment" role="group" aria-label="Målform">
            {(["bokmål", "nynorsk"] as Malform[]).map((m) => (
              <button key={m} type="button" aria-pressed={k.malform === m} onClick={() => lagre({ malform: m })}>
                {m === "bokmål" ? "Bokmål" : "Nynorsk"}
              </button>
            ))}
          </div>
        </Rad>
        <Rad
          navn={
            <>
              <span className={`prikk ${b.installert && k.borealis.aktiv ? "nordlys" : "av"}`} aria-hidden="true" /> NB Borealis
            </>
          }
          title={borealisTittel}
        >
          {b.installert ? (
            <Bryter pa={k.borealis.aktiv} disabled={bytterModell} endre={(v) => lagre({ borealisAktiv: v, ...(v && b.modell ? { borealisModell: b.modell } : {}) })} etikett="Bruk NB Borealis" />
          ) : null}
        </Rad>
        {!b.ollama && status.ollama && (
          // Ollama mangler: Leiv laster ned Ollama og så NB Borealis (4B, eller 27B når maskinen har nok minne). Klarer
          // ikke maskinen Borealis, lastes bare Ollama ned.
          <LastNedOllamaVisning
            n={ollamaNed}
            instruks={status.ollama.instruks}
            borealis={status.anbefaling.niva === "ingen" ? undefined : { variant: forslagVariant, nedlastingGB: status.borealisKrav[forslagVariant].nedlastingGB }}
            etterpa={async () => {
              await oppdater();
              if (status.anbefaling.niva !== "ingen") await velgBorealis(forslagVariant);
            }}
            klasse="ko-under"
            ekstra={
              status.anbefaling.niva !== "ingen" &&
              status.ollama?.instruks.lastNedForDeg && (
                <button type="button" className="knapp tekst" onClick={() => void ollamaNed.start(oppdater, "ollama")}>
                  {OLLAMATEKSTER.knappBareOllama}
                </button>
              )
            }
          />
        )}
        {b.ollama && <BorealisStorrelser status={status} opptatt={bytterModell} velg={velgBorealis} />}
        {laster && ollamaNed.tilstand.fase === "ferdig" && ollamaNed.tilstand.bestilt === "begge" && (
          // Ollama ble nettopp lastet ned. Nå kommer NB Borealis.
          <p className="ko-under in-merknad">
            {OLLAMATEKSTER.klar} {OLLAMATEKSTER.trinn2}
          </p>
        )}
        {laster && (
          <div className="in-nedlasting" aria-live="polite">
            <Fremdrift andel={laster.andel} nordlys etikett="Laster ned NB Borealis" />
            <span className="tall" title={laster.tekst}>
              {Math.round(laster.andel * 100)} %{laster.totalt ? ` · ${mengdetekst(laster.lastet, laster.totalt)}` : ""}
            </span>
            <button
              type="button"
              className="knapp liten"
              onClick={(e) => {
                // Raden forsvinner når nedlastingen stopper. Fokus går da til overskriften, ikke til <body>.
                fokusNarBorte(e.currentTarget, () => document.getElementById("in-tittel"));
                stoppBorealis.current?.abort();
              }}
            >
              {OLLAMATEKSTER.avbryt}
            </button>
          </div>
        )}
        {/* Står alltid, så skjermlesere leser opp meldingen når den kommer. */}
        <div role="status">{borealisAvbrutt && !laster && <p className="ko-under in-merknad">{OLLAMATEKSTER.borealisAvbrutt}</p>}</div>
        <Rad navn="Vask svar automatisk" title="Når Leiv er ferdig, lager NB Borealis en språkvasket versjon av svaret i tillegg.">
          <Bryter pa={k.autoVask} endre={(v) => lagre({ autoVask: v })} etikett="Vask svar automatisk" />
        </Rad>
      </>
    ),
    "tale": <TaleInnstillinger oppdater={oppdater} harOpenaiModell={k.modeller.some((m) => m.type === "openai")} />,
    "mappe": (
      <>
        <Rad navn="Arbeidsmappe" title="Standardmappen for nye samtaler. Filverktøyene når bare denne mappen og undermappene." klasse="ko-rad">
          <span className="in-sti" title={k.arbeidsmappe}>
            {kortSti(k.arbeidsmappe, status.hjemmemappe)}
          </span>
          <button type="button" className="knapp liten" onClick={() => void byttMappe()}>
            Bytt
          </button>
        </Rad>
        <p className="ko-under in-merknad">{RAD_OM_ARBEIDSMAPPE}</p>
        {mappeAdvarsel && (
          <div className="ko-under ko-advarsel" role="note">
            <span>{mappeAdvarsel}</span>
          </div>
        )}
        <Rad navn="Tilgang" title={`Spør først: ${TILGANGSFORKLARING["spor-forst"]}\nFull tilgang: ${TILGANGSFORKLARING.full}`} klasse="ko-rad">
          <div className="segment" role="group" aria-label="Tilgang">
            {([["spor-forst", "Spør først"], ["full", "Full tilgang"]] as [Tilgang, string][]).map(([v, t]) => (
              <button
                key={v}
                type="button"
                className={v === "full" ? "in-full" : undefined}
                aria-pressed={k.tilgang === v}
                onClick={() => {
                  if (k.tilgang === v) return;
                  if (v === "full") settBekreftFull(true);
                  else void lagre({ tilgang: v });
                }}
              >
                {t}
              </button>
            ))}
          </div>
        </Rad>
        <p className="ko-under in-merknad">{TILGANG_STANDARD_MERKNAD}</p>
      </>
    ),
    "utseende": (
      <>
        <Rad navn="Tema">
          <div className="segment" role="group" aria-label="Tema">
            {[["auto", "Auto"], ["lys", "Lyst"], ["mork", "Mørkt"]].map(([v, t]) => (
              <button key={v} type="button" aria-pressed={tema === v} title={v === "auto" ? "Følg systemet" : undefined} onClick={() => byttTema(v)}>
                {t}
              </button>
            ))}
          </div>
        </Rad>
      </>
    ),
    "python": <PythonInnstillinger python={status.python} oppdater={oppdater} />,
    "varsler": <Testvarsel />,
    "om": (
      <>
        <Rad navn="Versjon" title="Åpen kildekode (MIT). Lovdata: Norsk lisens for offentlige data (NLOD 2.0). NB Borealis er utviklet av Nasjonalbiblioteket og har egne lisensvilkår.">
          <span className="in-verdi tall">{status.versjon}</span>
        </Rad>
        <Rad navn="Data" title={DATA_TITTEL}>
          <code className="in-sti">~/.leiv</code>
        </Rad>
        <Rad navn="Om Leiv" beskrivelse="Hvem som lager appen, hvordan du når oss og historien om navnet.">
          <a className="knapp liten" href="#/om?fra=innstillinger" aria-label="Les om Leiv">
            Les
          </a>
        </Rad>
        <Vilkarrad />
        <Rad navn="Tilbakemelding" beskrivelse="Si fra om feil eller forslag. Du ser hele meldingen og sender den selv.">
          <button type="button" className="knapp liten" onClick={apneTilbakemelding} aria-haspopup="dialog" aria-label="Skriv tilbakemelding">
            Skriv
          </button>
        </Rad>
        <Rad navn="Oppstartsveiviser">
          <a className="knapp liten" href="#/innstillinger/introduksjon">Vis introduksjonen</a>
          <button type="button" className="knapp liten" onClick={() => lagre({ oppsettFullfort: false })} title="Kjør oppstartsveiviseren på nytt">
            Kjør hele oppsettet
          </button>
        </Rad>
      </>
    ),
  };

  return (
    <div className="side" ref={side}>
      <div className="sd-innhold">
        {seksjon && <a className="knapp tekst liten in-tilbake" href="#/innstillinger"><IkonVenstre str={16} /> Alle innstillinger</a>}
        <h1 className="sd-tittel" id="in-tittel" tabIndex={-1}>{seksjon?.navn ?? "Innstillinger"}</h1>
        {!seksjon && (
          <nav aria-labelledby="in-tittel" className="in-temavalg">
            <ul>
              {temaer.map((t) => (
                <li key={t.id}>
                  <a href={`#/innstillinger/${t.id}`} data-tema-id={t.id} aria-labelledby={`in-navn-${t.id}`} aria-describedby={`in-om-${t.id}`}>
                    <span>
                      <strong id={`in-navn-${t.id}`}>{t.navn}</strong>
                      <span id={`in-om-${t.id}`}>{t.id === "kontoer" && !abonnementTillatt(status) ? "API-nøkler" : t.innhold}</span>
                    </span>
                    <IkonHoyre str={17} />
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}
        {id && id !== "om-meg" && id !== "minne" && <div className="in-rader" id={id} key={id}>{innhold[id]}</div>}
        {(["om-meg", "minne"] as const).map((navn) => (
          <Utkast key={navn} id={navn} vis={id === navn}>{innhold[navn]}</Utkast>
        ))}
        {feil && feil.tema === id && (
          <p className="sd-feil in-feil" role="alert">
            {feil.tekst}
          </p>
        )}
      </div>

      {id === "mappe" && velgMappe && (
        <MappeVelger
          start={k.arbeidsmappe}
          lukk={() => settVelgMappe(false)}
          velg={(sti) => {
            settVelgMappe(false);
            void lagre({ arbeidsmappe: sti });
          }}
        />
      )}
      {id === "mappe" && bekreftFull && (
        <Modal
          tittel="Full tilgang som standard?"
          lukk={() => settBekreftFull(false)}
          bredde={440}
          fot={
            <>
              <button type="button" className="knapp tekst" onClick={() => settBekreftFull(false)} autoFocus>
                Avbryt
              </button>
              <button
                type="button"
                className="knapp fare"
                onClick={() => {
                  settBekreftFull(false);
                  void lagre({ tilgang: "full" });
                }}
              >
                Gi full tilgang
              </button>
            </>
          }
        >
          <p className="in-punkt-innledning">I nye samtaler kan Leiv da uten å spørre:</p>
          <ul className="in-punkter">
            <li>Lage, endre og slette filer i arbeidsmappen</li>
            <li>Kjøre kommandoer</li>
          </ul>
          <p className="in-punkt-innledning">{FULL_TILGANG_MERKNAD}</p>
          {/* Personvern ved bruk av Claude-abonnementet (bare i utgaver der det kan brukes). */}
          {abonnementTillatt(status) && k.modeller.some((m) => m.type === "claude-code") && <p className="in-punkt-innledning in-personvern">{FULL_TILGANG_PERSONVERN}</p>}
        </Modal>
      )}
    </div>
  );
}

/* ---------- Tale ---------- */

function motorvalg(s: Talestatus | null, harOpenaiModell: boolean): { v: Talemotor; navn: string; ikon?: ReactNode; tittel: string; utilgjengelig?: string }[] {
  const mottaker = nettleserMottaker();
  const lokalINettleser = mottaker === "Firefox";
  return [
    {
      v: "lokal",
      navn: "Lokal",
      ikon: <IkonChip str={14} />,
      tittel: `NB-Whisper fra Nasjonalbiblioteket (anbefalt)\n${taleSted("lokal")}${s && !s.talepakke.installert ? "\nKrever talepakken" : ""}`,
    },
    {
      v: "openai",
      navn: "OpenAI",
      ikon: <IkonSky str={14} />,
      tittel: `OpenAI\n${taleSted("openai")}`,
      // Status sier bare om det finnes en nøkkel. Har brukeren en OpenAI-modell, er det nøkkelen som mangler.
      utilgjengelig: s && !s.openai ? (harOpenaiModell ? "Legg inn OpenAI-nøkkelen under Kontoer" : "Legg til en OpenAI-modell under KI-modeller") : undefined,
    },
    {
      v: "nettleser",
      navn: "Nettleser",
      ikon: lokalINettleser ? <IkonChip str={14} /> : <IkonSky str={14} />,
      tittel: `Nettleserens talegjenkjenning\n${taleSted("nettleser")}`,
      utilgjengelig: nettleserTale() ? undefined : "Støttes ikke i denne nettleseren",
    },
    { v: "av", navn: "Av", tittel: "Ingen tale i skrivefeltet" },
  ];
}

function TaleInnstillinger({ oppdater, harOpenaiModell }: { oppdater: () => Promise<unknown>; harOpenaiModell: boolean }) {
  const { status: s, feil: statusFeil } = useTalestatus();
  const install = useTaleinstallasjon(s);
  /** Motorvalget vises med en gang, før serveren har svart. */
  const [valgtMotor, settValgtMotor] = useState<Talemotor | null>(null);
  /**
   * En modell som ikke er lastet ned, velges bare her (størrelse og Installer vises). Den lagres
   * først når installasjonen er ferdig, så en mikrofon som virker, ikke slutter å virke av et klikk.
   */
  const [visModell, settVisModell] = useState<Talemodell | null>(null);
  const [feil, settFeil] = useState("");
  const [prove, settProve] = useState<{ tekst: string; tittel: string; type: "tekst" | "tom" | "feil" } | null>(null);

  const motor = valgtMotor ?? s?.motor ?? "av";
  const modell = s?.modell ?? "small";
  const pagar = install.pagar;
  // Under installasjonen vises modellen som lastes ned.
  const vist = pagar?.modell ?? visModell ?? modell;
  const trengerInstallasjon = !!s && !modellKlar(s, vist);
  const nedlasting = s ? nedlastingMB(s, vist) : 0;
  // Neste steg for den som vil ha lokal tale: Installer er primærknappen.
  const installerPrimar = trengerInstallasjon && (motor === "av" || motor === "lokal");

  const lagre = async (endring: { motor?: Talemotor; modell?: Talemodell }) => {
    settFeil("");
    if (endring.motor) settValgtMotor(endring.motor);
    try {
      await lagreTale({ motor, modell, ...endring });
    } catch (e) {
      settFeil((e as Error).message);
    }
    settValgtMotor(null);
    void oppdater();
  };
  const velgModell = (m: Talemodell) => {
    if (!s || pagar) return;
    if (modellKlar(s, m)) {
      settVisModell(null);
      if (m !== modell) void lagre({ modell: m });
    } else settVisModell(m === modell ? null : m);
  };
  const installer = async (m: Talemodell) => {
    settFeil("");
    const r = await install.installer(m);
    // Serveren har lagret motoren «lokal» med modellen.
    if (r.ferdig) settVisModell(null);
    void oppdater();
  };

  const prov = useTale({
    maksSek: 3,
    vedResultat: (r) =>
      settProve(
        r.tekst.trim()
          ? { tekst: r.tekst.trim(), tittel: `«${r.tekst.trim()}»\n${(r.ms / 1000).toFixed(1).replace(".", ",")} s · ${taleSted(r.motor)}`, type: "tekst" }
          : { tekst: r.melding || INGEN_TALE, tittel: "", type: "tom" },
      ),
    vedFeil: (m) => settProve({ tekst: m, tittel: m, type: "feil" }),
  });
  const provAktiv = prov.tilstand !== "klar";
  const avbrytProv = prov.avbryt;
  useEffect(() => {
    if (!provAktiv) return;
    const ved = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      avbrytProv();
    };
    window.addEventListener("keydown", ved, true);
    return () => window.removeEventListener("keydown", ved, true);
  }, [provAktiv, avbrytProv]);

  // Beredskapen gjelder det som er lagret (modellen), ikke en modell brukeren bare ser på.
  const beredskap = s ? taleberedskap({ ...s, motor, modell }, harOpenaiModell) : null;
  const kanProve = !!beredskap?.klar && motor !== "av";
  const klikkProv = () => {
    if (prov.tilstand === "opptak") return prov.stopp();
    // Venter på mikrofonen: et nytt klikk avbryter.
    if (prov.tilstand === "starter") return prov.avbryt();
    if (provAktiv || !kanProve) return;
    settProve(null);
    prov.start(motor);
  };

  if (!s) {
    return statusFeil ? (
      <div className="in-rad">
        <span className="in-verdi">Tale er ikke tilgjengelig</span>
      </div>
    ) : (
      <div className="in-rad">
        <span className="spinner" aria-label="Henter" />
      </div>
    );
  }

  const lokalKlar = modellKlar(s, modell);
  const visFeil = feil || install.feil;
  return (
    <>
      <Rad navn="Motor" title="Hvor talen gjøres om til tekst. Lyden lagres ikke.">
        <div className="segment in-talemotor" role="group" aria-label="Talemotor">
          {motorvalg(s, harOpenaiModell).map((m) => (
            <button
              key={m.v}
              type="button"
              aria-pressed={motor === m.v}
              aria-disabled={m.utilgjengelig ? true : undefined}
              title={m.utilgjengelig ? `${m.tittel}\n${m.utilgjengelig}` : m.tittel}
              onClick={() => !m.utilgjengelig && motor !== m.v && void lagre({ motor: m.v })}
            >
              {m.ikon}
              {m.navn}
            </button>
          ))}
        </div>
      </Rad>
      <Rad
        navn={
          <>
            <span className={`prikk ${lokalKlar ? "ok" : "av"}`} aria-hidden="true" /> Talepakke
          </>
        }
        title={`NB-Whisper fra Nasjonalbiblioteket. Lastes ned én gang og kjører uten nett.${lokalKlar ? `\nI bruk: ${TALEMODELL_INFO[modell].navn}` : ""}`}
      >
        <div className="segment" role="group" aria-label="Modell">
          {(["small", "base"] as Talemodell[]).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={vist === m}
              disabled={!!pagar}
              title={`${TALEMODELL_INFO[m].tittel}${modellKlar(s, m) ? " · lastet ned" : " · ikke lastet ned"}`}
              onClick={() => velgModell(m)}
            >
              {TALEMODELL_INFO[m].navn}
            </button>
          ))}
        </div>
        {trengerInstallasjon ? (
          <>
            <span className="in-verdi tall" title="Nedlasting, omtrent">
              {formaterMB(nedlasting)}
            </span>
            <button
              type="button"
              className={`knapp liten${installerPrimar ? " primar" : ""}`}
              disabled={!!pagar}
              onClick={() => void installer(vist)}
              title={`Last ned NB-Whisper (${TALEMODELL_INFO[vist].navn}) · ca. ${formaterMB(nedlasting)}\nKjører lokalt etterpå`}
            >
              Installer
            </button>
          </>
        ) : (
          <span className="in-verdi tall" title="Installert">
            {s.talepakke.storrelseMB ? formaterMB(s.talepakke.storrelseMB) : "Installert"}
          </span>
        )}
      </Rad>
      {pagar && (
        <div className="in-nedlasting in-tale-nedlasting" aria-live="polite">
          {pagar.andel === null ? <span className="spinner" aria-hidden="true" /> : <Fremdrift andel={pagar.andel} etikett="Installerer talepakken" />}
          <span className={`in-tale-steg${pagar.andel === null ? " lang" : " tall"}`} title={pagar.tekst || undefined}>
            {pagar.andel === null ? pagar.tekst || "Installerer …" : `${Math.round(pagar.andel * 100)} %`}
          </span>
        </div>
      )}
      <Rad navn="Mikrofon" title="Prøv: tar opp 3 sekunder og viser teksten">
        {prove && (
          <span className={`in-tale-prove ${prove.type}`} title={prove.tittel || prove.tekst} role="status">
            {prove.type === "tekst" ? `«${prove.tekst}»` : prove.tekst}
          </span>
        )}
        <button
          type="button"
          className={`knapp liten in-prov${prov.tilstand === "opptak" ? " opptak" : ""}${prov.tilstand === "starter" ? " starter" : ""}`}
          aria-disabled={!kanProve && !provAktiv ? true : undefined}
          aria-label={prov.tilstand === "klar" ? "Prøv mikrofonen" : prov.tilstand === "starter" ? "Avbryt" : prov.tilstand === "skriver" ? "Skriver ned" : "Stopp"}
          aria-busy={prov.tilstand === "starter" || prov.tilstand === "skriver" || undefined}
          title={
            prov.tilstand === "starter"
              ? "Venter på mikrofonen …\nKlikk for å avbryte"
              : kanProve
                ? `Tar opp 3 sekunder\n${taleSted(motor)}`
                : beredskap && !beredskap.klar
                  ? beredskap.tittel
                  : "Tale er av"
          }
          onClick={klikkProv}
        >
          {prov.tilstand === "klar" && "Prøv"}
          {prov.tilstand === "starter" && <i className="in-prov-prikk venter" aria-hidden="true" />}
          {prov.tilstand === "opptak" && (
            <>
              <i className="in-prov-prikk" aria-hidden="true" />
              <span aria-hidden="true">{Math.max(1, 3 - prov.sekunder)}</span>
            </>
          )}
          {prov.tilstand === "skriver" && <span aria-hidden="true">…</span>}
        </button>
      </Rad>
      {visFeil && (
        <p className="sd-feil in-tale-feil" role="alert">
          {visFeil}
        </p>
      )}
    </>
  );
}

/** Brukervilkårene: når de ble godtatt, og teksten i en dialog (Vilkar i lesemodus). */
function Vilkarrad() {
  const { svar } = useVilkar();
  const [les, settLes] = useState(false);
  const godtatt = godtattTekst(svar?.godtattDato);
  return (
    <>
      <Rad navn={VILKARTEKSTER.rad} beskrivelse={godtatt || undefined}>
        <button type="button" className="knapp liten" onClick={() => settLes(true)} aria-haspopup="dialog">
          {VILKARTEKSTER.les}
        </button>
      </Rad>
      {les && <Vilkar modus="les" lukk={() => settLes(false)} />}
    </>
  );
}

/** Behold utkast mens brukeren blar i innstillingene. Skjulte skjemaer skal verken hente data eller lytte etter tastetrykk. */
function Utkast({ id, vis, children }: { id: TemaId; vis: boolean; children: ReactNode }) {
  const [besokt, settBesokt] = useState(false);
  useEffect(() => { if (vis) settBesokt(true); }, [vis]);
  if (!besokt && !vis) return null;
  return <Activity mode={vis ? "visible" : "hidden"}><div className="in-rader" id={id}>{children}</div></Activity>;
}

function Rad({ navn, title, children, klasse, beskrivelse }: { navn: ReactNode; title?: string; children: ReactNode; klasse?: string; beskrivelse?: ReactNode }) {
  return (
    <div className={`in-rad${klasse ? ` ${klasse}` : ""}`}>
      <div className="in-navn" title={title}>
        {beskrivelse ? (
          <span className="in-navn-tekst">
            <span>{navn}</span>
            <span className="in-beskrivelse">{beskrivelse}</span>
          </span>
        ) : (
          navn
        )}
      </div>
      <div className="in-kontroll">{children}</div>
    </div>
  );
}
