/**
 * API-rutene under /api/agenter.
 *
 * server.ts kaller `monterAgenter()` én gang i `startServer` og sender alle forespørsler der del[1] === "agenter" hit,
 * etter token-, Origin- og Sec-Fetch-Site-kontrollen. `stopp()` kalles når serveren stopper.
 *
 * | Metode og rute                         | Svar                                                            |
 * |----------------------------------------|-----------------------------------------------------------------|
 * | GET  /api/agenter                      | { agenter } (Claude Code, så Codex). ?frisk=1 sjekker på nytt.  |
 * | GET  /api/agenter/:id                  | Agentstatus, 404 for ukjent agent                               |
 * | POST /api/agenter/:id/installer        | SSE. Følger en installasjon som pågår. 409 under innlogging.    |
 * | POST /api/agenter/:id/logg-inn         | SSE. 409 når noe pågår, 400 når agenten ikke er installert.     |
 * | POST /api/agenter/:id/avbryt           | { ok: true }                                                    |
 * | POST /api/agenter/:id/logg-ut          | Agentstatus. 400 uten { bekreftet: true }.                      |
 * | PUT  /api/agenter/innstillinger        | { agenter }. Lagrer i konfig.agenter.                           |
 * | POST /api/agenter/claude-code/terminal | { ok: true } (reserve)                                          |
 *
 * Når `abonnement` er av i bygget (src/bygginnstillinger.ts), sjekkes ikke agentene: GET /api/agenter gir en tom liste,
 * og de andre rutene for en agent svarer 403 med koden «abonnement-av», før noe program startes. Innstillingene kan
 * fortsatt lagres (bryteren for nøkler i miljøet gjelder også kommandoer).
 */
import { oppdaterKonfig } from "../konfig.js";
import { ABONNEMENT_AV, ABONNEMENT_AV_KODE, abonnementTillatt } from "../bygginnstillinger.js";
import type { Rute } from "../rutekontekst.js";
import { AGENTER, type AgentId, type Agenthendelse } from "./typer.js";
import {
  apneClaudeTerminal,
  avbrytAgent,
  folgInstallasjon,
  hentAgentstatus,
  listAgentstatus,
  loggUtAgent,
  paAgentendring,
  pagarFor,
  startAgenter,
  startInnlogging,
  stoppAgenter,
  tomStatusbuffer,
} from "./index.js";

export interface Agentkontekst {
  /** Sender en hendelse til GET /api/hendelser, også etter at forespørselen som startet arbeidet, er avsluttet. */
  sendHendelse: (data: unknown) => void;
}

export interface Agentruter {
  rute: Rute;
  stopp: () => Promise<void>;
}

const erAgent = (v: string | undefined): v is AgentId => AGENTER.includes(v as AgentId);

export function monterAgenter(ctx: Agentkontekst): Agentruter {
  const slutt = paAgentendring((e) => ctx.sendHendelse(e));
  startAgenter();

  const rute: Rute = async (f, h) => {
    const { metode, del, url, kropp, res } = f;
    const frisk = url.searchParams.get("frisk") === "1";
    const maksAlderMs = frisk ? 0 : 60_000;
    const tillatt = abonnementTillatt();
    const agentliste = async (alder: number) => (tillatt ? await listAgentstatus({ maksAlderMs: alder }) : []);

    if (del.length === 2) {
      if (metode !== "GET") return h.json(405, { feil: "Metoden støttes ikke." });
      return h.json(200, { agenter: await agentliste(maksAlderMs) });
    }

    if (del[2] === "innstillinger" && del.length === 3) {
      if (metode !== "PUT") return h.json(405, { feil: "Metoden støttes ikke." });
      const endret: string[] = [];
      oppdaterKonfig((k) => {
        if (typeof kropp.autoOppdater === "boolean") {
          k.agenter.autoOppdater = kropp.autoOppdater;
          endret.push("autoOppdater");
        }
        if (typeof kropp.claudeBrukMiljonokkel === "boolean") {
          k.agenter.claudeBrukMiljonokkel = kropp.claudeBrukMiljonokkel;
          endret.push("claudeBrukMiljonokkel");
        }
        if (typeof kropp.miljonokler === "boolean") {
          k.agenter.miljonokler = kropp.miljonokler;
          endret.push("miljonokler");
        }
      });
      tomStatusbuffer();
      for (const id of AGENTER) ctx.sendHendelse({ type: "agenter_endret", id });
      return h.json(200, { agenter: await agentliste(0) });
    }

    const id = del[2];
    if (!erAgent(id)) return h.json(404, { feil: "Ukjent agent." });
    const handling = del[3];
    // Ingen status, installasjon, innlogging, utlogging eller terminal. «avbryt» er trygt og svarer som før.
    if (!tillatt && handling !== "avbryt") return h.json(403, { feil: ABONNEMENT_AV, kode: ABONNEMENT_AV_KODE });

    if (!handling) {
      if (metode !== "GET") return h.json(405, { feil: "Metoden støttes ikke." });
      return h.json(200, await hentAgentstatus(id, { maksAlderMs }));
    }
    if (metode !== "POST" || del.length !== 4) return h.json(404, { feil: "Ukjent adresse." });

    if (handling === "installer") {
      if (pagarFor(id) === "innlogging") return h.json(409, { feil: "En installasjon eller innlogging pågår allerede.", kode: "opptatt" });
      const send = h.sse();
      send({ type: "status", agent: { ...(await hentAgentstatus(id)), tilstand: "installerer", handling: "avbryt" } } satisfies Agenthendelse);
      const folg = folgInstallasjon(id, (hendelse) => send(hendelse));
      // Installasjonen fortsetter når strømmen lukkes. Den som kobler til igjen, får fremdriften videre.
      res.on("close", folg.avmeld);
      await folg.ferdig;
      folg.avmeld();
      return void res.end();
    }

    if (handling === "logg-inn") {
      const valgtMetode = kropp.metode === "enhetskode" ? "enhetskode" : "nettleser";
      if (valgtMetode === "enhetskode" && id !== "codex") return h.json(400, { feil: "Engangskode finnes bare for Codex." });
      let send: ((d: unknown) => void) | null = null;
      const buffer: Agenthendelse[] = [];
      const start = await startInnlogging(id, valgtMetode, (hendelse) => (send ? send(hendelse) : buffer.push(hendelse)));
      if (!start.ok) return h.json(start.status, { feil: start.feil, kode: start.kode });
      send = h.sse();
      for (const hendelse of buffer) send(hendelse);
      let ferdig = false;
      // Lukkes strømmen før `ferdig`, avbrytes innloggingen (som loggInn() for koblinger i server.ts).
      res.on("close", () => {
        if (!ferdig) start.avbryt();
      });
      await start.ferdig;
      ferdig = true;
      return void res.end();
    }

    if (handling === "avbryt") {
      avbrytAgent(id);
      return h.json(200, { ok: true });
    }

    if (handling === "logg-ut") {
      if (kropp.bekreftet !== true) return h.json(400, { feil: "Bekreft utloggingen først. Den gjelder hele maskinen." });
      if (pagarFor(id)) return h.json(409, { feil: "En installasjon eller innlogging pågår allerede.", kode: "opptatt" });
      try {
        return h.json(200, await loggUtAgent(id));
      } catch (e) {
        const status = (e as { status?: number }).status ?? 500;
        return h.json(status, { feil: e instanceof Error ? e.message : String(e) });
      }
    }

    if (handling === "terminal" && id === "claude-code") {
      try {
        await apneClaudeTerminal();
        return h.json(200, { ok: true });
      } catch (e) {
        return h.json((e as { status?: number }).status ?? 500, { feil: e instanceof Error ? e.message : String(e) });
      }
    }

    return h.json(404, { feil: "Ukjent adresse." });
  };

  return {
    rute,
    stopp: async () => {
      slutt();
      await stoppAgenter();
    },
  };
}
