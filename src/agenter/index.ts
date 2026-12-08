/**
 * Agentmodulen utad: status med bufring, installasjoner og innlogginger
 * som pågår, hendelsen `agenter_endret`, og det ekstern.ts trenger for å starte en tur.
 *
 * Signaturene til `hentAgentstatus`, `listAgentstatus` og `agentModeller` er faste. Modellkatalogen
 * bruker dem til gruppene «Claude-abonnementet» og «ChatGPT-abonnementet».
 *
 * Når `abonnement` er av i bygget (src/bygginnstillinger.ts), avviser installasjon, innlogging og terminalen alt, og
 * rutene (ruter.ts), modellkatalogen og serverstatusen sjekker ikke agentene.
 */
import path from "node:path";
import { lesKonfig } from "../konfig.js";
import type { AgentId, Agentendring, Agenthendelse, Agentmodell, Agentstatus, Enhetskode, Innloggingsside, Agentfremdrift } from "./typer.js";
import { AGENTER } from "./typer.js";
import { grunnstatus, sjekkAgent } from "./status.js";
import {
  AGENTNAVN,
  Agentkopifeil,
  finnGit,
  forGammel,
  installerClaude,
  installerCodex,
  installerGit,
  lesAktiv,
  ryddGamleVersjoner,
  ryddStaging,
  sjekkNyeste,
  taLas,
  trengerDagligSjekk,
} from "./agentkopi.js";
import { loggInnClaude, loggInnCodex, loggUtClaude, loggUtCodex, apneTerminalForClaude, type Innloggingsutfall } from "./innlogging.js";
import { medAppserver } from "./appserver.js";
import { codexMiljo } from "./miljo.js";
import { sammenlignVersjon, vaskTekst } from "./prosess.js";
import { startSkallmiljo } from "./skallmiljo.js";
import { ABONNEMENT_AV, abonnementTillatt } from "../bygginnstillinger.js";
import { vilkarErGodtatt } from "../vilkar.js";

export type { AgentId, Agentstatus } from "./typer.js";

/* ---------- Hendelser ---------- */

const lyttere = new Set<(e: Agentendring) => void>();

/** Lytter på `agenter_endret`. Gir en funksjon som slutter å lytte. */
export function paAgentendring(f: (e: Agentendring) => void): () => void {
  lyttere.add(f);
  return () => lyttere.delete(f);
}

function meldEndring(id: AgentId): void {
  for (const f of lyttere) {
    try {
      f({ type: "agenter_endret", id });
    } catch {}
  }
}

/* ---------- Bufring (60 s) ---------- */

const buffer = new Map<AgentId, { status: Agentstatus; tid: number }>();
const sjekker = new Map<AgentId, Promise<Agentstatus>>();
let generasjon = 0;

/** Tømmer statusbufferen (etter installasjon, innlogging, utlogging, endret innstilling og nytt skallmiljø). */
export function tomStatusbuffer(id?: AgentId): void {
  generasjon++;
  if (id) {
    buffer.delete(id);
    sjekker.delete(id);
  } else {
    buffer.clear();
    sjekker.clear();
  }
}

/** Status uten det som pågår (installasjon eller innlogging). To samtidige sjekker av samme agent deler ett kall. */
async function grunnlag(id: AgentId, maksAlderMs: number): Promise<Agentstatus> {
  const b = buffer.get(id);
  if (b && Date.now() - b.tid <= maksAlderMs) return b.status;
  const pagar = sjekker.get(id);
  if (pagar) return pagar;
  const gen = generasjon;
  const p = (async () => {
    let s: Agentstatus;
    try {
      s = await sjekkAgent(id);
    } catch (e) {
      s = grunnstatus(id, "ukjent", { handling: "sjekk-igjen", feil: `Noe gikk galt: ${vaskTekst(e instanceof Error ? e.message : String(e), { maks: 200 })}` });
    }
    if (gen === generasjon) buffer.set(id, { status: s, tid: Date.now() });
    vurderDagligSjekk(s);
    return s;
  })();
  sjekker.set(id, p);
  try {
    return await p;
  } finally {
    if (sjekker.get(id) === p) sjekker.delete(id);
  }
}

/* ---------- Det som pågår ---------- */

interface Arbeid {
  type: "installasjon" | "innlogging";
  fremdrift?: Agentfremdrift;
  side?: Innloggingsside;
  enhetskode?: Enhetskode;
}
const arbeid = new Map<AgentId, Arbeid>();

function medArbeid(s: Agentstatus): Agentstatus {
  const a = arbeid.get(s.id);
  if (!a) return s;
  if (a.type === "installasjon") return { ...s, tilstand: "installerer", handling: "avbryt", ...(a.fremdrift ? { fremdrift: a.fremdrift } : {}) };
  return {
    ...s,
    tilstand: "logger-inn",
    handling: "avbryt",
    ...(a.side ? { innloggingsside: a.side } : {}),
    ...(a.enhetskode ? { enhetskode: a.enhetskode } : {}),
  };
}

/** Status for én agent, bufret. `maksAlderMs` (standard 60 000) sier hvor gammel en bufret status kan være. */
export async function hentAgentstatus(id: AgentId, valg: { maksAlderMs?: number } = {}): Promise<Agentstatus> {
  return medArbeid(await grunnlag(id, valg.maksAlderMs ?? 60_000));
}

/** Status for alle agentene, i fast rekkefølge (Claude Code, Codex). */
export async function listAgentstatus(valg: { maksAlderMs?: number } = {}): Promise<Agentstatus[]> {
  return Promise.all(AGENTER.map((id) => hentAgentstatus(id, valg)));
}

/**
 * Statusen ekstern.ts bruker før en tur: uten det som pågår, så en oppdatering i bakgrunnen eller en ny innlogging ikke
 * stopper en agent som virker.
 */
export function agentForTur(id: AgentId, maksAlderMs = 60_000): Promise<Agentstatus> {
  return grunnlag(id, maksAlderMs);
}

/* ---------- Programmer i bruk (forrige versjon beholdes for turer som går) ---------- */

const iBruk = new Map<string, number>();

/** Merker at en tur bruker programfila. Gir en funksjon som slipper den. */
export function brukProgram(sti: string): () => void {
  const n = path.resolve(sti);
  iBruk.set(n, (iBruk.get(n) ?? 0) + 1);
  let sluppet = false;
  return () => {
    if (sluppet) return;
    sluppet = true;
    const igjen = (iBruk.get(n) ?? 1) - 1;
    if (igjen <= 0) iBruk.delete(n);
    else iBruk.set(n, igjen);
  };
}

const mappeIBruk = (mappe: string) => [...iBruk.keys()].some((s) => s.startsWith(path.resolve(mappe) + path.sep));

/* ---------- Installasjon ---------- */

type Sender = (h: Agenthendelse) => void;

interface Installasjon {
  abonnenter: Set<Sender>;
  kontroller: AbortController;
  /** Siste steg pågår: installasjonen får fullføre i høyst 5 s når serveren stopper. */
  nesten: boolean;
  bakgrunn: boolean;
  ferdig: Promise<void>;
}
const installasjoner = new Map<AgentId, Installasjon>();

function sendTil(inst: Installasjon, h: Agenthendelse): void {
  for (const f of inst.abonnenter) {
    try {
      f(h);
    } catch {}
  }
}

/** Om noe pågår for agenten som brukeren har startet (ikke en oppdatering i bakgrunnen). */
export function pagarFor(id: AgentId): "installasjon" | "innlogging" | null {
  if (innlogginger.has(id)) return "innlogging";
  const i = installasjoner.get(id);
  return i && !i.bakgrunn ? "installasjon" : null;
}

/** Hva «Installer» skal gjøre: Git (Windows), programmet, eller begge. */
function trengerProgram(s: Agentstatus): boolean {
  const inst = s.installasjon;
  if (!inst) return true;
  if (forGammel(s.id, inst.versjon)) return true;
  if (inst.kilde === "leiv" && inst.nyeste && sammenlignVersjon(inst.nyeste, inst.versjon) > 0) return true;
  return false;
}

async function kjorInstallasjon(id: AgentId, inst: Installasjon, slipp: () => void): Promise<void> {
  const { signal } = inst.kontroller;
  const ved = (f: Agentfremdrift) => {
    if (!inst.bakgrunn) arbeid.set(id, { type: "installasjon", fremdrift: f });
    sendTil(inst, { type: "fremdrift", fremdrift: f });
  };
  try {
    ryddStaging(id);
    const for_ = await grunnlag(id, 60_000);
    // Git for Windows hentes bare når brukeren selv har bedt om installasjonen, aldri i den daglige sjekken i bakgrunnen.
    // Mangler Git, viser Kontoer det (advarselen «trenger-git»).
    if (id === "claude-code" && process.platform === "win32" && !inst.bakgrunn && !finnGit()) {
      // Claude Code virker uten Git (PowerShell), så en feil her stopper ikke installasjonen.
      try {
        await installerGit({ signal, ved });
      } catch (e) {
        if (signal.aborted) throw e;
        ved({ steg: "git", tekst: `Git for Windows ble ikke installert: ${e instanceof Error ? e.message : String(e)}` });
      }
    }
    if (inst.bakgrunn || trengerProgram(for_)) {
      const installer = id === "claude-code" ? installerClaude : installerCodex;
      await installer({ signal, ved, nesten: (ja) => (inst.nesten = ja) });
    }
    arbeid.delete(id);
    tomStatusbuffer(id);
    const agent = await hentAgentstatus(id, { maksAlderMs: 0 });
    sendTil(inst, { type: "ferdig", agent });
    try {
      ryddGamleVersjoner(id, mappeIBruk);
    } catch {}
  } catch (e) {
    arbeid.delete(id);
    tomStatusbuffer(id);
    const agent = await hentAgentstatus(id, { maksAlderMs: 0 }).catch(() => undefined);
    if (signal.aborted) sendTil(inst, { type: "avbrutt", ...(agent ? { agent } : {}) });
    else if (e instanceof Agentkopifeil) sendTil(inst, { type: "feil", kode: e.kode, melding: e.message, ...(agent ? { agent } : {}) });
    else sendTil(inst, { type: "feil", kode: "ukjent", melding: `Noe gikk galt: ${vaskTekst(e instanceof Error ? e.message : String(e), { maks: 200 })}`, ...(agent ? { agent } : {}) });
  } finally {
    slipp();
    ryddStaging(id);
    installasjoner.delete(id);
    arbeid.delete(id);
    meldEndring(id);
  }
}

/**
 * Starter en installasjon, eller følger den som pågår (en annen fane får samme fremdrift). `send` får hendelsene.
 * Gir `ferdig` (når installasjonen er over) og `avmeld` (strømmen er lukket; installasjonen fortsetter).
 */
export function folgInstallasjon(id: AgentId, send: Sender, valg: { bakgrunn?: boolean } = {}): { ferdig: Promise<void>; avmeld: () => void } {
  if (!abonnementTillatt()) {
    send({ type: "feil", kode: "abonnement-av", melding: ABONNEMENT_AV });
    return { ferdig: Promise.resolve(), avmeld: () => {} };
  }
  const finnes = installasjoner.get(id);
  if (finnes) {
    if (!valg.bakgrunn && finnes.bakgrunn) {
      finnes.bakgrunn = false;
      arbeid.set(id, { type: "installasjon" });
      meldEndring(id);
    }
    finnes.abonnenter.add(send);
    return { ferdig: finnes.ferdig, avmeld: () => finnes.abonnenter.delete(send) };
  }
  const slipp = taLas(id);
  if (!slipp) {
    send({ type: "feil", kode: "opptatt", melding: "En installasjon eller innlogging pågår allerede." });
    return { ferdig: Promise.resolve(), avmeld: () => {} };
  }
  const inst: Installasjon = { abonnenter: new Set([send]), kontroller: new AbortController(), nesten: false, bakgrunn: Boolean(valg.bakgrunn), ferdig: Promise.resolve() };
  installasjoner.set(id, inst);
  if (!inst.bakgrunn) arbeid.set(id, { type: "installasjon" });
  meldEndring(id);
  inst.ferdig = kjorInstallasjon(id, inst, slipp);
  return { ferdig: inst.ferdig, avmeld: () => inst.abonnenter.delete(send) };
}

/* ---------- Daglig oppdatering av Leivs kopi ---------- */

const dagligSjekk = new Set<AgentId>();

function vurderDagligSjekk(s: Agentstatus): void {
  if (s.installasjon?.kilde !== "leiv" || dagligSjekk.has(s.id) || installasjoner.has(s.id)) return;
  // Ingen oppslag på nettet før brukervilkårene er godtatt. Sjekken kjører ved første status etter godkjenningen.
  if (!vilkarErGodtatt()) return;
  if (!lesKonfig().agenter.autoOppdater || !trengerDagligSjekk(s.id)) return;
  dagligSjekk.add(s.id);
  void (async () => {
    try {
      const nyeste = await sjekkNyeste(s.id, AbortSignal.timeout(60_000));
      if (sammenlignVersjon(nyeste, s.installasjon!.versjon) > 0 && !installasjoner.has(s.id)) {
        folgInstallasjon(s.id, () => {}, { bakgrunn: true });
      }
      try {
        ryddGamleVersjoner(s.id, mappeIBruk);
      } catch {}
    } catch {
    } finally {
      dagligSjekk.delete(s.id);
    }
  })();
}

/* ---------- Innlogging ---------- */

interface Innlogging {
  kontroller: AbortController;
  ferdig: Promise<void>;
}
const innlogginger = new Map<AgentId, Innlogging>();

export type Innloggingsstart =
  | { ok: true; ferdig: Promise<void>; avbryt: () => void }
  | { ok: false; status: number; feil: string; kode: "opptatt" | "ikke-installert" | "abonnement-av" };

/**
 * Starter innloggingen i leverandørens flyt. Bare én innlogging per agent om gangen (for Codex betyr det én i hele
 * Leiv, siden `codex login` bruker port 1455). `send` får hendelsene, og strømmen slutter med `ferdig`, `feil` eller
 * `avbrutt`.
 */
export async function startInnlogging(id: AgentId, metode: "nettleser" | "enhetskode", send: Sender): Promise<Innloggingsstart> {
  if (!abonnementTillatt()) return { ok: false, status: 403, feil: ABONNEMENT_AV, kode: "abonnement-av" };
  if (innlogginger.has(id) || pagarFor(id) === "installasjon") {
    return { ok: false, status: 409, feil: "En installasjon eller innlogging pågår allerede.", kode: "opptatt" };
  }
  const for_ = await grunnlag(id, 60_000);
  const inst = for_.installasjon;
  if (!inst) return { ok: false, status: 400, feil: `${AGENTNAVN[id]} er ikke installert.`, kode: "ikke-installert" };
  if (innlogginger.has(id)) return { ok: false, status: 409, feil: "En installasjon eller innlogging pågår allerede.", kode: "opptatt" };
  const kontroller = new AbortController();
  const a: Arbeid = { type: "innlogging" };
  arbeid.set(id, a);
  const innlogging: Innlogging = { kontroller, ferdig: Promise.resolve() };
  innlogginger.set(id, innlogging);
  send({ type: "status", agent: medArbeid(for_) });
  meldEndring(id);
  const side = (s: Innloggingsside) => {
    a.side = s;
    send({ type: "innloggingsside", side: s });
  };
  const enhetskode = (e: Enhetskode) => {
    a.enhetskode = e;
    send({ type: "enhetskode", enhetskode: e });
  };
  innlogging.ferdig = (async () => {
    let utfall: Innloggingsutfall;
    try {
      const innstillinger = lesKonfig().agenter;
      utfall =
        id === "claude-code"
          ? await loggInnClaude({ sti: inst.sti, kilde: inst.kilde, signal: kontroller.signal, side, brukMiljonokkel: innstillinger.claudeBrukMiljonokkel, git: finnGit()?.portable })
          : await loggInnCodex({ sti: inst.sti, kilde: inst.kilde, signal: kontroller.signal, side, enhetskode, metode });
    } catch (e) {
      utfall = { type: "feil", kode: "ukjent", melding: `Noe gikk galt: ${vaskTekst(e instanceof Error ? e.message : String(e), { maks: 200 })}` };
    }
    arbeid.delete(id);
    tomStatusbuffer(id);
    const agent = await hentAgentstatus(id, { maksAlderMs: 0 }).catch(() => undefined);
    if (utfall.type === "ferdig" && agent) send({ type: "ferdig", agent });
    else if (utfall.type === "feil") send({ type: "feil", kode: utfall.kode, melding: utfall.melding, ...(agent ? { agent } : {}) });
    else send({ type: "avbrutt", ...(agent ? { agent } : {}) });
    innlogginger.delete(id);
    meldEndring(id);
  })();
  return { ok: true, ferdig: innlogging.ferdig, avbryt: () => kontroller.abort() };
}

/** Avbryter innlogging eller installasjon som pågår for agenten. */
export function avbrytAgent(id: AgentId): void {
  innlogginger.get(id)?.kontroller.abort();
  const i = installasjoner.get(id);
  if (i && !i.bakgrunn) i.kontroller.abort();
}

/* ---------- Utlogging ---------- */

export async function loggUtAgent(id: AgentId): Promise<Agentstatus> {
  const s = await grunnlag(id, 60_000);
  const inst = s.installasjon;
  if (!inst) throw Object.assign(new Error(`${AGENTNAVN[id]} er ikke installert.`), { status: 400 });
  const innstillinger = lesKonfig().agenter;
  try {
    if (id === "claude-code") await loggUtClaude(inst.sti, inst.kilde, { brukMiljonokkel: innstillinger.claudeBrukMiljonokkel, git: finnGit()?.portable });
    else await loggUtCodex(inst.sti, inst.kilde);
  } finally {
    tomStatusbuffer(id);
    meldEndring(id);
  }
  return hentAgentstatus(id, { maksAlderMs: 0 });
}

/** Reserven for Claude Code: et terminalvindu med `claude auth login`. */
export async function apneClaudeTerminal(): Promise<void> {
  if (!abonnementTillatt()) throw Object.assign(new Error(ABONNEMENT_AV), { status: 403 });
  const s = await grunnlag("claude-code", 60_000);
  if (!s.installasjon) throw Object.assign(new Error("Claude Code er ikke installert."), { status: 400 });
  await apneTerminalForClaude(s.installasjon.sti, s.installasjon.kilde, { brukMiljonokkel: lesKonfig().agenter.claudeBrukMiljonokkel, git: finnGit()?.portable });
}

/* ---------- Modellene til Codex-kontoen ---------- */

const modellbuffer = new Map<AgentId, { tid: number; modeller: Agentmodell[] | null }>();

/**
 * Modellene agenten selv melder at kontoen har, eller null når agenten ikke kan liste dem (Claude Code), ikke er
 * innlogget, eller ikke svarte innen 3 sekunder. Bufres i 10 minutter.
 */
export async function agentModeller(id: AgentId): Promise<Agentmodell[] | null> {
  if (id !== "codex") return null;
  const b = modellbuffer.get(id);
  if (b && Date.now() - b.tid < 10 * 60_000) return b.modeller;
  const s = await agentForTur(id);
  if (s.tilstand !== "klar" || !s.installasjon) return null;
  const inst = s.installasjon;
  let modeller: Agentmodell[] | null = null;
  try {
    modeller = await medAppserver(
      inst.sti,
      codexMiljo({ kilde: inst.kilde }),
      async (a) => {
        const svar = await a.kall<{ data?: unknown[]; models?: unknown[] }>("model/list", {});
        const liste = (Array.isArray(svar?.data) ? svar.data : Array.isArray(svar?.models) ? svar.models : []) as Record<string, unknown>[];
        return liste
          .filter((m) => m && typeof m === "object" && m.hidden !== true)
          .map((m) => {
            const modell = String(m.model ?? m.id ?? "");
            return { modell, navn: String(m.displayName ?? m.display_name ?? modell), ...(m.isDefault === true || m.is_default === true ? { standard: true } : {}) };
          })
          .filter((m) => m.modell);
      },
      { tidsgrenseMs: 3_000 },
    );
  } catch {
    modeller = null;
  }
  modellbuffer.set(id, { tid: Date.now(), modeller });
  return modeller;
}

/* ---------- Oppstart og stopp ---------- */

/** Henter skallmiljøet (uten å vente). Når PATH endrer seg, tømmes bufferen og grensesnittet får beskjed. */
export function startAgenter(): void {
  void startSkallmiljo(() => {
    tomStatusbuffer();
    for (const id of AGENTER) meldEndring(id);
  });
}

/**
 * Avbryter innlogginger, lar en installasjon som er nesten ferdig fullføre i høyst 5 s, rydder staging og venter på
 * prosessene.
 */
export async function stoppAgenter(): Promise<void> {
  for (const i of innlogginger.values()) i.kontroller.abort();
  const venter: Promise<unknown>[] = [...[...innlogginger.values()].map((i) => i.ferdig)];
  for (const i of installasjoner.values()) {
    if (!i.nesten) i.kontroller.abort();
    venter.push(
      Promise.race([
        i.ferdig,
        new Promise<void>((r) =>
          setTimeout(() => {
            i.kontroller.abort();
            r();
          }, 5_000),
        ),
      ]),
    );
  }
  const egne = [...installasjoner.keys()];
  await Promise.race([Promise.all(venter), new Promise((r) => setTimeout(r, 8_000))]);
  // Staging ryddes bare for installasjoner denne prosessen hadde (en annen Leiv-prosess kan ha låsen for sin).
  for (const id of egne) ryddStaging(id);
}

/** Leivs aktive kopi (for detaljer i grensesnittet og testene). */
export { lesAktiv };
