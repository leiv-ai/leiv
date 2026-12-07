/**
 * Rutene for filvisningen mot en ekte Leiv-server i en tom LEIV_HJEM:
 * nøkkel på alle rutene unntatt filruta, oppslag og filruta med en ekte øktnøkkel, mappe, disposisjon, forhåndsvisning
 * (SSE), «Åpne» (501 bare-i-appen utenfor skrivebordsappen), status, den interne ruta for agenten, tidligere
 * arbeidsmapper etter PATCH, og sidens CSP.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import http from "node:http";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-filvisning-ruter-")));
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
delete process.env.LEIV_RASTRERING;

const FIKSTUR = path.join(import.meta.dirname, "fixtures", "filvisning");
const arbeid = path.join(rot, "arbeid");
const gammelMappe = path.join(rot, "gammel");
fs.mkdirSync(arbeid);
fs.mkdirSync(gammelMappe);
for (const f of fs.readdirSync(FIKSTUR)) if (!f.startsWith(".")) fs.copyFileSync(path.join(FIKSTUR, f), path.join(arbeid, f));
fs.mkdirSync(path.join(arbeid, "figurer"));
fs.copyFileSync(path.join(FIKSTUR, "fig_fordeling.png"), path.join(arbeid, "figurer", "fig fordeling.png"));
fs.writeFileSync(path.join(arbeid, ".env"), "HEMMELIG=1");
fs.writeFileSync(path.join(arbeid, "server.pem"), "pem");
fs.writeFileSync(path.join(gammelMappe, "fra-forrige-mappe.md"), "# Gammel");

// Falsk soffice: kopierer PDF-en i fiksturene til --outdir, så forhåndsvisningen ikke trenger LibreOffice.
const falskSoffice = path.join(rot, "soffice-falsk");
fs.writeFileSync(
  falskSoffice,
  `#!/bin/sh\nfor a in "$@"; do case "$prev" in --outdir) OUT="$a";; esac; prev="$a"; INN="$a"; done\nS=$(basename "$INN"); cp "${path.join(FIKSTUR, "brownsk_bevegelse.pdf")}" "$OUT/\${S%.*}.pdf"\n`,
  { mode: 0o755 },
);
process.env.LEIV_SOFFICE = falskSoffice;
/** Windows kan ikke starte den falske soffice (et skallskript). Forhåndsvisningene med den prøves på Mac og Linux. */
const UTEN_SH = process.platform === "win32" && "den falske soffice er et skallskript";

const { startServer, sideCsp } = await import("../src/server.ts");
const { FILVISNINGSRUTER } = await import("../src/filvisning/ruter.ts");
const { glemSoffice } = await import("../src/filvisning/konvertering.ts");
const { rastreringVirker } = await import("../src/filvisning/rastrer.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

let leiv: Awaited<ReturnType<typeof startServer>>;
let oktnokkel = "";
let oktId = "";
before(async () => {
  oppdaterKonfig((k) => {
    k.arbeidsmappe = arbeid;
  });
  leiv = await startServer({ port: await ledigPort(), planlegger: false });
  // En øktnøkkel slik nettleseren får den: engangskoden byttes mot en nøkkel i fragmentet.
  const kode = new URL(leiv.engangsadresse()).searchParams.get("kode")!;
  const r = await new Promise<http.IncomingMessage>((ok) => http.get(`${leiv.url}/?kode=${encodeURIComponent(kode)}`, { headers: { "sec-fetch-site": "none" } }, ok));
  r.resume();
  oktnokkel = /#okt=([\w-]+)$/.exec(String(r.headers.location))![1]!;
  const okt = (await (await kall("/okter", { method: "POST", body: JSON.stringify({ arbeidsmappe: arbeid }) })).json()) as { id: string };
  oktId = okt.id;
});
after(async () => {
  await leiv?.stopp();
  fs.rmSync(rot, { recursive: true, force: true });
});

const kall = (sti: string, valg: RequestInit & { nokkel?: string | null } = {}) =>
  fetch(`${leiv.url}/api${sti}`, {
    ...valg,
    headers: {
      "content-type": "application/json",
      ...(valg.nokkel === null ? {} : { "x-leiv-token": valg.nokkel ?? oktnokkel }),
      ...(valg.headers ?? {}),
    },
  });
const json = async (r: Response) => (await r.json()) as any;
const oppslag = async (stier: string[], nokkel?: string) => json(await kall(`/okter/${oktId}/filer/oppslag`, { method: "POST", body: JSON.stringify({ stier }), nokkel }));

/** Leser SSE-strømmen fra forhåndsvisningen. */
async function forhandsvis(kropp: Record<string, unknown>): Promise<{ status: number; hendelser: any[]; data?: any }> {
  const r = await kall(`/okter/${oktId}/filer/forhandsvisning`, { method: "POST", body: JSON.stringify(kropp) });
  if (r.headers.get("content-type")?.startsWith("application/json")) return { status: r.status, hendelser: [], data: await r.json() };
  const tekst = await r.text();
  const hendelser = tekst
    .split("\n\n")
    .filter((b) => b.startsWith("data: "))
    .map((b) => JSON.parse(b.slice(6)));
  return { status: r.status, hendelser };
}

test("alle rutene i 2.2 krever nøkkel, unntatt filruta", async () => {
  // 7 for filvisningen og 5 for figurer og tabeller.
  assert.equal(FILVISNINGSRUTER.length, 12);
  for (const r of FILVISNINGSRUTER) {
    const [metode, sti] = r.split(" ") as [string, string];
    const svar = await kall(sti.replace(":id", oktId), { method: metode, nokkel: null, ...(metode === "POST" ? { body: "{}" } : {}) });
    assert.equal(svar.status, 401, r);
  }
  // Filruta svarer uten nøkkel (signaturen er tilgangen), men avviser en ugyldig signatur.
  const fil = await kall("/fil/ugyldig/fig.png", { nokkel: null });
  assert.equal(fil.status, 403);
  assert.deepEqual(await fil.json(), { feil: "Lenken er utløpt." });
  assert.equal((await kall("/fil/ugyldig/fig.png", { method: "POST", body: "{}", nokkel: null })).status, 405);
});

test("ukjente ruter gir 404, feil metode 405, og en ukjent samtale 404", async () => {
  assert.equal((await kall(`/okter/${oktId}/filer/ukjent`)).status, 404);
  assert.equal((await kall(`/okter/${oktId}/filer/oppslag`)).status, 405, "oppslaget er POST");
  assert.equal((await kall(`/okter/${oktId}/filer/mappe`, { method: "POST", body: "{}" })).status, 405);
  const ukjent = await kall("/okter/finnes-ikke/filer/oppslag", { method: "POST", body: JSON.stringify({ stier: ["a.png"] }) });
  assert.equal(ukjent.status, 404);
  assert.deepEqual(await ukjent.json(), { feil: "Fant ikke samtalen." });
});

test("oppslag og filruta med en ekte øktnøkkel", async () => {
  const { filer } = await oppslag(["figurer/fig fordeling.png", "<figurer/fig fordeling.png>", path.join(arbeid, "lag_figurer.py"), ".env", "/etc/passwd", "https://ond.no/x.png"]);
  const bilde = filer["figurer/fig fordeling.png"];
  assert.equal(bilde.visning, "bilde");
  assert.equal(bilde.bredde, 1200);
  assert.equal(bilde.gjeldende, true);
  assert.equal(filer["<figurer/fig fordeling.png>"].url, bilde.url);
  assert.equal(filer[path.join(arbeid, "lag_figurer.py")].sti, "lag_figurer.py");
  assert.deepEqual(filer[".env"], { feil: "sperret" });
  assert.deepEqual(filer["/etc/passwd"], { feil: "utenfor" });
  assert.deepEqual(filer["https://ond.no/x.png"], { feil: "ugyldig" });
  const r = await fetch(leiv.url + bilde.url, { headers: { "sec-fetch-site": "same-origin", "sec-fetch-dest": "image" } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/png");
  assert.match(r.headers.get("content-security-policy") ?? "", /^sandbox;/);
  assert.equal(Number(r.headers.get("content-length")), fs.statSync(path.join(FIKSTUR, "fig_fordeling.png")).size);
  // Adresser til hovednøkkelen («utv») gjelder bare i utviklingsmodus.
  const utv = (await oppslag(["lag_figurer.py"], leiv.token)).filer["lag_figurer.py"];
  assert.equal((await fetch(leiv.url + utv.url)).status, 403);
});

test("oppslaget: 1–50 stier, hver høyst 1024 tegn", async () => {
  const post = (kropp: unknown) => kall(`/okter/${oktId}/filer/oppslag`, { method: "POST", body: JSON.stringify(kropp) });
  assert.equal((await post({ stier: [] })).status, 400);
  assert.equal((await post({ stier: Array(51).fill("a.png") })).status, 400);
  assert.equal((await post({ stier: ["a".repeat(1025)] })).status, 400);
  assert.equal((await post({ stier: [1] })).status, 400);
  assert.equal((await post({})).status, 400);
  assert.equal((await post({ stier: Array(50).fill("a.png") })).status, 200);
  assert.equal((await post({ stier: ["a".repeat(1024)] })).status, 200);
});

test("oppslaget: filer som heter som egenskaper på Object («constructor», «toString», «__proto__») får svar", async () => {
  for (const navn of ["constructor", "toString", "__proto__", "hasOwnProperty"]) fs.writeFileSync(path.join(arbeid, navn), navn);
  const svar = await kall(`/okter/${oktId}/filer/oppslag`, { method: "POST", body: JSON.stringify({ stier: ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"] }) });
  assert.equal(svar.status, 200);
  const filer = JSON.parse(await svar.text()).filer;
  for (const navn of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
    assert.ok(Object.hasOwn(filer, navn), `${navn} mangler i svaret`);
    assert.equal(filer[navn].sti, navn);
  }
  assert.deepEqual(filer.valueOf, { feil: "finnes-ikke" });
  for (const navn of ["constructor", "toString", "__proto__", "hasOwnProperty"]) fs.rmSync(path.join(arbeid, navn));
});

test("mappe: ett nivå, mapper først, uten sperrede filer, og ukjent rot gir 404", async () => {
  const r = await json(await kall(`/okter/${oktId}/filer/mappe?sti=`));
  assert.equal(r.sti, "");
  assert.deepEqual(r.mapper, [{ navn: "figurer", sti: "figurer" }]);
  const navn = r.filer.map((f: { navn: string }) => f.navn);
  assert.ok(navn.includes("brownsk_bevegelse.pptx"));
  assert.ok(!navn.includes(".env") && !navn.includes("server.pem"));
  const under = await json(await kall(`/okter/${oktId}/filer/mappe?sti=figurer`));
  assert.deepEqual(under.filer.map((f: { sti: string }) => f.sti), ["figurer/fig fordeling.png"]);
  assert.equal((await kall(`/okter/${oktId}/filer/mappe?sti=&rot=ffffffffffffffff`)).status, 404);
  assert.equal((await kall(`/okter/${oktId}/filer/mappe?sti=..`)).status, 403);
});

test("disposisjon: bare pptx (415 ellers), og sperrede filer gir 403", async () => {
  const d = await json(await kall(`/okter/${oktId}/filer/disposisjon?sti=brownsk_bevegelse.pptx`));
  assert.equal(d.lysbilder.length, 5);
  assert.equal(d.lysbilder[1].tittel, "Modellen");
  assert.equal((await kall(`/okter/${oktId}/filer/disposisjon?sti=brownsk_bevegelse.pdf`)).status, 415);
  assert.equal((await kall(`/okter/${oktId}/filer/disposisjon?sti=finnes-ikke.pptx`)).status, 404);
  assert.equal((await kall(`/okter/${oktId}/filer/disposisjon`)).status, 400);
});

test("forhåndsvisning: 415 for andre typer, feil som hendelser, og LibreOffice mangler", async () => {
  assert.equal((await forhandsvis({ sti: "baner.xlsx" })).status, 415);
  assert.equal((await forhandsvis({ sti: "lag_figurer.py" })).status, 415);
  assert.equal((await forhandsvis({})).status, 400);
  assert.equal((await forhandsvis({ sti: "brownsk_bevegelse.pdf", sider: "tull" })).status, 400);
  const borte = await forhandsvis({ sti: "finnes-ikke.pptx" });
  assert.equal(borte.status, 200);
  assert.deepEqual(borte.hendelser.map((h) => [h.type, h.kode]), [["feil", "finnes-ikke"]]);
  process.env.LEIV_SOFFICE = "/finnes/ikke";
  glemSoffice();
  try {
    const uten = await forhandsvis({ sti: "brownsk_bevegelse.pptx" });
    assert.deepEqual(uten.hendelser, [{ type: "feil", kode: "ingen-konverterer", melding: "LibreOffice finnes ikke på maskinen." }]);
    const status = await json(await kall("/filvisning/status"));
    assert.deepEqual({ libreoffice: status.libreoffice, rastrering: status.rastrering }, { libreoffice: false, rastrering: await rastreringVirker() });
  } finally {
    process.env.LEIV_SOFFICE = falskSoffice;
    glemSoffice();
  }
});

test("forhåndsvisning av en pptx: fremdrift, klar, og bildene og PDF-en hentes med signerte adresser", { skip: UTEN_SH }, async () => {
  const kanRastrere = await rastreringVirker();
  const { hendelser } = await forhandsvis({ sti: "brownsk_bevegelse.pptx" });
  const klar = hendelser.at(-1);
  assert.equal(klar.type, "klar", JSON.stringify(hendelser));
  const fv = klar.forhandsvisning;
  assert.equal(fv.kilde, "libreoffice");
  assert.equal(fv.sider, 5);
  assert.equal(fv.bilder.length, 5);
  assert.equal(fv.miniatyrer.length, 5);
  assert.match(fv.pdf.url, /^\/api\/fil\/[\w-]+\.[\w-]+\/brownsk_bevegelse\.pdf$/);
  assert.equal(fv.pdf.nedlasting, `${fv.pdf.url}?last-ned=1`);
  const pdf = await fetch(leiv.url + fv.pdf.url);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
  const ned = await fetch(leiv.url + fv.pdf.nedlasting);
  assert.match(ned.headers.get("content-disposition") ?? "", /^attachment; filename="brownsk_bevegelse\.pdf"/);
  if (!kanRastrere) {
    assert.ok(fv.bilder.every((b: unknown) => b === null));
    return;
  }
  assert.deepEqual(
    hendelser.filter((h) => h.type === "fremdrift").map((h) => `${h.ferdig}/${h.av}`),
    ["0/5", "1/5", "2/5", "3/5", "4/5", "5/5"],
  );
  assert.deepEqual(fv.bilder[0], { url: fv.bilder[0].url, bredde: 1280, hoyde: 720 });
  const bilde = await fetch(leiv.url + fv.bilder[2].url, { headers: { "sec-fetch-dest": "image" } });
  assert.equal(bilde.status, 200);
  assert.equal(bilde.headers.get("content-type"), "image/png");
  assert.equal(Buffer.from(await bilde.arrayBuffer()).readUInt32BE(16), 1280);
  const mini = await fetch(leiv.url + fv.miniatyrer[2].url);
  assert.equal(Buffer.from(await mini.arrayBuffer()).readUInt32BE(16), 240);
  // Andre gang: fra hurtigbufferen, uten fremdrift.
  const igjen = await forhandsvis({ sti: "brownsk_bevegelse.pptx" });
  assert.deepEqual(igjen.hendelser.map((h) => h.type), ["klar"]);
  // Adressen til hurtigbufferen gjelder ikke på tvers av nettsteder.
  assert.equal((await fetch(leiv.url + fv.bilder[0].url, { headers: { "sec-fetch-site": "cross-site" } })).status, 403);
});

test("forhåndsvisning: lukker klienten, fortsetter jobben, og resultatet havner i hurtigbufferen", { skip: UTEN_SH }, async () => {
  const kontroll = new AbortController();
  const r = await kall(`/okter/${oktId}/filer/forhandsvisning`, { method: "POST", body: JSON.stringify({ sti: "rapport.docx" }), signal: kontroll.signal });
  assert.equal(r.status, 200);
  kontroll.abort();
  await new Promise((ok) => setTimeout(ok, 1500));
  const t0 = Date.now();
  const { hendelser } = await forhandsvis({ sti: "rapport.docx" });
  assert.equal(hendelser.at(-1).type, "klar");
  assert.equal(hendelser.at(-1).forhandsvisning.kilde, "libreoffice");
  assert.ok(Date.now() - t0 < 1000, "fra hurtigbufferen");
  const buffer = path.join(hjem, "cache", "forhandsvisning");
  assert.ok(fs.readdirSync(buffer).some((n) => /^[0-9a-f]{64}$/.test(n)));
  assert.deepEqual(fs.readdirSync(buffer).filter((n) => n.startsWith("jobb-")), []);
});

test("«Åpne» utenfor skrivebordsappen: 501 bare-i-appen, og ugyldig handling gir 400", async () => {
  const r = await kall(`/okter/${oktId}/filer/apne`, { method: "POST", body: JSON.stringify({ sti: "brownsk_bevegelse.pdf", handling: "apne" }) });
  assert.equal(r.status, 501);
  assert.deepEqual(await r.json(), { feil: "Finnes bare i skrivebordsappen.", kode: "bare-i-appen" });
  const feil = await kall(`/okter/${oktId}/filer/apne`, { method: "POST", body: JSON.stringify({ sti: "brownsk_bevegelse.pdf", handling: "kjor" }) });
  assert.equal(feil.status, 400);
  assert.equal((await feil.json()).kode, "ugyldig");
});

test("status: om LibreOffice og rastrering finnes", async () => {
  const s = await json(await kall("/filvisning/status"));
  // Status har også med visningstjeneren og figurbarnet.
  assert.deepEqual(Object.keys(s).sort(), ["figurer", "libreoffice", "rastrering", "visning"]);
  assert.deepEqual(s.visning, { port: leiv.visport, verter: ["vis.localhost", "localhost", "127.0.0.1"] });
  assert.equal(s.libreoffice, true, "den falske soffice-en");
  assert.equal(typeof s.rastrering, "boolean");
});

test("den interne ruta for agenten krever hovednøkkelen og gir tekst og bilder", async () => {
  const kropp = JSON.stringify({ okt: oktId, sti: "brownsk_bevegelse.pptx", lysbilder: "1-2" });
  assert.equal((await kall("/intern/forhandsvisning", { method: "POST", body: kropp })).status, 401, "øktnøkkelen holder ikke");
  // Teksten og bildene krever den falske soffice (se UTEN_SH). Nøkkelen og feilene under prøves også på Windows.
  if (!UTEN_SH) {
    const r = await kall("/intern/forhandsvisning", { method: "POST", body: kropp, nokkel: leiv.token });
    assert.equal(r.status, 200);
    const svar = await r.json();
    assert.match(svar.tekst, /^brownsk_bevegelse\.pptx: 5 lysbilder, \d+ kB\. Forhåndsvist med LibreOffice\./);
    assert.match(svar.tekst, /Lysbilde 2: Modellen\n- X_t = X_0 \+ μt \+ σW_t/);
    assert.match(svar.tekst, /Notater: Talenotat: forklar fordelingen\./);
    if (await rastreringVirker()) {
      assert.equal(svar.bilder.length, 2);
      assert.equal(svar.bilder[0].mime, "image/png");
      assert.equal(Buffer.from(svar.bilder[0].data, "base64").readUInt32BE(16), 1280);
      assert.match(svar.tekst, /Bilder av lysbilde 1–2 følger\. Lysbilde 3–5 er ikke vist\. Be om dem med lysbilder="3-5"\.$/);
    }
  }
  const ugyldig = await kall("/intern/forhandsvisning", { method: "POST", body: JSON.stringify({ okt: oktId, sti: "../.leiv/nokler.json" }), nokkel: leiv.token });
  assert.equal(ugyldig.status, 400);
  assert.equal((await kall("/intern/forhandsvisning", { method: "POST", body: JSON.stringify({ okt: "finnes-ikke", sti: "a.pptx" }), nokkel: leiv.token })).status, 404);
});

test("PATCH med ny arbeidsmappe: den gamle huskes, og filer der kan fortsatt slås opp", async () => {
  const okt = (await json(await kall("/okter", { method: "POST", body: JSON.stringify({ arbeidsmappe: gammelMappe }) }))) as { id: string };
  const r = await json(await kall(`/okter/${okt.id}`, { method: "PATCH", body: JSON.stringify({ arbeidsmappe: arbeid }) }));
  assert.equal(r.arbeidsmappe, arbeid);
  assert.deepEqual(r.tidligereMapper, [gammelMappe]);
  const { filer } = await json(await kall(`/okter/${okt.id}/filer/oppslag`, { method: "POST", body: JSON.stringify({ stier: ["fra-forrige-mappe.md", "lag_figurer.py"] }) }));
  assert.equal(filer["fra-forrige-mappe.md"].gjeldende, false);
  assert.equal(filer["lag_figurer.py"].gjeldende, true);
  const fil = await fetch(leiv.url + filer["fra-forrige-mappe.md"].url);
  assert.equal(await fil.text(), "# Gammel");
  const mappe = await json(await kall(`/okter/${okt.id}/filer/mappe?rot=${filer["fra-forrige-mappe.md"].rot}`));
  assert.deepEqual(mappe.filer.map((f: { navn: string }) => f.navn), ["fra-forrige-mappe.md"]);
});

test("sidens CSP: blob: for bilder, og aldri unsafe-inline eller eval i script-src", async () => {
  const r = await fetch(`${leiv.url}/`, { headers: { "sec-fetch-site": "none" } });
  const csp = r.headers.get("content-security-policy") ?? "";
  // Bare frame-src får visningstjeneren med eksakte loopback-adresser, og frame-ancestors 'none'.
  assert.equal(csp, sideCsp(leiv.visport));
  for (const del of ["default-src 'self'", "script-src 'self'", "img-src 'self' data: blob:", "media-src 'self' blob:", "frame-src 'self'", "worker-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"]) {
    assert.ok(csp.includes(del), del);
  }
  const script = /script-src ([^;]*)/.exec(csp)![1]!;
  assert.doesNotMatch(script, /unsafe-inline|unsafe-eval|wasm-unsafe-eval/);
  const verter = [...csp.matchAll(/https?:\/\/[^\s;]+/g)].map((m) => m[0]);
  assert.deepEqual(verter, [`http://vis.localhost:${leiv.visport}`, `http://localhost:${leiv.visport}`, `http://127.0.0.1:${leiv.visport}`], "bare visningstjeneren på loopback");
});
