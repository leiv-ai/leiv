/**
 * Nestede rammer i agentens HTML i det ekte Electron-skallet: preload fra app/preload.cts, regelen `inniVisning` og
 * kanalen fra app/regler.ts, og dokumentet, CSP-en og kjøretiden fra src/visning. En ramme inni visningsrammen får
 * kjøretiden før sine egne skript, også i et lukket skyggetre fra HTML-en og i flere nivåer, og en javascript:-adresse
 * i en nestet ramme kjøres ikke. Broen finnes bare i hovedrammen.
 *
 * Kjører Electron fra node_modules (under xvfb-run på Linux uten skjerm). Uten Electron eller skjerm hoppes testen over.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";

const REPO = path.resolve(import.meta.dirname, "..");
const regler = await import("../app/regler.ts");
const { htmldokument, cspHtml, leivsOpprinnelser, DOKUMENTHODER } = await import("../src/visning/dokument.ts");
const { lastBibliotek } = await import("../src/visning/bunter.ts");

/** Electron-binæren, eller grunnen til at testen hoppes over. */
function finnElectron(): { fil: string; xvfb: boolean } | string {
  let fil: string;
  try {
    fil = createRequire(import.meta.url)("electron") as unknown as string;
  } catch {
    return "Electron er ikke installert.";
  }
  if (typeof fil !== "string" || !fs.existsSync(fil)) return "Electron er ikke installert.";
  if (process.platform !== "linux" || process.env.DISPLAY) return { fil, xvfb: false };
  if (spawnSync("sh", ["-c", "command -v xvfb-run"]).status !== 0) return "Ingen skjerm og ingen xvfb-run.";
  return { fil, xvfb: true };
}
const electron = finnElectron();
const hopp = typeof electron === "string" ? electron : false;

const midl = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-nestede-rammer-"));
const tjenere: http.Server[] = [];
after(() => {
  for (const t of tjenere) t.close();
  fs.rmSync(midl, { recursive: true, force: true });
});

const lytt = (s: http.Server) =>
  new Promise<number>((ok) => {
    tjenere.push(s);
    s.listen(0, "127.0.0.1", () => ok((s.address() as AddressInfo).port));
  });

/** HTML som kan stå i et srcdoc-attributt med doble anførselstegn. */
const attr = (html: string) => html.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/** Det en ramme melder til toppen: om kjøretiden er der, om sidens egen kopilytter kjørte, og om broen finnes. */
const meld = (navn: string) =>
  `<script>let n=0;document.addEventListener("copy",()=>n++);document.documentElement.dispatchEvent(new ClipboardEvent("copy",{bubbles:true}));` +
  `top.postMessage("${navn} kjoretid=" + (typeof RTCPeerConnection === "undefined") + " kopi=" + n + " bro=" + typeof window.leivApp, "*");</script>`;

const DYPT = `<!doctype html><p>dypt</p>${meld("dypt")}`;
const NESTET = `<!doctype html><p>nestet</p>${meld("nestet")}<div><template shadowrootmode="closed"><iframe srcdoc="${attr(DYPT)}"></iframe></template></div>`;
const SIDE =
  `<!doctype html><html><body><p>Side</p>${meld("side")}` +
  `<script>const d=document.createElement("div");d.innerHTML="<b>x</b>";top.postMessage("side innerHTML=" + d.innerHTML, "*");</script>` +
  `<div><template shadowrootmode="closed"><iframe srcdoc="${attr(NESTET)}"></iframe></template></div>` +
  `<div><template shadowrootmode="closed"><iframe src="javascript:top.postMessage('jsadresse kjorte','*')"></iframe></template></div>` +
  `</body></html>`;

/** Hovedprosessen i testen: kanalen og navigeringsregelen som i app/main.ts, med de samme webPreferences for vinduet. */
const HOVED = `
import { app, BrowserWindow, ipcMain } from "electron";
import fs from "node:fs";
import { inniVisning, KJORETID_KANAL, rammeNavigeringTillatt } from "../app/regler.ts";
const o = JSON.parse(fs.readFileSync(process.env.LEIV_TESTOPPSETT, "utf8"));
const kjoretid = fs.readFileSync(o.kjoretid, "utf8");
const ut = (l) => process.stdout.write(l + "\\n");
ipcMain.on(KJORETID_KANAL, (e) => { e.returnValue = inniVisning(e.senderFrame, o.visport) ? kjoretid : null; });
app.on("web-contents-created", (_e, wc) => {
  wc.on("will-frame-navigate", (e) => { if (!e.isMainFrame && !rammeNavigeringTillatt(e.url, o.adresse, o.visport, e.frame)) e.preventDefault(); });
  wc.on("console-message", (e) => { const m = String(e.message ?? ""); if (m.startsWith("MELDING ")) ut(m.slice(8)); });
});
app.whenReady().then(() => {
  const w = new BrowserWindow({ show: false, webPreferences: { preload: o.preload, sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: true } });
  void w.loadURL(o.adresse + "/");
  setTimeout(() => { ut("FERDIG"); app.quit(); }, 4000);
});
`;

test("nestede rammer i agentens HTML får kjøretiden, javascript:-adresser kjøres ikke, og broen finnes bare i hovedrammen", { skip: hopp, timeout: 90_000 }, async () => {
  const e = electron as { fil: string; xvfb: boolean };
  const { kjoretid } = await lastBibliotek();
  const esbuild = await import("esbuild");
  const preload = path.join(midl, "preload.cjs");
  const hoved = path.join(midl, "hoved.cjs");
  await esbuild.build({ entryPoints: [path.join(REPO, "app", "preload.cts")], bundle: true, platform: "node", format: "cjs", external: ["electron"], outfile: preload, logLevel: "error" });
  await esbuild.build({ stdin: { contents: HOVED, resolveDir: path.join(REPO, "test"), loader: "ts" }, bundle: true, platform: "node", format: "cjs", external: ["electron"], outfile: hoved, logLevel: "error" });
  fs.writeFileSync(path.join(midl, "kjoretid.js"), kjoretid);

  let visport = 0;
  const leivport = await lytt(
    http.createServer((_q, s) => {
      s.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      s.end(
        `<!doctype html><script>addEventListener("message", (e) => console.log("MELDING " + e.data)); console.log("MELDING hovedramme bro=" + typeof window.leivApp);</script>` +
          `<iframe sandbox="allow-scripts" src="http://vis.localhost:${visport}/vis/html/prove/side.html"></iframe>`,
      );
    }),
  );
  visport = await lytt(
    http.createServer((_q, s) => {
      const v = `http://vis.localhost:${visport}`;
      s.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": cspHtml(v, leivsOpprinnelser(leivport, false)), ...DOKUMENTHODER });
      s.end(htmldokument(Buffer.from(SIDE), kjoretid));
    }),
  );
  const oppsett = path.join(midl, "oppsett.json");
  fs.writeFileSync(oppsett, JSON.stringify({ adresse: `http://127.0.0.1:${leivport}`, visport, preload, kjoretid: path.join(midl, "kjoretid.js") }));
  fs.writeFileSync(path.join(midl, "package.json"), JSON.stringify({ name: "leiv-nestede-rammer", main: "hoved.cjs" }));

  const env: NodeJS.ProcessEnv = { ...process.env, LEIV_TESTOPPSETT: oppsett, ELECTRON_ENABLE_LOGGING: "" };
  for (const n of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy", "ELECTRON_RUN_AS_NODE"]) delete env[n];
  const argumenter = ["--no-sandbox", `--user-data-dir=${path.join(midl, "data")}`, midl];
  const p = e.xvfb ? spawn("xvfb-run", ["-a", e.fil, ...argumenter], { env }) : spawn(e.fil, argumenter, { env });
  let utdata = "";
  p.stdout.on("data", (d: Buffer) => (utdata += d.toString()));
  p.stderr.resume();
  const stopp = setTimeout(() => p.kill("SIGKILL"), 60_000);
  await new Promise((ok) => p.on("close", ok));
  clearTimeout(stopp);
  const linjer = new Set(utdata.split("\n").map((l) => l.trim()).filter(Boolean));
  assert.ok(linjer.has("FERDIG"), `Electron kjørte ikke ferdig:\n${utdata}`);

  assert.ok(linjer.has("hovedramme bro=object"), "broen finnes i hovedrammen");
  assert.ok(linjer.has("side kjoretid=true kopi=0 bro=undefined"), `visningsrammen har kjøretiden:\n${utdata}`);
  assert.ok(linjer.has("side innerHTML=<b>x</b>"), "innerHTML virker som før med Trusted Types");
  assert.ok(linjer.has("nestet kjoretid=true kopi=0 bro=undefined"), `en srcdoc-ramme i et lukket skyggetre har kjøretiden:\n${utdata}`);
  assert.ok(linjer.has("dypt kjoretid=true kopi=0 bro=undefined"), `en ramme to nivåer ned har kjøretiden:\n${utdata}`);
  assert.ok(!linjer.has("jsadresse kjorte"), "en javascript:-adresse i en nestet ramme kjøres ikke");
});

test("hovedprosessen kobler kanalen, preload i rammene og navigeringsregelen slik testen over gjør", () => {
  const main = fs.readFileSync(path.join(REPO, "app", "main.ts"), "utf8");
  assert.match(main, /nodeIntegrationInSubFrames: true/);
  assert.match(main, /ipcMain\.on\(KJORETID_KANAL, \(e\) => \{[\s\S]{0,80}inniVisning\(e\.senderFrame, visport\) \? lesKjoretid\(\) : null/);
  assert.match(main, /rammeNavigeringTillatt\(e\.url, adresse, visport, e\.frame\)/);
  assert.match(main, /path\.join\(ROT, "dist", "visning", "kjoretid\.js"\)/);
  const preload = fs.readFileSync(path.join(REPO, "app", "preload.cts"), "utf8");
  assert.match(preload, /if \(process\.isMainFrame\) visBro\(\);\nelse giKjoretid\(\);/);
  assert.match(preload, new RegExp(`const KJORETID_KANAL = "${regler.KJORETID_KANAL}";`));
});
