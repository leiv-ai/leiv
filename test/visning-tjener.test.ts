/**
 * Visningstjeneren mot en ekte Leiv-server: hodene ordrett,
 * vertssjekken, 404 og 405, Sec-Fetch-Dest og Sec-Fetch-Site, signaturene (v, utløp, fremmed nøkkel, og at filruta og
 * visningstjeneren ikke godtar hverandres), sperrede filer, snarveier, hardlenker, størrelsene, User-Agent for HTML,
 * kjøretiden først, CDN-omskrivingen, escaping av spesifikasjonen, ::1, og en ny port ved EADDRINUSE.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import http from "node:http";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-visning-tjener-")));
const hjem = path.join(rot, ".leiv");
const ui = path.join(rot, "ui");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(ui);
fs.writeFileSync(path.join(ui, "index.html"), "<!doctype html><title>Leiv</title>");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_UI = ui;
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.OLLAMA_HOST = "127.0.0.1:9";
delete process.env.LEIV_SKRIVEBORD;

const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(path.join(arbeid, "figurer"), { recursive: true });
const SPES = { title: { text: "BNP <i>&</i>" }, data: { values: [{ tekst: "</script><script>alert(1)</script> ", v: 1 }] }, mark: "bar", encoding: { x: { field: "tekst", type: "nominal" }, y: { field: "v", type: "quantitative" } } };
fs.writeFileSync(path.join(arbeid, "figurer", "bnp.vl.json"), JSON.stringify(SPES));
fs.writeFileSync(path.join(arbeid, "url.vl.json"), JSON.stringify({ mark: "bar", data: { url: "https://example.com/x.csv" } }));
fs.writeFileSync(path.join(arbeid, "side.html"), "﻿<!-- kommentar -->\n<!DOCTYPE HTML><html><body><p>Hei</p></body></html>");
fs.writeFileSync(path.join(arbeid, "uten-html.htm"), "<script>document.title = 'x'</script><p>ingen html-merke</p>");
fs.writeFileSync(
  path.join(arbeid, "cdn.html"),
  '<!doctype html><script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js" integrity="sha384-abc" crossorigin="anonymous"></script>' +
    "<script src='https://d3js.org/d3.v7.min.js'></script><script src=\"https://unpkg.com/vue@3\"></script><p>integrity=\"behold\"</p>",
);
fs.writeFileSync(path.join(arbeid, "stor.vl.json"), JSON.stringify({ mark: "bar", description: "x".repeat(5 * 1024 * 1024) }));
fs.writeFileSync(path.join(arbeid, "stor.html"), `<p>${"x".repeat(2 * 1024 * 1024)}</p>`);
fs.writeFileSync(path.join(arbeid, "skal-bli-snarvei.vl.json"), JSON.stringify(SPES));
fs.writeFileSync(path.join(arbeid, "skal-bli-hardlenke.vl.json"), JSON.stringify(SPES));
fs.writeFileSync(path.join(rot, "hemmelig.vl.json"), JSON.stringify({ mark: "bar", title: "HEMMELIG" }));

const { startServer } = await import("../src/server.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { startVisningstjener } = await import("../src/visning/vistjener.ts");
const { PERMISSIONS_POLICY, cspFigur, cspHtml } = await import("../src/visning/dokument.ts");
const { lagSigner } = await import("../src/filvisning/tilgang.ts");

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

let leiv: Awaited<ReturnType<typeof startServer>>;
let nokkel = "";
let oktId = "";
let vp = 0;
const APP = "Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0 Electron/45.3.2 LeivApp/0.1.0";
const RAMME = { "sec-fetch-dest": "iframe", "sec-fetch-site": "cross-site", "user-agent": APP };

function hent(sti: string, hoder: Record<string, string> = RAMME, valg: { vert?: string; port?: number; metode?: string; adresse?: string } = {}) {
  const port = valg.port ?? vp;
  return new Promise<{ status: number; hoder: http.IncomingHttpHeaders; tekst: string }>((resolve, reject) => {
    const r = http.request(
      { host: valg.adresse ?? "127.0.0.1", port, path: sti, method: valg.metode ?? "GET", headers: { host: valg.vert ?? `vis.localhost:${port}`, ...hoder } },
      (res) => {
        const deler: Buffer[] = [];
        res.on("data", (d: Buffer) => deler.push(d));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, hoder: res.headers, tekst: Buffer.concat(deler).toString("utf8") }));
      },
    );
    r.on("error", reject);
    r.end();
  });
}

async function api(sti: string, kropp?: unknown) {
  const r = await fetch(`${leiv.url}/api${sti}`, { method: kropp ? "POST" : "GET", headers: { "x-leiv-token": nokkel, "content-type": "application/json" }, body: kropp ? JSON.stringify(kropp) : undefined });
  return r.json() as Promise<any>;
}
const vis = async (sti: string): Promise<string> => {
  const f = (await api(`/okter/${oktId}/filer/oppslag`, { stier: [sti] })).filer[sti];
  assert.ok(f.vis, `${sti}: ${JSON.stringify(f)}`);
  return f.vis;
};

before(async () => {
  oppdaterKonfig((k) => {
    k.arbeidsmappe = arbeid;
  });
  leiv = await startServer({ port: await ledigPort(), planlegger: false });
  vp = leiv.visport!;
  const kode = new URL(leiv.engangsadresse()).searchParams.get("kode")!;
  const r = await new Promise<http.IncomingMessage>((ok) => http.get(`${leiv.url}/?kode=${encodeURIComponent(kode)}`, { headers: { "sec-fetch-site": "none" } }, ok));
  r.resume();
  nokkel = /#okt=([\w-]+)$/.exec(String(r.headers.location))![1]!;
  oktId = (await api("/okter", { arbeidsmappe: arbeid })).id;
});
after(async () => {
  await leiv?.stopp();
});

const L = () => `http://127.0.0.1:${leiv.port} http://localhost:${leiv.port}`;

test("egen lytter på en tilfeldig port, og statusen sier hvor", async () => {
  assert.ok(vp > 0 && vp !== leiv.port);
  const s = await api("/filvisning/status");
  assert.deepEqual(s.visning, { port: vp, verter: ["vis.localhost", "localhost", "127.0.0.1"] });
  assert.equal(typeof s.figurer, "boolean");
});

test("hodene ordrett på figurer, HTML og feilsvar", async () => {
  const f = await hent(await vis("figurer/bnp.vl.json"));
  assert.equal(f.status, 200);
  const V = `http://vis.localhost:${vp}`;
  assert.equal(
    f.hoder["content-security-policy"],
    `sandbox allow-scripts; default-src 'none'; script-src ${V}/vis/bib/; style-src ${V}/vis/bib/ 'unsafe-inline'; font-src ${V}/vis/bib/; img-src data: blob:; media-src 'none'; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; object-src 'none'; manifest-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors ${L()}`,
  );
  assert.equal(f.hoder["content-security-policy"], cspFigur(V, L()));
  const script = /script-src ([^;]*)/.exec(String(f.hoder["content-security-policy"]))![1]!;
  assert.doesNotMatch(script, /unsafe-inline|unsafe-eval/, "figurrammen har verken unsafe-inline eller unsafe-eval");
  const h = await hent(await vis("side.html"));
  assert.equal(h.status, 200);
  assert.equal(
    h.hoder["content-security-policy"],
    `sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' ${V}/vis/bib/; style-src 'unsafe-inline' ${V}/vis/bib/; font-src data: ${V}/vis/bib/; img-src data: blob:; media-src data: blob:; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; object-src 'none'; manifest-src 'none'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'; frame-ancestors ${L()}`,
  );
  assert.equal(h.hoder["content-security-policy"], cspHtml(V, L()));
  assert.doesNotMatch(String(h.hoder["content-security-policy"]), /unsafe-eval|wasm-unsafe-eval/);
  const feil = await hent("/finnes-ikke");
  for (const svar of [f, h, feil, await hent("/vis/figur/ugyldig/x.vl.json")]) {
    assert.equal(svar.hoder["permissions-policy"], PERMISSIONS_POLICY);
    assert.equal(svar.hoder["x-dns-prefetch-control"], "off");
    assert.equal(svar.hoder["referrer-policy"], "no-referrer");
    assert.equal(svar.hoder["x-content-type-options"], "nosniff");
    assert.equal(svar.hoder["cache-control"], "no-store");
    assert.equal(svar.hoder["cross-origin-resource-policy"], "same-origin");
    assert.match(String(svar.hoder["content-security-policy"]), /^sandbox allow-scripts; default-src 'none';/);
    assert.equal(svar.hoder["access-control-allow-origin"], undefined, "ingen CORS-hoder utenom /vis/bib/");
    assert.equal(svar.hoder["set-cookie"], undefined);
  }
  assert.match(PERMISSIONS_POLICY, /^accelerometer=\(\), autoplay=\(\), bluetooth=\(\), camera=\(\),.*xr-spatial-tracking=\(\)$/);
});

test("vertssjekken, bare GET og HEAD, og 404 for alt annet", async () => {
  const sti = await vis("figurer/bnp.vl.json");
  for (const vert of [`localhost:${vp}`, `127.0.0.1:${vp}`, `[::1]:${vp}`]) assert.equal((await hent(sti, RAMME, { vert })).status, 200, vert);
  for (const vert of ["evil.com", `evil.com:${vp}`, `vis.localhost:${leiv.port}`, `vis.localhost`, `leiv.localhost:${vp}`]) assert.equal((await hent(sti, RAMME, { vert })).status, 403, vert);
  assert.equal((await hent(sti, RAMME, { metode: "POST" })).status, 405);
  assert.equal((await hent(sti, RAMME, { metode: "HEAD" })).status, 200);
  for (const s of ["/", "/api/okter", "/index.html", "/vis/", "/vis/annet/x/y", "/vis/figur/x", "/api/fil/x/y"]) assert.equal((await hent(s)).status, 404, s);
  // Tjeneren har ikke API-et: en gyldig øktnøkkel hjelper ikke.
  assert.equal((await hent("/api/okter", { ...RAMME, "x-leiv-token": nokkel })).status, 404);
});

test("bare som ramme fra et annet nettsted: Sec-Fetch-Dest og Sec-Fetch-Site", async () => {
  const sti = await vis("figurer/bnp.vl.json");
  assert.equal((await hent(sti, { ...RAMME, "sec-fetch-site": "same-site" })).status, 200);
  for (const hoder of [
    { "user-agent": APP },
    { "sec-fetch-dest": "document", "sec-fetch-site": "cross-site" },
    { "sec-fetch-dest": "iframe", "sec-fetch-site": "same-origin" },
    { "sec-fetch-dest": "iframe", "sec-fetch-site": "none" },
    { "sec-fetch-dest": "iframe" },
    { "sec-fetch-site": "cross-site" },
  ]) {
    assert.equal((await hent(sti, hoder)).status, 403, JSON.stringify(hoder));
  }
});

test("signaturene: v kreves, filruta og visningstjeneren godtar ikke hverandres, utløp og fremmed nøkkel", async () => {
  const visSti = await vis("figurer/bnp.vl.json");
  const signatur = visSti.split("/")[3]!;
  // Visningens signatur i filruta: 403.
  const fil = await fetch(`${leiv.url}/api/fil/${signatur}/bnp.vl.json`);
  assert.equal(fil.status, 403);
  // Filrutas signatur hos visningstjeneren: 403.
  const filinfo = (await api(`/okter/${oktId}/filer/oppslag`, { stier: ["figurer/bnp.vl.json"] })).filer["figurer/bnp.vl.json"];
  const filsignatur = String(filinfo.url).split("/")[3]!;
  assert.equal((await fetch(`${leiv.url}${filinfo.url}`)).status, 200, "filruta godtar sin egen");
  assert.equal((await hent(`/vis/figur/${filsignatur}/bnp.vl.json`)).status, 403);
  // Endret signatur, fremmed hemmelighet, utløpt og fremmed nøkkel.
  assert.equal((await hent(visSti.replace(signatur, `${signatur.slice(0, -2)}AA`))).status, 403);
  const [data] = signatur.split(".");
  const krav = JSON.parse(Buffer.from(data!, "base64url").toString("utf8"));
  const fremmed = lagSigner();
  assert.equal((await hent(`/vis/figur/${fremmed.signer(krav)}/bnp.vl.json`)).status, 403);
  // En annen signerer med samme form: utløpt og annen nøkkel (signert med fremmed hemmelighet, så de stoppes uansett).
  assert.equal((await hent(`/vis/figur/${fremmed.signer({ ...krav, u: Date.now() - 1 })}/x.vl.json`)).status, 403);
  // Bare figur-stier i /vis/figur/ og HTML i /vis/html/.
  const htmlSti = await vis("side.html");
  assert.equal((await hent(htmlSti.replace("/vis/html/", "/vis/figur/"))).status, 404);
  assert.equal((await hent(visSti.replace("/vis/figur/", "/vis/html/"))).status, 404);
});

test("sperrede filer, snarveier og hardlenker, og størrelsene", async () => {
  const snarvei = await vis("skal-bli-snarvei.vl.json");
  const hardlenke = await vis("skal-bli-hardlenke.vl.json");
  fs.rmSync(path.join(arbeid, "skal-bli-snarvei.vl.json"));
  fs.symlinkSync(path.join(rot, "hemmelig.vl.json"), path.join(arbeid, "skal-bli-snarvei.vl.json"));
  const s = await hent(snarvei);
  assert.equal(s.status, 403, s.tekst);
  assert.doesNotMatch(s.tekst, /HEMMELIG/);
  fs.linkSync(path.join(arbeid, "skal-bli-hardlenke.vl.json"), path.join(rot, "lenke.vl.json"));
  assert.equal((await hent(hardlenke)).status, 403);
  // Sperrede filer får ingen adresse i oppslaget.
  fs.writeFileSync(path.join(arbeid, ".env.vl.json"), "{}");
  const sperret = (await api(`/okter/${oktId}/filer/oppslag`, { stier: [".env.vl.json"] })).filer[".env.vl.json"];
  assert.equal(sperret.vis, undefined);
  assert.equal((await hent(await vis("stor.vl.json"))).status, 413);
  assert.equal((await hent(await vis("stor.html"))).status, 413);
});

test("HTML bare til appen (« LeivApp/» i User-Agent), og kjøretiden står først", async () => {
  const sti = await vis("side.html");
  const nettleser = await hent(sti, { "sec-fetch-dest": "iframe", "sec-fetch-site": "cross-site", "user-agent": "Mozilla/5.0 Chrome/140.0" });
  assert.equal(nettleser.status, 403);
  assert.equal((await hent(sti, { "sec-fetch-dest": "iframe", "sec-fetch-site": "cross-site" })).status, 403);
  const h = await hent(sti);
  assert.ok(h.tekst.startsWith("<!doctype html>\n<script>"), h.tekst.slice(0, 40));
  const etter = h.tekst.slice(h.tekst.indexOf("</script>\n") + "</script>\n".length);
  assert.equal(etter, "<!-- kommentar -->\n<html><body><p>Hei</p></body></html>", "BOM og doktype fjernet, kommentaren beholdt");
  assert.match(h.tekst, /RTCPeerConnection/);
  assert.equal(h.hoder["content-type"], "text/html; charset=utf-8");
  const uten = await hent(await vis("uten-html.htm"));
  assert.ok(uten.tekst.startsWith("<!doctype html>\n<script>"));
  assert.ok(uten.tekst.endsWith("<script>document.title = 'x'</script><p>ingen html-merke</p>"));
});

test("CDN-adresser for Chart.js 4 og D3 7 skrives om til de lokale kopiene, og integrity fjernes", async () => {
  const h = await hent(await vis("cdn.html"));
  assert.match(h.tekst, /<script src="\/vis\/bib\/chart\.js"><\/script>/);
  assert.match(h.tekst, /<script src="\/vis\/bib\/d3\.js"><\/script>/);
  assert.match(h.tekst, /<script src="https:\/\/unpkg\.com\/vue@3"><\/script>/, "andre adresser står (CSP stopper dem)");
  assert.match(h.tekst, /<p>integrity="behold"<\/p>/, "bare innenfor <script>-merket");
  const bib = await hent("/vis/bib/chart.js", {});
  assert.equal(bib.status, 200);
  assert.match(String(bib.hoder["content-type"]), /javascript/);
  assert.equal(bib.hoder["cache-control"], "no-cache");
  assert.equal(bib.hoder["cross-origin-resource-policy"], "cross-origin");
  // Skriptene lastes uten CORS. Bare skriften (hentes alltid med CORS) har hodet, og bare for opprinnelsen null.
  assert.equal(bib.hoder["access-control-allow-origin"], undefined);
  const { lastBibliotek } = await import("../src/visning/bunter.ts");
  const skrift = [...(await lastBibliotek()).filer.keys()].find((n) => n.endsWith(".woff2"));
  assert.ok(skrift, "Inter ligger i /vis/bib/");
  const font = await hent(`/vis/bib/${skrift}`, {});
  assert.equal(font.status, 200);
  assert.equal(font.hoder["access-control-allow-origin"], "null");
  assert.match(bib.tekst, /Chart\.js v4\.6\.2/);
  assert.equal((await hent("/vis/bib/d3.js", {})).status, 200);
  assert.equal((await hent("/vis/bib/../../package.json", {})).status, 404);
});

test("figurdokumentet: bare data og Leivs tegner, escapet tittel og spesifikasjon", async () => {
  const d = await hent(await vis("figurer/bnp.vl.json"));
  assert.match(d.tekst, /^<!doctype html><html lang="nb"><head><meta charset="utf-8"><title>BNP &lt;i&gt;&amp;&lt;\/i&gt;<\/title>\n<script type="application\/json" id="leiv-spes">/);
  assert.match(d.tekst, /<script src="\/vis\/bib\/leiv-figur\.[0-9a-f]{12}\.js"><\/script><\/head><body><\/body><\/html>$/);
  assert.equal(d.tekst.split("</script>").length - 1, 2, "verdien med </script> avslutter ikke elementet");
  assert.match(d.tekst, /\\u003c\/script>\\u003cscript>alert\(1\)\\u003c\/script>\\u2028/);
  const json = /id="leiv-spes">(.*)<\/script>\n/.exec(d.tekst)![1]!;
  assert.equal(JSON.parse(json).data.values[0].tekst, "</script><script>alert(1)</script> ");
  const tegner = /src="(\/vis\/bib\/leiv-figur\.[0-9a-f]{12}\.js)"/.exec(d.tekst)![1]!;
  const t = await hent(tegner, {});
  assert.equal(t.status, 200);
  assert.equal(t.hoder["cache-control"], "public, max-age=31536000, immutable");
  assert.doesNotMatch(t.tekst, /\.innerHTML\s*=|outerHTML\s*=|insertAdjacentHTML|document\.write\(/, "tegneren bruker aldri HTML-innsetting");
  // En figur som ikke kan vaskes, gir et dokument med feilen, ikke spesifikasjonen.
  const u = await hent(await vis("url.vl.json"));
  assert.equal(u.status, 200);
  assert.match(u.tekst, /"leivFeil":"Leiv henter ikke data fra adresser \(data\.url\)/);
  assert.doesNotMatch(u.tekst, /example\.com/);
});

test("forhåndsvisning i hurtigbufferen: figur.vl.json med v: 1", async () => {
  fs.writeFileSync(path.join(arbeid, "tall.csv"), "år;verdi\n2024;1\n2025;2\n");
  const svar = await api(`/okter/${oktId}/filer/figur/forhandsvis`, { sti: "tall.csv", enkel: { type: "stolpe", x: "år", y: "verdi" } });
  assert.match(svar.vis, /^\/vis\/figur\/[\w-]+\.[\w-]+\/figur\.vl\.json$/);
  assert.equal(svar.rader, 2);
  const d = await hent(svar.vis);
  assert.equal(d.status, 200);
  assert.match(d.tekst, /id="leiv-spes">/);
  // Og bare i figurrammen.
  assert.equal((await hent(svar.vis.replace("/vis/figur/", "/vis/html/"))).status, 404);
});

test("::1 holdes på samme port, og en opptatt ::1-port gir en ny port", async () => {
  const ipv6 = await hent(await vis("figurer/bnp.vl.json"), RAMME, { adresse: "::1" }).catch((e: NodeJS.ErrnoException) => e.code);
  if (ipv6 !== "EADDRNOTAVAIL" && ipv6 !== "EAFNOSUPPORT") assert.equal((ipv6 as { status: number }).status, 200);
  const ctx = { signer: lagSigner(), hentOkt: () => undefined, gyldigeNokkelhasher: () => new Set<string>(), utvikling: false, leivport: 1 };
  let forsok = 0;
  const tjener = await startVisningstjener(ctx, async () => {
    if (++forsok < 3) throw Object.assign(new Error("opptatt"), { code: "EADDRINUSE" });
    return null;
  });
  assert.ok(tjener && tjener.port > 0);
  assert.equal(forsok, 3);
  await tjener!.stopp();
  const ingen = await startVisningstjener(ctx, async () => {
    throw Object.assign(new Error("opptatt"), { code: "EADDRINUSE" });
  });
  assert.equal(ingen, null, "etter fem forsøk kjører Leiv uten visningstjener");
});
