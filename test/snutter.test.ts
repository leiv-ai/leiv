/**
 * Filmene i kurset (kurs/snutter/*.json):
 * - hver snutt validerer uten feil med valider() fra ui/src/snutt/format.ts, og id-en er filnavnet
 * - hver ```snutt-id i modulene finnes, og hver snutt brukes nøyaktig én gang
 * - `kontrollert` er fylt ut (dato, Leiv-versjon eller commit, og hvem)
 * - verktøylinjer og godkjenninger får tekst fra stegtekst.ts, ikke «Brukte <navn>» eller «Bruke <navn>?»
 * Det er 49 filmer: 2 i de fleste modulene, 1 i «Modeller og styrke» og 4 i de omfattende.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

process.env.LEIV_HJEM = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-snutter-"));
delete process.env.LEIV_PAKKEROT;

const { snuttIder, MODUL_ID } = await import("../src/innhold.ts");

const rot = path.resolve(import.meta.dirname, "..");
const kursmappe = path.join(rot, "kurs");
const snuttmappe = path.join(kursmappe, "snutter");
const sporfil = JSON.parse(fs.readFileSync(path.join(kursmappe, "spor.json"), "utf8")) as { spor: { moduler: string[] }[] };
const modulIder = [...new Set(sporfil.spor.flatMap((s) => s.moduler))];

/** Alle snuttene på disk: id → innhold. */
const snuttfiler = fs.existsSync(snuttmappe) ? fs.readdirSync(snuttmappe).filter((f) => f.endsWith(".json")).sort() : [];
const snutter = new Map(snuttfiler.map((f) => [f.slice(0, -5), fs.readFileSync(path.join(snuttmappe, f), "utf8")]));

/** Filmblokkene i hver modul som står i et spor. */
const blokker = new Map<string, string[]>();
for (const id of modulIder) {
  const fil = path.join(kursmappe, `${id}.md`);
  if (fs.existsSync(fil)) blokker.set(id, snuttIder(fs.readFileSync(fil, "utf8")));
}

/** Modulen må finnes for å kunne importeres; ellers feiler testen med en forklaring. */
async function importer<T>(sti: string, eier: string): Promise<T> {
  const fil = path.join(rot, sti);
  assert.ok(fs.existsSync(fil), `${sti} finnes ikke ennå (${eier})`);
  return (await import(pathToFileURL(fil).href)) as T;
}

type Melding = { sti: string; tekst: string };
type Format = {
  valider: (snutt: unknown, valg?: { filnavn?: string; bytes?: number }) => { feil: Melding[]; advarsler: Melding[] };
  tolkVerktoynavn: (navn: string) => { navn: string; kobling?: string };
};

/** Går gjennom alle objekter i snutten (også i lister og grupper). */
function hvert(v: unknown, f: (o: Record<string, unknown>) => void): void {
  if (Array.isArray(v)) v.forEach((x) => hvert(x, f));
  else if (v && typeof v === "object") {
    f(v as Record<string, unknown>);
    for (const x of Object.values(v)) if (x && typeof x === "object") hvert(x, f);
  }
}

test("det finnes 49 filmer i kurs/snutter", () => {
  assert.equal(snutter.size, 49, `fant ${snutter.size}: ${[...snutter.keys()].join(", ")}`);
});

test("hver film validerer uten feil, og id-en er filnavnet", async () => {
  const { valider } = await importer<Format>("ui/src/snutt/format.ts", "snuttformatet");
  const feil: string[] = [];
  for (const [id, json] of snutter) {
    let data: { id?: unknown; format?: unknown };
    try {
      data = JSON.parse(json);
    } catch (e) {
      feil.push(`${id}: ikke gyldig JSON (${(e as Error).message})`);
      continue;
    }
    if (data.id !== id) feil.push(`${id}: id-en er «${String(data.id)}»`);
    if (data.format !== 1) feil.push(`${id}: format er ikke 1`);
    const r = valider(json, { filnavn: `${id}.json`, bytes: Buffer.byteLength(json) });
    for (const m of r.feil) feil.push(`${id}: ${m.sti ? `${m.sti}: ` : ""}${m.tekst}`);
  }
  assert.deepEqual(feil, []);
});

test("hver filmblokk i modulene viser til en film som finnes", () => {
  const mangler: string[] = [];
  for (const [modul, ider] of blokker) for (const id of ider) if (!snutter.has(id)) mangler.push(`${modul}: ${id}`);
  assert.deepEqual(mangler, []);
  assert.equal(blokker.size, modulIder.length, "alle modulene i spor.json finnes");
});

test("hver film brukes nøyaktig én gang", () => {
  const bruk = new Map<string, string[]>();
  // Alle modulfiler, også de som ikke står i et spor: en film skal ikke stå to steder.
  for (const f of fs.readdirSync(kursmappe).filter((f) => f.endsWith(".md") && MODUL_ID.test(f.slice(0, -3)))) {
    for (const id of snuttIder(fs.readFileSync(path.join(kursmappe, f), "utf8"))) bruk.set(id, [...(bruk.get(id) ?? []), f.slice(0, -3)]);
  }
  const ubrukt = [...snutter.keys()].filter((id) => !bruk.has(id));
  const flere = [...bruk].filter(([, m]) => m.length > 1).map(([id, m]) => `${id}: ${m.join(", ")}`);
  assert.deepEqual(ubrukt, [], "filmer som ingen modul bruker");
  assert.deepEqual(flere, [], "filmer som står i flere moduler");
});

test("hver film er kontrollert: dato, Leiv-versjon og hvem", () => {
  const mangler: string[] = [];
  for (const [id, json] of snutter) {
    let k: { dato?: unknown; leiv?: unknown; av?: unknown } | undefined;
    try {
      k = (JSON.parse(json) as { kontrollert?: typeof k }).kontrollert;
    } catch {
      continue; // dekkes av valideringstesten
    }
    const ok =
      k &&
      typeof k.dato === "string" && /^\d{4}-\d{2}-\d{2}/.test(k.dato) && !Number.isNaN(Date.parse(k.dato)) &&
      typeof k.leiv === "string" && k.leiv.trim() &&
      typeof k.av === "string" && k.av.trim();
    if (!ok) mangler.push(id);
  }
  assert.deepEqual(mangler, [], "uten «kontrollert»");
});

test("verktøylinjer og godkjenninger får tekst fra stegtekst.ts", async () => {
  type Stegtekst = { ferdig: string; objekt?: string };
  type Handling = { setning: string };
  const st = await importer<{
    beskriv?: (steg: { navn: string; input: Record<string, unknown>; resultat?: string }) => Stegtekst;
    handling?: (g: { navn: string; input: Record<string, unknown>; beskrivelse?: string }, arbeidsmappe?: string) => Handling;
  }>("ui/src/komponenter/samtale/stegtekst.ts", "stegteksten");
  const { tolkVerktoynavn } = await importer<Format>("ui/src/snutt/format.ts", "snuttformatet");
  assert.equal(typeof st.beskriv, "function", "stegtekst.ts eksporterer beskriv()");
  assert.equal(typeof st.handling, "function", "stegtekst.ts eksporterer handling()");

  /** Feltene i snutten slik appen får dem fra verktøyet. */
  const input = (o: Record<string, unknown>) => ({
    ...(o.fil ? { sti: o.fil } : {}),
    ...(o.kommando ? { kommando: o.kommando } : {}),
    ...(o.ferdighet ? { navn: o.ferdighet } : {}),
    ...(o.lov ? { lov: o.lov } : {}),
    ...(o.paragraf ? { paragraf: o.paragraf } : {}),
    ...(o.mottaker ? { til: o.mottaker } : {}),
  });

  const avvik: string[] = [];
  let antall = 0;
  for (const [id, json] of snutter) {
    let data: unknown;
    try {
      data = JSON.parse(json);
    } catch {
      continue;
    }
    hvert(data, (o) => {
      if (o.type === "verktoy" && Array.isArray(o.steg)) {
        // Sammenfoldet («✓ Brukte 2 verktøy ›») vises ikke stegteksten. Utfoldet må hvert steg ha en norsk tekst.
        const utfoldet = o.utfoldet !== undefined && o.utfoldet !== false;
        for (const s of o.steg as Record<string, unknown>[]) {
          antall++;
          const navn = String(s.verktoy ?? "");
          const b = st.beskriv!({ navn, input: input(s), resultat: "ok" });
          if (b.ferdig !== "Brukte") continue;
          // «Brukte <navn>» er bare greit for et koblingsverktøy i en sammenfoldet linje.
          if (!tolkVerktoynavn(navn).kobling) avvik.push(`${id}: verktøyet «${navn}» blir «Brukte ${b.objekt ?? ""}»`);
          else if (utfoldet) avvik.push(`${id}: «Brukte ${b.objekt ?? ""}» vises utfoldet`);
        }
      }
      if (o.type === "godkjenning" && typeof o.verktoy === "string") {
        antall++;
        const h = st.handling!({ navn: o.verktoy, input: input(o), beskrivelse: typeof o.beskrivelse === "string" ? o.beskrivelse : undefined });
        if (/^Bruke (?!nettleseren$)/.test(h.setning)) avvik.push(`${id}: godkjenningen «${o.verktoy}» blir «${h.setning}?»`);
      }
    });
  }
  assert.deepEqual(avvik, []);
  assert.ok(antall > 0, "filmene viser verktøy og godkjenninger");
});
