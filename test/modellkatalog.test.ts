/**
 * Modellkatalogen: lab-gjenkjenning, id-er, eldre versjoner, kobling av eldre
 * oppsett, valg av modell, favoritter, og velgerens rene hjelpere (gruppering, rekkefølge, «Ny» og søk).
 * Ingen nett: `fetch` er byttet ut, og agentstatusen er falsk.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// Claude Code og Codex på: som i et privat testbygg (src/bygginnstillinger.ts). Standarden er av.
process.env.LEIV_ABONNEMENT = "paa";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-katalog-"));
process.env.LEIV_HJEM = hjem;
// Egen hjemmemappe, så standardmappen ~/Leiv (som serveren og lagringen lager) ikke havner i den ekte.
const brukerhjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-katalog-hjem-"));
process.env.HOME = brukerhjem;
process.env.USERPROFILE = brukerhjem;
process.on("exit", () => fs.rmSync(brukerhjem, { recursive: true, force: true }));
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.OLLAMA_HOST = "127.0.0.1:11434";
for (const n of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN", "OPENAI_API_KEY", "GEMINI_API_KEY", "MISTRAL_API_KEY", "OPENROUTER_API_KEY"]) delete process.env[n];

// Ingen forespørsel går ut av testen: Ollama svarer med to modeller, alt annet er «ingen kontakt».
const forespurt: string[] = [];
globalThis.fetch = (async (inn: string | URL | Request, init?: RequestInit) => {
  const url = String(inn instanceof Request ? inn.url : inn);
  forespurt.push(url);
  if (url === "http://127.0.0.1:11434/api/tags") {
    return Response.json({
      models: [
        { name: "qwen3:1.7b", details: { context_length: 40960 }, capabilities: ["completion", "tools"] },
        { name: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M", details: { context_length: 131072 }, capabilities: ["completion", "vision"] },
        { name: "nomic-embed-text:latest", capabilities: ["embedding"] },
        { name: "modell:8b-cloud", capabilities: ["completion"] },
        { name: "alternativ:latest", capabilities: ["completion"], digest: "alias" },
      ],
    });
  }
  if (url === "http://127.0.0.1:11434/api/show" && JSON.parse(String(init?.body)).model === "alternativ:latest") {
    return Response.json({ capabilities: ["completion"], remote_host: "https://modell.example", remote_model: "modell" });
  }
  throw new TypeError("fetch failed");
}) as typeof fetch;

const kat = await import("../src/modellkatalog.ts");
const { lesKonfig, lagreKonfig, standardKonfig } = await import("../src/konfig.ts");
const ui = await import("../ui/src/modellkatalog.ts");
type Agentstatus = import("../src/agenter/typer.ts").Agentstatus;

const agent = (id: "claude-code" | "codex", tilstand: Agentstatus["tilstand"]): Agentstatus => ({
  id,
  navn: id === "codex" ? "Codex" : "Claude Code",
  konto: id === "codex" ? "ChatGPT" : "Claude",
  tilstand,
  handling: tilstand === "ma-installeres" ? "installer" : tilstand === "ikke-innlogget" ? "logg-inn" : null,
  advarsler: [],
  sjekket: new Date().toISOString(),
});

let agenter: Agentstatus[] = [agent("claude-code", "klar"), agent("codex", "ma-installeres")];
const hendelser: unknown[] = [];
const katalog = kat.lagModellkatalog({
  sendHendelse: (h) => hendelser.push(h),
  agenter: { liste: async () => agenter, modeller: async () => null },
  ventMs: { vanlig: 300, frisk: 600 },
  // Som kanBliStandard, men med den falske agentstatusen: abonnementene virker bare når agenten er «klar».
  kanBliStandard: async (m) => {
    if (m.type !== "claude-code" && m.type !== "codex") return { tilgjengelig: true };
    const a = agenter.find((x) => x.id === m.type);
    return a?.tilstand === "klar" ? { tilgjengelig: true, agent: m.type } : { tilgjengelig: false, agent: m.type, grunn: `${a?.navn ?? m.type} er ikke logget inn.` };
  },
});

/** Kaller ruten slik server.ts gjør, og gir status og JSON tilbake. */
async function kall(metode: string, sti: string, kropp: Record<string, unknown> = {}): Promise<{ status: number; data: any }> {
  const url = new URL(`http://127.0.0.1${sti}`);
  const del = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  let svar = { status: 0, data: undefined as any };
  await katalog.rute({ metode, del, url, kropp, req: {} as any, res: {} as any }, { json: (status, data) => void (svar = { status, data }), sse: () => () => {}, sendHendelse: () => {} });
  return svar;
}

test.after(async () => {
  await katalog.stopp();
  fs.rmSync(hjem, { recursive: true, force: true });
});

test("labFor kjenner igjen laben fra id og navn, og OpenRouter-prefikset først", () => {
  const lab = (modell: string, navn = "", t?: Parameters<typeof kat.labFor>[1]) => kat.labFor({ modell, navn }, t);
  assert.equal(lab("claude-opus-5-5"), "anthropic");
  assert.equal(lab("gpt-6.2-sol"), "openai");
  assert.equal(lab("o3-mini"), "openai");
  assert.equal(lab("gemini-4-hydrogen"), "google");
  assert.equal(lab("gemma3:4b"), "google");
  assert.equal(lab("mistral-small-latest"), "mistral");
  assert.equal(lab("devstral:24b"), "mistral");
  assert.equal(lab("llama3.1:8b"), "meta");
  assert.equal(lab("qwen3:1.7b"), "qwen");
  assert.equal(lab("deepseek-r1:7b"), "deepseek");
  assert.equal(lab("grok-4"), "xai");
  assert.equal(lab("kimi-k2"), "moonshot");
  assert.equal(lab("glm-4.6"), "zhipu");
  assert.equal(lab("phi4:14b"), "microsoft");
  assert.equal(lab("nemotron-mini"), "nvidia");
  assert.equal(lab("command-r7b"), "cohere");
  assert.equal(lab("granite3.3:8b"), "ibm");
  assert.equal(lab("minimax-m2"), "minimax");
  assert.equal(lab("hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M"), "nb");
  assert.equal(lab("noe-helt-ukjent"), "annen");
  // OpenRouter: prefikset vinner over navnet.
  assert.equal(lab("anthropic/claude-opus-5.5", "Claude Opus 5.5", "openrouter"), "anthropic");
  assert.equal(lab("google/gemma-3-27b-it", "Gemma 3 27B", "openrouter"), "google");
  assert.equal(lab("meta-llama/llama-4", "", "openrouter"), "meta");
  assert.equal(lab("~anthropic/claude-sonnet-latest", "", "openrouter"), "anthropic");
  assert.equal(lab("z-ai/glm-5", "", "openrouter"), "zhipu");
  assert.equal(lab("x-ai/grok-4.7", "", "openrouter"), "xai");
});

test("modellId er den samme hver gang, uten «/», og skiller tilbydere", () => {
  const a = kat.modellIdFor("openrouter", "qwen/qwen3-coder:free");
  assert.equal(a, kat.modellIdFor("openrouter", "qwen/qwen3-coder:free"));
  assert.match(a, /^k-openrouter-qwen-qwen3-coder-free-[0-9a-f]{6}$/);
  assert.ok(!a.includes("/"));
  assert.notEqual(kat.modellIdFor("ollama", "qwen3:1.7b"), kat.modellIdFor("openrouter", "qwen3:1.7b"));
  assert.match(kat.modellIdFor("claude-abonnement", ""), /^k-claude-abonnement-standard-[0-9a-f]{6}$/);
});

test("serie og versjon: størrelser og datoer er ikke versjoner", () => {
  assert.deepEqual(kat.serieOgVersjon("Claude Opus 5.5"), { serie: "claude opus #", versjon: [5, 5] });
  assert.deepEqual(kat.serieOgVersjon("GPT-6.2 Sol"), { serie: "gpt-# sol", versjon: [6, 2] });
  assert.deepEqual(kat.serieOgVersjon("Qwen3 Coder 480B A35B")?.versjon, [3]);
  assert.deepEqual(kat.serieOgVersjon("Anthropic: Claude Haiku 5.5 (free)"), { serie: "claude haiku #", versjon: [5, 5] });
  assert.equal(kat.serieOgVersjon("Mistral Medium 2508"), null);
  assert.equal(kat.serieOgVersjon("Llama 70B"), null);
});

test("eldre: en nyere versjon i samme serie hos samme tilbyder", () => {
  const m = (tilbyder: "anthropic" | "openrouter", navn: string) => ({ nokkel: `${tilbyder}/${navn}`, tilbyder, modell: navn, navn, lab: "anthropic" as const, verktoy: true });
  const liste = [m("anthropic", "Claude Opus 5"), m("anthropic", "Claude Opus 5.5"), m("anthropic", "Claude Sonnet 4.6"), m("anthropic", "Claude Sonnet 5.5"), m("anthropic", "Claude Haiku 5.5"), m("openrouter", "Claude Opus 5")];
  kat.merkEldre(liste);
  assert.deepEqual(
    liste.filter((x) => x.eldre).map((x) => `${x.tilbyder}:${x.navn}`),
    ["anthropic:Claude Opus 5", "anthropic:Claude Sonnet 4.6"],
  );
});

test("eldre oppsett uten tilbyder knyttes til riktig tilbyder", () => {
  const t = (m: Partial<Parameters<typeof kat.tilbyderFor>[0]>) => kat.tilbyderFor({ id: "x", navn: "x", type: "openai-kompatibel", ...m });
  assert.equal(t({ type: "claude-code" }), "claude-abonnement");
  assert.equal(t({ type: "codex" }), "chatgpt-abonnement");
  assert.equal(t({ type: "anthropic" }), "anthropic");
  assert.equal(t({ type: "openai" }), "openai");
  assert.equal(t({ type: "ollama", modell: "qwen3:1.7b" }), "ollama");
  assert.equal(t({ type: "ollama", modell: "hf.co/NbAiLab/borealis-27b-gguf:Q4_K_M" }), "borealis");
  assert.equal(t({ baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai" }), "gemini");
  assert.equal(t({ baseUrl: "https://api.mistral.ai/v1" }), "mistral");
  assert.equal(t({ baseUrl: "https://openrouter.ai/api/v1" }), "openrouter");
  // Porten alene gjør ikke et eget endepunkt til LM Studio. Modeller fra modellvelgeren har tilbyderen satt.
  assert.equal(t({ baseUrl: "http://127.0.0.1:1234/v1" }), "egendefinert");
  assert.equal(t({ baseUrl: "http://localhost:1234/v1" }), "egendefinert");
  assert.equal(t({ tilbyder: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1" }), "lmstudio");
  assert.equal(t({ baseUrl: "http://127.0.0.1:8000/v1" }), "egendefinert");
  assert.equal(t({ tilbyder: "gemini", baseUrl: "http://127.0.0.1:1234/v1" }), "gemini");
});

test("katalogen: grupper, tilstand fra agentene og lokale modeller fra Ollama", async () => {
  const k = standardKonfig();
  k.modeller = [
    { id: "claude", navn: "Claude (abonnement)", type: "claude-code" },
    { id: "borealis", navn: "NB Borealis 4B (lokal)", type: "ollama", modell: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M" },
    { id: "gammel-openai", navn: "OpenAI API – gpt-5", type: "openai", modell: "gpt-5", baseUrl: "https://api.openai.com/v1", apiNokkelEnv: "OPENAI_API_KEY" },
  ];
  k.standardModell = "claude";
  k.modellkatalog.offentligeOppslag = false;
  lagreKonfig(k);
  const { status, data } = await kall("GET", "/api/modellkatalog");
  assert.equal(status, 200);
  const t = (id: string) => data.tilbydere.find((x: { id: string }) => x.id === id);
  assert.equal(t("claude-abonnement").tilgjengelig, true);
  assert.equal(t("chatgpt-abonnement").handling, "installer");
  assert.equal(t("chatgpt-abonnement").merknad, "Må installeres");
  assert.equal(t("gemini").handling, "legg-til-nokkel");
  assert.equal(t("gemini").merknad, "Mangler nøkkel");
  assert.equal(t("ollama").tilgjengelig, true);
  assert.equal(t("borealis").tilgjengelig, true);
  // Den gamle Claude-modellen uten modellnavn er standardmodellen hos tilbyderen (Opus 5.5).
  const opus = data.modeller.find((m: { nokkel: string }) => m.nokkel === "claude-abonnement/claude-opus-5-5");
  assert.equal(opus.modellId, "claude");
  assert.equal(opus.lab, "anthropic");
  // Ollama: qwen under Ollama, Borealis under NB Borealis, innbyggingsmodellen er ikke med.
  const ollama = data.modeller.filter((m: { tilbyder: string }) => m.tilbyder === "ollama").map((m: { modell: string }) => m.modell);
  assert.deepEqual(ollama, ["qwen3:1.7b"]);
  const borealis = data.modeller.filter((m: { tilbyder: string }) => m.tilbyder === "borealis");
  assert.equal(borealis.length, 1);
  assert.equal(borealis[0].modellId, "borealis");
  assert.equal(borealis[0].navn, "NB Borealis 4B");
  // En lagt til modell som ikke står i den faste listen, får sin egen rad.
  const gpt5 = data.modeller.find((m: { modellId?: string }) => m.modellId === "gammel-openai");
  assert.equal(gpt5.tilbyder, "openai");
  assert.equal(gpt5.navn, "OpenAI API – gpt-5");
  // Uten nøkler og uten offentlige oppslag spørres bare Ollama og LM Studio på maskinen.
  assert.ok(forespurt.every((u) => new URL(u).hostname === "127.0.0.1"), forespurt.join(", "));
});

test("velg: legger til modellen én gang, setter standard når ingen er satt, og avviser ukjente", async () => {
  const k = standardKonfig();
  lagreKonfig(k);
  const forste = await kall("POST", "/api/modellkatalog/velg", { tilbyder: "ollama", modell: "qwen3:1.7b" });
  assert.equal(forste.status, 200);
  assert.equal(forste.data.modellId, kat.modellIdFor("ollama", "qwen3:1.7b"));
  assert.equal(forste.data.konfig.standardModell, forste.data.modellId);
  const lagt = forste.data.konfig.modeller[0];
  assert.deepEqual(lagt, { id: forste.data.modellId, navn: "Qwen3 1.7B (lokal)", tilbyder: "ollama", type: "ollama", modell: "qwen3:1.7b" });

  const igjen = await kall("POST", "/api/modellkatalog/velg", { tilbyder: "ollama", modell: "qwen3:1.7b" });
  assert.equal(igjen.data.modellId, forste.data.modellId);
  assert.equal(lesKonfig().modeller.length, 1);

  // Tilbyderens standardmodell når modellen mangler. Standarden flyttes bare når det bes om det.
  const claude = await kall("POST", "/api/modellkatalog/velg", { tilbyder: "claude-abonnement" });
  assert.equal(claude.status, 200);
  const cm = lesKonfig().modeller.find((m) => m.id === claude.data.modellId)!;
  assert.equal(cm.type, "claude-code");
  assert.equal(cm.modell, "claude-opus-5-5");
  assert.equal(cm.navn, "Claude Opus 5.5 (abonnement)");
  assert.equal(lesKonfig().standardModell, forste.data.modellId);
  const std = await kall("POST", "/api/modellkatalog/velg", { tilbyder: "claude-abonnement", standard: true });
  assert.equal(std.data.konfig.standardModell, claude.data.modellId);

  // En API-modell får tilbyderens adresse og miljøvariabel, men ingen nøkkel på modellen.
  const gem = await kall("POST", "/api/modellkatalog/velg", { tilbyder: "gemini", modell: "gemini-4-hydrogen" });
  const gm = lesKonfig().modeller.find((m) => m.id === gem.data.modellId)!;
  assert.equal(gm.type, "openai-kompatibel");
  assert.equal(gm.baseUrl, "https://generativelanguage.googleapis.com/v1beta/openai");
  assert.equal(gm.apiNokkelEnv, "GEMINI_API_KEY");
  assert.equal(gm.harLagretNokkel, undefined);

  assert.equal((await kall("POST", "/api/modellkatalog/velg", { tilbyder: "ollama", modell: "finnes-ikke" })).status, 400);
  assert.equal((await kall("POST", "/api/modellkatalog/velg", { tilbyder: "noe-annet" })).status, 400);
  assert.equal((await kall("POST", "/api/modellkatalog/velg", { tilbyder: "egendefinert" })).status, 400);
});

test("velg: en modell som ikke virker nå, blir ikke standard (409 med norsk grunn), men legges til", async () => {
  const forrige = agenter;
  try {
    agenter = [agent("claude-code", "ikke-innlogget"), agent("codex", "ma-installeres")];
    // Uten standard fra før: modellen legges til, men blir ikke standard.
    lagreKonfig(standardKonfig());
    const uten = await kall("POST", "/api/modellkatalog/velg", { tilbyder: "claude-abonnement" });
    assert.equal(uten.status, 200);
    assert.ok(lesKonfig().modeller.some((m) => m.id === uten.data.modellId), "modellen er lagt til");
    assert.equal(lesKonfig().standardModell, undefined, "en modell som ikke virker, blir ikke standard av seg selv");

    // En virkende standard byttes ikke ut med en som ikke virker.
    const qwen = await kall("POST", "/api/modellkatalog/velg", { tilbyder: "ollama", modell: "qwen3:1.7b" });
    assert.equal(lesKonfig().standardModell, qwen.data.modellId);
    const std = await kall("POST", "/api/modellkatalog/velg", { tilbyder: "claude-abonnement", standard: true });
    assert.equal(std.status, 409);
    assert.equal(std.data.kode, "utilgjengelig");
    assert.equal(std.data.agent, "claude-code");
    assert.equal(std.data.feil, "Claude Opus 5.5 (abonnement) kan ikke være standard ennå. Claude Code er ikke logget inn.");
    assert.equal(std.data.modellId, uten.data.modellId, "svaret sier hvilken modell som ble lagt til");
    assert.equal(lesKonfig().standardModell, qwen.data.modellId, "standarden er uendret");
    assert.equal(lesKonfig().modeller.filter((m) => m.id === uten.data.modellId).length, 1);

    // Når Claude Code er logget inn, går det.
    agenter = [agent("claude-code", "klar"), agent("codex", "ma-installeres")];
    const igjen = await kall("POST", "/api/modellkatalog/velg", { tilbyder: "claude-abonnement", standard: true });
    assert.equal(igjen.status, 200);
    assert.equal(lesKonfig().standardModell, uten.data.modellId);
  } finally {
    agenter = forrige;
  }
});

test("velg uten testkrok: katalogen avgjør når tilbyderen virker, ellers kanBliStandard (API uten nøkkel gir 409)", async () => {
  const ekte = kat.lagModellkatalog({ sendHendelse: () => {}, agenter: { liste: async () => agenter, modeller: async () => null }, ventMs: { vanlig: 300, frisk: 600 } });
  const kallEkte = async (kropp: Record<string, unknown>) => {
    const url = new URL("http://127.0.0.1/api/modellkatalog/velg");
    let svar = { status: 0, data: undefined as any };
    await ekte.rute({ metode: "POST", del: ["api", "modellkatalog", "velg"], url, kropp, req: {} as any, res: {} as any }, { json: (status, data) => void (svar = { status, data }), sse: () => () => {}, sendHendelse: () => {} });
    return svar;
  };
  try {
    lagreKonfig(standardKonfig());
    const qwen = await kallEkte({ tilbyder: "ollama", modell: "qwen3:1.7b", standard: true });
    assert.equal(qwen.status, 200);
    assert.equal(lesKonfig().standardModell, qwen.data.modellId);
    const gemini = await kallEkte({ tilbyder: "gemini", modell: "gemini-4-hydrogen", standard: true });
    assert.equal(gemini.status, 409);
    assert.equal(gemini.data.kode, "utilgjengelig");
    assert.match(gemini.data.feil, /^Gemini .*kan ikke være standard ennå\. .*mangler API-nøkkel\.$/);
    assert.equal(lesKonfig().standardModell, qwen.data.modellId);
    assert.ok(lesKonfig().modeller.some((m) => m.id === gemini.data.modellId), "lagt til likevel");
  } finally {
    await ekte.stopp();
  }
});

test("favoritter lagres i konfig og leses tilbake i katalogen", async () => {
  const pa = await kall("POST", "/api/modellkatalog/favoritt", { nokkel: "ollama/qwen3:1.7b", favoritt: true });
  assert.deepEqual(pa.data.favoritter, ["ollama/qwen3:1.7b"]);
  await kall("POST", "/api/modellkatalog/favoritt", { nokkel: "claude-abonnement/claude-opus-5-5", favoritt: true });
  assert.deepEqual(lesKonfig().modellkatalog.favoritter, ["ollama/qwen3:1.7b", "claude-abonnement/claude-opus-5-5"]);
  const av = await kall("POST", "/api/modellkatalog/favoritt", { nokkel: "ollama/qwen3:1.7b", favoritt: false });
  assert.deepEqual(av.data.favoritter, ["claude-abonnement/claude-opus-5-5"]);
  assert.deepEqual((await kall("GET", "/api/modellkatalog")).data.favoritter, ["claude-abonnement/claude-opus-5-5"]);
  assert.equal((await kall("POST", "/api/modellkatalog/favoritt", { nokkel: 3, favoritt: true })).status, 400);
});

test("«Tilkoblet» bare når agenten er klar: ikke innlogget og ukjent gir handling, ikke tilgang", async () => {
  agenter = [agent("claude-code", "ikke-innlogget"), agent("codex", "ukjent")];
  const { data } = await kall("GET", "/api/modellkatalog?frisk=1");
  const t = (id: string) => data.tilbydere.find((x: { id: string }) => x.id === id);
  assert.equal(t("claude-abonnement").tilgjengelig, false);
  assert.equal(t("claude-abonnement").handling, "logg-inn");
  assert.equal(t("chatgpt-abonnement").tilgjengelig, false);
  assert.equal(t("chatgpt-abonnement").handling, "sjekk-igjen");
  agenter = [agent("claude-code", "klar"), agent("codex", "ma-installeres")];
});

/* ---------- Velgerens rene hjelpere (ui/src/modellkatalog.ts) ---------- */

type Tilbyder = import("../ui/src/modellkatalog.ts").Tilbyder;
type Katalogmodell = import("../ui/src/modellkatalog.ts").Katalogmodell;
const tb = (id: Tilbyder["id"], type: Tilbyder["type"], tilgjengelig: boolean, ekstra: Partial<Tilbyder> = {}): Tilbyder => ({
  id, navn: id, under: "", type, ikon: "annen", lokal: type === "lokal", mottaker: "", tilgjengelig, handling: tilgjengelig ? null : "legg-til-nokkel", kilde: "fast", antall: 0, ...ekstra,
});
const km = (tilbyder: Tilbyder["id"], modell: string, ekstra: Partial<Katalogmodell> = {}): Katalogmodell => ({ nokkel: `${tilbyder}/${modell}`, tilbyder, modell, navn: modell, lab: "annen", verktoy: true, ...ekstra });

test("Ny: innenfor 14 dager før i dag, med fast klokke", () => {
  const naa = new Date(2026, 10, 29, 12, 0);
  assert.equal(ui.erNy("2026-11-29", naa, 14), true);
  assert.equal(ui.erNy("2026-11-15", naa, 14), true);
  assert.equal(ui.erNy("2026-11-14", naa, 14), false);
  assert.equal(ui.erNy("2026-12-01", naa, 14), false);
  assert.equal(ui.erNy(undefined, naa, 14), false);
  assert.equal(ui.formaterUtgitt("2026-11-09"), "9. november 2026");
});

test("søk: alle ord må finnes, store og små bokstaver og æøå virker", () => {
  const m = km("borealis", "hf.co/NbAiLab/borealis-4b", { navn: "NB Borealis 4B", lab: "nb" });
  const t = { navn: "NB Borealis" };
  assert.equal(ui.passer(m, t, ui.sokeord("borealis 4b")), true);
  assert.equal(ui.passer(m, t, ui.sokeord("BOREALIS  27b")), false);
  assert.equal(ui.passer(m, t, ui.sokeord("nasjonalbiblioteket")), true);
  const norsk = km("egendefinert", "kommune-modell", { navn: "Kommunens språkmodell for bokmål" });
  assert.equal(ui.passer(norsk, { navn: "Egne endepunkter" }, ui.sokeord("SPRÅKMODELL bokmål")), true);
  assert.equal(ui.passer(norsk, { navn: "Egne endepunkter" }, ui.sokeord("språkmodell nynorsk")), false);
  assert.equal(ui.passer(km("openrouter", "qwen/qwen3-coder", { navn: "Qwen3 Coder", lab: "qwen" }), { navn: "OpenRouter" }, ui.sokeord("openrouter qwen")), true);
});

test("visningen: rekkefølge, Lokalt sist med Borealis først, favoritter øverst, begrensninger og søk", () => {
  const openrouter = Array.from({ length: 30 }, (_, i) => km("openrouter", `lab/m${i}`, { navn: `M${i}`, utgitt: `2026-10-${String(i + 1).padStart(2, "0")}`, anbefalt: i === 3 }));
  const k: import("../ui/src/modellkatalog.ts").Modellkatalog = {
    tilbydere: [
      tb("claude-abonnement", "abonnement", false, { handling: "logg-inn", agent: "claude-code" }),
      tb("chatgpt-abonnement", "abonnement", true, { agent: "codex" }),
      tb("anthropic", "api", false),
      tb("openai", "api", false),
      tb("gemini", "api", false),
      tb("mistral", "api", false),
      tb("openrouter", "api", false),
      tb("ollama", "lokal", true),
      tb("lmstudio", "lokal", false, { handling: "sjekk-igjen" }),
      tb("borealis", "lokal", true),
      tb("egendefinert", "api", true),
    ],
    modeller: [
      km("claude-abonnement", "opus", { anbefalt: true, standard: true }),
      km("claude-abonnement", "fable", { anbefalt: true }),
      km("claude-abonnement", "sonnet"),
      km("claude-abonnement", "haiku", { modellId: "claude" }),
      km("chatgpt-abonnement", "sol", { utgitt: "2026-11-01" }),
      km("chatgpt-abonnement", "luna", { utgitt: "2026-09-01", eldre: true }),
      ...openrouter,
      km("ollama", "qwen3:1.7b", { modellId: "q" }),
      km("borealis", "borealis-4b", { navn: "NB Borealis 4B" }),
    ],
    favoritter: ["ollama/qwen3:1.7b"],
    offentligeOppslag: true,
    nyIDager: 14,
    hentet: "",
  };
  const v = ui.lagVisning(k);
  assert.deepEqual(v.deler.map((d) => d.tittel), ["Favoritter", "Abonnement", "API", "Lokalt"]);
  const grupper = (id: string) => v.deler.find((d) => d.id === id)!.grupper;
  assert.deepEqual(grupper("favoritter")[0].rader.map((m) => m.nokkel), ["ollama/qwen3:1.7b"]);
  assert.deepEqual(grupper("abonnement").map((g) => g.tilbyder!.id), ["claude-abonnement", "chatgpt-abonnement"]);
  // LM Studio uten modeller og egne endepunkter uten modeller vises ikke. Borealis først i Lokalt.
  assert.deepEqual(grupper("lokal").map((g) => g.tilbyder!.id), ["borealis", "ollama"]);
  // Ikke klar: høyst tre anbefalte (pluss modellen som er lagt til), dempet, uten «Vis alle».
  const claude = grupper("abonnement")[0];
  assert.deepEqual(claude.rader.map((m) => m.modell), ["haiku", "opus", "fable"]);
  assert.equal(claude.skjulte, 0);
  // Klar: eldre versjoner skjules bak «Eldre versjoner».
  const chatgpt = grupper("abonnement")[1];
  assert.deepEqual(chatgpt.rader.map((m) => m.modell), ["sol"]);
  assert.equal(chatgpt.eldre, 1);
  // OpenRouter uten nøkkel: tre anbefalte/nyeste, resten «søk for å finne».
  const or = grupper("api").find((g) => g.tilbyder!.id === "openrouter")!;
  assert.equal(or.rader.length, 1);
  assert.equal(or.sokForMer, true);
  assert.equal(or.skjulte, 29);
  // Utvidet og eldre: alt vises.
  const utvidet = ui.lagVisning(k, { utvidet: new Set(["chatgpt-abonnement"]), visEldre: new Set(["chatgpt-abonnement"]) });
  assert.deepEqual(utvidet.deler.find((d) => d.id === "abonnement")!.grupper[1].rader.map((m) => m.modell), ["sol", "luna"]);
  // Søk: treff under tilbyderens overskrift, tilbydere som virker først, høyst 25 per gruppe og 50 i alt.
  const sok = ui.lagVisning(k, { sok: "m" });
  assert.equal(sok.deler.length, 1);
  assert.equal(sok.deler[0].id, "treff");
  const orTreff = sok.deler[0].grupper.find((g) => g.tilbyder!.id === "openrouter")!;
  assert.equal(orTreff.rader.length, 25);
  assert.ok(sok.flat.length <= 50);
  const qwen = ui.lagVisning(k, { sok: "qwen3" });
  assert.equal(qwen.deler[0].grupper[0].tilbyder!.id, "ollama");
  assert.equal(ui.lagVisning(k, { sok: "finnes ikke" }).treff, 0);
});

test("modellSomVirker: standarden når den virker, ellers Borealis, så lokale", () => {
  const k: import("../ui/src/modellkatalog.ts").Modellkatalog = {
    tilbydere: [tb("claude-abonnement", "abonnement", false), tb("ollama", "lokal", true), tb("borealis", "lokal", true), tb("openai", "api", true)],
    modeller: [km("claude-abonnement", "opus", { modellId: "claude" }), km("openai", "sol", { modellId: "api" }), km("ollama", "qwen", { modellId: "q" }), km("borealis", "b4", { modellId: "b" })],
    favoritter: [], offentligeOppslag: true, nyIDager: 14, hentet: "",
  };
  const modeller = [{ id: "claude" }, { id: "api" }, { id: "q" }, { id: "b" }];
  assert.equal(ui.modellSomVirker(k, modeller, "claude")?.id, "b");
  assert.equal(ui.modellSomVirker(k, modeller, "api")?.id, "api");
  assert.equal(ui.modellstatus(k, "claude")?.virker, false);
  assert.equal(ui.modellstatus(k, "ukjent"), undefined);
  assert.equal(ui.modellSomVirker(k, [{ id: "claude" }], "claude"), undefined);
});
