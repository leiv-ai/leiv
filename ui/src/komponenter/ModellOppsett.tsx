/* Innstillinger › Modeller: modellene som er lagt til, gruppert per tilbyder med lab-ikon,
   [Fjern] per modell og merket standardmodell. «Legg til modell» åpner katalogen (samme liste som modellvelgeren), og
   «Eget endepunkt …» har skjemaet for OpenAI-kompatible endepunkter. API-nøkler legges inn i Innstillinger › Kontoer.
   «Tilkoblet» vises bare når tilbyderen faktisk er klar (agenten installert og logget inn, nøkkelen godtatt). */
import { useEffect, useMemo, useRef, useState } from "react";
import { abonnementTillatt, api, erAbonnementsmodell, erLokal, erUkjentEndepunkt, kanBekrefteLokal, LEVERANDORNAVN, type Modelloppsett, type Status } from "../api";
import { useAgentoppsett } from "../kontoer";
import {
  HANDLINGSKNAPP,
  LABNAVN,
  kanBrukes,
  lagreKataloginnstillinger,
  meldKonfigEndret,
  styrkeFor,
  settModellkatalog,
  startOllama,
  synligeTilbydere,
  useModellkatalog,
  velgKatalogmodell,
  type Ikonnavn,
  type Katalogmodell,
  type Modellkatalog,
  type Tilbyder,
  type TilbyderId,
} from "../modellkatalog";
import { Bryter, Modal } from "./Felles";
import { IkonHake, IkonPluss, IkonSlett, IkonStjerne } from "./Ikoner";
import { LabIkon } from "./LabIkon";
import { LastNedOllama } from "./LastNedOllama";
import { Katalogliste, StedIkon, UKJENT_ENDEPUNKT, UkjenteEndepunkterMerknad, iKatalogen, leverandorFor } from "./samtale/ModellVelger";
import { kortModellnavn } from "../modellnavn";
import { NOKKELTEKSTER } from "../oppstart";
import { styrkevalg, type Styrke } from "../styrke";

/** Tilbyderen til en modell når katalogen ikke er hentet ennå (samme regler som tilbyderFor i src/modellkatalog.ts). */
function tilbyderUtenKatalog(m: Modelloppsett): TilbyderId {
  if (m.tilbyder) return m.tilbyder;
  if (m.type === "claude-code") return "claude-abonnement";
  if (m.type === "codex") return "chatgpt-abonnement";
  if (m.type === "anthropic" || m.type === "openai") return m.type;
  if (m.type === "ollama") return /borealis/i.test(`${m.modell ?? ""} ${m.navn}`) ? "borealis" : "ollama";
  return "egendefinert";
}

/**
 * «Lokal – …», «Ukjent – …» eller «Sky – sendes til Anthropic» (leverandøren, ikke produktet). Samme regler som i
 * modellvelgeren: et eget endepunkt på maskinen er ukjent til brukeren har bekreftet at det er lokalt.
 */
function stedTittel(m: Modelloppsett): string {
  if (erLokal(m)) return "Lokal – data forlater ikke maskinen";
  if (erUkjentEndepunkt(m)) return UKJENT_ENDEPUNKT;
  return `Sky – sendes til ${leverandorFor(m)}`;
}

/** Spørsmålet før brukeren merker et eget endepunkt som lokalt. */
export const BEKREFT_LOKAL = "Kjører modellen bare på denne maskinen, uten å sende data videre?";

/** Teksten ved avkryssingen i skjemaet for eget endepunkt. */
export const LOKAL_AVKRYSSING =
  "Modellen kjører bare på denne maskinen og sender ingenting videre. Kryss bare av hvis du vet det. Ellers behandler Leiv endepunktet som en skytjeneste.";

/** Verktøytipset til «Hent modellister fra leverandørene». */
const OFFENTLIG_TITTEL =
  "Leiv henter den offentlige modellisten fra OpenRouter. Andre lister hentes bare når du har lagt inn en nøkkel, eller når nøkkelen finnes i miljøet (for eksempel ANTHROPIC_API_KEY).";

/** Navnet på gruppen for et lagret oppsett for Claude Code eller Codex når katalogen ikke har tilbyderen (`abonnement` av). */
const ABONNEMENTSGRUPPE: Partial<Record<TilbyderId, string>> = { "claude-abonnement": "Claude-abonnementet", "chatgpt-abonnement": "ChatGPT-abonnementet" };

/**
 * Teksten over lagrede modeller for Claude Code eller Codex. Oppsettet blir stående til brukeren fjerner det, så ingenting
 * går tapt, men modellene kan ikke brukes.
 */
export const ABONNEMENT_AV_GRUPPE =
  "Claude Code og Codex er ikke med i denne utgaven av Leiv, så disse modellene kan ikke brukes. Bruk en API-nøkkel, OpenRouter eller en lokal modell i stedet. Du kan fjerne modellene her.";

/** Bare bokstaver og tall, til å se om to navn sier det samme («Claude (abonnement)» = «Claude-abonnement»). */
const kjerne = (s: string) => s.toLocaleLowerCase("nb-NO").replace(/[^\p{L}\p{N}]+/gu, "");

function detaljer(m: Modelloppsett): string {
  const type = LEVERANDORNAVN[m.type];
  // Typen gjentas ikke når navnet allerede sier den.
  const deler = kjerne(m.navn).includes(kjerne(type)) ? [] : [type];
  if (m.modell) deler.push(m.modell);
  if (m.baseUrl && m.type !== "openai" && m.type !== "anthropic") deler.push(m.baseUrl);
  if (m.harLagretNokkel) deler.push("nøkkel lagret lokalt");
  else if (m.apiNokkelEnv) deler.push(`nøkkel fra ${m.apiNokkelEnv}`);
  return deler.join(" · ");
}

/** Modellene som er lagt til, gruppert per tilbyder i velgerens rekkefølge. */
function grupper(modeller: Modelloppsett[], katalog: Modellkatalog | null): { tilbyder: TilbyderId; t?: Tilbyder; modeller: Modelloppsett[] }[] {
  const rekke = katalog ? synligeTilbydere({ ...katalog, tilbydere: katalog.tilbydere }).map((t) => t.id) : [];
  const ut = new Map<TilbyderId, Modelloppsett[]>();
  for (const m of modeller) {
    const id = iKatalogen(katalog, m.id)?.modell.tilbyder ?? tilbyderUtenKatalog(m);
    ut.set(id, [...(ut.get(id) ?? []), m]);
  }
  return [...ut.entries()]
    .sort(([a], [b]) => (rekke.indexOf(a) + 1 || 99) - (rekke.indexOf(b) + 1 || 99))
    .map(([tilbyder, liste]) => ({ tilbyder, t: katalog?.tilbydere.find((x) => x.id === tilbyder), modeller: liste }));
}

/** Modellene som er lagt til + «Legg til modell», «Eget endepunkt …» og bryteren for offentlige modellister. */
export function ModellOppsett({ status, oppdater }: { status: Status; oppdater: () => Promise<unknown> }) {
  const k = status.konfig;
  const modeller = k.modeller ?? [];
  const abonnement = abonnementTillatt(status);
  const tom = modeller.length === 0;
  // Eldre konfig (og eldre servere) har ikke modellkatalog. Standarden er den samme som i src/konfig.ts.
  const lagretOffentlig = k.modellkatalog?.offentligeOppslag ?? true;
  const { katalog, oppdater: oppdaterKatalog } = useModellkatalog();
  const [dialog, settDialog] = useState<"katalog" | "endepunkt" | null>(null);
  const [slett, settSlett] = useState<string | null>(null);
  const [bekreft, settBekreft] = useState<string | null>(null);
  const [feil, settFeil] = useState("");
  const [ollamaApen, settOllamaApen] = useState(false);
  const [offentlig, settOffentlig] = useState(lagretOffentlig);
  useEffect(() => settOffentlig(katalog?.offentligeOppslag ?? lagretOffentlig), [katalog?.offentligeOppslag, lagretOffentlig]);

  const oppdaterAlt = async () => {
    await Promise.all([oppdater(), oppdaterKatalog()]);
  };

  const fjern = async (id: string) => {
    settFeil("");
    try {
      await api.slett(`/modeller/${encodeURIComponent(id)}`);
      settSlett(null);
      await oppdaterAlt();
    } catch (e) {
      settFeil((e as Error).message);
    }
  };
  const avbrytSlett = (id: string) => {
    settSlett(null);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-fjern="${CSS.escape(id)}"]`)?.focus());
  };
  const settStandard = async (id: string) => {
    settFeil("");
    try {
      await api.send("/konfig", { standardModell: id });
      await oppdater();
    } catch (e) {
      settFeil((e as Error).message);
    }
  };
  /** Standardstyrken for modellen. "" er katalogens standard. */
  const settStyrke = async (id: string, verdi: Styrke | "") => {
    settFeil("");
    try {
      const konfig = await api.send<Status["konfig"]>(`/modeller/${encodeURIComponent(id)}`, { styrke: verdi || null }, "PATCH");
      meldKonfigEndret(konfig);
      await oppdater();
    } catch (e) {
      settFeil((e as Error).message);
    }
  };
  /** Brukerens svar på om et eget endepunkt på maskinen bare kjører lokalt. */
  const settLokal = async (id: string, lokal: boolean) => {
    settFeil("");
    try {
      const konfig = await api.send<Status["konfig"]>(`/modeller/${encodeURIComponent(id)}`, { bekreftetLokal: lokal }, "PATCH");
      meldKonfigEndret(konfig);
      settBekreft(null);
      await oppdaterAlt();
    } catch (e) {
      settFeil((e as Error).message);
    }
  };
  const byttOffentlig = async (pa: boolean) => {
    settOffentlig(pa);
    try {
      settModellkatalog(await lagreKataloginnstillinger({ offentligeOppslag: pa }));
    } catch (e) {
      settOffentlig(!pa);
      settFeil((e as Error).message);
    }
  };

  // Kort navn som i modellvelgeren («Claude»); hele navnet bare når to ellers ville sett like ut.
  const visningsnavn = (m: Modelloppsett) => {
    const kort = kortModellnavn(m.navn);
    return modeller.some((x) => x.id !== m.id && kortModellnavn(x.navn) === kort) ? m.navn : kort;
  };
  const gruppert = useMemo(() => grupper(modeller, katalog), [modeller, katalog]);

  return (
    <div className="mo">
      <UkjenteEndepunkterMerknad modeller={modeller} />
      {modeller.length > 0 ? (
        gruppert.map((g) => (
          <section key={g.tilbyder} className="mo-gruppe" aria-label={g.t?.navn ?? g.tilbyder}>
            {g.t && (
              <div className="mo-gruppehode">
                <span className="mv-gruppenavn" title={g.t.under}>
                  <LabIkon ikon={g.t.ikon} str={14} />
                  <span>{g.t.navn}</span>
                </span>
                <Tilbyderstatus t={g.t} oppdater={oppdaterAlt} apneOllama={status.ollama?.instruks.lastNedForDeg ? () => settOllamaApen((v) => !v) : undefined} />
              </div>
            )}
            {!g.t && !abonnement && ABONNEMENTSGRUPPE[g.tilbyder] && (
              <>
                <div className="mo-gruppehode">
                  <span className="mv-gruppenavn">
                    <LabIkon ikon={g.tilbyder === "chatgpt-abonnement" ? "openai" : "anthropic"} str={14} />
                    <span>{ABONNEMENTSGRUPPE[g.tilbyder]}</span>
                  </span>
                  <span className="mv-merknad">· Ikke med i denne utgaven</span>
                </div>
                <p className="mo-merknad" role="note">{ABONNEMENT_AV_GRUPPE}</p>
              </>
            )}
            {/* «Last ned» for Ollama på Mac og Windows: Leiv laster ned og installerer Ollama (komponenter/LastNedOllama.tsx). */}
            {g.t?.id === "ollama" && ollamaApen && !g.t.tilgjengelig && (
              <LastNedOllama instruks={status.ollama.instruks} etterpa={oppdaterAlt} klasse="mo-lno" />
            )}
            <ul className="mo-liste">
              {g.modeller.map((m) => {
                const standard = k.standardModell === m.id;
                const fra = iKatalogen(katalog, m.id);
                const lab: Ikonnavn = fra?.modell.lab ?? (m.type === "claude-code" || m.type === "anthropic" ? "anthropic" : m.type === "codex" || m.type === "openai" ? "openai" : "annen");
                // Et oppsett for Claude Code eller Codex virker aldri når `abonnement` er av, og kan ikke bli standard.
                const sperret = !abonnement && erAbonnementsmodell(m);
                const virker = sperret ? false : fra ? kanBrukes(fra.modell, fra.tilbyder) : true;
                const styrke = styrkeFor(katalog, m);
                return (
                  <li key={m.id} className={`mo-rad${virker ? "" : " virker-ikke"}`}>
                    <span className="mo-modellikon" title={fra ? LABNAVN[fra.modell.lab] : undefined}>
                      <LabIkon ikon={lab} str={16} />
                    </span>
                    <span className="mo-navn" title={[m.navn, detaljer(m), stedTittel(m), virker ? "" : "Virker ikke nå"].filter(Boolean).join(" · ")}>
                      {visningsnavn(m)}
                    </span>
                    <span title={stedTittel(m)} className="mo-sted-lite">
                      <StedIkon lokal={erLokal(m)} borealis={fra?.modell.lab === "nb"} str={14} />
                    </span>
                    {styrke && (
                      <select
                        className="felt liten mo-styrke"
                        aria-label={`Standardstyrke for ${m.navn}`}
                        title="Styrke i nye samtaler"
                        value={m.styrke && m.styrke !== styrke.standard && styrke.nivaer.includes(m.styrke) ? m.styrke : ""}
                        onChange={(e) => void settStyrke(m.id, e.target.value as Styrke | "")}
                      >
                        {styrkevalg(styrke).map((v) => (
                          <option key={v.verdi || "standard"} value={v.verdi}>
                            {v.tekst}
                          </option>
                        ))}
                      </select>
                    )}
                    {bekreft === m.id ? (
                      <span className="mo-bekreft" role="group" aria-label={BEKREFT_LOKAL} title={BEKREFT_LOKAL}>
                        <span className="mo-standard" aria-hidden="true">
                          Sender ingenting videre?
                        </span>
                        <button type="button" className="knapp tekst liten" onClick={() => void settLokal(m.id, true)}>
                          Ja, bare lokalt
                        </button>
                        <button type="button" className="knapp tekst liten" onClick={() => settBekreft(null)} autoFocus>
                          Avbryt
                        </button>
                      </span>
                    ) : slett === m.id ? (
                      <span className="mo-bekreft" role="group" aria-label={`Fjerne ${m.navn}?`}>
                        <button type="button" className="knapp tekst liten rod" onClick={() => fjern(m.id)}>
                          Fjern
                        </button>
                        <button type="button" className="knapp tekst liten" onClick={() => avbrytSlett(m.id)} autoFocus>
                          Avbryt
                        </button>
                      </span>
                    ) : (
                      <span className="mo-handlinger">
                        {kanBekrefteLokal(m) &&
                          (m.bekreftetLokal ? (
                            <button
                              type="button"
                              className="knapp tekst liten mo-skjult"
                              title="Behandle endepunktet som en skytjeneste igjen"
                              onClick={() => void settLokal(m.id, false)}
                            >
                              Ikke lokal
                            </button>
                          ) : (
                            <button type="button" className="knapp tekst liten" title={UKJENT_ENDEPUNKT} onClick={() => settBekreft(m.id)}>
                              Merk som lokal
                            </button>
                          ))}
                        {standard && sperret ? (
                          // En lagret standard for Claude Code eller Codex virker ikke her. Den vises ikke som «Standard».
                          <span className="mo-standard" title="Velg en annen modell som standard">
                            Ikke med i denne utgaven
                          </span>
                        ) : standard ? (
                          <span className="mo-standard" title="Brukes i nye samtaler">
                            Standard
                          </span>
                        ) : sperret ? null : (
                          <button
                            type="button"
                            className="knapp tekst ikonknapp liten mo-skjult"
                            aria-label={`Bruk ${m.navn} som standard`}
                            title={virker ? "Bruk som standard" : "Bruk som standard (virker ikke nå)"}
                            onClick={() => settStandard(m.id)}
                          >
                            <IkonStjerne />
                          </button>
                        )}
                        <button
                          type="button"
                          className={`knapp tekst ikonknapp liten${sperret ? "" : " mo-skjult"}`}
                          data-fjern={m.id}
                          aria-label={`Fjern ${m.navn}`}
                          title="Fjern"
                          onClick={() => settSlett(m.id)}
                        >
                          <IkonSlett />
                        </button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      ) : (
        <>
          {/* Uten abonnement: samme forklaring som i veiviseren og Kontoer, så siden ikke står tom uten hjelp. */}
          {!abonnement && <p className="mo-forklaring">{NOKKELTEKSTER.forklaring}</p>}
          <p className="mo-tom">Ingen modeller er lagt til ennå.</p>
        </>
      )}

      <div className="mo-valg">
        <button type="button" className={tom ? "knapp primar liten" : "knapp tekst liten mo-legg-til"} onClick={() => settDialog("katalog")}>
          <IkonPluss str={16} /> Legg til modell
        </button>
        <button type="button" className="knapp tekst liten" onClick={() => settDialog("endepunkt")} title="OpenAI-kompatibelt endepunkt: vLLM, llama.cpp, Azure eller virksomhetens egen modellserver">
          Eget endepunkt …
        </button>
      </div>
      {feil && (
        <p className="sd-feil" role="alert">
          {feil}
        </p>
      )}

      <div className="mo-bryter-rad">
        <span title={OFFENTLIG_TITTEL}>Hent modellister fra leverandørene</span>
        <Bryter
          pa={offentlig}
          endre={(v) => void byttOffentlig(v)}
          etikett="Hent modellister fra leverandørene"
          title={OFFENTLIG_TITTEL}
        />
      </div>

      {dialog === "katalog" && (
        <Modal tittel="Legg til modell" lukk={() => settDialog(null)} bredde={480} klasse="mo-dialog">
          {katalog ? (
            <div className="mo-katalog">
              <Katalogliste
                katalog={katalog}
                oppdater={oppdaterKatalog}
                standardModellId={k.standardModell}
                nokler="kontoer"
                visning="oppsett"
                autoFokus
                vedNavigering={() => settDialog(null)}
                vedVelg={async (m: Katalogmodell) => {
                  if (m.modellId) return;
                  settFeil("");
                  try {
                    await velgKatalogmodell({ tilbyder: m.tilbyder, modell: m.modell });
                    await oppdaterAlt();
                  } catch (e) {
                    settFeil((e as Error).message);
                  }
                }}
              />
            </div>
          ) : (
            <div className="mo-laster">
              <span className="spinner" aria-label="Henter modeller" />
            </div>
          )}
        </Modal>
      )}
      {dialog === "endepunkt" && (
        <Modal tittel="Eget endepunkt" lukk={() => settDialog(null)} bredde={460} klasse="mo-dialog">
          <Endepunktskjema
            ferdig={async () => {
              await oppdaterAlt();
              settDialog(null);
            }}
          />
        </Modal>
      )}
    </div>
  );
}

/**
 * Statusen til en tilbyder i Innstillinger › Modeller. «Tilkoblet» bare når den er klar. Ellers merknaden og én knapp:
 * «Installer og koble til» og «Logg inn» (abonnement, A sin flyt), «Legg til nøkkel» (til Kontoer), «Start» (Ollama).
 */
function Tilbyderstatus({ t, oppdater, apneOllama }: { t: Tilbyder; oppdater: () => Promise<unknown>; apneOllama?: () => void }) {
  if (t.agent) return <Abonnementstatus t={t} oppdater={oppdater} />;
  if (t.id === "egendefinert") return null;
  return <Enkelstatus t={t} oppdater={oppdater} apneOllama={apneOllama} />;
}

/** `apneOllama`: «Last ned» for Ollama viser «Last ned Ollama for meg» under gruppen (Mac og Windows). */
function Enkelstatus({ t, oppdater, apneOllama }: { t: Tilbyder; oppdater: () => Promise<unknown>; apneOllama?: () => void }) {
  const [arbeider, settArbeider] = useState(false);
  if (t.tilgjengelig) {
    return (
      <span className="mo-klar">
        <IkonHake str={14} /> Tilkoblet
      </span>
    );
  }
  const kjor = async () => {
    if (t.handling === "legg-til-nokkel") return void (location.hash = "#/innstillinger/kontoer");
    if (t.handling === "last-ned") {
      if (t.id === "ollama" && apneOllama) apneOllama();
      else if (t.id === "ollama") window.open("https://ollama.com/download", "_blank", "noopener,noreferrer");
      else location.hash = "#/innstillinger/sprak";
      return;
    }
    settArbeider(true);
    try {
      if (t.handling === "start") await startOllama();
      await oppdater();
    } finally {
      settArbeider(false);
    }
  };
  return (
    <>
      {t.merknad && <span className="mv-merknad">· {t.merknad}</span>}
      <span className="mv-gruppehandling">
        {arbeider ? (
          <span className="spinner" aria-label="Arbeider" />
        ) : t.handling ? (
          <button type="button" className="knapp liten" onClick={() => void kjor()}>
            {HANDLINGSKNAPP[t.handling]}
          </button>
        ) : null}
      </span>
    </>
  );
}

function Abonnementstatus({ t, oppdater }: { t: Tilbyder; oppdater: () => Promise<unknown> }) {
  const oppsett = useAgentoppsett(t.agent!, { vedKlar: () => void oppdater() });
  const a = oppsett.agent;
  if (t.tilgjengelig && a?.tilstand !== "installerer" && a?.tilstand !== "logger-inn") {
    return (
      <span className="mo-klar" title={a?.innlogging?.plan}>
        <IkonHake str={14} /> Tilkoblet
      </span>
    );
  }
  const f = a?.fremdrift;
  const pst = f?.totalt && f.lastet !== undefined ? `${Math.min(100, Math.round((f.lastet / f.totalt) * 100))} %` : "";
  return (
    <>
      {a?.tilstand === "installerer" ? (
        <span className="mv-fremdrift" title={f?.tekst}>
          {pst || "Installerer …"}
        </span>
      ) : a?.tilstand === "logger-inn" ? (
        <span className="mv-fremdrift">Fullfør i nettleseren</span>
      ) : (
        t.merknad && <span className="mv-merknad">· {t.merknad}</span>
      )}
      <span className="mv-gruppehandling" aria-live="polite">
        {a?.tilstand === "logger-inn" && a.innloggingsside && (
          <a className="knapp liten" href={a.innloggingsside.url} target="_blank" rel="noreferrer" title={a.innloggingsside.vert}>
            Åpne
          </a>
        )}
        {oppsett.arbeider || a?.tilstand === "installerer" || a?.tilstand === "logger-inn" ? (
          <button type="button" className="knapp tekst liten" onClick={oppsett.avbryt}>
            Avbryt
          </button>
        ) : t.handling ? (
          <button
            type="button"
            className="knapp liten"
            onClick={async () => {
              await oppsett.kjor(t.handling === "logg-inn" ? "logg-inn" : t.handling === "sjekk-igjen" ? "sjekk-igjen" : "installer");
              await oppdater();
            }}
          >
            {HANDLINGSKNAPP[t.handling]}
          </button>
        ) : null}
      </span>
      {oppsett.feil && (
        <p className="mv-feil mo-feil" role="alert">
          {oppsett.feil}
        </p>
      )}
    </>
  );
}

/* ---------- Eget endepunkt: OpenAI-kompatibelt API (adresse, modell, nøkkel, «Finn modeller») ---------- */

/** Skjemaet for et eget endepunkt. Eksportert, så veiviseren kan vise det direkte. `ferdig` kalles når modellen er lagt til. */
export function Endepunktskjema({ ferdig }: { ferdig: () => Promise<void> }) {
  const [navn, settNavn] = useState("");
  const [baseUrl, settBaseUrl] = useState("http://127.0.0.1:1234/v1");
  const [modell, settModell] = useState("");
  const [nokkel, settNokkel] = useState("");
  const [bareLokalt, settBareLokalt] = useState(false);
  const [funnet, settFunnet] = useState<string[]>([]);
  const [leter, settLeter] = useState(false);
  const [letefeil, settLetefeil] = useState("");
  const [sender, settSender] = useState(false);
  const [feil, settFeil] = useState("");
  const forste = useRef<HTMLInputElement>(null);
  useEffect(() => forste.current?.focus(), []);

  const finnModeller = async () => {
    settLeter(true);
    settLetefeil("");
    try {
      const r = await api.send<{ modeller: string[] }>("/modeller/oppdag", { baseUrl, nokkel: nokkel || undefined });
      settFunnet(r.modeller);
      if (!r.modeller.length) settLetefeil("Fant ingen modeller.");
      else if (!modell) settModell(r.modeller[0]);
    } catch (e) {
      settLetefeil((e as Error).message);
    } finally {
      settLeter(false);
    }
  };

  const klar = !!modell.trim() && !!baseUrl.trim();
  const send = async () => {
    if (!klar || sender) return;
    settSender(true);
    settFeil("");
    const m = modell.trim();
    try {
      const kanBekreftes = kanBekrefteLokal({ type: "openai-kompatibel", baseUrl: baseUrl.trim() });
      await api.send("/modeller", {
        type: "openai-kompatibel",
        navn: navn.trim() || m,
        modell: m,
        baseUrl: baseUrl.trim(),
        nokkel: nokkel.trim() || undefined,
        ...(kanBekreftes && bareLokalt ? { bekreftetLokal: true } : {}),
      });
      await ferdig();
    } catch (e) {
      settFeil((e as Error).message);
    } finally {
      settSender(false);
    }
  };

  return (
    <form
      className="mo-skjema"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <label className="mo-felt">
        <span>Adresse</span>
        <span className="mo-felt-rad">
          <input ref={forste} className="felt" value={baseUrl} onChange={(e) => settBaseUrl(e.target.value)} placeholder="http://127.0.0.1:1234/v1" spellCheck={false} required />
          <button type="button" className="knapp" onClick={finnModeller} disabled={!baseUrl.trim() || leter} title="Hent modellene serveren tilbyr">
            {leter ? <span className="spinner" aria-label="Leter" /> : "Finn modeller"}
          </button>
        </span>
      </label>
      {letefeil && <p className="sd-feil">{letefeil}</p>}
      <label className="mo-felt">
        <span>Modell</span>
        <input className="felt" list="mo-endepunkt-modeller" value={modell} onChange={(e) => settModell(e.target.value)} placeholder="modellnavn" spellCheck={false} required />
        <datalist id="mo-endepunkt-modeller">
          {funnet.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </label>
      <label className="mo-felt">
        <span title="Leiv lagrer nøkkelen kryptert på denne maskinen.">API-nøkkel (valgfri)</span>
        <input className="felt" type="password" autoComplete="off" value={nokkel} onChange={(e) => settNokkel(e.target.value)} spellCheck={false} />
      </label>
      <label className="mo-felt">
        <span>Navn (valgfritt)</span>
        <input className="felt" value={navn} onChange={(e) => settNavn(e.target.value)} placeholder={modell || "Min modell"} />
      </label>
      {/* Et program på maskinen kan sende tekstene videre til en skytjeneste. Lokalt bare når brukeren bekrefter det.
          Ollama og LM Studio kjenner Leiv igjen når de svarer på sitt eget API (kjentLokalTjeneste i src/modelladresse.ts). */}
      {kanBekrefteLokal({ type: "openai-kompatibel", baseUrl: baseUrl.trim() }) && (
        <label className="mo-avkryss">
          <input type="checkbox" checked={bareLokalt} onChange={(e) => settBareLokalt(e.currentTarget.checked)} />
          <span>{LOKAL_AVKRYSSING}</span>
        </label>
      )}
      {feil && (
        <p className="sd-feil" role="alert">
          {feil}
        </p>
      )}
      <div className="mo-knapper">
        <button type="submit" className="knapp primar" disabled={!klar || sender}>
          Legg til
        </button>
      </div>
    </form>
  );
}
