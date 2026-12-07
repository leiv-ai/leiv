/**
 * Nettleseren og filer på maskinen:
 * - Lesende Playwright-verktøy med `filename` lagrer innholdet som en fil. De regnes ikke som lesing, kontrolleres som Leivs
 *   egne filverktøy (sperrede stier, skjulte filer og mapper for programmer), og avslås i planlagte oppgaver med «les».
 * - Leivs egen nettleser har utdatamappen i datamappen som rot, aldri mappen Leiv ble startet i. Filer som skal lastes opp,
 *   kopieres dit først.
 * - Claude Code får ikke bruke verktøy med `filename` uten å spørre Leiv.
 * - Serveren i skrivebordsappen og tjenesten for automatisk oppstart starter ikke i hjemmemappen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-nettleser-filer-"));
const brukerhjem = path.join(rot, "hjem");
const hjem = path.join(brukerhjem, ".leiv");
const arbeid = path.join(brukerhjem, "prosjekt");
fs.mkdirSync(hjem, { recursive: true });
fs.mkdirSync(arbeid, { recursive: true });
process.env.LEIV_HJEM = hjem;
process.env.HOME = brukerhjem;
process.env.USERPROFILE = brukerhjem;
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { opprettKobling, vurderGodkjenning, vurderVerktoykall, nettleserOppsettForLeiv, eksterneMcp, lukkKoblinger } = await import("../src/koblinger/index.ts");
const { nettleserstier, erSkrivebeskyttetNettleserverktoy, erEndringINettleser, filnavnIKall, beskrivNettleserkall, klargjorOpplasting } = await import(
  "../src/koblinger/nettleser.ts"
);
const autostart = await import("../src/autostart.ts");
const regler = await import("../app/regler.ts");
type KoblingVerktoy = import("../src/koblinger/typer.ts").KoblingVerktoy;
after(() => lukkKoblinger());

const k = opprettKobling({ katalogId: "nettleser-egen", verdier: { nettleser: "chrome", godkjenteDomener: "example.org" }, godkjenning: "endringer" });
const utdata = nettleserstier(hjem).utdata;

/** Et verktøy fra Leivs egen nettleser, uten å starte Playwright. */
const egetVerktoy = (navn: string): KoblingVerktoy => ({
  definisjon: { navn: `${k.id}__${navn}`, beskrivelse: "", skjema: { type: "object", properties: {}, required: [] } },
  koblingId: k.id,
  originaltNavn: navn,
  skrivebeskyttet: erSkrivebeskyttetNettleserverktoy(navn),
  beskriv: (input) => beskrivNettleserkall(navn, input, k.navn) ?? navn,
});
const interaktiv = { tilgang: "spor-forst" as const, alltidTillatt: [], planlagt: false };
const planlagtLes = { tilgang: "spor-forst" as const, alltidTillatt: [], planlagt: true, tillatelser: "les" as const };
const planlagtSkriv = { tilgang: "spor-forst" as const, alltidTillatt: [], planlagt: true, tillatelser: "skriv" as const };

test("lesende nettleserverktøy med filename regnes ikke som lesing", () => {
  for (const navn of ["browser_network_request", "browser_take_screenshot", "browser_snapshot", "browser_pdf_save", "browser_console_messages", "browser_find", "browser_network_requests"]) {
    assert.equal(erSkrivebeskyttetNettleserverktoy(navn, {}), true, navn);
    assert.equal(erSkrivebeskyttetNettleserverktoy(navn, { filename: "side.txt" }), false, navn);
    assert.equal(erSkrivebeskyttetNettleserverktoy(`mcp__nettleser__${navn}`, { filename: ".bashrc" }), false, navn);
    assert.equal(erEndringINettleser(navn, { filename: "a.png" }), true, navn);
  }
  // Et felt som ikke er tekst, regnes også som lagring.
  assert.equal(filnavnIKall("browser_snapshot", { filename: ["a"] }), "");
  assert.equal(erSkrivebeskyttetNettleserverktoy("browser_snapshot", { filename: 1 }), false);
  assert.equal(filnavnIKall("mcp__claude-in-chrome__read_page", { filename: "x" }), undefined);
  assert.equal(beskrivNettleserkall("browser_take_screenshot", { filename: "side.png" }, "Nettleser"), "Lagre filen «side.png» fra nettsiden i «Nettleser»");
});

test("Leivs egen nettleser: filename spør, holder seg i nettleserens mappe og avslås i planlagt «les»", () => {
  const v = egetVerktoy("browser_network_request");
  const input = (filename: string) => ({ index: 2, part: "response-body", filename });
  assert.equal(vurderGodkjenning(v, { index: 2, part: "response-body" }, interaktiv).utfall, "fri", "uten filename er det lesing");
  assert.equal(vurderGodkjenning(v, input("svar.txt"), interaktiv).utfall, "spor");
  assert.equal(vurderGodkjenning(v, input("svar.txt"), { ...interaktiv, tilgang: "full" }).utfall, "fri");
  for (const f of ["../../.bashrc", "../profil/Default/Preferences", path.join(brukerhjem, ".zshrc"), path.join(arbeid, "x.txt")]) {
    const r = vurderGodkjenning(v, input(f), { ...interaktiv, tilgang: "full" });
    assert.equal(r.utfall, "nekt", f);
    assert.match(r.grunn!, /bare lagre filer i sin egen mappe/, f);
  }
  const les = vurderGodkjenning(v, input("svar.txt"), planlagtLes);
  assert.equal(les.utfall, "nekt");
  assert.match(les.grunn!, /bare lesetilgang/);
  assert.equal(vurderGodkjenning(v, { index: 2, part: "response-body" }, planlagtLes).utfall, "fri", "lesing er fortsatt fri");
  assert.equal(vurderGodkjenning(v, input("svar.txt"), planlagtSkriv).utfall, "fri", "«skriv» får lagre i nettleserens mappe");
  assert.equal(vurderGodkjenning(v, input("../../.bashrc"), planlagtSkriv).utfall, "nekt");
  assert.equal(vurderGodkjenning(egetVerktoy("browser_snapshot"), { filename: "" }, interaktiv).utfall, "nekt");
});

test("Leivs egen nettleser har utdatamappen som rot, ikke mappen Leiv ble startet i", async () => {
  const forrige = process.cwd();
  process.chdir(brukerhjem);
  try {
    const oppsett = await nettleserOppsettForLeiv(k, false);
    assert.equal(oppsett.rotmappe, utdata);
    assert.notEqual(oppsett.rotmappe, process.cwd());
    assert.equal((await nettleserOppsettForLeiv(k, true)).rotmappe, utdata);
    assert.ok(fs.statSync(utdata).isDirectory());
  } finally {
    process.chdir(forrige);
  }
});

test("Claude Codes nettleser: filename kontrolleres mot arbeidsmappen, og ukjent mappe avslås", async () => {
  const navn = `mcp__${k.id.replace(/[^a-zA-Z0-9_-]/g, "_")}__browser_network_request`;
  const vurder = (filename: string | undefined, ekstra: Record<string, unknown> = {}) =>
    vurderVerktoykall(navn, { index: 1, part: "response-body", ...(filename === undefined ? {} : { filename }) }, { ...interaktiv, tilgang: "full", arbeidsmappe: arbeid, ...ekstra });
  assert.equal((await vurder(undefined))?.utfall, "fri");
  assert.equal((await vurder("notat.txt"))?.utfall, "fri", "full tilgang: en vanlig fil i arbeidsmappen");
  assert.equal((await vurder("notat.txt", { tilgang: "spor-forst" }))?.utfall, "spor");
  for (const f of [".bashrc", ".git/hooks/pre-commit", ".git/config", "githooks/post-checkout", "venv/lib/x.pth", "../utenfor.txt", path.join(hjem, "nokler.json")]) {
    const r = await vurder(f);
    assert.equal(r?.utfall, "nekt", f);
  }
  const ukjent = await vurder("notat.txt", { arbeidsmappe: undefined });
  assert.equal(ukjent?.utfall, "nekt");
  assert.match(ukjent!.grunn!, /vet ikke hvilken mappe/);
  assert.equal((await vurder("notat.txt", { planlagt: true, tillatelser: "les" }))?.utfall, "nekt");
});

test("Claude Code får ikke lesende nettleserverktøy med filename uten å spørre Leiv", async () => {
  const claude = await eksterneMcp({ leverandor: "claude-code", tilgang: "full", avslatteVerktoy: [], koblinger: [k.id], ventMs: 1000 } as never);
  const server = k.id.replace(/[^a-zA-Z0-9_-]/g, "_");
  for (const v of ["browser_snapshot", "browser_take_screenshot", "browser_console_messages", "browser_find", "browser_network_requests", "browser_network_request"]) {
    assert.ok(!claude.tillatt.includes(`mcp__${server}__${v}`), v);
  }
  assert.ok(claude.tillatt.includes(`mcp__${server}__browser_wait_for`));
});

test("opplasting: filer fra arbeidsmappen kopieres til nettleserens mappe, hemmelige og fjerne filer stoppes", () => {
  const fil = path.join(arbeid, "søknad.pdf");
  fs.writeFileSync(fil, "%PDF-1.4");
  const klar = klargjorOpplasting(["søknad.pdf"], { arbeidsmappe: arbeid });
  assert.ok("stier" in klar, JSON.stringify(klar));
  const [kopi] = klar.stier;
  assert.ok(kopi!.startsWith(fs.realpathSync.native(utdata) + path.sep), kopi);
  assert.equal(fs.readFileSync(kopi!, "utf8"), "%PDF-1.4");
  fs.writeFileSync(path.join(arbeid, ".env"), "NOKKEL=x");
  assert.match((klargjorOpplasting([".env"], { arbeidsmappe: arbeid }) as { feil: string }).feil, /passord, nøkler eller innlogginger/);
  assert.match((klargjorOpplasting(["/etc/hostname"], { arbeidsmappe: arbeid }) as { feil: string }).feil, /utenfor arbeidsmappen og hjemmemappen/);
  assert.match((klargjorOpplasting(["finnes-ikke.pdf"], { arbeidsmappe: arbeid }) as { feil: string }).feil, /Fant ikke filen/);
});

test("tjenesten og serveren i skrivebordsappen starter i datamappen, ikke i hjemmemappen", () => {
  const plist = autostart.lagLaunchAgent({ node: "/usr/bin/node", cli: "/opt/leiv/cli.js", hjem: "/Users/kari", miljo: [["PATH", "/usr/bin"]] });
  assert.match(plist, /<key>WorkingDirectory<\/key>\s*<string>\/Users\/kari\/\.leiv<\/string>/);
  const egen = autostart.lagLaunchAgent({ node: "/usr/bin/node", cli: "/opt/leiv/cli.js", hjem: "/Users/kari", miljo: [["LEIV_HJEM", "/Users/kari/Leivdata"]] });
  assert.match(egen, /<key>WorkingDirectory<\/key>\s*<string>\/Users\/kari\/Leivdata<\/string>/);
  const enhet = autostart.lagSystemdEnhet({ node: "/usr/bin/node", cli: "/opt/leiv/cli.js", miljo: [] });
  assert.match(enhet, /^WorkingDirectory=%h\/\.leiv$/m);
  assert.doesNotMatch(enhet, /^WorkingDirectory=%h$/m);
  const medHjem = autostart.lagSystemdEnhet({ node: "/usr/bin/node", cli: "/opt/leiv/cli.js", miljo: [["LEIV_HJEM", "/data/50%/leiv"]] });
  assert.match(medHjem, /^WorkingDirectory=\/data\/50%%\/leiv$/m);

  const mappe = path.join(rot, "ny-datamappe");
  assert.equal(regler.serverArbeidsmappe({ LEIV_HJEM: mappe }), mappe);
  assert.ok(fs.statSync(mappe).isDirectory(), "mappen lages før serveren startes der");
  const kilde = fs.readFileSync(new URL("../app/main.ts", import.meta.url), "utf8");
  assert.match(kilde, /: serverArbeidsmappe\(\),/);
  assert.doesNotMatch(kilde, /os\.homedir\(\)/);
});

test("tjenestefilene for Mac og Linux bruker skråstrek også når de lages på Windows", () => {
  // Etterligner Windows: path.join og path.resolve gir omvendt skråstrek og stasjonsbokstav, slik de gjør der. På Linux og
  // Mac er path og path.posix samme objekt, så path.posix får en egen kopi med de vanlige funksjonene.
  const p = path as unknown as Record<string, unknown>;
  const for_ = { join: p.join, resolve: p.resolve, isAbsolute: p.isAbsolute, posix: p.posix };
  Object.assign(p, { posix: { ...path.posix }, join: path.win32.join, resolve: path.win32.resolve, isAbsolute: path.win32.isAbsolute });
  try {
    const plist = autostart.lagLaunchAgent({ node: "/usr/bin/node", cli: "/opt/leiv/cli.js", hjem: "/Users/kari", miljo: [["LEIV_HJEM", "/Users/kari/Leivdata"]] });
    assert.match(plist, /<key>WorkingDirectory<\/key>\s*<string>\/Users\/kari\/Leivdata<\/string>/);
    assert.match(plist, /<string>\/Users\/kari\/Library\/Logs\/Leiv\/tjeneste\.log<\/string>/);
    assert.doesNotMatch(plist, /\\/);
    assert.equal(autostart.tjenestensDatamappe({ hjem: "/Users/kari", miljo: [] }), "/Users/kari/.leiv");
    const enhet = autostart.lagSystemdEnhet({ node: "/usr/bin/node", cli: "/opt/leiv/cli.js", miljo: [["LEIV_HJEM", "/data/leiv"]] });
    assert.match(enhet, /^WorkingDirectory=\/data\/leiv$/m);
  } finally {
    Object.assign(p, for_);
  }
  // En Windows-sti fra denne maskinen leses ikke som relativ når filen lages for et annet system.
  const cli = "C:\\Users\\KARI~1\\AppData\\Local\\Temp\\leiv\\dist\\cli.js";
  assert.equal(autostart.absoluttSti(cli, path.posix, path.win32), cli);
  assert.equal(autostart.absoluttSti("/opt/leiv/cli.js", path.win32, path.posix), "/opt/leiv/cli.js");
  assert.equal(autostart.absoluttSti("cli.js", path.posix, path.posix), path.posix.resolve("cli.js"));
});
