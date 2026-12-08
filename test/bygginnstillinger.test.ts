/**
 * Byggeinnstillingen `abonnement` for Claude Code og Codex (src/bygginnstillinger.ts, scripts/bygginnstillinger.mjs):
 * - standard av: ingen abonnement i status, katalog, forslag eller koblinger, rutene for Claude Code og Codex svarer 403,
 *   og ingen agent startes (de falske programmene logger hvert kall)
 * - et lagret oppsett for Claude Code eller Codex blir stående, gir en vennlig melding og kan ikke bli standard
 * - på (LEIV_ABONNEMENT=paa): som før
 * - byggeskriptet, app/pakk.mjs, package.json og arbeidsflyten setter riktig verdi (offentlig = av)
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { lagTesthjem, lesLogg, tomLogg } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("bygginnstillinger", { agenter: ["claude", "codex"] });
// Testhjemmet slår på abonnement for agenttestene. Her prøves standarden: av.
delete process.env.LEIV_ABONNEMENT;

const { abonnementTillatt, abonnementAvFor, ABONNEMENT_AV, lesByggfil, fraBygget } = await import("../src/bygginnstillinger.ts");
const { startServer } = await import("../src/server.ts");
const { oppdaterKonfig, lesKonfig } = await import("../src/konfig.ts");
const { lagLeverandor, modellforslag } = await import("../src/leverandorer/index.ts");
const { feilhendelse } = await import("../src/agent/typer.ts");
const { startInnlogging, folgInstallasjon } = await import("../src/agenter/index.ts");
const { loggInnClaude, loggInnCodex } = await import("../src/agenter/innlogging.ts");
const { katalogForVisning } = await import("../src/koblinger/katalog.ts");
const { tilbyderFor } = await import("../src/modellkatalog.ts");
const { bygginnstillinger, skrivBygginnstillinger, kontrollerBygginnstillinger, BYGGFIL } = await import("../scripts/bygginnstillinger.mjs");

const REPO = path.resolve(import.meta.dirname, "..");
const GAMMEL = { id: "claude-abonnement", navn: "Claude (abonnement)", type: "claude-code" as const, tilbyder: "claude-abonnement" as const };
const GAMMEL_CODEX = { id: "chatgpt-abonnement", navn: "ChatGPT (abonnement)", type: "codex" as const, tilbyder: "chatgpt-abonnement" as const };

let leiv: Awaited<ReturnType<typeof startServer>>;
before(async () => {
  oppdaterKonfig((k) => {
    k.agenter = { autoOppdater: false, claudeBrukMiljonokkel: false, miljonokler: false };
    // Som hos en betatester: lagrede modeller for Claude Code og Codex, og Claude som standard.
    k.modeller = [GAMMEL, GAMMEL_CODEX];
    k.standardModell = GAMMEL.id;
  });
  leiv = await startServer({ port: 7861, planlegger: false });
});
after(async () => {
  await leiv.stopp();
});

const kall = (sti: string, valg: RequestInit = {}) =>
  fetch(`${leiv.url}/api${sti}`, { ...valg, headers: { "content-type": "application/json", "x-leiv-token": leiv.token, ...(valg.headers ?? {}) } });
const post = (sti: string, kropp: unknown = {}) => kall(sti, { method: "POST", body: JSON.stringify(kropp) });

/* ---------- Regelen ---------- */

test("standard er av: uten byggefil og miljøvariabel", () => {
  assert.equal(lesByggfil(), null, "kjøring fra kildekoden har ingen byggefil");
  assert.equal(fraBygget(), false, "testene kjører kildekoden");
  assert.equal(abonnementTillatt({}, null), false);
  assert.equal(abonnementTillatt({ LEIV_ABONNEMENT: "" }, null), false);
  assert.equal(abonnementTillatt({ LEIV_ABONNEMENT: "ja" }, null), false, "bare «paa» slår den på");
  assert.equal(abonnementTillatt(process.env), false);
});

test("fra kildekoden kan en utvikler slå den på med LEIV_ABONNEMENT=paa", () => {
  assert.equal(abonnementTillatt({ LEIV_ABONNEMENT: "paa" }, null, false), true);
  assert.equal(abonnementTillatt({ LEIV_ABONNEMENT: " PAA " }, null, false), true);
});

test("i et bygg avgjør bare byggefilen: miljøvariabelen kan aldri slå den på, og en fil som mangler betyr av", () => {
  // dist/ (npm-pakken, «leiv start» og appen): kompilert kode.
  assert.equal(abonnementTillatt({ LEIV_ABONNEMENT: "paa" }, { abonnement: false }, true), false);
  assert.equal(abonnementTillatt({ LEIV_ABONNEMENT: "paa" }, null, true), false, "filen er slettet");
  assert.equal(abonnementTillatt({}, { abonnement: true }, true), true, "privat testbygg");
  // Skrivebordsappen, også om noen skulle kjøre kildekoden med appens miljø.
  for (const app of [{ LEIV_SKRIVEBORD: "1" }, { LEIV_SKRIVEBORD: "0", LEIV_PAKKEROT: "/Programmer/Leiv.app/Contents/Resources/node/node" }]) {
    assert.equal(abonnementTillatt({ ...app, LEIV_ABONNEMENT: "paa" }, { abonnement: false }, false), false);
    assert.equal(abonnementTillatt({ ...app, LEIV_ABONNEMENT: "paa" }, null, false), false, "filen er slettet");
    assert.equal(abonnementTillatt(app, { abonnement: true }, false), true, "privat testbygg");
  }
  // LEIV_SKRIVEBORD=0 alene gjør ikke et bygg til kildekode.
  assert.equal(abonnementTillatt({ LEIV_SKRIVEBORD: "0", LEIV_ABONNEMENT: "paa" }, { abonnement: false }, true), false);
});

test("det bygde dist/ lar seg ikke slå på med miljøvariabelen, heller ikke uten byggefilen", { skip: !fs.existsSync(path.join(REPO, "dist", "bygginnstillinger.js")) }, () => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-byggfil-dist-"));
  try {
    fs.copyFileSync(path.join(REPO, "dist", "bygginnstillinger.js"), path.join(mappe, "bygginnstillinger.js"));
    fs.writeFileSync(path.join(mappe, "package.json"), '{"type":"module"}');
    const sporr = (env: Record<string, string>) => {
      const r = spawnSync(process.execPath, ["--input-type=module", "-e", `import { abonnementTillatt } from ${JSON.stringify(pathToFileURL(path.join(mappe, "bygginnstillinger.js")).href)}; console.log(abonnementTillatt());`], {
        encoding: "utf8",
        env: { PATH: process.env.PATH ?? "", ...env },
      });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    // Uten byggefil (slettet): av.
    assert.equal(sporr({ LEIV_ABONNEMENT: "paa" }), "false");
    assert.equal(sporr({ LEIV_ABONNEMENT: "paa", LEIV_SKRIVEBORD: "0" }), "false");
    fs.writeFileSync(path.join(mappe, "bygginnstillinger.json"), JSON.stringify({ abonnement: false }));
    assert.equal(sporr({ LEIV_ABONNEMENT: "paa" }), "false");
    fs.writeFileSync(path.join(mappe, "bygginnstillinger.json"), JSON.stringify({ abonnement: true }));
    assert.equal(sporr({}), "true", "privat testbygg");
  } finally {
    fs.rmSync(mappe, { recursive: true, force: true });
  }
});

/* ---------- Av: ingen valg, ingen agent ---------- */

test("av: /api/status har abonnement false, ingen forslag for abonnement og ingen sjekk av programmene", async () => {
  tomLogg(h);
  const s = await (await kall("/status")).json();
  assert.equal(s.abonnement, false);
  assert.deepEqual(s.clier, { claude: { finnes: false }, codex: { finnes: false } });
  assert.ok(!s.modellforslag.some((f: { type: string }) => f.type === "claude-code" || f.type === "codex"));
  assert.ok(s.modellforslag.some((f: { tilbyder?: string }) => f.tilbyder === "anthropic"));
  assert.ok(s.modellforslag.some((f: { tilbyder?: string }) => f.tilbyder === "openrouter"));
  assert.deepEqual(lesLogg(h), [], "Claude Code eller Codex ble startet");
});

test("av: et lagret oppsett for Claude Code eller Codex gir en vennlig melding, blir stående og er ikke standard i praksis", async () => {
  const s = await (await kall("/status")).json();
  assert.deepEqual(s.konfig.modeller.map((m: { id: string }) => m.id), [GAMMEL.id, GAMMEL_CODEX.id], "oppsettet er ikke slettet");
  assert.equal(s.modelltilgang[GAMMEL.id].tilgjengelig, false);
  assert.equal(s.modelltilgang[GAMMEL.id].grunn, abonnementAvFor(GAMMEL));
  assert.match(s.modelltilgang[GAMMEL.id].grunn, /^Claude \(abonnement\) bruker Claude Code, men det er ikke med i denne utgaven av Leiv\. Bruk en API-nøkkel, OpenRouter eller en lokal modell i stedet\./);
  assert.match(s.modelltilgang[GAMMEL_CODEX.id].grunn, /bruker Codex,/);
  assert.equal(s.modelltilgang[GAMMEL.id].agent, undefined, "ingen knapp for å installere eller logge inn");
  assert.equal(s.virkendeStandard, null);
  // Kan ikke gjøres til standard.
  const r = await post("/konfig", { standardModell: GAMMEL_CODEX.id });
  assert.equal(r.status, 409);
  assert.match((await r.json()).feil, /er ikke med i denne utgaven av Leiv/);
  assert.equal(lesKonfig().modeller.length, 2);
  assert.deepEqual(lesLogg(h), []);
});

test("av: en samtale med abonnementsmodellen stopper med koden «abonnement-av» og meldingen, uten å starte agenten", () => {
  const k = lesKonfig();
  for (const m of [GAMMEL, GAMMEL_CODEX]) {
    let feil: unknown;
    try {
      lagLeverandor(m, k, () => ({ LEIV_URL: "http://127.0.0.1:1", LEIV_TOKEN: "x" }));
    } catch (e) {
      feil = e;
    }
    const h2 = feilhendelse(feil);
    assert.equal(h2.kode, "abonnement-av");
    assert.equal(h2.melding, abonnementAvFor(m));
    assert.match(h2.melding, /Innstillinger › KI-modeller/);
  }
  assert.deepEqual(lesLogg(h), []);
});

test("av: rutene for Claude Code og Codex svarer 403 med «abonnement-av», og GET /api/agenter er tom", async () => {
  tomLogg(h);
  assert.deepEqual(await (await kall("/agenter?frisk=1")).json(), { agenter: [] });
  for (const id of ["claude-code", "codex"]) {
    const status = await kall(`/agenter/${id}?frisk=1`);
    assert.equal(status.status, 403);
    assert.deepEqual(await status.json(), { feil: ABONNEMENT_AV, kode: "abonnement-av" });
    for (const [handling, kropp] of [["installer", {}], ["logg-inn", {}], ["logg-ut", { bekreftet: true }]] as const) {
      const r = await post(`/agenter/${id}/${handling}`, kropp);
      assert.equal(r.status, 403, `${id} ${handling}`);
      assert.equal((await r.json()).kode, "abonnement-av");
    }
    // Avbryt er trygt og svarer som før.
    assert.equal((await post(`/agenter/${id}/avbryt`)).status, 200);
  }
  assert.equal((await post("/agenter/claude-code/terminal")).status, 403);
  assert.equal((await post("/agenter/codex/logg-inn", { metode: "enhetskode" })).status, 403);
  // Innstillingene kan fortsatt lagres (bryteren for nøkler i miljøet gjelder kommandoer).
  const inn = await kall("/agenter/innstillinger", { method: "PUT", body: JSON.stringify({ miljonokler: true }) });
  assert.equal(inn.status, 200);
  assert.deepEqual(await inn.json(), { agenter: [] });
  assert.equal(lesKonfig().agenter.miljonokler, true);
  assert.deepEqual(lesLogg(h), [], "Claude Code eller Codex ble startet");
});

test("av: modellen kan ikke legges til, verken med POST /api/modeller eller fra katalogen", async () => {
  for (const type of ["claude-code", "codex"]) {
    const r = await post("/modeller", { type, navn: "Abonnement" });
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), { feil: ABONNEMENT_AV, kode: "abonnement-av" });
  }
  for (const tilbyder of ["claude-abonnement", "chatgpt-abonnement"]) {
    const r = await post("/modellkatalog/velg", { tilbyder });
    assert.equal(r.status, 403);
    assert.equal((await r.json()).kode, "abonnement-av");
  }
  assert.equal(lesKonfig().modeller.length, 2);
});

test("av: modellkatalogen har verken Claude Code eller Codex, heller ikke rader for det lagrede oppsettet", async () => {
  tomLogg(h);
  const k = await (await kall("/modellkatalog?frisk=1")).json();
  assert.equal(k.abonnement, false);
  const ider = k.tilbydere.map((t: { id: string }) => t.id);
  assert.ok(!ider.includes("claude-abonnement") && !ider.includes("chatgpt-abonnement"), ider.join(", "));
  for (const id of ["anthropic", "openai", "gemini", "mistral", "openrouter", "ollama", "lmstudio", "borealis"]) assert.ok(ider.includes(id), id);
  assert.ok(!k.tilbydere.some((t: { type: string; agent?: string }) => t.type === "abonnement" || t.agent));
  assert.ok(!k.modeller.some((m: { tilbyder: string }) => m.tilbyder.endsWith("-abonnement")));
  assert.deepEqual(lesLogg(h), [], "katalogen startet en agent");
});

test("av: Claude in Chrome står ikke i koblingskatalogen", async () => {
  const r = await (await kall("/koblinger/katalog")).json();
  assert.ok(!r.katalog.some((o: { id: string }) => o.id === "claude-in-chrome"));
  assert.ok(r.katalog.some((o: { id: string }) => o.id === "nettleser-egen" || o.type === "nettleser"));
});

test("av: innlogging og installasjon avvises også når de kalles direkte", async () => {
  const start = await startInnlogging("claude-code", "nettleser", () => {});
  assert.deepEqual(start, { ok: false, status: 403, feil: ABONNEMENT_AV, kode: "abonnement-av" });
  const hendelser: unknown[] = [];
  await folgInstallasjon("codex", (x) => hendelser.push(x)).ferdig;
  assert.deepEqual(hendelser, [{ type: "feil", kode: "abonnement-av", melding: ABONNEMENT_AV }]);
  const valg = { sti: "/finnes/ikke", kilde: "egen" as const, signal: new AbortController().signal, side: () => {} };
  assert.deepEqual(await loggInnClaude({ ...valg, brukMiljonokkel: false }), { type: "feil", kode: "abonnement-av", melding: ABONNEMENT_AV });
  assert.deepEqual(await loggInnCodex({ ...valg, metode: "nettleser" }), { type: "feil", kode: "abonnement-av", melding: ABONNEMENT_AV });
  assert.deepEqual(lesLogg(h), []);
});

test("av: abonnementsmodeller kan ikke velges i planlagte oppgaver eller ved modellbytte, men en gammel oppgave kan beholde sin", async () => {
  const API = { id: "claude-api", navn: "Claude API", type: "anthropic" as const, modell: "claude-sonnet-4-5", tilbyder: "anthropic" as const };
  oppdaterKonfig((k) => {
    k.modeller.push(API);
  });
  const arbeid = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-abonnement-planlagt-"));
  const kropp = (modellId: string) => ({
    navn: "Ukesrapport",
    oppdrag: "Skriv en kort rapport.",
    arbeidsmappe: arbeid,
    tidsplan: { type: "en-gang", tidspunkt: new Date(Date.now() + 24 * 3600_000).toISOString() },
    varsle: false,
    modellId,
  });
  const patch = (sti: string, k: unknown) => kall(sti, { method: "PATCH", body: JSON.stringify(k) });
  try {
    for (const m of [GAMMEL, GAMMEL_CODEX]) {
      const r = await post("/planlagte", kropp(m.id));
      assert.equal(r.status, 403, m.id);
      assert.deepEqual(await r.json(), { feil: ABONNEMENT_AV, kode: "abonnement-av" });
    }
    const ny = await post("/planlagte", kropp(API.id));
    assert.equal(ny.status, 200);
    const oppgave = await ny.json();
    const bytt = await patch(`/planlagte/${oppgave.id}`, { modellId: GAMMEL_CODEX.id });
    assert.equal(bytt.status, 403);
    assert.equal((await bytt.json()).kode, "abonnement-av");
    assert.equal((await patch(`/planlagte/${oppgave.id}`, { navn: "Månedsrapport", modellId: API.id })).status, 200);
    // Modellbytte i en samtale.
    const okt = await (await post("/okter", { arbeidsmappe: arbeid, modellId: API.id })).json();
    for (const m of [GAMMEL, GAMMEL_CODEX]) {
      const r = await patch(`/okter/${okt.id}`, { modellId: m.id });
      assert.equal(r.status, 403, m.id);
      assert.equal((await r.json()).kode, "abonnement-av");
    }
    assert.equal((await (await kall(`/okter/${okt.id}`)).json()).modellId, API.id);
    assert.deepEqual(lesLogg(h), []);
  } finally {
    oppdaterKonfig((k) => {
      k.modeller = k.modeller.filter((m) => m.id !== API.id);
    });
    fs.rmSync(arbeid, { recursive: true, force: true });
  }
});

test("tilbyderen til Claude Code og Codex er alltid abonnementet, også når konfig sier noe annet", () => {
  assert.equal(tilbyderFor({ ...GAMMEL, tilbyder: "anthropic" }), "claude-abonnement");
  assert.equal(tilbyderFor({ ...GAMMEL_CODEX, tilbyder: "openai" }), "chatgpt-abonnement");
  assert.equal(tilbyderFor({ id: "a", navn: "A", type: "anthropic", tilbyder: "anthropic" }), "anthropic");
});

/* ---------- På: som før ---------- */

test("på (LEIV_ABONNEMENT=paa): status, forslag, agentene, katalogen og koblingene som før", { skip: process.platform === "win32" }, async () => {
  process.env.LEIV_ABONNEMENT = "paa";
  try {
    assert.equal(abonnementTillatt(), true);
    assert.ok(modellforslag().some((f) => f.type === "claude-code"));
    assert.ok(modellforslag().some((f) => f.type === "codex"));
    assert.ok(katalogForVisning().some((o) => o.id === "claude-in-chrome"));
    const s = await (await kall("/status")).json();
    assert.equal(s.abonnement, true);
    assert.equal(s.modelltilgang[GAMMEL.id].agent, "claude-code", "knappen for å installere eller logge inn er tilbake");
    const a = await (await kall("/agenter?frisk=1")).json();
    assert.deepEqual(a.agenter.map((x: { id: string }) => x.id), ["claude-code", "codex"]);
    const k = await (await kall("/modellkatalog")).json();
    assert.equal(k.abonnement, true);
    assert.ok(k.tilbydere.some((t: { id: string }) => t.id === "claude-abonnement"));
    assert.ok(k.tilbydere.some((t: { id: string }) => t.id === "chatgpt-abonnement"));
    assert.notEqual((await kall("/agenter/claude-code")).status, 403);
  } finally {
    delete process.env.LEIV_ABONNEMENT;
  }
});

/* ---------- Bygget og arbeidsflyten ---------- */

test("byggeskriptet: av som standard, på bare med LEIV_ABONNEMENT=paa, og ukjente verdier stopper bygget", () => {
  assert.deepEqual(bygginnstillinger({}), { abonnement: false });
  assert.deepEqual(bygginnstillinger({ LEIV_ABONNEMENT: "av" }), { abonnement: false });
  assert.deepEqual(bygginnstillinger({ LEIV_ABONNEMENT: "paa" }), { abonnement: true });
  assert.throws(() => bygginnstillinger({ LEIV_ABONNEMENT: "true" }), /LEIV_ABONNEMENT må være «paa» eller «av»/);
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-byggfil-"));
  try {
    assert.deepEqual(skrivBygginnstillinger(mappe, {}), { abonnement: false });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(mappe, BYGGFIL), "utf8")), { abonnement: false });
    // Som skript: skriver filen i mappen det får, ut fra miljøet.
    const kjor = (env: Record<string, string>) =>
      spawnSync(process.execPath, [path.join(REPO, "scripts", "bygginnstillinger.mjs"), mappe], { encoding: "utf8", env: { PATH: process.env.PATH ?? "", ...env } });
    let r = kjor({});
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(mappe, BYGGFIL), "utf8")), { abonnement: false });
    r = kjor({ LEIV_ABONNEMENT: "paa" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(mappe, BYGGFIL), "utf8")), { abonnement: true });
    r = kjor({ LEIV_ABONNEMENT: "ja" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /LEIV_ABONNEMENT må være «paa» eller «av»/);
  } finally {
    fs.rmSync(mappe, { recursive: true, force: true });
  }
});

test("byggefilen leses ved siden av modulen i dist/, og bygget og pakkingen skriver den", () => {
  const pakke = JSON.parse(fs.readFileSync(path.join(REPO, "package.json"), "utf8"));
  assert.match(pakke.scripts["bygg:server"], /node scripts\/bygginnstillinger\.mjs$/);
  const pakk = fs.readFileSync(path.join(REPO, "app", "pakk.mjs"), "utf8");
  assert.match(pakk, /import \{ skrivBygginnstillinger \} from "\.\.\/scripts\/bygginnstillinger\.mjs";/);
  // Skrives før electron-builder startes.
  assert.ok(pakk.indexOf("skrivBygginnstillinger(path.join(") < pakk.indexOf('resolve("electron-builder/cli.js")'));
  assert.match(fs.readFileSync(path.join(REPO, "src", "bygginnstillinger.ts"), "utf8"), /new URL\("\.\/bygginnstillinger\.json", import\.meta\.url\)/);
  // electron-builder tar med hele dist/, også byggefilen.
  assert.match(fs.readFileSync(path.join(REPO, "electron-builder.yml"), "utf8"), /^ {2}- dist\/\*\*$/m);
});

test("arbeidsflyten: «abonnement» bare i private testbygg fra et privat repo, aldri i utgivelser, og de pakkede appene kontrolleres", () => {
  const yml = fs.readFileSync(path.join(REPO, ".github", "workflows", "skrivebordsapp.yml"), "utf8");
  const beskrivelse = /\n {6}abonnement:\n {8}description: "([^"]+)"\n {8}type: boolean\n {8}default: false\n/.exec(yml)?.[1];
  assert.ok(beskrivelse, "valget «abonnement» med beskrivelse");
  // Beskrivelsen står i skjemaet i Actions, og feilmeldingen i loggen: nøytralt, uten innlogging eller abonnement.
  assert.doesNotMatch(beskrivelse, /abonnement|innlogging|Claude|ChatGPT/i);
  for (const linje of yml.split("\n").filter((l) => /::error::|^\s+- name:/.test(l))) assert.doesNotMatch(linje, /abonnement[^»]|innlogging/i, linje.trim());
  const uttrykk = "LEIV_ABONNEMENT: ${{ github.event_name == 'workflow_dispatch' && inputs.abonnement && !inputs.utgivelse && github.event.repository.private && 'paa' || 'av' }}";
  const jobb = (navn: string) => {
    const start = yml.indexOf(`\n  ${navn}:\n`);
    const slutt = yml.slice(start + 1).search(/\n  [a-z-]+:\n/);
    return yml.slice(start, slutt < 0 ? undefined : start + 1 + slutt);
  };
  // Bare «bygg» kan få «paa». «signert» (utgivelsen) har alltid «av».
  assert.equal(yml.split(uttrykk).length - 1, 1);
  assert.ok(jobb("bygg").includes(uttrykk));
  assert.match(jobb("signert"), /\n {6}LEIV_ABONNEMENT: av\n/);
  assert.equal((yml.match(/LEIV_ABONNEMENT:/g) ?? []).length, 2);
  // «abonnement» stopper i et offentlig repo og sammen med «utgivelse», også i et privat repo.
  assert.match(
    yml,
    /if: github\.event_name == 'workflow_dispatch' && inputs\.abonnement && \(inputs\.utgivelse \|\| !github\.event\.repository\.private\)\n\s+shell: bash\n\s+run: \|\n\s+echo "::error::[^"]*aldri i en utgivelse[^"]*"\n\s+exit 1/,
  );
  // De pakkede appene kontrolleres etter pakkingen: i «bygg» mot verdien over, i «signert» alltid mot av.
  assert.match(jobb("bygg"), /node scripts\/bygginnstillinger\.mjs --kontroller "--forventet=\$LEIV_ABONNEMENT" "\$\{apper\[@\]\}"/);
  assert.match(jobb("signert"), /node scripts\/bygginnstillinger\.mjs --kontroller --forventet=av "\$\{apper\[@\]\}"/);
  for (const navn of ["bygg", "signert"]) {
    const j = jobb(navn);
    assert.ok(j.indexOf("--kontroller") < j.indexOf("node app/royktest.mjs"), `${navn}: kontrollen før røyktesten`);
    assert.ok(j.indexOf("--kontroller") < j.indexOf("actions/upload-artifact"), `${navn}: kontrollen før opplastingen`);
    assert.match(j, /apper=\(ut\/mac-arm64\/Leiv\.app ut\/mac\/Leiv\.app\); else apper=\(ut\/win-unpacked\)/);
  }
  // Ingen arbeidsflyt slår den på fast, og CI kontrollerer bygget.
  for (const fil of fs.readdirSync(path.join(REPO, ".github", "workflows"))) {
    const tekst = fs.readFileSync(path.join(REPO, ".github", "workflows", fil), "utf8");
    assert.doesNotMatch(tekst, /LEIV_ABONNEMENT:\s*["']?paa/, fil);
  }
  const ci = fs.readFileSync(path.join(REPO, ".github", "workflows", "ci.yml"), "utf8");
  assert.match(ci, /LEIV_ABONNEMENT: av/);
  assert.ok(ci.indexOf("node scripts/bygginnstillinger.mjs --kontroller dist") > ci.indexOf("npm run bygg"));
});

test("kontrollen av ferdige bygg: dist/, Leiv.app og win-unpacked, og prepack og eksportskriptet bruker den", () => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-byggkontroll-"));
  try {
    const mac = path.join(mappe, "Leiv.app", "Contents", "Resources", "app.asar.unpacked", "dist");
    const win = path.join(mappe, "win-unpacked", "resources", "app.asar.unpacked", "dist");
    fs.mkdirSync(mac, { recursive: true });
    fs.mkdirSync(win, { recursive: true });
    fs.writeFileSync(path.join(mac, BYGGFIL), JSON.stringify({ abonnement: false }));
    fs.writeFileSync(path.join(win, BYGGFIL), JSON.stringify({ abonnement: true }));
    assert.equal(kontrollerBygginnstillinger(path.join(mappe, "Leiv.app")), path.join(mac, BYGGFIL));
    assert.throws(() => kontrollerBygginnstillinger(path.join(mappe, "win-unpacked")), /\{"abonnement":true\}, ikke \{"abonnement":false\}/);
    assert.equal(kontrollerBygginnstillinger(path.join(mappe, "win-unpacked"), { abonnement: true }), path.join(win, BYGGFIL));
    assert.throws(() => kontrollerBygginnstillinger(mappe), /Fant ikke bygginnstillinger\.json/);
    const kjor = (...a: string[]) => spawnSync(process.execPath, [path.join(REPO, "scripts", "bygginnstillinger.mjs"), "--kontroller", ...a], { encoding: "utf8" });
    assert.equal(kjor(path.join(mappe, "Leiv.app")).status, 0);
    const r = kjor(path.join(mappe, "Leiv.app"), path.join(mappe, "win-unpacked"));
    assert.equal(r.status, 1);
    assert.match(r.stderr, /abonnement":true/);
    assert.equal(kjor("--forventet=paa", path.join(mappe, "win-unpacked")).status, 0);
    assert.equal(kjor("--forventet=ja", path.join(mappe, "win-unpacked")).status, 1);
  } finally {
    fs.rmSync(mappe, { recursive: true, force: true });
  }
  const pakke = JSON.parse(fs.readFileSync(path.join(REPO, "package.json"), "utf8"));
  assert.equal(pakke.scripts.prepack, "node scripts/bygginnstillinger.mjs --kontroller dist");
  const eksport = fs.readFileSync(path.join(REPO, "scripts", "offentlig", "lag-forste-commit.sh"), "utf8");
  for (const steg of ["npm ci", "npm run sjekk", "npm test", "npm run bygg"]) assert.match(eksport, new RegExp(`steg "${steg}" env -u LEIV_ABONNEMENT ${steg}`));
  assert.ok(eksport.indexOf("node scripts/bygginnstillinger.mjs --kontroller dist") > eksport.indexOf('steg "npm run bygg"'));
});

test("røyktesten: ChatGPT-samtalen bare med abonnement, ellers kontrolleres det motsatte", () => {
  const royk = fs.readFileSync(path.join(REPO, "app", "royktest.mjs"), "utf8");
  assert.match(royk, /if \(abonnement === true\) \{\n\s+if \(chatgptlogg\) \{\n\s+await provChatgpt\(/);
  assert.match(royk, /\} else \{\n\s+await provAbonnementAv\(side, chatgptlogg\);/);
  assert.equal((royk.match(/provChatgpt\(/g) ?? []).length, 1);
});
