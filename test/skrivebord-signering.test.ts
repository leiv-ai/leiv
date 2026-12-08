/**
 * Signeringen av skrivebordsappen: rettighetene (entitlements) med hardened runtime, oppsettet i electron-builder.yml,
 * valget i app/pakk.mjs (Developer ID med alle hemmelighetene, ad hoc uten dem, stopp med bare noen) og jobben «signert»
 * i arbeidsflyten, som alene får hemmelighetene fra miljøet «utgivelse».
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runInNewContext } from "node:vm";
import yaml from "js-yaml";
import JSZip from "jszip";

const REPO = path.resolve(import.meta.dirname, "..");
const les = (fil: string) => fs.readFileSync(path.join(REPO, fil), "utf8");
type Obj = Record<string, any>;
const pakk = await import("../app/pakk.mjs");
const bygger = yaml.load(les("electron-builder.yml")) as Obj;
const flyt = yaml.load(les(".github/workflows/skrivebordsapp.yml")) as Obj;
const midl = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-signering-"));
after(() => fs.rmSync(midl, { recursive: true, force: true }));

test("oppgraderingsprøven venter på den nye økten selv om den gamle fortsatt er lagret", async () => {
  const { ventPaGodkjentOkt } = await import("../app/betaoppgradering-mac.mjs");
  const visArbeidsflate = Promise.withResolvers<void>();
  let lagret = "forrige-testokt";
  const kall: string[] = [];
  const side = {
    locator(valg: string) {
      assert.equal(valg, ".veiviser, main#innhold");
      return { first: () => ({ waitFor: () => visArbeidsflate.promise }) };
    },
    evaluate: (sjekk: () => Promise<boolean>) => runInNewContext(`(${sjekk.toString()})()`, {
      localStorage: { getItem: (navn: string) => navn === "leiv-okt" ? lagret : null },
      fetch: async (sti: string, valg: RequestInit) => {
        assert.equal(sti, "/api/tilgang");
        const okt = new Headers(valg.headers).get("x-leiv-token")!;
        kall.push(okt);
        return { status: okt === "ny-testokt" ? 200 : 401 };
      },
    }),
  };
  const oppstart = ventPaGodkjentOkt(side);
  await Promise.resolve();
  assert.deepEqual(kall, []);
  lagret = "ny-testokt";
  visArbeidsflate.resolve();
  await oppstart;
  assert.deepEqual(kall, ["ny-testokt"]);
  lagret = "utlopt-testokt";
  await assert.rejects(ventPaGodkjentOkt(side), /ikke godtatt/);
});

/** Nøklene i en entitlements-plist (uten kommentarene), og at hver verdi er <true/>. */
function rettigheter(fil: string): string[] {
  const tekst = les(fil).replace(/<!--[\s\S]*?-->/g, "");
  assert.match(tekst, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  const dict = /<plist version="1\.0">\s*<dict>([\s\S]*)<\/dict>\s*<\/plist>\s*$/.exec(tekst)?.[1];
  assert.ok(dict !== undefined, `${fil}: ikke en plist med én dict`);
  const par = [...dict.matchAll(/<key>([^<]+)<\/key>\s*(<[^>]+>)/g)];
  assert.equal(dict.replace(/<key>[^<]+<\/key>\s*<[^>]+>/g, "").trim(), "", `${fil}: noe annet enn nøkler og verdier`);
  for (const [, nokkel, verdi] of par) assert.equal(verdi, "<true/>", `${fil}: ${nokkel}`);
  return par.map((p) => p[1]!).sort();
}

const HOVED = "build/entitlements.mac.plist";
const ARV = "build/entitlements.mac.inherit.plist";
const NODE = "build/entitlements.mac.node.plist";
const TALE = "build/entitlements.mac.tale.plist";
const MIGRERING = "build/entitlements.mac.migrering.plist";
const ABONNEMENT = "build/entitlements.mac.abonnement.plist";

test("rettighetene: hvert program får bare rettighetene det trenger", () => {
  // Offentlige bygg og utgivelser: uten Apple Events (de trengs bare i private testbygg).
  assert.deepEqual(rettigheter(HOVED), ["com.apple.security.cs.allow-jit", "com.apple.security.device.audio-input"]);
  // Private testbygg (LEIV_ABONNEMENT=paa): de samme, pluss Apple Events for Terminal.
  assert.deepEqual(rettigheter(ABONNEMENT), [...rettigheter(HOVED), "com.apple.security.automation.apple-events"].sort());
  assert.deepEqual(rettigheter(ARV), ["com.apple.security.cs.allow-jit"]);
  assert.deepEqual(rettigheter(NODE), ["com.apple.security.cs.allow-jit"]);
  assert.deepEqual(rettigheter(MIGRERING), []);
  assert.deepEqual(rettigheter(TALE), [
    "com.apple.security.cs.allow-jit",
    "com.apple.security.cs.disable-library-validation",
  ]);
  // Rettigheter som svekker hardened runtime uten grunn, er ikke med (V8 bruker MAP_JIT med allow-jit).
  for (const fil of [HOVED, ARV, NODE, TALE, MIGRERING, ABONNEMENT]) {
    const tekst = les(fil).replace(/<!--[\s\S]*?-->/g, "");
    for (const n of ["allow-unsigned-executable-memory", "allow-dyld-environment-variables", "disable-executable-page-protection", "get-task-allow", "app-sandbox"]) {
      assert.ok(!tekst.includes(n), `${fil}: ${n}`);
    }
  }
});

test("rettighetene: hver av dem har en grunn i koden, og en tekst i Info.plist der macOS spør", () => {
  const info = bygger.mac.extendInfo as Obj;
  // Mikrofonen: dikteringen i grensesnittet.
  assert.match(les("ui/src/tale.ts"), /getUserMedia/);
  assert.match(info.NSMicrophoneUsageDescription, /mikrofonen/);
  // Apple Events (bare i private testbygg): reserven i src/agenter/innlogging.ts åpner Terminal med AppleScript,
  // og den stopper når `abonnement` er av.
  const innlogging = les("src/agenter/innlogging.ts");
  assert.match(innlogging, /tell application "Terminal" to do script/);
  const reserve = innlogging.slice(innlogging.indexOf("export async function apneTerminalForClaude"));
  assert.match(reserve, /^export async function apneTerminalForClaude[^\n]*\n\s+if \(!abonnementTillatt\(\)\) throw /);
  // Teksten for Apple Events står bare i Info.plist for private testbygg (app/pakk.mjs).
  assert.equal(info.NSAppleEventsUsageDescription, undefined);
  assert.equal(pakk.APPLE_EVENTS_TEKST, "Leiv åpner Terminal når du logger inn i Claude Code der.");
  // Node-hjelperen kjører serveren. Talen laster native moduler fra talepakken som ikke er signert med Leivs Team ID.
  assert.match(les("src/tale/tale.ts"), /spawn\(program, nodeArgumenter/);
  assert.match(les("src/tale/arbeider.ts"), /device: "cpu"/);
  const las = JSON.parse(les("src/tale/talepakke/package-lock.json")) as Obj;
  for (const p of ["node_modules/onnxruntime-node", "node_modules/sharp"]) assert.ok(las.packages[p], p);
});

test("electron-builder.yml: hardened runtime, notarisering og rettighetsfilene for Developer ID", () => {
  const mac = bygger.mac as Obj;
  assert.equal(mac.identity, undefined, "identiteten kommer fra sertifikatet (CSC_LINK)");
  assert.equal(mac.hardenedRuntime, true);
  assert.equal(mac.notarize, true);
  assert.equal(mac.entitlements, HOVED);
  assert.equal(mac.entitlementsInherit, ARV);
  assert.equal(mac.sign, "app/signer-mac.cjs");
  for (const f of [HOVED, ARV, NODE, mac.sign]) assert.ok(fs.existsSync(path.join(REPO, f)), f);
  assert.equal(bygger.electronFuses.runAsNode, false);
  assert.equal(bygger.electronFuses.resetAdHocDarwinSignature, true);
  // Plassen for Windows-signeringen er klar, men ingen er valgt.
  assert.equal(bygger.win.azureSignOptions, undefined);
  assert.equal(bygger.win.signtoolOptions, undefined);
  const yml = les("electron-builder.yml");
  assert.match(yml, /Trusted Signing/);
  assert.match(yml, /WIN_CSC_LINK og WIN_CSC_KEY_PASSWORD/);
});

test("electron-builder.yml godtas av electron-builder, både signert og med overstyringene for ad hoc", async () => {
  const { validateConfiguration } = (await import("app-builder-lib/out/util/config/config.js")) as Obj;
  const logg = { isEnabled: false, add() {} };
  await validateConfiguration(structuredClone(bygger), logg);
  // Overstyringene er tekst fra kommandolinjen. electron-builder gjør dem om til riktig type under kontrollen.
  const usignert = structuredClone(bygger);
  for (const a of pakk.USIGNERT_MAC as string[]) {
    const [, felt, verdi] = /^-c\.mac\.(\w+)=(.*)$/.exec(a)!;
    usignert.mac[felt!] = verdi;
  }
  await validateConfiguration(usignert, logg);
  assert.deepEqual([usignert.mac.identity, usignert.mac.hardenedRuntime, usignert.mac.notarize], ["-", false, false]);
});

const ALLE = { CSC_LINK: "TUlJ", CSC_KEY_PASSWORD: "passord", APPLE_API_KEY: "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----", APPLE_API_KEY_ID: "ABC123", APPLE_API_ISSUER: "1234-5678" };

test("pakk.mjs: uten hemmelighetene blir Mac-appen ad hoc-signert, også når GitHub gir tomme verdier", () => {
  for (const env of [{ PATH: "/bin" }, { PATH: "/bin", CSC_LINK: "", CSC_KEY_PASSWORD: "", APPLE_API_KEY: "", APPLE_API_KEY_ID: " ", APPLE_API_ISSUER: "", APPLE_TEAM_ID: "" }]) {
    const valg = pakk.signeringsvalg(env, "mac");
    assert.equal(valg.modus, "ad-hoc");
    assert.deepEqual(valg.argumenter, ["-c.mac.identity=-", "-c.mac.hardenedRuntime=false", "-c.mac.notarize=false"]);
    assert.equal(valg.env.CSC_IDENTITY_AUTO_DISCOVERY, "false");
    for (const n of [...pakk.MAC_HEMMELIGHETER, "APPLE_TEAM_ID"]) assert.ok(!(n in valg.env), `${n} skal være fjernet`);
    assert.equal(valg.env.PATH, "/bin");
  }
});

test("pakk.mjs: med alle hemmelighetene signeres og notariseres Mac-appen, og signeringen må lykkes", () => {
  const valg = pakk.signeringsvalg({ ...ALLE, CSC_IDENTITY_AUTO_DISCOVERY: "false", APPLE_ID: "x@example.org", APPLE_APP_SPECIFIC_PASSWORD: "y", APPLE_KEYCHAIN_PROFILE: "z" }, "mac");
  assert.equal(valg.modus, "developer-id");
  assert.deepEqual(valg.argumenter, ["-c.forceCodeSigning=true"]);
  // Ellers finner ikke electron-builder identiteten i sertifikatet, og den notariserer alltid med API-nøkkelen.
  for (const n of ["CSC_IDENTITY_AUTO_DISCOVERY", "APPLE_ID", "APPLE_APP_SPECIFIC_PASSWORD", "APPLE_KEYCHAIN_PROFILE"]) assert.ok(!(n in valg.env), n);
  for (const [n, v] of Object.entries(ALLE)) assert.equal(valg.env[n], v);
});

test("pakk.mjs: med bare noen av hemmelighetene stopper bygget, og feilen viser navnene, ikke verdiene", () => {
  const { APPLE_API_ISSUER: _, ...nesten } = ALLE;
  assert.throws(() => pakk.signeringsvalg(nesten, "mac"), (e: Error) => {
    assert.match(e.message, /^Signeringen for Mac mangler APPLE_API_ISSUER\./);
    for (const v of Object.values(nesten)) assert.ok(!e.message.includes(v), "verdien står i feilen");
    return true;
  });
  assert.throws(() => pakk.signeringsvalg({ CSC_LINK: "TUlJ", CSC_KEY_PASSWORD: "" }, "mac"), /mangler CSC_KEY_PASSWORD, APPLE_API_KEY, APPLE_API_KEY_ID, APPLE_API_ISSUER\./);

  // Som skript: stopper før electron-builder, med kode 1.
  const r = spawnSync(process.execPath, [path.join(REPO, "app", "pakk.mjs"), "--mac", "--dir"], {
    cwd: midl,
    encoding: "utf8",
    env: { PATH: process.env.PATH ?? "", CSC_LINK: "TUlJ" },
  });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /pakk: Signeringen for Mac mangler CSC_KEY_PASSWORD/);
  assert.doesNotMatch(r.stdout + r.stderr, /TUlJ|electron-builder {2}version/);
});

test("pakk.mjs: flere plattformer i ett bygg stopper før electron-builder, også med hemmelighetene satt", () => {
  for (const a of [["--mac", "--win", "--dir"], ["-mw", "--dir"]]) {
    const r = spawnSync(process.execPath, [path.join(REPO, "app", "pakk.mjs"), ...a], {
      cwd: midl,
      encoding: "utf8",
      env: { PATH: process.env.PATH ?? "", ...ALLE },
    });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /^pakk: (Bygg én plattform om gangen|Skriv valgene hver for seg)/);
    assert.doesNotMatch(r.stdout + r.stderr, /TUlJ|electron-builder {2}version/);
  }
});

test("pakk.mjs: i GitHub Actions stopper Developer ID før signeringen når APPLE_TEAM_ID mangler", () => {
  for (const tom of [{}, { APPLE_TEAM_ID: "" }]) {
    assert.throws(() => pakk.signeringsvalg({ ...ALLE, ...tom, GITHUB_ACTIONS: "true" }, "mac"), (e: Error) => {
      assert.match(e.message, /^Signeringen for Mac mangler APPLE_TEAM_ID\./);
      for (const v of Object.values(ALLE)) assert.ok(!e.message.includes(v), "verdien står i feilen");
      return true;
    });
  }
  assert.equal(pakk.signeringsvalg({ ...ALLE, APPLE_TEAM_ID: "ABCDE12345", GITHUB_ACTIONS: "true" }, "mac").modus, "developer-id");
  // Lokalt trengs den ikke, og uten hemmelighetene blir det ad hoc også i GitHub Actions.
  assert.equal(pakk.signeringsvalg({ ...ALLE }, "mac").modus, "developer-id");
  assert.equal(pakk.signeringsvalg({ GITHUB_ACTIONS: "true" }, "mac").modus, "ad-hoc");
});

test("pakk.mjs: Mac-sertifikatet sendes aldri til Windows-bygget, men Windows-signeringen går gjennom", () => {
  const valg = pakk.signeringsvalg({ ...ALLE, APPLE_TEAM_ID: "TEAM", WIN_CSC_LINK: "d2lu", WIN_CSC_KEY_PASSWORD: "p", AZURE_CLIENT_ID: "a" }, "win");
  assert.equal(valg.modus, "ikke-mac");
  assert.deepEqual(valg.argumenter, []);
  for (const n of [...pakk.MAC_HEMMELIGHETER, "APPLE_TEAM_ID"]) assert.ok(!(n in valg.env), n);
  assert.deepEqual([valg.env.WIN_CSC_LINK, valg.env.WIN_CSC_KEY_PASSWORD, valg.env.AZURE_CLIENT_ID], ["d2lu", "p", "a"]);
  assert.ok(!("WIN_CSC_LINK" in pakk.signeringsvalg({ WIN_CSC_LINK: "" }, "win").env), "tom verdi fjernes");
});

test("pakk.mjs: plattformen, argumentene og «--publish never»", () => {
  assert.equal(pakk.malplattform(["--mac"], "linux"), "mac");
  assert.equal(pakk.malplattform(["--win"], "darwin"), "win");
  assert.equal(pakk.malplattform(["--linux", "dir"], "darwin"), "linux");
  assert.equal(pakk.malplattform(["--dir"], "darwin"), "mac");
  assert.equal(pakk.malplattform(["--dir"], "win32"), "win");
  assert.equal(pakk.malplattform(["--mac", "-m", "--dir", "-c.mac.identity=-"], "linux"), "mac", "samme plattform to ganger");
  // Ett bygg gjelder én plattform, så Mac-sertifikatet aldri følger med til et annet bygg.
  for (const a of [["--mac", "--win"], ["--win", "--mac"], ["-m", "-w"], ["--linux", "--macos"]]) {
    assert.throws(() => pakk.malplattform(a, "darwin"), /^Error: Bygg én plattform om gangen\. Her er \w+ og \w+ valgt\./, a.join(" "));
  }
  for (const a of [["-mw"], ["--dir", "-wl"]]) {
    assert.throws(() => pakk.malplattform(a, "darwin"), /^Error: Skriv valgene hver for seg, ikke sammenslått som «-\w+»\./, a.join(" "));
  }
  const valg = { argumenter: ["-c.mac.identity=-"] };
  assert.deepEqual(pakk.byggeargumenter(["--mac"], valg), ["--mac", "-c.mac.identity=-", "--publish", "never"]);
  // Rettighetene med Apple Events bare for Mac i private testbygg. Ellers gjelder electron-builder.yml.
  assert.deepEqual(pakk.rettighetsargumenter("mac", true), [
    `-c.mac.entitlements=${ABONNEMENT}`,
    `-c.mac.extendInfo.NSAppleEventsUsageDescription=${pakk.APPLE_EVENTS_TEKST}`,
  ]);
  for (const [mal, abonnement] of [["mac", false], ["win", true], ["linux", true], ["win", false]] as const) {
    assert.deepEqual(pakk.rettighetsargumenter(mal, abonnement), [], `${mal} ${abonnement}`);
  }
  assert.ok(fs.existsSync(path.join(REPO, pakk.ABONNEMENT_RETTIGHETER)));
  assert.match(les("app/pakk.mjs"), /valg\.argumenter\.push\(\.\.\.rettighetsargumenter\(mal, abonnement\), \.\.\.royktest\.ekstra\);/);
  assert.deepEqual(pakk.byggeargumenter(["--mac", "--publish", "always"], valg), ["--mac", "--publish", "always", "-c.mac.identity=-"]);
});

test("pakk.mjs: API-nøkkelen skrives til en fil bare eieren kan lese, og fjernes etterpå", { skip: process.platform === "win32" && "filrettighetene er POSIX" }, () => {
  const nokkel = pakk.apiNokkelfil("-----BEGIN PRIVATE KEY-----\r\nabc\r\n-----END PRIVATE KEY-----", midl);
  assert.equal(path.basename(nokkel.sti), "AuthKey.p8");
  assert.equal(fs.readFileSync(nokkel.sti, "utf8"), "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n");
  assert.equal(fs.statSync(nokkel.sti).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.dirname(nokkel.sti)).mode & 0o777, 0o700);
  nokkel.rydd();
  assert.ok(!fs.existsSync(path.dirname(nokkel.sti)));
  // En sti brukes som den er. Noe annet stopper bygget.
  const sti = path.join(midl, "AuthKey_X.p8");
  fs.writeFileSync(sti, "x");
  assert.equal(pakk.apiNokkelfil(sti, midl).sti, sti);
  assert.throws(() => pakk.apiNokkelfil("ikke en nøkkel", midl), /verken innholdet i en \.p8-fil eller stien til en/);
});

test("package.json: pakkeskriptene går gjennom app/pakk.mjs, og pakk.mjs er ikke med i appen", () => {
  const skript = (JSON.parse(les("package.json")) as Obj).scripts;
  for (const [navn, arg] of [["pakk", ""], ["pakk:mac", " --mac"], ["pakk:win", " --win"], ["pakk:katalog", " --dir"]]) {
    assert.equal(skript[navn], `npm run bygg:app && node app/pakk.mjs${arg}`, navn);
  }
  const filer = bygger.files as (string | { from?: string; to?: string; filter?: string[] })[];
  assert.ok(!filer.some((f) => f === "app/**" || JSON.stringify(f).includes("pakk.mjs")));
});

/* ---------- Arbeidsflyten ---------- */

const UTGIVELSE_HVIS = "(github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v') && !contains(github.ref_name, '-')) || (github.event_name == 'workflow_dispatch' && inputs.utgivelse && (github.ref == 'refs/heads/main' || github.ref == format('refs/heads/{0}', github.event.repository.default_branch) || startsWith(github.ref, 'refs/tags/v')))";
const stegIJobb = (jobb: string) => flyt.jobs[jobb].steps as Obj[];
const steg = (jobb: string, navn: string) => stegIJobb(jobb).find((s) => s.name === navn)!;

test("arbeidsflyten: «signert» kjører bare for utgivelser, i miljøet «utgivelse», etter «bygg», uten skrivetilgang", () => {
  const signert = flyt.jobs.signert as Obj;
  assert.equal(signert.environment, "utgivelse");
  assert.deepEqual(signert.needs, ["bygg", "fra-main", "pakker"]);
  assert.equal(signert.if, UTGIVELSE_HVIS);
  assert.ok(flyt.jobs.utgivelse.if.endsWith("(" + UTGIVELSE_HVIS + ")"), "utgivelsen krever samme godkjente ref");
  assert.equal(signert.permissions, undefined, "bare lesetilgang");
  assert.equal(signert.strategy.matrix.plattform, "${{ fromJSON(inputs.plattform == 'Mac' && '[\"mac\"]' || '[\"mac\",\"win\"]') }}");
  for (const jobb of ["bygg", "utgivelse"]) assert.equal(flyt.jobs[jobb].environment, undefined, jobb);
});

test("arbeidsflyten: Mac kan gis ut alene, mens Windows og Linux kan røyktestes hver for seg", () => {
  const input = flyt.on.workflow_dispatch.inputs.plattform;
  assert.equal(input.type, "choice");
  assert.equal(input.default, "Begge");
  assert.deepEqual(input.options, ["Begge", "Mac", "Windows", "Linux"]);
  const bygg = flyt.jobs.bygg;
  assert.equal(bygg.if, "github.event_name != 'workflow_dispatch' || inputs.utgivelse || inputs.plattform != 'Linux'");
  assert.equal(bygg.strategy.matrix.plattform, '${{ fromJSON(inputs.plattform == \'Mac\' && \'["mac"]\' || github.event_name == \'workflow_dispatch\' && !inputs.utgivelse && inputs.plattform == \'Windows\' && \'["win"]\' || \'["mac","win"]\') }}');
  assert.equal(bygg["runs-on"], "${{ matrix.plattform == 'mac' && 'macos-latest' || 'windows-latest' }}");
  assert.deepEqual(flyt.jobs.linux, {
    name: "Linux-testpakke",
    if: "github.event_name == 'workflow_dispatch' && !inputs.utgivelse && inputs.plattform == 'Linux'",
    uses: "./.github/workflows/linux-test.yml",
  });
});

test("arbeidsflyten: Linux-testpakken kan kjøres alene eller fra Skrivebordsapp, uten signeringshemmeligheter", () => {
  const linux = yaml.load(les(".github/workflows/linux-test.yml")) as Obj;
  assert.deepEqual(linux.on, { workflow_dispatch: null, workflow_call: null });
  assert.deepEqual(linux.permissions, { contents: "read" });
  for (const jobb of Object.values(linux.jobs as Obj)) {
    assert.equal(jobb.environment, undefined);
    assert.doesNotMatch(JSON.stringify(jobb), /secrets\./);
  }
  const royk = (linux.jobs.linux.steps as Obj[]).find((s) => s.name === "Røyktest av den pakkede appen")!;
  assert.match(royk.run, /program="\$\(realpath -e ut\/linux-unpacked\/leiv\)"/);
  assert.match(royk.run, /profile leiv-royktest "\$program" flags=\(unconfined\) \{\n  userns,\n\}/);
  assert.match(royk.run, /profile leiv-royktestbygg "\$royktestbygg" flags=\(unconfined\) \{\n  userns,\n\}/);
  // Testpakken avviser fjernstyringen. Den grafiske testen går mot røyktestbygget.
  assert.match(royk.run, /xvfb-run -a node app\/royktest\.mjs --uten-fjernstyring "\$program"/);
  assert.match(royk.run, /xvfb-run -a node app\/royktest\.mjs "\$royktestbygg"/);
  const stegnavn = (linux.jobs.linux.steps as Obj[]).map((s) => String(s.name));
  assert.ok(stegnavn.indexOf("Bygg røyktestbygget") > stegnavn.indexOf("Bygg testpakken"));
  assert.ok(stegnavn.indexOf("Bygg røyktestbygget") < stegnavn.indexOf("Røyktest av den pakkede appen"));
  assert.equal((linux.jobs.linux.steps as Obj[]).find((s) => s.name === "Bygg røyktestbygget")!.run, "node app/pakk.mjs --dir --royktestbygg");
  // Opplastingen tar bare testpakken, ikke røyktestbygget.
  assert.match(les(".github/workflows/linux-test.yml"), /tar -C ut -czf ut\/Leiv-linux-x64-test\.tar\.gz linux-unpacked\n/);
  assert.match(royk.run, /XDG_DATA_HOME="\$XDG_RUNTIME_DIR\/data"/);
  const egenSesjon = royk.run.split("dbus-run-session -- ")[1]!;
  assert.ok(egenSesjon.indexOf("gnome-keyring-daemon --unlock --components=secrets") >= 0);
  assert.ok(egenSesjon.indexOf("app/royktest.mjs") > egenSesjon.indexOf("gnome-keyring-daemon"));
});

test("arbeidsflyten: utgivelser krever en commit på main eller standardgrenen, kontrollert før signering", () => {
  const jobb = flyt.jobs["fra-main"] as Obj;
  assert.equal(jobb.if, UTGIVELSE_HVIS, "samme betingelse som «signert» og «utgivelse»");
  assert.equal(jobb.environment, undefined);
  assert.equal(jobb.permissions, undefined, "bare lesetilgang");
  assert.doesNotMatch(JSON.stringify(jobb), /secrets\./);
  const ut = stegIJobb("fra-main").find((s) => String(s.uses).startsWith("actions/checkout@"))!;
  assert.equal(ut.with["persist-credentials"], false);
  assert.equal(ut.with["fetch-depth"], 0, "hele historikken, så origin/main finnes");
  const kontroll = steg("fra-main", "Kontroller utgivelsesref");
  assert.equal(kontroll.env.STANDARDGREN, "${{ github.event.repository.default_branch }}");
  assert.match(kontroll.run, /git merge-base --is-ancestor "\$GITHUB_SHA" origin\/main/);
  assert.match(kontroll.run, /git merge-base --is-ancestor "\$GITHUB_SHA" "refs\/remotes\/origin\/\$STANDARDGREN"/);
  assert.ok((flyt.jobs.signert.needs as string[]).includes("fra-main"));
  assert.ok((flyt.jobs.utgivelse.needs as string[]).includes("fra-main"));
});

test("oppskriften: bare eieren kan lage taggene for utgivelser, og utgivelser kan ikke endres", () => {
  const docs = les("docs/utvikling.md");
  const punkt = /\n5\. \*\*Regelsett for tagg(?:er|ene)\.\*\*([^\n]*)/.exec(docs)?.[1] ?? "";
  for (const k of ["`v*`", "Restrict creations", "Restrict updates", "Restrict deletions", "Repository admin", "Immutable releases"]) {
    assert.ok(punkt.includes(k), `mangler ${k}`);
  }
  assert.match(docs, /6\. \*\*Prøv\.\*\* Kjør Skrivebordsapp for hånd fra grenen `main`/);
});

test("arbeidsflyten: «signert» og «bygg» installerer pakkene uten installasjonsskript", () => {
  for (const jobb of ["bygg", "signert"]) {
    const kjor = stegIJobb(jobb)
      .map((s) => String(s.run ?? ""))
      .filter((r) => /\bnpm (ci|install)\b/.test(r));
    assert.deepEqual(kjor, ["npm ci --ignore-scripts"], jobb);
  }
});

test("arbeidsflyten: utgivelsen attesterer filene, så de kan kontrolleres med gh attestation verify", () => {
  const u = flyt.jobs.utgivelse as Obj;
  assert.deepEqual(u.permissions, { contents: "write", "id-token": "write", attestations: "write" });
  const attest = stegIJobb("utgivelse").find((s) => String(s.uses).startsWith("actions/attest-build-provenance@"))!;
  assert.ok(attest, "mangler attesteringen");
  assert.equal(attest.with["subject-checksums"], "ut/SHA256SUMS.txt");
  assert.equal(attest.if, "github.event.repository.visibility == 'public'");
  const lag = steg("utgivelse", "Lag utgivelsen");
  assert.equal(lag.env.ATTESTERT, "${{ steps.attestering.outcome == 'success' }}");
  assert.match(lag.run, /if \[ "\$ATTESTERT" = true \]; then/);
  const navn = stegIJobb("utgivelse").map((s) => s.name);
  assert.ok(navn.indexOf("Kontrollsummer") < navn.indexOf(attest.name) && navn.indexOf(attest.name) < navn.indexOf("Lag utgivelsen"));
});

test("arbeidsflyten: hemmelighetene står bare i env i stegene for pakking og kontroll i «signert»", () => {
  const brukt: Record<string, string[]> = {};
  for (const [jobb, innhold] of Object.entries(flyt.jobs as Obj)) {
    for (const s of (innhold.steps ?? []) as Obj[]) {
      const utenEnv = JSON.stringify({ ...s, env: undefined });
      assert.doesNotMatch(utenEnv, /secrets\./, `${jobb}: ${s.name}: hemmeligheter utenfor env`);
      for (const [navn, verdi] of Object.entries((s.env ?? {}) as Obj)) {
        const m = /^\$\{\{ secrets\.(\w+) \}\}$/.exec(String(verdi));
        if (!m) {
          assert.doesNotMatch(String(verdi), /secrets\./, `${jobb}: ${navn}`);
          continue;
        }
        assert.equal(m[1], navn, `${jobb}: ${navn} skal ha hemmeligheten med samme navn`);
        (brukt[`${jobb}: ${s.name}`] ??= []).push(navn);
      }
    }
    assert.doesNotMatch(JSON.stringify({ ...innhold, steps: undefined }), /secrets\./, `${jobb}: hemmeligheter på jobbnivå`);
  }
  assert.deepEqual(brukt, {
    "signert: Pakk, signer og notariser (macOS)": ["CSC_LINK", "CSC_KEY_PASSWORD", "APPLE_API_KEY", "APPLE_API_KEY_ID", "APPLE_API_ISSUER", "APPLE_TEAM_ID"],
    "signert: Kontroller signaturen og notariseringen (macOS)": ["APPLE_TEAM_ID"],
    "signert: Pakk (Windows)": ["WIN_CSC_LINK", "WIN_CSC_KEY_PASSWORD"],
  });
});

test("arbeidsflyten: pakkingen gir bare Windows-sertifikatet til Windows-jobben", () => {
  const usignert = steg("bygg", "Pakk (usignert)");
  assert.equal(usignert.run, 'node app/pakk.mjs "--$PLATTFORM"');
  assert.equal(usignert.env.PLATTFORM, "${{ matrix.plattform }}");
  const mac = steg("signert", "Pakk, signer og notariser (macOS)");
  assert.deepEqual([mac.id, mac.if, mac.run], ["mac", "matrix.plattform == 'mac'", "node app/pakk.mjs --mac"]);
  const win = steg("signert", "Pakk (Windows)");
  assert.deepEqual([win.if, win.run], ["matrix.plattform == 'win'", "node app/pakk.mjs --win"]);
  assert.deepEqual(win.env, { WIN_CSC_LINK: "${{ secrets.WIN_CSC_LINK }}", WIN_CSC_KEY_PASSWORD: "${{ secrets.WIN_CSC_KEY_PASSWORD }}" });
  // Det samme steget for lerretet i begge jobbene.
  assert.deepEqual(steg("signert", "Lerretet for Intel-appen (macOS)"), steg("bygg", "Lerretet for Intel-appen (macOS)"));
  // Ingen npm-buffer og ingen GitHub-nøkkel igjen i jobben med hemmelighetene.
  const signert = stegIJobb("signert");
  assert.equal(signert.find((s) => String(s.uses).startsWith("actions/checkout@"))!.with["persist-credentials"], false);
  assert.equal(signert.find((s) => String(s.uses).startsWith("actions/setup-node@"))!.with["package-manager-cache"], false);
});

test("arbeidsflyten: med signering kontrolleres signaturen, Gatekeeper, billetten, Team ID, hardened runtime og rettighetene", () => {
  const k = steg("signert", "Kontroller signaturen og notariseringen (macOS)");
  assert.equal(k.if, "matrix.plattform == 'mac'");
  assert.equal(k.env.SIGNERING, "${{ steps.mac.outputs.signering }}");
  const run = String(k.run);
  assert.match(run, /if \[ "\$SIGNERING" != "developer-id" \]; then\n\s*echo "::error::[^"\n]+"\n\s*exit 1\n\s*fi/);
  for (const m of [
    /codesign --verify --deep --strict --verbose=2 "\$app"/,
    /spctl -a -vv "\$app"/,
    /grep -q "source=Notarized Developer ID"/,
    // Med Gatekeeper av på maskinen vurderes appen likevel, uavhengig av innstillingen.
    /elif command -v syspolicy_check > \/dev\/null; then\n\s*syspolicy_check distribution "\$app"\n\s*else/,
    /xcrun stapler validate "\$app"/,
    /grep -qx "TeamIdentifier=\$APPLE_TEAM_ID"/,
    /grep -q "\(runtime\)"/,
    /codesign -d --entitlements - --xml "\$app"/,
    /plutil -convert json -o - build\/entitlements\.mac\.plist/,
    /sjekk_hjelper node\/node node no\.leiv\.app\.runtime/,
    /sjekk_hjelper tale\/leiv-tale tale no\.leiv\.app\.tale/,
    /sjekk_hjelper hvelv\/leiv-migrering migrering no\.leiv\.app\.node/,
    /codesign -d --entitlements - --xml "\$program"/,
    /grep -qx "Identifier=\$id"/,
  ]) {
    assert.match(run, m);
  }
  for (const app of ["ut/mac-arm64/Leiv.app", "ut/mac/Leiv.app"]) assert.ok(run.includes(app), app);
  // Merket for teksten i utgivelsen skrives sist, etter alle kontrollene.
  assert.ok(run.trimEnd().endsWith('echo "Developer ID, notarisert og stiftet" > ut/mac-signert.txt'));
  // Røyktesten kjører den signerte appen (serveren og rastreringen med hardened runtime).
  const roykt = String(steg("signert", "Røyktest av utgivelsen (macOS)").run);
  assert.match(roykt, /node app\/roykkontroll\.mjs "\$intel" x64/);
  // Den signerte appen avviser fjernstyringsvalgene, så røyktesten går uten Playwright.
  assert.match(roykt, /node app\/royktest\.mjs --uten-fjernstyring "\$app\/Contents\/MacOS\/Leiv"/);
  assert.match(String(steg("signert", "Røyktest av utgivelsen (Windows)").run), /node app\/royktest\.mjs --uten-fjernstyring ut\/win-unpacked\/Leiv\.exe/);
  // pakk.mjs gir modusen videre til steget.
  assert.match(les("app/pakk.mjs"), /fs\.appendFileSync\(process\.env\.GITHUB_OUTPUT, `signering=\$\{valg\.modus\}\\n`\)/);
});

test("arbeidsflyten: utgivelsen bruker filene fra «signert», ikke de usignerte fra «bygg»", () => {
  const last = stegIJobb("utgivelse").find((s) => String(s.uses).startsWith("actions/download-artifact@"))!;
  assert.equal(last.with.pattern, "utgivelse-*");
  const opp = stegIJobb("signert").find((s) => String(s.uses).startsWith("actions/upload-artifact@"))!;
  assert.equal(opp.with.name, "utgivelse-${{ matrix.plattform }}");
  assert.match(opp.with.path, /ut\/mac-signert\.txt/);
  const bygg = stegIJobb("bygg").filter((s) => String(s.uses).startsWith("actions/upload-artifact@")).map((s) => s.with.name);
  assert.ok(bygg.every((n: string) => !n.startsWith("utgivelse-")), JSON.stringify(bygg));
});

const UTEN_BASH = process.platform === "win32" ? "utgivelsesjobben kjører på Linux" : spawnSync("bash", ["-c", "true"]).status !== 0 && "bash mangler";
test("lisensvedlegget pakker de sporede filene fra arbeidsmappen og kontrollerer innholdet", { skip: process.platform === "win32" }, async () => {
  const mappe = fs.mkdtempSync(path.join(midl, "lisenser-"));
  const sti = (navn: string) => path.join(mappe, navn);
  const filer = ["LICENSE", "THIRD_PARTY_NOTICES.md", "ui/src/assets/leverandorer/KILDER.md", "vendor/lisenser/kilder/med mellomrom.zip"];
  for (const navn of filer) {
    fs.mkdirSync(path.dirname(sti(navn)), { recursive: true });
    fs.writeFileSync(sti(navn), Buffer.concat([Buffer.from(navn), Buffer.from([0, 255, 10])]));
  }
  // En Git-indeks uten historikk eller fjernlager er nok etter utsjekkingen.
  for (const args of [["init", "-q"], ["add", "--", ...filer]]) {
    const git = spawnSync("git", args, { cwd: mappe, encoding: "utf8" });
    assert.equal(git.status, 0, git.stderr);
  }
  fs.writeFileSync(sti("vendor/lisenser/utelatt.txt"), "Usporet fil.");
  fs.mkdirSync(sti("ut"));
  const jobb = steg("utgivelse", "Lag lisensvedlegg fra byggets commit");
  assert.equal(jobb.shell, "python");
  const pakkVedlegg = () => spawnSync("python3", ["-c", jobb.run], { cwd: mappe, encoding: "utf8" });
  const resultat = pakkVedlegg();
  assert.equal(resultat.status, 0, resultat.stderr);
  const arkivfil = sti("ut/Leiv-lisenser.zip");
  const arkiv = await JSZip.loadAsync(fs.readFileSync(arkivfil));
  assert.deepEqual(Object.keys(arkiv.files).sort(), [...filer].sort());
  for (const navn of filer) assert.deepEqual(await arkiv.file(navn)!.async("nodebuffer"), fs.readFileSync(sti(navn)));
  fs.unlinkSync(arkivfil);
  fs.appendFileSync(sti(filer[3]!), "Endret etter utsjekking.");
  const endret = pakkVedlegg();
  assert.notEqual(endret.status, 0);
  assert.match(endret.stderr, /avviker fra byggets commit/);
});

test("Windows-kontrollen kommer før røyktest og opplasting av utgivelsesfilene", () => {
  const bygg = steg("bygg", "Last opp installasjonsfilene");
  assert.equal(bygg.if, "matrix.plattform != 'win' || github.event.repository.visibility == 'private'");
  const kontroller = steg("signert", "Kontroller Windows-utgiveren");
  assert.equal(kontroller.shell, "pwsh");
  assert.equal(kontroller.env.WINDOWS_UTGIVER, "${{ vars.WINDOWS_UTGIVER }}");
  assert.equal(kontroller.env.PRIVAT, "${{ github.event.repository.visibility == 'private' }}");
  assert.ok(stegIJobb("signert").indexOf(kontroller) < stegIJobb("signert").indexOf(steg("signert", "Røyktest av utgivelsen (Windows)")));
  assert.match(kontroller.run, /Get-AuthenticodeSignature -LiteralPath \$fil/);
  assert.match(kontroller.run, /\$signatur\.Status -eq 'Valid'/);
  assert.match(kontroller.run, /\$signatur\.SignatureType -eq 'Authenticode'/);
  assert.match(kontroller.run, /\$signatur\.SignerCertificate\.Subject -ceq \$env:WINDOWS_UTGIVER/);
  assert.match(kontroller.run, /\$null -ne \$signatur\.TimeStamperCertificate/);
  assert.match(steg("signert", "Last opp filene til utgivelsen").with.path, /ut\/windows-kontroll\.txt/);
  assert.equal(steg("utgivelse", "Lag utgivelsen").env.WINDOWS_STATUS, "${{ steps.windows.outputs.status }}");
});

test("Windows skiller mellom en usignert privat prøve og en utgivelse", { skip: process.platform !== "win32" }, async (t) => {
  const rot = fs.mkdtempSync(path.join(midl, "win-"));
  const ut = path.join(rot, "ut");
  fs.mkdirSync(path.join(ut, "win-unpacked"), { recursive: true });
  const fil = path.join(ut, "Leiv-1.0.0-windows-x64.exe");
  const bygg = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "Add-Type -TypeDefinition 'class Prove { public static void Main() {} }' -OutputType ConsoleApplication -OutputAssembly $env:PROVEFIL",
  ], { encoding: "utf8", env: { ...process.env, PROVEFIL: fil } });
  assert.equal(bygg.status, 0, bygg.stderr);
  fs.copyFileSync(fil, path.join(ut, "win-unpacked/Leiv.exe"));
  const kontroller = (privat: boolean, forventetUtgiver: string) => spawnSync("pwsh", [
    "-NoProfile", "-NonInteractive", "-Command", steg("signert", "Kontroller Windows-utgiveren").run,
  ], { cwd: rot, encoding: "utf8", env: { ...process.env, PRIVAT: String(privat), WINDOWS_UTGIVER: forventetUtgiver } });
  assert.notEqual(kontroller(false, "").status, 0);
  assert.notEqual(kontroller(true, "CN=En testutgiver").status, 0);
  const privat = kontroller(true, "");
  assert.equal(privat.status, 0, privat.stderr);
  assert.match(fs.readFileSync(path.join(ut, "windows-kontroll.txt"), "ascii"), /^usignert [a-f0-9]{64}/);

  const les = spawnSync("pwsh", ["-NoProfile", "-NonInteractive", "-Command",
    "$s = Get-AuthenticodeSignature -LiteralPath $env:PROVEFIL; if ($s.Status -eq 'Valid' -and $s.TimeStamperCertificate -and $s.SignatureType -eq 'Authenticode') { $s.SignerCertificate.Subject }",
  ], { encoding: "utf8", env: { ...process.env, PROVEFIL: process.execPath } });
  assert.equal(les.status, 0, les.stderr);
  const utgiver = les.stdout.trim();
  await t.test("Windows godtar bare den forventede utgiveren av en signert fil", { skip: !utgiver && "Denne Node-installasjonen mangler en gyldig tidsstemplet signatur." }, () => {
    fs.copyFileSync(process.execPath, fil);
    fs.copyFileSync(process.execPath, path.join(ut, "win-unpacked/Leiv.exe"));
    assert.notEqual(kontroller(false, "CN=En annen testutgiver").status, 0);
    const offentlig = kontroller(false, utgiver);
    assert.equal(offentlig.status, 0, offentlig.stderr);
    assert.match(fs.readFileSync(path.join(ut, "windows-kontroll.txt"), "ascii"), /^signert [a-f0-9]{64}/);
  });
});

test("den private Mac-betaen krever oppgradering av begge signerte diskbilder før utgivelsen", () => {
  const jobb = flyt.jobs.betaoppgradering;
  assert.deepEqual(jobb.needs, ["fra-main", "signert"]);
  assert.deepEqual(jobb.permissions, { contents: "read" });
  assert.equal(jobb.if, "needs.fra-main.outputs.prov_mac == 'true'");
  assert.deepEqual(jobb.strategy.matrix.ark, ["arm64", "x64"]);
  assert.equal(jobb.strategy["fail-fast"], false);
  const ned = jobb.steps.find((s: Obj) => s.uses?.startsWith("actions/download-artifact@"));
  assert.deepEqual(ned.with, { name: "utgivelse-mac", path: "${{ runner.temp }}/signert-mac", "digest-mismatch": "error" });
  const gamle = jobb.steps.find((s: Obj) => s.run?.includes("gh release download"));
  assert.match(gamle.run, /for versjon in 0\.3\.0-beta\.3 0\.3\.0-beta\.4 0\.3\.0-beta\.5; do/);
  assert.doesNotMatch(gamle.run, /beta\.6/);
  assert.equal((gamle.run.match(/test "\$sum" = [0-9a-f]{64}/g) || []).length, 6);
  const prove = jobb.steps.find((s: Obj) => s.id === "prove");
  assert.match(prove.run, /cp "\$RUNNER_TEMP\/signert-mac\/Leiv-0\.3\.0-beta\.6-mac-\$LEIV_TESTARK\.dmg" "\$kandidat"/);
  assert.ok(prove.run.indexOf("node app/betaoppgradering-mac.mjs") < prove.run.indexOf("shasum -a 256"));
  const port = String(flyt.jobs.utgivelse.if);
  for (const avhengighet of ["bygg", "fra-main", "signert"]) assert.ok(port.includes(`needs.${avhengighet}.result == 'success'`));
  assert.ok(port.includes("!cancelled()"));
  assert.ok(port.includes("needs.fra-main.outputs.prov_mac == 'true' && needs.betaoppgradering.result == 'success'"));
  assert.ok(port.includes("needs.fra-main.outputs.prov_mac == 'false' && needs.betaoppgradering.result == 'skipped'"));
  const navn = stegIJobb("utgivelse").map(s => s.name);
  const sjekk = navn.indexOf("Kontroller at diskbildene er de som bestod oppgraderingen");
  assert.ok(navn.indexOf("Faste navn") < sjekk && sjekk < navn.indexOf("Lag utgivelsen"));
});

test("andre utgivelser følger sitt vanlige løp, og en endret testkandidat stopper før opplasting", { skip: UTEN_BASH }, () => {
  const mappe = fs.mkdtempSync(path.join(midl, "migrering-"));
  fs.writeFileSync(path.join(mappe, "package.json"), JSON.stringify({ version: "0.3.0-beta.6" }));
  const utfil = path.join(mappe, "utdata");
  const tagg = steg("fra-main", "Taggen");
  assert.equal(tagg.env.PRIVAT, "${{ github.event.repository.private == true }}");
  for (const [privat, hendelse, ref, versjon, forventet] of [
    ["true", "workflow_dispatch", "main", "", "true"],
    ["true", "workflow_dispatch", "main", "0.3.0-beta.5", "false"],
    ["false", "workflow_dispatch", "main", "0.3.0-beta.4", "false"],
    ["true", "push", "v0.3.0", "", "false"],
  ]) {
    fs.writeFileSync(utfil, "");
    const r = spawnSync("bash", ["-c", tagg.run], { cwd: mappe,
      env: { ...process.env, PRIVAT: privat, HENDELSE: hendelse, REF_NAVN: ref, VERSJON_INN: versjon, GITHUB_OUTPUT: utfil } });
    assert.equal(r.status, 0);
    assert.ok(fs.readFileSync(utfil, "utf8").includes("prov_mac=" + forventet + "\n"));
  }
  for (const privat of ["false", ""]) {
    fs.writeFileSync(utfil, "");
    const r = spawnSync("bash", ["-c", tagg.run], { cwd: mappe, env: { ...process.env, PRIVAT: privat,
      HENDELSE: "workflow_dispatch", REF_NAVN: "main", VERSJON_INN: "0.3.0-beta.6", GITHUB_OUTPUT: utfil } });
    assert.notEqual(r.status, 0);
    assert.equal(fs.readFileSync(utfil, "utf8"), "");
  }
  const sjekk = steg("utgivelse", "Kontroller at diskbildene er de som bestod oppgraderingen");
  const katalog = path.join(mappe, "ut");
  fs.mkdirSync(katalog);
  for (const ark of ["arm64", "x64"]) fs.writeFileSync(path.join(katalog, "Leiv-mac-" + ark + ".dmg"), ark);
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const kjor = (x64: string) => spawnSync("bash", ["-c", sjekk.run], { cwd: mappe, env: { ...process.env, ARM64: hash("arm64"), X64: x64 } }).status;
  assert.equal(kjor(hash("x64")), 0);
  assert.notEqual(kjor(""), 0);
  fs.appendFileSync(path.join(katalog, "Leiv-mac-x64.dmg"), "endret");
  assert.notEqual(kjor(hash("x64")), 0);
});

test("utgivelsen krever verifisert Mac-signering og merker Windows-pakken for intern testing", { skip: UTEN_BASH }, () => {
  const run = String(steg("utgivelse", "Lag utgivelsen").run);
  const skript = "set -euo pipefail\n" + run.slice(0, run.indexOf("# Finnes taggen allerede"));
  const lag = (signert: boolean, attestert: boolean, windows = "signert", kunMac = false, tagg = "v0.4.0", notat = false) => {
    const mappe = fs.mkdtempSync(path.join(midl, "notater-"));
    fs.mkdirSync(path.join(mappe, "ut"));
    if (notat) {
      fs.mkdirSync(path.join(mappe, "docs"));
      fs.writeFileSync(path.join(mappe, "docs", `utgivelse-${tagg.slice(1)}.md`), "# Notater\n");
    }
    fs.writeFileSync(path.join(mappe, "ut", "SHA256SUMS.txt"), "abc  Leiv-mac-arm64.dmg\n");
    if (signert) fs.writeFileSync(path.join(mappe, "ut", "mac-signert.txt"), "Developer ID\n");
    const r = spawnSync("bash", ["-c", skript], { cwd: mappe, encoding: "utf8", env: {
      ...process.env, TAGG: tagg, WINDOWS_STATUS: windows, KUN_MAC: String(kunMac), ATTESTERT: String(attestert), COMMIT: "abc123", GITHUB_SERVER_URL: "https://github.com",
      GITHUB_REPOSITORY: "eksempel/utgivelser", GITHUB_RUN_ID: "17", GITHUB_RUN_ATTEMPT: "2",
    } });
    return { status: r.status, tekst: r.status === 0 ? fs.readFileSync(path.join(mappe, "notater.md"), "utf8") : r.stdout + r.stderr };
  };
  const usignert = lag(false, false);
  assert.equal(usignert.status, 1);
  assert.match(usignert.tekst, /Bekreftelsen på Mac-signering og notarisering mangler/);

  const signert = lag(true, true);
  assert.equal(signert.status, 0, signert.tekst);
  assert.match(signert.tekst, /^## Last ned\n/);
  assert.match(signert.tekst, /attestering fra GitHub/);
  assert.match(signert.tekst, /gh attestation verify Leiv-mac-arm64\.dmg --repo eksempel\/utgivelser/);
  const mac = lag(true, true, "", true);
  assert.equal(mac.status, 0, mac.tekst);
  assert.doesNotMatch(mac.tekst, /Windows/i);
  assert.match(mac.tekst, /Leiv-lisenser\.zip/);
  const privat = lag(true, false, "usignert");
  assert.equal(privat.status, 0, privat.tekst);
  assert.match(privat.tekst, /https:\/\/github\.com\/eksempel\/utgivelser\/actions\/runs\/17\/attempts\/2/);
  assert.match(privat.tekst, /https:\/\/github\.com\/eksempel\/utgivelser\/commit\/abc123/);
  assert.doesNotMatch(privat.tekst, /attestering fra GitHub/);
  assert.doesNotMatch(signert.tekst, /Åpne likevel|Kjør likevel/);
  assert.match(signert.tekst, /\n## Mac-appen er signert\n\n\*\*Mac:\*\*[^\n]*kontrollert av Apple/);
  assert.match(privat.tekst, /Windows-pakken er usignert/);
  assert.match(signert.tekst, /Windows har bekreftet .* signert av utgiveren/);
  assert.equal(lag(true, false, "ukjent").status, 1);
  assert.match(signert.tekst, /```\nabc {2}Leiv-mac-arm64\.dmg\n```\n$/);
  // En betaversjon sier øverst at Leiv fortsatt testes.
  const beta = lag(true, true, "", true, "v0.3.0-beta.7");
  assert.equal(beta.status, 0, beta.tekst);
  assert.match(beta.tekst, /^> \*\*Dette er en betaversjon\.\*\* Leiv testes fortsatt og kan ha feil\.[^\n]*\n\n## Last ned\n/);
  assert.doesNotMatch(lag(true, true, "", true, "v0.2.0-test1").tekst, /betaversjon/);
  // Notatene for versjonen lenkes til under merknaden, men bare når filen finnes i commiten.
  assert.doesNotMatch(beta.tekst, /hva som er nytt/);
  const medNotat = lag(true, true, "", true, "v0.3.0-beta.7", true);
  assert.equal(medNotat.status, 0, medNotat.tekst);
  assert.match(medNotat.tekst, /^> \*\*Dette er en betaversjon\.\*\*[^\n]*\n\nLes \[hva som er nytt i Leiv 0\.3\.0-beta\.7\]\(https:\/\/github\.com\/eksempel\/utgivelser\/blob\/v0\.3\.0-beta\.7\/docs\/utgivelse-0\.3\.0-beta\.7\.md\)\.\n\n## Last ned\n/);
  const utsjekk = stegIJobb("utgivelse").find((s) => String(s.uses).startsWith("actions/checkout@"))!;
  assert.ok(String(utsjekk.with["sparse-checkout"]).split("\n").includes("/docs/utgivelse-*.md"), "notatene må sjekkes ut");
  assert.match(lag(true, true, "", true, "v0.4.0", true).tekst, /^Les \[hva som er nytt i Leiv 0\.4\.0\]\([^)]*\/blob\/v0\.4\.0\/docs\/utgivelse-0\.4\.0\.md\)\.\n\n## Last ned\n/);

  // En betaversjon blir en vanlig utgivelse. Andre tillegg og en usignert Windows-pakke gir en forhåndsutgivelse.
  const valg = run.split("\n").filter((l) => /^\s*(forhand=\(\)|if \[\[.*forhand=)/.test(l)).join("\n");
  const forhand = (tagg: string, kunMac: boolean, windows: string) =>
    spawnSync("bash", ["-c", `set -euo pipefail\n${valg}\necho "\${forhand[*]:-vanlig}"`], {
      encoding: "utf8", env: { ...process.env, TAGG: tagg, KUN_MAC: String(kunMac), WINDOWS_STATUS: windows },
    }).stdout.trim();
  assert.equal(forhand("v0.3.0-beta.7", true, ""), "vanlig");
  assert.equal(forhand("v0.4.0", true, ""), "vanlig");
  assert.equal(forhand("v0.2.0-test1", true, ""), "--prerelease");
  assert.equal(forhand("v0.3.0-beta.7", false, "usignert"), "--prerelease");
  assert.equal(forhand("v0.3.0-beta.7", false, "signert"), "vanlig");
});

test("arbeidsflyten: «signert» har tid til to Mac-bygg og to notariseringer, og oppskriften sier hva du gjør ellers", () => {
  assert.ok(flyt.jobs.signert["timeout-minutes"] >= 90, String(flyt.jobs.signert["timeout-minutes"]));
  assert.match(les("docs/utvikling.md"), /6\. \*\*Prøv\.\*\*[^\n]*Går jobben ut på tid[^\n]*kjører du den på nytt/);
});

test("oppskriften: prøveversjonen består versjonskontrollen i «bygg», og kravet til plan for private repoer står der", { skip: UTEN_BASH }, () => {
  const docs = les("docs/utvikling.md");
  const versjon = (JSON.parse(les("package.json")) as Obj).version as string;
  const punkt5 = /\n6\. \*\*Prøv\.\*\*([^\n]*)/.exec(docs)![1]!;
  const utgivelser = /\n\*\*Utgivelser\.\*\*[^\n]*\n\n- ([^\n]*)/.exec(docs)![1]!;
  const eksempler = [...`${punkt5} ${utgivelser}`.matchAll(/`(\d+\.\d+\.\d+-[0-9A-Za-z.]+)`/g)].map((m) => m[1]!);
  assert.ok(eksempler.length >= 2, "eksemplene er borte");
  const kontroll = String(steg("bygg", "Taggen stemmer med versjonen i package.json").run);
  for (const eksempel of eksempler) {
    assert.ok(eksempel === versjon || eksempel.split("-")[0] === versjon, `${eksempel} stemmer ikke med package.json`);
    // Det samme skriptet som i arbeidsflyten, med versjonen fra skjemaet.
    const r = spawnSync("bash", ["-c", kontroll], { cwd: REPO, encoding: "utf8", env: { ...process.env, TAGG: `v${eksempel}` } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  }
  const annenVersjon = versjon.includes("-") ? `${versjon.split("-")[0]}-annen.1` : "9.9.9-test1";
  const feil = spawnSync("bash", ["-c", kontroll], { cwd: REPO, encoding: "utf8", env: { ...process.env, TAGG: `v${annenVersjon}` } });
  assert.equal(feil.status, 1, "kontrollen skal stoppe en annen versjon");
  const punkt4 = /\n4\. \*\*Hemmelighetene i GitHub\.\*\*([^\n]*)/.exec(docs)![1]!;
  assert.match(punkt4, /Er repoet privat, krever miljøhemmelighetene[^.]*GitHub Pro, Team eller Enterprise, og «Required reviewers» krever GitHub Enterprise\./);
});

test("pakk.mjs: røyktestbygget er en usignert katalog i ut/royktest med merket, og stopper med signeringsnøkler", () => {
  assert.deepEqual(pakk.royktestvalg(["--mac", "--arm64"], {}), { argumenter: ["--mac", "--arm64"], royktest: false, ekstra: [] });
  const valg = pakk.royktestvalg(["--mac", "--royktestbygg", "--arm64"], { CSC_LINK: "", WIN_CSC_LINK: " " });
  assert.deepEqual(valg.argumenter, ["--mac", "--arm64"]);
  assert.equal(valg.royktest, true);
  assert.deepEqual(valg.ekstra, ["--dir", "-c.directories.output=ut/royktest", "-c.extraMetadata.leivRoyktestbygg=true", "-c.forceCodeSigning=false"]);
  assert.equal(pakk.ROYKTESTMAPPE, "ut/royktest");
  for (const navn of pakk.SIGNERINGSNOKLER) {
    assert.throws(() => pakk.royktestvalg(["--win", "--royktestbygg"], { [navn]: "hemmelig-verdi" }),
      (e: Error) => e.message.includes(navn) && !e.message.includes("hemmelig-verdi"), navn);
  }
  for (const navn of [...pakk.MAC_HEMMELIGHETER, "APPLE_TEAM_ID", "WIN_CSC_LINK", "WIN_CSC_KEY_PASSWORD", "AZURE_CLIENT_SECRET"]) {
    assert.ok(pakk.SIGNERINGSNOKLER.includes(navn), navn);
  }
  assert.throws(() => pakk.royktestvalg(["--dir", "--royktestbygg", "--publish", "always"], {}), /publiseres aldri/);
  // Uten røyktestbygg er ingenting endret.
  assert.doesNotMatch(les("electron-builder.yml"), /leivRoyktestbygg/);
});

test("pakk.mjs: røyktestbygget stopper før electron-builder når signeringen for Mac finnes", () => {
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, GITHUB_ACTIONS: "true", APPLE_TEAM_ID: "TEAMID" };
  for (const navn of pakk.MAC_HEMMELIGHETER) env[navn] = "x";
  const r = spawnSync(process.execPath, [path.join(REPO, "app", "pakk.mjs"), "--mac", "--royktestbygg"], { env, encoding: "utf8", timeout: 30_000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /pakk: Et røyktestbygg kan ikke signeres\./);
  assert.doesNotMatch(r.stdout, /electron-builder/);
});

test("arbeidsflyten: den grafiske røyktesten bruker et eget røyktestbygg, og det lastes aldri opp", () => {
  const navn = stegIJobb("bygg").map((s) => String(s.name));
  const pakking = steg("bygg", "Pakk røyktestbygget");
  assert.ok(navn.indexOf("Pakk røyktestbygget") > navn.indexOf("Kontroller byggeinnstillingene"));
  assert.ok(navn.indexOf("Pakk røyktestbygget") < navn.indexOf("Røyktest (macOS)"));
  assert.match(String(pakking.run), /node app\/pakk\.mjs --mac --arm64 --royktestbygg/);
  assert.match(String(pakking.run), /node app\/pakk\.mjs --win --royktestbygg/);
  assert.doesNotMatch(JSON.stringify(pakking), /secrets\./);
  for (const jobb of ["bygg", "signert"]) {
    for (const s of stegIJobb(jobb).filter((s) => s.uses && String(s.uses).startsWith("actions/upload-artifact"))) {
      assert.doesNotMatch(String(s.with?.path), /royktest/, `${jobb}: ${s.name}`);
    }
    assert.ok(!stegIJobb(jobb).some((s) => /--royktestbygg/.test(String(s.run ?? "")) && s.env && JSON.stringify(s.env).includes("secrets.")), jobb);
  }
  assert.ok(!stegIJobb("signert").some((s) => /--royktestbygg/.test(String(s.run ?? ""))), "utgivelsen lager aldri røyktestbygg");
});

test("oppgraderingsprøven: den nye utgaven startes uten fjernstyring og må avvise valget", () => {
  const skript = les("app/betaoppgradering-mac.mjs");
  assert.match(skript, /if \(versjon === til\) return medNyApp\(\);/);
  assert.match(skript, /provAvvisning\(program, \["--remote-debugging-port=9222"\], env, \{ cwd: arbeid \}\)/);
  assert.match(skript, /assert\(avvist\.kode === 1 && !avvist\.devtools/);
  const ny = skript.slice(skript.indexOf("async function medNyApp()"), skript.indexOf("async function medApp("));
  assert.match(ny, /spawn\(program, \[\], \{ cwd: arbeid, env, stdio: "ignore" \}\)/);
  assert.match(ny, /kontrollerLagring\(til\);/);
  assert.match(ny, /await kontrollerNodeprove\(til\);/);
  assert.match(ny, /avsluttUtenProtokoll\(barn, avsluttet\)/);
});
