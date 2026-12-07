/**
 * Innloggingen MCP-pakkene fra katalogen lagrer selv (Microsoft 365, Google Workspace og Google Kalender), havner i en
 * egen mappe per kobling i Leivs datamappe, ikke i hjemmemappen. Agenten får ikke lese den, og den slettes sammen med
 * koblingen. Pakkenes egne standardsteder i hjemmemappen er sperret for filverktøyene og for kommandoer. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-innlogging-lagring-")));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
process.env.LEIV_HJEM = hjem;
process.env.HOME = rot;
process.env.USERPROFILE = rot;
delete process.env.XDG_CONFIG_HOME;

const {
  opprettKobling,
  slettKobling,
  kjoreoppsett,
  innloggingsmappe,
  innloggingsmiljo,
  innloggingFor,
  gamleInnloggingssteder,
  gamleInnlogginger,
  hentKobling,
  lukkKoblinger,
  ryddInnloggingsmapper,
  INNLOGGINGSMAPPE,
} = await import("../src/koblinger/index.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { sperretGrunn, kommandoRorHemmeligheter } = await import("../src/agent/verktoy.ts");

after(async () => {
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

const iDatamappen = (sti: string) => sti.startsWith(hjem + path.sep);

/** Gjør koblingen til en kobling fra en eldre versjon, uten merket for egen innloggingsmappe. */
function somEldreKobling(id: string): void {
  oppdaterKonfig((konfig) => {
    for (const k of konfig.koblinger as { id: string; egenInnloggingsmappe?: true }[]) if (k.id === id) delete k.egenInnloggingsmappe;
  });
}

test("Microsoft 365 lagrer innloggingen i koblingens egen mappe i datamappen, ikke i systemets nøkkelring", async () => {
  const k = opprettKobling({ katalogId: "microsoft-365", verdier: { kontotype: "personlig", tilgang: "skriv" } });
  try {
    const miljo = kjoreoppsett(k)!.miljo!;
    const mappe = innloggingsmappe(k.id);
    assert.ok(iDatamappen(mappe), mappe);
    assert.equal(miljo.MS365_MCP_TOKEN_CACHE_PATH, path.join(mappe, ".token-cache.json"));
    assert.equal(miljo.MS365_MCP_SELECTED_ACCOUNT_PATH, path.join(mappe, ".selected-account.json"));
    assert.equal(miljo.MS365_MCP_USE_KEYTAR, "0");
    assert.equal(miljo.MS365_MCP_TENANT_ID, "consumers", "koblingens egne variabler er med");
    // Krypteringsnøkkelen havner ved siden av bufferen, og hele mappen er sperret for agenten.
    for (const fil of [miljo.MS365_MCP_TOKEN_CACHE_PATH!, path.join(mappe, ".cache-key")]) assert.ok(sperretGrunn(fil), fil);
    if (process.platform !== "win32") assert.equal(fs.statSync(mappe).mode & 0o777, 0o700);
    // Innloggingskommandoen bruker det samme miljøet.
    assert.equal(innloggingFor(k.id)!.miljo.MS365_MCP_TOKEN_CACHE_PATH, miljo.MS365_MCP_TOKEN_CACHE_PATH);
  } finally {
    await slettKobling(k.id);
  }
});

test("Google Kalender og Google Workspace lagrer innloggingen i koblingens egen mappe", async () => {
  const nokler = path.join(rot, "gcp-oauth.keys.json");
  fs.writeFileSync(nokler, "{}");
  const kal = opprettKobling({ katalogId: "google-kalender", verdier: { legitimasjonsfil: nokler } });
  try {
    const sti = kjoreoppsett(kal)!.miljo!.GOOGLE_CALENDAR_MCP_TOKEN_PATH!;
    assert.equal(sti, path.join(innloggingsmappe(kal.id), "tokens.json"));
    assert.ok(iDatamappen(sti) && sperretGrunn(sti), sti);
  } finally {
    await slettKobling(kal.id);
  }
  const ws = innloggingsmiljo({ id: "google-ab12cd", katalogId: "google-workspace" });
  assert.equal(ws.WORKSPACE_MCP_CREDENTIALS_DIR, innloggingsmappe("google-ab12cd"));
  assert.ok(sperretGrunn(path.join(ws.WORKSPACE_MCP_CREDENTIALS_DIR!, "ola%40eksempel.no.json")));
  // Andre koblinger får ingen slike variabler.
  assert.deepEqual(innloggingsmiljo({ id: "brreg-1", katalogId: "brreg" }), {});
});

test("innloggingen slettes sammen med koblingen", async () => {
  const k = opprettKobling({ katalogId: "microsoft-365", verdier: { kontotype: "jobb", tilgang: "les" } });
  const mappe = innloggingsmappe(k.id);
  kjoreoppsett(k);
  fs.writeFileSync(path.join(mappe, ".token-cache.json"), "kryptert");
  fs.writeFileSync(path.join(mappe, ".cache-key"), "nokkel");
  assert.equal(await slettKobling(k.id), true);
  assert.equal(fs.existsSync(mappe), false);
  // En ny kobling av samme type får en ny, tom mappe.
  const ny = opprettKobling({ katalogId: "microsoft-365", verdier: { kontotype: "jobb", tilgang: "les" } });
  try {
    assert.notEqual(innloggingsmappe(ny.id), mappe);
    assert.equal(fs.existsSync(path.join(innloggingsmappe(ny.id), ".token-cache.json")), false);
  } finally {
    await slettKobling(ny.id);
  }
});

test("pakkenes standardsteder for innlogging i hjemmemappen er sperret for filverktøy og kommandoer", () => {
  for (const del of [
    ".google_workspace_mcp/credentials/ola@eksempel.no.json",
    ".workspace-mcp/cli-tokens/x.json",
    ".config/google-calendar-mcp/tokens.json",
    ".config/ms-365-mcp-server/.token-cache.json",
    "Library/Application Support/ms-365-mcp-server/.cache-key",
    "AppData/Roaming/ms-365-mcp-server/.token-cache.json",
  ]) {
    assert.ok(sperretGrunn(path.join(rot, ...del.split("/"))), del);
  }
  for (const k of ["cat ~/.google_workspace_mcp/credentials/ola@eksempel.no.json", "cat ~/.config/google-calendar-mcp/tokens.json", "base64 ~/.config/ms-365-mcp-server/.cache-key"]) {
    assert.ok(kommandoRorHemmeligheter(k), k);
  }
});

test("innloggingen eldre versjoner lot pakkene lagre i hjemmemappen og nøkkelringen, slettes når en slik kobling fjernes", async () => {
  const nokkelring: string[] = [];
  const opprinnelig = gamleInnlogginger.slettINokkelringen;
  gamleInnlogginger.slettINokkelringen = async (tjeneste, kontoer) => {
    for (const konto of kontoer) nokkelring.push(`${tjeneste}/${konto}`);
  };
  const lag = (sti: string) => {
    fs.mkdirSync(path.dirname(sti), { recursive: true });
    fs.writeFileSync(sti, "innlogging");
  };
  try {
    // Microsoft 365: bufferen, valgt konto og krypteringsnøkkelen i pakkens mappe, og en eldre buffer i pakkemappen.
    const msMappe =
      process.platform === "win32"
        ? path.join(process.env.APPDATA || path.join(rot, "AppData", "Roaming"), "ms-365-mcp-server")
        : process.platform === "darwin"
          ? path.join(rot, "Library", "Application Support", "ms-365-mcp-server")
          : path.join(rot, ".config", "ms-365-mcp-server");
    const pakke = path.join(hjem, "koblingspakker", "plattform", "abc", "node_modules", "@softeria", "ms-365-mcp-server");
    const msFiler = [".token-cache.json", ".selected-account.json", ".cache-key"].map((f) => path.join(msMappe, f));
    for (const f of [...msFiler, path.join(pakke, ".token-cache.json"), path.join(pakke, ".selected-account.json")]) lag(f);
    const annet = path.join(msMappe, "annet.json");
    lag(annet);
    for (const f of msFiler) assert.ok(gamleInnloggingssteder("microsoft-365").includes(f), f);
    const ms = opprettKobling({ katalogId: "microsoft-365", verdier: { kontotype: "jobb", tilgang: "les" } });
    somEldreKobling(ms.id);
    await slettKobling(ms.id);
    for (const f of [...msFiler, path.join(pakke, ".token-cache.json"), path.join(pakke, ".selected-account.json")]) assert.equal(fs.existsSync(f), false, f);
    assert.equal(fs.existsSync(annet), true, "andre filer i mappen blir liggende");
    assert.deepEqual(nokkelring.sort(), ["ms-365-mcp-server/cache-key", "ms-365-mcp-server/msal-token-cache", "ms-365-mcp-server/selected-account"]);

    // Google Workspace og Google Kalender.
    const ws = path.join(rot, ".google_workspace_mcp", "credentials", "ola@eksempel.no.json");
    const kal = path.join(rot, ".config", "google-calendar-mcp", "tokens.json");
    lag(ws);
    lag(kal);
    const w = opprettKobling({
      katalogId: "google-workspace",
      verdier: { klientId: "123-abc.apps.googleusercontent.com", klienthemmelighet: "GOCSPX-testverdi", epost: "ola@eksempel.no", tjenester: "epost", tilgang: "les" },
    });
    somEldreKobling(w.id);
    await slettKobling(w.id);
    assert.equal(fs.existsSync(ws), false);
    const nokler = path.join(rot, "gcp-oauth.keys.json");
    fs.writeFileSync(nokler, "{}");
    const k = opprettKobling({ katalogId: "google-kalender", verdier: { legitimasjonsfil: nokler } });
    somEldreKobling(k.id);
    await slettKobling(k.id);
    assert.equal(fs.existsSync(kal), false);
    assert.equal(nokkelring.length, 3, "nøkkelringen brukes bare for Microsoft 365");
  } finally {
    gamleInnlogginger.slettINokkelringen = opprinnelig;
  }
});

test("en kobling som alltid har hatt sin egen mappe, rører ikke programmenes standardsteder når den fjernes", async () => {
  const nokkelring: string[] = [];
  const opprinnelig = gamleInnlogginger.slettINokkelringen;
  gamleInnlogginger.slettINokkelringen = async (tjeneste, kontoer) => {
    for (const konto of kontoer) nokkelring.push(`${tjeneste}/${konto}`);
  };
  try {
    const ws = path.join(rot, ".google_workspace_mcp", "credentials", "kari@eksempel.no.json");
    const kal = path.join(rot, ".config", "google-calendar-mcp", "tokens.json");
    for (const f of [ws, kal, ...gamleInnloggingssteder("microsoft-365").slice(0, 3)]) {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, "brukes av et annet program");
    }
    const ms = opprettKobling({ katalogId: "microsoft-365", verdier: { kontotype: "jobb", tilgang: "les" } });
    assert.equal(hentKobling(ms.id)?.egenInnloggingsmappe, true);
    await slettKobling(ms.id);
    const w = opprettKobling({
      katalogId: "google-workspace",
      verdier: { klientId: "123-abc.apps.googleusercontent.com", klienthemmelighet: "GOCSPX-testverdi", epost: "kari@eksempel.no", tjenester: "epost", tilgang: "les" },
    });
    await slettKobling(w.id);
    const nokler = path.join(rot, "gcp-oauth.keys.json");
    fs.writeFileSync(nokler, "{}");
    const k = opprettKobling({ katalogId: "google-kalender", verdier: { legitimasjonsfil: nokler } });
    await slettKobling(k.id);
    for (const f of [ws, kal, ...gamleInnloggingssteder("microsoft-365").slice(0, 3)]) assert.equal(fs.existsSync(f), true, f);
    assert.deepEqual(nokkelring, []);
  } finally {
    gamleInnlogginger.slettINokkelringen = opprinnelig;
  }
});

test("innlogginger som ble liggende etter at koblingen ble slettet, ryddes bort", async () => {
  const k = opprettKobling({ katalogId: "microsoft-365", verdier: { kontotype: "personlig", tilgang: "les" } });
  try {
    kjoreoppsett(k);
    const egen = path.join(innloggingsmappe(k.id), ".token-cache.json");
    fs.writeFileSync(egen, "kryptert");
    // En kobling som er borte fra konfigurasjonen, men der mappen ble liggende eller ble skrevet på nytt av en server
    // som fortsatt kjørte.
    const igjen = innloggingsmappe("microsoft-365-borte1");
    fs.mkdirSync(igjen, { recursive: true });
    fs.writeFileSync(path.join(igjen, ".token-cache.json"), "kryptert");
    ryddInnloggingsmapper();
    assert.equal(fs.existsSync(igjen), false);
    assert.equal(fs.existsSync(egen), true, "innloggingen til en kobling som finnes, blir liggende");
    // Kan konfigurasjonen ikke leses, slettes ingenting.
    fs.mkdirSync(igjen, { recursive: true });
    const konfig = path.join(hjem, "konfig.json");
    const lagret = fs.readFileSync(konfig);
    fs.writeFileSync(konfig, "{ ikke json");
    try {
      ryddInnloggingsmapper();
      assert.equal(fs.existsSync(igjen), true);
      assert.equal(fs.existsSync(egen), true);
    } finally {
      fs.writeFileSync(konfig, lagret);
    }
    // Når en annen kobling slettes, ryddes også det som ble liggende.
    const annen = opprettKobling({ katalogId: "microsoft-365", verdier: { kontotype: "jobb", tilgang: "les" } });
    await slettKobling(annen.id);
    assert.equal(fs.existsSync(igjen), false);
    assert.deepEqual(fs.readdirSync(INNLOGGINGSMAPPE), [path.basename(innloggingsmappe(k.id))]);
  } finally {
    await slettKobling(k.id);
  }
});
