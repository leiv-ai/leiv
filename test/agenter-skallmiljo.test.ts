/**
 * Skallmiljøet: et falskt innloggingsskall med støy fra profilen gir PATH og
 * hvitelisten, aldri nøkler. Et skall som henger, stoppes etter tidsgrensen. PATH flettes uten duplikater.
 * `LEIV_INGEN_SKALLMILJO=1` slår det av. Relative PATH-oppføringer tas aldri med.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { lagTesthjem } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("skallmiljo");
const { sporSkallet, flettSkallmiljo, skalHenteSkallmiljo, slaSammenPath, kjenteMapper, tolkSkallsvar, HVITELISTE, absoluttePathLedd } = await import("../src/agenter/skallmiljo.ts");
const UTEN_SH = process.platform === "win32";

test("et falskt innloggingsskall gir PATH og hvitelisten, men ingen nøkler", { skip: UTEN_SH }, async () => {
  const skall = path.join(h.bin, "falskt-skall");
  // Profilen skriver støy og setter variabler, slik .zshrc ofte gjør. $1 er «-ilc», $2 kommandoen.
  fs.writeFileSync(
    skall,
    [
      "#!/bin/sh",
      'echo "Velkommen tilbake! (støy fra profilen)"',
      'export PATH="/falsk/skall/bin:/opt/homebrew/bin:$PATH"',
      "export CODEX_HOME=/falsk/codex-hjem",
      "export LANG=nb_NO.UTF-8",
      "export ANTHROPIC_API_KEY=sk-ant-fra-skallet-hemmelig",
      "export OPENAI_API_KEY=sk-fra-skallet-hemmelig",
      "export SSL_CERT_FILE=/proeve/sertifikat",
      "export NODE_EXTRA_CA_CERTS=/proeve/sertifikat",
      "export HTTPS_PROXY='http://proxy.example:8080'",
      'exec /bin/sh -c "$2"',
    ].join("\n"),
    { mode: 0o755 },
  );
  const start = Date.now();
  const svar = await sporSkallet({ skall, env: { PATH: "/usr/bin:/bin", HOME: h.rot } });
  assert.ok(svar, "skallet svarte");
  assert.ok(Date.now() - start < 4_000);
  assert.match(svar.PATH!, /^\/falsk\/skall\/bin:\/opt\/homebrew\/bin:/);
  assert.equal(svar.CODEX_HOME, "/falsk/codex-hjem");
  assert.equal(svar.LANG, "nb_NO.UTF-8");
  assert.equal(svar.HTTPS_PROXY, "http://proxy.example:8080");
  assert.equal(svar.ANTHROPIC_API_KEY, undefined, "nøkler fra skallet tas aldri med");
  assert.equal(svar.OPENAI_API_KEY, undefined);
  assert.equal(svar.SSL_CERT_FILE, undefined);
  assert.equal(svar.NODE_EXTRA_CA_CERTS, undefined);
  assert.ok(!JSON.stringify(svar).includes("hemmelig"));
  assert.ok(!Object.keys(svar).some((k) => k !== "PATH" && !(HVITELISTE as readonly string[]).includes(k)));
});

test("et skall som henger, stoppes etter tidsgrensen", { skip: UTEN_SH }, async () => {
  const skall = path.join(h.bin, "hengende-skall");
  fs.writeFileSync(skall, "#!/bin/sh\nsleep 30\n", { mode: 0o755 });
  const start = Date.now();
  const svar = await sporSkallet({ skall, env: { PATH: "/usr/bin:/bin" }, tidsgrenseMs: 400 });
  assert.equal(svar, null);
  assert.ok(Date.now() - start < 3_000, `brukte ${Date.now() - start} ms`);
});

test("PATH flettes: skallets først, så den arvede, så de kjente mappene som finnes, uten duplikater", () => {
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin:/usr/bin", CODEX_HOME: "/egen/codex" };
  const hjem = "/hjemme/kari";
  const finnes = (m: string) => m === `${hjem}/.local/bin` || m === "/opt/homebrew/bin";
  const endret = flettSkallmiljo(env, { PATH: "/opt/homebrew/bin:/usr/bin", CODEX_HOME: "/fra/skallet", LANG: "nb_NO.UTF-8" }, { plattform: "darwin", hjem, finnes });
  assert.equal(endret, true);
  assert.equal(env.PATH, `/opt/homebrew/bin:/usr/bin:/bin:${hjem}/.local/bin`);
  assert.equal(env.CODEX_HOME, "/egen/codex", "hvitelisten tas bare inn når variabelen mangler");
  assert.equal(env.LANG, "nb_NO.UTF-8");
  assert.equal(flettSkallmiljo(env, { PATH: "/opt/homebrew/bin" }, { plattform: "darwin", hjem, finnes }), false, "ingen endring andre gang");
  // Uten svar fra skallet legges bare de kjente mappene til.
  const env2: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin" };
  flettSkallmiljo(env2, null, { plattform: "darwin", hjem, finnes });
  assert.equal(env2.PATH, `/usr/bin:/bin:${hjem}/.local/bin:/opt/homebrew/bin`);
  assert.equal(slaSammenPath(":", "a:b", "b:c::", "a"), "a:b:c");
});

test("relative PATH-oppføringer fra skallet og den arvede PATH tas ikke med", () => {
  const hjem = "/hjemme/kari";
  const env: NodeJS.ProcessEnv = { PATH: "bin:/usr/bin:./verktoy:/bin" };
  const endret = flettSkallmiljo(env, { PATH: ".:relativ/bin:node_modules/.bin:/tmp/ondsinnet-bin:/opt/homebrew/bin" }, { plattform: "darwin", hjem, finnes: () => false });
  assert.equal(endret, true);
  assert.equal(env.PATH, "/tmp/ondsinnet-bin:/opt/homebrew/bin:/usr/bin:/bin");
  assert.ok(!env.PATH!.split(":").some((m) => !m.startsWith("/")), env.PATH);
  // Uten svar fra skallet ryddes den arvede PATH også.
  const env2: NodeJS.ProcessEnv = { PATH: ".:/usr/bin" };
  assert.equal(flettSkallmiljo(env2, null, { plattform: "linux", hjem, finnes: () => false }), true);
  assert.equal(env2.PATH, "/usr/bin");
  // Windows: «.» og «verktoy\bin» forsvinner, absolutte mapper med stasjonsbokstav beholdes.
  const win: NodeJS.ProcessEnv = { Path: "C:\\Windows\\System32;.;verktoy\\bin" };
  flettSkallmiljo(win, { PATH: ".\\bin;C:\\Users\\Kari\\.local\\bin" }, { plattform: "win32", finnes: () => false });
  assert.equal(win.Path, "C:\\Users\\Kari\\.local\\bin;C:\\Windows\\System32");
  assert.equal(absoluttePathLedd(" /a : b :/c", "linux"), "/a:/c");
});

test("Windows: Path med store og små bokstaver, og de kjente mappene", () => {
  const env: NodeJS.ProcessEnv = { Path: "C:\\Windows\\System32", USERPROFILE: "C:\\Users\\Kari", APPDATA: "C:\\Users\\Kari\\AppData\\Roaming", LOCALAPPDATA: "C:\\Users\\Kari\\AppData\\Local" };
  assert.deepEqual(kjenteMapper(env, "win32"), [
    "C:\\Users\\Kari\\.local\\bin",
    "C:\\Users\\Kari\\AppData\\Roaming\\npm",
    "C:\\Users\\Kari\\AppData\\Local\\Programs\\Ollama",
  ]);
  flettSkallmiljo(env, { PATH: "C:\\Users\\Kari\\.local\\bin;C:\\Windows\\System32" }, { plattform: "win32", finnes: (m) => m.endsWith("npm") });
  assert.equal(env.Path, "C:\\Users\\Kari\\.local\\bin;C:\\Windows\\System32;C:\\Users\\Kari\\AppData\\Roaming\\npm");
  assert.equal(env.PATH, undefined, "samme variabel, ikke en ny");
});

test("når skallmiljøet hentes, og LEIV_INGEN_SKALLMILJO=1 slår det av", () => {
  assert.equal(skalHenteSkallmiljo({}, "darwin"), true);
  assert.equal(skalHenteSkallmiljo({}, "win32"), true);
  assert.equal(skalHenteSkallmiljo({}, "linux"), false);
  assert.equal(skalHenteSkallmiljo({ LEIV_SKRIVEBORD: "1" }, "linux"), true);
  assert.equal(skalHenteSkallmiljo({ LEIV_INGEN_SKALLMILJO: "1" }, "darwin"), false);
  assert.equal(skalHenteSkallmiljo({ LEIV_INGEN_SKALLMILJO: "1", LEIV_SKRIVEBORD: "1" }, "linux"), false);
});

test("svaret leses bare mellom markørene", () => {
  assert.deepEqual(tolkSkallsvar("støy__M__PATH=/a:/b\0LANG=nb\0__M__ mer støy", "__M__"), { PATH: "/a:/b", LANG: "nb" });
  assert.equal(tolkSkallsvar("ingen markører", "M"), null);
});
