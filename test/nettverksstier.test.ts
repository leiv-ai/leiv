/**
 * Leivs filverktøy slår ikke opp stier utenfor arbeidsmappen på disken før de avvises. På Windows kobler et oppslag på en
 * nettverkssti (\\vert\deling\fil) til den andre maskinen og logger på med brukerens legitimasjon av seg selv, og på Mac
 * starter /net/<vert> en tilkobling. Testen følger med på alle oppslag (lstat, stat, realpath, open) og sjekker at ingen av
 * dem gjelder stien utenfor:
 * - les_fil, trygSti og Claude Codes Read (vurderInternGodkjenning) med en nettverkssti eller en sti under /net.
 * - Claude Codes Read utenfor arbeidsmappen leses først etter at kortet er godkjent.
 * - En kjede av snarveier til en nettverkssti (lib -> b og b -> //vert/delt) følges ikke av trygSti, «Tillat alltid» for
 *   kommandoer eller filverktøyene i Microsoft 365-koblingen. En kjede til en vanlig mappe følges som før.
 * - En snarvei rett i rotmappen med et relativt mål (/tmp -> private/tmp på Mac, /bin -> usr/bin på Linux) er ikke en
 *   nettverkssti.
 * - Snarveier som går i ring, gir en egen melding, ikke meldingen om en annen maskin på nettverket.
 * Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-nettverkssti-")));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
const arbeid = path.join(rot, "Arbeid");
fs.mkdirSync(arbeid);
fs.writeFileSync(path.join(arbeid, "notat.txt"), "hei\n");
const utenfor = path.join(rot, "Utenfor");
fs.mkdirSync(utenfor);
fs.writeFileSync(path.join(utenfor, "rapport.txt"), "rapport\n");
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { trygSti, utforVerktoy, erNettverkssti, alltidKommando, absoluttUtenNormalisering, ekteMaalsti, SnarveiringFeil, SnarveiTilNettverkFeil } =
  await import("../src/agent/verktoy.ts");
const { sjekkFilstier, vurderGodkjenning } = await import("../src/koblinger/index.ts");
const { finnKatalog } = await import("../src/koblinger/katalog.ts");
const { vurderInternGodkjenning } = await import("../src/agent/interngodkjenning.ts");
const { nyOkt } = await import("../src/okter.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

const ALLE_OPPSLAG = ["lstatSync", "statSync", "openSync", "existsSync", "readFileSync", "readlinkSync"];

/** Kjører `f` og gir alle stiene fs ble bedt om å slå opp eller åpne imens (med `navn`: bare de funksjonene). */
async function oppslag(f: () => unknown, navn = ALLE_OPPSLAG): Promise<string[]> {
  const sett: string[] = [];
  const medRealpath = navn === ALLE_OPPSLAG;
  const original = new Map<string, unknown>();
  const f2 = fs as unknown as Record<string, (...a: unknown[]) => unknown>;
  for (const n of navn) {
    original.set(n, f2[n]);
    const o = f2[n]!;
    f2[n] = (...a: unknown[]) => {
      if (typeof a[0] === "string") sett.push(a[0]);
      return o(...a);
    };
  }
  const rp = fs.realpathSync;
  const rpn = fs.realpathSync.native;
  const nyRp = ((p: string, ...r: unknown[]) => (sett.push(String(p)), (rp as (...a: unknown[]) => string)(p, ...r))) as typeof fs.realpathSync;
  nyRp.native = ((p: string, ...r: unknown[]) => (sett.push(String(p)), (rpn as (...a: unknown[]) => string)(p, ...r))) as typeof fs.realpathSync.native;
  if (medRealpath) (fs as { realpathSync: typeof fs.realpathSync }).realpathSync = nyRp;
  try {
    await f();
  } finally {
    for (const [n, o] of original) f2[n] = o as (...a: unknown[]) => unknown;
    (fs as { realpathSync: typeof fs.realpathSync }).realpathSync = rp;
  }
  return sett;
}

const ctx = {
  arbeidsmappe: arbeid,
  tilgang: "spor-forst" as const,
  malform: "bokmål" as const,
  signal: new AbortController().signal,
  avslatteGrupper: [],
  godkjenn: async () => true,
};

test("nettverksstier kjennes igjen i alle skrivemåter", () => {
  for (const s of ["\\\\10.0.0.5\\delt\\budsjett.xlsx", "//vert.example/delt/x", "\\\\?\\C:\\x", "\\\\.\\pipe\\x", "\\/vert/delt", " \\\\vert\\x"]) assert.ok(erNettverkssti(s), s);
  for (const s of ["C:\\Users\\kari\\x", "/home/kari/x", "rapport.docx", "mappe\\\\fil"]) assert.equal(erNettverkssti(s), false, s);
});

test("les_fil og trygSti slår ikke opp en sti under /net eller en nettverkssti før de avviser den", async () => {
  for (const sti of ["/net/vert.example/delt/rapport.docx", "//vert.example/delt/rapport.docx", "../../../net/vert.example/delt/x"]) {
    const sett = await oppslag(async () => {
      assert.throws(() => trygSti(arbeid, sti), /utenfor arbeidsmappen/, sti);
      const r = await utforVerktoy("les_fil", { sti }, ctx as never);
      assert.equal(r.feil, true, sti);
    });
    const feil = sett.filter((s) => /vert\.example/.test(s) || /^[\\/]net([\\/]|$)/.test(s));
    assert.deepEqual(feil, [], `${sti}: ${feil.join(", ")}`);
  }
  // Filer i arbeidsmappen virker som før.
  assert.equal(trygSti(arbeid, "notat.txt"), path.join(arbeid, "notat.txt"));
});

test("Claude Codes Read med en nettverkssti avvises uten at stien slås opp", async () => {
  oppdaterKonfig((k) => {
    k.modeller = [{ id: "sky", navn: "Sky", leverandor: "anthropic", modell: "claude-test" } as never, ...k.modeller];
  });
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "sky" });
  const kort: unknown[] = [];
  const tur = { okt, arbeidsmappe: arbeid, signal: new AbortController().signal, emit: (h: { type: string }) => h.type === "godkjenning" && kort.push(h), vent: async () => true as const };
  // På Mac og Linux er «\\» vanlige tegn i et filnavn, så bare //-formen er en sti utenfor der.
  for (const fil of ["//vert.example/delt/rapport.docx", ...(process.platform === "win32" ? ["\\\\vert.example\\delt\\rapport.docx"] : [])]) {
    const sett = await oppslag(async () => {
      const r = await vurderInternGodkjenning({ okt: okt.id, navn: "Read", input: { file_path: fil } }, tur as never);
      assert.equal(r.godkjent, false, fil);
      assert.match(String((r as { melding?: string }).melding), /nettverkssti/, fil);
    });
    assert.deepEqual(sett.filter((s) => /vert\.example/.test(s)), [], fil);
    assert.match(sjekkFilstier("Read", { file_path: fil }, { arbeidsmappe: arbeid })!, /nettverkssti/);
  }
  assert.equal(kort.length, 0);
});

test("Claude Codes Read utenfor arbeidsmappen åpner ikke filen før kortet er godkjent", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "sky" });
  const fil = path.join(utenfor, "rapport.txt");
  const kort: unknown[] = [];
  const nei = { okt, arbeidsmappe: arbeid, signal: new AbortController().signal, emit: (h: { type: string }) => h.type === "godkjenning" && kort.push(h), vent: async () => false as const };
  const apnet = await oppslag(async () => {
    assert.equal((await vurderInternGodkjenning({ okt: okt.id, navn: "Read", input: { file_path: fil } }, nei as never)).godkjent, false);
  }, ["openSync", "readFileSync"]);
  assert.equal(kort.length, 1, "kortet ble vist");
  assert.deepEqual(apnet.filter((s) => s === fil), [], "filen ble åpnet før svaret");
  // Godkjent: filen leses og sjekkes etterpå, som før.
  const ja = { ...nei, vent: async () => true as const };
  const lest = await oppslag(async () => {
    assert.equal((await vurderInternGodkjenning({ okt: okt.id, navn: "Read", input: { file_path: fil } }, ja as never)).godkjent, true);
  }, ["openSync", "readFileSync"]);
  assert.ok(lest.includes(fil), "filen ble lest etter godkjenningen");
});

/**
 * Kjører `f` og gir oppslagene som følger en snarvei (alt annet enn lstat og readlink) på en sti som begynner med en av
 * `lenker`.
 */
function folgerSnarvei(f: () => unknown, lenker: string[]): string[] {
  const sett: string[] = [];
  const f2 = fs as unknown as Record<string, (...a: unknown[]) => unknown>;
  const navn = ["statSync", "openSync", "existsSync", "readFileSync", "readdirSync", "realpathSync"];
  const original = new Map(navn.map((n) => [n, f2[n]!]));
  const rpn = fs.realpathSync.native;
  const treff = (n: string, p: unknown) => {
    if (typeof p === "string" && lenker.some((l) => p === l || p.startsWith(l + path.sep))) sett.push(`${n} ${p}`);
  };
  for (const n of navn) {
    const o = original.get(n)!;
    const ny = (...a: unknown[]) => (treff(n, a[0]), o(...a));
    if (n === "realpathSync") (ny as unknown as { native: unknown }).native = (...a: unknown[]) => (treff("realpathSync.native", a[0]), (rpn as (...b: unknown[]) => unknown)(...a));
    f2[n] = ny;
  }
  try {
    f();
  } finally {
    for (const [n, o] of original) f2[n] = o;
  }
  return sett;
}

test("en kjede av snarveier til en nettverkssti følges ikke, en kjede til en vanlig mappe følges", { skip: process.platform === "win32" && "snarveier krever egne rettigheter på Windows" }, () => {
  const kjede = path.join(rot, "Kjede");
  const andre = path.join(rot, "Andre");
  const felles = path.join(rot, "Felles");
  fs.mkdirSync(kjede);
  fs.mkdirSync(andre);
  fs.mkdirSync(felles);
  fs.writeFileSync(path.join(kjede, "rapport.py"), "from lib import hjelp\n");
  fs.writeFileSync(path.join(felles, "hjelp.py"), "X = 1\n");
  // lib -> ../Andre/b -> //vert.example/delt: det første leddet er en vanlig sti på maskinen.
  fs.symlinkSync("//vert.example/delt", path.join(andre, "b"));
  fs.symlinkSync("../Andre/b", path.join(kjede, "lib"));
  // felles -> ../Andre/c -> ../Felles: hele kjeden er på maskinen.
  fs.symlinkSync("../Felles", path.join(andre, "c"));
  fs.symlinkSync("../Andre/c", path.join(kjede, "felles"));
  const lib = path.join(kjede, "lib");

  // «Tillat alltid»: en kommando som leser en fil bak lib, får ingen nøkkel, og verken lib eller kjeden følges.
  const sett = folgerSnarvei(() => {
    assert.equal(alltidKommando("cat lib/skript.py", kjede, "kjor_kommando"), null);
    assert.equal(alltidKommando("ls lib", kjede, "kjor_kommando"), null);
  }, [lib, path.join(andre, "b")]);
  assert.deepEqual(sett, []);
  // En kjede til en vanlig mappe inne i arbeidsmappen følges.
  const vanlig = path.join(rot, "Vanlig");
  fs.mkdirSync(vanlig);
  fs.mkdirSync(path.join(vanlig, "data"));
  fs.writeFileSync(path.join(vanlig, "data", "hjelp.txt"), "hei\n");
  fs.symlinkSync("data", path.join(vanlig, "c"));
  fs.symlinkSync("c", path.join(vanlig, "felles"));
  assert.equal(alltidKommando("cat felles/hjelp.txt", vanlig, "kjor_kommando"), "cat felles/hjelp.txt");
  // En kjede ut av arbeidsmappen (felles -> ../Andre/c -> ../Felles) gir ingen nøkkel.
  assert.equal(alltidKommando("cat felles/hjelp.py", kjede, "kjor_kommando"), null);

  // trygSti (og dermed filverktøyene) avviser stien uten å følge kjeden.
  const fraTrygSti = folgerSnarvei(() => {
    assert.throws(() => trygSti(kjede, "lib/rapport.docx"), /utenfor arbeidsmappen/);
  }, [lib]);
  assert.deepEqual(fraTrygSti, []);
  // En kjede inne i arbeidsmappen følges som før.
  fs.mkdirSync(path.join(kjede, "under"));
  fs.mkdirSync(path.join(kjede, "data"));
  fs.symlinkSync("../data", path.join(kjede, "under", "lenke"));
  fs.symlinkSync("under/lenke", path.join(kjede, "snarvei"));
  assert.equal(trygSti(kjede, "snarvei/tabell.csv"), path.join(kjede, "data", "tabell.csv"));

  // Microsoft 365-koblingen har ingen mapper å holde seg innenfor, men følger heller ikke kjeden mens kallet vurderes.
  const k = {
    id: "outlook-skriv",
    navn: "Outlook",
    type: "mcp",
    aktiv: true,
    godkjenning: "aldri",
    katalogId: "microsoft-365",
    mcp: finnKatalog("microsoft-365")!.lagOppsett({ kontotype: "personlig", tilgang: "skriv" }).mcp,
    opprettet: "",
  } as never;
  const lagre = {
    definisjon: { navn: "outlook-skriv__download-bytes-to-file", beskrivelse: "", skjema: { type: "object", properties: {}, required: [] } },
    koblingId: "outlook-skriv",
    originaltNavn: "download-bytes-to-file",
    skrivebeskyttet: false,
    beskriv: () => "download-bytes-to-file",
  } as never;
  const kontekst = { tilgang: "full" as const, alltidTillatt: [], planlagt: false, kobling: k };
  const fraKobling = folgerSnarvei(() => {
    const v = vurderGodkjenning(lagre, { target: "/me/messages/a/attachments/b/$value", outputPath: path.join(lib, "faktura.pdf") }, kontekst);
    assert.equal(v.utfall, "nekt");
    assert.equal(v.grunn, `«${path.join(lib, "faktura.pdf")}» går gjennom en snarvei til en annen maskin på nettverket. Leiv lar ikke koblingen bruke filer der.`);
  }, [lib]);
  assert.deepEqual(fraKobling, []);
  assert.equal(vurderGodkjenning(lagre, { target: "/me/messages/a/attachments/b/$value", outputPath: path.join(kjede, "felles", "faktura.pdf") }, kontekst).utfall, "spor");
});

test("en relativ snarvei rett i rotmappen gir en vanlig sti, ikke en nettverkssti", { skip: process.platform === "win32" && "gjelder Mac og Linux" }, () => {
  assert.equal(absoluttUtenNormalisering("private/tmp", "/"), "/private/tmp");
  assert.equal(erNettverkssti(absoluttUtenNormalisering("private/tmp", "/")), false);
  assert.equal(absoluttUtenNormalisering("x.txt", "/home/ola"), "/home/ola/x.txt");
  assert.equal(absoluttUtenNormalisering("x.txt", "/home/ola/"), "/home/ola/x.txt");
  // Mapper som /tmp, /var og /etc på Mac og /bin, /lib og /sbin på Linux er ofte slike snarveier. Finnes en her, prøves den.
  const iRoten = ["tmp", "var", "etc", "bin", "lib", "sbin"].find((n) => {
    try {
      return !path.isAbsolute(fs.readlinkSync(path.join("/", n))) && fs.statSync(path.join("/", n)).isDirectory();
    } catch {
      return false;
    }
  });
  if (!iRoten) return;
  const mappe = path.join("/", iRoten);
  const ekte = fs.realpathSync(mappe);
  assert.equal(ekteMaalsti(path.join(mappe, "leiv-test-finnes-ikke.txt"), undefined, true), path.join(ekte, "leiv-test-finnes-ikke.txt"));
  assert.equal(trygSti(mappe, path.join(mappe, "leiv-test-finnes-ikke.txt")), path.join(ekte, "leiv-test-finnes-ikke.txt"));
});

test("snarveier som går i ring, får sin egen melding", { skip: process.platform === "win32" && "snarveier krever egne rettigheter på Windows" }, () => {
  const ring = path.join(rot, "Ring");
  fs.mkdirSync(ring);
  fs.symlinkSync("b", path.join(ring, "a"));
  fs.symlinkSync("a", path.join(ring, "b"));
  const a = path.join(ring, "a");

  assert.throws(() => ekteMaalsti(path.join(a, "x.txt"), undefined, true), (e) => e instanceof SnarveiringFeil && !(e instanceof SnarveiTilNettverkFeil));
  assert.throws(() => ekteMaalsti(path.join(a, "x.txt")), SnarveiringFeil);
  assert.throws(
    () => trygSti(ring, "a/x.txt"),
    (e: Error) => e.message === "Stien «a/x.txt» går gjennom snarveier som går i ring eller er for mange etter hverandre. Leiv leser og skriver ikke gjennom slike snarveier.",
  );

  const k = {
    id: "outlook-skriv",
    navn: "Outlook",
    type: "mcp",
    aktiv: true,
    godkjenning: "aldri",
    katalogId: "microsoft-365",
    mcp: finnKatalog("microsoft-365")!.lagOppsett({ kontotype: "personlig", tilgang: "skriv" }).mcp,
    opprettet: "",
  } as never;
  const lagre = {
    definisjon: { navn: "outlook-skriv__download-bytes-to-file", beskrivelse: "", skjema: { type: "object", properties: {}, required: [] } },
    koblingId: "outlook-skriv",
    originaltNavn: "download-bytes-to-file",
    skrivebeskyttet: false,
    beskriv: () => "download-bytes-to-file",
  } as never;
  const v = vurderGodkjenning(lagre, { target: "/me/messages/a/attachments/b/$value", outputPath: path.join(a, "faktura.pdf") }, { tilgang: "full" as const, alltidTillatt: [], planlagt: false, kobling: k });
  assert.equal(v.utfall, "nekt");
  assert.equal(v.grunn, `«${a}» er en snarvei som går i ring eller gjennom for mange andre snarveier. Leiv lar ikke agenten lese eller skrive gjennom slike snarveier.`);
});
