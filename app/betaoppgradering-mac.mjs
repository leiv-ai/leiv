// Prøver de utgitte diskbildene på en ny GitHub-maskin med egen brukerkonto og nøkkelring.
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { setTimeout as vent } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { krevTestmaskin, nyTestnokkelring, sikkerhet } from "./testnokkelring-mac.mjs";

const til = "0.3.0-beta.6";
// Fra beta 5 ligger nøklene i apphvelvet. Eldre betaer brukte nøkkelringen direkte.
const harApphvelv = versjon => !["0.3.0-beta.3", "0.3.0-beta.4"].includes(versjon);
const hash = tekst => createHash("sha256").update(tekst).digest("hex");

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  krevTestmaskin();
  const rot = fs.realpathSync(process.env.RUNNER_TEMP);
  const ark = process.env.LEIV_TESTARK;
  assert(["arm64", "x64"].includes(ark) && process.arch === ark);
  const fra = process.env.LEIV_TEST_FRA;
  assert(["0.3.0-beta.3", "0.3.0-beta.4", "0.3.0-beta.5"].includes(fra));
  if (process.argv[2] === "--nokkelprove") await provLagredeNokler(rot);
  else await oppgrader(rot, ark, fra);
}

async function provLagredeNokler(rot) {
  // Denne delen startes med den installerte appens signerte Node og laster koden fra samme app.
  const [modellId, koblingId] = process.argv.slice(3);
  const hjem = fs.realpathSync(process.env.LEIV_HJEM);
  assert(path.dirname(path.dirname(hjem)) === rot && path.basename(hjem) === "profil");
  const dist = path.resolve(path.dirname(process.execPath), "../app.asar.unpacked/dist");
  const { lesKonfig, hentNokkel, hentLagretNokkel } = await import(pathToFileURL(path.join(dist, "konfig.js")));
  const { listOpenAIModeller } = await import(pathToFileURL(path.join(dist, "leverandorer/openai.js")));
  const modell = lesKonfig().modeller.find(m => m.id === modellId);
  assert(modell && new URL(modell.baseUrl).hostname === "127.0.0.1");
  const modellnokkel = hentNokkel(modell);
  assert(modellnokkel);
  const modeller = await listOpenAIModeller(modell.baseUrl, modellnokkel);
  assert.deepEqual(modeller, ["testmodell"], "Den lokale prøvetjeneren avviste modellnøkkelen.");
  const passord = hentLagretNokkel(`kobling:${koblingId}:passord`);
  assert(passord, "Fant ikke det lagrede testpassordet.");
  process.stdout.write(hash(passord));
}

export async function ventPaGodkjentOkt(side) {
  // Først når appen har hentet status med gjeldende økt, viser den veiviseren eller arbeidsflaten.
  await side.locator(".veiviser, main#innhold").first().waitFor({ state: "visible", timeout: 45_000 });
  const godkjent = await side.evaluate(async () => {
    const okt = localStorage.getItem("leiv-okt");
    if (!okt) return false;
    const svar = await fetch("/api/tilgang", { headers: { "x-leiv-token": okt }, credentials: "omit", cache: "no-store" });
    return svar.status === 200;
  });
  assert(godkjent, "Appens økt ble ikke godtatt etter oppstarten.");
}

async function oppgrader(rot, ark, fra) {
  const { chromium } = await import("playwright-core");
  const { avsluttTestapp } = await import("./roykkontroll.mjs");
  const { avsluttUtenProtokoll, klarMonstre, loggstorrelse, provAvvisning, ventPaLogg } = await import("./royk-uten-fjernstyring.mjs");
  const kjor = promisify(execFile);
  const jobb = fs.mkdtempSync(path.join(rot, "leiv-oppgradering-"));
  const profil = path.join(jobb, "profil");
  const arbeid = path.join(jobb, "arbeid");
  const programmer = path.join(jobb, "Programmer");
  for (const mappe of [profil, arbeid, programmer]) fs.mkdirSync(mappe, { mode: 0o700 });
  const app = path.join(programmer, "Leiv.app");
  const nyApp = path.join(jobb, "Ny.app");
  const nodefil = path.join(app, "Contents/Resources/node/node");
  const program = path.join(app, "Contents/MacOS/Leiv");
  const env = { ...process.env, LEIV_HJEM: profil, LEIV_ELECTRON_DATA: path.join(jobb, "elektron"),
    LEIV_PORT: "4890", LEIV_IKKE_FLYTT: "1", LEIV_INGEN_SKALLMILJO: "1" };
  for (const navn of ["GH_TOKEN", "GITHUB_TOKEN", "NODE_PATH", "NODE_OPTIONS", "ELECTRON_RUN_AS_NODE",
    "LEIV_TOKEN", "LEIV_URL", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"]) delete env[navn];

  const modellnokkel = randomBytes(24).toString("hex");
  const passord = randomBytes(8).toString("hex");
  const epost = "test@example.invalid";
  const { default: imapkit } = await import("../test/fikstur/epost-tjener/imapkit.mjs");
  const { SMTPServer } = await import("../test/fikstur/epost-tjener/smtp-server.mjs");
  const pem = fs.readFileSync(new URL("../test/fikstur/epost-tjener/lokal-tls.pem", import.meta.url));
  const imap = imapkit({ secureConnection: true, credentials: { key: pem, cert: pem },
    users: { [epost]: { password: passord } }, storage: { INBOX: { messages: [] } } });
  let smtpInnlogginger = 0;
  const smtp = new SMTPServer({ secure: true, key: pem, cert: pem, logger: false,
    onAuth(auth, _okt, svar) {
      if (auth.username !== epost || auth.password !== passord) return svar(new Error("Avvist"));
      smtpInnlogginger++;
      svar(null, { user: epost });
    },
  });
  // Sertifikatkontrollen åpner først en kort tilkobling og lukker den før SMTP-innloggingen.
  smtp.on("error", e => { if (e.code !== "SocketError" || e.meta?.stage !== "connect") throw e; });
  await Promise.all([imap, smtp].map(tjener => new Promise(resolve => tjener.listen(0, "127.0.0.1", resolve))));
  let samtaler = 0;
  let oppslag = 0;
  const lokal = http.createServer((req, res) => {
    if (req.method === "POST" && req.url === "/v1/chat/completions" && req.headers.authorization === `Bearer ${modellnokkel}`) {
      req.resume();
      samtaler++;
      const linje = JSON.stringify({ choices: [{ delta: { content: "Oppgraderingsprøven er ferdig." }, finish_reason: "stop" }] });
      res.writeHead(200, { "Content-Type": "text/event-stream" }).end("data: " + linje + "\n\ndata: [DONE]\n\n");
      return;
    }
    if (req.method !== "GET" || req.url !== "/v1/models" || req.headers.authorization !== `Bearer ${modellnokkel}`) {
      res.writeHead(403).end();
      return;
    }
    oppslag++;
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ data: [{ id: "testmodell" }] }));
  });
  lokal.listen(0, "127.0.0.1");
  await once(lokal, "listening");
  let modellId, koblingId, prosjektId, hvelvId;
  const nokkelfil = path.join(profil, "nokler.json");
  const referansefil = path.join(profil, "nokkelring.id");
  const portfil = path.join(profil, "tmp/nokkel-4890");
  const kjorFil = (fil, args) => execFileSync(fil, args, { encoding: "utf8", timeout: 120_000 }).trim();
  const nokkelring = nyTestnokkelring();
  const tilgangsprove = path.join(jobb, "kontroller-nokkeltilgang");
  kjorFil("/usr/bin/xcrun", ["clang", "-fobjc-arc", "-Wno-deprecated-declarations", "-framework", "Foundation", "-framework", "Security",
    fileURLToPath(new URL("../test/fikstur/mac-nokkeltilgang.m", import.meta.url)), "-o", tilgangsprove]);

  function sjekkTilgangsliste(id) {
    const merke = "Leiv-apphvelv-1\n";
    const hode = Buffer.alloc(merke.length + 2 * 37);
    const fd = fs.openSync(path.join(profil, "apphvelv.bin"), "r");
    try { assert.equal(fs.readSync(fd, hode, 0, hode.length, 0), hode.length); }
    finally { fs.closeSync(fd); }
    const [type, profilId, omslagId, slutt] = hode.toString("ascii").split("\n");
    assert(type + "\n" === merke && profilId === id && /^[0-9a-f-]{36}$/.test(omslagId) && slutt === "",
      "Prøvepostens referanse mangler i hvelvet.");
    kjorFil(tilgangsprove, [nokkelring, omslagId, app, nodefil]);
    console.log("Tilgangslisten godtar Leiv og avviser den separate Node-kjøretiden.");
  }

  function kopierFraDiskbilde(versjon, mal) {
    const dmg = path.join(rot, versjon, `Leiv-mac-${ark}.dmg`);
    const volum = fs.mkdtempSync(path.join(jobb, "disk-"));
    kjorFil("hdiutil", ["attach", "-readonly", "-nobrowse", "-mountpoint", volum, dmg]);
    try {
      kjorFil("ditto", [path.join(volum, "Leiv.app"), mal]);
    } finally {
      kjorFil("hdiutil", ["detach", volum]);
    }
    const info = path.join(mal, "Contents/Info.plist");
    assert.equal(kjorFil("/usr/libexec/PlistBuddy", ["-c", "Print CFBundleIdentifier", info]), "no.leiv.app");
    assert.equal(kjorFil("/usr/libexec/PlistBuddy", ["-c", "Print CFBundleShortVersionString", info]), versjon);
    kjorFil("codesign", ["--verify", "--strict", "--deep", mal]);
    kjorFil("codesign", ["--verify", "-R", '=anchor apple generic and certificate leaf[subject.OU] = "ZQ9C62KRHV"', mal]);
    kjorFil("xcrun", ["stapler", "validate", mal]);
    for (const fil of ["Contents/MacOS/Leiv", "Contents/Resources/node/node"]) {
      assert.equal(kjorFil("lipo", ["-archs", path.join(mal, fil)]), ark === "x64" ? "x86_64" : "arm64");
    }
    if (versjon === til) {
      const pakket = path.join(mal, "Contents/Resources/app.asar.unpacked");
      const kilde = fs.realpathSync(process.env.GITHUB_WORKSPACE);
      const filer = ["LICENSE", "THIRD_PARTY_NOTICES.md", "ui/src/assets/leverandorer/KILDER.md"];
      for (const del of fs.readdirSync(path.join(kilde, "vendor/lisenser"), { recursive: true, withFileTypes: true })) {
        if (del.isFile()) filer.push(path.relative(kilde, path.join(del.parentPath, del.name)));
      }
      for (const fil of filer) {
        assert(fs.readFileSync(path.join(pakket, fil)).equals(fs.readFileSync(path.join(kilde, fil))), `Lisensvedlegget avviker i appen: ${fil}`);
      }
    }
    console.log(`Leiv ${versjon} (${ark}). Signatur, utgiver og notariseringsbillett er kontrollert.`);
  }

  /** Nøklene og tilgangsnøkkelen er lagret beskyttet, og nøkkelringoppføringen er den samme som før omstarten. */
  function kontrollerLagring(versjon) {
    for (const fil of [nokkelfil, portfil]) {
      const innhold = fs.readFileSync(fil, "utf8");
      assert(innhold.startsWith("Leiv-hvelv-1:") && !innhold.includes(modellnokkel) && !innhold.includes(passord),
        "Testopplysningene eller tilgangsnøkkelen manglet beskyttet lagring.");
      assert.equal(fs.statSync(fil).mode & 0o777, 0o600);
    }
    const id = fs.readFileSync(referansefil, "utf8");
    assert.match(id, /^[a-f0-9-]{36}$/);
    const finnPost = ["find-generic-password", "-s", "no.leiv.app.nokkelhvelv", "-a", id, nokkelring];
    if (harApphvelv(versjon)) {
      assert.throws(() => execFileSync("/usr/bin/security", finnPost, { stdio: "ignore" }),
        e => e.status === 44, "Den tidligere nøkkelringoppføringen skal være fjernet.");
      assert.equal(fs.statSync(path.join(profil, "apphvelv.bin")).mode & 0o777, 0o600);
      sjekkTilgangsliste(id);
    } else sikkerhet(finnPost);
    if (hvelvId) assert.equal(id, hvelvId, "Nøkkelringoppføringen ble byttet ved omstart.");
    hvelvId = id;
  }

  /** Den separate Node-kjøretiden får ikke åpne nøklene når de ligger i apphvelvet (eldre betaer: den får). */
  async function kontrollerNodeprove(versjon) {
    const forrige = oppslag;
    const prove = () => kjor(nodefil, [fileURLToPath(import.meta.url), "--nokkelprove", modellId, koblingId],
      { env, cwd: arbeid, timeout: 30_000 });
    if (harApphvelv(versjon)) {
      await assert.rejects(prove, e => e.code === 1 && e.stderr.includes("Nøklene til denne profilen åpnes i Leiv-appen."));
      assert.equal(oppslag, forrige);
    } else {
      const svar = await prove();
      assert(svar.stdout === hash(passord) && oppslag === forrige + 1);
    }
  }

  /**
   * Den nye utgaven avviser --remote-debugging-port (tryggeOppstartsvalg i app/regler.ts), så Playwright kan ikke styre
   * den. Den startes uten, og kontrolleres gjennom skrivebordsloggen (versjonen, serveren og hovedvinduet), filene,
   * nøkkelringen og tilgangslisten. Bruken av testnøklene i appen prøves med de eldre betaene før oppgraderingen.
   */
  async function medNyApp() {
    const avvist = await provAvvisning(program, ["--remote-debugging-port=9222"], env, { cwd: arbeid });
    assert(avvist.kode === 1 && !avvist.devtools, "Den nye utgaven godtok --remote-debugging-port.");
    const loggfil = path.join(profil, "logg", "skrivebord.log");
    const fra = loggstorrelse(loggfil);
    const barn = spawn(program, [], { cwd: arbeid, env, stdio: "ignore" });
    const avsluttet = once(barn, "exit");
    let bestod = false;
    try {
      const tekst = await ventPaLogg(loggfil, fra, klarMonstre(til), barn, 90_000);
      assert(tekst, "Den installerte appen ble ikke klar, eller hovedvinduet ble ikke vist.");
      kontrollerLagring(til);
      await kontrollerNodeprove(til);
      bestod = true;
    } finally {
      const slutt = await avsluttUtenProtokoll(barn, avsluttet);
      if (bestod) assert.equal(slutt?.[0], 0, "Appen avsluttet ikke normalt innen 15 sekunder.");
    }
    assert(!fs.existsSync(portfil), "Den gamle tjeneren ga ikke fra seg porten.");
    console.log(`Leiv ${til} startet med den oppgraderte profilen og nøkkelringen. Appen avsluttet normalt.`);
  }

  async function medApp(versjon, opprett = false) {
    if (versjon === til) return medNyApp();
    const barn = spawn(program, ["--remote-debugging-port=9222"], { cwd: arbeid, env, stdio: "ignore" });
    const avsluttet = once(barn, "exit");
    let nettleser;
    let bestod = false;
    try {
      const frist = Date.now() + 90_000;
      while (Date.now() < frist && barn.exitCode === null && barn.signalCode === null) {
        nettleser = await chromium.connectOverCDP("http://127.0.0.1:9222", { timeout: 1000 }).catch(() => null);
        if (nettleser) break;
        await vent(150);
      }
      assert(nettleser, "Kunne ikke åpne den installerte appen.");
      let side;
      while (!side && Date.now() < frist) {
        side = nettleser.contexts().flatMap(k => k.pages()).find(s => s.url().startsWith("http://127.0.0.1:4890/"));
        if (!side) await vent(200);
      }
      assert(side, "Hovedvinduet ble ikke klart.");
      await ventPaGodkjentOkt(side);
      const api = (sti, kropp) => side.evaluate(async ({ sti, kropp }) => {
        const svar = await fetch("/api/" + sti, {
          method: kropp ? "POST" : "GET",
          headers: { "content-type": "application/json", "x-leiv-token": localStorage.getItem("leiv-okt") },
          body: kropp ? JSON.stringify(kropp) : undefined,
        });
        if (!svar.ok) throw new Error(`Appen svarte ${svar.status} ved ${sti}.`);
        return svar.headers.get("content-type")?.startsWith("text/event-stream") ? svar.text() : svar.json();
      }, { sti, kropp });
      assert.equal((await api("leiv")).versjon, versjon);
      if (opprett) {
        const konfig = await api("modeller", { navn: "Oppgraderingstest", type: "openai-kompatibel", modell: "testmodell",
          baseUrl: `http://127.0.0.1:${lokal.address().port}/v1`, nokkel: modellnokkel });
        modellId = konfig.modeller.find(m => m.navn === "Oppgraderingstest").id;
        koblingId = (await api("koblinger", { katalogId: "annen-epost", navn: "Testkobling",
          verdier: { epost, passord, imapVert: "127.0.0.1", imapPort: String(imap.address().port),
            smtpVert: "127.0.0.1", smtpPort: String(smtp.server.address().port) } })).id;
        prosjektId = (await api("prosjekter", { navn: "Testprosjekt", mappe: arbeid })).id;
      }
      if (opprett && fra === "0.3.0-beta.3") {
        const gamle = JSON.parse(fs.readFileSync(nokkelfil, "utf8"));
        assert(gamle[modellId] === modellnokkel && gamle[`kobling:${koblingId}:passord`] === passord,
          "Beta 3 lagret ikke begge testopplysningene.");
        // En eldre bakgrunnstjeneste kan også være aktiv ved byttet. Den nye tjeneren skal stanse før første endring.
        const forBytte = [nokkelfil, portfil].map(fil => hash(fs.readFileSync(fil)));
        const ressurser = path.join(nyApp, "Contents/Resources");
        await assert.rejects(kjor(path.join(ressurser, "node/node"),
          [path.join(ressurser, "app.asar.unpacked/dist/cli.js"), "start", "--ikke-apne", "--port", "4891"],
          { cwd: arbeid, env, timeout: 15_000 }), feil => feil.code === 1 && feil.stderr.includes("Avslutt den eldre Leiv-appen"));
        assert.deepEqual([nokkelfil, portfil].map(fil => hash(fs.readFileSync(fil))), forBytte);
        assert(!fs.existsSync(referansefil), "Nøkkelringen ble tatt i bruk mens beta 3 kjørte.");
      } else kontrollerLagring(versjon);
      const prosjekt = await api(`prosjekter/${prosjektId}`);
      assert.equal(prosjekt.navn, "Testprosjekt");
      assert.equal(prosjekt.mappe, arbeid);
      // Bruk begge lagrede hemmeligheter i appen mot testtjenester på denne maskinen.
      const forrigeSamtaler = samtaler;
      const forrigeSmtp = smtpInnlogginger;
      const okt = await api("okter", { modellId, arbeidsmappe: arbeid });
      const strom = await api(`okter/${okt.id}/melding`, { tekst: "Svar kort." });
      assert(strom.includes("Oppgraderingsprøven er ferdig.") && samtaler === forrigeSamtaler + 1,
        "Den lokale modellen godtok ikke den lagrede testnøkkelen fra appen.");
      const epostprove = await api(`koblinger/${koblingId}/test`, {});
      assert(epostprove.ok && smtpInnlogginger === forrigeSmtp + 1, "E-posttesten godtok ikke det lagrede testpassordet.");
      await kontrollerNodeprove(versjon);
      bestod = true;
    } finally {
      const slutt = await avsluttTestapp(barn, avsluttet, async () => {
        if (!nettleser) { barn.kill(); return; }
        const okt = await nettleser.newBrowserCDPSession();
        await okt.send("Browser.close");
      });
      if (bestod) assert.equal(slutt?.[0], 0, "Appen avsluttet ikke normalt innen 15 sekunder.");
    }
    assert(!fs.existsSync(portfil), "Den gamle tjeneren ga ikke fra seg porten.");
    console.log(`Leiv ${versjon} åpnet prosjektet og brukte testnøklene. Appen avsluttet normalt.`);
  }

  try {
    kopierFraDiskbilde(fra, app);
    kopierFraDiskbilde(til, nyApp);
    await medApp(fra, true);
    const profilkopi = path.join(jobb, "profilkopi");
    if (fra === "0.3.0-beta.4") fs.cpSync(profil, profilkopi, { recursive: true });
    fs.renameSync(app, path.join(jobb, "Forrige.app"));
    fs.renameSync(nyApp, app);
    await medApp(til);
    await medApp(til);
    if (fra === "0.3.0-beta.4") {
      fs.renameSync(profil, path.join(jobb, "oppgradert-profil"));
      fs.renameSync(profilkopi, profil);
      env.LEIV_ELECTRON_DATA = path.join(jobb, "elektron-for-kopi");
      await medApp(til);
      console.log("En eldre profilkopi åpnet begge testnøklene fra samme Mac-konto.");
    }
    console.log("Oppgraderingen og omstarten er bekreftet på testkontoen.");
  } finally {
    lokal.close();
    await Promise.all([imap, smtp].map(tjener => new Promise(resolve => tjener.close(resolve))));
  }
}
