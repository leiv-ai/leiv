/**
 * «Hent nettsider»: tekstene i Koblinger (reglene, tillatelsen per verktøy og meldingen fra «Test») stemmer med det Leiv
 * gjør. Leiv godkjenner per nettsted, som når nettleseren åpner et nettsted: godkjente nettsteder hentes uten å spørre,
 * nye nettsteder krever et ja, og «Spør alltid» spør før hver henting.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-hent-tekster-"));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const bin = path.join(rot, "bin");
fs.mkdirSync(bin);
const FALSK = path.resolve(import.meta.dirname, "fikstur", "falsk-mcp-server.mjs");
const verktoy = JSON.stringify([{ name: "fetch", inputSchema: { type: "object", properties: { url: { type: "string" } } }, annotations: { readOnlyHint: true, openWorldHint: true } }]);
// En falsk «uv» som starter en liten MCP-server med verktøyet «fetch».
fs.writeFileSync(path.join(bin, "uv"), `#!/bin/sh\nFALSK_MCP_VERKTOY='${verktoy}' exec '${process.execPath}' '${FALSK}'\n`, { mode: 0o755 });
process.env.PATH = `${bin}${path.delimiter}${process.env.PATH ?? ""}`;

const { opprettKobling, slettKobling, testKobling, vurderGodkjenning, lukkKoblinger } = await import("../src/koblinger/index.ts");
const { reglerFor, tillatelseFor } = await import("../ui/src/koblinger-api.ts");
type Kobling = import("../src/koblinger/typer.ts").Kobling;
type KoblingVerktoy = import("../src/koblinger/typer.ts").KoblingVerktoy;

after(async () => {
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

const fetch = (k: Kobling): KoblingVerktoy => ({
  definisjon: { navn: `${k.id}__fetch`, beskrivelse: "", skjema: { type: "object", properties: { url: { type: "string" } }, required: ["url"] } },
  koblingId: k.id,
  originaltNavn: "fetch",
  skrivebeskyttet: true,
  apenVerden: true,
  beskriv: () => "fetch",
});

test("reglene og tillatelsen for «Hent nettsider» beskriver godkjenning per nettsted", () => {
  const regler = reglerFor({ type: "mcp", gjennomgatt: false, katalogId: "hent-nettsider" });
  const forklaring = (id: string) => regler.find((r) => r.id === id)!.forklaring;
  assert.equal(forklaring("endringer"), "Henter fra godkjente nettsteder uten å spørre. Spør før nye nettsteder.");
  assert.equal(forklaring("alltid"), "Spør før hver bruk.");
  assert.equal(forklaring("aldri"), "Spør aldri – unntatt før nye nettsteder.");
  for (const r of regler) assert.doesNotMatch(r.forklaring, /hvert verktøy|kjenner ikke/);

  const rad = { navn: "fetch", originaltNavn: "fetch", beskrivelse: "", skrivebeskyttet: true, kreverAlltidMenneske: false };
  assert.equal(tillatelseFor(rad, "endringer", false, true).tekst, "Spør før nye nettsteder");
  assert.equal(tillatelseFor(rad, "aldri", false, true).tekst, "Spør før nye nettsteder");
  assert.equal(tillatelseFor(rad, "alltid", false, true).tekst, "Spør først");
  // Andre koblinger som Leiv ikke har gått gjennom, som før.
  assert.match(reglerFor({ type: "mcp", gjennomgatt: false, katalogId: "egen-mcp" }).find((r) => r.id === "endringer")!.forklaring, /Spør før hvert verktøy/);
  assert.equal(tillatelseFor(rad, "aldri", false).tekst, "Spør først");
});

test("tekstene stemmer med vurderingen: godkjente nettsteder fritt, nye spør, «Spør alltid» spør", () => {
  const grunn: Kobling = {
    id: "nettsider-test",
    navn: "Hent nettsider",
    type: "mcp",
    aktiv: true,
    godkjenning: "endringer",
    katalogId: "hent-nettsider",
    opprettet: "",
    mcp: { transport: "stdio", kommando: "uvx", argumenter: ["mcp-server-fetch"], godkjenteDomener: ["lovdata.no"] },
  };
  const kontekst = (k: Kobling, planlagt = false) =>
    planlagt
      ? { tilgang: "spor-forst" as const, alltidTillatt: [], planlagt: true, tillatelser: "les" as const, kobling: k }
      : { tilgang: "spor-forst" as const, alltidTillatt: [], planlagt: false, kobling: k };
  for (const regel of ["endringer", "aldri"] as const) {
    const k = { ...grunn, godkjenning: regel };
    assert.equal(vurderGodkjenning(fetch(k), { url: "https://lovdata.no/sok" }, kontekst(k)).utfall, "fri", regel);
    assert.equal(vurderGodkjenning(fetch(k), { url: "https://lovdata.no/sok" }, kontekst(k, true)).utfall, "fri", `${regel} planlagt`);
    assert.equal(vurderGodkjenning(fetch(k), { url: "https://eksempel.no/" }, kontekst(k)).utfall, "spor", `${regel} nytt nettsted`);
  }
  const alltid = { ...grunn, godkjenning: "alltid" as const };
  assert.equal(vurderGodkjenning(fetch(alltid), { url: "https://lovdata.no/sok" }, kontekst(alltid)).utfall, "spor");
});

test("«Test» sier ikke at Leiv spør før hvert verktøy", { skip: process.platform === "win32" ? "skallskript som falsk uv virker ikke på Windows" : false }, async () => {
  const k = opprettKobling({ katalogId: "hent-nettsider", verdier: { godkjenteDomener: "lovdata.no" } });
  try {
    const r = await testKobling(k.id);
    assert.equal(r.ok, true, r.melding);
    assert.doesNotMatch(r.melding, /spør før hvert verktøy|gått gjennom/);
  } finally {
    await slettKobling(k.id);
  }
});
