/**
 * Leivs lokale server: API + nettgrensesnitt på http://127.0.0.1:4790.
 * Lytter bare på din egen maskin, og krever en hemmelig nøkkel per oppstart.
 */
import { ryddGamleKommandoTmp } from "./agent/kommandosandkasse.js";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { beskyttTidligereNokler, NokkelhvelvFeil, ryddTidligereMcpFiler } from "./nokkelhvelv.js";
import { startProgram } from "./agenter/prosess.js";
import { setTimeout as sov } from "node:timers/promises";
import { VERSJON } from "./versjon.js";
import { DATAMAPPE, stier, lesJson, skrivJson } from "./stier.js";
import {
  lesKonfig,
  oppdaterKonfig,
  lagreNokkel,
  slettNokkel,
  sikreDatamappe,
  sikreArbeidsmappe,
  rensTale,
  normaliserOllamaUrl,
  erNokkelvariabel,
  ukryptertNokkelGrunn,
  BOREALIS_27B,
  BOREALIS_4B,
  finnModell,
  MODELL_FINNES_IKKE,
  type Modelloppsett,
  type Tilgang,
} from "./konfig.js";
import { undersokMaskinvare, anbefalBorealis, BOREALIS_KRAV } from "./maskinvare.js";
import { ollamaTilgjengelig, ollamaModeller, lastNedModell, ollamaInstruks, installerOllama, startOllamaTjeneste, startOllamaVedOppstart, lokalOllamaUrl, OLLAMA_IKKE_LOKAL, harOllamaSkytagg, OLLAMA_MODELL_IKKE_LOKAL } from "./ollama.js";
import { lastNedOllama, Ollamafeil, OLLAMA_NEDLASTINGSSIDE } from "./ollamanedlasting.js";
import { annenBrukerTekst, sjekkTjenesteeier } from "./lokaltjeneste.js";
import { slettEksterneOkter } from "./agenter/transkripsjoner.js";
import { borealisStatus, installertBorealis, sprakvask, vaskefeil } from "./borealis.js";
import { forvarmLovsok, lovdataStatus, oppdaterLovdata, sokLov, hentParagraf } from "./lovdata.js";
import { listFerdigheter, lesFerdighet, lesKursmodul, lesSnutt, lagreKursvalg, merkKursFullfort, prosjektferdigheterSlattPa, slaPaProsjektferdigheter } from "./innhold.js";
import { KJORNOKKEL, nyOkt, hentOkt, lagreOkt, slettOkt, listOkter, byttArbeidsmappe, type Okt } from "./okter.js";
import { kjorTur, sisteSvar, type Godkjenningsbank, type Godkjenningssvar } from "./agent/lokke.js";
import { Tilleggsfeil, Turtillegg } from "./agent/turtillegg.js";
import { listAgentstatus } from "./agenter/index.js";
import { alleModelltilganger, kanBliStandard, standardUtenTilsyn, virkendeStandard } from "./agenter/tilgjengelighet.js";
import { modellforslag, utenVerktoyIKatalogen } from "./leverandorer/index.js";
import { ABONNEMENT_AV, ABONNEMENT_AV_KODE, abonnementTillatt, erAbonnementstype } from "./bygginnstillinger.js";
import { byttesvar, erLokalModell, personvernVedBytte, skymottaker } from "./agent/modellbytte.js";
import { VELG_MODELL_PA_NYTT, VENT_MED_MODELLBYTTE, beholdModellvalg, erLokalAdresse, grunnlagForModellbytte, kanBekrefteLokal, modelladresseFeil } from "./modelladresse.js";
import { listOpenAIModeller } from "./leverandorer/openai.js";
import { feilhendelse, type Hendelse } from "./agent/typer.js";
import { glemHemmelighet, registrerHemmelighet } from "./agent/hemmeligheter.js";
import { listFiler, lagreVedlegg } from "./kontekst.js";
import { huskMappe, kanApneArbeidsmappe, listMapper, opprettLeivmappe, sistBrukteMappe } from "./mappevalg.js";
import { listProsjekter, hentProsjekt, opprettProsjekt, oppdaterProsjekt, slettProsjekt } from "./prosjekter.js";
import { SperretStiFeil, VERKTOYGRUPPER, sperredeMapperInnenfor } from "./agent/verktoy.js";
import { interntMcpSvar, vurderInternGodkjenning, type Godkjenningstur } from "./agent/interngodkjenning.js";
import { fjernTilgangsnokkel, klientbevis, likNokkel, skrivTilgangsnokkel, tilgangsbevis } from "./tilgang.js";
import { sjekkKlientbruker } from "./klientbruker.js";
import { holdIpv6 } from "./lokal-lytting.js";
import {
  Planlegger,
  Valideringsfeil,
  listOppgaver,
  hentOppgave,
  opprettOppgave,
  oppdaterOppgave,
  slettOppgave,
  listKjoringer,
  hentKjoring,
  MAKS_KJORINGER,
  glemOktIKjoringer,
  type Kjorekontekst,
  type Kjoring,
  type Oppgaveendring,
  type PlanlagtOppgave,
  type Planleggerstatus,
} from "./planlegger/planlegger.js";
import { forhandsvisTidsplan, TIDSSONE, type Tidsplan } from "./planlegger/tidsplan.js";
import { sammendragstekst } from "./planlegger/sammendrag.js";
import { varsle, varsler } from "./varsling.js";
import { autostartStatus, slaAvAutostart, slaPaAutostart } from "./autostart.js";
import {
  Koblingsfeil,
  KATEGORIER,
  dynamiskeVerktoygrupper,
  erKoblingsgruppe,
  hentKobling,
  innloggingFor,
  katalogForVisning,
  koblingerForVisning,
  lukkKobling,
  lukkKoblinger,
  lyttPaEndringer,
  opprettKobling,
  oppdaterKobling,
  ryddInnloggingsmapper,
  slettKobling,
  testKobling,
  verktoyForKobling,
} from "./koblinger/index.js";
import { leivsNettleser, nettleserkoblingFinnes, stoppForhandslasting } from "./koblinger/leivs-nettleser.js";
import {
  DISK_MB, PYTHONFEIL, Pythonfeil, avbrytPython, avbrytPythonForBrukeren, fjernPython, folgPythoninstallasjon, lesAktivPython,
  nedlastingMB as pythonNedlastingMB, pythonInstallerer, pythonKanOppdateres, pythonTilbys, ryddPython, sistePythonfeil, skalInstallereVedOppstart,
} from "./python/installasjon.js";
import { pythontilstand } from "./python/finn.js";
import { byggStdioMiljo, vaskHemmeligheter } from "./koblinger/mcp-klient.js";
import { MAKS_TALE_BYTES, Talefeil, folgInstallasjon, gyldigTalemodell, pagaendeTaleinstallasjon, stoppTale, taleStatus, transkriber } from "./tale/tale.js";
import { monterAgenter } from "./agenter/ruter.js";
import { monterModellkatalog, styrkeinfoFor } from "./modellkatalog.js";
import { erStyrke, type Styrke } from "./styrke.js";
import { monterFilvisning } from "./filvisning/ruter.js";
import { avsluttEksternKommando, avsluttEksterneKommandoer, registrerEksternKommando } from "./agent/kommandogrupper.js";
import { startVisningstjener, type Visningstjener } from "./visning/vistjener.js";
import { kurscaserute } from "./kurscaser-ruter.js"; // kurscaser
import { internMinne, minnerute } from "./minne-ruter.js";
import { nyMinnetilstand, type Minnetilstand } from "./minne.js";
import { Laermappefeil, forberedCaseokt, laermappeUtelat, merkCaseProvd } from "./kurscaser.js"; // kurscaser
import type { Rutehjelp } from "./rutekontekst.js";
import { lagLoggtak, lagTilgangslogg } from "./tilgangslogg.js";
import { feilForLogg, skjulHjemmemappe } from "./loggvask.js";
import { VILKAR_KODE, VILKAR_MELDING, VILKAR_VERSJON, apenForVilkar, godtaVilkar, vilkarErGodtatt, vilkarSvar } from "./vilkar.js";

const MAKS_VEDLEGG = 50 * 1024 * 1024;
/**
 * GET /api/status når arbeidsmappen inneholder Leivs datamappe eller mapper med nøkler. Samme regel som når
 * Codex avviser mappen (`sperredeMapperInnenfor`), så brukeren får vite det før turen.
 */
export const ARBEIDSMAPPE_ADVARSEL =
  "Mappen inneholder Leivs egne innstillinger eller mapper med nøkler. Codex kan da ikke brukes, og Claude Code spør før hver kommando. Velg en undermappe, for eksempel ~/Leiv.";
/** Høyst så mange øktnøkler til nettleseren om gangen (hvert vindu eller hver «leiv» gir én). */
const MAKS_OKTNOKLER = 20;
/** Verktøygrupper som kan slås av: de faste gruppene (unntatt «Lese filer») og koblingene (`kobling:<id>`). */
const gyldigeGrupper = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && (VERKTOYGRUPPER.some((g) => g.id === x && !g.fast) || erKoblingsgruppe(x)))
    : [];
/**
 * Verktøygruppene en planlagt oppgave skal ha slått av. Feil type gir en feilmelding i stedet for å fjerne alle
 * begrensningene stille. Koblinger som er slettet, og de faste gruppene hoppes over; andre ukjente id-er avvises.
 */
function rensAvslatteGrupper(v: unknown): string[] {
  if (!Array.isArray(v)) throw new Valideringsfeil("Avslåtte verktøy må være en liste.");
  const ut: string[] = [];
  for (const x of v) {
    if (typeof x !== "string") throw new Valideringsfeil("Avslåtte verktøy må være en liste med tekst.");
    if (VERKTOYGRUPPER.some((g) => g.id === x && !g.fast) || erKoblingsgruppe(x)) ut.push(x);
    else if (!x.startsWith("kobling:") && !VERKTOYGRUPPER.some((g) => g.id === x)) throw new Valideringsfeil(`Ukjent verktøygruppe «${x}».`);
  }
  return [...new Set(ut)];
}
const strengListe = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 50) : []);

export const STANDARD_PORT = 4790;

/** Forespørsler om å stoppe planlagte kjøringer som går i en annen Leiv-prosess (se `videresendAvbrudd`). */
const AVBRUDDSFIL = path.join(DATAMAPPE, "planlagt-avbrudd.json");
/** En planlagt kjøring venter høyst LOKAL_VENT_FORSOK × LOKAL_VENT_MS på at en lokal standardmodell svarer (se `modellForPlanlagt`). */
const LOKAL_VENT_FORSOK = 8;
const LOKAL_VENT_MS = 15_000;

interface Avbruddsforesporsel {
  kjoringId: string;
  tid: string;
}

function lokalModellITur(modellId: string | undefined): string | undefined {
  const k = lesKonfig();
  const modell = finnModell(k, modellId);
  return !modell || beholdModellvalg(modell) ? modell?.id ?? modellId ?? k.standardModell : undefined;
}

interface AktivTur {
  /** Modellvalget ved start ligger fast selv om oppsettet endres mens turen pågår. */
  lokalModellId?: string;
  emit: (h: Hendelse) => void;
  tillegg?: Turtillegg;
  kontroller: AbortController;
  /**
   * Økten agentløkken jobber i. «Tillat alltid» og endringer i økten mens turen pågår (PATCH) gjøres på dette objektet,
   * ellers overskriver turen dem neste gang den lagrer økten.
   */
  okt: Okt;
  /** Mappen turen startet i. Godkjenningene i turen gjelder den, også om brukeren bytter mappe for neste melding. */
  arbeidsmappe: string;
  /** Satt for planlagte kjøringer: godkjenninger besvares automatisk etter tillatelsene. */
  planlagt?: { tillatelser: "les" | "skriv" | "full"; koblinger?: string[]; nettleserhandlinger?: boolean };
  kjoringId?: string;
  slettet?: boolean;
  /** Andre som følger med på turen (GET /api/okter/:id/hendelser). */
  lyttere: Set<(h: Hendelse) => void>;
  /** Minnet i turen (src/minne.ts), delt mellom agentløkken og POST /api/intern/minne. */
  minnetilstand: Minnetilstand;
}

export interface Serverinstans {
  url: string;
  token: string;
  port: number;
  /** Porten til visningstjeneren for figurer og HTML, eller null når den ikke kjører. */
  visport: number | null;
  /** Adressen til arbeidsflaten med en ny engangskode (gjelder ett minutt og én gang). Nettleseren får en øktnøkkel når den åpnes. */
  engangsadresse: () => string;
  /** En ny øktnøkkel, som når en engangskode løses inn. Brukes av «leiv start --utvikling» til lenken til Vite. */
  lagOktnokkel: () => string;
  /** Stopper planleggeren, avbryter turer, lukker MCP-tilkoblinger og serveren. */
  stopp: () => Promise<void>;
}

export async function startServer(
  valg: {
    port?: number;
    utvikling?: boolean;
    /** Kjører som bakgrunnstjeneste («leiv tjeneste»): planleggeren holder prosessen i live. */
    tjeneste?: boolean;
    /** Start planleggeren for planlagte oppgaver. Standard true. */
    planlegger?: boolean;
    /**
     * Start en installert Ollama når Borealis er slått på (`startOllamaVedOppstart`). Bare fra «leiv start», tjenesten og
     * skrivebordsappen, ikke i testene: der skal ingen ekte Ollama på maskinen startes.
     */
    startOllama?: boolean;
    /**
     * Legg til Leivs nettleser når oppsettet er ferdig (src/koblinger/leivs-nettleser.ts). Bare fra «leiv start», tjenesten og
     * skrivebordsappen, ikke i testene: der skal ingen koblinger legges til og ingenting lastes ned fra npm.
     */
    leivsNettleser?: boolean;
    /**
     * Python for Leiv (src/python/installasjon.ts): rydd gamle versjoner ved oppstart, og installer i bakgrunnen når
     * brukeren har sagt ja i veiviseren. Bare fra «leiv start», tjenesten og skrivebordsappen, ikke i testene: der skal
     * ingenting lastes ned.
     */
    leivsPython?: boolean;
  } = {},
): Promise<Serverinstans> {
  const port = valg.port ?? STANDARD_PORT;
  sikreDatamappe();
  await beskyttTidligereNokler();
  await ryddTidligereMcpFiler();
  // Innlogginger fra koblinger som er slettet, men som ble liggende (se `ryddInnloggingsmapper`).
  ryddInnloggingsmapper();
  // Standardmappen ~/Leiv lages her og når konfigurasjonen lagres, ikke når den bare leses.
  sikreArbeidsmappe(lesKonfig().arbeidsmappe);
  const token = crypto.randomBytes(24).toString("hex");
  // Hovednøkkelen og nøklene under kjennes igjen og skjules hvis de dukker opp i noe som skal til en modell.
  registrerHemmelighet(token);
  const url = `http://127.0.0.1:${port}`;

  /**
   * Engangskoder som gir nettleseren en øktnøkkel. «leiv» henter en kode med nøkkelen fra datamappen og åpner
   * /?kode=<kode>. Koden gjelder i ett minutt og kan brukes én gang, så den er verdiløs om den havner i loggen.
   */
  const engangskoder = new Map<string, number>();
  const lagEngangskode = (): string => {
    const naa = Date.now();
    for (const [k, utloper] of engangskoder) if (utloper < naa) engangskoder.delete(k);
    while (engangskoder.size >= 50) engangskoder.delete(engangskoder.keys().next().value as string);
    const kode = crypto.randomBytes(24).toString("base64url");
    engangskoder.set(kode, naa + 60_000);
    return kode;
  };
  /** Om koden finnes og ikke er for gammel, uten å bruke den opp. */
  const harEngangskode = (kode: string): boolean => (engangskoder.get(kode) ?? -Infinity) >= Date.now();
  const brukEngangskode = (kode: string): boolean => {
    const utloper = engangskoder.get(kode);
    if (utloper === undefined) return false;
    engangskoder.delete(kode);
    return utloper >= Date.now();
  };
  /**
   * Øktnøkler til nettleseren. Hovednøkkelen (nokkel-<port>, MCP-serveren og «leiv») gis aldri til nettleseren, og ingen
   * nøkkel ligger i en informasjonskapsel: informasjonskapsler skilles ikke etter port, så nettleseren ville sendt den til
   * alle andre tjenester på 127.0.0.1. En engangskode byttes i stedet mot en øktnøkkel i adressens fragment (/#okt=…),
   * som nettleseren aldri sender til noen server. Grensesnittet legger den i localStorage (bundet til opprinnelse og
   * port) og sender den som x-leiv-token. Nøklene finnes bare i minnet: høyst 20, den eldste går ut først.
   */
  const oktnokler = new Set<string>();
  const lagOktnokkel = (): string => {
    while (oktnokler.size >= MAKS_OKTNOKLER) {
      const eldste = oktnokler.values().next().value as string;
      oktnokler.delete(eldste);
      glemHemmelighet(eldste);
    }
    const nokkel = crypto.randomBytes(24).toString("base64url");
    oktnokler.add(nokkel);
    registrerHemmelighet(nokkel);
    return nokkel;
  };
  const gyldigOktnokkel = (oppgitt: string | undefined): boolean => {
    let gyldig = false;
    for (const n of oktnokler) if (likNokkel(oppgitt, n)) gyldig = true;
    return gyldig;
  };
  const aktive = new Map<string, AktivTur>();
  /**
   * Godkjenninger som venter på brukeren. `navn` er nøkkelen «Tillat alltid» lagres under (tom: gjelder bare én gang).
   * Svaret «alltid» lagres av den som venter (agentløkken eller /intern/godkjenning), i økten turen jobber i. En nøkkel med
   * `KJORNOKKEL` krever i tillegg `bekreftetRisiko: true` i svaret (se POST /api/godkjenning/<id>).
   */
  const ventende = new Map<string, { resolve: (svar: Godkjenningssvar) => void; oktId: string; navn: string }>();

  const godkjenninger = (oktId: string): Godkjenningsbank => ({
    vent: (id, alltidNokkel, signal) =>
      new Promise<Godkjenningssvar>((resolve) => {
        if (signal.aborted) return resolve(false);
        ventende.set(id, { resolve, oktId, navn: alltidNokkel });
        signal.addEventListener("abort", () => {
          ventende.delete(id);
          resolve(false);
        });
      }),
  });

  /**
   * Nøklene til Leivs MCP-server: én per samtale, aldri hovednøkkelen. Nøkkelen gis i miljøet til MCP-prosessen. Den gir bare tilgang til de interne
   * rutene (/api/intern/…) for samtalen den hører til, ikke til resten av API-et: en intern rute må ha samtalen i `okt` i
   * kroppen. Bare i minnet: høyst `MAKS_OKTNOKLER` × 10, den eldste går ut først.
   */
  const mcpNokler = new Map<string, string>();
  const mcpNokkelFor = (oktId: string): string => {
    for (const [nokkel, id] of mcpNokler) if (id === oktId) return nokkel;
    while (mcpNokler.size >= MAKS_OKTNOKLER * 10) {
      const eldste = mcpNokler.keys().next().value as string;
      mcpNokler.delete(eldste);
      glemHemmelighet(eldste);
    }
    const nokkel = crypto.randomBytes(24).toString("base64url");
    mcpNokler.set(nokkel, oktId);
    registrerHemmelighet(nokkel);
    return nokkel;
  };
  /** Samtalen en MCP-nøkkel gjelder, eller undefined. */
  const oktForMcpNokkel = (oppgitt: string | undefined): string | undefined => {
    let okt: string | undefined;
    for (const [nokkel, id] of mcpNokler) if (likNokkel(oppgitt, nokkel)) okt = id;
    return okt;
  };
  const mcpMiljoFor = (oktId: string) => () => ({ LEIV_URL: url, LEIV_TOKEN: mcpNokkelFor(oktId) });
  const egneOpprinnelser = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`, `http://[::1]:${port}`]);
  /** Utviklingsmodus: grensesnittet kjører på Vite (port 5173) og sender forespørslene videre hit. */
  const egenOpprinnelse = (o: string) => egneOpprinnelser.has(o) || (Boolean(valg.utvikling) && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o));
  // 401 fra API-et logges der utdataene havner i en loggfil: skrivebordsappen (skrivebord.log) og tjenesten. Ikke i
  // terminalen til «leiv», der det bare ville vært støy (src/tilgangslogg.ts).
  const loggUtenTilgang = process.env.LEIV_SKRIVEBORD === "1" || valg.tjeneste ? lagTilgangslogg() : () => {};

  /** Sender hendelser til en aktiv tur (svaret på POST /melding) og til alle som følger med på økten. */
  const lagEmit = (tur: () => AktivTur | undefined, ut?: (h: Hendelse) => void) => (h: Hendelse) => {
    ut?.(h);
    for (const f of tur()?.lyttere ?? []) {
      try {
        f(h);
      } catch {}
    }
  };

  /* ----- Hendelser til grensesnittet (planlagte kjøringer og koblinger) ----- */
  const hendelseslyttere = new Set<(data: unknown) => void>();
  const sendHendelse = (data: unknown) => {
    for (const f of hendelseslyttere) {
      try {
        f(data);
      } catch {}
    }
  };
  // Registreres først når serveren lytter, slik at en opptatt port ikke etterlater en lytter.
  let sluttALytte: () => void = () => {};

  /* ----- Ruter som bor i egne moduler: agentene og modellkatalogen ----- */
  const agenter = monterAgenter({ sendHendelse: (data) => sendHendelse(data) });
  const modellkatalog = monterModellkatalog({ sendHendelse: (data) => sendHendelse(data) });
  // Filer i samtalen og panelet «Filer». Se src/filvisning/ruter.ts.
  // Visningstjeneren for figurer og agentens HTML. Startes når serveren lytter.
  let vis: Visningstjener | null = null;
  const filvisning = monterFilvisning({
    hentOkt: (id) => aktive.get(id)?.okt ?? hentOkt(id),
    aktivArbeidsmappe: (id) => aktive.get(id)?.arbeidsmappe,
    gyldigeNokkelhasher: () => new Set([...oktnokler].map((n) => crypto.createHash("sha256").update(n).digest("hex").slice(0, 16))),
    erHovednokkel: (oppgitt) => likNokkel(oppgitt, token),
    utvikling: Boolean(valg.utvikling),
    sendHendelse: (data) => sendHendelse(data),
    visning: () => (vis ? { port: vis.port } : null),
    // lag_figur fra MCP (POST /api/intern/figur): godkjennes i turen som går, med de samme reglene som andre filendringer.
    godkjennFigur: async (oktId, beskrivelse, input) => {
      const tur = aktive.get(oktId);
      if (!tur) return null;
      void beskrivelse;
      // Bildet i kortet er tegnet av Leiv (lag-figur.ts). Bare denne ruta gir det videre.
      return vurderInternGodkjenning(
        { okt: oktId, navn: "lag_figur", input },
        {
          okt: tur.okt,
          arbeidsmappe: tur.arbeidsmappe,
          planlagt: tur.planlagt,
          signal: tur.kontroller.signal,
          emit: tur.emit,
          vent: (id, alltidNokkel) =>
            new Promise<Godkjenningssvar>((resolve) => {
              const signal = tur.kontroller.signal;
              if (signal.aborted) return resolve(false);
              ventende.set(id, { resolve, oktId: tur.okt.id, navn: alltidNokkel });
              signal.addEventListener("abort", () => {
                ventende.delete(id);
                resolve(false);
              });
            }),
        },
        typeof input.bilde === "string" ? input.bilde : undefined,
      );
    },
  });
  const rutehjelp = (res: http.ServerResponse): Rutehjelp => ({
    json: (status, data) => json(res, status, data),
    sse: () => {
      const send = startSse(res);
      const hjerteslag = setInterval(() => {
        if (!res.writableEnded) res.write(": hjerteslag\n\n");
      }, 25_000);
      hjerteslag.unref();
      res.on("close", () => clearInterval(hjerteslag));
      return send;
    },
    sendHendelse,
  });

  /* ----- Planlagte kjøringer: én agenttur uten bruker til stede ----- */
  const ingenBruker: Godkjenningsbank = { vent: async () => false };
  /**
   * Modellen en planlagt kjøring bruker. En valgt modell må finnes i oppsettet. «Standard» er standardmodellen slik den er
   * lagret, og en lokal standard byttes aldri med en skymodell (`standardUtenTilsyn`). Ved oppstart kan Ollama starte litt
   * etter Leiv, så en kjøring fra tidsplanen venter litt på en lokal standard før den gir opp.
   */
  async function modellForPlanlagt(o: PlanlagtOppgave, kjoring: Kjoring, signal: AbortSignal): Promise<string | undefined> {
    const konfig = lesKonfig();
    if (o.modellId) {
      if (!finnModell(konfig, o.modellId)) throw new Error(MODELL_FINNES_IKKE);
      return o.modellId;
    }
    const standard = finnModell(konfig);
    let valg = await standardUtenTilsyn(konfig);
    for (let i = 0; valg.feil && standard && erLokalModell(standard) && kjoring.utlost !== "manuelt" && i < LOKAL_VENT_FORSOK && !signal.aborted; i++) {
      await sov(LOKAL_VENT_MS, undefined, { signal }).catch(() => {});
      const naa = lesKonfig();
      valg = await standardUtenTilsyn({ ...naa, standardModell: standard.id });
      if (valg.feil === MODELL_FINNES_IKKE) break;
    }
    if (signal.aborted) throw new Error("Kjøringen ble avbrutt.");
    if (valg.feil) throw new Error(valg.feil);
    return valg.modellId;
  }
  async function kjorPlanlagt(o: PlanlagtOppgave, kjoring: Kjoring, kontekst: Kjorekontekst): Promise<{ oktId: string; sammendrag: string }> {
    const modellId = await modellForPlanlagt(o, kjoring, kontekst.signal);
    const okt = nyOkt({
      arbeidsmappe: o.arbeidsmappe,
      tilgang: "spor-forst",
      modellId,
      // Grensesnittet merker planlagte samtaler ut fra `okt.planlagt`, ikke tittelen.
      tittel: `${o.navn} – ${datoMedKlokke(new Date())}`,
      avslatteVerktoy: gyldigeGrupper(o.avslatteVerktoy ?? []),
      planlagt: { oppgaveId: o.id, kjoringId: kjoring.id, tillatelser: o.tillatelser },
      // Styrken fra oppgaven. Aldri Ultracode eller Ultra i planlagte oppgaver.
      ...(o.styrke ? { styrke: o.styrke } : {}),
    });
    kontekst.meldOkt(okt.id);
    sendHendelse({ type: "kjoring_okt", oppgaveId: o.id, kjoringId: kjoring.id, oktId: okt.id, navn: o.navn });
    const kontroller = new AbortController();
    const avbryt = () => kontroller.abort();
    if (kontekst.signal.aborted) kontroller.abort();
    else kontekst.signal.addEventListener("abort", avbryt, { once: true });
    let feilmelding: string | undefined;
    const tur: AktivTur = {
      kontroller,
      okt,
      arbeidsmappe: okt.arbeidsmappe,
      lokalModellId: lokalModellITur(modellId),
      planlagt: { tillatelser: o.tillatelser, koblinger: o.koblinger, ...(o.nettleserhandlinger ? { nettleserhandlinger: true } : {}) },
      kjoringId: kjoring.id,
      lyttere: new Set(),
      emit: () => {},
      minnetilstand: nyMinnetilstand(),
    };
    tur.emit = lagEmit(() => tur, (h) => {
      if (h.type === "feil") feilmelding = h.melding;
      // Handlinger som ble avslått fordi tillatelsene ikke dekket dem, lagres på kjøringen og nevnes i varselet.
      else if (h.type === "status" && h.tekst.startsWith(AVSLATT_AUTOMATISK)) kontekst.meldAvslatt?.(h.tekst.slice(AVSLATT_AUTOMATISK.length));
    });
    aktive.set(okt.id, tur);
    try {
      await kjorTur({
        okt,
        tekst: o.oppdrag,
        modellId,
        emit: tur.emit,
        signal: kontroller.signal,
        godkjenninger: ingenBruker,
        mcpMiljo: mcpMiljoFor(okt.id),
        planlagt: { tillatelser: o.tillatelser, koblinger: o.koblinger, navn: o.navn, ...(o.nettleserhandlinger ? { nettleserhandlinger: true } : {}) },
        minnetilstand: tur.minnetilstand,
      });
      tur.emit({ type: "ferdig" });
    } catch (e) {
      tur.emit(feilhendelse(e, kontroller.signal.aborted));
      throw e;
    } finally {
      avsluttAktivTur(tur);
      kontekst.signal.removeEventListener("abort", avbryt);
    }
    if (kontroller.signal.aborted) throw new Error("Kjøringen ble avbrutt.");
    if (feilmelding) throw new Error(feilmelding);
    const svar = sammendragstekst(sisteSvar(okt));
    return { oktId: okt.id, sammendrag: svar || "Agenten ga ikke noe svar." };
  }
  const planlegger = new Planlegger({
    kjor: kjorPlanlagt,
    varsle: (tittel, tekst) => void varsle(tittel, tekst),
    hendelse: (h) => sendHendelse(h),
    holdILive: Boolean(valg.tjeneste),
  });

  /** `clier` i GET /api/status beholder formen { finnes, versjon }, men regnes ut fra agentstatusen. */
  async function clier() {
    // Når `abonnement` er av, startes ikke Claude Code eller Codex, heller ikke for å sjekke dem.
    // Før brukervilkårene er godtatt, startes de heller ikke.
    if (!abonnementTillatt() || !vilkarErGodtatt()) return { claude: { finnes: false }, codex: { finnes: false } };
    const [claude, codex] = await listAgentstatus({ maksAlderMs: 60_000 });
    const form = (s: Awaited<ReturnType<typeof listAgentstatus>>[number]) => ({
      finnes: Boolean(s.installasjon),
      ...(s.installasjon ? { versjon: s.installasjon.versjon } : {}),
    });
    return { claude: form(claude!), codex: form(codex!) };
  }

  const server = http.createServer(async (req, res) => {
    // Alle svar fra Leiv (grensesnittet, statiske filer, API-et og feilsidene) kan bare lastes av Leivs egen opprinnelse.
    // En nettside på en annen opprinnelse får ikke lest eller vist dem i <img>, <script> eller andre innlastinger uten CORS.
    res.setHeader("cross-origin-resource-policy", "same-origin");
    try {
      await rute(req, res);
    } catch (e) {
      if (res.headersSent) res.end();
      else if (e instanceof NokkelhvelvFeil) json(res, 503, { feil: e.message });
      else if (e instanceof Foresporselsfeil) json(res, e.status, { feil: e.message });
      else svarUventetFeil(req, res, e);
    }
  });

  async function rute(req: http.IncomingMessage, res: http.ServerResponse) {
    // Beskytt mot DNS-rebinding: bare lokale vertsnavn.
    const vert = (req.headers.host ?? "").replace(/:\d+$/, "");
    if (!["127.0.0.1", "localhost", "[::1]"].includes(vert)) return json(res, 403, { feil: "Ugyldig vert." });
    // En adresse URL ikke kan tolke (for eksempel «//[»), er en feil i forespørselen: 400, og ingenting i loggen.
    let u: URL;
    let del: string[];
    try {
      u = new URL(req.url ?? "/", url);
      del = u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    } catch {
      return json(res, 400, { feil: "Ugyldig adresse." });
    }

    if (del[0] !== "api") {
      return statisk(u, req, res, { port, harEngangskode, brukEngangskode, lagOktnokkel, utvikling: Boolean(valg.utvikling), visport: vis?.port ?? null });
    }

    // Filadressene fra oppslaget (/api/fil/<signatur>/<navn>) brukes i <img>, <iframe> og nedlastinger, som ikke kan
    // sende x-leiv-token. Signaturen er tilgangen, og filruta gjør sine egne kontroller (src/filvisning/ruter.ts).
    if (del[1] === "fil" && !vilkarErGodtatt()) return json(res, 403, { feil: VILKAR_MELDING, kode: VILKAR_KODE });
    if (del[1] === "fil") return filvisning.filrute({ metode: req.method ?? "GET", del, url: u, kropp: {}, req, res }, rutehjelp(res));

    // Ett ledd i adressen er ett ledd i ruten. En kodet skråstrek (%2F eller %5C) ville ellers blitt et nytt ledd når ruten
    // settes sammen nedenfor, og kontrollene som ser på hvert ledd (for eksempel kravet om hovednøkkelen for interne ruter),
    // ville sett noe annet enn ruten som kjøres. Filruta over bruker det siste leddet bare som filnavn.
    if (del.some((d) => d.includes("/") || d.includes("\\"))) return json(res, 400, { feil: "Ugyldig adresse." });

    // Bare hodet x-leiv-token gir tilgang: hovednøkkelen («leiv», MCP-serveren) eller en øktnøkkel (arbeidsflaten).
    // En informasjonskapsel gir ingen tilgang. Interne ruter (Claude Codes godkjenninger) og nye engangskoder krever
    // hovednøkkelen.
    const intern = del[1] === "intern";
    const oppgitt = req.headers["x-leiv-token"];
    const medHovednokkel = likNokkel(typeof oppgitt === "string" ? oppgitt : undefined, token);
    const bareHovednokkel = intern || (del[1] === "engangskode" && del.length === 2);
    // MCP-serverens nøkkel (`mcpNokkelFor`) gjelder bare de interne rutene, og bare for samtalen den hører til (se under).
    const mcpOkt = intern && !medHovednokkel ? oktForMcpNokkel(typeof oppgitt === "string" ? oppgitt : undefined) : undefined;
    const utfordring = req.headers["x-leiv-utfordring"];
    const klient = req.headers["x-leiv-klientbevis"];
    const erKliprove = req.method === "GET" && del.length === 2 && del[1] === "leiv" &&
      typeof utfordring === "string" && /^[a-f0-9]{32}$/.test(utfordring) && typeof klient === "string" && likNokkel(klient, klientbevis(token, utfordring));
    const harToken = erKliprove || medHovednokkel || mcpOkt !== undefined || (!bareHovednokkel && gyldigOktnokkel(typeof oppgitt === "string" ? oppgitt : undefined));
    // Også i utviklingsmodus: ellers kunne andre lokale sider (en annen utviklingsserver, Jupyter) styre agenten.
    if (!harToken) {
      loggUtenTilgang(req.method ?? "GET", u.pathname, oppgitt !== undefined);
      return json(res, 401, { feil: `Mangler tilgang. ${valg.utvikling ? UTVIKLING_UTEN_TILGANG : apneMedKommando(port)}` });
    }
    // «leiv» sjekker at det er Leiv som svarer på porten, og ikke et annet program (se tilgang.ts). Bare med hovednøkkelen.
    if ((erKliprove || medHovednokkel) && typeof utfordring === "string" && utfordring.length <= 200) res.setHeader("x-leiv-bevis", tilgangsbevis(token, utfordring));
    // Bare arbeidsflaten selv (samme port) får sende endringer. Andre lokale nettsider (for eksempel på localhost:3000)
    // regnes som samme nettsted av nettleseren. Nøkkelen er i et hode de ikke kjenner, men sperren står i tillegg.
    const opprinnelse = req.headers.origin;
    if (req.method !== "GET" && opprinnelse && !egenOpprinnelse(opprinnelse)) return json(res, 403, { feil: "Ugyldig opprinnelse." });
    const fraNettsted = req.headers["sec-fetch-site"];
    if (fraNettsted === "cross-site" || (fraNettsted === "same-site" && !valg.utvikling)) return json(res, 403, { feil: "Ugyldig opprinnelse." });

    const m = req.method ?? "GET";
    const r = `${m} /${del.slice(1).join("/")}`;

    // Brukervilkårene: før de er godtatt, virker bare rutene som trengs for å vise vilkårssiden (src/vilkar.ts).
    if (!apenForVilkar(m, del) && !vilkarErGodtatt()) {
      if (harKropp(req)) req.resume();
      return json(res, 403, { feil: VILKAR_MELDING, kode: VILKAR_KODE });
    }

    // Utviklingsmodus godtar andre lokale opprinnelser (grensesnittet på Vite). En kropp må da være JSON: en side på en
    // annen port får ikke sendt den uten at nettleseren spør serveren først (CORS), og Leiv svarer aldri ja. Vedlegg og
    // tale er rå filer og unntatt; de krever nøkkelen i et eget hode, og det gir det samme spørsmålet.
    const raaKropp = m === "POST" && (del[1] === "vedlegg" || r === "POST /tale");
    if (valg.utvikling && harKropp(req) && !raaKropp && !/^application\/json\s*(;|$)/i.test(req.headers["content-type"] ?? "")) {
      req.resume();
      return json(res, 415, { feil: "Innholdet må sendes som JSON (content-type: application/json)." });
    }

    // Opplasting av vedlegg: rå filinnhold i kroppen, filnavn og arbeidsmappe i adressen.
    if (m === "POST" && del[1] === "vedlegg") {
      const mappe = u.searchParams.get("mappe") || lesKonfig().arbeidsmappe;
      const navn = u.searchParams.get("navn") || "vedlegg";
      if (!fs.existsSync(mappe) || !fs.statSync(mappe).isDirectory()) return json(res, 400, { feil: "Arbeidsmappen finnes ikke." });
      let data: Buffer;
      try {
        data = await lesRaa(req, MAKS_VEDLEGG);
      } catch (e) {
        return json(res, 413, { feil: (e as Error).message });
      }
      try {
        return json(res, 200, lagreVedlegg(mappe, navn, data));
      } catch (e) {
        if (e instanceof SperretStiFeil) return json(res, 403, { feil: e.message });
        throw e;
      }
    }

    /* ----- Tale til tekst (se src/tale/). Opptaket kommer som rå WAV i kroppen, ikke JSON. ----- */
    if (del[1] === "tale") {
      if (r === "GET /tale/status") return json(res, 200, taleStatus());
      if (r === "POST /tale/installer") {
        const inn = await lesKropp(req);
        const modell = inn.modell ?? "small";
        if (!gyldigTalemodell(modell)) return json(res, 400, { feil: "Ukjent talemodell." });
        const pagar = pagaendeTaleinstallasjon();
        if (pagar && pagar !== modell) return json(res, 409, { feil: "En annen installasjon av talepakken pågår." });
        const folg = folgInstallasjon(modell, startSse(res));
        // Installasjonen fortsetter selv om siden lukkes. Den som kobler til igjen, får fremdriften videre.
        res.on("close", folg.avmeld);
        await folg.ferdig;
        return res.end();
      }
      if (r === "POST /tale") {
        if (Number(req.headers["content-length"]) > MAKS_TALE_BYTES) {
          req.resume();
          return json(res, 413, { feil: "Opptaket er for stort (maks 25 MB)." });
        }
        let wav: Buffer;
        try {
          wav = await lesRaa(req, MAKS_TALE_BYTES);
        } catch {
          return json(res, 413, { feil: "Opptaket er for stort (maks 25 MB)." });
        }
        try {
          return json(res, 200, await transkriber(wav, { motor: u.searchParams.get("motor") }));
        } catch (e) {
          if (e instanceof Talefeil) return json(res, e.status, { feil: e.message });
          throw e;
        }
      }
    }

    const kropp = m === "GET" ? {} : await lesKropp(req);
    if (mcpOkt !== undefined && String(kropp.okt ?? "") !== mcpOkt) return json(res, 403, { feil: "Nøkkelen gjelder en annen samtale." });

    /* ----- Agentene (Claude Code, Codex) og modellkatalogen: se src/agenter/ruter.ts og src/modellkatalog.ts ----- */
    if (del[1] === "agenter") return agenter.rute({ metode: m, del, url: u, kropp, req, res }, rutehjelp(res));
    if (del[1] === "modellkatalog") return modellkatalog.rute({ metode: m, del, url: u, kropp, req, res }, rutehjelp(res));
    if (del[1] === "varsler") return varsler.rute({ metode: m, del, url: u, kropp, req, res }, rutehjelp(res));
    if (filvisning.gjelder(del)) return filvisning.rute({ metode: m, del, url: u, kropp, req, res }, rutehjelp(res));
    // kurscaser: GET /kurs og rutene for caser i Lær (src/kurscaser-ruter.ts), før GET /kurs/:id og POST /kurs/:id/fullfort.
    if (await kurscaserute({ metode: m, del, url: u, kropp, req, res }, rutehjelp(res), () => [...aktive.values()].map((t) => t.arbeidsmappe))) return;
    // «Om meg» og minnet (src/minne-ruter.ts). Merknader om endrede minner legges i samtalen turen jobber i, når en tur går.
    if (minnerute({ metode: m, del, url: u, kropp, req, res }, rutehjelp(res), { hentOkt: (id) => aktive.get(id)?.okt ?? hentOkt(id), lagreOkt })) return;

    /* ----- Status og oppsett ----- */
    /* ----- For kommandoen «leiv»: hvem svarer på porten, og en engangskode til nettleseren ----- */
    if (r === "GET /leiv") return json(res, 200, { navn: "leiv", versjon: VERSJON, planlegger: planlegger.status().aktiv });
    if (r === "POST /engangskode") return json(res, 200, { kode: lagEngangskode() });
    // Arbeidsflaten spør ved oppstart om øktnøkkelen den har, fortsatt gjelder (401 ellers, med teksten over).
    if (r === "GET /tilgang") return json(res, 200, { ok: true });

    /* ----- Brukervilkårene (src/vilkar.ts). Godkjenningen lagres bare i konfig.json. ----- */
    if (r === "GET /vilkar" || r === "POST /vilkar") {
      if (r === "POST /vilkar") {
        if (kropp.versjon !== VILKAR_VERSJON) return json(res, 409, { feil: "Vilkårene er endret. Les dem på nytt.", kode: "vilkar-versjon" });
        godtaVilkar();
        // Planlagte oppgaver som venter på godkjenningen, fortsetter nå.
        planlegger.vekk();
        // En bruker som har fullført oppsettet, får Leivs nettleser når vilkårene er godtatt.
        if (valg.leivsNettleser) sikreNettleser();
      }
      try {
        return json(res, 200, vilkarSvar());
      } catch {
        return json(res, 500, { feil: "Fant ikke brukervilkårene i Leiv. Installer Leiv på nytt." });
      }
    }

    if (r === "GET /status") {
      const k = lesKonfig();
      const [maskin, borealis, ollama, c, modelltilgang, standardSomVirker] = await Promise.all([
        undersokMaskinvare(),
        borealisStatus(),
        ollamaTilgjengelig(k.borealis.ollamaUrl),
        clier(),
        alleModelltilganger(k),
        virkendeStandard(k),
      ]);
      return json(res, 200, {
        versjon: VERSJON,
        konfig: { ...k, modeller: k.modeller.map((m) => ({ ...m, mottaker: skymottaker(m) })) },
        maskinvare: maskin,
        anbefaling: anbefalBorealis(maskin),
        borealisKrav: BOREALIS_KRAV,
        borealis,
        ollama: { tilgjengelig: ollama, url: k.borealis.ollamaUrl, instruks: ollamaInstruks(maskin.plattform) },
        clier: { claude: c.claude, codex: c.codex },
        // Om hver modell virker nå (installert og innlogget, nøkkel, Ollama), og standardmodellen som faktisk brukes.
        modelltilgang,
        virkendeStandard: standardSomVirker ?? null,
        modellforslag: modellforslag(),
        // Byggeinnstillingen (src/bygginnstillinger.ts): om denne utgaven har Claude Code og Codex.
        abonnement: abonnementTillatt(),
        // Brukervilkårene: grensesnittet viser vilkårssiden til gjeldende versjon er godtatt.
        vilkar: { versjon: VILKAR_VERSJON, godtatt: vilkarErGodtatt(k) },
        lovdata: lovdataStatus(),
        // Leivs nettleser i veiviseren: om Chrome eller Edge er installert, og om en nettleserkobling finnes.
        nettleser: { installert: leivsNettleser.finn() ?? null, kobling: nettleserkoblingFinnes() },
        // Python for Leiv i veiviseren og Innstillinger.
        python: pythonstatus(),
        hjemmemappe: os.homedir(),
        // Hele hjemmemappen (eller en mappe over den) inneholder Leivs datamappe eller nøkler (.ssh). Veiviseren viser teksten.
        ...(sperredeMapperInnenfor(k.arbeidsmappe) ? { arbeidsmappeAdvarsel: ARBEIDSMAPPE_ADVARSEL } : {}),
      });
    }
    if (r === "POST /konfig") {
      if (kropp.arbeidsmappe !== undefined && !kanApneArbeidsmappe(kropp.arbeidsmappe)) {
        return json(res, 400, { feil: "Leiv får ikke åpnet denne mappen. Velg en annen arbeidsmappe." });
      }
      const naa = lesKonfig();
      if (typeof kropp.standardModell === "string") {
        // En modell som ikke virker nå, blir ikke standard.
        const m = naa.modeller.find((x) => x.id === kropp.standardModell);
        if (!m) return json(res, 400, { feil: "Fant ikke modellen." });
        const t = await kanBliStandard(m, naa);
        if (!t.tilgjengelig) {
          return json(res, 409, { feil: `${m.navn} kan ikke være standard ennå. ${t.grunn ?? ""}`.trim(), kode: "utilgjengelig", ...(t.agent ? { agent: t.agent } : {}) });
        }
      }
      // Borealis-modellen språkvasken bruker: bare en Borealis-modell som er lastet ned i Ollama (veiviseren).
      let borealisModell: string | undefined;
      if (kropp.borealisModell !== undefined) {
        const onsket = typeof kropp.borealisModell === "string" ? kropp.borealisModell.trim() : "";
        const funnet = onsket ? installertBorealis(await ollamaModeller(naa.borealis.ollamaUrl), onsket) : undefined;
        if (!funnet) return json(res, 400, { feil: onsket ? `Fant ikke NB Borealis-modellen ${onsket} i Ollama.` : "Mangler navnet på Borealis-modellen." });
        borealisModell = funnet.name;
      }
      const k = oppdaterKonfig((k) => {
        if (typeof kropp.oppsettFullfort === "boolean") k.oppsettFullfort = kropp.oppsettFullfort;
        if (typeof kropp.arbeidsmappe === "string") k.arbeidsmappe = kropp.arbeidsmappe;
        if (kropp.tilgang === "spor-forst" || kropp.tilgang === "full") k.tilgang = kropp.tilgang;
        if (kropp.malform === "bokmål" || kropp.malform === "nynorsk") k.malform = kropp.malform;
        if (typeof kropp.autoVask === "boolean") k.autoVask = kropp.autoVask;
        if (typeof kropp.standardModell === "string") k.standardModell = kropp.standardModell;
        if (typeof kropp.borealisAktiv === "boolean") k.borealis.aktiv = kropp.borealisAktiv;
        // Å slå på Borealis opphever et tidligere «Nei takk» i veiviseren.
        if (kropp.borealisAktiv === true) k.borealis.avslatt = false;
        if (borealisModell) k.borealis.modell = borealisModell;
        if (typeof kropp.ollamaUrl === "string" && /^https?:\/\//.test(kropp.ollamaUrl)) k.borealis.ollamaUrl = normaliserOllamaUrl(kropp.ollamaUrl);
        if (kropp.tale && typeof kropp.tale === "object") k.tale = rensTale(kropp.tale, k.tale);
        // Bryteren for Leivs nettleser i veiviseren. «lagt-til» og «hadde» settes bare av Leiv, og null opphever bare «av».
        if (kropp.leivsNettleser === "av") k.leivsNettleser = "av";
        if (kropp.leivsNettleser === null && k.leivsNettleser === "av") delete k.leivsNettleser;
        // Bryteren for Python for Leiv i veiviseren.
        if (kropp.leivsPython === "ja" || kropp.leivsPython === "nei") k.leivsPython = kropp.leivsPython;
        // En ny bruker som ikke har slått av bryteren, får Python (på som standard). Eksisterende brukere har aldri
        // `oppsettFullfort` false, og får det derfor ikke av seg selv.
        if (kropp.oppsettFullfort === true && !naa.oppsettFullfort && k.leivsPython !== "nei" && pythonTilbys()) k.leivsPython = "ja";
      });
      // Oppsettet er ferdig (eller bryteren slått på igjen etterpå): Leivs nettleser legges til før svaret, så
      // grensesnittet ser koblingen med en gang.
      const ferdigNa = kropp.oppsettFullfort === true && !naa.oppsettFullfort;
      // Python lastes ned i bakgrunnen og stopper ikke oppsettet.
      if (valg.leivsPython && ferdigNa && k.leivsPython === "ja") startPythonIBakgrunnen();
      if (valg.leivsNettleser && (ferdigNa || (kropp.leivsNettleser === null && k.oppsettFullfort))) {
        sikreNettleser();
        return json(res, 200, lesKonfig());
      }
      return json(res, 200, k);
    }

    /* ----- Python for Leiv (src/python/installasjon.ts) ----- */
    if (r === "POST /python/installer") {
      if (!pythonTilbys()) return json(res, 400, { feil: PYTHONFEIL.plattform, kode: "plattform" });
      // Installert fra Innstillinger: Leiv prøver igjen ved oppstart hvis den ikke blir ferdig.
      oppdaterKonfig((k) => {
        k.leivsPython = "ja";
      });
      const folg = folgPythoninstallasjon(startSse(res));
      // Installasjonen fortsetter selv om siden lukkes. Den som kobler til igjen, får fremdriften videre.
      res.on("close", folg.avmeld);
      await folg.ferdig;
      return res.end();
    }
    // Avbryt fra Innstillinger eller veiviseren fjerner også «ja», så nedlastingen ikke starter igjen ved neste oppstart.
    if (r === "POST /python/avbryt") return json(res, 200, { avbrutt: avbrytPythonForBrukeren() });
    if (r === "DELETE /python") {
      try {
        await fjernPython();
      } catch (e) {
        if (e instanceof Pythonfeil && e.kode === "opptatt") return json(res, 409, { feil: e.message, kode: e.kode });
        throw e;
      }
      oppdaterKonfig((k) => {
        k.leivsPython = "nei";
      });
      return json(res, 200, pythonstatus());
    }

    /* ----- Modeller ----- */
    if (r === "POST /modeller") {
      const ny: Modelloppsett = {
        id: lagId(String(kropp.navn ?? kropp.type ?? "modell")),
        navn: String(kropp.navn ?? "Modell"),
        type: kropp.type,
        modell: kropp.modell ? String(kropp.modell) : undefined,
        baseUrl: kropp.baseUrl ? String(kropp.baseUrl) : undefined,
        apiNokkelEnv: kropp.apiNokkelEnv ? String(kropp.apiNokkelEnv) : undefined,
      };
      if (!["ollama", "openai-kompatibel", "openai", "anthropic", "claude-code", "codex"].includes(ny.type)) {
        return json(res, 400, { feil: "Ukjent modelltype." });
      }
      if (erAbonnementstype(ny.type) && !abonnementTillatt()) return json(res, 403, { feil: ABONNEMENT_AV, kode: ABONNEMENT_AV_KODE });
      // Nøkkelen kan bare hentes fra en variabel for API-nøkler, og sendes aldri ukryptert til en annen maskin.
      if (ny.apiNokkelEnv !== undefined && !erNokkelvariabel(ny.apiNokkelEnv)) {
        return json(res, 400, { feil: "Miljøvariabelen for nøkkelen må slutte på _API_KEY, for eksempel OPENAI_API_KEY." });
      }
      const ukryptert = (typeof kropp.nokkel === "string" && kropp.nokkel.trim()) || ny.apiNokkelEnv ? ukryptertNokkelGrunn(ny.baseUrl) : undefined;
      if (ukryptert) return json(res, 400, { feil: ukryptert });
      if (ny.baseUrl && (ny.type === "openai-kompatibel" || ny.type === "openai")) {
        const grunn = modelladresseFeil(ny.baseUrl);
        if (grunn) return json(res, 400, { feil: grunn });
      }
      // En modell med Ollamas skytagg kjører ikke på maskinen, uansett porten.
      if (ny.type === "openai-kompatibel" && erLokalAdresse(ny.baseUrl) && harOllamaSkytagg(ny.modell ?? "")) {
        return json(res, 400, { feil: OLLAMA_MODELL_IKKE_LOKAL });
      }
      // Et eget endepunkt på maskinen er lokalt bare når brukeren har bekreftet at det ikke sender data videre.
      if (kropp.bekreftetLokal === true && kanBekrefteLokal(ny)) ny.bekreftetLokal = true;
      if (typeof kropp.nokkel === "string" && kropp.nokkel.trim()) {
        lagreNokkel(ny.id, kropp.nokkel.trim());
        ny.harLagretNokkel = true;
      }
      // En ny modell kan ta over for en standard som er utilgjengelig. En lokal eller fjernet standard må byttes av brukeren.
      const for_ = lesKonfig();
      const standard = finnModell(for_);
      const beholdStandard = beholdModellvalg(standard) || Boolean(for_.standardModell && !standard);
      const [nyVirker, standardVirker] = await Promise.all([
        kanBliStandard(ny, for_).then((t) => t.tilgjengelig),
        for_.standardModell && !beholdStandard ? virkendeStandard(for_).then((v) => v === for_.standardModell) : false,
      ]);
      const k = oppdaterKonfig((k) => {
        const sammeStandard = k.standardModell === for_.standardModell && finnModell(k)?.id === standard?.id;
        if (sammeStandard && nyVirker && !standardVirker && !beholdStandard) k.standardModell = ny.id;
        k.modeller.push(ny);
      });
      return json(res, 200, k);
    }
    // Standardstyrken for en modell (Innstillinger › Modeller), null: katalogens standard. `bekreftetLokal`: brukerens svar
    // på om et eget endepunkt på maskinen bare kjører lokalt.
    if (m === "PATCH" && del[1] === "modeller" && del[2] && !del[3]) {
      const modell = lesKonfig().modeller.find((x) => x.id === del[2]);
      if (!modell) return json(res, 404, { feil: "Fant ikke modellen." });
      if (kropp.bekreftetLokal !== undefined && (typeof kropp.bekreftetLokal !== "boolean" || !kanBekrefteLokal(modell))) {
        return json(res, 400, { feil: "Bare et eget endepunkt på denne maskinen kan merkes som lokalt." });
      }
      if (kropp.styrke !== undefined && kropp.styrke !== null) {
        if (!erStyrke(kropp.styrke)) return json(res, 400, { feil: "Ukjent styrke." });
        const info = await styrkeinfoFor(modell, lesKonfig());
        if (!info?.nivaer.includes(kropp.styrke)) return json(res, 400, { feil: "Modellen har ikke denne styrken." });
      }
      const k = oppdaterKonfig((k) => {
        const x = k.modeller.find((y) => y.id === del[2]);
        if (!x) return;
        if (kropp.styrke === null) delete x.styrke;
        else if (erStyrke(kropp.styrke)) x.styrke = kropp.styrke;
        if (kropp.bekreftetLokal === true) x.bekreftetLokal = true;
        else if (kropp.bekreftetLokal === false) delete x.bekreftetLokal;
      });
      return json(res, 200, k);
    }
    if (m === "DELETE" && del[1] === "modeller" && del[2]) {
      slettNokkel(del[2]);
      let k = oppdaterKonfig((k) => {
        const standard = finnModell(k);
        // Behold valget når den lokale standarden fjernes. Oppgaver som bruker den stopper til brukeren velger på nytt.
        if (standard?.id === del[2] && beholdModellvalg(standard)) k.standardModell = standard.id;
        else if (k.standardModell === del[2]) delete k.standardModell;
        k.modeller = k.modeller.filter((x) => x.id !== del[2]);
      });
      // Ny standard: en modell som virker nå (aldri en som ikke er installert eller logget inn).
      if (!k.standardModell && k.modeller.length) {
        const v = await virkendeStandard(k);
        if (v) k = oppdaterKonfig((k) => {
          if (!k.standardModell && finnModell(k, v)) k.standardModell = v;
        });
      }
      return json(res, 200, k);
    }
    if (r === "GET /ollama/modeller") {
      return json(res, 200, { modeller: await ollamaModeller(lesKonfig().borealis.ollamaUrl) });
    }
    if (r === "POST /modeller/oppdag") {
      return json(res, 200, { modeller: await listOpenAIModeller(String(kropp.baseUrl ?? ""), kropp.nokkel ? String(kropp.nokkel) : undefined) });
    }

    /* ----- Borealis og Ollama ----- */
    if (r === "POST /borealis/installer") {
      const k = lesKonfig();
      const modell = kropp.variant === "4b" ? BOREALIS_4B : BOREALIS_27B;
      const sse = startSse(res);
      const nedlasting = new AbortController();
      res.on("close", () => {
        if (!res.writableFinished) nedlasting.abort();
      });
      if (!lokalOllamaUrl(k.borealis.ollamaUrl)) {
        sse({ type: "feil", melding: OLLAMA_IKKE_LOKAL });
        return res.end();
      }
      const eier = await sjekkTjenesteeier(lokalOllamaUrl(k.borealis.ollamaUrl)!);
      if (eier.vurdering === "avvis") {
        sse({ type: "feil", melding: annenBrukerTekst(lokalOllamaUrl(k.borealis.ollamaUrl)!, "Ollama") });
        return res.end();
      }
      if (!(await ollamaTilgjengelig(k.borealis.ollamaUrl))) {
        await startOllamaTjeneste({ adresse: k.borealis.ollamaUrl });
        await new Promise((r) => setTimeout(r, 2500));
        if (!(await ollamaTilgjengelig(k.borealis.ollamaUrl))) {
          sse({ type: "feil", melding: "Fant ikke Ollama. Installer Ollama først, og prøv igjen." });
          return res.end();
        }
      }
      try {
        await lastNedModell(k.borealis.ollamaUrl, modell, (s) => sse({ type: "fremdrift", ...s }), nedlasting.signal);
        nedlasting.signal.throwIfAborted();
        oppdaterKonfig((k) => {
          k.borealis.aktiv = true;
          k.borealis.modell = modell;
          k.borealis.avslatt = false;
          // Legg også Borealis til som valgbar samtalemodell.
          if (!k.modeller.some((x) => x.type === "ollama" && x.modell === modell)) {
            k.modeller.push({ id: lagId("borealis"), navn: kropp.variant === "4b" ? "NB Borealis 4B (lokal)" : "NB Borealis 27B (lokal)", type: "ollama", modell });
          }
        });
        sse({ type: "ferdig" });
      } catch (e) {
        if (!nedlasting.signal.aborted) sse({ type: "feil", melding: e instanceof Error ? e.message : String(e) });
      }
      return res.end();
    }
    if (r === "POST /borealis/avsla") {
      return json(res, 200, oppdaterKonfig((k) => {
        k.borealis.avslatt = true;
        k.borealis.aktiv = false;
      }));
    }
    // «Last ned Ollama for meg» (Mac og Windows): Ollamas egen utgivelse fra GitHub, kontrollert med SHA-256 og
    // signaturen før den kjøres (src/ollamanedlasting.ts). Avbrytes når siden lukker forbindelsen.
    if (r === "POST /ollama/last-ned") {
      const sse = startSse(res);
      const kontroll = new AbortController();
      res.on("close", () => {
        if (!res.writableFinished) kontroll.abort();
      });
      try {
        const resultat = await lastNedOllama({ adresse: lesKonfig().borealis.ollamaUrl, signal: kontroll.signal, ved: (f) => sse({ type: "fremdrift", ...f }) });
        sse({ type: "ferdig", ...(resultat.uendret ? { uendret: true } : {}), ...(resultat.versjon ? { versjon: resultat.versjon } : {}) });
      } catch (e) {
        if (!kontroll.signal.aborted) {
          sse({ type: "feil", melding: e instanceof Ollamafeil ? e.message : "Leiv fikk ikke installert Ollama.", lenke: OLLAMA_NEDLASTINGSSIDE, ...(e instanceof Ollamafeil ? { kode: e.kode } : {}) });
          if (!(e instanceof Ollamafeil)) console.error(`Last ned Ollama: ${feilForLogg(e)}`);
        }
      }
      return res.end();
    }
    if (r === "POST /ollama/installer") {
      const sse = startSse(res);
      const instruks = ollamaInstruks(process.platform);
      try {
        sse({ type: "logg", tekst: `$ ${instruks.kommando?.visning ?? ""}\n` });
        const kode = await installerOllama(instruks, (t) => sse({ type: "logg", tekst: t }));
        if (kode === 0) {
          await startOllamaTjeneste({ adresse: lesKonfig().borealis.ollamaUrl });
          sse({ type: "ferdig" });
        } else sse({ type: "feil", melding: `Installasjonen avsluttet med kode ${kode}. Prøv manuell installasjon fra ${instruks.lenke}.` });
      } catch (e) {
        sse({ type: "feil", melding: e instanceof Error ? e.message : String(e) });
      }
      return res.end();
    }
    // Språkvask-siden og «Vask med NB Borealis» under et svar. Kan ikke vasken gjøres, svares det med { feil, kode }:
    // norsk tekst til brukeren, aldri «fetch failed» og aldri instruksen til agenten.
    if (r === "POST /sprakvask") {
      const kontroller = new AbortController();
      res.on("close", () => {
        if (!res.writableFinished) kontroller.abort();
      });
      try {
        const resultat = await sprakvask(String(kropp.tekst ?? ""), { mal: kropp.mal, stil: kropp.stil, signal: kontroller.signal });
        if (resultat.vasket) return json(res, 200, resultat);
        const f = vaskefeil(resultat.kode);
        return json(res, f.status, { feil: f.feil, kode: f.kode });
      } catch (e) {
        if (kontroller.signal.aborted) return res.end();
        const f = vaskefeil(e);
        return json(res, f.status, { feil: f.feil, kode: f.kode });
      }
    }

    /* ----- Lovdata ----- */
    if (r === "GET /lov/status") return json(res, 200, lovdataStatus());
    if (r === "POST /lov/oppdater") {
      const sse = startSse(res);
      try {
        await oppdaterLovdata((t) => sse({ type: "logg", tekst: t }));
        sse({ type: "ferdig", ...lovdataStatus() });
        forvarmLovsok(0);
      } catch (e) {
        sse({ type: "feil", melding: e instanceof Error ? e.message : String(e) });
      }
      return res.end();
    }
    if (r === "GET /lov/sok") return json(res, 200, { treff: sokLov(u.searchParams.get("q") ?? "", 20) });
    if (r === "GET /lov/paragraf") return json(res, 200, hentParagraf(u.searchParams.get("lov") ?? "", u.searchParams.get("p") ?? ""));

    /* ----- Ferdigheter og kurs ----- */
    /* ----- Kontekst: filer i arbeidsmappen og verktøygrupper ----- */
    if (r === "GET /filer") {
      const mappe = u.searchParams.get("mappe") || lesKonfig().arbeidsmappe;
      if (!fs.existsSync(mappe)) return json(res, 400, { feil: "Arbeidsmappen finnes ikke." });
      const maks = Math.min(Number(u.searchParams.get("maks")) || 200, 1000);
      return json(res, 200, { mappe, filer: listFiler(mappe, u.searchParams.get("sok") ?? "", maks, laermappeUtelat(mappe)) });
    }
    if (r === "GET /verktoy") {
      return json(res, 200, { grupper: [...VERKTOYGRUPPER.map(({ claudeCode, verktoy, ...g }) => g), ...dynamiskeVerktoygrupper()] });
    }

    // `arbeidsmappen`: om agenten får ferdighetene i .leiv/ferdigheter i arbeidsmappen (brukeren slår dem på selv).
    if (r === "GET /ferdigheter") {
      const mappe = lesKonfig().arbeidsmappe;
      return json(res, 200, { ferdigheter: listFerdigheter(mappe).map(({ fil, ...f }) => f), arbeidsmappen: { slattPa: prosjektferdigheterSlattPa(mappe) } });
    }
    if (r === "POST /ferdigheter/arbeidsmappen") {
      if (typeof kropp.slattPa !== "boolean") return json(res, 400, { feil: "«slattPa» må være true eller false." });
      const mappe = lesKonfig().arbeidsmappe;
      slaPaProsjektferdigheter(mappe, kropp.slattPa);
      return json(res, 200, { arbeidsmappen: { slattPa: prosjektferdigheterSlattPa(mappe) } });
    }
    if (m === "GET" && del[1] === "ferdigheter" && del[2]) {
      const f = lesFerdighet(del[2], lesKonfig().arbeidsmappe);
      if (!f) return json(res, 404, { feil: "Fant ikke ferdigheten." });
      const { fil, ...ferdighet } = f.ferdighet;
      return json(res, 200, { ferdighet, innhold: f.innhold });
    }
    /*
     * Kurset. Rekkefølgen betyr noe: /kurs/snutter/<id> og /kurs/spor før /kurs/<id>.
     * GET /kurs svarer kurscaserute over, med casene, Lær-mappen og fremdriften i tillegg.
     */
    if (m === "GET" && del[1] === "kurs" && del[2] === "snutter" && del.length === 4) {
      const s = lesSnutt(del[3]);
      if (!s) return json(res, 404, { feil: "Fant ikke filmen." });
      // Svaret kan bufres, men nettleseren spør hver gang (forfatterne endrer filen mens Leiv kjører).
      const etag = `"${Math.floor(s.mtimeMs).toString(36)}-${s.storrelse.toString(36)}"`;
      const hode = { etag, "cache-control": "no-cache" };
      if (likEtag(req.headers["if-none-match"], etag)) {
        res.writeHead(304, hode);
        return res.end();
      }
      res.writeHead(200, { ...hode, "content-type": "application/json; charset=utf-8" });
      return res.end(s.json);
    }
    if (r === "POST /kurs/spor") {
      try {
        return json(res, 200, { valgtSpor: lagreKursvalg(kropp.spor) });
      } catch {
        return json(res, 400, { feil: "Ukjent retning." });
      }
    }
    if (m === "GET" && del[1] === "kurs" && del.length === 3) {
      const k = lesKursmodul(del[2]);
      return k ? json(res, 200, k) : json(res, 404, { feil: "Fant ikke kursmodulen." });
    }
    if (m === "POST" && del[1] === "kurs" && del[3] === "fullfort" && del.length === 4) {
      if (!lesKursmodul(del[2])) return json(res, 404, { feil: "Fant ikke kursmodulen." });
      return json(res, 200, { fremdrift: merkKursFullfort(del[2], kropp.poeng, kropp.av) });
    }

    /* ----- Mapper (velger for arbeidsmappe) ----- */
    if (r === "GET /mapper") {
      // sist=1: start i mappen brukeren sist valgte, når den finnes. skjulte=1: vis også skjulte mapper og systemmapper.
      // Kan ikke sist brukte mappe leses, brukes mappen som ble bedt om.
      const sist = u.searchParams.get("sist") === "1" ? sistBrukteMappe() : undefined;
      const onsket = path.resolve(u.searchParams.get("sti") || lesKonfig().arbeidsmappe || os.homedir());
      for (const sti of sist ? [path.resolve(sist), onsket] : [onsket]) {
        try {
          const mapper = listMapper(sti, u.searchParams.get("skjulte") === "1");
          return json(res, 200, { sti, forelder: path.dirname(sti) !== sti ? path.dirname(sti) : null, mapper });
        } catch {
          // Prøv neste.
        }
      }
      return json(res, 400, { feil: `Kan ikke åpne mappen ${onsket}.` });
    }
    if (r === "POST /mapper") {
      const sti = path.resolve(String(kropp.forelder ?? ""), String(kropp.navn ?? ""));
      if (!kropp.navn || /[\\/]/.test(String(kropp.navn))) return json(res, 400, { feil: "Ugyldig mappenavn." });
      fs.mkdirSync(sti, { recursive: true });
      return json(res, 200, { sti });
    }
    if (r === "POST /mapper/arbeidsmappe") {
      let sti: string;
      try {
        sti = opprettLeivmappe(kropp.forelder);
      } catch (e) {
        return json(res, 400, { feil: (e as Error).message });
      }
      oppdaterKonfig((k) => { k.arbeidsmappe = sti; });
      return json(res, 201, { sti });
    }
    if (r === "POST /mapper/sist") {
      return huskMappe(kropp.sti) ? json(res, 200, { ok: true }) : json(res, 400, { feil: "Mappen finnes ikke." });
    }

    /* ----- Økter ----- */
    if (r === "GET /okter") {
      const venter = [...new Set([...ventende.values()].map((v) => v.oktId))];
      return json(res, 200, { okter: listOkter(), aktive: [...aktive.keys()], venter });
    }

    /* ----- Planlagte oppgaver ----- */
    if (r === "GET /planlagte") {
      const status = planlegger.status();
      return json(res, 200, { oppgaver: listOppgaver().map((o) => medStatus(o, status)), planlegger: utenOppgaver(status) });
    }
    if (r === "POST /planlagte") {
      if (abonnementSperret(kropp.modellId)) return json(res, 403, { feil: ABONNEMENT_AV, kode: ABONNEMENT_AV_KODE });
      try {
        const o = opprettOppgave(rensOppgave(kropp, true) as unknown as Parameters<typeof opprettOppgave>[0]);
        planlegger.synkroniser();
        sendHendelse({ type: "planlagte_endret" });
        return json(res, 200, medStatus(o, planlegger.status()));
      } catch (e) {
        return valideringssvar(res, e);
      }
    }
    if (r === "POST /tidsplan/forhandsvis") {
      const t = (kropp.tidsplan ?? kropp) as Tidsplan;
      const antall = Math.min(Math.max(Number(kropp.antall) || 5, 1), 20);
      const f = forhandsvisTidsplan(t, antall);
      return json(res, 200, { ...f, neste: f.neste.map((n) => ({ iso: n.tidspunkt, tidspunkt: n.tidspunkt, tekst: n.tekst })) });
    }
    if (r === "GET /kjoringer") {
      return json(res, 200, { kjoringer: listKjoringer(undefined, Math.min(Number(u.searchParams.get("maks")) || 50, 500)) });
    }
    if (m === "POST" && del[1] === "kjoringer" && del[2] && del[3] === "avbryt") {
      const kj = hentKjoring(del[2]);
      if (!kj) return json(res, 404, { feil: "Fant ikke kjøringen." });
      if (planlegger.avbryt(kj.id)) return json(res, 200, { ok: true });
      if (kj.status !== "kjorer") return json(res, 409, { feil: "Kjøringen er allerede ferdig." });
      // Går kjøringen i en annen Leiv-prosess (for eksempel tjenesten i bakgrunnen), stopper den prosessen den.
      if (videresendAvbrudd(kj)) return json(res, 200, { ok: true, videresendt: true });
      return json(res, 409, { feil: "Kjøringen går ikke lenger. Leiv-prosessen som kjørte den, er avsluttet." });
    }
    if (del[1] === "planlagte" && del[2]) {
      const o = hentOppgave(del[2]);
      if (!o) return json(res, 404, { feil: "Fant ikke den planlagte oppgaven." });
      if (m === "GET" && !del[3]) return json(res, 200, medStatus(o, planlegger.status()));
      if (m === "GET" && del[3] === "kjoringer") {
        return json(res, 200, { kjoringer: listKjoringer(o.id, Math.min(Number(u.searchParams.get("maks")) || 50, 500)) });
      }
      if (m === "POST" && del[3] === "kjor") {
        const st = planlegger.status();
        if (!st.aktiv && st.eierPid !== null && st.eierPid !== process.pid) {
          return json(res, 409, {
            feil:
              `De planlagte oppgavene kjøres av en annen Leiv-prosess på maskinen (prosess ${st.eierPid}), for eksempel tjenesten i bakgrunnen. ` +
              "Lukk denne arbeidsflaten og åpne Leiv på nytt med kommandoen «leiv», så kommer du til den. Trykk «Kjør nå» der.",
          });
        }
        try {
          return json(res, 200, { kjoring: planlegger.kjorNaa(o.id) });
        } catch (e) {
          return valideringssvar(res, e);
        }
      }
      if (m === "PATCH" && !del[3]) {
        // En lagret oppgave kan beholde modellen sin, men ingen oppgave kan byttes til Claude Code eller Codex.
        if (kropp.modellId !== o.modellId && abonnementSperret(kropp.modellId)) return json(res, 403, { feil: ABONNEMENT_AV, kode: ABONNEMENT_AV_KODE });
        try {
          const ny = oppdaterOppgave(o.id, rensOppgave(kropp, false) as unknown as Oppgaveendring);
          planlegger.synkroniser();
          sendHendelse({ type: "planlagte_endret" });
          return json(res, 200, medStatus(ny, planlegger.status()));
        } catch (e) {
          return valideringssvar(res, e);
        }
      }
      if (m === "DELETE" && !del[3]) {
        // Stopp kjøringer i gang og i kø først. Ellers fortsetter agenten med oppgavens tillatelser uten at noen ser det.
        for (const kj of listKjoringer(o.id, MAKS_KJORINGER)) {
          if (kj.status === "kjorer" && !planlegger.avbryt(kj.id)) videresendAvbrudd(kj);
        }
        slettOppgave(o.id);
        planlegger.synkroniser();
        sendHendelse({ type: "planlagte_endret" });
        return json(res, 200, { ok: true });
      }
    }
    if (r === "GET /hendelser") {
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive" });
      const send = (data: unknown) => {
        if (!res.writableEnded) res.write(`data: ${JSON.stringify(data)}\n\n`);
      };
      send({ type: "tilkoblet", planlegger: utenOppgaver(planlegger.status()) });
      const hjerteslag = setInterval(() => {
        if (!res.writableEnded) res.write(": hjerteslag\n\n");
      }, 25_000);
      hjerteslag.unref();
      hendelseslyttere.add(send);
      res.on("close", () => {
        clearInterval(hjerteslag);
        hendelseslyttere.delete(send);
      });
      return;
    }

    /* ----- Automatisk oppstart ----- */
    if (r === "GET /autostart") return json(res, 200, await autostartStatus());
    if (r === "POST /autostart") {
      if (typeof kropp.pa !== "boolean") return json(res, 400, { feil: "Send «pa»: true eller false." });
      const resultat = kropp.pa ? await slaPaAutostart() : await slaAvAutostart();
      return json(res, resultat.ok ? 200 : 400, { ...resultat, ...(resultat.ok ? {} : { feil: resultat.melding }), status: await autostartStatus() });
    }

    /* ----- Koblinger ----- */
    if (r === "GET /koblinger") {
      return json(res, 200, { koblinger: koblingerForVisning(), katalog: katalogForVisning(), kategorier: KATEGORIER });
    }
    if (r === "GET /koblinger/katalog") return json(res, 200, { katalog: katalogForVisning(), kategorier: KATEGORIER });
    if (r === "POST /koblinger") {
      try {
        const k = opprettKobling(kropp);
        return json(res, 200, koblingerForVisning().find((x) => x.id === k.id) ?? k);
      } catch (e) {
        return koblingsfeilsvar(res, e);
      }
    }
    if (del[1] === "koblinger" && del[2]) {
      const id = del[2];
      if (!hentKobling(id)) return json(res, 404, { feil: "Fant ikke koblingen." });
      const visning = () => koblingerForVisning().find((x) => x.id === id);
      try {
        if (m === "GET" && !del[3]) return json(res, 200, visning());
        if (m === "PATCH" && !del[3]) {
          await oppdaterKobling(id, kropp);
          return json(res, 200, visning());
        }
        if (m === "DELETE" && !del[3]) {
          await slettKobling(id);
          return json(res, 200, { ok: true });
        }
        if (m === "POST" && del[3] === "test") return json(res, 200, await testKobling(id));
        if (m === "GET" && del[3] === "verktoy") {
          const liste = await verktoyForKobling(id);
          return json(res, 200, {
            verktoy: liste.map((v) => ({
              navn: v.definisjon.navn,
              originaltNavn: v.originaltNavn,
              beskrivelse: v.definisjon.beskrivelse,
              skrivebeskyttet: v.skrivebeskyttet,
              kreverAlltidMenneske: Boolean(v.kreverAlltidMenneske),
            })),
          });
        }
        if (m === "POST" && del[3] === "logg-inn") return loggInn(id, kropp.kontroll === true, res);
      } catch (e) {
        return koblingsfeilsvar(res, e);
      }
    }
    /* ----- Prosjekter ----- */
    if (r === "GET /prosjekter") return json(res, 200, { prosjekter: listProsjekter() });
    if (r === "POST /prosjekter") {
      try {
        return json(res, 200, opprettProsjekt({ navn: String(kropp.navn ?? ""), mappe: String(kropp.mappe ?? ""), instruks: typeof kropp.instruks === "string" ? kropp.instruks : undefined }));
      } catch (e) {
        return json(res, 400, { feil: (e as Error).message });
      }
    }
    if (del[1] === "prosjekter" && del[2]) {
      if (!hentProsjekt(del[2])) return json(res, 404, { feil: "Fant ikke prosjektet." });
      if (m === "GET") return json(res, 200, hentProsjekt(del[2]));
      if (m === "PATCH") {
        try {
          return json(res, 200, oppdaterProsjekt(del[2], kropp));
        } catch (e) {
          return json(res, 400, { feil: (e as Error).message });
        }
      }
      if (m === "DELETE") {
        slettProsjekt(del[2]);
        return json(res, 200, { ok: true });
      }
    }

    if (r === "POST /okter") {
      const k = lesKonfig();
      const prosjekt = typeof kropp.prosjektId === "string" ? hentProsjekt(kropp.prosjektId) : undefined;
      // Case (kurscase): kontrollert case, casemappen, «Spør først» og «Case · …».
      let casevalg: ReturnType<typeof forberedCaseokt> | undefined;
      if (kropp.kurscase !== undefined) {
        try {
          casevalg = forberedCaseokt(kropp.kurscase, kropp.arbeidsmappe);
        } catch (e) {
          if (e instanceof Laermappefeil) return json(res, e.status, { feil: e.message, kode: e.kode });
          throw e;
        }
      }
      // Behold en lokal eller fjernet standard også når den ikke kan brukes akkurat nå.
      const modellId = typeof kropp.modellId === "string" && kropp.modellId
        ? kropp.modellId
        : (await virkendeStandard(k)) ?? k.standardModell ?? finnModell(k)?.id;
      // Styrke og Ultracode fra skrivefeltet. Uten valg følger samtalen standarden.
      const styrkevalg = await sjekkStyrkevalg(kropp, modellId, k);
      if (styrkevalg.feil) return json(res, 400, { feil: styrkevalg.feil });
      const okt = nyOkt({
        arbeidsmappe: typeof kropp.arbeidsmappe === "string" && fs.existsSync(kropp.arbeidsmappe) ? kropp.arbeidsmappe : prosjekt?.mappe ?? k.arbeidsmappe,
        prosjektId: prosjekt?.id,
        tilgang: (kropp.tilgang as Tilgang) ?? k.tilgang,
        avslatteVerktoy: gyldigeGrupper(kropp.avslatteVerktoy),
        modellId,
        ...(styrkevalg.styrke ? { styrke: styrkevalg.styrke } : {}),
        ...(styrkevalg.ultra ? { ultra: true } : {}),
        ...(casevalg ?? {}),
      });
      return json(res, 200, okt);
    }
    if (del[1] === "okter" && del[2]) {
      // Mens agenten jobber, er økten i minnet den gjeldende: turen lagrer den og ville overskrevet en kopi fra disken.
      let okt = aktive.get(del[2])?.okt ?? hentOkt(del[2]);
      if (!okt) return json(res, 404, { feil: "Fant ikke samtalen." });
      if (m === "GET" && !del[3]) return json(res, 200, { ...okt, aktiv: aktive.has(okt.id) });
      if (m === "PATCH") {
        // Styrke og Ultracode gjelder fra neste tur (Claude Code og Codex starter en ny prosess per tur). En annen modell
        // slår av Ultracode og Ultra først. `ultra` i samme kropp vurderes mot den nye modellen.
        const oktId = okt.id;
        const grunnlagVedStart = grunnlagForModellbytte(okt);
        const modellId = typeof kropp.modellId === "string" ? kropp.modellId : okt.modellId;
        const bytterAktivLokalModell = () => {
          const lokal = aktive.get(oktId)?.lokalModellId;
          return lokal && typeof kropp.modellId === "string" && modellId !== lokal;
        };
        if (bytterAktivLokalModell()) return json(res, 409, { feil: VENT_MED_MODELLBYTTE });
        const nyModell = modellId !== okt.modellId;
        if (kropp.samtykkegrunnlag !== undefined && kropp.samtykkegrunnlag !== grunnlagVedStart) {
          return json(res, 409, { feil: VELG_MODELL_PA_NYTT });
        }
        const konfigFor = lesKonfig();
        if (nyModell && (!modellId || !finnModell(konfigFor, modellId))) return json(res, 400, { feil: MODELL_FINNES_IKKE });
        if (nyModell && abonnementSperret(modellId)) return json(res, 403, { feil: ABONNEMENT_AV, kode: ABONNEMENT_AV_KODE });
        const styrkevalg = await sjekkStyrkevalg(kropp, modellId, konfigFor);
        if (bytterAktivLokalModell()) return json(res, 409, { feil: VENT_MED_MODELLBYTTE });
        okt = aktive.get(oktId)?.okt ?? hentOkt(oktId);
        if (!okt) return json(res, 404, { feil: "Fant ikke samtalen." });
        if ((nyModell || kropp.samtykkegrunnlag !== undefined) && grunnlagVedStart !== grunnlagForModellbytte(okt)) {
          return json(res, 409, { feil: VELG_MODELL_PA_NYTT });
        }
        if (styrkevalg.feil) return json(res, 400, { feil: styrkevalg.feil });
        const mappeEndres = typeof kropp.arbeidsmappe === "string" && kropp.arbeidsmappe !== okt.arbeidsmappe && fs.existsSync(kropp.arbeidsmappe);
        const tilgangEndres = (kropp.tilgang === "full" || kropp.tilgang === "spor-forst") && kropp.tilgang !== okt.tilgang;
        const verktoyEndres = Array.isArray(kropp.avslatteVerktoy) && JSON.stringify(gyldigeGrupper(kropp.avslatteVerktoy)) !== JSON.stringify(okt.avslatteVerktoy ?? []);
        if (nyModell || mappeEndres || tilgangEndres || verktoyEndres) aktive.get(okt.id)?.tillegg?.lukk();
        if (nyModell) delete okt.ultra;
        if (kropp.styrke === null) delete okt.styrke;
        else if (styrkevalg.styrke) okt.styrke = styrkevalg.styrke;
        if (styrkevalg.ultra === true) okt.ultra = true;
        else if (styrkevalg.ultra === false) delete okt.ultra;
        if (kropp.tilgang === "spor-forst" || kropp.tilgang === "full") okt.tilgang = kropp.tilgang;
        // Modellbytte: fra en lokal modell til en skymodell sendes samtalen så langt bare når brukeren har sagt ja («Bytt» i
        // «Bytte til sky?», `samtalen: "send"`). Ellers, også uten valget, blir den på maskinen (`okt.lokalTil`).
        const konfigNa = lesKonfig();
        const tilModell = nyModell ? konfigNa.modeller.find((x) => x.id === kropp.modellId) : undefined;
        if (tilModell) {
          // En modell som ikke finnes i oppsettet lenger, gir undefined: samtalen regnes da som lokal (se `personvernVedBytte`).
          const fraModell = okt.modellId ? finnModell(konfigNa, okt.modellId) : undefined;
          personvernVedBytte(okt, fraModell, tilModell, kropp.samtalen);
        }
        if (typeof kropp.modellId === "string") okt.modellId = kropp.modellId;
        if (typeof kropp.tittel === "string" && kropp.tittel.trim()) okt.tittel = kropp.tittel.trim().slice(0, 120);
        if (Array.isArray(kropp.avslatteVerktoy)) okt.avslatteVerktoy = gyldigeGrupper(kropp.avslatteVerktoy);
        if (kropp.prosjektId === null) delete okt.prosjektId;
        else if (typeof kropp.prosjektId === "string" && hentProsjekt(kropp.prosjektId)) okt.prosjektId = kropp.prosjektId;
        // Trekk tilbake «Tillat alltid i denne samtalen» (kan bare fjerne, ikke legge til).
        if (Array.isArray(kropp.alltidTillatt)) okt.alltidTillatt = okt.alltidTillatt.filter((n) => kropp.alltidTillatt.includes(n));
        if (typeof kropp.arbeidsmappe === "string" && fs.existsSync(kropp.arbeidsmappe)) {
          // Den gamle mappen huskes, så filer eldre svar viser til, fortsatt kan vises.
          byttArbeidsmappe(okt, kropp.arbeidsmappe);
          okt.eksterne = {};
          delete okt.eksterneInstruks;
          delete okt.eksterneSett;
        }
        lagreOkt(okt);
        // Hva den nye modellen får med av samtalen så langt: linjen under «Byttet til …» i grensesnittet. Tom samtale: ingen.
        const bytte = tilModell
          ? await byttesvar({ okt, til: tilModell, konfig: konfigNa, utenVerktoyIKatalogen: utenVerktoyIKatalogen(tilModell) }).catch(() => undefined)
          : undefined;
        return json(res, 200, bytte ? { ...okt, bytte: { ...bytte, navn: tilModell!.navn } } : okt);
      }
      if (m === "DELETE") {
        const tur = aktive.get(okt.id);
        if (tur) tur.slettet = true;
        avbrytTur(okt.id);
        slettOkt(okt.id);
        ryddEksterneOkter(okt);
        glemOktIKjoringer(okt.id);
        return json(res, 200, { ok: true });
      }
      if (m === "POST" && del[3] === "avbryt") {
        avbrytTur(okt.id);
        return json(res, 200, { ok: true });
      }
      if (m === "POST" && del[3] === "tillegg" && del.length === 4) {
        const tillegg = aktive.get(okt.id)?.tillegg;
        if (!tillegg) return json(res, 409, { feil: "Samtalen har ingen pågående oppgave som kan ta imot beskjeden." });
        try {
          const melding = await tillegg.motta(kropp);
          return json(res, 200, { melding });
        } catch (e) {
          if (e instanceof Tilleggsfeil) return json(res, e.status, { feil: e.message });
          return json(res, 409, { feil: "ChatGPT bekreftet ikke beskjeden. Sjekk samtalen før du prøver igjen." });
        }
      }
      if (m === "GET" && del[3] === "hendelser") {
        // Følg med på en tur som allerede går (f.eks. en planlagt kjøring).
        const tur = aktive.get(okt.id);
        const sse = startSse(res);
        if (!tur) {
          sse({ type: "ferdig" });
          return res.end();
        }
        sse({ type: "status", tekst: tur.planlagt ? "Den planlagte oppgaven kjører nå." : "Agenten jobber." });
        if (tur.tillegg?.turId) sse({ type: "tillegg_klart", turId: tur.tillegg.turId });
        const lytter = (h: Hendelse) => {
          sse(h);
          if (h.type === "ferdig" || h.type === "feil") res.end();
        };
        tur.lyttere.add(lytter);
        res.on("close", () => tur.lyttere.delete(lytter));
        return;
      }
      if (m === "POST" && del[3] === "melding") {
        if (aktive.has(okt.id)) return json(res, 409, { feil: "Agenten jobber allerede i denne samtalen." });
        const tekst = String(kropp.tekst ?? "").trim();
        if (!tekst) return json(res, 400, { feil: "Meldingen er tom." });
        const sse = startSse(res);
        const kontroller = new AbortController();
        const modellId = typeof kropp.modellId === "string" ? kropp.modellId : undefined;
        const tur: AktivTur = { emit: () => {}, kontroller, okt, lokalModellId: lokalModellITur(modellId || okt.modellId), arbeidsmappe: okt.arbeidsmappe, lyttere: new Set(), minnetilstand: nyMinnetilstand() };
        tur.emit = lagEmit(() => tur, (h) => sse(h));
        const emit = tur.emit;
        tur.tillegg = new Turtillegg(okt, tur.minnetilstand, emit);
        kontroller.signal.addEventListener("abort", () => tur.tillegg?.lukk(), { once: true });
        aktive.set(okt.id, tur);
        res.on("close", () => {
          if (!res.writableFinished) kontroller.abort();
        });
        try {
          await kjorTur({
            okt,
            tekst,
            modellId,
            vedlegg: strengListe(kropp.vedlegg),
            ferdighet: typeof kropp.ferdighet === "string" && kropp.ferdighet ? kropp.ferdighet : undefined,
            // «Prøv igjen»: brukermeldingen fra den mislykkede turen brukes på nytt, i stedet for å stå to ganger.
            provIgjen: kropp.provIgjen === true,
            opprinneligTid: typeof kropp.opprinneligTid === "string" ? kropp.opprinneligTid : undefined,
            innlimt: kropp.innlimt !== false,
            emit, signal: kontroller.signal, godkjenninger: godkjenninger(okt.id), mcpMiljo: mcpMiljoFor(okt.id), minnetilstand: tur.minnetilstand, tillegg: tur.tillegg });
          // Case (kurscase): «Prøvd» og «forbedret» etter en fullført tur. En feil her skal ikke gjøre turen til en feil.
          if (!kontroller.signal.aborted && okt.kurscase) {
            try {
              merkCaseProvd(okt);
            } catch (e) {
              console.warn(`Advarsel: kunne ikke lagre fremdriften i casen «${okt.kurscase.id}»: ${feilForLogg(e)}`);
            }
          }
          if (kontroller.signal.aborted) emit({ type: "status", tekst: "Stoppet." });
          emit({ type: "ferdig" });
        } catch (e) {
          emit(feilhendelse(e, kontroller.signal.aborted));
        } finally {
          tur.tillegg.lukk();
          avsluttAktivTur(tur);
          res.end();
        }
        return;
      }
    }

    /* ----- Godkjenninger ----- */
    if (m === "POST" && del[1] === "godkjenning" && del[2]) {
      const v = ventende.get(del[2]);
      if (!v) return json(res, 404, { feil: "Forespørselen er ikke lenger aktiv." });
      ventende.delete(del[2]);
      // «alltid» uten nøkkel (sending, opplasting, det lokale nettverket) gjelder bare denne gangen. En kommando som kan kjøre
      // programmer (`KJORNOKKEL`), lagres bare når grensesnittet sier at brukeren har bekreftet advarselen
      // (`bekreftetRisiko: true`). Ellers kjøres kommandoen bare denne gangen, som med «Tillat».
      const lagres = Boolean(v.navn) && (!v.navn.startsWith(KJORNOKKEL) || kropp.bekreftetRisiko === true);
      v.resolve(kropp.svar === "alltid" ? (lagres ? "alltid" : true) : kropp.svar === "ja");
      return json(res, 200, { ok: true });
    }
    // Fra Leivs MCP-server: Claude Code ber om tillatelse, eller et koblingsverktøy skal godkjennes før det kjøres.
    // Reglene står i src/agent/interngodkjenning.ts («leiv kjor» bruker de samme).
    // Fra Leivs MCP-server: `husk` og `glem` for Claude Code og Codex. Bare med MCP-nøkkelen for samtalen, og bare mens en tur
    // går i den. Reglene er de samme som i Leivs egen løkke (src/minne.ts).
    if (r === "POST /intern/minne") {
      if (mcpOkt === undefined) return json(res, 403, { feil: "Bare for Leivs MCP-server." });
      const tur = aktive.get(mcpOkt);
      const { status, svar } = internMinne(kropp, tur && { okt: tur.okt, planlagt: tur.planlagt, minnetilstand: tur.minnetilstand });
      return json(res, status, svar);
    }
    // Fra Leivs MCP-server: `kjor_kommando` for Claude Code og Codex starter eller er ferdig. Mens den kjører, sender ikke
    // Leiv «Åpne» videre til appen (`kommandoKjorer` i src/agent/kommandogrupper.ts). Bare mens en tur går i samtalen.
    if (r === "POST /intern/kommando") {
      if (mcpOkt === undefined) return json(res, 403, { feil: "Bare for Leivs MCP-server." });
      const id = typeof kropp.id === "string" && /^[\w-]{1,100}$/.test(kropp.id) ? kropp.id : undefined;
      if (!id || (kropp.handling !== "start" && kropp.handling !== "slutt")) return json(res, 400, { feil: "Ugyldig melding om kommandoen." });
      if (kropp.handling === "slutt") {
        avsluttEksternKommando(mcpOkt, id);
        return json(res, 200, { ok: true });
      }
      if (!aktive.has(mcpOkt)) return json(res, 409, { feil: "Samtalen i Leiv er ikke aktiv lenger." });
      const sekunder = typeof kropp.sekunder === "number" && Number.isFinite(kropp.sekunder) ? kropp.sekunder : 600;
      if (!registrerEksternKommando(mcpOkt, id, sekunder)) return json(res, 429, { feil: "For mange kommandoer kjører samtidig." });
      return json(res, 200, { ok: true });
    }
    if (r === "POST /intern/godkjenning" || r === "POST /intern/sladd" || r === "POST /intern/koblingskall") {
      if (r !== "POST /intern/godkjenning" && mcpOkt === undefined) return json(res, 403, { feil: "Bare for Leivs MCP-server." });
      const tur = aktive.get(String(kropp.okt ?? ""));
      const godkjenningstur: Godkjenningstur | undefined = tur && {
        okt: tur.okt,
        arbeidsmappe: tur.arbeidsmappe,
        planlagt: tur.planlagt,
        signal: tur.kontroller.signal,
        emit: tur.emit,
        vent: (id, alltidNokkel) =>
          new Promise<Godkjenningssvar>((resolve) => {
            const signal = tur.kontroller.signal;
            if (signal.aborted) return resolve(false);
            ventende.set(id, { resolve, oktId: tur.okt.id, navn: alltidNokkel });
            signal.addEventListener("abort", () => {
              ventende.delete(id);
              resolve(false);
            });
          }),
      };
      if (r === "POST /intern/godkjenning") return json(res, 200, await vurderInternGodkjenning(kropp, godkjenningstur));
      const fortsattAktiv = () => tur !== undefined && aktive.get(tur.okt.id) === tur;
      return json(res, 200, await interntMcpSvar(r === "POST /intern/sladd" ? "sladd" : "koblingskall", kropp, godkjenningstur, fortsattAktiv));
    }

    return json(res, 404, { feil: `Ukjent adresse: ${r}` });
  }

  /**
   * Ber en annen Leiv-prosess stoppe en kjøring den har i gang eller i kø (forespørselen legges i en fil som prosessen
   * ser etter hvert 2. sekund). Gir false hvis kjøringen ikke går i en annen prosess som lever.
   */
  function videresendAvbrudd(kj: Kjoring): boolean {
    if (kj.status !== "kjorer" || !kj.pid || kj.pid === process.pid || !prosessLever(kj.pid)) return false;
    const liste = lesJson<Avbruddsforesporsel[]>(AVBRUDDSFIL, []);
    const forrige = Array.isArray(liste) ? liste.filter((f) => f?.kjoringId !== kj.id) : [];
    skrivJson(AVBRUDDSFIL, [...forrige, { kjoringId: kj.id, tid: new Date().toISOString() }], true);
    return true;
  }

  function ryddEksterneOkter(okt: Okt): void {
    const ider = new Set([...(okt.eksterneAlle ?? []), ...Object.values(okt.eksterne ?? {})]);
    if (!ider.size) return;
    slettEksterneOkter(ider);
    // Agenten kan skrive de siste linjene etter at den ble stoppet.
    setTimeout(() => slettEksterneOkter(ider), 5000).unref();
  }

  function avsluttAktivTur(tur: AktivTur): void {
    aktive.delete(tur.okt.id);
    avsluttEksterneKommandoer(tur.okt.id);
    // En ekstern agent kan ha meldt en ny økt-ID etter at brukeren slettet samtalen.
    if (tur.slettet) ryddEksterneOkter(tur.okt);
  }

  /** Avbryter en tur. Er den en planlagt kjøring, avbrytes den i planleggeren (så kjøringen merkes som avbrutt). */
  function avbrytTur(oktId: string): void {
    const tur = aktive.get(oktId);
    if (!tur) return;
    if (tur.kjoringId && planlegger.avbryt(tur.kjoringId)) return;
    tur.kontroller.abort();
  }

  /** Kjører innloggingskommandoen fra katalogen (f.eks. device code for Microsoft 365) og strømmer linjene. */
  function loggInn(id: string, kontroll: boolean, res: http.ServerResponse): void {
    const inn = innloggingFor(id, { kontroll });
    if (!inn) return json(res, 400, { feil: "Denne koblingen har ingen egen innlogging. Følg stegene i oppsettet." });
    const sse = startSse(res);
    sse({ type: "start", forklaring: inn.forklaring, kommando: [inn.kommando, ...inn.argumenter].join(" ") });
    const vask = (t: string) => vaskHemmeligheter(t, inn.hemmelige);
    let p: ReturnType<typeof startProgram>;
    try {
      p = startProgram(inn.kommando, inn.argumenter, {
        cwd: DATAMAPPE,
        env: byggStdioMiljo(inn.miljo),
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (e) {
      sse({ type: "feil", melding: `Kunne ikke starte innloggingen: ${vask(e instanceof Error ? e.message : String(e))}` });
      res.end();
      return;
    }
    let ferdig = false;
    const tidsgrense = setTimeout(() => p.kill("SIGTERM"), 15 * 60_000);
    const linje = (raa: string) => {
      const tekst = vask(raa);
      const lenke = /https?:\/\/[^\s"'<>)]+/.exec(tekst)?.[0];
      const kode = /\bcode\s+([A-Z0-9][A-Z0-9-]{5,})\b/.exec(tekst)?.[1] ?? /\bkode\s+([A-Z0-9][A-Z0-9-]{5,})\b/i.exec(tekst)?.[1];
      sse({ type: "linje", tekst, ...(lenke ? { lenke } : {}), ...(kode ? { kode } : {}) });
    };
    for (const strom of [p.stdout, p.stderr]) {
      let buffer = "";
      strom?.on("data", (d: Buffer) => {
        buffer += d.toString("utf8");
        let i: number;
        while ((i = buffer.search(/\r?\n/)) >= 0) {
          const l = buffer.slice(0, i).trim();
          buffer = buffer.slice(buffer[i] === "\r" ? i + 2 : i + 1);
          if (l) linje(l);
        }
      });
      strom?.on("end", () => {
        if (buffer.trim()) linje(buffer.trim());
        buffer = "";
      });
    }
    p.on("error", (e: NodeJS.ErrnoException) => {
      ferdig = true;
      clearTimeout(tidsgrense);
      sse({
        type: "feil",
        melding: e.code === "ENOENT" ? `Fant ikke programmet «${inn.kommando}». Installer det først (se stegene i oppsettet).` : vask(e.message),
      });
      res.end();
    });
    p.on("close", async (kode) => {
      if (ferdig) return;
      ferdig = true;
      clearTimeout(tidsgrense);
      if (kode === 0) {
        await lukkKobling(id).catch(() => {});
        sse({ type: "ferdig", melding: kontroll ? "Innloggingen er i orden." : "Innloggingen er ferdig. Test koblingen for å se at den virker." });
      } else {
        sse({ type: "feil", melding: `Innloggingen ble ikke fullført (avslutningskode ${kode ?? "ukjent"}).` });
      }
      res.end();
    });
    res.on("close", () => {
      if (!ferdig) p.kill("SIGTERM");
    });
  }

  await new Promise<void>((resolve, reject) => {
    server.once("error", (e: NodeJS.ErrnoException) =>
      reject(e.code === "EADDRINUSE" ? Object.assign(new Error(`Port ${port} er opptatt. Kjører Leiv allerede? Prøv «leiv start --port ${port + 1}».`), { code: "EADDRINUSE" }) : e),
    );
    server.listen(port, "127.0.0.1", () => resolve());
  });
  // «localhost» kan også bety ::1. Leiv holder samme port der (src/lokal-lytting.ts). Bruker et annet program den, er
  // porten ikke ledig, og oppstarten prøver neste port eller stopper.
  let ipv6: http.Server | null;
  try {
    ipv6 = await holdIpv6(server, port);
  } catch (e) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    throw e;
  }
  sluttALytte = lyttPaEndringer(() => sendHendelse({ type: "koblinger_endret" }));
  // Lovsøket: søkeindeksen bygges i bakgrunnen litt etter oppstart, ikke ved første søk.
  forvarmLovsok();
  // NB Borealis etter en omstart av maskinen: Leiv starter en installert Ollama selv (se `startOllamaVedOppstart`).
  if (valg.startOllama) void startOllamaVedOppstart(lesKonfig().borealis).catch(() => {});
  // Leivs nettleser på som standard: legges til én gang, og pakken lastes ned i bakgrunnen. Feil stopper ikke oppstarten.
  if (valg.leivsNettleser) sikreNettleser();
  // Python for Leiv: rydd gamle versjoner, og installer i bakgrunnen hvis brukeren har sagt ja og versjonen i låsen
  // mangler. Det gjelder også en ny versjon fra en ny Leiv: den erstatter den gamle når den er ferdig.
  // Midlertidige mapper fra kommandoer som ble liggende da Leiv sist avsluttet (bare på Mac, der kommandoene kjører).
  if (process.platform === "darwin") void ryddGamleKommandoTmp().catch(() => {});
  if (valg.leivsPython) {
    try {
      ryddPython();
      if (skalInstallereVedOppstart(lesKonfig().leivsPython)) startPythonIBakgrunnen();
    } catch (e) {
      console.error(`Python for Leiv: ${feilForLogg(e)}`);
    }
  }
  // Visningstjeneren: egen lytter på en tilfeldig port. Kan den ikke starte, kjører Leiv uten (figurer som stillbilde).
  vis = await startVisningstjener({
    signer: filvisning.signer,
    hentOkt: (id) => aktive.get(id)?.okt ?? hentOkt(id),
    gyldigeNokkelhasher: () => new Set([...oktnokler].map((n) => crypto.createHash("sha256").update(n).digest("hex").slice(0, 16))),
    utvikling: Boolean(valg.utvikling),
    leivport: port,
  }).catch(() => null);
  // Nøkkelen skrives først nå: var porten opptatt, skal ikke nøkkelen til den som allerede kjører der, overskrives.
  try {
    skrivTilgangsnokkel(port, token);
  } catch (e) {
    console.error(`Kunne ikke skrive nøkkelen til arbeidsflaten: ${feilForLogg(e)}`);
  }

  /** Ser etter forespørsler fra andre Leiv-prosesser om å stoppe kjøringer som går her. */
  let sistAvbruddsfil = 0;
  const avbruddssjekk = setInterval(() => {
    try {
      const endret = fs.statSync(AVBRUDDSFIL).mtimeMs;
      if (endret === sistAvbruddsfil && Date.now() - endret > 60_000) return;
      sistAvbruddsfil = endret;
    } catch {
      return;
    }
    const liste = lesJson<Avbruddsforesporsel[]>(AVBRUDDSFIL, []);
    if (!Array.isArray(liste)) return;
    const igjen = liste.filter((f) => {
      if (typeof f?.kjoringId !== "string" || !(Date.now() - Date.parse(f.tid) < 10 * 60_000)) return false;
      if (planlegger.avbryt(f.kjoringId)) return false;
      return hentKjoring(f.kjoringId)?.status === "kjorer";
    });
    if (igjen.length === liste.length) return;
    if (igjen.length) skrivJson(AVBRUDDSFIL, igjen, true);
    else fs.rmSync(AVBRUDDSFIL, { force: true });
  }, 2_000);
  avbruddssjekk.unref();

  if (valg.planlegger !== false) {
    try {
      planlegger.start();
    } catch (e) {
      console.error(`Planleggeren kunne ikke starte: ${feilForLogg(e)}`);
    }
  }

  let stoppet: Promise<void> | null = null;
  const stopp = () =>
    (stoppet ??= (async () => {
      sluttALytte();
      // En låst nøkkelring eller stanset filtilgang skal ikke hindre resten av avslutningen.
      try { fjernTilgangsnokkel(port, token); } catch { console.error("Leiv fikk ikke ryddet den krypterte tilgangsnøkkelen ved avslutning."); }
      clearInterval(avbruddssjekk);
      if (valg.leivsNettleser) stoppForhandslasting();
      avbrytPython();
      planlegger.stopp();
      for (const tur of aktive.values()) tur.kontroller.abort();
      for (const f of hendelseslyttere) hendelseslyttere.delete(f);
      await Promise.all([agenter.stopp().catch(() => {}), modellkatalog.stopp().catch(() => {}), filvisning.stopp().catch(() => {}), vis?.stopp().catch(() => {})]);
      await lukkKoblinger().catch(() => {});
      await stoppTale().catch(() => {});
      await new Promise<void>((resolve) => {
        ipv6?.close();
        ipv6?.closeAllConnections?.();
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    })());
  return { url, token, port, visport: vis?.port ?? null, stopp, engangsadresse: () => `${url}/?kode=${lagEngangskode()}`, lagOktnokkel };
}

/** Status for Python for Leiv (GET /api/status). */
function pythonstatus() {
  const aktiv = lesAktivPython();
  const installerer = pythonInstallerer();
  return {
    tilgjengelig: pythonTilbys(),
    tilstand: pythontilstand({ leiv: aktiv !== null }),
    installert: aktiv ? { versjon: aktiv.versjon, pakker: aktiv.pakker } : null,
    // Leiv har en nyere lås enn den installerte versjonen: Innstillinger viser Oppdater.
    oppdatering: pythonKanOppdateres(aktiv),
    nedlastingMB: pythonNedlastingMB(),
    diskMB: DISK_MB,
    installerer: installerer ? { steg: installerer.steg, andel: installerer.andel, tekst: installerer.tekst } : null,
    feil: sistePythonfeil()?.melding ?? null,
  };
}

/** Starter installasjonen av Python i bakgrunnen. Feil logges og vises i Innstillinger, og stopper ikke noe annet. */
function startPythonIBakgrunnen(): void {
  try {
    folgPythoninstallasjon((h) => {
      if (h.type === "feil" && h.kode !== "avbrutt") console.error(`Python for Leiv: ${h.melding}`);
    });
  } catch (e) {
    console.error(`Python for Leiv: ${feilForLogg(e)}`);
  }
}

/** Legger til Leivs nettleser hvis den skal det (se `sikreLeivsNettleser`). Kaster aldri. */
function sikreNettleser(): void {
  try {
    leivsNettleser.sikre();
  } catch (e) {
    console.error(`Leivs nettleser: ${feilForLogg(e)}`);
  }
}

/** Om `modellId` er en modell for Claude Code eller Codex i en utgave med `abonnement` av. */
function abonnementSperret(modellId: unknown): boolean {
  if (typeof modellId !== "string" || abonnementTillatt()) return false;
  return erAbonnementstype(lesKonfig().modeller.find((m) => m.id === modellId)?.type);
}

/* ---------- Hjelpere for planlagte oppgaver og koblinger ---------- */

const MANEDER = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];

/** «29. november kl. 07.30» i Leivs tidssone. */
function datoMedKlokke(d: Date): string {
  const deler = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: TIDSSONE, day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  ) as Record<string, string>;
  return `${Number(deler.day)}. ${MANEDER[Number(deler.month) - 1]} kl. ${deler.hour}.${deler.minute}`;
}

function medStatus(o: PlanlagtOppgave, status: Planleggerstatus) {
  const s = status.oppgaver.find((x) => x.id === o.id);
  return {
    ...o,
    beskrivelse: s?.beskrivelse ?? "",
    neste: s?.neste ?? null,
    nesteTekst: s?.nesteTekst ?? null,
    kjorer: s?.kjorer ?? false,
    venter: s?.venter ?? false,
    sisteKjoring: listKjoringer(o.id, 1)[0] ?? null,
  };
}

function utenOppgaver(s: Planleggerstatus) {
  const { oppgaver: _o, ...resten } = s;
  return resten;
}

/** Plukker ut feltene en planlagt oppgave kan ha, og sjekker koblinger og verktøygrupper. */
function rensOppgave(kropp: any, ny: boolean): Record<string, unknown> {
  const ut: Record<string, unknown> = {};
  const felt = ["navn", "oppdrag", "modellId", "arbeidsmappe", "tidsplan", "tillatelser", "nettleserhandlinger", "aktiv", "kjorHvisGlemt", "varsle"] as const;
  for (const f of felt) if (kropp?.[f] !== undefined) ut[f] = kropp[f];
  if (kropp?.avslatteVerktoy !== undefined) ut.avslatteVerktoy = rensAvslatteGrupper(kropp.avslatteVerktoy);
  // Styrken for oppgaven. null fjerner den (modellens standard). Aldri Ultracode eller Ultra.
  if (kropp?.styrke === null) {
    if (!ny) ut.styrke = null;
  } else if (kropp?.styrke !== undefined) {
    if (!erStyrke(kropp.styrke)) throw new Valideringsfeil("Ukjent styrke.");
    ut.styrke = kropp.styrke;
  }
  if (kropp?.koblinger !== undefined) {
    if (kropp.koblinger === null && !ny) ut.koblinger = null;
    else if (!Array.isArray(kropp.koblinger)) throw new Valideringsfeil("Koblinger må være en liste.");
    else {
      for (const id of kropp.koblinger) {
        if (typeof id !== "string" || !hentKobling(id)) throw new Valideringsfeil(`Fant ikke koblingen «${String(id)}».`);
      }
      ut.koblinger = [...new Set(kropp.koblinger as string[])];
    }
  }
  if (typeof ut.modellId === "string" && !lesKonfig().modeller.some((m) => m.id === ut.modellId)) {
    throw new Valideringsfeil(`Fant ikke modellen «${ut.modellId}».`);
  }
  return ut;
}

function valideringssvar(res: http.ServerResponse, e: unknown) {
  if (e instanceof Valideringsfeil) return json(res, 400, { feil: e.message });
  throw e;
}

function koblingsfeilsvar(res: http.ServerResponse, e: unknown) {
  if (e instanceof Koblingsfeil) return json(res, e.status, { feil: e.message, ...(e.felt ? { felt: e.felt } : {}) });
  // Feil fra MCP-klienten og nettleseroppsettet har norske meldinger uten hemmeligheter.
  if (e instanceof Error && (e.name === "McpKoblingFeil" || e.name === "NettleserFeil")) return json(res, 502, { feil: e.message });
  throw e;
}

/* ---------- Hjelpere ---------- */

/**
 * Styrken og Ultracode i kroppen til POST og PATCH /api/okter. `styrke` må være et kjent
 * nivå (det klippes til modellens nivåer når turen starter). `ultra: true` krever at modellen har Ultracode eller Ultra.
 */
async function sjekkStyrkevalg(kropp: Record<string, unknown>, modellId: string | undefined, k: ReturnType<typeof lesKonfig>): Promise<{ feil?: string; styrke?: Styrke; ultra?: boolean }> {
  if (kropp.styrke !== undefined && kropp.styrke !== null && !erStyrke(kropp.styrke)) return { feil: "Ukjent styrke." };
  const styrke = erStyrke(kropp.styrke) ? kropp.styrke : undefined;
  if (typeof kropp.ultra !== "boolean") return { styrke };
  if (kropp.ultra) {
    const id = modellId ?? k.standardModell;
    const modell = id ? k.modeller.find((m) => m.id === id) : undefined;
    const info = modell ? await styrkeinfoFor(modell, k) : undefined;
    if (!info?.ultra) return { feil: "Modellen har ikke Ultracode eller Ultra." };
  }
  return { styrke, ultra: kropp.ultra };
}

/** Statusteksten Leivs agentløkke og godkjenningen bruker når en handling avslås i en planlagt kjøring. */
const AVSLATT_AUTOMATISK = "Avslått automatisk: ";

function prosessLever(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

function lagId(navn: string): string {
  const base = navn
    .toLowerCase()
    .replace(/[æ]/g, "ae")
    .replace(/[ø]/g, "o")
    .replace(/[å]/g, "a")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${base || "modell"}-${crypto.randomBytes(3).toString("hex")}`;
}

/** true når If-None-Match inneholder ETag-en (også svak, W/"…", eller *). */
export function likEtag(hode: string | string[] | undefined, etag: string): boolean {
  if (!hode) return false;
  const verdier = (Array.isArray(hode) ? hode.join(",") : hode).split(",").map((v) => v.trim().replace(/^W\//, ""));
  return verdier.includes("*") || verdier.includes(etag);
}

function json(res: http.ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
}

function startSse(res: http.ServerResponse): (data: unknown) => void {
  res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive" });
  return (data) => {
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(data)}\n\n`);
  };
}

async function lesRaa(req: http.IncomingMessage, maks: number): Promise<Buffer> {
  const deler: Buffer[] = [];
  let storrelse = 0;
  for await (const d of req) {
    storrelse += (d as Buffer).length;
    if (storrelse > maks) throw new Error(`Filen er for stor (maks ${Math.round(maks / 1024 / 1024)} MB).`);
    deler.push(d as Buffer);
  }
  return Buffer.concat(deler);
}

/** Om forespørselen har en kropp (Content-Length over 0, eller sendt i biter). */
function harKropp(req: http.IncomingMessage): boolean {
  return req.headers["transfer-encoding"] !== undefined || Number(req.headers["content-length"] ?? 0) > 0;
}

/** Feil i selve forespørselen (for stor, eller ikke et JSON-objekt). Meldingen er på norsk og vises direkte. */
class Foresporselsfeil extends Error {
  constructor(
    melding: string,
    readonly status: number,
  ) {
    super(melding);
  }
}

/** Leser JSON-kroppen. Tom kropp gir {}. Alt annet enn et JSON-objekt gir 400, slik at rutene alltid får et objekt. */
async function lesKropp(req: http.IncomingMessage): Promise<any> {
  const deler: Buffer[] = [];
  let storrelse = 0;
  for await (const d of req) {
    storrelse += (d as Buffer).length;
    if (storrelse > 20 * 1024 * 1024) throw new Foresporselsfeil("Forespørselen er for stor.", 413);
    deler.push(d as Buffer);
  }
  const tekst = Buffer.concat(deler).toString("utf8");
  if (!tekst.trim()) return {};
  let verdi: unknown;
  try {
    verdi = JSON.parse(tekst);
  } catch {
    throw new Foresporselsfeil("Innholdet i forespørselen er ikke gyldig JSON.", 400);
  }
  if (typeof verdi !== "object" || verdi === null || Array.isArray(verdi)) {
    throw new Foresporselsfeil("Innholdet i forespørselen må være et JSON-objekt.", 400);
  }
  return verdi;
}

function lesCookie(req: http.IncomingMessage, navn: string): string | undefined {
  const c = req.headers.cookie ?? "";
  for (const del of c.split(";")) {
    const [k, ...v] = del.trim().split("=");
    if (k === navn) return v.join("=");
  }
  return undefined;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".webm": "audio/webm",
  ".woff": "font/woff",
  ".json": "application/json",
};

/** Hvordan brukeren åpner arbeidsflaten: «leiv» finner Leiv på portene 4790–4799, ellers må porten oppgis. */
function apneMedKommando(port: number): string {
  // I skrivebordsappen finnes ingen terminal å skrive i: appen lager en ny engangskode når den åpnes.
  if (process.env.LEIV_SKRIVEBORD === "1") return "Lukk Leiv og åpne appen på nytt.";
  const kommando = port >= STANDARD_PORT && port < STANDARD_PORT + 10 ? "leiv" : `leiv start --port ${port}`;
  return `Skriv «${kommando}» i en terminal for å åpne arbeidsflaten.`;
}

/** Utviklingsmodus: grensesnittet på Vite får en øktnøkkel fra lenken «leiv start --utvikling» skriver ut (src/cli.ts). */
const UTVIKLING_UTEN_TILGANG = "Åpne grensesnittet med lenken som «npm run utvikling» skrev i terminalen.";
/** Teksten klienten får ved en uventet feil (500). Selve feilen står i loggen. */
export const UVENTET_FEIL = "Noe gikk galt i Leiv. Feilen er skrevet i loggen. Prøv igjen.";

/** Høyst så mange linjer av stakken og så mange tegn per feil i loggen. */
const UVENTET_STAKKLINJER = 8;
const UVENTET_MAKS_TEGN = 2000;
/**
 * Feilene i loggen har det samme taket som linjene om tilgang (høyst 30 i minuttet), så ingen kan fylle loggen med
 * forespørsler som gir 500, og skyve ut det som står der fra før.
 */
const uventetLogg = lagLoggtak({
  tilbake: (n) => `${n} ${n === 1 ? "annen uventet feil" : "andre uventede feil"} siden forrige linje er ikke logget.`,
});

/**
 * Adressen slik den skrives i loggen: bare de tre første delene (som /api/okter/<id>), og bare når de er vanlige navn eller
 * id-er. Resten kan være et filnavn (/api/fil/<signatur>/<navn>), så det byttes ut med «…». Uten spørrestrengen.
 */
export function stiForLogg(adresse: string): string {
  const deler = adresse.split("?")[0]!.split("/").slice(1);
  const trygge: string[] = [];
  for (const del of deler.slice(0, 3)) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(del)) break;
    trygge.push(del);
  }
  return `/${trygge.join("/")}${trygge.length < deler.length && deler.slice(trygge.length).some(Boolean) ? `${trygge.length ? "/" : ""}…` : ""}`;
}

/**
 * Svar på en uventet feil i en rute: 500 med en generell tekst. Feilen kan inneholde stier og detaljer fra Node, så den
 * skrives bare i loggen, med metoden og stien (uten spørrestrengen), en kort stakk og med tak på antall linjer.
 */
export function svarUventetFeil(req: http.IncomingMessage, res: http.ServerResponse, e: unknown, logg: (linje: string) => void = uventetLogg): void {
  const metode = (req.method ?? "").replace(/[^A-Z]/g, "").slice(0, 10) || "?";
  const sti = stiForLogg(req.url ?? "/");
  // Uten hjemmemappen: stier i meldingen og stakken kan ha navn og saksnumre i seg, og loggen deles gjerne. En feil fra
  // filsystemet har hele stien i meldingen, også utenfor hjemmemappen. Den første linjen er da bare koden (`feilForLogg`).
  let tekst = skjulHjemmemappe(e instanceof Error ? (e.stack ?? e.message) : String(e));
  if (e instanceof Error && typeof (e as NodeJS.ErrnoException).code === "string") {
    const stakk = (e.stack ?? "").split("\n").filter((l) => /^\s+at /.test(l));
    tekst = [`${e.name}: ${feilForLogg(e)}`, ...stakk.map(skjulHjemmemappe)].join("\n");
  }
  const kort = tekst.split("\n").slice(0, UVENTET_STAKKLINJER).join("\n").slice(0, UVENTET_MAKS_TEGN);
  logg(`Uventet feil på ${metode} ${sti}: ${kort}`);
  json(res, 500, { feil: UVENTET_FEIL });
}

/** En liten side med én setning (ingen skript, ingen eksterne ressurser). */
function enkelSide(res: http.ServerResponse, status: number, html: string) {
  res.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  res.end(
    `<!doctype html><html lang="nb"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Leiv</title>` +
      `<p style="font-family:system-ui,sans-serif;max-width:34em;margin:3em auto;padding:0 16px;line-height:1.5">${html}</p></html>`,
  );
}

const kodeIHtml = (t: string) => t.replace(/«([^»]+)»/g, "<code>$1</code>");

/**
 * CSP for grensesnittet. `blob:` i img-src og media-src trengs for bildene i Word-
 * og PowerPoint-visningene. script-src får aldri 'unsafe-inline', 'unsafe-eval' eller 'wasm-unsafe-eval': det er denne
 * regelen som stopper skript i et ondsinnet Word-dokument (javascript:-lenker og innebygd HTML). Ingen eksterne verter i
 * img-src eller connect-src, så et bilde i et svar aldri kan sende data ut.
 */
export const SIDE_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; " +
  "frame-src 'self'; worker-src 'self'; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'";

/**
 * CSP for arbeidsflaten: som `SIDE_CSP`, men `frame-src` får visningstjeneren med
 * eksakte adresser, og `frame-ancestors 'none'` er lagt til. script-src er fortsatt bare 'self'.
 */
export function sideCsp(visport: number | null): string {
  const csp = `${SIDE_CSP}; frame-ancestors 'none'`;
  if (visport === null || !Number.isInteger(visport) || visport <= 0 || visport > 65535) return csp;
  return csp.replace("frame-src 'self'", `frame-src 'self' http://vis.localhost:${visport} http://localhost:${visport} http://127.0.0.1:${visport}`);
}

/** Hodene på alle HTML-sider Leiv serverer (arbeidsflaten, og render-siden for filmene i utviklingsmodus). */
const HTML_HODER = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "content-security-policy": SIDE_CSP,
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
} as const;

/** Sletter informasjonskapselen eldre versjoner av Leiv satte (leiv_token). Den gir ingen tilgang lenger. */
const SLETT_GAMMEL_KAPSEL = "leiv_token=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict";

/**
 * Grensesnittet. Skallet (index.html) inneholder ingen hemmeligheter og vises ved direkte åpning uten nøkkel. Grensesnittet
 * spør selv GET /api/tilgang og ber brukeren åpne Leiv på nytt når det mangler nøkkel. En øktnøkkel gis bare for en
 * gyldig engangskode (/?kode=…), som kommandoen «leiv» henter med nøkkelen fra datamappen. Andre brukere på samme maskin
 * når også 127.0.0.1, og skal ikke få noen nøkkel bare ved å spørre. Kommer man via en lenke eller en videresending fra et
 * annet nettsted (for eksempel fordi nettleseren agenten styrer ble sendt hit), avvises både siden og koden.
 *
 * Koden står i argumentene til xdg-open og nettleseren, og på Linux kan alle brukere lese dem. Serveren godtar derfor bare
 * koden fra en forbindelse som eies av brukeren som kjører Leiv (src/klientbruker.ts). Kommer koden fra en annen bruker,
 * avvises den uten å brukes opp, så nettleseren til eieren kan løse den inn rett etterpå.
 */
async function statisk(
  u: URL,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  t: { port: number; harEngangskode: (kode: string) => boolean; brukEngangskode: (kode: string) => boolean; lagOktnokkel: () => string; utvikling: boolean; visport?: number | null },
) {
  const sti = u.pathname;
  const rot = stier.ui;
  const fil = path.join(rot, path.normalize(sti).replace(/^(\.\.[/\\])+/, ""));
  const index = path.join(rot, "index.html");
  // Windows gir den samme fila for andre navn, med «:» (en datastrøm) eller punktum til slutt i et ledd. Typen og kontrollen
  // for HTML avgjøres ut fra navnet i adressen, så slike navn regnes som ukjente. Ingen filer i bygget heter slik.
  const andreNavn = /:|\.(\/|$)/.test(sti);
  const finnes = !andreNavn && fil.startsWith(rot) && fs.existsSync(fil) && fs.statSync(fil).isFile() && !fil.endsWith("index.html");
  // Alle HTML-sider får kontrollene under (ingen lenker fra andre nettsteder, CSP). Andre sider enn arbeidsflaten (render-
  // siden for filmene, snutt.html) er verktøy for utviklere og vises bare i utviklingsmodus. Ellers vises arbeidsflaten.
  const erHtml = /^\.html?$/i.test(path.extname(fil));
  // Grensesnittet laster bare egne filer fra samme opprinnelse. Kommer forespørselen fra et annet nettsted (en lenke, en
  // ramme eller et <img> på en annen side), avvises den for alle filer, ikke bare sidene.
  const fraNettsted = req.headers["sec-fetch-site"];
  const direkte = fraNettsted === undefined || fraNettsted === "none" || fraNettsted === "same-origin";
  if (!direkte) {
    return enkelSide(res, 403, `Av sikkerhetshensyn åpnes ikke Leiv fra lenker på andre nettsteder. ${kodeIHtml(apneMedKommando(t.port))}`);
  }
  if (finnes && !erHtml) {
    const type = MIME[path.extname(fil)] ?? "application/octet-stream";
    res.writeHead(200, {
      "content-type": type,
      "cache-control": sti.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
      // Nettleseren skal ikke gjette en annen type (for eksempel HTML) enn den Leiv sender.
      "x-content-type-options": "nosniff",
      // En SVG som åpnes som egen side, kunne kjørt skript på Leivs opprinnelse. I <img>, slik grensesnittet bruker SVG-
      // filene, gjelder ikke hodet.
      ...(type === MIME[".svg"] ? { "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" } : {}),
    });
    return fs.createReadStream(fil).pipe(res);
  }
  if (finnes && erHtml && t.utvikling) {
    res.writeHead(200, { ...HTML_HODER, "content-security-policy": sideCsp(t.visport ?? null) });
    return fs.createReadStream(fil).pipe(res);
  }
  const gammelKapsel = lesCookie(req, "leiv_token") !== undefined;
  const kode = u.searchParams.get("kode");
  if (kode !== null) {
    // En kode som ikke finnes eller er for gammel, avvises før forbindelsen sjekkes: da leses ikke /proc, og ingenting
    // skrives i loggen.
    if (!t.harEngangskode(kode)) return enkelSide(res, 401, `Lenken er brukt eller for gammel. ${kodeIHtml(apneMedKommando(t.port))}`);
    if ((await sjekkKlientbruker(req.socket)) === "avvis") {
      return enkelSide(res, 403, "Lenken kan bare brukes av brukeren som startet Leiv.");
    }
    // Ble forbindelsen lukket mens /proc ble lest (for eksempel med RST, så raden var borte og sjekken godtok den), kan
    // ingen lese svaret. Koden brukes da ikke opp, så eierens nettleser fortsatt kan løse den inn.
    if (req.socket.destroyed) return;
    if (!t.brukEngangskode(kode)) {
      return enkelSide(res, 401, `Lenken er brukt eller for gammel. ${kodeIHtml(apneMedKommando(t.port))}`);
    }
    // Videre til samme side uten koden, så den ikke blir liggende i adressefeltet eller historikken. Øktnøkkelen står i
    // fragmentet, som nettleseren ikke sender videre. Grensesnittet fjerner det straks (ui/src/tilgang.ts). Stien får
    // bare én skråstrek først: «/.//vert» blir ellers «//vert», en adresse på en annen vert som ville fått nøkkelen.
    u.searchParams.delete("kode");
    const egenSti = `/${u.pathname.replace(/^[/\\]+/, "")}`;
    res.writeHead(302, {
      location: `${egenSti}${u.search}#okt=${t.lagOktnokkel()}`,
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "set-cookie": SLETT_GAMMEL_KAPSEL,
    });
    return res.end();
  }
  if (!fs.existsSync(index)) {
    return enkelSide(
      res,
      200,
      t.utvikling
        ? `Utviklingsmodus: start grensesnittet med <code>npm run utvikling:ui</code> og åpne lenken som <code>npm run utvikling</code> skrev i terminalen.`
        : `Grensesnittet er ikke bygget. Kjør <code>npm run bygg</code>.`,
    );
  }
  res.writeHead(200, { ...HTML_HODER, "content-security-policy": sideCsp(t.visport ?? null), ...(gammelKapsel ? { "set-cookie": SLETT_GAMMEL_KAPSEL } : {}) });
  fs.createReadStream(index).pipe(res);
}
