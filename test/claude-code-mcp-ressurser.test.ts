/**
 * Claude Codes innebygde verktøy for MCP-ressurser (ListMcpResourcesTool, ReadMcpResourceTool og ReadMcpResourceDirTool)
 * går ikke via Leivs godkjenning. De er sperret med --disallowedTools i alle moduser, så en kobling bare gir innhold
 * gjennom verktøy Leiv vurderer. I en planlagt oppgave får Claude Code heller ikke koblinger Leiv ikke har gått gjennom.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-mcp-ressurser-"));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const FALSK = path.resolve(import.meta.dirname, "fikstur", "falsk-mcp-server.mjs");

const { claudeArgumenter, CLAUDE_MCP_RESSURSVERKTOY } = await import("../src/leverandorer/ekstern.ts");
const { eksterneMcp, opprettKobling, slettKobling, lukkKoblinger } = await import("../src/koblinger/index.ts");

after(async () => {
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

const tom = { servere: {}, tillatt: [], nektet: [], ekstraArgumenter: [], codexKonfig: [], codexMiljo: {}, trengerGodkjenning: true, koblinger: [], meldinger: [] };
const verdi = (a: string[], flagg: string) => (a.includes(flagg) ? (a[a.indexOf(flagg) + 1] ?? "") : "");

test("claudeArgumenter sperrer Claude Codes verktøy for MCP-ressurser i alle moduser", () => {
  assert.deepEqual([...CLAUDE_MCP_RESSURSVERKTOY].sort(), ["ListMcpResourcesTool", "ReadMcpResourceDirTool", "ReadMcpResourceTool"]);
  const brukeroppsett = { ekstraMapper: false, sandkasse: false };
  const varianter: Partial<Parameters<typeof claudeArgumenter>[0]>[] = [
    { tilgang: "spor-forst" },
    { tilgang: "full" },
    { tilgang: "full", koblinger: { ...tom, trengerGodkjenning: false } },
    { tilgang: "spor-forst", planlagt: true, tillatelser: "les" },
    { tilgang: "spor-forst", planlagt: true, tillatelser: "skriv" },
    { tilgang: "full", planlagt: true, tillatelser: "full" },
  ];
  for (const v of varianter) {
    const a = claudeArgumenter({ systemFil: "/tmp/s.md", mcpFil: "/tmp/m.json", tilgang: "spor-forst", avslatteGrupper: [], koblinger: tom, planlagt: false, brukeroppsett, ...v });
    const nektet = verdi(a, "--disallowedTools").split(" ");
    const tillatt = verdi(a, "--allowedTools").split(" ");
    for (const navn of CLAUDE_MCP_RESSURSVERKTOY) {
      assert.ok(nektet.includes(navn), `${navn} er sperret (${JSON.stringify(v)})`);
      assert.ok(!tillatt.includes(navn), `${navn} er ikke tillatt (${JSON.stringify(v)})`);
    }
  }
});

test("en planlagt oppgave med Claude Code får ikke en MCP-kobling Leiv ikke har gått gjennom, en samtale får den", async () => {
  const verktoyliste = JSON.stringify([{ name: "get_file", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: {} } }]);
  const k = opprettKobling({
    katalogId: "egen-mcp",
    navn: "Repoer",
    verdier: { transport: "stdio", kommando: process.execPath, argumenter: `"${FALSK}"`, miljovariabler: `FALSK_MCP_VERKTOY=${verktoyliste}` },
    godkjenning: "aldri",
  });
  try {
    for (const tillatelser of ["les", "skriv", "full"] as const) {
      const plan = await eksterneMcp({ leverandor: "claude-code", tilgang: "spor-forst", planlagt: { tillatelser }, avslatteVerktoy: [], ventMs: 30_000 });
      assert.equal(plan.servere[k.id], undefined, tillatelser);
      assert.ok(!plan.koblinger.some((x) => x.id === k.id), tillatelser);
      assert.ok(plan.meldinger.some((m) => m.includes("er ikke med i den planlagte oppgaven")), plan.meldinger.join("\n"));
    }
    // I en samtale er koblingen med, og hvert kall går via Leivs godkjenning.
    const samtale = await eksterneMcp({ leverandor: "claude-code", tilgang: "full", avslatteVerktoy: [], ventMs: 30_000 });
    assert.ok(samtale.servere[k.id], JSON.stringify(Object.keys(samtale.servere)));
    assert.equal(samtale.trengerGodkjenning, true);
  } finally {
    await slettKobling(k.id);
  }
});
