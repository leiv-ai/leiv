/**
 * Hjelperne i grensesnittet for planlagte oppgaver (ui/src/planlagt-api.ts): at bryterne som tillatelsen styrer,
 * stemmer med det serveren faktisk avslår, at bare denne maskinen regnes som «Lokal», at nettverksfeil får en norsk
 * melding, at manglende koblinger oppdages, og at utkastet tas vare på. Isolert i en egen LEIV_HJEM. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-planlagt-ui-"));
process.env.LEIV_HJEM = hjem;

const ui = await import("../ui/src/planlagt-api.ts");
const { vurderPlanlagtInnebygd } = await import("../src/koblinger/index.ts");
const { VERKTOYGRUPPER } = await import("../src/agent/verktoy.ts");

const opprinneligFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = opprinneligFetch;
  fs.rmSync(hjem, { recursive: true, force: true });
});

/* ---------- Tillatelser og brytere ---------- */

test("låste brytere stemmer med det serveren avslår i en planlagt kjøring", (t) => {
  // Arbeidsmappen ligger utenfor LEIV_HJEM: Serveren sperrer Leivs egen datamappe.
  const arbeidsmappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-planlagt-ui-arbeid-"));
  t.after(() => fs.rmSync(arbeidsmappe, { recursive: true, force: true }));
  const grupper = new Map(VERKTOYGRUPPER.map((g) => [g.id, g]));
  for (const tillatelser of ["les", "skriv", "full"] as const) {
    for (const gruppeId of ["filer-skriv", "kommandoer"]) {
      const g = grupper.get(gruppeId);
      assert.ok(g, `fant ikke gruppen ${gruppeId}`);
      const sperre = ui.sperreFor(gruppeId, tillatelser);
      for (const navn of [...g.verktoy, ...(g.claudeCode ?? [])]) {
        const input = gruppeId === "filer-skriv" ? { sti: "notat.md", file_path: path.join(arbeidsmappe, "notat.md") } : { kommando: "ls" };
        const { utfall } = vurderPlanlagtInnebygd(navn, input, { tillatelser, arbeidsmappe });
        if ((gruppeId === "kommandoer" && navn !== "kjor_kommando") || (sperre && !sperre.pa)) assert.equal(utfall, "nekt", `${tillatelser}: ${navn} er låst av i grensesnittet, men serveren tillater det`);
        else assert.equal(utfall, "fri", `${tillatelser}: ${navn} kan slås på i grensesnittet, men serveren avslår det`);
      }
    }
  }
});

test("bare «Endre filer» og «Kjøre kommandoer» styres av tillatelsen", () => {
  for (const g of VERKTOYGRUPPER) {
    if (g.id === "filer-skriv" || g.id === "kommandoer") continue;
    for (const t of ["les", "skriv", "full"] as const) assert.equal(ui.sperreFor(g.id, t), null, `${g.id} i ${t}`);
  }
  assert.equal(ui.sperreFor("kobling:gmail", "les"), null);
  assert.match(ui.sperreFor("filer-skriv", "les")!.grunn, /Krever/);
  assert.equal(ui.sperreFor("filer-skriv", "skriv"), null);
  assert.deepEqual(ui.sperreFor("kommandoer", "skriv"), { pa: false, grunn: "Krever «Full tilgang»." });
  assert.equal(ui.sperreFor("kommandoer", "full"), null);
});

test("tekstene om tillatelsene lover ikke mer enn serveren holder", () => {
  const tekst = Object.fromEntries(ui.TILLATELSER.map((t) => [t.id, t.tekst]));
  assert.deepEqual(Object.keys(tekst), ["les", "skriv", "full"]);
  // «skriv» gir ikke lenger klikk og utfylling på nettsider. Det krever bryteren
  // «Klikke og fylle ut på nettsider» for oppgaven (vurderGodkjenning, `nettleserhandlinger`), som er av som standard.
  assert.doesNotMatch(tekst.skriv, /skjema|klikke/);
  assert.match(tekst.skriv, /Kjører ingen kommandoer/);
  assert.match(ui.NETTLESERHANDLINGER.pa, /klikke, fylle ut og sende inn skjemaer på nettsteder du har godkjent, uten at noen følger med/);
  // Bryteren vises bare når oppgaven har en nettleser og ikke bare leser.
  assert.equal(ui.visNettleserhandlinger("les", true), false);
  assert.equal(ui.visNettleserhandlinger("skriv", false), false);
  assert.equal(ui.visNettleserhandlinger("skriv", true), true);
  assert.equal(ui.visNettleserhandlinger("full", true), true);
  // Kommandoene må være avgrenset til prosjektmappen.
  assert.match(tekst.full, /kommandoer i arbeidsmappen/);
  assert.match(tekst.full, /tilkoblede tjenester/);
  assert.doesNotMatch(tekst.full, /endringer i koblingene/);
});

test("«Anbefalt» følger eksemplet, ellers den tryggeste tillatelsen", () => {
  assert.equal(ui.anbefaltTillatelse(), "les");
  for (const m of ui.MALER) assert.equal(ui.anbefaltTillatelse(m), m.tillatelser);
  // Eksemplene lagrer filer, så de trenger minst «skriv».
  for (const m of ui.MALER) assert.notEqual(m.tillatelser, "les", m.id);
});

/* ---------- Lokal, eget nett eller sky ---------- */

test("bare denne maskinen regnes som lokal", () => {
  const sted = (baseUrl?: string, type: "openai-kompatibel" | "ollama" = "openai-kompatibel", ekstra: { bekreftetLokal?: boolean } = { bekreftetLokal: true }) =>
    ui.modellsted({ id: "x", navn: "X", type, ...(baseUrl ? { baseUrl } : {}), ...ekstra });

  for (const url of ["http://localhost:1234/v1", "http://127.0.0.1:8080/v1", "http://[::1]:8000/v1"]) {
    assert.deepEqual(sted(url), { sted: "lokal", lokal: true, leverandor: "maskinen din" }, url);
    // Uten bekreftelse kan programmet på maskinen sende videre. Modellen vises som ukjent og får samme regler som sky.
    assert.deepEqual(sted(url, "openai-kompatibel", {}), { sted: "ukjent", lokal: false, leverandor: new URL(url).origin }, url);
  }
  // Ollamas standardport alene er ikke nok. Med tilbyderen Leiv setter når Ollama er kjent igjen, er modellen lokal.
  assert.deepEqual(sted("http://127.0.0.1:11434/v1", "openai-kompatibel", {}), { sted: "ukjent", lokal: false, leverandor: "http://127.0.0.1:11434" });
  assert.equal(ui.modellsted({ id: "o", navn: "O", type: "openai-kompatibel", tilbyder: "ollama", baseUrl: "http://127.0.0.1:11434/v1" }).sted, "lokal");
  assert.equal(sted("http://127.0.0.1:11434", "ollama", {}).sted, "lokal");
  for (const url of ["https://192.168.1.50:8000/v1", "http://10.0.0.7/v1", "https://gpu-boks:8000/v1", "https://server.lan/v1", "http://[fd12::1]/v1"]) {
    assert.deepEqual(sted(url), { sted: "nett", lokal: false, leverandor: new URL(url).origin }, url);
  }
  for (const url of ["https://server.firma.no/v1", "http://8.8.8.8/v1", "http://127.1.2.3/v1", "http://gpu.localhost/v1", "http://0.0.0.0:11434"]) {
    assert.deepEqual(sted(url), { sted: "sky", lokal: false, leverandor: new URL(url).origin }, url);
  }
  assert.deepEqual(sted("https://api.mistral.ai/v1"), { sted: "sky", lokal: false, leverandor: "Mistral AI" });
  // Uten adresse vet vi ikke hvor en OpenAI-kompatibel modell er. Ollama uten adresse kjører på maskinen.
  assert.equal(sted(undefined).lokal, false);
  assert.equal(sted("ikke en adresse").lokal, false);
  assert.equal(sted(undefined, "ollama").sted, "lokal");
  assert.equal(sted("http://192.168.1.20:11434", "ollama").sted, "nett");
  assert.deepEqual(ui.modellsted({ id: "c", navn: "Claude", type: "claude-code" }), { sted: "sky", lokal: false, leverandor: "Anthropic" });
  assert.deepEqual(ui.modellsted({ id: "o", navn: "ChatGPT", type: "codex" }), { sted: "sky", lokal: false, leverandor: "OpenAI" });
});

/* ---------- Nettverksfeil ---------- */

test("nettverksfeil får en norsk melding, mens feil fra serveren og avbrudd slipper gjennom", async () => {
  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch");
  }) as typeof fetch;
  const forventet = { message: "Fikk ikke kontakt med Leiv. Sjekk at Leiv kjører." };
  await assert.rejects(ui.planlagtApi.liste(), forventet);
  await assert.rejects(ui.planlagtApi.hent("abc"), forventet);
  await assert.rejects(ui.planlagtApi.oppdater("abc", { aktiv: false }), forventet);
  await assert.rejects(ui.planlagtApi.kjor("abc"), forventet);
  await assert.rejects(ui.planlagtApi.slett("abc"), forventet);
  await assert.rejects(ui.planlagtApi.autostart(), forventet);
  await assert.rejects(ui.planlagtApi.forhandsvis({ type: "cron", uttrykk: "30 7 * * 1-5" }), forventet);
  await assert.rejects(ui.planlagtApi.settAutostart(false), forventet);

  globalThis.fetch = (async () => {
    throw new DOMException("Avbrutt", "AbortError");
  }) as typeof fetch;
  await assert.rejects(ui.planlagtApi.forhandsvis({ type: "cron", uttrykk: "30 7 * * 1-5" }), { name: "AbortError" });

  globalThis.fetch = (async () => new Response(JSON.stringify({ feil: "Fant ikke den planlagte oppgaven." }), { status: 404 })) as typeof fetch;
  await assert.rejects(ui.planlagtApi.hent("finnes-ikke"), { message: "Fant ikke den planlagte oppgaven." });
  globalThis.fetch = opprinneligFetch;
});

/* ---------- Koblinger oppdraget trenger ---------- */

test("oppdrag som nevner e-post eller kalender uten kobling, gir én linje", () => {
  const morgenbrief = ui.MALER.find((m) => m.id === "morgenbrief")!.oppdrag;
  assert.deepEqual(ui.koblingsbehov(morgenbrief), ["e-post", "kalender"]);
  assert.deepEqual(ui.koblingsbehov("Lag månedsrapport om saksbehandlingstid fra regnearket."), []);
  assert.deepEqual(ui.koblingsbehov("Sjekk innboksen og eposten"), ["e-post"]);

  const g = (type: "epost" | "kalender" | "nettleser" | "mcp", navn: string, beskrivelse = "") => ({ id: `kobling:${navn}`, navn, beskrivelse, type, dynamisk: true });
  assert.deepEqual(ui.manglendeKoblinger(morgenbrief, []), ["e-post", "kalender"]);
  assert.equal(ui.koblingsvarsel(ui.manglendeKoblinger(morgenbrief, [])), "Oppdraget nevner e-post og kalender, men ingen av dem er koblet til.");
  assert.deepEqual(ui.manglendeKoblinger(morgenbrief, [g("epost", "Gmail")]), ["kalender"]);
  assert.equal(ui.koblingsvarsel(["kalender"]), "Oppdraget nevner kalender, men ingen kalender er koblet til.");
  assert.equal(ui.koblingsvarsel(["e-post"]), "Oppdraget nevner e-post, men ingen e-post er koblet til.");
  assert.deepEqual(ui.manglendeKoblinger(morgenbrief, [g("epost", "Gmail"), g("kalender", "Jobbkalender")]), []);
  // Microsoft 365 er en MCP-kobling som dekker begge.
  assert.deepEqual(ui.manglendeKoblinger(morgenbrief, [g("mcp", "Microsoft 365 og Outlook", "Verktøy: Les og skriv e-post, se og lag kalenderavtaler")]), []);
  // En nettleser eller en annen MCP-server dekker ingen av dem.
  assert.deepEqual(ui.manglendeKoblinger(morgenbrief, [g("nettleser", "Leivs egen nettleser"), g("mcp", "GitHub", "Les og arbeid med repoer")]), ["e-post", "kalender"]);
  // Faste verktøygrupper teller ikke.
  assert.deepEqual(ui.manglendeKoblinger("Les e-posten", [{ navn: "Lovdata", beskrivelse: "e-post" }]), ["e-post"]);
  assert.equal(ui.koblingsvarsel([]), "");
});

/* ---------- Utkast ---------- */

class Minnelager implements Storage {
  private data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  clear() {
    this.data.clear();
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
  setItem(k: string, v: string) {
    this.data.set(k, String(v));
  }
}

test("utkastet tas vare på og leses tilbake, også når det er ødelagt", () => {
  const lager = new Minnelager();
  Object.defineProperty(globalThis, "sessionStorage", { value: lager, configurable: true });
  try {
    const standard: import("../ui/src/planlagt-api.ts").Oppgaveskjema = {
      navn: "",
      oppdrag: "",
      tid: ui.tomtTidsplanskjema("Europe/Oslo"),
      modellId: "",
      styrke: "",
      arbeidsmappe: "/hjem/arbeid",
      tillatelser: "les",
      kjorHvisGlemt: true,
      varsle: true,
    };
    const nokkel = ui.utkastnokkel("ny");
    assert.equal(ui.utkastnokkel("ny"), ui.utkastnokkel("ny"));
    assert.notEqual(ui.utkastnokkel("abc"), nokkel);
    assert.equal(ui.lesUtkast(nokkel, standard), null);

    const skjema = { ...standard, navn: "Morgenbrief", oppdrag: "Les e-posten.", tillatelser: "skriv" as const, styrke: "hoy" as const, tid: { ...standard.tid, dager: [1, 3] } };
    ui.lagreUtkast(nokkel, { skjema, pa: { kommandoer: false }, mal: "morgenbrief" });
    assert.deepEqual(ui.lesUtkast(nokkel, standard), { skjema, pa: { kommandoer: false }, mal: "morgenbrief" });

    // Felt som mangler eller er feil, hentes fra standarden.
    lager.setItem(nokkel, JSON.stringify({ skjema: { navn: 5, oppdrag: "Hei", tillatelser: "alt", styrke: "ekstrem", tid: { type: "aarlig", dager: [0, 2, 9] } }, pa: { a: true, b: "ja" }, grunnlag: "2026-01-01" }));
    const u = ui.lesUtkast(nokkel, standard);
    assert.ok(u);
    assert.equal(u.skjema.navn, "");
    assert.equal(u.skjema.oppdrag, "Hei");
    assert.equal(u.skjema.tillatelser, "les");
    assert.equal(u.skjema.styrke, "", "ukjent styrke: standarden");
    assert.equal(u.skjema.tid.type, "ukentlig");
    assert.deepEqual(u.skjema.tid.dager, [2]);
    assert.deepEqual(u.pa, { a: true });
    assert.equal(u.grunnlag, "2026-01-01");

    lager.setItem(nokkel, "{ikke json");
    assert.equal(ui.lesUtkast(nokkel, standard), null);
    lager.setItem(nokkel, JSON.stringify([1, 2]));
    assert.equal(ui.lesUtkast(nokkel, standard), null);

    ui.fjernUtkast(nokkel);
    assert.equal(lager.getItem(nokkel), null);
  } finally {
    Reflect.deleteProperty(globalThis, "sessionStorage");
  }
  // Uten sessionStorage (eller når den er sperret) skjer ingenting.
  assert.doesNotThrow(() => ui.lagreUtkast("x", { skjema: {} as never, pa: {} }));
  assert.equal(ui.lesUtkast("x", {} as never), null);
});
