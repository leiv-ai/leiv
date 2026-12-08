/**
 * Veiviseren og Innstillinger advarer på forhånd når arbeidsmappen er en mappe Codex ikke kan brukes i: mapper som inneholder
 * Leivs datamappe eller mapper med nøkler (`sperredeMapperInnenfor`, samme regel som i lagCodex). Her ligger Leivs datamappe
 * utenfor hjemmemappen (LEIV_HJEM et annet sted), så hjemmemappen er sperret bare fordi den har mapper som .ssh.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-advarsel-nokler-")));
const hjem = path.join(rot, "hjem");
const dokumenter = path.join(hjem, "Dokumenter");
fs.mkdirSync(path.join(hjem, ".ssh"), { recursive: true });
fs.mkdirSync(dokumenter, { recursive: true });
process.env.HOME = hjem;
process.env.USERPROFILE = hjem;
process.env.LEIV_HJEM = path.join(rot, "leivdata");
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { startServer, ARBEIDSMAPPE_ADVARSEL } = await import("../src/server.ts");
const { sperredeMapperInnenfor, datamappenErInnenfor } = await import("../src/agent/verktoy.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

test("hjemmemappen som arbeidsmappe gir advarselen også når Leivs datamappe ligger et annet sted", async () => {
  assert.equal(datamappenErInnenfor(hjem), false, "forutsetning: datamappen ligger ikke i hjemmemappen");
  assert.equal(sperredeMapperInnenfor(hjem), true, "Codex avviser hjemmemappen");
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const velg = (arbeidsmappe: string) =>
    fetch(`${leiv.url}/api/konfig`, {
      method: "POST",
      headers: { "x-leiv-token": leiv.token, "content-type": "application/json" },
      body: JSON.stringify({ arbeidsmappe }),
    });
  const status = async () => (await (await fetch(`${leiv.url}/api/status`, { headers: { "x-leiv-token": leiv.token } })).json()) as { arbeidsmappeAdvarsel?: string };
  try {
    assert.equal((await velg(hjem)).status, 200);
    assert.equal((await status()).arbeidsmappeAdvarsel, ARBEIDSMAPPE_ADVARSEL);
    assert.match(ARBEIDSMAPPE_ADVARSEL, /nøkler/);
    assert.equal((await velg(dokumenter)).status, 200);
    assert.equal((await status()).arbeidsmappeAdvarsel, undefined, "ingen advarsel for en vanlig undermappe");
  } finally {
    await leiv.stopp();
  }
});
