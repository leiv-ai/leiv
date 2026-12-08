// Kjør etter «npm run bygg». Sett CHROME til nettleserens programfil ved behov.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-prosjektprøve-"));
const mappe = path.join(rot, "Prosjekter", "Dagstur");
const data = path.join(rot, "data");
const port = Number(process.argv[2] ?? 51472);
fs.mkdirSync(mappe, { recursive: true });
fs.mkdirSync(data);
fs.writeFileSync(path.join(mappe, "pakkeliste.txt"), "Regntøy");
fs.writeFileSync(path.join(data, "konfig.json"), JSON.stringify({
  arbeidsmappe: mappe, oppsettFullfort: true, modellkatalog: { offentligOppslag: false },
}));
Object.assign(process.env, {
  HOME: rot, USERPROFILE: rot, LEIV_HJEM: data, LEIV_INGEN_SKALLMILJO: "1", OLLAMA_HOST: "127.0.0.1:9",
});
const { startServer } = await import("../dist/server.js");
let nettleser, server;
try {
  server = await startServer({ port, planlegger: false });
  const nokkel = server.lagOktnokkel();
  async function kall(sti, metode = "GET", kropp) {
    const svar = await fetch(server.url + "/api" + sti, {
      method: metode, headers: { "x-leiv-token": nokkel, "content-type": "application/json" },
      body: kropp === undefined ? undefined : JSON.stringify(kropp),
    });
    assert.ok(svar.ok, `${metode} ${sti} ga ${svar.status}`);
    return svar.json();
  }
  nettleser = await chromium.launch({ channel: "chrome", executablePath: process.env.CHROME, headless: true });
  const kontekst = await nettleser.newContext({ viewport: { width: 1120, height: 780 } });
  await kontekst.route("**/*", (r) => r.request().url().startsWith(server.url + "/") ? r.continue() : r.abort());
  await kontekst.addInitScript((n) => localStorage.setItem("leiv-okt", n), nokkel);
  const side = await kontekst.newPage();
  await side.goto(server.url);
  await side.getByRole("link", { name: "Nytt prosjekt" }).click();
  await side.getByRole("textbox", { name: "Navn", exact: true }).fill("Dagstur");
  await side.getByRole("button", { name: "Opprett", exact: true }).click();
  const hoved = side.getByRole("main");
  await hoved.getByRole("heading", { name: "Dagstur" }).waitFor();
  const [prosjekt] = (await kall("/prosjekter")).prosjekter;
  const okt = await kall("/okter", "POST", { prosjektId: prosjekt.id });
  await side.goto(server.url + "/#/samtale/" + okt.id);
  await hoved.locator("header").getByRole("link", { name: "Dagstur", exact: true }).waitFor();
  const valg = (navn) => side.getByRole("button", { name: "Flere valg for " + navn, exact: true });
  await valg("Dagstur").focus();
  await side.keyboard.press("Enter");
  await side.getByRole("menuitem", { name: "Endre navn" }).press("Enter");
  const navn = side.getByRole("dialog", { name: "Endre navn" });
  await navn.getByRole("textbox").fill("Turplan");
  await navn.getByRole("textbox").press("Enter");
  await hoved.locator("header").getByRole("link", { name: "Turplan", exact: true }).waitFor();
  assert.equal((await kall("/prosjekter/" + prosjekt.id)).navn, "Turplan");

  await side.setViewportSize({ width: 390, height: 780 });
  async function beOmSletting() {
    await side.getByRole("button", { name: "Meny", exact: true }).click();
    await valg("Turplan").click();
    await side.getByRole("menuitem", { name: "Slett prosjekt" }).click();
    return side.getByRole("dialog", { name: "Slette prosjektet?" });
  }
  await (await beOmSletting()).getByRole("button", { name: "Avbryt" }).click();
  assert.equal((await kall("/prosjekter")).prosjekter.length, 1);
  const bekreft = await beOmSletting();
  await bekreft.getByRole("button", { name: "Slett", exact: true }).click();
  await bekreft.waitFor({ state: "hidden" });
  await hoved.locator("header").getByRole("link", { name: "Turplan", exact: true }).waitFor({ state: "detached" });
  assert.equal(new URL(side.url()).hash, "#/samtale/" + okt.id);
  assert.equal((await kall("/prosjekter")).prosjekter.length, 0);
  assert.equal((await kall("/okter/" + okt.id)).prosjektId, undefined);
  assert.equal(fs.readFileSync(path.join(mappe, "pakkeliste.txt"), "utf8"), "Regntøy");
  console.log("Prosjektet fikk nytt navn og ble fjernet fra en åpen samtale. Filen og samtalen ble beholdt.");
} finally {
  try { await nettleser?.close(); } finally {
    await server?.stopp();
    fs.rmSync(rot, { recursive: true, force: true });
  }
}
