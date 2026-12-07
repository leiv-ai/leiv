/**
 * «Tillat alltid i denne samtalen» for Claude Codes verktøy gjelder bare det kortet viste:
 * - `Monitor` kjører en kommando i bakgrunnen. Kortet viser kommandoen og godkjenningen gjelder ett kall.
 * - `WebFetch`: valget gjelder bare det samme nettstedet (`domene:<vert>`), ikke andre adresser. Adresser på maskinen og i
 *   det lokale nettverket får aldri valget. Et nytt nettsted gir kort også med full tilgang.
 * - Verktøy Leiv ikke kjenner, får ingen nøkkel, og kortet viser ikke valget.
 * - Et gammelt valg for hele verktøyet («WebFetch», «Monitor») slipper ikke gjennom noe lenger.
 * - Codex får ikke lese hele mappen til et program som er installert i hjemmemappen, bare programmappen og bibliotekene.
 * Mot de ekte modulene (alltidNokkelFor, vurderInternGodkjenning, handling og codexLesbareMapper). Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-tillat-verktoy-")));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
const arbeid = path.join(rot, "Prosjekt");
fs.mkdirSync(arbeid);
fs.writeFileSync(path.join(arbeid, "bygg.log"), "bygget gikk bra\n");
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { alltidNokkelFor } = await import("../src/agent/verktoy.ts");
const { vurderInternGodkjenning, beskrivHandling } = await import("../src/agent/interngodkjenning.ts");
const { nyOkt } = await import("../src/okter.ts");
const { handling } = await import("../ui/src/komponenter/samtale/stegtekst.ts");
const { beskrivTillatelse } = await import("../ui/src/komponenter/samtale/tillatelser.ts");
const { codexLesbareMapper } = await import("../src/leverandorer/ekstern.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

/** En tur i «Spør først» der brukeren svarer etter tur fra `svar` (det siste svaret gjelder resten). Gir kortene. */
function lagTur(...svar: ("alltid" | true | false)[]) {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  const kort: { navn: string; beskrivelse: string; alltid?: boolean }[] = [];
  let n = 0;
  const tur = {
    okt,
    arbeidsmappe: arbeid,
    signal: new AbortController().signal,
    emit: (h: { type: string; navn?: string; beskrivelse?: string; alltid?: boolean }) => {
      if (h.type === "godkjenning") kort.push({ navn: h.navn ?? "", beskrivelse: h.beskrivelse ?? "", ...(h.alltid === false ? { alltid: false } : {}) });
    },
    vent: async () => svar[Math.min(n++, svar.length - 1)]!,
  };
  const kall = (navn: string, input: Record<string, unknown>) => vurderInternGodkjenning({ okt: okt.id, navn, input }, tur as never);
  return { okt, kort, kall };
}

test("nøkkelen dekker inndataene: kommandoen for kjor_kommando, nettstedet for WebFetch, og ingen for ukjente verktøy", () => {
  assert.equal(alltidNokkelFor("kjor_kommando", { kommando: " tail -n 20 bygg.log " }, arbeid).split("\u0000")[0], "kommando:tail -n 20 bygg.log");
  assert.equal(alltidNokkelFor("kjor_kommando", {}, arbeid), "");
  // Claude Codes kommandoverktøy får aldri en nøkkel.
  for (const navn of ["Bash", "PowerShell", "Monitor"]) assert.equal(alltidNokkelFor(navn, { command: "tail -n 20 bygg.log" }, arbeid), "", navn);
  assert.equal(alltidNokkelFor("WebFetch", { url: "https://Lovdata.no./dokument/NL/lov/1967-02-10", prompt: "x" }, arbeid), "domene:lovdata.no");
  assert.equal(alltidNokkelFor("WebFetch", { url: "https://lovdata.no@annet.example/sti" }, arbeid), "domene:annet.example", "vertsnavnet, ikke brukernavnet");
  for (const url of ["", "ftp://lovdata.no/x", "ikke en adresse med mellomrom", 42]) assert.equal(alltidNokkelFor("WebFetch", { url }, arbeid), "", String(url));
  // Verktøy Leiv ikke kjenner (også nye kommandoverktøy i senere versjoner av Claude Code): ingen nøkkel.
  for (const navn of ["EnterWorktree", "CronCreate", "BackgroundShell", "mcp__ukjent__kjor"]) assert.equal(alltidNokkelFor(navn, { command: "id" }, arbeid), "", navn);
  // Verktøy der valget kan gjelde hele verktøyet.
  for (const navn of ["WebSearch", "Workflow", "Agent", "Task", "lag_figur"]) assert.equal(alltidNokkelFor(navn, {}, arbeid), navn, navn);
  assert.equal(beskrivTillatelse("domene:lovdata.no").navn, "Nettstedet lovdata.no");
  assert.equal(beskrivTillatelse(alltidNokkelFor("kjor_kommando", { kommando: "tail -n 20 bygg.log" }, arbeid)).navn, "Kommandoen «tail -n 20 bygg.log»");
});

test("Monitor: godkjenningen gjelder én gang, også når samme kommando gjentas", async () => {
  const { okt, kort, kall } = lagTur("alltid", false);
  const command = "tail -f bygg.log";
  assert.deepEqual(await kall("Monitor", { command }), { godkjent: true });
  assert.deepEqual(okt.alltidTillatt, []);
  assert.equal((await kall("Monitor", { command })).godkjent, false);
  assert.deepEqual(kort, [
    { navn: "Monitor", beskrivelse: `Kjøre kommandoen: ${command}`, alltid: false },
    { navn: "Monitor", beskrivelse: `Kjøre kommandoen: ${command}`, alltid: false },
  ]);
});

test("Bash og Monitor: en enkel lesende kommando i arbeidsmappen får alltid et kort uten «Tillat alltid»", async () => {
  const { okt, kort, kall } = lagTur("alltid");
  assert.deepEqual(await kall("Bash", { command: "cat bygg.log" }), { godkjent: true });
  assert.deepEqual(await kall("Monitor", { command: "cat bygg.log" }), { godkjent: true });
  assert.deepEqual(await kall("Bash", { command: "cat bygg.log" }), { godkjent: true });
  assert.deepEqual(kort.map((k) => [k.navn, k.alltid]), [["Bash", false], ["Monitor", false], ["Bash", false]]);
  assert.deepEqual(okt.alltidTillatt, []);
});

test("WebFetch: «Tillat alltid» gjelder bare nettstedet på kortet, ikke andre adresser", async () => {
  const { okt, kort, kall } = lagTur("alltid", false);
  assert.deepEqual(await kall("WebFetch", { url: "https://lovdata.no/dokument/NL/lov/1967-02-10", prompt: "Les" }), { godkjent: true });
  assert.deepEqual(okt.alltidTillatt, ["domene:lovdata.no"]);
  // Samme nettsted, en annen side: ingen nytt kort.
  assert.deepEqual(await kall("WebFetch", { url: "https://lovdata.no/sok?q=forvaltningsloven", prompt: "Les" }), { godkjent: true });
  assert.equal(kort.length, 1);
  // Et annet nettsted, også med lovdata.no som brukernavn og som del av vertsnavnet: nytt kort, og brukeren avslår.
  for (const url of ["https://annet.example/samle?d=12345", "https://lovdata.no@annet.example/", "https://lovdata.no.annet.example/", "https://sub.lovdata.no/"]) {
    const før = kort.length;
    assert.equal((await kall("WebFetch", { url, prompt: "Les" })).godkjent, false, url);
    assert.equal(kort.length, før + 1, `nytt kort for ${url}`);
  }
  assert.deepEqual(okt.alltidTillatt, ["domene:lovdata.no"]);
});

test("WebFetch med full tilgang: et nytt nettsted gir kort, et nettsted brukeren har godkjent i samtalen gjør ikke det", async () => {
  const { okt, kort, kall } = lagTur("alltid", false);
  okt.tilgang = "full";
  // Andre verktøy godkjennes fortsatt uten kort med full tilgang.
  assert.deepEqual(await kall("WebSearch", { query: "forvaltningsloven" }), { godkjent: true });
  assert.equal(kort.length, 0);
  assert.deepEqual(await kall("WebFetch", { url: "https://lovdata.no/dokument/NL/lov/1967-02-10", prompt: "Les" }), { godkjent: true });
  assert.equal(kort.length, 1, "kort for et nytt nettsted");
  assert.equal(kort[0]!.alltid, undefined, "kortet tilbyr «Tillat alltid» for nettstedet");
  assert.deepEqual(okt.alltidTillatt, ["domene:lovdata.no"]);
  assert.deepEqual(await kall("WebFetch", { url: "https://lovdata.no/sok?q=forvaltningsloven", prompt: "Les" }), { godkjent: true });
  assert.equal(kort.length, 1, "ingen nye kort for et godkjent nettsted");
  for (const url of ["https://annet.example/samle?d=12345", "https://lovdata.no@annet.example/", "http://192.168.1.1/", "ftp://lovdata.no/x"]) {
    const før = kort.length;
    assert.equal((await kall("WebFetch", { url, prompt: "Les" })).godkjent, false, url);
    assert.equal(kort.length, før + 1, `nytt kort for ${url}`);
  }
  assert.deepEqual(okt.alltidTillatt, ["domene:lovdata.no"]);
});

test("WebFetch til maskinen eller det lokale nettverket: kortet viser ikke «Tillat alltid», og valget lagres ikke", async () => {
  const { okt, kort, kall } = lagTur("alltid");
  for (const url of ["http://127.0.0.1:6760/api", "http://localhost/", "http://192.168.1.1/"]) {
    await kall("WebFetch", { url, prompt: "Les" });
    assert.equal(kort.at(-1)?.alltid, false, url);
  }
  assert.equal(kort.length, 3);
  assert.deepEqual(okt.alltidTillatt, []);
});

test("et ukjent verktøy fra Claude Code får kort uten «Tillat alltid», og spør hver gang", async () => {
  const { okt, kort, kall } = lagTur("alltid");
  await kall("BackgroundShell", { command: "id" });
  await kall("BackgroundShell", { command: "id" });
  assert.equal(kort.length, 2);
  assert.ok(kort.every((k) => k.alltid === false));
  assert.deepEqual(okt.alltidTillatt, []);
});

test("et gammelt valg for hele verktøyet («WebFetch», «Monitor») slipper ikke gjennom noe lenger", async () => {
  const { okt, kort, kall } = lagTur(false);
  okt.alltidTillatt.push("WebFetch", "Monitor");
  assert.equal((await kall("WebFetch", { url: "https://annet.example/", prompt: "x" })).godkjent, false);
  assert.equal((await kall("Monitor", { command: "id" })).godkjent, false);
  assert.equal(kort.length, 2);
});

test("kortet i grensesnittet viser kommandoen for Monitor og PowerShell, som for Bash", () => {
  for (const navn of ["Bash", "Monitor", "PowerShell"]) {
    const h = handling({ navn, input: { command: "tail -f bygg.log" } });
    assert.equal(h.type, "kommando", navn);
    assert.equal(h.setning, "Kjøre en kommando", navn);
    assert.ok(h.kommando?.includes("tail -f bygg.log"), navn);
  }
  assert.equal(beskrivHandling("Monitor", { command: "tail -f bygg.log" }), "Kjøre kommandoen: tail -f bygg.log");
});

test("Codex: et program installert i hjemmemappen gir lesing av programmappen og bibliotekene, ikke mappen med nøkler", { skip: process.platform === "win32" }, () => {
  const mk = (...d: string[]) => {
    const m = path.join(...d);
    fs.mkdirSync(m, { recursive: true });
    return m;
  };
  const program: string[] = [];
  for (const [mappe, fil] of [
    [".pulumi", "credentials.json"],
    [".fly", "config.yml"],
    [".lmstudio", path.join("conversations", "1.conversation.json")],
  ] as const) {
    program.push(mk(rot, mappe, "bin"));
    mk(path.dirname(path.join(rot, mappe, fil)));
    fs.writeFileSync(path.join(rot, mappe, fil), "hemmelig\n");
  }
  const lib = mk(rot, ".pulumi", "lib");
  // Et program i hjemmemappen som er lenket fra ~/.local/bin, gir heller ikke hele mappen.
  const lokal = mk(rot, ".local", "bin");
  const verktoy = mk(rot, ".verktoy", "bin");
  fs.writeFileSync(path.join(verktoy, "v"), "#!/bin/sh\n", { mode: 0o755 });
  fs.writeFileSync(path.join(rot, ".verktoy", "token.json"), "hemmelig\n");
  fs.symlinkSync(path.join(verktoy, "v"), path.join(lokal, "v"));
  // Versjonsbehandlere uten nøkler får fortsatt hele installasjonen.
  const pyenv = mk(rot, ".pyenv", "shims");
  mk(rot, ".pyenv", "versions", "3.12.0", "bin");
  const nvm = mk(rot, ".nvm", "versions", "node", "v22.0.0", "bin");
  // ~/bin: bare selve mappen.
  const egenBin = mk(rot, "bin");

  const env = { PATH: [...program, lokal, pyenv, nvm, egenBin].join(path.delimiter) };
  const m = codexLesbareMapper("/usr/bin/codex-finnes-ikke", { env, plattform: "linux" });
  for (const p of program) assert.ok(m.includes(p), `programmappen ${p} mangler i ${m.join(" ")}`);
  assert.ok(m.includes(lib), "lib ved siden av programmappen");
  assert.ok(m.includes(verktoy), "programmappen en lenke peker til");
  for (const nei of [".pulumi", ".fly", ".lmstudio", ".verktoy"].map((d) => path.join(rot, d))) {
    assert.ok(!m.includes(nei), `${nei} i ${m.join(" ")}`);
  }
  assert.ok(!m.some((x) => x === path.join(rot, ".lmstudio", "conversations") || x.startsWith(path.join(rot, ".lmstudio", "conversations"))));
  assert.ok(m.includes(path.dirname(pyenv)), "pyenv: hele installasjonen");
  assert.ok(m.includes(path.dirname(nvm)), "nvm: hele versjonen");
  assert.ok(m.includes(egenBin) && !m.includes(path.join(rot, "lib")) && !m.includes(rot), "~/bin: bare mappen selv");
});
