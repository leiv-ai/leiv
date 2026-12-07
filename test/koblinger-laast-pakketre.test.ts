/** Katalogens kjøreoppsett og innlogging bruker pakkelåsene som følger med Leiv. */
import { nodeArgumenter } from "../kjoretid/node.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { installerTestpakke, pakkerot } from "./fikstur/katalogpakke.ts";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-pakketre-"));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const logg = path.join(rot, "miljo.log");
const bin = path.join(rot, "bin");
fs.mkdirSync(bin);
const FALSK = path.resolve(import.meta.dirname, "fikstur", "falsk-mcp-server.mjs");
const verktoy = JSON.stringify([{ name: "oppslag", annotations: { readOnlyHint: true } }]).replace(/'/g, "");
const testserver = `
process.env.FALSK_MCP_LOGG = ${JSON.stringify(logg)};
process.env.FALSK_MCP_VERKTOY = ${JSON.stringify(verktoy)};
import(${JSON.stringify(pathToFileURL(FALSK).href)});
`;
const brregLas = installerTestpakke(process.env.LEIV_HJEM, "brreg-mcp", testserver);
const nettleserLas = installerTestpakke(process.env.LEIV_HJEM, "@playwright/mcp", testserver);
for (const navn of ["npx", "uv"]) {
  fs.writeFileSync(path.join(bin, navn), `#!/bin/sh\nFALSK_MCP_LOGG='${logg}' FALSK_MCP_VERKTOY='${verktoy}' exec '${process.execPath}' '${FALSK}'\n`, { mode: 0o755 });
}
process.env.PATH = `${bin}${path.delimiter}${process.env.PATH ?? ""}`;

const { opprettKobling, slettKobling, testKobling, eksterneMcp, innloggingFor, kjoreoppsett, lukkKoblinger } = await import("../src/koblinger/index.ts");
const { KONTROLLERT_FOR, finnKatalog } = await import("../src/koblinger/katalog.ts");

after(async () => {
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

const sisteLogg = () => JSON.parse(fs.readFileSync(logg, "utf8").trim().split("\n").pop()!) as { npm_config_before: string | null; UV_EXCLUDE_NEWER: string | null; npm_config_ignore_scripts: string | null; UV_NO_BUILD: string | null };

test("datoen er etter at alle de låste pakkene ble gitt ut", () => {
  assert.equal(KONTROLLERT_FOR, "2026-11-28T00:00:00Z");
  // Den nyeste låste pakken (ms-365-mcp-server 0.193.0) kom 27. november 2026.
  assert.match(finnKatalog("microsoft-365")!.pakke!, /@0\.193\.0$/);
});

test(
  "koblinger fra katalogen bruker sine medfølgende pakkelåser gjennom Leiv og eksterne agenter",
  { skip: process.platform === "win32" ? "skallskript som falske npx og uv virker ikke på Windows" : false },
  async () => {
    const brreg = opprettKobling({ katalogId: "brreg", verdier: {} });
    const nettsider = opprettKobling({ katalogId: "hent-nettsider", verdier: {} });
    const egen = opprettKobling({ katalogId: "egen-mcp", verdier: { transport: "stdio", kommando: "npx", argumenter: "-y @eksempel/server@9.9.9" } });
    const nettleser = opprettKobling({ katalogId: "nettleser-egen", verdier: { nettleser: "chrome" } });
    try {
      // Leivs egne tilkoblinger (Test i Koblinger og verktøyene i samtalen).
      assert.equal((await testKobling(brreg.id)).ok, true);
      assert.equal(sisteLogg().npm_config_before, KONTROLLERT_FOR);
      assert.equal(sisteLogg().npm_config_ignore_scripts, "true");
      assert.equal((await testKobling(nettsider.id)).ok, true);
      assert.equal(sisteLogg().UV_EXCLUDE_NEWER, KONTROLLERT_FOR);
      assert.equal(sisteLogg().UV_NO_BUILD, "1");
      const start = kjoreoppsett(nettsider)!;
      const prosjekt = path.join(pakkerot, "mcp-server-fetch");
      assert.equal(start.kommando, process.execPath);
      const pos = start.argumenter!.indexOf("run");
      assert.ok(pos > 0);
      assert.deepEqual(start.argumenter!.slice(pos, pos + 8), ["run", "--no-config", "--no-build", "--frozen", "--no-dev", "--project", prosjekt, "--"]);
      assert.equal(path.basename(start.argumenter![pos + 8]!), "mcp-server-fetch");
      assert.equal((await testKobling(egen.id)).ok, true);
      assert.equal(sisteLogg().npm_config_before, null, "en egen MCP-server kan bruke nyere versjoner");
      // Det som er lagret i konfig.json, er uendret: låsen legges på når serveren startes.
      assert.equal(brreg.mcp?.miljo, undefined);
      assert.deepEqual(kjoreoppsett(brreg)?.miljo, { npm_config_before: KONTROLLERT_FOR, npm_config_ignore_scripts: "true" });

      // Claude Code og Codex får samme miljø.
      const claude = await eksterneMcp({ leverandor: "claude-code", tilgang: "spor-forst", avslatteVerktoy: [], ventMs: 30_000 });
      const nodeStart = (id: string) => claude.servere[id] as { args: string[]; env: Record<string, string> };
      assert.ok(nodeStart(brreg.id).args.includes(brregLas));
      // «Hent nettsider» bruker Claude Code gjennom Leivs egen MCP-server, som bruker samme låsefil.
      assert.equal(claude.servere[nettsider.id], undefined);
      assert.equal(kjoreoppsett(nettsider)?.miljo?.UV_EXCLUDE_NEWER, KONTROLLERT_FOR);
      assert.ok(nodeStart(nettleser.id).args.includes(nettleserLas));
      assert.equal((claude.servere[egen.id] as { env: Record<string, string> }).env.npm_config_before, undefined);
      const codex = await eksterneMcp({ leverandor: "codex", tilgang: "spor-forst", avslatteVerktoy: [], ventMs: 30_000 });
      assert.ok(codex.codexKonfig.some((linje) => linje.startsWith(`mcp_servers.${brreg.id}.args=`) && linje.includes(JSON.stringify(brregLas))));
      // LEIV_MCP_EGNE_MILJO sier hvilke variabler startprogrammet gir videre til serveren (se mcp-start.ts).
      assert.ok(
        codex.codexKonfig.includes(`mcp_servers.${brreg.id}.env={"LEIV_MCP_EGNE_MILJO"="npm_config_before,npm_config_ignore_scripts","npm_config_before"="${KONTROLLERT_FOR}","npm_config_ignore_scripts"="true"}`),
        codex.codexKonfig.join("\n"),
      );
    } finally {
      for (const k of [brreg, nettsider, egen, nettleser]) await slettKobling(k.id);
    }
  },
);

test("innloggingen bruker samme låste pakketre", async () => {
  const ms = opprettKobling({ katalogId: "microsoft-365", verdier: { kontotype: "jobb", tilgang: "les" } });
  try {
    const inn = innloggingFor(ms.id)!;
    assert.equal(inn.kommando, process.execPath);
    assert.deepEqual(inn.argumenter, [...kjoreoppsett(ms)!.argumenter!, "--login"]);
    assert.equal(inn.argumenter[nodeArgumenter([]).length + 1], path.join(pakkerot, "ms-365-mcp-server", "npm-las.json"));
    assert.equal(inn.miljo.npm_config_before, "2026-11-28T00:00:00Z");
    assert.equal(inn.miljo.npm_config_ignore_scripts, "true");
    assert.ok(inn.argumenter.includes("--login"));
  } finally {
    await slettKobling(ms.id);
  }
});

test("alle katalogpakker har eksakte versjoner i låsefiler med kontrollsummer", async () => {
  const { KATALOG } = await import("../src/koblinger/katalog.ts");
  const { PLAYWRIGHT_MCP_PAKKE } = await import("../src/koblinger/nettleser.ts");
  for (const pakke of new Set([...KATALOG.map((o) => o.pakke), PLAYWRIGHT_MCP_PAKKE])) {
    if (!pakke) continue;
    if (pakke.includes("==")) {
      const [navn, versjon] = pakke.split("==") as [string, string];
      const mappe = path.join(pakkerot, navn);
      assert.ok(fs.readFileSync(path.join(mappe, "pyproject.toml"), "utf8").includes(JSON.stringify(pakke)), pakke);
      const las = fs.readFileSync(path.join(mappe, "uv.lock"), "utf8");
      assert.ok(las.includes(`name = "${navn}"\nversion = "${versjon}"`), pakke);
      for (const blokk of las.split("[[package]]").slice(1)) {
        if (blokk.includes("source = { registry")) assert.match(blokk, /hash = "sha256:[a-f0-9]{64}"/, pakke);
      }
      continue;
    }
    const del = pakke.lastIndexOf("@");
    const navn = pakke.slice(0, del);
    const las = JSON.parse(fs.readFileSync(path.join(pakkerot, path.basename(navn), "npm-las.json"), "utf8"));
    assert.equal(las.lockfileVersion, 3);
    assert.deepEqual(las.packages[""].dependencies, { [navn]: pakke.slice(del + 1) });
    for (const [sti, avhengighet] of Object.entries<{ integrity: string; resolved: string }>(las.packages)) {
      if (!sti) continue;
      assert.match(avhengighet.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/, sti);
      assert.equal(new URL(avhengighet.resolved).origin, "https://registry.npmjs.org", sti);
    }
  }
});
