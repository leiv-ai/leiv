/**
 * Filer og mapper som nesten alltid har hemmeligheter, er sperret for agentens filverktøy, også når hjemmemappen er
 * arbeidsmappen: skallhistorikk, nettleserprofiler, Leivs egen skrivebordsapp, .pgpass, PuTTY- og KeePass-filer,
 * Java-nøkkellagre, tjenestekontoer og varianter av .env og private SSH-nøkler. Vanlige dokumenter med lignende navn er
 * fortsatt åpne. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-hemmelige-hjem-")));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
process.env.LEIV_HJEM = hjem;
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.CODEX_HOME;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { sperretGrunn, sperredeStier, sperredeMapperInnenfor, utforVerktoy } = await import("../src/agent/verktoy.ts");
const { vurderPlanlagtInnebygd } = await import("../src/koblinger/index.ts");

const { listFiler, lagreVedlegg } = await import("../src/kontekst.ts");
const { apneTrygt } = await import("../src/filvisning/tilgang.ts");
const { claudeRegelsti, claudeSperreregler, codexLesbareMapper } = await import("../src/leverandorer/ekstern.ts");
const { claudeMiljo, codexMiljo } = await import("../src/agenter/miljo.ts");
const { sjekkKommandofiler } = await import("../src/agent/kommandosandkasse.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

const SPERREDE_NAVN = [
  ".env~", ".env-prod", ".env_prod", ".env.local", "prod.env", "id_rsa~", "id_rsa.bak", "id_ed25519.old", "id_ecdsa_sk",
  "putty.ppk", "passord.kdbx", "keystore.jks", "app.keystore", "credentials.json", "service-account.json",
  ".credentials.json", "auth.json", "AUTH.JSON", ".credentials.json.", "auth.json ", "service_account_prod.json", "client_secret_123.json", ".pgpass", ".bash_history", ".zsh_history", ".python_history",
  ".psql_history", "fish_history", "ConsoleHost_history.txt",
];
const SPERREDE_STIER_I_HJEM = [
  ".mozilla/firefox/abc.default/logins.json",
  ".mozilla/firefox/abc.default/key4.db",
  ".config/google-chrome/Default/Login Data",
  ".config/chromium/Default/Cookies",
  ".config/Leiv/Local Storage/leveldb/000003.log",
  ".config/rclone/rclone.conf",
  ".vault-token",
  "Library/Application Support/Google/Chrome/Default/Login Data",
  "Library/Application Support/Firefox/Profiles/x/logins.json",
  "Library/Application Support/Leiv/Local Storage/leveldb/000003.log",
  "Library/Application Support/no.leiv.app.nokkelhvelv/prove.bin",
  "Library/Keychains/login.keychain-db",
  "Library/Cookies/Cookies.binarycookies",
  "AppData/Roaming/Mozilla/Firefox/Profiles/x/logins.json",
  "AppData/Local/Google/Chrome/User Data/Default/Login Data",
  "AppData/Roaming/Leiv/Local Storage/leveldb/000003.log",
];

test("filnavn som nesten alltid har hemmeligheter, er sperret uansett mappe", () => {
  for (const navn of SPERREDE_NAVN) assert.ok(sperretGrunn(path.join(rot, "Prosjekt", navn)), navn);
});

test("nettleserprofiler, Leivs skrivebordsapp og andre hemmelige steder i hjemmemappen er sperret", () => {
  for (const sti of SPERREDE_STIER_I_HJEM) assert.ok(sperretGrunn(path.join(rot, ...sti.split("/"))), sti);
  const { mapper } = sperredeStier();
  for (const m of [".mozilla", ".config/google-chrome", "Library/Application Support/Leiv", "Library/Application Support/no.leiv.app.nokkelhvelv", "AppData/Roaming/Leiv"]) {
    assert.ok(mapper.includes(path.join(rot, ...m.split("/"))), `Claude Codes regler: ${m}`);
  }
});

test("vanlige dokumenter med lignende navn er fortsatt åpne", () => {
  for (const navn of ["id_rsa.pub", "id_ed25519.pub", "historie.md", "history.md", "credentials-veiledning.md", "auth-guide.json", "author.json", "miljo.env.md", "envelope.txt", "konfig.json", "nokkeltall.xlsx", "keys.md"]) {
    assert.equal(sperretGrunn(path.join(rot, "Prosjekt", navn)), null, navn);
  }
});

test("med hjemmemappen som arbeidsmappe leser ikke les_fil skallhistorikken eller nettleserprofilen", async () => {
  const filer = { ".bash_history": "export TOKEN=hemmelig\n", ".mozilla/firefox/abc.default/logins.json": "{}", ".pgpass": "*:*:*:*:hemmelig\n" };
  for (const [sti, innhold] of Object.entries(filer)) {
    fs.mkdirSync(path.dirname(path.join(rot, sti)), { recursive: true });
    fs.writeFileSync(path.join(rot, sti), innhold);
  }
  const ctx = { arbeidsmappe: rot, tilgang: "spor-forst" as const, malform: "bokmål" as const, signal: new AbortController().signal, avslatteGrupper: [], godkjenn: async () => true };
  for (const sti of Object.keys(filer)) {
    const r = await utforVerktoy("les_fil", { sti }, ctx as never);
    assert.equal(r.feil, true, sti);
    assert.ok(!r.innhold.includes("hemmelig"), sti);
    assert.equal(vurderPlanlagtInnebygd("les_fil", { sti }, { tillatelser: "les", arbeidsmappe: rot }).utfall, "nekt", sti);
  }
});

test("innloggingsfiler holdes utenfor opplasting, forhåndsvisning, filsøk og kommandotilgang", async () => {
  const arbeid = fs.mkdtempSync(path.join(rot, "vedlegg-"));
  fs.writeFileSync(path.join(arbeid, "notat.txt"), "Prøve");
  for (const navn of ["auth.json", ".credentials.json"]) {
    fs.writeFileSync(path.join(arbeid, navn), "{}");
    assert.throws(() => apneTrygt(arbeid, navn));
    assert.throws(() => lagreVedlegg(arbeid, navn, Buffer.from("{}")));
    assert.ok(claudeSperreregler().includes(`Read(//**/${navn})`));
  }
  assert.deepEqual(listFiler(arbeid).map((fil) => fil.navn), ["notat.txt"]);
  assert.equal(fs.existsSync(path.join(arbeid, "vedlegg")), false);
  await assert.rejects(sjekkKommandofiler(arbeid, sperretGrunn, new AbortController().signal));
});

test("flyttede agentprofiler sperres også gjennom snarveier og når miljøet endres etter oppstart", async () => {
  const arbeid = fs.mkdtempSync(path.join(rot, "profiler-"));
  for (const [variabel, standard] of [["CLAUDE_CONFIG_DIR", ".claude"], ["CODEX_HOME", ".codex"]] as const) {
    const profil = fs.mkdtempSync(path.join(arbeid, "innlogging-"));
    const snarvei = path.join(arbeid, variabel);
    fs.symlinkSync(profil, snarvei, "junction");
    fs.writeFileSync(path.join(profil, "notat.txt"), "Prøve");
    assert.equal(sperretGrunn(path.join(profil, "notat.txt")), null);
    process.env[variabel] = snarvei;
    try {
      assert.ok(sperretGrunn(path.join(rot, standard, "notat.txt")));
      for (const mappe of [snarvei, profil]) {
        assert.ok(sperretGrunn(path.join(mappe, "notat.txt")));
        assert.ok(sperredeMapperInnenfor(mappe));
        assert.ok(claudeSperreregler().includes(`Read(${claudeRegelsti(mappe)}/**)`));
        assert.throws(() => apneTrygt(arbeid, path.relative(arbeid, path.join(mappe, "notat.txt"))));
      }
      assert.ok(sperredeMapperInnenfor(arbeid));
      assert.ok(!listFiler(arbeid).some((fil) => fil.sti.startsWith(path.basename(profil) + "/")));
      const bin = path.join(profil, "bin");
      fs.mkdirSync(bin);
      for (const program of [path.join(rot, "programmer", "codex"), path.join(bin, "codex")]) {
        const lesbare = codexLesbareMapper(program, { env: { PATH: bin }, plattform: "linux" });
        assert.ok(!lesbare.includes(bin) && !lesbare.includes(profil));
      }
      const relativ = path.relative(process.cwd(), profil);
      const miljo = variabel === "CODEX_HOME" ? codexMiljo : claudeMiljo;
      assert.equal(miljo({ tillatNokler: false }, { [variabel]: relativ })[variabel], profil);
    } finally {
      delete process.env[variabel];
    }
    assert.equal(sperretGrunn(path.join(profil, "notat.txt")), null);
  }
});
