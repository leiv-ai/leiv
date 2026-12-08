/**
 * Status for Claude Code og Codex. Leiv leser aldri innloggingsfilene til agentene.
 * Status kommer bare fra `claude auth status --json`, `codex login status` og
 * app-serverens `account/read`.
 *
 * Bufringen (60 s), pågående installasjoner og innlogginger ligger i index.ts. Her er bare selve sjekken.
 */
import { lesKonfig, type Agentinnstillinger } from "../konfig.js";
import type { AgentId, Agentadvarsel, Agentinnlogging, Agentinnloggingsmetode, Agentstatus, Agenttilstand, Installasjonskilde } from "./typer.js";
import { TIDSGRENSER, kjorProgram, sammenlignVersjon, vaskTekst } from "./prosess.js";
import { claudeMiljo, codexMiljo, harAnthropicNokkelIMiljo, CLAUDE_NOKLER } from "./miljo.js";
import { finnProgram } from "./finn.js";
import { AGENTNAVN, MINSTE_VERSJON, finnGit, forGammel, lesSjekket } from "./agentkopi.js";
import { skallmiljoKlart } from "./skallmiljo.js";
import { codexMedGrunnoppsett, medAppserver } from "./appserver.js";

export const KONTO: Record<AgentId, Agentstatus["konto"]> = { "claude-code": "Claude", codex: "ChatGPT" };

export function grunnstatus(id: AgentId, tilstand: Agenttilstand, ekstra: Partial<Agentstatus> = {}): Agentstatus {
  return { id, navn: AGENTNAVN[id], konto: KONTO[id], tilstand, handling: null, advarsler: [], sjekket: new Date().toISOString(), ...ekstra };
}

export interface Innloggingssvar {
  tilstand: "klar" | "ikke-innlogget" | "ukjent";
  innlogging?: Agentinnlogging;
  advarsler: Agentadvarsel[];
  feil?: string;
}

const DATO = new Intl.DateTimeFormat("nb-NO", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Oslo" });

/** «Claude Pro», «Claude Max» osv. fra `subscriptionType` / `planTier`. */
export function claudePlan(subscriptionType: unknown, planTier: unknown): string | undefined {
  const raa = [subscriptionType, planTier].find((v) => typeof v === "string" && v.trim()) as string | undefined;
  if (!raa) return undefined;
  const t = raa.toLowerCase();
  for (const [prefiks, navn] of [
    ["max", "Claude Max"],
    ["pro", "Claude Pro"],
    ["ultra", "Claude Ultra"],
    ["team", "Claude Team"],
    ["enterprise", "Claude Enterprise"],
  ] as const) {
    if (t.startsWith(prefiks)) return navn;
  }
  return `Claude ${raa.charAt(0).toUpperCase()}${raa.slice(1)}`;
}

/** «Plus», «Pro» osv. fra Codex' `planType`. */
export function codexPlan(planType: unknown): string | undefined {
  if (typeof planType !== "string" || !planType.trim()) return undefined;
  const t = planType.toLowerCase();
  if (t === "team" || t === "business") return "Business";
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}`;
}

const ANNEN: Record<Exclude<Agentinnloggingsmetode, "abonnement">, string> = {
  "api-nokkel": "en API-nøkkel",
  token: "en tilgangsnøkkel",
  skyleverandor: "en skyleverandør",
};

/** Tolker utdataene fra `claude auth status --json`. `naa` kan settes i testene. */
export function tolkClaudeStatus(r: { kode: number | null; stdout: string; tidsavbrudd?: boolean; startfeil?: Error }, naa = Date.now()): Innloggingssvar {
  if (r.tidsavbrudd) return { tilstand: "ukjent", advarsler: [], feil: "Claude Code svarte ikke i tide." };
  if (r.startfeil) return { tilstand: "ukjent", advarsler: [], feil: `Claude Code kunne ikke startes (${r.startfeil.message}).` };
  if (r.kode === 1) return { tilstand: "ikke-innlogget", advarsler: [] };
  let j: Record<string, unknown>;
  try {
    const fra = r.stdout.indexOf("{");
    const til = r.stdout.lastIndexOf("}");
    j = JSON.parse(r.stdout.slice(fra, til + 1));
    if (!j || typeof j !== "object" || fra < 0) throw new Error();
  } catch {
    return { tilstand: "ukjent", advarsler: [], feil: "Claude Code ga et svar Leiv ikke forstår." };
  }
  if (r.kode !== 0) return { tilstand: "ukjent", advarsler: [], feil: `Claude Code avsluttet med kode ${r.kode ?? "ukjent"}.` };
  const metode = String(j.authMethod ?? "none");
  if (metode === "none" || j.loggedIn === false) return { tilstand: "ikke-innlogget", advarsler: [] };
  const advarsler: Agentadvarsel[] = [];
  if (metode === "claude.ai") {
    const innlogging: Agentinnlogging = { metode: "abonnement" };
    const plan = claudePlan(j.subscriptionType, j.planTier);
    if (plan) innlogging.plan = plan;
    if (typeof j.email === "string" && j.email) innlogging.epost = j.email;
    if (typeof j.loginExpiresAt === "string" && !Number.isNaN(Date.parse(j.loginExpiresAt))) {
      innlogging.utloper = new Date(j.loginExpiresAt).toISOString();
      const igjen = Date.parse(j.loginExpiresAt) - naa;
      if (igjen <= 0) return { tilstand: "ikke-innlogget", advarsler: [] };
      if (igjen < 14 * 24 * 3_600_000) {
        advarsler.push({ kode: "utloper-snart", melding: `Logg inn på nytt før ${DATO.format(new Date(j.loginExpiresAt))}, ellers stopper planlagte oppgaver.` });
      }
    }
    return { tilstand: "klar", innlogging, advarsler };
  }
  const annen: Agentinnloggingsmetode | null =
    metode === "api_key" || metode === "api_key_helper" ? "api-nokkel" : metode === "oauth_token" ? "token" : metode === "third_party" ? "skyleverandor" : null;
  if (!annen) return { tilstand: "ukjent", advarsler: [], feil: `Claude Code meldte en ukjent innloggingsmetode (${vaskTekst(metode, { maks: 40 })}).` };
  advarsler.push({ kode: "annen-innlogging", melding: `Claude Code er logget inn med ${ANNEN[annen as keyof typeof ANNEN]}, ikke med abonnementet.` });
  return { tilstand: "klar", innlogging: { metode: annen }, advarsler };
}

/** Tolker `codex login status` (teksten står på stderr). Plan og e-post kommer senere fra `account/read`. */
export function tolkCodexStatus(r: { kode: number | null; stdout: string; stderr: string; tidsavbrudd?: boolean; startfeil?: Error }): Innloggingssvar {
  if (r.tidsavbrudd) return { tilstand: "ukjent", advarsler: [], feil: "Codex svarte ikke i tide." };
  if (r.startfeil) return { tilstand: "ukjent", advarsler: [], feil: `Codex kunne ikke startes (${r.startfeil.message}).` };
  const tekst = `${r.stderr}\n${r.stdout}`;
  if (/Error checking login status/i.test(tekst)) return { tilstand: "ukjent", advarsler: [], feil: `Codex kunne ikke sjekke innloggingen: ${vaskTekst(tekst, { maks: 200 })}` };
  if (/Not logged in/i.test(tekst) || r.kode === 1) return { tilstand: "ikke-innlogget", advarsler: [] };
  if (r.kode !== 0) return { tilstand: "ukjent", advarsler: [], feil: `Codex avsluttet med kode ${r.kode ?? "ukjent"}.` };
  if (/Logged in using ChatGPT/i.test(tekst)) return { tilstand: "klar", innlogging: { metode: "abonnement" }, advarsler: [] };
  if (/API key configured/i.test(tekst)) {
    return {
      tilstand: "klar",
      innlogging: { metode: "api-nokkel" },
      advarsler: [{ kode: "annen-innlogging", melding: "Codex er logget inn med en API-nøkkel, ikke med ChatGPT." }],
    };
  }
  if (/access token/i.test(tekst)) return { tilstand: "klar", innlogging: { metode: "token" }, advarsler: [] };
  return { tilstand: "ukjent", advarsler: [], feil: "Codex ga et svar Leiv ikke forstår." };
}

/** Plan og e-post fra app-serverens `account/read {refreshToken:false}` (3 s). Null når det ikke gikk. */
export async function codexKonto(sti: string, kilde: Installasjonskilde): Promise<{ plan?: string; epost?: string } | null> {
  try {
    return await medAppserver(
      sti,
      codexMiljo({ kilde }),
      async (a) => {
        const svar = await a.kall<{ account?: { type?: string; email?: string; planType?: string } | null }>("account/read", { refreshToken: false });
        const konto = svar?.account;
        if (!konto) return null;
        const plan = codexPlan(konto.planType);
        return { ...(plan ? { plan } : {}), ...(typeof konto.email === "string" && konto.email ? { epost: konto.email } : {}) };
      },
      { tidsgrenseMs: TIDSGRENSER.appserverKall },
    );
  } catch {
    return null;
  }
}

export async function claudeInnlogging(sti: string, kilde: Installasjonskilde, innstillinger: Agentinnstillinger): Promise<Innloggingssvar> {
  const env = claudeMiljo({ kilde, brukMiljonokkel: innstillinger.claudeBrukMiljonokkel, git: finnGit()?.portable });
  const r = await kjorProgram(sti, ["auth", "status", "--json"], { env, tidsgrenseMs: TIDSGRENSER.claudeStatus, maksTegn: 100_000 });
  return tolkClaudeStatus(r);
}

export async function codexInnlogging(sti: string, kilde: Installasjonskilde): Promise<Innloggingssvar> {
  const r = await kjorProgram(sti, codexMedGrunnoppsett("login", "status"), { env: codexMiljo({ kilde }), tidsgrenseMs: TIDSGRENSER.codexStatus, maksTegn: 100_000 });
  const svar = tolkCodexStatus(r);
  if (svar.tilstand === "klar" && svar.innlogging?.metode === "abonnement") {
    const konto = await codexKonto(sti, kilde);
    if (konto) svar.innlogging = { ...svar.innlogging, ...konto };
  }
  return svar;
}

/** Advarselen når ANTHROPIC_API_KEY eller ANTHROPIC_AUTH_TOKEN er satt og brukeren ikke har valgt nøkkelen. */
function nokkelIMiljo(innstillinger: Agentinnstillinger): Agentadvarsel | null {
  if (innstillinger.claudeBrukMiljonokkel || !harAnthropicNokkelIMiljo()) return null;
  const navn = CLAUDE_NOKLER.find((n) => process.env[n]) ?? "ANTHROPIC_API_KEY";
  return { kode: "api-nokkel-i-miljo", melding: `${navn} er satt på maskinen. Claude Code bruker abonnementet og ser bort fra nøkkelen.` };
}

/** Hele sjekken: skallmiljøet, programmet, versjonen og innloggingen. */
export async function sjekkAgent(id: AgentId): Promise<Agentstatus> {
  await skallmiljoKlart();
  const innstillinger = lesKonfig().agenter;
  const valg = await finnProgram(id);
  const advarsler: Agentadvarsel[] = [...valg.advarsler];
  if (id === "claude-code") {
    const a = nokkelIMiljo(innstillinger);
    if (a) advarsler.push(a);
  }
  const inst = valg.installasjon;
  if (!inst) {
    return grunnstatus(id, "ma-installeres", {
      handling: "installer",
      advarsler,
      ...(valg.egenVirketIkke ? { feil: `${AGENTNAVN[id]} er installert, men svarer ikke. Leiv kan laste ned sin egen kopi.` } : {}),
    });
  }
  if (inst.kilde === "leiv") {
    const nyeste = lesSjekket(id)?.nyeste;
    if (nyeste) inst.nyeste = nyeste;
  }

  const innlogging = id === "claude-code" ? await claudeInnlogging(inst.sti, inst.kilde, innstillinger) : await codexInnlogging(inst.sti, inst.kilde);
  advarsler.push(...innlogging.advarsler);
  const felles = { installasjon: inst, advarsler, ...(innlogging.innlogging ? { innlogging: innlogging.innlogging } : {}) };

  if (forGammel(id, inst.versjon)) {
    return grunnstatus(id, "trenger-tilsyn", {
      ...felles,
      handling: inst.kilde === "leiv" ? "oppdater" : "installer",
      feil: `${AGENTNAVN[id]} ${inst.versjon} er for gammel for Leiv. Leiv trenger versjon ${MINSTE_VERSJON[id]} eller nyere.`,
    });
  }
  if (innlogging.tilstand === "ukjent") return grunnstatus(id, "ukjent", { ...felles, handling: "sjekk-igjen", feil: innlogging.feil });
  if (innlogging.tilstand === "ikke-innlogget") return grunnstatus(id, "ikke-innlogget", { ...felles, handling: "logg-inn" });

  // Klar. Claude Code virker uten Git på Windows (den bruker da PowerShell, code.claude.com/docs/en/setup), så manglende
  // Git gir bare en advarsel.
  if (id === "claude-code" && process.platform === "win32" && !finnGit()) {
    advarsler.push({ kode: "trenger-git", melding: "Claude Code trenger Git for Windows for å kjøre kommandoer." });
  }
  let handling: Agentstatus["handling"] = null;
  if (inst.kilde === "leiv" && inst.nyeste && sammenlignVersjon(inst.nyeste, inst.versjon) > 0 && !innstillinger.autoOppdater) {
    advarsler.push({ kode: "gammel-versjon", melding: `En nyere versjon finnes (${inst.nyeste}).` });
    handling = "oppdater";
  }
  return grunnstatus(id, "klar", { ...felles, handling });
}
