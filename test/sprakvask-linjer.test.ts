/**
 * Linjeskiftene i språkvasken: i referatet og brevet agenten vasket med Borealis, havnet overskrifter og
 * felt på samme linje («Møte: … Dato: … Tid og sted: …», «**Klagen din** Fristen …»). Borealis kan slå sammen linjer, ta
 * bort tomme linjer og mellomrommene som gir hardt linjeskift i Markdown. Den vaskede teksten settes nå inn i originalens
 * linjestruktur (`medStruktur` i src/borealis.ts). Borealis får aldri en setningsbit (da diktet modellen opp
 * en hjemmel), det blir ingen ekstra kall, og linjer som slutter midt i en setning, hører sammen.
 * Borealis er en falsk Ollama som skriver om ordene og ødelegger linjene på den måten testen ber om.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-vasklinjer-"));
process.env.LEIV_HJEM = hjem;

/** Slik den falske Borealis ødelegger linjene. */
let modus: "uendret" | "tomme-og-mellomrom" | "slaa-sammen" | "reflyt" | "fullfor" = "uendret";
const sendt: string[] = [];
const omskriv = (t: string) =>
  t
    .replace(/blir behandlet/g, "behandles")
    .replace(/ble avholdt/g, "var")
    .replace(/foreta en vurdering av/g, "vurdere")
    .replace(/har blitt behandlet/g, "er behandlet")
    .replace(/Dersom/g, "Hvis");
const ollama = http.createServer(async (req, res) => {
  let kropp = "";
  for await (const d of req) kropp += d;
  res.setHeader("content-type", "application/json");
  if (req.url === "/api/version") return res.end(JSON.stringify({ version: "test" }));
  if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M", size: 3.3e9 }] }));
  if (req.url === "/api/chat") {
    const m = JSON.parse(kropp).messages as { content: string }[];
    const tekst = m[1]!.content.replace(/^Språkvask denne teksten:\n\n/, "");
    sendt.push(tekst);
    let svar = omskriv(tekst);
    if (modus === "tomme-og-mellomrom") svar = svar.replace(/[ \t]+$/gm, "").replace(/\n{2,}/g, "\n");
    if (modus === "slaa-sammen") svar = svar.replace(/\s*\n\s*/g, " ");
    // Reflyt: linjene i hvert avsnitt blir én linje, slik en språkmodell ofte gjør med tekst limt inn fra PDF.
    if (modus === "reflyt") svar = svar.split(/\n\s*\n/).map((a) => a.replace(/\s*\n\s*/g, " ").trim()).join("\n\n");
    // Fullfører setningsbiter: en tekst som slutter midt i en setning, får en oppdiktet hjemmel (som ekte Borealis 4B gjorde).
    if (modus === "fullfor" && !/[.!?:]\s*$/.test(svar)) svar = `${svar.trimEnd()} i § 1-3 i forskrift om støtte til kulturformidling.`;
    return res.end(JSON.stringify({ message: { content: svar } }));
  }
  res.statusCode = 404;
  res.end("{}");
});
await new Promise<void>((r) => ollama.listen(0, "127.0.0.1", () => r()));
const port = (ollama.address() as AddressInfo).port;
fs.writeFileSync(
  path.join(hjem, "konfig.json"),
  JSON.stringify({ borealis: { aktiv: true, modell: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M", ollamaUrl: `http://127.0.0.1:${port}`, avslatt: false } }),
);

const { sprakvask, medSammeLinjer, medStruktur, kontrollerVask, midtISetning } = await import("../src/borealis.ts");
const { svarBlokker, markdownTilHtml } = await import("../ui/src/markdown.ts");
const { utforVerktoy } = await import("../src/agent/verktoy.ts");

after(() => {
  ollama.close();
  fs.rmSync(hjem, { recursive: true, force: true });
});

const REFERAT = [
  "# Referat fra møte i oppvekstutvalget",
  "",
  "Møte: Oppvekstutvalget",
  "Dato: 24. november 2026",
  "Tid og sted: Kl. 09.00–11.30, møterom 2",
  "",
  "**Møteleder:** Kari Nordmann  ",
  "**Referent:** Ola Hansen",
  "",
  "## Saker",
  "",
  "1. Skoleskyss for elever ved Fjordvik skole",
  "   - Saken blir behandlet på nytt i neste møte.",
  "   - Administrasjonen skal foreta en vurdering av skoleveien.",
  "2. Budsjett for 2027",
  "",
  "**Klagen din**  ",
  "Fristen for å klage er tre uker. Klagen blir behandlet av kommunen.",
  "",
  "Møtet ble avholdt i rådhuset.",
  "Neste møte er 8. desember 2026.",
  "",
  "| Sak | Ansvar |",
  "| --- | --- |",
  "| Skoleskyss | Kari |",
  "",
  "```",
  "blir behandlet  ",
  "```",
  "",
].join("\n");

/** Det vi venter: samme linjer, bare med ordene skrevet om (ikke i koden). */
const VENTET = REFERAT.split("\n")
  .map((l, i, alle) => (alle[i - 1] === "```" ? l : omskriv(l)))
  .join("\n");

test("Borealis tar bort tomme linjer og harde linjeskift: originalens linjer settes tilbake", async () => {
  modus = "tomme-og-mellomrom";
  sendt.length = 0;
  const r = await sprakvask(REFERAT, { mal: "bokmål" });
  assert.equal(r.vasket, true);
  assert.equal(r.tekst, VENTET);
  assert.equal(sendt.length, 1, "ett kall holder når linjene kan pares");
});

test("Borealis slår sammen alle linjene: ett kall, og felt, overskrifter, lister, tabell og kode står på hver sin linje", async () => {
  modus = "slaa-sammen";
  sendt.length = 0;
  const r = await sprakvask(REFERAT, { mal: "bokmål" });
  assert.equal(r.tekst, VENTET);
  const linjer = r.tekst.split("\n");
  for (const felt of ["Møte: Oppvekstutvalget", "Dato: 24. november 2026", "**Klagen din**  ", "## Saker", "2. Budsjett for 2027"]) {
    assert.ok(linjer.includes(felt), `«${felt}» står på egen linje`);
  }
  assert.ok(linjer.includes("   - Saken behandles på nytt i neste møte."), "punktet er vasket og står i lista");
  assert.deepEqual(sendt, [REFERAT], "ett kall med hele teksten, ingen ekstra kall");
});

/** Tekst limt inn fra en PDF: linjeskift midt i setningene. */
const PDF = [
  "Vedtak om skoleskyss",
  "Din søknad om skoleskyss har blitt behandlet og det er fattet",
  "vedtak om at søknaden ikke kan innvilges. Kommunen har lagt",
  "vekt på at skoleveien ikke er særlig farlig.",
  "",
  "Klageadgang",
  "Dersom du ikke er fornøyd med vedtaket kan det påklages",
  "innen tre uker fra du mottok dette brevet.",
].join("\n");

test("tekst fra PDF med linjeskift midt i setningene: ett kall, setningene står samlet og overskriftene på egen linje", async () => {
  for (const m of ["reflyt", "slaa-sammen"] as const) {
    modus = m;
    sendt.length = 0;
    const r = await sprakvask(PDF, { mal: "bokmål" });
    assert.deepEqual(sendt, [PDF], `${m}: Borealis fikk hele teksten én gang, aldri en setningsbit`);
    assert.equal(
      r.tekst,
      [
        "Vedtak om skoleskyss",
        "Din søknad om skoleskyss er behandlet og det er fattet vedtak om at søknaden ikke kan innvilges. Kommunen har lagt vekt på at skoleveien ikke er særlig farlig.",
        "",
        "Klageadgang",
        "Hvis du ikke er fornøyd med vedtaket kan det påklages innen tre uker fra du mottok dette brevet.",
      ].join("\n"),
      m,
    );
    assert.deepEqual(r.advarsler, []);
  }
});

test("en Borealis som fullfører setningsbiter, får aldri en bit, og det som kommer til, gir en advarsel", async () => {
  modus = "fullfor";
  sendt.length = 0;
  const r = await sprakvask(PDF, { mal: "bokmål" });
  assert.deepEqual(sendt, [PDF]);
  assert.doesNotMatch(r.tekst, /§ 1-3|kulturformidling/);
  // Får modellen likevel en tekst som slutter midt i en setning, sier kontrollen fra om hjemmelen som kom til.
  const bit = await sprakvask("Kommunen har lagt", { mal: "bokmål" });
  assert.match(bit.advarsler.join(" "), /«§ 1-3» står i den vaskede teksten, men ikke i originalen/);
});

test("malen for møtereferat (ferdigheten moetereferat) med reflyt: ett kall, og feltene og tabellen står", async () => {
  const mal = fs.readFileSync(path.join(import.meta.dirname, "..", "ferdigheter", "moetereferat", "SKILL.md"), "utf8");
  const referat = /```\n([\s\S]*?)```/.exec(mal.slice(mal.indexOf("## Mal")))![1]!;
  assert.match(referat, /^Møte: /m);
  // Malen har ikke linjeskift midt i setningene lenger.
  for (const [a, b] of referat.split("\n").map((l, i, alle) => [l, alle[i + 1] ?? ""] as const)) {
    assert.ok(!(a.trim() && !/[.!?:;|\]]\s*$/.test(a) && /^\p{Ll}/u.test(b)), `linjeskift midt i en setning: «${a}⏎${b}»`);
  }
  modus = "reflyt";
  sendt.length = 0;
  const r = await sprakvask(referat, { mal: "bokmål" });
  assert.equal(sendt.length, 1);
  // Den falske Borealis endret ingen ord her: da står teksten med de samme linjene.
  assert.equal(r.tekst, referat);
  for (const linje of ["Møte: Prosjektgruppen for nytt fagsystem", "Forfall: Per Olsen", "| Nr. | Hva                                      | Ansvarlig   | Frist       |"]) {
    assert.ok(r.tekst.split("\n").includes(linje), linje);
  }
});

test("uendret tekst er helt lik, også med tomme linjer til slutt og \\r\\n", async () => {
  modus = "uendret";
  const tekst = "Vedtak om skoleskyss\r\nDin søknad er avslått.\r\n\r\nKlageadgang\r\nDu kan klage innen tre uker.\r\n";
  assert.equal((await sprakvask(tekst, { mal: "bokmål" })).tekst, tekst);
  assert.equal((await sprakvask("Hei.\n\n\n", { mal: "bokmål" })).tekst, "Hei.\n\n\n");
});

test("lange tekster deles i biter uten at linjeskiftene mellom bitene endres", async () => {
  modus = "tomme-og-mellomrom";
  const avsnitt = Array.from({ length: 160 }, (_, i) => `Avsnitt ${i + 1}: Saken blir behandlet.\nDato: ${i + 1}. mars`);
  const tekst = avsnitt.map((a, i) => a + (i % 3 === 0 ? "\n\n\n" : "\n\n")).join("");
  assert.ok(tekst.length > 6000);
  sendt.length = 0;
  const r = await sprakvask(tekst, { mal: "bokmål" });
  assert.ok(sendt.length > 1, "teksten ble delt");
  assert.equal(r.tekst, omskriv(tekst));
});

test("medStruktur: linjene som hører sammen, blir én linje, og felt, punkter, \\r\\n og etiketter står", () => {
  // Et punkt som fortsetter på neste linje, blir ett punkt. Merket og innrykket står.
  assert.equal(medStruktur("- Saken blir\n  behandlet i mai.\n- Neste punkt.", "- Saken behandles i mai. - Neste punkt."), "- Saken behandles i mai.\n- Neste punkt.");
  // \r\n og tomme linjer står.
  assert.equal(medStruktur("Klageadgang\r\nDersom du vil\r\nklage, skriv.\r\n\r\nSlutt.\r\n", "Klageadgang Hvis du vil klage, skriv. Slutt."), "Klageadgang\r\nHvis du vil klage, skriv.\r\n\r\nSlutt.\r\n");
  // Tar Borealis bort etiketten da linjene ble slått sammen, settes den inn igjen, og kommaet fra sammenslåingen tas bort.
  assert.equal(medStruktur("Møte: Utvalget\nDato: 24. november", "Møte: Utvalget, 24. november"), "Møte: Utvalget\nDato: 24. november");
  // Linjer som slutter med punktum, kolon eller en uthevet overskrift, er struktur, også når neste linje begynner med liten bokstav.
  assert.equal(medStruktur("**Merk**\nfristen er kort.\nSlutt.", "**Merk** fristen er svært kort. Slutt."), "**Merk**\nfristen er svært kort.\nSlutt.");
  // Står ordene som før, beholdes originalens linjer og mellomrom.
  assert.equal(medStruktur("Det ble påpekt at\nplanen må bli konkret.\n\n| A  | B |", "Det ble påpekt at planen må bli konkret.\n\n| A | B |"), "Det ble påpekt at\nplanen må bli konkret.\n\n| A  | B |");
});

test("kontrollerVask advarer om hjemler, tall, datoer og navn som kommer til", () => {
  const original = "Kommunen har vurdert søknaden din etter opplæringslova § 4-1. Fristen er tre uker.";
  const nye = { nye: true };
  assert.deepEqual(kontrollerVask(original, "Kommunen har vurdert søknaden etter opplæringslova § 4-1. Du har tre uker.", nye), []);
  const vasket = "Kommunen har vurdert søknaden din etter opplæringslova § 4-1 og § 1-3 i forskriften. Fristen er 21 dager fra 24. november, sier Hansen.";
  const advarsler = kontrollerVask(original, vasket, nye);
  for (const ny of ["§ 1-3", "21", "24. november", "Hansen"]) assert.ok(advarsler.some((a) => a.startsWith(`«${ny}» står i den vaskede teksten`)), `${ny}: ${advarsler.join(" | ")}`);
  // Stor forbokstav først i en setning er ikke et navn. Uten `nye` meldes bare det som mangler, som før (skriptene for innhold).
  assert.deepEqual(kontrollerVask("du kan klage.", "Du kan klage. Hvis du vil.", nye), []);
  assert.deepEqual(kontrollerVask(original, vasket), []);
});

test("medSammeLinjer: merker og harde linjeskift fra originalen, innholdet fra vasken", () => {
  assert.equal(medSammeLinjer("- punkt én  \n- punkt to", "* Punkt én\n* Punkt to"), "- Punkt én  \n- Punkt to");
  assert.equal(medSammeLinjer("## Klagen din\nFristen er tre uker.", "Klagen din\nFristen er tre uker."), "## Klagen din\nFristen er tre uker.");
  // «24. november» er en dato, ikke et nummer i en liste.
  assert.equal(medSammeLinjer("24. november ble det holdt møte.", "Den 24. november var det møte."), "Den 24. november var det møte.");
  // Et avsnitt som ble delt i to, settes sammen igjen. To linjer som ble én, kan ikke pares.
  assert.equal(medSammeLinjer("Saken blir behandlet. Fristen er tre uker.", "Saken behandles.\nFristen er tre uker."), "Saken behandles. Fristen er tre uker.");
  assert.equal(medSammeLinjer("Møte: Utvalget\nDato: 24.11", "Møte: Utvalget Dato: 24.11"), null);
});

test("linjene i en tekst leses i lineær tid, også lange linjer med mange skilletegn eller mellomrom", () => {
  const t0 = performance.now();
  assert.equal(midtISetning(`${".,".repeat(100_000)}a`, "neste"), true);
  assert.equal(midtISetning(".,".repeat(100_000), "neste"), false);
  assert.equal(midtISetning(`a${" ".repeat(100_000)}b`, "neste"), true);
  assert.equal(medSammeLinjer(`a${" ".repeat(100_000)}b\nc`, `A${" ".repeat(100_000)}b\nc`), `A${" ".repeat(100_000)}b\nc`);
  assert.ok(performance.now() - t0 < 1000, `${(performance.now() - t0).toFixed(0)} ms`);
  // Samme regler som før: tegn etter siste bokstav teller, og hardt linjeskift (to mellomrom eller \) står.
  assert.equal(midtISetning("Slutt.»", "neste"), false);
  assert.equal(midtISetning("Slutt»", "neste"), true);
  assert.equal(midtISetning("Svar: 𝐀", "neste"), true);
  assert.equal(midtISetning("ord   ", "neste"), false);
  assert.equal(midtISetning("ord\\", "neste"), false);
  assert.equal(medSammeLinjer("- punkt én   \n- punkt to", "* Punkt én\n* Punkt to"), "- Punkt én   \n- Punkt to");
  assert.equal(medSammeLinjer("- punkt én\\\n- punkt to", "* Punkt én\n* Punkt to"), "- Punkt én\\\n- Punkt to");
});

test("sprakvask-verktøyet gir agenten teksten med linjene i behold", async () => {
  modus = "slaa-sammen";
  const r = await utforVerktoy(
    "sprakvask",
    { tekst: "**Klagen din**\nFristen for å klage er tre uker.\n\nMøte: Utvalget\nDato: 24. november 2026", mal: "bokmål" },
    { arbeidsmappe: hjem, tilgang: "spor-forst" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true },
  );
  assert.equal(r.feil, undefined);
  assert.match(r.innhold, /\*\*Klagen din\*\*\nFristen for å klage er tre uker\.\n\nMøte: Utvalget\nDato: 24\. november 2026/);
});

test("svaret i samtalen viser linjeskiftene: felt og en uthevet overskrift over avsnittet står på hver sin linje", () => {
  const html = svarBlokker("Møte: Utvalget\nDato: 24. november 2026\n\n**Klagen din**\nFristen er tre uker.")
    .map((b) => b.html)
    .join("");
  assert.match(html, /Møte: Utvalget<br>\s*Dato: 24\. november 2026/);
  assert.match(html, /<strong>Klagen din<\/strong><br>\s*Fristen er tre uker\./);
  // Ferdigheter, kurs og filmene bruker vanlig Markdown, der et enkelt linjeskift er et mellomrom, som før.
  assert.doesNotMatch(markdownTilHtml("Møte: Utvalget\nDato: 24.11"), /<br>/);
});

test("et linjeskift midt i en setning er et mellomrom i svaret, og .md-filer i panelet bruker vanlig Markdown", () => {
  const html = (t: string, valg?: { filer: boolean; vanligeLinjeskift?: boolean }) =>
    svarBlokker(t, valg)
      .map((b) => b.html)
      .join("");
  assert.doesNotMatch(html("Anbefalingen legges fram\nfor styringsgruppen 10. desember."), /<br>/);
  assert.match(html("Med vennlig hilsen\nKari Nordmann"), /hilsen<br>\s*Kari/);
  assert.doesNotMatch(html("- Et punkt som\n  fortsetter."), /<br>/);
  // Panelet: en fil med linjene brutt etter 80 tegn får ingen linjeskift midt i setningene, men harde linjeskift står.
  const panel = { filer: true, vanligeLinjeskift: true };
  assert.doesNotMatch(html("Møte: Utvalget\nDato: 24. november 2026", panel), /<br>/);
  assert.match(html("Hardt  \nlinjeskift", panel), /Hardt<br>/);
});

test("Språkvask-siden kjenner igjen en tekst Borealis ikke endret (skjermbilde 2ef376c-65)", async () => {
  const { erUendret } = await import("../ui/src/sprakvask.ts");
  const tekst = "Vedtak om skoleskyss\nDin søknad om skoleskyss har blitt behandlet.\n\nKlageadgang\nDersom du ikke er fornøyd …";
  assert.equal(erUendret(tekst, tekst), true);
  assert.equal(erUendret(tekst, `${tekst.replace(/\n/g, "\r\n")}\n`), true, "linjeslutt og tomme linjer til slutt teller ikke");
  assert.equal(erUendret(tekst, tekst.replace("har blitt behandlet", "er behandlet")), false);
  assert.equal(erUendret("Møte: A\nDato: B", "Møte: A Dato: B"), false, "et linjeskift som forsvant, er en endring");
});
