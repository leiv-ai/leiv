/**
 * Caser i Lær på serveren: validering, lesing, Lær-mappen,
 * kopiering med wx, status, «Tilbakestill case», «Åpne mappen», fremdriften og rutene under /api/kurs.
 * HOME, LEIV_HJEM og LEIV_PAKKEROT ligger i en midlertidig mappe med et lite kurs (fire gyldige caser og én ugyldig), så
 * testene ikke avhenger av at innholdet i kurs/caser er ferdig. Programmene som åpner mapper (open, xdg-open), er falske.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import http from "node:http";
import crypto from "node:crypto";
import { fork } from "node:child_process";

// Lær-mappen lagres med den ekte stien (realpath.native). På Windows kan den midlertidige mappen ha korte 8.3-navn
// (som C:\Users\BRUKER~1), som bare realpath.native skriver ut i full lengde. Testen bruker derfor samme skrivemåte.
const rot = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-caser-")));
const hjem = path.join(rot, ".leiv");
const pakke = path.join(rot, "pakke");
const kurs = path.join(pakke, "kurs");
const ui = path.join(rot, "ui");
const bin = path.join(rot, "bin");
const apnelogg = path.join(rot, "apne.log");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(path.join(kurs, "caser"), { recursive: true });
fs.mkdirSync(ui);
fs.mkdirSync(bin);
fs.writeFileSync(path.join(ui, "index.html"), "<!doctype html><title>Leiv</title>");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_PAKKEROT = pakke;
process.env.LEIV_UI = ui;
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.LEIV_TIDSSONE = "Europe/Oslo";
process.env.OLLAMA_HOST = "127.0.0.1:9";
delete process.env.LEIV_SKRIVEBORD;

/** Snarveier og sh-skript krever et Unix-system. */
const UNIX = process.platform !== "win32";

// Falske «open» og «xdg-open»: logger argumentene, så testen ser hvilken mappe som ble åpnet.
for (const navn of ["open", "xdg-open"]) {
  fs.writeFileSync(
    path.join(bin, navn),
    `#!${process.execPath}\nrequire("node:fs").appendFileSync(${JSON.stringify(apnelogg)}, JSON.stringify(process.argv.slice(2)) + "\\n");\n`,
    { mode: 0o755 },
  );
}
process.env.PATH = `${bin}${path.delimiter}${process.env.PATH ?? ""}`;
const apnet = (): string[][] => (fs.existsSync(apnelogg) ? fs.readFileSync(apnelogg, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
/**
 * På Windows åpner «Åpne mappen» Utforsker. Et åpent Utforsker-vindu holder mappen, så den ikke kan flyttes senere i
 * testen. Mens `fn` kjører, peker SystemRoot derfor til en tom mappe: der finnes ingen explorer.exe, og ingenting åpnes.
 */
async function utenUtforsker<T>(fn: () => Promise<T>): Promise<T> {
  if (UNIX) return fn();
  const for_ = process.env.SystemRoot;
  process.env.SystemRoot = fs.mkdtempSync(path.join(rot, "systemrot-"));
  try {
    return await fn();
  } finally {
    if (for_ === undefined) delete process.env.SystemRoot;
    else process.env.SystemRoot = for_;
  }
}
async function ventPaApning(antall: number): Promise<string[][]> {
  for (let i = 0; i < 100 && apnet().length < antall; i++) await new Promise((r) => setTimeout(r, 30));
  return apnet();
}

/* ---------- Et lite kurs: to retninger, fire moduler, fire gyldige caser og én ugyldig ---------- */

const skriv = (fil: string, innhold: string | Buffer) => {
  const full = path.join(kurs, fil);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, innhold);
};
skriv(
  "spor.json",
  JSON.stringify({
    format: 1,
    spor: [
      { id: "forskning", tittel: "Forskning og utdanning", linje: "For deg som forsker.", laerer: [], moduler: ["01-start", "03-sjekk", "04-felles"] },
      { id: "administrasjon", tittel: "Administrativt arbeid", linje: "For deg i forvaltningen.", laerer: [], moduler: ["01-start", "03-sjekk", "04-felles", "12-adm-uke"] },
    ],
    tidligere: {},
  }),
);
skriv("01-start.md", "---\ntittel: Kom i gang\nkorttittel: Kom i gang\nvarighet: 10\n---\n## Øvelse\n\nPrøv casen.\n\n```case\n01-forste-case\n```\n");
skriv("03-sjekk.md", "---\ntittel: Stol, men sjekk\nvarighet: 10\n---\n## Øvelse\n\n```case\n03-ugyldig\n```\n");
skriv(
  "04-felles.md",
  "---\ntittel: Personvern\nkorttittel: Personvern og modellvalg\nvarighet: 10\n---\n## Øvelse\n\n```case\n04-adm-anonymiser\n```\n\n```case\n04-fu-anonymiser\n```\n",
);
skriv(
  "12-adm-uke.md",
  "---\ntittel: En uke i forvaltningen\nkorttittel: En uke\nvarighet: 40\nomfattende: ja\n---\n## Øvelse\n\n### Del 1: Mandag\n\n```case\n12-adm-uke\ndel: 1\n```\n\n### Del 2: Tirsdag\n\n```case\n12-adm-uke\ndel: 2\n```\n",
);
skriv("../ferdigheter/brev-og-epost/SKILL.md", "---\nnavn: brev-og-epost\ntittel: Brev og e-post\n---\nSkriv godt.\n");
fs.writeFileSync(path.join(kurs, "caser", "tekster.json"), fs.readFileSync(new URL("../kurs/caser/tekster.json", import.meta.url)));
// Agentløkken leser instruksen fra pakken (den falske modellen i testen ende til ende).
fs.copyFileSync(new URL("../SYSTEM_PROMPT.md", import.meta.url), path.join(pakke, "SYSTEM_PROMPT.md"));

const OPPDRAG = "Les kilde/notat.md og kilde/data/tall.csv. Lag resultat/kontroll.md med UTKAST på første linje. Ikke endre filene i kilde.";
const forslag = (knapp: string, ekstra: Record<string, unknown> = {}) => ({ knapp, oppdrag: "Vis kildene ved hvert funn i resultat/kontroll.md.", hvorfor: "Da ser du hva Leiv bygger på.", ...ekstra });
const steg = { knapp: "Sjekk selv", type: "steg", gjor: "Åpne kilde/notat.md og les avsnitt 2 selv.", hvorfor: "Du lærer mest av å sjekke selv." };

function enkelCase(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: 1,
    versjon: 1,
    modul: "01-start",
    mappe: "Case 01 Forste case",
    tittel: "Første case",
    kort: "Finn feilene i notatet.",
    tid: 8,
    data: "oppdiktet",
    filer: [{ navn: "notat.md" }, { navn: "data/tall.csv" }],
    oppdrag: OPPDRAG,
    godtResultat: ["Resultatet nevner alle tre feilene.", "Kilden står ved hvert funn."],
    fasit: ["Feil 1: datoen i avsnitt 2."],
    iterasjoner: [forslag("Vis kildene"), steg],
    refleksjon: ["Hva fant ikke Leiv?"],
    ...over,
  };
}
const NOTAT = "OPPDIKTET – øvingsmateriale i kurset Lær i Leiv.\n\nNotatet har tre feil.\n";
const TALL = "aar;antall\n2025;12\n";
function lagCasemappe(id: string, c: Record<string, unknown>, filer: Record<string, string | Buffer>, andre: Record<string, string> = {}) {
  skriv(`caser/${id}/case.json`, JSON.stringify(c, null, 2));
  for (const [navn, innhold] of Object.entries(filer)) skriv(`caser/${id}/filer/${navn}`, innhold);
  for (const [navn, innhold] of Object.entries(andre)) skriv(`caser/${id}/${navn}`, innhold);
}
lagCasemappe("01-forste-case", enkelCase(), { "notat.md": NOTAT, "data/tall.csv": TALL }, { "fasit.json": '{ "feil": 3 }', "tekstkilde/notat-kilde.md": "# Kilde\n" });
const DOCX = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 1, 2, 3, 0xff, 0xfe]);
lagCasemappe(
  "04-adm-anonymiser",
  enkelCase({
    modul: "04-felles",
    spor: "administrasjon",
    mappe: "Case 04 Anonymiser adm",
    tittel: "Anonymiser en henvendelse",
    data: "blandet",
    kilder: [{ navn: "Statistisk sentralbyrå (SSB), tabell 12345", url: "https://www.ssb.no/statbank/table/12345", lisens: "CC BY 4.0", hentet: "2026-11-30" }],
    filer: [{ navn: "henvendelse.txt" }, { navn: "brev.docx", tekstkilde: "brev.md" }],
    oppdrag: "Les kilde/henvendelse.txt og kilde/brev.docx. Lag resultat/anonym.md med UTKAST på første linje. Ikke endre filene i kilde.",
    iterasjoner: [forslag("Bare lese"), forslag("Kortere")],
    anbefaltModell: "lokal",
    krav: { skrive: true },
  }),
  { "henvendelse.txt": "OPPDIKTET – øvingsmateriale i kurset Lær i Leiv.\n\nHei.\n", "brev.docx": DOCX },
  { "tekstkilde/brev.md": "Brev\n" },
);
lagCasemappe(
  "04-fu-anonymiser",
  enkelCase({
    modul: "04-felles",
    spor: "forskning",
    mappe: "Case 04 Anonymiser fu",
    tittel: "Anonymiser et intervju",
    filer: [{ navn: "intervju.txt" }],
    oppdrag: "Les kilde/intervju.txt. Lag resultat/anonym.md med UTKAST på første linje. Ikke endre filene i kilde.",
    iterasjoner: [forslag("Bare lese"), forslag("Kortere")],
  }),
  { "intervju.txt": "OPPDIKTET – øvingsmateriale i kurset Lær i Leiv.\n\nIntervju.\n" },
);
const del = (tittel: string, filer: string[], oppdrag: string, ekstra: Record<string, unknown> = {}) => ({
  tittel,
  kort: `Delen ${tittel.toLowerCase()}.`,
  tid: 11,
  filer,
  oppdrag,
  godtResultat: ["Alle e-postene er sortert.", "Ingenting er sendt."],
  iterasjoner: [forslag("Sorter"), { knapp: "Planlegg", type: "kopier", oppdrag: "Lag en ukeoversikt hver mandag.", hvorfor: "Slik blir det en vane.", lenke: "planlagt" }],
  ...ekstra,
});
const UKE = {
  format: 1,
  versjon: 1,
  modul: "12-adm-uke",
  mappe: "Case 12 En uke i Fjordvik",
  tittel: "En uke i Fjordvik",
  kort: "Fire dager med ekte arbeid.",
  tid: 22,
  data: "oppdiktet",
  filer: [{ navn: "1-mandag/innboks/01-epost.txt" }, { navn: "2-tirsdag/sak.md" }],
  refleksjon: ["Hva ville du gjort selv?"],
  deler: [
    del("Mandag", ["1-mandag/"], "Les e-postene i kilde/1-mandag/innboks/. Lag resultat/mandag.md med UTKAST på første linje. Ikke send noe."),
    del("Tirsdag", ["2-tirsdag/sak.md"], "Les kilde/2-tirsdag/sak.md. Lag resultat/svar.md med UTKAST på første linje. Ikke send noe.", { ferdighet: "brev-og-epost", krav: { skrive: true, lovdata: true } }),
  ],
};
lagCasemappe("12-adm-uke", UKE, { "1-mandag/innboks/01-epost.txt": "OPPDIKTET – e-post.\n", "2-tirsdag/sak.md": "OPPDIKTET – sak.\n" });
// Ugyldig: et filnavn med «..». Casen finnes ikke for serveren og kopieres aldri.
lagCasemappe("03-ugyldig", enkelCase({ modul: "03-sjekk", mappe: "Case 03 Ugyldig", filer: [{ navn: "../x.md" }] }), { "x.md": "x\n" });

const kc = await import("../src/kurscaser.ts");
const { kurscaserute } = await import("../src/kurscaser-ruter.ts");
const { lagreKursvalg, lesKursvalgfil, lesKursmodul, caseIder, listKurs } = await import("../src/innhold.ts");
const { stier } = await import("../src/stier.ts");
const { startServer } = await import("../src/server.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");

/* ---------- Hjelpere ---------- */

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

let leiv: Awaited<ReturnType<typeof startServer>>;
before(async () => {
  leiv = await startServer({ port: await ledigPort(), planlegger: false });
});
after(async () => {
  await leiv?.stopp();
  fs.rmSync(rot, { recursive: true, force: true });
});

async function api(metode: string, sti: string, kropp?: unknown): Promise<{ status: number; data: any }> {
  const r = await fetch(`${leiv.url}/api${sti}`, {
    method: metode,
    headers: { "content-type": "application/json", "x-leiv-token": leiv.token },
    body: kropp === undefined ? undefined : JSON.stringify(kropp),
  });
  return { status: r.status, data: await r.json() };
}

const LAER = path.join(rot, "Leiv", "Lær");
const sha = (fil: string) => crypto.createHash("sha256").update(fs.readFileSync(fil)).digest("hex");
/** Alle filer og mapper under en mappe, relativt, sortert. */
function innhold(mappe: string): string[] {
  const ut: string[] = [];
  const gaa = (m: string, rel: string) => {
    for (const e of fs.readdirSync(m, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      ut.push(e.isDirectory() ? `${r}/` : r);
      if (e.isDirectory()) gaa(path.join(m, e.name), r);
    }
  };
  gaa(mappe, "");
  return ut.sort();
}
const laermappeIFil = () => lesKursvalgfil().laermappe as { sti: string; caser: Record<string, { versjon: number }> } | { avslatt: string } | undefined;

/* ---------- Validering (3.3) ---------- */

const grunnlag = (over: Partial<Parameters<typeof kc.validerCase>[1]> = {}) => ({
  id: "01-forste-case",
  modul: lesKursmodul("01-start")!.modul,
  ferdigheter: new Set(["brev-og-epost"]),
  filerIRepo: ["notat.md", "data/tall.csv"],
  ...over,
});

test("validerCase: en gyldig case, og en enkel case med deler", () => {
  const r = kc.validerCase(enkelCase(), grunnlag());
  assert.deepEqual(r.feil, []);
  assert.equal(r.kurscase?.mappe, "Case 01 Forste case");
  const uke = kc.validerCase(UKE, grunnlag({ id: "12-adm-uke", modul: lesKursmodul("12-adm-uke")!.modul, filerIRepo: ["1-mandag/innboks/01-epost.txt", "2-tirsdag/sak.md"] }));
  assert.deepEqual(uke.feil, []);
});

test("validerCase: feilene er på norsk og nevner feltet", () => {
  const feil = (c: Record<string, unknown>, over: Partial<Parameters<typeof kc.validerCase>[1]> = {}) => kc.validerCase(c, grunnlag(over)).feil.join("\n");
  assert.match(feil(enkelCase({ ekstra: 1 })), /^ekstra: ukjent felt/m);
  assert.match(feil(enkelCase({ format: 2, versjon: 0 })), /format: må være 1[\s\S]*versjon: må være et heltall/);
  assert.match(feil(enkelCase({ modul: "09-finnes-ikke" })), /modul: fant ikke modulen «09-finnes-ikke»/);
  assert.match(feil(enkelCase(), { id: "01-annen-case" }), /modul: 01-start skal ha nøyaktig én ```case-blokk med 01-annen-case \(uten del\), men har 0/);
  assert.equal(feil(enkelCase(), { id: "01-annen-case", modul: { id: "01-start", spor: ["forskning", "administrasjon"] } }), "", "uten `caser` sjekkes ikke blokkene");
  assert.match(feil(enkelCase({ modul: "12-adm-uke", spor: "administrasjon" }), { modul: lesKursmodul("12-adm-uke")!.modul }), /spor: velg en retning som deler denne modulen/);
  assert.match(feil(enkelCase({ spor: "personlig" })), /spor: velg en retning som deler denne modulen/);
  assert.match(feil(enkelCase({ spor: "begge" })), /spor: ukjent retning/);
  assert.match(feil(enkelCase({ mappe: "Case 02 Forste case" })), /mappe: nummeret skal være 01/);
  assert.match(feil(enkelCase({ mappe: "Case 01 Første" })), /mappe: må være «Case NN Tittel»/);
  assert.match(feil(enkelCase({ mappe: "Case 01 To  mellomrom" })), /mappe: har to mellomrom/);
  assert.match(feil(enkelCase({ tittel: "x".repeat(61) })), /tittel: er 61 tegn, høyst 60/);
  assert.match(feil(enkelCase({ tid: 2 })), /tid: må være et helt antall minutter fra 3 til 60/);
  assert.match(feil(enkelCase({ data: "blandet" })), /kilder: påkrevd når data ikke er «oppdiktet»/);
  assert.match(
    feil(enkelCase({ data: "offentlig", kilder: [{ navn: "SSB", url: "http://ssb.no", lisens: "MIT", hentet: "2026-02-30" }] })),
    /kilder\[0\]\.url: må være en https-adresse[\s\S]*kilder\[0\]\.lisens[\s\S]*kilder\[0\]\.hentet: må være en gyldig dato/,
  );
  assert.match(feil(enkelCase(), { filerIRepo: ["notat.md", "data/tall.csv", ".DS_Store"] }), /filer: filer\/\.DS_Store ligger i repoet, men står ikke i listen/);
  assert.match(feil(enkelCase(), { filerIRepo: ["notat.md"] }), /filer\[1\]\.navn: fant ikke filer\/data\/tall\.csv i repoet/);
  assert.match(feil(enkelCase({ filer: [{ navn: "notat.md" }, { navn: "data/tall.csv" }, { navn: "../x.md" }] })), /filer\[2\]\.navn: «\.\.\/x\.md»: hvert ledd/);
  assert.match(feil(enkelCase({ filer: [{ navn: "notat.md", sprakvask: false }, { navn: "data/tall.csv" }] })), /filer\[0\]\.grunn: påkrevd når sprakvask er false/);
  assert.match(feil(enkelCase({ filer: [{ navn: "notat.md" }, { navn: "data/tall.csv", sprakvask: false, grunn: "data" }] })), /filer\[1\]\.sprakvask: står bare på \.md/);
  assert.match(feil(enkelCase({ filer: [{ navn: "notat.md" }, { navn: "data/tall.csv" }, { navn: "brev.docx" }] }), { filerIRepo: ["notat.md", "data/tall.csv", "brev.docx"] }), /filer\[2\]\.tekstkilde: påkrevd/);
  assert.match(
    feil(enkelCase({ filer: [{ navn: "notat.md" }, { navn: "data/tall.csv" }, { navn: "b.docx", tekstkilde: "b.md" }] }), { filerIRepo: ["notat.md", "data/tall.csv", "b.docx"], tekstkilder: [] }),
    /filer\[2\]\.tekstkilde: fant ikke tekstkilde\/b\.md/,
  );
  assert.match(feil(enkelCase({ ferdighet: "finnes-ikke" })), /ferdighet: «finnes-ikke» er ikke en innebygd ferdighet/);
  assert.match(feil(enkelCase({ oppdrag: Array(111).fill("ord").join(" ") })), /oppdrag: har 111 ord, høyst 110/);
  assert.match(feil(enkelCase({ oppdrag: "Les kilde/mangler.md nå." })), /oppdrag: nevner kilde\/mangler\.md, som ikke finnes i filer/);
  assert.match(feil(enkelCase({ godtResultat: ["Bare ett punkt."] })), /godtResultat: har 1 punkter, skal ha 2–5/);
  assert.match(feil(enkelCase({ refleksjon: [] })), /refleksjon: har 0 punkter, skal ha 1–3/);
  assert.match(feil(enkelCase({ iterasjoner: [forslag("A")] })), /iterasjoner: har 1 forslag, skal ha 2–4/);
  assert.match(feil(enkelCase({ iterasjoner: [forslag("A"), forslag("A")] })), /iterasjoner\[1\]\.knapp: «A» står to ganger/);
  assert.match(feil(enkelCase({ iterasjoner: [forslag("A"), { ...steg, oppdrag: "x" }] })), /iterasjoner\[1\]\.oppdrag: et forslag av typen steg har ikke oppdrag/);
  assert.match(feil(enkelCase({ iterasjoner: [forslag("A"), { knapp: "B", type: "steg", hvorfor: "x" }] })), /iterasjoner\[1\]\.gjor: påkrevd/);
  assert.match(feil(enkelCase({ iterasjoner: [forslag("A", { lenke: "planlagt" }), steg] })), /iterasjoner\[0\]\.lenke: bare for typene kopier og steg/);
  assert.match(feil(enkelCase({ iterasjoner: [forslag("A", { knapp: "x".repeat(33) }), steg] })), /iterasjoner\[0\]\.knapp: er 33 tegn, høyst 32/);
  const ukeGrunnlag = { id: "12-adm-uke", modul: lesKursmodul("12-adm-uke")!.modul, filerIRepo: ["1-mandag/innboks/01-epost.txt", "2-tirsdag/sak.md"] };
  assert.match(feil({ ...UKE, tid: 30 }, ukeGrunnlag), /tid: er 30, men delene er til sammen 22 minutter/);
  assert.match(feil({ ...UKE, oppdrag: OPPDRAG }, ukeGrunnlag), /oppdrag: står i delene når casen har deler/);
  assert.match(feil({ ...UKE, deler: [UKE.deler[0], { ...UKE.deler[1], filer: ["3-onsdag/"] }] }, ukeGrunnlag), /deler\[1\]\.filer\[0\]: fant ikke «3-onsdag\/» i filer/);
  assert.match(feil({ ...UKE, deler: [UKE.deler[0]] }, ukeGrunnlag), /deler: har 1 deler, skal ha 2–4/);
  assert.match(feil({ ...UKE, deler: [...UKE.deler, UKE.deler[0]], tid: 33 }, ukeGrunnlag), /modul: 12-adm-uke skal ha én ```case-blokk med 12-adm-uke per del/);
});

test("gyldigCasefilnavn: navnene kontrolleres også ved kopiering", () => {
  for (const ok of ["notat.md", "data/tall.csv", "a/b/c.xlsx", "bilde_1.png"]) assert.equal(kc.gyldigCasefilnavn(ok), true, ok);
  for (const nei of ["../x.md", ".skjult.md", "a/.env", "a/b/c/d.md", "x.pdf", "Notat.md", "/etc/passwd.md", "a//b.md", "kilde\\x.md", "nøkkel.md", 3]) {
    assert.equal(kc.gyldigCasefilnavn(nei), false, String(nei));
  }
});

/* ---------- Lesing ---------- */

test("caseIder og Kursmodul.caser leser ```case-blokkene, med del", () => {
  assert.deepEqual(caseIder("```case\n01-a\n```\n\n```case \r\n 12-b \r\ndel: 2\r\n```\n```snutt\nx\n```"), [{ id: "01-a" }, { id: "12-b", del: 2 }]);
  assert.deepEqual(listKurs().find((m) => m.id === "12-adm-uke")?.caser, [{ id: "12-adm-uke", del: 1 }, { id: "12-adm-uke", del: 2 }]);
  assert.deepEqual(lesKursmodul("04-felles")?.modul.caser, [{ id: "04-adm-anonymiser" }, { id: "04-fu-anonymiser" }]);
});

test("lesCase, listCaser og caserForSpor: ugyldige caser finnes ikke for serveren", () => {
  assert.equal(kc.lesCase("03-ugyldig"), undefined);
  assert.equal(kc.lesCase("../01-forste-case"), undefined);
  assert.deepEqual(
    kc.alleCaser().map((c) => c.id),
    ["01-forste-case", "04-adm-anonymiser", "04-fu-anonymiser", "12-adm-uke"],
  );
  assert.equal(kc.listCaser().length, 4);
  assert.deepEqual(kc.caserForSpor("administrasjon"), ["01-forste-case", "04-adm-anonymiser", "12-adm-uke"]);
  assert.deepEqual(kc.caserForSpor("forskning"), ["01-forste-case", "04-fu-anonymiser"]);
  const s = kc.casesammendrag("12-adm-uke", kc.lesCase("12-adm-uke")!);
  assert.equal(s.deler?.length, 2);
  assert.deepEqual(s.deler?.[1]?.krav, { skrive: true, lovdata: true });
  assert.deepEqual(s.filer, ["1-mandag/innboks/01-epost.txt", "2-tirsdag/sak.md"]);
  assert.equal(kc.samtaletittel("12-adm-uke", 2), "Case · En uke i Fjordvik · Del 2");
  assert.equal(kc.samtaletittel("01-forste-case"), "Case · Første case");
});

test("GET /api/kurs har casene, Lær-mappen og fremdriften. Status før Lær-mappen finnes (ingen-laermappe)", async () => {
  const { status, data } = await api("GET", "/kurs");
  assert.equal(status, 200);
  assert.equal(data.caser.length, 4);
  assert.deepEqual(data.laermappe, { valgt: false, avslatt: false, forslag: LAER });
  assert.deepEqual(data.casefremdrift, {});
  assert.ok(Array.isArray(data.moduler) && data.moduler.every((m: any) => Array.isArray(m.caser)));
  const c = await api("GET", "/kurs/caser/01-forste-case");
  assert.equal(c.status, 200);
  assert.equal(c.data.status, "ingen-laermappe");
  assert.equal(c.data.mappe, null);
  // `nummer` er plassen i retningen («Tilbake til modul 1»), ikke nummeret i id-en.
  assert.deepEqual(c.data.modul, { id: "01-start", tittel: "Kom i gang", korttittel: "Kom i gang", nummer: 1 });
  assert.deepEqual(c.data.filer[0], { navn: "notat.md", storrelse: Buffer.byteLength(NOTAT), finnes: false, endret: false });
  assert.equal(c.data.kurscase.fasit[0], "Feil 1: datoen i avsnitt 2.");
  assert.equal(c.data.fremdrift, null);
});

test("/kurs/caser/… og /kurs/laermappe treffer ikke /kurs/:id", async () => {
  const ukjent = await api("GET", "/kurs/caser/finnes-ikke");
  assert.deepEqual([ukjent.status, ukjent.data.kode, ukjent.data.feil], [404, "ukjent-case", "Fant ikke casen."]);
  const ugyldig = await api("GET", "/kurs/caser/03-ugyldig");
  assert.equal(ugyldig.data.kode, "ukjent-case");
  const feilMetode = await api("GET", "/kurs/laermappe");
  assert.equal(feilMetode.status, 404);
  assert.doesNotMatch(feilMetode.data.feil, /kursmodulen/);
  assert.equal((await api("POST", "/kurs/caser/01-forste-case/noe")).status, 404);
  // Modulrutene virker som før.
  assert.equal((await api("GET", "/kurs/01-start")).data.modul.id, "01-start");
  assert.equal((await api("POST", "/kurs/01-start/fullfort", {})).status, 200);
  assert.equal((await api("POST", "/kurs/caser/fullfort", {})).status, 404);
});

test("Åpne og tilbakestill uten Lær-mappe gir 409 ingen-laermappe", async () => {
  for (const sti of ["/kurs/laermappe/apne", "/kurs/caser/01-forste-case/apne", "/kurs/caser/01-forste-case/tilbakestill"]) {
    const r = await api("POST", sti);
    assert.deepEqual([r.status, r.data.kode, r.data.feil], [409, "ingen-laermappe", "Lær-mappen er ikke laget ennå."], sti);
  }
  assert.equal((await api("POST", "/kurs/caser/finnes-ikke/apne")).data.kode, "ukjent-case");
});

/* ---------- Lager (4.4) og Lær-mappen (4.5, 4.6) ---------- */

test("«Ikke nå» huskes, og retningen lagres uten å skrive over fila", async () => {
  const r = await api("POST", "/kurs/laermappe", { avsla: true });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { laermappe: { valgt: false, avslatt: true, forslag: LAER } });
  assert.ok("avslatt" in (laermappeIFil() ?? {}));
  lagreKursvalg("administrasjon");
  assert.equal(lesKursvalgfil().spor, "administrasjon");
  assert.ok("avslatt" in (laermappeIFil() ?? {}), "retningen beholder laermappe");
  assert.equal(fs.existsSync(LAER), false, "«Ikke nå» lager ingenting");
});

test("POST /kurs/laermappe {} lager ~/Leiv/Lær med LESMEG.md og casene i retningen (ingen fasit)", async () => {
  const r = await api("POST", "/kurs/laermappe", {});
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.laget, ["01-forste-case", "04-adm-anonymiser", "12-adm-uke"]);
  assert.deepEqual(r.data.fantes, []);
  assert.deepEqual(r.data.hoppet, []);
  assert.deepEqual(r.data.laermappe, { valgt: true, sti: LAER, finnes: true, antall: 3 });
  assert.match(fs.readFileSync(path.join(LAER, "LESMEG.md"), "utf8"), /^# Lær\n\nHer ligger øvingsfilene/);
  assert.deepEqual(innhold(path.join(LAER, "Case 01 Forste case")), ["LESMEG.md", "kilde/", "kilde/data/", "kilde/data/tall.csv", "kilde/notat.md", "resultat/"]);
  assert.deepEqual(innhold(path.join(LAER, "Case 12 En uke i Fjordvik")), [
    "LESMEG.md",
    "kilde/",
    "kilde/1-mandag/",
    "kilde/1-mandag/innboks/",
    "kilde/1-mandag/innboks/01-epost.txt",
    "kilde/2-tirsdag/",
    "kilde/2-tirsdag/sak.md",
    "resultat/",
  ]);
  // Byte for byte, også binærfiler. case.json, fasit.json og tekstkilde/ er ikke med.
  assert.equal(sha(path.join(LAER, "Case 01 Forste case", "kilde", "notat.md")), sha(path.join(kurs, "caser", "01-forste-case", "filer", "notat.md")));
  assert.deepEqual(fs.readFileSync(path.join(LAER, "Case 04 Anonymiser adm", "kilde", "brev.docx")), DOCX);
  const alt = innhold(LAER).join("\n");
  assert.doesNotMatch(alt, /case\.json|fasit|tekstkilde|Ugyldig|Anonymiser fu/);
  // Windows har ikke Unix-rettigheter: Node viser en skrivbar fil som 0o666 der.
  assert.equal(fs.statSync(path.join(LAER, "Case 01 Forste case", "kilde", "notat.md")).mode & 0o777, process.platform === "win32" ? 0o666 : 0o644 & ~process.umask());
  // LESMEG.md i casemappen: modulens korttittel, data og kildene.
  const lesmeg = fs.readFileSync(path.join(LAER, "Case 04 Anonymiser adm", "LESMEG.md"), "utf8");
  assert.equal(
    lesmeg,
    "# Anonymiser en henvendelse\n\nFinn feilene i notatet.\n\n- Casen hører til modulen «Personvern og modellvalg» i kurset Lær i Leiv.\n" +
      "- Originalfilene ligger i kilde. Det Leiv lager, havner i resultat. «Tilbakestill case» i kurset legger inn originalene på nytt.\n" +
      "- Personer, steder og saker er oppdiktet. Tallene fra offentlige kilder står under.\n" +
      "\nKilde: Statistisk sentralbyrå (SSB), tabell 12345, hentet 30. november 2026. Lisens: CC BY 4.0. https://www.ssb.no/statbank/table/12345\n",
  );
  assert.match(fs.readFileSync(path.join(LAER, "Case 01 Forste case", "LESMEG.md"), "utf8"), /- Alle personer, steder, saker og tall er oppdiktet\.\n$/);
  // kursvalg.json: den ekte stien, versjonene, og «Ikke nå» er borte.
  const l = laermappeIFil() as { sti: string; opprettet: string; caser: Record<string, { versjon: number; kopiert: string }> };
  assert.equal(l.sti, LAER);
  assert.deepEqual(Object.keys(l.caser).sort(), ["01-forste-case", "04-adm-anonymiser", "12-adm-uke"]);
  assert.equal(l.caser["01-forste-case"]!.versjon, 1);
  assert.ok(!("avslatt" in l));
  assert.equal(lesKursvalgfil().spor, "administrasjon");
});

test("nytt spor og null beholder laermappe. Uten laermappe slettes fila som før", () => {
  lagreKursvalg("forskning");
  assert.equal((laermappeIFil() as { sti: string }).sti, LAER);
  lagreKursvalg(null);
  const f = lesKursvalgfil();
  assert.equal(f.spor, undefined);
  assert.equal(f.endret, undefined);
  assert.equal((f.laermappe as { sti: string }).sti, LAER);
  lagreKursvalg("administrasjon");
  assert.equal(lesKursvalgfil().spor, "administrasjon");
});

test("Andre gang lages ingenting nytt, og en endret fil står urørt", async () => {
  const notat = path.join(LAER, "Case 01 Forste case", "kilde", "notat.md");
  fs.writeFileSync(notat, "Brukerens egen tekst.\n");
  fs.rmSync(path.join(LAER, "Case 01 Forste case", "kilde", "data", "tall.csv"));
  fs.writeFileSync(path.join(LAER, "LESMEG.md"), "Min egen LESMEG.\n");
  const r = await api("POST", "/kurs/laermappe", {});
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.laget, []);
  assert.deepEqual(r.data.fantes, ["01-forste-case", "04-adm-anonymiser", "12-adm-uke"]);
  assert.equal(fs.readFileSync(notat, "utf8"), "Brukerens egen tekst.\n");
  assert.equal(fs.existsSync(path.join(LAER, "Case 01 Forste case", "kilde", "data", "tall.csv")), false, "en casemappe som finnes, røres ikke");
  assert.equal(fs.readFileSync(path.join(LAER, "LESMEG.md"), "utf8"), "Min egen LESMEG.\n");
});

test("status klar, endret (også en fil som mangler), mangler og ny-versjon", async () => {
  const status = async (id: string) => (await api("GET", `/kurs/caser/${id}`)).data;
  const adm = await status("04-adm-anonymiser");
  assert.equal(adm.status, "klar");
  assert.equal(adm.mappe, path.join(LAER, "Case 04 Anonymiser adm"));
  assert.deepEqual(adm.filer, [
    { navn: "henvendelse.txt", storrelse: fs.statSync(path.join(kurs, "caser", "04-adm-anonymiser", "filer", "henvendelse.txt")).size, finnes: true, endret: false },
    { navn: "brev.docx", storrelse: DOCX.length, finnes: true, endret: false },
  ]);
  const forste = await status("01-forste-case");
  assert.equal(forste.status, "endret");
  assert.deepEqual(
    forste.filer.map((f: any) => [f.navn, f.finnes, f.endret]),
    [
      ["notat.md", true, true],
      ["data/tall.csv", false, false],
    ],
  );
  // Samme størrelse, annet innhold: sha256 avgjør.
  const henv = path.join(LAER, "Case 04 Anonymiser adm", "kilde", "henvendelse.txt");
  const original = fs.readFileSync(henv);
  fs.writeFileSync(henv, Buffer.from(original.toString("utf8").replace("Hei.", "Hai.")));
  assert.equal((await status("04-adm-anonymiser")).status, "endret");
  fs.writeFileSync(henv, original);
  // Nye filer (resultatene) teller ikke.
  fs.writeFileSync(path.join(LAER, "Case 04 Anonymiser adm", "resultat", "anonym.md"), "UTKAST\n");
  fs.writeFileSync(path.join(LAER, "Case 04 Anonymiser adm", "kilde", "ekstra.md"), "ny\n");
  assert.equal((await status("04-adm-anonymiser")).status, "klar");
  // Ny versjon i case.json vinner over endret.
  const fil = path.join(kurs, "caser", "01-forste-case", "case.json");
  fs.writeFileSync(fil, JSON.stringify(enkelCase({ versjon: 2 }), null, 2));
  await new Promise((r) => setTimeout(r, 1_100)); // lesCase sjekker høyst hvert sekund
  assert.equal((await status("01-forste-case")).status, "ny-versjon");
  fs.writeFileSync(fil, JSON.stringify(enkelCase(), null, 2));
  await new Promise((r) => setTimeout(r, 1_100));
  // Casemappen er borte.
  const uke = path.join(LAER, "Case 12 En uke i Fjordvik");
  fs.renameSync(uke, `${uke}-flyttet`);
  assert.equal((await status("12-adm-uke")).status, "mangler");
  fs.renameSync(`${uke}-flyttet`, uke);
  assert.equal((await status("12-adm-uke")).status, "klar");
});

test("Tilbakestill flytter casemappen til Arkiv og legger inn originalene", async () => {
  const mappe = path.join(LAER, "Case 01 Forste case");
  fs.writeFileSync(path.join(mappe, "resultat", "kontroll.md"), "UTKAST\n");
  const r = await api("POST", "/kurs/caser/01-forste-case/tilbakestill");
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.status, "klar");
  assert.match(path.relative(LAER, r.data.arkiv), /^Arkiv[\\/]Case 01 Forste case \d{4}-\d{2}-\d{2} kl \d{2}\.\d{2}$/);
  assert.equal(fs.readFileSync(path.join(r.data.arkiv, "kilde", "notat.md"), "utf8"), "Brukerens egen tekst.\n");
  assert.equal(fs.readFileSync(path.join(r.data.arkiv, "resultat", "kontroll.md"), "utf8"), "UTKAST\n");
  assert.equal(fs.readFileSync(path.join(mappe, "kilde", "notat.md"), "utf8"), NOTAT);
  assert.equal(fs.readFileSync(path.join(mappe, "kilde", "data", "tall.csv"), "utf8"), TALL);
  assert.deepEqual(fs.readdirSync(path.join(mappe, "resultat")), []);
  assert.equal((await api("GET", "/kurs/caser/01-forste-case")).data.status, "klar");
  // Samme minutt: « (2)».
  const r2 = await api("POST", "/kurs/caser/01-forste-case/tilbakestill");
  assert.ok(r2.data.arkiv === `${r.data.arkiv} (2)` || /kl \d{2}\.\d{2}$/.test(r2.data.arkiv), r2.data.arkiv);
  // Casemappen mangler: legges inn uten arkivering.
  fs.renameSync(mappe, path.join(rot, "flyttet-case-01"));
  const r3 = await api("POST", "/kurs/caser/01-forste-case/tilbakestill");
  assert.deepEqual(r3.data, { status: "klar", arkiv: "" });
  assert.equal(fs.readFileSync(path.join(mappe, "kilde", "notat.md"), "utf8"), NOTAT);
});

test("Tilbakestill avvises med 409 mens en tur går i casemappen", async () => {
  const mappe = path.join(LAER, "Case 01 Forste case");
  const kall = async (aktive: string[]) => {
    let svar: { status: number; data: any } | undefined;
    const handtert = await kurscaserute(
      { metode: "POST", del: ["api", "kurs", "caser", "01-forste-case", "tilbakestill"], url: new URL("http://127.0.0.1/"), kropp: {}, req: {} as http.IncomingMessage, res: {} as http.ServerResponse },
      { json: (status, data) => void (svar = { status, data }), sse: () => () => {}, sendHendelse: () => {} },
      () => aktive,
    );
    assert.equal(handtert, true);
    return svar!;
  };
  for (const aktiv of [mappe, path.join(mappe, "resultat")]) {
    const r = await kall([path.join(rot, "annet"), aktiv]);
    assert.deepEqual([r.status, r.data.kode, r.data.feil], [409, "arbeider", "Leiv jobber i casen nå. Prøv igjen når svaret er ferdig."]);
  }
  assert.ok(fs.existsSync(path.join(mappe, "kilde", "notat.md")), "ingenting er flyttet");
  // En tur i Lær-mappen eller en annen case stopper ikke tilbakestillingen.
  assert.equal((await kall([LAER, path.join(LAER, "Case 04 Anonymiser adm")])).status, 200);
  // Rett i funksjonen: opptatt (Windows) gir 409, og ingenting er endret.
  assert.throws(
    () => kc.tilbakestillCase("01-forste-case", () => true),
    (e: unknown) => e instanceof kc.Laermappefeil && e.status === 409 && e.kode === "arbeider",
  );
});

test("Bytte retning legger til de nye casemappene, og de gamle står", async () => {
  lagreKursvalg("forskning");
  const r = await api("POST", "/kurs/laermappe", {});
  assert.deepEqual(r.data.laget, ["04-fu-anonymiser"]);
  assert.deepEqual(r.data.fantes, ["01-forste-case"]);
  assert.equal(r.data.laermappe.antall, 4);
  assert.ok(fs.existsSync(path.join(LAER, "Case 12 En uke i Fjordvik", "kilde", "2-tirsdag", "sak.md")));
  // `caser` legger til en case utenfor retningen, og en ukjent eller ugyldig case gir 400 før noe skrives.
  const ekstra = await api("POST", "/kurs/laermappe", { caser: ["12-adm-uke"] });
  assert.deepEqual(ekstra.data.fantes, ["01-forste-case", "04-fu-anonymiser", "12-adm-uke"]);
  for (const caser of [["finnes-ikke"], ["03-ugyldig"], "01-forste-case", [3]]) {
    const feil = await api("POST", "/kurs/laermappe", { caser });
    assert.deepEqual([feil.status, feil.data.kode], [400, "ukjent-case"], JSON.stringify(caser));
  }
  lagreKursvalg("administrasjon");
});

test("«Åpne mappen» åpner casemappen og Lær-mappen, og tar ingen sti fra klienten", async () => {
  fs.rmSync(apnelogg, { force: true });
  const r = await utenUtforsker(() => api("POST", "/kurs/caser/04-adm-anonymiser/apne", { sti: "/etc" }));
  assert.deepEqual([r.status, r.data], [200, { ok: true }]);
  const r2 = await utenUtforsker(() => api("POST", "/kurs/laermappe/apne", { sti: "/etc" }));
  assert.equal(r2.status, 200);
  if (UNIX) {
    const logg = await ventPaApning(2);
    assert.deepEqual(logg.sort(), [[LAER], [path.join(LAER, "Case 04 Anonymiser adm")]].sort());
  }
  // Casemappen mangler: 409, og ingenting åpnes.
  const uke = path.join(LAER, "Case 12 En uke i Fjordvik");
  fs.renameSync(uke, `${uke}-flyttet`);
  const r3 = await api("POST", "/kurs/caser/12-adm-uke/apne");
  assert.deepEqual([r3.status, r3.data.kode, r3.data.feil], [409, "casemappe-mangler", "Fant ikke casemappen. Start casen på nytt fra modulen."]);
  fs.renameSync(`${uke}-flyttet`, uke);
});

test("«Åpne mappen» i skrivebordsappen: broen fra filvisning viser LESMEG.md i mappen, og uten svar åpner serveren selv", { skip: !UNIX }, async () => {
  // En barneprosess med IPC er serveren i appen (LEIV_SKRIVEBORD=1). Testen spiller hovedprosessen.
  const skript = path.join(rot, "apne-i-appen.mts");
  fs.writeFileSync(
    skript,
    `const kc = await import(${JSON.stringify(new URL("../src/kurscaser.ts", import.meta.url).href)});\n` +
      `try { await kc.apneCasemappe(process.argv[2] === "laer" ? null : process.argv[2]); process.send({ ferdig: true }); }\n` +
      `catch (e) { process.send({ ferdig: false, feil: String(e) }); }\n` +
      `process.disconnect();\n`,
  );
  const kjor = (id: string, svar: boolean | null) =>
    new Promise<{ meldinger: any[]; ferdig: any }>((resolve, reject) => {
      const meldinger: any[] = [];
      const barn = fork(skript, [id], { execArgv: ["--import", "tsx"], env: { ...process.env, LEIV_SKRIVEBORD: "1" }, stdio: ["ignore", "ignore", "inherit", "ipc"] });
      barn.on("message", (m: any) => {
        if (m.type === "apne-fil") {
          meldinger.push(m);
          if (svar !== null) barn.send({ type: "apne-fil-svar", id: m.id, ok: svar });
        } else if ("ferdig" in m) resolve({ meldinger, ferdig: m });
      });
      barn.on("error", reject);
    });
  fs.rmSync(apnelogg, { force: true });
  const ok = await kjor("04-adm-anonymiser", true);
  assert.deepEqual(ok.ferdig, { ferdig: true });
  assert.equal(ok.meldinger.length, 1);
  assert.equal(ok.meldinger[0].sti, path.join(LAER, "Case 04 Anonymiser adm", "LESMEG.md"));
  assert.equal(ok.meldinger[0].handling, "vis-i-mappe");
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(apnet(), [], "appen åpnet mappen, så serveren gjør det ikke");
  // Appen sier nei (for eksempel en eldre app): serveren åpner mappen selv.
  const nei = await kjor("laer", false);
  assert.deepEqual(nei.ferdig, { ferdig: true });
  assert.equal(nei.meldinger[0].sti, path.join(LAER, "LESMEG.md"));
  assert.deepEqual(await ventPaApning(1), [[LAER]]);
  // Appen svarer ikke (meldingen er ukjent for den): etter fristen åpner serveren mappen selv.
  fs.rmSync(apnelogg, { force: true });
  const t = performance.now();
  const stille = await kjor("12-adm-uke", null);
  assert.deepEqual(stille.ferdig, { ferdig: true });
  assert.ok(performance.now() - t >= 1_400);
  assert.deepEqual(await ventPaApning(1), [[path.join(LAER, "Case 12 En uke i Fjordvik")]]);
});

test("rutene godtar ikke en sti fra klienten", async () => {
  const annet = path.join(rot, "fra-klienten");
  fs.mkdirSync(annet);
  const r = await api("POST", "/kurs/laermappe", { sti: annet, mappe: annet, laer: annet });
  assert.equal(r.status, 200);
  assert.equal(r.data.laermappe.sti, LAER);
  assert.deepEqual(fs.readdirSync(annet), []);
  const t = await api("POST", "/kurs/caser/04-fu-anonymiser/tilbakestill", { sti: annet, arkiv: annet });
  assert.equal(t.status, 200);
  assert.ok(t.data.arkiv.startsWith(path.join(LAER, "Arkiv")));
  assert.deepEqual(fs.readdirSync(annet), []);
});

test("en snarvei inne i casemappen følges ikke, og filen bak er uendret", { skip: !UNIX }, async () => {
  const hemmelig = path.join(rot, "hemmelig.txt");
  fs.writeFileSync(hemmelig, "hemmelig\n");
  const mappe = path.join(LAER, "Case 04 Anonymiser fu");
  const kopi = path.join(mappe, "kilde", "intervju.txt");
  fs.rmSync(kopi);
  fs.symlinkSync(hemmelig, kopi);
  const s = (await api("GET", "/kurs/caser/04-fu-anonymiser")).data;
  assert.equal(s.status, "endret");
  assert.deepEqual(s.filer[0], { navn: "intervju.txt", storrelse: fs.statSync(path.join(kurs, "caser", "04-fu-anonymiser", "filer", "intervju.txt")).size, finnes: false, endret: false });
  // Ny kopiering rører ikke casemappen, og tilbakestillingen flytter snarveien, ikke filen bak.
  await api("POST", "/kurs/laermappe", { caser: ["04-fu-anonymiser"] });
  const t = await api("POST", "/kurs/caser/04-fu-anonymiser/tilbakestill");
  assert.equal(t.status, 200);
  assert.ok(fs.lstatSync(path.join(t.data.arkiv, "kilde", "intervju.txt")).isSymbolicLink());
  assert.equal(fs.readFileSync(hemmelig, "utf8"), "hemmelig\n");
  assert.ok(fs.lstatSync(kopi).isFile());
  // En casemappe som er en snarvei til en annen mappe: hoppes over, og ingenting skrives der.
  const utenfor = path.join(rot, "utenfor");
  fs.mkdirSync(utenfor);
  const adm = path.join(LAER, "Case 04 Anonymiser adm");
  fs.renameSync(adm, `${adm}-ekte`);
  fs.symlinkSync(utenfor, adm);
  const r = await api("POST", "/kurs/laermappe", {});
  assert.deepEqual(r.data.hoppet, [{ sti: "Case 04 Anonymiser adm", grunn: "snarvei" }]);
  assert.ok(!r.data.fantes.includes("04-adm-anonymiser"));
  assert.deepEqual(fs.readdirSync(utenfor), []);
  assert.equal((await api("GET", "/kurs/caser/04-adm-anonymiser")).data.status, "mangler");
  assert.equal((await api("POST", "/kurs/caser/04-adm-anonymiser/apne")).data.kode, "casemappe-mangler");
  fs.rmSync(adm);
  fs.renameSync(`${adm}-ekte`, adm);
});

test("Tilbakestill flytter aldri inn i en snarvei som heter Arkiv: da brukes «Arkiv 2»", { skip: !UNIX }, async () => {
  const arkiv = path.join(LAER, "Arkiv");
  const annet = path.join(rot, "arkiv-utenfor");
  fs.mkdirSync(annet);
  fs.renameSync(arkiv, `${arkiv}-ekte`);
  fs.symlinkSync(annet, arkiv);
  const r = await api("POST", "/kurs/caser/01-forste-case/tilbakestill");
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(path.dirname(r.data.arkiv), path.join(LAER, "Arkiv 2"));
  assert.deepEqual(fs.readdirSync(annet), []);
  fs.rmSync(arkiv);
  fs.renameSync(`${arkiv}-ekte`, arkiv);
});

test("Lær-mappen avvises i datamappen, i ~/.ssh, i en skjult mappe, i PAKKEROT og når Lær er en snarvei eller fil", async () => {
  const forsok = async (forelder: unknown) => {
    const r = await api("POST", "/kurs/laermappe", { forelder });
    assert.equal((laermappeIFil() as { sti: string }).sti, LAER, "et avvist valg endrer ingenting");
    return [r.status, r.data.kode];
  };
  fs.mkdirSync(path.join(hjem, "okter"), { recursive: true });
  fs.mkdirSync(path.join(rot, ".ssh"), { recursive: true });
  fs.mkdirSync(path.join(rot, ".skjult"));
  fs.mkdirSync(path.join(rot, "snarvei-her"));
  fs.mkdirSync(path.join(rot, "fil-her"));
  fs.writeFileSync(path.join(rot, "fil-her", "Lær"), "");
  fs.writeFileSync(path.join(rot, "en-fil"), "");
  assert.deepEqual(await forsok(hjem), [400, "datamappe"]);
  assert.deepEqual(await forsok(path.join(hjem, "okter")), [400, "datamappe"]);
  assert.deepEqual(await forsok(path.join(rot, ".ssh")), [400, "sperret"]);
  assert.deepEqual(await forsok(path.join(rot, ".skjult")), [400, "skjult"]);
  assert.deepEqual(await forsok(pakke), [400, "pakkerot"]);
  assert.deepEqual(await forsok(kurs), [400, "pakkerot"]);
  assert.deepEqual(await forsok(path.join(rot, "fil-her")), [400, "snarvei"]);
  assert.deepEqual(await forsok(path.join(rot, "finnes-ikke")), [400, "forelder-mangler"]);
  assert.deepEqual(await forsok("relativ/sti"), [400, "forelder-mangler"]);
  assert.deepEqual(await forsok(42), [400, "forelder-mangler"]);
  assert.deepEqual(await forsok(path.join(rot, "en-fil")), [400, "ikke-mappe"]);
  if (UNIX) {
    fs.symlinkSync(path.join(rot, "utenfor"), path.join(rot, "snarvei-her", "Lær"));
    assert.deepEqual(await forsok(path.join(rot, "snarvei-her")), [400, "snarvei"]);
  }
  const r = await api("POST", "/kurs/laermappe", { forelder: path.join(rot, "finnes-ikke") });
  assert.equal(r.data.feil, `Fant ikke mappen ${path.join(rot, "finnes-ikke")}. Velg et annet sted.`);
  assert.equal(r.data.sti, path.join(rot, "finnes-ikke"));
});

test("{ forelder } velger <forelder>/Lær (en snarvei til forelderen er greit), og den gamle blir liggende", async () => {
  const dokumenter = path.join(rot, "Dokumenter");
  fs.mkdirSync(dokumenter);
  let forelder = dokumenter;
  if (UNIX) {
    forelder = path.join(rot, "lenke-til-dokumenter");
    fs.symlinkSync(dokumenter, forelder);
  }
  const r = await api("POST", "/kurs/laermappe", { forelder });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const ny = path.join(dokumenter, "Lær");
  assert.deepEqual(r.data.laermappe, { valgt: true, sti: ny, finnes: true, antall: 3 });
  assert.deepEqual(r.data.laget, ["01-forste-case", "04-adm-anonymiser", "12-adm-uke"]);
  const l = laermappeIFil() as { sti: string; caser: Record<string, unknown> };
  assert.equal(l.sti, ny, "den ekte stien lagres");
  assert.deepEqual(Object.keys(l.caser).sort(), ["01-forste-case", "04-adm-anonymiser", "12-adm-uke"]);
  assert.ok(fs.existsSync(path.join(LAER, "Case 01 Forste case")), "den gamle Lær-mappen står");
  // Tilbake til den første.
  assert.equal((await api("POST", "/kurs/laermappe", { forelder: path.join(rot, "Leiv") })).data.laermappe.sti, LAER);
});

test("Valgt, men borte: {} gir 409 mangler med sti, og { gjenopprett: true } lager den på nytt", async () => {
  fs.renameSync(LAER, path.join(rot, "Leiv", "Lær-flyttet"));
  const r = await api("GET", "/kurs");
  assert.deepEqual(r.data.laermappe, { valgt: true, sti: LAER, finnes: false, antall: 0 });
  const m = await api("POST", "/kurs/laermappe", {});
  assert.deepEqual([m.status, m.data.kode, m.data.sti, m.data.feil], [409, "mangler", LAER, `${LAER} finnes ikke lenger.`]);
  assert.equal((await api("POST", "/kurs/laermappe/apne")).data.kode, "mangler");
  assert.equal((await api("POST", "/kurs/caser/01-forste-case/tilbakestill")).data.kode, "mangler");
  assert.equal((await api("GET", "/kurs/caser/01-forste-case")).data.status, "mangler");
  const g = await api("POST", "/kurs/laermappe", { gjenopprett: true });
  assert.equal(g.status, 200);
  assert.deepEqual(g.data.laget, ["01-forste-case", "04-adm-anonymiser", "12-adm-uke"]);
  assert.equal(fs.readFileSync(path.join(LAER, "Case 01 Forste case", "kilde", "notat.md"), "utf8"), NOTAT);
});

test("Lær byttet ut med en snarvei etter valget: kopiering, tilbakestilling og åpning avvises", { skip: !UNIX }, async () => {
  const ekteLaer = path.join(rot, "Lær-ekte");
  fs.renameSync(LAER, ekteLaer);
  fs.symlinkSync(ekteLaer, LAER);
  const foer = innhold(ekteLaer);
  for (const [metode, sti] of [
    ["POST", "/kurs/laermappe"],
    ["POST", "/kurs/caser/01-forste-case/tilbakestill"],
    ["POST", "/kurs/caser/01-forste-case/apne"],
    ["POST", "/kurs/laermappe/apne"],
  ] as const) {
    const r = await api(metode, sti, {});
    assert.deepEqual([r.status, r.data.kode], [400, "snarvei"], sti);
  }
  // En samtale i casen bruker casemappen som arbeidsmappe: avvist på samme måte (del 2-kontrollen).
  const okt = await api("POST", "/okter", { kurscase: { id: "01-forste-case" } });
  assert.deepEqual([okt.status, okt.data.kode], [400, "snarvei"], "POST /okter med case");
  // Grensesnittet sender casemappen fra forsiden som arbeidsmappe. Den kontrolleres på samme måte.
  const casemappen = path.join(LAER, "Case 01 Forste case");
  const medMappe = await api("POST", "/okter", { kurscase: { id: "01-forste-case" }, arbeidsmappe: casemappen });
  assert.deepEqual([medMappe.status, medMappe.data.kode], [400, "snarvei"], "POST /okter med case og arbeidsmappe");
  assert.deepEqual(innhold(ekteLaer), foer);
  assert.equal((await api("GET", "/kurs/caser/01-forste-case")).data.status, "mangler");
  fs.rmSync(LAER);
  fs.renameSync(ekteLaer, LAER);
  // En mappe over Lær er byttet ut med en snarvei: Lær er fortsatt en ekte mappe, men på et annet sted.
  const leiv = path.join(rot, "Leiv");
  fs.renameSync(leiv, path.join(rot, "Leiv-ekte"));
  fs.symlinkSync(path.join(rot, "Leiv-ekte"), leiv);
  assert.deepEqual([(await api("POST", "/kurs/laermappe", {})).data.kode, (await api("POST", "/kurs/laermappe/apne")).data.kode], ["snarvei", "snarvei"]);
  assert.equal((await api("POST", "/okter", { kurscase: { id: "01-forste-case" }, arbeidsmappe: casemappen })).data.kode, "snarvei");
  fs.rmSync(leiv);
  fs.renameSync(path.join(rot, "Leiv-ekte"), leiv);
  assert.equal((await api("POST", "/kurs/laermappe", {})).status, 200);
});

/* ---------- Samtaler i casen (4.11), fremdriften (4.9) og @-søket (4.13) ---------- */

test("forberedCaseokt: «Spør først», tittelen, casemappen og feilene", () => {
  const ok = kc.forberedCaseokt({ id: "12-adm-uke", del: 2 }, undefined);
  assert.deepEqual(ok, { kurscase: { id: "12-adm-uke", del: 2 }, arbeidsmappe: path.join(LAER, "Case 12 En uke i Fjordvik"), tilgang: "spor-forst", tittel: "Case · En uke i Fjordvik · Del 2" });
  assert.equal(kc.forberedCaseokt({ id: "01-forste-case" }, rot).arbeidsmappe, rot, "en arbeidsmappe som finnes, brukes");
  assert.equal(kc.forberedCaseokt({ id: "01-forste-case" }, path.join(rot, "borte")).arbeidsmappe, path.join(LAER, "Case 01 Forste case"));
  const kode = (kurscase: unknown) => {
    try {
      kc.forberedCaseokt(kurscase, undefined);
      return "ok";
    } catch (e) {
      return e instanceof kc.Laermappefeil ? `${e.status} ${e.kode} ${e.message}` : String(e);
    }
  };
  assert.equal(kode({ id: "finnes-ikke" }), "400 ukjent-case Fant ikke casen.");
  assert.equal(kode({ id: "03-ugyldig" }), "400 ukjent-case Fant ikke casen.");
  assert.equal(kode("01-forste-case"), "400 ukjent-case Fant ikke casen.");
  assert.equal(kode({ id: "12-adm-uke" }), "400 ukjent-del Fant ikke delen av casen.");
  assert.equal(kode({ id: "12-adm-uke", del: 3 }), "400 ukjent-del Fant ikke delen av casen.");
  assert.equal(kode({ id: "12-adm-uke", del: 1.5 }), "400 ukjent-del Fant ikke delen av casen.");
  assert.equal(kode({ id: "01-forste-case", del: 1 }), "400 ukjent-del Fant ikke delen av casen.");
  assert.equal(kode({ id: "04-adm-anonymiser" }), "ok");
  const adm = path.join(LAER, "Case 04 Anonymiser adm");
  fs.renameSync(adm, `${adm}-x`);
  assert.equal(kode({ id: "04-adm-anonymiser" }), "409 casemappe-mangler Fant ikke casemappen. Start casen på nytt fra modulen.");
  fs.renameSync(`${adm}-x`, adm);
});

test("merkCaseProvd: «Prøvd» etter første svar, «forbedret» etter svar nummer to, og delene for seg", () => {
  const bruker = (tekst: string) => ({ rolle: "bruker" as const, blokker: [{ type: "tekst" as const, tekst }], tid: new Date().toISOString() });
  const svar = { rolle: "assistent" as const, blokker: [{ type: "tekst" as const, tekst: "Ferdig." }], tid: new Date().toISOString() };
  const verktoyresultat = { rolle: "bruker" as const, blokker: [{ type: "verktoyresultat" as const, id: "1", innhold: "ok" }], tid: new Date().toISOString() };
  kc.merkCaseProvd({ id: "okt-0", meldinger: [bruker("Hei"), svar] });
  assert.deepEqual(kc.lesCasefremdrift(), {}, "uten kurscase merkes ingenting");
  kc.merkCaseProvd({ id: "okt-1", meldinger: [bruker("Oppdraget"), svar], kurscase: { id: "01-forste-case" }, feil: { melding: "Feil", tid: "" } });
  assert.deepEqual(kc.lesCasefremdrift(), {}, "en tur med feil merkes ikke");
  kc.merkCaseProvd({ id: "okt-1", meldinger: [bruker("Oppdraget"), verktoyresultat, svar], kurscase: { id: "01-forste-case" } });
  const f1 = kc.lesCasefremdrift()["01-forste-case"]!;
  assert.ok(f1.provd && !f1.forbedret);
  assert.equal(f1.samtale, "okt-1");
  // En melding uten ferdig svar (feil eller Stopp) teller ikke.
  const stoppet = { ...svar, avbrutt: true as const };
  kc.merkCaseProvd({ id: "okt-2", meldinger: [bruker("Feilet"), bruker("Stoppet"), stoppet, bruker("Oppdraget"), svar], kurscase: { id: "01-forste-case" } });
  assert.equal(kc.lesCasefremdrift()["01-forste-case"]!.forbedret, undefined);
  kc.merkCaseProvd({ id: "okt-2", meldinger: [bruker("Oppdraget"), svar, bruker("Forbedring"), svar], kurscase: { id: "01-forste-case" } });
  const f2 = kc.lesCasefremdrift()["01-forste-case"]!;
  assert.equal(f2.provd, f1.provd, "provd er første gang");
  assert.ok(f2.forbedret);
  assert.equal(f2.samtale, "okt-2");
  kc.merkCaseProvd({ id: "okt-3", meldinger: [bruker("Del 2"), svar], kurscase: { id: "12-adm-uke", del: 2 } });
  const uke = kc.lesCasefremdrift()["12-adm-uke"]!;
  assert.deepEqual(Object.keys(uke), ["deler"]);
  assert.equal(uke.deler!["2"]!.samtale, "okt-3");
  assert.ok(uke.deler!["2"]!.provd && !uke.deler!["2"]!.forbedret);
  assert.ok(fs.existsSync(stier.kurscaser));
});

test("Fremdriften står i GET /kurs og i casen, og blir stående når Lær-mappen er borte", async () => {
  const k = await api("GET", "/kurs");
  assert.equal(k.data.casefremdrift["01-forste-case"].samtale, "okt-2");
  assert.equal((await api("GET", "/kurs/caser/12-adm-uke")).data.fremdrift.deler["2"].samtale, "okt-3");
  fs.renameSync(LAER, `${LAER}-borte`);
  assert.equal((await api("GET", "/kurs")).data.casefremdrift["01-forste-case"].samtale, "okt-2");
  fs.renameSync(`${LAER}-borte`, LAER);
});

test("laermappeUtelat gir Lær-mappen bare når den ligger inne i arbeidsmappen", () => {
  assert.deepEqual(kc.laermappeUtelat(path.join(rot, "Leiv")), [LAER]);
  assert.deepEqual(kc.laermappeUtelat(rot), [LAER]);
  assert.deepEqual(kc.laermappeUtelat(LAER), []);
  assert.deepEqual(kc.laermappeUtelat(path.join(LAER, "Case 01 Forste case")), []);
  assert.deepEqual(kc.laermappeUtelat(path.join(rot, "Dokumenter")), []);
});

test("listFiler hopper over Lær-mappen inne i arbeidsmappen, og GET /filer sender den", async () => {
  const { listFiler } = await import("../src/kontekst.ts");
  const leivmappe = path.join(rot, "Leiv");
  fs.writeFileSync(path.join(leivmappe, "egen-fil.md"), "x\n");
  const alle = listFiler(leivmappe, "", 1000).map((f) => f.sti);
  assert.ok(alle.some((s) => s.startsWith("Lær/")), "uten utelat er Lær med");
  const utenLaer = listFiler(leivmappe, "", 1000, [LAER]).map((f) => f.sti);
  assert.ok(utenLaer.includes("egen-fil.md"));
  assert.ok(!utenLaer.some((s) => s.startsWith("Lær/")), utenLaer.join(", "));
  const r = await api("GET", `/filer?mappe=${encodeURIComponent(leivmappe)}&maks=1000`);
  const viaServer: string[] = r.data.filer.map((f: { sti: string }) => f.sti);
  assert.ok(viaServer.includes("egen-fil.md"));
  assert.ok(!viaServer.some((s) => s.startsWith("Lær/")), viaServer.join(", "));
  // Den ekte stien teller: Lær oppgitt gjennom en snarvei hoppes også over, og en annen mappe som heter Lær, er med.
  fs.mkdirSync(path.join(leivmappe, "Prosjekt", "Lær"), { recursive: true });
  fs.writeFileSync(path.join(leivmappe, "Prosjekt", "Lær", "notat.md"), "x\n");
  try {
    if (UNIX) {
      fs.symlinkSync(LAER, path.join(rot, "lenke-til-laer"));
      const viaLenke = listFiler(leivmappe, "", 1000, [path.join(rot, "lenke-til-laer")]).map((f) => f.sti);
      assert.ok(!viaLenke.some((s) => s.startsWith("Lær/")), viaLenke.join(", "));
    }
    const medAnnen = listFiler(leivmappe, "", 1000, [LAER]).map((f) => f.sti);
    assert.ok(medAnnen.includes("Prosjekt/Lær/notat.md"), medAnnen.join(", "));
  } finally {
    fs.rmSync(path.join(leivmappe, "Prosjekt"), { recursive: true, force: true });
    fs.rmSync(path.join(rot, "lenke-til-laer"), { force: true });
  }
  // Arbeidsmappen er en casemappe: filene er med.
  const casefiler = listFiler(path.join(LAER, "Case 01 Forste case"), "", 1000).map((f) => f.sti).sort();
  assert.deepEqual(casefiler, ["LESMEG.md", "kilde/data/tall.csv", "kilde/notat.md"]);
  const viaRute = await api("GET", `/filer?mappe=${encodeURIComponent(path.join(LAER, "Case 01 Forste case"))}`);
  assert.equal(viaRute.data.filer.length, 3);
});

/* ---------- Ende til ende mot en falsk modell ---------- */

test("gjennom serveren: case-samtalen starter i «Spør først», og fremdriften merkes bare etter en fullført tur", async () => {
  let stoppTreg: () => void = () => {};
  const modell = http.createServer(async (req, res) => {
    let kropp = "";
    for await (const d of req) kropp += d;
    if (req.url?.endsWith("/models")) return res.end(JSON.stringify({ data: [{ id: "testmodell" }] }));
    const b = JSON.parse(kropp) as { messages: { role: string; content: string }[] };
    const siste = String(b.messages.filter((m) => m.role === "user").at(-1)?.content ?? "");
    if (siste.includes("FEIL")) {
      res.writeHead(500, { "content-type": "application/json" });
      return res.end(JSON.stringify({ error: { message: "Modellen feilet." } }));
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    if (siste.includes("TREG")) {
      send({ choices: [{ delta: { content: "Jeg jobber" } }] });
      await new Promise<void>((r) => (stoppTreg = r));
      return res.end();
    }
    send({ choices: [{ delta: { content: "Ferdig." } }] });
    send({ choices: [{ delta: {}, finish_reason: "stop" }] });
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((r) => modell.listen(0, "127.0.0.1", () => r()));
  const port = (modell.address() as net.AddressInfo).port;
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.modeller = [{ id: "testmodell", navn: "Testmodell", type: "openai-kompatibel", modell: "testmodell", baseUrl: `http://127.0.0.1:${port}/v1` }];
    k.standardModell = "testmodell";
    k.tilgang = "full";
  });
  const sendMelding = async (oktId: string, tekst: string, avbryt = false) => {
    const kontroller = new AbortController();
    const r = await fetch(`${leiv.url}/api/okter/${oktId}/melding`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-leiv-token": leiv.token },
      body: JSON.stringify({ tekst }),
      signal: kontroller.signal,
    });
    if (avbryt) {
      await new Promise((r) => setTimeout(r, 300));
      await api("POST", `/okter/${oktId}/avbryt`);
      stoppTreg();
    }
    try {
      await r.text();
    } catch {}
  };
  try {
    const ny = await api("POST", "/okter", { tilgang: "full", kurscase: { id: "04-adm-anonymiser" } });
    assert.equal(ny.status, 200);
    assert.equal(ny.data.tilgang, "spor-forst");
    assert.equal(ny.data.tittel, "Case · Anonymiser en henvendelse");
    assert.equal(ny.data.arbeidsmappe, path.join(LAER, "Case 04 Anonymiser adm"));
    assert.deepEqual(ny.data.kurscase, { id: "04-adm-anonymiser" });
    assert.deepEqual([(await api("POST", "/okter", { kurscase: { id: "finnes-ikke" } })).data.kode], ["ukjent-case"]);
    assert.deepEqual([(await api("POST", "/okter", { kurscase: { id: "12-adm-uke" } })).data.kode], ["ukjent-del"]);

    await sendMelding(ny.data.id, "FEIL nå");
    assert.equal(kc.lesCasefremdrift()["04-adm-anonymiser"], undefined, "ikke etter en feil");
    await sendMelding(ny.data.id, "TREG svar", true);
    assert.equal(kc.lesCasefremdrift()["04-adm-anonymiser"], undefined, "ikke etter Stopp");
    await sendMelding(ny.data.id, "Gjør oppdraget");
    const f = kc.lesCasefremdrift()["04-adm-anonymiser"]!;
    assert.ok(f.provd);
    assert.equal(f.samtale, ny.data.id);
    assert.equal(f.forbedret, undefined, "en feil og et stoppet svar teller ikke som forbedring");
    await sendMelding(ny.data.id, "Forbedre resultatet");
    const f2 = kc.lesCasefremdrift()["04-adm-anonymiser"]!;
    assert.equal(f2.provd, f.provd);
    assert.ok(f2.forbedret, "svar nummer to gir «Prøvd og forbedret»");
    const okt = await api("GET", `/okter/${ny.data.id}`);
    assert.equal(okt.data.tittel, "Case · Anonymiser en henvendelse", "kjorTur beholder case-tittelen");
  } finally {
    stoppTreg();
    modell.closeAllConnections();
    modell.close();
  }
});

test("4.15: kurscase kan ikke endres med PATCH, feil case eller del gir 400, manglende casemappe gir 409, og tilgangen er alltid «Spør først»", async () => {
  oppdaterKonfig((k) => {
    k.tilgang = "full";
  });
  const antallOkter = async () => (await api("GET", "/okter")).data.okter.length as number;
  const for_ = await antallOkter();

  // 400: ukjent case eller del. Ingen samtale lages.
  for (const kurscase of [null, "01-forste-case", {}, { id: "finnes-ikke" }, { id: "../01-forste-case" }, { id: "03-ugyldig" }, { id: "01-forste-case".repeat(5) }]) {
    const r = await api("POST", "/okter", { kurscase });
    assert.equal(r.status, 400, JSON.stringify(kurscase));
    assert.deepEqual(r.data, { feil: "Fant ikke casen.", kode: "ukjent-case" }, JSON.stringify(kurscase));
  }
  for (const kurscase of [{ id: "12-adm-uke" }, { id: "12-adm-uke", del: 0 }, { id: "12-adm-uke", del: 3 }, { id: "12-adm-uke", del: "1" }, { id: "01-forste-case", del: 1 }]) {
    const r = await api("POST", "/okter", { kurscase });
    assert.equal(r.status, 400, JSON.stringify(kurscase));
    assert.deepEqual(r.data, { feil: "Fant ikke delen av casen.", kode: "ukjent-del" }, JSON.stringify(kurscase));
  }

  // 409: casemappen mangler (og arbeidsmappen fra klienten finnes ikke).
  const mappe = path.join(LAER, "Case 01 Forste case");
  fs.renameSync(mappe, `${mappe}-x`);
  try {
    for (const kropp of [{ kurscase: { id: "01-forste-case" } }, { kurscase: { id: "01-forste-case" }, arbeidsmappe: mappe }]) {
      const r = await api("POST", "/okter", kropp);
      assert.equal(r.status, 409);
      assert.deepEqual(r.data, { feil: "Fant ikke casemappen. Start casen på nytt fra modulen.", kode: "casemappe-mangler" });
    }
  } finally {
    fs.renameSync(`${mappe}-x`, mappe);
  }
  assert.equal(await antallOkter(), for_, "ingen samtale lages når casen avvises");

  // «Spør først» uansett kroppen og innstillingen («Full tilgang»), også med prosjekt og valgt arbeidsmappe.
  const uten = await api("POST", "/okter", { kurscase: { id: "12-adm-uke", del: 2 } });
  assert.equal(uten.status, 200);
  assert.equal(uten.data.tilgang, "spor-forst");
  assert.equal(uten.data.tittel, "Case · En uke i Fjordvik · Del 2");
  assert.deepEqual(uten.data.kurscase, { id: "12-adm-uke", del: 2 });
  assert.equal(uten.data.arbeidsmappe, path.join(LAER, "Case 12 En uke i Fjordvik"));
  const prosjekt = await api("POST", "/prosjekter", { navn: "Prosjekt for case", mappe: rot });
  const med = await api("POST", "/okter", { tilgang: "full", tittel: "Annen tittel", arbeidsmappe: mappe, prosjektId: prosjekt.data.id, kurscase: { id: "01-forste-case" } });
  assert.equal(med.status, 200);
  assert.equal(med.data.tilgang, "spor-forst");
  assert.equal(med.data.tittel, "Case · Første case");
  assert.equal(med.data.arbeidsmappe, mappe, "en arbeidsmappe brukeren har valgt, brukes");
  const vanlig = await api("POST", "/okter", {});
  assert.equal(vanlig.data.tilgang, "full", "samtaler uten case følger innstillingen som før");
  assert.equal(vanlig.data.kurscase, undefined);

  // Sidepanelet (GET /okter) har kurscase.
  const liste = (await api("GET", "/okter")).data.okter as { id: string; kurscase?: unknown }[];
  assert.deepEqual(liste.find((o) => o.id === uten.data.id)?.kurscase, { id: "12-adm-uke", del: 2 });
  assert.equal(liste.find((o) => o.id === vanlig.data.id)!.kurscase, undefined);

  // PATCH endrer ikke kurscase, verken i en case-samtale eller i en vanlig samtale.
  const p1 = await api("PATCH", `/okter/${uten.data.id}`, { kurscase: { id: "01-forste-case" }, tittel: "Mitt navn" });
  assert.equal(p1.status, 200);
  assert.deepEqual(p1.data.kurscase, { id: "12-adm-uke", del: 2 });
  assert.equal(p1.data.tittel, "Mitt navn", "tittelen kan brukeren endre");
  const p2 = await api("PATCH", `/okter/${uten.data.id}`, { kurscase: null });
  assert.deepEqual(p2.data.kurscase, { id: "12-adm-uke", del: 2 });
  const p3 = await api("PATCH", `/okter/${vanlig.data.id}`, { kurscase: { id: "01-forste-case" } });
  assert.equal(p3.data.kurscase, undefined);
  assert.deepEqual((await api("GET", `/okter/${uten.data.id}`)).data.kurscase, { id: "12-adm-uke", del: 2 }, "lagret uendret");
  assert.equal((await api("GET", `/okter/${vanlig.data.id}`)).data.kurscase, undefined);
});

/* ---------- Ytelse ---------- */

test("GET /api/kurs holder seg godt under 20 ms (median av 20 kall), og statusen for én case under 200 ms", async () => {
  const tider: number[] = [];
  for (let i = 0; i < 20; i++) {
    const t = performance.now();
    await api("GET", "/kurs");
    tider.push(performance.now() - t);
  }
  tider.sort((a, b) => a - b);
  const median = tider[10]!;
  const t = performance.now();
  await api("GET", "/kurs/caser/12-adm-uke");
  const status = performance.now() - t;
  console.log(`GET /api/kurs: median ${median.toFixed(1)} ms. GET /api/kurs/caser/12-adm-uke: ${status.toFixed(1)} ms.`);
  assert.ok(median < 20, `median ${median} ms`);
  assert.ok(status < 200, `${status} ms`);
});
