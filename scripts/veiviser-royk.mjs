// Kjør etter «npm run bygg». LEIV_TESTBILDER kan peke på en mappe for skjermbilder.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-introduksjon-")));
const dokumenter = path.join(rot, "Dokumenter");
const alternativ = path.join(rot, "Øving");
const data = path.join(rot, ".leiv");
const arbeidsmappe = path.join(dokumenter, "Leiv");
for (const mappe of [data, dokumenter, alternativ]) fs.mkdirSync(mappe);
Object.assign(process.env, {
  HOME: rot, USERPROFILE: rot, LEIV_HJEM: data, LEIV_INGEN_SKALLMILJO: "1", OLLAMA_HOST: "127.0.0.1:9",
});
createRequire(import.meta.url)("../test/fikstur/nokkelring.cjs");
const { lesKonfig, lagreKonfig } = await import("../dist/konfig.js");
const { startServer } = await import("../dist/server.js");
const konfig = lesKonfig();
konfig.modellkatalog.offentligeOppslag = false;
lagreKonfig(konfig);
const bilder = process.env.LEIV_TESTBILDER;
if (bilder) fs.mkdirSync(bilder, { recursive: true });
let nettleser, server;
try {
  server = await startServer({ port: Number(process.argv[2] ?? 51483), planlegger: false });
  nettleser = await chromium.launch({ channel: "chrome", executablePath: process.env.CHROME, headless: true });
  const kontekst = await nettleser.newContext({ viewport: { width: 1120, height: 800 }, reducedMotion: "reduce" });
  await kontekst.route("**/*", (r) => r.request().url().startsWith(server.url + "/") ? r.continue() : r.abort());
  await kontekst.addInitScript(({ nokkel, dokumenter, alternativ }) => {
    localStorage.setItem("leiv-okt", nokkel);
    window.leivApp = {
      skrivebord: true, plattform: "darwin",
      dokumentmappe: async () => { window.dokumentvalg = (window.dokumentvalg ?? 0) + 1; return dokumenter; },
      velgMappe: async () => { if (window.velgAlternativ) return alternativ; return null; },
      apneEksternt: async (url) => { window.apnetAdresse = url; },
    };
  }, { nokkel: server.lagOktnokkel(), dokumenter, alternativ });
  const side = await kontekst.newPage();
  side.setDefaultTimeout(10_000);
  async function bilde(navn) {
    if (bilder) await side.screenshot({ path: path.join(bilder, navn + ".png"), animations: "disabled" });
  }
  const knapp = (navn) => side.getByRole("button", { name: navn, exact: true });
  async function trinn(tittel) { await side.getByRole("heading", { name: tittel, exact: true }).waitFor(); }
  async function tilMappe(fotografer = false) {
    await trinn("Leiv");
    if (fotografer) await bilde("1-velkommen");
    await knapp("Kom i gang").click();
    await trinn("Hva gjør en KI-modell?");
    if (fotografer) await bilde("2-modeller");
    await knapp("Neste").click();
    await trinn("Hvilke modeller kan jeg bruke?");
    if (fotografer) await bilde("3-leverandorer");
    await knapp("Tilbake").click();
    await trinn("Hva gjør en KI-modell?");
    await knapp("Neste").click();
    await knapp("Neste").click();
    await trinn("Hvor skal Leiv jobbe?");
    if (fotografer) await bilde("4-arbeidsmappe");
  }
  await side.goto(server.url);
  await tilMappe(true);
  assert.equal(await side.evaluate(() => window.dokumentvalg ?? 0), 0);
  assert.equal(fs.existsSync(arbeidsmappe), false);

  const opprinnelig = lesKonfig().arbeidsmappe;
  const opprett = knapp("Opprett en mappe i Dokumenter");
  const velg = knapp("Velg en annen mappe");
  // macOS/Linux: fysisk skrivebeskyttet testmappe. Windows og root: et utilgjengelig mappemål.
  // Systemdialogen for personvern prøves i den signerte appen.
  const kanNekteSkriving = process.platform !== "win32" && process.getuid?.() !== 0;
  if (kanNekteSkriving) fs.chmodSync(dokumenter, 0o500);
  else fs.renameSync(dokumenter, dokumenter + "-flyttet");
  try {
    await opprett.click();
    await side.getByRole("alert").filter({ hasText: "Velg en annen arbeidsmappe" }).waitFor();
    assert.equal(lesKonfig().arbeidsmappe, opprinnelig);
    assert.equal(fs.existsSync(arbeidsmappe), false);
    await bilde("5-avslatt-mappetilgang");
    await velg.click();
    assert.equal(lesKonfig().arbeidsmappe, opprinnelig);
    await side.evaluate(() => { window.velgAlternativ = true; });
    await velg.click();
    await side.getByRole("status").filter({ hasText: "Valgt arbeidsmappe" }).waitFor();
    assert.equal(lesKonfig().arbeidsmappe, alternativ);
  } finally {
    if (kanNekteSkriving) fs.chmodSync(dokumenter, 0o700);
    else fs.renameSync(dokumenter + "-flyttet", dokumenter);
  }
  await opprett.click();
  await side.getByRole("status").filter({ hasText: "Arbeidsmappen er opprettet" }).waitFor();
  assert.equal(lesKonfig().arbeidsmappe, arbeidsmappe);
  assert.ok(fs.statSync(arbeidsmappe).isDirectory());
  const eksisterende = path.join(arbeidsmappe, "notat.txt");
  fs.writeFileSync(eksisterende, "Øvingsnotat", { flag: "wx" });
  await opprett.click();
  await side.getByRole("alert").filter({ hasText: "finnes allerede" }).waitFor();
  assert.equal(fs.readFileSync(eksisterende, "utf8"), "Øvingsnotat");
  await knapp("Neste").click();
  await trinn("Velg hvilken KI Leiv skal jobbe med");
  await side.getByRole("button", { name: /Bruk Gemini/ }).click();
  await knapp("Hvorfor betaling?").click();
  const vilkar = side.getByRole("link", { name: "Vilkår fra Google" });
  assert.equal(await vilkar.getAttribute("href"), "https://ai.google.dev/gemini-api/terms");
  assert.equal(await side.getByRole("link", { name: "Lag en nøkkel i Google AI Studio" }).getAttribute("href"), "https://aistudio.google.com/apikey");

  // En ferdig oppsatt beta får introduksjonen i innstillingene. Ingen tastetrykk på disse fire sidene skal starte et nytt oppsett.
  const tidligere = lesKonfig();
  tidligere.oppsettFullfort = true;
  tidligere.malform = "nynorsk";
  lagreKonfig(tidligere);
  await side.goto(server.url + "/#/innstillinger");
  await side.reload();
  await side.getByRole("link", { name: "Om Leiv", exact: true }).click();
  await side.getByRole("link", { name: "Vis introduksjonen" }).click();
  await tilMappe();
  await knapp("Tilbake til innstillinger").click();
  await trinn("Om Leiv");
  assert.deepEqual(lesKonfig(), tidligere);
  await side.getByRole("link", { name: "Les om Leiv" }).click();
  await trinn("Hvorfor heter appen Leiv?");
  await side.getByText(/Fabian Harang og Erik Almedal har utviklet Leiv/).waitFor();
  await side.getByRole("link", { name: "hei@hentleiv.no" }).click();
  assert.equal(await side.evaluate(() => window.apnetAdresse), "mailto:hei@hentleiv.no");
  await bilde("6-om-leiv");
  await side.goto(server.url + "/#/innstillinger/kontoer");
  await side.locator(".ko-rad").filter({ hasText: "Gemini" }).getByRole("button", { name: "Legg til nøkkel" }).click();
  assert.equal(await vilkar.getAttribute("href"), "https://ai.google.dev/gemini-api/terms");
  console.log("Fire introduksjonssider, mappeavslag, avbrudd, mappevalg, opprettelse, gjentakelse, Om Leiv og begge Gemini-lenkene er kontrollert.");
} finally {
  try { await nettleser?.close(); } finally {
    await server?.stopp();
    fs.rmSync(rot, { recursive: true, force: true });
  }
}
