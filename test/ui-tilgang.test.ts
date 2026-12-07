/**
 * Tilgang uten informasjonskapsel i grensesnittet: øktnøkkelen fra /#okt=, hodet
 * x-leiv-token på alle kall mot /api, «Leiv må åpnes på nytt» ved 401, og den felles hendelsesstrømmen som erstatter
 * EventSource (ui/src/tilgang.ts, ui/src/hendelsestrom.ts, ui/src/api.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

/* ---------- Et lite nettlesermiljø før modulene lastes (de leser adressen når de lastes) ---------- */
const NOKKEL = "abcDEF0123456789_-xyzXYZ987654321";
const lager = new Map<string, string>();
const vinduslyttere = new Map<string, ((e: unknown) => void)[]>();
const erstattet: string[] = [];
const g = globalThis as Record<string, unknown>;
g.window = {
  addEventListener: (type: string, fn: (e: unknown) => void) => vinduslyttere.set(type, [...(vinduslyttere.get(type) ?? []), fn]),
  removeEventListener: () => {},
};
g.location = { hash: `#okt=${NOKKEL}`, pathname: "/", search: "" };
g.history = {
  state: null,
  replaceState: (_s: unknown, _t: string, url: string) => {
    erstattet.push(url);
    (g.location as { hash: string }).hash = url.includes("#") ? url.slice(url.indexOf("#")) : "";
  },
};
g.localStorage = {
  getItem: (k: string) => lager.get(k) ?? null,
  setItem: (k: string, v: string) => void lager.set(k, String(v)),
  removeItem: (k: string) => void lager.delete(k),
};
const sesjon = new Map<string, string>();
g.sessionStorage = {
  getItem: (k: string) => sesjon.get(k) ?? null,
  setItem: (k: string, v: string) => void sesjon.set(k, String(v)),
  removeItem: (k: string) => void sesjon.delete(k),
};

type Kall = { url: string; hoder: Headers; credentials?: RequestCredentials; signal?: AbortSignal | null };
const kall: Kall[] = [];
let svar: (url: string, init: RequestInit) => Response | Promise<Response> = () => new Response("{}", { status: 200 });
g.fetch = async (url: string, init: RequestInit = {}) => {
  kall.push({ url, hoder: new Headers(init.headers), credentials: init.credentials, signal: init.signal });
  return svar(url, init);
};

const tilgang = await import("../ui/src/tilgang.ts");
const strom = await import("../ui/src/hendelsestrom.ts");
const { api, kallApi } = await import("../ui/src/api.ts");

const vent = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function ventPa(sjekk: () => boolean, ms = 3000) {
  const slutt = Date.now() + ms;
  while (!sjekk()) {
    if (Date.now() > slutt) throw new Error("Tidsavbrudd");
    await vent(10);
  }
}

/** Et svar som strømmer server-sent events. Gir også en funksjon som skriver mer og en som avslutter. */
function sseSvar(start: string[] = []): { svar: Response; skriv: (t: string) => void; slutt: () => void } {
  let k!: ReadableStreamDefaultController<Uint8Array>;
  const kode = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      k = c;
      for (const t of start) c.enqueue(kode.encode(t));
    },
  });
  return {
    svar: new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }),
    skriv: (t) => k.enqueue(kode.encode(t)),
    slutt: () => k.close(),
  };
}

/* ---------- Nøkkelen fra adressen ---------- */

test("øktnøkkelen fra #okt= fjernes straks fra adressen, og lagres først når serveren godtar den", async () => {
  // Fjernet før App leser ruten, men ikke lagret eller brukt ennå.
  assert.deepEqual(erstattet, ["/"]);
  assert.equal((g.location as { hash: string }).hash, "");
  assert.equal(lager.get("leiv-okt"), undefined);
  assert.deepEqual(tilgang.tilgangshoder(), {});
  // Til serveren har svart, huskes den bare i dette vinduet (sjekkes til slutt, så testene under får riktig nøkkel).
  const iVinduet = sesjon.get(tilgang.SESJONSNOKKEL);
  // sjekkTilgang ved oppstart (main.tsx) spør med den nye nøkkelen. 200: den lagres og brukes.
  kall.length = 0;
  svar = () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  assert.deepEqual(await tilgang.sjekkTilgang(), { ok: true });
  assert.deepEqual(kall.map((k) => [k.url, k.hoder.get("x-leiv-token")]), [["/api/tilgang", NOKKEL]]);
  assert.equal(lager.get("leiv-okt"), NOKKEL);
  assert.deepEqual(tilgang.tilgangshoder(), { "x-leiv-token": NOKKEL });
  assert.equal(tilgang.harTilgang(), true);
  assert.equal(iVinduet, NOKKEL);
  assert.equal(sesjon.get(tilgang.SESJONSNOKKEL), undefined, "glemt i vinduet når serveren har godtatt den");
});

test("en oppdiktet #okt= (lenke i e-post eller modellsvar) erstatter ikke en nøkkel som virker", async () => {
  const FALSK = "A".repeat(32);
  // Serveren godtar bare nøkler den selv har gitt.
  let godtatt = new Set([NOKKEL]);
  svar = (url, init) => {
    const t = new Headers(init.headers).get("x-leiv-token") ?? "";
    return godtatt.has(t) ? new Response(JSON.stringify({ ok: true }), { status: 200 }) : new Response(JSON.stringify({ feil: "Mangler tilgang." }), { status: 401 });
  };
  erstattet.length = 0;
  (g.location as { hash: string }).hash = `#okt=${FALSK}`;
  tilgang.lesNokkelFraAdresse();
  // Fragmentet fjernes alltid, og den gamle nøkkelen gjelder til serveren har svart.
  assert.deepEqual(erstattet, ["/"]);
  assert.equal(lager.get("leiv-okt"), NOKKEL);
  assert.deepEqual(tilgang.tilgangshoder(), { "x-leiv-token": NOKKEL });
  kall.length = 0;
  assert.deepEqual(await tilgang.sjekkTilgang(), { ok: true });
  assert.deepEqual(kall.map((k) => k.hoder.get("x-leiv-token")), [FALSK, NOKKEL], "prøver den nye, og så den gamle");
  assert.equal(lager.get("leiv-okt"), NOKKEL);
  assert.deepEqual(tilgang.tilgangshoder(), { "x-leiv-token": NOKKEL });
  assert.equal(tilgang.utenTilgang(), null);

  // Også i #/side?okt=: ruten blir stående, nøkkelen avvises.
  (g.location as { hash: string }).hash = `#/innstillinger?okt=${FALSK}`;
  tilgang.lesNokkelFraAdresse();
  assert.equal((g.location as { hash: string }).hash, "#/innstillinger");
  assert.deepEqual(await tilgang.sjekkTilgang(), { ok: true });
  assert.equal(lager.get("leiv-okt"), NOKKEL);

  // En nøkkel serveren har gitt (Leiv åpnet på nytt med «leiv»), erstatter den gamle.
  const NY = "nyGYLDIG_0123456789-abcdefghijklmn";
  godtatt = new Set([NOKKEL, NY]);
  (g.location as { hash: string }).hash = `#okt=${NY}`;
  tilgang.lesNokkelFraAdresse();
  assert.deepEqual(await tilgang.sjekkTilgang(), { ok: true });
  assert.equal(lager.get("leiv-okt"), NY);
  assert.deepEqual(tilgang.tilgangshoder(), { "x-leiv-token": NY });

  // Tilbake til NOKKEL for testene under.
  (g.location as { hash: string }).hash = `#okt=${NOKKEL}`;
  tilgang.lesNokkelFraAdresse();
  assert.deepEqual(await tilgang.sjekkTilgang(), { ok: true });
  assert.equal(lager.get("leiv-okt"), NOKKEL);
});

test("svarer ikke serveren, brukes den nye nøkkelen fra adressen også når siden har en gammel, men den lagres ikke", async () => {
  // Den gamle nøkkelen er trolig fra før Leiv ble startet på nytt, og den nye kom nettopp fra Leiv.
  const NY = "B".repeat(32);
  svar = () => {
    throw new TypeError("Failed to fetch");
  };
  (g.location as { hash: string }).hash = `#okt=${NY}`;
  tilgang.lesNokkelFraAdresse();
  assert.deepEqual(await tilgang.sjekkTilgang(), { ok: "ukjent" });
  assert.equal(lager.get("leiv-okt"), NOKKEL, "den gamle ligger fortsatt lagret");
  assert.deepEqual(tilgang.tilgangshoder(), { "x-leiv-token": NY });
  const iVinduet = sesjon.get(tilgang.SESJONSNOKKEL);

  // Tilbake til NOKKEL for testene under.
  svar = () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  (g.location as { hash: string }).hash = `#okt=${NOKKEL}`;
  tilgang.lesNokkelFraAdresse();
  assert.deepEqual(await tilgang.sjekkTilgang(), { ok: true });
  assert.deepEqual(tilgang.tilgangshoder(), { "x-leiv-token": NOKKEL });
  assert.equal(iVinduet, NY, "den nye huskes i vinduet til serveren har svart");
});

/* ---------- Oppstarten: kall mot API-et mens tilgangen sjekkes ---------- */

const ok200 = () => new Response(JSON.stringify({ ok: true }), { status: 200 });
const mangler401 = () => new Response(JSON.stringify({ feil: "Mangler tilgang. Lukk Leiv og åpne appen på nytt." }), { status: 401 });

test("kall mot API-et venter til tilgangssjekken er ferdig, og sendes med den nye nøkkelen", async () => {
  // Som etter en omstart: den lagrede nøkkelen gjelder ikke lenger, og Leiv har gitt en ny i adressen. Vinduet får fokus
  // før GET /api/tilgang har svart, og tale.ts henter /api/tale/status.
  const NY = "nyEtterOmstart_0123456789-abcdefgh";
  let slipp!: () => void;
  const sluppet = new Promise<void>((r) => (slipp = r));
  svar = async (url, init) => {
    if (url === "/api/tilgang") {
      await sluppet;
      return ok200();
    }
    return new Headers(init.headers).get("x-leiv-token") === NY ? ok200() : mangler401();
  };
  const meldinger: string[] = [];
  const slutt = tilgang.vedUtenTilgang((m) => meldinger.push(m));
  kall.length = 0;
  (g.location as { hash: string }).hash = `#okt=${NY}`;
  tilgang.lesNokkelFraAdresse();
  const sjekk = tilgang.sjekkTilgang();
  const tale = api.hent("/tale/status");
  // GET /api/tilgang er selve sjekken og venter ikke.
  const direkte = kallApi("/tilgang");
  await vent(50);
  assert.deepEqual(kall.map((k) => k.url), ["/api/tilgang", "/api/tilgang"], "ingen andre kall før sjekken er ferdig");
  slipp();
  assert.deepEqual(await sjekk, { ok: true });
  assert.equal((await direkte).status, 200);
  assert.deepEqual(await tale, { ok: true });
  assert.deepEqual(kall[2].url, "/api/tale/status");
  assert.equal(kall[2].hoder.get("x-leiv-token"), NY);
  await vent(20);
  assert.deepEqual(meldinger, []);
  assert.equal(tilgang.utenTilgang(), null);
  slutt();

  // Tilbake til NOKKEL for testene under.
  svar = () => ok200();
  (g.location as { hash: string }).hash = `#okt=${NOKKEL}`;
  tilgang.lesNokkelFraAdresse();
  assert.deepEqual(await tilgang.sjekkTilgang(), { ok: true });
  assert.deepEqual(tilgang.tilgangshoder(), { "x-leiv-token": NOKKEL });
});

test("en 401 på et kall med en annen nøkkel enn den som gjelder, eller mens en ny nøkkel prøves, gir ikke «uten tilgang»", async () => {
  const meldinger: string[] = [];
  const slutt = tilgang.vedUtenTilgang((m) => meldinger.push(m));
  // Sendt uten nøkkel, eller med en gammel nøkkel fra før omstarten, mens siden nå har NOKKEL.
  assert.equal(tilgang.merkSvar(mangler401(), ""), false);
  assert.equal(tilgang.merkSvar(mangler401(), "gammelNOKKEL_0123456789-abcdefghij"), false);

  // Mens en nøkkel fra adressen prøves, avgjør sjekkTilgang.
  const NY = "D".repeat(32);
  let slipp!: () => void;
  const sluppet = new Promise<void>((r) => (slipp = r));
  svar = async () => {
    await sluppet;
    return ok200();
  };
  (g.location as { hash: string }).hash = `#okt=${NY}`;
  tilgang.lesNokkelFraAdresse();
  const sjekk = tilgang.sjekkTilgang();
  await vent(10);
  assert.equal(tilgang.merkSvar(mangler401(), NOKKEL), false, "mens den nye nøkkelen prøves");
  slipp();
  assert.deepEqual(await sjekk, { ok: true });
  assert.equal(tilgang.merkSvar(mangler401(), NOKKEL), false, "sendt før den nye nøkkelen ble tatt i bruk");
  await vent(20);
  assert.deepEqual(meldinger, []);

  // Med nøkkelen som gjelder, og ingen ny som prøves: tilgangen er borte.
  assert.equal(tilgang.merkSvar(mangler401(), NY), true);
  await ventPa(() => meldinger.length === 1);
  assert.equal(meldinger[0], "Mangler tilgang. Lukk Leiv og åpne appen på nytt.");
  slutt();

  // Tilbake til NOKKEL, uten tapt tilgang, for testene under.
  tilgang.nullstillTilgang();
  svar = () => ok200();
  (g.location as { hash: string }).hash = `#okt=${NOKKEL}`;
  tilgang.lesNokkelFraAdresse();
  assert.deepEqual(await tilgang.sjekkTilgang(), { ok: true });
  assert.equal(tilgang.utenTilgang(), null);
});

test("nøkkelen fra adressen som ble brukt uten svar fra serveren, lagres når serveren godtar den", async () => {
  const hash = (verdi: string) => {
    (g.location as { hash: string }).hash = `#okt=${verdi}`;
    tilgang.lesNokkelFraAdresse();
  };
  try {
    // Første GET /api/tilgang feiler (Leiv svarer ikke ennå), den neste får 200 med den samme nøkkelen.
    const NY = "nyUtenSvar_0123456789-abcdefghijk";
    let tilgangskall = 0;
    svar = (url) => {
      if (url === "/api/tilgang" && ++tilgangskall === 1) throw new TypeError("Failed to fetch");
      return ok200();
    };
    kall.length = 0;
    hash(NY);
    assert.deepEqual(await tilgang.sjekkTilgang(), { ok: true });
    assert.deepEqual(
      kall.map((k) => [k.url, k.hoder.get("x-leiv-token")]),
      [
        ["/api/tilgang", NY],
        ["/api/tilgang", NY],
      ],
    );
    assert.equal(lager.get("leiv-okt"), NY);
    assert.equal(sesjon.get(tilgang.SESJONSNOKKEL), undefined);

    // Svarer ikke serveren på noen av sjekkene, lagres nøkkelen når et kall mot API-et med den lykkes.
    const NY2 = "nyUtenSvar2_0123456789-abcdefghij";
    svar = (url) => {
      if (url === "/api/tilgang") throw new TypeError("Failed to fetch");
      return ok200();
    };
    hash(NY2);
    assert.deepEqual(await tilgang.sjekkTilgang(), { ok: "ukjent" });
    assert.equal(lager.get("leiv-okt"), NY, "ikke lagret før serveren har godtatt den");
    assert.equal(sesjon.get(tilgang.SESJONSNOKKEL), NY2);
    assert.deepEqual(await api.hent("/status"), { ok: true });
    assert.equal(lager.get("leiv-okt"), NY2);
    assert.equal(sesjon.get(tilgang.SESJONSNOKKEL), undefined);

    // Avviser serveren nøkkelen fra adressen når den svarer, brukes den lagrede nøkkelen.
    const FALSK = "E".repeat(32);
    tilgangskall = 0;
    svar = (url, init) => {
      if (url === "/api/tilgang" && ++tilgangskall === 1) throw new TypeError("Failed to fetch");
      return new Headers(init.headers).get("x-leiv-token") === NY2 ? ok200() : mangler401();
    };
    kall.length = 0;
    hash(FALSK);
    assert.deepEqual(await tilgang.sjekkTilgang(), { ok: true });
    assert.deepEqual(kall.map((k) => k.hoder.get("x-leiv-token")), [FALSK, FALSK, NY2], "prøver den nye på nytt, og så den lagrede");
    assert.equal(lager.get("leiv-okt"), NY2);
    assert.equal(sesjon.get(tilgang.SESJONSNOKKEL), undefined);
    assert.deepEqual(tilgang.tilgangshoder(), { "x-leiv-token": NY2 });
    assert.equal(tilgang.utenTilgang(), null);
  } finally {
    // Tilbake til NOKKEL for testene under.
    svar = () => ok200();
    hash(NOKKEL);
    assert.deepEqual(await tilgang.sjekkTilgang(), { ok: true });
    assert.equal(lager.get("leiv-okt"), NOKKEL);
  }
});

test("svarer ikke serveren på tilgangssjekken, gir siden opp etter tidsgrensen, og kall mot API-et venter ikke for alltid", async () => {
  assert.equal(tilgang.TIDSGRENSE_MS, 10_000);
  tilgang.settTidsgrense(50);
  // Forbindelsen er åpen, men GET /api/tilgang får ikke svar (før etter 2,5 s, så testene under ikke henger uten tidsgrensen).
  svar = (url, init) =>
    url === "/api/tilgang"
      ? new Promise<Response>((svarMed, avvis) => {
          const t = setTimeout(() => svarMed(ok200()), 2500);
          init.signal?.addEventListener(
            "abort",
            () => {
              clearTimeout(t);
              avvis(init.signal!.reason);
            },
            { once: true },
          );
        })
      : ok200();
  const innen = <T>(p: Promise<T>) => Promise.race([p, vent(1500).then(() => Promise.reject(new Error("venter fortsatt etter 1,5 s")))]);
  kall.length = 0;
  try {
    const sjekk = tilgang.sjekkTilgang();
    const status = api.hent("/status");
    assert.deepEqual(await innen(sjekk), { ok: "ukjent" });
    assert.deepEqual(await innen(status), { ok: true });
    assert.ok(kall[0].signal, "GET /api/tilgang har en tidsgrense");
    assert.deepEqual(
      kall.map((k) => [k.url, k.hoder.get("x-leiv-token")]),
      [
        ["/api/tilgang", NOKKEL],
        ["/api/status", NOKKEL],
      ],
    );
  } finally {
    tilgang.settTidsgrense();
  }
  svar = () => ok200();
});

test("tilgangssjekken starter når modulene lastes, før React, og Rot bruker det samme løftet", async () => {
  // Ventingen i tilgangKlar() avhenger av dette: den venter bare på sjekker som er startet. tale.ts kan kalle API-et før
  // den første effekten i React kjører.
  const fs = await import("node:fs");
  const path = await import("node:path");
  const kode = fs.readFileSync(path.join(import.meta.dirname, "..", "ui", "src", "main.tsx"), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.match(kode.trimStart(), /^import \{[^}]*\bsjekkTilgang\b[^}]*\} from "\.\/tilgang";/, "tilgang.ts er den første importen");
  // På modulnivå: i første kolonne, ikke inne i en funksjon eller i useEffect.
  const start = kode.search(/^const forsteSjekk = sjekkTilgang\(\);$/m);
  assert.ok(start > 0, "const forsteSjekk = sjekkTilgang(); på modulnivå i main.tsx");
  const rotStart = kode.indexOf("function Rot(");
  const rendring = kode.indexOf("createRoot(");
  assert.ok(rotStart > 0 && rendring > rotStart);
  assert.ok(start < rotStart && start < rendring, "sjekken starter før Rot og createRoot");
  const rot = kode.slice(rotStart, rendring);
  assert.match(rot, /void forsteSjekk\.then\(/, "Rot venter på det samme løftet");
  // Rot starter ingen egen sjekk ved oppstart. sjekkTilgang() brukes bare når en annen fane har fått en ny nøkkel.
  assert.equal(rot.match(/sjekkTilgang\(\)/g)?.length, 1);
  assert.match(rot, /vedNyNokkel\(\(\) => \{\s*void sjekkTilgang\(\)/);
});

test("«Fikk ikke kontakt med Leiv» er en side med main og h1, og «Prøv igjen» laster siden på nytt", async () => {
  // Etter «Prøv igjen» prøves nøkkelen fra adressen igjen (sessionStorage, testen nederst). axe: én main og én h1.
  const fs = await import("node:fs");
  const path = await import("node:path");
  const kode = fs.readFileSync(path.join(import.meta.dirname, "..", "ui", "src", "App.tsx"), "utf8");
  assert.match(
    kode,
    /<main className="tom-tilstand"[^>]*>\s*<Logo str=\{44\} \/>\s*(?:\{\/\*[^}]*\*\/\}\s*)?<h1[^>]*>Fikk ikke kontakt med Leiv<\/h1>\s*<button className="knapp" onClick=\{\(\) => location\.reload\(\)\}>Prøv igjen<\/button>\s*<\/main>/,
  );
});

test("tolkFragment finner nøkkelen og beholder resten av fragmentet", () => {
  assert.deepEqual(tilgang.tolkFragment("#okt=abcdefgh12"), { nokkel: "abcdefgh12", rest: "" });
  assert.deepEqual(tilgang.tolkFragment("#/innstillinger?okt=abcdefgh12"), { nokkel: "abcdefgh12", rest: "#/innstillinger" });
  assert.deepEqual(tilgang.tolkFragment("#okt=abcdefgh12&x=1"), { nokkel: "abcdefgh12", rest: "#x=1" });
  assert.deepEqual(tilgang.tolkFragment("#/samtale/1"), { rest: "#/samtale/1" });
  assert.deepEqual(tilgang.tolkFragment(""), { rest: "" });
  // Ugyldige tegn eller for kort: ingen nøkkel, men den fjernes likevel fra adressen.
  assert.deepEqual(tilgang.tolkFragment("#okt=<script>"), { nokkel: "", rest: "" });
  assert.deepEqual(tilgang.tolkFragment("#okt=kort"), { nokkel: "", rest: "" });
});

/* ---------- Alle kall mot /api får hodet, ingen informasjonskapsel ---------- */

test("api.hent, api.send og kallApi sender x-leiv-token og ingen informasjonskapsel", async () => {
  kall.length = 0;
  svar = () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  await api.hent("/status");
  await api.send("/konfig", { a: 1 });
  await api.slett("/okter/1");
  await kallApi("/tale", { method: "POST", headers: { "content-type": "audio/wav" }, body: "x" });
  assert.deepEqual(kall.map((k) => k.url), ["/api/status", "/api/konfig", "/api/okter/1", "/api/tale"]);
  for (const k of kall) {
    assert.equal(k.hoder.get("x-leiv-token"), NOKKEL, k.url);
    assert.equal(k.credentials, "omit", k.url);
  }
  assert.equal(kall[1].hoder.get("content-type"), "application/json");
  assert.equal(kall[3].hoder.get("content-type"), "audio/wav");
});

test("ingen kall mot /api i ui/src går utenom hodet (fetch, XMLHttpRequest og EventSource)", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const rot = path.join(import.meta.dirname, "..", "ui", "src");
  const filer = (fs.readdirSync(rot, { recursive: true }) as string[]).filter((f) => /\.(ts|tsx)$/.test(f));
  const lov = new Set(["api.ts", "tilgang.ts", "hendelsestrom.ts"]);
  for (const f of filer) {
    const kode = fs.readFileSync(path.join(rot, f), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(kode, /new EventSource\(/, `${f} bruker EventSource (kan ikke sende hodet)`);
    if (lov.has(f)) continue;
    assert.doesNotMatch(kode, /\bfetch\(\s*[`"']\/api/, `${f} kaller /api med fetch direkte (bruk kallApi)`);
    assert.doesNotMatch(kode, /new XMLHttpRequest\(/, `${f} bruker XMLHttpRequest (bruk api.lastOpp)`);
  }
});

test("401 fra API-et melder at tilgangen er borte, med serverens tekst", async () => {
  const meldinger: string[] = [];
  const slutt = tilgang.vedUtenTilgang((m) => meldinger.push(m));
  svar = () => new Response(JSON.stringify({ feil: "Mangler tilgang. Skriv «leiv» i en terminal for å åpne arbeidsflaten." }), { status: 401 });
  await assert.rejects(api.hent("/status"), /Mangler tilgang/);
  await ventPa(() => meldinger.length > 0);
  assert.equal(meldinger[0], "Mangler tilgang. Skriv «leiv» i en terminal for å åpne arbeidsflaten.");
  assert.equal(tilgang.utenTilgang(), meldinger[0]);
  slutt();
  // Andre feil er ikke tap av tilgang.
  meldinger.length = 0;
  const slutt2 = tilgang.vedUtenTilgang((m) => meldinger.push(m));
  svar = () => new Response(JSON.stringify({ feil: "Ugyldig opprinnelse." }), { status: 403 });
  await assert.rejects(api.hent("/status"), /Ugyldig opprinnelse/);
  await vent(20);
  assert.deepEqual(meldinger, []);
  slutt2();
});

test("sjekkTilgang: 200 er ok, 401 gir teksten, nettverksfeil er ukjent", async () => {
  kall.length = 0;
  svar = () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  assert.deepEqual(await tilgang.sjekkTilgang(), { ok: true });
  assert.equal(kall[0].url, "/api/tilgang");
  assert.equal(kall[0].hoder.get("x-leiv-token"), NOKKEL);
  svar = () => new Response(JSON.stringify({ feil: "Mangler tilgang. Lukk Leiv og åpne appen på nytt." }), { status: 401 });
  assert.deepEqual(await tilgang.sjekkTilgang(), { ok: false, melding: "Mangler tilgang. Lukk Leiv og åpne appen på nytt." });
  svar = () => {
    throw new TypeError("Failed to fetch");
  };
  assert.deepEqual(await tilgang.sjekkTilgang(), { ok: "ukjent" });
});

/* ---------- Tolking av server-sent events ---------- */

test("lagSseLeser tolker data, event, kommentarer og linjeslutt slik EventSource gjør", () => {
  const fikk: { event: string; data: string }[] = [];
  const mat = strom.lagSseLeser((h) => fikk.push(h));
  mat('data: {"type":"tilkoblet"}\n\n: hjerteslag\n\n');
  mat("event: annet\ndata: x\n\n");
  mat("data: linje1\ndata: linje2\n\n");
  // Delt midt i en linje og midt i \r\n.
  mat('data: {"a"');
  mat(':1}\r');
  mat("\n\r\n");
  mat("data:uten-mellomrom\n\n");
  mat("data: halv uten tom linje");
  assert.deepEqual(fikk, [
    { event: "message", data: '{"type":"tilkoblet"}' },
    { event: "annet", data: "x" },
    { event: "message", data: "linje1\nlinje2" },
    { event: "message", data: '{"a":1}' },
    { event: "message", data: "uten-mellomrom" },
  ]);
});

test("api.strom leser hendelsene fra et POST-svar med hodet", async () => {
  kall.length = 0;
  svar = () => sseSvar(['data: {"type":"tekst","tekst":"Hei"}\n\n', ": hjerteslag\n\n", 'data: {"type":"tenker","tekst":"hm"}\n\ndata: ikke json\n\n', 'data: {"type":"ferdig"}\n\n']).svar;
  const fikk: unknown[] = [];
  const s = api.strom("/okter/1/melding", { tekst: "x" }, (h) => fikk.push(h));
  await vent(30);
  // Strømmen er ikke lukket ennå, men alle hele hendelser er levert.
  assert.deepEqual(fikk, [{ type: "tekst", tekst: "Hei" }, { type: "tenker", tekst: "hm" }, { type: "ferdig" }]);
  assert.equal(kall[0].hoder.get("x-leiv-token"), NOKKEL);
  void s;
});

/* ---------- Den felles forbindelsen ---------- */

test("én forbindelse for alle lyttere, med hodet, og «tilkoblet» også for den som kommer sent", async () => {
  kall.length = 0;
  const aapne: ReturnType<typeof sseSvar>[] = [];
  svar = (url) => {
    assert.equal(url, "/api/hendelser");
    const s = sseSvar(['data: {"type":"tilkoblet"}\n\n']);
    aapne.push(s);
    return s.svar;
  };
  const a: unknown[] = [];
  const b: unknown[] = [];
  let tilkobletB = 0;
  const sluttA = strom.lyttPaHendelsestrom((d) => a.push(d));
  await ventPa(() => a.length === 1);
  const sluttB = strom.lyttPaHendelsestrom((d) => b.push(d), { tilkoblet: () => tilkobletB++ });
  await ventPa(() => tilkobletB === 1);
  aapne[0].skriv('data: {"type":"agenter_endret","id":"codex"}\n\n');
  await ventPa(() => b.length === 1);
  assert.deepEqual(a, [{ type: "tilkoblet" }, { type: "agenter_endret", id: "codex" }]);
  assert.deepEqual(b, [{ type: "agenter_endret", id: "codex" }]);
  assert.equal(kall.length, 1, "bare én forbindelse");
  assert.equal(kall[0].hoder.get("x-leiv-token"), NOKKEL);
  assert.equal(kall[0].credentials, "omit");

  // Brytes forbindelsen, kobles den til igjen etter 2 s, og «tilkoblet» kommer på nytt.
  aapne[0].slutt();
  await ventPa(() => kall.length === 2, 3500);
  await ventPa(() => tilkobletB === 2);
  assert.ok(strom.GJENOPPRETT_MS >= 2000);

  // Når siste lytter går, lukkes forbindelsen (etter et lite øyeblikk).
  sluttA();
  sluttB();
  assert.equal(strom.hendelsestromTilstand().lyttere, 0);
  await ventPa(() => !strom.hendelsestromTilstand().apen, 2000);
  assert.equal(kall[1].signal?.aborted, true);
});

test("401 på strømmen: ingen ny tilkobling før en ny nøkkel kommer fra en annen fane", async () => {
  kall.length = 0;
  svar = () => new Response(JSON.stringify({ feil: "Mangler tilgang." }), { status: 401 });
  const slutt = strom.lyttPaHendelsestrom(() => {});
  await ventPa(() => strom.hendelsestromTilstand().venterPaNokkel);
  await vent(2300);
  assert.equal(kall.length, 1, "prøver ikke igjen med samme nøkkel");

  // En verdi serveren ikke godtar (en annen fane skrev noe rart), tas ikke i bruk: ingen ny tilkobling.
  const falsk = "C".repeat(32);
  svar = (url) => (url === "/api/tilgang" ? new Response(JSON.stringify({ feil: "Mangler tilgang." }), { status: 401 }) : sseSvar(['data: {"type":"tilkoblet"}\n\n']).svar);
  for (const fn of vinduslyttere.get("storage") ?? []) fn({ key: "leiv-okt", newValue: falsk });
  await ventPa(() => kall.length === 2);
  assert.deepEqual([kall[1].url, kall[1].hoder.get("x-leiv-token")], ["/api/tilgang", falsk]);
  await vent(300);
  assert.equal(kall.length, 2, "kobler ikke til med en nøkkel serveren avviste");
  assert.deepEqual(tilgang.tilgangshoder(), { "x-leiv-token": NOKKEL });

  // Leiv åpnet på nytt i en annen fane: storage-hendelsen gir den nye nøkkelen. Den kontrolleres først.
  const ny = "nyNOKKEL_0123456789-abcdefghijklm";
  svar = (url) => (url === "/api/tilgang" ? new Response(JSON.stringify({ ok: true }), { status: 200 }) : sseSvar(['data: {"type":"tilkoblet"}\n\n']).svar);
  for (const fn of vinduslyttere.get("storage") ?? []) fn({ key: "leiv-okt", newValue: ny });
  await ventPa(() => kall.length === 4);
  assert.deepEqual([kall[2].url, kall[2].hoder.get("x-leiv-token")], ["/api/tilgang", ny]);
  assert.equal(kall[3].hoder.get("x-leiv-token"), ny);
  assert.deepEqual(tilgang.tilgangshoder(), { "x-leiv-token": ny });
  slutt();
});

test("401 på strømmen med en nøkkel som ikke gjelder lenger: kobler straks til igjen med den nye", async () => {
  await ventPa(() => !strom.hendelsestromTilstand().apen, 2000);
  const gammel = tilgang.tilgangshoder()["x-leiv-token"];
  const NY = "nyStrom_0123456789-abcdefghijklmnop";
  let slippStrom!: () => void;
  const strommen = new Promise<void>((r) => (slippStrom = r));
  kall.length = 0;
  svar = async (url, init) => {
    if (url === "/api/tilgang") return ok200();
    if (new Headers(init.headers).get("x-leiv-token") === gammel) {
      await strommen;
      return mangler401();
    }
    return sseSvar(['data: {"type":"tilkoblet"}\n\n']).svar;
  };
  const meldinger: string[] = [];
  const sluttMeld = tilgang.vedUtenTilgang((m) => meldinger.push(m));
  let tilkoblet = 0;
  const slutt = strom.lyttPaHendelsestrom(() => {}, { tilkoblet: () => tilkoblet++ });
  await ventPa(() => kall.length === 1);
  // Leiv gir en ny nøkkel mens strømmen ennå venter på svar med den gamle.
  (g.location as { hash: string }).hash = `#okt=${NY}`;
  tilgang.lesNokkelFraAdresse();
  assert.deepEqual(await tilgang.sjekkTilgang(), { ok: true });
  slippStrom();
  await ventPa(() => tilkoblet === 1, 1000);
  assert.deepEqual(
    kall.map((k) => [k.url, k.hoder.get("x-leiv-token")]),
    [
      ["/api/hendelser", gammel],
      ["/api/tilgang", NY],
      ["/api/hendelser", NY],
    ],
  );
  assert.equal(strom.hendelsestromTilstand().venterPaNokkel, false);
  assert.deepEqual(meldinger, []);
  sluttMeld();
  slutt();
});

test("uten nøkkel sendes ikke hodet (utviklingsmodus via Vite trenger det ikke)", async () => {
  tilgang.nullstillTilgang();
  kall.length = 0;
  svar = () => new Response("{}", { status: 200 });
  await api.hent("/status");
  assert.equal(kall[0].hoder.get("x-leiv-token"), null);
  assert.equal(tilgang.harTilgang(), false);
});

test("en ny lasting av siden prøver igjen nøkkelen fra adressen som serveren ikke svarte på", async () => {
  // Som «Prøv igjen» på «Fikk ikke kontakt med Leiv» (location.reload() i App.tsx): siden lastes på nytt uten #okt=, og en
  // gammel nøkkel fra før Leiv ble startet på nytt ligger lagret. Modulen lastes på nytt med en egen adresse.
  const GAMMEL = "gammelForOmstart_0123456789-abcdef";
  const NY = "nyForProvIgjen_0123456789-abcdefgh";
  const FALSK = "F".repeat(32);
  svar = (url, init) => (new Headers(init.headers).get("x-leiv-token") === NY ? ok200() : mangler401());
  const lyttere = [...(vinduslyttere.get("storage") ?? [])];
  const lastPaNytt = async (nr: number) => {
    (g.location as { hash: string }).hash = "";
    return (await import(`../ui/src/tilgang.ts?lasting=${nr}`)) as typeof tilgang;
  };
  try {
    lager.set("leiv-okt", GAMMEL);
    sesjon.set(tilgang.SESJONSNOKKEL, NY);
    kall.length = 0;
    const side = await lastPaNytt(1);
    assert.deepEqual(await side.sjekkTilgang(), { ok: true });
    assert.deepEqual(kall.map((k) => [k.url, k.hoder.get("x-leiv-token")]), [["/api/tilgang", NY]]);
    assert.equal(lager.get("leiv-okt"), NY);
    assert.equal(sesjon.get(tilgang.SESJONSNOKKEL), undefined);
    assert.deepEqual(side.tilgangshoder(), { "x-leiv-token": NY });

    // En nøkkel i vinduet som serveren avviser, erstatter ikke den lagrede, og den glemmes.
    sesjon.set(tilgang.SESJONSNOKKEL, FALSK);
    kall.length = 0;
    const side2 = await lastPaNytt(2);
    assert.deepEqual(await side2.sjekkTilgang(), { ok: true });
    assert.deepEqual(kall.map((k) => k.hoder.get("x-leiv-token")), [FALSK, NY]);
    assert.equal(lager.get("leiv-okt"), NY);
    assert.equal(sesjon.get(tilgang.SESJONSNOKKEL), undefined);
  } finally {
    vinduslyttere.set("storage", lyttere);
  }
});
