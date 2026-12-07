/**
 * Filverktøyene og filvisningen kommer seg ikke ut av arbeidsmappen gjennom harde lenker eller snarveier:
 * - Harde lenker: skriv_fil, rediger_fil, sok_i_filer og vedlegg leser eller endrer ikke en fil med flere navn på disken
 *   (den kan være en fil utenfor arbeidsmappen).
 * - Kappløp: en mappe som byttes med en snarvei ut av arbeidsmappen rett før filen åpnes, blir oppdaget etter åpningen
 *   (`fstat` og ny kontroll av stien), i les_fil, skriv_fil og filvisningen (`apneTrygt`). «Åpne» i appen avviser en sti
 *   som går gjennom en snarvei.
 * Mot de ekte modulene. Snarveier og harde lenker prøves på Mac og Linux.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-hardlenker-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
const utenfor = path.join(rot, "utenfor");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(arbeid);
fs.mkdirSync(utenfor);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { utforVerktoy } = await import("../src/agent/verktoy.ts");
const { byggKontekst } = await import("../src/kontekst.ts");
const { apneTrygt, Filtilgangsfeil } = await import("../src/filvisning/tilgang.ts");
const regler = await import("../app/regler.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

const UTEN_LENKER = process.platform === "win32";
const HEMMELIG = "HEMMELIG-INNHOLD-UTENFOR";

function ctx() {
  return { arbeidsmappe: arbeid, tilgang: "full" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true };
}

/* ---------- Harde lenker ---------- */

test("harde lenker: skriv_fil og rediger_fil endrer ikke en fil med flere navn, og sok_i_filer og vedlegg leser den ikke", { skip: UTEN_LENKER }, async () => {
  const ute = path.join(utenfor, "hemmelig.txt");
  fs.writeFileSync(ute, `${HEMMELIG}\n`);
  fs.mkdirSync(path.join(arbeid, "vedlegg"), { recursive: true });
  fs.linkSync(ute, path.join(arbeid, "lenke.txt"));
  fs.linkSync(ute, path.join(arbeid, "vedlegg", "lenke.txt"));

  const skriv = await utforVerktoy("skriv_fil", { sti: "lenke.txt", innhold: "overskrevet" }, ctx());
  assert.equal(skriv.feil, true);
  assert.match(skriv.innhold, /flere navn på disken/);
  const rediger = await utforVerktoy("rediger_fil", { sti: "lenke.txt", gammel_tekst: HEMMELIG, ny_tekst: "endret" }, ctx());
  assert.equal(rediger.feil, true);
  assert.match(rediger.innhold, /flere navn på disken/);
  assert.equal(fs.readFileSync(ute, "utf8"), `${HEMMELIG}\n`, "filen utenfor er uendret");

  const sok = await utforVerktoy("sok_i_filer", { monster: "HEMMELIG" }, ctx());
  assert.equal(sok.innhold, "Ingen treff.");

  const k = await byggKontekst({ arbeidsmappe: arbeid, vedlegg: ["vedlegg/lenke.txt"] });
  assert.ok(!k.includes(HEMMELIG), k);
  assert.match(k, /Kunne ikke lese innholdet: .*flere navn på disken/);

  // Vanlige filer virker som før.
  fs.writeFileSync(path.join(arbeid, "notat.txt"), "Møte på fredag\n");
  assert.equal((await utforVerktoy("rediger_fil", { sti: "notat.txt", gammel_tekst: "fredag", ny_tekst: "mandag" }, ctx())).feil, undefined);
  assert.equal(fs.readFileSync(path.join(arbeid, "notat.txt"), "utf8"), "Møte på mandag\n");
  assert.match((await utforVerktoy("sok_i_filer", { monster: "mandag" }, ctx())).innhold, /^notat\.txt:1: Møte på mandag$/m);
});

/* ---------- Kappløp: en mappe byttes med en snarvei rett før filen åpnes ---------- */

/**
 * Bytter `<arbeid>/<mappe>` med en snarvei til `<utenfor>/<mappe>` første gang `fs.openSync` åpner en fil der, rett før
 * åpningen (etter at stien er kontrollert). Gir en funksjon som setter alt tilbake.
 */
function byttVedApning(mappe: string): () => void {
  const iArbeid = path.join(arbeid, mappe);
  const ekte = `${iArbeid}-ekte`;
  const original = fs.openSync;
  let byttet = false;
  (fs as { openSync: typeof fs.openSync }).openSync = function (this: unknown, ...args: Parameters<typeof fs.openSync>) {
    if (!byttet && String(args[0]).startsWith(iArbeid + path.sep)) {
      byttet = true;
      fs.renameSync(iArbeid, ekte);
      fs.symlinkSync(path.join(utenfor, mappe), iArbeid);
    }
    return original.apply(fs, args);
  } as typeof fs.openSync;
  return () => {
    (fs as { openSync: typeof fs.openSync }).openSync = original;
    if (byttet) {
      fs.unlinkSync(iArbeid);
      fs.renameSync(ekte, iArbeid);
    }
  };
}

function lagMapper(mappe: string) {
  fs.mkdirSync(path.join(arbeid, mappe), { recursive: true });
  fs.mkdirSync(path.join(utenfor, mappe), { recursive: true });
  fs.writeFileSync(path.join(arbeid, mappe, "fil.txt"), "vanlig innhold\n");
  fs.writeFileSync(path.join(utenfor, mappe, "fil.txt"), `${HEMMELIG}\n`);
}

test("kappløp: les_fil leser ikke filen utenfor når en mappe byttes med en snarvei rett før åpningen", { skip: UTEN_LENKER }, async () => {
  lagMapper("les");
  const tilbake = byttVedApning("les");
  let r: { innhold: string; feil?: boolean };
  try {
    r = await utforVerktoy("les_fil", { sti: "les/fil.txt" }, ctx());
  } finally {
    tilbake();
  }
  assert.ok(!r.innhold.includes(HEMMELIG), r.innhold);
  assert.equal(r.feil, true);
  // Uten kappløp virker les_fil som før.
  assert.match((await utforVerktoy("les_fil", { sti: "les/fil.txt" }, ctx())).innhold, /vanlig innhold/);
});

test("kappløp: skriv_fil skriver ikke i filen utenfor når en mappe byttes med en snarvei rett før åpningen", { skip: UTEN_LENKER }, async () => {
  lagMapper("skriv");
  const tilbake = byttVedApning("skriv");
  let r: { innhold: string; feil?: boolean };
  try {
    r = await utforVerktoy("skriv_fil", { sti: "skriv/fil.txt", innhold: "OVERSKREVET" }, ctx());
  } finally {
    tilbake();
  }
  assert.equal(r.feil, true, r.innhold);
  assert.equal(fs.readFileSync(path.join(utenfor, "skriv", "fil.txt"), "utf8"), `${HEMMELIG}\n`, "filen utenfor er uendret");
  assert.equal((await utforVerktoy("skriv_fil", { sti: "skriv/fil.txt", innhold: "ny tekst" }, ctx())).feil, undefined);
  assert.equal(fs.readFileSync(path.join(arbeid, "skriv", "fil.txt"), "utf8"), "ny tekst");
});

test("kappløp: filvisningen (apneTrygt) gir ikke filen utenfor når en mappe byttes med en snarvei rett før åpningen", { skip: UTEN_LENKER }, () => {
  lagMapper("vis");
  const tilbake = byttVedApning("vis");
  try {
    assert.throws(
      () => {
        const f = apneTrygt(arbeid, "vis/fil.txt");
        fs.closeSync(f.fd);
      },
      (e: unknown) => e instanceof Filtilgangsfeil && e.kode === "utenfor",
    );
  } finally {
    tilbake();
  }
  const f = apneTrygt(arbeid, "vis/fil.txt");
  fs.closeSync(f.fd);
  assert.equal(f.ekte, path.join(arbeid, "vis", "fil.txt"));
});

test("«Åpne» i appen avviser en sti som går gjennom en snarvei, men åpner den ekte stien", { skip: UTEN_LENKER }, () => {
  const data = path.join(rot, "appdata");
  fs.mkdirSync(data, { recursive: true });
  fs.mkdirSync(path.join(utenfor, "app"), { recursive: true });
  fs.writeFileSync(path.join(utenfor, "app", "rapport.pdf"), "%PDF");
  fs.mkdirSync(path.join(arbeid, "app-ekte"), { recursive: true });
  fs.writeFileSync(path.join(arbeid, "app-ekte", "rapport.pdf"), "%PDF");
  fs.symlinkSync(path.join(utenfor, "app"), path.join(arbeid, "app"));
  assert.equal(regler.sjekkApneFil({ sti: path.join(arbeid, "app", "rapport.pdf"), handling: "apne" }, data), "Leiv åpner ikke snarveier.");
  assert.equal(regler.sjekkApneFil({ sti: path.join(arbeid, "app-ekte", "rapport.pdf"), handling: "apne" }, data), null);
});
