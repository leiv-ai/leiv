/**
 * Konverteringen: en falsk soffice (skallskript) viser køen uten
 * samtidighet, hurtigbufferen, at en endret fil gir en ny jobb, feil, «ga ingen PDF», tidsgrensen, oppryddingen og at
 * ingen jobbmapper blir liggende igjen. Ekte LibreOffice prøves også, men hoppes over når det mangler.
 *
 * Ingen prosess her åpner et vindu: soffice kjøres alltid med --headless, og Keynote og Pages brukes aldri.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import zlib from "node:zlib";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-filvisning-konvertering-")));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.LEIV_RASTRERING = "av";
const opprinneligPath = process.env.PATH ?? "";
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const konv = await import("../src/filvisning/konvertering.ts");
const { finnSoffice, glemSoffice, lagProfil, konverterTilPdf, ryddBuffer, buffermappe, buffernokkel, Ko, Kofeil } = konv;
const { lagForhandsvisning, Forhandsfeil, stoppForhandsvisninger, tolkSider, standardSider } = await import("../src/filvisning/forhandsvis.ts");
const { apneTrygt } = await import("../src/filvisning/tilgang.ts");
after(() => stoppForhandsvisninger());

const FIKSTUR = path.join(import.meta.dirname, "fixtures", "filvisning");
const arbeid = path.join(rot, "arbeid");
const verktoy = path.join(rot, "verktoy");
fs.mkdirSync(arbeid, { recursive: true });
fs.mkdirSync(verktoy, { recursive: true });

/**
 * Falsk soffice: kopierer en ekte PDF (5 sider) til --outdir/<stamme>.pdf, eller feiler, henger eller lager ingenting.
 * Logger argumentene og «SAMTIDIG» hvis to kjører samtidig.
 */
function falskSoffice(modus: "ok" | "feil" | "heng" | "tom" | "ikke-pdf"): string {
  const f = path.join(verktoy, `soffice-${modus}`);
  fs.writeFileSync(
    f,
    `#!/bin/sh
LOGG="${verktoy}/kall-${modus}.log"
echo "start $*" >> "$LOGG"
[ -f "${verktoy}/aktiv" ] && echo SAMTIDIG >> "$LOGG"
touch "${verktoy}/aktiv"
for a in "$@"; do case "$prev" in --outdir) OUT="$a";; esac; prev="$a"; INN="$a"; done
STAMME=$(basename "$INN"); STAMME="\${STAMME%.*}"
case "${modus}" in
  feil) rm -f "${verktoy}/aktiv"; echo "Error: source file could not be loaded" >&2; exit 1;;
  heng) sleep 30;;
  tom) rm -f "${verktoy}/aktiv"; exit 0;;
  ikke-pdf) echo "ikke en pdf" > "$OUT/$STAMME.pdf"; rm -f "${verktoy}/aktiv"; exit 0;;
esac
sleep 0.3
cp "${path.join(FIKSTUR, "brownsk_bevegelse.pdf")}" "$OUT/$STAMME.pdf"
rm -f "${verktoy}/aktiv"
`,
    { mode: 0o755 },
  );
  return f;
}
/** Den falske soffice er et skallskript, som Windows ikke kan starte. Testene med den kjører på Mac og Linux. */
const UTEN_SH = process.platform === "win32" && "den falske soffice er et skallskript";
const kall = (modus: string) => {
  try {
    return fs.readFileSync(path.join(verktoy, `kall-${modus}.log`), "utf8");
  } catch {
    return "";
  }
};
const antallKall = (modus: string) => (kall(modus).match(/^start /gm) ?? []).length;

function brukSoffice(sti: string | undefined): void {
  if (sti === undefined) delete process.env.LEIV_SOFFICE;
  else process.env.LEIV_SOFFICE = sti;
  glemSoffice();
}

const jobbmapper = () => {
  try {
    return fs.readdirSync(buffermappe()).filter((n) => n.startsWith("jobb-"));
  } catch {
    return [];
  }
};

test("finner soffice via LEIV_SOFFICE og PATH, og LEIV_SOFFICE=/finnes/ikke slår det av", () => {
  // De faste stedene (/Applications på Mac, Program Files på Windows) er byttet ut med tomme mapper, så svaret ikke
  // avhenger av om LibreOffice er installert på maskinen som kjører testen.
  const tomme = { programmer: path.join(rot, "ingen-programmer"), programfiler: path.join(rot, "ingen-pf"), programfilerX86: path.join(rot, "ingen-pf86") };
  // PATH og filnavnet slik de er på maskinen som kjører testen (Windows: «;» mellom mappene og soffice.exe).
  const plattform = process.platform === "win32" ? "win32" : "linux";
  const navn = plattform === "win32" ? "soffice.exe" : "soffice";
  const f = falskSoffice("ok");
  assert.equal(finnSoffice({ LEIV_SOFFICE: f, PATH: "" }, plattform, tomme), f);
  assert.equal(finnSoffice({ PATH: verktoy }, plattform, tomme), null, `filen heter ikke «${navn}»`);
  const mappe = path.join(rot, "pa-path");
  fs.mkdirSync(mappe);
  fs.copyFileSync(f, path.join(mappe, navn));
  assert.equal(finnSoffice({ PATH: [path.join(rot, "finnes-ikke"), mappe].join(path.delimiter) }, plattform, tomme), path.join(mappe, navn));
  assert.equal(finnSoffice({ LEIV_SOFFICE: "/finnes/ikke", PATH: mappe }, plattform, tomme), null);
  assert.equal(finnSoffice({ PATH: "" }, plattform, tomme), null);
  const mac = path.join(rot, "Applications", "LibreOffice.app", "Contents", "MacOS");
  fs.mkdirSync(mac, { recursive: true });
  fs.copyFileSync(f, path.join(mac, "soffice"));
  assert.equal(finnSoffice({ HOME: rot, PATH: "" }, "darwin", tomme), path.join(mac, "soffice"), "~/Applications på Mac");
  assert.equal(finnSoffice({ HOME: path.join(rot, "tomt-hjem"), PATH: "" }, "darwin", tomme), null);
  assert.equal(finnSoffice({ PATH: "" }, "win32", tomme), null);
  // Programmer-mappen kommer foran ~/Applications.
  const programmer = path.join(rot, "Programmer");
  const iProgrammer = path.join(programmer, "LibreOffice.app", "Contents", "MacOS");
  fs.mkdirSync(iProgrammer, { recursive: true });
  fs.copyFileSync(f, path.join(iProgrammer, "soffice"));
  assert.equal(finnSoffice({ HOME: rot, PATH: "" }, "darwin", { ...tomme, programmer }), path.join(iProgrammer, "soffice"));
});

test("profilen slår av makroer og førstegangsveiviseren", () => {
  const p = lagProfil(path.join(rot, "profil"));
  const xcu = fs.readFileSync(path.join(p, "user", "registrymodifications.xcu"), "utf8");
  assert.match(xcu, /MacroSecurityLevel.*<value>3<\/value>/);
  assert.match(xcu, /DisableMacrosExecution.*<value>true<\/value>/);
  assert.match(xcu, /BlockUntrustedRefererLinks.*<value>true<\/value>/);
  assert.match(xcu, /FirstRun.*<value>false<\/value>/);
  for (const [gruppe, navn] of [["Content/Update", "Link"], ["Formula/Load", "OOXMLRecalcMode"], ["Formula/Load", "ODFRecalcMode"]]) {
    assert.ok(xcu.includes(`oor:path="/org.openoffice.Office.Calc/${gruppe}"><prop oor:name="${navn}" oor:op="fuse"><value>1</value>`));
  }
  // Alle tre sikkerhetsinnstillingene hører til i Security/Scripting. Står de et annet sted, forkaster LibreOffice dem.
  for (const navn of ["MacroSecurityLevel", "DisableMacrosExecution", "BlockUntrustedRefererLinks"]) {
    assert.match(xcu, new RegExp(`oor:path="/org\\.openoffice\\.Office\\.Common/Security/Scripting"><prop oor:name="${navn}"`), navn);
  }
});

test("en profil fra en tidligere versjon (innstillingen på feil sted) skrives på nytt", () => {
  const p = path.join(rot, "gammel-profil");
  fs.mkdirSync(path.join(p, "user"), { recursive: true });
  const gammel =
    `<?xml version="1.0" encoding="UTF-8"?>\n<oor:items xmlns:oor="http://openoffice.org/2001/registry">\n` +
    `<item oor:path="/org.openoffice.Office.Common/Security"><prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop></item>\n</oor:items>\n`;
  fs.writeFileSync(path.join(p, "user", "registrymodifications.xcu"), gammel);
  lagProfil(p);
  const xcu = fs.readFileSync(path.join(p, "user", "registrymodifications.xcu"), "utf8");
  assert.match(xcu, /Security\/Scripting"><prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true<\/value>/);
  // En riktig profil (slik LibreOffice skriver den tilbake) røres ikke.
  const riktig = xcu.replace("</oor:items>", `<item oor:path="/org.openoffice.Office.Common/Misc"><prop oor:name="Annet" oor:op="fuse"><value>1</value></prop></item>\n</oor:items>`);
  fs.writeFileSync(path.join(p, "user", "registrymodifications.xcu"), riktig);
  lagProfil(p);
  assert.equal(fs.readFileSync(path.join(p, "user", "registrymodifications.xcu"), "utf8"), riktig);
});

test("regneark bruker tabellvisningen uten å starte en kontorprosess", async () => {
  for (const endelse of ["xlsx", "ods", "xls", "xlsm"]) {
    await assert.rejects(konverterTilPdf(path.join(rot, `tabell.${endelse}`), "skal-ikke-startes"), /Denne filtypen/);
  }
});

test("RTF: feltkodene fjernes før LibreOffice leser filen, resultatet av feltet står igjen", () => {
  const { rensRtf } = konv;
  const rens = (s: string) => rensRtf(Buffer.from(s, "latin1")).toString("latin1");
  // INCLUDEPICTURE henter ellers et bilde fra en hvilken som helst sti på disken.
  assert.equal(rens(String.raw`{\rtf1 A{\field{\*\fldinst INCLUDEPICTURE "/x/y.png" \\d}{\fldrslt BILDE}}B}`), String.raw`{\rtf1 A{\field{\fldrslt BILDE}}B}`);
  // Uten \*, med store bokstaver, med nøstede grupper og med \'hh-koder i navnet.
  assert.equal(rens(String.raw`{\rtf1{\field{\FLDINST {\'49NCLUDE}{PICTURE "a{b}.png"}}{\fldrslt R}}}`), String.raw`{\rtf1{\field{\fldrslt R}}}`);
  // Skråstrek og krøllparenteser med skråstrek foran er tekst, ikke grupper.
  assert.equal(rens(String.raw`{\rtf1{\field{\*\fldinst INCLUDETEXT "c:\\\{x\}.txt"}{\fldrslt T}}}`), String.raw`{\rtf1{\field{\fldrslt T}}}`);
  // \binN: dataene kan inneholde krøllparenteser.
  assert.equal(rens(`{\\rtf1{\\field{\\*\\fldinst X\\bin3 }{}}{\\fldrslt Y}}}`), `{\\rtf1{\\field{\\fldrslt Y}}}`);
  // En gruppe som aldri lukkes, fjernes ut filen. En feltkode i rotgruppen mister bare kontrollordet.
  assert.equal(rens(String.raw`{\rtf1 A{\field{\*\fldinst INCLUDEPICTURE "/x.png"`), String.raw`{\rtf1 A{\field`);
  assert.equal(rens(String.raw`{\rtf1 \fldinst INCLUDETEXT x}`), String.raw`{\rtf1 INCLUDETEXT x}`);
  // Uten feltkoder: samme buffer tilbake.
  const uten = Buffer.from(String.raw`{\rtf1 Hei {\b verden}\par}`, "latin1");
  assert.equal(rensRtf(uten), uten);
});

test("standardvalget for sider og tolkingen av «1-7»", () => {
  assert.equal(standardSider("a.pptx"), "alle");
  assert.equal(standardSider("a.odp"), "alle");
  assert.equal(standardSider("a.pdf"), "1-7");
  assert.equal(standardSider("a.docx"), "ingen");
  assert.equal(standardSider("a.rtf"), "ingen");
  assert.equal(standardSider("a.xlsx"), null);
  assert.equal(standardSider("a.png"), null);
  assert.deepEqual(tolkSider("1-7"), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(tolkSider("2,5"), [2, 5]);
  assert.deepEqual(tolkSider("1-3, 8"), [1, 2, 3, 8]);
  assert.equal(tolkSider("alle"), "alle");
  assert.equal(tolkSider("ingen"), "ingen");
  assert.equal(tolkSider("0"), null);
  assert.equal(tolkSider("5-2"), null);
  assert.equal(tolkSider("en"), null);
});

const apne = (navn: string) => apneTrygt(arbeid, navn);

test("falsk soffice: kø uten samtidighet, hurtigbuffer, samme jobb for like forespørsler, ny fil gir ny jobb", { skip: UTEN_SH }, async () => {
  brukSoffice(falskSoffice("ok"));
  fs.writeFileSync(path.join(arbeid, "a.pptx"), "pptx A");
  fs.writeFileSync(path.join(arbeid, "b.pptx"), "pptx B");
  const [ra, rb, ra2] = await Promise.all([
    lagForhandsvisning(apne("a.pptx"), "a.pptx", "ingen"),
    lagForhandsvisning(apne("b.pptx"), "b.pptx", "ingen"),
    lagForhandsvisning(apne("a.pptx"), "a.pptx", "ingen"),
  ]);
  assert.equal(ra.kilde, "libreoffice");
  assert.equal(ra.sider, 5, "antallet sider fra PDF-en");
  assert.equal(ra.nokkel, ra2.nokkel);
  assert.notEqual(ra.nokkel, rb.nokkel);
  assert.equal(antallKall("ok"), 2, "samme fil to ganger samtidig: én jobb");
  assert.doesNotMatch(kall("ok"), /SAMTIDIG/);
  // Argumentene: uten vindu, egen profil, PDF i jobbmappen, og en kopi (ikke brukerens fil).
  const forste = kall("ok").split("\n")[0]!;
  assert.ok(forste.includes("--infilter=Impress MS PowerPoint 2007 XML"));
  for (const a of ["--headless", "--norestore", "--nologo", "--nodefault", "--nolockcheck", "--convert-to pdf", "--outdir"]) assert.ok(forste.includes(a), a);
  assert.match(forste, /-env:UserInstallation=file:\/\/.*\/cache\/forhandsvisning\/lo-profil/);
  assert.ok(!forste.includes(arbeid), "soffice får en kopi i jobbmappen, ikke filen i arbeidsmappen");
  // Hurtigbufferen: kilde.pdf og info.json, og nøkkelen er sha256 av innholdet.
  const mappe = path.join(buffermappe(), ra.nokkel);
  assert.equal(fs.readFileSync(path.join(mappe, "kilde.pdf")).subarray(0, 5).toString(), "%PDF-");
  assert.equal(JSON.parse(fs.readFileSync(path.join(mappe, "info.json"), "utf8")).antall, 5);
  const crypto = await import("node:crypto");
  assert.equal(ra.nokkel, buffernokkel("libreoffice", crypto.createHash("sha256").update("pptx A").digest("hex")));
  assert.equal((fs.statSync(mappe).mode & 0o777).toString(8), "700");

  // Samme innhold igjen: fra bufferen, ingen nye kall.
  const igjen = await lagForhandsvisning(apne("a.pptx"), "a.pptx", "ingen");
  assert.equal(igjen.nokkel, ra.nokkel);
  assert.equal(antallKall("ok"), 2);
  // Samme innhold i en annen fil: også fra bufferen.
  fs.writeFileSync(path.join(arbeid, "kopi av a.pptx"), "pptx A");
  assert.equal((await lagForhandsvisning(apne("kopi av a.pptx"), "kopi av a.pptx", "ingen")).nokkel, ra.nokkel);
  assert.equal(antallKall("ok"), 2);
  // Endret fil: ny jobb og ny nøkkel.
  fs.writeFileSync(path.join(arbeid, "a.pptx"), "pptx A, endret");
  const endret = await lagForhandsvisning(apne("a.pptx"), "a.pptx", "ingen");
  assert.notEqual(endret.nokkel, ra.nokkel);
  assert.equal(antallKall("ok"), 3);
  assert.deepEqual(jobbmapper(), [], "ingen jobbmapper igjen");
  // Ingen låsefiler i arbeidsmappen.
  assert.deepEqual(fs.readdirSync(arbeid).filter((n) => n.startsWith(".~lock")), []);
});

test("falsk soffice: feil, ingen PDF og noe som ikke er en PDF", { skip: UTEN_SH }, async () => {
  fs.writeFileSync(path.join(arbeid, "c.docx"), "docx C");
  brukSoffice(falskSoffice("feil"));
  await assert.rejects(lagForhandsvisning(apne("c.docx"), "c.docx", "ingen"), (e: unknown) => {
    assert.ok(e instanceof Forhandsfeil);
    assert.equal(e.kode, "kunne-ikke");
    assert.match(e.message, /source file could not be loaded/);
    return true;
  });
  brukSoffice(falskSoffice("tom"));
  await assert.rejects(lagForhandsvisning(apne("c.docx"), "c.docx", "ingen"), /LibreOffice ga ingen PDF/);
  brukSoffice(falskSoffice("ikke-pdf"));
  await assert.rejects(lagForhandsvisning(apne("c.docx"), "c.docx", "ingen"), /LibreOffice ga ingen PDF/);
  assert.deepEqual(jobbmapper(), []);
});

test("uten LibreOffice: ingen-konverterer for Office, men PDF virker", async () => {
  brukSoffice("/finnes/ikke");
  process.env.PATH = "";
  try {
    fs.writeFileSync(path.join(arbeid, "d.pptx"), "pptx D");
    await assert.rejects(lagForhandsvisning(apne("d.pptx"), "d.pptx", "alle"), (e: unknown) => e instanceof Forhandsfeil && e.kode === "ingen-konverterer" && e.message === "LibreOffice finnes ikke på maskinen.");
  } finally {
    process.env.PATH = opprinneligPath;
  }
  fs.copyFileSync(path.join(FIKSTUR, "brownsk_bevegelse.pdf"), path.join(arbeid, "e.pdf"));
  const r = await lagForhandsvisning(apne("e.pdf"), "e.pdf", [1, 2]);
  assert.equal(r.kilde, "pdf");
  assert.equal(r.sider, 5);
  assert.equal(r.laget.size, 0, "rastreringen er slått av i denne testen");
  fs.writeFileSync(path.join(arbeid, "falsk.pdf"), "ikke en pdf");
  await assert.rejects(lagForhandsvisning(apne("falsk.pdf"), "falsk.pdf", "ingen"), /ikke en gyldig PDF/);
});

test("tidsgrensen dreper en soffice som henger", { skip: UTEN_SH }, async () => {
  const jobb = fs.mkdtempSync(path.join(rot, "jobb-"));
  fs.writeFileSync(path.join(jobb, "inn.pptx"), "x");
  const start = Date.now();
  await assert.rejects(konverterTilPdf(path.join(jobb, "inn.pptx"), falskSoffice("heng"), path.join(rot, "buffer-heng"), 500), /Det tok for lang tid/);
  assert.ok(Date.now() - start < 5000, `brukte ${Date.now() - start} ms`);
  // Låsen på profilen er sluppet.
  assert.ok(!fs.existsSync(path.join(rot, "buffer-heng", "lo-profil.las")));
});

/** true når prosessen med `pid` fortsatt kjører. */
function lever(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

test("tidsgrensen stopper programmet og programmene det har startet, også på Windows (uten skallskript)", async () => {
  // Som soffice, som starter soffice.bin: Node starter et barn som arver utdataene og henger, og henger selv.
  const pidfil = path.join(rot, "barnebarn.pid");
  const skript = `const b = require("node:child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "inherit" }); require("node:fs").writeFileSync(${JSON.stringify(pidfil)}, String(b.pid)); setInterval(() => {}, 1000);`;
  let stopp: NodeJS.Timeout | undefined;
  try {
    // Lever barnet videre, holder det utdataene åpne, og kjorProsess blir aldri ferdig: da feiler testen etter 15 sekunder.
    const forSent = new Promise<never>((_, feil) => (stopp = setTimeout(() => feil(new Error("programmet ble ikke stoppet")), 15_000)));
    await Promise.race([assert.rejects(konv.kjorProsess(process.execPath, ["-e", skript], { tidsgrenseMs: 3000, env: { ...process.env } }), /Det tok for lang tid/), forSent]);
    const pid = Number(fs.readFileSync(pidfil, "utf8"));
    assert.ok(pid > 0);
    const frist = Date.now() + 5000;
    while (lever(pid) && Date.now() < frist) await new Promise((r) => setTimeout(r, 100));
    assert.ok(!lever(pid), "programmet som ble startet, er også stoppet");
  } finally {
    clearTimeout(stopp);
    try {
      process.kill(Number(fs.readFileSync(pidfil, "utf8")), "SIGKILL");
    } catch {}
  }
  // Feilmeldingen er første linje fra programmet.
  await assert.rejects(konv.kjorProsess(process.execPath, ["-e", 'process.stderr.write("Kunne ikke lese filen\\nmer\\n"); process.exit(3)'], { tidsgrenseMs: 10_000, env: { ...process.env } }), /^Error: Kunne ikke lese filen$/);
});

test("køen: én om gangen, samme id deles, og full kø gir «opptatt»", async () => {
  const ko = new Ko(2);
  const logg: string[] = [];
  let slipp!: () => void;
  const vent = new Promise<void>((r) => (slipp = r));
  const a = ko.kjor("a", async () => {
    logg.push("a start");
    await vent;
    logg.push("a slutt");
    return "A";
  });
  const b = ko.kjor("b", async () => {
    logg.push("b start");
    return "B";
  });
  const a2 = ko.kjor("a", async () => "ikke denne");
  await assert.rejects(ko.kjor("c", async () => "C"), (e: unknown) => e instanceof Kofeil && /Prøv igjen om litt/.test(e.message));
  assert.equal(ko.lengde, 2);
  slipp();
  assert.deepEqual(await Promise.all([a, b, a2]), ["A", "B", "A"]);
  assert.deepEqual(logg, ["a start", "a slutt", "b start"]);
  assert.equal(ko.lengde, 0);
});

test("oppryddingen fjerner det som er brukt lengst siden, ned til grensen, og gamle jobbmapper", () => {
  const buf = path.join(rot, "rydd");
  const mapper = Array.from({ length: 5 }, (_, i) => path.join(buf, String(i).repeat(64)));
  mapper.forEach((m, i) => {
    fs.mkdirSync(m, { recursive: true });
    fs.writeFileSync(path.join(m, "kilde.pdf"), Buffer.alloc(1000));
    const tid = new Date(Date.now() - (15 - i) * 60_000);
    fs.utimesSync(m, tid, tid);
  });
  // En mappe som ble brukt for et øyeblikk siden, beholdes selv om den er over grensen.
  const iBruk = path.join(buf, "f".repeat(64));
  fs.mkdirSync(iBruk);
  fs.writeFileSync(path.join(iBruk, "kilde.pdf"), Buffer.alloc(5000));
  const tidlig = new Date(Date.now() - 60_000);
  fs.utimesSync(iBruk, tidlig, tidlig);
  const gammelJobb = path.join(buf, "jobb-gammel");
  const nyJobb = path.join(buf, "jobb-ny");
  fs.mkdirSync(gammelJobb);
  fs.mkdirSync(nyJobb);
  fs.utimesSync(gammelJobb, new Date(Date.now() - 2 * 3_600_000), new Date(Date.now() - 2 * 3_600_000));
  fs.mkdirSync(path.join(buf, "lo-profil"));
  assert.equal(ryddBuffer(buf, 2500), 6, "alle de gamle buffermappene og én gammel jobbmappe");
  assert.deepEqual(fs.readdirSync(buf).sort(), ["f".repeat(64), "jobb-ny", "lo-profil"]);
  fs.rmSync(iBruk, { recursive: true });
  for (const [i, m] of mapper.entries()) {
    fs.mkdirSync(m, { recursive: true });
    fs.writeFileSync(path.join(m, "kilde.pdf"), Buffer.alloc(1000));
    const tid = new Date(Date.now() - (15 - i) * 60_000);
    fs.utimesSync(m, tid, tid);
  }
  assert.equal(ryddBuffer(buf, 2500), 3, "de tre som er brukt lengst siden");
  assert.deepEqual(fs.readdirSync(buf).sort(), ["3".repeat(64), "4".repeat(64), "jobb-ny", "lo-profil"]);
  assert.equal(ryddBuffer(buf, 2500), 0);
  assert.equal(ryddBuffer(path.join(rot, "finnes-ikke")), 0);
});

const ekte = finnSoffice({ PATH: opprinneligPath }, process.platform);
test("ekte LibreOffice: pptx og docx til PDF, fra bufferen andre gang", { skip: !ekte && "soffice finnes ikke" }, async () => {
  brukSoffice(ekte!);
  for (const [navn, sider] of [
    ["brownsk_bevegelse.pptx", 5],
    ["rapport.docx", undefined],
  ] as const) {
    fs.copyFileSync(path.join(FIKSTUR, navn), path.join(arbeid, navn));
    const t0 = Date.now();
    const r = await lagForhandsvisning(apne(navn), navn, "ingen");
    const ms = Date.now() - t0;
    if (sider) assert.equal(r.sider, sider);
    else assert.ok(r.sider >= 1);
    assert.equal(fs.readFileSync(path.join(buffermappe(), r.nokkel, "kilde.pdf")).subarray(0, 5).toString(), "%PDF-");
    const t1 = Date.now();
    await lagForhandsvisning(apne(navn), navn, "ingen");
    assert.ok(Date.now() - t1 < 1000, "fra bufferen");
    console.log(`  ${navn}: ${ms} ms, ${r.sider} sider`);
  }
  assert.deepEqual(fs.readdirSync(arbeid).filter((n) => n.startsWith(".~lock")), []);
  assert.deepEqual(jobbmapper(), []);
});

/** En docx med et bilde den bare lenker til (r:link), og en RTF med INCLUDEPICTURE, begge til et bilde utenfor mappen. */
function lenkendeDokumenter(bilde: string): { docx: Buffer; rtf: Buffer } {
  const url = pathToFileURL(bilde).href;
  const deler: Record<string, string> = {
    "[Content_Types].xml":
      `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${url}" TargetMode="External"/></Relationships>`,
    "word/document.xml":
      `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>` +
      `<w:p><w:r><w:t>Lenket bilde</w:t></w:r></w:p><w:p><w:r><w:drawing><wp:inline><wp:extent cx="2743200" cy="1543050"/><wp:docPr id="1" name="b"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>` +
      `<pic:nvPicPr><pic:cNvPr id="1" name="b"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:link="rId5"/></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2743200" cy="1543050"/></a:xfrm><a:prstGeom prst="rect"/></pic:spPr></pic:pic>` +
      `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:body></w:document>`,
  };
  const rtf = Buffer.from(`{\\rtf1\\ansi Lenket bilde\\par{\\field{\\*\\fldinst INCLUDEPICTURE "${bilde}" \\\\d}{\\fldrslt BILDE}}\\par}`, "latin1");
  return { docx: lagZip(deler), rtf };
}

/** En enkel zip uten komprimering (lagret), nok for LibreOffice. */
function lagZip(deler: Record<string, string>): Buffer {
  const lokale: Buffer[] = [];
  const sentrale: Buffer[] = [];
  let pos = 0;
  for (const [navn, innhold] of Object.entries(deler)) {
    const data = Buffer.from(innhold, "utf8");
    const n = Buffer.from(navn, "utf8");
    const crc = zlib.crc32(data);
    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0);
    lokal.writeUInt16LE(20, 4);
    lokal.writeUInt32LE(crc, 14);
    lokal.writeUInt32LE(data.length, 18);
    lokal.writeUInt32LE(data.length, 22);
    lokal.writeUInt16LE(n.length, 26);
    const sentral = Buffer.alloc(46);
    sentral.writeUInt32LE(0x02014b50, 0);
    sentral.writeUInt16LE(20, 4);
    sentral.writeUInt16LE(20, 6);
    sentral.writeUInt32LE(crc, 16);
    sentral.writeUInt32LE(data.length, 20);
    sentral.writeUInt32LE(data.length, 24);
    sentral.writeUInt16LE(n.length, 28);
    sentral.writeUInt32LE(pos, 42);
    lokale.push(lokal, n, data);
    sentrale.push(sentral, n);
    pos += lokal.length + n.length + data.length;
  }
  const sentralDel = Buffer.concat(sentrale);
  const slutt = Buffer.alloc(22);
  slutt.writeUInt32LE(0x06054b50, 0);
  slutt.writeUInt16LE(Object.keys(deler).length, 8);
  slutt.writeUInt16LE(Object.keys(deler).length, 10);
  slutt.writeUInt32LE(sentralDel.length, 12);
  slutt.writeUInt32LE(pos, 16);
  return Buffer.concat([...lokale, sentralDel, slutt]);
}

test("ekte LibreOffice: et bilde dokumentet bare lenker til (utenfor mappen), kommer ikke med i forhåndsvisningen", { skip: !ekte && "soffice finnes ikke" }, async () => {
  brukSoffice(ekte!);
  const utenfor = path.join(rot, "utenfor");
  fs.mkdirSync(utenfor, { recursive: true });
  const bilde = path.join(utenfor, "hemmelig.png");
  fs.copyFileSync(path.join(FIKSTUR, "fig_fordeling.png"), bilde);
  const { docx, rtf } = lenkendeDokumenter(bilde);
  for (const [navn, data] of [
    ["lenket-bilde.docx", docx],
    ["lenket-bilde.rtf", rtf],
  ] as const) {
    fs.writeFileSync(path.join(arbeid, navn), data);
    const r = await lagForhandsvisning(apne(navn), navn, "ingen");
    const pdf = fs.readFileSync(path.join(buffermappe(), r.nokkel, "kilde.pdf")).toString("latin1");
    assert.ok(pdf.includes("Lenket bilde") || r.sider >= 1, navn);
    assert.doesNotMatch(pdf, /\/Subtype\s*\/Image/, `${navn}: bildet utenfor arbeidsmappen ble lagt inn i PDF-en`);
  }
});

/* ---------- forhandsvis_fil for agenten ---------- */

test("forhandsvis_fil: teksten med LibreOffice, i Leivs egen løkke og uten LibreOffice", { skip: UTEN_SH }, async () => {
  const { forhandsvisForAgent, formaterStorrelse } = await import("../src/filvisning/forhandsvis.ts");
  const { utforVerktoy, VERKTOY, VERKTOYGRUPPER } = await import("../src/agent/verktoy.ts");
  fs.copyFileSync(path.join(FIKSTUR, "brownsk_bevegelse.pptx"), path.join(arbeid, "brownsk.pptx"));
  const storrelse = formaterStorrelse(fs.statSync(path.join(arbeid, "brownsk.pptx")).size);
  assert.equal(formaterStorrelse(1_468_006), "1,4 MB");
  assert.equal(formaterStorrelse(235_520), "230 kB");
  assert.equal(formaterStorrelse(812), "812 B");

  brukSoffice(falskSoffice("ok"));
  // Rastreringen er slått av i denne filen: ingen bilder, og agenten får vite det.
  const med = await forhandsvisForAgent(arbeid, "brownsk.pptx");
  assert.ok(med.tekst.startsWith(`brownsk.pptx: 5 lysbilder, ${storrelse}. Forhåndsvist med LibreOffice.\n\nLysbilde 1: Brownsk bevegelse\n- Simulering, drift og fordeling – æ, ø, å`), med.tekst);
  assert.match(med.tekst, /\n\nLysbilde 5: Egen form, farget tekst og en figur\nNotater: Talenotat: forklar fordelingen\.\n\n/);
  assert.match(med.tekst, /Leiv kan ikke lage bilder av lysbildene på denne maskinen\. .*Ikke åpne Keynote, PowerPoint/);
  assert.deepEqual(med.bilder, []);

  const egen = await forhandsvisForAgent(arbeid, "brownsk.pptx", undefined, { medBilder: false });
  assert.ok(egen.tekst.endsWith("\n\nBildene vises for brukeren i Leiv."));

  // Leivs egen løkke: verktøyet finnes i gruppen «Lese filer» og gir bare tekst.
  assert.ok(VERKTOY.some((v) => v.navn === "forhandsvis_fil"));
  assert.ok(VERKTOYGRUPPER.find((g) => g.id === "filer-les")!.verktoy.includes("forhandsvis_fil"));
  const ctx = { arbeidsmappe: arbeid, tilgang: "spor-forst" as const, malform: "bokmål" as const, godkjenn: async () => false, signal: new AbortController().signal };
  const r = await utforVerktoy("forhandsvis_fil", { sti: "brownsk.pptx" }, ctx);
  assert.equal(r.feil, undefined);
  assert.equal(r.innhold, egen.tekst);
  const feil = await utforVerktoy("forhandsvis_fil", { sti: "../utenfor.pptx" }, ctx);
  assert.equal(feil.feil, true);
  assert.match(feil.innhold, /utenfor arbeidsmappen/);
  assert.match((await utforVerktoy("forhandsvis_fil", { sti: "lag.py" }, ctx)).innhold, /viser bare presentasjoner, dokumenter og PDF-er/);
  assert.match((await utforVerktoy("forhandsvis_fil", { sti: "brownsk.pptx", lysbilder: "en" }, ctx)).innhold, /Forstår ikke lysbilder="en"/);

  brukSoffice("/finnes/ikke");
  const uten = await forhandsvisForAgent(arbeid, "brownsk.pptx");
  assert.ok(uten.tekst.startsWith(`brownsk.pptx: 5 lysbilder, ${storrelse}.\n\nLysbilde 1:`), uten.tekst);
  assert.ok(
    uten.tekst.endsWith(
      "LibreOffice finnes ikke på maskinen, så Leiv kan ikke lage bilder av lysbildene. Brukeren ser lysbildene i Leiv. Ikke åpne Keynote, PowerPoint eller andre programmer for å se på filen.",
    ),
  );
  fs.copyFileSync(path.join(FIKSTUR, "rapport.docx"), path.join(arbeid, "rapport.docx"));
  const docx = await forhandsvisForAgent(arbeid, "rapport.docx");
  assert.match(docx.tekst, /^rapport\.docx: \d+ kB\.\n\nTekst:\nRapport: Brownsk bevegelse\n/);
  assert.doesNotMatch(docx.tekst, /<\?xml/);
  assert.match(docx.tekst, /Ikke åpne Word, Pages eller andre programmer/);
  brukSoffice(undefined);
});

test("forhandsvis_fil: hintet foreslår lysbildene som ikke er vist, også de før dem agenten ba om", async () => {
  const { bildehint, MAKS_AGENTBILDER } = await import("../src/filvisning/forhandsvis.ts");
  // Fra samleren: lysbilde 3–4 av 5 foreslo bare «5».
  assert.equal(bildehint([3, 4], 5, "lysbilde"), 'Bilder av lysbilde 3–4 følger. Lysbilde 1–2 og 5 er ikke vist. Be om dem med lysbilder="1-2,5".');
  assert.equal(bildehint([1, 2], 5, "lysbilde"), 'Bilder av lysbilde 1–2 følger. Lysbilde 3–5 er ikke vist. Be om dem med lysbilder="3-5".');
  assert.equal(bildehint([5], 5, "lysbilde"), 'Bildet av lysbilde 5 følger. Lysbilde 1–4 er ikke vist. Be om dem med lysbilder="1-4".');
  assert.equal(bildehint([1, 2, 3, 4], 4, "lysbilde"), "Bilder av lysbilde 1–4 følger.");
  assert.equal(bildehint([2, 4], 4, "side"), 'Bilder av side 2, 4 følger. Side 1 og 3 er ikke vist. Be om dem med lysbilder="1,3".');
  // Mange igjen: høyst MAKS_AGENTBILDER om gangen, og forslaget er de neste etter det agenten ba om.
  assert.equal(MAKS_AGENTBILDER, 6);
  assert.equal(
    bildehint([3, 4], 40, "lysbilde"),
    'Bilder av lysbilde 3–4 følger. Lysbilde 1–2 og 5–40 er ikke vist. Be om høyst 6 om gangen, for eksempel lysbilder="5-8".',
  );
  assert.equal(bildehint([1, 2, 3, 4], 30, "side"), 'Bilder av side 1–4 følger. Side 5–30 er ikke vist. Be om høyst 6 om gangen, for eksempel lysbilder="5-8".');
  // De siste er vist: forslaget er de første som ikke er vist.
  assert.equal(bildehint([37, 38, 39, 40], 40, "lysbilde"), 'Bilder av lysbilde 37–40 følger. Lysbilde 1–36 er ikke vist. Be om høyst 6 om gangen, for eksempel lysbilder="1-4".');
  // Bare sider som kan få bilde (høyst 100) regnes med.
  assert.match(bildehint([1, 2, 3, 4], 250, "side"), /Side 5–100 er ikke vist\./);
  // Forslaget kan brukes rett i neste kall.
  const forslag = /lysbilder="([^"]+)"/.exec(bildehint([3, 4], 5, "lysbilde"))![1]!;
  assert.deepEqual(tolkSider(forslag), [1, 2, 5]);
});
