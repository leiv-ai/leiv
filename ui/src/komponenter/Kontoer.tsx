import { useCallback, useEffect, useRef, useState } from "react";
import { abonnementTillatt, type Status } from "../api";
import {
  BEKREFTELSER, HANDLINGSTEKST, INNLOGGINGSTEKST, INSTALLASJONSTEKST, KNAPPETEKSTER, advarselknapp, fjernNokkelBekreftelse, kildetekst, lagreAgentinnstillinger,
  loggUtAgent, lyttPaAgenter, prikkFor, prosent, statustekst, useAgentoppsett, type AgentId, type Agentoppsett,
} from "../kontoer";
import { hentModellkatalog, lagreTilbydernokkel, slettTilbydernokkel, testTilbydernokkel, type Modellkatalog, type Tilbyder, type TilbyderId } from "../modellkatalog";
import { beOmNettleservarsler, sendTestvarsel } from "../varsler";
import { Bryter, Fremdrift, KopierKnapp, Modal } from "./Felles";
import { InfoKnapp } from "./InfoKnapp";
import { nokkelstatus } from "./nokkelstatus";
import { NOKKELLENKER, NOKKELSIDER, NOKKELTEKSTER, NOKKELTILBYDERE as NOKKELTILBYDERE_UTEN_ABONNEMENT, TEKSTER } from "../oppstart";
import { Nokkelinfo } from "./Nokkelinfo";
import { IkonPrikker } from "./samtale/Logg";

/* =====================================================================
   Innstillinger › Kontoer: Claude og ChatGPT gjennom
   agentene, Gemini og API-nøklene gjennom modellkatalogen. Ingen logoer.
   Når `abonnement` er av i bygget (offentlige utgaver), vises bare
   API-nøklene, og agentene sjekkes ikke.
   ===================================================================== */

const NOKKELTILBYDERE = ["anthropic", "openai", "mistral", "openrouter"] as const satisfies readonly TilbyderId[];
const NAVN: Record<string, string> = { gemini: "Gemini", anthropic: "Anthropic API", openai: "OpenAI API", mistral: "Mistral", openrouter: "OpenRouter" };
/** Uten abonnement står Gemini i listen «API-nøkler», med samme navn som i veiviseren. */
const NAVN_UTEN_ABONNEMENT: Record<string, string> = { ...NAVN, gemini: NOKKELTEKSTER.gemini };
const UNDER: Record<string, string> = { gemini: KNAPPETEKSTER.gemini.under, anthropic: "API-nøkkel", openai: "API-nøkkel", mistral: "API-nøkkel", openrouter: "Mange modeller, én nøkkel" };

export function Kontoer({ status, oppdater }: { status: Status; oppdater: () => Promise<unknown> }) {
  const abonnement = abonnementTillatt(status);
  const claude = useAgentoppsett("claude-code", { aktiv: abonnement });
  const codex = useAgentoppsett("codex", { aktiv: abonnement });
  const [katalog, settKatalog] = useState<Modellkatalog | null>(null);
  const [katalogfeil, settKatalogfeil] = useState("");
  const hent = useCallback(async () => {
    try {
      settKatalog(await hentModellkatalog());
      settKatalogfeil("");
    } catch (e) {
      settKatalogfeil((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void hent();
    return lyttPaAgenter((h) => h.type === "modellkatalog_endret" && void hent());
  }, [hent]);

  const [autoOppdater, settAutoOppdater] = useState(status.konfig.agenter?.autoOppdater ?? true);
  const [feil, settFeil] = useState("");
  const endreAuto = async (v: boolean) => {
    settAutoOppdater(v);
    settFeil("");
    try {
      await lagreAgentinnstillinger({ autoOppdater: v });
      await oppdater();
    } catch (e) {
      settAutoOppdater(!v);
      settFeil((e as Error).message);
    }
  };

  // Nøkler i miljøet (GITHUB_TOKEN, AWS-nøkler): Leiv fjerner dem fra kommandoer og agenter med mindre brukeren slår dem på.
  const [miljonokler, settMiljonokler] = useState(status.konfig.agenter?.miljonokler ?? false);
  const endreMiljonokler = async (v: boolean) => {
    settMiljonokler(v);
    settFeil("");
    try {
      await lagreAgentinnstillinger({ miljonokler: v });
      await oppdater();
    } catch (e) {
      settMiljonokler(!v);
      settFeil((e as Error).message);
    }
  };

  const tilbyder = (id: TilbyderId) => katalog?.tilbydere.find((t) => t.id === id);
  const nokkelEndret = async () => {
    await hent();
    await oppdater();
  };

  return (
    <>
      {!abonnement && (
        <p className="ko-innledning">
          {NOKKELTEKSTER.forklaring} Lokale modeller legger du til under <a href="#/innstillinger/modeller">Innstillinger › KI-modeller</a>.
        </p>
      )}
      {abonnement && (
        <>
          <Agentrad konto="Claude" under={KNAPPETEKSTER.claude.under} id="claude-code" oppsett={claude} oppdater={oppdater} />
          <Agentrad konto="ChatGPT" under={KNAPPETEKSTER.chatgpt.under} id="codex" oppsett={codex} oppdater={oppdater} />
          <Nokkelrad id="gemini" tilbyder={tilbyder("gemini")} katalogfeil={katalogfeil} endret={nokkelEndret} />
        </>
      )}
      <div className="ko-gruppe">
        <span>API-nøkler</span>
        {abonnement ? (
          <InfoKnapp etikett="Hvor lagres nøklene?">Leiv lagrer nøklene kryptert på denne maskinen. Operativsystemets nøkkelring beskytter dem.</InfoKnapp>
        ) : (
          <InfoKnapp etikett="Om API-nøkler">
            <Nokkelinfo />
            <span className="info-avsnitt">Leiv lagrer nøklene kryptert på denne maskinen. Operativsystemets nøkkelring beskytter dem.</span>
          </InfoKnapp>
        )}
      </div>
      {(abonnement ? NOKKELTILBYDERE : NOKKELTILBYDERE_UTEN_ABONNEMENT).map((id) => (
        <Nokkelrad key={id} id={id} tilbyder={tilbyder(id)} katalogfeil={katalogfeil} endret={nokkelEndret} navn={abonnement ? undefined : NAVN_UTEN_ABONNEMENT[id]} />
      ))}
      {abonnement && (
        <div className="in-rad">
          <div className="in-navn" title="Gjelder bare Leivs egne kopier. Din egen installasjon oppdaterer seg selv.">
            Hold Claude Code og Codex oppdatert
          </div>
          <div className="in-kontroll">
            <Bryter pa={autoOppdater} endre={(v) => void endreAuto(v)} etikett="Hold Claude Code og Codex oppdatert" title="Gjelder bare Leivs egne kopier. Din egen installasjon oppdaterer seg selv." />
          </div>
        </div>
      )}
      <div className="in-rad">
        <div className="in-navn" title={miljonoklerForklaring(abonnement)}>
          La kommandoer bruke nøkler fra miljøet
        </div>
        <div className="in-kontroll">
          <Bryter pa={miljonokler} endre={(v) => void endreMiljonokler(v)} etikett="La kommandoer bruke nøkler fra miljøet" title={miljonoklerForklaring(abonnement)} />
        </div>
      </div>
      {feil && (
        <p className="sd-feil" role="alert">
          {feil}
        </p>
      )}
    </>
  );
}

/** Forklaringen til bryteren for nøkler i miljøet. Når `abonnement` er av, nevnes ikke Claude Code og Codex. */
export const miljonoklerForklaring = (abonnement: boolean) =>
  `Gjelder GITHUB_TOKEN, AWS-nøkler og andre nøkler i miljøet Leiv ble startet med. Av: Leiv fjerner dem fra ${abonnement ? "kommandoer, Claude Code og Codex" : "kommandoer"}, så de ikke kan havne hos KI-tjenesten. Slå på bare hvis oppgavene trenger gh, aws eller lignende.`;

/* ---------- Claude og ChatGPT ---------- */

function Agentrad({ konto, under, id, oppsett, oppdater }: { konto: string; under: string; id: AgentId; oppsett: Agentoppsett; oppdater: () => Promise<unknown> }) {
  const a = oppsett.agent;
  const [bekreft, settBekreft] = useState(false);
  const [detaljer, settDetaljer] = useState(false);
  const [feil, settFeil] = useState("");
  const statusTekst = a ? statustekst(a) : oppsett.feil ? "Kunne ikke sjekke" : "Sjekker …";
  const prikk = a ? prikkFor(a) : oppsett.feil ? "rod" : "av";
  const handling = !a ? (oppsett.feil ? "sjekk-igjen" : null) : a.handling;
  const tittel = [a?.innlogging?.epost, a?.feil ?? (!a ? oppsett.feil : undefined)].filter(Boolean).join("\n") || undefined;

  const loggUt = async () => {
    settBekreft(false);
    settFeil("");
    try {
      await loggUtAgent(id);
      await oppsett.oppdater(true);
      await oppdater();
    } catch (e) {
      settFeil((e as Error).message);
    }
  };
  const brukMiljonokkel = async () => {
    settFeil("");
    try {
      await lagreAgentinnstillinger({ claudeBrukMiljonokkel: true });
      await oppsett.oppdater(true);
      await oppdater();
    } catch (e) {
      settFeil((e as Error).message);
    }
  };

  const avbrytbar = a?.tilstand === "installerer" || a?.tilstand === "logger-inn";
  const innlogget = a?.tilstand === "klar" || a?.tilstand === "trenger-tilsyn";
  const navn = a?.navn ?? (id === "codex" ? "Codex" : "Claude Code");

  return (
    <>
      <div className="in-rad ko-rad">
        <div className="in-navn ko-navn">
          <span className={`prikk ${prikk}`} aria-hidden="true" />
          <span>
            <strong>{konto}</strong>
            <small>{under}</small>
          </span>
        </div>
        <div className="in-kontroll">
          <span className="ko-status" title={tittel} aria-live="polite">
            {statusTekst}
          </span>
          {handling && handling !== "avbryt" && (
            <button
              type="button"
              className={`knapp liten${handling === "installer" || handling === "logg-inn" ? " primar" : ""}`}
              disabled={oppsett.arbeider}
              title={handling === "installer" ? INSTALLASJONSTEKST[id] : undefined}
              onClick={() => void (a ? oppsett.kjor() : oppsett.oppdater(true))}
            >
              {HANDLINGSTEKST[handling]}
            </button>
          )}
          {avbrytbar && (
            <button type="button" className="knapp tekst liten" onClick={oppsett.avbryt}>
              Avbryt
            </button>
          )}
          <Mer
            etikett={`Mer for ${konto}`}
            punkter={[
              { tekst: "Sjekk igjen", gjor: () => void oppsett.oppdater(true) },
              ...(innlogget ? [{ tekst: `Logg ut av ${navn} …`, gjor: () => settBekreft(true) }] : []),
              ...(a?.installasjon ? [{ tekst: "Detaljer", gjor: () => settDetaljer(true) }] : []),
            ]}
          />
        </div>
      </div>

      {a?.tilstand === "installerer" && (
        <div className="in-nedlasting ko-under" aria-live="polite">
          <Fremdrift andel={(prosent(a.fremdrift) ?? 0) / 100} nordlys etikett={`Installerer ${navn}`} />
          <span className="tall" title={a.fremdrift?.tekst}>
            {prosent(a.fremdrift) === null ? "…" : `${prosent(a.fremdrift)} %`}
          </span>
        </div>
      )}
      {a?.tilstand === "logger-inn" && (
        <div className="ko-under ko-innlogging">
          {a.enhetskode ? (
            <>
              <code className="ko-kode">{a.enhetskode.kode}</code>
              <KopierKnapp tekst={a.enhetskode.kode} />
              <a href={a.enhetskode.url} target="_blank" rel="noreferrer" title={INNLOGGINGSTEKST.kodeGjelder}>
                {new URL(a.enhetskode.url).host}
              </a>
            </>
          ) : (
            <>
              <span>{INNLOGGINGSTEKST.fullfor}</span>
              {a.innloggingsside && (
                <a href={a.innloggingsside.url} target="_blank" rel="noreferrer" title={id === "claude-code" ? INNLOGGINGSTEKST.visesKode : undefined}>
                  {INNLOGGINGSTEKST.apne}
                </a>
              )}
              {id === "codex" && (
                <button type="button" className="knapp lenke liten" onClick={() => void oppsett.kjor("logg-inn", { metode: "enhetskode" })}>
                  {INNLOGGINGSTEKST.engangskode}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {a?.advarsler.map((adv) => {
        const k = advarselknapp(adv.kode);
        return (
          <div key={adv.kode} className="ko-under ko-advarsel">
            <span>{adv.melding}</span>
            {k && !(adv.kode === "gammel-versjon" && a.installasjon?.kilde !== "leiv") && (
              <button
                type="button"
                className="knapp liten"
                disabled={oppsett.arbeider}
                onClick={() => (k.handling === "bruk-miljonokkel" ? void brukMiljonokkel() : void oppsett.kjor(k.handling))}
              >
                {k.tekst}
              </button>
            )}
          </div>
        );
      })}
      {(feil || (a && oppsett.feil && !oppsett.arbeider)) && (
        <div className="ko-under ko-feil" role="alert">
          <span>{feil || oppsett.feil}</span>
          {!feil && (
            <button type="button" className="knapp liten" onClick={() => void oppsett.kjor()}>
              Prøv igjen
            </button>
          )}
        </div>
      )}

      {bekreft && (
        <Modal
          tittel={BEKREFTELSER[id].tittel}
          lukk={() => settBekreft(false)}
          bredde={440}
          fot={
            <>
              <button type="button" className="knapp tekst" onClick={() => settBekreft(false)} autoFocus>
                Avbryt
              </button>
              <button type="button" className="knapp fare" onClick={() => void loggUt()}>
                {BEKREFTELSER[id].knapp}
              </button>
            </>
          }
        >
          <p style={{ margin: 0 }}>{BEKREFTELSER[id].tekst}</p>
        </Modal>
      )}
      {detaljer && a?.installasjon && (
        <Modal tittel={navn} lukk={() => settDetaljer(false)} bredde={480}>
          <dl className="ko-detaljer">
            <dt>Program</dt>
            <dd>{kildetekst(a.installasjon)}</dd>
            {a.installasjon.nyeste && a.installasjon.nyeste !== a.installasjon.versjon && (
              <>
                <dt>Nyeste</dt>
                <dd>{a.installasjon.nyeste}</dd>
              </>
            )}
            <dt>Sti</dt>
            <dd>
              <code>{a.installasjon.sti}</code>
            </dd>
            {a.innlogging && (
              <>
                <dt>Innlogging</dt>
                <dd>{statustekst({ ...a, tilstand: "klar" }).replace(/^Klar · /, "")}</dd>
              </>
            )}
            <dt>Sjekket</dt>
            <dd>{new Date(a.sjekket).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" })}</dd>
          </dl>
        </Modal>
      )}
    </>
  );
}

/* ---------- Gemini og API-nøkler ---------- */

function Nokkelrad({ id, tilbyder, katalogfeil, endret, navn: navnInn }: { id: TilbyderId; tilbyder?: Tilbyder; katalogfeil: string; endret: () => Promise<void>; navn?: string }) {
  const navn = navnInn ?? NAVN[id] ?? tilbyder?.navn ?? id;
  const [skjema, settSkjema] = useState(false);
  const [nokkel, settNokkel] = useState("");
  const [sender, settSender] = useState(false);
  const [tester, settTester] = useState(false);
  const testerNa = useRef(false);
  const [feil, settFeil] = useState("");
  const [bekreft, settBekreft] = useState(false);
  const felt = useRef<HTMLInputElement>(null);
  const st = nokkelstatus(tilbyder, katalogfeil);
  const lagret = tilbyder?.nokkel?.kilde === "lagret";
  const side = tilbyder?.nokkelside ?? (id === "gemini" ? "https://aistudio.google.com/apikey" : undefined);

  useEffect(() => {
    if (skjema) felt.current?.focus();
  }, [skjema]);

  const lagre = async () => {
    if (!nokkel.trim()) return;
    settSender(true);
    settFeil("");
    try {
      await lagreTilbydernokkel(id, nokkel.trim());
      settNokkel("");
      settSkjema(false);
      await endret();
    } catch (e) {
      settFeil((e as Error).message);
    } finally {
      settSender(false);
    }
  };
  const fjern = async () => {
    settBekreft(false);
    settFeil("");
    try {
      await slettTilbydernokkel(id);
      await endret();
    } catch (e) {
      settFeil((e as Error).message);
    }
  };
  // Knappen er aria-disabled (ikke disabled) mens testen pågår, så fokus blir stående på den (som «Send testvarsel»).
  const test = async () => {
    if (testerNa.current) return;
    testerNa.current = true;
    settTester(true);
    settFeil("");
    try {
      const r = await testTilbydernokkel(id);
      if (r.tilbyder.nokkel?.godtatt === false) settFeil(`${navn} avviste nøkkelen.`);
      await endret();
    } catch (e) {
      settFeil((e as Error).message);
    } finally {
      testerNa.current = false;
      settTester(false);
    }
  };
  const b = fjernNokkelBekreftelse(navn, tilbyder?.nokkel?.ogsaIMiljo ? tilbyder.miljovariabel : undefined);

  return (
    <>
      <div className="in-rad ko-rad">
        <div className="in-navn ko-navn">
          <span className={`prikk ${st.prikk}`} aria-hidden="true" />
          <span>
            <strong>{navn}</strong>
            <small>{UNDER[id] ?? tilbyder?.under}</small>
          </span>
        </div>
        <div className="in-kontroll">
          <span className="ko-status" aria-live="polite" title={tilbyder?.feil ?? (katalogfeil || undefined)}>
            {st.tekst}
          </span>
          {tilbyder?.nokkel ? (
            <>
              <button type="button" className="knapp tekst liten ko-testknapp" onClick={() => void test()} aria-disabled={tester || undefined}>
                {tester ? <span className="spinner" aria-label="Tester" /> : "Test"}
              </button>
              <button type="button" className="knapp liten" onClick={() => settSkjema((v) => !v)} aria-expanded={skjema}>
                Endre
              </button>
              {lagret && (
                <button type="button" className="knapp tekst liten rod" onClick={() => settBekreft(true)}>
                  Fjern
                </button>
              )}
            </>
          ) : (
            <button type="button" className="knapp liten" onClick={() => settSkjema((v) => !v)} aria-expanded={skjema}>
              Legg til nøkkel
            </button>
          )}
        </div>
      </div>
      {skjema && (
        <form
          className="ko-under ko-skjema"
          onSubmit={(e) => {
            e.preventDefault();
            void lagre();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              settSkjema(false);
            }
          }}
        >
          {id === "gemini" && <p>{TEKSTER.geminiBetaling} <a href={NOKKELSIDER.geminiVilkar} target="_blank" rel="noreferrer">Vilkår fra Google</a></p>}
          <input
            ref={felt}
            className="felt"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="API-nøkkel"
            aria-label={`API-nøkkel for ${navn}`}
            value={nokkel}
            onChange={(e) => settNokkel(e.target.value)}
          />
          <button type="submit" className="knapp primar liten" disabled={!nokkel.trim() || sender}>
            {sender ? <span className="spinner" aria-label="Tester nøkkelen" /> : "Lagre"}
          </button>
          <button type="button" className="knapp tekst liten" onClick={() => settSkjema(false)}>
            Avbryt
          </button>
          {side && (
            <a className="ko-lenke" href={side} target="_blank" rel="noreferrer">
              {NOKKELLENKER[id as keyof typeof NOKKELLENKER] ?? "Lag en nøkkel"}
            </a>
          )}
        </form>
      )}
      {feil && (
        <div className="ko-under ko-feil" role="alert">
          <span>{feil}</span>
        </div>
      )}
      {bekreft && (
        <Modal
          tittel={b.tittel}
          lukk={() => settBekreft(false)}
          bredde={440}
          fot={
            <>
              <button type="button" className="knapp tekst" onClick={() => settBekreft(false)} autoFocus>
                Avbryt
              </button>
              <button type="button" className="knapp fare" onClick={() => void fjern()}>
                {b.knapp}
              </button>
            </>
          }
        >
          <p style={{ margin: 0 }}>{b.tekst}</p>
        </Modal>
      )}
    </>
  );
}

/* ---------- ⋯-meny ---------- */

function Mer({ etikett, punkter }: { etikett: string; punkter: { tekst: string; gjor: () => void }[] }) {
  const [apen, settApen] = useState(false);
  const rot = useRef<HTMLDivElement>(null);
  const knapp = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!apen) return;
    const ute = (e: PointerEvent) => {
      if (rot.current && !rot.current.contains(e.target as Node)) settApen(false);
    };
    document.addEventListener("pointerdown", ute, true);
    rot.current?.querySelector<HTMLElement>(".meny-punkt")?.focus();
    return () => document.removeEventListener("pointerdown", ute, true);
  }, [apen]);
  const lukk = () => {
    settApen(false);
    knapp.current?.focus();
  };
  return (
    <div className="ko-mer" ref={rot}>
      <button ref={knapp} type="button" className="knapp tekst ikonknapp liten" aria-label={etikett} title={etikett} aria-haspopup="menu" aria-expanded={apen} onClick={() => settApen((v) => !v)}>
        <IkonPrikker />
      </button>
      {apen && (
        <div
          className="popover ko-meny"
          role="menu"
          onKeyDown={(e) => {
            const alle = [...(rot.current?.querySelectorAll<HTMLElement>(".meny-punkt") ?? [])];
            const i = alle.indexOf(document.activeElement as HTMLElement);
            if (e.key === "Escape") {
              e.preventDefault();
              lukk();
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              alle[(i + (e.key === "ArrowDown" ? 1 : -1) + alle.length) % alle.length]?.focus();
            } else if (e.key === "Tab") settApen(false);
          }}
        >
          <div className="meny">
            {punkter.map((p) => (
              <button
                key={p.tekst}
                type="button"
                role="menuitem"
                className="meny-punkt"
                onClick={() => {
                  settApen(false);
                  p.gjor();
                }}
              >
                {p.tekst}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Varsler: «Send testvarsel» (ruten er D sin: POST /api/varsler/test) ---------- */

export function Testvarsel() {
  const [sender, settSender] = useState(false);
  const senderNa = useRef(false);
  const [svar, settSvar] = useState<{ melding: string; hjelp?: string; tilstand: "ok" | "varsel" | "feil" } | null>(null);
  // Knappen er aria-disabled (ikke disabled) mens varselet sendes, så fokus blir stående på den.
  const send = async () => {
    if (senderNa.current) return;
    senderNa.current = true;
    settSender(true);
    settSvar(null);
    // Utenfor skrivebordsappen kan nettleseren vise varselet. Tillatelsen må spørres om mens brukeren klikker.
    await beOmNettleservarsler();
    try {
      const r = await sendTestvarsel();
      settSvar({ melding: r.melding, hjelp: r.hjelp, tilstand: r.systemvarsel === "ikke-levert" ? "varsel" : "ok" });
    } catch (e) {
      settSvar({ melding: (e as Error).message, tilstand: "feil" });
    } finally {
      senderNa.current = false;
      settSender(false);
    }
  };
  return (
    <>
      <div className="in-rad ko-rad">
        <div className="in-navn" title="Leiv varsler når en planlagt oppgave er ferdig eller trenger deg.">
          Skrivebordsvarsler
        </div>
        <div className="in-kontroll">
          <button type="button" className="knapp liten ko-testknapp" onClick={() => void send()} aria-disabled={sender || undefined}>
            {sender ? <span className="spinner" aria-label="Sender" /> : "Send testvarsel"}
          </button>
        </div>
      </div>
      {/* Svaret står på egen linje under raden. Linjen finnes hele tiden (tom og skjult), så skjermlesere leser svaret. */}
      <div className={`ko-under ko-svar${svar ? ` ko-svar-${svar.tilstand}` : ""}`} role="status">
        {svar && (
          <>
            <span>{svar.melding}</span>
            {svar.hjelp && <InfoKnapp etikett="Kom ikke varselet?">{svar.hjelp}</InfoKnapp>}
          </>
        )}
      </div>
    </>
  );
}
