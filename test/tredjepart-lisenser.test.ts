/**
 * THIRD_PARTY_NOTICES.md dekker det som følger med appen: hver produksjonspakke i package-lock.json står i
 * «## I Leiv-tjenesten» med riktig versjon, hver pakke grensesnittet importerer står i «## I grensesnittet», og npm og
 * Electron har samme versjon som i package.json. Figurene og visningsrammen sjekkes i figur-lisenser.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = path.resolve(import.meta.dirname, "..");
const les = (fil: string) => fs.readFileSync(path.join(REPO, fil), "utf8");
const tekst = les("THIRD_PARTY_NOTICES.md");
const lock = JSON.parse(les("package-lock.json")) as { packages: Record<string, { version: string; dev?: boolean; devOptional?: boolean }> };
const pakke = JSON.parse(les("package.json")) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };

/** Teksten fra overskriften til neste overskrift på samme nivå. */
function seksjon(overskrift: string): string {
  const start = tekst.indexOf(`\n${overskrift}\n`);
  assert.ok(start >= 0, `mangler ${overskrift}`);
  const slutt = tekst.indexOf("\n## ", start + overskrift.length + 1);
  return tekst.slice(start, slutt < 0 ? undefined : slutt);
}

/** Raden for pakken i en tabell (første kolonne begynner med `navn`). */
function rad(del: string, navn: string): string | undefined {
  return del.split("\n").find((l) => l.startsWith(`| \`${navn}\``));
}

test("hver produksjonspakke står i «I Leiv-tjenesten» med versjonen i package-lock.json", () => {
  const del = seksjon("## I Leiv-tjenesten");
  const versjoner = new Map<string, string[]>();
  for (const [sti, info] of Object.entries(lock.packages)) {
    if (!sti || info.dev || info.devOptional) continue;
    const navn = sti.slice(sti.lastIndexOf("node_modules/") + "node_modules/".length);
    // Hver av de ferdigbygde modulene har én felles rad for plattformpakkene.
    const nokkel = navn.replace(/^(@napi-rs\/(?:canvas|keyring))-.+$/, "$1-<plattform>");
    versjoner.set(nokkel, [...(versjoner.get(nokkel) ?? []), info.version]);
  }
  assert.ok(versjoner.size > 40, `bare ${versjoner.size} pakker`);
  for (const avhengighet of Object.keys(pakke.dependencies)) assert.ok(versjoner.has(avhengighet), avhengighet);
  for (const [navn, alle] of versjoner) {
    const linje = rad(del, navn);
    assert.ok(linje, `${navn} mangler i THIRD_PARTY_NOTICES.md`);
    for (const v of new Set(alle)) assert.ok(linje.includes(v), `${navn}: versjon ${v} (${linje})`);
    assert.match(linje, /\| (MIT|MIT-0|ISC|Apache-2\.0|BlueOak-1\.0\.0|Unlicense|BSD-[23]-Clause)\b/, `${navn}: lisensen`);
  }
});

/** Pakkene grensesnittet importerer: fra .ts og .tsx, og fra CSS-filene de importerer (også `@import` i CSS). */
function importertIGrensesnittet(ui = path.join(REPO, "ui", "src")): Set<string> {
  const importert = new Set<string>();
  const ko = fs.readdirSync(ui, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(ui, f));
  const sett = new Set<string>(ko);
  while (ko.length) {
    const fil = ko.shift()!;
    const kode = fs.readFileSync(fil, "utf8");
    for (const [, spes] of kode.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) {
      if (spes!.startsWith(".")) {
        // En CSS-fil som faktisk importeres, leses også. CSS-filer ingen importerer, er ikke med i bygget.
        const css = path.resolve(path.dirname(fil), spes!);
        if (css.endsWith(".css") && fs.existsSync(css) && !sett.has(css)) {
          sett.add(css);
          ko.push(css);
        }
        continue;
      }
      if (spes!.startsWith("/") || /^[a-z]+:/.test(spes!)) continue;
      importert.add(spes!.startsWith("@") ? spes!.split("/").slice(0, 2).join("/") : spes!.split("/")[0]!);
    }
  }
  return importert;
}

test("importene i grensesnittet: også @import i CSS-filene som brukes, men ikke i CSS-filer ingen importerer", () => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-lisenser-"));
  try {
    fs.mkdirSync(path.join(mappe, "stiler"));
    fs.writeFileSync(path.join(mappe, "main.tsx"), 'import "./stiler/a.css";\nimport { x } from "@scope/pakke/under";\n');
    fs.writeFileSync(path.join(mappe, "stiler", "a.css"), '@import "./b.css";\n@import "skrift-a/400.css";\n');
    fs.writeFileSync(path.join(mappe, "stiler", "b.css"), "@import 'skrift-b';\n");
    fs.writeFileSync(path.join(mappe, "stiler", "ubrukt.css"), '@import "skrift-c/400.css";\n');
    assert.deepEqual([...importertIGrensesnittet(mappe)].sort(), ["@scope/pakke", "skrift-a", "skrift-b"]);
  } finally {
    fs.rmSync(mappe, { recursive: true, force: true });
  }
});

test("hver pakke grensesnittet importerer, står i «I grensesnittet» med installert versjon", () => {
  const del = seksjon("## I grensesnittet");
  const importert = importertIGrensesnittet();
  for (const n of ["react", "react-dom", "marked", "katex", "@fontsource-variable/inter", "@fontsource/ibm-plex-mono"]) assert.ok(importert.has(n), n);
  // React og ECharts tar med disse uten at grensesnittet importerer dem selv.
  for (const n of [...importert, "scheduler", "echarts", "zrender", "tslib", "jszip"]) {
    const linje = rad(del, n);
    assert.ok(linje, `${n} mangler i «I grensesnittet»`);
    const versjon = lock.packages[`node_modules/${n}`]?.version;
    // tslib i grensesnittet er kopien under echarts og zrender, ikke den øverst i node_modules.
    const forventet = n === "tslib" ? lock.packages["node_modules/echarts/node_modules/tslib"]?.version : versjon;
    assert.ok(forventet && linje.includes(`| ${forventet} |`), `${n}: ${forventet} (${linje})`);
  }
  // Ikonene og merknaden for ECharts.
  assert.match(del, /@lobehub\/icons-static-svg/);
  assert.match(del, /The Apache Software Foundation/);
});

test("npm og Electron i appen har samme versjon som i package.json, og lisensene står der", () => {
  const npm = seksjon("## npm i appen");
  assert.ok(npm.includes(`npm ${pakke.devDependencies.npm}`), "npm-versjonen");
  assert.match(npm, /Artistic License 2\.0/);
  const antall = [...npm.matchAll(/^\| [^|]+ \| (\d+) \|/gm)].reduce((sum, m) => sum + Number(m[1]), 0);
  assert.match(npm, new RegExp(`med ${antall} egne pakker`), "summen i tabellen stemmer med teksten");
  const electron = seksjon("## Electron og Chromium");
  assert.ok(electron.includes(`Electron ${pakke.devDependencies.electron}`), "Electron-versjonen");
  assert.match(electron, /LICENSES\.chromium\.html/);
  // electron-builder.yml nevner samme versjon øverst.
  assert.ok(les("electron-builder.yml").includes(`Electron ${pakke.devDependencies.electron}`));
});

test("pdf.js: alle mappene appen tar med, har lisensen sin i THIRD_PARTY_NOTICES.md", () => {
  const del = seksjon("## I Leiv-tjenesten");
  const pdfjs = path.join(REPO, "node_modules", "pdfjs-dist");
  for (const mappe of ["standard_fonts", "cmaps", "iccs", "wasm"]) {
    if (fs.existsSync(path.join(pdfjs, mappe))) assert.ok(del.includes(`\`${mappe}/`), mappe);
  }
});

test("opphavsretten for koden som er bygd sammen, står med lisenstekstene", () => {
  const del = seksjon("## Opphavsrett i det som er bygd inn");
  for (const n of ["react", "marked", "katex", "highlight.js", "docx-preview", "zrender", "tslib", "jszip", "xlsx", "papaparse", "chart.js", "d3", "vega", "vega-lite"]) {
    assert.ok(del.includes(`\`${n}\``), n);
  }
  for (const lisens of ["**MIT**", "**ISC**", "**BSD-3-Clause**", "**0BSD**", "**Apache-2.0**", "**OFL-1.1**"]) assert.ok(del.includes(lisens), lisens);
  assert.match(del, /Copyright \(c\) 2023 LobeHub/);
});

const utenMellomrom = (s: string) => s.replace(/\s+/g, " ").trim();

/** Lisensfilene i en pakke i node_modules, slått sammen. */
function lisensfiler(pakkenavn: string): string {
  const mappe = path.join(REPO, "node_modules", pakkenavn);
  if (!fs.existsSync(mappe)) return "";
  return fs
    .readdirSync(mappe)
    .filter((f) => /^(LICEN[SC]E|COPYING|NOTICE)/i.test(f) && fs.statSync(path.join(mappe, f)).isFile())
    .map((f) => fs.readFileSync(path.join(mappe, f), "utf8"))
    .join("\n");
}

test("opphavsretten i tabellen står ordrett i lisensfilen til pakken", () => {
  const del = seksjon("## Opphavsrett i det som er bygd inn");
  // Rader uten pakke i node_modules sjekkes for seg: skriftene her og i testen under, ikonene fra LobeHub i KILDER.md.
  const andreKilder: Record<string, string> = {
    Inter: lisensfiler("@fontsource-variable/inter"),
    "IBM Plex Mono": lisensfiler("@fontsource/ibm-plex-mono"),
    "ikonene fra `@lobehub/icons-static-svg`": les("ui/src/assets/leverandorer/KILDER.md"),
  };
  let sjekket = 0;
  for (const linje of del.split("\n")) {
    const m = /^\| (Copyright.*?) \| (.+) \|$/.exec(linje);
    if (!m || m[2]!.startsWith("KaTeX-skriftene")) continue;
    const pakkenavn = /^`([^`]+)`/.exec(m[2]!)?.[1];
    const kilde = pakkenavn ? lisensfiler(pakkenavn) : andreKilder[m[2]!];
    assert.ok(kilde, `fant ingen lisensfil for «${m[2]}»`);
    const normert = utenMellomrom(kilde);
    // Flere merknader i én rute er skilt med punktum og mellomrom foran «Copyright».
    for (const merknad of m[1]!.split(/(?<=\S)\s+(?=Copyright)/)) {
      const uten = merknad.replace(/\.$/, "");
      assert.ok(normert.includes(utenMellomrom(merknad)) || normert.includes(utenMellomrom(uten)), `«${merknad}» står ikke i lisensen til ${m[2]}`);
      sjekket++;
    }
  }
  assert.ok(sjekket >= 25, `bare ${sjekket} merknader sjekket`);
});

/** Opphavsretten (navn-ID 0) og lisensbeskrivelsen (navn-ID 13) i navnetabellen til en TrueType-skrift. */
function skriftnavn(fil: string): { opphavsrett: string; lisens: string } {
  const b = fs.readFileSync(fil);
  const tabeller = b.readUInt16BE(4);
  let start = -1;
  for (let i = 0; i < tabeller; i++) if (b.toString("latin1", 12 + 16 * i, 16 + 16 * i) === "name") start = b.readUInt32BE(12 + 16 * i + 8);
  assert.ok(start >= 0, `${fil}: mangler navnetabell`);
  const antall = b.readUInt16BE(start + 2);
  const tekster = start + b.readUInt16BE(start + 4);
  const navn: Record<number, string> = {};
  for (let i = 0; i < antall; i++) {
    const r = start + 6 + 12 * i;
    const plattform = b.readUInt16BE(r);
    const id = b.readUInt16BE(r + 6);
    const rå = Buffer.from(b.subarray(tekster + b.readUInt16BE(r + 10), tekster + b.readUInt16BE(r + 10) + b.readUInt16BE(r + 8)));
    // Windows (3) og Unicode (0) lagrer UTF-16BE.
    if (plattform === 3 || plattform === 0) navn[id] ??= rå.swap16().toString("utf16le");
  }
  return { opphavsrett: navn[0] ?? "", lisens: navn[13] ?? "" };
}

test("KaTeX-skriftene står som OFL-1.1 med opphavsretten fra skriftfilene", () => {
  const fonter = path.join(REPO, "node_modules", "katex", "dist", "fonts");
  const filer = fs.readdirSync(fonter).filter((f) => f.endsWith(".ttf"));
  assert.ok(filer.length >= 10, "KaTeX har skriftene sine i dist/fonts");
  const tabell = seksjon("## Opphavsrett i det som er bygd inn").split("\n").find((l) => l.includes("| KaTeX-skriftene"));
  assert.ok(tabell, "KaTeX-skriftene mangler i tabellen over opphavsrett");
  for (const fil of filer) {
    const { opphavsrett, lisens } = skriftnavn(path.join(fonter, fil));
    assert.match(lisens, /SIL Open Font License, Version 1\.1/, `${fil}: lisensen i skriftfilen`);
    for (const linje of opphavsrett.split("\n").filter(Boolean)) assert.ok(tabell.includes(linje.trim()), `${fil}: «${linje}»`);
  }
  assert.match(rad(seksjon("## I grensesnittet"), "katex") ?? "", /Skriftene: OFL-1\.1/);
  assert.match(tekst, /KaTeX-skriftene for matematikk \(Design Science og Khan Academy\) er lisensiert under SIL Open Font License 1\.1/);
  assert.doesNotMatch(tekst, /skrifter for matematikk under MIT/);
});

test("lisenstekstene for Apache-2.0 og OFL-1.1 står ordrett, slik pakkene har dem", () => {
  const del = seksjon("## Opphavsrett i det som er bygd inn");
  /** Kodeblokken rett etter overskriften i fet skrift. */
  const blokk = (navn: string) => {
    const start = del.indexOf(`**${navn}**`);
    assert.ok(start >= 0, `mangler ${navn}`);
    const fra = del.indexOf("```\n", start) + 4;
    return utenMellomrom(del.slice(fra, del.indexOf("\n```", fra)));
  };
  const apache = utenMellomrom(les("node_modules/pdfjs-dist/LICENSE"));
  assert.ok(apache.endsWith("END OF TERMS AND CONDITIONS"));
  assert.equal(blokk("Apache-2.0"), apache);
  // De andre pakkene har den samme teksten (med tillegget om hvordan lisensen brukes).
  for (const p of ["docx-preview", "@aiden0z/pptx-renderer", "echarts"]) assert.ok(utenMellomrom(lisensfiler(p)).includes(apache), p);
  const ofl = blokk("OFL-1.1");
  for (const p of ["@fontsource-variable/inter", "@fontsource/ibm-plex-mono"]) {
    const fil = utenMellomrom(lisensfiler(p).replace(/-{20,}/g, ""));
    assert.ok(fil.includes(ofl), `${p}: OFL-teksten skiller seg fra lisensfilen`);
  }
  assert.match(ofl, /^SIL OPEN FONT LICENSE Version 1\.1/);
  assert.match(ofl, /OTHER DEALINGS IN THE FONT SOFTWARE\.$/);
});
