/**
 * Det buntede og bufrede oppslaget av filer i grensesnittet (ui/src/filvisning/oppslag.ts), med et falskt kall i stedet
 * for serveren.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { Oppslag, medGrunnmappe, FORNY_FOR_UTLOP_MS } = await import("../ui/src/filvisning/oppslag.ts");
type Filinfo = import("../ui/src/filvisning/typer.ts").Filinfo;
type Oppslagssvar = import("../ui/src/filvisning/typer.ts").Oppslagssvar;

const TIME = 3_600_000;

function info(sti: string, versjon = "v1", utloper = Date.now() + 12 * TIME): Filinfo {
  return {
    sti,
    rot: "0123456789abcdef",
    gjeldende: true,
    navn: sti.split("/").pop()!,
    storrelse: 10,
    endret: "2026-11-30T12:00:00.000Z",
    versjon,
    mime: "image/png",
    visning: "bilde",
    url: `/api/fil/sig-${versjon}/${sti}?v=${versjon}`,
    nedlasting: `/api/fil/sig-${versjon}/${sti}?v=${versjon}&last-ned=1`,
    utloper,
    kanApnes: true,
  };
}

/** Et falskt oppslag som logger kallene. `svar` bestemmer hva hver streng gir. */
function falsk(svar: (s: string) => Filinfo | { feil: "finnes-ikke" | "utenfor" } | undefined = (s) => info(s)) {
  const kall: { oktId: string; stier: string[] }[] = [];
  const hent = async (oktId: string, stier: string[]): Promise<Oppslagssvar> => {
    kall.push({ oktId, stier: [...stier] });
    const filer: Oppslagssvar["filer"] = {};
    for (const s of stier) {
      const r = svar(s);
      if (r) filer[s] = r;
    }
    return { filer };
  };
  return { kall, hent };
}

const vent = (ms = 20) => new Promise((r) => setTimeout(r, ms));

test("oppslag innen 50 ms går i ett kall per samtale, og svarene bufres", async () => {
  const f = falsk();
  const o = new Oppslag({ hent: f.hent, buntMs: 5 });
  const [a, b, c, d] = await Promise.all([o.slaOpp("okt1", "a.png"), o.slaOpp("okt1", "b.png"), o.slaOpp("okt1", "a.png"), o.slaOpp("okt2", "c.png")]);
  assert.equal(a.status, "klar");
  assert.equal(b.status, "klar");
  assert.equal(c, a);
  assert.equal(d.status, "klar");
  assert.deepEqual(f.kall, [
    { oktId: "okt1", stier: ["a.png", "b.png"] },
    { oktId: "okt2", stier: ["c.png"] },
  ]);
  await o.slaOpp("okt1", "a.png");
  assert.equal(f.kall.length, 2, "fra bufferen");
  assert.equal(o.iBuffer("okt1", "b.png")?.status, "klar");
});

test("høyst 50 stier per kall, og for lange eller tomme strenger slås aldri opp", async () => {
  const f = falsk();
  const o = new Oppslag({ hent: f.hent, buntMs: 5 });
  const stier = Array.from({ length: 120 }, (_, i) => `fil${i}.png`);
  await Promise.all(stier.map((s) => o.slaOpp("okt", s)));
  assert.deepEqual(f.kall.map((k) => k.stier.length), [50, 50, 20]);
  assert.deepEqual(await o.slaOpp("okt", "x".repeat(1025)), { status: "feil", feil: "ugyldig" });
  assert.deepEqual(await o.slaOpp("okt", "  "), { status: "feil", feil: "ugyldig" });
  assert.equal(f.kall.length, 3);
});

test("lytterne får beskjed bare når noe er endret, og forny slår opp det som er montert", async () => {
  let versjon = "v1";
  const utloper = Date.now() + 12 * TIME;
  const f = falsk((s) => (s === "borte.png" ? { feil: "finnes-ikke" } : info(s, versjon, utloper)));
  const o = new Oppslag({ hent: f.hent, buntMs: 5 });
  const sett: string[] = [];
  const av = o.lytt("okt", "fig.png", (r) => sett.push(r.status === "klar" ? r.info.versjon : `feil:${r.feil}`));
  const borte: string[] = [];
  o.lytt("okt", "borte.png", (r) => borte.push(r.status === "klar" ? "klar" : `feil:${r.feil}`));
  await vent();
  assert.deepEqual(sett, ["v1"]);
  assert.deepEqual(borte, ["feil:finnes-ikke"]);

  // Samme fil: ingen ny beskjed.
  o.forny("okt");
  await vent();
  assert.equal(f.kall.length, 2);
  assert.deepEqual(f.kall[1].stier.sort(), ["borte.png", "fig.png"]);
  assert.deepEqual(sett, ["v1"]);

  // Ny versjon: ny beskjed.
  versjon = "v2";
  o.forny("okt", "fig.png");
  await vent();
  assert.deepEqual(sett, ["v1", "v2"]);

  // En ny lytter får svaret fra bufferen straks, uten nytt kall.
  const kallFor = f.kall.length;
  const straks: string[] = [];
  o.lytt("okt", "fig.png", (r) => straks.push(r.status));
  assert.deepEqual(straks, ["klar"]);
  assert.equal(f.kall.length, kallFor);

  // Avmeldt: ikke lenger montert, så forny() uten streng slår den ikke opp.
  av();
  versjon = "v3";
  o.forny("okt");
  await vent();
  assert.deepEqual(sett, ["v1", "v2"]);
});

test("forny mens et kall går, gir ett oppslag til etterpå", async () => {
  let slipp!: () => void;
  let antall = 0;
  const o = new Oppslag({
    buntMs: 5,
    hent: async (_oktId, stier) => {
      antall++;
      if (antall === 1) await new Promise<void>((r) => (slipp = r));
      return { filer: Object.fromEntries(stier.map((s) => [s, info(s, `v${antall}`)])) };
    },
  });
  const forste = o.slaOpp("okt", "fig.png");
  await vent();
  o.forny("okt", "fig.png");
  slipp();
  const r = await forste;
  assert.equal(r.status === "klar" && r.info.versjon, "v1");
  await vent();
  assert.equal(antall, 2);
  const nytt = o.iBuffer("okt", "fig.png");
  assert.equal(nytt?.status === "klar" && nytt.info.versjon, "v2");
});

test("et kall som feiler, beholder svaret som fantes, og gir ellers feil uten kode", async () => {
  let feil = false;
  const o = new Oppslag({
    buntMs: 5,
    hent: async (_oktId, stier) => {
      if (feil) throw new Error("nettverket");
      return { filer: Object.fromEntries(stier.map((s) => [s, info(s)])) };
    },
  });
  await o.slaOpp("okt", "fig.png");
  feil = true;
  const r = await o.slaOpp("okt", "fig.png", true);
  assert.equal(r.status, "klar", "det gamle svaret står");
  assert.deepEqual(await o.slaOpp("okt", "ny.png"), { status: "feil" });
});

test("adresser som snart går ut, og bilder som gir feil, slås opp på nytt", async () => {
  let naa = Date.now();
  let n = 0;
  const o = new Oppslag({
    buntMs: 5,
    naa: () => naa,
    hent: async (_oktId, stier) => {
      n++;
      return { filer: Object.fromEntries(stier.map((s) => [s, info(s, `v${n}`, naa + 12 * TIME)])) };
    },
  });
  await o.slaOpp("okt", "fig.png");
  naa += 12 * TIME - FORNY_FOR_UTLOP_MS + 1000;
  const r = await o.slaOpp("okt", "fig.png");
  assert.equal(n, 2, "under 30 minutter igjen");
  assert.equal(r.status === "klar" && r.info.versjon, "v2");

  o.feilet("okt", "fig.png");
  await vent();
  assert.equal(n, 3);
  // Bare én gang per adresse: samme adresse som gir feil igjen, gir ikke et nytt kall.
  const url = (o.iBuffer("okt", "fig.png") as { info: Filinfo }).info.url;
  o.feilet("okt", "fig.png");
  o.feilet("okt", "fig.png");
  await vent();
  assert.equal(n, 4, "ny adresse (v3) gir ett nytt forsøk");
  assert.notEqual((o.iBuffer("okt", "fig.png") as { info: Filinfo }).info.url, url);
});

test("medGrunnmappe: relative stier fra en Markdown-fil slås sammen med mappen", () => {
  assert.equal(medGrunnmappe(undefined, "fig.png"), "fig.png");
  assert.equal(medGrunnmappe("", "fig.png"), "fig.png");
  assert.equal(medGrunnmappe("rapport", "figurer/fig.png"), "rapport/figurer/fig.png");
  assert.equal(medGrunnmappe("rapport/kap1", "../fig.png"), "rapport/fig.png");
  assert.equal(medGrunnmappe("rapport", "./fig.png"), "rapport/fig.png");
  assert.equal(medGrunnmappe("rapport", "<min figur.png>"), "rapport/min figur.png");
  assert.equal(medGrunnmappe("rapport", "../../.ssh/id_rsa"), "../.ssh/id_rsa", "serveren avgjør «utenfor»");
  for (const uendret of ["/Users/ola/fig.png", "~/fig.png", "file:///tmp/fig.png", "https://a.no/x.png", "C:\\fig.png", "#avsnitt"]) {
    assert.equal(medGrunnmappe("rapport", uendret), uendret);
  }
});
