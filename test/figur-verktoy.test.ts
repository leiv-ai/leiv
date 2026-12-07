/**
 * `lag_figur` og `les_tabell`: gjennom `utforVerktoy` (Leivs løkke),
 * den interne ruta for MCP, og MCP-serveren. Svartekstene, feilene, navn og overskriving, resultat/figurer/, atomisk
 * skriving, godkjenningen (input med bilde, «Tillat alltid» under lag_figur, avslag, «Full tilgang», planlagte oppgaver),
 * og listene i 3.5.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import http from "node:http";
import { spawn } from "node:child_process";

const REPO = path.resolve(import.meta.dirname, "..");
const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-figur-verktoy-")));
const hjem = path.join(rot, ".leiv");
const ui = path.join(rot, "ui");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(ui);
fs.writeFileSync(path.join(ui, "index.html"), "<!doctype html><title>Leiv</title>");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_UI = ui;
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.OLLAMA_HOST = "127.0.0.1:9";
delete process.env.LEIV_SKRIVEBORD;

const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(path.join(arbeid, "data"), { recursive: true });
const BNP = [2690.4, 2717.3, 2743.1, 2805.2, 2867.0, 2933.0, 2846.0, 2964.4, 3083.0, 3105.2, 3127.6, 3177.6];
const linjer = ["år;mål;verdi", ...BNP.map((v, i) => `${2014 + i};BNP-nivå (mrd. kr);${v.toFixed(1).replace(".", ",")}`)];
BNP.forEach((v, i) => {
  if (i) linjer.push(`${2014 + i};Årlig vekst (%);${((v / BNP[i - 1]! - 1) * 100).toFixed(1).replace(".", ",")}`);
});
fs.writeFileSync(path.join(arbeid, "data", "bnp.csv"), `${linjer.join("\n")}\n`);
fs.writeFileSync(path.join(arbeid, "sykefravaer.csv"), "avdeling;kvartal;fravær;ansatte\nHelse og omsorg;K1;9,8;412\nHelse og omsorg;K2;8,2;410\nSkole;K1;4,1;206\nSkole;K2;..;205\n");
fs.writeFileSync(path.join(arbeid, "notat.docx"), "x");

const { utforVerktoy, VERKTOY, VERKTOYGRUPPER } = await import("../src/agent/verktoy.ts");
const { lagFigur, glemFigurnumre, LAGFIGUR_TEKST } = await import("../src/figur/lag-figur.ts");
const { FIGURTEKST } = await import("../src/figur/spes.ts");
const { claudeVerktoyregler } = await import("../src/leverandorer/ekstern.ts");
const { vurderPlanlagtInnebygd } = await import("../src/koblinger/index.ts");
const { figurruter } = await import("../src/figur/ruter.ts");
const { beskrivHandling } = await import("../src/agent/interngodkjenning.ts");
const { startServer } = await import("../src/server.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");

type Godkjenning = { navn: string; input: Record<string, unknown>; beskrivelse: string; alltidNokkel?: string };
function ctx(valg: { tilgang?: "spor-forst" | "full"; svar?: boolean; mappe?: string } = {}) {
  const spurt: Godkjenning[] = [];
  return {
    spurt,
    ctx: {
      arbeidsmappe: valg.mappe ?? arbeid,
      tilgang: valg.tilgang ?? ("spor-forst" as const),
      malform: "bokmål" as const,
      signal: new AbortController().signal,
      godkjenn: async (navn: string, input: Record<string, unknown>, beskrivelse: string, v?: { alltidNokkel?: string }) => {
        spurt.push({ navn, input, beskrivelse, alltidNokkel: v?.alltidNokkel });
        return valg.svar ?? true;
      },
    },
  };
}

const BNP_KALL = {
  navn: "bnp",
  tittel: "BNP for Fastlands-Norge",
  undertittel: "Mrd. kr, faste priser. Kilde: SSB",
  beskrivelse: "BNP for Fastlands-Norge 2014–2025. Nivået stiger fra 2 690 til 3 178 mrd. kr, med et fall i 2020.",
  data: { fil: "data/bnp.csv" },
  type: "linje",
  x: "år",
  y: "verdi",
  meny: "mål",
};

test("lag_figur i Leivs løkke: svarteksten ordrett, filene og godkjenningen med bilde", async () => {
  glemFigurnumre();
  const { spurt, ctx: k } = ctx();
  const r = await utforVerktoy("lag_figur", BNP_KALL, k);
  assert.equal(r.feil, undefined, r.innhold);
  assert.equal(
    r.innhold,
    [
      "Laget figurer/bnp.vl.json (interaktiv) og figurer/bnp.png (1280 × 720) fra data/bnp.csv.",
      "Linje med 23 punkter: x = år (2014–2025), y = verdi (-3,0–3 177,6), meny for mål (2 valg).",
      "Vis den i svaret med denne linjen:",
      '![BNP for Fastlands-Norge 2014–2025. Nivået stiger fra 2 690 til 3 178 mrd. kr, med et fall i 2020.](figurer/bnp.vl.json "Figur 1: BNP for Fastlands-Norge")',
      "Bruk figurer/bnp.png i PowerPoint og Word, med beskrivelsen som tekstalternativ.",
    ].join("\n"),
  );
  assert.equal(spurt.length, 1);
  const g = spurt[0]!;
  assert.equal(g.navn, "lag_figur");
  assert.equal(g.beskrivelse, "Lagre figuren «figurer/bnp.png»");
  assert.equal(g.alltidNokkel, "lag_figur", "«Tillat alltid» lagres under lag_figur");
  assert.equal(g.input.sti, "figurer/bnp.png");
  assert.deepEqual(g.input.filer, ["figurer/bnp.vl.json", "figurer/bnp.png"]);
  assert.match(String(g.input.bilde), /^data:image\/png;base64,/);
  assert.ok(String(g.input.bilde).length <= 400_000);
  assert.deepEqual(Object.keys(g.input).sort(), ["bilde", "filer", "sti", "tittel"], "ikke agentens input");
  assert.equal(g.input.tittel, "BNP for Fastlands-Norge", "tittelen blir alt-teksten i kortet");
  const spes = JSON.parse(fs.readFileSync(path.join(arbeid, "figurer", "bnp.vl.json"), "utf8"));
  assert.deepEqual(spes.usermeta, { leiv: { versjon: 1, kilde: "data/bnp.csv" } });
  assert.equal(spes.$schema, "https://vega.github.io/schema/vega-lite/v6.json");
  assert.equal(spes.description, BNP_KALL.beskrivelse);
  assert.deepEqual(spes.title, { text: "BNP for Fastlands-Norge", subtitle: "Mrd. kr, faste priser. Kilde: SSB" });
  assert.equal(spes.width, "container");
  assert.equal(fs.readFileSync(path.join(arbeid, "figurer", "bnp.png")).readUInt32BE(0), 0x89504e47);
  // Atomisk skriving: ingen midlertidige filer igjen.
  assert.deepEqual(fs.readdirSync(path.join(arbeid, "figurer")).sort(), ["bnp.png", "bnp.vl.json"]);
});

test("overskriving bare med Leivs merke, ellers -2, og SVG og «Figur 2»", async () => {
  const { ctx: k } = ctx({ tilgang: "full" });
  const igjen = await utforVerktoy("lag_figur", { ...BNP_KALL, svg: true }, k);
  assert.match(igjen.innhold, /^Laget figurer\/bnp\.vl\.json \(interaktiv\), figurer\/bnp\.png \(1280 × 720\) og figurer\/bnp\.svg fra data\/bnp\.csv\./);
  assert.match(igjen.innhold, /"Figur 2: BNP for Fastlands-Norge"/);
  // En fremmed .vl.json og en PNG uten .vl.json ved siden av skal ikke overskrives.
  fs.writeFileSync(path.join(arbeid, "figurer", "fremmed.vl.json"), JSON.stringify({ mark: "bar" }));
  fs.writeFileSync(path.join(arbeid, "figurer", "bilde.png"), "ikke en figur");
  const a = await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "fremmed" }, k);
  assert.match(a.innhold, /figurer\/fremmed-2\.vl\.json/);
  const b = await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "bilde" }, k);
  assert.match(b.innhold, /figurer\/bilde-2\.png/);
  assert.equal(fs.readFileSync(path.join(arbeid, "figurer", "bilde.png"), "utf8"), "ikke en figur");
  assert.equal(JSON.parse(fs.readFileSync(path.join(arbeid, "figurer", "fremmed.vl.json"), "utf8")).usermeta, undefined);
});

test("resultat/figurer/ når mappen resultat finnes, og data i kallet", async () => {
  const mappe = path.join(rot, "med-resultat");
  fs.mkdirSync(path.join(mappe, "resultat"), { recursive: true });
  const { ctx: k } = ctx({ tilgang: "full", mappe });
  const r = await utforVerktoy(
    "lag_figur",
    { navn: "Min figur", tittel: "Salg", beskrivelse: "Salg per år.", data: { verdier: [{ år: 2024, salg: 10 }, { år: 2025, salg: 12.5 }] }, type: "stolpe", x: "år", y: "salg", format: "lysbilde" },
    k,
  );
  assert.match(r.innhold, /^Laget resultat\/figurer\/Min-figur\.vl\.json \(interaktiv\) og resultat\/figurer\/Min-figur\.png \(1920 × 1080\) fra dataene i kallet\./);
  assert.ok(fs.existsSync(path.join(mappe, "resultat", "figurer", "Min-figur.png")));
});

test("avslag, «Full tilgang» uten kort, og planlagte oppgaver med «les» får nei", async () => {
  const nei = ctx({ svar: false });
  const r = await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "avslatt" }, nei.ctx);
  assert.equal(r.feil, true);
  assert.match(r.innhold, /^Brukeren avslo handlingen/);
  assert.ok(!fs.existsSync(path.join(arbeid, "figurer", "avslatt.png")), "ingenting lagres");
  const full = ctx({ tilgang: "full" });
  await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "full" }, full.ctx);
  assert.equal(full.spurt.length, 0);
  const valg = (tillatelser: "les" | "skriv" | "full") => ({ tillatelser, arbeidsmappe: arbeid });
  assert.equal(vurderPlanlagtInnebygd("lag_figur", { sti: "figurer/bnp.png" }, valg("les")).utfall, "nekt");
  assert.equal(vurderPlanlagtInnebygd("lag_figur", { sti: "figurer/bnp.png" }, valg("skriv")).utfall, "fri");
  assert.equal(vurderPlanlagtInnebygd("mcp__leiv__lag_figur", { sti: "figurer/bnp.png" }, valg("les")).utfall, "nekt");
  assert.equal(vurderPlanlagtInnebygd("mcp__leiv__les_tabell", { sti: "sykefravaer.csv" }, valg("les")).utfall, "fri");
  assert.equal(vurderPlanlagtInnebygd("lag_figur", { sti: "../utenfor.png" }, valg("skriv")).utfall, "nekt");
});

test("feilene i 3.4 ordrett", async () => {
  const { ctx: k } = ctx({ tilgang: "full" });
  const feil = async (input: Record<string, unknown>) => {
    const r = await utforVerktoy("lag_figur", input, k);
    assert.equal(r.feil, true, `${JSON.stringify(input).slice(0, 200)} → ${r.innhold.slice(0, 200)}`);
    return r.innhold;
  };
  assert.equal(await feil({ ...BNP_KALL, spesifikasjon: { mark: "bar" } }), FIGURTEKST.f2);
  assert.equal(await feil({ ...BNP_KALL, type: undefined }), FIGURTEKST.f3);
  assert.equal(await feil({ ...BNP_KALL, data: undefined }), FIGURTEKST.f5);
  assert.equal(await feil({ ...BNP_KALL, navn: "../bnp" }), LAGFIGUR_TEKST.f16);
  assert.equal(await feil({ ...BNP_KALL, navn: "x".repeat(61) }), "navn er for lang (høyst 60 tegn).");
  assert.equal(await feil({ ...BNP_KALL, tittel: "x".repeat(121) }), "tittel er for lang (høyst 120 tegn).");
  assert.equal(await feil({ ...BNP_KALL, data: { fil: "notat.docx" } }), LAGFIGUR_TEKST.f18("notat.docx"));
  assert.equal(await feil({ ...BNP_KALL, x: "aar" }), FIGURTEKST.f1("aar", "data/bnp.csv", ["år", "mål", "verdi"]));
  assert.equal(await feil({ ...BNP_KALL, type: "kake", meny: undefined }), "Kake trenger y og farge.");
  assert.equal(await feil({ ...BNP_KALL, type: undefined, data: undefined, spesifikasjon: { mark: "bar", data: { url: "https://x" } } }), FIGURTEKST.f6("data.url"));
  // Med data.fil erstatter Leiv dataene i spesifikasjonen, men en adresse et annet sted avvises fortsatt.
  assert.equal(await feil({ ...BNP_KALL, type: undefined, spesifikasjon: { mark: "bar", transform: [{ lookup: "år", from: { data: { url: "https://x" }, key: "år" } }] } }), FIGURTEKST.f6("transform[0].from.data.url"));
  assert.equal(await feil({ ...BNP_KALL, type: undefined, spesifikasjon: { mark: "bar", encoding: { x: { field: "finnes" } } } }), FIGURTEKST.f1("finnes", "data/bnp.csv", ["år", "mål", "verdi"]));
  assert.equal(await feil({ ...BNP_KALL, data: { fil: "data/finnes-ikke.csv" } }), "Filen finnes ikke.");
  assert.equal(await feil({ ...BNP_KALL, data: { fil: "../../etc/passwd.csv" } }), "Filen ligger utenfor arbeidsmappen.");
  assert.equal(await feil({ ...BNP_KALL, data: { verdier: [{ a: { b: 1 } }] } }), LAGFIGUR_TEKST.verdier);
});

test("les_tabell: svarteksten med kolonner, de første radene, gruppering og merknader", async () => {
  const { ctx: k } = ctx();
  const r = await utforVerktoy("les_tabell", { sti: "sykefravaer.csv", rader: 2, grupper_etter: "avdeling", verdi: "fravær" }, k);
  assert.equal(r.feil, undefined, r.innhold);
  assert.equal(
    r.innhold,
    [
      "sykefravaer.csv: 4 rader, 4 kolonner. Skilletegn «;», desimalkomma.",
      "",
      "Kolonne   Type   Antall  Tomme  Sum      Snitt   Min  Maks",
      "avdeling  tekst  4       0      2 unike",
      "kvartal   tekst  4       0      2 unike",
      "fravær    tall   3       1      22,1     7,37    4,1  9,8",
      "ansatte   tall   4       0      1 233    308,25  205  412",
      "",
      "Sum av fravær per avdeling (2 grupper, størst først):",
      "Helse og omsorg  18,0",
      "Skole            4,1",
      "",
      "De første 2 radene:",
      "avdeling;kvartal;fravær;ansatte",
      "Helse og omsorg;K1;9,8;412",
      "Helse og omsorg;K2;8,2;410",
      "",
      "1 celle med «..», «:» eller «-» er lest som tom.",
    ].join("\n"),
  );
  assert.equal((await utforVerktoy("les_tabell", {}, k)).innhold, "Oppgi stien til filen (sti).");
  assert.equal((await utforVerktoy("les_tabell", { sti: "notat.docx" }, k)).innhold, LAGFIGUR_TEKST.f18("notat.docx"));
});

test("listene i 3.5: verktøyene, gruppene, Claude Codes regler og annotasjonene", async () => {
  assert.ok(VERKTOY.some((v) => v.navn === "lag_figur") && VERKTOY.some((v) => v.navn === "les_tabell"));
  const grupper = VERKTOYGRUPPER.map((g) => g.id);
  assert.equal(grupper[grupper.indexOf("filer-skriv") + 1], "figurer");
  assert.deepEqual(VERKTOYGRUPPER.find((g) => g.id === "figurer"), { id: "figurer", navn: "Figurer", beskrivelse: "Lage figurer og diagrammer i arbeidsmappen.", verktoy: ["lag_figur"] });
  assert.ok(VERKTOYGRUPPER.find((g) => g.id === "filer-les")!.verktoy.includes("les_tabell"));
  assert.ok(claudeVerktoyregler([]).tillatt.includes("mcp__leiv__lag_figur"));
  assert.ok(claudeVerktoyregler([]).tillatt.includes("mcp__leiv__les_tabell"));
  assert.ok(claudeVerktoyregler(["figurer"]).nektet.includes("mcp__leiv__lag_figur"));
  const { ctx: k } = ctx();
  const av = await utforVerktoy("lag_figur", BNP_KALL, { ...k, avslatteGrupper: ["figurer"] });
  assert.match(av.innhold, /er slått av av brukeren/);
});

test("den interne ruta: bildet går tilbake som MCP-bildeinnhold, og uten tur blir svaret «Fant ingen tur å godkjenne i.»", async () => {
  const ruter = figurruter({
    signer: { signer: () => "x", verifiser: () => null },
    hentOkt: () => ({ id: "o1", arbeidsmappe: arbeid }) as never,
    aktivArbeidsmappe: () => undefined,
    godkjenn: async (_o, beskrivelse, input) => {
      assert.equal(beskrivelse, "Lagre figuren «figurer/intern.png»");
      assert.match(String(input.bilde), /^data:image\/png;base64,/);
      return { godkjent: true };
    },
  });
  let svar: { status: number; data: { tekst: string; bilder: { data: string; mime: string }[]; feil?: boolean } } | undefined;
  const h = { json: (status: number, data: unknown) => void (svar = { status, data: data as never }), sse: () => () => {}, sendHendelse: () => {} };
  await ruter.intern({ metode: "POST", del: [], url: new URL("http://x"), kropp: { okt: "o1", input: { ...BNP_KALL, navn: "intern" } }, req: {} as never, res: {} as never }, h as never);
  assert.equal(svar!.status, 200);
  assert.equal(svar!.data.feil, undefined);
  assert.equal(svar!.data.bilder.length, 1);
  assert.equal(svar!.data.bilder[0]!.mime, "image/png");
  assert.equal(Buffer.from(svar!.data.bilder[0]!.data, "base64").readUInt32BE(0), 0x89504e47);
  const utenTur = figurruter({ signer: { signer: () => "x", verifiser: () => null }, hentOkt: () => ({ id: "o1", arbeidsmappe: arbeid }) as never, aktivArbeidsmappe: () => undefined, godkjenn: async () => null });
  await utenTur.intern({ metode: "POST", del: [], url: new URL("http://x"), kropp: { okt: "o1", input: { ...BNP_KALL, navn: "uten-tur" } }, req: {} as never, res: {} as never }, h as never);
  assert.deepEqual({ tekst: svar!.data.tekst, feil: svar!.data.feil, bilder: svar!.data.bilder }, { tekst: "Fant ingen tur å godkjenne i.", feil: true, bilder: [] });
  assert.ok(!fs.existsSync(path.join(arbeid, "figurer", "uten-tur.png")));
});

test("lag_figur med mappe: lagrer i den valgte mappen, lager den ved behov, og kortet viser stien", async () => {
  const { spurt, ctx: k } = ctx();
  const r = await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "panelfigur", mappe: "panel" }, k);
  assert.equal(r.feil, undefined, r.innhold);
  assert.match(r.innhold, /^Laget panel\/panelfigur\.vl\.json \(interaktiv\) og panel\/panelfigur\.png /);
  assert.match(r.innhold, /\(panel\/panelfigur\.vl\.json "Figur \d+: /);
  assert.equal(spurt.length, 1);
  assert.equal(spurt[0]!.beskrivelse, "Lagre figuren «panel/panelfigur.png»");
  assert.equal(spurt[0]!.input.sti, "panel/panelfigur.png");
  assert.deepEqual(spurt[0]!.input.filer, ["panel/panelfigur.vl.json", "panel/panelfigur.png"]);
  assert.deepEqual(fs.readdirSync(path.join(arbeid, "panel")).sort(), ["panelfigur.png", "panelfigur.vl.json"]);
  // Flere ledd, absolutt sti i arbeidsmappen, «./» og arbeidsmappen selv.
  const full = ctx({ tilgang: "full" }).ctx;
  assert.match((await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "dyp", mappe: "rapport/figurer/" }, full)).innhold, /^Laget rapport\/figurer\/dyp\.vl\.json/);
  assert.match((await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "abs", mappe: path.join(arbeid, "panel") }, full)).innhold, /^Laget panel\/abs\.vl\.json/);
  assert.match((await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "rot", mappe: "." }, full)).innhold, /^Laget rot\.vl\.json \(interaktiv\) og rot\.png /);
  assert.ok(fs.existsSync(path.join(arbeid, "rot.png")));
  // En snarvei inne i arbeidsmappen: kortet viser mappen filene faktisk havner i.
  fs.symlinkSync("panel", path.join(arbeid, "snarvei-panel"));
  const via = ctx();
  await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "via", mappe: "snarvei-panel" }, via.ctx);
  assert.equal(via.spurt[0]!.input.sti, "panel/via.png");
  assert.ok(fs.existsSync(path.join(arbeid, "panel", "via.png")));
  // Tom mappe er standardmappen.
  assert.match((await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "tom", mappe: " " }, full)).innhold, /^Laget figurer\/tom\.vl\.json/);
});

test("lag_figur med mappe: avviser stier utenfor arbeidsmappen, snarveier ut, skjulte mapper og sperrede mapper uten kort", async () => {
  fs.mkdirSync(path.join(arbeid, ".git", "hooks"), { recursive: true });
  fs.mkdirSync(path.join(rot, "utenfor"), { recursive: true });
  fs.symlinkSync(path.join(rot, "utenfor"), path.join(arbeid, "lenke-ut"));
  fs.symlinkSync(".git/hooks", path.join(arbeid, "lenke-kroker"));
  fs.symlinkSync(hjem, path.join(arbeid, "lenke-datamappe"));
  const { spurt, ctx: k } = ctx();
  const feil = async (mappe: unknown) => {
    const r = await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "nei", mappe }, k);
    assert.equal(r.feil, true, `${String(mappe)} → ${r.innhold}`);
    return r.innhold;
  };
  const utenfor = new RegExp(`er utenfor arbeidsmappen\\. Leiv jobber bare i ${arbeid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.$`);
  for (const m of ["../ut", "panel/../../ut", rot, "/etc", "~/ut", "lenke-ut", "lenke-ut/under", "lenke-datamappe"]) assert.match(await feil(m), utenfor, m);
  for (const m of [".git", ".git/hooks", "lenke-kroker", "node_modules/.bin", ".vscode", "a/.skjult/b", "WindowsPowerShell"]) {
    assert.equal(await feil(m), LAGFIGUR_TEKST.mappeSperret(m === "lenke-kroker" ? ".git/hooks" : m), m);
  }
  assert.equal(await feil("sykefravaer.csv"), LAGFIGUR_TEKST.mappeErFil("sykefravaer.csv"));
  assert.equal(await feil(42), LAGFIGUR_TEKST.mappe);
  assert.equal(spurt.length, 0, "ingen kort");
  assert.deepEqual(fs.readdirSync(path.join(arbeid, ".git", "hooks")), []);
  assert.deepEqual(fs.readdirSync(path.join(rot, "utenfor")), []);
  assert.ok(!fs.existsSync(path.join(arbeid, "node_modules")) && !fs.existsSync(path.join(arbeid, ".vscode")));
});

test("lag_figur med mappe: mappen kontrolleres på nytt når filene skrives, etter godkjenningen", async () => {
  const k = {
    ...ctx().ctx,
    godkjenn: async () => {
      // Mappen byttes ut med en snarvei til en skjult mappe mens kortet venter.
      fs.symlinkSync(".git", path.join(arbeid, "byttes"));
      return true;
    },
  };
  const r = await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "byttet", mappe: "byttes" }, k);
  assert.equal(r.feil, true, r.innhold);
  assert.equal(r.innhold, LAGFIGUR_TEKST.mappeSperret("byttes"));
  assert.ok(!fs.readdirSync(path.join(arbeid, ".git")).some((f) => f.startsWith("byttet")));
});

test("lag_figur med mappe: hele stien kontrolleres før mappene lages, så ingen tom mappe blir liggende i en sperret mappe", async () => {
  fs.mkdirSync(path.join(arbeid, ".git", "hooks"), { recursive: true });
  const k = {
    ...ctx().ctx,
    godkjenn: async () => {
      // Mappen over byttes ut med en snarvei til en skjult mappe mens kortet venter.
      fs.symlinkSync(".git/hooks", path.join(arbeid, "foreldre"));
      return true;
    },
  };
  const r = await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "ingen", mappe: "foreldre/pre-commit" }, k);
  assert.equal(r.feil, true, r.innhold);
  assert.equal(r.innhold, LAGFIGUR_TEKST.mappeSperret("foreldre/pre-commit"));
  assert.ok(!fs.existsSync(path.join(arbeid, ".git", "hooks", "pre-commit")), "ingen tom mappe i den sperrede mappen");
});

test("lag_figur med mappe: linjeskift, styretegn, usynlige tegn og for lange mappenavn avvises med en forståelig melding", async () => {
  const { spurt, ctx: k } = ctx();
  const feil = async (mappe: string) => {
    const r = await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "nei", mappe }, k);
    assert.equal(r.feil, true, `${JSON.stringify(mappe)} → ${r.innhold}`);
    return r.innhold;
  };
  for (const m of ["tegn\nlinje", "tegn\rvogn", "tegn\tfane", "tegn\u202Eretning", "tegn\u200Bbredde", "tegn\u2028skille", `file://${arbeid}/tegn%0Akodet`]) {
    assert.equal(await feil(m), LAGFIGUR_TEKST.mappeTegn, JSON.stringify(m));
  }
  for (const m of ["l".repeat(300), `panel/${"æ".repeat(200)}`]) assert.equal(await feil(m), LAGFIGUR_TEKST.mappeForLang);
  assert.equal(spurt.length, 0, "ingen kort");
  assert.ok(!fs.readdirSync(arbeid).some((f) => f.startsWith("tegn") || f.startsWith("lll")));
  assert.ok(!fs.readdirSync(path.join(arbeid, "panel")).some((f) => f.startsWith("æ")));
});

test("lag_figur med mappe: sammenføyningstegn mellom synlige tegn godtas, men blanke tegn og tegn for skriveretning avvises", async () => {
  const { spurt, ctx: k } = ctx();
  const feil = async (mappe: string) => {
    const r = await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "nei", mappe }, k);
    assert.equal(r.feil, true, `${JSON.stringify(mappe)} → ${r.innhold}`);
    return r.innhold;
  };
  const avvist = [
    "blankㅤfyll", "blankᅟfyll", "blank⠀punkt", "blank͏cgj", "blank️variant", "‍blank", "blank‍",
    "blank‍/x", "blank‍‍to", "blank ‌mellom", "blank‮retning", "blank⁦retning", "blank‍‮retning",
  ];
  for (const m of avvist) assert.equal(await feil(m), LAGFIGUR_TEKST.mappeTegn, JSON.stringify(m));
  assert.equal(spurt.length, 0, "ingen kort");
  assert.ok(!fs.readdirSync(arbeid).some((f) => f.startsWith("blank") || f.startsWith("‍")));
  const godtatt = ["\u{1F469}‍\u{1F4BB}-figurer", "می‌خواهم", "❤️‍\u{1F525}", "❤️-figurer", "mellom rom"];
  for (const m of godtatt) {
    const r = await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "ja", mappe: m }, ctx({ tilgang: "full" }).ctx);
    assert.match(r.innhold, /^Laget /, JSON.stringify(m));
    assert.ok(fs.existsSync(path.join(arbeid, m, "ja.png")), JSON.stringify(m));
  }
  // Kortet viser NBSP merket. Sammenføyningstegnet mellom to emojier står umerket, som på de andre kortene.
  const { handling } = await import("../ui/src/komponenter/samtale/stegtekst.ts");
  assert.equal(handling({ navn: "lag_figur", input: { sti: `${godtatt[0]}/ja.png` } }).mappe, godtatt[0]);
  assert.equal(handling({ navn: "lag_figur", input: { sti: `${avvist[5]}/ja.png` } }).mappe, `⟨U+200D⟩blank`);
  assert.equal(handling({ navn: "lag_figur", input: { sti: `${godtatt[4]}/ja.png` } }).mappe, "mellom⟨U+00A0⟩rom");
});

test("lag_figur med mappe: skylagringen i ~/Library virker når arbeidsmappen er hjemmemappen, og alt som avvises, avvises før kortet", async () => {
  const kall = { ...BNP_KALL, data: { fil: "arbeid/data/bnp.csv" } };
  // ~/Library finnes ikke ennå: den måtte ha blitt laget, og den er sperret. Det avvises før kortet, og ingenting lages.
  const forst = ctx({ mappe: rot });
  const sky = "Library/Mobile Documents/com~apple~CloudDocs";
  const r0 = await utforVerktoy("lag_figur", { ...kall, navn: "nei", mappe: `${sky}/Ny` }, forst.ctx);
  assert.equal(r0.innhold, LAGFIGUR_TEKST.mappeSperret(`${sky}/Ny`));
  assert.equal(forst.spurt.length, 0, "ingen kort");
  assert.ok(!fs.existsSync(path.join(rot, "Library")));

  fs.mkdirSync(path.join(rot, sky, "Rapport"), { recursive: true });
  fs.mkdirSync(path.join(rot, "Library", "CloudStorage", "OneDrive-Kommune"), { recursive: true });
  for (const m of [`${sky}/Rapport`, `${sky}/Ny`, "Library/CloudStorage/OneDrive-Kommune/Figurer"]) {
    const { spurt, ctx: k } = ctx({ mappe: rot });
    const r = await utforVerktoy("lag_figur", { ...kall, navn: "sky", mappe: m }, k);
    assert.equal(r.feil, undefined, `${m} → ${r.innhold}`);
    assert.equal(spurt.length, 1, m);
    assert.ok(fs.existsSync(path.join(rot, m, "sky.png")), m);
  }
  // Mapper for programmer i ~/Library avvises fortsatt før kortet.
  const { spurt, ctx: k } = ctx({ mappe: rot });
  for (const m of ["Library", "Library/LaunchAgents", "Library/Ny"]) {
    assert.equal((await utforVerktoy("lag_figur", { ...kall, navn: "nei", mappe: m }, k)).innhold, LAGFIGUR_TEKST.mappeSperret(m), m);
  }
  assert.equal(spurt.length, 0, "ingen kort");
  assert.deepEqual(fs.readdirSync(path.join(rot, "Library")).sort(), ["CloudStorage", "Mobile Documents"]);
});

test("lag_figur med mappe: navn som starter kode sperres også når arbeidsmappen selv ligger i en mappe for programmer", async () => {
  const prosjekt = path.join(rot, ".config", "prosjekt");
  fs.mkdirSync(path.join(prosjekt, "data"), { recursive: true });
  fs.copyFileSync(path.join(arbeid, "data", "bnp.csv"), path.join(prosjekt, "data", "bnp.csv"));
  const { spurt, ctx: k } = ctx({ mappe: prosjekt });
  for (const m of ["autostart", "PowerShell", "WindowsPowerShell", "Library/LaunchAgents", "LaunchAgents", "panel/systemd", ".git"]) {
    const r = await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "nei", mappe: m }, k);
    assert.equal(r.innhold, LAGFIGUR_TEKST.mappeSperret(m), m);
  }
  assert.equal(spurt.length, 0, "ingen kort");
  assert.deepEqual(fs.readdirSync(prosjekt), ["data"]);
  // En vanlig mappe og standardmappen virker fortsatt.
  const full = ctx({ tilgang: "full", mappe: prosjekt }).ctx;
  assert.match((await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "ja", mappe: "panel" }, full)).innhold, /^Laget panel\/ja\.vl\.json/);
  assert.match((await utforVerktoy("lag_figur", { ...BNP_KALL, navn: "ja" }, full)).innhold, /^Laget figurer\/ja\.vl\.json/);
});

test("den interne ruta (MCP) med mappe: kortet viser stien, og en skjult mappe avvises før kortet", async () => {
  const beskrivelser: string[] = [];
  const ruter = figurruter({
    signer: { signer: () => "x", verifiser: () => null },
    hentOkt: () => ({ id: "o1", arbeidsmappe: arbeid }) as never,
    aktivArbeidsmappe: () => undefined,
    godkjenn: async (_o, beskrivelse, input) => {
      beskrivelser.push(beskrivelse);
      assert.equal(input.sti, "mcp-mappe/intern.png");
      return { godkjent: true };
    },
  });
  let svar: { data: { tekst: string; feil?: boolean } } | undefined;
  const h = { json: (_s: number, data: unknown) => void (svar = { data: data as never }), sse: () => () => {}, sendHendelse: () => {} };
  const kall = (input: Record<string, unknown>) =>
    ruter.intern({ metode: "POST", del: [], url: new URL("http://x"), kropp: { okt: "o1", input }, req: {} as never, res: {} as never }, h as never);
  await kall({ ...BNP_KALL, navn: "intern", mappe: "mcp-mappe" });
  assert.equal(svar!.data.feil, undefined, svar!.data.tekst);
  assert.deepEqual(beskrivelser, ["Lagre figuren «mcp-mappe/intern.png»"]);
  assert.ok(fs.existsSync(path.join(arbeid, "mcp-mappe", "intern.png")));
  await kall({ ...BNP_KALL, navn: "intern", mappe: ".git" });
  assert.deepEqual(svar!.data, { tekst: LAGFIGUR_TEKST.mappeSperret(".git"), feil: true, bilder: [] });
  assert.equal(beskrivelser.length, 1);
  assert.equal(beskrivHandling("lag_figur", { sti: "mcp-mappe/intern.png" }), "Lagre figuren «mcp-mappe/intern.png»");
});

/* ---------- MCP-serveren ---------- */

class Mcp {
  private p;
  private buffer = "";
  private neste = 1;
  private ventende = new Map<number, (s: any) => void>();
  constructor(env: NodeJS.ProcessEnv) {
    this.p = spawn(process.execPath, ["--import", "tsx", path.join(REPO, "src", "cli.ts"), "mcp"], { cwd: REPO, env, stdio: ["pipe", "pipe", "pipe"] });
    this.p.stdout.on("data", (d: Buffer) => {
      this.buffer += d.toString("utf8");
      let i: number;
      while ((i = this.buffer.indexOf("\n")) >= 0) {
        const linje = this.buffer.slice(0, i).trim();
        this.buffer = this.buffer.slice(i + 1);
        if (!linje) continue;
        const m = JSON.parse(linje);
        this.ventende.get(m.id)?.(m);
        this.ventende.delete(m.id);
      }
    });
  }
  kall(method: string, params: unknown = {}): Promise<any> {
    const id = this.neste++;
    return new Promise((resolve) => {
      this.ventende.set(id, resolve);
      this.p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }
  stopp() {
    this.p.stdin.end();
    this.p.kill();
  }
}

const miljo = (ekstra: Record<string, string>) => {
  const env: NodeJS.ProcessEnv = { ...process.env, LEIV_HJEM: hjem, LEIV_ARBEIDSMAPPE: arbeid, ...ekstra };
  for (const k of ["LEIV_URL", "LEIV_TOKEN", "LEIV_OKT", "LEIV_PLANLAGT"]) if (!(k in ekstra)) delete env[k];
  return env;
};

let leiv: Awaited<ReturnType<typeof startServer>>;
before(async () => {
  oppdaterKonfig((k) => {
    k.arbeidsmappe = arbeid;
  });
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const port = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  leiv = await startServer({ port, planlegger: false });
});
after(async () => {
  await leiv?.stopp();
});

test("MCP: tools/list med annotasjonene, frittstående lag_figur gir F23, og les_tabell virker frittstående", { timeout: 120_000 }, async () => {
  const mcp = new Mcp(miljo({}));
  try {
    const liste = await mcp.kall("tools/list");
    const verktoy = Object.fromEntries(liste.result.tools.map((t: { name: string }) => [t.name, t]));
    assert.deepEqual(verktoy.les_tabell.annotations, { readOnlyHint: true, openWorldHint: false });
    assert.deepEqual(verktoy.lag_figur.annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
    assert.equal(verktoy.lag_figur.inputSchema.properties.mappe.type, "string", "Claude Code og Codex kan også velge mappen");
    const navn = liste.result.tools.map((t: { name: string }) => t.name);
    assert.ok(navn.includes("lag_figur") && navn.includes("les_tabell"));
    const init = await mcp.kall("initialize", {});
    assert.match(init.result.instructions, /Bruk lag_figur for grafer og diagrammer, og les_tabell for å se på tall i CSV- og Excel-filer\./);
    const f = await mcp.kall("tools/call", { name: "lag_figur", arguments: BNP_KALL });
    assert.equal(f.result.isError, true);
    assert.equal(f.result.content[0].text, "lag_figur krever Leiv-arbeidsflaten, der brukeren kan godkjenne at figuren lagres.");
    const t = await mcp.kall("tools/call", { name: "les_tabell", arguments: { file_path: "sykefravaer.csv" } });
    assert.equal(t.result.isError, false);
    assert.match(t.result.content[0].text, /^sykefravaer\.csv: 4 rader, 4 kolonner\./);
  } finally {
    mcp.stopp();
  }
});

test("MCP: lag_figur går til /api/intern/figur med hovednøkkelen, og øktnøkkelen holder ikke", { timeout: 120_000 }, async () => {
  const okt = await new Promise<{ id: string }>((resolve, reject) => {
    const r = http.request(`${leiv.url}/api/okter`, { method: "POST", headers: { "x-leiv-token": leiv.token, "content-type": "application/json" } }, (res) => {
      let t = "";
      res.on("data", (d: Buffer) => (t += d));
      res.on("end", () => resolve(JSON.parse(t)));
    });
    r.on("error", reject);
    r.end(JSON.stringify({ arbeidsmappe: arbeid }));
  });
  const mcp = new Mcp(miljo({ LEIV_URL: leiv.url, LEIV_TOKEN: leiv.token, LEIV_OKT: okt.id }));
  try {
    const f = await mcp.kall("tools/call", { name: "lag_figur", arguments: { ...BNP_KALL, navn: "mcp" } });
    // Ingen tur går i økten, så ingen kan godkjenne: ingenting lagres.
    assert.equal(f.result.isError, true);
    assert.match(f.result.content[0].text, /Innholdet er holdt tilbake/);
    assert.ok(!fs.existsSync(path.join(arbeid, "figurer", "mcp.png")));
  } finally {
    mcp.stopp();
  }
  const okt2 = await lagFigur({ ...BNP_KALL, navn: "direkte" }, { arbeidsmappe: arbeid, nokkel: "x" });
  assert.equal(okt2.feil, undefined, okt2.tekst);
});
