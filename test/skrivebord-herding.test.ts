/**
 * Herding av skrivebordsappen og utgivelsene: sider fra file:// får ikke ekstra rettigheter (fusen), IPC fra siden tas
 * bare imot fra hovedrammen, flyttingen til Programmer erstatter aldri en nyere Leiv med en eldre, og hver fil i en
 * utgivelse får en SHA-256-sum (til appen er signert).
 */
import { nodeArgumenter } from "../kjoretid/node.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import yaml from "js-yaml";

const regler = await import("../app/regler.ts");
const REPO = path.resolve(import.meta.dirname, "..");
const les = (fil: string) => fs.readFileSync(path.join(REPO, fil), "utf8");
type Obj = Record<string, any>;
const midl = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-herding-"));
after(() => fs.rmSync(midl, { recursive: true, force: true }));

test("Mac-pakken kontrolleres før vinduer og server får bruke de utpakkede filene", () => {
  const oppstart = les("app/main.ts").split("app.whenReady().then(async () => {")[1]!;
  const pakketMac = oppstart.indexOf("if (MAC && app.isPackaged)");
  const sjekk = oppstart.indexOf("await sjekkMacpakke(process.resourcesPath)");
  assert.ok(pakketMac >= 0 && sjekk > pakketMac);
  for (const kall of ['app.on("second-instance", visVindu)', 'app.on("activate", visVindu)', "visOppstart();", "startServer(skjult);"]) {
    assert.ok(oppstart.indexOf(kall) > sjekk, kall);
  }
  assert.match(oppstart.slice(sjekk, oppstart.indexOf("settTillatelser();")), /catch\s*\{\s*feilOgAvslutt\([^;]+;\s*return;/);
});

test("macOS godtar den signerte testpakken og avviser en endret ressurs", { skip: process.platform !== "darwin" }, async () => {
  const pakke = path.join(midl, "Testpakke.app");
  const innhold = path.join(pakke, "Contents");
  const ressurser = path.join(innhold, "Resources");
  const dist = path.join(ressurser, "app.asar.unpacked", "dist");
  fs.mkdirSync(dist, { recursive: true });
  const program = path.join(innhold, "MacOS", "Testpakke");
  fs.mkdirSync(path.dirname(program));
  fs.copyFileSync("/usr/bin/true", program);
  fs.chmodSync(program, 0o755);
  fs.writeFileSync(path.join(innhold, "Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>no.leiv.test.pakkekontroll</string>
<key>CFBundleExecutable</key><string>Testpakke</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
</dict></plist>`);
  const tekst = path.join(dist, "hilsen.txt");
  fs.writeFileSync(tekst, "Hei!\n");
  const signering = spawnSync("/usr/bin/codesign", ["--force", "--sign", "-", "--timestamp=none", pakke], { encoding: "utf8" });
  assert.equal(signering.status, 0, signering.stderr);
  await regler.sjekkMacpakke(ressurser);
  fs.writeFileSync(tekst, "Ny hilsen.\n");
  await assert.rejects(regler.sjekkMacpakke(ressurser));
});

/* ---------- Fusen for file:// ---------- */

test("fusen grantFileProtocolExtraPrivileges er av, og oppstartsvinduet trenger den ikke", () => {
  const bygger = yaml.load(les("electron-builder.yml")) as Obj;
  assert.equal(bygger.electronFuses.grantFileProtocolExtraPrivileges, false);
  // Oppstartsvinduet er den eneste siden fra file://: uten skript, bare bilder og stil fra appen selv.
  const html = les("app/oppstart.html").replace(/<!--[\s\S]*?-->/g, "");
  assert.doesNotMatch(html, /<script|fetch\(|XMLHttpRequest|serviceWorker|<iframe/i);
  for (const m of html.matchAll(/url\("([^"]+)"\)/g)) assert.ok(fs.existsSync(path.join(REPO, "app", m[1]!)), m[1]);
  const main = les("app/main.ts");
  assert.equal((main.match(/loadFile\(/g) ?? []).length, 1, "bare oppstartsvinduet lastes fra file://");
  assert.match(main, /oppstart\.loadFile\(oppstartsside\(ROT\)\)/);
});

test("oppstartsvinduet lastes fra app.asar.unpacked i den pakkede appen, for med fusen av leser ikke file:// inni app.asar", () => {
  // Stien appen laster, ut fra app.getAppPath(): app.asar i den pakkede appen, repoet under utvikling.
  for (const asar of ["/Applications/Leiv.app/Contents/Resources/app.asar", "/tmp/Leiv/resources/app.ASAR"]) {
    assert.equal(regler.oppstartsside(asar), path.join(`${asar}.unpacked`, "app", "oppstart.html"), asar);
  }
  assert.equal(regler.oppstartsside(REPO), path.join(REPO, "app", "oppstart.html"));
  assert.ok(fs.existsSync(regler.oppstartsside(REPO)));

  // electron-builder legger siden og alt den viser i app.asar.unpacked.
  const bygger = yaml.load(les("electron-builder.yml")) as Obj;
  const utpakket: string[] = bygger.asarUnpack;
  assert.ok(utpakket.includes("app/oppstart.html") && utpakket.includes("app/oppstart/**"), JSON.stringify(utpakket));
  assert.ok(bygger.files.includes("app/oppstart.html") && bygger.files.includes("app/oppstart/**"));
  const html = les("app/oppstart.html").replace(/<!--[\s\S]*?-->/g, "");
  const ressurser = [...html.matchAll(/url\(["']?([^"')]+)["']?\)|\s(?:src|href)="([^"]+)"/g)].map((m) => (m[1] ?? m[2])!).filter((r) => !r.startsWith("#"));
  assert.deepEqual(ressurser, ["oppstart/natt-1.webp", "oppstart/natt-2.webp"]);
  for (const r of ressurser) assert.ok(fs.existsSync(path.join(REPO, "app", r)), r);

  // Hovedprosessen laster siden og slipper den gjennom brannmuren for visningene med den samme stien.
  const main = les("app/main.ts");
  assert.match(main, /const oppstartsfil = oppstartsside\(ROT\);/);
  assert.doesNotMatch(main, /path\.join\(ROT, "app", "oppstart\.html"\)/);
  const side = regler.oppstartsside("/Applications/Leiv.app/Contents/Resources/app.asar");
  for (const fil of [side, path.join(path.dirname(side), ...ressurser[0]!.split("/"))]) {
    assert.equal(regler.tillattAdresse(pathToFileURL(fil).href, "http://127.0.0.1:4790", null, side), true, fil);
  }
});

test("røyktesten feiler når oppstartsvinduet ikke lastes, også når den ikke rekker å se vinduet", () => {
  // Hovedprosessen skriver i skrivebord.log om oppstartsvinduet ble lastet. Chromium viser en feilside når filen ikke
  // finnes, og sier «did-finish-load» også da, så røyktesten krever begge deler: lastet, og ingen feil.
  const main = les("app/main.ts");
  const vis = main.slice(main.indexOf("function visOppstart("), main.indexOf("function lukkOppstart("));
  assert.match(vis, /oppstart\.webContents\.on\("did-fail-load", [^\n]*Oppstartsvinduet: kunne ikke laste /);
  assert.match(vis, /oppstart\.webContents\.once\("did-finish-load", [^\n]*"Oppstartsvinduet er lastet\.\\n"/);
  assert.ok(vis.indexOf('"did-fail-load"') < vis.indexOf("loadFile("), "lytterne settes før siden lastes");
  const royk = les("app/royktest.mjs");
  assert.match(royk, /\/Oppstartsvinduet er lastet\/\.test\(skrivebordslogg\) && !\/Oppstartsvinduet: kunne ikke laste\/\.test\(skrivebordslogg\)/);
  assert.doesNotMatch(royk, /ble ikke fanget \(serveren var raskere enn målingen\)"\}`\);/, "ikke bare en merknad");
  // Rekker røyktesten å se vinduet, sjekker den at begge nordlysbildene er lastet.
  assert.match(royk, /oppstartsbilder\.length === 2 && oppstartsbilder\.every\(\(b\) => b > 0\)/);
  assert.match(royk, /naturalWidth/);
});

/* ---------- IPC bare fra hovedrammen ---------- */

test("IPC: bare hovedrammen i Leivs egen side, ikke en ramme inni siden eller en annen opprinnelse", () => {
  const leiv = regler.leivAdresse(4790);
  const hoved = { url: "http://127.0.0.1:4790/#/samtale/abc", parent: null };
  assert.equal(regler.ipcAvsenderGodkjent(hoved, leiv), true);
  assert.equal(regler.ipcAvsenderGodkjent({ url: "http://127.0.0.1:4790/api/status", parent: null }, leiv), false);
  assert.equal(regler.ipcAvsenderGodkjent({ url: "http://127.0.0.1:4790/api/fil/x/y.html", parent: hoved }, leiv), false, "ramme inni siden, samme opprinnelse");
  assert.equal(regler.ipcAvsenderGodkjent({ url: "https://example.com/", parent: null }, leiv), false);
  assert.equal(regler.ipcAvsenderGodkjent({ url: "http://127.0.0.1:4790/", parent: null }, null), false, "før serveren er klar");
  assert.equal(regler.ipcAvsenderGodkjent(null, leiv), false, "rammen er borte");
  assert.equal(regler.ipcAvsenderGodkjent({ url: "http://127.0.0.1:4790/" }, leiv), false, "ukjent forelder regnes ikke som hovedramme");

  // Hver handler i hovedprosessen sjekker avsenderen først, med senderFrame.
  const main = les("app/main.ts");
  assert.match(main, /function sjekkAvsender\(e: IpcMainInvokeEvent\): void \{\s*if \(!ipcAvsenderGodkjent\(e\.senderFrame, adresse\)\) throw new Error\("Ukjent avsender\."\);\s*\}/);
  const handlere = [...main.matchAll(/ipcMain\.(handle|on)\("([^"]+)", (async )?\(e[^)]*\) => \{\s*(\S+)/g)];
  assert.ok(handlere.length >= 3);
  for (const h of handlere) assert.equal(h[4], "sjekkAvsender(e);", h[2]);
  // Unntaket: kanalen for kjøretiden svarer rammer inni siden, men gir bare kjøretiden (offentlig kode) eller null.
  const kjoretid = /ipcMain\.on\(KJORETID_KANAL, \(e\) => \{([\s\S]*?)\n\}\);/.exec(main);
  assert.ok(kjoretid, "kanalen for kjøretiden");
  assert.deepEqual([...kjoretid[1]!.matchAll(/e\.returnValue = (.+);$/gm)].map((m) => m[1]), ['inniVisning(e.senderFrame, visport) ? lesKjoretid() : null', '"window.stop();"']);
  assert.doesNotMatch(kjoretid[1]!, /shell|dialog|fs\.|send\(|vindu/, "kanalen gjør ikke noe annet");
  assert.equal((main.match(/ipcMain\.(handle|on)\(/g) ?? []).length, handlere.length + 1, "alle handlerne er med i kontrollen over");
});

/* ---------- Stavekontrollen og Node-inspektøren ---------- */

test("stavekontrollen på Windows og Linux: ingen ordbok fra nettet, satt før noe vindu lages", () => {
  const kall: string[] = [];
  const s = {
    setSpellCheckerDictionaryDownloadURL: (u: string) => void kall.push(`url ${u}`),
    setSpellCheckerLanguages: (l: string[]) => void kall.push(`sprak ${JSON.stringify(l)}`),
    setSpellCheckerEnabled: (p: boolean) => void kall.push(`pa ${p}`),
  };
  regler.stengStavekontroll(s, false);
  assert.deepEqual(kall, ["url https://127.0.0.1:9/", "sprak []", "pa false"], "adressen settes først");
  assert.equal(new URL(regler.DOD_ORDBOKADRESSE).hostname, "127.0.0.1");
  kall.length = 0;
  regler.stengStavekontroll(s, true);
  assert.deepEqual(kall, [], "Mac bruker operativsystemets stavekontroll");
  // Et språk Chromium ikke godtar, stopper ikke resten.
  regler.stengStavekontroll({ ...s, setSpellCheckerLanguages: () => { throw new Error("ukjent språk"); } }, false);
  assert.deepEqual(kall, ["url https://127.0.0.1:9/", "pa false"]);

  const main = les("app/main.ts");
  assert.match(main, /function settTillatelser\(\): void \{[\s\S]*?stengStavekontroll\(s, MAC\);[\s\S]*?\n\}/);
  const klar = main.slice(main.indexOf("app.whenReady().then("));
  assert.ok(klar.indexOf("settTillatelser();") >= 0 && klar.indexOf("settTillatelser();") < klar.indexOf("visOppstart()"), "før oppstartsvinduet");
});

test("serveren startes med --disable-sigusr1 foran skriptet", () => {
  const a = regler.serverargumenter("/app", ["--port", "4790"]);
  assert.deepEqual(a, nodeArgumenter([path.join("/app", "dist", "cli.js"), "start", "--skrivebord", "--port", "4790"], "/app"));
  assert.match(les("app/main.ts"), /spawn\(node, serverargumenter\(SERVERROT, port\), \{/);
});

test("SIGUSR1 starter ikke inspektøren i en prosess som er startet med serverargumentene", { skip: process.platform === "win32" && "SIGUSR1 finnes ikke på Windows", timeout: 20_000 }, async () => {
  const rot = path.join(midl, "sigusr1");
  fs.mkdirSync(path.join(rot, "dist"), { recursive: true });
  fs.writeFileSync(path.join(rot, "dist", "cli.js"), 'process.stdout.write("klar\\n"); setInterval(() => {}, 1000);\n');
  // --inspect-port=0: åpnes inspektøren likevel, får den en ledig port, ikke 9229.
  const p = spawn(process.execPath, ["--inspect-port=0", ...regler.serverargumenter(rot, [])], { stdio: ["ignore", "pipe", "pipe"] });
  let feil = "";
  p.stderr.on("data", (d: Buffer) => (feil += d.toString()));
  try {
    await new Promise<void>((ok, nei) => {
      p.stdout.on("data", (d: Buffer) => d.toString().includes("klar") && ok());
      p.on("exit", (k) => nei(new Error(`prosessen stoppet (${k}): ${feil}`)));
    });
    p.kill("SIGUSR1");
    await new Promise((ok) => setTimeout(ok, 800));
    assert.equal(p.exitCode, null, "prosessen lever videre");
    assert.doesNotMatch(feil, /Debugger listening/, "inspektøren startet ikke");
  } finally {
    p.kill("SIGKILL");
  }
});

/* ---------- Flytting til Programmer uten nedgradering ---------- */

test("versjonen i Programmer: stien til appen, versjonen i Info.plist og sammenligningen", () => {
  assert.equal(regler.appIProgrammer("/Volumes/Leiv 0.2.0-arm64/Leiv.app/Contents/MacOS/Leiv"), "/Applications/Leiv.app");
  assert.equal(regler.appIProgrammer("/private/var/folders/x/T/AppTranslocation/1A2B/d/Leiv.app/Contents/MacOS/Leiv"), "/Applications/Leiv.app");
  assert.equal(regler.appIProgrammer("/home/kari/leiv/node_modules/electron/dist/electron"), undefined);

  const plist = `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0">\n<dict>\n\t<key>CFBundleName</key>\n\t<string>Leiv</string>\n\t<key>CFBundleShortVersionString</key>\n\t<string>0.3.1</string>\n\t<key>CFBundleVersion</key>\n\t<string>0.3.1</string>\n</dict>\n</plist>\n`;
  assert.equal(regler.versjonFraPlist(plist), "0.3.1");
  assert.equal(regler.versjonFraPlist("bplist00\u0000…"), undefined);

  const s = regler.sammenlignVersjoner;
  assert.equal(s("0.1.0", "0.2.0"), -1);
  assert.equal(s("0.10.0", "0.9.9"), 1, "tall, ikke tekst");
  assert.equal(s("1.0.0", "1.0.0"), 0);
  assert.equal(s("0.2.0-test1", "0.2.0"), -1, "en forhåndsversjon er eldre");
  assert.equal(s("0.2.0", "0.2.0-test1"), 1);
  assert.equal(s("0.2.0-test1", "0.2.0-test2"), -1);
  assert.equal(s("0.2.0-rc.2", "0.2.0-rc.10"), -1, "tall i tillegget sammenlignes som tall");
  assert.equal(s("ukjent", "0.2.0"), undefined);

  assert.equal(regler.erNedgradering("0.1.0", "0.2.0"), true);
  assert.equal(regler.erNedgradering("0.2.0", "0.1.0"), false, "en oppdatering");
  assert.equal(regler.erNedgradering("0.2.0", "0.2.0"), false, "samme versjon på nytt");
  assert.equal(regler.erNedgradering("0.2.0", undefined), false, "ingen versjon å sammenligne med: som før");
  assert.equal(regler.erNedgradering("0.2.0", "rar"), false);

  const t = regler.nyereIProgrammer("0.3.0", "0.2.0");
  assert.equal(t.message, "Det ligger en nyere Leiv i Programmer");
  assert.match(t.detail, /Leiv 0\.3\.0 ligger allerede i Programmer, og denne kopien er 0\.2\.0\./);
});

test("hovedprosessen: flyttingen erstatter ikke en nyere Leiv, og husker svaret", () => {
  const main = les("app/main.ts");
  const flytt = main.slice(main.indexOf("async function tilbyFlytting("), main.indexOf("/** Om appen ble startet av påloggingsoppføringen."));
  assert.doesNotMatch(flytt, /conflictHandler: \(\) => true/, "ikke alltid ja");
  assert.match(flytt, /if \(konflikt === "existsAndRunning"\) return true;/, "kjører den, får den fokus (Electron erstatter den ikke)");
  assert.match(flytt, /if \(!erNedgradering\(app\.getVersion\(\), der\)\) return true;\s*nyere = der;\s*return false;/);
  assert.ok(flytt.indexOf('husk("nyere-finnes")') > flytt.indexOf("if (nyere)"));
  assert.match(flytt, /nyereIProgrammer\(nyere, app\.getVersion\(\)\)/);
  assert.match(main, /versjonFraPlist\(fs\.readFileSync\(path\.join\(mappe, "Contents", "Info\.plist"\), "utf8"\)\)/);
});

/* ---------- SHA-256 for hver fil i utgivelsen ---------- */

const flyt = yaml.load(les(".github/workflows/skrivebordsapp.yml")) as Obj;
const steg = flyt.jobs.utgivelse.steps as Obj[];
const indeks = (navn: string) => steg.findIndex((s) => s.name === navn);

test("Mac-utgivelsen krever begge diskbildene og avviser uventede Windows-filer", { skip: process.platform === "win32" }, () => {
  const mappe = fs.mkdtempSync(path.join(midl, "kun-mac-"));
  const ut = path.join(mappe, "ut");
  fs.mkdirSync(ut);
  const navn = () => spawnSync("bash", ["-c", String(steg[indeks("Faste navn")]!.run)], {
    cwd: mappe, encoding: "utf8", env: { ...process.env, KUN_MAC: "true" },
  });
  fs.writeFileSync(path.join(ut, "Leiv-1.0-mac-arm64.dmg"), "Apple-brikke");
  assert.notEqual(navn().status, 0);
  fs.writeFileSync(path.join(ut, "Leiv-1.0-mac-x64.dmg"), "Intel");
  assert.equal(navn().status, 0);
  assert.equal(fs.readFileSync(path.join(ut, "Leiv-mac-x64.dmg"), "utf8"), "Intel");
  fs.writeFileSync(path.join(ut, "Leiv-1.0-windows-x64.exe"), "Test");
  assert.notEqual(navn().status, 0);
  assert.equal(steg[indeks("Pakk Windows-filen for testere")]!.if, "inputs.plattform != 'Mac'");
});

test("Windows-pakken inneholder installasjonsfilen fra bygget", { skip: process.platform === "win32" }, () => {
  const pakk = indeks("Pakk Windows-filen for testere");
  assert.ok(indeks("Faste navn") < pakk && pakk < indeks("Kontrollsummer") && indeks("Kontrollsummer") < indeks("Attester filene"));
  const mappe = fs.mkdtempSync(path.join(midl, "windows-"));
  const ut = path.join(mappe, "ut");
  fs.mkdirSync(ut);
  const exe = "Leiv-windows-x64.exe";
  const zip = "Leiv-windows-x64.zip";
  const fil = Buffer.from("En fil til pakketesten.\n");
  fs.writeFileSync(path.join(ut, exe), fil);
  const sum = crypto.createHash("sha256").update(fil).digest("hex");
  const utfil = path.join(mappe, "utdata");
  const pakkMed = (status: string, privat: boolean, tagg: string, kontrollsum = sum) => {
    fs.writeFileSync(path.join(ut, "windows-kontroll.txt"), `${status} ${kontrollsum}\r\n`);
    return spawnSync("bash", ["-c", String(steg[pakk]!.run)], { cwd: mappe, encoding: "utf8",
      env: { ...process.env, PRIVAT: String(privat), TAGG: tagg, GITHUB_OUTPUT: utfil } });
  };
  assert.notEqual(pakkMed("usignert", false, "v1.0-beta.1").status, 0);
  assert.notEqual(pakkMed("usignert", true, "v1.0.0").status, 0);
  assert.notEqual(pakkMed("signert", false, "v1.0.0", "0".repeat(64)).status, 0);
  assert.notEqual(pakkMed("ukjent", true, "v1.0-beta.1").status, 0);
  assert.equal(fs.existsSync(path.join(ut, zip)), false);
  const privat = pakkMed("usignert", true, "v1.0-beta.1");
  assert.equal(privat.status, 0, privat.stderr);
  fs.unlinkSync(path.join(ut, zip));
  const pakket = pakkMed("signert", false, "v1.0.0");
  assert.equal(pakket.status, 0, pakket.stdout + pakket.stderr);
  assert.equal(fs.readFileSync(utfil, "utf8"), "status=usignert\nstatus=signert\n");
  const liste = spawnSync("unzip", ["-Z1", zip], { cwd: ut, encoding: "utf8" });
  assert.equal(liste.status, 0, liste.stderr);
  assert.equal(liste.stdout.trim(), exe);
  const aapnet = spawnSync("unzip", ["-p", zip, exe], { cwd: ut });
  assert.equal(aapnet.status, 0);
  assert.deepEqual(aapnet.stdout, fil);
});

test("utgivelsen: SHA256SUMS.txt for alle filene, lastet opp og i notatene, med forklaring", () => {
  const sum = steg[indeks("Kontrollsummer")];
  assert.ok(sum, "steget mangler");
  assert.ok(indeks("Faste navn") < indeks("Kontrollsummer") && indeks("Kontrollsummer") < indeks("Lag utgivelsen"), "etter de faste navnene, før utgivelsen");
  assert.match(sum.run, /sha256sum \*\.dmg \*\.zip \*\.exe > SHA256SUMS\.txt/);
  const lag = String(steg[indeks("Lag utgivelsen")]!.run);
  assert.match(lag, /filer=\(ut\/\*\.dmg ut\/\*\.zip ut\/\*\.exe ut\/SHA256SUMS\.txt\)/);
  assert.match(lag, /gh release upload "\$TAGG" "\$\{filer\[@\]\}"/);
  assert.match(lag, /gh release create "\$TAGG" "\$\{filer\[@\]\}"/);
  assert.match(lag, /cat ut\/SHA256SUMS\.txt >> notater\.md/);
  assert.match(lag, /shasum -a 256 -c SHA256SUMS\.txt --ignore-missing/);
  assert.match(lag, /Get-FileHash Leiv-windows-x64\.exe/);
  assert.match(lag, /viser ikke hvem som har laget filen/, "ærlig om hva summen beviser");
});

// Utgivelsesjobben kjører på ubuntu-latest. sha256sum i Git Bash på Windows skriver «*» foran filnavnet (binærmodus), så
// testen hoppes over på Windows (og der sha256sum mangler).
const UTEN_SHA256SUM = process.platform === "win32" ? "utgivelsesjobben kjører på Linux" : spawnSync("bash", ["-c", "command -v sha256sum"]).status !== 0 && "sha256sum mangler";
test("kontrollsummene: skriptet i steget gir én riktig linje per fil, også for de faste navnene", { skip: UTEN_SHA256SUM }, () => {
  const ut = path.join(midl, "ut");
  fs.mkdirSync(ut);
  const filer: Record<string, string> = {
    "Leiv-0.2.0-mac-arm64.dmg": "dmg arm",
    "Leiv-mac-arm64.dmg": "dmg arm",
    "Leiv-0.2.0-mac-x64.zip": "zip intel",
    "Leiv-windows-x64.exe": "exe",
  };
  for (const [navn, innhold] of Object.entries(filer)) fs.writeFileSync(path.join(ut, navn), innhold);
  const r = spawnSync("bash", ["-c", String(steg[indeks("Kontrollsummer")]!.run)], { cwd: midl, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const linjer = fs.readFileSync(path.join(ut, "SHA256SUMS.txt"), "utf8").trim().split("\n");
  assert.equal(linjer.length, Object.keys(filer).length);
  for (const [navn, innhold] of Object.entries(filer)) {
    assert.ok(linjer.includes(`${crypto.createHash("sha256").update(innhold).digest("hex")}  ${navn}`), navn);
  }
  // Kontrollen brukerne kjører, godtar filene.
  const kontroll = spawnSync("sha256sum", ["-c", "SHA256SUMS.txt"], { cwd: ut, encoding: "utf8" });
  assert.equal(kontroll.status, 0, kontroll.stdout + kontroll.stderr);
});

test("fjernstyring: den pakkede appen avviser --remote-debugging-port og -pipe, unntatt i røyktestbygg", () => {
  const { tryggeOppstartsvalg, royktestbygg, FJERNSTYRINGSVALG, ROYKTESTMERKE } = regler;
  assert.deepEqual([...FJERNSTYRINGSVALG], ["remote-debugging-port", "remote-debugging-pipe", "remote-debugging-io-pipes"]);
  for (const navn of FJERNSTYRINGSVALG) {
    assert.equal(tryggeOppstartsvalg((v) => v === navn), false, navn);
    assert.equal(tryggeOppstartsvalg((v) => v === navn, true), true, `${navn} i røyktestbygg`);
  }
  // Resten avvises også i røyktestbygget.
  for (const navn of ["inspect", "inspect-brk", "js-flags", "password-store", "use-mock-keychain", "renderer-cmd-prefix"]) {
    assert.equal(tryggeOppstartsvalg((v) => v === navn, true), false, navn);
  }
  assert.equal(tryggeOppstartsvalg(() => false), true);

  // Bare true i package.json gjør appen til et røyktestbygg.
  const fil = path.join(midl, "package.json");
  assert.equal(royktestbygg(path.join(midl, "finnes-ikke.json")), false);
  for (const [innhold, forventet] of [
    [JSON.stringify({ name: "leiv" }), false],
    [JSON.stringify({ [ROYKTESTMERKE]: "true" }), false],
    [JSON.stringify({ [ROYKTESTMERKE]: 1 }), false],
    ["null", false],
    ["{ ugyldig", false],
    [JSON.stringify({ [ROYKTESTMERKE]: true }), true],
  ] as const) {
    fs.writeFileSync(fil, innhold);
    assert.equal(royktestbygg(fil), forventet, innhold);
  }

  // Kontrollen står før låsen og før «ready», og leser merket fra package.json i app.asar.
  const main = les("app/main.ts");
  const kontroll = main.indexOf('if (app.isPackaged && !tryggeOppstartsvalg(navn => app.commandLine.hasSwitch(navn), royktestbygg(path.join(ROT, "package.json")))) {');
  assert.ok(kontroll > 0 && kontroll < main.indexOf("} else if (app.requestSingleInstanceLock()) start();"));
  assert.match(main.slice(kontroll), /^[^\n]+\n  app\.exit\(1\);/);
  assert.match(main, /const ROT = app\.getAppPath\(\);/);
  // Merket settes bare av app/pakk.mjs, aldri i electron-builder.yml eller package.json.
  assert.doesNotMatch(les("electron-builder.yml"), new RegExp(ROYKTESTMERKE));
  assert.doesNotMatch(les("package.json"), new RegExp(ROYKTESTMERKE));
  assert.match(les("app/pakk.mjs"), new RegExp(`-c\\.extraMetadata\\.${ROYKTESTMERKE}=true`));
  // Fusen for asar-integritet beskytter package.json i app.asar.
  assert.match(les("electron-builder.yml"), /enableEmbeddedAsarIntegrityValidation: true/);
  assert.match(les("electron-builder.yml"), /onlyLoadAppFromAsar: true/);
});

test("røyktesten uten fjernstyring: avvisning, oppstart i loggen og pen avslutning", async () => {
  const royk = await import("../app/royk-uten-fjernstyring.mjs");
  assert.deepEqual(royk.FJERNSTYRING, [["--remote-debugging-port=0"], ["--remote-debugging-pipe"]]);
  const [klar, vindu] = royk.klarMonstre("0.3.0-beta.7");
  assert.ok(klar!.test("Klar på http://127.0.0.1:4890 (Leiv 0.3.0-beta.7).\n"));
  assert.ok(klar!.test("Klar på http://127.0.0.1:4891 (Leiv 0.3.0-beta.7, visningstjeneren på 4900).\n"));
  assert.ok(!klar!.test("Klar på http://127.0.0.1:4890 (Leiv 0.3.0-beta.71).\n"));
  assert.ok(!royk.klarMonstre("0.3.0-beta.7")[0]!.test("Klar på http://127.0.0.1:4890 (Leiv 0.3.0-beta.6).\n"));
  assert.ok(royk.klarMonstre()[0]!.test("Klar på http://127.0.0.1:4890 (Leiv 1.0.0).\n"));
  assert.ok(vindu!.test("Hovedvinduet vises.\n"));
  assert.match(les("app/main.ts"), /vindu\.once\("ready-to-show", \(\) => \{\n    vindu\?\.show\(\);\n    lukkOppstart\(\);\n[^\n]*\n    logg\.skriv\("Hovedvinduet vises\.\\n"\);/);

  // En falsk app som avslutter med kode 1 når den får et av valgene, og ellers skriver loggen og venter på SIGTERM.
  const logg = path.join(midl, "skrivebord.log");
  const falsk = path.join(midl, "falsk-app.mjs");
  fs.writeFileSync(falsk, `
    import fs from "node:fs";
    if (process.argv.some((a) => a.startsWith("--remote-debugging-"))) process.exit(1);
    fs.appendFileSync(${JSON.stringify(logg)}, "Klar på http://127.0.0.1:1 (Leiv 9.9.9).\\nHovedvinduet vises.\\n");
    process.on("SIGTERM", () => process.exit(0));
    setInterval(() => {}, 1000);
  `);
  const program = path.join(midl, "falsk-app");
  fs.writeFileSync(program, `#!/bin/sh\nexec "${process.execPath}" "${falsk}" "$@"\n`, { mode: 0o755 });
  if (process.platform === "win32") return;
  for (const valg of royk.FJERNSTYRING) {
    const svar = await royk.provAvvisning(program, valg, process.env, { frist: 10_000 });
    assert.deepEqual([svar.kode, svar.devtools, svar.tidsavbrudd], [1, false, false], valg[0]);
  }
  const fra = royk.loggstorrelse(logg);
  const barn = spawn(program, [], { stdio: "ignore" });
  const avsluttet = new Promise((svar) => barn.once("exit", (kode, signal) => svar({ kode, signal })));
  const tekst = await royk.ventPaLogg(logg, fra, royk.klarMonstre("9.9.9"), barn, 10_000);
  assert.ok(tekst?.includes("Hovedvinduet vises."));
  assert.deepEqual(await royk.avsluttUtenProtokoll(barn, avsluttet, 10_000), { kode: 0, signal: null });
  // Loggen etter posisjonen: en ny start leser bare sine egne linjer.
  assert.equal(royk.lesLogg(logg, royk.loggstorrelse(logg)), "");
});
