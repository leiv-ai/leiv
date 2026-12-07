/**
 * Standard arbeidsmappe: ~/Leiv, ikke hele hjemmemappen. Mappen lages når serveren starter, når
 * konfigurasjonen lagres og når en tur starter i den, men ikke når konfigurasjonen bare leses (da ville testene og
 * «leiv modeller» laget ~/Leiv). GET /api/status advarer når den valgte mappen inneholder Leivs datamappe.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-arbeidsmappe-")));
const hjem = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { lesKonfig, oppdaterKonfig, standardKonfig, standardArbeidsmappe } = await import("../src/konfig.ts");
const { startServer, ARBEIDSMAPPE_ADVARSEL } = await import("../src/server.ts");
const { kjorTur } = await import("../src/agent/lokke.ts");
const { nyOkt } = await import("../src/okter.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

const leivmappe = path.join(rot, "Leiv");

test("standarden er ~/Leiv, og mappen lages ikke bare fordi konfigurasjonen leses", () => {
  assert.equal(standardArbeidsmappe(), leivmappe);
  assert.equal(standardKonfig().arbeidsmappe, leivmappe);
  assert.equal(fs.existsSync(leivmappe), false, "standardKonfig() alene lager ingenting");
  const k = lesKonfig();
  assert.equal(k.arbeidsmappe, leivmappe);
  lesKonfig();
  assert.equal(fs.existsSync(leivmappe), false, "lesKonfig() lager ingenting");
});

test("mappen lages når serveren starter", async () => {
  assert.equal(fs.existsSync(leivmappe), false);
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  try {
    assert.ok(fs.statSync(leivmappe).isDirectory(), "oppstart lager standardmappen");
  } finally {
    await leiv.stopp();
  }
});

test("mappen lages igjen når konfigurasjonen med den lagres, men en annen valgt mappe lages ikke", () => {
  fs.rmSync(leivmappe, { recursive: true, force: true });
  oppdaterKonfig((k) => void (k.oppsettFullfort = true));
  assert.ok(fs.existsSync(leivmappe), "lagring lager standardmappen");
  const borte = path.join(rot, "Slettet");
  oppdaterKonfig((k) => void (k.arbeidsmappe = borte));
  assert.equal(lesKonfig().arbeidsmappe, borte);
  assert.equal(fs.existsSync(borte), false, "en mappe brukeren valgte og slettet, dukker ikke opp igjen");
  oppdaterKonfig((k) => void (k.arbeidsmappe = leivmappe));
});

test("en tur i standardmappen lager den igjen når den mangler, men en annen mappe lages ikke", async () => {
  // En Ollama-adresse utenfor maskinen stopper turen før noe sendes, etter at mappen er sjekket.
  oppdaterKonfig((k) => {
    k.modeller = [{ id: "fjern", navn: "Fjern Ollama", type: "ollama", modell: "qwen3:1.7b", baseUrl: "http://192.0.2.2:11434" }];
    k.standardModell = "fjern";
  });
  const tur = (arbeidsmappe: string) =>
    kjorTur({
      okt: nyOkt({ arbeidsmappe, tilgang: "spor-forst", modellId: "fjern" }),
      tekst: "Hei",
      emit: () => {},
      signal: new AbortController().signal,
      mcpMiljo: () => ({ LEIV_URL: "", LEIV_TOKEN: "" }),
      godkjenninger: { vent: async () => false },
    });
  fs.rmSync(leivmappe, { recursive: true, force: true });
  await assert.rejects(tur(leivmappe), /bare Ollama på denne maskinen/);
  assert.ok(fs.statSync(leivmappe).isDirectory(), "turen lager standardmappen");

  const borte = path.join(rot, "Slettet");
  await assert.rejects(tur(borte), /finnes ikke lenger/);
  assert.equal(fs.existsSync(borte), false);
});

test("GET /api/status advarer når arbeidsmappen inneholder Leivs datamappe", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const status = async () => (await (await fetch(`${leiv.url}/api/status`, { headers: { "x-leiv-token": leiv.token } })).json()) as { konfig: { arbeidsmappe: string }; arbeidsmappeAdvarsel?: string };
  try {
    const iLeiv = await status();
    assert.equal(iLeiv.konfig.arbeidsmappe, leivmappe);
    assert.equal(iLeiv.arbeidsmappeAdvarsel, undefined);

    const r = await fetch(`${leiv.url}/api/konfig`, {
      method: "POST",
      headers: { "x-leiv-token": leiv.token, "content-type": "application/json" },
      body: JSON.stringify({ arbeidsmappe: rot }),
    });
    assert.equal(r.status, 200);
    const iHjem = await status();
    assert.equal(iHjem.konfig.arbeidsmappe, rot);
    assert.equal(
      iHjem.arbeidsmappeAdvarsel,
      "Mappen inneholder Leivs egne innstillinger eller mapper med nøkler. Codex kan da ikke brukes, og Claude Code spør før hver kommando. Velg en undermappe, for eksempel ~/Leiv.",
    );
    assert.equal(iHjem.arbeidsmappeAdvarsel, ARBEIDSMAPPE_ADVARSEL);
  } finally {
    await leiv.stopp();
  }
});
