/**
 * Når alle de ti portene er tatt (for eksempel av andre brukere på en delt maskin), sier feilen hvordan brukeren velger
 * en annen første port: miljøvariabelen LEIV_PORT. Den gjelder for skrivebordsappen og for «leiv tjeneste».
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(REPO, "src", "cli.ts");
const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-port-opptatt-"));
const brukerhjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-port-opptatt-hjem-"));
after(() => {
  fs.rmSync(hjem, { recursive: true, force: true });
  fs.rmSync(brukerhjem, { recursive: true, force: true });
});

const { ingenLedigPort } = await import("../src/skrivebord/inngang.ts");
const { lesForstePort } = await import("../src/portvalg.ts");

const FORSTE = 6940;

function miljo(ekstra: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, LEIV_HJEM: hjem, HOME: brukerhjem, USERPROFILE: brukerhjem, LEIV_INGEN_SKALLMILJO: "1", OLLAMA_HOST: "127.0.0.1:9", ...ekstra };
  for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "NODE_TEST_CONTEXT", "LEIV_SKRIVEBORD", "LEIV_PORT"]) if (!(k in ekstra)) delete env[k];
  return env;
}

/** Kjører «leiv tjeneste» til den skriver at den kjører (og stoppes) eller avslutter. */
function tjeneste(env: NodeJS.ProcessEnv, ekstra: string[] = []): Promise<{ kode: number | null; utdata: string }> {
  return new Promise((resolve, reject) => {
    const barn = spawn(process.execPath, ["--import", "tsx", CLI, "tjeneste", ...ekstra], { env, stdio: ["ignore", "pipe", "pipe"] });
    let utdata = "";
    const frist = setTimeout(() => barn.kill("SIGKILL"), 30_000);
    const les = (d: Buffer) => {
      utdata += d.toString("utf8");
      if (utdata.includes("Leiv kjører som tjeneste")) barn.kill("SIGTERM");
    };
    barn.stdout.on("data", les);
    barn.stderr.on("data", les);
    barn.on("error", reject);
    barn.on("exit", (kode) => {
      clearTimeout(frist);
      resolve({ kode, utdata });
    });
  });
}

test("feilen når ingen port er ledig, viser veien videre", () => {
  assert.equal(
    ingenLedigPort(4790),
    "Fant ingen ledig port mellom 4790 og 4799. Portene brukes av andre programmer, kanskje av andre brukere på maskinen. Velg en annen første port med miljøvariabelen LEIV_PORT (for eksempel LEIV_PORT=5790), og start Leiv på nytt.",
  );
  assert.match(ingenLedigPort(65_000), /LEIV_PORT=20000\)/);
  // For tjenesten: LEIV_PORT kommer fra automatisk oppstart, som må slås på igjen etter endringen.
  assert.equal(
    ingenLedigPort(4790, "LEIV_PORT", { tjeneste: true }),
    "Fant ingen ledig port mellom 4790 og 4799. Portene brukes av andre programmer, kanskje av andre brukere på maskinen. Velg en annen første port med miljøvariabelen LEIV_PORT (for eksempel LEIV_PORT=5790). Bruker du automatisk oppstart, kjører du «leiv autostart på» igjen etterpå, så tjenesten får den nye porten.",
  );
  assert.match(ingenLedigPort(4790, "--port", { tjeneste: true }), /med --port \(for eksempel --port 5790\)\.$/);
});

test("«leiv tjeneste» bruker LEIV_PORT, og feilen nevner den når portene er tatt", { timeout: 90_000 }, async () => {
  const opptatte: net.Server[] = [];
  try {
    for (let port = FORSTE; port < FORSTE + 10; port++) {
      const s = net.createServer();
      await new Promise<void>((r, avvis) => s.once("error", avvis).listen(port, "127.0.0.1", () => r()));
      opptatte.push(s);
    }
    const tatt = await tjeneste(miljo({ LEIV_PORT: String(FORSTE) }));
    assert.equal(tatt.kode, 1, tatt.utdata);
    assert.ok(tatt.utdata.includes(ingenLedigPort(FORSTE, "LEIV_PORT", { tjeneste: true })), tatt.utdata);
    assert.match(tatt.utdata, /kjører du «leiv autostart på» igjen etterpå/);
  } finally {
    await Promise.all(opptatte.map((s) => new Promise((r) => s.close(r))));
  }
  const ledig = await tjeneste(miljo({ LEIV_PORT: String(FORSTE) }));
  assert.match(ledig.utdata, new RegExp(`Leiv kjører som tjeneste på http://127\\.0\\.0\\.1:${FORSTE} `), ledig.utdata);
});

test("med --port sier feilen at porten velges med --port, for flagget går foran LEIV_PORT", () => {
  const tekst = ingenLedigPort(4790, "--port");
  assert.match(tekst, /Velg en annen første port med --port \(for eksempel --port 5790\)\.$/);
  assert.doesNotMatch(tekst, /LEIV_PORT/);
  assert.equal(ingenLedigPort(4790, "LEIV_PORT"), ingenLedigPort(4790));
});

test("lesForstePort: --port går foran LEIV_PORT, og en ugyldig verdi gir en norsk feil", () => {
  assert.deepEqual(lesForstePort(undefined, undefined), { port: 4790, kilde: null });
  assert.deepEqual(lesForstePort(undefined, "  "), { port: 4790, kilde: null });
  assert.deepEqual(lesForstePort(undefined, "5790"), { port: 5790, kilde: "LEIV_PORT" });
  assert.deepEqual(lesForstePort("6000", "5790"), { port: 6000, kilde: "--port" });
  assert.deepEqual(lesForstePort("65535", undefined, { ti: false }), { port: 65535, kilde: "--port" });
  assert.throws(() => lesForstePort(undefined, "99999"), {
    message: "LEIV_PORT må være et helt tall fra 1024 til 65526, men er «99999». Leiv prøver porten og de ni neste.",
  });
  for (const feil of ["abc", "80", "0", "65530", "-1", "5790x", "1e4"]) {
    assert.throws(() => lesForstePort(undefined, feil), /^Error: LEIV_PORT må være et helt tall fra 1024 til 65526/, feil);
  }
  assert.throws(() => lesForstePort("", undefined), /--port må være et helt tall fra 1024 til 65526, men er «tom»/);
  assert.throws(() => lesForstePort("70000", undefined, { ti: false }), { message: "--port må være et helt tall fra 1024 til 65535, men er «70000»." });
});

test("«leiv tjeneste»: en ugyldig LEIV_PORT gir en norsk feil, og med --port nevner feilen --port", { timeout: 90_000 }, async () => {
  const ugyldig = await tjeneste(miljo({ LEIV_PORT: "99999" }));
  assert.equal(ugyldig.kode, 1, ugyldig.utdata);
  assert.ok(ugyldig.utdata.includes("LEIV_PORT må være et helt tall fra 1024 til 65526, men er «99999»."), ugyldig.utdata);
  assert.doesNotMatch(ugyldig.utdata, /options\.port/);

  // De samme portene som over (testene i en fil kjører etter hverandre). 6950–6959 bruker skrivebord-cli.test.ts.
  const forste = FORSTE;
  const opptatte: net.Server[] = [];
  try {
    for (let port = forste; port < forste + 10; port++) {
      const s = net.createServer();
      await new Promise<void>((r, avvis) => s.once("error", avvis).listen(port, "127.0.0.1", () => r()));
      opptatte.push(s);
    }
    const tatt = await tjeneste(miljo({ LEIV_PORT: "5790" }), ["--port", String(forste)]);
    assert.equal(tatt.kode, 1, tatt.utdata);
    assert.ok(tatt.utdata.includes(ingenLedigPort(forste, "--port")), tatt.utdata);
    assert.doesNotMatch(tatt.utdata, /LEIV_PORT/);
  } finally {
    await Promise.all(opptatte.map((s) => new Promise((r) => s.close(r))));
  }
});

test("automatisk oppstart tar LEIV_PORT med inn i tjenesten, og avviser en ugyldig verdi", async () => {
  const as = await import("../src/autostart.ts");
  const autoHjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-port-autostart-"));
  try {
    const cliSti = path.join(autoHjem, "dist", "cli.js");
    fs.mkdirSync(path.dirname(cliSti), { recursive: true });
    fs.writeFileSync(cliSti, "");
    const kall: { kommando: string; argumenter: string[] }[] = [];
    const kjor = async (kommando: string, argumenter: string[]) => {
      kall.push({ kommando, argumenter });
      return { kode: 0, ut: "", feil: "" };
    };
    const grunn = { kjor, hjem: autoHjem, nodeSti: "/usr/bin/node", cliSti };

    if (process.platform !== "win32") {
      const linux = await as.slaPaAutostart({ ...grunn, plattform: "linux", miljo: { PATH: "/usr/bin", LEIV_PORT: "5790" } });
      assert.equal(linux.ok, true, linux.melding);
      assert.match(fs.readFileSync(linux.fil!, "utf8"), /^Environment="LEIV_PORT=5790"$/m);
      const mac = await as.slaPaAutostart({ ...grunn, plattform: "darwin", miljo: { PATH: "/usr/bin", LEIV_PORT: "5790" } });
      assert.equal(mac.ok, true, mac.melding);
      assert.match(fs.readFileSync(mac.fil!, "utf8"), /<key>LEIV_PORT<\/key>\s*<string>5790<\/string>/);
    }

    kall.length = 0;
    const win = await as.slaPaAutostart({ ...grunn, plattform: "win32", nodeSti: "C:\\node\\node.exe", miljo: { LEIV_PORT: "5790" } });
    assert.equal(win.ok, true, win.melding);
    const skript = Buffer.from(kall[0]!.argumenter[kall[0]!.argumenter.indexOf("-EncodedCommand") + 1]!, "base64").toString("utf16le");
    const indre = /-EncodedCommand (\S+?)'/.exec(skript)?.[1] ?? "";
    const tjenestestart = Buffer.from(indre, "base64").toString("utf16le");
    assert.match(tjenestestart, /^\$env:LEIV_PORT = '5790'$/m);
    assert.match(tjenestestart, /^& 'C:\\node\\node\.exe' '--no-global-search-paths' '--disable-sigusr1' '--openssl-config=[^']+' '[^']*cli\.js' 'tjeneste'$/m);

    kall.length = 0;
    const ugyldig = await as.slaPaAutostart({ ...grunn, plattform: "linux", miljo: { PATH: "/usr/bin", LEIV_PORT: "abc" } });
    assert.equal(ugyldig.ok, false);
    assert.equal(ugyldig.melding, "Kunne ikke slå på automatisk oppstart: LEIV_PORT må være et helt tall fra 1024 til 65526, men er «abc». Leiv prøver porten og de ni neste.");
    assert.equal(kall.length, 0, "ingenting er registrert");
  } finally {
    fs.rmSync(autoHjem, { recursive: true, force: true });
  }
});
