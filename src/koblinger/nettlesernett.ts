/** HTTP og HTTPS fra Leivs nettleser. Hver ny forbindelse går til en kontrollert IP-adresse. */
import { randomBytes, randomUUID } from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { domeneErGodkjent } from "./nettleser.js";

const reserverte = new net.BlockList();
for (const [ip, prefiks] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) reserverte.addSubnet(ip, prefiks, "ipv4");
for (const [ip, prefiks] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20],
] as const) reserverte.addSubnet(ip, prefiks, "ipv6");
const globalV6 = new net.BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

function offentlig(ip: string): boolean {
  const familie = net.isIP(ip);
  return familie === 4 ? !reserverte.check(ip, "ipv4")
    : familie === 6 && !ip.includes("%") && globalV6.check(ip, "ipv6") && !reserverte.check(ip, "ipv6");
}

const slaOpp = async (vert: string) => (await dns.lookup(vert, { all: true })).map((a) => a.address);
const nektet = () => new Error("Nettleseren kan bare koble til offentlige nettadresser som er tillatt for oppgaven.");

export async function velgNettleseradresse(vertsnavn: string, domener?: readonly string[], oppslag = slaOpp): Promise<string> {
  const vert = vertsnavn.replace(/^\[(.*)\]$/, "$1").replace(/\.$/, "").toLowerCase();
  const familie = net.isIP(vert);
  if (domener && !domeneErGodkjent(vertsnavn, domener)) throw nektet();
  if (!familie && (!vert.includes(".") || !/^[a-z0-9.-]+$/.test(vert) || /(?:^|\.)(?:localhost|local|internal|lan|home|localdomain)$/.test(vert))) throw nektet();
  const adresser = familie ? [vert] : await oppslag(vert);
  const egne = new net.BlockList();
  for (const nett of Object.values(os.networkInterfaces())) {
    for (const a of nett ?? []) egne.addAddress(a.address.split("%")[0]!, a.family === "IPv6" ? "ipv6" : "ipv4");
  }
  if (!adresser.length || adresser.some((ip) => !offentlig(ip) || egne.check(ip, net.isIPv6(ip) ? "ipv6" : "ipv4"))) throw nektet();
  return adresser[0]!;
}

const hopp = new Set(["connection", "upgrade", "keep-alive", "proxy-connection", "proxy-authorization",
  "proxy-authenticate", "transfer-encoding", "te", "trailer"]);
function videresendteHoder(hoder: http.IncomingHttpHeaders): http.OutgoingHttpHeaders {
  const bareHer = new Set((hoder.connection ?? "").toLowerCase().split(",").map((navn) => navn.trim()));
  return Object.fromEntries(Object.entries(hoder).filter(([navn]) => !hopp.has(navn) && !bareHer.has(navn)));
}

/**
 * Det nettleseren aldri skal hente fra (`--blocked-origins`): denne maskinen, der Leiv selv og andre lokale tjenester
 * kjører. Det er de samme adressene `lokalAdresse` regner som «maskinen»: localhost og *.localhost, hele 127.0.0.0/8 og
 * 0.0.0.0/8, ::1 og ::, og IPv4-adressene for maskinen inne i en IPv6-adresse (::ffff:127.0.0.1 skrives ::ffff:7f00:1).
 * Playwright sammenligner med adressen slik nettleseren skriver den (127.1 og 0x7f.1 blir 127.0.0.1), og en vert uten
 * skjema blir mønsteret *://<vert>/**, der * også dekker porten. I tillegg sperres adressene maskinen har på nettverkene
 * sine (`egneAdresser`). Playwright sier selv at dette ikke er en sikkerhetsgrense, så Leiv avslår også navigering hit i
 * `vurderGodkjenning`, og serveren gir ikke ut nøkkelen sin til sider fra andre nettsteder.
 */
export function sperredeOpprinnelser(egne: readonly string[] = egneAdresser()): string[] {
  // Med og uten port. «127.*» og «0.*» dekker hele nettet (også porten), og en IPv6-adresse står i hakeparenteser.
  const vert = (v: string) => [v, `${v}:*`];
  const faste = [...vert("localhost"), ...vert("*.localhost"), "127.*", "0.*", ...vert("[::1]"), ...vert("[::]"), "[::ffff:7f*", "[::7f*", "[::ffff:0:*"];
  const maskinen = egne.filter((a) => net.isIP(a)).flatMap((a) => vert(a.includes(":") ? `[${a.toLowerCase()}]` : a));
  return [...new Set([...faste, ...maskinen])];
}

/** Adressene denne maskinen har på nettverkene sine (for eksempel 192.168.1.20), uten sone (%en0). */
function egneAdresser(): string[] {
  try {
    return Object.values(os.networkInterfaces())
      .flatMap((l) => l ?? [])
      .map((a) => a.address.replace(/%.*$/, ""));
  } catch {
    return [];
  }
}

/**
 * Flagget Playwright MCP legger til av seg selv: `validateBrowserConfig` i playwright-core 1.66.0-alpha-2026-11-18 (som
 * @playwright/mcp 0.0.86 bruker, se pakker/mcp/npm-las.json) legger det til når ingen annen `--disable-blink-features`
 * er satt. Flagget skjuler for nettstedene at nettleseren styres av et program (`navigator.webdriver`), og Chrome viser
 * en advarsel om det øverst i vinduet. Leiv skal være ærlig mot nettstedene, så Leiv tar det bort med Playwrights eget
 * valg `ignoreDefaultArgs`. Det gjelder bare dette flagget. Sandkassen, profilen og de andre flaggene er som før.
 */
export const SKJULT_STYRING = "--disable-blink-features=AutomationControlled";

export interface Nettlesernett {
  argumenter: string[];
  lukk(): void;
}

export async function startNettlesernett(mappe: string, domener?: readonly string[]): Promise<Nettlesernett> {
  const passord = randomBytes(32).toString("hex");
  const auth = "Basic " + Buffer.from(`leiv:${passord}`).toString("base64");
  const krav = { "Proxy-Authenticate": 'Basic realm="Leiv"' };
  const forbindelser = new Set<net.Socket>();
  const server = http.createServer({ headersTimeout: 10_000, requestTimeout: 60_000 }, async (inn, ut) => {
    try {
      if (inn.headers["proxy-authorization"] !== auth) {
        ut.writeHead(407, krav).end();
        return;
      }
      const url = new URL(inn.url ?? "");
      if (url.protocol !== "http:" || url.username || url.password || url.hash) throw nektet();
      const ip = await velgNettleseradresse(url.hostname, domener);
      if (ut.destroyed) return;
      const videre = http.request({
        agent: false, host: ip, port: url.port || 80, path: url.pathname + url.search, method: inn.method,
        headers: { ...videresendteHoder(inn.headers), host: url.host }, timeout: 30_000,
      }, (svar) => {
        ut.writeHead(svar.statusCode ?? 502, videresendteHoder(svar.headers));
        svar.on("error", () => ut.destroy());
        svar.pipe(ut);
      });
      ut.on("close", () => videre.destroy());
      videre.on("timeout", () => videre.destroy());
      videre.on("error", () => ut.destroy());
      inn.pipe(videre);
    } catch {
      if (!ut.headersSent) ut.writeHead(403);
      ut.end();
    }
  });
  server.on("connection", (klient) => {
    forbindelser.add(klient);
    klient.on("close", () => forbindelser.delete(klient));
    klient.on("error", () => klient.destroy());
  });
  server.on("connect", async (inn, klient, start) => {
    try {
      if (inn.headers["proxy-authorization"] !== auth) {
        klient.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="Leiv"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
        return;
      }
      const mal = inn.url ?? "";
      if (!/^(?:\[[0-9a-f:]+\]|[a-z0-9.-]+):[0-9]{1,5}$/i.test(mal)) throw nektet();
      const url = new URL("https://" + mal);
      const ip = await velgNettleseradresse(url.hostname, domener);
      if (klient.destroyed) return;
      const videre = net.createConnection({ host: ip, port: Number(url.port || 443) });
      videre.setTimeout(30_000, () => videre.destroy());
      videre.on("connect", () => {
        videre.setTimeout(0);
        klient.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (start.length) videre.write(start);
        klient.pipe(videre).pipe(klient);
      });
      klient.on("close", () => videre.destroy());
      videre.on("error", () => klient.destroy());
      videre.on("close", () => klient.destroy());
    } catch {
      klient.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    }
  });
  server.maxConnections = 192;
  fs.mkdirSync(mappe, { recursive: true, mode: 0o700 });
  await new Promise<void>((ok, feil) => {
    server.once("error", feil);
    server.listen(0, "127.0.0.1", () => { server.off("error", feil); ok(); });
  });
  server.unref();
  const { port } = server.address() as net.AddressInfo;
  const proxy = { server: `http://127.0.0.1:${port}`, username: "leiv", password: passord, bypass: "<-loopback>" };
  const config = path.join(mappe, `nettlesernett-${randomUUID()}.json`);
  try {
    fs.writeFileSync(config, JSON.stringify({ browser: { launchOptions: {
      // En ny HTTPS-vert trenger egen tunnel, også når flere verter deler sertifikat og IP.
      proxy, args: ["--disable-http2", "--disable-quic", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
      ignoreDefaultArgs: [SKJULT_STYRING],
    }, contextOptions: { proxy, serviceWorkers: "block" } } }), { flag: "wx", mode: 0o600 });
  } catch (feil) {
    server.close();
    throw feil;
  }
  return {
    // Oppstartsvalgene hører til nettleserøkten. Mellomtjeneren sjekker maskinens nåværende adresser ved hver forbindelse.
    argumenter: ["--config", config, "--blocked-origins", sperredeOpprinnelser().join(";")],
    lukk() {
      server.close();
      for (const klient of forbindelser) klient.destroy();
      fs.rmSync(config, { force: true });
    },
  };
}
