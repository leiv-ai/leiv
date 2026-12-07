/**
 * Brannmuren for visningsrammene i skrivebordsappen, som rene regler fra
 * app/regler.ts: `tillattAdresse` (webRequest), `rammeNavigeringTillatt` (will-frame-navigate), tillatelser bare for
 * hovedrammen, unntakene fra den døde mellomtjeneren, `bildeAvRammeRekt` og regelen for nye vinduer.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const { tillattAdresse, rammeNavigeringTillatt, tillattTillatelseFraRamme, mellomtjenerUnntak, bildeAvRammeRekt, erVisningsadresse, inniVisning } = await import("../app/regler.ts");
type Rammeledd = import("../app/regler.ts").Rammeledd;

const ADRESSE = "http://127.0.0.1:4790";
const VP = 51234;
const OPPSTART = path.resolve("/app/leiv/app/oppstart.html");

test("tillattAdresse: bare Leiv, visningstjeneren og det appen selv trenger", () => {
  const ja = [
    `${ADRESSE}/`,
    `${ADRESSE}/api/okter`,
    `http://vis.localhost:${VP}/vis/figur/x/y.vl.json`,
    `http://localhost:${VP}/vis/bib/chart.js`,
    `http://127.0.0.1:${VP}/vis/html/x/y.html`,
    "devtools://devtools/bundled/inspector.html",
    "chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html",
    "chrome://resources/x.js",
    "about:blank",
    "data:image/png;base64,AA",
    "blob:http://127.0.0.1:4790/abc",
    pathToFileURL(OPPSTART).href,
    pathToFileURL(path.resolve("/app/leiv/app/oppstart/nordlys.jpg")).href,
  ];
  for (const u of ja) assert.equal(tillattAdresse(u, ADRESSE, VP, OPPSTART), true, u);
  const nei = [
    "https://example.com/",
    "http://lekk.example.com/?d=1",
    "ws://127.0.0.1:4790/",
    "http://localhost:4790/",
    "http://127.0.0.1:11434/api/tags",
    `http://vis.localhost:${VP + 1}/vis/figur/x`,
    `http://vis.localhost:${VP}/api/okter`,
    `http://evil.localhost:${VP}/vis/figur/x`,
    `https://vis.localhost:${VP}/vis/figur/x`,
    pathToFileURL("/etc/passwd").href,
    pathToFileURL(path.resolve("/app/leiv/app/oppstart-annen.html")).href,
    pathToFileURL(path.resolve("/app/leiv/dist/cli.js")).href,
    "ftp://x/",
    "ikke en adresse",
  ];
  for (const u of nei) assert.equal(tillattAdresse(u, ADRESSE, VP, OPPSTART), false, u);
  assert.equal(tillattAdresse(`http://vis.localhost:${VP}/vis/figur/x`, ADRESSE, null, OPPSTART), false, "uten visningstjener");
});

test("rammeNavigeringTillatt: PDF og visningstjeneren, ikke noe annet", () => {
  for (const u of [`${ADRESSE}/api/fil/sig/rapport.pdf`, "chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/x", "chrome://pdf/x", "about:blank", "about:srcdoc", `http://vis.localhost:${VP}/vis/figur/x/y`]) {
    assert.equal(rammeNavigeringTillatt(u, ADRESSE, VP), true, u);
  }
  for (const u of [`${ADRESSE}/`, `${ADRESSE}/api/okter`, "https://example.com/", "about:config", "javascript:alert(1)", `http://nav.lekk.example.com/`, `http://vis.localhost:${VP}/`, "data:text/html,x"]) {
    assert.equal(rammeNavigeringTillatt(u, ADRESSE, VP), false, u);
  }
});

test("inniVisning: rammer under en visningsramme i alle nivåer, ikke visningsrammen selv eller Leivs egne rammer", () => {
  const ledd = (url: string, parent: Rammeledd | null = null): Rammeledd => ({ url, parent });
  const hoved = ledd(`${ADRESSE}/`);
  const vis = ledd(`http://vis.localhost:${VP}/vis/html/x/side.html`, hoved);
  const srcdoc = ledd("about:srcdoc", vis);
  const tom = ledd("about:blank", srcdoc);
  assert.equal(inniVisning(srcdoc, VP), true, "srcdoc-ramme i visningsrammen");
  assert.equal(inniVisning(tom, VP), true, "to nivåer ned");
  assert.equal(inniVisning(vis, VP), false, "visningsrammen selv har kjøretiden fra visningstjeneren");
  assert.equal(inniVisning(hoved, VP), false);
  assert.equal(inniVisning(ledd("chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html", ledd(`${ADRESSE}/api/fil/s/r.pdf`, hoved)), VP), false, "PDF-visningen");
  assert.equal(inniVisning(srcdoc, null), false, "uten visningstjener");
  assert.equal(inniVisning(null, VP), false);
  const borte = { url: "about:srcdoc", get parent(): Rammeledd | null { throw new Error("Render frame was disposed"); } };
  assert.equal(inniVisning(borte, VP), true, "kan treet ikke leses, får rammen kjøretiden");
  // En ramme inni en visningsramme navigerer aldri, heller ikke til adresser som ellers er lov.
  for (const u of ["about:srcdoc", "about:blank", `http://vis.localhost:${VP}/vis/html/x/side.html`, `${ADRESSE}/api/fil/s/r.pdf`]) {
    assert.equal(rammeNavigeringTillatt(u, ADRESSE, VP, srcdoc), false, u);
    assert.equal(rammeNavigeringTillatt(u, ADRESSE, VP, vis), true, `${u} (visningsrammen selv)`);
  }
});

test("tillatelser bare for hovedrammen med Leivs opprinnelse", () => {
  const t = (hovedramme: boolean | undefined, opprinnelse: string | undefined, tillatelse = "clipboard-sanitized-write") => tillattTillatelseFraRamme(tillatelse, { hovedramme, opprinnelse }, ADRESSE);
  assert.equal(t(true, `${ADRESSE}/`), true);
  assert.equal(t(true, ADRESSE), true);
  assert.equal(t(false, `${ADRESSE}/api/fil/x/y.svg`), false, "en ramme fra Leivs egen vert");
  assert.equal(t(undefined, ADRESSE), false);
  assert.equal(t(false, `http://vis.localhost:${VP}/vis/html/x`), false);
  assert.equal(t(true, `http://vis.localhost:${VP}/`), false);
  assert.equal(t(true, "http://localhost:4790/"), false);
  assert.equal(t(true, ADRESSE, "geolocation"), false);
  assert.equal(tillattTillatelseFraRamme("media", { hovedramme: true, opprinnelse: ADRESSE }, ADRESSE, ["audio"]), true);
  assert.equal(tillattTillatelseFraRamme("media", { hovedramme: true, opprinnelse: ADRESSE }, ADRESSE, ["video"]), false);
  assert.equal(tillattTillatelseFraRamme("media", { hovedramme: false, opprinnelse: ADRESSE }, ADRESSE, ["audio"]), false);
});

test("den døde mellomtjeneren unntar bare Leiv og visningstjeneren, og ikke loopback ellers", () => {
  assert.equal(mellomtjenerUnntak(4790, VP), `<-loopback>,127.0.0.1:4790,vis.localhost:${VP},localhost:${VP},127.0.0.1:${VP}`);
  assert.equal(mellomtjenerUnntak(4790, null), "<-loopback>,127.0.0.1:4790");
});

test("nye vinduer: visningstjeneren åpnes aldri", () => {
  assert.equal(erVisningsadresse(`http://vis.localhost:${VP}/vis/html/x/y.html`, VP), true);
  assert.equal(erVisningsadresse(`http://127.0.0.1:${VP}/vis/bib/d3.js`, VP), true);
  assert.equal(erVisningsadresse(`http://127.0.0.1:${VP}/annet`, VP), false);
  assert.equal(erVisningsadresse(`${ADRESSE}/`, VP), false);
});

test("bildeAvRammeRekt klemmer rektangelet inn i vinduets innhold", () => {
  const innhold = { bredde: 1280, hoyde: 860 };
  assert.deepEqual(bildeAvRammeRekt({ x: 10.6, y: 20.2, bredde: 300.4, hoyde: 200 }, innhold), { x: 10, y: 20, width: 301, height: 201 });
  assert.deepEqual(bildeAvRammeRekt({ x: -50, y: -10, bredde: 100, hoyde: 100 }, innhold), { x: 0, y: 0, width: 50, height: 90 });
  assert.deepEqual(bildeAvRammeRekt({ x: 1200, y: 800, bredde: 500, hoyde: 500 }, innhold), { x: 1200, y: 800, width: 80, height: 60 });
  assert.equal(bildeAvRammeRekt({ x: 2000, y: 0, bredde: 10, hoyde: 10 }, innhold), null);
  assert.equal(bildeAvRammeRekt({ x: "0", y: 0, bredde: 10, hoyde: 10 }, innhold), null);
  assert.equal(bildeAvRammeRekt({ x: 0, y: 0, bredde: Infinity, hoyde: 10 }, innhold), null);
  assert.equal(bildeAvRammeRekt({ x: 0, y: 0, bredde: 0, hoyde: 10 }, innhold), null);
  const stort = bildeAvRammeRekt({ x: 0, y: 0, bredde: 20_000, hoyde: 20_000 }, { bredde: 10_000, hoyde: 10_000 })!;
  assert.deepEqual([stort.width, stort.height], [8_000, 8_000]);
});
