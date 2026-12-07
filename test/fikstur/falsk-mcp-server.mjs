/**
 * En liten MCP-server over stdio til testene av koblinger. Verktøyene leses fra miljøvariabelen FALSK_MCP_VERKTOY
 * (JSON: [{ name, description?, inputSchema?, annotations? }]). Et kall svarer «kalt <navn> <argumenter som JSON>».
 * Med FALSK_MCP_LOGG skrives miljøvariabelen npm_config_before og UV_EXCLUDE_NEWER til den filen ved oppstart.
 * Med FALSK_MCP_LES=1 svarer et kall med `path` med innholdet i filen, slik «Filsystem»-koblingen gjør.
 */
import fs from "node:fs";

const verktoy = JSON.parse(process.env.FALSK_MCP_VERKTOY ?? "[]");
if (process.env.FALSK_MCP_LOGG) {
  fs.appendFileSync(
    process.env.FALSK_MCP_LOGG,
    `${JSON.stringify({ npm_config_before: process.env.npm_config_before ?? null, UV_EXCLUDE_NEWER: process.env.UV_EXCLUDE_NEWER ?? null, npm_config_ignore_scripts: process.env.npm_config_ignore_scripts ?? null, UV_NO_BUILD: process.env.UV_NO_BUILD ?? null })}\n`,
  );
}

const send = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (bit) => {
  buffer += bit;
  let i;
  while ((i = buffer.indexOf("\n")) >= 0) {
    const linje = buffer.slice(0, i).trim();
    buffer = buffer.slice(i + 1);
    if (linje) behandle(JSON.parse(linje));
  }
});
process.stdin.on("end", () => process.exit(0));

function behandle(m) {
  if (m.id === undefined) return;
  const svar = (result) => send({ jsonrpc: "2.0", id: m.id, result });
  switch (m.method) {
    case "initialize":
      return svar({ protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "falsk", version: "1.0.0" } });
    case "ping":
      return svar({});
    case "tools/list":
      return svar({
        tools: verktoy.map((v) => ({ inputSchema: { type: "object", properties: {} }, description: v.name, ...v })),
      });
    case "tools/call":
      if (process.env.FALSK_MCP_LES === "1" && typeof m.params?.arguments?.path === "string") {
        return svar({ content: [{ type: "text", text: fs.readFileSync(m.params.arguments.path, "utf8") }] });
      }
      return svar({ content: [{ type: "text", text: `kalt ${m.params?.name} ${JSON.stringify(m.params?.arguments ?? {})}` }] });
    default:
      return send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `Ukjent metode: ${m.method}` } });
  }
}
