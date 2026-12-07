/**
 * Navnene på miljøvariabler med passord og nøkler (src/hemmeligvariabel.ts). Den korte formen _PASS (DB_PASS, SMTP_PASS)
 * fjernes fra miljøet til kommandoer, Claude Code og Codex, men ikke ord som bare begynner med PASS. Det samme gjelder
 * SSHPASS, som `sshpass -e` leser passordet fra.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { HEMMELIG_VARIABEL } = await import("../src/hemmeligvariabel.ts");
const { fjernHemmeligeVariabler } = await import("../src/agenter/miljo.ts");

const KORTE_PASSORD = ["DB_PASS", "SMTP_PASS", "MAIL_PASS", "REDIS_PASS", "PASS", "db_pass", "SSHPASS"];
const VANLIGE = ["PASSAGE", "COMPASS", "BYPASS", "PASS_THROUGH", "PASSENGER_COUNT", "SMTP_PASSIVE", "SSHPASS_HOME", "PGPASSFILE"];

test("variabler som slutter på _PASS, regnes som hemmelige", () => {
  for (const navn of KORTE_PASSORD) assert.ok(HEMMELIG_VARIABEL.test(navn), navn);
  for (const navn of VANLIGE) assert.ok(!HEMMELIG_VARIABEL.test(navn), navn);
});

test("variabler som slutter på _PASS, fjernes fra miljøet, de andre står", () => {
  const miljo: NodeJS.ProcessEnv = Object.fromEntries([...KORTE_PASSORD, ...VANLIGE].map((n) => [n, "x"]));
  fjernHemmeligeVariabler(miljo);
  for (const navn of KORTE_PASSORD) assert.equal(miljo[navn], undefined, navn);
  for (const navn of VANLIGE) assert.equal(miljo[navn], "x", navn);
});

test("passordet i SSHPASS skjules når en kommando skriver ut miljøet (env, printenv)", async () => {
  const { kjenteHemmeligheter, sladdHemmeligheter } = await import("../src/agent/hemmeligheter.ts");
  // Et rent passord uten noe kjent mønster, laget her så det ikke står som én tekst i fila.
  const passord = ["Fjord", "tur", "Vinter", "2026"].join("-");
  const for_ = process.env.SSHPASS;
  process.env.SSHPASS = passord;
  try {
    assert.ok(kjenteHemmeligheter().includes(passord));
    const r = sladdHemmeligheter(`HOME=/home/ola\nSSHPASS=${passord}\nLANG=nb_NO.UTF-8`);
    assert.ok(!r.tekst.includes(passord), r.tekst);
    assert.match(r.tekst, /^HOME=\/home\/ola\nSSHPASS=\[skjult: /);
  } finally {
    if (for_ === undefined) delete process.env.SSHPASS;
    else process.env.SSHPASS = for_;
  }
});
