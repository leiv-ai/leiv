/**
 * Oppsettet for skrivebordsappen: electron-builder.yml, arbeidsflyten,
 * package.json, ikonene og at protokollen er lik i app/ og src/.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import { BETAMERKNAD } from "../ui/src/beta.ts";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const les = (fil: string) => fs.readFileSync(path.join(REPO, fil), "utf8");
type Obj = Record<string, any>;

const bygger = yaml.load(les("electron-builder.yml")) as Obj;
const flyt = yaml.load(les(".github/workflows/skrivebordsapp.yml")) as Obj;
const pakke = JSON.parse(les("package.json")) as Obj;

test("electron-builder.yml: fusene, mac arm64 og x64 klar for Developer ID (ad hoc uten sertifikat), NSIS per bruker", () => {
  assert.equal(bygger.appId, "no.leiv.app");
  assert.equal(bygger.productName, "Leiv");
  assert.equal(bygger.electronFuses.runAsNode, false, "Electron kan ikke startes som Node");
  assert.equal(bygger.electronFuses.enableNodeOptionsEnvironmentVariable, false);
  assert.equal(bygger.electronFuses.enableNodeCliInspectArguments, false);
  assert.equal(bygger.electronFuses.enableEmbeddedAsarIntegrityValidation, true);
  assert.equal(bygger.electronFuses.onlyLoadAppFromAsar, true);
  assert.equal(bygger.electronFuses.resetAdHocDarwinSignature, true);

  const mac = bygger.mac;
  assert.deepEqual(mac.target.map((t: Obj) => t.target).sort(), ["dmg", "zip"]);
  for (const t of mac.target) assert.deepEqual([...t.arch].sort(), ["arm64", "x64"], "to bygg, ikke universal");
  // Identiteten kommer fra sertifikatet. Uten det gjør app/pakk.mjs bygget ad hoc (test/skrivebord-signering.test.ts).
  assert.equal(mac.identity, undefined);
  assert.equal(mac.hardenedRuntime, true);
  assert.equal(mac.notarize, true);
  assert.match(mac.extendInfo.NSMicrophoneUsageDescription, /mikrofonen/);
  assert.match(mac.artifactName, /\$\{version\}.*mac-\$\{arch\}/);

  assert.deepEqual(bygger.win.target, [{ target: "nsis", arch: ["x64"] }]);
  assert.match(bygger.win.artifactName, /windows-\$\{arch\}/);
  assert.equal(bygger.nsis.oneClick, true);
  assert.equal(bygger.nsis.perMachine, false);
  assert.equal(bygger.nsis.language, "1044");
  assert.deepEqual(bygger.nsis.installerLanguages, ["nb_NO"]);
  assert.equal(bygger.nsis.deleteAppDataOnUninstall, false);

  assert.equal(bygger.publish, null);
  assert.equal(bygger.afterPack, "app/etter-pakking.cjs");
  assert.ok(fs.existsSync(path.join(REPO, bygger.afterPack)));
});

test("electron-builder.yml: appen tar ikke med Claude Code, Codex eller ~/.leiv", () => {
  const filer: string[] = bygger.files;
  for (const f of ["dist/**", "dist-app/**", "app/oppstart.html", "ferdigheter/**", "kurs/**", "SYSTEM_PROMPT.md", "package.json"]) {
    assert.ok(filer.includes(f), `mangler ${f}`);
  }
  const alt = JSON.stringify({ files: bygger.files, extraResources: bygger.extraResources ?? null, extraFiles: bygger.extraFiles ?? null });
  assert.doesNotMatch(alt, /agenter|\.leiv|claude|codex|node_modules\/@anthropic-ai\/claude-code|@openai\/codex/i);
  assert.ok(!filer.some((f) => f === "**/*" || f === "app/**"), "bare de oppgitte filene skal med");
});

test("ikonene og dmg-bakgrunnen finnes og har riktig format og størrelse", () => {
  const ressurser = path.join(REPO, bygger.directories.buildResources);
  const icns = fs.readFileSync(path.join(ressurser, bygger.mac.icon));
  assert.equal(icns.subarray(0, 4).toString("ascii"), "icns");
  assert.equal(icns.readUInt32BE(4), icns.length);
  assert.ok(icns.includes(Buffer.from("ic10")), "1024 px (ic10) skal være med");

  const ico = fs.readFileSync(path.join(ressurser, bygger.win.icon));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  const antall = ico.readUInt16LE(4);
  const storrelser = Array.from({ length: antall }, (_, i) => ico.readUInt8(6 + i * 16) || 256);
  for (const s of [16, 32, 48, 256]) assert.ok(storrelser.includes(s), `ico mangler ${s} px`);

  const pngStorrelse = (fil: string) => {
    const b = fs.readFileSync(path.join(ressurser, fil));
    assert.equal(b.subarray(1, 4).toString("ascii"), "PNG");
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
  };
  assert.deepEqual(pngStorrelse(bygger.dmg.background), [540, 380]);
  assert.deepEqual(pngStorrelse(bygger.dmg.background.replace(".png", "@2x.png")), [1080, 760]);
  for (const f of ["natt-1.webp", "natt-2.webp"]) assert.ok(fs.statSync(path.join(REPO, "app", "oppstart", f)).size > 1000);
  // Oppstartsvinduet bruker bare filer i appen, ingen ekstern adresse.
  const html = les("app/oppstart.html");
  assert.doesNotMatch(html.replace(/<!--[\s\S]*?-->/g, ""), /https?:\/\/(?!www\.w3\.org)/);
  assert.match(html, /prefers-reduced-motion/);
  assert.match(html, /Starter …/);
});

test("arbeidsflyten: macOS og Windows, bare tagger og for hånd, festede actions, hemmeligheter bare i «signert»", () => {
  const tekst = les(".github/workflows/skrivebordsapp.yml");
  assert.deepEqual(Object.keys(flyt.on).sort(), ["push", "workflow_dispatch"]);
  assert.deepEqual(flyt.on.push, { tags: ["v*"] }, "ikke ved vanlige push (Mac-minutter er dyre)");
  assert.equal(flyt.on.pull_request, undefined);
  assert.deepEqual(flyt.permissions, { contents: "read" });

  assert.match(flyt.jobs.bygg["runs-on"], /'macos-latest'.*'windows-latest'/);
  assert.match(flyt.jobs.bygg.strategy.matrix.plattform, /\["mac","win"\]/);
  const steg = flyt.jobs.bygg.steps as Obj[];
  const kjorer = steg.map((s) => String(s.run ?? "")).join("\n");
  for (const k of ["npm ci", "npm run sjekk", "npm test", "npm run bygg:app", "node app/pakk.mjs", "codesign --verify", "app/royktest.mjs", "app/roykkontroll.mjs"]) {
    assert.ok(kjorer.includes(k), `mangler steget «${k}»`);
  }
  assert.ok(steg.some((s) => s.env?.CSC_IDENTITY_AUTO_DISCOVERY === "false"));

  // Alle actions festet til en full commit-SHA med versjonen i kommentaren.
  const bruker = [...tekst.matchAll(/uses:\s*(\S+)(.*)$/gm)];
  assert.ok(bruker.length >= 4);
  for (const [, action, kommentar] of bruker) {
    // GitHub henter den lokale arbeidsflyten fra samme commit som Skrivebordsapp.
    if (action === "./.github/workflows/linux-test.yml") continue;
    assert.match(action, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, `${action} er ikke festet til SHA`);
    assert.match(kommentar, /# v\d+\.\d+\.\d+/, `${action} mangler versjonen i kommentaren`);
  }
  // Hemmelighetene står bare i jobben «signert» (miljøet «utgivelse»). Se test/skrivebord-signering.test.ts.
  for (const [jobb, innhold] of Object.entries(flyt.jobs as Obj)) {
    if (jobb !== "signert") assert.doesNotMatch(JSON.stringify(innhold), /secrets\./, `${jobb}: hemmeligheter`);
  }

  // Utgivelsen: egen jobb, bare tagger uten bindestrek, med skrivetilgang bare der.
  const utgivelse = flyt.jobs.utgivelse;
  assert.deepEqual(utgivelse.needs, ["bygg", "fra-main", "signert", "betaoppgradering"]);
  assert.match(utgivelse.if, /refs\/tags\/v/);
  assert.match(utgivelse.if, /!contains\(github\.ref_name, '-'\)/);
  assert.deepEqual(utgivelse.permissions, { contents: "write", "id-token": "write", attestations: "write" });
  const ut = (utgivelse.steps as Obj[]).map((s) => String(s.run ?? "")).join("\n");
  for (const navn of ["Leiv-mac-arm64.dmg", "Leiv-mac-x64.dmg", "Leiv-windows-x64.exe"]) assert.ok(ut.includes(navn), `mangler det faste navnet ${navn}`);
  assert.match(ut, /Bekreftelsen på Mac-signering og notarisering mangler/);
  assert.doesNotMatch(ut, /Åpne likevel|Kjør likevel/);

  // For hånd med «utgivelse»: taggen lages på commiten som ble bygget, uten å pushe en tagg.
  const inn = flyt.on.workflow_dispatch.inputs;
  assert.deepEqual({ type: inn.utgivelse.type, standard: inn.utgivelse.default }, { type: "boolean", standard: false });
  assert.equal(inn.versjon.type, "string");
  assert.equal(inn.versjon.required, false);
  assert.match(utgivelse.if, /github\.event_name == 'workflow_dispatch' && inputs\.utgivelse/);
  const lag = (utgivelse.steps as Obj[]).find((s) => String(s.run ?? "").includes("gh release create"))!;
  assert.equal(lag.env.COMMIT, "${{ github.sha }}");
  assert.equal(lag.env.GH_TOKEN, "${{ github.token }}");
  assert.match(lag.run, /gh release create "\$TAGG"[^\n]*--target "\$COMMIT"/);
  assert.doesNotMatch(lag.run, /--verify-tag/, "taggen finnes ikke før utgivelsen når den lages for hånd");
  // En betaversjon er en vanlig utgivelse (releases/latest og nettsiden viser den) med «beta» i navnet og merknaden fra
  // appen øverst i notatene. Andre tillegg etter bindestrek og en usignert Windows-pakke gir fortsatt en forhåndsutgivelse.
  assert.match(lag.run, /--title "Leiv \$\{TAGG#v\}"/);
  assert.match(lag.run, /if \[\[ "\$TAGG" == \*-\* && ! "\$TAGG" =~ \^v\[0-9\]\+\\\.\[0-9\]\+\\\.\[0-9\]\+-beta\\\.\[0-9\]\+\$ \]\]; then forhand=\(--prerelease\); fi/);
  assert.match(lag.run, /if \[\[ "\$KUN_MAC" != true && "\$WINDOWS_STATUS" == usignert \]\]; then forhand=\(--prerelease\); fi/);
  const betalinje = `> **${BETAMERKNAD.tittel}** ${BETAMERKNAD.tekst}`;
  assert.ok(lag.run.includes(`echo '${betalinje}'`), "notatene for en betaversjon har merknaden fra appen");
  assert.ok(lag.run.indexOf(betalinje) < lag.run.indexOf("## Last ned"), "merknaden står øverst");
  assert.equal(flyt.jobs.bygg.permissions, undefined, "bare utgivelsesjobben får skrive");
});

test("røyktesten lager ikke ~/Leiv: egen konfig med arbeidsmappen i LEIV_HJEM, og arbeidsflyten bruker den riktig", () => {
  // LEIV_HJEM isolerer bare datamappen, og uten konfigurasjon lager serveren standardmappen ~/Leiv.
  const skript = les("app/royktest.mjs");
  assert.match(skript, /const arbeid = path\.join\(hjem, "arbeid"\);/);
  assert.match(skript, /fs\.writeFileSync\(path\.join\(hjem, "konfig\.json"\), JSON\.stringify\(\{ arbeidsmappe: arbeid \}\)\);/);
  assert.match(skript, /LEIV_HJEM: hjem/);
  assert.match(skript, /sjekk\(!fs\.existsSync\(brukerensLeiv\)/, "røyktesten sjekker at ~/Leiv ikke ble laget");
  // Selve skrivingen, ikke omtalen av konfig.json i kommentaren øverst.
  const skrivKonfig = skript.indexOf('fs.writeFileSync(path.join(hjem, "konfig.json")');
  assert.ok(skrivKonfig > 0 && skrivKonfig < skript.indexOf("spawn(program"), "konfigurasjonen skrives før appen starter");
  // Arbeidsflyten kaller skriptet med programfil, mappe for skjermbilder og navn.
  const kall = (flyt.jobs.bygg.steps as Obj[]).flatMap((s) => String(s.run ?? "").split("\n")).filter((l) => l.includes("app/royktest.mjs")).map((l) => l.trim());
  // Installasjonsfilene uten fjernstyring, den grafiske testen mot røyktestbygget i ut/royktest.
  assert.deepEqual(kall, [
    "node app/royktest.mjs --uten-fjernstyring ut/mac-arm64/Leiv.app/Contents/MacOS/Leiv ut/skjermbilder mac-arm64",
    "node app/royktest.mjs ut/royktest/mac-arm64/Leiv.app/Contents/MacOS/Leiv ut/skjermbilder mac-arm64",
    "node app/royktest.mjs --uten-fjernstyring ut/win-unpacked/Leiv.exe ut/skjermbilder windows-x64",
    "node app/royktest.mjs ut/royktest/win-unpacked/Leiv.exe ut/skjermbilder windows-x64",
  ]);
});

test("røyktesten: ekte fokus ved oppstart, ingen 401, 401 i skrivebord.log og LEIV_IKKE_FLYTT", () => {
  const skript = les("app/royktest.mjs");
  // Appen flytter seg ikke til Programmer når den kjøres fra et diskbilde under /Volumes.
  assert.match(skript, /const env = \{[^\n]*LEIV_IKKE_FLYTT: "1"[^\n]*\};/);
  // Fokusemuleringen slås av i hver ny side (også hovedvinduet før det vises), og fokushendelsene telles fra første linje.
  assert.match(skript, /k\.on\("page", fokusAv\)/);
  assert.match(skript, /send\("Emulation\.setFocusEmulationEnabled", \{ enabled: false \}\)/);
  assert.match(skript, /addInitScript\([\s\S]*?addEventListener\("focus"/);
  const kobling = skript.indexOf("chromium.connectOverCDP(adresse,");
  const fokus = skript.indexOf('k.on("page", fokusAv)');
  const hovedvindu = skript.indexOf("let side = sider().find(erHoved)");
  assert.ok(kobling > 0 && kobling < fokus && fokus < hovedvindu, "fokusemuleringen slås av før røyktesten venter på hovedvinduet");
  // Ingen kall mot API-et fikk 401 ved oppstart, og ikke «Leiv må åpnes på nytt». Sjekkes før røyktesten selv spør uten nøkkel.
  const ingen401 = skript.indexOf("ingen kall mot API-et fikk 401 ved oppstart");
  assert.match(skript, /e\.responseStatus === 401/);
  assert.ok(ingen401 > 0 && ingen401 < skript.indexOf("utenNokkel: await status({})"), "sjekken kommer før røyktesten spør uten nøkkel");
  assert.match(skript, /oppstarten gir ikke «Leiv må åpnes på nytt»/);
  // 401 uten nøkkel står i skrivebord.log, men aldri selve øktnøkkelen.
  assert.match(skript, /Tilgang: 401 på GET \/api\/tilgang \(uten x-leiv-token\)/);
  assert.match(skript, /øktnøkkelen står ikke i skrivebord\.log/);
});

test("package.json: eksakte versjoner, inngangen for Electron og skriptene", () => {
  for (const p of ["electron", "electron-builder", "npm", "playwright-core"]) {
    assert.match(pakke.devDependencies[p], /^\d+\.\d+\.\d+$/, `${p} skal ha eksakt versjon`);
  }
  assert.equal(pakke.devDependencies.electron, "45.6.1");
  assert.equal(pakke.devDependencies["electron-builder"], "26.18.1");
  assert.equal(pakke.dependencies.electron, undefined, "Electron skal ikke være en produksjonsavhengighet");
  assert.equal(pakke.main, "dist-app/main.js");
  assert.equal(pakke.bin.leiv, "dist/cli.js");
  assert.equal(pakke.scripts.bygg, "npm run bygg:server && npm run bygg:ui", "npm run bygg skal virke uten Electron");
  for (const s of ["bygg:skall", "bygg:app", "app", "pakk", "pakk:mac", "pakk:win", "pakk:katalog"]) assert.ok(pakke.scripts[s], `mangler skriptet ${s}`);
  assert.match(pakke.scripts.sjekk, /app\/tsconfig\.json/);
  const ts = JSON.parse(les("app/tsconfig.json"));
  assert.equal(ts.compilerOptions.outDir, "../dist-app");
  const ignorert = les(".gitignore").split(/\r?\n/);
  assert.ok(ignorert.includes("dist-app/"));
  assert.ok(ignorert.includes("ut/"));
});

test("protokollen mellom appen og serveren er lik i app/ og src/", () => {
  const fra = (fil: string) => les(fil).slice(les(fil).indexOf("/** Fra serveren til appen. */"));
  assert.ok(fra("app/protokoll.ts").length > 100);
  assert.equal(fra("app/protokoll.ts"), fra("src/skrivebord/protokoll.ts"));
  // Filvisningen: «Åpne» og «Vis i Finder» går via serveren til appen.
  const protokoll = les("src/skrivebord/protokoll.ts");
  assert.match(protokoll, /\{ type: "apne-fil"; id: string; sti: string; handling: "apne" \| "vis-i-mappe" \}/);
  assert.match(protokoll, /\{ type: "apne-fil-svar"; id: string; ok: boolean; feil\?: string \}/);
  assert.match(protokoll, /MELDINGER_TIL_APP = \[[^\]]*"apne-fil"\]/);
  assert.match(protokoll, /MELDINGER_FRA_APP = \[[^\]]*"apne-fil-svar"\]/);
});

test("filvisningen: nye pakker med eksakte versjoner, og SheetJS fra vendor/ (ikke npm-pakken 0.18.5)", () => {
  const forventet: Record<"dependencies" | "devDependencies", Record<string, string>> = {
    dependencies: { "pdfjs-dist": "6.5.438", "@napi-rs/canvas": "1.1.1" },
    devDependencies: {
      katex: "0.18.10",
      "highlight.js": "11.12.0",
      "docx-preview": "0.4.1",
      "@aiden0z/pptx-renderer": "1.4.0",
      papaparse: "5.7.1",
      "@types/papaparse": "5.5.2",
      xlsx: "file:vendor/xlsx-0.20.3.tgz",
    },
  };
  const las = JSON.parse(les("package-lock.json")) as Obj;
  for (const gruppe of ["dependencies", "devDependencies"] as const) {
    for (const [navn, versjon] of Object.entries(forventet[gruppe])) {
      assert.equal(pakke[gruppe][navn], versjon, `${navn} skal ha eksakt versjon i ${gruppe}`);
      const lest = las.packages[`node_modules/${navn}`];
      assert.ok(lest, `${navn} mangler i package-lock.json`);
      assert.equal(lest.version, versjon.startsWith("file:") ? "0.20.3" : versjon, `${navn} i package-lock.json`);
      assert.equal(Boolean(lest.dev), gruppe === "devDependencies", `${navn}: dev i package-lock.json`);
    }
  }
  // SheetJS lastes ikke ned i CI: pakken ligger i vendor/, med samme innhold som på cdn.sheetjs.com.
  const xlsx = las.packages["node_modules/xlsx"];
  assert.equal(xlsx.resolved, "file:vendor/xlsx-0.20.3.tgz");
  assert.equal(xlsx.integrity, "sha512-oLDq3jw7AcLqKWH2AhCpVTZl8mf6X2YReP+Neh0SJUzV/BdZYjth94tG5toiMB1PPrYtxOCfaoUCkvtuH+3AJA==");
  const tgz = fs.readFileSync(path.join(REPO, "vendor", "xlsx-0.20.3.tgz"));
  assert.equal(crypto.createHash("sha256").update(tgz).digest("hex"), "8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8");
  assert.doesNotMatch(les("package-lock.json"), /registry\.npmjs\.org\/xlsx\//, "npm-pakken xlsx har kjente sårbarheter");
});

test("hovedprosessen: sikkerhetsvalgene i vinduet og at serveren startes som barneprosess", () => {
  const main = les("app/main.ts");
  for (const s of ["contextIsolation: true", "sandbox: true", "nodeIntegration: false", "requestSingleInstanceLock", "spawn(node, serverargumenter(SERVERROT, port)", '"ipc"', "LEIV_NPM_CLI", "setLoginItemSettings", "new Notification"]) {
    assert.ok(main.includes(s), `mangler ${s}`);
  }
  assert.ok(les("app/regler.ts").includes('"start", "--skrivebord"'), "argumentene til serveren (serverargumenter)");
  assert.match(main, /path\.join\(process\.resourcesPath, "node", WINDOWS \? "node\.exe" : "node"\)/);
  assert.match(main, /path\.join\(process\.resourcesPath, "app\.asar\.unpacked"\)/);
  assert.doesNotMatch(main, /ELECTRON_RUN_AS_NODE|nodeIntegration: true|webSecurity: false|allowRunningInsecureContent/);
  assert.doesNotMatch(main, /titleBarStyle/, "vanlig tittellinje i første versjon");
  // SIGTERM skal gå gjennom «before-quit», så tjenesten stoppes og nøkkelfilen fjernes også på Mac.
  const signal = main.slice(main.indexOf('process.on("SIGTERM"'), main.indexOf('app.on("before-quit"'));
  assert.match(signal, /if \(utenSporsmal\) \{\s*server\?\.kill\("SIGKILL"\);\s*app\.exit\(1\);/, "et nytt signal mens Leiv stopper, avslutter med en gang");
  assert.match(signal, /utenSporsmal = true;\s*if \(stopper\) stoppOgAvslutt\(\);\s*else app\.quit\(\);/, "et signal mens dialogen er åpen, stopper likevel");
  assert.match(main, /utenSporsmal \? \{ turer: 0, kjoringer: 0 \} : await sporArbeider\(\)/, "ingen dialog når et signal avslutter Leiv");
  assert.match(main, /showMessageBox\(valg\);\s*\/\/[^\n]*\n\s*if \(stoppStartet\) return;/, "svaret i dialogen teller ikke når et signal allerede stopper Leiv");
  const stopp = main.slice(main.indexOf("function stoppOgAvslutt"));
  assert.match(stopp, /if \(stoppStartet\) return;\s*stoppStartet = true;/, "stoppsekvensen kjører bare én gang");
  assert.match(stopp, /barn\.kill\("SIGKILL"\);\s*setTimeout\(ferdig, 1000\);/, "en tjeneste som henger, drepes, og appen avslutter likevel");
  assert.match(main, /server === barn && !stopper && \(!skjult \|\| oppstart\)\) lagVindu/, "ikke noe hovedvindu midt i en avslutning");
});

/* ---------- Filvisningen ---------- */

test("skrivebordspakken tar med låsefilen som talepakken importerer ved oppstart", () => {
  assert.ok(bygger.files.some((f: unknown) => {
    const filsett = f as { from?: string; to?: string; filter?: string[] };
    return filsett.from === "dist/tale/talepakke" && filsett.to === filsett.from && filsett.filter?.includes("package-lock.json");
  }));
});

test("electron-builder.yml: serveren og avhengighetene ligger utpakket, og pdf.js tar bare med det rastreringen trenger", () => {
  const utpakket: string[] = bygger.asarUnpack;
  for (const m of ["dist/**", "**/node_modules/**", "ferdigheter/**", "kurs/**", "SYSTEM_PROMPT.md", "package.json"]) {
    assert.ok(utpakket.includes(m), m);
  }
  assert.ok(!utpakket.some((m) => m.startsWith("dist-app") || m === "**/*"), "skrivebordsskallet blir i app.asar");
  assert.equal(bygger.npmRebuild, false, "N-API, ferdigbygd: bygges ikke på nytt");
  assert.ok(pakke.dependencies["@napi-rs/canvas"], "lerretet er en produksjonsavhengighet");
  const filer: string[] = bygger.files;
  assert.ok(filer.includes("!node_modules/pdfjs-dist/{build,web,image_decoders,types}/**"));
  assert.ok(filer.includes("!node_modules/pdfjs-dist/legacy/{web,image_decoders}/**"));
  assert.ok(!filer.some((f) => /pdfjs-dist\/(legacy\/build|standard_fonts|cmaps)|pdfjs-dist\/\*\*|pdfjs-dist\/\{[^}]*legacy/.test(f)), "legacy/build, standard_fonts og cmaps skal være med");
  // Det rastrer-barn bruker, finnes i pakken (og blir med).
  const barn = les("src/filvisning/rastrer-barn.ts");
  assert.match(barn, /pdfjs-dist\/legacy\/build\/pdf\.mjs/);
  for (const m of ["legacy/build/pdf.mjs", "legacy/build/pdf.worker.mjs", "standard_fonts", "cmaps", "package.json"]) {
    assert.ok(fs.existsSync(path.join(REPO, "node_modules", "pdfjs-dist", m)), m);
  }
});

test("THIRD_PARTY_NOTICES.md: med i appen og i «files» i package.json, med lisensene, MPL-2.0 og sha256 for SheetJS", () => {
  assert.ok((bygger.files as string[]).includes("THIRD_PARTY_NOTICES.md"), "electron-builder.yml");
  assert.ok((pakke.files as string[]).includes("THIRD_PARTY_NOTICES.md"), "package.json");
  const tekst = les("THIRD_PARTY_NOTICES.md");
  const forventet: [string, string, string][] = [
    ["pdfjs-dist", "6.5.438", "Apache-2.0"],
    ["@napi-rs/canvas", "1.1.1", "MIT"],
    ["katex", "0.18.10", "MIT"],
    ["highlight.js", "11.12.0", "BSD-3-Clause"],
    ["docx-preview", "0.4.1", "Apache-2.0"],
    ["@aiden0z/pptx-renderer", "1.4.0", "Apache-2.0"],
    ["echarts", "6.1.0", "Apache-2.0"],
    ["jszip", "3.10.2", "MIT"],
    ["xlsx", "0.20.3", "Apache-2.0"],
    ["papaparse", "5.7.1", "MIT"],
  ];
  for (const [navn, versjon, lisens] of forventet) {
    const linje = tekst.split("\n").find((l) => l.startsWith(`| \`${navn}\``));
    assert.ok(linje, `${navn} mangler`);
    assert.ok(linje.includes(`| ${versjon} |`), `${navn}: versjonen`);
    assert.ok(linje.includes(lisens), `${navn}: lisensen`);
    // Versjonen er den som faktisk er installert (fra package-lock.json).
    const las = JSON.parse(les("package-lock.json")).packages[`node_modules/${navn}`];
    if (las) assert.equal(las.version, versjon, `${navn} i package-lock.json`);
  }
  // mtx-decompressor er bygd inn i @aiden0z/pptx-renderer (versjonen pakken selv oppgir i sin THIRD_PARTY_NOTICES.md),
  // ikke hentet fra node_modules/mtx-decompressor.
  const mtx = tekst.split("\n").find((l) => l.startsWith("| `mtx-decompressor`"));
  const innebygd = les("node_modules/@aiden0z/pptx-renderer/THIRD_PARTY_NOTICES.md").match(/## mtx-decompressor (\d+\.\d+\.\d+)/)?.[1];
  assert.ok(mtx && innebygd && mtx.includes(`| ${innebygd} |`) && mtx.includes("MPL-2.0"), `mtx-decompressor ${innebygd}: ${mtx}`);
  assert.match(tekst, /### MPL-2\.0: mtx-decompressor/);
  assert.match(tekst, /https:\/\/github\.com\/ChristopherVR\/mtx-decompressor/);
  assert.match(tekst, /8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8/);
  assert.match(tekst, /https:\/\/cdn\.sheetjs\.com\/xlsx-0\.20\.3\/xlsx-0\.20\.3\.tgz/);
  assert.match(tekst, /LICENSE_LIBERATION/, "skriftene i pdf.js");
});

test("lisensvedleggene følger med både skrivebordsappen og npm-pakken", () => {
  assert.ok(bygger.files.includes("vendor/lisenser/**"));
  assert.ok(bygger.asarUnpack.includes("vendor/lisenser/**"));
  assert.ok(pakke.files.includes("vendor/lisenser"));
  assert.equal(les("vendor/lisenser/figurer/ECMA-text-copyright-notice.txt"),
    les("node_modules/@aiden0z/pptx-renderer/licenses/ECMA-text-copyright-notice.txt"));
  const hash = (fil: string) => crypto.createHash("sha256").update(fs.readFileSync(path.join(REPO, fil))).digest("hex");
  assert.equal(hash("vendor/lisenser/ikoner/Feather-LICENSE.txt"), "308028e93fcf84972523cdf6e616f73168546b4953895f516d01287f16fe7bee");
  const skrifter = "vendor/lisenser/skrifter";
  const skriftkilder = les(`${skrifter}/fonts-liberation_1.07.4-11.dsc`);
  for (const fil of ["fonts-liberation_1.07.4.orig.tar.gz", "fonts-liberation_1.07.4-11.debian.tar.xz"]) {
    const sum = hash(`${skrifter}/${fil}`);
    assert.ok(skriftkilder.split("\n").some((linje) => linje.trim().startsWith(sum + " ") && linje.endsWith(" " + fil)), fil);
  }
  const veiledning = les(`${skrifter}/README.md`);
  const fontmappe = "node_modules/pdfjs-dist/standard_fonts";
  const filer = fs.readdirSync(path.join(REPO, fontmappe)).filter((navn) => /^LiberationSans-.*\.ttf$/.test(navn));
  assert.equal(filer.length, 4);
  for (const fil of filer) assert.ok(veiledning.includes(hash(`${fontmappe}/${fil}`)), `Kontroller kilden for ${fil}`);
});

test("arbeidsflyten: Intel-appen får x64-lerretet med integrity fra låsefila, og rastreringen sjekkes i de pakkede appene", () => {
  const steg = flyt.jobs.bygg.steps as Obj[];
  const indeks = (navn: string) => steg.findIndex((s) => s.name === navn);
  const lerret = steg[indeks("Lerretet for Intel-appen (macOS)")]!;
  assert.ok(lerret, "steget mangler");
  assert.equal(lerret.if, "matrix.plattform == 'mac'");
  assert.ok(indeks("Lerretet for Intel-appen (macOS)") < indeks("Pakk (usignert)"), "før pakkingen");
  assert.ok(indeks("Lerretet for Intel-appen (macOS)") > indeks("Bygg Leiv og appskallet"), "etter npm ci og bygget");
  assert.match(lerret.run, /for modul in @napi-rs\/canvas @napi-rs\/keyring/);
  assert.match(lerret.run, /pakke="\$modul-darwin-x64"/);
  assert.match(lerret.run, /npm pack "\$pakke@\$versjon"/);
  assert.match(lerret.run, /package-lock\.json/);
  assert.match(lerret.run, /if \[ "\$integrity" != "\$forventet" \]/);
  assert.doesNotMatch(lerret.run, /npm install/, "endrer ikke resten av node_modules");

  const mac = String(steg[indeks("Røyktest (macOS)")]!.run);
  assert.match(mac, /app\.asar\.unpacked\/node_modules\/@napi-rs\/canvas-darwin-\$2\/skia\.darwin-\$2\.node/);
  assert.match(mac, /file -b "\$\(lerret ut\/mac-arm64\/Leiv\.app arm64\)" \| grep "arm64"/);
  assert.match(mac, /file -b "\$\(lerret ut\/mac\/Leiv\.app x64\)" \| grep "x86_64"/);
  assert.match(mac, /node app\/roykkontroll\.mjs "\$intel" x64/);
  assert.match(mac, /node app\/roykkontroll\.mjs "\$intel" x64 --bare-fuser/);
  assert.match(mac, /node app\/royktest\.mjs --uten-fjernstyring ut\/mac-arm64\/Leiv\.app\/Contents\/MacOS\/Leiv/);
  assert.match(mac, /node app\/royktest\.mjs ut\/royktest\/mac-arm64\/Leiv\.app\/Contents\/MacOS\/Leiv/);
  const win = String(steg[indeks("Røyktest (Windows)")]!.run);
  assert.match(win, /node app\/royktest\.mjs --uten-fjernstyring ut\/win-unpacked\/Leiv\.exe/);
  assert.match(win, /node app\/royktest\.mjs ut\/royktest\/win-unpacked\/Leiv\.exe/);
  assert.match(les("app/royktest.mjs"), /await kontrollerPakke\(program\);/);
  const kontroll = les("app/roykkontroll.mjs");
  assert.match(kontroll, /getCurrentFuseWire\(electron\)/);
  assert.match(kontroll, /assert\.equal\(fuser\[FuseV1Options\.RunAsNode\], FuseState\.DISABLE/);
  assert.match(kontroll, /path\.join\(pakkerot, "kjoretid", "node\.mjs"\)/);
  assert.match(kontroll, /execFileSync\(program, nodeArgumenter\(argumenter, pakkerot\)/);
  assert.match(kontroll, /nodeArgumenter\(\[cli, "mcp"\], pakkerot\)/);
  assert.ok(kontroll.indexOf('kjor([cli, "vilkar", "--godta"])') > 0 && kontroll.indexOf('kjor([cli, "vilkar", "--godta"])') < kontroll.indexOf('[cli, "mcp"]'), "røykkontrollen godtar vilkårene i den midlertidige datamappen før MCP-serveren startes");
  const royk = les("app/royktest.mjs");
  assert.match(royk, /getByRole\("button", \{ name: "Godta og fortsett" \}\)\.click/);
  assert.ok(royk.indexOf("Godta og fortsett") < royk.indexOf("Tilgangen: vinduet åpner"), "røyktesten godtar vilkårene før den sjekker tilgangen");
  assert.match(kontroll, /kjor\(\["-p", "process\.versions\.node"\], taleprogram\)/);
  assert.match(kontroll, /lastLerret\(\)\.createCanvas/);
  assert.match(kontroll, /lastNokkelring\(\)\.Entry/);
  assert.doesNotMatch(kontroll, /@napi-rs\/(?:canvas|keyring)/);
  assert.match(kontroll, /kjor\(\[cli, "filvisning"\]\)/);
  assert.match(kontroll, /assert\.equal\(filvisning\.rastrering, true/);
});

test("begge Mac-røyktestene bruker en egen nøkkelring på testmaskinen", () => {
  for (const navn of ["bygg", "signert"]) {
    const steg = flyt.jobs[navn].steps.find((s: Obj) => /Røyktest.*\(macOS\)/.test(s.name));
    const oppsett = steg.run.indexOf("node app/testnokkelring-mac.mjs");
    assert.ok(oppsett >= 0 && oppsett < steg.run.indexOf("node app/roykkontroll.mjs"));
  }
  assert.match(les("app/betaoppgradering-mac.mjs"), /const nokkelring = nyTestnokkelring\(\)/);
});

test("Mac-røykprøven skiller mellom OS-kontoen og agentenes testprofiler", async t => {
  const { hjemForPakketMacprove } = await import("../app/testnokkelring-mac.mjs");
  const { klargjorChatgptprove } = await import("../app/royk-chatgpt.mjs");
  const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-testkonto-"));
  t.after(() => fs.rmSync(rot, { recursive: true, force: true }));
  const runner = { username: "runner", homedir: path.join(rot, "runner-hjem") };
  const lokal = { username: "testbruker", homedir: path.join(rot, "lokalt-hjem") };
  const github = { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted" };
  assert.equal(hjemForPakketMacprove(github, "darwin", lokal), undefined);
  assert.equal(hjemForPakketMacprove({ ...github, RUNNER_ENVIRONMENT: "self-hosted" }, "darwin", runner), undefined);
  assert.equal(hjemForPakketMacprove({ ...github, GITHUB_ACTIONS: "false" }, "darwin", runner), undefined);
  assert.equal(hjemForPakketMacprove(github, "linux", runner), undefined);
  assert.equal(hjemForPakketMacprove({ LEIV_ROYKTEST_EGEN_KONTO: "1" }, "darwin", lokal), lokal.homedir);
  for (const [navn, valg, systemhjem] of [
    ["github", hjemForPakketMacprove(github, "darwin", runner), runner.homedir],
    ["lokal", hjemForPakketMacprove({}, "darwin", lokal), undefined],
    ["enhetstest", undefined, undefined],
  ]) {
    const mappe = fs.mkdtempSync(path.join(rot, String(navn)));
    const bruker = path.join(mappe, "testbruker");
    const env: Record<string, string> = {
      HOME: lokal.homedir, CFFIXED_USER_HOME: lokal.homedir, CODEX_HOME: lokal.homedir, CLAUDE_CONFIG_DIR: lokal.homedir,
    };
    const logg = klargjorChatgptprove(mappe, env, valg);
    assert.equal(env.HOME, systemhjem ?? bruker);
    assert.equal(env.CFFIXED_USER_HOME, systemhjem ? undefined : bruker);
    assert.equal(env.CODEX_HOME, path.join(bruker, ".codex"));
    assert.equal(env.CLAUDE_CONFIG_DIR, path.join(bruker, ".claude"));
    assert.equal(path.dirname(env.FALSK_TILSTAND!), mappe);
    assert.equal(path.dirname(logg), mappe);
    const bin = env.PATH!.split(path.delimiter)[0]!;
    for (const agent of ["claude", "codex"]) {
      assert.ok(fs.readFileSync(path.join(bin, agent), "utf8").includes(`falsk-${agent}.mjs`));
    }
  }
  assert.equal(fs.existsSync(lokal.homedir), false);
  assert.equal(fs.existsSync(runner.homedir), false);
});

test("røyktesten avslutter en blokkert app og logger bare kjente oppstartsårsaker", async () => {
  const { avsluttTestapp, sisteOppstartsstatus, tidligElectronfeil } = await import("../app/roykkontroll.mjs");
  const signaler: string[] = [];
  const app = { kill: (signal: string) => signaler.push(signal) };
  const blokkert = new Promise(() => {});
  assert.equal(await avsluttTestapp(app, blokkert, () => blokkert, 20), null);
  assert.deepEqual(signaler, ["SIGKILL"]);
  const slutt = { kode: 0 };
  assert.equal(await avsluttTestapp(app, Promise.resolve(slutt), () => blokkert, 20), slutt);
  assert.deepEqual(signaler, ["SIGKILL"]);
  assert.equal(sisteOppstartsstatus("Venter på nøkkellageret.\nPrivat testtekst.\n"), "Venter på nøkkellageret.");
  assert.equal(sisteOppstartsstatus("Venter på nøkkellageret.\nOppstartsfeil: nøkkellager.\n"), "Oppstartsfeil: nøkkellager.");
  assert.equal(sisteOppstartsstatus("Hvelvkontroll: innpakking.\nOppstartsfeil: nøkkellager.\nHvelvkontroll: privat testtekst.\n"),
    "Oppstartsfeil: nøkkellager. Hvelvkontroll: innpakking.");
  assert.equal(sisteOppstartsstatus("Hvelvkontroll: skrive nøkkelringpost (nøkkelring mangler).\nHvelvkontroll: skrive nøkkelringpost (privat testtekst).\n"),
    "Hvelvkontroll: skrive nøkkelringpost (nøkkelring mangler).");
  assert.equal(sisteOppstartsstatus("Oppstartsfeil: nøkkellager. Privat testtekst.\n"), "Ingen oppstartsstatus er registrert.");
  assert.equal(tidligElectronfeil("Error [ERR_MODULE_NOT_FOUND]: privat testtekst"), "Electron fant ikke en programmodul.");
  assert.equal(tidligElectronfeil("TypeError: privat testtekst"), "Hovedprosessen meldte en JavaScript-feil.");
  assert.equal(tidligElectronfeil("Privat testtekst"), "");
  const stopp = les("app/main.ts").split("function feilOgAvslutt(")[1]!.split("async function startServer")[0]!;
  assert.ok(stopp.indexOf("logg.skriv(") >= 0 && stopp.indexOf("logg.skriv(") < stopp.indexOf("dialog.showErrorBox("));
  assert.doesNotMatch(stopp, /logg\.skriv\([^)]*grunn/);
});

test("røyktesten: PDF i panelet og nedlasting til en midlertidig Nedlastinger-mappe", () => {
  const skript = les("app/royktest.mjs");
  assert.match(skript, /LEIV_ROYKTEST_NEDLASTINGER: nedlastinger/);
  assert.match(skript, /\["apneEksternt", "dokumentmappe", "lagreBildeAvRamme", "onNedlastet", "plattform", "skrivebord", "velgMappe", "visNedlasting"\]/);
  assert.match(skript, /\/api\/okter\/\$\{[^}]+\}\/filer\/oppslag/);
  assert.match(skript, /onNedlastet/);
  assert.match(skript, /iframe\[src\*="\/api\/fil\/"\]/);
  // Nedlastingene havner aldri i brukerens egen Nedlastinger-mappe.
  assert.match(skript, /const nedlastinger = path\.join\(hjem, "Nedlastinger"\)/);
});
