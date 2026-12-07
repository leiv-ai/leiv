/**
 * Lisensene og buntene for figurene: hver pakke esbuild tok med i
 * tegneren, kjøretiden og figurbarnet (og Chart.js og D3) står i «## Figurer og interaktive visninger» i
 * THIRD_PARTY_NOTICES.md med samme versjon. Figurbarnet importerer ingen nettmoduler, og modulene serveren laster,
 * importerer aldri Vega, papaparse eller SheetJS.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as esbuild from "esbuild";

const REPO = path.resolve(import.meta.dirname, "..");
const { byggNettleserbunter, pakkerIMeta, avhengigheter } = await import("../src/visning/bunter.ts");
const { BARNEBUNT } = await import("../src/figur/jobb.ts");

const barn = await esbuild.build({ ...BARNEBUNT, entryPoints: [path.join(REPO, "src", "figur", "barn.ts")], write: false, metafile: true, outfile: "figur-barn.js", absWorkingDir: REPO, logLevel: "error" });

test("hver pakke i buntene står i THIRD_PARTY_NOTICES.md med samme versjon", async () => {
  const b = await byggNettleserbunter(esbuild);
  const pakker = pakkerIMeta([...b.meta, barn.metafile], REPO);
  const nm = path.join(REPO, "node_modules");
  for (const [n, v] of avhengigheter("chart.js", nm)) pakker.set(n, v);
  for (const [n, v] of avhengigheter("d3", nm)) pakker.set(n, v);
  for (const p of ["vega", "vega-lite", "vega-interpreter", "papaparse", "xlsx", "chart.js", "d3"]) assert.ok(pakker.has(p), p);
  const tekst = fs.readFileSync(path.join(REPO, "THIRD_PARTY_NOTICES.md"), "utf8");
  const start = tekst.indexOf("## Figurer og interaktive visninger");
  assert.ok(start > tekst.indexOf("## I grensesnittet"), "seksjonen står etter «## I grensesnittet»");
  const seksjon = tekst.slice(start, tekst.indexOf("\n## ", start + 5));
  for (const [navn, versjon] of pakker) {
    const rad = seksjon.split("\n").find((l) => l.startsWith(`| \`${navn}\``));
    assert.ok(rad, `${navn} mangler`);
    assert.ok(rad!.includes(`| ${versjon} |`), `${navn}: ${versjon} (${rad})`);
  }
  for (const n of ["commander", "iconv-lite", "rw", "yargs"]) assert.ok(!pakker.has(n), `${n} er bare kommandolinjeverktøy`);
  assert.match(seksjon, /robust-predicates/);
  assert.match(seksjon, /Skriften er ikke endret\./);
  // Den bygde listen (når dist finnes) er den samme.
  const bygd = path.join(REPO, "dist", "visning", "pakker.json");
  if (fs.existsSync(bygd)) {
    for (const [n, v] of Object.entries(JSON.parse(fs.readFileSync(bygd, "utf8")) as Record<string, string>)) {
      assert.ok(seksjon.includes(`| \`${n}\``) && seksjon.includes(`| ${v} |`), `${n} ${v} fra pakker.json`);
    }
  }
});

test("figurbarnet importerer ingen nettmoduler", () => {
  const ut = Object.values(barn.metafile!.outputs)[0]!;
  const eksterne = ut.imports.filter((i) => i.external).map((i) => i.path.replace(/^node:/, ""));
  for (const n of ["http", "https", "net", "dgram", "dns", "http2", "tls"]) assert.ok(!eksterne.includes(n), `${n}: ${eksterne.join(", ")}`);
  // @napi-rs/canvas lastes med createRequire i tegn.ts, og «canvas» (vega-canvas) finnes ikke, så Vega måler tekst selv.
  assert.ok(eksterne.every((e) => ["stream", "zlib", "fs", "module", "canvas"].includes(e)), eksterne.join(", "));
});

test("modulene serveren laster, importerer aldri Vega, papaparse eller SheetJS (4)", async () => {
  for (const fil of ["src/figur/jobb.ts", "src/figur/lag-figur.ts", "src/figur/spes.ts", "src/figur/tema.ts", "src/figur/eksport.ts", "src/figur/ruter.ts", "src/figur/svg.ts", "src/visning/vistjener.ts", "src/visning/dokument.ts", "src/server.ts", "src/mcp.ts"]) {
    const r = await esbuild.build({ entryPoints: [path.join(REPO, fil)], bundle: true, platform: "node", format: "esm", packages: "external", write: false, metafile: true, outfile: "x.js", absWorkingDir: REPO, logLevel: "silent" });
    const eksterne = Object.values(r.metafile!.outputs)[0]!.imports.filter((i) => i.external).map((i) => i.path);
    for (const p of ["vega", "vega-lite", "vega-interpreter", "papaparse", "xlsx"]) assert.ok(!eksterne.includes(p), `${fil} importerer ${p}`);
    const inputs = Object.keys(r.metafile!.inputs);
    for (const f of ["src/figur/barn.ts", "src/figur/tabell.ts", "src/figur/tegn.ts"]) assert.ok(!inputs.includes(f), `${fil} tar med ${f}`);
  }
});
