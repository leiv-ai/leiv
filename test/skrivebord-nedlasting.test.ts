/**
 * «Last ned» i skrivebordsappen: programmer, skript og andre filtyper som kan kjøre kode, lagres bare når brukeren har
 * sagt ja, og alle filene appen lagrer, får merket «lastet ned fra nettet» (com.apple.quarantine på macOS,
 * Zone.Identifier på Windows). Reglene i app/regler.ts testes direkte, koblingen i app/main.ts og røyktesten som kode.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const regler = await import("../app/regler.ts");
const REPO = path.resolve(import.meta.dirname, "..");
const mappe = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-nedlasting-")));
after(() => fs.rmSync(mappe, { recursive: true, force: true }));

test("dokumenter, bilder, lyd og rene datafiler lagres uten spørsmål", () => {
  for (const navn of ["rapport.pdf", "Notat.DOCX", "tall.xlsx", "lysbilder.pptx", "data.csv", "figur.png", "opptak.m4a", "film.mp4", "notat.md", "kilder.bib", "resultat.json", "data.xml", "oppsett.yaml", "oppsett.yml"]) {
    assert.equal(regler.nedlastingKreverSporsmal(navn), false, navn);
  }
});

test("programmer, skript, makroer, gamle Office-formater, arkiver og filer uten endelse krever et ja", () => {
  for (const navn of [
    "start.command", "installer.sh", "lag_figurer.py", "verktoy.exe", "oppsett.msi", "kjor.bat", "skript.ps1", "app.jar",
    "pakke.pkg", "bilde.dmg", "makro.docm", "tabell.xlsm", "gammel.doc", "gammel.xls", "gammel.ppt", "brev.rtf",
    "arkiv.zip", "snarvei.url", "snarvei.webloc", "snarvei.fileloc", "terminal.terminal", "skript.scpt", "Makefile",
    // Navnet vurderes slik det lagres: punktum og mellomrom på slutten fjernes.
    "start.command.", "start.command  ",
  ]) {
    assert.equal(regler.nedlastingKreverSporsmal(navn), true, navn);
  }
});

test("spørsmålet: norsk, med filnavnet, og «Avbryt» er første knapp", () => {
  const s = regler.nedlastingssporsmal("../start.command");
  assert.equal(s.message, "Vil du lagre «start.command»?");
  assert.deepEqual(s.buttons, ["Avbryt", "Lagre i Nedlastinger"]);
  assert.match(s.detail, /kan kjøre kode/);
});

test("nettsider og SVG lagres bare etter et ja, med et eget spørsmål om nettet", () => {
  for (const navn of ["side.html", "SIDE.HTM", "rapport.xhtml", "arkiv.mht", "figur.svg", "figur.svgz"]) {
    assert.equal(regler.nedlastingKreverSporsmal(navn), true, navn);
    assert.match(regler.nedlastingssporsmal(navn).detail, /åpnes i nettleseren[\s\S]*hente innhold fra nettet og sende ut/, navn);
  }
  assert.doesNotMatch(regler.nedlastingssporsmal("start.command").detail, /nettleseren/);
});

test("lange filnavn kortes i stammen: endelsen blir stående, så et bilde aldri lagres som et skript", () => {
  // «Lagre bilde» (leiv:bilde-av-ramme i app/main.ts) lager navnet slik, med et navn fra siden.
  const navn = `${"a".repeat(192)}.command`;
  const bilde = regler.tryggFilnavn(`${navn}.png`);
  assert.equal(path.extname(bilde), ".png", bilde.slice(-12));
  assert.ok(bilde.length <= 200);
  assert.equal(regler.nedlastingKreverSporsmal(bilde), false);
  assert.equal(path.extname(regler.ledigFilnavn(mappe, `${navn}.png`, () => true)), ".png", "også med «(2)»");
  // «Last ned»: endelsen som vurderes, er den som lagres.
  for (const [lang, endelse, sporsmal] of [
    [`${"b".repeat(300)}.pdf`, ".pdf", false],
    [`${"c".repeat(300)}.command`, ".command", true],
    [`${"d".repeat(196)}.sh.pdf`, ".pdf", false],
  ] as const) {
    const rent = regler.tryggFilnavn(lang);
    assert.ok(rent.length <= 200, endelse);
    assert.equal(path.extname(rent), endelse);
    assert.equal(regler.nedlastingKreverSporsmal(lang), sporsmal, endelse);
  }
  // En «endelse» på hundrevis av tegn er ikke en ekte endelse: navnet kortes som før, uten punktum til slutt.
  const rart = regler.tryggFilnavn(`x.${"y".repeat(195)}. .${"z".repeat(300)}`);
  assert.ok(rart.length <= 200 && !/[\s.]$/.test(rart), rart.slice(-8));
  assert.equal(regler.nedlastingKreverSporsmal(rart), true);
});

test("macOS: com.apple.quarantine settes med xattr når merket mangler, og står urørt når det finnes", async () => {
  const kall: string[][] = [];
  const naa = new Date(Date.UTC(2026, 11, 1, 12, 0, 0));
  const lag = (finnes: boolean, skriv = 0) => async (program: string, argumenter: string[]) => {
    kall.push([program, ...argumenter]);
    return argumenter[0] === "-p" ? (finnes ? 0 : 1) : skriv;
  };
  assert.equal(await regler.settKarantenemerke("/Users/kari/Downloads/start.command", { plattform: "darwin", naa, kjor: lag(false) }), "satt");
  const tid = Math.floor(naa.getTime() / 1000).toString(16);
  assert.deepEqual(kall, [
    ["/usr/bin/xattr", "-p", "com.apple.quarantine", "/Users/kari/Downloads/start.command"],
    ["/usr/bin/xattr", "-w", "com.apple.quarantine", `0081;${tid};Leiv;`, "/Users/kari/Downloads/start.command"],
  ]);
  kall.length = 0;
  assert.equal(await regler.settKarantenemerke("/Users/kari/Downloads/a.pdf", { plattform: "darwin", naa, kjor: lag(true) }), "fantes");
  assert.equal(kall.length, 1, "ingen skriving når merket finnes");
  assert.equal(await regler.settKarantenemerke("/Users/kari/Downloads/a.pdf", { plattform: "darwin", naa, kjor: lag(false, 1) }), "feil");
});

test("tryggFilnavn bytter tegn som snur skriveretningen med «_», så spørsmålet viser den ekte endelsen", () => {
  assert.equal(regler.tryggFilnavn("faktura-2026\u202efdp.exe"), "faktura-2026_fdp.exe");
  assert.equal(regler.nedlastingssporsmal("faktura-2026\u202efdp.exe").message, "Vil du lagre «faktura-2026_fdp.exe»?");
  assert.equal(regler.nedlastingKreverSporsmal("faktura-2026\u202efdp.exe"), true);
  for (const tegn of ["\u200b", "\u200e", "\u200f", "\u202a", "\u202b", "\u202c", "\u202d", "\u2066", "\u2067", "\u2068", "\u2069", "\u2028", "\u2029", "\u00ad", "\u3164", "\ufeff", "\u0085"]) {
    assert.equal(regler.tryggFilnavn(`a${tegn}b.pdf`), "a_b.pdf", `U+${tegn.codePointAt(0)!.toString(16)}`);
  }
});

test("tryggFilnavn lar emojier, norske bokstaver og vanlige mellomrom stå", () => {
  for (const navn of ["👩\u200d💻 notater.md", "❤\ufe0f.png", "Møtereferat æøå.docx", "data 2026.csv"]) assert.equal(regler.tryggFilnavn(navn), navn);
  assert.equal(regler.tryggFilnavn("x\u200d.exe"), "x_.exe", "U+200D som ikke står mellom to emojier");
});

test("Windows: «Åpne» merker CSV, regneark og Office-dokumenter som lastet ned fra nettet før de åpnes", async () => {
  for (const navn of ["resultat.csv", "tabell.TSV", "tall.xlsx", "notat.docx", "lysbilder.pptx", "tekst.odt", "ark.ods", "vis.odp"]) {
    const fil = path.join(mappe, `apne-${navn}`);
    fs.writeFileSync(fil, "a,b\n1,2\n");
    assert.equal(await regler.merkForApning(fil, { plattform: "win32" }), null, navn);
    assert.equal(fs.readFileSync(`${fil}:Zone.Identifier`, "utf8"), "[ZoneTransfer]\r\nZoneId=3\r\n", navn);
  }
  // Andre filtyper og andre plattformer: ingen merking.
  let kall = 0;
  const merk = async () => (kall++, "satt" as const);
  assert.equal(await regler.merkForApning(path.join(mappe, "rapport.pdf"), { plattform: "win32", merk }), null);
  assert.equal(await regler.merkForApning(path.join(mappe, "figur.png"), { plattform: "win32", merk }), null);
  assert.equal(await regler.merkForApning(path.join(mappe, "resultat.csv"), { plattform: "darwin", merk }), null);
  assert.equal(await regler.merkForApning(path.join(mappe, "resultat.csv"), { plattform: "linux", merk }), null);
  assert.equal(kall, 0);
});

test("Windows: kan ikke merket settes, åpner ikke Leiv regnearket", async () => {
  assert.equal(await regler.merkForApning(path.join(mappe, "a.csv"), { plattform: "win32", merk: async () => "feil" }), regler.APNES_IKKE_UTEN_MERKE);
  assert.equal(await regler.merkForApning(path.join(mappe, "a.xlsx"), { plattform: "win32", merk: async () => "fantes" }), null);
  assert.equal(await regler.merkForApning(path.join(mappe, "finnes", "ikke", "a.csv"), { plattform: "win32" }), regler.APNES_IKKE_UTEN_MERKE);
});

test("hovedprosessen: «Åpne» setter merket etter kontrollen og før standardprogrammet starter", () => {
  const main = fs.readFileSync(path.join(REPO, "app", "main.ts"), "utf8");
  const apne = main.slice(main.indexOf("async function apneFil("), main.indexOf("/* ---------- Varsler"));
  const merk = apne.indexOf("await merkForApning(m.sti)");
  assert.ok(merk > apne.indexOf("sjekkApneFil(m, datamappe())"), "etter kontrollen av stien");
  assert.ok(merk < apne.indexOf("shell.openPath("), "før filen åpnes");
  assert.match(apne, /if \(feil\) return svar\(false, feil\);/);
  // Merkingen endrer tidsstemplene på Windows. Filmerket sammenlignes fullt før merkingen og uten tidsstemplene etter den.
  assert.ok(apne.indexOf("filmerke(m.sti) !== merke") < merk, "hele merket sammenlignes før merkingen");
  const etter = apne.indexOf("sammeFilUtenTider(filmerke(m.sti), merke)");
  assert.ok(etter > merk && etter < apne.indexOf("shell.openPath("), "samme fil etter merkingen og før filen åpnes");
  assert.match(apne, /if \(merkefeil\) return svar\(false, merkefeil\);/);
});

test("Windows: Zone.Identifier med sone 3 skrives når merket mangler eller er svakere", async () => {
  const fil = path.join(mappe, "rapport.pdf");
  fs.writeFileSync(fil, "%PDF-1.4");
  const strom = `${fil}:Zone.Identifier`;
  assert.equal(await regler.settKarantenemerke(fil, { plattform: "win32" }), "satt");
  assert.equal(fs.readFileSync(strom, "utf8"), "[ZoneTransfer]\r\nZoneId=3\r\n");
  assert.equal(await regler.settKarantenemerke(fil, { plattform: "win32" }), "fantes");
  // Sone 1 (lokalt intranett) eller 0 er svakere enn Internett: Leiv skriver sone 3.
  fs.writeFileSync(strom, "[ZoneTransfer]\r\nZoneId=1\r\nHostUrl=http://127.0.0.1/\r\n");
  assert.equal(await regler.settKarantenemerke(fil, { plattform: "win32" }), "satt");
  assert.match(fs.readFileSync(strom, "utf8"), /^ZoneId=3\r$/m);
  fs.writeFileSync(strom, "[ZoneTransfer]\r\nZoneId=4\r\n");
  assert.equal(await regler.settKarantenemerke(fil, { plattform: "win32" }), "fantes");
});

test("Linux har ikke noe merke, og feil gir «feil» uten å kaste", async () => {
  assert.equal(await regler.settKarantenemerke(path.join(mappe, "x.pdf"), { plattform: "linux" }), "ikke-stottet");
  assert.equal(await regler.settKarantenemerke(path.join(mappe, "finnes", "ikke", "x.pdf"), { plattform: "win32" }), "feil");
});

test("macOS på ekte: merket settes med xattr og kan leses tilbake", { skip: process.platform !== "darwin" && "bare på macOS" }, async () => {
  const fil = path.join(mappe, "ekte.command");
  fs.writeFileSync(fil, "#!/bin/sh\necho hei\n");
  assert.equal(await regler.settKarantenemerke(fil), "satt");
  const verdi = spawnSync("/usr/bin/xattr", ["-p", "com.apple.quarantine", fil], { encoding: "utf8" }).stdout.trim();
  assert.match(verdi, /^0081;[0-9a-f]+;Leiv;$/);
  assert.equal(await regler.settKarantenemerke(fil), "fantes");
});

test("hovedprosessen: spørsmålet før lagring, ny nedlasting bare etter ja, og merket før «leiv:nedlastet»", () => {
  const main = fs.readFileSync(path.join(REPO, "app", "main.ts"), "utf8");
  const ned = main.slice(main.indexOf("function settNedlasting("), main.indexOf('ipcMain.handle("leiv:velg-mappe"'));
  const sporsmal = ned.indexOf("nedlastingKreverSporsmal(item.getFilename())");
  assert.ok(sporsmal > 0 && sporsmal > ned.indexOf("nedlastingTillatt(item.getURL(), adresse)"), "etter kontrollen av adressen");
  assert.ok(sporsmal < ned.indexOf("item.setSavePath("), "før filen får en sti");
  assert.match(ned.slice(sporsmal, sporsmal + 200), /e\.preventDefault\(\);\s*void sporOmNedlasting\(item\.getURL\(\), item\.getFilename\(\)\);\s*return;/);
  // Merket settes før siden får vite om filen.
  assert.ok(ned.indexOf("settKarantenemerke(sti)") > 0 && ned.indexOf("settKarantenemerke(sti)") < ned.indexOf('send("leiv:nedlastet"'));

  const spor = main.slice(main.indexOf("async function sporOmNedlasting("), main.indexOf("function settNedlasting("));
  assert.match(spor, /nedlastingssporsmal\(navn\), defaultId: 0, cancelId: 0/);
  assert.ok(spor.indexOf("if (response !== 1 || !nedlastingTillatt(url, adresse)) return;") < spor.indexOf("session.defaultSession.downloadURL(url)"), "bare etter ja");
  assert.match(spor, /godkjenteNedlastinger\.set\(url, Date\.now\(\) \+ 60_000\)/);
  // Godkjenningen brukes én gang.
  assert.match(ned, /godkjenteNedlastinger\.delete\(item\.getURL\(\)\);/);
});

test("røyktesten sjekker merket på macOS og Windows", () => {
  const royk = fs.readFileSync(path.join(REPO, "app", "royktest.mjs"), "utf8");
  assert.match(royk, /sjekk\(harKarantenemerke\(lagret\), "filen har merket «lastet ned fra nettet»"\)/);
  assert.match(royk, /\/usr\/bin\/xattr", \["-p", "com\.apple\.quarantine", fil\]/);
  assert.match(royk, /:Zone\.Identifier/);
});
