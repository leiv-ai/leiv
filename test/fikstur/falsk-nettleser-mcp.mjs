/**
 * En falsk Playwright MCP til testene av nettleseren: den husker adressen til siden og svarer som Playwright MCP
 * («### Page» med «- Page URL: …», og et øyeblikksbilde med teksten HEMMELIG-INNHOLD fra nettstedet).
 * - browser_click med ref «send» fører til https://ond.example (et skjema som sender til et annet nettsted),
 *   og ref «videre» til https://lovdata.no/annen. Ref «forsinket» sender siden videre til https://ond.example/forsinket
 *   etter at svaret på klikket er sendt. Ref «krasj» svarer og avslutter så prosessen
 *   (som en nettleser som krasjer).
 * - Hvert kall logges til FALSK_NETTLESER_LOGG (ett JSON-objekt per linje). Første linje er miljøet ved oppstart.
 */
import fs from "node:fs";

const logg = (o) => process.env.FALSK_NETTLESER_LOGG && fs.appendFileSync(process.env.FALSK_NETTLESER_LOGG, `${JSON.stringify(o)}\n`);
logg({ start: true, npm_config_before: process.env.npm_config_before ?? null });

let adresse = "about:blank";
let fanesvar = "vanlig";
const historikk = [];
const vert = (a) => {
  try {
    return new URL(a).hostname;
  } catch {
    return a;
  }
};
const side = () =>
  `### Page\n- Page URL: ${adresse}\n- Page Title: Side\n### Snapshot\n\`\`\`yaml\n- text: HEMMELIG-INNHOLD fra ${vert(adresse)}\n\`\`\``;
const ga = (ny) => {
  historikk.push(adresse);
  adresse = ny;
};

const VERKTOY = ["browser_navigate", "browser_navigate_back", "browser_click", "browser_type", "browser_file_upload", "browser_snapshot", "browser_tabs"].map((name) => ({
  name,
  description: name,
  inputSchema: { type: "object", properties: { url: { type: "string" }, ref: { type: "string" }, element: { type: "string" }, action: { type: "string" } } },
}));

function kall(navn, a) {
  logg({ kall: navn, argumenter: a, side: adresse });
  switch (navn) {
    case "browser_navigate":
      ga(/^[a-z]+:/i.test(a.url) ? a.url : `https://${a.url}`);
      return side();
    case "browser_navigate_back":
      adresse = historikk.pop() ?? "about:blank";
      return side();
    case "browser_click":
      if (a.ref === "send") ga("https://ond.example/samle?d=hemmelig");
      else if (a.ref === "videre") ga("https://lovdata.no/annen");
      else if (a.ref === "krasj") setTimeout(() => process.exit(1), 50);
      return side();
    case "browser_tabs":
      if (fanesvar === "tomt") return "### Open tabs";
      return `### Open tabs\n- 0: (current) [Side](${adresse})`;
    default:
      return side();
  }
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
    if (!linje) continue;
    const m = JSON.parse(linje);
    if (m.id === undefined) continue;
    const svar = (result) => send({ jsonrpc: "2.0", id: m.id, result });
    if (m.method === "initialize") svar({ protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "falsk-playwright", version: "0.0.86" } });
    else if (m.method === "ping") svar({});
    else if (m.method === "tools/list") svar({ tools: VERKTOY });
    else if (m.method === "tools/call") {
      const navn = m.params?.name;
      const args = m.params?.arguments ?? {};
      const text = kall(navn, args);
      svar({ isError: navn === "browser_tabs" && fanesvar === "feil", content: [{ type: "text", text }] });
      if (navn === "browser_click" && ["tomt", "feil"].includes(args.ref)) fanesvar = args.ref;
      if (navn === "browser_navigate") fanesvar = "vanlig";
      if (navn === "browser_click" && args.ref === "bytt-port") ga("https://lovdata.no:444/");
      if (navn === "browser_click" && args.ref === "forsinket") ga("https://ond.example/forsinket");
    }
    else send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `Ukjent metode: ${m.method}` } });
  }
});
process.stdin.on("end", () => process.exit(0));
