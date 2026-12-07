/**
 * Figurbarnet og Nodes tillatelsesmodell: barnet startes med sperren også når stiene går gjennom en lenke (som /var og
 * /tmp på macOS) og i den pakkede appen (app.asar), og figurer tegnes aldri uten sperren.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const jobb = await import("../src/figur/jobb.ts");
const { barneargumenter, barnefil, barnemiljo, kjorBarn, skriftfil, utpakket, tillatelsesflagg, figurbarnet, figurjobb, glemFigurbarnet, JOBBTEKST } = jobb;

const REPO = path.resolve(import.meta.dirname, "..");
const krev = createRequire(import.meta.url);
const lerret = path.dirname(path.dirname(krev.resolve("@napi-rs/canvas/package.json")));
const skrift = skriftfil()!;
// Under node_modules, så barnet finner @napi-rs/canvas i repoet når det løser opp den ekte stien.
const testbuffer = path.join(REPO, "node_modules", ".cache");
fs.mkdirSync(testbuffer, { recursive: true });
const rot = fs.mkdtempSync(path.join(testbuffer, "leiv-figur-tillatelser-"));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-figur-tillatelser-"));
after(() => {
  fs.rmSync(rot, { recursive: true, force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
  glemFigurbarnet();
});

const sjekk = (args: string[], s: string = skrift) => kjorBarn([...args, "--sjekk", `--skrift=${s}`], null, 60_000);

test("flagget for tillatelsesmodellen passer Node-versjonen", () => {
  assert.equal(tillatelsesflagg("22.12.0"), "--experimental-permission");
  assert.equal(tillatelsesflagg("22.13.0"), "--permission");
  assert.equal(tillatelsesflagg("23.0.0"), "--experimental-permission");
  assert.equal(tillatelsesflagg("23.4.0"), "--experimental-permission");
  assert.equal(tillatelsesflagg("23.5.0"), "--permission");
  assert.equal(tillatelsesflagg("25.0.0"), "--permission");
  assert.equal(tillatelsesflagg("24.22.2"), "--permission");
  assert.ok(barneargumenter(true).includes(tillatelsesflagg()));
});

test("figurbarnet starter med tillatelsesmodellen når mappen er en lenke (som /var og /tmp på macOS)", { timeout: 120_000 }, async () => {
  const ekteMappe = path.join(rot, "ekte", "figur");
  fs.mkdirSync(ekteMappe, { recursive: true });
  fs.copyFileSync(barnefil(), path.join(ekteMappe, "figur-barn.mjs"));
  fs.symlinkSync(path.join(rot, "ekte"), path.join(rot, "lenke"), "junction");
  const viaLenke = path.join(rot, "lenke", "figur", "figur-barn.mjs");

  // Med stiene slik de er gitt (gjennom lenken) avviser Node barnet: det er dette som skjer på macOS.
  const rett = [tillatelsesflagg(), "--allow-addons", ...[path.dirname(viaLenke), lerret, skrift].map((m) => `--allow-fs-read=${m}`), "--no-warnings", viaLenke];
  await assert.rejects(sjekk(rett));

  const args = barneargumenter(true, viaLenke);
  assert.equal(args.at(-1), fs.realpathSync.native(path.join(ekteMappe, "figur-barn.mjs")), "barnet startes fra den ekte stien");
  assert.ok(args.includes(`--allow-fs-read=${fs.realpathSync.native(ekteMappe)}`));
  assert.ok(!args.some((a) => /--allow-fs-write|--allow-child-process|--allow-worker/.test(a)));
  assert.deepEqual(await sjekk(args), { ok: true });
});

test("i den pakkede appen startes figurbarnet fra app.asar.unpacked, med tillatelsesmodellen", { timeout: 120_000 }, async () => {
  const winAsar = "C:\\Users\\ola\\AppData\\Local\\Programs\\Leiv\\resources\\app.asar\\dist\\figur\\figur-barn.js";
  assert.equal(utpakket(winAsar, "\\", () => true), "C:\\Users\\ola\\AppData\\Local\\Programs\\Leiv\\resources\\app.asar.unpacked\\dist\\figur\\figur-barn.js");
  assert.equal(utpakket(winAsar, "\\", () => false), winAsar, "et eldre bygg uten utpakket barn");
  assert.equal(utpakket("/app/dist/figur/figur-barn.js", "/", () => assert.fail("ingen app.asar")), "/app/dist/figur/figur-barn.js");

  // Ressursmappen i appen: app.asar med serveren, og barnet, skriften og lerretet i app.asar.unpacked.
  const ressurser = path.join(tmp, "Resources");
  const kilde = path.join(tmp, "kilde");
  fs.mkdirSync(path.join(kilde, "dist", "figur"), { recursive: true });
  fs.writeFileSync(path.join(kilde, "package.json"), JSON.stringify({ name: "leiv-pakket", type: "module" }));
  fs.copyFileSync(barnefil(), path.join(kilde, "dist", "figur", "figur-barn.js"));
  fs.copyFileSync(skrift, path.join(kilde, "dist", "figur", "inter.woff2"));
  fs.mkdirSync(ressurser, { recursive: true });
  const { createPackage } = (await import(pathToFileURL(krev.resolve("@electron/asar", { paths: [path.dirname(krev.resolve("electron-builder/package.json"))] })).href)) as typeof import("@electron/asar");
  await createPackage(kilde, path.join(ressurser, "app.asar"));
  const unpacked = path.join(ressurser, "app.asar.unpacked");
  fs.mkdirSync(path.join(unpacked, "dist", "figur"), { recursive: true });
  for (const f of ["figur-barn.js", "inter.woff2"]) fs.copyFileSync(path.join(kilde, "dist", "figur", f), path.join(unpacked, "dist", "figur", f));
  fs.mkdirSync(path.join(unpacked, "node_modules"));
  fs.symlinkSync(lerret, path.join(unpacked, "node_modules", "@napi-rs"), "junction");

  const asar = path.join(ressurser, "app.asar");
  const barn = path.join(asar, "dist", "figur", "figur-barn.js");
  const args = barneargumenter(true, barn, [path.dirname(barn), path.join(asar, "node_modules", "@napi-rs"), path.join(asar, "dist", "figur", "inter.woff2")]);
  assert.equal(args.at(-1), fs.realpathSync.native(path.join(unpacked, "dist", "figur", "figur-barn.js")));
  assert.ok(!args.some((a) => a.includes(`app.asar${path.sep}`)), args.join(" "));
  const utpakketSkrift = utpakket(path.join(asar, "dist", "figur", "inter.woff2"));
  assert.equal(utpakketSkrift, path.join(unpacked, "dist", "figur", "inter.woff2"));
  assert.deepEqual(await sjekk(args, utpakketSkrift), { ok: true });

  // Det samme med Electron som Node og barnets miljø (uten Electrons asar-støtte), slik appen kjører barnet.
  let electron: string | null = null;
  try {
    const e = krev("electron") as unknown;
    electron = typeof e === "string" && fs.existsSync(e) ? e : null;
  } catch {}
  if (!electron) return;
  const ut = await new Promise<string>((ok) => {
    const p = spawn(electron, [...args, "--sjekk", `--skrift=${utpakketSkrift}`], { env: { ...barnemiljo({ PATH: process.env.PATH ?? "" }), ELECTRON_RUN_AS_NODE: "1" }, stdio: ["ignore", "pipe", "pipe"] });
    let t = "";
    p.stdout.on("data", (d) => (t += d));
    p.stderr.on("data", (d) => (t += d));
    p.on("close", () => ok(t));
  });
  assert.match(ut, /\{"ok":true\}/, ut);
});

test("barnet bruker det faste lerretet når arbeidsstien går gjennom to lenker", { timeout: 120_000 }, async () => {
  // Hele mappen nås gjennom en lenke, og node_modules/@napi-rs i den er selv en lenke til lerretet. Barnet startes fra den
  // ekte stien og finner lerretet under den ekte mappen, men før lenken til lerretet er løst opp.
  const ekteMappe = path.join(rot, "lenket-lerret", "ekte");
  fs.mkdirSync(path.join(ekteMappe, "figur"), { recursive: true });
  fs.mkdirSync(path.join(ekteMappe, "node_modules"));
  fs.copyFileSync(barnefil(), path.join(ekteMappe, "figur", "figur-barn.mjs"));
  fs.symlinkSync(lerret, path.join(ekteMappe, "node_modules", "@napi-rs"), "junction");
  const viaLenke = path.join(rot, "lenket-lerret", "lenke");
  fs.symlinkSync(ekteMappe, viaLenke, "junction");
  const barn = path.join(viaLenke, "figur", "figur-barn.mjs");
  const napi = path.join(viaLenke, "node_modules", "@napi-rs");

  const args = barneargumenter(true, barn, [path.dirname(barn), napi, skrift]);
  assert.deepEqual(await sjekk(args), { ok: true });
  const sett = path.join(fs.realpathSync.native(ekteMappe), "node_modules", "@napi-rs");
  assert.ok(!args.includes(`--allow-fs-read=${sett}`));
  assert.ok(args.includes(`--allow-fs-read=${fs.realpathSync.native(lerret)}`));
  assert.ok(!args.some((a) => /--allow-fs-write|--allow-child-process|--allow-worker/.test(a)));
});

test("barnet får ingen lesesti fra node_modules i en mappe over appen", () => {
  // Den pakkede appen i en mappe der noen har lagt node_modules med lenker til lerretet, barnets mappe og skriften.
  const forelder = fs.realpathSync.native(fs.mkdtempSync(path.join(tmp, "forelder-")));
  const unpacked = path.join(forelder, "Leiv", "Resources", "app.asar.unpacked");
  fs.mkdirSync(path.join(unpacked, "dist", "figur"), { recursive: true });
  const barn = path.join(unpacked, "dist", "figur", "figur-barn.js");
  const appskrift = path.join(unpacked, "dist", "figur", "inter.woff2");
  fs.copyFileSync(barnefil(), barn);
  fs.copyFileSync(skrift, appskrift);
  const plantet = path.join(forelder, "node_modules");
  fs.mkdirSync(plantet);
  fs.symlinkSync(lerret, path.join(plantet, "@napi-rs"), "junction");
  fs.symlinkSync(path.dirname(barn), path.join(plantet, "figur"), "junction");
  fs.symlinkSync(appskrift, path.join(plantet, "inter.woff2"));

  const args = barneargumenter(true, barn, [path.dirname(barn), lerret, appskrift]);
  assert.ok(!args.some((a) => a.startsWith(`--allow-fs-read=${plantet}`)), args.join(" "));
  assert.ok(args.includes(`--allow-fs-read=${fs.realpathSync.native(lerret)}`));
});

test("endringer i mapper over barnet påvirker ikke valget av lerret", () => {
  // Et nærmere node_modules/@napi-rs/canvas med annet innhold: lasteren stopper der, så lerretet lenger opp gis ikke.
  const mappe = fs.mkdtempSync(path.join(rot, "forst-"));
  fs.mkdirSync(path.join(mappe, "node_modules"));
  fs.symlinkSync(lerret, path.join(mappe, "node_modules", "@napi-rs"), "junction");
  const app = path.join(mappe, "app");
  fs.mkdirSync(path.join(app, "node_modules", "@napi-rs", "canvas"), { recursive: true });
  fs.mkdirSync(path.join(app, "figur"));
  const barn = path.join(app, "figur", "figur-barn.mjs");
  fs.copyFileSync(barnefil(), barn);

  const args = barneargumenter(true, barn, [path.dirname(barn), lerret, skrift]);
  assert.ok(!args.some((a) => a.includes(`${path.sep}forst-`) && a.includes("@napi-rs")), args.join(" "));
  fs.rmSync(path.join(app, "node_modules"), { recursive: true });
  assert.deepEqual(barneargumenter(true, barn, [path.dirname(barn), lerret, skrift]), args);
});

test("virker ikke tillatelsesmodellen, tegnes ingen figurer, og lag_figur sier tydelig fra", { timeout: 120_000 }, async () => {
  glemFigurbarnet();
  const advarsler: string[] = [];
  const advar = console.warn;
  console.warn = (...a: unknown[]) => void advarsler.push(a.join(" "));
  try {
    // Barnet får ikke lese lerretet: selvtesten med sperren feiler, men barnet virker uten.
    const fil = barnefil();
    const modus = await figurbarnet((med) => (med ? barneargumenter(true, fil, [path.dirname(fil)]) : barneargumenter(false)));
    assert.equal(modus.virker, false);
    assert.equal(modus.tillatelser, false);
    assert.deepEqual(advarsler, [JOBBTEKST.utenTillatelsesmodell]);
    await assert.rejects(
      figurjobb("tillatelser", { jobb: "figur", kilde: "kallet", verdier: [{ a: "x", b: 1 }], enkel: { type: "stolpe", x: "a", y: "b" }, tittel: "T", tegn: false }),
      (e: Error) => e.name === "Figurfeil" && e.message === JOBBTEKST.avslag,
    );
    // les_tabell får en melding om tabeller, ikke om figurer.
    await assert.rejects(
      figurjobb("tillatelser", { jobb: "tabell", fil: { navn: "a.csv", data: Buffer.from("a;b\nx;1\n").toString("base64") }, sti: "a.csv" }),
      (e: Error) => e.name === "Figurfeil" && e.message === JOBBTEKST.avslagTabell && !/figurer/.test(e.message),
    );
  } finally {
    console.warn = advar;
    glemFigurbarnet();
  }
});

/* ---------- Native moduler og asar-arkiver i barnet ---------- */

/**
 * Et lite skript som laster barnet slik Node laster det (toppnivået i barn.ts kjøres), og så prøver å laste en native modul
 * utenfor og inni mappene barnet kan lese, og å lese en fil i et asar-arkiv utenfor. Svaret er én JSON-linje på stderr.
 */
const PROVE = `import fs from "node:fs";
import { createRequire } from "node:module";
const [barn, modul, lesbar, asarfil] = process.argv.slice(2);
await import(barn);
const krev = createRequire(import.meta.url);
const svar = { lerret: typeof krev("@napi-rs/canvas").createCanvas, laast: Object.getOwnPropertyDescriptor(process, "dlopen")?.configurable === false };
const prov = (navn, f) => { try { f(); svar[navn] = "lastet"; } catch (e) { svar[navn] = String(e?.message ?? e); } };
prov("dlopen", () => process.dlopen({ exports: {} }, modul));
prov("dlopenLesbar", () => process.dlopen({ exports: {} }, lesbar));
prov("require", () => krev(lesbar));
prov("asar", () => fs.readFileSync(asarfil, "utf8"));
prov("linkedBinding", () => process._linkedBinding("electron_common_shell"));
prov("binding", () => process.binding("fs"));
fs.writeSync(2, JSON.stringify(svar) + "\\n");
process.exit(0);
`;

/** Kjører prøven med barnets argumenter og miljø (med `program` som Node). Gir svaret fra prøven. */
async function prov(program: string, env: NodeJS.ProcessEnv, modul: string, asarfil: string): Promise<Record<string, unknown>> {
  const mappe = fs.mkdtempSync(path.join(rot, "prove-"));
  const fil = path.join(mappe, "prove.mjs");
  fs.writeFileSync(fil, PROVE);
  const lesbar = path.join(mappe, "lesbar.node");
  try {
    fs.linkSync(modul, lesbar);
  } catch {
    fs.copyFileSync(modul, lesbar);
  }
  const barn = fs.realpathSync(barnefil());
  const args = [...barneargumenter(true, fil, [mappe, path.dirname(barn), lerret, skrift]), pathToFileURL(barn).href, modul, lesbar, asarfil];
  const ut = await new Promise<string>((ok) => {
    const p = spawn(program, args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let t = "";
    p.stderr.on("data", (d) => (t += d));
    p.stdout.on("data", () => {});
    p.on("close", () => ok(t));
  });
  const linje = ut.split("\n").find((l) => l.startsWith("{"));
  assert.ok(linje, ut);
  return JSON.parse(linje) as Record<string, unknown>;
}

/** En native modul utenfor mappene barnet kan lese (en lenke til lerretmodulen), og et asar-arkiv med en fil. */
async function utenfor(): Promise<{ modul: string; asarfil: string }> {
  const mappe = fs.mkdtempSync(path.join(testbuffer, "leiv-figur-utenfor-"));
  after(() => fs.rmSync(mappe, { recursive: true, force: true }));
  const pakke = fs.readdirSync(lerret).find((d) => d.startsWith("canvas-") && fs.readdirSync(path.join(lerret, d)).some((f) => f.endsWith(".node")));
  assert.ok(pakke, "lerretmodulen for plattformen");
  const kilde = path.join(lerret, pakke, fs.readdirSync(path.join(lerret, pakke)).find((f) => f.endsWith(".node"))!);
  const modul = path.join(mappe, "annen.node");
  try {
    fs.linkSync(kilde, modul);
  } catch {
    fs.copyFileSync(kilde, modul);
  }
  const innhold = path.join(mappe, "innhold");
  fs.mkdirSync(innhold);
  fs.writeFileSync(path.join(innhold, "hemmelig.txt"), "hemmelig");
  const { createPackage } = (await import(pathToFileURL(krev.resolve("@electron/asar", { paths: [path.dirname(krev.resolve("electron-builder/package.json"))] })).href)) as typeof import("@electron/asar");
  await createPackage(innhold, path.join(mappe, "arkiv.asar"));
  return { modul, asarfil: path.join(mappe, "arkiv.asar", "hemmelig.txt") };
}

const LAAST = "Figurbarnet laster ikke flere native moduler.";

test("figurbarnet laster lerretet først og ingen andre native moduler etterpå (Node)", { timeout: 120_000 }, async () => {
  const { modul, asarfil } = await utenfor();
  const svar = await prov(process.execPath, barnemiljo(), modul, asarfil);
  assert.equal(svar.lerret, "function", "lerretet er lastet");
  assert.equal(svar.laast, true);
  assert.equal(svar.dlopen, LAAST);
  assert.equal(svar.dlopenLesbar, LAAST);
  assert.equal(svar.require, LAAST);
  assert.equal(svar.linkedBinding, LAAST, "de interne bindingene er låst");
  assert.equal(svar.binding, LAAST);
});

test("figurbarnet med Electron som Node: ingen andre native moduler, og asar-arkiver utenfor kan ikke leses", { timeout: 120_000 }, async (t) => {
  let electron: string | null = null;
  try {
    const e = krev("electron") as unknown;
    electron = typeof e === "string" && fs.existsSync(e) ? e : null;
  } catch {}
  if (!electron) return t.skip("Electron finnes ikke");
  assert.equal(barnemiljo({ PATH: "/bin" }).ELECTRON_NO_ASAR, "1");
  const { modul, asarfil } = await utenfor();
  const svar = await prov(electron, { ...barnemiljo({ PATH: process.env.PATH ?? "" }), ELECTRON_RUN_AS_NODE: "1" }, modul, asarfil);
  assert.equal(svar.lerret, "function", "lerretet er lastet");
  assert.equal(svar.dlopen, LAAST);
  assert.equal(svar.dlopenLesbar, LAAST);
  assert.equal(svar.require, LAAST);
  assert.notEqual(svar.asar, "lastet", "barnet leser ikke asar-arkivet");
  assert.equal(svar.linkedBinding, LAAST, "Electrons interne bindinger er låst");
  assert.equal(svar.binding, LAAST);
  assert.match(String(svar.asar), /--allow-fs-read|ERR_ACCESS_DENIED|ENOENT|ENOTDIR/);
});

test("figurer og tabeller virker med sperren og låst laster for native moduler", { timeout: 120_000 }, async () => {
  glemFigurbarnet();
  try {
    assert.deepEqual(await figurbarnet(), { virker: true, tillatelser: true });
    const figur = await figurjobb("native", { jobb: "figur", kilde: "kallet", verdier: [{ a: "x", b: 1 }, { a: "y", b: 2 }], enkel: { type: "stolpe", x: "a", y: "b" }, tittel: "T" });
    assert.ok(typeof figur.png === "string" && figur.png.length > 100, "PNG");
    const tabell = await figurjobb("native", { jobb: "tabell", fil: { navn: "a.csv", data: Buffer.from("a;b\nx;1\ny;2\n").toString("base64") }, sti: "a.csv", medRader: true, utdrag: 2 });
    assert.equal(tabell.ok, true);
    assert.ok(tabell.sammendrag);
  } finally {
    glemFigurbarnet();
  }
});

test("leiv filvisning, røyktesten og CI krever at figurbarnet virker med sperren", { timeout: 120_000 }, async () => {
  const ut = await new Promise<string>((ok) => {
    const p = spawn(process.execPath, ["--import", "tsx", path.join(REPO, "src", "cli.ts"), "filvisning"], { cwd: REPO, env: { ...process.env, LEIV_HJEM: path.join(tmp, "hjem") }, stdio: ["ignore", "pipe", "pipe"] });
    let t = "";
    p.stdout.on("data", (d) => (t += d));
    p.on("close", () => ok(t));
  });
  const linje = ut.trim().split("\n").pop()!;
  assert.deepEqual(JSON.parse(linje).figurbarnet, { virker: true, tillatelser: true }, ut);
  const royktest = fs.readFileSync(path.join(REPO, "app", "royktest.mjs"), "utf8");
  assert.match(royktest, /sjekk\(forberedt\.status\?\.figurer === true,/);
  assert.match(royktest, /await kontrollerPakke\(program\);/);
  const kontroll = fs.readFileSync(path.join(REPO, "app", "roykkontroll.mjs"), "utf8");
  assert.match(kontroll, /assert\.deepEqual\(filvisning\.figurbarnet, \{ virker: true, tillatelser: true \}/);
  for (const navn of ["skrivebordsapp.yml", "linux-test.yml"]) {
    const flyt = fs.readFileSync(path.join(REPO, ".github", "workflows", navn), "utf8");
    assert.match(flyt, /node app\/royktest\.mjs /, navn);
  }
});
