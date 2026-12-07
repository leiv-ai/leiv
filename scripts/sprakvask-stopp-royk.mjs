// Kjør etter npm run bygg. Ingen modell eller konto kreves.
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-vaskestopp-"));
const data = path.join(rot, "data");
const mappe = path.join(rot, "arbeid");
fs.mkdirSync(data);
fs.mkdirSync(mappe);
let bearbeidet = "Vi har fått brevet ditt.";
const borealis = "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M";
let ventPaStopp = false;
const modell = http.createServer((req, res) => {
  req.resume();
  res.setHeader("content-type", "application/json");
  if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: borealis, size: 3300000000 }] }));
  if (req.url === "/api/version") return res.end(JSON.stringify({ version: "0.13.0" }));
  if (req.url !== "/api/chat") return res.writeHead(404).end("{}");
  if (ventPaStopp) {
    ventPaStopp = false;
    modell.emit("vask", res);
    return;
  }
  res.end(JSON.stringify({ message: { content: bearbeidet } }));
});
let nettleser, leiv;
try {
  modell.listen(0, "127.0.0.1");
  await once(modell, "listening");
  const url = "http://127.0.0.1:" + modell.address().port;
  fs.writeFileSync(path.join(data, "konfig.json"), JSON.stringify({
    oppsettFullfort: true, arbeidsmappe: mappe, borealis: { aktiv: true, modell: borealis, ollamaUrl: url },
    modellkatalog: { offentligOppslag: false },
  }));
  Object.assign(process.env, { LEIV_HJEM: data, LEIV_INGEN_SKALLMILJO: "1", OLLAMA_HOST: url });
  const { startServer } = await import("../dist/server.js");
  const { nyOkt, lagreOkt } = await import("../dist/okter.js");
  leiv = await startServer({ port: Number(process.argv[2] ?? 51476), planlegger: false });
  const okt = nyOkt({ arbeidsmappe: mappe, tilgang: "spor-forst" });
  const original = "Vi har mottatt din henvendelse.";
  for (const [rolle, tekst] of [["bruker", "Skriv en setning."], ["assistent", original]]) {
    okt.meldinger.push({ rolle, blokker: [{ type: "tekst", tekst }], tid: new Date().toISOString() });
  }
  lagreOkt(okt);
  nettleser = await chromium.launch({ channel: "chrome", executablePath: process.env.CHROME, headless: true });
  const kontekst = await nettleser.newContext();
  await kontekst.route("**/*", (r) => r.request().url().startsWith(leiv.url + "/") ? r.continue() : r.abort());
  await kontekst.addInitScript((n) => localStorage.setItem("leiv-okt", n), leiv.lagOktnokkel());
  const side = await kontekst.newPage();
  side.setDefaultTimeout(8_000);
  const knapp = (navn) => side.getByRole("button", { name: navn, exact: true });
  async function stoppLangVask(start) {
    const mottatt = once(modell, "vask", { signal: AbortSignal.timeout(8_000) });
    ventPaStopp = true;
    await start.click();
    await knapp("Stopp språkvask").waitFor();
    const [kall] = await mottatt;
    const lukket = once(kall, "close", { signal: AbortSignal.timeout(5_000) });
    await knapp("Stopp språkvask").click();
    await lukket;
    await side.getByText("Språkvasken er stoppet.", { exact: true }).waitFor();
  }

  await side.goto(leiv.url + "/#/vask");
  const tekstfelt = side.getByRole("textbox", { name: "Tekst", exact: true });
  await tekstfelt.fill(original);
  await knapp("Vask").click();
  const resultat = side.getByRole("region", { name: "Vasket tekst" });
  await resultat.getByText(bearbeidet, { exact: true }).waitFor();
  await tekstfelt.fill("Et nytt utkast.");
  await stoppLangVask(knapp("Vask"));
  assert.equal(await tekstfelt.inputValue(), "Et nytt utkast.");
  await resultat.getByText(bearbeidet, { exact: true }).waitFor();
  await side.getByRole("link", { name: "Bytt modellstørrelse" }).click();
  await side.getByRole("heading", { name: "Språk og Borealis", exact: true }).waitFor();
  await side.goBack();
  await tekstfelt.waitFor();
  assert.equal(await tekstfelt.inputValue(), "Et nytt utkast.");

  await side.goto(leiv.url + "/#/samtale/" + okt.id);
  const svarvask = knapp("Vask med NB Borealis");
  await svarvask.click();
  const visning = side.getByRole("region", { name: "Språkvask med NB Borealis" });
  await visning.getByText(bearbeidet, { exact: true }).waitFor();
  await stoppLangVask(svarvask);
  await visning.getByText(bearbeidet, { exact: true }).waitFor();
  await side.getByText(original, { exact: true }).waitFor();
  bearbeidet = "Vi har fått meldingen din.";
  await svarvask.click();
  await visning.getByText(bearbeidet, { exact: true }).waitFor();
  await side.getByText("Språkvasken er stoppet.", { exact: true }).waitFor({ state: "detached" });
  console.log("Språkvasken stoppet hos modellen fra begge knappene. Utkast, svar og forrige resultat ble beholdt.");
} finally {
  try { await nettleser?.close(); } finally {
    await leiv?.stopp();
    modell.closeAllConnections();
    modell.close();
    fs.rmSync(rot, { recursive: true, force: true });
  }
}
