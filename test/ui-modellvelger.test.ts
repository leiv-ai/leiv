/**
 * Modellvelgeren: aktiv rad holdes som nøkkel, ikke som indeks. Listen endres mens velgeren er
 * åpen (katalogen hentes på nytt ved åpning, en favoritt legger til en rad øverst), og da skal markeringen og Enter
 * fortsatt gjelde samme rad: den valgte modellen til brukeren flytter selv, ellers raden brukeren flyttet til.
 * Ren logikk (ui/src/komponenter/samtale/radvalg.ts) sammen med den ekte visningen (lagVisning i ui/src/modellkatalog.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Kroken i modellkatalog.ts henter med fetch mot /api. Testene styrer svaret.
let katalogsvar: () => Promise<Response> = async () => new Response("{}", { status: 200 });
(globalThis as Record<string, unknown>).fetch = () => katalogsvar();

const { FOLG_VALGT, aktivRad, radnokler, velgRadNr, startrad } = await import("../ui/src/komponenter/samtale/radvalg.ts");
const ui = await import("../ui/src/modellkatalog.ts");
type Tilbyder = import("../ui/src/modellkatalog.ts").Tilbyder;
type Katalogmodell = import("../ui/src/modellkatalog.ts").Katalogmodell;
type Modellkatalog = import("../ui/src/modellkatalog.ts").Modellkatalog;
type Aktivvalg = import("../ui/src/komponenter/samtale/radvalg.ts").Aktivvalg;

const tb = (id: Tilbyder["id"], type: Tilbyder["type"], tilgjengelig: boolean, ekstra: Partial<Tilbyder> = {}): Tilbyder => ({
  id, navn: id, under: "", type, ikon: "annen", lokal: type === "lokal", mottaker: "", tilgjengelig, handling: tilgjengelig ? null : "legg-til-nokkel", kilde: "fast", antall: 0, ...ekstra,
});
const km = (tilbyder: Tilbyder["id"], modell: string, ekstra: Partial<Katalogmodell> = {}): Katalogmodell => ({ nokkel: `${tilbyder}/${modell}`, tilbyder, modell, navn: modell, lab: "annen", verktoy: true, ...ekstra });

/** En typisk katalog: Mistral med nøkkel, Borealis og Qwen lokalt. */
function katalog(favoritter: string[] = []): Modellkatalog {
  return {
    tilbydere: [tb("claude-abonnement", "abonnement", false, { handling: "installer", agent: "claude-code" }), tb("mistral", "api", true), tb("borealis", "lokal", true), tb("ollama", "lokal", true)],
    modeller: [
      km("claude-abonnement", "opus", { anbefalt: true }),
      km("mistral", "mistral-small", { navn: "Mistral Small 4", modellId: "mistral" }),
      km("mistral", "mistral-medium", { navn: "Mistral Medium 3.5" }),
      km("borealis", "borealis-4b", { navn: "NB Borealis 4B", modellId: "borealis" }),
      km("ollama", "qwen3:1.7b", { navn: "Qwen3 1.7B", modellId: "qwen" }),
    ],
    favoritter,
    offentligeOppslag: true,
    nyIDager: 14,
    hentet: "",
  };
}

/** Listen slik Katalogliste ser den: rader og nøkler, og raden som er aktiv med et gitt valg. */
function liste(k: Modellkatalog, sok = "") {
  const v = ui.lagVisning(k, { sok, valgtModellId: undefined });
  const nokler = radnokler(v.deler);
  return {
    flat: v.flat,
    nokler,
    aktiv: (valg: Aktivvalg, valgt?: string) => v.flat[aktivRad(nokler, v.flat, valg, valgt)],
    indeks: (valg: Aktivvalg, valgt?: string) => aktivRad(nokler, v.flat, valg, valgt),
  };
}

test("radnokler: én entydig nøkkel per rad, med del, i samme rekkefølge som flat", () => {
  const l = liste(katalog(["ollama/qwen3:1.7b"]));
  assert.equal(l.nokler.length, l.flat.length);
  assert.equal(l.nokler[0], "f:ollama/qwen3:1.7b");
  assert.ok(l.nokler.includes("g:ollama/qwen3:1.7b"), "samme modell står også i gruppen, med egen nøkkel");
  assert.equal(new Set(l.nokler).size, l.nokler.length);
  // To egne endepunkter med samme modellnøkkel (fra en eldre server): nøklene er likevel entydige.
  const deler = [{ id: "api", grupper: [{ rader: [{ nokkel: "egendefinert/falsk" }, { nokkel: "egendefinert/falsk" }] }] }];
  assert.deepEqual(radnokler(deler), ["g:egendefinert/falsk", "g:egendefinert/falsk#2"]);
});

test("åpne → stjerne → Esc → åpne: aktiv rad er den valgte modellen, også når listen endres etter åpning", () => {
  // Velgeren åpnes med den gamle katalogen fra kroken (uten favoritten) ...
  const gammel = liste(katalog());
  assert.equal(gammel.aktiv(FOLG_VALGT, "borealis").modellId, "borealis");
  // ... og så kommer svaret fra oppdater() med Qwen som favoritt øverst. Alle radene flyttes ett hakk ned.
  const ny = liste(katalog(["ollama/qwen3:1.7b"]));
  assert.equal(ny.indeks(FOLG_VALGT, "borealis"), gammel.indeks(FOLG_VALGT, "borealis") + 1);
  assert.equal(ny.aktiv(FOLG_VALGT, "borealis").modellId, "borealis", "ikke raden over (Mistral, sky)");
  // Uten nøkkel: Qwen valgt, stjerne på Borealis. Enter må beholde Qwen.
  const b = liste(katalog(["borealis/borealis-4b"]));
  assert.equal(b.aktiv(FOLG_VALGT, "qwen").modellId, "qwen");
});

test("brukeren flytter selv: markeringen følger raden (nøkkelen) når listen endres", () => {
  const for_ = liste(katalog());
  const i = for_.flat.findIndex((m) => m.modellId === "borealis");
  const valg = velgRadNr(for_.nokler, i);
  assert.deepEqual(valg, { type: "rad", nokkel: "g:borealis/borealis-4b", indeks: i });
  const etter = liste(katalog(["claude-abonnement/opus"]));
  assert.equal(etter.indeks(valg, "qwen"), i + 1);
  assert.equal(etter.aktiv(valg, "qwen").modellId, "borealis", "ikke den valgte modellen og ikke raden over");
});

test("F på den aktive raden: markeringen blir stående på raden man trykket på", () => {
  // Qwen valgt og aktiv i gruppen. F gjør den til favoritt: Favoritter får en rad øverst.
  const for_ = liste(katalog());
  const i = for_.indeks(FOLG_VALGT, "qwen");
  const valg = velgRadNr(for_.nokler, i);
  const etter = liste(katalog(["ollama/qwen3:1.7b"]));
  const j = etter.indeks(valg, "qwen");
  assert.equal(etter.nokler[j], "g:ollama/qwen3:1.7b", "blir i gruppen, hopper ikke til Favoritter");
  assert.equal(j, i + 1);
  // F igjen på favorittraden fjerner den: markeringen går til samme modell i gruppen.
  const pa = etter.nokler.indexOf("f:ollama/qwen3:1.7b");
  const fjernet = liste(katalog());
  const k = fjernet.indeks(velgRadNr(etter.nokler, pa), "borealis");
  assert.equal(fjernet.nokler[k], "g:ollama/qwen3:1.7b");
});

test("en rad som er borte, gir raden på samme plass, innenfor listen", () => {
  const nokler = ["g:a", "g:b", "g:c"];
  const rader = [{}, {}, {}];
  assert.equal(aktivRad(nokler, rader, { type: "rad", nokkel: "g:x", indeks: 1 }, undefined), 1);
  assert.equal(aktivRad(nokler, rader, { type: "rad", nokkel: "g:x", indeks: 9 }, undefined), 2);
  assert.equal(aktivRad([], [], { type: "rad", nokkel: "g:x", indeks: 3 }, undefined), 0);
  assert.equal(aktivRad(nokler, rader, { type: "forste" }, "b"), 0);
  assert.deepEqual(velgRadNr(nokler, 7), FOLG_VALGT);
});

test("Enter velger alltid den markerte raden: samme indeks gir både markering og valg", () => {
  // Katalogliste regner ut én indeks per tegning og bruker den både til klassen «aktiv», aria-activedescendant og Enter.
  const kilde = fs.readFileSync(path.join(import.meta.dirname, "..", "ui", "src", "komponenter", "samtale", "ModellVelger.tsx"), "utf8");
  assert.match(kilde, /const aktiv = aktivRad\(radNokler, flat, aktivvalg, valgtModellId\);/);
  assert.match(kilde, /velgRad\(flat\[aktiv\]\)/);
  assert.match(kilde, /const erAktiv = i === aktiv;/);
  assert.doesNotMatch(kilde, /useState\(0\)/, "aktiv rad er ikke lenger en indeks i state");
  // Favoritten lagres også i det delte lageret, så neste åpning starter med riktig liste.
  assert.match(kilde, /meldFavoritter\(r\.favoritter\)/);
  // Mus som står stille over en rad som glir inn under den, tar ikke over markeringen.
  assert.match(kilde, /e\.movementX \|\| e\.movementY/);
  // Stjernen i Favoritter forsvinner med raden: fokus går til listen, så Esc virker.
  assert.match(kilde, /liste\.current\?\.focus\(\);\n {4}\}\);/);
});

test("startrad er uendret: valgt modell, ellers første rad", () => {
  assert.equal(startrad([{ modellId: "a" }, { modellId: "b" }], "b"), 1);
  assert.equal(startrad([{ modellId: "a" }], "x"), 0);
});

test("meldFavoritter: en henting som startet før endringen, gir ikke de gamle favorittene tilbake", async () => {
  ui.settModellkatalog(katalog());
  let slipp!: () => void;
  katalogsvar = () => new Promise<Response>((r) => (slipp = () => r(new Response(JSON.stringify(katalog()), { status: 200 }))));
  const henting = ui.oppdaterModellkatalog();
  await new Promise((r) => setTimeout(r, 5));
  ui.meldFavoritter(["ollama/qwen3:1.7b"]);
  assert.deepEqual(ui.lagretModellkatalog()?.favoritter, ["ollama/qwen3:1.7b"]);
  slipp();
  await henting;
  assert.deepEqual(ui.lagretModellkatalog()?.favoritter, ["ollama/qwen3:1.7b"], "det gamle svaret overskriver ikke stjernen");
  // En henting som starter etter endringen, gir det serveren har.
  katalogsvar = async () => new Response(JSON.stringify(katalog(["borealis/borealis-4b"])), { status: 200 });
  await ui.oppdaterModellkatalog();
  assert.deepEqual(ui.lagretModellkatalog()?.favoritter, ["borealis/borealis-4b"]);
});
