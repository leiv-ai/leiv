/**
 * «Hent nettsider» får bare hente fra nettsteder Leiv har vurdert. Serveren startes med --allowed-hosts: de godkjente
 * nettstedene i koblingen og nettstedene i adressen kallet gjelder. Serveren sjekker hvert ledd i en videresending mot
 * listen, så en side kan ikke sende hentingen videre til et nettsted Leiv ikke har vurdert. Claude Code og Codex bruker
 * koblingen gjennom Leivs egen MCP-server, der Leiv lager listen for hvert kall.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-hent-verter-"));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const logg = path.join(rot, "argv.log");
const bin = path.join(rot, "bin");
fs.mkdirSync(bin);
const FALSK = path.resolve(import.meta.dirname, "fikstur", "falsk-mcp-server.mjs");
const verktoy = JSON.stringify([{ name: "fetch", inputSchema: { type: "object", properties: { url: { type: "string" } } }, annotations: { readOnlyHint: true, openWorldHint: true } }]);
// En falsk «uv» som skriver argumentene sine (ett per linje, så en tom linje), og så starter en liten MCP-server.
fs.writeFileSync(
  path.join(bin, "uv"),
  `#!/bin/sh\nfor a in "$@"; do echo "$a" >> '${logg}'; done\necho >> '${logg}'\nFALSK_MCP_VERKTOY='${verktoy}' exec '${process.execPath}' '${FALSK}'\n`,
  { mode: 0o755 },
);
process.env.PATH = `${bin}${path.delimiter}${process.env.PATH ?? ""}`;

const { opprettKobling, slettKobling, kjoreoppsett, eksterneMcp, koblingsverktoy, utforKoblingsverktoy, lukkKoblinger, viaLeivsMcp } = await import(
  "../src/koblinger/index.ts"
);

after(async () => {
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

const verterEtter = (args: string[] | undefined) => {
  const i = (args ?? []).indexOf("--allowed-hosts");
  assert.ok(i >= 0, `mangler --allowed-hosts: ${(args ?? []).join(" ")}`);
  return args!.slice(i + 1);
};

test("serveren får bare de godkjente nettstedene, med underdomener", () => {
  const k = opprettKobling({ katalogId: "hent-nettsider", verdier: { godkjenteDomener: "lovdata.no, www.regjeringen.no" } });
  try {
    assert.deepEqual(verterEtter(kjoreoppsett(k)?.argumenter).sort(), ["*.lovdata.no", "*.regjeringen.no", "lovdata.no", "regjeringen.no"]);
  } finally {
    void slettKobling(k.id);
  }
});

test("uten godkjente nettsteder er listen aldri tom (en tom liste ville tillatt alt)", () => {
  const k = opprettKobling({ katalogId: "hent-nettsider", verdier: {} });
  try {
    assert.deepEqual(verterEtter(kjoreoppsett(k)?.argumenter), ["invalid"]);
    // Adressen kallet gjelder, kommer med. Adresser på denne maskinen og i det lokale nettverket gjør ikke det.
    const verter = verterEtter(kjoreoppsett(k, ["https://www.nrk.no/nyheter", "http://127.0.0.2/", "http://[::1]:8080/"])?.argumenter);
    assert.deepEqual(verter.sort(), ["*.nrk.no", "nrk.no", "www.nrk.no"]);
  } finally {
    void slettKobling(k.id);
  }
});

test("Claude Code og Codex bruker koblingen gjennom Leivs egen MCP-server", async () => {
  const k = opprettKobling({ katalogId: "hent-nettsider", verdier: { godkjenteDomener: "lovdata.no" } });
  try {
    assert.equal(viaLeivsMcp(k), true);
    for (const leverandor of ["claude-code", "codex"] as const) {
      const r = await eksterneMcp({ leverandor, tilgang: "spor-forst", avslatteVerktoy: [], ventMs: 30_000 });
      assert.equal(r.servere[k.id], undefined, leverandor);
      assert.equal(r.codexKonfig.some((l) => l.startsWith(`mcp_servers.${k.id}.`)), false, leverandor);
      assert.ok(r.koblinger.some((x) => x.id === k.id), leverandor);
    }
  } finally {
    await slettKobling(k.id);
  }
});

test(
  "hvert kall får en egen liste med nettstedet i adressen og de godkjente",
  { skip: process.platform === "win32" ? "skallskript som falsk uv virker ikke på Windows" : false },
  async () => {
    const k = opprettKobling({ katalogId: "hent-nettsider", verdier: { godkjenteDomener: "lovdata.no" } });
    try {
      const v = (await koblingsverktoy({ planlagt: false, avslatteVerktoy: [] })).find((x) => x.koblingId === k.id && x.originaltNavn === "fetch");
      assert.ok(v, "fant verktøyet");
      const r = await utforKoblingsverktoy(v, { url: "https://www.nrk.no/side" }, { planlagt: false, signal: new AbortController().signal, arbeidsmappe: rot });
      assert.equal(r.feil, undefined, r.innhold);
      const kall = fs.readFileSync(logg, "utf8").trim().split("\n\n").map((b) => b.split("\n"));
      const siste = kall.at(-1)!;
      assert.deepEqual(verterEtter(siste).sort(), ["*.lovdata.no", "*.nrk.no", "lovdata.no", "nrk.no", "www.nrk.no"]);
    } finally {
      await slettKobling(k.id);
    }
  },
);
