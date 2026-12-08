/**
 * Instruksen for planlagte oppgaver: Borealis 4B gjentok avsnittet «# Planlagt oppgave», som lå
 * sist i instruksen, i stedet for å løse oppdraget. Nå står reglene i tilgangsmodusen, og oppdraget står helt sist.
 * Prøvd mot ekte Ollama. Her testes bare oppbygningen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-planlagt-instruks-"));
process.env.LEIV_HJEM = hjem;

const { byggSystemprompt, oppdragTillegg, planlagtTilgang } = await import("../src/agent/systemprompt.ts");
const { lesKonfig } = await import("../src/konfig.ts");
const { kjorTur } = await import("../src/agent/lokke.ts");
const { nyOkt, hentOkt } = await import("../src/okter.ts");

after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const OPPDRAG = "Skriv én kort setning om at testen av planlagte oppgaver virker";
const lag = (planlagt?: { navn?: string; tillatelser: "les" | "skriv" | "full"; oppdrag?: string }, leverandor: "ollama" | "anthropic" = "ollama") =>
  byggSystemprompt({ konfig: lesKonfig(), arbeidsmappe: "/tmp/arbeid", tilgang: "spor-forst", leverandor, borealisInstallert: true, planlagt });

test("planlagt oppgave: oppdraget står sist og gjentas ordrett", () => {
  const s = lag({ navn: "Ukesrapport", tillatelser: "les", oppdrag: `  ${OPPDRAG}  ` });
  assert.ok(s.endsWith(`«${OPPDRAG}»\n\nGjør nøyaktig det brukeren ba om, og svar med selve resultatet: ber oppdraget om en tekst, skal teksten stå i svaret. Ikke skriv om deg selv eller om instruksene over.`), s.slice(-300));
  assert.equal(s.match(/^# Oppdraget$/gm)?.length, 1);
  assert.ok(s.lastIndexOf("# Oppdraget") > s.lastIndexOf("Dagens dato er"), "oppdraget kommer etter resten av instruksen");
  assert.ok(!/^# Planlagt oppgave/m.test(s), "ikke noe eget avsnitt som en liten modell kan gjenta");
  assert.ok(!/\{[a-z_]+\}/.test(s), "ingen plassholdere igjen");
});

test("planlagt oppgave: reglene står i tilgangsmodusen", () => {
  const s = lag({ navn: "Ukesrapport", tillatelser: "skriv", oppdrag: OPPDRAG });
  const linje = s.split("\n").find((l) => l.startsWith("- Tilgangsmodus: "))!;
  assert.equal(linje, `- Tilgangsmodus: ${planlagtTilgang({ navn: "Ukesrapport", tillatelser: "skriv" })}.`);
  assert.match(linje, /planlagt oppgave \(«Ukesrapport»\), uten at brukeren er til stede\./);
  assert.match(linje, /opprette og endre filer i arbeidsmappen og lage e-postutkast/);
  assert.match(linje, /Ikke still spørsmål/);
  assert.match(linje, /prøver du ikke en omvei/);
  assert.match(linje, /de første setningene vises i varselet/);
  assert.match(lag({ tillatelser: "les" }), /Tilgangsmodus: planlagt oppgave, uten at brukeren er til stede\. Du kan bare lese/);
});

test("uten oppdragsteksten peker slutten på meldingen fra brukeren", () => {
  const s = lag({ tillatelser: "full" });
  assert.ok(s.endsWith(oppdragTillegg()));
  assert.match(oppdragTillegg(), /^# Oppdraget\nOppdraget står i meldingen fra brukeren rett etter dette\./);
  assert.equal(oppdragTillegg("   "), oppdragTillegg());
});

test("vanlige samtaler får ikke oppdragsavsnittet", () => {
  const s = lag();
  assert.ok(!s.includes("# Oppdraget"));
  assert.match(s, /Tilgangsmodus: «Spør først»/);
});

test("lokale modeller får ferdighetene uten beskrivelse, så instruksen får plass i 4096 token", () => {
  const lokal = lag(undefined, "ollama");
  const sky = lag(undefined, "anthropic");
  assert.match(lokal, /^- `nynorsk` – Nynorsk$/m);
  assert.match(sky, /^- `nynorsk` – Nynorsk: /m);
  assert.ok(lokal.length < sky.length - 1500, `${lokal.length} mot ${sky.length}`);
});

test("instruksen ber om filverktøy i stedet for kommandoer, og kjenner tilgangsnivåene for planlagte oppgaver", async () => {
  const { TILLATELSER } = await import("../ui/src/planlagt-api.ts");
  for (const leverandor of ["ollama", "anthropic"] as const) {
    const s = lag(undefined, leverandor);
    // Claude Code lagret filer med en heredoc i Bash, så brukeren fikk «Kjøre en kommando?» i stedet for filkortet.
    // Brukeren ser filen før den lagres bare i «Spør først». Med full tilgang lagres den uten å spørre.
    assert.match(s, /^- Lag og endre filer med filverktøyene, ikke med kommandoer som `cat > fil`\. I «Spør først» ser brukeren da filen før den lagres\./m);
    assert.doesNotMatch(s, /Da ser brukeren filen før den lagres/);
    // Samme navn som valgene på siden Planlagt (ui/src/planlagt-api.ts).
    const linje = s.split("\n").find((l) => l.startsWith("- Planlagte oppgaver i Leiv har tre tilgangsnivåer: "));
    assert.ok(linje, leverandor);
    for (const t of TILLATELSER) assert.ok(linje.includes(`«${t.tittel}»`), `${leverandor}: ${t.tittel}`);
  }
  // Tillegget til Claude Code og Codex sier det samme med deres egne verktøy.
  const { MCP_TILLEGG } = await import("../src/agent/systemprompt.ts");
  assert.match(MCP_TILLEGG, /Lag og endre filer med filverktøyene dine \(for eksempel Write og Edit\), ikke med en kommando\. I «Spør først» ser brukeren da filen i Leiv før den lagres\./);
  // Claude Codes spørreskjema (AskUserQuestion) er sperret, så agenten spør i svaret.
  assert.match(MCP_TILLEGG, /Når du trenger svar fra brukeren, stiller du spørsmålet i svaret ditt\./);
});

/* ---------- Hele turen: oppdraget når modellen, og svaret lagres én gang ---------- */

async function lytt(server: http.Server): Promise<number> {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  return (server.address() as AddressInfo).port;
}

test("planlagt tur: instruksen slutter med oppdraget, og svaret lagres bare én gang (ingen automatisk vask)", async () => {
  const SVAR = "Testen av planlagte oppgaver virker, og svaret er langt nok til at automatisk språkvask ville ha slått til.";
  const systemer: string[] = [];
  const modell = http.createServer(async (req, res) => {
    let kropp = "";
    for await (const d of req) kropp += d;
    systemer.push(JSON.parse(kropp).messages[0].content);
    res.setHeader("content-type", "text/event-stream");
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: SVAR }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
  });
  let vaskinger = 0;
  const ollama = http.createServer(async (req, res) => {
    for await (const _ of req);
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/version") return res.end(JSON.stringify({ version: "test" }));
    if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M", size: 3.3e9 }] }));
    vaskinger++;
    res.end(JSON.stringify({ message: { content: SVAR.replace("virker", "fungerer") } }));
  });
  try {
    const [mp, op] = [await lytt(modell), await lytt(ollama)];
    const arbeid = fs.mkdtempSync(path.join(hjem, "arbeid-"));
    fs.writeFileSync(
      path.join(hjem, "konfig.json"),
      JSON.stringify({
        oppsettFullfort: true,
        autoVask: true,
        borealis: { aktiv: true, modell: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M", ollamaUrl: `http://127.0.0.1:${op}`, avslatt: false },
        modeller: [{ id: "lokal", navn: "Lokal", type: "openai-kompatibel", modell: "x", baseUrl: `http://127.0.0.1:${mp}/v1` }],
        standardModell: "lokal",
        arbeidsmappe: arbeid,
      }),
    );
    const tur = async (planlagt: boolean) => {
      const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "lokal" });
      await kjorTur({
        okt,
        tekst: OPPDRAG,
        emit: () => {},
        signal: new AbortController().signal,
        godkjenninger: { vent: async () => false },
        mcpMiljo: () => ({ LEIV_URL: "", LEIV_TOKEN: "" }),
        ...(planlagt ? { planlagt: { tillatelser: "les" as const, navn: "Ukesrapport" } } : {}),
      });
      return hentOkt(okt.id)!.meldinger.filter((m) => m.rolle === "assistent");
    };

    const planlagtSvar = await tur(true);
    assert.equal(planlagtSvar.length, 1, "én assistentmelding");
    assert.equal(vaskinger, 0, "ingen automatisk vask i en planlagt kjøring");
    assert.ok(systemer[0]!.includes(`«${OPPDRAG}»\n\nGjør nøyaktig det brukeren ba om`), "oppdraget gjentas sist i instruksen");
    assert.ok(systemer[0]!.lastIndexOf(OPPDRAG) > systemer[0]!.lastIndexOf("# Arbeidsmåte"));

    // I en vanlig samtale vises den vaskede teksten fortsatt som eget forslag.
    const vanlig = await tur(false);
    assert.equal(vanlig.length, 2);
    assert.equal(vanlig[1]!.modellId, "borealis");
    assert.ok(!systemer[1]!.includes("# Oppdraget"));
  } finally {
    modell.close();
    ollama.close();
  }
});
