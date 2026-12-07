import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const sporsmal = "Hvilken farge har en gul tulipan?";
const svar = "Tulipanen er gul.";

/** Filen der de falske programmene skriver hver gang de startes (også versjonssjekken). */
export const startlogg = (logg) => path.join(path.dirname(logg), "agentstart.jsonl");

/** Agentene og testkontoene deres ligger alltid under rot. Pakkens systemnøkkelring tilhører macOS-kontoen. */
export function klargjorChatgptprove(rot, env, hjemForNokkelring) {
  const bin = path.join(rot, "testprogram");
  const bruker = path.join(rot, "testbruker");
  fs.mkdirSync(bin);
  fs.mkdirSync(bruker);
  const logg = path.join(rot, "chatgpt-prove.jsonl");
  const tilstand = path.join(rot, "testkonto.json");
  fs.writeFileSync(tilstand, JSON.stringify({ royksporsmal: sporsmal, royksvar: svar }));
  const sitat = s => "'" + s.replaceAll("'", "'\\''") + "'";
  for (const agent of ["claude", "codex"]) {
    const skript = fileURLToPath(new URL(`../test/fixtures/agenter/falsk-${agent}.mjs`, import.meta.url));
    const merke = sitat(JSON.stringify({ navn: "start", agent }));
    fs.writeFileSync(
      path.join(bin, agent),
      `#!/bin/sh\nprintf '%s\\n' ${merke} >> ${sitat(startlogg(logg))}\nexec ${sitat(process.execPath)} ${sitat(skript)} "$@"\n`,
      { mode: 0o700 },
    );
  }
  // Oppdag om samtalen ber skallet åpne eller styre en annen app. Hjelpeprogrammene i prøven gjør ingen av delene.
  for (const navn of ["open", "osascript"]) {
    const merke = sitat(JSON.stringify({ navn }));
    fs.writeFileSync(path.join(bin, navn), `#!/bin/sh\nprintf '%s\\n' ${merke} >> ${sitat(logg)}\nexit 1\n`, { mode: 0o700 });
  }
  Object.assign(env, {
    HOME: hjemForNokkelring ?? bruker, CODEX_HOME: path.join(bruker, ".codex"), CLAUDE_CONFIG_DIR: path.join(bruker, ".claude"),
    PATH: [bin, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(path.delimiter),
    LEIV_INGEN_SKALLMILJO: "1", OLLAMA_HOST: "127.0.0.1:9", FALSK_TILSTAND: tilstand, FALSK_ROYKKONTROLL: logg,
  });
  if (hjemForNokkelring) delete env.CFFIXED_USER_HOME;
  else env.CFFIXED_USER_HOME = bruker;
  delete env.FALSK_LOGG;
  return logg;
}

/** Meldingen skrives og sendes i det vanlige samtalevinduet. Svar og prosessvalg må begge stemme. */
export async function provChatgpt(side, arbeidsmappe, logg) {
  const { okt, program } = await side.evaluate(async (mappe) => {
    const api = async (sti, kropp) => {
      const headers = { "content-type": "application/json", "x-leiv-token": localStorage.getItem("leiv-okt") };
      const respons = await fetch("/api" + sti, { headers, ...(kropp ? { method: "POST", body: JSON.stringify(kropp) } : {}) });
      if (!respons.ok) throw new Error(`Oppsettet av samtalen feilet (${respons.status}).`);
      return respons.json();
    };
    const status = await api("/agenter/codex");
    const konfig = await api("/modeller", { navn: "ChatGPT-røykprøve", type: "codex", modell: "gpt-5.5" });
    const modellId = konfig.modeller.find(m => m.navn === "ChatGPT-røykprøve").id;
    await api("/konfig", { oppsettFullfort: true, autoVask: false, standardModell: modellId });
    const samtale = await api("/okter", { arbeidsmappe: mappe, modellId, tilgang: "spor-forst" });
    return { okt: samtale.id, program: status.installasjon?.sti };
  }, arbeidsmappe);
  assert.equal(program, path.join(path.dirname(logg), "testprogram", "codex"), "Den falske Codex-klienten må være valgt.");
  await side.evaluate(id => { history.replaceState(null, "", "#/samtale/" + id); }, okt);
  await side.reload();
  // Knappen kjenner paneltilstanden også mens «Filer» fortsatt lastes.
  const filerKnapp = side.getByRole("button", { name: "Filer", exact: true });
  await filerKnapp.waitFor({ state: "attached" });
  if (await filerKnapp.getAttribute("aria-pressed") === "true") {
    const filer = side.getByRole("complementary", { name: "Filer", exact: true });
    await filer.getByRole("button", { name: /^(Lukk|Tilbake til samtalen)$/ }).click();
    await filer.waitFor({ state: "hidden" });
  }
  await side.getByPlaceholder("Skriv et oppdrag …").fill(sporsmal);
  await side.getByRole("button", { name: "Send", exact: true }).click();
  await side.getByText(svar, { exact: true }).first().waitFor({ timeout: 45_000 });
  const kall = fs.readFileSync(logg, "utf8").trim().split("\n").map(s => JSON.parse(s));
  assert.ok(kall.every(k => !["open", "osascript", "innlogging"].includes(k.navn)), "Samtalen skal ikke åpne andre apper eller starte innlogging.");
  for (const navn of ["app-server", "login", "exec"]) {
    const treff = kall.filter(k => k.navn === navn);
    assert.ok(treff.length && treff.every(k => k.utenStyring), `Alle ${navn}-kall må slå av appstyring, tillegg og varselprogrammer.`);
  }
  assert.ok(kall.filter(k => k.navn === "exec").every(k => k.utenBrukeroppsett && k.kunLesing));
}

/**
 * Et offentlig bygg (standard, `abonnement` er av i byggeinnstillingene): status sier av, ingen agenter vises, Codex kan ikke
 * legges til (403 «abonnement-av»), og verken Claude Code eller Codex blir startet. `logg` er fra klargjorChatgptprove
 * (bare på macOS), ellers undefined.
 */
export async function provAbonnementAv(side, logg) {
  const r = await side.evaluate(async () => {
    const headers = { "content-type": "application/json", "x-leiv-token": localStorage.getItem("leiv-okt") };
    const status = await (await fetch("/api/status", { headers })).json();
    const agenter = await fetch("/api/agenter?frisk=1", { headers });
    const codex = await fetch("/api/agenter/codex?frisk=1", { headers });
    const modell = await fetch("/api/modeller", { method: "POST", headers, body: JSON.stringify({ navn: "ChatGPT-røykprøve", type: "codex", modell: "gpt-5.5" }) });
    return {
      abonnement: status.abonnement,
      agenter: { status: agenter.status, kropp: await agenter.json() },
      codex: { status: codex.status, kode: (await codex.json()).kode },
      modell: { status: modell.status, kode: (await modell.json()).kode },
      modeller: (status.konfig?.modeller ?? []).map((m) => m.type),
    };
  });
  assert.equal(r.abonnement, false, "Bygget skal være et offentlig bygg (abonnement: false i /api/status).");
  assert.equal(r.agenter.status, 200);
  assert.deepEqual(r.agenter.kropp, { agenter: [] }, "GET /api/agenter skal være tom.");
  assert.deepEqual(r.codex, { status: 403, kode: "abonnement-av" }, "GET /api/agenter/codex skal avvises.");
  assert.deepEqual(r.modell, { status: 403, kode: "abonnement-av" }, "POST /api/modeller med type codex skal avvises.");
  assert.ok(!r.modeller.includes("codex") && !r.modeller.includes("claude-code"), "Ingen abonnementsmodell skal være lagt til.");
  if (logg) {
    const start = startlogg(logg);
    const startet = fs.existsSync(start) ? fs.readFileSync(start, "utf8").trim() : "";
    assert.equal(startet, "", `Claude Code eller Codex ble startet: ${startet}`);
  }
  return r;
}
