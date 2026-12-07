/**
 * Casene i Lær (kurs/caser): formatet, filene og dataene.
 *
 * - Alle casene er gyldige etter `validerCase` (src/kurscaser.ts), og ingen to har samme mappe.
 * - 24 caser og 30 oppdrag: 13 caser og 16 oppdrag i forskning, 18 og 21 i administrasjon og 4 og 4 i personlig.
 * - Dataene: ingen fasit i filene, OPPDIKTET øverst, bare e-post og adresser på .example, ingen fødselsnumre eller
 *   telefonnumre som kan være ekte, UTF-8 uten BOM og med LF, størrelsene og ingen snarveier.
 * - `npm run caser:lag` og `npm run caser:data` gir byte for byte filene i repoet, og Word og Excel har teksten fra kilden.
 * - Summene og antallene stemmer med fasiten, og ukedagene stemmer med datoene.
 * - Nøklene i kurs/case.schema.json er de samme som i typene, og casene er gyldige etter skjemaet.
 *
 * Testen trenger ikke nett. SSB-tabellene hentes for hånd med scripts/caser/hent-offentlige-data.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const ROT = path.resolve(import.meta.dirname, "..");
const CASER = path.join(ROT, "kurs", "caser");
// Isoler fra brukerens ~/.leiv (validerCase og lesKursmodul leser ikke derfra, men innhold.ts kan).
process.env.LEIV_HJEM ??= fs.mkdtempSync(path.join(os.tmpdir(), "leiv-caser-"));

const { validerCase, CASE_ID } = await import("../src/kurscaser.ts");
const { lesKursmodul, listKurs, lesSporfil } = await import("../src/innhold.ts");
const { sperretGrunn } = await import("../src/agent/verktoy.ts");
const { lesDokument } = await import("../src/agent/dokumenter.ts");
const { lagOfficefiler, kildelinjer, regnUt } = await import("../scripts/caser/lag-office.ts");
const { lagDatafiler, verkstedNokkel, MAKS_SOVN } = await import("../scripts/caser/lag-data.ts");

/* ---------- Hjelpere ---------- */

type Raa = Record<string, any>;
/** Alle filer under en mappe, relativt med «/». */
function tre(mappe: string, pre = ""): string[] {
  if (!fs.existsSync(mappe)) return [];
  return fs
    .readdirSync(mappe, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((d) => (d.isDirectory() ? tre(path.join(mappe, d.name), `${pre}${d.name}/`) : [`${pre}${d.name}`]));
}
const ider = fs
  .readdirSync(CASER, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();
const caser: { id: string; raa: Raa; filer: string[]; mappe: string }[] = ider.map((id) => ({
  id,
  raa: JSON.parse(fs.readFileSync(path.join(CASER, id, "case.json"), "utf8")) as Raa,
  filer: tre(path.join(CASER, id, "filer")),
  mappe: path.join(CASER, id),
}));
const ferdigheter = new Set(fs.readdirSync(path.join(ROT, "ferdigheter"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
const fil = (id: string, navn: string) => path.join(CASER, id, "filer", navn);
const les = (id: string, navn: string) => fs.readFileSync(fil(id, navn), "utf8");
const csv = (id: string, navn: string) => kildelinjer(les(id, navn)).map((l) => l.split(";"));
const erTekstfil = (navn: string) => /\.(md|txt)$/.test(navn);
const erLesbar = (navn: string) => /\.(md|txt|csv|json)$/.test(navn);
/** Teksten i en fil i casen, også Word og Excel (som Leiv leser dem). */
const innholdCache = new Map<string, string>();
async function tekstI(id: string, navn: string): Promise<string> {
  const nokkel = `${id}/${navn}`;
  if (!innholdCache.has(nokkel)) innholdCache.set(nokkel, /\.(docx|xlsx)$/.test(navn) ? await lesDokument(fil(id, navn)) : erLesbar(navn) ? les(id, navn) : "");
  return innholdCache.get(nokkel)!;
}
/** Alle strengene i case.json. */
function strenger(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(strenger);
  if (v && typeof v === "object") return Object.values(v).flatMap(strenger);
  return [];
}
const moduler = listKurs();
const modulerMedCase = moduler.filter((m) => (m.caser ?? []).length > 0);
/** Modulene har ikke fått ```case ennå (forfatterne legger dem inn når språkvasken av modulene er forpliktet). */
const venterPaModulene = modulerMedCase.length === 0;
const BLOKKFEIL = /^modul: .*```case-blokk/;

/* ---------- Formatet ---------- */

test("hver mappe i kurs/caser er en case med gyldig id, og bare tekster.json ligger ved siden av", () => {
  const andre = fs.readdirSync(CASER).filter((n) => !ider.includes(n));
  assert.deepEqual(andre, ["tekster.json"]);
  for (const { id, mappe } of caser) {
    assert.ok(CASE_ID.test(id) && id.length <= 64, `${id}: ugyldig id`);
    const innhold = fs.readdirSync(mappe).sort();
    for (const n of innhold) assert.ok(["case.json", "filer", "tekstkilde", "fasit.json"].includes(n), `${id}: ${n} hører ikke hjemme i casemappen`);
    assert.ok(!("$schema" in caser.find((c) => c.id === id)!.raa), `${id}: case.json skal ikke ha $schema`);
  }
});

test("alle casene er gyldige etter validerCase", () => {
  const alle: string[] = [];
  for (const { id, raa, filer, mappe } of caser) {
    const { feil } = validerCase(raa, {
      id,
      modul: typeof raa.modul === "string" ? lesKursmodul(raa.modul)?.modul : undefined,
      ferdigheter,
      filerIRepo: filer,
      tekstkilder: tre(path.join(mappe, "tekstkilde")),
    });
    // Så lenge ingen modul har ```case, sjekkes blokkene i egen test (todo).
    alle.push(...feil.filter((f) => !(venterPaModulene && BLOKKFEIL.test(f))).map((f) => `${id}: ${f}`));
  }
  assert.deepEqual(alle, []);
});

test(
  "modulene har ```case-blokkene: én per case (én per del i de omfattende)",
  { todo: venterPaModulene ? "modulene får ```case når språkvasken av kursmodulene er forpliktet" : false },
  () => {
    const feil: string[] = [];
    for (const { id, raa } of caser) {
      const m = moduler.find((x) => x.id === raa.modul);
      const blokker = (m?.caser ?? []).filter((b) => b.id === id).map((b) => b.del ?? 0);
      const venter = Array.isArray(raa.deler) ? raa.deler.map((_: unknown, i: number) => i + 1) : [0];
      if (blokker.join(",") !== venter.join(",")) feil.push(`${raa.modul}: ${id} har del ${blokker.join(",") || "ingen"}, venter ${venter.join(",")}`);
    }
    for (const m of moduler) for (const b of m.caser ?? []) if (!ider.includes(b.id)) feil.push(`${m.id}: ukjent case ${b.id}`);
    assert.deepEqual(feil, []);
  },
);

test("ingen to caser har samme mappe", () => {
  const mapper = caser.map((c) => String(c.raa.mappe).toLowerCase());
  assert.equal(new Set(mapper).size, mapper.length);
});

test("24 caser og 30 oppdrag: 13 og 16 i forskning, 18 og 21 i administrasjon, og 4 og 4 i personlig", () => {
  const oppdrag = (r: Raa) => (Array.isArray(r.deler) ? r.deler.length : 1);
  assert.equal(caser.length, 24);
  assert.equal(caser.reduce((s, c) => s + oppdrag(c.raa), 0), 30);
  const forventet: Record<string, [number, number]> = { forskning: [13, 16], administrasjon: [18, 21], personlig: [4, 4] };
  // Modulene uten case: «Språkmodeller og agenter» og hjemmeoppgavene har én ```oppdrag i stedet.
  const utenCase = (id: string) => id === "18-sprakmodell-og-ki-agenter" || /^1[4-7]-pa-/.test(id);
  for (const spor of lesSporfil().spor) {
    const her = caser.filter((c) => spor.moduler.includes(c.raa.modul) && (!c.raa.spor || c.raa.spor === spor.id));
    assert.equal(her.length, forventet[spor.id]![0], `${spor.id}: antall caser`);
    assert.equal(her.reduce((s, c) => s + oppdrag(c.raa), 0), forventet[spor.id]![1], `${spor.id}: antall oppdrag`);
    // Hver modul i retningen har nøyaktig én case, bortsett fra modulene uten case.
    for (const m of spor.moduler) assert.equal(her.filter((c) => c.raa.modul === m).length, utenCase(m) ? 0 : 1, `${spor.id}: ${m}`);
  }
  // I personlig er casene de fra grunnmodulene 01–03 og «Del trygt» i modul 4.
  const personlig = lesSporfil().spor.find((s) => s.id === "personlig")!;
  assert.deepEqual(caser.filter((c) => personlig.moduler.includes(c.raa.modul) && (!c.raa.spor || c.raa.spor === "personlig")).map((c) => c.id), [
    "01-vagt-til-tydelig", "02-rydd-i-prosjektmappen", "03-finn-feilene", "04-pa-del-trygt",
  ]);
});

test("tidene stemmer: 278 minutter i administrativt arbeid, 199 i forskning og utdanning og 38 i personlig", () => {
  // Forskning: 189 minutter, pluss 10 for «Samme oppdrag på to styrker». Administrasjon har i tillegg fem caser i
  // Kontorarbeid på 15 minutter hver.
  for (const [spor, minutter] of [["administrasjon", 278], ["forskning", 199], ["personlig", 38]] as const) {
    const s = lesSporfil().spor.find((x) => x.id === spor)!;
    const her = caser.filter((c) => s.moduler.includes(c.raa.modul) && (!c.raa.spor || c.raa.spor === spor));
    assert.equal(her.reduce((sum, c) => sum + c.raa.tid, 0), minutter, spor);
  }
});

/* ---------- Filene og dataene ---------- */

test("størrelser: høyst 512 kB per fil, 1 MB per case og 8 MB i kurs/caser", () => {
  let samlet = 0;
  for (const { id, mappe } of caser) {
    let sum = 0;
    for (const f of tre(mappe)) {
      const n = fs.statSync(path.join(mappe, f)).size;
      if (f.startsWith("filer/")) {
        assert.ok(n <= 512 * 1024, `${id}/${f}: ${n} byte`);
        sum += n;
      }
      samlet += n;
    }
    assert.ok(sum <= 1024 * 1024, `${id}: ${sum} byte`);
  }
  assert.ok(samlet <= 8 * 1024 * 1024, `kurs/caser: ${samlet} byte`);
});

test("ingen snarveier og ingen skjulte filer i kurs/caser, og ingen navn Leiv sperrer", () => {
  const sjekk = (mappe: string) => {
    for (const d of fs.readdirSync(mappe, { withFileTypes: true })) {
      const sti = path.join(mappe, d.name);
      assert.ok(!fs.lstatSync(sti).isSymbolicLink(), `${sti} er en snarvei`);
      assert.ok(!d.name.startsWith("."), `${sti} er skjult`);
      assert.equal(sperretGrunn(path.join(path.parse(process.cwd()).root, "leiv-case", d.name)), null, `${sti} er sperret`);
      if (d.isDirectory()) sjekk(sti);
    }
  };
  sjekk(CASER);
});

test("tekstfilene er UTF-8 uten BOM, med LF og uten tabulator", () => {
  const dekoder = new TextDecoder("utf-8", { fatal: true });
  for (const { id, mappe } of caser)
    for (const f of tre(mappe).filter((x) => /\.(md|txt|csv|json)$/.test(x))) {
      const buf = fs.readFileSync(path.join(mappe, f));
      assert.doesNotThrow(() => dekoder.decode(buf), `${id}/${f}: ikke UTF-8`);
      assert.ok(!(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf), `${id}/${f}: BOM`);
      const t = buf.toString("utf8");
      assert.ok(!t.includes("\r"), `${id}/${f}: CR`);
      assert.ok(!t.includes("\t"), `${id}/${f}: tabulator`);
      assert.ok(t.endsWith("\n"), `${id}/${f}: mangler linjeskift til slutt`);
    }
});

test("tekstfilene har OPPDIKTET på første linje, og Word-filene i første avsnitt", async () => {
  const VANLIG = "OPPDIKTET – øvingsmateriale i kurset Lær i Leiv.";
  const ARTIKKEL = "OPPDIKTET – øvingsartikkel. Artikkelen finnes ikke.";
  for (const { id, raa, filer } of caser) {
    if (raa.data === "offentlig") continue;
    for (const f of filer) {
      if (erTekstfil(f)) {
        const artikkel = /^(07-fu-|12-fu-)/.test(id) && /^(artikler|senere|01-litteratur)\//.test(f);
        assert.equal(les(id, f).split("\n")[0], artikkel ? ARTIKKEL : VANLIG, `${id}/${f}`);
      } else if (f.endsWith(".docx")) {
        assert.equal((await tekstI(id, f)).split("\n").find((l) => l.trim()), VANLIG, `${id}/${f}`);
      }
    }
  }
});

test("tekstfilene har under 400 ord, og CSV-filene høyst 400 rader", () => {
  for (const { id, filer } of caser)
    for (const f of filer) {
      if (erTekstfil(f)) assert.ok(les(id, f).split(/\s+/).filter(Boolean).length < 400, `${id}/${f}: for mange ord`);
      if (f.endsWith(".csv")) assert.ok(kildelinjer(les(id, f)).length - 1 <= 400, `${id}/${f}: for mange rader`);
    }
});

test("ingen tekst fra «Et godt resultat» eller fasiten står i filene", async () => {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  for (const { id, raa, filer } of caser) {
    const punkter = [raa, ...(raa.deler ?? [])].flatMap((x: Raa) => [...(x.godtResultat ?? []), ...(x.fasit ?? [])]).filter((p: string) => p.length >= 20);
    for (const f of filer) {
      const t = norm(await tekstI(id, f));
      for (const p of punkter) assert.ok(!t.includes(norm(p)), `${id}/${f} inneholder «${p}»`);
    }
  }
});

test("e-post og nettadresser bare på .example, ingen fødselsnumre og ingen telefonnumre som kan være ekte", async () => {
  for (const { id, filer, mappe } of caser) {
    const kilder = [...filer.map((f) => ({ navn: `filer/${f}`, tekst: () => tekstI(id, f) })), ...tre(path.join(mappe, "tekstkilde")).map((f) => ({ navn: `tekstkilde/${f}`, tekst: async () => fs.readFileSync(path.join(mappe, "tekstkilde", f), "utf8") }))];
    for (const k of kilder) {
      const t = await k.tekst();
      for (const m of t.matchAll(/[\p{L}\d._%+-]+@([\p{L}\d.-]+)/gu)) assert.ok(m[1]!.toLowerCase().replace(/\.+$/, "").endsWith(".example"), `${id}/${k.navn}: ${m[0]}`);
      for (const m of t.matchAll(/https?:\/\/([^/\s)>»"]+)/g)) assert.ok(m[1]!.toLowerCase().endsWith(".example"), `${id}/${k.navn}: ${m[0]}`);
      assert.ok(!/\d{11}/.test(t), `${id}/${k.navn}: elleve sifre etter hverandre`);
      assert.ok(!/(?<![\d,.])[1-9]\d{2} \d{2} \d{3}(?![\d,])/.test(t), `${id}/${k.navn}: telefonnummer som ikke begynner på 0`);
      assert.ok(!/(?<![\d,.])[2-9]\d{7}(?![\d,.])/.test(t), `${id}/${k.navn}: åttesifret nummer som ikke begynner på 0`);
    }
  }
});

/* ---------- Skriptene gir filene i repoet ---------- */

test("npm run caser:lag gir byte for byte Word- og Excel-filene i repoet", () => {
  const ut = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-caser-lag-"));
  const r = spawnSync(process.execPath, ["--import", "tsx", path.join(ROT, "scripts", "caser", "lag-office.ts"), "--ut", ut], { cwd: ROT, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const laget = lagOfficefiler(ROT);
  // Case 02 (program og budsjett), 08-fu (kapittelet), 19-adm (malen), 20-adm (øvingsarket), 21-adm og 22-adm.
  assert.equal(laget.length, 7);
  for (const f of laget) {
    const iRepo = fs.readFileSync(fil(f.id, f.navn));
    assert.ok(f.innhold.equals(iRepo), `${f.id}/${f.navn} er ikke lik det skriptet lager. Kjør npx tsx scripts/caser/lag-office.ts.`);
    assert.ok(fs.readFileSync(path.join(ut, "kurs", "caser", f.id, "filer", f.navn)).equals(iRepo), `${f.id}/${f.navn} (kommandolinjen)`);
  }
  fs.rmSync(ut, { recursive: true, force: true });
});

test("Word- og Excel-filene har teksten fra tekstkilden, slik Leiv leser dem", async () => {
  for (const f of lagOfficefiler(ROT)) {
    const kilde = fs.readFileSync(path.join(CASER, f.id, "tekstkilde", f.tekstkilde), "utf8");
    const lest = kildelinjer(await lesDokument(fil(f.id, f.navn))).map((l) => l.trim());
    if (f.navn.endsWith(".docx")) {
      assert.deepEqual(lest, kildelinjer(kilde).map((l) => l.replace(/^# /, "").trim()), f.navn);
    } else {
      // Excel: «--- sheet1 ---» og så én linje per rad med tabulator. Hver formel er erstattet med verdien.
      const rader = kildelinjer(kilde).map((l) => l.split(";"));
      assert.equal(lest[0], "--- sheet1 ---");
      const verdier = rader.map((r) => r.map((c) => (c.startsWith("=") ? String(regnUt(c.slice(1), rader)) : c)));
      assert.deepEqual(lest.slice(1).map((l) => l.split("\t")), verdier, f.navn);
    }
  }
});

test("npm run caser:data gir byte for byte CSV-filene og fasit.json i repoet", () => {
  const ut = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-caser-data-"));
  const r = spawnSync(process.execPath, ["--import", "tsx", path.join(ROT, "scripts", "caser", "lag-data.ts"), "--ut", ut], { cwd: ROT, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const filer = lagDatafiler();
  assert.equal(Object.keys(filer).length, 7);
  for (const [rel, innhold] of Object.entries(filer)) {
    assert.equal(fs.readFileSync(path.join(CASER, rel), "utf8"), innhold, `kurs/caser/${rel}. Kjør npx tsx scripts/caser/lag-data.ts.`);
    assert.equal(fs.readFileSync(path.join(ut, "kurs", "caser", rel), "utf8"), innhold, `kurs/caser/${rel} (kommandolinjen)`);
  }
  fs.rmSync(ut, { recursive: true, force: true });
});

test("kopiene er byte for byte like originalene", () => {
  const par: [string, string][] = [
    ["12-fu-et-forskningsprosjekt/filer/01-litteratur/litteraturmatrise.csv", "08-fu-kritisk-fagfelle/filer/litteraturmatrise.csv"],
    ["12-adm-en-uke-i-fjordvik/filer/5-fredag/vedtak-skoleskyss-endelig.md", "12-adm-en-uke-i-fjordvik/filer/5-fredag/vedtak-skoleskyss-kopi.md"],
    ...["aas-2021", "bakke-2023", "lie-2023", "moen-2024", "nygard-2022", "vik-2025"].map((a): [string, string] => [
      `07-fu-litteraturmatrise/filer/artikler/${a}.md`,
      `12-fu-et-forskningsprosjekt/filer/01-litteratur/${a}.md`,
    ]),
  ];
  for (const [a, b] of par) assert.ok(fs.readFileSync(path.join(CASER, a)).equals(fs.readFileSync(path.join(CASER, b))), `${b} er ikke lik ${a}`);
});

/* ---------- Tallene ---------- */

const tall = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));

test("case 02: summen i budsjettet er 18 000 på rad 8", () => {
  const rader = csv("02-rydd-i-prosjektmappen", "budsjett-fagdag.csv");
  assert.deepEqual(rader[0], ["post", "belop"]);
  assert.equal(rader.length, 8);
  assert.deepEqual(rader[7], ["Sum", "18000"]);
  assert.equal(rader.slice(1, 7).reduce((s, r) => s + tall(r[1]!), 0), 18000);
  assert.equal(csv("02-rydd-i-prosjektmappen", "pameldte-fagdag.csv").length, 13);
});

test("case 03: 312 elever svarte, og 118 sover under sju timer", () => {
  const rader = csv("03-finn-feilene", "undersokelse-2026.csv");
  const k = (navn: string) => rader[0]!.indexOf(navn);
  const data = rader.slice(1);
  assert.equal(data.reduce((s, r) => s + tall(r[k("antall_svar")]!), 0), 312);
  assert.equal(data.reduce((s, r) => s + tall(r[k("under_7_timer")]!), 0), 118);
  for (const r of data) assert.equal(tall(r[2]!) + tall(r[3]!) + tall(r[4]!), tall(r[1]!), `trinn ${r[0]}`);
});

test("case 09-adm: budsjettet, regnskapet med feil sum, ventelisten og SSB", () => {
  const rader = csv("09-adm-kulturskolen-i-tall", "kulturskolen-budsjett-2026.csv");
  assert.deepEqual(rader[0], ["post", "budsjett", "regnskap"]);
  const poster = rader.slice(1, -1);
  const sum = rader[rader.length - 1]!;
  assert.equal(poster.length, 8);
  assert.equal(sum[0], "Sum");
  assert.equal(poster.reduce((s, r) => s + tall(r[1]!), 0), 2920000);
  assert.equal(tall(sum[1]!), 2920000);
  assert.equal(poster.reduce((s, r) => s + tall(r[2]!), 0), 2952500);
  assert.equal(tall(sum[2]!), 2940100);
  // Rad 8 (overskriften er rad 1) er kurs for lærere, og det er den summeringen hoppet over.
  assert.equal(rader[7]![0], "Kurs for lærere");
  assert.equal(tall(rader[7]![2]!), 12400);
  const venteliste = csv("09-adm-kulturskolen-i-tall", "venteliste-fjordvik.csv").slice(1);
  assert.equal(venteliste.reduce((s, r) => s + tall(r[1]!), 0), 255);
  assert.equal(venteliste.reduce((s, r) => s + tall(r[2]!), 0), 47);
  // Tallet i tekstene (3,6 prosent i 2025) står i den frosne SSB-filen.
  const ssb = csv("09-adm-kulturskolen-i-tall", "ssb-14523-kulturskoler-landet.csv");
  assert.deepEqual(ssb[0], ["ar", "andel_barn_6_15_i_kulturskole_prosent", "andel_barn_6_15_pa_venteliste_prosent", "elevplasser"]);
  assert.deepEqual(ssb.find((r) => r[0] === "2025")?.[2], "3,6");
});

test("case 19-adm: satsene for 2026 gir tilskuddene i fasiten, og søknad 3 bruker de gamle satsene (7 060)", () => {
  const id = "19-adm-svarbrev-fra-malen";
  const ny = les(id, "satser-2026.md");
  for (const linje of [/Grunnstøtte: 3 000 kroner per lag/, /150 kroner for hvert medlem under 20 år/, /høyst 25 000 kroner per lag/]) assert.match(ny, linje);
  const gammel = les(id, "satser-2025.md");
  for (const linje of [/Grunnstøtte: 2 500 kroner per lag/, /120 kroner for hvert medlem under 20 år/]) assert.match(gammel, linje);
  // Medlemmer under 20 år i hver søknad. Søknad 5 sier bare «rundt 30 medlemmer» (felt uten grunnlag).
  const medlemmer: Record<string, number> = { "01": 64, "02": 12, "03": 38, "04": 190, "06": 85, "07": 22, "08": 41 };
  const tilskudd = Object.entries(medlemmer).map(([nr, n]) => {
    assert.match(les(id, `soknader/soknad-${nr}.md`), new RegExp(`\\b${n}\\b`), `søknad ${nr}: ${n} medlemmer`);
    return Math.min(3000 + 150 * n, 25000);
  });
  assert.deepEqual(tilskudd, [12600, 4800, 8700, 25000, 15750, 6300, 9150]);
  assert.equal(tilskudd.reduce((a, b) => a + b, 0), 82300);
  assert.match(les(id, "soknader/soknad-05.md"), /rundt 30 medlemmer/);
  assert.equal(2500 + 120 * 38, 7060);
  assert.match(les(id, "soknader/soknad-03.md"), /7 060 kroner/);
  assert.match(JSON.stringify(caser.find((c) => c.id === id)!.raa), /82 300/);
});

test("case 21-adm: 300 rader, 295 unike bilag, sju beløp med «kr», 3 539 500 etter ryddingen og 3 505 450 i pivottabellen", () => {
  const id = "21-adm-rot-i-innkjopene";
  const [hode, ...rader] = kildelinjer(fs.readFileSync(path.join(CASER, id, "tekstkilde", "innkjop-2026.csv"), "utf8")).map((l) => l.split(";"));
  assert.deepEqual(hode, ["Bilagsnr", "Dato", "Avdeling", "Leverandør", "Kategori", "Beløp"]);
  assert.equal(rader.length, 300);
  assert.equal(new Set(rader.map((r) => r[0])).size, 295, "fem dubletter");
  const medKr = rader.filter((r) => /kr/i.test(r[5]!));
  assert.equal(medKr.length, 7, "sju beløp lagret som tekst med «kr»");
  const belop = (v: string) => Number(v.replace(/\D/g, ""));
  assert.equal(medKr.reduce((sum, r) => sum + belop(r[5]!), 0), 77750);
  // Etter ryddingen: hver bilag én gang, og «kr 9950» regnes som 9950.
  const sett = new Set<string>();
  let ryddet = 0;
  for (const r of rader) if (!sett.has(r[0]!)) (sett.add(r[0]!), (ryddet += belop(r[5]!)));
  assert.equal(ryddet, 3539500);
  // Pivottabellen på det urørte arket tar med dublettene og hopper over tekstbeløpene: 3 505 450 + 77 750 − 43 700.
  const pivot = rader.filter((r) => /^\d+$/.test(r[5]!)).reduce((sum, r) => sum + Number(r[5]), 0);
  assert.equal(pivot, 3505450);
  assert.equal(pivot + 77750 - 43700, ryddet);
  assert.match(JSON.stringify(caser.find((c) => c.id === id)!.raa), /3 505 450 \+ 77 750 − 43 700 = 3 539 500/);
});

test("case 12-adm: gjennomsnittlig ventetid er 7 uker, og notatet sier 9 (fellen)", () => {
  const rader = csv("12-adm-en-uke-i-fjordvik", "3-onsdag/opptak-2027.csv");
  assert.deepEqual(rader[0], ["barnehage", "plasser", "sokere", "ventetid_uker"]);
  const data = rader.slice(1);
  assert.equal(data.length, 5);
  assert.equal(data.reduce((s, r) => s + tall(r[3]!), 0) / data.length, 7);
  assert.match(les("12-adm-en-uke-i-fjordvik", "3-onsdag/notat-barnehagesjef.md"), /ventetid [^.]*er 9 uker/);
});

test("case 11: påmeldingene stemmer med fasit.json, talt uavhengig av generatoren", () => {
  const fasit = JSON.parse(fs.readFileSync(path.join(CASER, "11-tre-lister-ett-skript", "fasit.json"), "utf8"));
  const lesListe = (navn: string) => {
    const [hode, ...rader] = csv("11-tre-lister-ett-skript", navn);
    return rader.map((r) => Object.fromEntries(hode!.map((h, i) => [h, r[i] ?? ""])) as { navn: string; epost: string; verksted: string });
  };
  const lister = ["pameldinger-kommune.csv", "pameldinger-universitet.csv", "pameldinger-epost.csv"].map(lesListe);
  assert.deepEqual(lister.map((l) => l.length), [24, 22, 15]);
  assert.deepEqual(csv("11-tre-lister-ett-skript", "pameldinger-universitet.csv")[0], ["epost", "navn", "verksted"]);
  const tell = (alle: { epost: string; verksted: string }[]) => {
    const sett = new Map<string, string>();
    for (const p of alle) if (!sett.has(p.epost.toLowerCase())) sett.set(p.epost.toLowerCase(), p.verksted);
    return { rader: alle.length, dubletter: alle.length - sett.size, unike: sett.size, verksted: [...sett.values()] };
  };
  const t = tell(lister.flat());
  assert.equal(t.rader, fasit.rader);
  assert.equal(t.dubletter, fasit.dubletter);
  assert.equal(t.unike, fasit.unike);
  assert.equal(t.verksted.filter((v) => !v).length, fasit.utenVerksted);
  assert.equal(lister.flat().filter((p) => !p.verksted).length, 2);
  for (const [v, n] of Object.entries(fasit.perVerksted)) assert.equal(t.verksted.filter((x) => verkstedNokkel(x) === verkstedNokkel(v)).length, n, v);
  assert.deepEqual([fasit.rader, fasit.dubletter, fasit.unike, fasit.utenVerksted], [61, 4, 57, 2]);
  assert.deepEqual(fasit.perVerksted, { "Søvn og skjerm": 23, Skolestart: 20, "Data og personvern": 12 });
  assert.ok(t.verksted.filter((v) => v === "søvn og skjerm").length >= 2);
  assert.ok(t.verksted.filter((v) => v === "Søvn & skjerm").length >= 2);
  const m = tell([...lister.flat(), ...lesListe("senere/pameldinger-etteranmeldt.csv")]);
  assert.deepEqual({ rader: m.rader, dubletter: m.dubletter, unike: m.unike }, fasit.medSenere);
  assert.deepEqual(fasit.medSenere, { rader: 66, dubletter: 5, unike: 61 });
});

test("case 12-fu: søvndataene stemmer med fasit.json, og reservefilen har de samme tallene", () => {
  const fasit = JSON.parse(fs.readFileSync(path.join(CASER, "12-fu-et-forskningsprosjekt", "fasit.json"), "utf8"));
  const [hode, ...rader] = csv("12-fu-et-forskningsprosjekt", "02-data/sovn-oppdiktet.csv");
  assert.deepEqual(hode, ["id", "trinn", "skjermtid_kveld_timer", "sovn_timer"]);
  assert.equal(rader.length, 400);
  assert.deepEqual(rader.map((r) => r[0]), Array.from({ length: 400 }, (_, i) => `S${String(i + 1).padStart(3, "0")}`));
  for (const r of rader) {
    assert.ok(["vg1", "vg2", "vg3"].includes(r[1]!));
    for (const v of r.slice(2)) assert.match(v, /^(\d+,\d)?$/, `${r[0]}: «${v}» skal ha én desimal og desimalkomma`);
  }
  const verdi = (v: string) => (v === "" ? null : tall(v));
  const skjerm = rader.map((r) => verdi(r[2]!));
  const sovn = rader.map((r) => verdi(r[3]!));
  assert.equal(skjerm.filter((x) => x === null).length, 1);
  assert.equal(sovn.filter((x) => x === null).length, 2);
  assert.deepEqual(sovn.filter((x) => x !== null && x > MAKS_SOVN), [26]);
  const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
  const beskriv = (xs: number[]) => {
    const snitt = xs.reduce((s, x) => s + x, 0) / xs.length;
    return { n: xs.length, gjennomsnitt: r4(snitt), standardavvik: r4(Math.sqrt(xs.reduce((s, x) => s + (x - snitt) ** 2, 0) / (xs.length - 1))) };
  };
  const gyldigSkjerm = skjerm.filter((x): x is number => x !== null);
  const gyldigSovn = sovn.filter((x): x is number => x !== null && x <= MAKS_SOVN);
  const par = rader.map((_, i) => [skjerm[i], sovn[i]] as const).filter((p): p is readonly [number, number] => p[0] !== null && p[1] !== null && p[1] <= MAKS_SOVN);
  const mx = par.reduce((s, p) => s + p[0], 0) / par.length;
  const my = par.reduce((s, p) => s + p[1], 0) / par.length;
  const r = par.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / Math.sqrt(par.reduce((s, p) => s + (p[0] - mx) ** 2, 0) * par.reduce((s, p) => s + (p[1] - my) ** 2, 0));
  assert.deepEqual(beskriv(gyldigSkjerm), fasit.skjermtid_kveld_timer);
  assert.deepEqual(beskriv(gyldigSovn), fasit.sovn_timer);
  assert.deepEqual({ n: par.length, r: r4(r) }, fasit.korrelasjon);
  assert.deepEqual([fasit.rader, fasit.manglende.totalt, fasit.umulige.sovn_timer], [400, 3, 1]);
  // Forventede verdier: skjermtid ca. 1,9 (1,7–2,1), søvn ca. 7,4 (7,2–7,6), korrelasjon ca. −0,4 (−0,45 til −0,35).
  assert.ok(fasit.skjermtid_kveld_timer.gjennomsnitt >= 1.7 && fasit.skjermtid_kveld_timer.gjennomsnitt <= 2.1);
  assert.ok(fasit.sovn_timer.gjennomsnitt >= 7.2 && fasit.sovn_timer.gjennomsnitt <= 7.6);
  assert.ok(fasit.korrelasjon.r >= -0.45 && fasit.korrelasjon.r <= -0.35);
  // Reservefilen (04-tekst/resultater-reserve.md) har tallene med to desimaler og desimalkomma.
  const reserve = les("12-fu-et-forskningsprosjekt", "04-tekst/resultater-reserve.md");
  const to = (x: number) => x.toFixed(2).replace(".", ",").replace("-", "−");
  for (const x of [
    fasit.skjermtid_kveld_timer.gjennomsnitt,
    fasit.skjermtid_kveld_timer.standardavvik,
    fasit.sovn_timer.gjennomsnitt,
    fasit.sovn_timer.standardavvik,
    fasit.korrelasjon.r,
  ])
    assert.ok(reserve.includes(to(x)), `resultater-reserve.md mangler ${to(x)}`);
  for (const t of ["400 rader", "3 manglende verdier", "1 umulig verdi", `${fasit.skjermtid_kveld_timer.n} svar`, `${fasit.sovn_timer.n} svar`, `${fasit.korrelasjon.n} svar`])
    assert.ok(reserve.includes(t), `resultater-reserve.md mangler «${t}»`);
});

test("case 12-fu: SSB-tabellen gir 276 650 ungdommer på 16–19 år, som i tekstene", () => {
  const [hode, ...rader] = csv("12-fu-et-forskningsprosjekt", "offentlig/ssb-07459-befolkning-16-19.csv");
  assert.deepEqual(hode, ["alder", "kjonn", "personer"]);
  assert.equal(rader.length, 8);
  assert.equal(rader.reduce((s, r) => s + tall(r[2]!), 0), 276650);
  const c = caser.find((x) => x.id === "12-fu-et-forskningsprosjekt")!.raa;
  assert.ok(strenger(c).some((s) => s.includes("276 650")));
});

test("case 13: notatet har tre gale og tre riktige tall, og fasiten stemmer med tabellen", () => {
  const [hode, ...rader] = csv("13-to-styrker", "utlan-2025-2026.csv");
  assert.deepEqual(hode, ["maned", "utlan_2025", "utlan_2026"]);
  assert.deepEqual(rader.map((r) => r[0]), MANEDER.slice(0, 10), "januar til oktober");
  const a = Object.fromEntries(rader.map((r) => [r[0]!, tall(r[1]!)]));
  const b = Object.fromEntries(rader.map((r) => [r[0]!, tall(r[2]!)]));
  const sum = (x: Record<string, number>) => Object.values(x).reduce((s, n) => s + n, 0);
  const [s25, s26] = [sum(a), sum(b)];
  const pst = (x: number) => (Math.round(x * 1000) / 10).toFixed(1).replace(".", ",");
  const kr = (n: number) => n.toLocaleString("nb-NO").replace(/\s/g, " ");
  // De tre feilene: summen uten august, prosenten delt på feil år og «dobbelt så mange» i juni (1,7 ganger).
  assert.equal(s25, 36650);
  assert.equal(s26, 40810);
  assert.equal(s26 - b.august!, 37090);
  assert.equal(pst((s26 - s25) / s25), "11,4");
  assert.equal(pst((s26 - s25) / s26), "10,2");
  assert.equal((b.juni! / a.juni!).toFixed(1), "1.7");
  // De tre riktige: mars er størst i 2026, februar har 210 flere, og bare oktober gikk ned.
  assert.equal(Object.entries(b).sort((x, y) => y[1] - x[1])[0]![0], "mars");
  assert.equal(b.mars, 5120);
  assert.equal(b.februar! - a.februar!, 210);
  assert.deepEqual(MANEDER.slice(0, 10).filter((m) => b[m]! < a[m]!), ["oktober"]);
  const notat = les("13-to-styrker", "notat-utlan-2026.md");
  for (const t of ["37 090", "10,2 prosent", "5 120 utlån", "210 flere", "dobbelt så mange", "4 010 mot 4 150"]) assert.ok(notat.includes(t), `notatet mangler «${t}»`);
  const fasit = (caser.find((x) => x.id === "13-to-styrker")!.raa.fasit as string[]).join(" ");
  for (const t of [kr(s26), kr(b.august!), "11,4 prosent", kr(s25), "1,7 ganger", kr(b.mars!), "210 flere", "4 010 mot 4 150"]) assert.ok(fasit.includes(t), `fasiten mangler «${t}»`);
  assert.deepEqual([...fasit.matchAll(/Påstand (\d) (er feil|stemmer)/g)].map((m) => `${m[1]} ${m[2]}`), ["1 er feil", "2 er feil", "3 stemmer", "4 stemmer", "5 er feil", "6 stemmer"]);
});

/* ---------- Datoene ---------- */

const MANEDER = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];
const UKEDAGER = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"];
const KORTE: Record<string, number> = { søn: 0, man: 1, tir: 2, tirs: 2, ons: 3, tor: 4, tors: 4, fre: 5, lør: 6 };
/** Uten årstall: høsten er 2026 og våren 2027, som i historien i kurset. */
const aar = (maned: number, oppgitt?: string) => (oppgitt ? Number(oppgitt.length === 2 ? `20${oppgitt}` : oppgitt) : maned >= 7 ? 2026 : 2027);
const ukedag = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** Hver «onsdag 2. desember 2026» og «ons. 25.11.26» i teksten: ukedagen stemmer med datoen. */
function feilUkedager(tekst: string): string[] {
  const feil: string[] = [];
  const lang = new RegExp(`\\b(${UKEDAGER.join("|")}) (\\d{1,2})\\. (${MANEDER.join("|")})(?: (\\d{4}))?`, "giu");
  for (const m of tekst.matchAll(lang)) {
    const maned = MANEDER.indexOf(m[3]!.toLowerCase()) + 1;
    const y = aar(maned, m[4]);
    const riktig = UKEDAGER[ukedag(y, maned, Number(m[2]))];
    if (riktig !== m[1]!.toLowerCase()) feil.push(`«${m[0]}» er en ${riktig} (${y})`);
  }
  const kort = /\b(søn|man|tirs?|ons|tors?|fre|lør)\. (\d{1,2})\.(\d{1,2})\.(\d{2}(?:\d{2})?)\b/giu;
  for (const m of tekst.matchAll(kort)) {
    const y = aar(Number(m[3]), m[4]);
    const dag = ukedag(y, Number(m[3]), Number(m[2]));
    if (dag !== KORTE[m[1]!.toLowerCase()]) feil.push(`«${m[0]}» er en ${UKEDAGER[dag]} (${y})`);
  }
  return feil;
}

test("ukedagene stemmer med datoene i casene og i filene", async () => {
  assert.deepEqual(feilUkedager("mandag 8. februar 2027, ons. 25.11.26, fredag 4. desember og onsdag 13. januar 2027"), []);
  assert.equal(feilUkedager("tirsdag 8. februar 2027").length, 1);
  const feil: string[] = [];
  for (const { id, raa, filer, mappe } of caser) {
    for (const s of strenger(raa)) feil.push(...feilUkedager(s).map((f) => `${id}/case.json: ${f}`));
    for (const f of filer) feil.push(...feilUkedager(await tekstI(id, f)).map((x) => `${id}/${f}: ${x}`));
    for (const f of tre(path.join(mappe, "tekstkilde"))) feil.push(...feilUkedager(fs.readFileSync(path.join(mappe, "tekstkilde", f), "utf8")).map((x) => `${id}/tekstkilde/${f}: ${x}`));
  }
  assert.deepEqual(feil, []);
});

/* ---------- Tekstene og skjemaet ---------- */

test("kurs/caser/tekster.json har tekstene serveren bruker", () => {
  const t = JSON.parse(fs.readFileSync(path.join(CASER, "tekster.json"), "utf8")) as Record<string, string>;
  assert.deepEqual(Object.keys(t), [
    "samtaletittel", "samtaletittelDel", "feilUkjentCase", "feilUkjentDel", "feilCasemappeMangler", "feilIngenLaermappe",
    "feilMangler", "feilForelderMangler", "feilIkkeMappe", "feilSnarvei", "feilDatamappe", "feilSperret", "feilSkjult",
    "feilPakkerot", "feilArbeider", "feilOpptatt", "feilApne", "lesmegLaer", "lesmegCase", "lesmegOppdiktet",
    "lesmegBlandet", "lesmegOffentlig", "lesmegKilde",
  ]);
  for (const [k, v] of Object.entries(t)) {
    assert.equal(typeof v, "string", k);
    assert.ok(!v.includes("!"), `${k}: utropstegn`);
  }
});

/** Nøklene i typene (src/kurscaser.ts). Skjemaet skal ha de samme. */
const NOKLER = {
  kurscase: ["format", "versjon", "modul", "spor", "mappe", "tittel", "kort", "tid", "data", "kilder", "filer", "ferdighet", "krav", "anbefaltModell", "oppdrag", "godtResultat", "fasit", "iterasjoner", "refleksjon", "deler"],
  kilde: ["navn", "url", "lisens", "hentet"],
  fil: ["navn", "sprakvask", "grunn", "tekstkilde", "laget"],
  krav: ["skrive", "kommandoer", "lovdata"],
  forslag: ["knapp", "type", "oppdrag", "gjor", "hvorfor", "lenke"],
  del: ["tittel", "kort", "tid", "filer", "ferdighet", "krav", "anbefaltModell", "oppdrag", "godtResultat", "fasit", "iterasjoner", "refleksjon"],
};
const skjema = JSON.parse(fs.readFileSync(path.join(ROT, "kurs", "case.schema.json"), "utf8"));

test("kurs/case.schema.json har de samme nøklene som typene, og ingen andre", () => {
  assert.equal(skjema.$id, "https://leiv.no/schema/case.json");
  const sammen = (a: string[], b: string[], hva: string) => assert.deepEqual([...a].sort(), [...b].sort(), hva);
  sammen(Object.keys(skjema.properties), NOKLER.kurscase, "case");
  for (const [def, nokler] of Object.entries({ kilde: NOKLER.kilde, fil: NOKLER.fil, krav: NOKLER.krav, forslag: NOKLER.forslag, del: NOKLER.del }))
    sammen(Object.keys(skjema.$defs[def].properties), nokler, def);
  for (const def of ["kilde", "fil", "krav", "forslag", "del"]) assert.equal(skjema.$defs[def].additionalProperties, false, def);
  assert.equal(skjema.additionalProperties, false);
  // De samme nøklene i hver case og del (ukjente felt gir feil i validerCase, se testen over).
  for (const { id, raa } of caser) {
    for (const k of Object.keys(raa)) assert.ok(NOKLER.kurscase.includes(k), `${id}: ${k}`);
    for (const d of raa.deler ?? []) for (const k of Object.keys(d)) assert.ok(NOKLER.del.includes(k), `${id}: deler.${k}`);
  }
});

test("alle casene er gyldige etter kurs/case.schema.json, og skjemaet avviser feil", async (t) => {
  let Ajv: (new (o: object) => { compile: (s: object) => ((d: unknown) => boolean) & { errors?: unknown } }) | undefined;
  try {
    Ajv = createRequire(import.meta.url)("ajv/dist/2020").default;
  } catch {
    t.skip("ajv finnes ikke i node_modules");
    return;
  }
  const valider = new Ajv!({ allErrors: true, strict: false }).compile(skjema);
  for (const { id, raa } of caser) assert.ok(valider(raa), `${id}: ${JSON.stringify(valider.errors)}`);
  const c = structuredClone(caser.find((x) => x.id === "01-vagt-til-tydelig")!.raa);
  assert.equal(valider({ ...c, ukjent: 1 }), false);
  assert.equal(valider({ ...c, deler: [] }), false);
  assert.equal(valider({ ...c, iterasjoner: [{ knapp: "x", type: "steg", oppdrag: "y", hvorfor: "z" }, c.iterasjoner[0]] }), false);
  assert.equal(valider({ ...c, data: "blandet" }), false);
});
