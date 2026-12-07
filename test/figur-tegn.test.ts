/**
 * Figurbarnet: SVG og PNG i de tre størrelsene med norsk tallformat,
 * flaggene (uten eval, minnegrense, Nodes tillatelsesmodell uten skriving, barneprosesser og Worker), den sperrede
 * lasteren, tidsgrensen, minnegrensen, `--sjekk` med og uten tillatelsesmodellen, og `sjekkSvg`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { barneargumenter, kjorBarn, figurbarnet, figurjobb, skriftfil, JOBBGRENSER, JOBBTEKST } = await import("../src/figur/jobb.ts");
const { sjekkSvg, Svgfeil } = await import("../src/figur/svg.ts");
const { FIGURTEKST, Figurfeil } = await import("../src/figur/spes.ts");

const BNP = {
  title: { text: "BNP", subtitle: "Mrd. kr" },
  data: { values: [{ år: "2019", verdi: 2933 }, { år: "2020", verdi: -3 }] },
  mark: "bar",
  encoding: { x: { field: "år", type: "ordinal" }, y: { field: "verdi", type: "quantitative", axis: { format: ",.1f" } } },
};

const pngMaal = (b64: string) => {
  const b = Buffer.from(b64, "base64");
  assert.equal(b.readUInt32BE(0), 0x89504e47, "PNG-signaturen");
  return { bredde: b.readUInt32BE(16), hoyde: b.readUInt32BE(20) };
};

test("flaggene: uten eval, 512 MB, og tillatelsesmodellen uten skriving, barneprosesser og Worker", () => {
  const med = barneargumenter(true);
  assert.ok(med.includes("--disallow-code-generation-from-strings"));
  assert.ok(med.includes("--max-old-space-size=512"));
  assert.ok(med.includes("--permission"));
  assert.ok(med.includes("--allow-addons"));
  assert.ok(med.some((a) => a.startsWith("--allow-fs-read=")));
  for (const a of med) assert.doesNotMatch(a, /--allow-fs-write|--allow-child-process|--allow-worker|--allow-wasi/);
  const uten = barneargumenter(false);
  assert.ok(!uten.includes("--permission"));
  assert.ok(uten.includes("--disallow-code-generation-from-strings"), "de andre flaggene gjelder alltid");
  assert.ok(JOBBGRENSER.tidMs === 20_000 && JOBBGRENSER.samtidig === 2 && JOBBGRENSER.ko === 10);
});

test("--sjekk virker med og uten tillatelsesmodellen, og figurbarnet bruker den", async () => {
  const skrift = skriftfil();
  for (const med of [true, false]) {
    const svar = await kjorBarn([...barneargumenter(med), "--sjekk", ...(skrift ? [`--skrift=${skrift}`] : [])], null, 60_000);
    assert.equal(svar.ok, true, `med=${med}`);
  }
  assert.deepEqual(await figurbarnet(), { virker: true, tillatelser: true });
});

test("SVG og PNG i de tre størrelsene, med norsk tallformat og forhåndsbilde (4.6 og 4.7)", async () => {
  const maal = { skjerm: [1280, 720], lysbilde: [1920, 1080], dokument: [1890, 1120] } as const;
  for (const [format, [b, h]] of Object.entries(maal)) {
    const svar = await figurjobb("tegn-test", { jobb: "figur", kilde: "kallet", spesifikasjon: BNP, tittel: "BNP", beskrivelse: "BNP-test.", format, svg: true, forhandsbredde: 640 });
    assert.deepEqual(pngMaal(String(svar.png)), { bredde: b, hoyde: h }, format);
    assert.equal(pngMaal(String(svar.forhandsbilde)).bredde, 640);
    const svg = String(svar.svg);
    assert.match(svg, /2\s933,0/, "tusenskille og desimalkomma");
    assert.match(svg, /−3,0/, "minus er U+2212");
    sjekkSvg(svg);
  }
});

test("eksport i barnet: menyverdien gjelder, og undertittelen sier hva som er valgt", async () => {
  const spes = {
    ...BNP,
    params: [{ name: "meny", value: "a", bind: { input: "select", options: ["a", "b"], name: "Mål: " } }],
    data: { values: [{ m: "a", år: "2019", verdi: 1 }, { m: "b", år: "2019", verdi: 2 }] },
    transform: [{ filter: "datum['m'] === meny" }],
  };
  const svar = await figurjobb("tegn-test", { jobb: "eksport", spes, format: "svg", parametre: [["meny", "b"]], undertekst: "Mål: b" });
  assert.match(String(svar.svg), /Mål: b/);
});

test("lasteren avviser alt, også når vaskingen er omgått", async () => {
  const { tegn, SPERRET_LASTER } = await import("../src/figur/tegn.ts");
  for (const f of ["load", "sanitize", "http", "file"] as const) await assert.rejects(() => (SPERRET_LASTER[f] as () => Promise<unknown>)(), f);
  // En spesifikasjon med data.url (vaskingen omgått): ingen forespørsel, og figuren tegnes uten data eller feiler.
  const ekte = globalThis.fetch;
  let kall = 0;
  globalThis.fetch = (async () => {
    kall++;
    throw new Error("nett");
  }) as typeof fetch;
  try {
    const r = await tegn({ ...BNP, data: { url: "http://127.0.0.1:9/data.csv" } }, { format: "skjerm", png: false }).then(
      (t) => t.advarsler.join(" "),
      (e: Error) => e.message,
    );
    assert.match(r, /henter ingenting/);
  } finally {
    globalThis.fetch = ekte;
  }
  assert.equal(kall, 0);
});

test("tidsgrensen stopper en figur som henger (et dyrt regulært uttrykk), og minnegrensen en som bruker for mye", async () => {
  const dyr = {
    data: { values: [{ t: `${"a".repeat(40)}b` }] },
    transform: [{ filter: "test(regexp('^(a+)+$'), datum.t)" }],
    mark: "point",
    encoding: { x: { field: "t", type: "nominal" } },
  };
  const inn = JSON.stringify({ jobb: "figur", kilde: "kallet", spesifikasjon: dyr, tittel: "Dyr", beskrivelse: "Dyr." });
  const t0 = Date.now();
  await assert.rejects(() => kjorBarn(barneargumenter(true), inn, 3_000), { message: FIGURTEKST.f15Tid });
  assert.ok(Date.now() - t0 < 6_000);
  const minne = {
    data: { values: [{ t: "x" }] },
    transform: [{ calculate: "pad('', 900000000, 'x')", as: "stor" }, { calculate: "datum.stor + datum.stor", as: "storre" }],
    mark: "point",
    encoding: { x: { field: "t", type: "nominal" } },
  };
  await assert.rejects(
    () => kjorBarn(barneargumenter(true), JSON.stringify({ jobb: "figur", kilde: "kallet", spesifikasjon: minne, tittel: "Minne", beskrivelse: "Minne." }), 30_000),
    (e: unknown) => e instanceof Figurfeil && /Kunne ikke tegne figuren/.test(e.message),
  );
});

test("køen: høyst 10 venter, ellers avvises jobben", async () => {
  // 2 kjører og 10 venter i økt «a»: den 13. avvises.
  const jobb = { jobb: "figur", kilde: "kallet", spesifikasjon: BNP, tittel: "BNP", beskrivelse: "B." };
  const alle = Array.from({ length: 13 }, (_, i) => figurjobb(i < 2 ? `k${i}` : "a", jobb).then(() => "ok", (e: Error) => e.message));
  const svar = await Promise.all(alle);
  assert.ok(svar.includes(JOBBTEKST.opptatt), JSON.stringify(svar));
  assert.equal(svar.filter((s) => s === "ok").length, 12);
});

test("sjekkSvg avviser i stedet for å rense", () => {
  const ok = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><defs><clipPath id="c"><rect width="1" height="1"/></clipPath></defs><g clip-path="url(#c)"><text x="1">2 933,0 &lt; &gt;</text><use href="#c"/></g></svg>';
  assert.equal(sjekkSvg(ok), ok);
  assert.doesNotThrow(() => sjekkSvg(`<?xml version="1.0"?>${ok}`));
  const avvis = [
    "<svg><script>alert(1)</script></svg>",
    "<svg><SCRIPT>alert(1)</SCRIPT></svg>",
    "<svg><foreignObject><div/></foreignObject></svg>",
    '<svg><image href="data:image/png;base64,AA"/></svg>',
    '<svg><a href="#x"><text>x</text></a></svg>',
    '<svg><iframe src="x"/></svg>',
    "<svg><object/></svg>",
    "<svg><embed/></svg>",
    '<svg><use href="http://example.com/s.svg#x"/></svg>',
    '<svg><use xlink:href="other.svg#x"/></svg>',
    '<!DOCTYPE svg [<!ENTITY x "y">]><svg/>',
    '<svg><rect onclick="alert(1)"/></svg>',
    '<svg><rect ONLOAD="x"/></svg>',
    '<svg><rect fill="url(http://example.com/x)"/></svg>',
    '<svg><rect style="fill:url(\'https://example.com/x\')"/></svg>',
    "<svg><style>@import 'x.css';</style></svg>",
    '<svg><text title="a>b" onmouseover="x">t</text></svg>',
    '<svg><set attributeName="href" to="javascript:alert(1)"/></svg>',
    "<svg><![CDATA[x]]></svg>",
  ];
  for (const s of avvis) assert.throws(() => sjekkSvg(s), Svgfeil, s);
});
