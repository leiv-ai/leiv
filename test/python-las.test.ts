/**
 * Låsefilen for Python for Leiv (src/python/las.json, laget med scripts/python-las.ts): de tre plattformene har de samme
 * pakkene og versjonene, bare hjul som passer plattformen, SHA-256 og størrelse, og bare de godkjente vertene.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import las from "../src/python/las.json" with { type: "json" };
import { godkjentHjuladresse, PYTHON_LAS } from "../src/python/installasjon.ts";
import { rangering } from "../scripts/python-las.ts";

const PLATTFORMER = ["darwin-arm64", "darwin-x64", "win32-x64"] as const;
const SHA = /^[a-f0-9]{64}$/;

test("Python 3.13 fra python-build-standalone, låst til én utgivelse", () => {
  assert.equal(PYTHON_LAS, las);
  assert.match(las.python.versjon, /^3\.13\.\d+$/);
  assert.match(las.python.utgivelse, /^\d{8}$/);
  assert.equal(las.python.kilde, `https://github.com/astral-sh/python-build-standalone/releases/download/${las.python.utgivelse}/`);
  assert.deepEqual(las.pakker, ["numpy", "pandas", "matplotlib", "openpyxl", "python-docx", "python-pptx"]);
});

test("alle tre plattformene har de samme pakkene og versjonene", () => {
  assert.deepEqual(Object.keys(las.plattformer).sort(), [...PLATTFORMER].sort());
  const sett = (p: (typeof PLATTFORMER)[number]) => las.plattformer[p].hjul.map((h) => `${h.navn}==${h.versjon}`).sort();
  for (const p of PLATTFORMER) assert.deepEqual(sett(p), sett("darwin-arm64"), p);
  for (const n of las.pakker) assert.ok(sett("darwin-arm64").some((x) => x.startsWith(`${n}==`)), n);
  // scipy og requests er ikke med: scipy øker nedlastingen med cirka 29 MB (38 %), og requests trenger nett, som kommandoene ikke har.
  assert.ok(!sett("darwin-arm64").some((x) => /^(scipy|requests)==/.test(x)));
});

test("arkivene: install_only_stripped for riktig plattform, med SHA-256 og størrelse", () => {
  const trippel = { "darwin-arm64": "aarch64-apple-darwin", "darwin-x64": "x86_64-apple-darwin", "win32-x64": "x86_64-pc-windows-msvc" };
  for (const p of PLATTFORMER) {
    const a = las.plattformer[p].arkiv;
    assert.equal(a.fil, `cpython-${las.python.versjon}+${las.python.utgivelse}-${trippel[p]}-install_only_stripped.tar.gz`);
    assert.match(a.sha256, SHA);
    assert.ok(a.bytes > 15e6 && a.bytes < 40e6, `${p}: ${a.bytes}`);
  }
  // Summene fra SHA256SUMS i utgivelsen (Mac-arkivene er lastet ned og kontrollert).
  assert.equal(las.plattformer["darwin-arm64"].arkiv.sha256, "268742d897c489ab565f7d6d00079ddf27cf5960abae4901dfb9abe51a774474");
  assert.equal(las.plattformer["darwin-x64"].arkiv.sha256, "da5273ffab2c8ea9dcade58c3f9fbf9df8cc43c7838b7d1e65b0a00b8c2e4e06");
});

test("bare hjul fra files.pythonhosted.org, med tagger som passer plattformen", () => {
  for (const p of PLATTFORMER) {
    const pl = las.plattformer[p];
    for (const h of pl.hjul) {
      assert.match(h.fil, /^[\w.+-]+\.whl$/, h.fil);
      assert.ok(h.url.endsWith(`/${h.fil}`), h.url);
      assert.ok(godkjentHjuladresse(h.url), h.url);
      assert.match(h.sha256, SHA);
      assert.ok(h.bytes > 0);
      const [, , py, abi, plattform] = h.fil.replace(/\.whl$/, "").split("-") as string[];
      assert.ok(/(^|\.)(cp313|py3)(\.|$)/.test(py!), h.fil);
      assert.ok(["cp313", "abi3", "none"].includes(abi!), h.fil);
      const ok =
        plattform === "any" ||
        (p === "win32-x64" && plattform === "win_amd64") ||
        (p === "darwin-arm64" && /^macosx_(1[0-3])_\d+_(arm64|universal2)$/.test(plattform!)) ||
        (p === "darwin-x64" && /^macosx_(1[0-3])_\d+_(x86_64|universal2)$/.test(plattform!));
      assert.ok(ok, `${p}: ${h.fil}`);
      assert.notEqual(rangering(h.fil, p), null);
    }
    assert.equal(pl.nedlastingBytes, pl.arkiv.bytes + pl.hjul.reduce((s, h) => s + h.bytes, 0));
    assert.ok(pl.nedlastingBytes < 80e6, `${p}: ${pl.nedlastingBytes}`);
  }
});

test("skriptet velger hjul slik pip gjør: eget hjul for prosessoren, så universal2, så rene Python-hjul", () => {
  const a = (f: string) => rangering(f, "darwin-arm64");
  assert.ok(a("x-1-cp313-cp313-macosx_11_0_arm64.whl")! < a("x-1-cp313-cp313-macosx_10_13_universal2.whl")!);
  assert.ok(a("x-1-cp313-cp313-macosx_10_13_universal2.whl")! < a("x-1-py3-none-any.whl")!);
  assert.ok(a("x-1-cp313-cp313-macosx_12_0_arm64.whl")! < a("x-1-cp313-cp313-macosx_11_0_arm64.whl")!);
  assert.equal(a("x-1-cp313-cp313-macosx_14_0_arm64.whl"), null, "nyere enn macOS 13 passer ikke appen");
  assert.equal(a("x-1-cp313-cp313-macosx_11_0_x86_64.whl"), null);
  assert.equal(a("x-1-cp312-cp312-macosx_11_0_arm64.whl"), null);
  assert.equal(rangering("x-1-cp313-cp313-win_amd64.whl", "win32-x64"), 0);
});

test("THIRD_PARTY_NOTICES.md har Python, pip og hver pakke med versjonen i låsefilen", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const tekst = fs.readFileSync(path.join(import.meta.dirname, "..", "THIRD_PARTY_NOTICES.md"), "utf8");
  const del = tekst.slice(tekst.indexOf("\n### Python for Leiv\n"));
  assert.ok(del.length > 100, "mangler ### Python for Leiv");
  assert.ok(del.includes(`Python ${las.python.versjon}`));
  assert.ok(del.includes(`utgivelse ${las.python.utgivelse}`));
  assert.ok(del.includes("PSF-2.0"));
  assert.match(del, /pip \d+\.\d+.*\(MIT/);
  for (const h of las.plattformer["darwin-arm64"].hjul) {
    const linje = del.split("\n").find((l) => l.startsWith(`| \`${h.navn}\``));
    assert.ok(linje, `${h.navn} mangler`);
    assert.ok(linje.includes(`| ${h.versjon} |`), `${h.navn}: versjon ${h.versjon}`);
  }
});
