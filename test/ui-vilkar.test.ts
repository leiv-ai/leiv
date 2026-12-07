/**
 * Brukervilkårene i grensesnittet (ui/src/vilkar.ts, ui/src/sider/Vilkar.tsx, ui/src/api.ts, App.tsx og Innstillinger):
 * reglene for knappen og feilkodene, at vilkårssiden kommer før veiviseren, at et kall som avvises med koden «vilkar»
 * får App til å hente status på nytt, at POST sender versjonen, og raden under Innstillinger › Om Leiv.
 * Selve siden prøves i en ekte nettleser i ui-vilkar-nettleser.test.ts.
 */
import * as React from "react";
import { register } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

/* ---------- Et lite nettlesermiljø før modulene lastes ---------- */
const g = globalThis as Record<string, unknown>;
g.React = React;
g.window = new EventTarget();
g.location = { hash: "#/", pathname: "/", search: "" };
const lager = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k) };
};
g.localStorage = lager();
g.sessionStorage = lager();

type Kall = { url: string; metode: string; kropp: string };
const kall: Kall[] = [];
let svar: (url: string, init: RequestInit) => Response = () => new Response("{}", { status: 200 });
g.fetch = async (url: string, init: RequestInit = {}) => {
  kall.push({ url, metode: init.method ?? "GET", kropp: typeof init.body === "string" ? init.body : "" });
  return svar(url, init);
};

// Sidene importerer .svg og .css (Vite). I Node blir de tomme strenger.
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const vilkar = await import("../ui/src/vilkar.ts");
const { api, vilkarApi, Apifeil } = await import("../ui/src/api.ts");
const { Vilkar } = await import("../ui/src/sider/Vilkar.tsx");

const rot = path.resolve(import.meta.dirname, "..");
const les = (f: string) => fs.readFileSync(path.join(rot, f), "utf8");
const ren = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const vent = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ---------- Reglene ---------- */

test("«Godta og fortsett» er låst til boksen er krysset av, teksten er hentet og ingen lagring pågår", () => {
  assert.equal(vilkar.kanGodta({ avkrysset: false, versjon: "2026-12-05", sender: false }), false, "boksen er ikke krysset av");
  assert.equal(vilkar.kanGodta({ avkrysset: true, versjon: undefined, sender: false }), false, "teksten er ikke hentet");
  assert.equal(vilkar.kanGodta({ avkrysset: true, versjon: "2026-12-05", sender: true }), false, "lagrer allerede");
  assert.equal(vilkar.kanGodta({ avkrysset: true, versjon: "2026-12-05", sender: false }), true);
});

test("vilkarGodtatt: uten status ikke ennå, med status etter feltet, og en server uten vilkår krever ingenting", () => {
  assert.equal(vilkar.vilkarGodtatt(null), false);
  assert.equal(vilkar.vilkarGodtatt(undefined), false);
  assert.equal(vilkar.vilkarGodtatt({ vilkar: { versjon: "2026-12-05", godtatt: false } }), false);
  assert.equal(vilkar.vilkarGodtatt({ vilkar: { versjon: "2026-12-05", godtatt: true } }), true);
  assert.equal(vilkar.vilkarGodtatt({}), true);
});

test("feilkodene: 403 «vilkar» og 409 «vilkar-versjon», ikke andre", () => {
  assert.equal(vilkar.erVilkarsvar(403, { feil: "x", kode: "vilkar" }), true);
  assert.equal(vilkar.erVilkarsvar(403, { feil: "x", kode: "annet" }), false);
  assert.equal(vilkar.erVilkarsvar(401, { kode: "vilkar" }), false);
  assert.equal(vilkar.erVilkarsvar(403, null), false);
  assert.equal(vilkar.erNyVersjon(new Apifeil("Vilkårene er endret. Les dem på nytt.", 409, { kode: "vilkar-versjon" })), true);
  assert.equal(vilkar.erNyVersjon(new Apifeil("Opptatt", 409, { kode: "utilgjengelig" })), false);
  assert.equal(vilkar.erNyVersjon(new Error("x")), false);
  assert.equal(vilkar.erNyVersjon(null), false);
});

test("overskriften i BRUKERVILKAR.md tas bort (siden har den selv), resten står", () => {
  const tekst = les("BRUKERVILKAR.md");
  assert.match(tekst, /^# Brukervilkår for Leiv\n/);
  const uten = vilkar.utenTittel(tekst);
  assert.doesNotMatch(uten, /^# /m, "ingen overskrift på første nivå igjen");
  assert.ok(uten.startsWith("Gjelder fra"));
  assert.equal(vilkar.utenTittel("## 1. Hvem vi er\nTekst"), "## 1. Hvem vi er\nTekst", "andre overskrifter står");
});

test("datoen i Innstillinger: «Godtatt 5. desember 2026.», og ingenting uten gyldig dato", () => {
  assert.equal(vilkar.godtattTekst("2026-12-05T10:00:00.000Z"), "Godtatt 5. desember 2026.");
  assert.equal(vilkar.godtattTekst(undefined), "");
  assert.equal(vilkar.godtattTekst("ikke en dato"), "");
});

/* ---------- Kallene ---------- */

test("vilkarApi: GET og POST /api/vilkar, og POST sender versjonen siden viste", async () => {
  kall.length = 0;
  svar = (_u, init) => json({ versjon: "2026-12-05", tekst: "# T\nx", godtatt: init.method === "POST", ...(init.method === "POST" ? { godtattDato: "2026-12-05T10:00:00.000Z" } : {}) });
  const hentet = await vilkarApi.hent();
  assert.equal(hentet.versjon, "2026-12-05");
  const godtatt = await vilkarApi.godta(hentet.versjon);
  assert.equal(godtatt.godtatt, true);
  assert.deepEqual(kall.map((k) => [k.metode, k.url]), [["GET", "/api/vilkar"], ["POST", "/api/vilkar"]]);
  assert.deepEqual(JSON.parse(kall[1].kropp), { versjon: "2026-12-05" });
});

test("409 fra POST /api/vilkar blir en Apifeil som erNyVersjon kjenner igjen", async () => {
  svar = () => json({ feil: "Vilkårene er endret. Les dem på nytt.", kode: "vilkar-versjon" }, 409);
  const feil = await vilkarApi.godta("2026-01-01").then(() => null, (e: unknown) => e);
  assert.ok(feil instanceof Apifeil);
  assert.equal((feil as Error).message, "Vilkårene er endret. Les dem på nytt.");
  assert.equal(vilkar.erNyVersjon(feil), true);
});

test("et kall som avvises med koden «vilkar», melder fra til App (én gang for mange samtidige), andre 403 gjør det ikke", async () => {
  let meldt = 0;
  const slutt = vilkar.lyttPaVilkar(() => meldt++);
  try {
    svar = () => json({ feil: "Du må godta brukervilkårene for Leiv før du kan bruke Leiv.", kode: "vilkar" }, 403);
    await assert.rejects(api.hent("/okter"), /brukervilkårene/);
    await Promise.allSettled([api.hent("/prosjekter"), api.send("/konfig", {}), api.slett("/okter/1")]);
    await vent(20);
    assert.equal(meldt, 1, "mange avviste kall gir én melding");

    // Kallet som avvises, kan fortsatt lese svaret selv (kopien leses for meldingen).
    await vent(1100);
    const { kallApi } = await import("../ui/src/api.ts");
    const r = await kallApi("/tale/status");
    assert.equal(((await r.json()) as { kode: string }).kode, "vilkar");
    await vent(20);
    assert.equal(meldt, 2);

    await vent(1100);
    svar = () => json({ feil: "Ingen tilgang til mappen.", kode: "sperret" }, 403);
    await assert.rejects(api.hent("/filer"));
    await vent(20);
    assert.equal(meldt, 2, "en annen 403 viser ikke vilkårssiden");
  } finally {
    slutt();
  }
});

test("App.tsx: vilkårssiden står før veiviseren og introduksjonen, og koden «vilkar» henter status på nytt", () => {
  const app = les("ui/src/App.tsx");
  const sperre = app.indexOf("if (!vilkarOk) {");
  const veiviser = app.indexOf("if (!status.konfig.oppsettFullfort || lesIntroduksjon)");
  const intro = app.indexOf("const lesIntroduksjon =");
  assert.ok(sperre > 0 && veiviser > 0 && intro > 0);
  assert.ok(sperre < intro && sperre < veiviser, "sperren står før Veiviser-sjekken");
  assert.ok(app.indexOf("if (!status) {") < sperre, "men etter at status er hentet");
  assert.match(app, /if \(!vilkarOk\) \{\s*return \(\s*<Suspense fallback=\{<Laster mork \/>\}>\s*<Vilkar modus="godta" status=\{status\} oppdater=\{oppdaterStatus\} \/>/);
  assert.match(app, /const vilkarOk = vilkarGodtatt\(status\);/);
  assert.match(app, /lazy\(\(\) => import\("\.\/sider\/Vilkar"\)/, "siden lastes først når den trengs");
  assert.match(app, /lyttPaVilkar\(\(\) => void oppdaterStatus\(\)\)/);
  // Samtaler og prosjekter hentes ikke før vilkårene er godtatt (serveren avviser dem), heller ikke hvert fjerde sekund.
  assert.match(app, /useEffect\(\(\) => \{\s*if \(!vilkarOk\) return;\s*void oppdaterOkter\(\);\s*void oppdaterProsjekter\(\);\s*const t = setInterval\(\(\) => void oppdaterOkter\(\), 4000\);/);
  assert.doesNotMatch(app, /void oppdaterStatus\(\);\s*void oppdaterOkter\(\);/, "samtalene hentes ikke sammen med status ved oppstart");
});

test("api.ts: kallApi og opplastingen sjekker koden «vilkar» på samme sted for alle kall", () => {
  const kode = les("ui/src/api.ts");
  assert.match(kode, /merkSvar\(r, tilgang\[TILGANGSHODE\] \?\? ""\);\s*merkVilkar\(r\);\s*return r;/);
  assert.match(kode, /if \(erVilkarsvar\(xhr\.status, data\)\) meldVilkar\(\);/);
  assert.match(kode, /vilkar\?: \{ versjon: string; godtatt: boolean \};/, "status.vilkar");
});

/* ---------- Siden (før teksten er hentet) og raden i Innstillinger ---------- */

const STATUS = (oppsettFullfort: boolean) => ({ konfig: { oppsettFullfort }, vilkar: { versjon: "2026-12-05", godtatt: false } }) as never;
const side = (oppsettFullfort: boolean) => renderToStaticMarkup(React.createElement(Vilkar, { modus: "godta", status: STATUS(oppsettFullfort), oppdater: async () => {} }));

test("vilkårssiden: overskriften, avkrysningen med etikett og knappen, som er låst", () => {
  const html = side(false);
  assert.match(html, /<h1 tabindex="-1">Brukervilkår for Leiv<\/h1>/);
  assert.match(html, /<span class="vv-topp-merke" aria-label="Leiv" role="img">/, "Leiv-logoen øverst");
  assert.match(html, /<label class="vk-avkryss"><input type="checkbox" disabled=""\/><span>Jeg har lest vilkårene, godtar dem og er 18 år eller eldre\.<\/span><\/label>/);
  assert.match(html, /<button type="submit" class="knapp primar" disabled="">Godta og fortsett<\/button>/);
  assert.match(html, /<p class="vk-uten">Leiv kan ikke brukes uten at du godtar vilkårene\.<\/p>/);
  assert.match(html, /aria-busy="true"><p>Henter vilkårene …<\/p>/);
  assert.doesNotMatch(html, /Vilkårene er nye eller endret/, "nye brukere får ikke linjen om endrede vilkår");
  assert.equal(html.match(/<h1/g)?.length, 1);
  assert.equal(html.match(/<main/g)?.length, 1);
});

test("vilkårssiden: har brukeren fullført oppsettet før, står linjen om nye eller endrede vilkår øverst", () => {
  const html = side(true);
  assert.match(html, /<\/h1><p class="vv-setning">Vilkårene er nye eller endret\. Les dem og godta dem for å fortsette\.<\/p>/);
});

test("Vilkar.tsx: knappen følger kanGodta, POST sender versjonen siden viste, og 409 henter teksten på nytt med en melding", () => {
  const kode = les("ui/src/sider/Vilkar.tsx");
  assert.match(kode, /const klar = kanGodta\(\{ avkrysset, versjon: svar\?\.versjon, sender \}\);/);
  assert.match(kode, /disabled=\{!klar\}/);
  assert.match(kode, /await vilkarApi\.godta\(svar\.versjon\);\s*await oppdater\(\);/);
  assert.match(kode, /if \(erNyVersjon\(e\)\) \{\s*settAvkrysset\(false\);\s*settMelding\(T\.nyVersjon\);\s*await hent\(\);/);
  assert.match(kode, /role="region" aria-label=\{T\.tekstomrade\} tabIndex=\{0\}/, "området kan få fokus og rulles med tastaturet");
  assert.match(kode, /<Markdown tekst=\{utenTittel\(svar\.tekst\)\} \/>/, "Markdown-komponenten (markdownTilHtml) som ellers i appen");
  assert.match(kode, /tittel\.current\?\.focus\(\{ preventScroll: true \}\)/, "fokus på overskriften når siden vises");
});

test("Innstillinger › Om Leiv: raden «Brukervilkår» med datoen og «Les vilkårene», som viser teksten uten avkrysning", () => {
  const kode = les("ui/src/sider/Innstillinger.tsx");
  const om = /"om": \(([\s\S]*?)\n    \),\n  \};/.exec(kode)?.[1] ?? "";
  assert.match(om, /<Vilkarrad \/>/);
  assert.match(kode, /function Vilkarrad\(\) \{[\s\S]*?const godtatt = godtattTekst\(svar\?\.godtattDato\);[\s\S]*?<Rad navn=\{VILKARTEKSTER\.rad\} beskrivelse=\{godtatt \|\| undefined\}>[\s\S]*?\{VILKARTEKSTER\.les\}[\s\S]*?\{les && <Vilkar modus="les" lukk=\{\(\) => settLes\(false\)\} \/>\}/);
  assert.equal(vilkar.VILKARTEKSTER.rad, "Brukervilkår");
  assert.equal(vilkar.VILKARTEKSTER.les, "Les vilkårene");
  // «Kjør hele oppsettet» rører ikke godkjenningen.
  assert.match(kode, /onClick=\{\(\) => lagre\(\{ oppsettFullfort: false \}\)\}/);

  const html = renderToStaticMarkup(React.createElement(Vilkar, { modus: "les", lukk: () => {} }));
  assert.match(html, /role="dialog"/);
  assert.match(ren(html), /Brukervilkår for Leiv/);
  assert.doesNotMatch(html, /type="checkbox"/, "ingen avkrysning i lesevisningen");
  assert.doesNotMatch(html, /Godta og fortsett/);
  assert.match(html, />Lukk<\/button>/);
});
