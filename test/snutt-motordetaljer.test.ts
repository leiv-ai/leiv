/**
 * Detaljer i filmmotoren, i kjernen, regien, validatoren og verktøyene:
 * - stablingen: hvert element er sin egen stablingskontekst, regien og pekeren ligger over elementer med «lag»,
 *   og kontaktarket sjekker med elementsFromPoint at pekerspissen vises
 * - det tette skannet i kontaktarket (snuttSjekk hvert 0,2 s uten bilder) gir kode 1
 * - skjulte ankre gir rødt merke også for kameraet og uthevingen, og regi på tekst som ikke er skrevet ferdig
 * - valideringen: koblingsverktøy med egen tittel (stegtekst.ts), forhåndsvisning som står åpen, kameraet som beveger
 *   seg mens en bildetekst står, og en melding som sendes før teksten er skrevet ferdig
 * - stempel (side, bredde), steg «liten», personkort med plass, utheving og pil med fast boks, ringens luft,
 *   gruppebarn som beholder plassen, verktøytips som snur ved kanten og kamera med midt «flate»
 * - FELTLISTE i språkvasken kjenner feltene fra tilleggene
 * Nettlesertestene hoppes over når Chromium ikke finnes.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const { valider, koblingHarGodkjenningstekst, koblingHarStegtekst } = await import("../ui/src/snutt/format.ts");
const { boksFor, TEKSTLAGBOKS } = await import("../ui/src/snutt/regioner.ts");
const { maalKamera } = await import("../ui/src/snutt/kamera.ts");
const { ringPad } = await import("../ui/src/snutt/primitiver/regi.tsx");
const { stempelPlass } = await import("../ui/src/snutt/primitiver/tekst.tsx");
const { uttrekkSnutt } = await import("../scripts/sprakvask/uttrekk.ts");

const rot = path.resolve(import.meta.dirname, "..");
type Fritt = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** En gyldig film med én scene (70 s), der elementene, kameraet og pekeren kan byttes ut. */
function film(elementer: Fritt[], scene: Fritt = {}, id = "motorfiks-prove"): Fritt {
  return {
    format: 1, id, tittel: "Prøve", beskrivelse: "Prøvefilm for motoren.", varighet: 70,
    kapitler: [{ start: 0, tittel: "En" }, { start: 30, tittel: "To" }],
    scener: [{ id: "a", varighet: 70, alt: "Prøve.", elementer: [{ type: "personkort", navn: "Tor Eide", rolle: "Utvalgssekretær, Fjordvik kommune", fra: 0.5, til: 4 }, ...elementer], ...scene }],
  };
}
const advarsler = (s: Fritt, regel: string) => valider(s).advarsler.filter((a) => a.regel === regel);
const samtale = (meldinger: Fritt[], skrivefelt?: Fritt) => ({
  type: "leivVindu", id: "app", visninger: [{ fra: 0, visning: { type: "samtale", tittel: "Prøve", meldinger, ...(skrivefelt ? { skrivefelt } : {}) } }],
});

/* =====================================================================
   Validatoren
   ===================================================================== */

test("koblingsverktøy: samme titler som appen (handling() og beskriv() i stegtekst.ts)", () => {
  // R12: utkast lagres. Svar og videresending har egne titler. Ingen falsk advarsel.
  for (const navn of ["epost_utkast", "create-draft", "reply-mail-message", "forward_email", "send_epost", "browser_navigate"]) {
    assert.ok(koblingHarGodkjenningstekst(navn), navn);
  }
  for (const navn of ["finn_dokument", "list_tasks", "calendar_reply"]) assert.ok(!koblingHarGodkjenningstekst(navn), navn);
  assert.ok(koblingHarStegtekst("les_innboks") && koblingHarStegtekst("browser_click") && koblingHarStegtekst("finn_avtale"));
  assert.ok(!koblingHarStegtekst("list_tasks"));

  const g = (verktoy: string) => film([samtale([{ type: "godkjenning", id: "g1", t: 2, verktoy, svar: { t: 6, valg: "tillat" } }])]);
  assert.deepEqual(advarsler(g("epost-7c21f0__epost_utkast"), "verktoy"), []);
  assert.deepEqual(advarsler(g("epost-7c21f0__reply-mail-message"), "verktoy"), []);
  assert.equal(advarsler(g("epost-7c21f0__finn_dokument"), "verktoy").length, 1);
});

test("forhåndsvisning med apen: true gir advarsel (appen viser den lukket til «Vis»), et tidspunkt gir ingen", () => {
  const g = (apen: unknown) =>
    film([samtale([{ type: "godkjenning", id: "g1", t: 2, verktoy: "skriv_fil", fil: "a.md", forhandsvisning: { type: "dokument", innhold: "# A", apen }, svar: { t: 8, valg: "tillat" } }])]);
  const a = advarsler(g(true), "forhandsvisning");
  assert.equal(a.length, 1);
  assert.match(a[0].tekst, /lukket til brukeren trykker «Vis»/);
  assert.equal(a[0].sti, "scener[0].elementer[1].visninger[0].visning.meldinger[0].forhandsvisning.apen");
  assert.deepEqual(advarsler(g(4), "forhandsvisning"), []);
  assert.equal(valider(g(true)).feil.length, 0);
});

test("kameraet som beveger seg mens en bildetekst står, gir advarsel. Drift og hold gjør det ikke", () => {
  const tekst = { type: "bildetekst", tekst: "Hanne leser saken.", fra: 5, til: 9 };
  const med = (kamera: Fritt[]) => advarsler(film([{ type: "tekst", id: "x", tekst: "Hei" }, tekst], { kamera }), "kamera");
  // Flytt 4–6 overlapper teksten (5–9) med 1 s.
  const a = med([{ t: 4, fokus: [960, 540] }, { t: 6, mal: "x", zoom: 1.3 }]);
  assert.equal(a.length, 1);
  assert.match(a[0].tekst, /Kameraet beveger seg 4 s–6 s mens bildeteksten «Hanne leser saken\.» står \(1 s\)/);
  // Overlapp på 0,3 s er lov. Hold (samme mål og zoom) og langsom drift (≤ 2 % zoom) er lov.
  assert.deepEqual(med([{ t: 3, fokus: [960, 540] }, { t: 5.3, mal: "x", zoom: 1.3 }]), []);
  assert.deepEqual(med([{ t: 2, mal: "x", zoom: 1.3 }, { t: 9, mal: "x", zoom: 1.3 }]), []);
  assert.deepEqual(med([{ t: 2, mal: "x", zoom: 1.3 }, { t: 9, mal: "x", zoom: 1.32, kurve: "sine" }]), []);
  // Flytt etter teksten.
  assert.deepEqual(med([{ t: 9, mal: "x" }, { t: 10.2, fokus: [700, 500], zoom: 1.2 }]), []);
});

test("en melding som sendes før teksten er skrevet ferdig, gir advarsel", () => {
  const f = (send: number) => film([samtale([], { hendelser: [{ type: "skriv", t: 1, tekst: "Skriv et kort svar til Ole om fristen." }, { type: "send", t: send }] })]);
  const tidlig = advarsler(f(2), "skriv");
  assert.equal(tidlig.length, 1);
  assert.match(tidlig[0].tekst, /før teksten er ferdig skrevet/);
  assert.equal(tidlig[0].sti, "scener[0].elementer[1].visninger[0].visning.skrivefelt.hendelser[1].t");
  const tett = advarsler(f(3.5), "skriv");
  assert.equal(tett.length, 1, JSON.stringify(tett));
  assert.match(tett[0].tekst, /bare .* etter siste tegn/);
  assert.deepEqual(advarsler(f(4.5), "skriv"), []);
});

test("nye felt i skjemaet: stempel.side, steg.storrelse, kamera.midt og tale.motor (med «Mente du …?» ved feil)", () => {
  const ok = film(
    [
      { type: "tekst", id: "x", tekst: "Hei" },
      samtale([], { hendelser: [{ type: "tale", t: 1, til: 4, tekst: "Lag et kort referat.", motor: "openai" }, { type: "send", t: 5 }] }),
      { type: "stempel", tekst: "✓ Kontrollert", mal: "x.tekst", side: "hoyre", fra: 2 },
      { type: "steg", punkter: ["En", "To", "Tre"], retning: "rad", storrelse: "liten" },
    ],
    { kamera: [{ t: 1, mal: "x", zoom: 1.2, midt: "flate" }] },
  );
  assert.deepEqual(valider(ok).feil, []);
  const feil = structuredClone(ok);
  feil.scener[0].elementer[3].side = "hoyr";
  feil.scener[0].elementer[2].visninger[0].visning.skrivefelt.hendelser[0].motor = "sky";
  feil.scener[0].kamera[0].midt = "midten";
  const r = valider(feil).feil.map((f) => f.sti);
  assert.ok(r.includes("scener[0].elementer[3].side") && r.includes("scener[0].kamera[0].midt"), JSON.stringify(r));
  assert.ok(r.includes("scener[0].elementer[2].visninger[0].visning.skrivefelt.hendelser[0].motor"), JSON.stringify(r));
});

/* =====================================================================
   Ren TS: plasser, kamera, ring og stempel
   ===================================================================== */

test("personkort: egen plass brukes (scenekoordinater), ellers standardplassen. Bildeteksten står fast", () => {
  assert.deepEqual(boksFor("personkort", undefined, "hel"), TEKSTLAGBOKS.personkort);
  assert.deepEqual(boksFor("personkort", [1200, 56, 620, 112], "hel"), [1200, 56, 620, 112]);
  assert.deepEqual(boksFor("bildetekst", [0, 0, 100, 100], "hel"), TEKSTLAGBOKS.bildetekst);
});

test("kamera med midt «flate» midtstiller målet i y 472 (over bildetekstsonen), standard i y 540", () => {
  const finn = () => [800, 600] as [number, number];
  const [scene, flate] = maalKamera([{ t: 1, mal: "x", zoom: 1.25 }, { t: 2, mal: "x", zoom: 1.25, midt: "flate" }], finn);
  assert.equal(scene.y, 600);
  // Skjermens y for målet: 540 − zoom · (y − 600) = 472.
  assert.ok(Math.abs(540 - 1.25 * (flate.y - 600) - 472) < 1e-9);
  assert.equal(maalKamera([{ t: 0, midt: "flate" }], finn)[0].y, 540);
});

test("ringens luft følger høyden på ankeret: 3 sp for én linje, 8 sp for store ankere", () => {
  assert.equal(ringPad(36), 3);
  assert.equal(ringPad(44), 3);
  assert.equal(ringPad(54), 5.5);
  assert.equal(ringPad(64), 8);
  assert.equal(ringPad(400), 8);
});

test("stempel med mål: standard over hjørnet (som før), og «inni», «over», «under», «hoyre», «venstre»", () => {
  const b: [number, number, number, number] = [100, 200, 300, 60];
  assert.equal(stempelPlass(b), "translate(400.00px, 200.00px) translate(-88%, -42%) ");
  assert.equal(stempelPlass(b, "inni"), "translate(388.00px, 212.00px) translate(-100%, 0) ");
  assert.equal(stempelPlass(b, "hoyre"), "translate(418.00px, 230.00px) translate(0, -50%) ");
  assert.equal(stempelPlass(b, "venstre"), "translate(82.00px, 230.00px) translate(-100%, -50%) ");
  assert.equal(stempelPlass(b, "over"), "translate(250.00px, 186.00px) translate(-50%, -100%) ");
  assert.equal(stempelPlass(b, "under"), "translate(250.00px, 274.00px) translate(-50%, 0) ");
});

/* =====================================================================
   Språkvasken: FELTLISTE kjenner feltene fra tilleggene
   ===================================================================== */

test("FELTLISTE: ingen ukjente felt for tilleggene (tilkoblet, anbefalt, ny, fot, mappe, utlost, kilde, valgt, side …)", () => {
  const s = film([
    {
      type: "leivVindu", id: "app",
      popovere: [{ type: "dialog", id: "d", t: 1, til: 5, tittel: "Koble til", knapper: ["Avbryt", { tekst: "Ferdig", t: 3 }], fot: "Innloggingen lagres bare på denne maskinen." }],
      visninger: [
        { fra: 0, visning: { type: "forside", skrivefelt: { hendelser: [{ type: "mappe", t: 1, mappe: "Saker 2026-418" }] } } },
        { fra: 5, visning: { type: "koblinger", tilkoblet: [{ navn: "Gmail", status: "Tilkoblet", verktoy: 12, regel: "Spør ved endringer", t: 6 }], kategorier: [{ tittel: "E-post og kalender", koblinger: [{ navn: "Gmail" }] }] } },
        { fra: 10, visning: { type: "planlagt", oppgaver: [{ navn: "Morgenoversikt", nar: "Hverdager kl. 07.30" }], skjema: { fra: 0, navn: "Morgenoversikt", oppdrag: "Les e-posten.", tidsplan: { type: "ukentlig", klokkeslett: "07:30" }, forhandsvisning: "Hverdager kl. 07.30", tilgang: "les", anbefalt: "filer" }, kjoringer: [{ status: "ok", nar: "i dag kl. 07.30", oppgave: 0, utlost: "Manuelt" }] } },
        { fra: 20, visning: { type: "prosjekt", navn: "Klage", mappe: "~/Saker", instrukserApen: true, ny: { felt: [{ type: "tekst", etikett: "Navn", skriv: { t: 21, tekst: "Klage 2026/418" }, tips: "Navnet på saken." }], knapper: ["Avbryt", "Opprett"] } } },
      ],
    },
    { type: "dokument", id: "dok", tittel: "Kapittel 2", blokker: [{ type: "avsnitt", tekst: "Et avsnitt." }], kommentarer: [{ t: 2, ved: "Et avsnitt", tekst: "Kort ned.", kilde: "kommentarer-kapittel-2.md" }] },
    { type: "regneark", id: "ark", kolonner: ["Elev", "Tid"], rader: [["E1", 3]], valgt: [{ t: 3, celle: "B2", formel: "=SUM(B2:B9)" }], forsteRad: 2, kolonnebredder: [2, 1] },
    { type: "stempel", tekst: "UTKAST", mal: "dok.tittel", side: "inni" },
    { type: "steg", punkter: ["En", "To"], storrelse: "liten" },
  ]);
  assert.deepEqual(valider(s).feil, []);
  const u = uttrekkSnutt("kurs/snutter/motorfiks-prove.json", JSON.stringify(s, null, 2));
  assert.deepEqual(u.ukjente.map((x) => x.grunn), []);
  const hoppet = new Map(u.hoppet.map((h) => [h.sted, h.grunn]));
  assert.match(hoppet.get("scener[0].elementer[1].popovere[0].fot") ?? "", /appens/);
  assert.match(hoppet.get("scener[0].elementer[1].visninger[1].visning.tilkoblet[0].status") ?? "", /appens/);
  assert.match(hoppet.get("scener[0].elementer[1].visninger[2].visning.kjoringer[0].utlost") ?? "", /appens/);
  assert.match(hoppet.get("scener[0].elementer[2].kommentarer[0].kilde") ?? "", /navn/);
  // Navnet som skrives på siden «Nytt prosjekt», er tekst brukeren ser (som verdien i en dialog).
  assert.ok(u.segmenter.some((x) => x.tekst === "Klage 2026/418"));
});

/* =====================================================================
   I nettleseren (render-siden fra Vite)
   ===================================================================== */

const { startServer, startNettleser } = (await import("../scripts/snutt-kontaktark.mjs")) as {
  startServer(ui: string | null): Promise<{ adresse: string; stopp(): Promise<void> }>;
  startNettleser(): Promise<import("playwright-core").Browser>;
};
let server: { adresse: string; stopp(): Promise<void> } | null = null;
let nettleser: import("playwright-core").Browser | null = null;
let hopp: string | false = false;
try {
  nettleser = await startNettleser();
  server = await startServer(null);
} catch (e) {
  hopp = `Kan ikke kjøre nettleseren her: ${(e as Error).message.split("\n")[0]}`;
}
after(async () => {
  await nettleser?.close().catch(() => {});
  await server?.stopp().catch(() => {});
});

type Side = import("playwright-core").Page;
type Funn = { tekst: string; art: string; t?: number };
type Info = { feil: Funn[]; advarsler: Funn[]; klikk: { t: number; mal: string | null; treff: boolean | null; skjultBak?: string | null }[] };

async function apne(snutt: Fritt): Promise<{ side: Side; info: Info }> {
  const ctx = await nettleser!.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 0.5 });
  const side = await ctx.newPage();
  const feil: string[] = [];
  side.on("pageerror", (e) => feil.push(e.message));
  await side.addInitScript((j) => {
    (window as unknown as { __SNUTT__: string }).__SNUTT__ = j;
  }, JSON.stringify(snutt));
  await side.goto(`${server!.adresse}snutt.html?modus=render&tema=lys`, { waitUntil: "load", timeout: 120000 });
  const info = (await side.evaluate(() => (window as unknown as { klar: Promise<unknown> }).klar)) as Info;
  assert.deepEqual(feil, []);
  return { side, info };
}
const sjekk = (side: Side, t: number) => side.evaluate((t) => (window as unknown as { snuttSjekk(t: number): Funn[] }).snuttSjekk(t), t);
const tegn = (side: Side, t: number) => side.evaluate((t) => (window as unknown as { tegn(t: number): void }).tegn(t), t);
const rekt = (side: Side, sel: string) =>
  side.evaluate((sel) => {
    const r = document.querySelector(sel)!.getBoundingClientRect();
    return { x: r.left, y: r.top, b: r.width, h: r.height, hoyre: r.right, bunn: r.bottom };
  }, sel);

test("stablingen: regien og pekeren ligger over et element med «lag», og pekerspissen vises ved klikket", { skip: hopp, timeout: 120000 }, async () => {
  const { side, info } = await apne(
    film(
      [
        { type: "kort", id: "k", tittel: "Saken", tekst: "Et kort med lag over alt annet.", plass: [700, 380, 520, 280], lag: 3 },
        { type: "utheving", mal: "k", fra: 1, til: 8 },
        { type: "utsagn", tekst: "Ett utsagn over alt.", fra: 10, til: 14, bakgrunn: "flate" },
      ],
      { peker: [{ t: 3, mal: "k", handling: "klikk" }, { t: 11.5, mal: "k" }] },
    ),
  );
  assert.equal(info.klikk.length, 1);
  assert.equal(info.klikk[0].treff, true);
  assert.equal(info.klikk[0].skjultBak, null);
  assert.ok(!info.feil.some((f) => /skjult bak/.test(f.tekst)), JSON.stringify(info.feil));
  // Regien har z-index 9000 + lag, pekerlaget 10000, og elementene er egne stablingskontekster.
  const z = await side.evaluate(() => ({
    regi: getComputedStyle(document.querySelector(".sn-regi-el")!).zIndex,
    kort: getComputedStyle(document.querySelector('.sn-el[data-type="kort"]')!).zIndex,
    isolasjon: getComputedStyle(document.querySelector('.sn-el[data-type="kort"]')!).isolation,
    peker: getComputedStyle(document.querySelector(".sn-pekerlag")!).zIndex,
  }));
  assert.deepEqual(z, { regi: "9000", kort: "3", isolasjon: "isolate", peker: "10000" });
  assert.deepEqual((await sjekk(side, 5)).filter((f) => f.art === "peker"), []);
  // Utsagnet i tekstlaget ligger over pekeren: det er en feil når pekeren står ved et mål.
  const funn = await sjekk(side, 12.5);
  assert.ok(funn.some((f) => /Pekeren er skjult bak utsagn i scenen «a» \(ved «k»\)/.test(f.tekst)), JSON.stringify(funn));
  await side.context().close();
});

test("utheving og pil med fast boks står i regilaget, i scenekoordinater (plassen brukes ikke)", { skip: hopp, timeout: 120000 }, async () => {
  const { side } = await apne(film([
    { type: "tekst", id: "x", tekst: "Hei", plass: [600, 600, 400, 100], lag: 4 },
    { type: "utheving", mal: [300, 200, 400, 100], fra: 1 },
    { type: "pil", start: [100, 900], mal: [300, 300], fra: 1 },
  ]));
  await tegn(side, 3);
  const r = await rekt(side, ".sn-utheving");
  assert.ok(Math.abs(r.x - 292) < 0.6 && Math.abs(r.y - 192) < 0.6 && Math.abs(r.b - 416) < 0.6, JSON.stringify(r));
  const lag = await side.evaluate(() => [...document.querySelectorAll(".sn-regi > .sn-el")].map((e) => (e as HTMLElement).dataset.type));
  assert.deepEqual(lag, ["utheving", "pil"]);
  await side.context().close();
});

test("skjulte ankre: kameraet og uthevingen sikter på noe som er rullet ut av syne, gir rødt merke", { skip: hopp, timeout: 120000 }, async () => {
  const skjema = { fra: 0, navn: "Morgenoversikt", oppdrag: "Les e-posten min.", tidsplan: { type: "ukentlig", dager: [1, 2, 3, 4, 5], klokkeslett: "07:30" }, forhandsvisning: "Hverdager kl. 07.30", tilgang: "filer", lagre: 11 };
  const { side, info } = await apne(film(
    [
      { type: "leivVindu", id: "app", visninger: [{ fra: 0, visning: { type: "planlagt", skjema } }] },
      { type: "utheving", mal: "app.skjema.tilgang:filer", fra: 5, til: 8 },
    ],
    { kamera: [{ t: 4, mal: "app.skjema.tilgang:filer", zoom: 1.2 }] },
  ));
  assert.ok(info.feil.some((f) => f.tekst === "Ankeret «app.skjema.tilgang:filer» er skjult (rullet ut av syne eller klippet) i scenen «a» (kamera ved 4 s)."), JSON.stringify(info.feil));
  const funn = await sjekk(side, 7);
  assert.ok(funn.some((f) => f.tekst === "Ankeret «app.skjema.tilgang:filer» er skjult (rullet ut av syne eller klippet) i scenen «a» (utheving)."), JSON.stringify(funn));
  await side.context().close();
});

test("regi på tekst i et svar som ikke er skrevet ferdig, gir rødt merke", { skip: hopp, timeout: 120000 }, async () => {
  const svar = "Dette er et langt svar fra Leiv som strømmer sakte, ord for ord, slik at uthevingen kommer for tidlig.";
  const { side } = await apne(film([
    samtale([{ type: "bruker", t: 0, tekst: "Hei" }, { type: "leiv", id: "s1", t: 1, tekst: svar, strom: 2 }]),
    { type: "utheving", mal: "app.s1.avsnitt:0", fra: 2, til: 20 },
  ]));
  const tidlig = await sjekk(side, 4);
  assert.ok(tidlig.some((f) => f.tekst === "Utheving på «app.s1.avsnitt:0» vises før teksten er skrevet ferdig i svaret (scenen «a»)."), JSON.stringify(tidlig));
  assert.deepEqual((await sjekk(side, 19)).filter((f) => /skrevet ferdig/.test(f.tekst)), []);
  await side.context().close();
});

test("gruppe i kolonne: barna som står, ligger fast når et nytt barn kommer", { skip: hopp, timeout: 120000 }, async () => {
  const { side, info } = await apne(film([
    { type: "gruppe", plass: [560, 160, 800, 600], retning: "kolonne", justering: "midt", barn: [
      { type: "kort", id: "en", tittel: "Først", fra: 0.5 },
      { type: "kort", id: "to", tittel: "Så", fra: 4 },
    ] },
  ], { peker: [{ t: 2, mal: "to" }] }));
  // Et anker i et barn som ikke er kommet ennå, vises ikke (selv om plassen er der).
  assert.ok(info.feil.some((f) => /Ankeret «to» er ikke synlig i scenen «a» \(peker ved 2 s\)/.test(f.tekst)), JSON.stringify(info.feil));
  await tegn(side, 2);
  const foran = await rekt(side, '.sn-el[data-el="en"]');
  await tegn(side, 6);
  const etter = await rekt(side, '.sn-el[data-el="en"]');
  assert.deepEqual(foran, etter);
  await side.context().close();
});

test("stempel: «hoyre» står ved siden av ankeret, og uten mål blir det så bredt som teksten", { skip: hopp, timeout: 120000 }, async () => {
  const { side } = await apne(film([
    { type: "tekst", id: "x", tekst: "Summen stemmer", plass: [300, 400, 500, 100] },
    { type: "stempel", tekst: "✓ Kontrollert", mal: "x.tekst", side: "hoyre", fra: 1 },
    { type: "stempel", tekst: "✓ Sendt til godkjenning", fra: 1 },
  ]));
  const funn = await sjekk(side, 3);
  assert.deepEqual(funn, []);
  const anker = await rekt(side, '.sn-el[data-el="x"] .sn-tekst-innhold');
  // Uten mål står stempelet i verdenen, med mål i regilaget (etter verdenen i DOM-en).
  const [utenMal, medMal] = await side.evaluate(() => [...document.querySelectorAll(".sn-stempel")].map((e) => {
    const r = e.getBoundingClientRect();
    return { x: r.left, hoyre: r.right, b: (e as HTMLElement).offsetWidth, flyt: (e as HTMLElement).scrollWidth > (e as HTMLElement).clientWidth + 1 };
  }));
  assert.ok(medMal.x > anker.hoyre, `${medMal.x} > ${anker.hoyre}`);
  assert.ok(utenMal.b > 440 && !utenMal.flyt, JSON.stringify(utenMal));
  await side.context().close();
});

test("verktøytipset snur ved høyre kant og over bildetekstsonen, og står inne i bildet", { skip: hopp, timeout: 120000 }, async () => {
  const { side } = await apne(film(
    [{ type: "tekst", id: "r", tekst: "Mikrofon", plass: [1640, 820, 180, 70] }],
    { peker: [{ t: 1, mal: "r", tips: "Lokalt – lyden forlater ikke maskinen" }] },
  ));
  await tegn(side, 3);
  const peker = await rekt(side, ".sn-peker svg");
  const tips = await rekt(side, ".sn-tips");
  assert.ok(tips.hoyre <= peker.x + 1, `tipset står til venstre: ${JSON.stringify({ tips, peker })}`);
  assert.ok(tips.bunn <= peker.y + 1, `tipset står over: ${JSON.stringify({ tips, peker })}`);
  assert.deepEqual((await sjekk(side, 3)).filter((f) => f.art === "utenfor"), []);
  await side.context().close();
});

test("motoren varsler når et kamerahold glir fordi ankeret flytter seg imellom", { skip: hopp, timeout: 120000 }, async () => {
  const { side, info } = await apne(film(
    [{ type: "tekst", id: "x", tekst: "Flytter seg", plass: [300, 300, 400, 100], flytt: [{ t: 2, plass: [1100, 600, 400, 100] }] }],
    { kamera: [{ t: 1, mal: "x", zoom: 1.2 }, { t: 5, mal: "x", zoom: 1.2 }] },
  ));
  assert.equal(info.advarsler.length, 1);
  assert.match(info.advarsler[0].tekst, /Kameraet holder på «x» fra 1 s til 5 s i scenen «a», men ankeret flytter seg \d+ sp imellom/);
  await side.context().close();
});

test("kontaktarket: det tette skannet finner det som bare varer mellom to bilder (kode 1), --tett 0 slår det av", { skip: hopp, timeout: 180000 }, async () => {
  const ut = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-tett-"));
  const fil = path.join(ut, "motorfiks-tett.json");
  fs.writeFileSync(fil, JSON.stringify(film([
    { type: "tekst", id: "lang", tekst: "En tekst som er altfor lang for den lille plassen den har fått, og som derfor flyter over kanten.", plass: [300, 300, 260, 60], fra: 5.2, til: 6 },
  ], {}, "motorfiks-tett")));
  try {
    const kjor = (...a: string[]) => promisify(execFile)(process.execPath, [path.join(rot, "scripts/snutt-kontaktark.mjs"), fil, "--tider", "2,10", "--ut", ut, ...a], { cwd: rot, timeout: 170000 });
    const svar = await kjor().then(
      () => assert.fail("skulle gitt kode 1"),
      (e: { code: number; stdout: string }) => e,
    );
    assert.equal(svar.code, 1);
    assert.match(svar.stdout, /motorfiks-tett\.json: 2 bilder, 1 røde merker\./);
    assert.match(svar.stdout, /0:05,\d \(lys, tett skann\): tekst «lang» er større enn plassen sin/);
    const rapport = JSON.parse(fs.readFileSync(path.join(ut, "motorfiks-tett-kontaktark.json"), "utf8")) as { roder: number; tett: { t: number; tekst: string }[] };
    assert.equal(rapport.roder, 1);
    assert.equal(rapport.tett.length, 1);
    assert.ok(rapport.tett[0].t >= 5.2 && rapport.tett[0].t <= 6);
    const av = await kjor("--tett", "0");
    assert.match(av.stdout, /motorfiks-tett\.json: 2 bilder, ingen røde merker\./);
  } finally {
    fs.rmSync(ut, { recursive: true, force: true });
  }
});

/* =====================================================================
   Ankerne, stablingen og regien i nettleseren
   ===================================================================== */

test("ankerne i Leiv-vinduet: hver visning gir samme noder uansett hvilke visninger som ble tegnet før (hopp = spilling)", async () => {
  const { lagAnkerbok } = await import("../ui/src/snutt/primitiver/leiv/felles.tsx");
  const kart = new Map<string, unknown>();
  const k = { anker: (navn: string, el: unknown) => (el ? kart.set(navn, el) : kart.delete(navn)) } as unknown as Parameters<typeof lagAnkerbok>[0];
  const bok = lagAnkerbok(k);
  // «send» finnes i visning 1, 2 og 4 (prosjektsiden), ikke i 3 (samtalen). «skrivefelt» bare i 3.
  for (const i of [1, 2, 4]) bok.registrer(i, "send", { node: `send${i}` } as never);
  bok.registrer(3, "skrivefelt", { node: "felt3" } as never);
  const ved = (...visninger: number[]) => {
    for (const i of visninger) bok.byttVisning(i);
    return { send: (kart.get("send") as { node: string }).node, felt: (kart.get("skrivefelt") as { node: string }).node };
  };
  // Spilling 0 → 1 → 2 → 3: i samtalen er «send» noden i visning 2 (den som tones ut).
  assert.deepEqual(ved(1, 2, 3), { send: "send2", felt: "felt3" });
  // Hopp fra slutten (visning 4) tilbake til 3: samme node som ved spilling, ikke den i visning 4.
  assert.deepEqual(ved(4, 3), { send: "send2", felt: "felt3" });
  // Visning 0 har ingen av dem: nærmeste visning etter.
  assert.deepEqual(ved(0), { send: "send1", felt: "felt3" });
  assert.deepEqual(ved(4), { send: "send4", felt: "felt3" });
});

test("ringen rundt et listepunkt i et svar tar med nummeret foran (ankeret <svar>.avsnitt:N på et li)", { skip: hopp, timeout: 120000 }, async () => {
  const svar = "Tre kilder:\n\n1. Lie (2023) om søvn.\n2. Nygaard (2022) om natten.\n3. Berg og Holm (2021) om sosiale medier.";
  const { side } = await apne(film([
    samtale([{ type: "bruker", t: 0, tekst: "Hei" }, { type: "leiv", id: "s1", t: 0.5, tekst: svar, strom: 40 }]),
    { type: "utheving", mal: "app.s1.avsnitt:3", fra: 4, til: 9 },
  ]));
  await tegn(side, 6);
  const m = await side.evaluate(() => {
    const li = document.querySelector('[data-anker="s1.avsnitt:3"]')!;
    const ol = li.parentElement!.getBoundingClientRect();
    const r = li.getBoundingClientRect();
    const ring = document.querySelector(".sn-utheving")!.getBoundingClientRect();
    return { tag: li.tagName, ol: ol.left, li: r.left, ring: ring.left, ringHoyre: ring.right, liHoyre: r.right };
  });
  assert.equal(m.tag, "LI");
  // Merket står mellom listens kant og punktet. Ringen begynner til venstre for listens kant (med luft), ikke midt i «3.».
  assert.ok(m.li - m.ol > 4, JSON.stringify(m));
  assert.ok(m.ring < m.ol, JSON.stringify(m));
  assert.ok(m.ringHoyre > m.liHoyre, JSON.stringify(m));
  assert.deepEqual((await sjekk(side, 6)).map((f) => f.tekst), []);
  await side.context().close();
});

test("sidepanelet: en overskrift som står alene nederst fordi radene er klippet bort, gir rødt merke", { skip: hopp, timeout: 120000 }, async () => {
  const vindu = {
    type: "leivVindu", id: "app",
    sidepanel: { prosjekter: [{ navn: "Klage 2026/418" }, { navn: "Skjermtid og søvn" }], samtaler: [{ tittel: "Svar på klagen" }, { tittel: "Referat fra styremøtet" }] },
    visninger: [{ fra: 0, visning: { type: "forside" } }],
  };
  const { side } = await apne(film([vindu]));
  assert.deepEqual((await sjekk(side, 6)).filter((f) => /står alene/.test(f.tekst)), []);
  // Gjør listen så lav at bare overskriften «Samtaler» får plass, ikke radene under.
  await side.evaluate(() => {
    const lister = document.querySelector<HTMLElement>(".sidepanel-lister")!;
    const grupper = lister.querySelectorAll<HTMLElement>("[data-sn-gruppe]");
    const hode = grupper[1].firstElementChild!.getBoundingClientRect();
    const skala = lister.getBoundingClientRect().height / lister.offsetHeight;
    lister.style.flex = "none";
    lister.style.boxSizing = "border-box";
    lister.style.height = `${(hode.bottom - lister.getBoundingClientRect().top) / skala + 1}px`;
  });
  const funn = await sjekk(side, 6);
  assert.ok(funn.some((f) => /^Overskriften «Samtaler» står alene nederst i leivVindu «app»: radene under er klippet bort\./.test(f.tekst)), JSON.stringify(funn));
  await side.context().close();
});

test("formatet: status over tid i sidepanelet, tider på prosjektsiden og innboksrader som går (meldingene 18, 91, 92)", { skip: hopp, timeout: 120000 }, async () => {
  const s = film([
    {
      type: "leivVindu", id: "app",
      sidepanel: {
        prosjekter: [{ navn: "Skjermtid og søvn", status: [{ t: 2, til: 6, verdi: "arbeider" }, { t: 6, til: 9, verdi: "venter" }] }, "Klage 2026/418"],
        samtaler: [{ tittel: "Svar på klagen", status: "venter" }],
      },
      visninger: [{ fra: 0, visning: { type: "prosjekt", navn: "Skjermtid og søvn", mappe: "~/Forskning", samtaler: ["Hva vet vi om skjermbruk?", "Eldre samtale"], tider: ["10:42", "12. jan."] } }],
      plass: [96, 56, 1100, 700],
    },
    { type: "innboks", id: "inn", konto: "Utkast", plass: [1240, 96, 600, 600], rader: [{ fra: "Innbygger A", emne: "Sv: Søknad", tid: "07.52", borte: 10 }, { fra: "Innbygger B", emne: "Sv: Bytte", tid: "07.52" }] },
  ]);
  assert.deepEqual(valider(s).feil, []);
  const { side, info } = await apne(s);
  assert.deepEqual(info.feil.map((f) => f.tekst), []);
  const tilstand = () =>
    side.evaluate(() => {
      const rad = [...document.querySelectorAll<HTMLElement>(".sidepanel .listepunkt")].find((e) => e.textContent?.includes("Skjermtid"))!;
      const ib = [...document.querySelectorAll<HTMLElement>(".sn-ib-rad")];
      return {
        spinner: [...rad.querySelectorAll<HTMLElement>(".spinner")].some((e) => e.style.display !== "none"),
        prikk: [...rad.querySelectorAll<HTMLElement>(".prikk")].some((e) => e.style.display !== "none"),
        samtalePrikk: !!document.querySelector(".samtalepunkt .prikk.rod"),
        tider: [...document.querySelectorAll(".pr-rad time")].map((e) => e.textContent),
        innboks: ib.map((e) => (e.style.display === "none" ? "borte" : "vises")),
      };
    });
  await tegn(side, 1);
  const for_ = await tilstand();
  assert.deepEqual(for_, { spinner: false, prikk: false, samtalePrikk: true, tider: ["10:42", "12. jan."], innboks: ["vises", "vises"] });
  await tegn(side, 4);
  assert.deepEqual(await tilstand(), { ...for_, spinner: true });
  await tegn(side, 7);
  assert.deepEqual(await tilstand(), { ...for_, prikk: true });
  await tegn(side, 11);
  assert.deepEqual(await tilstand(), { ...for_, innboks: ["borte", "vises"] });
  // Hopp tilbake: som før.
  await tegn(side, 1);
  assert.deepEqual(await tilstand(), for_);
  await side.context().close();
});
