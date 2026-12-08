/**
 * Felles for testene av «Om meg» og minnet: en egen datamappe og en falsk OpenAI-modell på maskinen som følger et manus og
 * logger alt Leiv sender. Ingen nettverk. `lagMiljo` må kalles før noe fra src/ importeres (stier.ts leser LEIV_HJEM).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type net from "node:net";

export function lagMiljo(navn: string): { rot: string; hjem: string; arbeid: string } {
  const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `leiv-${navn}-`)));
  const hjem = path.join(rot, ".leiv");
  fs.mkdirSync(hjem, { mode: 0o700 });
  const arbeid = path.join(rot, "arbeid");
  fs.mkdirSync(arbeid);
  process.env.LEIV_HJEM = hjem;
  process.env.OLLAMA_HOST = "127.0.0.1:9";
  process.env.LEIV_INGEN_SKALLMILJO = "1";
  process.env.LEIVTEST_API_KEY = "sk-test";
  return { rot, hjem, arbeid };
}

export type Kall = { navn: string; input: Record<string, unknown> };

/** Én forespørsel til modellen: instruksen, meldingene og verktøynavnene. */
export interface Foresporsel {
  system: string;
  meldinger: { role: string; content: unknown; tool_calls?: unknown }[];
  verktoy: string[];
  raa: string;
}

/**
 * Den falske modellen. `manus` gir kallene for et oppdrag (nøkkelordet i siste brukermelding), ett per runde. Uten flere
 * kall svarer den «Ferdig.».
 */
export async function falskModell(manus: Record<string, Kall[]>): Promise<{ port: number; mottatt: Foresporsel[]; lukk: () => void }> {
  const mottatt: Foresporsel[] = [];
  const tjener = http.createServer(async (req, res) => {
    let kropp = "";
    for await (const d of req) kropp += d;
    if (req.url?.endsWith("/models")) return res.end(JSON.stringify({ data: [{ id: "testmodell" }] }));
    const b = JSON.parse(kropp) as { messages: Foresporsel["meldinger"]; tools?: { function: { name: string } }[] };
    const system = b.messages.filter((m) => m.role === "system").map((m) => String(m.content)).join("\n");
    mottatt.push({ system, meldinger: b.messages, verktoy: (b.tools ?? []).map((t) => t.function.name), raa: kropp });
    let i = b.messages.length - 1;
    let resultater = 0;
    for (; i >= 0 && b.messages[i]!.role !== "user"; i--) if (b.messages[i]!.role === "tool") resultater++;
    const sist = JSON.stringify(b.messages[i]?.content ?? "");
    const oppdrag = Object.keys(manus).find((n) => sist.includes(n)) ?? "";
    const neste = manus[oppdrag]?.[resultater];
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    if (neste) {
      send({ choices: [{ delta: { tool_calls: [{ index: 0, id: `k${resultater}`, function: { name: neste.navn, arguments: JSON.stringify(neste.input) } }] }, finish_reason: "tool_calls" }] });
    } else {
      send({ choices: [{ delta: { content: "Ferdig." } }] });
      send({ choices: [{ delta: {}, finish_reason: "stop" }] });
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((r) => tjener.listen(0, "127.0.0.1", () => r()));
  const port = (tjener.address() as net.AddressInfo).port;
  return {
    port,
    mottatt,
    lukk: () => {
      tjener.closeAllConnections();
      tjener.close();
    },
  };
}

/** Modellene i testene: en skymodell og en lokal modell mot den falske tjeneren. */
export function testmodeller(port: number) {
  return [
    { id: "sky", navn: "Sky", type: "openai" as const, modell: "testmodell", baseUrl: `http://127.0.0.1:${port}/v1`, apiNokkelEnv: "LEIVTEST_API_KEY" },
    { id: "lokal", navn: "Lokal", type: "openai-kompatibel" as const, modell: "testmodell", baseUrl: `http://127.0.0.1:${port}/v1`, bekreftetLokal: true },
  ];
}

/** Et oppdiktet fødselsnummer som består kontrollsifrene (laget mens testen kjører). */
export function lagFodselsnummer(dato = "150387", fra = 100): string {
  for (let i = fra; i < 1000; i++) {
    const d = [...`${dato}${i}`].map(Number);
    const k = (v: number[]) => {
      const r = 11 - (v.reduce((s, x, j) => s + x * d[j]!, 0) % 11);
      return r === 11 ? 0 : r;
    };
    const k1 = k([3, 7, 6, 1, 8, 9, 4, 5, 2]);
    if (k1 === 10) continue;
    d.push(k1);
    const k2 = k([5, 4, 3, 2, 7, 6, 5, 4, 3, 2]);
    if (k2 === 10) continue;
    return `${dato}${i}${k1}${k2}`;
  }
  throw new Error("fant ikke");
}
