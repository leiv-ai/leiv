/**
 * Tilgang uten informasjonskapsel: en informasjonskapsel skilles ikke etter port, så nettleseren ville
 * sendt den til alle andre tjenester på 127.0.0.1. Engangskoden byttes derfor mot en øktnøkkel i adressens fragment
 * (/#okt=…), og API-et godtar bare hodet x-leiv-token med hovednøkkelen eller en øktnøkkel.
 * Ingen nettverk utenfor maskinen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-tilgang-okt-")));
const hjem = path.join(rot, ".leiv");
const ui = path.join(rot, "ui");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(path.join(ui, "assets"), { recursive: true });
fs.writeFileSync(path.join(ui, "index.html"), `<!doctype html><title>Leiv</title><div id="rot"></div><script type="module" src="/assets/app.js"></script>`);
fs.writeFileSync(path.join(ui, "assets", "app.js"), "console.log('leiv')");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_UI = ui;
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";
delete process.env.LEIV_SKRIVEBORD;

const { startServer } = await import("../src/server.ts");
const { tilgangsbevis } = await import("../src/tilgang.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

/** Rå HTTP uten fetch, så ingen hoder legges til eller fjernes (fetch sender aldri Cookie selv). */
function raa(url: string, valg: { metode?: string; hoder?: Record<string, string>; kropp?: string } = {}) {
  return new Promise<{ status: number; hoder: http.IncomingHttpHeaders; tekst: string }>((resolve, reject) => {
    const r = http.request(url, { method: valg.metode ?? "GET", headers: valg.hoder }, (res) => {
      let tekst = "";
      res.on("data", (d: Buffer) => (tekst += d.toString("utf8")));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, hoder: res.headers, tekst }));
    });
    r.on("error", reject);
    r.end(valg.kropp);
  });
}

/** Som raa, men med stien nøyaktig slik den står (ingen normalisering av «/./» eller «//»). */
function raaSti(port: number, sti: string, hoder: Record<string, string> = {}) {
  return new Promise<{ status: number; hoder: http.IncomingHttpHeaders }>((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port, path: sti, method: "GET", headers: hoder }, (res) => {
      res.resume();
      res.on("end", () => resolve({ status: res.statusCode ?? 0, hoder: res.headers }));
    });
    r.on("error", reject);
    r.end();
  });
}

const SLETTET = "leiv_token=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict";
const kapsler = (h: http.IncomingHttpHeaders) => ([] as string[]).concat(h["set-cookie"] ?? []);

/** Løser inn en ny engangskode og gir øktnøkkelen fra fragmentet i videresendingen. */
async function nyOktnokkel(leiv: { url: string; engangsadresse: () => string }, sti = "/"): Promise<{ nokkel: string; location: string; hoder: http.IncomingHttpHeaders }> {
  const kode = new URL(leiv.engangsadresse()).searchParams.get("kode")!;
  const skille = sti.includes("?") ? "&" : "?";
  const r = await raa(`${leiv.url}${sti}${skille}kode=${encodeURIComponent(kode)}`, { hoder: { "sec-fetch-site": "none" } });
  assert.equal(r.status, 302, r.tekst);
  const location = String(r.hoder.location);
  const m = /#okt=([A-Za-z0-9_-]+)$/.exec(location);
  assert.ok(m, `fragmentet mangler i ${location}`);
  return { nokkel: m[1], location, hoder: r.hoder };
}

test("engangskoden gir 302 til /#okt=<øktnøkkel>, sletter den gamle informasjonskapselen og gir aldri hovednøkkelen", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  try {
    const forste = await nyOktnokkel(leiv, "/samtale/1?vis=2");
    assert.match(forste.location, /^\/samtale\/1\?vis=2#okt=[A-Za-z0-9_-]{32}$/, "sti og søk beholdes, koden fjernes");
    assert.notEqual(forste.nokkel, leiv.token);
    assert.ok(!forste.location.includes(leiv.token));
    assert.deepEqual(kapsler(forste.hoder), [SLETTET], "den gamle informasjonskapselen slettes, ingen ny settes");
    assert.equal(forste.hoder["cache-control"], "no-store");
    assert.equal(forste.hoder["referrer-policy"], "no-referrer");

    // Hver innløsning gir en ny øktnøkkel.
    const andre = await nyOktnokkel(leiv);
    assert.match(andre.location, /^\/#okt=/);
    assert.notEqual(andre.nokkel, forste.nokkel);

    // Koden kan bare brukes én gang. En gjettet kode gir ingen nøkkel.
    const kode = new URL(leiv.engangsadresse()).searchParams.get("kode")!;
    assert.equal((await raa(`${leiv.url}/?kode=${kode}`)).status, 302);
    for (const k of [kode, "gjettet"]) {
      const igjen = await raa(`${leiv.url}/?kode=${k}`, { hoder: { "sec-fetch-site": "none" } });
      assert.equal(igjen.status, 401);
      assert.match(igjen.tekst, /brukt eller for gammel/);
      assert.equal(igjen.hoder.location, undefined);
      assert.equal(igjen.hoder["set-cookie"], undefined);
    }

    // Lenker og videresendinger fra andre nettsteder får verken side eller nøkkel, og koden brukes ikke opp.
    const kode2 = new URL(leiv.engangsadresse()).searchParams.get("kode")!;
    for (const sted of ["cross-site", "same-site"]) {
      const r = await raa(`${leiv.url}/?kode=${kode2}`, { hoder: { "sec-fetch-site": sted, "sec-fetch-mode": "navigate" } });
      assert.equal(r.status, 403, sted);
      assert.equal(r.hoder.location, undefined);
      assert.match(r.tekst, /andre nettsteder/);
    }
    assert.equal((await raa(`${leiv.url}/?kode=${kode2}`, { hoder: { "sec-fetch-site": "none" } })).status, 302);

    // «/.//vert» tolkes som stien «//vert». Videresendingen må likevel bli på Leiv, ellers fikk en annen vert nøkkelen.
    // (Rå sti i forespørselen: http.request ville normalisert adressen før den ble sendt.)
    for (const lurSti of ["/.//angriper.example/", "//angriper.example/", "/\\angriper.example/"]) {
      const kode3 = new URL(leiv.engangsadresse()).searchParams.get("kode")!;
      const lur = await raaSti(leiv.port, `${lurSti}?kode=${kode3}`, { "sec-fetch-site": "none" });
      assert.equal(lur.status, 302, lurSti);
      const til = String(lur.hoder.location);
      assert.match(til, /^\/[^/\\]/, `${lurSti} → ${til}`);
      assert.equal(new URL(til, leiv.url).origin, leiv.url, `${lurSti} → ${til}`);
    }
  } finally {
    await leiv.stopp();
  }
});

test("index.html vises ved direkte åpning uten nøkkel, uten hemmeligheter, men ikke fra andre nettsteder", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  try {
    for (const hoder of [{ "sec-fetch-site": "none", "sec-fetch-mode": "navigate" }, { "sec-fetch-site": "same-origin" }, {}]) {
      for (const sti of ["/", "/samtale/x", "/index.html"]) {
        const r = await raa(`${leiv.url}${sti}`, { hoder });
        assert.equal(r.status, 200, `${sti} ${JSON.stringify(hoder)}`);
        assert.match(r.tekst, /<div id="rot">/);
        assert.ok(!r.tekst.includes(leiv.token), "skallet inneholder ikke nøkkelen");
        assert.equal(r.hoder["set-cookie"], undefined, "ingen informasjonskapsel");
        assert.equal(r.hoder["cache-control"], "no-store");
        assert.match(String(r.hoder["content-security-policy"]), /default-src 'self'/);
      }
    }
    for (const sted of ["cross-site", "same-site"]) {
      const r = await raa(`${leiv.url}/`, { hoder: { "sec-fetch-site": sted } });
      assert.equal(r.status, 403, sted);
      assert.doesNotMatch(r.tekst, /<div id="rot">/);
    }
    // En informasjonskapsel fra en eldre versjon slettes når siden vises.
    const gammel = await raa(`${leiv.url}/`, { hoder: { cookie: `leiv_token=${leiv.token}`, "sec-fetch-site": "none" } });
    assert.equal(gammel.status, 200);
    assert.deepEqual(kapsler(gammel.hoder), [SLETTET]);
    // Filer under /assets vises som før.
    const js = await raa(`${leiv.url}/assets/app.js`);
    assert.equal(js.status, 200);
    assert.match(String(js.hoder["content-type"]), /javascript/);
  } finally {
    await leiv.stopp();
  }
});

test("API-et godtar bare x-leiv-token med hovednøkkelen eller en øktnøkkel, aldri informasjonskapselen", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  try {
    const { nokkel: okt } = await nyOktnokkel(leiv);
    const status = async (hoder: Record<string, string>, sti = "/api/tilgang") => (await raa(`${leiv.url}${sti}`, { hoder })).status;

    // GET /api/tilgang: grensesnittet spør ved oppstart.
    const med = await raa(`${leiv.url}/api/tilgang`, { hoder: { "x-leiv-token": okt } });
    assert.equal(med.status, 200);
    assert.deepEqual(JSON.parse(med.tekst), { ok: true });
    assert.equal(await status({ "x-leiv-token": leiv.token }), 200);
    const uten = await raa(`${leiv.url}/api/tilgang`);
    assert.equal(uten.status, 401);
    assert.match(JSON.parse(uten.tekst).feil, /^Mangler tilgang\. Skriv «leiv( start --port \d+)?» i en terminal for å åpne arbeidsflaten\.$/);

    // Informasjonskapselen gir ingen tilgang, verken med hovednøkkelen eller en øktnøkkel.
    for (const sti of ["/api/tilgang", "/api/agenter", "/api/okter", "/api/konfig"]) {
      assert.equal(await status({ cookie: `leiv_token=${leiv.token}` }, sti), 401, sti);
      assert.equal(await status({ cookie: `leiv_token=${okt}` }, sti), 401, sti);
      assert.equal(await status({ cookie: `leiv_token=${leiv.token}`, "sec-fetch-site": "same-origin" }, sti), 401, sti);
    }
    const autostart = await raa(`${leiv.url}/api/autostart`, {
      metode: "POST",
      hoder: { cookie: `leiv_token=${leiv.token}`, "content-type": "application/json", origin: leiv.url },
      kropp: JSON.stringify({ pa: true }),
    });
    assert.equal(autostart.status, 401, "informasjonskapselen slår ikke på autostart");

    // Feil eller avkortede nøkler gir 401.
    for (const feil of ["", "x", okt.slice(1), `${okt}x`, okt.toUpperCase(), leiv.token.slice(0, 32)]) {
      if (feil === okt) continue;
      assert.equal(await status({ "x-leiv-token": feil }), 401, JSON.stringify(feil));
    }

    // Øktnøkkelen virker for arbeidsflatens egne kall, også endringer fra egen opprinnelse.
    assert.equal(await status({ "x-leiv-token": okt }, "/api/okter"), 200);
    const ny = await raa(`${leiv.url}/api/okter`, {
      metode: "POST",
      hoder: { "x-leiv-token": okt, origin: leiv.url, "sec-fetch-site": "same-origin", "content-type": "application/json" },
      kropp: JSON.stringify({ tittel: "Øktnøkkel" }),
    });
    assert.ok(ny.status < 400, `${ny.status} ${ny.tekst}`);
    // Andre lokale sider får fortsatt ikke sende endringer, selv med nøkkelen.
    const annen = await raa(`${leiv.url}/api/okter`, {
      metode: "POST",
      hoder: { "x-leiv-token": okt, origin: "http://localhost:3000", "content-type": "application/json" },
      kropp: "{}",
    });
    assert.equal(annen.status, 403);
    assert.equal(await status({ "x-leiv-token": okt, "sec-fetch-site": "same-site" }, "/api/okter"), 403);

    // Hendelsesstrømmen (fetch med hodet i grensesnittet) åpnes med øktnøkkelen.
    const strom = await new Promise<{ status: number; type: string; forste: string }>((resolve, reject) => {
      const r = http.get(`${leiv.url}/api/hendelser`, { headers: { "x-leiv-token": okt } }, (res) => {
        res.once("data", (d: Buffer) => {
          resolve({ status: res.statusCode ?? 0, type: String(res.headers["content-type"]), forste: d.toString("utf8") });
          r.destroy();
        });
      });
      r.on("error", reject);
    });
    assert.equal(strom.status, 200);
    assert.match(strom.type, /text\/event-stream/);
    assert.match(strom.forste, /^data: \{"type":"tilkoblet"/);
  } finally {
    await leiv.stopp();
  }
});

test("bare hovednøkkelen gir x-leiv-bevis, nye engangskoder og interne ruter", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  try {
    const { nokkel: okt } = await nyOktnokkel(leiv);
    const hoved = await raa(`${leiv.url}/api/leiv`, { hoder: { "x-leiv-token": leiv.token, "x-leiv-utfordring": "abc" } });
    assert.equal(hoved.status, 200);
    assert.equal(hoved.hoder["x-leiv-bevis"], tilgangsbevis(leiv.token, "abc"));
    const medOkt = await raa(`${leiv.url}/api/leiv`, { hoder: { "x-leiv-token": okt, "x-leiv-utfordring": "abc" } });
    assert.equal(medOkt.status, 200, "øktnøkkelen gir vanlig tilgang");
    assert.equal(medOkt.hoder["x-leiv-bevis"], undefined, "men ikke beviset");
    const medKapsel = await raa(`${leiv.url}/api/leiv`, { hoder: { cookie: `leiv_token=${leiv.token}`, "x-leiv-utfordring": "abc" } });
    assert.equal(medKapsel.status, 401);
    assert.equal(medKapsel.hoder["x-leiv-bevis"], undefined);

    const kode = await raa(`${leiv.url}/api/engangskode`, { metode: "POST", hoder: { "x-leiv-token": okt } });
    assert.equal(kode.status, 401, "en øktnøkkel kan ikke lage nye engangskoder");
    const kodeHoved = await raa(`${leiv.url}/api/engangskode`, { metode: "POST", hoder: { "x-leiv-token": leiv.token } });
    assert.equal(kodeHoved.status, 200);
    assert.match(JSON.parse(kodeHoved.tekst).kode, /^[A-Za-z0-9_-]{16,}$/);

    const intern = await raa(`${leiv.url}/api/intern/godkjenning`, {
      metode: "POST",
      hoder: { "x-leiv-token": okt, "content-type": "application/json" },
      kropp: JSON.stringify({ oktId: "x", verktoy: "Bash", input: {} }),
    });
    assert.equal(intern.status, 401, "interne ruter krever hovednøkkelen");
  } finally {
    await leiv.stopp();
  }
});

test("høyst 20 øktnøkler: den eldste går ut først, og nøklene gjelder bare for denne serveren", async () => {
  const port = await ledigPort();
  const leiv = await startServer({ port, planlegger: false });
  let siste = "";
  let forste = "";
  try {
    const nokler: string[] = [];
    for (let i = 0; i < 21; i++) nokler.push((await nyOktnokkel(leiv)).nokkel);
    assert.equal(new Set(nokler).size, 21);
    [forste] = nokler;
    siste = nokler[20];
    const status = async (n: string) => (await raa(`${leiv.url}/api/tilgang`, { hoder: { "x-leiv-token": n } })).status;
    assert.equal(await status(forste), 401, "den eldste er fjernet");
    assert.equal(await status(nokler[1]), 200);
    assert.equal(await status(siste), 200);
  } finally {
    await leiv.stopp();
  }
  // En ny server (ny oppstart) kjenner ikke øktnøklene fra den forrige.
  const igjen = await startServer({ port, planlegger: false });
  try {
    assert.equal((await raa(`${igjen.url}/api/tilgang`, { hoder: { "x-leiv-token": siste } })).status, 401);
  } finally {
    await igjen.stopp();
  }
});
