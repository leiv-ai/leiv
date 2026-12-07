/**
 * Tilgang til filer fra grensesnittet: signerte adresser,
 * stier fra modellen, trygg åpning og filruta med hodene. Kjøres med HOME og LEIV_HJEM i en tom mappe, så sperrene for
 * ~/.ssh og ~/.leiv kan prøves uten å røre brukerens egne filer. Filruta prøves mot en liten HTTP-server med
 * `monterFilvisning` og en kontekst testen styrer (øktnøkler, utviklingsmodus).
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFileSync } from "node:child_process";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-filvisning-tilgang-")));
const hjem = rot;
process.env.HOME = hjem;
process.env.USERPROFILE = hjem;
process.env.LEIV_HJEM = path.join(hjem, ".leiv");
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.LEIV_RASTRERING = "av";
delete process.env.LEIV_SKRIVEBORD;
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { lagSigner, kortHash, utlop, relativFraModell, tolkSti, apneTrygt, Filtilgangsfeil, disposisjonshode, tolkRange, CSP_FIL } = await import("../src/filvisning/tilgang.ts");
const { monterFilvisning } = await import("../src/filvisning/ruter.ts");
const { finnRot } = await import("../src/filvisning/oppslag.ts");

const arbeid = path.join(hjem, "Leiv");
fs.mkdirSync(path.join(arbeid, "ut"), { recursive: true });
fs.mkdirSync(path.join(hjem, ".ssh"), { recursive: true });
fs.mkdirSync(path.join(hjem, ".leiv", "okter"), { recursive: true });
fs.writeFileSync(path.join(hjem, ".ssh", "id_ed25519"), "HEMMELIG NØKKEL");
fs.writeFileSync(path.join(hjem, ".leiv", "nokler.json"), '{"api":"hemmelig"}');
fs.writeFileSync(path.join(hjem, "utenfor.txt"), "utenfor arbeidsmappen");
const PNG = Buffer.from("89504e470d0a1a0a0000000d494844520000000400000003080600000000000000", "hex");
fs.writeFileSync(path.join(arbeid, "ut", "fig baner.png"), PNG);
fs.writeFileSync(path.join(arbeid, ".env"), "PASSORD=hemmelig");
fs.writeFileSync(path.join(arbeid, "server.pem"), "-----BEGIN-----");
fs.copyFileSync(path.join(import.meta.dirname, "fixtures", "filvisning", "ond.svg"), path.join(arbeid, "ond.svg"));
fs.copyFileSync(path.join(import.meta.dirname, "fixtures", "filvisning", "ond.html"), path.join(arbeid, "ond.html"));
fs.writeFileSync(path.join(arbeid, "rapport æøå.pdf"), "%PDF-1.4\n" + "x".repeat(2000));
fs.writeFileSync(path.join(arbeid, "lag_figurer.py"), "print('hei')\n");
fs.writeFileSync(path.join(arbeid, "tom.txt"), "");
const lenke = (mal: string, navn: string) => fs.symlinkSync(mal, path.join(arbeid, navn));
lenke(path.join(hjem, ".ssh", "id_ed25519"), "nokkel.png");
lenke(path.join(hjem, "utenfor.txt"), "ut.txt");
lenke(path.join(hjem, ".ssh"), "ssh-mappe");
lenke(path.join(arbeid, "ut", "fig baner.png"), "snarvei-inne.png");
lenke(path.join(arbeid, "finnes-ikke.png"), "dinglende.png");
// Windows har ikke FIFO-er. mkfifo fra Git for Windows lager en vanlig fil som Node åpner som en fil, så delen hoppes over der.
let fifo = false;
if (process.platform !== "win32") {
  try {
    execFileSync("mkfifo", [path.join(arbeid, "kø")]);
    fifo = true;
  } catch {}
}

/* ---------- Signering ---------- */

test("signaturen binder økt, rot, sti, utløp og nøkkel", () => {
  const s = lagSigner();
  const krav = { o: "okt-1", r: "0123456789abcdef", s: "ut/fig baner.png", u: Date.now() + 600_000, k: kortHash("oktnokkel") };
  const t = s.signer(krav);
  assert.deepEqual(s.verifiser(t), krav);
  const [data, sig] = t.split(".");
  // Endret sti i nyttelasten gir ugyldig signatur.
  const falsk = Buffer.from(JSON.stringify({ ...krav, s: "../.ssh/id_ed25519" })).toString("base64url");
  assert.equal(s.verifiser(`${falsk}.${sig}`), null, "endret sti");
  assert.equal(s.verifiser(`${data}.${sig!.slice(0, -2)}`), null, "avkortet signatur");
  assert.equal(s.verifiser(`${data}.${sig}x`), null, "endret signatur");
  assert.equal(s.verifiser(`${data}`), null, "uten signatur");
  assert.equal(s.verifiser(`${data}.${sig}.${sig}`), null, "for mange deler");
  assert.equal(s.verifiser(s.signer({ ...krav, u: Date.now() - 1 })), null, "utløpt");
  assert.equal(lagSigner().verifiser(t), null, "ny hemmelighet (Leiv startet på nytt)");
  // Hurtigbufferen: bare kjente filnavn og 64 hex-tegn.
  const b = { o: "okt-1", b: "a".repeat(64), n: "s3.png", u: Date.now() + 600_000, k: "utv" };
  assert.deepEqual(s.verifiser(s.signer(b)), b);
  assert.equal(s.verifiser(s.signer({ ...b, n: "info.json" })), null);
  assert.equal(s.verifiser(s.signer({ ...b, n: "../kilde.pdf" })), null);
  assert.equal(s.verifiser(s.signer({ ...b, b: "../../" })), null);
});

test("utløpet er 12–13 timer fram, rundet til hele timer", () => {
  const naa = Date.UTC(2026, 10, 30, 14, 25);
  const u = utlop(naa);
  assert.equal(u % 3_600_000, 0);
  assert.ok(u - naa > 12 * 3_600_000 && u - naa <= 13 * 3_600_000);
  assert.equal(utlop(naa + 30 * 60_000), u, "samme adresse i en hel time");
});

/* ---------- Stier fra modellen ---------- */

test("stier fra modellen: relativ, prosentkodet, vinkelparenteser, absolutt, file:// og ~/", () => {
  assert.deepEqual(relativFraModell("fig_baner.png", arbeid), { sti: "fig_baner.png" });
  assert.deepEqual(relativFraModell("./ut/fig%20baner.png", arbeid), { sti: "ut/fig baner.png" });
  assert.deepEqual(relativFraModell("<ut/fig baner.png>", arbeid), { sti: "ut/fig baner.png" });
  assert.deepEqual(relativFraModell("ut\\fig baner.png", arbeid), { sti: "ut/fig baner.png" });
  assert.deepEqual(relativFraModell(path.join(arbeid, "ut", "fig baner.png"), arbeid), { sti: "ut/fig baner.png" });
  assert.deepEqual(relativFraModell(`file://${arbeid}/ut/fig%20baner.png`, arbeid), { sti: "ut/fig baner.png" });
  assert.deepEqual(relativFraModell("~/Leiv/ut/fig baner.png", arbeid), { sti: "ut/fig baner.png" });
  assert.deepEqual(relativFraModell("ut/../fig.png", arbeid), { sti: "fig.png" });
  assert.deepEqual(relativFraModell("rapport.pdf#page=3", arbeid), { sti: "rapport.pdf" });
});

test("stier fra modellen: utenfor og ugyldige", () => {
  assert.deepEqual(relativFraModell("../.ssh/id_ed25519", arbeid), { feil: "utenfor" });
  assert.deepEqual(relativFraModell("ut/../../.ssh/id_ed25519", arbeid), { feil: "utenfor" });
  assert.deepEqual(relativFraModell("..", arbeid), { feil: "utenfor" });
  assert.deepEqual(relativFraModell(path.join(hjem, ".ssh", "id_ed25519"), arbeid), { feil: "utenfor" });
  assert.deepEqual(relativFraModell("/etc/passwd", arbeid), { feil: "utenfor" });
  assert.deepEqual(relativFraModell("file:///etc/passwd", arbeid), { feil: "utenfor" });
  assert.deepEqual(relativFraModell("~/utenfor.txt", arbeid), { feil: "utenfor" });
  if (process.platform !== "win32") assert.deepEqual(relativFraModell("C:\\Users\\ola\\Leiv\\fig.png", arbeid), { feil: "utenfor" });
  assert.deepEqual(relativFraModell("https://eksempel.no/sporing.png?data=hemmelig", arbeid), { feil: "ugyldig" });
  assert.deepEqual(relativFraModell("http://127.0.0.1:4790/api/status", arbeid), { feil: "ugyldig" });
  assert.deepEqual(relativFraModell("javascript:alert(1)", arbeid), { feil: "ugyldig" });
  assert.deepEqual(relativFraModell("data:image/svg+xml,<svg/>", arbeid), { feil: "ugyldig" });
  assert.deepEqual(relativFraModell("file://ond.no/del/fig.png", arbeid), { feil: "ugyldig" });
  assert.deepEqual(relativFraModell("//ond.no/fig.png", arbeid), { feil: "ugyldig" });
  assert.deepEqual(relativFraModell("", arbeid), { feil: "ugyldig" });
  assert.deepEqual(relativFraModell("a".repeat(1025), arbeid), { feil: "ugyldig" });
  assert.deepEqual(relativFraModell("fig\0.png", arbeid), { feil: "ugyldig" });
  assert.deepEqual(tolkSti("C:/Users/ola/fig.png"), process.platform === "win32" ? { absolutt: "C:\\Users\\ola\\fig.png" } : { feil: "utenfor" });
});

/* ---------- Åpning ---------- */

const forventFeil = (rotmappe: string, rel: string, kode: string) => {
  assert.throws(
    () => apneTrygt(rotmappe, rel),
    (e: unknown) => e instanceof Filtilgangsfeil && e.kode === kode,
    `${rel} skal gi ${kode}`,
  );
};

test("åpning: innenfor roten, snarveier inn og ut, mappe, FIFO og sperrede filer", () => {
  const ok = apneTrygt(arbeid, "ut/fig baner.png");
  assert.ok(ok.st.isFile());
  fs.closeSync(ok.fd);
  // En snarvei som peker inn i roten er greit. På Windows-maskinene i CI har den midlertidige mappen korte 8.3-navn
  // (som C:\Users\BRUKER~1), og snarveien gir den lange stien: den skal også godtas.
  const inne = apneTrygt(arbeid, "snarvei-inne.png");
  const maal = path.join(arbeid, "ut", "fig baner.png");
  assert.ok([maal, fs.realpathSync.native(maal)].includes(inne.ekte), inne.ekte);
  fs.closeSync(inne.fd);
  forventFeil(arbeid, "../utenfor.txt", "utenfor");
  forventFeil(arbeid, "ut.txt", "utenfor"); // snarvei ut av roten
  forventFeil(arbeid, "nokkel.png", "utenfor"); // snarvei til ~/.ssh
  forventFeil(arbeid, "ssh-mappe/id_ed25519", "utenfor");
  forventFeil(arbeid, ".env", "sperret");
  forventFeil(arbeid, "server.pem", "sperret");
  forventFeil(arbeid, "dinglende.png", "finnes-ikke");
  forventFeil(arbeid, "finnes-ikke.png", "finnes-ikke");
  forventFeil(arbeid, "ut", "ikke-fil"); // mappe
  if (fifo) {
    const start = Date.now();
    forventFeil(arbeid, "kø", "ikke-fil"); // FIFO: henger ikke
    assert.ok(Date.now() - start < 1000);
  }
});

test("sperrede navn slik Windows leser dem: punktum og mellomrom sist, og strømmer etter kolon", async () => {
  const { sperretGrunn, vanligFilnavn } = await import("../src/agent/verktoy.ts");
  // På Windows åpner «.env.», «.env » og «.env::$DATA» filen «.env». Sperren skal ikke kunne lures med det.
  assert.equal(vanligFilnavn(".env."), ".env");
  assert.equal(vanligFilnavn(".env . ."), ".env");
  assert.equal(vanligFilnavn(".env::$DATA"), ".env");
  assert.equal(vanligFilnavn("id_rsa:skjult"), "id_rsa");
  assert.equal(vanligFilnavn("rapport.docx"), "rapport.docx");
  for (const navn of [".env.", ".env ", ".env::$DATA", "id_rsa.", "server.pem.", "server.pem ", "nokkel.key:strom", ".ENV."]) {
    assert.ok(sperretGrunn(path.join(arbeid, navn)), `${navn} skal være sperret`);
  }
  assert.equal(sperretGrunn(path.join(arbeid, "rapport.docx.")), null);
  fs.writeFileSync(path.join(arbeid, "id_rsa."), "nøkkel");
  forventFeil(arbeid, "id_rsa.", "sperret");
});

/* ---------- Hardlenker ---------- */

/** Lager en hardlenke, eller gir false når filsystemet ikke kan (testene hoppes da over). */
const hardlenke = (fra: string, til: string): boolean => {
  try {
    fs.linkSync(fra, til);
    return true;
  } catch {
    return false;
  }
};
fs.writeFileSync(path.join(hjem, "hemmelig-utenfor.txt"), "HEMMELIG-UTENFOR");
fs.writeFileSync(path.join(hjem, ".ssh", "config"), "Host hemmelig");
const kanHardlenke = hardlenke(path.join(hjem, "hemmelig-utenfor.txt"), path.join(arbeid, "hardlenke.txt"));
if (kanHardlenke) hardlenke(path.join(hjem, ".ssh", "config"), path.join(arbeid, "ssh-config.pdf"));

test("en hardlenke til en fil utenfor gir «hardlenke», også i en sperret mappe", { skip: !kanHardlenke && "filsystemet har ikke hardlenker" }, async () => {
  const { harFlereNavn } = await import("../src/agent/verktoy.ts");
  const { FEILTEKST } = await import("../src/filvisning/tilgang.ts");
  forventFeil(arbeid, "hardlenke.txt", "hardlenke");
  forventFeil(arbeid, "ssh-config.pdf", "hardlenke");
  try {
    apneTrygt(arbeid, "hardlenke.txt");
    assert.fail("skulle kaste");
  } catch (e) {
    assert.ok(e instanceof Filtilgangsfeil);
    assert.equal(e.status, 403);
    assert.equal(e.message, "Filen har flere navn på disken (hardlenke), så Leiv viser den ikke.");
    assert.equal(FEILTEKST.hardlenke, e.message);
  }
  assert.equal(harFlereNavn(fs.statSync(path.join(arbeid, "hardlenke.txt"))), true);
  assert.equal(harFlereNavn(fs.statSync(path.join(hjem, "hemmelig-utenfor.txt"))), true, "begge navnene teller");
});

test("hardlenker: mapper og vanlige filer rammes ikke, og en fil med ett navn igjen kan vises", { skip: !kanHardlenke && "filsystemet har ikke hardlenker" }, async () => {
  const { harFlereNavn } = await import("../src/agent/verktoy.ts");
  const { mappeinnhold, rotene } = await import("../src/filvisning/oppslag.ts");
  // Mapper har alltid flere lenker («.» og undermappenes «..»).
  fs.mkdirSync(path.join(arbeid, "mange", "a", "b"), { recursive: true });
  fs.writeFileSync(path.join(arbeid, "mange", "a", "fil.txt"), "vanlig");
  assert.ok(fs.statSync(path.join(arbeid, "mange")).nlink > 1 || process.platform === "win32");
  assert.equal(harFlereNavn(fs.statSync(path.join(arbeid, "mange"))), false);
  assert.equal(harFlereNavn(fs.statSync(path.join(arbeid, "lag_figurer.py"))), false);
  forventFeil(arbeid, "mange", "ikke-fil");
  const ok = apneTrygt(arbeid, "mange/a/fil.txt");
  assert.equal(ok.st.nlink, 1);
  fs.closeSync(ok.fd);
  const [rotMappe] = rotene({ arbeidsmappe: arbeid });
  assert.deepEqual(mappeinnhold(rotMappe!, "mange").mapper.map((m) => m.navn), ["a"]);
  // To navn inne i arbeidsmappen er også en hardlenke. Når det ene navnet slettes, kan filen vises igjen.
  fs.writeFileSync(path.join(arbeid, "to-navn.txt"), "to");
  hardlenke(path.join(arbeid, "to-navn.txt"), path.join(arbeid, "to-navn-kopi.txt"));
  forventFeil(arbeid, "to-navn.txt", "hardlenke");
  fs.rmSync(path.join(arbeid, "to-navn-kopi.txt"));
  const igjen = apneTrygt(arbeid, "to-navn.txt");
  fs.closeSync(igjen.fd);
  // En snarvei inn i roten til en vanlig fil er fortsatt greit.
  const inne = apneTrygt(arbeid, "snarvei-inne.png");
  fs.closeSync(inne.fd);
});

test("les_fil og forhandsvis_fil i Leivs egen løkke avviser hardlenker med en norsk melding", { skip: !kanHardlenke && "filsystemet har ikke hardlenker" }, async () => {
  const { utforVerktoy } = await import("../src/agent/verktoy.ts");
  const ctx = { arbeidsmappe: arbeid, tilgang: "spor-forst" as const, malform: "bokmål" as const, godkjenn: async () => false, signal: new AbortController().signal };
  const les = await utforVerktoy("les_fil", { sti: "hardlenke.txt" }, ctx);
  assert.equal(les.feil, true);
  assert.equal(les.innhold, "Filen «hardlenke.txt» har flere navn på disken (hardlenke), så Leiv leser den ikke.");
  assert.doesNotMatch(les.innhold, /HEMMELIG/);
  const vanlig = await utforVerktoy("les_fil", { sti: "lag_figurer.py" }, ctx);
  assert.equal(vanlig.feil, undefined);
  assert.match(vanlig.innhold, /print\('hei'\)/);
  const mappe = await utforVerktoy("les_fil", { sti: "mange" }, ctx);
  assert.doesNotMatch(mappe.innhold, /hardlenke/, "en mappe er ikke en hardlenke");
  const vis = await utforVerktoy("forhandsvis_fil", { sti: "ssh-config.pdf" }, ctx);
  assert.equal(vis.feil, true);
  assert.equal(vis.innhold, "Filen «ssh-config.pdf» har flere navn på disken (hardlenke), så Leiv viser den ikke.");
});

test("les_fil og rediger_fil på en FIFO svarer med en feil i stedet for å låse prosessen", { skip: process.platform === "win32" && "ingen mkfifo" }, () => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-fifo-"));
  try {
    execFileSync("mkfifo", [path.join(mappe, "rapport.txt")]);
    // I en egen prosess med tidsgrense: blokkerer readFileSync, står ellers hele testkjøringen fast.
    const kode = `
      const { utforVerktoy } = await import(process.argv[1]);
      const ctx = { arbeidsmappe: process.argv[2], tilgang: "spor-forst", malform: "bokmål", godkjenn: async () => true, signal: new AbortController().signal };
      const les = await utforVerktoy("les_fil", { sti: "rapport.txt" }, ctx);
      const rediger = await utforVerktoy("rediger_fil", { sti: "rapport.txt", gammel_tekst: "a", ny_tekst: "b" }, ctx);
      console.log(JSON.stringify([les, rediger]));`;
    const verktoy = new URL("../src/agent/verktoy.ts", import.meta.url).pathname;
    const ut = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, verktoy, mappe], { encoding: "utf8", timeout: 30_000 });
    assert.deepEqual(JSON.parse(ut.trim().split("\n").pop()!), [
      { innhold: "Det er ikke en vanlig fil.", feil: true },
      { innhold: "Det er ikke en vanlig fil.", feil: true },
    ]);
  } finally {
    fs.rmSync(mappe, { recursive: true, force: true });
  }
});

test("arbeidsmappen er hjemmemappen: Leivs datamappe og .ssh er fortsatt sperret", () => {
  forventFeil(hjem, ".leiv/nokler.json", "sperret");
  forventFeil(hjem, ".ssh/id_ed25519", "sperret");
  const ok = apneTrygt(hjem, "utenfor.txt");
  fs.closeSync(ok.fd);
});

test("filnavn med æøå i Content-Disposition", () => {
  assert.equal(disposisjonshode("attachment", "rapport æøå.pdf"), `attachment; filename="rapport ___.pdf"; filename*=UTF-8''rapport%20%C3%A6%C3%B8%C3%A5.pdf`);
  assert.equal(disposisjonshode("inline", 'a"b\\c.txt'), `inline; filename="a_b_c.txt"; filename*=UTF-8''a%22b%5Cc.txt`);
});

test("Range: ett område, slutten, utenfor og ugyldig", () => {
  assert.deepEqual(tolkRange("bytes=0-7", 100), { start: 0, slutt: 7 });
  assert.deepEqual(tolkRange("bytes=90-", 100), { start: 90, slutt: 99 });
  assert.deepEqual(tolkRange("bytes=-10", 100), { start: 90, slutt: 99 });
  assert.deepEqual(tolkRange("bytes=50-500", 100), { start: 50, slutt: 99 });
  assert.equal(tolkRange("bytes=100-", 100), "utenfor");
  assert.equal(tolkRange("bytes=0-", 0), "utenfor");
  assert.equal(tolkRange("bytes=0-1,5-6", 100), null);
  assert.equal(tolkRange("items=0-1", 100), null);
});

/* ---------- HTTP mot filruta ---------- */

const OKT = "okt-1";
const oktnokler = new Set(["oktnokkel"]);
let utvikling = false;
const okter = new Map([[OKT, { id: OKT, arbeidsmappe: arbeid, tidligereMapper: [] as string[] }]]);
const fv = monterFilvisning({
  hentOkt: (id) => okter.get(id) as never,
  aktivArbeidsmappe: () => undefined,
  gyldigeNokkelhasher: () => new Set([...oktnokler].map(kortHash)),
  erHovednokkel: (n) => n === "hovednokkel",
  get utvikling() {
    return utvikling;
  },
  sendHendelse: () => {},
});
after(() => fv.stopp());

let base = "";
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url ?? "/", "http://127.0.0.1");
  const del = u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const hjelp = {
    json: (status: number, data: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    },
    sse: () => () => {},
    sendHendelse: () => {},
  };
  const kropp = req.method === "POST" ? JSON.parse((await new Promise<string>((r) => { let t = ""; req.on("data", (d) => (t += d)); req.on("end", () => r(t)); })) || "{}") : {};
  if (del[1] === "fil") return fv.filrute({ metode: req.method ?? "GET", del, url: u, kropp: {}, req, res }, hjelp);
  return fv.rute({ metode: req.method ?? "GET", del, url: u, kropp, req, res }, hjelp);
});
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => server.close());

/** Slår opp stier med øktnøkkelen (som grensesnittet) og gir Filinfo eller Filfeil per sti. */
async function slaOpp(stier: string[], nokkel = "oktnokkel"): Promise<Record<string, any>> {
  const r = await fetch(`${base}/api/okter/${OKT}/filer/oppslag`, { method: "POST", headers: { "x-leiv-token": nokkel }, body: JSON.stringify({ stier }) });
  assert.equal(r.status, 200);
  return ((await r.json()) as { filer: Record<string, any> }).filer;
}

test("HTTP: hodene på filsvar, 304, Range, 416 og HEAD", async () => {
  const { "ut/fig baner.png": info } = await slaOpp(["ut/fig baner.png"]);
  assert.equal(info.visning, "bilde");
  assert.equal(info.bredde, 4);
  assert.equal(info.hoyde, 3);
  assert.match(info.url, /^\/api\/fil\/[\w-]+\.[\w-]+\/fig%20baner\.png\?v=/);
  assert.equal(info.nedlasting, `${info.url}&last-ned=1`);
  let r = await fetch(base + info.url, { headers: { "sec-fetch-site": "same-origin", "sec-fetch-dest": "image" } });
  assert.equal(r.status, 200);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), PNG);
  assert.equal(r.headers.get("content-type"), "image/png");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("content-security-policy"), CSP_FIL);
  assert.equal(r.headers.get("cross-origin-resource-policy"), "same-origin");
  assert.equal(r.headers.get("referrer-policy"), "no-referrer");
  assert.equal(r.headers.get("cache-control"), "no-store", "filinnholdet lagres ikke i bufferen på disk");
  assert.equal(r.headers.get("accept-ranges"), "bytes");
  assert.equal(r.headers.get("content-length"), String(PNG.length));
  assert.match(r.headers.get("content-disposition") ?? "", /^inline; filename="fig baner\.png"/);
  const etag = r.headers.get("etag")!;
  assert.equal(etag, `"${info.versjon}"`);

  r = await fetch(base + info.url, { headers: { "if-none-match": etag } });
  assert.equal(r.status, 304);
  r = await fetch(base + info.nedlasting);
  assert.match(r.headers.get("content-disposition") ?? "", /^attachment;/);

  r = await fetch(base + info.url, { headers: { range: "bytes=0-7" } });
  assert.equal(r.status, 206);
  assert.equal(r.headers.get("content-range"), `bytes 0-7/${PNG.length}`);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), PNG.subarray(0, 8));
  r = await fetch(base + info.url, { headers: { range: `bytes=${PNG.length}-` } });
  assert.equal(r.status, 416);
  assert.equal(r.headers.get("content-range"), `bytes */${PNG.length}`);

  r = await fetch(base + info.url, { method: "HEAD" });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-length"), String(PNG.length));
  r = await fetch(base + info.url, { method: "POST" });
  assert.equal(r.status, 405);
});

test("HTTP: SVG er bilde bare i <img>, HTML og kode alltid tekst, æøå i filnavnet", async () => {
  const filer = await slaOpp(["ond.svg", "ond.html", "lag_figurer.py", "rapport æøå.pdf", "tom.txt"]);
  let r = await fetch(base + filer["ond.svg"].url, { headers: { "sec-fetch-dest": "document" } });
  assert.equal(r.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(r.headers.get("vary"), "Sec-Fetch-Dest");
  r = await fetch(base + filer["ond.svg"].url, { headers: { "sec-fetch-dest": "image" } });
  assert.equal(r.headers.get("content-type"), "image/svg+xml");
  assert.match(r.headers.get("content-security-policy") ?? "", /^sandbox;/);
  r = await fetch(base + filer["ond.svg"].url);
  assert.equal(r.headers.get("content-type"), "text/plain; charset=utf-8", "uten Sec-Fetch-Dest: tekst");
  for (const navn of ["ond.html", "lag_figurer.py"]) {
    for (const dest of ["document", "iframe", "image", "empty"]) {
      r = await fetch(base + filer[navn].url, { headers: { "sec-fetch-dest": dest } });
      assert.equal(r.headers.get("content-type"), "text/plain; charset=utf-8", `${navn} som ${dest}`);
    }
  }
  r = await fetch(base + filer["rapport æøå.pdf"].url, { headers: { range: "bytes=0-7" } });
  assert.equal(r.status, 206);
  assert.equal(await r.text(), "%PDF-1.4");
  assert.equal(r.headers.get("content-type"), "application/pdf");
  assert.equal(r.headers.get("content-disposition"), `inline; filename="rapport ___.pdf"; filename*=UTF-8''rapport%20%C3%A6%C3%B8%C3%A5.pdf`);
  r = await fetch(base + filer["tom.txt"].url);
  assert.equal(r.status, 200);
  assert.equal(await r.text(), "");
});

test("HTTP: lenken gjelder ikke etter omstart, med en annen nøkkel, på tvers av nettsteder eller etter utløpet", async () => {
  const { "ut/fig baner.png": info } = await slaOpp(["ut/fig baner.png"]);
  const signatur = info.url.split("/")[3];
  const krav = JSON.parse(Buffer.from(signatur.split(".")[0], "base64url").toString("utf8"));
  assert.deepEqual(Object.keys(krav).sort(), ["k", "o", "r", "s", "u"]);
  assert.equal(krav.k, kortHash("oktnokkel"));
  assert.equal(krav.s, "ut/fig baner.png");
  assert.equal(krav.r, finnRot({ arbeidsmappe: arbeid })!.hash);

  for (const sted of ["cross-site", "same-site"]) {
    const r = await fetch(base + info.url, { headers: { "sec-fetch-site": sted } });
    assert.equal(r.status, 403, sted);
  }
  assert.equal((await fetch(base + info.url, { headers: { "sec-fetch-site": "none" } })).status, 200);

  // En annen signerer (Leiv startet på nytt) og en signatur med feil sti.
  const annen = lagSigner().signer(krav);
  let r = await fetch(`${base}/api/fil/${annen}/fig.png`);
  assert.equal(r.status, 403);
  assert.deepEqual(await r.json(), { feil: "Lenken er utløpt." });
  r = await fetch(`${base}/api/fil/${signatur.slice(0, -3)}/fig.png`);
  assert.equal(r.status, 403);

  // Øktnøkkelen er borte (for mange vinduer, eller Leiv startet på nytt).
  oktnokler.delete("oktnokkel");
  assert.equal((await fetch(base + info.url)).status, 403, "ukjent k");
  oktnokler.add("oktnokkel");
  assert.equal((await fetch(base + info.url)).status, 200);

});

test("HTTP: en slettet samtale gir 404 (filruta husker mappene i høyst 2 sekunder)", async () => {
  const ANNEN = "okt-slettes";
  okter.set(ANNEN, { id: ANNEN, arbeidsmappe: arbeid, tidligereMapper: [] });
  const r = await fetch(`${base}/api/okter/${ANNEN}/filer/oppslag`, { method: "POST", headers: { "x-leiv-token": "oktnokkel" }, body: JSON.stringify({ stier: ["lag_figurer.py"] }) });
  const info = ((await r.json()) as { filer: Record<string, { url: string }> }).filer["lag_figurer.py"]!;
  assert.equal((await fetch(base + info.url)).status, 200);
  okter.delete(ANNEN);
  await new Promise((ok) => setTimeout(ok, 2100));
  assert.equal((await fetch(base + info.url)).status, 404);
  // En annen økt kan ikke bruke adressen (økt-id-en er signert).
  const krav = JSON.parse(Buffer.from(info.url.split("/")[3]!.split(".")[0]!, "base64url").toString("utf8"));
  assert.equal(krav.o, ANNEN);
});

test("HTTP: «utv» gjelder bare i utviklingsmodus", async () => {
  const filer = await slaOpp(["lag_figurer.py"], "hovednokkel");
  const info = filer["lag_figurer.py"];
  const krav = JSON.parse(Buffer.from(info.url.split("/")[3].split(".")[0], "base64url").toString("utf8"));
  assert.equal(krav.k, "utv");
  assert.equal((await fetch(base + info.url)).status, 403);
  utvikling = true;
  try {
    assert.equal((await fetch(base + info.url)).status, 200);
  } finally {
    utvikling = false;
  }
});

test("HTTP: adressen gir aldri en annen fil, heller ikke når filen byttes med en snarvei", async () => {
  fs.writeFileSync(path.join(arbeid, "byttes.png"), PNG);
  const { "byttes.png": info } = await slaOpp(["byttes.png"]);
  assert.equal((await fetch(base + info.url)).status, 200);
  fs.rmSync(path.join(arbeid, "byttes.png"));
  fs.symlinkSync(path.join(hjem, ".ssh", "id_ed25519"), path.join(arbeid, "byttes.png"));
  let r = await fetch(base + info.url);
  assert.equal(r.status, 403);
  assert.doesNotMatch(await r.text(), /HEMMELIG/);
  fs.rmSync(path.join(arbeid, "byttes.png"));
  fs.symlinkSync(path.join(hjem, "utenfor.txt"), path.join(arbeid, "byttes.png"));
  r = await fetch(base + info.url);
  assert.equal(r.status, 403);
  fs.rmSync(path.join(arbeid, "byttes.png"));
  r = await fetch(base + info.url);
  assert.equal(r.status, 404);
});

test("HTTP: oppslaget gir «hardlenke», og filruta gir 403 når en hardlenke legges inn etter oppslaget", { skip: !kanHardlenke && "filsystemet har ikke hardlenker" }, async () => {
  const filer = await slaOpp(["hardlenke.txt", "ssh-config.pdf"]);
  assert.deepEqual(filer["hardlenke.txt"], { feil: "hardlenke" });
  assert.deepEqual(filer["ssh-config.pdf"], { feil: "hardlenke" });
  fs.writeFileSync(path.join(arbeid, "senere.txt"), "vanlig");
  const { "senere.txt": info } = await slaOpp(["senere.txt"]);
  assert.equal((await fetch(base + info.url)).status, 200);
  // Filen byttes med en hardlenke til en fil utenfor (samme navn, ny fil).
  fs.rmSync(path.join(arbeid, "senere.txt"));
  hardlenke(path.join(hjem, "hemmelig-utenfor.txt"), path.join(arbeid, "senere.txt"));
  const r = await fetch(base + info.url);
  assert.equal(r.status, 403);
  const tekst = await r.text();
  assert.doesNotMatch(tekst, /HEMMELIG/);
  assert.deepEqual(JSON.parse(tekst), { feil: "Filen har flere navn på disken (hardlenke), så Leiv viser den ikke." });
  fs.rmSync(path.join(arbeid, "senere.txt"));
});

test("HTTP: oppslaget gir feilkoder, aldri adresser, for sperrede og utenforliggende filer", async () => {
  const filer = await slaOpp([".env", "server.pem", "nokkel.png", "ut.txt", "../utenfor.txt", "/etc/passwd", "https://ond.no/x.png", "javascript:alert(1)", "finnes-ikke.png", "ut"]);
  assert.deepEqual(filer[".env"], { feil: "sperret" });
  assert.deepEqual(filer["server.pem"], { feil: "sperret" });
  assert.deepEqual(filer["nokkel.png"], { feil: "utenfor" });
  assert.deepEqual(filer["ut.txt"], { feil: "utenfor" });
  assert.deepEqual(filer["../utenfor.txt"], { feil: "utenfor" });
  assert.deepEqual(filer["/etc/passwd"], { feil: "utenfor" });
  assert.deepEqual(filer["https://ond.no/x.png"], { feil: "ugyldig" });
  assert.deepEqual(filer["javascript:alert(1)"], { feil: "ugyldig" });
  assert.deepEqual(filer["finnes-ikke.png"], { feil: "finnes-ikke" });
  assert.deepEqual(filer["ut"], { feil: "ikke-fil" });
});
