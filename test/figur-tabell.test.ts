/**
 * Lesing av tabeller: norske tall, desimaltegn per kolonne, SSB-tegnene,
 * Windows-1252, overskrift etter tittellinje, typene, sammendraget, gruppering og filter, Excel med og uten overskrift,
 * ods, grensene og zip-bomber, og «__proto__» som kolonnenavn.
 *
 * tabell.ts kjøres bare i figurbarnet. Her testes den direkte (testprosessen er ikke serveren).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import * as XLSX from "xlsx";

const { lesTabell, tolkTall, tolkDato, grupper, sjekkZip, TABELLTEKST, TABELLGRENSER } = await import("../src/figur/tabell.ts");
const { Figurfeil } = await import("../src/figur/spes.ts");

const csv = (tekst: string) => new TextEncoder().encode(tekst);

test("norske tall: tusenskille med mellomrom, desimalkomma, minus, prosent og kroner", () => {
  const t = (s: string, d: "," | "." = ",") => tolkTall(s, d)?.verdi;
  assert.equal(t("1 234,5"), 1234.5);
  assert.equal(t("1 234 567"), 1234567);
  assert.equal(t("1 234"), 1234);
  assert.equal(t("1.234,5"), 1234.5);
  assert.equal(t("12 %"), 12);
  assert.equal(t("kr 1 200"), 1200);
  assert.equal(t("1 200 kr"), 1200);
  assert.equal(t("NOK 50"), 50);
  assert.equal(t("−3"), -3);
  assert.equal(t("–3,5"), -3.5);
  assert.equal(t("-0,25"), -0.25);
  assert.equal(t("12.5", "."), 12.5);
  assert.equal(t("12 34"), undefined, "ikke grupper på tre");
  assert.equal(t("abc"), undefined);
  assert.equal(t("1,2,3"), undefined);
  assert.equal(tolkTall("2933,0")?.desimaler, 1);
  assert.equal(tolkDato("31.12.2025"), "2025-12-31");
  assert.equal(tolkDato("2025-02-30"), null);
});

test("desimaltegnet bestemmes per kolonne, og SSB-tegnene er tomme celler", () => {
  const t = lesTabell("x.csv", csv("a;b;c\n1,5;12.5;1.234\n2;3.25;2.000\n..;:;-\n"));
  const [a, b, c] = t.sammendrag.kolonner;
  assert.equal(a!.type, "tall");
  assert.equal(a!.sum, 3.5);
  assert.equal(a!.tomme, 1);
  assert.equal(b!.sum, 15.75, "punktum som desimaltegn i b");
  assert.equal(c!.sum, 3234, "bare «1.234» (tre sifre etter punktum): komma er desimaltegnet, og punktum tusenskille");
  assert.equal(t.sammendrag.skilletegn, ";");
  assert.ok(t.sammendrag.merknader.includes(TABELLTEKST.ssb(3)));
});

test("Windows-1252, overskrift etter tittellinje, like og tomme overskrifter", () => {
  const latin = Buffer.from("07459: Befolkning, etter region og år\n\nregion;år;;region\nØstfold;2024;1;2\n", "latin1");
  const t = lesTabell("befolkning.csv", latin);
  assert.deepEqual(t.sammendrag.overskrifter, ["region", "år", "kolonne 3", "region (2)"]);
  assert.ok(t.sammendrag.merknader.includes(TABELLTEKST.windows));
  assert.ok(t.sammendrag.merknader.includes(TABELLTEKST.hoppetOver("07459: Befolkning, etter region og år")));
  assert.equal(t.rader[0]!.region, "Østfold");
  assert.equal(t.sammendrag.kolonner[1]!.type, "arstall");
  // UTF-8 med BOM og komma som skilletegn.
  const u = lesTabell("x.csv", csv("﻿navn,beløp\nÅse,\"1 200,50\"\n"));
  assert.deepEqual(u.sammendrag.overskrifter, ["navn", "beløp"]);
  assert.equal(u.sammendrag.kolonner[1]!.sum, 1200.5);
});

test("typer: årstall, dato, tekst og tom, og sammendraget", () => {
  const t = lesTabell("x.tsv", csv("årstall\tdato\tnavn\ttom\tbeløp\n2019\t31.12.2025\tA\t\t1\n2020\t2024-01-01\tB\t\t2\n2021\t01.06.2025\tA\t\t6\n"));
  const k = Object.fromEntries(t.sammendrag.kolonner.map((c) => [c.navn, c]));
  assert.equal(k.årstall!.type, "arstall");
  assert.equal(k.årstall!.sum, undefined, "ingen sum for årstall");
  assert.equal(k.årstall!.min, 2019);
  assert.equal(k.dato!.type, "dato");
  assert.equal(k.dato!.min, "2024-01-01");
  assert.equal(k.dato!.maks, "2025-12-31");
  assert.equal(k.navn!.unike, 2);
  assert.equal(k.tom!.type, "tom");
  assert.equal(k.beløp!.median, 2);
  assert.equal(k.beløp!.snitt, 3);
  assert.equal(t.sammendrag.skilletegn, "\t");
  assert.equal(t.rader[0]!.årstall, "2019", "årstall er tekst i radene, så 2019 aldri blir «2 019»");
});

test("filter og gruppering", () => {
  const data = csv("avdeling;kvartal;fravær\nHelse;K1;9,8\nHelse;K2;8,2\nSkole;K1;4,1\nSkole;K2;5,0\nTeknisk;K1;3,1\n");
  const f = lesTabell("s.csv", data, { filter: { tekst: "HELSE" }, medRader: true });
  assert.equal(f.sammendrag.rader, 5);
  assert.equal(f.sammendrag.passer, 2);
  assert.equal(f.sammendrag.kolonner[2]!.sum, 18);
  assert.deepEqual(f.sammendrag.utdrag, [["Helse", "K1", "9,8"], ["Helse", "K2", "8,2"]]);
  const k = lesTabell("s.csv", data, { filter: { tekst: "k1", kolonne: "kvartal" } });
  assert.equal(k.sammendrag.passer, 3);
  const t = lesTabell("s.csv", data);
  const g = grupper(t, "avdeling", "fravær", "sum", "s.csv");
  assert.deepEqual(g.grupper.map((x) => x.navn), ["Helse", "Skole", "Teknisk"]);
  assert.equal(g.grupper[0]!.verdi, 18);
  assert.deepEqual(grupper(t, "kvartal", undefined, undefined, "s.csv").grupper, [{ navn: "K1", verdi: 3 }, { navn: "K2", verdi: 2 }]);
  assert.throws(() => grupper(t, "avdeling", "kvartal", "sum", "s.csv"), /har ikke tall/);
  assert.throws(() => grupper(t, "finnes", undefined, undefined, "s.csv"), /Kolonnen «finnes» finnes ikke i s\.csv/);
});

test("Excel med og uten overskrift, flere ark og ods", () => {
  const bok = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(bok, XLSX.utils.aoa_to_sheet([["år", "folketall"], [2024, 5_550_203], [2025, 5_594_340]]), "Ark1");
  XLSX.utils.book_append_sheet(bok, XLSX.utils.aoa_to_sheet([[1, 2], [3, 4]]), "Tall");
  const xlsx = XLSX.write(bok, { type: "buffer", bookType: "xlsx" }) as Buffer;
  const t = lesTabell("befolkning.xlsx", xlsx);
  assert.equal(t.sammendrag.ark, "Ark1");
  assert.deepEqual(t.sammendrag.arknavn, ["Ark1", "Tall"]);
  assert.deepEqual(t.sammendrag.overskrifter, ["år", "folketall"]);
  assert.equal(t.sammendrag.kolonner[1]!.sum, 11_144_543);
  const uten = lesTabell("befolkning.xlsx", xlsx, { ark: "Tall" });
  assert.deepEqual(uten.sammendrag.overskrifter, ["A", "B"], "kolonnebokstavene når første rad ikke er tekst");
  assert.equal(uten.sammendrag.rader, 2);
  const tvunget = lesTabell("befolkning.xlsx", xlsx, { ark: "Tall", overskrift: true });
  assert.deepEqual(tvunget.sammendrag.overskrifter, ["1", "2"]);
  assert.throws(() => lesTabell("befolkning.xlsx", xlsx, { ark: "Finnes" }), { message: TABELLTEKST.f20("Finnes", ["Ark1", "Tall"]) });
  const ods = XLSX.write(bok, { type: "buffer", bookType: "ods" }) as Buffer;
  assert.equal(lesTabell("befolkning.ods", ods).sammendrag.kolonner[1]!.sum, 11_144_543);
});

test("grensene: filtype, 25 MB, 200 000 rader, 500 kolonner og 10 000 tegn per celle", () => {
  assert.throws(() => lesTabell("notat.docx", csv("x")), { message: TABELLTEKST.f18("notat.docx") });
  assert.throws(() => lesTabell("stor.csv", new Uint8Array(TABELLGRENSER.bytes + 1)), { message: TABELLTEKST.f19Storrelse });
  const mange = `a;b\n${"1;2\n".repeat(200_001)}`;
  assert.throws(() => lesTabell("mange.csv", csv(mange)), { message: TABELLTEKST.f19Rader });
  const bred = lesTabell("bred.csv", csv(`${Array.from({ length: 600 }, (_, i) => `k${i}`).join(";")}\n${Array(600).fill("1").join(";")}\n`));
  assert.equal(bred.sammendrag.overskrifter.length, 500);
  const lang = lesTabell("lang.csv", csv(`a;b\n${"x".repeat(20_000)};1\n`));
  assert.equal(String(lang.rader[0]!.a).length, 10_000);
  assert.ok(String(lang.rader[0]!.a).endsWith("…"));
});

test("en zip-bombe stoppes før SheetJS leser den", () => {
  // Én oppføring som oppgir 1 kB, men pakkes ut til 60 MB.
  const innhold = zlib.deflateRawSync(Buffer.alloc(60 * 1024 * 1024));
  const navn = Buffer.from("xl/worksheets/sheet1.xml");
  const lokal = Buffer.alloc(30);
  lokal.writeUInt32LE(0x04034b50, 0);
  lokal.writeUInt16LE(8, 8);
  lokal.writeUInt32LE(innhold.length, 18);
  lokal.writeUInt32LE(1024, 22);
  lokal.writeUInt16LE(navn.length, 26);
  const sentral = Buffer.alloc(46);
  sentral.writeUInt32LE(0x02014b50, 0);
  sentral.writeUInt16LE(8, 10);
  sentral.writeUInt32LE(innhold.length, 20);
  sentral.writeUInt32LE(1024, 24);
  sentral.writeUInt16LE(navn.length, 28);
  sentral.writeUInt32LE(0, 42);
  const start = 30 + navn.length + innhold.length;
  const slutt = Buffer.alloc(22);
  slutt.writeUInt32LE(0x06054b50, 0);
  slutt.writeUInt16LE(1, 10);
  slutt.writeUInt32LE(46 + navn.length, 12);
  slutt.writeUInt32LE(start, 16);
  const bombe = Buffer.concat([lokal, navn, innhold, sentral, navn, slutt]);
  assert.throws(() => sjekkZip(bombe), (e: unknown) => e instanceof Figurfeil && e.message === TABELLTEKST.odelagt);
  assert.throws(() => lesTabell("bombe.xlsx", bombe), { message: TABELLTEKST.odelagt });
});

test("«__proto__» og «constructor» som kolonnenavn endrer ingen prototyper", () => {
  const t = lesTabell("x.csv", csv("__proto__;constructor;verdi\nforurenset;x;1\n"));
  assert.deepEqual(t.sammendrag.overskrifter, ["__proto__", "constructor", "verdi"]);
  assert.equal(({} as Record<string, unknown>).forurenset, undefined);
  assert.equal(Object.getPrototypeOf(t.rader[0]), null, "radene har ingen prototype");
  assert.equal(t.rader[0]!.__proto__, "forurenset");
  assert.equal(grupper(t, "__proto__", "verdi", "sum", "x.csv").grupper[0]!.navn, "forurenset");
});

/* ---------- Numre som ikke er mengder ---------- */

/** Et gyldig fødselsnummer for en dato «DDMMÅÅ» (kontrollsifrene regnes ut). */
function fodselsnummer(dato: string): string {
  for (let i = 100; i < 1000; i++) {
    const d = [...`${dato}${i}`].map(Number);
    const k = (v: number[]) => {
      const r = 11 - (v.reduce((s, x, j) => s + x * d[j]!, 0) % 11);
      return r === 11 ? 0 : r;
    };
    const k1 = k([3, 7, 6, 1, 8, 9, 4, 5, 2]);
    if (k1 === 10) continue;
    d.push(k1);
    const k2 = k([5, 4, 3, 2, 7, 6, 5, 4, 3, 2]);
    if (k2 === 10) continue;
    return `${dato}${i}${k1}${k2}`;
  }
  throw new Error("fant ikke");
}

test("fødselsnumre er tekst: ingen sum eller snitt, og nullen først står", async () => {
  const numre = [fodselsnummer("310299"), fodselsnummer("010203"), fodselsnummer("150387")];
  const t = lesTabell("elever.csv", csv(`Navn;Nummer;Poeng\nAda;${numre[0]};12\nBo;${numre[1]};7\nCi;${numre[2]};9\n`), { medRader: true });
  const k = t.sammendrag.kolonner.find((c) => c.navn === "Nummer")!;
  assert.equal(k.type, "tekst");
  assert.equal(k.sum, undefined);
  assert.equal(k.snitt, undefined);
  assert.equal(k.min, undefined);
  assert.deepEqual(t.rader.map((r) => r.Nummer), numre, "nøyaktig slik de står, også med 0 først");
  assert.equal(t.sammendrag.kolonner.find((c) => c.navn === "Poeng")!.type, "tall", "andre tall er fortsatt tall");
  // Teksten agenten får, viser numrene uendret, og personvernsjekken ser dem.
  const { tabelltekst } = await import("../src/figur/lag-figur.ts");
  const { finnPersonopplysninger } = await import("../src/personopplysninger.ts");
  const tekst = tabelltekst(t.sammendrag, t.desimaler, 10);
  for (const n of numre) assert.ok(tekst.includes(n), n);
  assert.doesNotMatch(tekst, /31 029/);
  assert.equal(finnPersonopplysninger(tekst)?.fodselsnummer, 3);
  // En slik kolonne blir ikke en tallakse i lag_figur.
  const { enkelFigur, Figurfeil: Feil } = await import("../src/figur/spes.ts");
  const data = { kilde: "elever.csv", kolonner: t.sammendrag.kolonner, rader: t.rader, desimaler: t.desimaler };
  assert.throws(() => enkelFigur({ type: "stolpe", x: "Navn", y: "Nummer" }, data), Feil);
  const x = (enkelFigur({ type: "stolpe", x: "Nummer", y: "Poeng" }, data).spes.encoding as { x: { type: string } }).x;
  assert.equal(x.type, "nominal");
});

test("innledende null, landskode, lange ID-er og nummerkolonner er tekst, men beløp og årstall er tall", () => {
  const type = (navn: string, verdier: string[]) => lesTabell("x.csv", csv(`${navn};v\n${verdier.map((v, i) => `${v};${i}`).join("\n")}\n`)).sammendrag.kolonner[0]!.type;
  assert.equal(type("Sted", ["0150", "0372", "5003"]), "tekst", "postnumre i Oslo med null først");
  assert.equal(type("Postnr", ["7010", "5003", "9008"]), "tekst", "postnumre har fire sifre");
  assert.equal(type("Postnr", ["70", "50", "90"]), "tall", "navnet alene gjør ikke korte tall til tekst");
  assert.equal(type("Orgnr", ["923456789", "974760673"]), "tekst");
  assert.equal(type("Organisasjonsnummer", ["923456789", "974760673"]), "tekst");
  assert.equal(type("Kontonummer", ["1234.56.78903", "12345678903"]), "tekst");
  assert.equal(type("Telefon", ["+47 912 34 567", "+4722334455"]), "tekst");
  assert.equal(type("Kode", ["00123", "00456"]), "tekst");
  assert.equal(type("Beløp", ["12 500 000 000", "7 150 000"]), "tall", "beløp med tusenskille");
  assert.equal(type("Beløp", ["1200", "350,50", "0,5"]), "tall");
  assert.equal(type("Antall", ["0", "5", "12"]), "tall", "null alene er et tall");
  assert.equal(type("Telefonsamtaler", ["12", "30"]), "tall");
  assert.equal(type("år", ["2024", "2025"]), "arstall");
  assert.equal(type("Dato", ["01.12.2025", "02.12.2025"]), "dato");
});

test("et fødselsnummer lagret som tall i Excel med format for elleve sifre er tekst med nullen", () => {
  const ark = XLSX.utils.aoa_to_sheet([["Navn", "Fødselsnummer"], ["Ada", 1020312345], ["Bo", 31029912345]]);
  for (const ref of ["B2", "B3"]) ark[ref]!.z = "00000000000";
  const bok = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(bok, ark, "Ark1");
  const t = lesTabell("e.xlsx", XLSX.write(bok, { type: "buffer", bookType: "xlsx" }) as Buffer);
  const k = t.sammendrag.kolonner.find((c) => c.navn === "Fødselsnummer")!;
  assert.equal(k.type, "tekst");
  assert.deepEqual(t.rader.map((r) => r["Fødselsnummer"]), ["01020312345", "31029912345"]);
});

test("fødselsnumre er tekst også med én tekstverdi, med nullen borte og lagret som tall i Excel", () => {
  const numre = ["310299", "010203", "150387", "020304", "121212", "050505", "280290", "090909", "111111"].map(fodselsnummer);
  const kolonne = (verdier: string[], navn = "Person") => lesTabell("x.csv", csv(`${navn};v\n${verdier.map((v, i) => `${v};${i}`).join("\n")}\n`), { medRader: true });
  // Én av ti er «ukjent»: kolonnen er fortsatt numre, og nullen først står.
  const ukjent = kolonne([...numre, "ukjent"]);
  assert.equal(ukjent.sammendrag.kolonner[0]!.type, "tekst");
  assert.equal(ukjent.sammendrag.kolonner[0]!.sum, undefined);
  assert.equal(ukjent.rader[1]!.Person, numre[1]);
  // Tekst der nullen alt er borte (ti sifre), blant elleve-sifrede: tekst, og verdiene står slik de er skrevet.
  const borte = kolonne(numre.map((n) => n.replace(/^0/, "")));
  assert.equal(borte.sammendrag.kolonner[0]!.type, "tekst");
  assert.deepEqual(borte.rader.map((r) => r.Person), numre.map((n) => n.replace(/^0/, "")));
  // D-nummer (dagen pluss 40).
  assert.equal(kolonne(["410190", "520387", "610203"].map(fodselsnummer)).sammendrag.kolonner[0]!.type, "tekst");
  // Excel med tallene lagret uten format: tekst med nullen.
  const ark = XLSX.utils.aoa_to_sheet([["Person", "Poeng"], ...numre.map((n, i) => [Number(n), i])]);
  const bok = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(bok, ark, "Ark1");
  const t = lesTabell("e.xlsx", XLSX.write(bok, { type: "buffer", bookType: "xlsx" }) as Buffer, { medRader: true });
  assert.equal(t.sammendrag.kolonner[0]!.type, "tekst");
  assert.deepEqual(t.rader.map((r) => r.Person), numre);
});

test("store beløp, to sifre med null først og kolonnenavn med delord er tall", () => {
  const type = (navn: string, verdier: string[]) => lesTabell("x.csv", csv(`${navn};v\n${verdier.map((v, i) => `${v};${i}`).join("\n")}\n`)).sammendrag.kolonner[0]!.type;
  assert.equal(type("Beløp (kr)", ["15234000000", "22100000000", "10450000000"]), "tall");
  assert.equal(type("Utgifter", ["1523400000000", "2210000000000"]), "tall");
  assert.equal(type("Uke", ["01", "02", "10"]), "tall");
  assert.equal(type("Måned", ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"]), "tall");
  assert.equal(type("Time", ["08", "09", "10"]), "tall");
  assert.equal(type("Antall", ["0", "5", "05"]), "tall");
  assert.equal(type("Fødselsnivå", ["12", "30", "41"]), "tall");
  assert.equal(type("Personnetter", ["1200", "3400"]), "tall");
  assert.equal(type("Antall ID", ["3", "7"]), "tall");
  assert.equal(type("Mobil", ["1200", "3400"]), "tall");
  // Faste begreper og ID som eget ord er tekst.
  assert.equal(type("Fnr", ["1020312345"]), "tekst");
  assert.equal(type("Elev-ID", ["10023456", "10023457"]), "tall", "ID alene er ikke et tydelig ID-navn");
  assert.equal(type("Tlf.", ["91234567", "22334455"]), "tekst");
  assert.equal(type("D-nummer", ["41019012345"]), "tekst");
  assert.equal(type("Postnummer", ["0150", "0372", "5003"]), "tekst");
  // Null først i én av ti verdier er ikke nok.
  assert.equal(type("Sted", ["0150", "7010", "5003", "9008", "4010", "3001", "2000", "1001", "8001", "ukjent"]), "tall");
  // Excel med formatet Generelt: et stort beløp er et tall.
  const ark = XLSX.utils.aoa_to_sheet([["Beløp", "x"], [15234000000, 1], [22100000000, 2]]);
  const bok = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(bok, ark, "Ark1");
  assert.equal(lesTabell("b.xlsx", XLSX.write(bok, { type: "buffer", bookType: "xlsx" }) as Buffer).sammendrag.kolonner[0]!.type, "tall");
});

/** Et gyldig norsk kontonummer som begynner med de ti sifrene (eller nærmeste tall over der kontrollsifferet finnes). */
function kontonummer(start: string): string {
  for (let j = 0; ; j++) {
    const s = String(Number(start) + j).padStart(10, "0");
    const k = (11 - ([5, 4, 3, 2, 7, 6, 5, 4, 3, 2].reduce((a, v, i) => a + v * Number(s[i]), 0) % 11)) % 11;
    if (k !== 10) return `${s}${k}`;
  }
}

/** En kolonne lest fra CSV (bare tekst) eller Excel (tall, eventuelt med tallformat), med typen, summen og verdiene. */
function kolonne(navn: string, verdier: (string | number)[], format?: string) {
  let t;
  if (verdier.some((v) => typeof v === "number")) {
    const ark = XLSX.utils.aoa_to_sheet([[navn, "x"], ...verdier.map((v, i) => [v, i])]);
    if (format) for (let i = 0; i < verdier.length; i++) if (typeof verdier[i] === "number") ark[`A${i + 2}`]!.z = format;
    const bok = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(bok, ark, "Ark1");
    t = lesTabell("x.xlsx", XLSX.write(bok, { type: "buffer", bookType: "xlsx" }) as Buffer, { medRader: true });
  } else t = lesTabell("x.csv", csv(`${navn};x\n${verdier.map((v, i) => `${v};${i}`).join("\n")}\n`), { medRader: true });
  const k = t.sammendrag.kolonner[0]!;
  return { type: k.type, sum: k.sum, verdier: t.rader.map((r) => r[navn]) };
}

test("beløp endres aldri: ingen null settes foran, og tusenskille i Excel gjør ikke tallet til tekst", () => {
  const FORMATER = [undefined, "#,##0", "# ##0", '#,##0 "kr"', "0.00"];
  const feil: string[] = [];
  const sjekk = (navn: string, verdier: (string | number)[], format?: string) => {
    const k = kolonne(navn, verdier, format);
    const ventet = verdier.map(Number);
    if (k.type !== "tall" || JSON.stringify(k.verdier) !== JSON.stringify(ventet)) feil.push(`${navn} ${JSON.stringify(verdier)} ${format ?? ""}: ${k.type} ${JSON.stringify(k.verdier)}`);
  };
  // Beløp på ti sifre som blir et gyldig kontonummer med null foran, i CSV og Excel, med og uten tallformat.
  sjekk("Beløp", ["1234789623", "1234829218"]);
  for (const f of FORMATER) sjekk("Beløp", [1234789623, 1234829218], f);
  // Gjentatte like beløp: samme tall i alle rader («Ramme», «Kundenr»), også når det blir et gyldig fødselsnummer med null foran.
  sjekk("Kundenr", Array(8).fill("1234789623"));
  sjekk("Kundenr", Array(8).fill(1234789623));
  const medNull = Number(fodselsnummer("010190"));
  sjekk("Ramme", Array(8).fill(medNull));
  sjekk("Ramme", Array(8).fill(String(medNull)));
  // Ett beløp, og to ulike, som blir gyldige fødselsnumre med null foran: for få til at nullen settes inn.
  sjekk("Beløp", [1019010046]);
  sjekk("Beløp", ["1019010046"]);
  sjekk("Beløp", [medNull, Number(fodselsnummer("020304"))]);
  // Elleve sifre som består kontrollen for kontonummer, og kontonumre med null først lagret som tall uten ID-navn.
  sjekk("Beløp", [kontonummer("1234620254"), kontonummer("2210123456")]);
  sjekk("Mottaker", ["0530123456", "0539111111", "0540222222"].map((k) => Number(kontonummer(k))));
  // Kontonavn og ID-navn med store beløp, som Excel-tall med tusenskille eller kr og som tekst uten tusenskille.
  for (const navn of ["Konto 1920 Bank", "Konto 3000 Salgsinntekt", "Driftskonto", "Saldo konto", "Sparekonto", "Konto", "ID", "Kontonummer", "Telefon"]) {
    for (const f of ["#,##0", '#,##0 "kr"']) sjekk(navn, [12345678, 15234567, 22100000], f);
    if (!/nummer|telefon/i.test(navn)) sjekk(navn, ["12345678", "15234567", "22100000"]);
  }
  // Én verdi med null først blant beløp, også «0000» og «00000», og under et mengdenavn.
  sjekk("Beløp", ["1250", "3400", "0950", "2100", "5600"]);
  sjekk("Beløp", ["1250", "3400", "0000", "2100", "5600"]);
  sjekk("Beløp", ["12500", "34000", "00000", "21000", "56000"]);
  sjekk("Antall", ["1250", "3400", "2100", "5600", "1234", "2345", "3456", "4567", "5678", "0123"]);
  assert.deepEqual(feil, []);
  assert.equal(kolonne("Beløp", [1234789623, 1234829218], "#,##0").sum, 2469618841);
});

test("nullen settes tilbake bare foran Excel-tall som blir minst tre ulike gyldige fødselsnumre", () => {
  const fnr = ["010190", "020304", "050505", "090909"].map(fodselsnummer);
  const excel = kolonne("Person", fnr.map(Number));
  assert.equal(excel.type, "tekst");
  assert.deepEqual(excel.verdier, fnr);
  // Med ett tall av elleve som ikke er gyldig, er det fortsatt 90 prosent.
  const elleve = [...["310299", "150387", "121212", "280290", "111111", "130313"].map(fodselsnummer), ...fnr];
  const ugyldig = kolonne("Person", [...elleve.map(Number), 1234567890]);
  assert.equal(ugyldig.type, "tekst");
  assert.deepEqual(ugyldig.verdier, [...elleve, "1234567890"], "det ugyldige tallet vises som det er");
  // Tekst med ti sifre vises slik den er skrevet.
  assert.deepEqual(kolonne("Person", fnr.map((f) => f.slice(1))).verdier, fnr.map((f) => f.slice(1)));
  // Et ID-navn med to tall: tekst, men uten null satt inn.
  const to = kolonne("Fødselsnummer", fnr.slice(0, 2).map(Number));
  assert.equal(to.type, "tekst");
  assert.deepEqual(to.verdier, fnr.slice(0, 2).map((f) => f.slice(1)));
  // Et Excel-tall med tusenskille i en nummerkolonne vises med sifrene, ikke som «12,345,678».
  const tlf = [91234567, 48123456, 92345678, 93456789, 94567890, 95678901, 96789012, 97890123, 98901234, 99012345, 12345678];
  const ark = XLSX.utils.aoa_to_sheet([["Telefon", "x"], ...tlf.map((v, i) => [v, i])]);
  ark[`A${tlf.length + 1}`]!.z = "#,##0";
  const bok = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(bok, ark, "Ark1");
  const t = lesTabell("x.xlsx", XLSX.write(bok, { type: "buffer", bookType: "xlsx" }) as Buffer, { medRader: true });
  assert.equal(t.sammendrag.kolonner[0]!.type, "tekst");
  assert.deepEqual(t.rader.map((r) => r.Telefon), tlf.map(String));
});

test("nummerkolonner: fødselsnumre, null først eller tydelige ID-navn med lange heltall er tekst, ellers er det tall", () => {
  const excel = (navn: string, verdier: (string | number)[]) => {
    const ark = XLSX.utils.aoa_to_sheet([[navn, "x"], ...verdier.map((v, i) => [v, i])]);
    const bok = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(bok, ark, "Ark1");
    return lesTabell("x.xlsx", XLSX.write(bok, { type: "buffer", bookType: "xlsx" }) as Buffer).sammendrag.kolonner[0]!.type;
  };
  const type = (navn: string, verdier: (string | number)[]) =>
    verdier.some((v) => typeof v === "number")
      ? excel(navn, verdier)
      : lesTabell("x.csv", csv(`${navn};v\n${verdier.map((v, i) => `${v};${i}`).join("\n")}\n`)).sammendrag.kolonner[0]!.type;
  const K = ["1503123456", "1234567890", "8601111794", "9710021234", "6011050123", "1206123456"].map(kontonummer);
  const feilK = K.map((k) => `${k.slice(0, 10)}${(Number(k[10]) + 1) % 10}`);
  const K0 = ["0530123456", "0539111111", "0540222222"].map(kontonummer);
  const fnr = ["310299", "010203", "150387", "020304", "121212", "050505", "280290", "090909", "111111"].map(fodselsnummer);
  const fiktive = ["31029912345", "31028812345", "31027712345", "30029912345", "29029912345"];
  const tlf = ["91234567", "48123456", "92345678"];
  const tilfeller: [string, (string | number)[], string][] = [
    // Kontrollsifferet for kontonummer brukes ikke. Uten ID-navn er kontonumre i ett og som Excel-tall tall. Med punktum
    // eller mellomrom er de ikke tall og blir tekst. Med null først som tekst er de tekst (b).
    ["Mottaker", K, "tall"],
    ["Mottaker", K.map((k) => `${k.slice(0, 4)}.${k.slice(4, 6)}.${k.slice(6)}`), "tekst"],
    ["Mottaker", K.map((k) => `${k.slice(0, 4)} ${k.slice(4, 6)} ${k.slice(6)}`), "tekst"],
    ["Mottaker", K.map((k) => `${k.slice(0, 4)} ${k.slice(4, 6)}.${k.slice(6)}`), "tekst"],
    ["Mottaker", K.map(Number), "tall"],
    ["Mottaker", [...K, ...K.slice(0, 3), "ukjent"], "tall"],
    ["Mottaker", K0, "tekst"],
    ["Mottaker", K0.map(Number), "tall"],
    ["IBAN", K.map((k) => `NO93${k}`), "tekst"],
    ["Mottaker", [K[0]!], "tall"],
    ["Mottaker", [...K.slice(0, 5), feilK[5]!], "tall"],
    ["Mottaker", ["12345678901", "98765432101", "11112222333", "12341234123"], "tall"],
    // (c) Tydelige ID-navn for kontonummer og elleve sifre er tekst, også når kontrollsifferet er feil.
    ...["Kontonr", "Kontonr.", "Konto-nr", "Konto nummer", "Konto nr.", "Kontonummer (mottaker)", "Bankkontonummer", "Bankkontonr",
      "Konto_nr", "konto_nummer", "Kontonummer/IBAN", "Kontonummer for utbetaling"].map((n): [string, string[], string] => [n, feilK.slice(0, 3), "tekst"]),
    ["Kontonummer", feilK.slice(0, 3).map(Number), "tekst"],
    // «Konto» alene og sammensatte ord med «konto» er ikke tydelige ID-navn.
    ...["Konto", "Mottakers konto", "Til konto", "Fra-konto", "Fakturakonto", "KONTO", "Bankkonto", "Betalingskonto", "Driftskonto",
      "Saldo konto"].map((n): [string, string[], string] => [n, feilK.slice(0, 3), "tall"]),
    ["Bankkonto", feilK.slice(0, 3).map(Number), "tall"],
    // Navn med «konto» og beløp, antall eller koder er tall.
    ["Sparekonto", ["12500", "45000", "47250", "51000"], "tall"],
    ["Brukskonto", ["12 500", "8 340", "15 210"], "tall"],
    ["Brukskonto", ["12 500,50", "8 340,00", "15 210,25"], "tall"],
    ["Brukskonto", [12500, 8340, 15210], "tall"],
    ["Konto 3000", ["150000", "230000", "190000"], "tall"],
    ["Konto 3000 Salgsinntekt", [150000, 230000, 190000], "tall"],
    ["Saldo brukskonto", ["12500", "8340"], "tall"],
    ["BSU-konto", [25000, 52500, 80000], "tall"],
    ["Skattetrekkskonto", [125000, 98000], "tall"],
    ["Konto", ["3000", "4010", "6300"], "tall"],
    ["Kontosaldo", ["15 234,50", "2 000,00", "980,25"], "tall"],
    ["Kontor", ["12", "30", "41"], "tall"],
    ["Kontoplan", ["3000", "4010"], "tall"],
    ["Sum sparekonto", ["12500", "8340"], "tall"],
    ["Sum konto", feilK.slice(0, 2), "tall"],
    ["Sum kontonummer", feilK.slice(0, 2), "tall"],
    // (a) Gyldige fødsels- og D-numre, med «ukjent», tomme felt, én skrivefeil av ti, nullen borte og som Excel-tall.
    ["Person", fnr, "tekst"],
    ["Person", [...fnr, "ukjent"], "tekst"],
    ["Person", [...fnr.slice(0, 4), "", "-", ...fnr.slice(4)], "tekst"],
    ["Person", fnr.map((f) => `"${f}"`), "tekst"],
    ["Person", fnr.map((f) => `${f.slice(0, 6)} ${f.slice(6)}`), "tekst"],
    ["Person", [...fnr, `${fnr[0]!.slice(0, 10)}${(Number(fnr[0]![10]) + 1) % 10}`], "tekst"],
    ["Person", fnr.map((f) => f.replace(/^0/, "")), "tekst"],
    ["Person", fnr.map(Number), "tekst"],
    ["Person", ["410190", "520387", "610203"].map(fodselsnummer), "tekst"],
    ["Person", ["410190", "520387", "610203"].map(fodselsnummer).map(Number), "tekst"],
    ["Fnr", ["1020312345"], "tekst"],
    ["Person", [...fnr.slice(0, 8), "31029912345", "12345678901"], "tall"],
    ["Person", [...fnr.filter((f) => !f.startsWith("0")), "31029912345", "12345678901"], "tall"],
    // Oppdiktede fødselsnumre (31. februar) er bare numre med et ID-navn. Med mellomrom eller bindestrek er de ikke tall.
    ["Person", fiktive, "tall"],
    ["Person", fiktive.map(Number), "tall"],
    ["Person", fiktive.map((f) => `${f.slice(0, 6)} ${f.slice(6)}`), "tekst"],
    ["Person", fiktive.map((f) => `${f.slice(0, 6)}-${f.slice(6)}`), "tekst"],
    ...["Fnr", "Fødselsnummer", "Personnummer", "Pnr", "F.nr", "D-nummer"].map((n): [string, string[], string] => [n, fiktive, "tekst"]),
    ["Søkerfnr", fiktive, "tall"],
    ["Fnr", fiktive.map(Number), "tekst"],
    ["Pnr", ["12345", "23456", "34567"], "tall"],
    // Store beløp: BNP, budsjetter og regnskap, avrundet eller ikke, i CSV og Excel, med og uten tusenskille og desimaler.
    ["BNP (mill. kr)", ["4123456", "4234567", "4345678"], "tall"],
    ["Beløp (kr)", ["15234000000", "22100000000", "10450000000"], "tall"],
    ["Beløp", ["13080000000", "14060000000", "15040000000"], "tall"],
    ["Beløp", ["15623456789"], "tall"],
    ["Budsjett", ["22100000000", "10450000000", "11050000000", "12080000000"], "tall"],
    ["Budsjett", ["22101234500", "10451234500", "11051234500", "12081234500"], "tall"],
    ["Budsjett", ["22101230000", "10451230000", "11051230000"], "tall"],
    ["Budsjett", ["22100000001", "10450000001", "11050000001"], "tall"],
    ["Budsjett", ["22 101 234 567", "22 115 678 901", "22 128 765 432"], "tall"],
    ["Budsjett", ["22.101.234.567", "22.115.678.901", "22.128.765.432"], "tall"],
    ["Budsjett", ["22101234567,50", "22115678901,25", "22128765432,00"], "tall"],
    ["Driftsbudsjett", [77412000000, 22300000000, 15600000000, 10900000000], "tall"],
    ["Regnskap (kr)", ["77412356789", "22301234561", "15623456789", "10912345678"], "tall"],
    ["Driftsinntekter (kr)", ["10512345678", "11012345678", "11056789012", "11098765432", "11123456789"], "tall"],
    ["Driftsinntekter (kr)", [11012345678, 11056789012, 11098765432], "tall"],
    ["Omsetning (øre)", ["15012345678", "15045678901", "15098765432", "15112345678"], "tall"],
    ["Beløp", ["12051234567", "12071234567", "12101234567"], "tall"],
    ["Utgifter", ["1523400000000", "2210000000000", "1045000000000"], "tall"],
    ["Beløp", [15234000000, 22100000000, 10450000000], "tall"],
    ["Beløp", ["12 500 000 000", "7 150 000"], "tall"],
    ["Beløp", ["1200", "350,50", "0,5"], "tall"],
    ["Beløp", ["-1200", "350", "−4 500"], "tall"],
    // Beløp med fortegn, desimalpunktum, desimalkomma, tusenskille og prosent er tall.
    ["Endring", ["+15 234 000,00", "+2 345 678,50", "+12 000 000,00"], "tall"],
    ["Endring", ["+15 234 000,00", "-2 345 678,50", "+12 000 000,00"], "tall"],
    ["Endring", ["+15 234 000.00", "+2 345 678.50", "+12 000 000.00"], "tall"],
    ["Endring", ["+15234000.00", "+2345678.50", "+12000000.00"], "tall"],
    ["Endring", ["+1234567.50", "+2345678.50", "+3456789.25"], "tall"],
    ["Endring", ["+15234000", "+22345678", "+12000000"], "tall"],
    ["Endring", ["+15234000", "-22345678", "+12000000"], "tall"],
    ["Endring", ["+15 234 000", "+2 345 678", "+12 000 000"], "tall"],
    ["Endring", ["+15.234.000", "+22.345.678", "+12.000.000"], "tall"],
    ["Endring", ["+15 234 000", "+22 345 678", "+12 000 000"], "tall"],
    ["Endring", ["+15 234 000", "+22 345 678", "+12 000 000"], "tall"],
    ["Endring", ["+12,5 %", "+3,0 %", "+0,4 %"], "tall"],
    ["Endring", ["15234000.00", "2345678.50", "12000000.00"], "tall"],
    ["Endring", ["15234000", "22345678", "12000000"], "tall"],
    // (c) Telefonnumre med åtte sifre eller landskode etter navnet, også med mellomrom, som Excel-tall og med én «ukjent».
    ...["Telefon", "Tlf.", "Tlf.nr.", "Telefonnr.", "Telefonnummer", "Mobil", "Mobil nr", "Mobilnr", "Mobil-nr.", "Mobiltlf", "Mobiltlf.",
      "Mob.nr", "Tlf mobil", "Mobil (privat)", "Privat mobil", "Telefon arbeid", "Telefon dagtid"].map((n): [string, string[], string] => [n, tlf, "tekst"]),
    // Sammensatte ord og forkortelser som ikke er på listen over tydelige ID-navn.
    ...["Mob.", "Mobiltelefon", "Kontakttelefon", "Hjemmetelefon"].map((n): [string, string[], string] => [n, tlf, "tall"]),
    ["Mobil", ["912 34 567", "481 23 456"], "tekst"],
    ["Mobil", ["91 23 45 67", "48 12 34 56"], "tekst"],
    ["Mobil", [91234567, 48123456], "tekst"],
    ["Mobil", ["4791234567", "4748123456"], "tekst"],
    ["Mobil", ["91234567", "48123456", "92345678", "93456789", "94567890", "95678901", "96789012", "97890123", "98901234", "ukjent"], "tekst"],
    ["Telefon", ["+47 912 34 567", "+4722334455"], "tekst"],
    ["Telefon", ["+4791234567", "+4748123456", "+4722334455"], "tekst"],
    // (b) Null først og fast lengde.
    ["Mobil nr", ["00479123456", "00474812345"], "tekst"],
    ["Hjemmetelefon", ["00472233445", "00475512345"], "tekst"],
    ["Kontakt", ["0047 912 34 567", "0047 481 23 456"], "tekst"],
    // Telefonnumre med landskode uten ID-navn er ikke tall når de har mellomrom.
    ["Kontakt", ["+47 22 33 44 55", "+47 912 34 567", "+4748123456"], "tekst"],
    ["Kontakt", ["+46 8 123 456 78", "+46 70 123 45 67"], "tekst"],
    ["Kontakt", ["(+47) 912 34 567", "(+47) 481 23 456"], "tekst"],
    // Navn med «telefon» eller «mobil» og antall, mengdeord og delord er tall.
    ["Telefon", ["1200", "980", "1430"], "tall"],
    ["Mobil", ["1200", "3400"], "tall"],
    ["Mobil", ["5912345", "5923456", "5934567"], "tall"],
    ["Mobilabonnement", ["5912345", "5923456"], "tall"],
    ["Mobiltelefoni", ["12345678", "23456789"], "tall"],
    ["Antall telefon", ["12345678", "23456789"], "tall"],
    ["Antall mobil", tlf, "tall"],
    ["Mobil (andel)", ["12,5", "13,0"], "tall"],
    ["Telefonsamtaler", ["12", "30"], "tall"],
    ["Tlf (sum)", tlf, "tall"],
    ["Fnr (antall)", ["3", "7"], "tall"],
    ["Andel fnr", ["0,5", "0,25"], "tall"],
    // Andre ID-navn: lange heltall er tekst, korte tall er tall. Delord og mengdeord er tall.
    ["Orgnr", ["923456789", "974760673"], "tekst"],
    ["Organisasjonsnummer", ["923456789", "974760673"], "tekst"],
    ["Org.nr.", ["923456789", "974760673"], "tekst"],
    ["Kunde_id", ["10023456", "10023457"], "tall"],
    ["ID", ["10023456", "10023457"], "tall"],
    ["ID", ["17", "18", "19"], "tall"],
    ["Elev-ID", ["17", "18"], "tall"],
    ["Postnr", ["7010", "5003", "9008"], "tekst"],
    ["Postnummer", ["7010", "5003"], "tekst"],
    ["Postnummer", ["12", "30"], "tall"],
    ["Fødselsnivå", ["12", "30", "41"], "tall"],
    ["Personnetter", ["1200", "3400"], "tall"],
    ["Antall ID", ["3", "7"], "tall"],
    ["Totalt ID", ["3", "7"], "tall"],
    ["ID antall", ["3", "7"], "tall"],
    // (b) Postnummer, kommunenummer, koder og løpenumre med null først. To sifre med null først er tall.
    ["Sted", ["0150", "0372", "0581"], "tekst"],
    ["Sted", ["0150", "0372", "5003"], "tekst"],
    ["Postnr", ["0150", "0372", "5003"], "tekst"],
    ["Kommune", ["0301", "0301", "4601"], "tekst"],
    // Null først i under halvparten av verdiene, eller en verdi som ikke er sifre, er ikke nok.
    ["Sted", ["0150", "7010", "5003"], "tall"],
    ["Sted", ["0150", "7010", "5003", "9008", "4010", "3001", "2000", "1001", "8001", "ukjent"], "tall"],
    ["Kode", ["00123", "00456"], "tekst"],
    ["Løpenr", ["0001", "0002", "0003"], "tekst"],
    ["Uke", ["01", "02", "10", "11"], "tall"],
    ["Måned", ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"], "tall"],
    ["Time", ["08", "09", "10"], "tall"],
    ["Antall", ["0", "5", "05"], "tall"],
    ["År", ["2020", "2021", "2022"], "arstall"],
    ["Verdi", ["0,5", "1,25", "10"], "tall"],
    ["Dato", ["01.12.2025", "02.12.2025"], "dato"],
  ];
  const feil = tilfeller
    .map(([navn, verdier, forventet]) => [navn, verdier, forventet, type(navn, verdier)] as const)
    .filter(([, , forventet, faktisk]) => faktisk !== forventet)
    .map(([navn, verdier, forventet, faktisk]) => `${navn} ${JSON.stringify(verdier)}: ${faktisk}, ventet ${forventet}`);
  assert.deepEqual(feil, []);
});

test("les_tabell viser det Excel viser: nummerformater, postnummer, flere ID-navn og svært store tall", () => {
  const feil: string[] = [];
  const sjekk = (navn: string, verdier: (string | number)[], format: string | undefined, type: string, vist?: (string | number)[]) => {
    const k = kolonne(navn, verdier, format);
    const ventet = vist ?? (type === "tall" ? verdier.map(Number) : verdier.map(String));
    if (k.type !== type || JSON.stringify(k.verdier) !== JSON.stringify(ventet)) {
      feil.push(`${navn} ${JSON.stringify(verdier)} ${format ?? ""}: ${k.type} ${JSON.stringify(k.verdier)}, ventet ${type} ${JSON.stringify(ventet)}`);
    }
  };
  // Nummerformater i Excel: verdien er teksten Excel viser, og kolonnen er tekst, med og uten ID-navn.
  const fnr = ["010190", "150285", "311299", "040404", "290200", "050505", "070707", "080808", "091011", "011111"].map(fodselsnummer);
  const medMellomrom = fnr.map((f) => `${f.slice(0, 6)} ${f.slice(6)}`);
  for (const navn of ["Fødselsnummer", "Person"]) sjekk(navn, fnr.map(Number), "000000 00000", "tekst", medMellomrom);
  sjekk("Fødselsnummer", fnr.map(Number), "[$-414]000000 00000", "tekst", medMellomrom);
  sjekk("Telefon", [91234567, 22334455, 40012345], "00 00 00 00", "tekst", ["91 23 45 67", "22 33 44 55", "40 01 23 45"]);
  sjekk("Telefon", [91234567, 22334455, 40012345], "000 00 000", "tekst", ["912 34 567", "223 34 455", "400 12 345"]);
  sjekk("Kontonummer", [15031234561, 12345678903], "0000 00 00000", "tekst", ["1503 12 34561", "1234 56 78903"]);
  sjekk("Kontonummer", [15031234561, 12345678903], "0000\\.00\\.00000", "tekst", ["1503.12.34561", "1234.56.78903"]);
  sjekk("Orgnr", [923456789, 987654321], "000 000 000", "tekst", ["923 456 789", "987 654 321"]);
  sjekk("Kommune", [301, 1103, 4601], "0000", "tekst", ["0301", "1103", "4601"]);
  // Beløpsformater (#, komma, kr, desimaler) er tall, og et nummerformat uten synlig forskjell endrer ikke årstall.
  for (const f of [undefined, "0", "#,##0", "# ##0", '#,##0 "kr"', "0.00", "0000.00"]) sjekk("Beløp", [1234789623, 1234829218], f, "tall");
  sjekk("År", [2023, 2024, 2025], "0000", "arstall", ["2023", "2024", "2025"]);
  // Postnummer og kommunenummer har fire sifre, også når nullen først er borte. Navnet alene er ikke nok.
  sjekk("Postnummer", ["0150", "7010", "5003"], undefined, "tekst");
  sjekk("Postnr", ["0150", "7010", "5003", "9008", "4005"], undefined, "tekst");
  sjekk("Post.nr.", ["150", "7010"], undefined, "tekst", ["0150", "7010"]);
  sjekk("Postnr", [150, 7010, 5003], undefined, "tekst", ["0150", "7010", "5003"]);
  sjekk("Kommunenummer", ["0301", "1103", "4601", "5001"], undefined, "tekst");
  sjekk("Kommunenummer", [301, 1103, 4601, 5001], undefined, "tekst", ["0301", "1103", "4601", "5001"]);
  sjekk("Postnummer", [1500, 7010, 5003], "# ##0", "tall");
  sjekk("Antall postnummer", [150, 7010, 5003], undefined, "tall");
  sjekk("Postnummer", ["12", "30", "45"], undefined, "tall");
  // Flere vanlige ID-navn. «Mobiltelefon» er ikke på listen.
  for (const navn of ["Mobilnummer", "Mobiltelefonnummer"]) sjekk(navn, ["91234567", "41234567"], undefined, "tekst");
  for (const navn of ["Personnr", "Dnr", "D-nr"]) sjekk(navn, ["31029912345", "31028854321"], undefined, "tekst");
  for (const navn of ["Orgnummer", "Org.nummer", "Organisasjonsnr", "Org nr"]) sjekk(navn, ["923456789", "987654321"], undefined, "tekst");
  sjekk("Org nr", ["923 456 789", "987 654 321"], undefined, "tekst");
  sjekk("Mobiltelefon", ["91234567", "41234567"], undefined, "tall");
  sjekk("Beløp", ["923 456 789", "987 654 321"], undefined, "tall", [923456789, 987654321]);
  sjekk("Telefon", ["12 345 678", "22 345 678"], undefined, "tall", [12345678, 22345678]);
  // Fem fødselsnumre lagret som tall, der to har mistet nullen først: nullen settes tilbake.
  sjekk("Person", fnr.slice(0, 5).map(Number), undefined, "tekst", fnr.slice(0, 5));
  // Svært store tall vises slik Excel viser dem, aldri med sifre som ikke står i filen.
  sjekk("Kontonummer", [12345678901234567890, 22345678901234567890], undefined, "tekst", ["1.23457E+19", "2.23457E+19"]);
  sjekk("Beløp", [12345678901234567890, 22345678901234567890], undefined, "tekst", ["1.23457E+19", "2.23457E+19"]);
  sjekk("Kontonummer", [12345678901234567890], "0", "tekst", ["12345678901234567000"]);
  assert.deepEqual(feil, []);
});
