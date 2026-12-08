import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import JSZip from "jszip";

const rot = path.resolve(import.meta.dirname, "..");
const mappe = path.join(rot, "vendor", "lisenser", "grafikk");
const kildeoversikt = fs.readFileSync(path.join(mappe, "KILDER.md"), "utf8");
const pakker = path.join(rot, "node_modules", "@napi-rs");

interface Komponent {
  type: string;
  name: string;
  version: string;
  licenses?: { expression?: string }[];
  hashes?: { alg: string; content: string }[];
}

test("lisensarkivet har originale kilder til MPL-bibliotekene og vilkår for grafikkpakkene", async () => {
  const zip = await JSZip.loadAsync(fs.readFileSync(path.join(mappe, "merknader.zip")));
  const kart = await zip.file("KILDEFILER.tsv")!.async("string");
  const linjer = kart.trimEnd().split("\n").slice(1);
  const oppfort = new Set<string>(["KILDEFILER.tsv"]);
  for (const linje of linjer) {
    const [navn, url, forventet] = linje.split("\t");
    assert.ok(!oppfort.has(navn), navn);
    oppfort.add(navn);
    assert.equal(new URL(url).protocol, "https:");
    const fil = zip.file(navn);
    assert.ok(fil, navn);
    const innhold = await fil.async("nodebuffer");
    assert.equal(createHash("sha256").update(innhold).digest("hex"), forventet, navn);
  }
  assert.deepEqual(oppfort, new Set(Object.keys(zip.files)));

  const installerte = fs.readdirSync(pakker)
    .filter((navn) => navn.startsWith("canvas-"))
    .map((navn) => path.join(pakker, navn, "sbom.cdx.json"))
    .filter((fil) => fs.existsSync(fil));
  const kildearkiv = Object.keys(zip.files).filter((navn) => navn.startsWith("kildekode/"));
  assert.ok(kildearkiv.length >= 4);
  for (const fil of installerte) {
    const { components } = JSON.parse(fs.readFileSync(fil, "utf8")) as { components: Komponent[] };
    for (const del of components.filter((c) => c.type === "library")) {
      assert.ok(kildeoversikt.includes(`| \`${del.name}\` | \`${del.version}\` |`), del.name);
      if (!del.licenses?.some((lisens) => lisens.expression === "MPL-2.0")) continue;
      const navn = `kildekode/${del.name}-${del.version}.crate`;
      const fil = zip.file(navn);
      assert.ok(fil, navn);
      const data = await fil.async("nodebuffer");
      const forventet = del.hashes?.find((h) => h.alg === "SHA-256")?.content;
      assert.equal(createHash("sha256").update(data).digest("hex"), forventet, navn);
    }
  }
});

test("webhook-bibliotekets lisens svarer til originalfilen for den låste versjonen", () => {
  const fil = fs.readFileSync(path.join(rot, "vendor/lisenser/webhooks/LICENSE"));
  const pakke = JSON.parse(fs.readFileSync(path.join(rot, "node_modules/standardwebhooks/package.json"), "utf8"));
  assert.equal(pakke.version, "1.3.0");
  assert.equal(pakke.license, "MIT");
  // Git bruker lengden og en fast overskrift når det beregner identiteten til en fil.
  const gitId = createHash("sha1").update(`blob ${fil.length}\0`).update(fil).digest("hex");
  assert.equal(gitId, "55b14b3a3ce649a2f1b05428dcc9c6db95b37c04");
  assert.match(fil.toString("utf8"), /Copyright \(c\) 2023 Svix/);
});
