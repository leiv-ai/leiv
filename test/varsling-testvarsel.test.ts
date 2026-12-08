/**
 * Send testvarsel: systemvarselet sier «Dette er et testvarsel.», og arbeidsflaten sier at varsler
 * kommer fram bare når systemet faktisk viste varselet. Ingen ekte varselkommando kjøres.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.LEIV_SKRIVEBORD = "";
const { monterVarsling, TESTVARSEL } = await import("../src/varsling.ts");

type Kall = { kommando: string; argumenter: string[] };

async function sendTest(plattform: NodeJS.Platform, virker: boolean) {
  const kall: Kall[] = [];
  const kjor = async (kommando: string, argumenter: string[]) => {
    kall.push({ kommando, argumenter });
    if (!virker) throw new Error(`${kommando} finnes ikke`);
  };
  const v = monterVarsling({ plattform, varselvalg: { app: false, kjor } });
  const hendelser: { type: string; tekst?: string; systemvarsel?: string; test?: boolean }[] = [];
  let svar: { status: number; data: any } = { status: 0, data: null };
  try {
    await v.rute(
      { metode: "POST", del: ["api", "varsler", "test"], url: new URL("http://127.0.0.1/api/varsler/test"), kropp: {}, req: {} as any, res: {} as any },
      { json: (status, data) => void (svar = { status, data }), sse: () => () => {}, sendHendelse: (h) => hendelser.push(h as (typeof hendelser)[number]) },
    );
  } finally {
    v.stopp();
  }
  return { kall, hendelser, svar };
}

test("testvarselet har teksten «Dette er et testvarsel.»", () => {
  assert.equal(TESTVARSEL.tekst, "Dette er et testvarsel.");
  assert.equal(TESTVARSEL.tittel, "Leiv");
});

test("ikke levert: arbeidsflaten sier ikke at varsler kommer fram", async () => {
  const { kall, hendelser, svar } = await sendTest("linux", false);
  assert.ok(kall.length >= 1);
  assert.equal(svar.status, 200);
  assert.equal(svar.data.systemvarsel, "ikke-levert");
  assert.match(svar.data.melding, /vises i arbeidsflaten i stedet/);
  const varsel = hendelser.filter((h) => h.type === "varsel");
  assert.equal(varsel.length, 1);
  assert.equal(varsel[0].tekst, "Dette er et testvarsel.");
  assert.equal(varsel[0].test, true);
  assert.doesNotMatch(JSON.stringify(hendelser), /kommer fram/);
});

test("levert: systemvarselet har den korte teksten, og arbeidsflaten sier at varsler kommer fram", async () => {
  const { kall, hendelser, svar } = await sendTest("linux", true);
  assert.equal(svar.data.systemvarsel, "levert");
  assert.equal(svar.data.melding, "Testvarselet er sendt.");
  assert.deepEqual(kall[0], { kommando: "notify-send", argumenter: ["--app-name=Leiv", "Leiv", "Dette er et testvarsel."] });
  const varsel = hendelser.filter((h) => h.type === "varsel");
  assert.equal(varsel.length, 1);
  assert.equal(varsel[0].tekst, "Dette er et testvarsel. Varsler fra Leiv kommer fram.");
});

test("macOS sier ikke fra om varselet vises: arbeidsflaten lover ingenting", async () => {
  const { hendelser, svar } = await sendTest("darwin", true);
  assert.equal(svar.data.systemvarsel, "usikkert");
  assert.equal(hendelser.find((h) => h.type === "varsel")?.tekst, "Dette er et testvarsel.");
});
