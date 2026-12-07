/**
 * Dokumentasjonen sier ærlig hva Leiv kontrollerer når programmer lastes ned, og hva som ikke er gjort ennå:
 * - På Linux kontrolleres bare kontrollsummen, ikke signaturen, og ingen dokumenter lover noe annet.
 * - Så lenge fusen `runAsNode` er på, står det i personvern.md under «Skrivebordsappen».
 * - Om kopiering fra HTML-sider lover personvern.md bare det kjøretiden holder.
 * - Vertene katalogkoblingene lastes ned fra (låsefilene i src/koblinger/pakker), står i tabellen i personvern.md.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { kanKontrollereSignatur } from "../src/agenter/signatur.ts";

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const les = (fil: string) => fs.readFileSync(path.join(ROT, fil), "utf8");

test("Linux: docs og kode sier det samme om signaturen", () => {
  assert.equal(kanKontrollereSignatur("linux"), false);
  for (const fil of ["docs/installasjon.md", "docs/kontoer-og-modeller.md", "docs/personvern.md"]) {
    assert.doesNotMatch(les(fil), /på Linux[^.]*signert/i, fil);
  }
  assert.doesNotMatch(les("src/agenter/signatur.ts"), /pakkene har ingen slik signatur/);
});

test("personvern.md nevner runAsNode så lenge fusen er på", () => {
  if (!/^\s*runAsNode:\s*true\s*$/m.test(les("electron-builder.yml"))) return;
  const p = les("docs/personvern.md");
  const del = p.slice(p.indexOf("## Skrivebordsappen"));
  assert.match(del.slice(0, del.indexOf("\n## ", 5) > 0 ? del.indexOf("\n## ", 5) : undefined), /`runAsNode`/);
});

test("personvern.md lover ikke mer om kopiering fra HTML-sider enn kjøretiden holder", () => {
  // Kjøretiden stopper sidens lyttere på copy og cut. Hva som er markert, styrer siden selv.
  const kjoretid = les("src/visning/ramme/kjoretid.ts");
  assert.match(kjoretid, /for \(const type of \["copy", "cut"\]\) window\.addEventListener\(type, \(e\) => e\.stopImmediatePropagation\(\), true\);/);
  const p = les("docs/personvern.md");
  assert.doesNotMatch(p, /får du teksten du har markert/);
  assert.match(p, /kan ikke siden bytte ut det som legges på utklippstavlen/);
  assert.match(p, /siden bestemmer selv hva som er markert/);
  assert.match(p, /den kan skjule tekst inni det du markerer/);
  // Tekst med linjeskift kan kjøres straks den limes inn: teksten lover ikke at ingenting skjer før Enter.
  assert.match(p, /Lim derfor ikke kopiert tekst rett inn i en terminal\. Lim den inn i et vanlig tekstfelt først og les den/);
  assert.match(p, /Tekst med linjeskift kan kjøres med en gang du limer den inn i en terminal/);
  assert.doesNotMatch(p, /før du trykker Enter/);
});

test("personvern.md nevner vertene katalogkoblingene lastes ned fra, også Python fra GitHub", () => {
  const p = les("docs/personvern.md");
  const del = p.slice(p.indexOf("## Hva Leiv ellers henter fra nettet"));
  const tabell = del.slice(0, del.indexOf("\n## ", 5));
  const rad = tabell.split("\n").find((l) => l.startsWith("| Første gang du starter en kobling fra katalogen"));
  assert.ok(rad, "egen rad for katalogkoblingene");
  const pakker = path.join(ROT, "src", "koblinger", "pakker");
  const verter = new Set<string>();
  for (const mappe of fs.readdirSync(pakker)) {
    const npm = path.join(pakker, mappe, "npm-las.json");
    if (fs.existsSync(npm)) {
      const las = JSON.parse(fs.readFileSync(npm, "utf8")) as { packages: Record<string, { resolved?: string }> };
      for (const [sti, pakke] of Object.entries(las.packages)) if (sti && pakke.resolved) verter.add(new URL(pakke.resolved).host);
    }
    const uv = path.join(pakker, mappe, "uv.lock");
    if (fs.existsSync(uv)) {
      for (const [, adresse] of fs.readFileSync(uv, "utf8").matchAll(/(?:registry|url) = "(https:\/\/[^"]+)"/g)) verter.add(new URL(adresse).host);
      // uv henter Python selv når maskinen ikke har en versjon som passer (UV_PYTHON_DOWNLOADS er ikke satt i start-uv.mjs).
      if (!/UV_PYTHON_DOWNLOADS/.test(les("src/koblinger/pakker/start-uv.mjs"))) assert.match(rad!, /GitHub når uv må hente Python/);
    }
  }
  assert.ok(verter.size >= 3, [...verter].join(", "));
  for (const vert of verter) assert.ok(rad!.includes(`\`${vert}\``), `${vert} står i raden for katalogkoblingene`);
});
