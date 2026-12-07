/**
 * Svar i samtalen: «hvert bilde én gang», rekkefølgen i Filer-raden,
 * at lysbildekort og bilder holdes utenfor raden, og metalinjene på filkortene. Ren logikk, uten React.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { forsteBilder, normaliserBildesti, perTekst } = await import("../ui/src/komponenter/samtale/svar/ettBilde.ts");
const { filerIRaden, synligeKort, velgLysbildekort, KORT_FOR_VIS_ALLE } = await import("../ui/src/komponenter/samtale/svar/utvalg.ts");
const { metalinje, typenavn, formaterStorrelse, ikonklasse, visningFraNavn, ordneFiler, antallTekst } = await import("../ui/src/filvisning/filtyper.ts");
type TurFil = import("../ui/src/filvisning/typer.ts").TurFil;

const fil = (sti: string, endret = "2026-11-30T12:00:00.000Z", status: TurFil["status"] = "ny", storrelse = 1000): TurFil => ({
  sti,
  navn: sti.split("/").pop()!,
  storrelse,
  endret,
  status,
});

test("forsteBilder: første forekomst av hvert bilde i hele samtalen", () => {
  const tekster = [
    "Her er figuren:\n\n![Fem baner](fig_baner.png \"Figur 1\")",
    "Samme igjen: ![x](./fig_baner.png) og en ny ![y](fig_fordeling.png)",
    "Og igjen med stor bokstav: ![z](FIG_BANER.PNG), og ![w](fig%20b.png) og ![v](<fig b.png>)",
  ];
  assert.deepEqual([...forsteBilder(tekster)].sort(), ["0:0", "1:1", "2:1"]);
  // Samme bilde to ganger i én tekst: bare det første.
  assert.deepEqual([...forsteBilder(["![a](a.png) og ![a igjen](a.png)"])], ["0:0"]);
  // Nettbilder og data: teller ikke (de er ikke bilder i svaret).
  assert.deepEqual([...forsteBilder(["![w](https://x.no/a.png) ![d](data:image/png;base64,AA) ![a](a.png)"])], ["0:0"]);
  assert.equal(forsteBilder([]).size, 0);
  // Fordelt per tekst (data-nr i hver tekst).
  assert.deepEqual(perTekst(new Set(["0:0", "1:1", "2:1"]), 3).map((s) => [...s]), [[0], [1], [1]]);
  assert.deepEqual(perTekst(new Set(["0:0", "1:1", "2:1"]), 2, 1).map((s) => [...s]), [[1], [1]]);
});

test("nyeSett: et senere svar med samme bilde får beskjed om å vise det som lenke (krav 3)", async () => {
  const { nyeSett, UMELDT } = await import("../ui/src/komponenter/samtale/svar/bilderISamtalen.ts");
  const svar = [["Figuren:\n\n![Baner](figurer/baner.png)"], ["Samme bilde igjen:\n\n![Igjen](figurer/baner.png)"]];
  // Første gang får begge svarene beskjed, også det andre, der ingen bilder skal vises stort (signaturen "").
  const forste = nyeSett(svar, [UMELDT, UMELDT]);
  assert.deepEqual(forste.map((n) => n && n.sett.map((s) => [...s])), [[[0]], [[]]]);
  // Uendret: ingen ny beskjed.
  assert.deepEqual(nyeSett(svar, forste.map((n) => n!.sig)), [null, null]);
  // Et nytt svar mellom dem med bildet flytter «første forekomst».
  const tre = [["Annet"], ...svar];
  assert.deepEqual(nyeSett(tre, [UMELDT, forste[0]!.sig, forste[1]!.sig]).map((n) => n && n.sett.map((s) => [...s])), [[[]], null, null]);
});

test("normaliserBildesti: små bokstaver, uten ./ og <…>, dekodet", () => {
  assert.equal(normaliserBildesti("./Figurer/Fig%20A.PNG"), "figurer/fig a.png");
  assert.equal(normaliserBildesti("<figurer/fig a.png>"), "figurer/fig a.png");
  assert.equal(normaliserBildesti("figurer\\fig.png"), "figurer/fig.png");
  assert.equal(normaliserBildesti("100%.png"), "100%.png");
});

test("Filer-raden: dokumenter, så bilder, så kode og annet, nyeste først i hver gruppe", () => {
  const filer = [
    fil("lag_figurer.py", "2026-11-30T12:00:01Z"),
    fil("fig_fordeling.png", "2026-11-30T12:00:05Z"),
    fil("data/baner.csv", "2026-11-30T12:00:09Z"),
    fil("rapport.docx", "2026-11-30T12:00:02Z"),
    fil("fig_baner.png", "2026-11-30T12:00:06Z"),
    fil("brownsk_bevegelse.pptx", "2026-11-30T12:00:03Z"),
    fil("lag_presentasjon.py", "2026-11-30T12:00:04Z"),
    fil("tabell.xlsx", "2026-11-30T12:00:01Z"),
    fil("notat.pdf", "2026-11-30T12:00:08Z"),
  ];
  assert.deepEqual(
    filerIRaden(filer, new Set()).map((f) => f.sti),
    ["notat.pdf", "brownsk_bevegelse.pptx", "rapport.docx", "tabell.xlsx", "fig_baner.png", "fig_fordeling.png", "data/baner.csv", "lag_presentasjon.py", "lag_figurer.py"],
  );
  // Listen fra serveren endres ikke.
  assert.equal(filer[0].sti, "lag_figurer.py");
  // Fire vises, resten bak «Vis alle (n)».
  const rad = filerIRaden(filer, new Set());
  assert.equal(KORT_FOR_VIS_ALLE, 4);
  assert.equal(synligeKort(rad, false).length, 4);
  assert.equal(synligeKort(rad, true).length, 9);
  assert.equal(synligeKort(rad.slice(0, 4), false).length, 4);
  // Samme tid: navnet avgjør, så rekkefølgen er stabil.
  assert.deepEqual(ordneFiler([fil("b.py"), fil("a.py")]).map((f) => f.navn), ["a.py", "b.py"]);
});

test("Filer-raden: bilder og lysbildekortet i svaret står ikke i raden", () => {
  const filer = [fil("brownsk_bevegelse.pptx"), fil("figurer/fig_baner.png"), fil("figurer/fig_fordeling.png"), fil("lag_figurer.py"), fil("rapport.pdf")];
  // Første pptx fra turen blir lysbildekortet.
  const lysbilde = velgLysbildekort([], filer);
  assert.deepEqual(lysbilde, { kilde: "filer", fil: filer[0] });
  const utelat = new Set(["figurer/fig_baner.png", lysbilde!.kilde === "filer" ? lysbilde!.fil.sti : ""]);
  assert.deepEqual(filerIRaden(filer, utelat).map((f) => f.sti), ["rapport.pdf", "figurer/fig_fordeling.png", "lag_figurer.py"]);
});

test("lysbildekort: høyst ett, pptx før PDF, og et filkort i teksten vinner", () => {
  const filer = [fil("rapport.pdf"), fil("brownsk.pptx"), fil("annen.pptx")];
  assert.deepEqual(velgLysbildekort([], filer), { kilde: "filer", fil: filer[1] });
  assert.deepEqual(velgLysbildekort([], [fil("a.pdf"), fil("b.pdf")]), { kilde: "filer", fil: fil("a.pdf") });
  // Kort i teksten vinner over filene fra turen, og pptx vinner over PDF også der.
  assert.deepEqual(velgLysbildekort(["notat.pdf", "lysbilder/foredrag.pptx"], filer), { kilde: "tekst", streng: "lysbilder/foredrag.pptx" });
  assert.deepEqual(velgLysbildekort(["notat.pdf"], filer), { kilde: "tekst", streng: "notat.pdf" });
  assert.deepEqual(velgLysbildekort(["<min presentasjon.PPTX>"], []), { kilde: "tekst", streng: "<min presentasjon.PPTX>" });
  // Bare andre filtyper: ingen.
  assert.equal(velgLysbildekort(["rapport.docx"], [fil("lag_figurer.py"), fil("fig.png")]), undefined);
});

test("metalinjene på filkortene (3.4)", () => {
  assert.equal(metalinje({ navn: "lag_figurer.py", storrelse: 3 * 1024, status: "ny" }), "Python · 3 kB · Ny");
  assert.equal(metalinje({ navn: "fig_fordeling.png", storrelse: 410 * 1024, bredde: 1600, hoyde: 1000, status: "ny" }), "Bilde · 1600 × 1000 · Ny");
  assert.equal(metalinje({ navn: "brownsk_bevegelse.pptx", storrelse: 1.4 * 1024 * 1024, antall: 12, status: "endret" }), "PowerPoint · 12 lysbilder · 1,4 MB · Endret");
  assert.equal(metalinje({ navn: "rapport.pdf", storrelse: 230 * 1024, antall: 8 }), "PDF · 8 sider · 230 kB");
  assert.equal(metalinje({ navn: "rapport.pdf", slettet: true, storrelse: 1 }), "Slettet");
  // Uten mål viser bildet størrelsen.
  assert.equal(metalinje({ navn: "fig.png", storrelse: 2048 }), "Bilde · 2 kB");
  assert.equal(antallTekst("pptx", 1), "1 lysbilde");
  assert.equal(antallTekst("pdf", 1), "1 side");
  assert.equal(antallTekst("xlsx", 3), "3 ark");
});

test("typenavn, ikonklasse og størrelse", () => {
  const navn: [string, string][] = [
    ["a.pptx", "PowerPoint"], ["a.ppt", "PowerPoint"], ["a.docx", "Word"], ["a.rtf", "Word"], ["a.xlsx", "Excel"], ["a.pdf", "PDF"],
    ["a.PNG", "Bilde"], ["a.svg", "Bilde"], ["a.heic", "Bilde"], ["a.csv", "CSV"], ["a.tsv", "CSV"], ["a.md", "Markdown"],
    ["notat.tex", "LaTeX"], ["a.bib", "LaTeX"], ["lag.py", "Python"], ["a.R", "R"], ["a.mjs", "JavaScript"], ["a.tsx", "TypeScript"],
    ["a.html", "HTML"], ["a.txt", "Tekst"], ["a.log", "Tekst"], ["a.json", "Kode"], ["a.yaml", "Kode"], ["a.sh", "Kode"],
    ["a.zip", "Fil"], ["Makefile", "Fil"],
  ];
  for (const [n, t] of navn) assert.equal(typenavn(n), t, n);
  assert.deepEqual(ikonklasse("brownsk.pptx"), { klasse: "pptx", kort: "PPT" });
  assert.deepEqual(ikonklasse("lag_figurer.py"), { klasse: "py", kort: "PY" });
  assert.deepEqual(ikonklasse("fig.jpeg"), { klasse: "bilde", kort: "JPG" });
  assert.deepEqual(ikonklasse("Makefile"), { klasse: "annet", kort: "FIL" });
  assert.equal(visningFraNavn("ut/fig.PNG"), "bilde");
  assert.equal(visningFraNavn("analyse.ipynb"), "kode");
  assert.equal(visningFraNavn("bilde.tiff"), "annet");
  assert.equal(formaterStorrelse(512), "512 B");
  assert.equal(formaterStorrelse(3 * 1024 + 100), "3 kB");
  assert.equal(formaterStorrelse(300), "300 B");
  assert.equal(formaterStorrelse(1.4 * 1024 * 1024), "1,4 MB");
  assert.equal(formaterStorrelse(2 * 1024 * 1024), "2 MB");
  assert.equal(formaterStorrelse(48 * 1024 * 1024 + 5000), "48 MB");
  assert.equal(formaterStorrelse(230 * 1024 * 1024), "230 MB");
});
