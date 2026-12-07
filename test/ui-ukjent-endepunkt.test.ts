/**
 * Egne endepunkter på maskinen i grensesnittet. Et endepunkt Leiv ikke kjenner igjen, og som brukeren ikke har bekreftet
 * som lokalt, er «Ukjent» og får samme regler som en skytjeneste:
 * - modellvelgeren og verktøytipsene vurderer hvert eget endepunkt for seg (lokal, ukjent eller sky),
 * - Planlagt foreslår ikke en annen modell når standarden er et ukjent endepunkt som ikke svarer (som serveren),
 * - «Bytte til sky?» spør ved bytte fra et ukjent endepunkt til en skymodell,
 * - en melding forteller at slike endepunkter nå behandles som skytjenester, til brukeren lukker den,
 * - Planlagt viser modellen som «Ukjent» med samme tekst, meldingen og en henvisning til «Merk som lokal»,
 * - avkryssingen i skjemaet og «Merk som lokal» / «Ikke lokal» i Innstillinger › KI-modeller sender valget til serveren.
 * Ren logikk og renderToStaticMarkup, og til slutt komponentene i en ekte Chromium (hoppes over uten Chromium).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Modelloppsett, Status } from "../ui/src/api.ts";

(globalThis as Record<string, unknown>).React = React;
// Kroken i modellkatalog.ts henter med fetch mot /api. Ingen svar her.
(globalThis as Record<string, unknown>).fetch = async () => new Response("{}", { status: 503 });

// Komponentene importerer logoen med «?raw» og stilene (Vite). I Node blir .svg og .css tomme strenger.
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const { beholdModellvalg } = await import("../src/modelladresse.ts");
const ui = await import("../ui/src/modellkatalog.ts");
const { modellinfo, stedTekst, radtittel, UKJENT_ENDEPUNKT } = await import("../ui/src/komponenter/samtale/ModellVelger.tsx");
const { ModellOppsett, Endepunktskjema, LOKAL_AVKRYSSING } = await import("../ui/src/komponenter/ModellOppsett.tsx");
const { skyspor, SKY_TITTEL } = await import("../ui/src/komponenter/samtale/byttevalg.ts");
const { UKJENTE_ENDEPUNKTER, visUkjenteEndepunkter, lukkUkjenteEndepunkter } = await import("../ui/src/ukjente-endepunkter.ts");
type Tilbyder = import("../ui/src/modellkatalog.ts").Tilbyder;
type Katalogmodell = import("../ui/src/modellkatalog.ts").Katalogmodell;
type Modellkatalog = import("../ui/src/modellkatalog.ts").Modellkatalog;

const LOKAL_TEKST = "Lokal – data forlater ikke maskinen";
const UKJENT: Modelloppsett = { id: "jan", navn: "Jan", type: "openai-kompatibel", modell: "m", baseUrl: "http://127.0.0.1:1337/v1" };
const BEKREFTET: Modelloppsett = { id: "llama", navn: "Llama", type: "openai-kompatibel", modell: "l", baseUrl: "http://127.0.0.1:8080/v1", bekreftetLokal: true };
const SKY: Modelloppsett = { id: "api", navn: "Claude Opus 5.5 (API)", type: "anthropic", modell: "claude-opus-5-5" };
const QWEN: Modelloppsett = { id: "qwen", navn: "Qwen3 (lokal)", type: "ollama", modell: "qwen3:1.7b" };

function lagStatus(modeller: Modelloppsett[], standardModell?: string): Status {
  return {
    versjon: "0.3.0",
    konfig: {
      versjon: 1,
      oppsettFullfort: true,
      borealis: { aktiv: false, modell: "", ollamaUrl: "http://127.0.0.1:11434", avslatt: false },
      modeller,
      ...(standardModell ? { standardModell } : {}),
      arbeidsmappe: "/tmp/leiv",
      tilgang: "spor-forst",
      malform: "bokmål",
      autoVask: false,
      agenter: { autoOppdater: true, claudeBrukMiljonokkel: false, miljonokler: false },
      modellkatalog: { offentligeOppslag: true, favoritter: [] },
    },
    maskinvare: { plattform: "darwin", arkitektur: "arm64", minneGB: 16, gpuMinneGB: 0, appleSilicon: true, ledigDiskGB: 100 },
    anbefaling: { niva: "4b", forklaring: "", krav: "" },
    borealisKrav: { "27b": { nedlastingGB: 17, minneGB: 24, diskGB: 19 }, "4b": { nedlastingGB: 3.3, minneGB: 6, diskGB: 5 } },
    borealis: { ollama: false, installert: false },
    ollama: { tilgjengelig: true, url: "http://127.0.0.1:11434", instruks: { manuelt: "", lenke: "" } },
    clier: { claude: { finnes: false }, codex: { finnes: false } },
    modellforslag: [],
    lovdata: { lastetNed: false },
    hjemmemappe: "/tmp",
  } as unknown as Status;
}

const tb = (id: Tilbyder["id"], type: Tilbyder["type"], tilgjengelig: boolean, ekstra: Partial<Tilbyder> = {}): Tilbyder => ({
  id, navn: id, under: "", type, ikon: "annen", lokal: type === "lokal", mottaker: "leverandøren", tilgjengelig, handling: null, kilde: "fast", antall: 0, ...ekstra,
});
const km = (tilbyder: Tilbyder["id"], modell: string, ekstra: Partial<Katalogmodell> = {}): Katalogmodell => ({ nokkel: `${tilbyder}/${modell}`, tilbyder, modell, navn: modell, lab: "annen", verktoy: true, ...ekstra });

/* ---------- Modellvelgeren: hvert eget endepunkt for seg ---------- */

test("stedTekst og modellinfo: et ukjent endepunkt er «Ukjent», et bekreftet er lokalt, en skymodell er sky", () => {
  const status = lagStatus([UKJENT, BEKREFTET, SKY]);
  const ukjent = modellinfo(UKJENT, status);
  assert.equal(ukjent.lokal, false);
  assert.equal(ukjent.ukjent, true);
  assert.equal(ukjent.gruppe, "api");
  assert.equal(ukjent.leverandor, "http://127.0.0.1:1337");
  assert.equal(stedTekst(ukjent), UKJENT_ENDEPUNKT);
  const bekreftet = modellinfo(BEKREFTET, status);
  assert.equal(bekreftet.lokal, true);
  assert.equal(bekreftet.ukjent, undefined);
  assert.equal(stedTekst(bekreftet), LOKAL_TEKST);
  const sky = modellinfo(SKY, status);
  assert.equal(sky.ukjent, undefined);
  assert.equal(stedTekst(sky), "Sky – sendes til Anthropic");
});

test("verktøytipset i katalogen: «Egne endepunkter» vurderes per modell, også i en blandet gruppe", () => {
  const egne = tb("egendefinert", "api", true, { lokal: false });
  const ukjent = km("egendefinert", "jan", { lokal: false, ukjent: true, mottaker: "http://127.0.0.1:1337", modellId: "jan" });
  const bekreftet = km("egendefinert", "llama", { lokal: true, mottaker: "maskinen din", modellId: "llama" });
  const nett = km("egendefinert", "vllm", { lokal: false, mottaker: "https://llm.example.org", modellId: "vllm" });
  assert.match(radtittel(ukjent, egne, false), new RegExp(UKJENT_ENDEPUNKT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(radtittel(ukjent, egne, false), /Sky – sendes/);
  assert.match(radtittel(bekreftet, egne, false), new RegExp(LOKAL_TEKST));
  assert.match(radtittel(nett, egne, false), /Sky – sendes til https:\/\/llm\.example\.org/);
  // Andre tilbydere følger tilbyderen som før.
  assert.match(radtittel(km("ollama", "qwen"), tb("ollama", "lokal", true), false), new RegExp(LOKAL_TEKST));
  assert.match(radtittel(km("anthropic", "opus"), tb("anthropic", "api", true, { mottaker: "Anthropic" }), false), /Sky – sendes til Anthropic/);
  assert.equal(ui.erLokalRad(bekreftet, egne), true);
  assert.equal(ui.erLokalRad(ukjent, tb("egendefinert", "api", true, { lokal: true })), false, "radens eget svar går foran gruppen");
});

test("modellSomVirker rangerer et bekreftet endepunkt som lokalt og et ukjent som sky, også i en blandet gruppe", () => {
  const k: Modellkatalog = {
    tilbydere: [tb("anthropic", "api", true), tb("egendefinert", "api", true, { lokal: false })],
    modeller: [
      km("anthropic", "opus", { modellId: "api" }),
      km("egendefinert", "jan", { lokal: false, ukjent: true, modellId: "jan" }),
      km("egendefinert", "llama", { lokal: true, modellId: "llama" }),
    ],
    favoritter: [], offentligeOppslag: true, nyIDager: 14, hentet: "",
  };
  assert.equal(ui.modellSomVirker(k, [{ id: "jan" }, { id: "api" }, { id: "llama" }])?.id, "llama");
  assert.equal(ui.modellSomVirker(k, [{ id: "jan" }, { id: "api" }])?.id, "jan", "ukjent og sky har samme rang");
});

/* ---------- Planlagt: forslaget til modell ---------- */

test("Planlagt: en ukjent standard som ikke svarer, står som i modellvelgeren og på serveren; ingen skymodell foreslås", () => {
  const k: Modellkatalog = {
    tilbydere: [tb("anthropic", "api", true), tb("egendefinert", "api", false, { lokal: false }), tb("ollama", "lokal", false)],
    modeller: [km("anthropic", "opus", { modellId: "api" }), km("egendefinert", "jan", { lokal: false, ukjent: true, modellId: "jan" }), km("ollama", "qwen", { modellId: "qwen" })],
    favoritter: [], offentligeOppslag: true, nyIDager: 14, hentet: "",
  };
  const modeller = [UKJENT, SKY, QWEN];
  assert.equal(beholdModellvalg(UKJENT), true);
  assert.equal(ui.modellstatus(k, "jan")?.virker, false);
  assert.equal(ui.reservemodell(k, modeller, "jan"), undefined, "standarden står");
  // En lokal standard som ikke svarer, står også.
  assert.equal(ui.reservemodell(k, modeller, "qwen"), undefined);
  // En skymodell som ikke virker, får en reserve som virker.
  const utenNokkel: Modellkatalog = { ...k, tilbydere: [tb("anthropic", "api", false), tb("mistral", "api", true)], modeller: [km("anthropic", "opus", { modellId: "api" }), km("mistral", "small", { modellId: "mistral" })] };
  const mistral: Modelloppsett = { id: "mistral", navn: "Mistral", type: "openai-kompatibel", tilbyder: "mistral", baseUrl: "https://api.mistral.ai/v1" };
  assert.equal(ui.reservemodell(utenNokkel, [SKY, mistral], "api")?.id, "mistral");
  // En standard som virker, eller er fjernet, står.
  assert.equal(ui.reservemodell({ ...k, tilbydere: [tb("anthropic", "api", true)] }, [SKY, mistral], "api"), undefined);
  assert.equal(ui.reservemodell(k, modeller, "fjernet"), undefined);
  // Planlagt bruker regelen.
  const planlagt = fs.readFileSync(path.join(import.meta.dirname, "..", "ui", "src", "sider", "Planlagt.tsx"), "utf8");
  assert.match(planlagt, /const reserve = reservemodell\(katalog, modeller, standardId\);/);
  assert.doesNotMatch(planlagt, /erLokal\(standardmodell\)/);
});

/* ---------- «Bytte til sky?» ---------- */

test("«Bytte til sky?» spør ved bytte fra et ukjent endepunkt til en skymodell, ikke til et bekreftet lokalt", () => {
  const fraLokal = beholdModellvalg(UKJENT);
  assert.equal(fraLokal, true);
  const spor = skyspor({ fraLokal, tilLokal: false, harMeldinger: true, harVedlegg: false, mottaker: "Anthropic" });
  assert.equal(spor?.tittel, SKY_TITTEL);
  assert.equal(spor?.utenSamtalen, true);
  assert.equal(skyspor({ fraLokal, tilLokal: true, harMeldinger: true, harVedlegg: false, mottaker: "maskinen din" }), null);
});

/* ---------- Meldingen og Innstillinger › KI-modeller ---------- */

test("meldingen vises når et eget endepunkt på maskinen ikke er bekreftet, til brukeren lukker den", () => {
  const lager = new Map<string, string>();
  const l = { getItem: (n: string) => lager.get(n) ?? null, setItem: (n: string, v: string) => void lager.set(n, v) };
  assert.equal(visUkjenteEndepunkter([SKY, QWEN, BEKREFTET], l), false);
  assert.equal(visUkjenteEndepunkter([SKY, UKJENT], l), true);
  lukkUkjenteEndepunkter(l);
  assert.equal(visUkjenteEndepunkter([SKY, UKJENT], l), false);
  // Uten lager (privat vindu) vises den, og lukking feiler ikke.
  assert.equal(visUkjenteEndepunkter([UKJENT], undefined), true);
  lukkUkjenteEndepunkter(undefined);
  assert.match(UKJENTE_ENDEPUNKTER, /Merk som lokal/);
});

test("Innstillinger › KI-modeller: «Merk som lokal» for et ukjent endepunkt, «Ikke lokal» for et bekreftet, og meldingen", () => {
  const vis = (m: Modelloppsett[]) => renderToStaticMarkup(React.createElement(ModellOppsett, { status: lagStatus(m), oppdater: async () => {} })).replace(/<!-- -->/g, "");
  const ukjent = vis([UKJENT]);
  assert.ok(ukjent.includes(">Merk som lokal</button>"));
  assert.ok(!ukjent.includes(">Ikke lokal</button>"));
  assert.ok(ukjent.includes(`title="${UKJENT_ENDEPUNKT}"`));
  assert.ok(ukjent.includes(UKJENTE_ENDEPUNKTER));
  const bekreftet = vis([BEKREFTET]);
  assert.ok(bekreftet.includes(">Ikke lokal</button>"));
  assert.ok(!bekreftet.includes(">Merk som lokal</button>"));
  assert.ok(bekreftet.includes(`title="${LOKAL_TEKST}"`));
  assert.ok(!bekreftet.includes(UKJENTE_ENDEPUNKTER));
  // Ollama og LM Studio som Leiv har kjent igjen, har ingen av knappene.
  for (const m of [
    { id: "o", navn: "O", type: "openai-kompatibel", tilbyder: "ollama", modell: "q", baseUrl: "http://127.0.0.1:11434/v1" },
    { id: "lm", navn: "LM", type: "openai-kompatibel", tilbyder: "lmstudio", modell: "q", baseUrl: "http://127.0.0.1:1234/v1" },
  ] as Modelloppsett[]) {
    const html = vis([m]);
    assert.ok(!html.includes(">Merk som lokal</button>") && !html.includes(">Ikke lokal</button>"), m.id);
  }
  // Ollamas standardport alene er ikke nok: endepunktet er ukjent til Leiv har kjent igjen Ollama der.
  const bareporten = vis([{ id: "p", navn: "P", type: "openai-kompatibel", modell: "q", baseUrl: "http://127.0.0.1:11434/v1" }]);
  assert.ok(bareporten.includes(">Merk som lokal</button>"));
  assert.ok(bareporten.includes(`title="${UKJENT_ENDEPUNKT}"`));
});

test("skjemaet for eget endepunkt har avkryssingen bare for en adresse på maskinen, og den er av fra start", () => {
  const html = renderToStaticMarkup(React.createElement(Endepunktskjema, { ferdig: async () => {} }));
  assert.ok(html.includes(LOKAL_AVKRYSSING), "standardadressen er på maskinen");
  assert.match(html, /<input type="checkbox"\/>/, "ikke krysset av");
});

/* ---------- Planlagt: «Ukjent», meldingen og henvisningen ---------- */

test("Planlagt viser et ukjent endepunkt som «Ukjent», med meldingen og deretter henvisningen til «Merk som lokal»", async () => {
  const { Stedmerke, UkjentEndepunkt, UKJENT_LOKAL_HENVISNING } = await import("../ui/src/sider/Planlagt.tsx");
  const { modellsted } = await import("../ui/src/planlagt-api.ts");
  const ren = (html: string) => html.replace(/<!-- -->/g, "");
  const merke = (m: Modelloppsett) => ren(renderToStaticMarkup(React.createElement(Stedmerke, { sted: modellsted(m) })));
  const ollamaPort: Modelloppsett = { id: "o", navn: "O", type: "openai-kompatibel", modell: "q", baseUrl: "http://127.0.0.1:11434/v1" };
  for (const m of [UKJENT, ollamaPort]) {
    const html = merke(m);
    assert.ok(html.includes(`title="${UKJENT_ENDEPUNKT}"`), m.id);
    assert.match(html, /Ukjent<\/span>$/, m.id);
    assert.doesNotMatch(html, /Sky – sendes/, m.id);
  }
  assert.ok(merke(BEKREFTET).includes(`title="${LOKAL_TEKST}"`));
  assert.match(merke(BEKREFTET), /Lokal<\/span>$/);
  assert.ok(merke({ ...ollamaPort, tilbyder: "ollama" }).includes(`title="${LOKAL_TEKST}"`));
  assert.ok(merke(QWEN).includes(`title="${LOKAL_TEKST}"`));
  assert.ok(merke(SKY).includes('title="Sky – sendes til Anthropic"'));

  // Meldingen fra modellvelgeren til brukeren lukker den, deretter en kort henvisning til «Merk som lokal».
  const vis = () => ren(renderToStaticMarkup(React.createElement(UkjentEndepunkt, { modell: UKJENT })));
  const lager = new Map<string, string>();
  const forrige = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (k: string) => lager.get(k) ?? null, setItem: (k: string, v: string) => void lager.set(k, v) },
  });
  try {
    const forst = vis();
    assert.ok(forst.includes(UKJENTE_ENDEPUNKTER));
    assert.ok(!forst.includes(UKJENT_LOKAL_HENVISNING));
    lukkUkjenteEndepunkter();
    const etter = vis();
    assert.ok(!etter.includes(UKJENTE_ENDEPUNKTER));
    assert.ok(etter.includes(UKJENT_LOKAL_HENVISNING));
    assert.ok(etter.includes('href="#/innstillinger/modeller"'));
    assert.ok(etter.includes("Innstillinger › KI-modeller"));
  } finally {
    if (forrige) Object.defineProperty(globalThis, "localStorage", forrige);
    else delete (globalThis as Record<string, unknown>).localStorage;
  }
});

/* ---------- I en ekte Chromium: klikk og kall til serveren ---------- */

const ROT = path.join(import.meta.dirname, "..");
const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-ukjent-endepunkt-"));
type Nettleser = import("playwright-core").Browser;
type Side = import("playwright-core").Page;
let nettleser: Nettleser | null = null;
let hopp: string | false = false;
try {
  const { chromium } = await import("playwright-core");
  let siste: unknown;
  for (const executablePath of [process.env.LEIV_CHROMIUM, undefined, "/usr/bin/google-chrome"]) {
    if (nettleser) break;
    try {
      nettleser = await chromium.launch({ executablePath });
    } catch (e) {
      siste = e;
    }
  }
  if (!nettleser) throw siste;
} catch (e) {
  hopp = `Kan ikke kjøre nettleseren her: ${String((e as Error)?.message ?? e).split("\n")[0]}`;
}
after(async () => {
  await nettleser?.close().catch(() => {});
  fs.rmSync(mappe, { recursive: true, force: true });
});

/**
 * ModellOppsett og Endepunktskjema med en falsk server i `window.fetch`. `window.__kall` samler kallene (metode, sti og
 * kropp). PATCH /api/modeller/<id> endrer konfig slik serveren gjør, og `oppdater` gir komponenten den nye statusen.
 */
let bunt: string | null = null;
async function bygg(): Promise<string> {
  if (bunt) return bunt;
  const esbuild = await import("esbuild");
  fs.writeFileSync(
    path.join(mappe, "inngang.tsx"),
    `import { createElement as h, useState } from "react";
     import { createRoot } from "react-dom/client";
     import { ModellOppsett, Endepunktskjema } from ${JSON.stringify(path.join(ROT, "ui/src/komponenter/ModellOppsett.tsx"))};
     const w = window as any;
     w.__kall = [];
     let konfig = w.__status.konfig;
     const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json" } });
     w.fetch = async (adresse: string, init: RequestInit = {}) => {
       const metode = init.method ?? "GET";
       const kropp = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
       const sti = String(adresse);
       if (sti !== "/api/modellkatalog") w.__kall.push({ metode, sti, kropp });
       const m = /^\\/api\\/modeller\\/([^/?]+)$/.exec(sti);
       if (m && metode === "PATCH") {
         konfig = { ...konfig, modeller: konfig.modeller.map((x: any) => {
           if (x.id !== decodeURIComponent(m[1])) return x;
           const { bekreftetLokal, ...resten } = x;
           return kropp.bekreftetLokal === true ? { ...resten, bekreftetLokal: true } : resten;
         }) };
         return json(konfig);
       }
       if (sti === "/api/modeller" && metode === "POST") return json(konfig);
       return json({ feil: "ikke her" }, 503);
     };
     function Prove() {
       const [status, settStatus] = useState(w.__status);
       return h("div", null,
         h("div", { id: "oppsett" }, h(ModellOppsett, { status, oppdater: async () => settStatus((s: any) => ({ ...s, konfig })) })),
         h("div", { id: "skjema" }, h(Endepunktskjema, { ferdig: async () => {} })));
     }
     createRoot(document.getElementById("plass")!).render(h(Prove));`,
  );
  const r = await esbuild.build({
    entryPoints: [path.join(mappe, "inngang.tsx")],
    bundle: true,
    write: false,
    format: "iife",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    nodePaths: [path.join(ROT, "node_modules")],
    logLevel: "silent",
    loader: { ".woff": "empty", ".woff2": "empty", ".ttf": "empty", ".png": "empty" },
    plugins: [
      {
        name: "vite-import",
        setup(b) {
          b.onResolve({ filter: /\.css$/ }, (a) => ({ path: a.path, namespace: "tom" }));
          b.onLoad({ filter: /.*/, namespace: "tom" }, () => ({ contents: "", loader: "js" }));
          b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: path.resolve(a.resolveDir, a.path.replace(/\?raw$/, "")), namespace: "raw" }));
          b.onLoad({ filter: /.*/, namespace: "raw" }, (a) => ({ contents: fs.readFileSync(a.path, "utf8"), loader: "text" }));
        },
      },
    ],
  });
  bunt = r.outputFiles[0]!.text;
  return bunt;
}

async function apne(modeller: Modelloppsett[]): Promise<Side> {
  const kode = await bygg();
  const s = await nettleser!.newPage({ viewport: { width: 1000, height: 900 } });
  await s.setContent(`<!doctype html><html><head><meta charset="utf-8"></head><body><div id="plass"></div>
<script>window.__status = ${JSON.stringify(lagStatus(modeller))};</script><script>${kode.replace(/<\/script/gi, "<\\/script")}</script></body></html>`);
  await s.waitForSelector("#oppsett .mo-rad");
  return s;
}

const kallene = (s: Side) => s.evaluate(() => (window as unknown as { __kall: { metode: string; sti: string; kropp: unknown }[] }).__kall.slice());
const knapp = (s: Side, tekst: string) => s.locator("#oppsett button", { hasText: new RegExp(`^${tekst}$`) });
const stedtittel = (s: Side) => s.locator("#oppsett .mo-sted-lite").getAttribute("title");

test("«Merk som lokal» spør først, sender PATCH og viser endepunktet som lokalt; «Ikke lokal» angrer", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne([UKJENT]);
  try {
    assert.equal(await stedtittel(s), UKJENT_ENDEPUNKT);
    assert.equal(await s.locator("#oppsett .ukjente-endepunkter").count(), 1, "meldingen vises");
    await knapp(s, "Merk som lokal").click();
    // Først et spørsmål. Avbryt sender ingenting.
    await knapp(s, "Avbryt").click();
    assert.deepEqual(await kallene(s), []);
    await knapp(s, "Merk som lokal").click();
    await knapp(s, "Ja, bare lokalt").click();
    await knapp(s, "Ikke lokal").waitFor({ state: "attached" });
    assert.deepEqual(await kallene(s), [{ metode: "PATCH", sti: "/api/modeller/jan", kropp: { bekreftetLokal: true } }]);
    assert.equal(await stedtittel(s), LOKAL_TEKST);
    assert.equal(await s.locator("#oppsett .ukjente-endepunkter").count(), 0, "ingen ukjente endepunkter igjen");

    await knapp(s, "Ikke lokal").dispatchEvent("click");
    await knapp(s, "Merk som lokal").waitFor();
    assert.deepEqual((await kallene(s)).at(-1), { metode: "PATCH", sti: "/api/modeller/jan", kropp: { bekreftetLokal: false } });
    assert.equal(await stedtittel(s), UKJENT_ENDEPUNKT);

    // «Greit» lukker meldingen.
    await s.locator("#oppsett .ukjente-endepunkter button").click();
    assert.equal(await s.locator("#oppsett .ukjente-endepunkter").count(), 0);
  } finally {
    await s.close();
  }
});

test("skjemaet sender bekreftelsen bare når den er krysset av og adressen er på maskinen", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne([SKY]);
  try {
    const skjema = s.locator("#skjema");
    const avkryss = skjema.locator('input[type="checkbox"]');
    const adresse = skjema.locator("input.felt").first();
    const leggTil = skjema.locator('button[type="submit"]');
    await skjema.locator('input[placeholder="modellnavn"]').fill("qwen3-8b");
    // Uten avkryssing: ingen bekreftelse.
    await leggTil.click();
    await s.waitForFunction(() => (window as unknown as { __kall: unknown[] }).__kall.length === 1);
    assert.equal(((await kallene(s))[0]!.kropp as Record<string, unknown>).bekreftetLokal, undefined);
    // Krysset av: bekreftelsen følger med.
    await avkryss.check();
    await leggTil.click();
    await s.waitForFunction(() => (window as unknown as { __kall: unknown[] }).__kall.length === 2);
    assert.equal(((await kallene(s))[1]!.kropp as Record<string, unknown>).bekreftetLokal, true);
    // En adresse på en annen maskin: ingen avkryssing, og ingen bekreftelse selv om den var krysset av.
    await adresse.fill("https://llm.example.org/v1");
    assert.equal(await avkryss.count(), 0);
    await leggTil.click();
    await s.waitForFunction(() => (window as unknown as { __kall: unknown[] }).__kall.length === 3);
    const siste = (await kallene(s))[2]!;
    assert.equal(siste.sti, "/api/modeller");
    assert.equal((siste.kropp as Record<string, unknown>).bekreftetLokal, undefined);
    // Også Ollamas standardport får avkryssingen: porten alene sier ikke hvilket program som svarer.
    await adresse.fill("http://127.0.0.1:11434/v1");
    assert.equal(await avkryss.count(), 1);
  } finally {
    await s.close();
  }
});
