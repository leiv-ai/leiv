import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import zlib from "node:zlib";

// Isoler testene fra brukerens ekte ~/.leiv og pek Ollama mot en testserver.
const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-test-"));
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:47911";

const { tolkLov, kraftstatus, tilTekst } = await import("../src/lovdata.ts");
const { kontrollerVask, hardeElementer, sprakvask } = await import("../src/borealis.ts");
const { trygSti, utforVerktoy, validerInput } = await import("../src/agent/verktoy.ts");
const { tolkFrontmatter, listFerdigheter, listKurs, lesKursmodul, caseIder } = await import("../src/innhold.ts");
const { lesZip } = await import("../src/agent/dokumenter.ts");
const { anbefalBorealis } = await import("../src/maskinvare.ts");
const { byggSystemprompt } = await import("../src/agent/systemprompt.ts");
const { lesKonfig } = await import("../src/konfig.ts");

/* ---------- Falsk Ollama med «Borealis» ---------- */
let ollama: http.Server;
before(async () => {
  ollama = http.createServer(async (req, res) => {
    let kropp = "";
    for await (const d of req) kropp += d;
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/version") return res.end(JSON.stringify({ version: "test" }));
    if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M", size: 2.5e9 }] }));
    if (req.url === "/api/chat") {
      const m = JSON.parse(kropp).messages as { content: string }[];
      const tekst = m[1].content.replace(/^Språkvask denne teksten:\n\n/, "");
      // Simulerer en vask som (feilaktig) mister et tall.
      return res.end(JSON.stringify({ message: { content: `Her er den vaskede teksten: ${tekst.replace("utgjør", "er").replace("15 000", "")}` } }));
    }
    res.statusCode = 404;
    res.end("{}");
  });
  await new Promise<void>((r) => ollama.listen(47911, "127.0.0.1", () => r()));
});
after(() => {
  ollama.close();
  fs.rmSync(hjem, { recursive: true, force: true });
});

/* ---------- Lovdata ---------- */
const LOVHTML = `<!DOCTYPE html><html><body><header><dl>
<dd class="dokid">NL/lov/1967-02-10</dd><dd class="refid">lov/1967-02-10</dd>
<dd class="title">Lov om behandlingsmåten i forvaltningssaker (forvaltningsloven)</dd>
<dd class="titleShort">Forvaltningsloven – fvl</dd><dd class="dateInForce">1970-01-01</dd>
<dd class="lastChangeInForce">2026-01-01</dd></dl></header><main class="documentBody">
<article class="legalArticle" data-name="§24" id="p24"><h3 class="legalArticleHeader"><span class="legalArticleValue">§ 24</span>.<span class="legalArticleTitle">(når enkeltvedtak skal grunngis).</span></h3>
<article class="legalP">Enkeltvedtak skal grunngis.</article><article class="changesToParent">Endret ved lov …</article></article>
<article class="legalArticle" data-name="§25" id="p25"><h3 class="legalArticleHeader"><span class="legalArticleValue">§ 25</span>.<span class="legalArticleTitle">Begrunnelsens innhold (særlig &amp; viktig)</span></h3>
<article class="legalP">I begrunnelsen skal vises til de regler vedtaket bygger på.</article></article>
</main></body></html>`;

test("tolker lov, paragrafer og overskrifter fra Lovdata-HTML", () => {
  const lov = tolkLov(LOVHTML)!;
  assert.equal(lov.korttittel, "Forvaltningsloven – fvl");
  assert.equal(lov.paragrafer.length, 2);
  assert.equal(lov.paragrafer[0].navn, "§24");
  assert.equal(lov.paragrafer[0].overskrift, "når enkeltvedtak skal grunngis");
  assert.equal(lov.paragrafer[0].tekst, "Enkeltvedtak skal grunngis.");
  assert.equal(lov.paragrafer[1].overskrift, "Begrunnelsens innhold (særlig & viktig)");
});

test("vurderer om en lov er i kraft", () => {
  assert.equal(kraftstatus("1970-01-01", "2026-11-29"), "i-kraft");
  assert.equal(kraftstatus("Kongen bestemmer", "2026-11-29"), "ikke-i-kraft");
  assert.equal(kraftstatus("2026-07-01, Kongen bestemmer", "2026-11-29"), "delvis");
  assert.equal(kraftstatus("2027-01-01", "2026-11-29"), "ikke-i-kraft");
});

test("gjør HTML om til ren tekst med entiteter", () => {
  assert.equal(tilTekst("<p>A &amp; B&nbsp;&#167; 3</p>"), "A & B § 3");
});

test("setter listepunkter på egen linje", () => {
  // Et avsluttet <p> er et eget ledd (tom linje). Står listen inne i leddet, kommer punktene rett under innledningen.
  const html = '<p>Første ledd gjeld ikkje:</p><ol><li data-name="a.">dokument</li><li data-name="b.">utkast</li></ol>';
  assert.equal(tilTekst(html), "Første ledd gjeld ikkje:\n\na. dokument\nb. utkast");
  assert.equal(tilTekst('<p>Gjeld ikkje:<ol><li data-name="a.">x</li></ol></p>'), "Gjeld ikkje:\na. x");
});

/* ---------- Språkvask ---------- */
test("finner tall, paragrafer og datoer som ikke må forsvinne", () => {
  const e = hardeElementer("Etter forvaltningsloven § 24 utgjør beløpet 15 000 kr, frist 01.12.2026.");
  assert.ok(e.some((x) => x.includes("§ 24")));
  assert.ok(e.some((x) => x.includes("15 000")));
  assert.ok(e.includes("01.12.2026"));
});

test("kontrollerVask varsler når et tall har forsvunnet", () => {
  const advarsler = kontrollerVask("Beløpet er 15 000 kr etter § 24.", "Beløpet er kr etter § 24.");
  assert.equal(advarsler.length, 1);
  assert.match(advarsler[0], /15 000/);
  assert.deepEqual(kontrollerVask("Se § 24.", "Se § 24."), []);
});

test("sprakvask bruker Borealis via Ollama og fanger opp endrede tall", async () => {
  const r = await sprakvask("Tilskuddet utgjør 15 000 kr etter § 24.");
  assert.equal(r.vasket, true);
  assert.equal(r.modell, "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M");
  assert.ok(!r.tekst.startsWith("Her er"), "fjerner innledning fra modellen");
  assert.ok(r.advarsler.some((a) => a.includes("15 000")));
});

/* ---------- Verktøy og sikkerhet ---------- */
test("trygSti nekter stier utenfor arbeidsmappen", () => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-mappe-"));
  assert.equal(trygSti(mappe, "a/b.txt"), path.join(fs.realpathSync(mappe), "a/b.txt"));
  assert.throws(() => trygSti(mappe, "../hemmelig.txt"), /utenfor arbeidsmappen/);
  fs.symlinkSync(os.tmpdir(), path.join(mappe, "lenke"));
  assert.throws(() => trygSti(mappe, "lenke/x.txt"), /utenfor arbeidsmappen/);
});

test("skriv_fil krever godkjenning i «Spør først» og respekterer avslag", async () => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-mappe-"));
  const ctx = (svar: boolean) => ({
    arbeidsmappe: mappe,
    tilgang: "spor-forst" as const,
    malform: "bokmål" as const,
    signal: new AbortController().signal,
    godkjenn: async () => svar,
  });
  const nei = await utforVerktoy("skriv_fil", { sti: "x.md", innhold: "hei" }, ctx(false));
  assert.equal(nei.feil, true);
  assert.equal(fs.existsSync(path.join(mappe, "x.md")), false);
  const ja = await utforVerktoy("skriv_fil", { sti: "x.md", innhold: "hei" }, ctx(true));
  assert.equal(ja.feil, undefined);
  assert.equal(fs.readFileSync(path.join(mappe, "x.md"), "utf8"), "hei");
  const red = await utforVerktoy("rediger_fil", { sti: "x.md", gammel_tekst: "hei", ny_tekst: "hallo" }, ctx(true));
  assert.equal(red.feil, undefined);
  assert.equal(fs.readFileSync(path.join(mappe, "x.md"), "utf8"), "hallo");
});

test("validerInput fanger manglende felt", () => {
  assert.equal(validerInput("les_fil", { sti: "a" }), null);
  assert.match(validerInput("les_fil", {})!, /sti/);
  assert.match(validerInput("finnes_ikke", {})!, /Ukjent/);
});

/* ---------- Dokumenter ---------- */
function lagZip(filer: Record<string, string>): Buffer {
  const lokale: Buffer[] = [];
  const sentral: Buffer[] = [];
  let pos = 0;
  for (const [navn, innhold] of Object.entries(filer)) {
    const data = zlib.deflateRawSync(Buffer.from(innhold));
    const n = Buffer.from(navn);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt16LE(n.length, 28);
    ch.writeUInt32LE(pos, 42);
    lokale.push(lh, n, data);
    sentral.push(ch, n);
    pos += 30 + n.length + data.length;
  }
  const sd = Buffer.concat(sentral);
  const slutt = Buffer.alloc(22);
  slutt.writeUInt32LE(0x06054b50, 0);
  slutt.writeUInt16LE(Object.keys(filer).length, 10);
  slutt.writeUInt32LE(sd.length, 12);
  slutt.writeUInt32LE(pos, 16);
  return Buffer.concat([...lokale, sd, slutt]);
}

test("leser tekst fra .docx", async () => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-mappe-"));
  const xml = `<w:document><w:body><w:p><w:r><w:t>Møtereferat</w:t></w:r></w:p><w:p><w:r><w:t>Vedtak: Budsjett godkjent.</w:t></w:r></w:p></w:body></w:document>`;
  fs.writeFileSync(path.join(mappe, "ref.docx"), lagZip({ "word/document.xml": xml }));
  assert.equal(lesZip(lagZip({ "a.txt": "hei" }), () => true).get("a.txt")?.toString(), "hei");
  const r = await utforVerktoy("les_fil", { sti: "ref.docx" }, {
    arbeidsmappe: mappe, tilgang: "spor-forst", malform: "bokmål", signal: new AbortController().signal, godkjenn: async () => true,
  });
  assert.match(r.innhold, /Møtereferat/);
  assert.match(r.innhold, /Budsjett godkjent/);
});

/* ---------- Innhold ---------- */
test("frontmatter tolkes", () => {
  const { data, kropp } = tolkFrontmatter("---\nnavn: test\ntittel: Prøve: med kolon\n---\n# Hei");
  assert.equal(data.navn, "test");
  assert.equal(data.tittel, "Prøve: med kolon");
  assert.equal(kropp, "# Hei");
});

test("alle ferdigheter har gyldig frontmatter og påkrevde seksjoner", () => {
  const ferdigheter = listFerdigheter();
  assert.ok(ferdigheter.length >= 20, `fant ${ferdigheter.length} ferdigheter`);
  for (const f of ferdigheter) {
    assert.ok(f.tittel && f.beskrivelse, `${f.navn} mangler tittel/beskrivelse`);
    assert.ok(["jus", "forvaltning", "skriving", "arbeid"].includes(f.kategori), `${f.navn} har ukjent kategori ${f.kategori}`);
    const tekst = fs.readFileSync(f.fil, "utf8");
    for (const s of ["## Når brukes denne ferdigheten", "## Fremgangsmåte", "## Sjekkliste"]) assert.ok(tekst.includes(s), `${f.navn} mangler «${s}»`);
  }
});

test("alle kursmoduler har gyldig quiz, øvelse og filmer", () => {
  // Like mange moduler som i spor.json: felles moduler står i begge spor, men er én fil.
  const spor = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "kurs", "spor.json"), "utf8")) as { spor: { moduler: string[] }[] };
  const ider = new Set(spor.spor.flatMap((s) => s.moduler));
  const moduler = listKurs();
  assert.deepEqual(moduler.map((m) => m.id).sort(), [...ider].sort(), "modulfilene er de samme som i spor.json");
  for (const m of moduler) {
    const { innhold } = lesKursmodul(m.id)!;
    // Øvelsen er en case: under «## Øvelse» står én ```case-blokk (tre i modul 4, én per
    // retning) og ingen ```oppdrag. De omfattende har «### Del 1: …» til «### Del 4: …» med én blokk hver, med
    // del: 1 til del: 4 i rekkefølge. ```oppdrag andre steder i modulen er lov.
    // Hjemmeoppgavene (bare i personlig) og «Språkmodeller og agenter» har i stedet én ```oppdrag og ingen case.
    const ovelse = /^## Øvelse[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(innhold)?.[1];
    assert.ok(ovelse !== undefined, `${m.id}: «## Øvelse»`);
    const barePersonlig = m.spor.join() === "personlig";
    const personlig = barePersonlig || m.id === "18-sprakmodell-og-ki-agenter";
    if (personlig) assert.equal((ovelse.match(/```oppdrag/g) ?? []).length, 1, `${m.id}: én tekstøvelse`);
    else assert.doesNotMatch(ovelse, /```oppdrag/, `${m.id}: ingen oppdrag-blokk under «## Øvelse»`);
    for (const o of innhold.matchAll(/```oppdrag[ \t]*\n([\s\S]*?)```/g)) assert.ok(o[1]!.trim(), `${m.id}: tom oppdrag-blokk`);
    const blokker = caseIder(ovelse);
    if (m.omfattende) {
      const deler = [...ovelse.matchAll(/^### Del (\d): .+$/gm)].map((d) => Number(d[1]));
      assert.deepEqual(deler, [1, 2, 3, 4], `${m.id}: «### Del 1: …» til «### Del 4: …»`);
      const [forDel1, ...perDel] = ovelse.split(/^### Del \d: .+$/m);
      assert.equal(caseIder(forDel1!).length, 0, `${m.id}: case-blokkene står under delene`);
      assert.deepEqual(perDel.map((d) => caseIder(d).map((b) => b.del)), [[1], [2], [3], [4]], `${m.id}: én case-blokk per del, del: 1 til del: 4`);
      assert.equal(new Set(blokker.map((b) => b.id)).size, 1, `${m.id}: én case i fire deler`);
    } else {
      const antall = personlig ? 0 : Number.parseInt(m.id, 10) === 4 ? 3 : 1;
      assert.equal(blokker.length, antall, `${m.id}: ${antall} case-blokk(er) under «## Øvelse»`);
      assert.equal(new Set(blokker.map((b) => b.id)).size, antall, `${m.id}: ulike caser`);
      assert.ok(blokker.every((b) => b.del === undefined), `${m.id}: del: bare i de omfattende`);
    }
    const quiz = [...innhold.matchAll(/```quiz\s*\n([\s\S]*?)```/g)];
    assert.equal(quiz.length, 1, `${m.id}: én quiz`);
    const sporsmal = JSON.parse(quiz[0]![1]!) as { sporsmal: string; alternativer: string[]; riktig: number; forklaring: string }[];
    if (m.omfattende) assert.equal(sporsmal.length, 6, `${m.id}: 6 spørsmål`);
    else assert.ok(sporsmal.length >= 3 && sporsmal.length <= 4, `${m.id}: 3–4 spørsmål, fant ${sporsmal.length}`);
    for (const s of sporsmal) {
      assert.ok(s.sporsmal && s.forklaring, `${m.id}: spørsmål og forklaring`);
      assert.ok(Array.isArray(s.alternativer) && s.alternativer.length >= 2, `${m.id}: minst to alternativer`);
      assert.ok(Number.isInteger(s.riktig) && s.riktig >= 0 && s.riktig < s.alternativer.length, `${m.id}: ugyldig fasit`);
    }
    const snutterPerModul: Record<string, number> = { "13-modeller-og-styrke": 1 };
    assert.equal(m.snutter.length, barePersonlig ? 0 : snutterPerModul[m.id] ?? (m.omfattende ? 4 : 2), `${m.id}: antall filmblokker`);
  }
});

/* ---------- Maskinvare og systemprompt ---------- */
test("anbefaler riktig Borealis-størrelse", () => {
  const basis = { plattform: "linux" as const, arkitektur: "x64", gpuMinneGB: 0, appleSilicon: false, ledigDiskGB: 100 };
  assert.equal(anbefalBorealis({ ...basis, minneGB: 16 }).niva, "4b");
  assert.equal(anbefalBorealis({ ...basis, minneGB: 64 }).niva, "27b-tregt");
  assert.equal(anbefalBorealis({ ...basis, minneGB: 32, gpuMinneGB: 24 }).niva, "27b");
  assert.equal(anbefalBorealis({ ...basis, minneGB: 36, appleSilicon: true, plattform: "darwin" }).niva, "27b");
  assert.equal(anbefalBorealis({ ...basis, minneGB: 4 }).niva, "ingen");
  assert.equal(anbefalBorealis({ ...basis, minneGB: 64, ledigDiskGB: 2 }).niva, "ingen");
});

test("systemprompten er på norsk og har alle felt fylt ut", () => {
  const s = byggSystemprompt({ konfig: lesKonfig(), arbeidsmappe: "/tmp/x", tilgang: "spor-forst", leverandor: "ollama", borealisInstallert: true });
  assert.ok(!/\{[a-z_]+\}/.test(s), "ingen plassholdere igjen");
  assert.match(s, /NB Borealis/);
  assert.match(s, /forvaltningsvedtak/);
  assert.match(s, /lokal modell/);
});

/* ---------- Kontekst: vedlegg, @-filer, ferdigheter og verktøybrytere ---------- */
const { listFiler, lagreVedlegg, rensFilnavn, byggKontekst } = await import("../src/kontekst.ts");
const { aktiveVerktoy, VERKTOYGRUPPER } = await import("../src/agent/verktoy.ts");
const { claudeVerktoyregler } = await import("../src/leverandorer/ekstern.ts");

test("lagreVedlegg legger filen i vedlegg/ uten å overskrive", () => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-vedlegg-"));
  const a = lagreVedlegg(mappe, "notater.txt", Buffer.from("første"));
  const b = lagreVedlegg(mappe, "notater.txt", Buffer.from("andre"));
  assert.equal(a.sti, "vedlegg/notater.txt");
  assert.equal(b.sti, "vedlegg/notater (2).txt");
  assert.equal(fs.readFileSync(path.join(mappe, "vedlegg", "notater.txt"), "utf8"), "første");
  const c = lagreVedlegg(mappe, "../../etc/passwd", Buffer.from("x"));
  assert.equal(c.sti, "vedlegg/passwd");
  assert.equal(rensFilnavn('a<b>:"c|?*.txt'), "abc.txt");
  assert.equal(rensFilnavn("..."), "vedlegg");
});

test("listFiler finner filer, filtrerer på søk og hopper over skjulte mapper", () => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-filer-"));
  fs.mkdirSync(path.join(mappe, "saker", "2026"), { recursive: true });
  fs.mkdirSync(path.join(mappe, ".git"));
  fs.writeFileSync(path.join(mappe, "saker", "2026", "Vedtak søknad.docx"), "x");
  fs.writeFileSync(path.join(mappe, "notat.md"), "x");
  fs.writeFileSync(path.join(mappe, ".git", "config"), "x");
  const alle = listFiler(mappe);
  assert.deepEqual(alle.map((f) => f.sti).sort(), ["notat.md", "saker/2026/Vedtak søknad.docx"]);
  assert.deepEqual(listFiler(mappe, "vedtak 2026").map((f) => f.sti), ["saker/2026/Vedtak søknad.docx"]);
});

test("byggKontekst tar med innhold fra vedlegg og valgt ferdighet", async () => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-kontekst-"));
  fs.writeFileSync(path.join(mappe, "notater.txt"), "Budsjett 2027: Kari, frist 15.12.");
  fs.writeFileSync(path.join(mappe, "stor.txt"), "a".repeat(40_000));
  const k = await byggKontekst({ arbeidsmappe: mappe, vedlegg: ["notater.txt", "stor.txt", "mangler.txt", "../utenfor.txt"], ferdighet: "moetereferat" });
  assert.match(k, /<fil sti="notater.txt">\nBudsjett 2027/);
  assert.match(k, /<fil sti="stor.txt" tegn="40000">[\s\S]*for stor/);
  assert.match(k, /mangler.txt">\n\[Filen finnes ikke lenger/);
  assert.match(k, /utenfor arbeidsmappen/);
  assert.match(k, /<ferdighet navn="moetereferat">/);
  assert.equal(await byggKontekst({ arbeidsmappe: mappe }), "");
});

test("verktøybrytere fjerner verktøy og blokkerer kall til dem", async () => {
  const alle = aktiveVerktoy([]).map((v) => v.navn);
  const uten = aktiveVerktoy(["kommandoer", "filer-skriv", "filer-les"]).map((v) => v.navn);
  assert.ok(alle.includes("kjor_kommando"));
  assert.ok(!uten.includes("kjor_kommando") && !uten.includes("skriv_fil"));
  assert.ok(uten.includes("les_fil"), "lese filer kan ikke slås av");
  assert.ok(VERKTOYGRUPPER.every((g) => g.verktoy.length > 0));
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-av-"));
  const r = await utforVerktoy("kjor_kommando", { kommando: "echo hei" }, {
    arbeidsmappe: mappe, tilgang: "full", malform: "bokmål", signal: new AbortController().signal, godkjenn: async () => true, avslatteGrupper: ["kommandoer"],
  });
  assert.equal(r.feil, true);
  assert.match(r.innhold, /slått av/);
});

test("verktøybrytere oversettes til regler for Claude Code", () => {
  const r = claudeVerktoyregler(["kommandoer", "lovdata"]);
  assert.ok(r.nektet.includes("Bash"));
  assert.ok(r.nektet.includes("mcp__leiv__sok_lov"));
  assert.ok(!r.tillatt.includes("mcp__leiv__hent_paragraf"));
  assert.ok(r.tillatt.includes("mcp__leiv__sprakvask"));
  assert.deepEqual(claudeVerktoyregler([]).nektet, []);
});

/* ---------- Prosjekter ---------- */
const { opprettProsjekt, listProsjekter, oppdaterProsjekt, slettProsjekt } = await import("../src/prosjekter.ts");
test("prosjekter kan opprettes, endres og slettes", () => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-prosjekt-"));
  const p = opprettProsjekt({ navn: "  Byggesak Storgata  ", mappe, instruks: "Svar på nynorsk." });
  assert.equal(p.navn, "Byggesak Storgata");
  assert.ok(listProsjekter().some((x) => x.id === p.id));
  assert.equal(oppdaterProsjekt(p.id, { instruks: "" }).instruks, undefined);
  assert.throws(() => opprettProsjekt({ navn: "X", mappe: path.join(mappe, "finnes-ikke") }), /Mappen finnes ikke/);
  assert.throws(() => opprettProsjekt({ navn: " ", mappe }), /navn/);
  slettProsjekt(p.id);
  assert.ok(!listProsjekter().some((x) => x.id === p.id));
});
