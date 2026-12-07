/**
 * Nøkler med tegn utenfor ASCII gir 401 og en linje i tilgangsloggen, som andre feil nøkler: lengden sammenlignes i byte.
 * En uventet feil i en rute gir 500 med en generell norsk tekst. Selve feilen skrives i loggen, ikke i svaret.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-feilsvar-")));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(path.join(rot, "arbeid"));
fs.writeFileSync(path.join(hjem, "konfig.json"), JSON.stringify({ arbeidsmappe: path.join(rot, "arbeid") }));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";
delete process.env.LEIV_SKRIVEBORD;
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { likNokkel } = await import("../src/tilgang.ts");
const { startServer, svarUventetFeil, UVENTET_FEIL } = await import("../src/server.ts");

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

/** GET med hoder som sendes byte for byte (latin1), som en klient utenfor nettleseren kan gjøre. */
function hent(url: string, hoder: Record<string, string> = {}): Promise<{ status: number; tekst: string }> {
  return new Promise((resolve, reject) => {
    const r = http.request(url, { headers: hoder }, (res) => {
      let tekst = "";
      res.on("data", (d: Buffer) => (tekst += d.toString("utf8")));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, tekst }));
    });
    r.on("error", reject);
    r.end();
  });
}

test("likNokkel: like mange tegn, men flere byte, er en annen nøkkel", () => {
  const nokkel = "a".repeat(48);
  assert.equal(likNokkel(nokkel, nokkel), true);
  assert.equal(likNokkel("æ".repeat(48), nokkel), false);
  assert.equal(likNokkel("æ".repeat(24), nokkel), false, "like mange byte, men ikke samme nøkkel");
  assert.equal(likNokkel(undefined, nokkel), false);
  assert.equal(likNokkel("a".repeat(47), nokkel), false);
});

test("nøkler med tegn utenfor ASCII gir 401 og en linje i tilgangsloggen", async () => {
  const linjer: string[] = [];
  const advar = console.warn;
  const feil = console.error;
  console.warn = (...a: unknown[]) => void linjer.push(a.map(String).join(" "));
  console.error = (...a: unknown[]) => void linjer.push(a.map(String).join(" "));
  const leiv = await startServer({ port: await ledigPort(), tjeneste: true, planlegger: false });
  try {
    // Hovednøkkelen har 48 tegn og øktnøklene 32.
    for (const [sti, lengde] of [["/api/okter/forsok-48", 48], ["/api/planlagte/forsok-32", 32], ["/api/intern/godkjenning", 48]] as const) {
      const svar = await hent(`${leiv.url}${sti}`, { "x-leiv-token": "æ".repeat(lengde) });
      assert.equal(svar.status, 401, svar.tekst);
      assert.ok(!svar.tekst.includes("buffer"), svar.tekst);
    }
    const tilgang = linjer.filter((l) => l.includes("Tilgang: 401"));
    assert.equal(tilgang.length, 3, linjer.join("\n"));
    assert.ok(!linjer.some((l) => l.includes("æ")), "nøkkelen står aldri i loggen");
  } finally {
    console.warn = advar;
    console.error = feil;
    await leiv.stopp();
  }
});

test("en uventet feil gir 500 med en generell tekst, og feilen skrives i loggen", async () => {
  const linjer: string[] = [];
  const opprinnelig = console.error;
  console.error = (...a: unknown[]) => void linjer.push(a.map(String).join(" "));
  const server = http.createServer((req, res) => svarUventetFeil(req, res, new Error("EACCES: /home/kari/hemmelig/fil.txt")));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  try {
    const { port } = server.address() as net.AddressInfo;
    const svar = await hent(`http://127.0.0.1:${port}/api/noe?sporsmal=hemmelig`);
    assert.equal(svar.status, 500);
    assert.deepEqual(JSON.parse(svar.tekst), { feil: UVENTET_FEIL });
    assert.equal(UVENTET_FEIL, "Noe gikk galt i Leiv. Feilen er skrevet i loggen. Prøv igjen.");
    assert.equal(linjer.length, 1);
    assert.match(linjer[0]!, /^Uventet feil på GET \/api\/noe: Error: EACCES: \/home\/kari\/hemmelig\/fil\.txt/);
    assert.ok(!linjer[0]!.includes("sporsmal"), "spørrestrengen står ikke i loggen");
  } finally {
    console.error = opprinnelig;
    await new Promise<void>((r) => server.close(() => r()));
  }
  // Serveren bruker denne behandleren for feil som ikke er feil i selve forespørselen.
  const kilde = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "server.ts"), "utf8");
  assert.match(kilde, /else if \(e instanceof Foresporselsfeil\) json\(res, e\.status, \{ feil: e\.message \}\);\n\s+else svarUventetFeil\(req, res, e\);/);
});

test("loggen får ikke hjemmemappen, filnavn fra adressen eller hele stien fra en feil i filsystemet", async () => {
  const { stiForLogg } = await import("../src/server.ts");
  const { feilForLogg } = await import("../src/loggvask.ts");
  const linjer: string[] = [];
  const req = { method: "GET", url: "/api/fil/abc123/Sak%2012345%20Kari%20Hansen.docx?v=2" } as http.IncomingMessage;
  const res = { writeHead: () => res, setHeader: () => {}, end: () => {} } as unknown as http.ServerResponse;
  // En ekte feil fra filsystemet, under hjemmemappen: bare koden og systemkallet, ikke stien eller filnavnet.
  let fsFeil: unknown;
  try {
    fs.readFileSync(path.join(rot, "Barnevern", "Sak 12345 Kari Hansen.docx"));
  } catch (e) {
    fsFeil = e;
  }
  assert.equal((fsFeil as NodeJS.ErrnoException).code, "ENOENT");
  svarUventetFeil(req, res, fsFeil, (l) => void linjer.push(l));
  assert.equal(linjer.length, 1);
  assert.match(linjer[0]!, /^Uventet feil på GET \/api\/fil\/abc123\/…: Error: ENOENT \(open\)/);
  for (const del of ["Kari Hansen", "Barnevern", "12345", rot]) assert.ok(!linjer[0]!.includes(del), linjer[0]);
  // Utenfor hjemmemappen (som /srv/saker eller D:\Saker) skrives heller ikke stien.
  const utenfor = Object.assign(new Error("EACCES: permission denied, open '/srv/saker/Sak 12345 Ola Nordmann.docx'"), { code: "EACCES", syscall: "open" });
  svarUventetFeil(req, res, utenfor, (l) => void linjer.push(l));
  assert.match(linjer[1]!, /: Error: EACCES \(open\)/);
  assert.ok(!linjer[1]!.includes("Ola Nordmann") && !linjer[1]!.includes("/srv/saker"), linjer[1]);
  // Andre feil skrives med meldingen, uten hjemmemappen.
  svarUventetFeil(req, res, new Error(`Kunne ikke tolke ${path.join(rot, "Leiv", "brev.txt")}`), (l) => void linjer.push(l));
  assert.match(linjer[2]!, /: Error: Kunne ikke tolke ~\/Leiv\/brev\.txt/);
  assert.equal(stiForLogg("/api/okter/1f2e/godkjenning"), "/api/okter/1f2e/…");
  assert.equal(stiForLogg("/api/okter"), "/api/okter");
  assert.equal(stiForLogg("/vis/Kari%20Hansen/x"), "/vis/…");
  assert.equal(stiForLogg("/api/noe?sporsmal=hemmelig"), "/api/noe");
  assert.equal(feilForLogg(fsFeil), "ENOENT (open)");
  assert.equal(feilForLogg(new Error(`Fant ikke ${path.join(rot, "Leiv", "brev.txt")}`)), "Fant ikke ~/Leiv/brev.txt");
  assert.equal(feilForLogg("x".repeat(400)).length, 300);
});

/** Sender en forespørsel med stien akkurat som den står, uten at klienten tolker den først. */
function raa(port: number, sti: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const s = net.connect(port, "127.0.0.1", () => s.write(`GET ${sti} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`));
    let svar = "";
    s.on("data", (d: Buffer) => (svar += d.toString("utf8")));
    s.on("end", () => resolve(svar));
    s.on("error", reject);
  });
}

test("en adresse som ikke kan tolkes, gir 400 og ingenting i loggen", async () => {
  const linjer: string[] = [];
  const advar = console.warn;
  const feil = console.error;
  console.warn = (...a: unknown[]) => void linjer.push(a.map(String).join(" "));
  console.error = (...a: unknown[]) => void linjer.push(a.map(String).join(" "));
  const leiv = await startServer({ port: await ledigPort(), tjeneste: true, planlegger: false });
  try {
    const port = Number(new URL(leiv.url).port);
    for (const sti of ["//[", "//[/api/okter", "//a:b@[/x"]) {
      const svar = await raa(port, sti);
      assert.match(svar, /^HTTP\/1\.1 400 /, svar);
      assert.ok(svar.includes("Ugyldig adresse."), svar);
    }
    assert.deepEqual(linjer.filter((l) => !l.includes("Leiv kjører")), []);
  } finally {
    console.warn = advar;
    console.error = feil;
    await leiv.stopp();
  }
});

test("uventede feil i loggen har et tak og en kort stakk", async () => {
  const { lagLoggtak } = await import("../src/tilgangslogg.ts");
  const linjer: string[] = [];
  let t = 0;
  const logg = lagLoggtak({
    skriv: (l) => linjer.push(l),
    naa: () => t,
    tilbake: (n) => `${n} andre uventede feil siden forrige linje er ikke logget.`,
  });
  const lang = new Error("feil");
  lang.stack = ["Error: feil", ...Array.from({ length: 50 }, (_, i) => `    at ramme${i} (${"x".repeat(200)})`)].join("\n");
  const server = http.createServer((req, res) => svarUventetFeil(req, res, lang, logg));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  try {
    const { port } = server.address() as net.AddressInfo;
    for (let i = 0; i < 100; i++) assert.equal((await hent(`http://127.0.0.1:${port}/api/noe`)).status, 500);
    assert.equal(linjer.length, 30, "høyst 30 i minuttet");
    assert.ok(linjer.every((l) => l.split("\n").length <= 8 && l.length <= 2100), "kort stakk");
    t = 61_000;
    await hent(`http://127.0.0.1:${port}/api/noe`);
    assert.equal(linjer.length, 31);
    assert.match(linjer[30]!, /70 andre uventede feil siden forrige linje er ikke logget\.$/);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
