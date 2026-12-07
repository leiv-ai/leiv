/**
 * Visningstjeneren: en egen HTTP-tjener for figurer og agentens HTML.
 *
 * Den har ikke API-et, grensesnittet, nøkkelen eller informasjonskapsler, og ingen CORS-hoder utenom /vis/bib/. Den lytter
 * på en tilfeldig port på 127.0.0.1 og den samme porten på ::1, og svarer bare på vertsnavnene vis.localhost, localhost,
 * 127.0.0.1 og [::1] med den porten. Alt som tegnes eller kjøres, står i `<iframe sandbox="allow-scripts">` i Leiv.
 *
 * | Rute                                    | Svar                                                              |
 * |-----------------------------------------|-------------------------------------------------------------------|
 * | GET\|HEAD /vis/figur/<signatur>/<navn>   | Figurdokumentet, CSP for figurer                                  |
 * | GET\|HEAD /vis/html/<signatur>/<navn>    | Agentens HTML med kjøretiden først, CSP for HTML. Bare i appen     |
 * | GET\|HEAD /vis/bib/<fil>                 | Tegneren, Chart.js, D3 og Inter                                   |
 * | Alt annet                               | 404                                                               |
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { holdIpv6 } from "../lokal-lytting.js";
import { buffermappe } from "../filvisning/konvertering.js";
import { finnRot } from "../filvisning/oppslag.js";
import { Filtilgangsfeil, UTVIKLINGSNOKKEL, apneTrygt, erBufferkrav, type Signer } from "../filvisning/tilgang.js";
import type { Okt } from "../okter.js";
import { Figurfeil, vaskSpes } from "../figur/spes.js";
import { lastBibliotek } from "./bunter.js";
import { DOKUMENTHODER, MAKS_FIGUR, MAKS_HTML, cspFigur, cspHtml, figurdokument, htmldokument, leivsOpprinnelser } from "./dokument.js";

export const VISNINGSVERTER = ["vis.localhost", "localhost", "127.0.0.1"] as const;

export const VISTEKST = {
  ugyldigVert: "Ugyldig vert.",
  metode: "Metoden støttes ikke.",
  finnesIkke: "Finnes ikke.",
  bareIRamme: "Kan bare vises i Leiv.",
  bareIAppen: "HTML-sider vises bare i skrivebordsappen.",
  lenkeUtlopt: "Lenken er utløpt.",
  forStor: "Filen er for stor.",
} as const;

export interface Visningskontekst {
  signer: Signer;
  hentOkt(id: string): Pick<Okt, "arbeidsmappe" | "tidligereMapper"> | undefined;
  gyldigeNokkelhasher(): Set<string>;
  utvikling: boolean;
  /** Leivs port (frame-ancestors). */
  leivport: number;
}

export interface Visningstjener {
  port: number;
  stopp(): Promise<void>;
}

/** Hodene på et dokument eller feilsvar. */
function hoder(csp: string, type: string): Record<string, string> {
  return { "content-type": type, "content-security-policy": csp, ...DOKUMENTHODER };
}

/**
 * Starter visningstjeneren. Gir null når den ikke kan lytte (Leiv kjører da uten visningstjeneren). `hold` er `holdIpv6` (testene
 * gir en som later som ::1-porten er opptatt).
 */
export async function startVisningstjener(ctx: Visningskontekst, hold: typeof holdIpv6 = holdIpv6): Promise<Visningstjener | null> {
  const l = leivsOpprinnelser(ctx.leivport, ctx.utvikling);
  // Figurdokumenter og HTML-dokumenter bufres per sti og versjon (høyst 10 av hver).
  const figurbuffer = new Map<string, string>();
  const htmlbuffer = new Map<string, string>();
  let port = 0;

  const tillatteVerter = () => new Set([`vis.localhost:${port}`, `localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]);

  const svar = (req: http.IncomingMessage, res: http.ServerResponse, status: number, h: Record<string, string>, kropp: string | Buffer) => {
    const data = typeof kropp === "string" ? Buffer.from(kropp, "utf8") : kropp;
    res.writeHead(status, { ...h, "content-length": String(data.length) });
    res.end(req.method === "HEAD" ? undefined : data);
  };

  const behandle = async (req: http.IncomingMessage, res: http.ServerResponse) => {
    const host = (req.headers.host ?? "").toLowerCase();
    const v = `http://${host}`;
    const feilhoder = (status: number, tekst: string, vert = v) => svar(req, res, status, hoder(cspFigur(vert, l), "text/plain; charset=utf-8"), tekst);
    if (!tillatteVerter().has(host)) return feilhoder(403, VISTEKST.ugyldigVert, "http://vis.localhost");
    if (req.method !== "GET" && req.method !== "HEAD") return feilhoder(405, VISTEKST.metode);
    let sti: string;
    try {
      sti = new URL(req.url ?? "/", `http://${host}`).pathname;
    } catch {
      return feilhoder(404, VISTEKST.finnesIkke);
    }
    const del = sti.split("/").filter(Boolean);
    if (del[0] !== "vis") return feilhoder(404, VISTEKST.finnesIkke);

    if (del[1] === "bib" && del.length === 3) {
      const bib = await lastBibliotek();
      const fil = bib.filer.get(del[2]!);
      if (!fil) return feilhoder(404, VISTEKST.finnesIkke);
      return svar(req, res, 200, {
        "content-type": fil.type,
        "cache-control": fil.fast ? "public, max-age=31536000, immutable" : "no-cache",
        "cross-origin-resource-policy": "cross-origin",
        // Rammen har opprinnelsen null (sandkassen), og skrifter hentes alltid med CORS. Skriptene lastes uten CORS og
        // får ikke hodet, så en nettside ikke kan lese dem og se at Leiv kjører.
        ...(fil.type.startsWith("font/") ? { "access-control-allow-origin": "null" } : {}),
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
      }, fil.data);
    }

    const art = del[1];
    if ((art !== "figur" && art !== "html") || del.length !== 4) return feilhoder(404, VISTEKST.finnesIkke);
    const csp = art === "figur" ? cspFigur(v, l) : cspHtml(v, l);
    const nekt = (status: number, tekst: string) => svar(req, res, status, hoder(csp, "text/plain; charset=utf-8"), tekst);
    // Bare som ramme i Leiv: nettleseren sier at dokumentet hentes til en iframe fra et annet nettsted.
    const dest = req.headers["sec-fetch-dest"];
    const nettsted = req.headers["sec-fetch-site"];
    if (dest !== "iframe" || (nettsted !== "cross-site" && nettsted !== "same-site")) return nekt(403, VISTEKST.bareIRamme);
    if (art === "html" && !/ LeivApp\//.test(String(req.headers["user-agent"] ?? ""))) return nekt(403, VISTEKST.bareIAppen);

    let signatur: string;
    try {
      signatur = decodeURIComponent(del[2]!);
    } catch {
      return nekt(403, VISTEKST.lenkeUtlopt);
    }
    const krav = ctx.signer.verifiser(signatur, Date.now(), { visning: true });
    const nokkelGjelder = krav && (krav.k === UTVIKLINGSNOKKEL ? ctx.utvikling : ctx.gyldigeNokkelhasher().has(krav.k));
    if (!krav || !nokkelGjelder) return nekt(403, VISTEKST.lenkeUtlopt);
    const okt = ctx.hentOkt(krav.o);
    if (!okt) return nekt(404, VISTEKST.finnesIkke);

    let bytes: Buffer;
    let nokkel: string;
    if (erBufferkrav(krav)) {
      // Hurtigbufferen: bare forhåndsvisninger av figurer.
      if (art !== "figur" || krav.n !== "figur.vl.json") return nekt(404, VISTEKST.finnesIkke);
      const fil = path.join(buffermappe(), krav.b, krav.n);
      let fd: number;
      try {
        fd = fs.openSync(fil, fs.constants.O_RDONLY | (process.platform === "win32" ? 0 : fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK));
      } catch {
        return nekt(404, VISTEKST.finnesIkke);
      }
      try {
        const st = fs.fstatSync(fd);
        if (!st.isFile()) return nekt(404, VISTEKST.finnesIkke);
        if (st.size > MAKS_FIGUR) return nekt(413, VISTEKST.forStor);
        bytes = lesHele(fd, st.size);
        nokkel = `b:${krav.b}:${st.mtimeMs}:${st.size}`;
      } finally {
        fs.closeSync(fd);
      }
    } else {
      const navn = path.posix.basename(krav.s).toLowerCase();
      const riktig = art === "figur" ? navn.endsWith(".vl.json") : /\.html?$/.test(navn);
      if (!riktig) return nekt(404, VISTEKST.finnesIkke);
      const rot = finnRot(okt, krav.r);
      if (!rot) return nekt(404, VISTEKST.finnesIkke);
      let apnet: ReturnType<typeof apneTrygt>;
      try {
        apnet = apneTrygt(rot.ekte, krav.s);
      } catch (e) {
        if (e instanceof Filtilgangsfeil) return nekt(e.status, e.message);
        throw e;
      }
      try {
        if (apnet.st.size > (art === "figur" ? MAKS_FIGUR : MAKS_HTML)) return nekt(413, VISTEKST.forStor);
        bytes = lesHele(apnet.fd, apnet.st.size);
        nokkel = `f:${rot.hash}:${krav.s}:${apnet.st.ino}:${apnet.st.mtimeMs}:${apnet.st.size}`;
      } finally {
        fs.closeSync(apnet.fd);
      }
    }

    const bib = await lastBibliotek();
    if (art === "html") {
      // HTML-dokumentet bufres også, så en ramme som laster seg selv på nytt, ikke gjør arbeidet om igjen.
      let side = htmlbuffer.get(nokkel);
      if (!side) {
        side = htmldokument(bytes, bib.kjoretid);
        htmlbuffer.set(nokkel, side);
        while (htmlbuffer.size > 10) htmlbuffer.delete(htmlbuffer.keys().next().value as string);
      }
      return svar(req, res, 200, hoder(csp, "text/html; charset=utf-8"), side);
    }
    let dokument = figurbuffer.get(nokkel);
    if (!dokument) {
      let innhold: { spes: unknown } | { feil: string };
      try {
        innhold = { spes: vaskSpes(JSON.parse(new TextDecoder("utf-8").decode(bytes))).spes };
      } catch (e) {
        innhold = { feil: e instanceof Figurfeil ? e.message : "Filen er ikke en gyldig figur (JSON)." };
      }
      dokument = figurdokument(innhold, bib.tegner);
      figurbuffer.set(nokkel, dokument);
      while (figurbuffer.size > 10) figurbuffer.delete(figurbuffer.keys().next().value as string);
    }
    return svar(req, res, 200, hoder(csp, "text/html; charset=utf-8"), dokument);
  };

  const server = http.createServer((req, res) => {
    behandle(req, res).catch(() => {
      if (!res.headersSent) svar(req, res, 500, hoder(cspFigur("http://vis.localhost", l), "text/plain; charset=utf-8"), "Feil.");
      else res.end();
    });
  });
  server.keepAliveTimeout = 5_000;

  // Port 0 på 127.0.0.1, og den samme porten på ::1. Er ::1-porten opptatt, prøves en ny port (høyst 5 ganger).
  let ipv6: http.Server | null = null;
  for (let forsok = 0; forsok < 5; forsok++) {
    try {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
          server.off("error", reject);
          resolve();
        });
      });
    } catch {
      return null;
    }
    port = (server.address() as AddressInfo).port;
    try {
      ipv6 = await hold(server, port);
      break;
    } catch {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      port = 0;
    }
  }
  if (!port) return null;
  return {
    port,
    stopp: () =>
      new Promise<void>((resolve) => {
        ipv6?.close();
        ipv6?.closeAllConnections?.();
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}

function lesHele(fd: number, storrelse: number): Buffer {
  const data = Buffer.alloc(storrelse);
  let lest = 0;
  while (lest < storrelse) {
    const n = fs.readSync(fd, data, lest, storrelse - lest, lest);
    if (n <= 0) break;
    lest += n;
  }
  return data.subarray(0, lest);
}
