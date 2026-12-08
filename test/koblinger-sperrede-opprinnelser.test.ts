/**
 * Nettleseren (Playwright) får aldri hente fra denne maskinen: alle adressene `lokalAdresse` regner som «maskinen»
 * (hele 127.0.0.0/8 og 0.0.0.0/8, localhost, ::1, ::, IPv4 inne i IPv6) og adressene maskinen har på nettverkene sine.
 * Testen sammenligner mønstrene i --blocked-origins med adressene slik nettleseren skriver dem, med samme regler som
 * Playwright MCP (et mønster uten skjema blir *://<mønster>/**, der * ikke går over «/»).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-sperrede-"));
process.env.LEIV_HJEM = path.join(rot, ".leiv");

const { sperredeOpprinnelser, lokalAdresse, nettleserOppsettForLeiv, lukkKoblinger } = await import("../src/koblinger/index.ts");

after(async () => {
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

/** Som Playwright MCP 0.0.86 (originOrHostGlob) og Playwright (globToRegexPattern) for mønstrene Leiv bruker. */
function blokkeres(adresse: string, monstre: readonly string[]): boolean {
  const href = new URL(adresse).href;
  return monstre.some((m) => {
    let glob = `*://${m}/**`;
    const medPort = /^(https?:\/\/[^/:]+):\*$/.exec(m);
    if (medPort) glob = `${medPort[1]}:*/**`;
    else {
      try {
        const u = new URL(m);
        if (u.origin !== "null") glob = `${u.origin}/**`;
      } catch {}
    }
    const kilde = glob
      .split(/(\*\*|\*)/)
      .map((d) => (d === "**" ? ".*" : d === "*" ? "[^/]*" : d.replace(/[$^+.*()|\\?{}[\]]/g, "\\$&")))
      .join("");
    return new RegExp(`^${kilde}$`).test(href);
  });
}

const egne = ["192.168.1.2", "fe80::1c2b:3aff:fe4d:5e6f"];
const monstre = sperredeOpprinnelser(egne);

test("alle adresser Leiv regner som denne maskinen, blokkeres, med og uten port", () => {
  const verter = [
    "127.0.0.1",
    "127.0.0.2",
    "127.1.2.3",
    "127.255.255.254",
    "127.1",
    "0x7f.1",
    "2130706433",
    "0.0.0.0",
    "0",
    "localhost",
    "app.localhost",
    "[::1]",
    "[0:0:0:0:0:0:0:1]",
    "[::]",
    "[::ffff:127.0.0.1]",
    "[::ffff:7f00:2]",
    "[::127.0.0.1]",
    "[::ffff:0.0.0.0]",
  ];
  for (const vert of verter) {
    for (const adresse of [`http://${vert}/`, `https://${vert}:8443/sti?x=1`, `http://${vert}:3000/`]) {
      const kanonisk = new URL(adresse).hostname;
      assert.equal(lokalAdresse(kanonisk), "maskinen", `${adresse} (${kanonisk}) er denne maskinen for Leiv`);
      assert.ok(blokkeres(adresse, monstre), `${adresse} (${kanonisk}) blokkeres ikke`);
    }
  }
});

test("adressene maskinen har på nettverkene sine, blokkeres, men ikke naboene", () => {
  for (const adresse of ["http://192.168.1.2/", "http://192.168.1.2:8080/", "http://[fe80::1c2b:3aff:fe4d:5e6f]:9000/"]) {
    assert.ok(blokkeres(adresse, monstre), adresse);
  }
  for (const adresse of ["http://192.168.1.20/", "http://192.168.1.200:80/", "https://lovdata.no/", "https://8.8.8.8/", "http://128.0.0.1/", "https://[2001:db8::1]/", "https://localhost.no/"]) {
    assert.equal(blokkeres(adresse, monstre), false, adresse);
  }
});

test("nettleseren får mønstrene, også maskinens egne adresser", async () => {
  const k = { id: "n", navn: "Nettleser", type: "nettleser" as const, aktiv: true, godkjenning: "endringer" as const, katalogId: "nettleser-egen", nettleser: { modus: "egen-profil", nettleser: "chrome" }, opprettet: "" };
  const args = (await nettleserOppsettForLeiv(k as never, false)).argumenter!;
  const liste = args[args.indexOf("--blocked-origins") + 1]!.split(";");
  for (const m of ["127.*", "0.*", "[::1]", "[::1]:*", "localhost:*"]) assert.ok(liste.includes(m), m);
  for (const a of Object.values(os.networkInterfaces()).flatMap((l) => l ?? [])) {
    const vert = a.family === "IPv6" ? `[${a.address.replace(/%.*$/, "").toLowerCase()}]` : a.address;
    assert.ok(blokkeres(`http://${vert}:1234/`, liste), vert);
  }
});
