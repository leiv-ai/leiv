/**
 * Filsystem-koblingen følger de samme sperrene som Leivs egne filverktøy: filer med passord og nøkler (som .env og
 * id_rsa) leses aldri, heller ikke med «Tillat alltid», full tilgang eller i planlagte oppgaver, og koblingen skriver
 * ikke filer som kan bestemme hva maskinen kjører senere. Vanlige filer følger koblingens regel, så lesing er fortsatt
 * fri. Mapper med passord og nøkler kan ikke velges når koblingen settes opp. Med Codex, som Leiv ikke kan kontrollere
 * stiene for, er filverktøyene slått av, og Leiv sier fra. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { installerTestpakke } from "./fikstur/katalogpakke.ts";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-filsystem-sperrer-")));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;

const { opprettKobling, slettKobling, vurderGodkjenning, eksterneMcp, lukkKoblinger } = await import("../src/koblinger/index.ts");
type Kobling = import("../src/koblinger/typer.ts").Kobling;
type KoblingVerktoy = import("../src/koblinger/typer.ts").KoblingVerktoy;

after(async () => {
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

const prosjekt = path.join(rot, "Prosjekter");
fs.mkdirSync(path.join(prosjekt, "kunde"), { recursive: true });
for (const navn of ["notat.md", ".env", "id_rsa", "kunde/server.pem"]) fs.writeFileSync(path.join(prosjekt, navn), "x");

const verktoy = (k: Kobling, navn: string, skrivebeskyttet: boolean): KoblingVerktoy => ({
  definisjon: { navn: `${k.id}__${navn}`, beskrivelse: "", skjema: { type: "object", properties: {}, required: [] } },
  koblingId: k.id,
  originaltNavn: navn,
  skrivebeskyttet,
  beskriv: () => navn,
});

test("filer med passord og nøkler leses ikke gjennom koblingen, vanlige filer leses fritt", async () => {
  const k = opprettKobling({ katalogId: "filsystem", verdier: { mapper: prosjekt, tilgang: "skriv" }, godkjenning: "aldri" });
  try {
    const les = verktoy(k, "read_text_file", true);
    const flere = verktoy(k, "read_multiple_files", true);
    const samtale = { tilgang: "full" as const, alltidTillatt: [les.definisjon.navn, flere.definisjon.navn], planlagt: false, kobling: k };
    const planlagt = { tilgang: "spor-forst" as const, alltidTillatt: [], planlagt: true, tillatelser: "full" as const, kobling: k };
    for (const kontekst of [samtale, planlagt]) {
      for (const navn of [".env", "id_rsa", "kunde/server.pem"]) {
        const v = vurderGodkjenning(les, { path: path.join(prosjekt, navn) }, kontekst);
        assert.equal(v.utfall, "nekt", `${navn} (planlagt: ${kontekst.planlagt})`);
        assert.match(v.grunn ?? "", /passord eller nøkler/);
      }
      assert.equal(vurderGodkjenning(les, { path: path.join(prosjekt, "notat.md") }, kontekst).utfall, "fri");
      // En liste med stier kontrolleres sti for sti.
      assert.equal(vurderGodkjenning(flere, { paths: [path.join(prosjekt, "notat.md"), path.join(prosjekt, ".env")] }, kontekst).utfall, "nekt");
      assert.equal(vurderGodkjenning(flere, { paths: [path.join(prosjekt, "notat.md")] }, kontekst).utfall, "fri");
    }
    // Uten kort for vanlige filer også i en planlagt oppgave med bare lesetilgang.
    assert.equal(vurderGodkjenning(les, { path: path.join(prosjekt, "notat.md") }, { ...planlagt, tillatelser: "les" }).utfall, "fri");
    // Stien må være hel, så Leiv vet hvilken fil som leses.
    assert.equal(vurderGodkjenning(les, { path: ".env" }, samtale).utfall, "nekt");
    // Leivs egen datamappe er sperret også gjennom en snarvei i den valgte mappen.
    if (process.platform !== "win32") {
      fs.symlinkSync(process.env.LEIV_HJEM!, path.join(prosjekt, "snarvei"));
      assert.equal(vurderGodkjenning(les, { path: path.join(prosjekt, "snarvei", "konfig.json") }, samtale).utfall, "nekt");
    }
  } finally {
    await slettKobling(k.id);
  }
});

test("koblingen skriver ikke filer som kan starte programmer, og andre endringer følger regelen", async () => {
  const k = opprettKobling({ katalogId: "filsystem", verdier: { mapper: prosjekt, tilgang: "skriv" }, godkjenning: "endringer" });
  try {
    const skriv = verktoy(k, "write_file", false);
    const flytt = verktoy(k, "move_file", false);
    const kontekst = { tilgang: "spor-forst" as const, alltidTillatt: [], planlagt: false, kobling: k };
    for (const sti of [path.join(prosjekt, ".git", "hooks", "pre-commit"), path.join(prosjekt, ".vscode", "tasks.json"), path.join(prosjekt, ".env")]) {
      assert.equal(vurderGodkjenning(skriv, { path: sti, content: "x" }, kontekst).utfall, "nekt", sti);
    }
    assert.equal(vurderGodkjenning(flytt, { source: path.join(prosjekt, "notat.md"), destination: path.join(prosjekt, ".git", "hooks", "post-merge") }, kontekst).utfall, "nekt");
    assert.equal(vurderGodkjenning(skriv, { path: path.join(prosjekt, "nytt.md"), content: "x" }, kontekst).utfall, "spor");
  } finally {
    await slettKobling(k.id);
  }
});

test("et kort 8.3-navn for en fil med nøkler gir ikke tilgang til filen", async () => {
  const k = opprettKobling({ katalogId: "filsystem", verdier: { mapper: prosjekt, tilgang: "les" }, godkjenning: "aldri" });
  // På Windows gir realpath det lange navnet («ENV~1» er .env). Her etterlignes det med en erstatning for realpath.
  const korte = new Map([
    [path.join(prosjekt, "ENV~1"), path.join(prosjekt, ".env")],
    [path.join(prosjekt, "ID_RSA~1"), path.join(prosjekt, "id_rsa")],
  ]);
  const opprinnelig = fs.realpathSync.native;
  fs.realpathSync.native = ((sti: fs.PathLike, ...rest: unknown[]) => korte.get(String(sti)) ?? (opprinnelig as (...a: unknown[]) => string)(sti, ...rest)) as typeof fs.realpathSync.native;
  try {
    const les = verktoy(k, "read_text_file", true);
    const planlagt = { tilgang: "spor-forst" as const, alltidTillatt: [], planlagt: true, tillatelser: "les" as const, kobling: k };
    for (const navn of ["ENV~1", "ID_RSA~1"]) {
      const v = vurderGodkjenning(les, { path: path.join(prosjekt, navn) }, planlagt);
      assert.equal(v.utfall, "nekt", navn);
      assert.match(v.grunn ?? "", /passord eller nøkler/, navn);
    }
    assert.equal(vurderGodkjenning(les, { path: path.join(prosjekt, "notat.md") }, planlagt).utfall, "fri");
  } finally {
    fs.realpathSync.native = opprinnelig;
    await slettKobling(k.id);
  }
});

test("stier til andre maskiner og stier utenfor mappene slås ikke opp", async () => {
  const k = opprettKobling({ katalogId: "filsystem", verdier: { mapper: prosjekt, tilgang: "les" }, godkjenning: "aldri" });
  const oppslag: string[] = [];
  const lstat = fs.lstatSync;
  const realpath = fs.realpathSync.native;
  fs.lstatSync = ((sti: fs.PathLike, ...rest: unknown[]) => {
    oppslag.push(String(sti));
    return (lstat as (...a: unknown[]) => fs.Stats)(sti, ...rest);
  }) as typeof fs.lstatSync;
  fs.realpathSync.native = ((sti: fs.PathLike, ...rest: unknown[]) => {
    oppslag.push(String(sti));
    return (realpath as (...a: unknown[]) => string)(sti, ...rest);
  }) as typeof fs.realpathSync.native;
  try {
    const les = verktoy(k, "read_text_file", true);
    const samtale = { tilgang: "full" as const, alltidTillatt: [], planlagt: false, kobling: k };
    for (const sti of ["//vert.example/deling/x.txt", "\\\\vert.example\\deling\\x.txt"]) {
      if (!path.isAbsolute(sti)) continue;
      const v = vurderGodkjenning(les, { path: sti }, samtale);
      assert.equal(v.utfall, "nekt", sti);
      assert.match(v.grunn ?? "", /annen maskin på nettverket/);
    }
    const utenfor = path.join(rot, "Annet", "notat.md");
    const v = vurderGodkjenning(les, { path: utenfor }, samtale);
    assert.equal(v.utfall, "nekt");
    assert.match(v.grunn ?? "", /utenfor mappene koblingen har tilgang til/);
    assert.deepEqual(oppslag.filter((s) => s.includes("vert.example") || s.includes("Annet")), []);
  } finally {
    fs.lstatSync = lstat;
    fs.realpathSync.native = realpath;
    await slettKobling(k.id);
  }
});

test("koblingen endrer ikke filer i mapper med installerte pakker", async () => {
  fs.mkdirSync(path.join(prosjekt, "node_modules", "pakke"), { recursive: true });
  fs.writeFileSync(path.join(prosjekt, "node_modules", "pakke", "index.js"), "module.exports = 1\n");
  fs.mkdirSync(path.join(prosjekt, "miljo", "lib"), { recursive: true });
  fs.writeFileSync(path.join(prosjekt, "miljo", "pyvenv.cfg"), "home = /usr\n");
  const k = opprettKobling({ katalogId: "filsystem", verdier: { mapper: prosjekt, tilgang: "skriv" }, godkjenning: "aldri" });
  try {
    const skriv = verktoy(k, "write_file", false);
    const flytt = verktoy(k, "move_file", false);
    const kontekst = { tilgang: "full" as const, alltidTillatt: [], planlagt: false, kobling: k };
    for (const del of ["node_modules/pakke/index.js", "miljo/lib/modul.py", "ny/pyvenv.cfg", "node_modules"]) {
      const v = vurderGodkjenning(skriv, { path: path.join(prosjekt, ...del.split("/")), content: "x" }, kontekst);
      assert.equal(v.utfall, "nekt", del);
      assert.match(v.grunn ?? "", /installerte pakker/, del);
    }
    assert.equal(vurderGodkjenning(flytt, { source: path.join(prosjekt, "notat.md"), destination: path.join(prosjekt, "node_modules", "pakke", "index.js") }, kontekst).utfall, "nekt");
    // En pakkemappe bak en snarvei gjelder også.
    if (process.platform !== "win32") {
      fs.symlinkSync(path.join(prosjekt, "node_modules", "pakke"), path.join(prosjekt, "verktoy"));
      assert.equal(vurderGodkjenning(skriv, { path: path.join(prosjekt, "verktoy", "index.js"), content: "x" }, kontekst).utfall, "nekt");
    }
    assert.equal(vurderGodkjenning(skriv, { path: path.join(prosjekt, "skript.py"), content: "x" }, kontekst).utfall, "fri");
  } finally {
    await slettKobling(k.id);
  }
});

test("mapper med passord og nøkler kan ikke velges for koblingen", () => {
  for (const del of [".ssh", ".config/google-calendar-mcp", "Library/Application Support/Google", "Library"]) {
    const mappe = path.join(rot, ...del.split("/"));
    fs.mkdirSync(mappe, { recursive: true });
    assert.throws(() => opprettKobling({ katalogId: "filsystem", verdier: { mapper: mappe, tilgang: "les" } }), /passord og nøkler/, del);
  }
});

test("Codex får ikke filverktøyene, og Leiv sier fra i samtalen", async () => {
  const falsk = path.resolve(import.meta.dirname, "fikstur", "falsk-mcp-server.mjs");
  const liste = JSON.stringify([
    { name: "read_text_file", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: { path: { type: "string" } } } },
    { name: "write_file", annotations: { readOnlyHint: false }, inputSchema: { type: "object", properties: { path: { type: "string" } } } },
    { name: "list_allowed_directories", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: {} } },
  ]);
  installerTestpakke(path.join(rot, ".leiv"), "@modelcontextprotocol/server-filesystem", `
process.env.FALSK_MCP_VERKTOY = ${JSON.stringify(liste)};
import(${JSON.stringify(pathToFileURL(falsk).href)});
`);
  const k = opprettKobling({ katalogId: "filsystem", verdier: { mapper: prosjekt, tilgang: "les" } });
  try {
    const codex = await eksterneMcp({ leverandor: "codex", tilgang: "spor-forst", avslatteVerktoy: [], ventMs: 30_000 });
    const konfig = codex.codexKonfig.join("\n");
    assert.doesNotMatch(konfig, /read_text_file|write_file/);
    assert.ok(
      codex.meldinger.some((m) => m.startsWith("Codex får ikke lese eller lagre filer gjennom «") && m.includes(k.navn)),
      codex.meldinger.join("\n"),
    );
  } finally {
    await slettKobling(k.id);
  }
});
