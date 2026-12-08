/**
 * Tekst til Leivs logg: hjemmemappen byttes ut med en plassholder, og planleggeren skriver id-en til oppgaven, ikke navnet.
 * Loggen deles gjerne når noe går galt, og stier og oppgavenavn kan ha navn og saksnumre i seg.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { hjemmemaske } from "../kjoretid/hjemmemappe.mjs";

test("hjemmemappen byttes ut bare som et helt mappenavn, og en hjemmemappe på rotnivå lar teksten være", () => {
  const linux = hjemmemaske({ hjem: "/home/kari/", plattform: "linux" });
  assert.equal(linux("open '/home/kari/Sak 12345.docx', /home/kari og /home/karianne/x"), "open '~/Sak 12345.docx', ~ og /home/karianne/x");
  // Linux skiller mellom store og små bokstaver.
  assert.equal(linux("/home/Kari/x"), "/home/Kari/x");
  assert.equal(hjemmemaske({ hjem: "/", plattform: "linux" })("/home/kari/x"), "/home/kari/x");
  assert.equal(hjemmemaske({ hjem: "C:\\", plattform: "win32" })("C:\\Users\\kari"), "C:\\Users\\kari");
  const mac = hjemmemaske({ hjem: "/Users/kari", plattform: "darwin" });
  assert.equal(mac("file:///Users/Kari/Leiv/a.pdf"), "file://~/Leiv/a.pdf");
});

test("hjemmemappen byttes ut også i fil-URL-er, der mellomrom og æøå er prosentkodet (stakker fra ES-moduler)", () => {
  const windowshjem = "C:\\Users\\øyvind Ås";
  const windows = hjemmemaske({ hjem: windowshjem, plattform: "win32" });
  const fra = pathToFileURL("/Users/øyvind Ås/AppData/Local/Programs/Leiv/resources/app.asar/dist/server.js").href.replace("file:///", "file:///C:/");
  assert.match(fra, /%C3%B8yvind%20%C3%85s/);
  assert.equal(windows(`    at svarUventetFeil (${fra}:12:7)`), "    at svarUventetFeil (file:///%USERPROFILE%/AppData/Local/Programs/Leiv/resources/app.asar/dist/server.js:12:7)");
  // Små bokstaver i prosentkodene og stien slik den er, gjenkjennes fortsatt.
  assert.equal(windows("file:///c:/users/%c3%b8yvind%20%c3%85s/x"), "file:///%USERPROFILE%/x");
  assert.equal(windows(`${windowshjem}\\x`), "%USERPROFILE%\\x");

  for (const hjem of ["/home/øyvind Ås", "/home/a#b?c~d [e]"]) {
    const linux = hjemmemaske({ hjem, plattform: "linux" });
    const url = pathToFileURL(path.posix.join(hjem, "Leiv", "a.js")).href;
    assert.equal(linux(`at f (${url}:1:2)`), "at f (file://~/Leiv/a.js:1:2)", url);
  }
  const mac = hjemmemaske({ hjem: "/Users/øyvind", plattform: "darwin" });
  // Bare hele mappenavn: en annen bruker med et lengre navn blir stående.
  assert.equal(mac("file:///Users/%C3%B8yvindar/a.js"), "file:///Users/%C3%B8yvindar/a.js");
  // Skrivebordsappens loggfil (UTF-8 lest som latin1) har den samme URL-en.
  const latin1 = hjemmemaske({ hjem: "/Users/øyvind", plattform: "darwin", latin1: true });
  assert.equal(latin1("file:///Users/%C3%B8yvind/a.js"), "file://~/a.js");
});

test("planleggeren skriver id-en og en vasket feil i loggen, ikke navnet på oppgaven eller rå feilmeldinger", () => {
  const kilde = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "planlegger", "planlegger.ts"), "utf8");
  const linjer = kilde.split("\n").filter((l) => /console\.(error|warn|log)\(/.test(l));
  assert.ok(linjer.length > 0);
  for (const l of linjer) {
    assert.ok(!/\.navn\b/.test(l), l);
    assert.ok(!/e\.message/.test(l), l);
  }
  assert.match(kilde, /Kunne ikke planlegge oppgaven \$\{o\.id\}: \$\{feilForLogg\(e\)\}/);
});

test("hjemmemappen byttes ut også rett før «»» og et punktum som avslutter setningen", () => {
  const mac = hjemmemaske({ hjem: "/Users/åse", plattform: "darwin" });
  assert.equal(mac("Arbeidsmappen er «/Users/åse»."), "Arbeidsmappen er «~».");
  assert.equal(mac("Filen ligger i /Users/åse."), "Filen ligger i ~.");
  assert.equal(mac("i /Users/åse. Prøv igjen"), "i ~. Prøv igjen");
  // En annen mappe med punktum i navnet er ikke hjemmemappen.
  assert.equal(mac("/Users/åse.backup/x"), "/Users/åse.backup/x");
  // Skrivebordsappens loggfil leser UTF-8 som latin1: «»» er da to tegn.
  const latin1 = hjemmemaske({ hjem: "/Users/åse", plattform: "darwin", latin1: true });
  const tekst = Buffer.from("Arbeidsmappen er «/Users/åse».", "utf8").toString("latin1");
  assert.equal(Buffer.from(latin1(tekst), "latin1").toString("utf8"), "Arbeidsmappen er «~».");
});

test("feil fra filsystemet skrives med koden, uansett hvor stien ligger", async () => {
  const { feilForLogg } = await import("../src/loggvask.ts");
  let feil: unknown;
  try {
    fs.readFileSync(path.join(path.parse(process.cwd()).root, "srv", "saker", "Sak 12345 Ola Nordmann.docx"));
  } catch (e) {
    feil = e;
  }
  assert.equal(feilForLogg(feil), "ENOENT (open)");
});

test("tjenesteloggen: utskriften vaskes, og en åpen logg roteres uten at filen flyttes", async () => {
  const { roterApenLogg, vaskUtskrift } = await import("../src/loggvask.ts");
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-tjenestelogg-"));
  try {
    const fil = path.join(mappe, "tjeneste.log");
    // Slik launchd åpner loggen: for å legge til på slutten.
    const fd = fs.openSync(fil, "a");
    try {
      const skjul = hjemmemaske({ hjem: "/Users/kari", plattform: "darwin" });
      fs.writeSync(fd, "Gammel linje i /Users/kari/Saker/a.txt\n".repeat(20));
      assert.equal(roterApenLogg(fd, fil, 10_000, skjul), false);
      assert.equal(roterApenLogg(fd, fil, 100, skjul), true);
      assert.equal(fs.statSync(fil).size, 0);
      const gammel = fs.readFileSync(`${fil}.1`, "utf8");
      assert.ok(gammel.length <= 100 && gammel.includes("~/Saker/a.txt") && !gammel.includes("/Users/kari"), gammel);
      fs.writeSync(fd, "Ny linje\n");
      assert.equal(fs.readFileSync(fil, "utf8"), "Ny linje\n");
      // En annen fil med samme navn enn den som er åpen, røres ikke.
      fs.renameSync(fil, path.join(mappe, "flyttet.log"));
      fs.writeFileSync(fil, "x".repeat(500));
      assert.equal(roterApenLogg(fd, fil, 100, skjul), false);
    } finally {
      fs.closeSync(fd);
    }

    const skrevet: unknown[] = [];
    const strom = { write: (data: unknown) => (skrevet.push(data), true) } as unknown as NodeJS.WriteStream;
    vaskUtskrift(strom, hjemmemaske({ hjem: "/Users/kari", plattform: "darwin" }));
    strom.write("Kunne ikke lese /Users/kari/Saker/b.txt\n");
    strom.write(Buffer.from("og /Users/kari/c\n"));
    assert.equal(skrevet[0], "Kunne ikke lese ~/Saker/b.txt\n");
    assert.equal((skrevet[1] as Buffer).toString("utf8"), "og ~/c\n");
  } finally {
    fs.rmSync(mappe, { recursive: true, force: true });
  }
});

test("serveren, skrivebordsappen og tjenesten skriver ikke rå feilmeldinger eller navn på nedlastede filer i loggen", () => {
  const les = (...deler: string[]) => fs.readFileSync(path.join(import.meta.dirname, "..", ...deler), "utf8");
  const main = les("app", "main.ts");
  for (const l of main.split("\n").filter((l) => /logg\.skriv\(/.test(l))) {
    assert.ok(!/\.message\b/.test(l), l);
    assert.ok(!/basename/.test(l), l);
  }
  assert.match(les("src", "skrivebord", "inngang.ts"), /Kunne ikke lese systemets sertifikater: \$\{feilForLogg\(e\)\}/);
  assert.match(les("src", "server.ts"), /kunne ikke lagre fremdriften i casen «\$\{okt\.kurscase\.id\}»: \$\{feilForLogg\(e\)\}/);
  assert.match(les("src", "cli.ts"), /if \(kommando === "tjeneste"\) startTjenestelogg\(\);/);
});
