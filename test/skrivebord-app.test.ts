/**
 * Det skrivebordsappen krever av resten av koden:
 * reglene i hovedprosessen (app/regler.ts), varslene (src/varsling.ts), autostart (src/autostart.ts) og npm til
 * talepakken (src/tale/talepakke.ts). Ingen ekte kommandoer kjøres.
 */
import { nodeArgumenter } from "../kjoretid/node.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-skrivebord-app-"));
process.env.LEIV_HJEM = hjem;
delete process.env.LEIV_SKRIVEBORD;
after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const regler = await import("../app/regler.ts");
const varsling = await import("../src/varsling.ts");
const autostart = await import("../src/autostart.ts");
const tale = await import("../src/tale/talepakke.ts");

/* ---------- app/regler.ts ---------- */

test("serveren bruker filene i pakken og får et rent Node-miljø", () => {
  const pakkerot = path.join(hjem, "app.asar.unpacked");
  const env = {
    LANG: "nb_NO.UTF-8",
    LEIV_HJEM: hjem,
    Leiv_Pakkerot: path.join(hjem, "satt-fra-miljo"),
    LEIV_UI: path.join(hjem, "utvikling"),
    ELECTRON_RUN_AS_NODE: "1",
    node_options: "--trace-warnings",
    NODE_PATH: hjem,
    NODE_EXTRA_CA_CERTS: path.join(hjem, "sertifikater.pem"),
    NODE_CHANNEL_FD: "5",
    Node_Channel_Serialization_Mode: "json",
  };
  assert.deepEqual(regler.servermiljo(env, pakkerot), { LANG: env.LANG, LEIV_HJEM: hjem, LEIV_PAKKEROT: pakkerot });
  assert.equal(regler.servermiljo(env).LEIV_UI, env.LEIV_UI, "utvikling kan velge grensesnittmappe");
});

test("flyttegrunn: dmg, Nedlastinger og App Translocation gir spørsmålet, Programmer og andre mapper ikke", () => {
  const hjem = "/Users/kari";
  const fil = (mappe: string) => `${mappe}/Leiv.app/Contents/MacOS/Leiv`;
  assert.equal(regler.flyttegrunn(fil("/Volumes/Leiv 0.1.0-arm64"), hjem), "dmg");
  assert.equal(regler.flyttegrunn(fil("/private/var/folders/x7/abc/T/AppTranslocation/1A2B-3C4D/d"), hjem), "translokert");
  assert.equal(regler.flyttegrunn(fil("/Users/kari/Downloads"), hjem), "nedlastinger");
  assert.equal(regler.flyttegrunn(fil("/Users/kari/Downloads/Leiv-mac-arm64"), hjem), "nedlastinger");
  assert.equal(regler.flyttegrunn(fil("/Applications"), hjem), undefined);
  assert.equal(regler.flyttegrunn(fil("/Users/kari/Applications"), hjem), undefined);
  assert.equal(regler.flyttegrunn(fil("/Users/kari/Prosjekter"), hjem), undefined);
  assert.equal(regler.flyttegrunn(fil("/Users/karianne/Downloads"), hjem), undefined, "en annen brukers Nedlastinger");
  // Ikke en .app-pakke (for eksempel Electron fra node_modules under utvikling).
  assert.equal(regler.flyttegrunn("/Volumes/Data/leiv/node_modules/electron/dist/electron", hjem), undefined);
  const s = regler.flyttesporsmal("dmg");
  assert.equal(s.message, "Flytte Leiv til Programmer?");
  assert.deepEqual(s.buttons, ["Flytt til Programmer", "Ikke nå"]);
  assert.match(s.detail, /disk-bildet/);
  assert.match(regler.flyttesporsmal("translokert").detail, /midlertidig kopi/);
  assert.equal(regler.flyttefeil(new Error("Permission denied")), "Permission denied. Dra Leiv til Programmer i Finder i stedet, og åpne den derfra.");
  assert.equal(regler.flyttefeil(undefined), "Dra Leiv til Programmer i Finder i stedet, og åpne den derfra.");
});

test("lenker: bare Leivs egen opprinnelse vises i appen, vanlige lenker ut bruker bare https", () => {
  const leiv = "http://localhost:4790";
  assert.equal(regler.fraLeiv("http://localhost:4790/#/samtale", leiv), true);
  assert.equal(regler.fraLeiv("http://localhost:4791/", leiv), false);
  assert.equal(regler.fraLeiv("http://127.0.0.1:4790/", leiv), false, "øktnøkkelen i localStorage er bundet til localhost");
  assert.equal(regler.fraLeiv("https://claude.ai/", leiv), false);
  assert.equal(regler.fraLeiv("blob:http://localhost:4790/dokument", leiv), false);
  assert.equal(regler.fraLeiv("http://localhost:4790/", null), false, "før serveren er klar");
  assert.equal(regler.fraLeiv("ikke en adresse", leiv), false);

  assert.equal(regler.httpsAdresse("https://claude.ai/login"), "https://claude.ai/login");
  for (const a of ["http://example.com/", "file:///etc/passwd", "javascript:alert(1)", "smb://server/del", "leiv://x", "", 42, null]) {
    assert.equal(regler.httpsAdresse(a), null, String(a));
  }
  assert.equal(regler.httpsAdresse("mailto:hei@hentleiv.no"), null, "tilbakemeldingen bruker e-postkontrollen i broen");
  assert.equal(regler.httpsAdresse("mailto:kari@example.no"), null);
  assert.equal(regler.httpsAdresse("https://auth.openai.com/x"), "https://auth.openai.com/x");
});

test("lenker fra siden: https som før, og mailto bare til nøyaktig tilbakemeldingsadressen", () => {
  assert.equal(regler.TILBAKEMELDING_EPOST, "hei@hentleiv.no");
  const fra = regler.adresseFraSiden;
  // Positive
  assert.equal(fra("https://github.com/leiv-ai/leiv/issues/new?title=x"), "https://github.com/leiv-ai/leiv/issues/new?title=x");
  for (const a of [
    "mailto:hei@hentleiv.no",
    "mailto:hei@hentleiv.no?subject=Hei",
    "mailto:hei@hentleiv.no?subject=Knappen%20virker%20ikke&body=Linje%201%0D%0ALinje%202%0A%09Tab%20%C3%A6%C3%B8%C3%A5",
    "mailto:hei@hentleiv.no?body=50%20%25%20%26%20cc%3Dx%40y.no",
    "mailto:hei@hentleiv.no?body=",
  ]) {
    assert.equal(fra(a), a, a);
  }
  // Negative: andre mottakere, flere mottakere, cc/bcc/to, kodede triks og andre protokoller.
  for (const a of [
    "mailto:kari@example.no",
    "mailto:kari@example.no?subject=Hei",
    "mailto:hei@hentleiv.no.example.no",
    "mailto:hei@hentleiv.nox",
    "mailto:xhei@hentleiv.no",
    "mailto:HEI@HENTLEIV.NO",
    "mailto:hei@hentleiv.no,kari@example.no",
    "mailto:kari@example.no,hei@hentleiv.no",
    "mailto:hei@hentleiv.no;kari@example.no",
    "mailto:hei@hentleiv.no%2Ckari@example.no",
    "mailto:hei%40hentleiv.no",
    "mailto:%68ei@hentleiv.no",
    "mailto:hei@hentleiv.no%00",
    "mailto: hei@hentleiv.no",
    "mailto:hei@hentleiv.no ",
    "mailto:hei@hentleiv.no\n",
    "mailto:hei@hentleiv.no?cc=kari@example.no",
    "mailto:hei@hentleiv.no?bcc=kari@example.no",
    "mailto:hei@hentleiv.no?to=kari@example.no",
    "mailto:hei@hentleiv.no?TO=kari@example.no",
    "mailto:hei@hentleiv.no?Cc=kari@example.no",
    "mailto:hei@hentleiv.no?subject=Hei&cc=kari@example.no",
    "mailto:hei@hentleiv.no?subject=Hei&bcc=kari%40example.no",
    "mailto:hei@hentleiv.no?subject=a&subject=b",
    "mailto:hei@hentleiv.no?body=a&body=b",
    "mailto:hei@hentleiv.no?subject=a?cc=kari@example.no",
    "mailto:hei@hentleiv.no?subject=Hei%0D%0ACc:%20kari@example.no",
    "mailto:hei@hentleiv.no?subject=Hei%0ABcc:%20kari@example.no",
    "mailto:hei@hentleiv.no?subject=Hei%09x",
    "mailto:hei@hentleiv.no?subject=Hei%E2%80%A8Cc%3A%20kari%40example.no",
    "mailto:hei@hentleiv.no?subject=Hei%E2%80%A9x",
    "mailto:hei@hentleiv.no?subject=Hei%C2%85x",
    "mailto:hei@hentleiv.no?subject=Hei%E2%81%A6x",
    "mailto:hei@hentleiv.no?body=a%0Db",
    "mailto:hei@hentleiv.no?body=a%00b",
    "mailto:hei@hentleiv.no?body=%E2%80%AEsnudd",
    "mailto:hei@hentleiv.no?body=%ZZ",
    "mailto:hei@hentleiv.no?body=%C3",
    "mailto:hei@hentleiv.no?body=a b",
    "mailto:hei@hentleiv.no?body=a+b",
    "mailto:hei@hentleiv.no?body=a#cc=kari@example.no",
    "mailto:hei@hentleiv.no#x",
    "mailto:hei@hentleiv.no?",
    "mailto:hei@hentleiv.no?&subject=a",
    "mailto:hei@hentleiv.no?subject",
    "mailto:hei@hentleiv.no?in-reply-to=x",
    "mailto:?to=hei@hentleiv.no",
    "mailto:kari@example.no?to=hei@hentleiv.no",
    "MAILTO:hei@hentleiv.no",
    "mailto://hei@hentleiv.no",
    `mailto:hei@hentleiv.no?body=${"a".repeat(8200)}`,
    "javascript:alert(1)//mailto:hei@hentleiv.no",
    "javascript:location='mailto:hei@hentleiv.no'",
    "http://hentleiv.no/",
    "file:///etc/passwd",
    "",
    42,
    null,
    undefined,
    { toString: () => "mailto:hei@hentleiv.no" },
  ]) {
    assert.equal(fra(a), null, String(a));
  }
  // Serveren («apne-ekstern») får fortsatt bare åpne https.
  assert.equal(regler.httpsAdresse("mailto:hei@hentleiv.no"), null);
  // IPC-en fra siden bruker den smale regelen.
  const main = fs.readFileSync(path.join(import.meta.dirname, "..", "app", "main.ts"), "utf8");
  assert.match(main, /ipcMain\.handle\("leiv:apne-eksternt", \(e, url: unknown\) => \{\s*sjekkAvsender\(e\);[\s\S]*?const a = adresseFraSiden\(url\);\s*if \(a\) return apneSystemadresse\(a\);/);
});

test("tillatelser: bare mikrofon og utklippstavle, og bare fra Leiv", () => {
  assert.equal(regler.tillattTillatelse("media", true, ["audio"]), true);
  assert.equal(regler.tillattTillatelse("media", true, ["video"]), false);
  assert.equal(regler.tillattTillatelse("media", true, ["audio", "video"]), false);
  assert.equal(regler.tillattTillatelse("media", false, ["audio"]), false);
  assert.equal(regler.tillattTillatelse("clipboard-sanitized-write", true), true);
  for (const t of ["notifications", "geolocation", "display-capture", "openExternal", "clipboard-read", "midi"]) {
    assert.equal(regler.tillattTillatelse(t, true), false, t);
  }
});

test("loggfila rulleres ved grensen, og bare én gammel fil beholdes", () => {
  const fil = path.join(hjem, "logg", "skrivebord.log");
  const logg = new regler.Loggfil(fil, 100);
  logg.skriv("a".repeat(60));
  logg.skriv("b".repeat(60));
  assert.equal(fs.readFileSync(`${fil}.1`, "utf8"), "a".repeat(60));
  assert.equal(fs.readFileSync(fil, "utf8"), "b".repeat(60));
  logg.skriv(Buffer.from("c".repeat(60)));
  assert.equal(fs.readFileSync(`${fil}.1`, "utf8"), "b".repeat(60));
  assert.equal(fs.readFileSync(fil, "utf8"), "c".repeat(60));
  // En ny Loggfil fortsetter på størrelsen som står på disk.
  const igjen = new regler.Loggfil(fil, 100);
  igjen.skriv("d".repeat(50));
  assert.equal(fs.readFileSync(fil, "utf8"), "d".repeat(50));
  assert.equal(regler.datamappe({ LEIV_HJEM: hjem }), hjem);
  // Fargekoder fjernes, æøå bevares.
  const farget = new regler.Loggfil(path.join(hjem, "logg", "farget.log"));
  farget.skriv(Buffer.from("\x1b[38;2;160;40;60mFant ingen ledig port – æøå\x1b[0m\n"));
  assert.equal(fs.readFileSync(path.join(hjem, "logg", "farget.log"), "utf8"), "Fant ingen ledig port – æøå\n");
});

test("loggfila har ikke hjemmemappen: stier under den skrives med en plassholder", async () => {
  const { hjemmemaske } = await import("../kjoretid/hjemmemappe.mjs");
  const fil = path.join(hjem, "logg", "hjemme.log");
  const logg = new regler.Loggfil(fil, 1_000_000, hjemmemaske({ hjem: "/Users/Åse Ødegård", plattform: "darwin", latin1: true }));
  logg.skriv(Buffer.from("ENOENT: open '/Users/Åse Ødegård/Barnevern/Sak 12345.docx'\n"));
  logg.skriv("Flytting: fra /users/Åse Ødegård/Downloads/Leiv.app (nedlastinger).\n");
  logg.skriv("Annen bruker: /Users/Åse Ødegårdsen/x\n");
  assert.equal(
    fs.readFileSync(fil, "utf8"),
    "ENOENT: open '~/Barnevern/Sak 12345.docx'\nFlytting: fra ~/Downloads/Leiv.app (nedlastinger).\nAnnen bruker: /Users/Åse Ødegårdsen/x\n",
  );
  const windows = hjemmemaske({ hjem: "C:\\Users\\kari", plattform: "win32" });
  assert.equal(windows('C:\\Users\\Kari\\Leiv\\a.txt og C:/Users/kari/b og {"sti":"C:\\\\Users\\\\kari\\\\c"}'), '%USERPROFILE%\\Leiv\\a.txt og %USERPROFILE%/b og {"sti":"%USERPROFILE%\\\\c"}');
  // Standardvalget bruker hjemmemappen på denne maskinen.
  const standard = new regler.Loggfil(path.join(hjem, "logg", "standard.log"));
  standard.skriv(`Feil i ${path.join(os.homedir(), "Dokumenter", "brev.txt")}\n`);
  assert.ok(!fs.readFileSync(path.join(hjem, "logg", "standard.log"), "utf8").includes(os.homedir()));
});

test("tekstene ved feil og avslutning er norske og nevner loggen", () => {
  assert.match(regler.startfeilmelding("Fant ingen ledig port.", "/x/skrivebord.log"), /Fant ingen ledig port\.\n\nLoggen ligger i \/x\/skrivebord\.log/);
  assert.match(regler.startfeilmelding("Fant ingen ledig port.", "/x/skrivebord.log"), /Les gjennom den og fjern personopplysninger før du deler den/);
  assert.equal(regler.arbeiderTekst(0, 0), null);
  assert.match(regler.arbeiderTekst(1, 0)!, /én samtale/);
  assert.match(regler.arbeiderTekst(2, 1)!, /2 samtaler og én planlagt oppgave/);
});

/* ---------- Filer: «Åpne», «Vis i Finder», nedlasting og navigering ---------- */

test("kanApnes: dokumenter, bilder og lyd kan åpnes, skript, programmer og Office med makroer kan ikke", () => {
  for (const e of ["pdf", "docx", "PPTX", "xlsx", "odt", "csv", "md", "png", "JPG", "heic", "mp4", "tex"]) {
    assert.equal(regler.kanApnes(`/Users/kari/Leiv/fil.${e}`), true, e);
  }
  // Nettsider og SVG åpnes ikke i standardprogrammet (nettleseren, med fullt nett).
  for (const e of ["html", "htm", "HTML", "svg", "SVG"]) {
    assert.equal(regler.kanApnes(`/Users/kari/Leiv/fil.${e}`), false, e);
  }
  for (const e of ["py", "command", "sh", "zsh", "exe", "bat", "ps1", "js", "jar", "app", "pkg", "dmg", "scpt", "docm", "xlsm", "pptm", "dotm", "xltm", "potm", "zip", "doc", "xls", "ppt", "rtf", "DOC"]) {
    assert.equal(regler.kanApnes(`/Users/kari/Leiv/fil.${e}`), false, e);
  }
  assert.equal(regler.kanApnes("/Users/kari/Leiv/Makefile"), false, "uten endelse");
  assert.equal(regler.kanApnes("/Users/kari/Leiv/.pdf"), false, "skjult fil uten endelse");
  assert.equal(new Set(regler.KAN_APNES).size, regler.KAN_APNES.length, "ingen duplikater");
});

test("sjekkApneFil: absolutt sti, vanlig fil (ikke snarvei eller mappe), ikke i datamappen, og en tillatt type for «apne»", () => {
  const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-apne-fil-")));
  try {
    const arbeid = path.join(rot, "arbeid");
    const data = path.join(rot, "data");
    fs.mkdirSync(path.join(arbeid, "figurer"), { recursive: true });
    fs.mkdirSync(data);
    const fil = (navn: string, mappe = arbeid) => {
      const s = path.join(mappe, navn);
      fs.writeFileSync(s, "x");
      return s;
    };
    const pptx = fil("brownsk_bevegelse.pptx");
    const sjekk = (sti: unknown, handling: unknown = "apne") => regler.sjekkApneFil({ sti, handling }, data);

    assert.equal(sjekk(pptx), null);
    assert.equal(sjekk(pptx, "vis-i-mappe"), null);
    assert.equal(sjekk(fil("Rapport æøå.PDF")), null, "store bokstaver og æøå");

    assert.equal(sjekk("brownsk_bevegelse.pptx"), "Stien må være absolutt.", "relativ sti");
    assert.equal(sjekk(`./${path.relative(process.cwd(), pptx)}`), "Stien må være absolutt.");
    for (const ugyldig of ["", 42, null, `${pptx}\0.pdf`, `/${"a".repeat(5000)}.pdf`]) assert.equal(sjekk(ugyldig), "Ugyldig sti.", String(ugyldig).slice(0, 20));
    assert.equal(sjekk(pptx, "kjor"), "Ukjent handling.");
    assert.equal(regler.sjekkApneFil({ sti: pptx }, data), "Ukjent handling.");
    assert.equal(sjekk(path.join(arbeid, "finnes-ikke.pdf")), "Filen finnes ikke.");
    assert.equal(sjekk(path.join(arbeid, "figurer")), "Dette er ikke en fil.", "mappe");
    assert.equal(sjekk(path.join(arbeid, "figurer"), "vis-i-mappe"), "Dette er ikke en fil.");

    // Skript og programmer kjøres når de åpnes: bare «Vis i Finder».
    for (const navn of ["lag_figurer.py", "start.command", "makro.docm", "verktoy.exe"]) {
      assert.equal(sjekk(fil(navn)), "Leiv åpner ikke denne filtypen.", navn);
      assert.equal(sjekk(path.join(arbeid, navn), "vis-i-mappe"), null, `${navn} kan vises i mappen`);
    }

    // Leivs datamappe.
    const hemmelig = fil("nokler.pdf", data);
    assert.equal(sjekk(hemmelig), "Leiv åpner ikke filer i sin egen datamappe.");
    assert.equal(sjekk(hemmelig, "vis-i-mappe"), "Leiv åpner ikke filer i sin egen datamappe.");

    // Snarveier åpnes aldri, heller ikke når de peker på en tillatt fil. Datamappen gjelder også gjennom en mappe som er
    // en snarvei dit. (Windows krever utviklermodus eller administrator for snarveier, så der hoppes dette over.)
    if (process.platform !== "win32") {
      const lenke = path.join(arbeid, "lenke.pdf");
      fs.symlinkSync(pptx, lenke);
      assert.equal(sjekk(lenke), "Leiv åpner ikke snarveier.");
      assert.equal(sjekk(lenke, "vis-i-mappe"), "Leiv åpner ikke snarveier.");
      fs.symlinkSync(data, path.join(arbeid, "data-lenke"));
      assert.equal(sjekk(path.join(arbeid, "data-lenke", "nokler.pdf")), "Leiv åpner ikke filer i sin egen datamappe.");
    }
    // En mappe som bare begynner med det samme navnet, er ikke datamappen.
    fs.mkdirSync(`${data}-kopi`);
    assert.equal(sjekk(fil("ok.pdf", `${data}-kopi`)), null);
    // macOS og Windows skiller vanligvis ikke mellom store og små bokstaver i stier.
    assert.equal(regler.sjekkApneFil({ sti: hemmelig, handling: "apne" }, data.toUpperCase(), "darwin"), "Leiv åpner ikke filer i sin egen datamappe.");

    if (process.platform === "win32") return;
    // Ikke en vanlig fil (FIFO).
    const fifo = path.join(arbeid, "ror.pdf");
    try {
      execFileSync("mkfifo", [fifo]);
      assert.equal(sjekk(fifo), "Dette er ikke en fil.");
    } catch {}
  } finally {
    fs.rmSync(rot, { recursive: true, force: true });
  }
});

test("sjekkApneFil: på macOS åpnes ikke en fil som er merket som kjørbar, men den kan vises i Finder", { skip: process.platform === "win32" }, () => {
  const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-apne-kjorbar-")));
  try {
    const notat = path.join(rot, "notat.txt");
    fs.writeFileSync(notat, "x");
    const data = path.join(rot, "data");
    const sjekk = (handling: string, plattform: NodeJS.Platform) => regler.sjekkApneFil({ sti: notat, handling }, data, plattform);
    assert.equal(sjekk("apne", "darwin"), null, "vanlig dokument");
    for (const modus of [0o744, 0o654, 0o645]) {
      fs.chmodSync(notat, modus);
      assert.equal(sjekk("apne", "darwin"), "Filen er merket som et program som kan kjøres. Leiv åpner den derfor ikke.", modus.toString(8));
      assert.equal(sjekk("vis-i-mappe", "darwin"), null);
    }
    // Andre plattformer velger program ut fra filtypen.
    assert.equal(sjekk("apne", "linux"), null);
  } finally {
    fs.rmSync(rot, { recursive: true, force: true });
  }
});

test("filmerke: «Åpne» ser at filen er endret mens den ble kontrollert (kjørebit, attributt, innhold eller en annen fil)", { skip: process.platform === "win32" }, async () => {
  const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-apne-merke-")));
  try {
    const notat = path.join(rot, "notat.txt");
    fs.writeFileSync(notat, "x");
    const merke = regler.filmerke(notat);
    assert.ok(merke);
    assert.equal(regler.filmerke(notat), merke, "uendret fil: samme merke");
    // Noen filsystemer lagrer endringstiden med grovere oppløsning. Vent litt, så endringen får en ny tid.
    const nyTid = () => new Promise((r) => setTimeout(r, 20));
    await nyTid();
    fs.chmodSync(notat, 0o755);
    assert.notEqual(regler.filmerke(notat), merke, "kjørebit");
    fs.chmodSync(notat, 0o644);
    const etterModus = regler.filmerke(notat);
    await nyTid();
    fs.writeFileSync(notat, "y");
    assert.notEqual(regler.filmerke(notat), etterModus, "nytt innhold");
    if (process.platform === "darwin") {
      const forAttributt = regler.filmerke(notat);
      await nyTid();
      execFileSync("/usr/bin/xattr", ["-w", "no.leiv.prove", "1", notat]);
      assert.notEqual(regler.filmerke(notat), forAttributt, "utvidet attributt");
    }
    const forBytte = regler.filmerke(notat);
    const annen = path.join(rot, "annen.txt");
    fs.writeFileSync(annen, "y");
    fs.renameSync(annen, notat);
    assert.notEqual(regler.filmerke(notat), forBytte, "en annen fil med samme navn");
    fs.rmSync(notat);
    assert.equal(regler.filmerke(notat), null, "filen finnes ikke");
    assert.match(regler.APNES_IKKE_ENDRET, /endret mens Leiv kontrollerte den/);
  } finally {
    fs.rmSync(rot, { recursive: true, force: true });
  }
});

test("filmerke etter merkingen: nye tidsstempler godtas, men ikke en annen fil, ny størrelse eller ny modus", { skip: process.platform === "win32" }, async () => {
  const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-apne-merket-")));
  try {
    const ark = path.join(rot, "budsjett.csv");
    fs.writeFileSync(ark, "a,b\n1,2\n");
    const merke = regler.filmerke(ark);
    assert.ok(merke);
    assert.equal(regler.sammeFilUtenTider(regler.filmerke(ark), merke), true, "uendret fil");
    // Slik Windows gjør når Zone.Identifier skrives: nye tidsstempler på den samme filen.
    await new Promise((r) => setTimeout(r, 20));
    fs.utimesSync(ark, new Date(), new Date(Date.now() + 5000));
    const etterMerking = regler.filmerke(ark);
    assert.notEqual(etterMerking, merke, "tidsstemplene er med i det vanlige merket");
    assert.equal(regler.sammeFilUtenTider(etterMerking, merke), true, "nye tidsstempler alene stopper ikke «Åpne»");
    fs.writeFileSync(ark, "a,b\n1,2\n3,4\n");
    assert.equal(regler.sammeFilUtenTider(regler.filmerke(ark), merke), false, "ny størrelse");
    fs.writeFileSync(ark, "a,b\n1,2\n");
    fs.chmodSync(ark, 0o755);
    assert.equal(regler.sammeFilUtenTider(regler.filmerke(ark), merke), false, "ny modus");
    fs.chmodSync(ark, 0o644);
    assert.equal(regler.sammeFilUtenTider(regler.filmerke(ark), merke), true);
    const annen = path.join(rot, "annen.csv");
    fs.writeFileSync(annen, "a,b\n1,2\n");
    fs.renameSync(annen, ark);
    assert.equal(regler.sammeFilUtenTider(regler.filmerke(ark), merke), false, "en annen fil med samme navn");
    fs.rmSync(ark);
    assert.equal(regler.sammeFilUtenTider(regler.filmerke(ark), merke), false, "filen finnes ikke");
    assert.equal(regler.sammeFilUtenTider(null, null), false);
  } finally {
    fs.rmSync(rot, { recursive: true, force: true });
  }
});

test("sjekkApneMac: «Åpne» avvises når filen er bundet til et bestemt program eller attributtene ikke kan leses", async () => {
  const kall: [string, string[]][] = [];
  const les = (kode: number, utdata: string) => async (program: string, argumenter: string[]) => {
    kall.push([program, argumenter]);
    return { kode, utdata };
  };
  const sti = "/Users/kari/Leiv/notat.txt";
  const bundet = "Filen er satt opp til å åpnes i et bestemt program. Leiv åpner den derfor ikke.";
  const ukjent = "Leiv kunne ikke kontrollere filen og åpner den derfor ikke.";

  assert.equal(await regler.sjekkApneMac(sti, { plattform: "darwin", les: les(0, "") }), null, "ingen attributter");
  assert.deepEqual(kall[0], ["/usr/bin/xattr", [sti]], "xattr lister navnene, uten skall");
  assert.equal(await regler.sjekkApneMac(sti, { plattform: "darwin", les: les(0, "com.apple.quarantine\ncom.apple.lastuseddate#PS\n") }), null);
  for (const navn of ["com.apple.LaunchServices.OpenWith", "com.apple.LaunchServices.OpenWith#PS", "COM.APPLE.LAUNCHSERVICES.OPENWITH"]) {
    assert.equal(await regler.sjekkApneMac(sti, { plattform: "darwin", les: les(0, `com.apple.quarantine\r\n${navn}\r\n`) }), bundet, navn);
  }
  assert.equal(await regler.sjekkApneMac(sti, { plattform: "darwin", les: les(1, "") }), ukjent, "xattr feilet");
  const kaster = async () => {
    throw new Error("finnes ikke");
  };
  assert.equal(await regler.sjekkApneMac(sti, { plattform: "darwin", les: kaster }), ukjent);

  // Windows og Linux velger program ut fra filtypen, og xattr kjøres ikke.
  const antall = kall.length;
  for (const plattform of ["linux", "win32"] as const) assert.equal(await regler.sjekkApneMac(sti, { plattform, les: les(0, "com.apple.LaunchServices.OpenWith") }), null);
  assert.equal(kall.length, antall);
});

test("sjekkApneFil: enhetsstier på Windows (\\\\?\\ og \\\\.\\) avvises", () => {
  assert.equal(regler.sjekkApneFil({ sti: "\\\\?\\C:\\Users\\kari\\a.pdf", handling: "apne" }, "/tmp/data"), path.isAbsolute("\\\\?\\C:\\a") ? "Ugyldig sti." : "Stien må være absolutt.");
  assert.equal(regler.sjekkApneFil({ sti: "//./PhysicalDrive0", handling: "vis-i-mappe" }, "/tmp/data"), "Ugyldig sti.");
});

test("erApiAdresse og nedlastingTillatt: Leivs /api/ kan ikke erstatte grensesnittet, og bare /api/fil/ lastes ned", () => {
  const leiv = "http://localhost:4790";
  for (const url of [
    "http://localhost:4790/api/fil/eyJv.abc/rapport.pdf?v=1",
    "http://localhost:4790/api/fil/eyJv.abc/rapport.pdf?v=1&last-ned=1",
    "http://localhost:4790/api/okter",
    "http://localhost:4790/API/fil/x",
    "http://localhost:4790/api",
    "http://localhost:4790//api/okter",
    "http://localhost:4790/%61pi/okter",
    "http://localhost:4790/./api/fil/x",
    "http://localhost:4790/ui/../api/fil/x",
  ]) {
    assert.equal(regler.erApiAdresse(url, leiv), true, url);
  }
  for (const url of [
    "http://localhost:4790/",
    "http://localhost:4790/#/samtale/abc/fil/rapport.pdf",
    "http://localhost:4790/?kode=123",
    "http://localhost:4790/apiene",
    "http://localhost:4790/assets/index.js",
    "http://localhost:4791/api/fil/x", // en annen opprinnelse: behandles som ekstern
    "https://example.com/api/fil/x",
    "ikke en adresse",
    undefined,
  ]) {
    assert.equal(regler.erApiAdresse(url, leiv), false, String(url));
  }
  assert.equal(regler.erApiAdresse("http://localhost:4790/api/fil/x", null), false, "før serveren er klar");

  assert.equal(regler.nedlastingTillatt("http://localhost:4790/api/fil/eyJv.abc/rapport.pdf?v=1&last-ned=1", leiv), true);
  assert.equal(regler.nedlastingTillatt("http://localhost:4790/api/fil/eyJv.abc/rapport.pdf?v=1", leiv), true);
  for (const url of [
    "http://localhost:4790/api/okter/abc",
    "http://localhost:4790/fil/x.pdf",
    "blob:http://localhost:4790/7d3c0d4e-3f0e-4b8a-9c1c-0a6f2f6f1c2a",
    "data:application/pdf;base64,JVBERi0=",
    "http://localhost:4791/api/fil/x/y.pdf",
    "https://example.com/api/fil/x/y.pdf",
    undefined,
  ]) {
    assert.equal(regler.nedlastingTillatt(url, leiv), false, String(url));
  }
  assert.equal(regler.nedlastingTillatt("http://localhost:4790/api/fil/x/y.pdf", null), false);
});

test("ledigFilnavn: «navn (2).pptx» når navnet er tatt, og trygge navn uten mapper og ulovlige tegn", () => {
  const mappe = path.join(path.sep, "Users", "kari", "Downloads");
  const tatt = new Set<string>();
  const opptatt = (s: string) => tatt.has(s);
  const lagre = (navn: string) => {
    const s = regler.ledigFilnavn(mappe, navn, opptatt);
    tatt.add(s);
    return path.relative(mappe, s);
  };
  assert.equal(lagre("brownsk_bevegelse.pptx"), "brownsk_bevegelse.pptx");
  assert.equal(lagre("brownsk_bevegelse.pptx"), "brownsk_bevegelse (2).pptx");
  assert.equal(lagre("brownsk_bevegelse.pptx"), "brownsk_bevegelse (3).pptx");
  assert.equal(lagre("Rapport æøå.pdf"), "Rapport æøå.pdf");
  assert.equal(lagre("Makefile"), "Makefile");
  assert.equal(lagre("Makefile"), "Makefile (2)", "uten endelse");
  assert.equal(lagre("arkiv.tar.gz"), "arkiv.tar.gz");
  assert.equal(lagre("arkiv.tar.gz"), "arkiv.tar (2).gz");

  // Navnet kommer fra serveren (Content-Disposition), men behandles som utrygt: aldri en annen mappe.
  assert.equal(regler.tryggFilnavn("../../.ssh/authorized_keys"), "authorized_keys");
  assert.equal(regler.tryggFilnavn("..\\..\\Windows\\system.ini"), "system.ini");
  assert.equal(regler.tryggFilnavn('a<b>c:d"e|f?g*h.pdf'), "a_b_c_d_e_f_g_h.pdf");
  assert.equal(regler.tryggFilnavn("linje\nskift\t.pdf"), "linje_skift_.pdf");
  assert.equal(regler.tryggFilnavn("  .skjult.pdf.  "), "skjult.pdf");
  assert.equal(regler.tryggFilnavn(".."), "nedlasting");
  assert.equal(regler.tryggFilnavn(""), "nedlasting");
  assert.equal(regler.tryggFilnavn("CON.txt"), "nedlasting-CON.txt", "reservert navn på Windows");
  assert.equal(regler.tryggFilnavn("lpt1"), "nedlasting-lpt1");
  assert.ok(regler.tryggFilnavn(`${"a".repeat(300)}.pdf`).length <= 200);
  for (const navn of ["../x.pdf", "/etc/passwd", "C:\\Windows\\win.ini"]) {
    assert.equal(path.dirname(regler.ledigFilnavn(mappe, navn, () => false)), mappe, navn);
  }

  // Med filsystemet: en fil som finnes, gir neste ledige navn.
  const ekte = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-nedlastinger-"));
  try {
    fs.writeFileSync(path.join(ekte, "figur.png"), "x");
    fs.writeFileSync(path.join(ekte, "figur (2).png"), "x");
    assert.equal(regler.ledigFilnavn(ekte, "figur.png"), path.join(ekte, "figur (3).png"));
  } finally {
    fs.rmSync(ekte, { recursive: true, force: true });
  }
});

test("Nedlastinger: siden får en tilfeldig id, aldri stien, og bare de siste 20 huskes", () => {
  const n = new regler.Nedlastinger(20);
  const ider = Array.from({ length: 25 }, (_, i) => n.legg(`/Users/kari/Downloads/fil-${i}.pdf`));
  assert.equal(new Set(ider).size, 25);
  for (const id of ider) assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal(n.hent(ider[0]), undefined, "den eldste er glemt");
  assert.equal(n.hent(ider[4]), undefined);
  assert.equal(n.hent(ider[5]), "/Users/kari/Downloads/fil-5.pdf");
  assert.equal(n.hent(ider[24]), "/Users/kari/Downloads/fil-24.pdf");
  for (const ukjent of ["", "../etc/passwd", "/Users/kari/Downloads/fil-24.pdf", 42, null, undefined]) assert.equal(n.hent(ukjent), undefined);
});

test("hovedprosessen: «apne-fil» sjekkes i appen, nedlasting bare fra Leiv, og navigering til /api/ stoppes", () => {
  const main = fs.readFileSync(path.join(import.meta.dirname, "..", "app", "main.ts"), "utf8");
  // «apne-fil»: kontrollen i regler.ts før shell.openPath og showItemInFolder, og alltid et svar til serveren.
  const apne = main.slice(main.indexOf("async function apneFil("), main.indexOf("/* ---------- Varsler"));
  assert.ok(apne.indexOf("sjekkApneFil(m, datamappe())") < apne.indexOf("shell.openPath(m.sti)"));
  assert.ok(apne.indexOf("await sjekkApneMac(m.sti)") < apne.indexOf("shell.openPath(m.sti)"), "attributtene sjekkes før filen åpnes");
  // Merket tas før kontrollene og sammenlignes rett før filen åpnes (`filmerke`).
  assert.ok(apne.indexOf("filmerke(m.sti)") < apne.indexOf("sjekkApneFil(m, datamappe())"));
  assert.ok(apne.indexOf("filmerke(m.sti) !== merke") > apne.indexOf("await sjekkApneMac(m.sti)"));
  assert.ok(apne.indexOf("filmerke(m.sti) !== merke") < apne.indexOf("shell.openPath(m.sti)"));
  assert.ok(apne.includes("shell.showItemInFolder(m.sti)"));
  assert.match(apne, /type: "apne-fil-svar", id: m\.id/);
  assert.match(main, /case "apne-fil":\s*void apneFil\(m\);/);
  // Nedlasting: bare /api/fil/ fra Leiv, rett i Nedlastinger uten dialog, og id (ikke sti) til siden.
  const ned = main.slice(main.indexOf("function settNedlasting("), main.indexOf('ipcMain.handle("leiv:velg-mappe"'));
  assert.ok(ned.indexOf("nedlastingTillatt(item.getURL(), adresse)") < ned.indexOf("item.setSavePath("));
  assert.match(ned, /e\.preventDefault\(\)/);
  assert.match(ned, /ledigFilnavn\(mappe, item\.getFilename\(\)/);
  assert.match(ned, /send\("leiv:nedlastet", \{ id, navn: path\.basename\(sti\) \}\)/);
  assert.doesNotMatch(ned, /setSaveDialogOptions|showSaveDialog/, "ingen dialog");
  assert.match(main, /ipcMain\.handle\("leiv:vis-nedlasting", \(e, id: unknown\) => \{\s*sjekkAvsender\(e\);\s*const sti = nedlastinger\.hent\(id\);/);
  // Navigeringsvern: /api/ avvises først i will-navigate, will-redirect og setWindowOpenHandler.
  for (const hendelse of ['wc.on("will-navigate"', 'wc.on("will-redirect"', "wc.setWindowOpenHandler("]) {
    const fra = main.indexOf(hendelse);
    assert.ok(fra > 0, hendelse);
    const blokk = main.slice(fra, fra + 300);
    assert.ok(blokk.indexOf("erApiAdresse(url, adresse)") >= 0 && blokk.indexOf("erApiAdresse(url, adresse)") < blokk.indexOf("fraLeiv(url, adresse)"), hendelse);
  }
  // Røyktesten kan legge nedlastingene i en midlertidig mappe.
  assert.match(main, /if \(process\.env\.LEIV_ROYKTEST_NEDLASTINGER\) \{[\s\S]{0,200}app\.setPath\("downloads", mappe\)/);
  // Ingen nye tillatelser og ingen plugins (PDF-visningen virker uten).
  assert.doesNotMatch(main, /plugins: true/);
});

test("broen: onNedlastet og visNedlasting i preload, valgfrie i grensesnittet, og siden sender aldri en sti", () => {
  const preload = fs.readFileSync(path.join(import.meta.dirname, "..", "app", "preload.cts"), "utf8");
  assert.match(preload, /onNedlastet: \(f: \(n: \{ id: string; navn: string \}\) => void\): \(\(\) => void\) => \{/);
  assert.match(preload, /ipcRenderer\.on\("leiv:nedlastet", lytter\);/);
  assert.match(preload, /return \(\) => ipcRenderer\.removeListener\("leiv:nedlastet", lytter\);/);
  assert.match(preload, /visNedlasting: \(id: string\): Promise<void> => ipcRenderer\.invoke\("leiv:vis-nedlasting", String\(id\)\)/);
  assert.doesNotMatch(preload, /apne-fil|openPath|showItemInFolder/, "«Åpne» går via serveren, ikke via broen");
  const ui = fs.readFileSync(path.join(import.meta.dirname, "..", "ui", "src", "skrivebord.ts"), "utf8");
  assert.match(ui, /onNedlastet\?\(f: \(n: \{ id: string; navn: string \}\) => void\): \(\) => void;/);
  assert.match(ui, /visNedlasting\?\(id: string\): Promise<void>;/);
});

/* ---------- src/varsling.ts ---------- */

/** Spiller server.ts: rutehjelp med json og sendHendelse. */
function rutehjelp() {
  const svar: { status: number; data: any }[] = [];
  const hendelser: any[] = [];
  const sendHendelse = (d: unknown) => hendelser.push(d);
  return { h: { json: (status: number, data: unknown) => svar.push({ status, data }), sse: () => () => {}, sendHendelse }, svar, hendelser };
}
const foresporsel = (metode: string, del: string[]) => ({ metode, del, url: new URL("http://127.0.0.1/"), kropp: {}, req: {} as never, res: {} as never });

test("testvarsel utenfor appen på Mac: osascript er «usikkert», og arbeidsflaten får varselet", async () => {
  const kjorte: string[] = [];
  const { rute, stopp } = varsling.monterVarsling({ plattform: "darwin", varselvalg: { app: false, kjor: async (k) => void kjorte.push(k) } });
  const r = rutehjelp();
  await rute(foresporsel("GET", ["api", "varsler"]), r.h);
  assert.equal(r.svar[0].data.kanal, "system");
  assert.match(r.svar[0].data.hjelp, /arbeidsflaten/);
  await rute(foresporsel("POST", ["api", "varsler", "test"]), r.h);
  const t = r.svar[1].data;
  assert.equal(t.systemvarsel, "usikkert");
  assert.match(t.melding, /macOS sier ikke fra/);
  assert.deepEqual(kjorte, ["osascript"]);
  assert.equal(r.hendelser.length, 1);
  assert.equal(r.hendelser[0].type, "varsel");
  assert.equal(r.hendelser[0].tittel, "Leiv");
  assert.equal(r.hendelser[0].test, true);
  assert.equal(r.hendelser[0].systemvarsel, "usikkert");
  // Planleggerens varsler (varsle) når også arbeidsflaten, uten test-merket.
  assert.equal(await varsling.varsle("Leiv: «Rapport» er ferdig", "Ferdig.", { app: false, plattform: "linux", kjor: async () => {} }), true);
  assert.equal(r.hendelser[1].tittel, "Leiv: «Rapport» er ferdig");
  assert.equal(r.hendelser[1].systemvarsel, "levert");
  assert.equal(r.hendelser[1].test, undefined);
  stopp();
  await varsling.varsle("Etter stopp", "x", { app: false, plattform: "linux", kjor: async () => {} });
  assert.equal(r.hendelser.length, 2, "etter stopp får ikke arbeidsflaten flere varsler fra denne serveren");
  assert.equal((await new Promise<{ status: number }>((res) => void rute(foresporsel("GET", ["api", "varsler", "ukjent"]), { ...r.h, json: (status) => res({ status }) }))).status, 404);
});

test("testvarsel når ingen kommando virker: «ikke-levert» med norsk hjelp, og varselet vises i arbeidsflaten", async () => {
  const { rute, stopp } = varsling.monterVarsling({ plattform: "linux", varselvalg: { app: false, kjor: async () => Promise.reject(new Error("finnes ikke")) } });
  const r = rutehjelp();
  await rute(foresporsel("POST", ["api", "varsler", "test"]), r.h);
  assert.equal(r.svar[0].data.systemvarsel, "ikke-levert");
  assert.match(r.svar[0].data.melding, /vises i arbeidsflaten/);
  assert.match(r.svar[0].data.hjelp, /notify-send/);
  assert.equal(r.hendelser[0].systemvarsel, "ikke-levert");
  stopp();
});

test("i appen går varselet til hovedprosessen; uten svar fra appen er det ikke levert", async () => {
  // I denne testprosessen finnes ingen app å sende til (ingen IPC), så sporApp gir null med en gang.
  const r = await varsling.sendVarsel("Leiv", "Hei", { app: true });
  assert.deepEqual(r, { kanal: "app", systemvarsel: "ikke-levert", grunn: "Appen svarte ikke." });
  assert.match(varsling.varselhjelp("darwin", true), /Systeminnstillinger › Varslinger › Leiv/);
  assert.match(varsling.varselhjelp("win32", true), /Innstillinger › System › Varsler/);
});

/* ---------- src/autostart.ts ---------- */

test("autostart i CLI-modus: stabil sti til Homebrew-node, ikke den versjonsbestemte i Cellar", () => {
  const lenker: Record<string, string> = {
    "/opt/homebrew/Cellar/node@22/22.23.4_2/bin/node": "/opt/homebrew/Cellar/node@22/22.23.4_2/bin/node",
    "/opt/homebrew/opt/node@22/bin/node": "/opt/homebrew/Cellar/node@22/22.23.4_2/bin/node",
    "/opt/homebrew/bin/node": "/opt/homebrew/Cellar/node/26.1.0/bin/node",
    "/usr/local/Cellar/node/26.1.0/bin/node": "/usr/local/Cellar/node/26.1.0/bin/node",
    "/usr/local/bin/node": "/usr/local/Cellar/node/26.1.0/bin/node",
    "/home/kari/.nvm/versions/node/v22.23.4/bin/node": "/home/kari/.nvm/versions/node/v22.23.4/bin/node",
  };
  const fsx = {
    ekte: (s: string) => {
      if (!(s in lenker)) throw Object.assign(new Error("finnes ikke"), { code: "ENOENT" });
      return lenker[s];
    },
  };
  const miljo = { PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin" };
  // Keg-only node@22: den faste lenken i opt/.
  assert.equal(autostart.stabilNodeSti("/opt/homebrew/Cellar/node@22/22.23.4_2/bin/node", miljo, fsx), "/opt/homebrew/opt/node@22/bin/node");
  // Ingen opt-lenke, men «node» i PATH peker på samme fil.
  assert.equal(autostart.stabilNodeSti("/usr/local/Cellar/node/26.1.0/bin/node", miljo, fsx), "/usr/local/bin/node");
  // Allerede stabil: uendret.
  assert.equal(autostart.stabilNodeSti("/opt/homebrew/bin/node", miljo, fsx), "/opt/homebrew/bin/node");
  assert.equal(autostart.stabilNodeSti("/usr/bin/node", miljo, fsx), "/usr/bin/node");
  // nvm uten stabil lenke: uendret (bedre enn ingenting).
  assert.equal(autostart.stabilNodeSti("/home/kari/.nvm/versions/node/v22.23.4/bin/node", miljo, fsx), "/home/kari/.nvm/versions/node/v22.23.4/bin/node");
});

// Symbolske lenker krever ekstra rettigheter på Windows.
test("autostart i CLI-modus: LaunchAgent skrives med den stabile node-stien", { skip: process.platform === "win32" }, async () => {
  const mac = fs.mkdtempSync(path.join(hjem, "mac-"));
  const cli = path.join(mac, "cli.js");
  fs.writeFileSync(cli, "");
  // En ekte «Cellar»-struktur i en midlertidig mappe, med opt-lenken.
  const cellar = path.join(mac, "Cellar", "node@22", "22.23.4_2", "bin");
  fs.mkdirSync(cellar, { recursive: true });
  fs.writeFileSync(path.join(cellar, "node"), "");
  fs.mkdirSync(path.join(mac, "opt"), { recursive: true });
  fs.symlinkSync(path.join(mac, "Cellar", "node@22", "22.23.4_2"), path.join(mac, "opt", "node@22"));
  const r = await autostart.slaPaAutostart({
    plattform: "darwin",
    hjem: mac,
    nodeSti: path.join(cellar, "node"),
    cliSti: cli,
    miljo: { PATH: "/usr/bin:/bin" },
    uid: 501,
    app: false,
    kjor: async () => ({ kode: 0, ut: "", feil: "" }),
  });
  assert.equal(r.ok, true);
  const plist = fs.readFileSync(path.join(mac, "Library", "LaunchAgents", "no.leiv.tjeneste.plist"), "utf8");
  assert.ok(plist.includes(`<string>${path.join(mac, "opt", "node@22", "bin", "node")}</string>`), plist);
  assert.ok(!plist.includes("22.23.4_2"), "ingen versjonsbestemt sti i plisten");
});

test("autostart i appen: påloggingsoppføringen brukes, ikke LaunchAgent (uten app: tydelig melding)", async () => {
  const kjorte: string[] = [];
  const valg = { app: true, plattform: "darwin" as const, kjor: async (k: string) => (kjorte.push(k), { kode: 0, ut: "", feil: "" }) };
  const s = await autostart.autostartStatus(valg);
  assert.equal(s.metode, "app");
  assert.match(s.melding, /Fikk ikke svar fra Leiv-appen/);
  const r = await autostart.slaPaAutostart(valg);
  assert.equal(r.ok, false);
  assert.equal(r.metode, "app");
  assert.deepEqual(kjorte, [], "ingen launchctl, systemctl eller PowerShell i appen");
});

/* ---------- src/tale/talepakke.ts ---------- */

test("talepakken i appen bruker programmet Node og npm som følger med", () => {
  const npmCli = path.join(hjem, "Leiv.app", "Contents", "Resources", "npm", "bin", "npm-cli.js");
  fs.mkdirSync(path.dirname(npmCli), { recursive: true });
  fs.writeFileSync(npmCli, "");
  const node = path.join(hjem, "Leiv.app", "Contents", "Resources", "node", "node");
  const k = tale.npmKommando(["ci"], { plattform: "darwin", execPath: node, env: { LEIV_NPM_CLI: npmCli, PATH: "/usr/bin" } });
  assert.deepEqual(k, { kommando: node, argv: nodeArgumenter([npmCli, "ci"]) });
  assert.throws(() => tale.npmKommando(["ci"], { plattform: "linux", execPath: path.join(hjem, "node"), env: { LEIV_NPM_CLI: path.join(hjem, "mangler.js") } }), /fant ikke npm-cli/);

  assert.deepEqual(tale.npmMiljo({
    A: "1",
    npm_config_cafile: "/x.pem",
    ELECTRON_RUN_AS_NODE: "1",
    NODE_OPTIONS: "--trace-warnings",
    node_path: "/x",
  }), { A: "1", npm_config_cafile: "/x.pem" });
  // npm_config_cafile (systemets sertifikater i appen) slipper gjennom til npm.
  assert.equal(tale.miljoUtenHemmeligheter([], { forNpm: true, kilde: { npm_config_cafile: "/x.pem", ANTHROPIC_API_KEY: "hemmelig" } }).npm_config_cafile, "/x.pem");

  const iApp = tale.npmStartfeil(new Error("spawn ENOENT"), { LEIV_SKRIVEBORD: "1" });
  assert.doesNotMatch(iApp, /Node\.js/);
  assert.match(iApp, /Installer Leiv-appen på nytt/);
  assert.match(tale.npmStartfeil(new Error("spawn ENOENT"), {}), /Node\.js og npm må være installert/);
});

/* ---------- ui/src/varsler.ts ---------- */

test("arbeidsflaten: nettleservarsel bare utenfor appen, med tillatelse, og ikke når systemet bekreftet varselet", async () => {
  const { skalViseNettleservarsel } = await import("../ui/src/varsler.ts");
  assert.equal(skalViseNettleservarsel({ systemvarsel: "usikkert" }, false, "granted"), true, "osascript på Mac");
  assert.equal(skalViseNettleservarsel({ systemvarsel: "ikke-levert" }, false, "granted"), true);
  assert.equal(skalViseNettleservarsel({ systemvarsel: "levert" }, false, "granted"), false, "ikke to ganger");
  assert.equal(skalViseNettleservarsel({ systemvarsel: "ikke-levert" }, true, "granted"), false, "i appen viser Electron varselet");
  assert.equal(skalViseNettleservarsel({ systemvarsel: "usikkert" }, false, "default"), false);
  assert.equal(skalViseNettleservarsel({ systemvarsel: "usikkert" }, false, "ikke-stottet"), false);
});
