import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Isoler testene fra brukerens ekte ~/.leiv, og regn alle planer i norsk tid.
const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-planlegger-"));
process.env.LEIV_HJEM = hjem;
process.env.LEIV_TIDSSONE = "Europe/Oslo";

const tp = await import("../src/planlegger/tidsplan.ts");
const pl = await import("../src/planlegger/planlegger.ts");
const { varsle, varselkommandoer, windowsToastSkript } = await import("../src/varsling.ts");
const as = await import("../src/autostart.ts");

type Tidsplan = import("../src/planlegger/tidsplan.ts").Tidsplan;
type Kjoring = import("../src/planlegger/planlegger.ts").Kjoring;
type PlanlagtOppgave = import("../src/planlegger/planlegger.ts").PlanlagtOppgave;
type Planleggerhendelse = import("../src/planlegger/planlegger.ts").Planleggerhendelse;

const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-arbeid-"));
after(() => {
  fs.rmSync(hjem, { recursive: true, force: true });
  fs.rmSync(mappe, { recursive: true, force: true });
});

const iso = (d: Date[]) => d.map((x) => x.toISOString());
const HVERDAGER: Tidsplan = { type: "ukentlig", klokkeslett: "07:30", dager: [1, 2, 3, 4, 5] };

/* ---------- Tidsplan: sommertid ---------- */

test("TIDSSONE følger LEIV_TIDSSONE", () => {
  assert.equal(tp.TIDSSONE, "Europe/Oslo");
});

test("sommertid i mars: hverdager kl. 07.30 holder seg på 07.30 lokal tid", () => {
  // Sommertiden starter søndag 29. mars 2026: 07.30 er 06.30 UTC før og 05.30 UTC etter.
  assert.deepEqual(iso(tp.nesteKjoringer(HVERDAGER, 3, new Date("2026-03-26T12:00:00Z"))), [
    "2026-03-27T06:30:00.000Z",
    "2026-03-30T05:30:00.000Z",
    "2026-03-31T05:30:00.000Z",
  ]);
});

test("sommertid i mars: 02.30 finnes ikke, og kjøres i stedet kl. 03.00", () => {
  assert.deepEqual(iso(tp.nesteKjoringer({ type: "cron", uttrykk: "30 2 * * *" }, 3, new Date("2026-03-27T12:00:00Z"))), [
    "2026-03-28T01:30:00.000Z",
    "2026-03-29T01:00:00.000Z", // 03.00 sommertid
    "2026-03-30T00:30:00.000Z",
  ]);
  // Lister regnes også som faste klokkeslett: 02.00 hoppes ikke over.
  assert.deepEqual(iso(tp.nesteKjoringer({ type: "cron", uttrykk: "0 2,14 * * *" }, 3, new Date("2026-03-28T12:00:00Z"))), [
    "2026-03-28T13:00:00.000Z",
    "2026-03-29T01:00:00.000Z",
    "2026-03-29T12:00:00.000Z",
  ]);
  // Et engangstidspunkt i hullet flyttes til rett etter hullet (03.00), akkurat som gjentakende planer.
  const engang: Tidsplan = { type: "en-gang", tidspunkt: "2026-03-29T02:30" };
  assert.equal(tp.engangstidspunkt(engang)?.toISOString(), "2026-03-29T01:00:00.000Z");
  assert.equal(
    tp.engangstidspunkt({ type: "en-gang", tidspunkt: "2027-03-28T02:30" })?.toISOString(),
    tp.nesteKjoringer({ type: "ukentlig", klokkeslett: "02:30", dager: [7] }, 1, new Date("2027-03-27T12:00:00Z"))[0].toISOString(),
  );
  // Forhåndsvisningen sier fra om at klokkeslettet er flyttet.
  assert.equal(tp.beskrivTidsplan(engang), "Én gang, søndag 29. mars 2026 kl. 03.00 (kl. 02.30 finnes ikke denne dagen fordi sommertiden starter)");
  assert.equal(tp.beskrivTidsplan({ type: "en-gang", tidspunkt: "2026-03-29T03:00" }), "Én gang, søndag 29. mars 2026 kl. 03.00");
});

test("vintertid i oktober: 07.30 lokal tid, og 02.30 kjøres bare én gang", () => {
  // Vintertiden starter søndag 25. oktober 2026.
  assert.deepEqual(iso(tp.nesteKjoringer(HVERDAGER, 3, new Date("2026-10-22T12:00:00Z"))), [
    "2026-10-23T05:30:00.000Z",
    "2026-10-26T06:30:00.000Z",
    "2026-10-27T06:30:00.000Z",
  ]);
  assert.deepEqual(iso(tp.nesteKjoringer({ type: "cron", uttrykk: "30 2 * * *" }, 3, new Date("2026-10-23T12:00:00Z"))), [
    "2026-10-24T00:30:00.000Z",
    "2026-10-25T00:30:00.000Z", // bare første 02.30
    "2026-10-26T01:30:00.000Z",
  ]);
  assert.deepEqual(iso(tp.nesteKjoringer({ type: "cron", uttrykk: "0 2,14 * * *" }, 3, new Date("2026-10-24T12:00:00Z"))), [
    "2026-10-25T00:00:00.000Z",
    "2026-10-25T13:00:00.000Z",
    "2026-10-26T01:00:00.000Z",
  ]);
  assert.equal(tp.forrigeKjoring(HVERDAGER, new Date("2026-10-26T12:00:00Z"))?.toISOString(), "2026-10-26T06:30:00.000Z");
  assert.equal(tp.forrigeKjoring(HVERDAGER, new Date("2026-03-30T05:00:00Z"))?.toISOString(), "2026-03-27T06:30:00.000Z");
  assert.equal(tp.engangstidspunkt({ type: "en-gang", tidspunkt: "2026-10-25T02:30" })?.toISOString(), "2026-10-25T00:30:00.000Z");
});

test("engangsplan: neste og forrige kjøring", () => {
  const t: Tidsplan = { type: "en-gang", tidspunkt: "2026-12-03T14:00" };
  assert.deepEqual(iso(tp.nesteKjoringer(t, 3, new Date("2026-11-29T12:00:00Z"))), ["2026-12-03T13:00:00.000Z"]);
  assert.deepEqual(tp.nesteKjoringer(t, 3, new Date("2026-12-04T12:00:00Z")), []);
  assert.equal(tp.forrigeKjoring(t, new Date("2026-12-04T12:00:00Z"))?.toISOString(), "2026-12-03T13:00:00.000Z");
  assert.equal(tp.forrigeKjoring(t, new Date("2026-12-01T12:00:00Z")), null);
  // Med eksplisitt tidssone i tidspunktet
  assert.deepEqual(iso(tp.nesteKjoringer({ type: "en-gang", tidspunkt: "2026-12-03T13:00:00Z" }, 1, new Date("2026-11-29T12:00:00Z"))), [
    "2026-12-03T13:00:00.000Z",
  ]);
});

/* ---------- Tidsplan: beskrivelser ---------- */

test("beskriver tidsplaner i klarspråk", () => {
  const b = tp.beskrivTidsplan;
  assert.equal(b(HVERDAGER), "Hverdager kl. 07.30");
  assert.equal(b({ type: "ukentlig", klokkeslett: "09:00", dager: [4, 1] }), "Hver mandag og torsdag kl. 09.00");
  assert.equal(b({ type: "ukentlig", klokkeslett: "18:00", dager: [1, 2, 3, 4, 5, 6, 7] }), "Hver dag kl. 18.00");
  assert.equal(b({ type: "ukentlig", klokkeslett: "9:05", dager: [1, 3, 5] }), "Hver mandag, onsdag og fredag kl. 09.05");
  assert.equal(b({ type: "manedlig", dag: 1, klokkeslett: "08:00" }), "Den 1. hver måned kl. 08.00");
  assert.match(b({ type: "manedlig", dag: 31, klokkeslett: "08:00" }), /^Den 31\. hver måned kl\. 08\.00 \(måneder med færre dager hoppes over\)$/);
  assert.equal(b({ type: "en-gang", tidspunkt: "2026-12-03T14:00" }), "Én gang, torsdag 3. desember 2026 kl. 14.00");
  assert.equal(b({ type: "cron", uttrykk: "30 7 * * 1-5" }), "Hverdager kl. 07.30");
  assert.equal(b({ type: "cron", uttrykk: "0 18 * * *" }), "Hver dag kl. 18.00");
  assert.equal(b({ type: "cron", uttrykk: "0 9 * * MON,THU" }), "Hver mandag og torsdag kl. 09.00");
  assert.equal(b({ type: "cron", uttrykk: "0 8,12,16 * * *" }), "Hver dag kl. 08.00, 12.00 og 16.00");
  assert.equal(b({ type: "cron", uttrykk: "*/15 8-16 * * 1-5" }), "Hvert 15. minutt fra kl. 08.00 til 16.45 på hverdager");
  assert.equal(b({ type: "cron", uttrykk: "0 */2 * * *" }), "Annenhver time");
  assert.equal(b({ type: "cron", uttrykk: "@hourly" }), "Hver hele time");
  assert.equal(b({ type: "cron", uttrykk: "@weekly" }), "Hver søndag kl. 00.00");
  assert.equal(b({ type: "cron", uttrykk: "0 9 L * *" }), "Siste dag i måneden kl. 09.00");
  assert.equal(b({ type: "cron", uttrykk: "0 8 17 5 *" }), "Hvert år den 17. mai kl. 08.00");
  assert.equal(b({ type: "cron", uttrykk: "0 9 1 * MON" }), "Egendefinert: 0 9 1 * MON");
  assert.equal(b({ type: "cron", uttrykk: "0 9 * * 1#2" }), "Egendefinert: 0 9 * * 1#2");
});

test("formaterer tidspunkt relativt til nå", () => {
  const naa = new Date("2026-11-29T12:00:00Z"); // søndag 29. november kl. 13.00
  const f = (s: string) => tp.formaterTidspunkt(new Date(s), naa);
  assert.equal(f("2026-11-29T13:00:00Z"), "i dag kl. 14.00");
  assert.equal(f("2026-11-30T06:30:00Z"), "i morgen kl. 07.30");
  assert.equal(f("2026-11-28T17:00:00Z"), "i går kl. 18.00");
  assert.equal(f("2026-12-04T06:30:00Z"), "fredag 4. desember kl. 07.30");
  assert.equal(f("2027-12-04T06:30:00Z"), "4. desember 2027 kl. 07.30");
  // Midnatt norsk tid er en ny dag selv om UTC-datoen er den samme
  assert.equal(f("2026-11-29T23:30:00Z"), "i morgen kl. 00.30");
});

test("forhåndsvisning gir beskrivelse og neste kjøringer", () => {
  const naa = new Date("2026-11-29T12:00:00Z");
  const v = tp.forhandsvisTidsplan(HVERDAGER, 2, naa);
  assert.equal(v.gyldig, true);
  assert.equal(v.beskrivelse, "Hverdager kl. 07.30");
  assert.deepEqual(v.neste.map((n) => n.tekst), ["i morgen kl. 07.30", "tirsdag 1. desember kl. 07.30"]);
  const ugyldig = tp.forhandsvisTidsplan({ type: "cron", uttrykk: "61 7 * * *" }, 2, naa);
  assert.equal(ugyldig.gyldig, false);
  assert.match(ugyldig.feil ?? "", /minutt/);
});

/* ---------- Tidsplan: validering ---------- */

test("validerer tidsplaner med norske feilmeldinger", () => {
  const naa = new Date("2026-11-29T12:00:00Z");
  const v = (t: unknown) => tp.validerTidsplan(t as Tidsplan, naa);
  assert.equal(v(HVERDAGER), null);
  assert.equal(v({ type: "manedlig", dag: 31, klokkeslett: "08:00" }), null);
  assert.equal(v({ type: "en-gang", tidspunkt: "2026-12-03T14:00" }), null);
  assert.equal(v({ type: "cron", uttrykk: "@daily" }), null);
  assert.equal(v({ type: "cron", uttrykk: "*/15 8-16 * * MON-FRI" }), null);

  assert.match(v({ type: "en-gang", tidspunkt: "2026-11-01T14:00" }) ?? "", /passert/);
  assert.match(v({ type: "en-gang", tidspunkt: "2027-02-30T14:00" }) ?? "", /30\. februar 2027 finnes ikke/);
  assert.match(v({ type: "en-gang", tidspunkt: "i morgen" }) ?? "", /ikke gyldig/);
  assert.match(v({ type: "ukentlig", klokkeslett: "25:00", dager: [1] }) ?? "", /TT:MM/);
  assert.match(v({ type: "ukentlig", klokkeslett: "07:30", dager: [] }) ?? "", /minst én ukedag/);
  assert.match(v({ type: "ukentlig", klokkeslett: "07:30", dager: [0, 8] }) ?? "", /1 \(mandag\) til 7 \(søndag\)/);
  assert.match(v({ type: "manedlig", dag: 32, klokkeslett: "07:30" }) ?? "", /1 til 31/);
  assert.match(v({ type: "cron", uttrykk: "0 0 31 2 *" }) ?? "", /aldri/);
  assert.match(v({ type: "cron", uttrykk: "61 7 * * *" }) ?? "", /minutt \(0–59\)/);
  assert.match(v({ type: "cron", uttrykk: "30 7 * *" }) ?? "", /fem felt/);
  assert.match(v({ type: "cron", uttrykk: "0 0 7 * * *" }) ?? "", /fem felt/);
  assert.match(v({ type: "cron", uttrykk: "@reboot" }) ?? "", /@reboot/);
  assert.match(v({ type: "cron", uttrykk: "* * * * *" }) ?? "", /oftere enn hvert 5\. minutt/);
  assert.match(v({ type: "cron", uttrykk: "30 7 * * *", tidssone: "Europe/Osloo" }) ?? "", /Tidssonen «Europe\/Osloo» finnes ikke/);
  assert.match(v({ type: "noe" }) ?? "", /Ukjent type/);
  assert.match(v(null) ?? "", /mangler/);
  // Andre tidssoner er lov
  assert.equal(v({ type: "ukentlig", klokkeslett: "07:30", dager: [1], tidssone: "America/New_York" }), null);
});

/* ---------- Lagring ---------- */

function nullstill() {
  for (const f of Object.values(pl.planleggerStier)) fs.rmSync(f, { force: true });
}
beforeEach(nullstill);

const ny = (navn: string, tidsplan: Tidsplan = HVERDAGER, ekstra: Partial<PlanlagtOppgave> = {}) => ({
  navn,
  oppdrag: `Oppdrag for ${navn}`,
  arbeidsmappe: mappe,
  tidsplan,
  ...ekstra,
});

test("oppretter, endrer og sletter planlagte oppgaver", () => {
  const o = pl.opprettOppgave(ny("Morgenrapport"));
  assert.equal(o.tillatelser, "les");
  assert.equal(o.aktiv, true);
  assert.equal(o.kjorHvisGlemt, true);
  assert.equal(o.varsle, true);
  assert.deepEqual(o.avslatteVerktoy, []);
  assert.equal(pl.listOppgaver().length, 1);
  assert.equal(pl.hentOppgave(o.id)?.navn, "Morgenrapport");
  const fil = JSON.parse(fs.readFileSync(pl.planleggerStier.oppgaver, "utf8"));
  assert.equal(fil.oppgaver[0].id, o.id);
  if (process.platform !== "win32") assert.equal(fs.statSync(pl.planleggerStier.oppgaver).mode & 0o777, 0o600);

  const endret = pl.oppdaterOppgave(o.id, { navn: "  Ukerapport ", tidsplan: { type: "ukentlig", klokkeslett: "09:00", dager: [4, 1, 1] } });
  assert.equal(endret.navn, "Ukerapport");
  assert.deepEqual((endret.tidsplan as { dager: number[] }).dager, [1, 4]);
  assert.equal(endret.opprettet, o.opprettet);

  assert.equal(pl.slettOppgave(o.id), true);
  assert.equal(pl.slettOppgave(o.id), false);
  assert.equal(pl.listOppgaver().length, 0);
});

test("avviser ugyldige oppgaver med norske meldinger", () => {
  const feil = (f: () => unknown, re: RegExp) =>
    assert.throws(f, (e: unknown) => e instanceof pl.Valideringsfeil && re.test((e as Error).message));
  feil(() => pl.opprettOppgave(ny("")), /navn/);
  feil(() => pl.opprettOppgave({ ...ny("x"), oppdrag: "  " }), /hva agenten skal gjøre/);
  feil(() => pl.opprettOppgave({ ...ny("x"), arbeidsmappe: path.join(mappe, "finnes-ikke") }), /finnes ikke/);
  feil(() => pl.opprettOppgave({ ...ny("x"), tillatelser: "alt" as never }), /les.*skriv.*full/);
  feil(() => pl.opprettOppgave(ny("x", { type: "en-gang", tidspunkt: "2020-01-01T10:00" })), /passert/);
  feil(() => pl.opprettOppgave(ny("x", { type: "cron", uttrykk: "0 0 31 2 *" })), /aldri/);
  feil(() => pl.oppdaterOppgave("finnes-ikke", { navn: "y" }), /Fant ikke/);
  assert.equal(pl.listOppgaver().length, 0);
});

test("endring av andre felt krever ikke at et passert engangstidspunkt er i framtiden", () => {
  const naa = new Date("2026-11-29T12:00:00Z");
  const o = pl.opprettOppgave(ny("Én gang", { type: "en-gang", tidspunkt: "2026-12-03T14:00" }, { aktiv: false }), naa);
  const senere = new Date("2026-12-10T12:00:00Z");
  assert.equal(pl.oppdaterOppgave(o.id, { navn: "Nytt navn" }, senere).navn, "Nytt navn");
  assert.throws(() => pl.oppdaterOppgave(o.id, { aktiv: true }, senere), /passert/);
});

/* ---------- Planleggeren ---------- */

async function ventPaa(f: () => boolean, ms = 3000) {
  const slutt = Date.now() + ms;
  while (!f()) {
    if (Date.now() > slutt) throw new Error("Tidsavbrudd i testen");
    await new Promise((r) => setTimeout(r, 5));
  }
}

interface Styrt {
  oppgave: PlanlagtOppgave;
  kjoring: Kjoring;
  signal: AbortSignal;
  kontekst: import("../src/planlegger/planlegger.ts").Kjorekontekst;
  ferdig: (sammendrag?: string) => void;
  feil: (e: Error) => void;
}

/** En planlegger der testen selv avgjør når hver kjøring blir ferdig. */
function lagPlanlegger(valg: { naa?: () => Date; maksSamtidige?: number; sjekkIntervallMs?: number; lasForeldetMs?: number } = {}) {
  const kall: Styrt[] = [];
  const hendelser: Planleggerhendelse[] = [];
  const varsler: [string, string][] = [];
  const planlegger = new pl.Planlegger({
    ...valg,
    kjor: (oppgave, kjoring, kontekst) =>
      new Promise((resolve, reject) => {
        kall.push({
          oppgave,
          kjoring: { ...kjoring },
          signal: kontekst.signal,
          kontekst,
          ferdig: (sammendrag = `Ferdig med ${oppgave.navn}`) => resolve({ oktId: `okt-${kall.length}`, sammendrag }),
          feil: reject,
        });
        kontekst.meldOkt(`okt-tidlig-${kjoring.id}`);
      }),
    varsle: (tittel, tekst) => varsler.push([tittel, tekst]),
    hendelse: (h) => hendelser.push(h),
  });
  return { planlegger, kall, hendelser, varsler };
}

test("kjører høyst to oppgaver samtidig, resten venter i kø", async () => {
  const a = pl.opprettOppgave(ny("A"));
  const b = pl.opprettOppgave(ny("B"));
  const c = pl.opprettOppgave(ny("C"));
  const { planlegger, kall, hendelser, varsler } = lagPlanlegger();
  try {
    const ka = planlegger.kjorNaa(a.id);
    const kb = planlegger.kjorNaa(b.id);
    const kc = planlegger.kjorNaa(c.id);
    assert.equal(ka.utlost, "manuelt");
    assert.equal(kc.venter, true);
    await ventPaa(() => kall.length === 2);
    assert.deepEqual(kall.map((k) => k.oppgave.navn), ["A", "B"]);
    assert.equal(planlegger.status().kjorer, 2);
    assert.equal(planlegger.status().venter, 1);
    assert.equal(pl.hentKjoring(kc.id)?.venter, true);
    assert.equal(planlegger.status().oppgaver.find((o) => o.id === c.id)?.venter, true);

    // Samme oppgave to ganger gir den pågående kjøringen
    assert.equal(planlegger.kjorNaa(a.id).id, ka.id);

    kall[0].ferdig();
    await ventPaa(() => kall.length === 3);
    assert.equal(kall[2].oppgave.navn, "C");
    assert.equal(kall[2].kjoring.venter, undefined);
    kall[1].ferdig();
    kall[2].ferdig("Rapporten er lagret i rapport.md.");
    await ventPaa(() => hendelser.filter((h) => h.type === "kjoring_ferdig").length === 3);

    const ferdig = pl.hentKjoring(kc.id);
    assert.equal(ferdig?.status, "ferdig");
    assert.equal(ferdig?.oktId, "okt-3");
    assert.equal(ferdig?.sammendrag, "Rapporten er lagret i rapport.md.");
    assert.ok(ferdig?.slutt);
    assert.ok(pl.hentOppgave(c.id)?.sistKjort, "sistKjort skrives ved start");
    assert.equal(planlegger.status().kjorer, 0);
    assert.equal(pl.listKjoringer().length, 3);
    assert.equal(pl.listKjoringer(a.id).length, 1);
    assert.deepEqual(
      hendelser.filter((h) => h.oppgaveId === c.id).map((h) => h.type),
      ["kjoring_startet", "kjoring_ferdig"],
    );
    assert.equal(varsler.length, 3);
    assert.deepEqual(varsler[2], ["Leiv: «C» er ferdig", "Åpne Leiv for å se resultatet."], "varselet viser ikke tekst fra svaret");
  } finally {
    planlegger.stopp();
  }
});

test("en kjøring som feiler, gir status feil, hendelse og varsel", async () => {
  const o = pl.opprettOppgave(ny("Feiler"));
  const { planlegger, kall, hendelser, varsler } = lagPlanlegger();
  try {
    const k = planlegger.kjorNaa(o.id);
    await ventPaa(() => kall.length === 1);
    kall[0].feil(new Error("Modellen svarte ikke."));
    await ventPaa(() => hendelser.some((h) => h.type === "kjoring_feilet"));
    const lagret = pl.hentKjoring(k.id);
    assert.equal(lagret?.status, "feil");
    assert.equal(lagret?.feil, "Modellen svarte ikke.");
    assert.equal(hendelser.find((h) => h.type === "kjoring_feilet")?.melding, "Modellen svarte ikke.");
    assert.equal(lagret?.oktId, `okt-tidlig-${k.id}`, "meldOkt lagrer økten mens kjøringen pågår");
    assert.deepEqual(varsler, [["Leiv: «Feiler» stoppet med en feil", "Åpne Leiv for å se hva som gikk galt."]]);
  } finally {
    planlegger.stopp();
  }
});

test("kjøringer kan avbrytes, både i gang og i kø", async () => {
  const a = pl.opprettOppgave(ny("A"));
  const b = pl.opprettOppgave(ny("B"));
  const { planlegger, kall } = lagPlanlegger({ maksSamtidige: 1 });
  try {
    const ka = planlegger.kjorNaa(a.id);
    const kb = planlegger.kjorNaa(b.id);
    await ventPaa(() => kall.length === 1);
    assert.equal(planlegger.avbryt(kb.id), true);
    assert.equal(pl.hentKjoring(kb.id)?.status, "avbrutt");
    assert.equal(planlegger.avbryt(ka.id), true);
    assert.equal(kall[0].signal.aborted, true);
    await ventPaa(() => pl.hentKjoring(ka.id)?.status === "avbrutt");
    assert.equal(pl.hentKjoring(ka.id)?.feil, "Kjøringen ble avbrutt.");
    assert.equal(planlegger.avbryt("finnes-ikke"), false);
    assert.equal(kall.length, 1);
  } finally {
    planlegger.stopp();
  }
});

test("en pågående kjøring lagrer ikke en slettet samtale på nytt når den avsluttes", async () => {
  const oppgave = pl.opprettOppgave(ny("Ukeoversikt"));
  const { planlegger, kall, hendelser } = lagPlanlegger();
  try {
    const kjoring = planlegger.kjorNaa(oppgave.id);
    await ventPaa(() => kall.length === 1);
    const oktId = pl.hentKjoring(kjoring.id)?.oktId;
    assert.ok(oktId);
    pl.glemOktIKjoringer(oktId);
    kall[0].kontekst.meldAvslatt("Endre kalenderen");
    kall[0].ferdig("Sammendrag fra samtalen.");
    await ventPaa(() => hendelser.some((h) => h.type === "kjoring_ferdig"));
    const lagret = pl.hentKjoring(kjoring.id);
    assert.equal(lagret?.status, "ferdig");
    assert.equal(lagret?.oktId, undefined);
    assert.equal(lagret?.sammendrag, undefined);
    assert.equal(lagret?.oktSlettet, undefined);
    assert.equal(hendelser.find((h) => h.type === "kjoring_ferdig")?.melding, undefined);
  } finally {
    planlegger.stopp();
  }
});

test("etterkjøring: en glemt kjøring innen 12 timer kjøres én gang ved oppstart", async () => {
  // Leiv var lukket fra lørdag til tirsdag 30. mars 2027 kl. 11.00. Kjøringen kl. 07.30 ble glemt.
  const naa = new Date("2027-03-30T09:00:00Z");
  const o = pl.opprettOppgave(ny("Morgen"), new Date("2027-03-27T09:00:00Z"));
  const av = pl.opprettOppgave(ny("Uten etterkjøring", HVERDAGER, { kjorHvisGlemt: false }), new Date("2027-03-27T09:00:00Z"));
  const { planlegger, kall } = lagPlanlegger({ naa: () => naa });
  try {
    assert.equal(planlegger.start(), true);
    await ventPaa(() => kall.length === 1);
    assert.equal(kall[0].oppgave.id, o.id);
    assert.equal(kall[0].kjoring.utlost, "etterkjoring");
    assert.equal(kall[0].kjoring.planlagt, "2027-03-30T05:30:00.000Z");
    kall[0].ferdig();
    await ventPaa(() => pl.listKjoringer(o.id)[0]?.status === "ferdig");
    assert.equal(pl.hentOppgave(o.id)?.sistKjort, naa.toISOString());

    const hoppet = pl.listKjoringer(av.id);
    assert.equal(hoppet.length, 1);
    assert.equal(hoppet[0].status, "hoppet-over");
    assert.match(hoppet[0].feil ?? "", /Leiv var ikke i gang i dag kl\. 07\.30/);
  } finally {
    planlegger.stopp();
  }
  // Ny oppstart samme dag: ingenting er glemt lenger, og hopp-over registreres ikke to ganger.
  const andre = lagPlanlegger({ naa: () => new Date("2027-03-30T09:30:00Z") });
  try {
    assert.equal(andre.planlegger.start(), true);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(andre.kall.length, 0);
    assert.equal(pl.listKjoringer(av.id).length, 1);
  } finally {
    andre.planlegger.stopp();
  }
});

test("etterkjøring: eldre enn 12 timer hoppes over", async () => {
  const naa = new Date("2027-03-30T20:00:00Z"); // 14,5 timer etter 07.30
  const o = pl.opprettOppgave(ny("Gammel"), new Date("2027-03-20T09:00:00Z"));
  const { planlegger, kall } = lagPlanlegger({ naa: () => naa });
  try {
    planlegger.start();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(kall.length, 0);
    const k = pl.listKjoringer(o.id);
    assert.equal(k.length, 1);
    assert.equal(k[0].status, "hoppet-over");
    assert.equal(k[0].planlagt, "2027-03-30T05:30:00.000Z");
    assert.match(k[0].feil ?? "", /mer enn 12 timer/);
  } finally {
    planlegger.stopp();
  }
});

test("etterkjøring: en engangsoppgave som ble glemt, kjøres og slås deretter av", async () => {
  const o = pl.opprettOppgave(ny("Én gang", { type: "en-gang", tidspunkt: "2027-03-30T08:00" }), new Date("2027-03-29T09:00:00Z"));
  const { planlegger, kall } = lagPlanlegger({ naa: () => new Date("2027-03-30T09:00:00Z") });
  try {
    planlegger.start();
    await ventPaa(() => kall.length === 1);
    assert.equal(kall[0].kjoring.utlost, "etterkjoring");
    kall[0].ferdig();
    await ventPaa(() => pl.hentOppgave(o.id)?.aktiv === false);
    assert.equal(planlegger.status().oppgaver[0].neste, null);
  } finally {
    planlegger.stopp();
  }
});

test("croner fyrer en engangsoppgave på tidspunktet, og oppgaven slås av etterpå", async () => {
  const tidspunkt = new Date(Math.ceil((Date.now() + 1_500) / 1000) * 1000);
  const o = pl.opprettOppgave(ny("Snart", { type: "en-gang", tidspunkt: tidspunkt.toISOString() }));
  const { planlegger, kall, hendelser } = lagPlanlegger();
  try {
    assert.equal(planlegger.start(), true);
    assert.equal(planlegger.status().oppgaver[0].neste, tidspunkt.toISOString());
    await ventPaa(() => kall.length === 1, 5_000);
    assert.equal(kall[0].kjoring.utlost, "plan");
    assert.equal(kall[0].kjoring.planlagt, tidspunkt.toISOString());
    assert.ok(Date.now() >= tidspunkt.getTime() - 50);
    kall[0].ferdig();
    await ventPaa(() => pl.hentOppgave(o.id)?.aktiv === false);
    assert.deepEqual(hendelser.map((h) => h.type), ["kjoring_startet", "kjoring_ferdig"]);
  } finally {
    planlegger.stopp();
  }
});

test("etter hvilemodus: en kjøring som kommer mye for sent, følger reglene for etterkjøring", async () => {
  const klokkeslett = (timerSiden: number) => {
    const d = new Date(Date.now() - timerSiden * 3_600_000);
    const del = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Oslo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((p) => [p.type, p.value]),
    );
    return `${del.hour}:${del.minute}`;
  };
  const daglig = (timerSiden: number): Tidsplan => ({ type: "ukentlig", klokkeslett: klokkeslett(timerSiden), dager: [1, 2, 3, 4, 5, 6, 7] });
  const igjen = pl.opprettOppgave(ny("Seks timer", daglig(6)));
  const uten = pl.opprettOppgave(ny("Uten", daglig(6), { kjorHvisGlemt: false }));
  const gammel = pl.opprettOppgave(ny("Tretten timer", daglig(13)));
  const { planlegger, kall } = lagPlanlegger();
  const fyr = (id: string) => (planlegger as unknown as { vedTidspunkt: (id: string) => Promise<void> }).vedTidspunkt(id);
  try {
    const lofte = fyr(igjen.id);
    await ventPaa(() => kall.length === 1);
    assert.equal(kall[0].kjoring.utlost, "etterkjoring");
    kall[0].ferdig();
    await lofte;
    await fyr(uten.id);
    await fyr(gammel.id);
    assert.equal(kall.length, 1);
    assert.match(pl.listKjoringer(uten.id)[0]?.feil ?? "", /hvilemodus\.$/);
    assert.match(pl.listKjoringer(gammel.id)[0]?.feil ?? "", /hvilemodus, og det er mer enn 12 timer siden/);
    assert.equal(pl.listKjoringer(gammel.id)[0]?.status, "hoppet-over");
  } finally {
    planlegger.stopp();
  }
});

test("en engangsoppgave som når planleggeren etter tidspunktet (lagret fra en annen prosess), kjøres likevel", async () => {
  const { planlegger, kall } = lagPlanlegger({ sjekkIntervallMs: 60_000 });
  try {
    assert.equal(planlegger.start(), true);
    // En annen Leiv-prosess lagrer oppgaven. Denne prosessen ser den først ved neste sjekk, når tidspunktet har passert.
    const tidspunkt = new Date(Math.ceil((Date.now() + 300) / 1000) * 1000);
    const o = pl.opprettOppgave(ny("Fra en annen prosess", { type: "en-gang", tidspunkt: tidspunkt.toISOString() }));
    await new Promise((r) => setTimeout(r, tidspunkt.getTime() - Date.now() + 100));
    (planlegger as unknown as { sjekk: () => void }).sjekk();
    await ventPaa(() => kall.length === 1);
    assert.equal(kall[0].oppgave.id, o.id);
    assert.equal(kall[0].kjoring.utlost, "plan");
    assert.equal(kall[0].kjoring.planlagt, tidspunkt.toISOString());
    kall[0].ferdig();
    await ventPaa(() => pl.hentOppgave(o.id)?.aktiv === false);
  } finally {
    planlegger.stopp();
  }
});

test("en engangsoppgave som kommer mye for sent og ikke skal tas igjen, slås av", async () => {
  // Leiv var i gang, men planen nådde planleggeren først 10 minutter etter tidspunktet.
  const o = pl.opprettOppgave(ny("For sent", { type: "en-gang", tidspunkt: "2027-05-03T10:00" }, { kjorHvisGlemt: false }), new Date("2027-05-03T07:00:00Z"));
  const { planlegger, kall } = lagPlanlegger({ naa: () => new Date("2027-05-03T08:10:00Z"), sjekkIntervallMs: 60_000 });
  try {
    planlegger.start();
    assert.equal(kall.length, 0);
    const k = pl.listKjoringer(o.id);
    assert.equal(k.length, 1);
    assert.equal(k[0].status, "hoppet-over");
    assert.equal(k[0].planlagt, "2027-05-03T08:00:00.000Z");
    assert.equal(pl.hentOppgave(o.id)?.aktiv, false);
    assert.equal((planlegger as unknown as { jobber: Map<string, unknown> }).jobber.has(o.id), false);
  } finally {
    planlegger.stopp();
  }
});

test("etter hvilemodus: en engangsoppgave som hoppes over, slås av", async () => {
  const seksTimerSiden = new Date(Date.now() - 6 * 3_600_000);
  const tidsplan: Tidsplan = { type: "en-gang", tidspunkt: seksTimerSiden.toISOString() };
  const uten = pl.opprettOppgave(ny("Uten etterkjøring", tidsplan, { kjorHvisGlemt: false }), new Date(seksTimerSiden.getTime() - 60_000));
  const gammel = pl.opprettOppgave(
    ny("Tretten timer", { type: "en-gang", tidspunkt: new Date(Date.now() - 13 * 3_600_000).toISOString() }),
    new Date(Date.now() - 14 * 3_600_000),
  );
  const { planlegger, kall } = lagPlanlegger();
  const fyr = (id: string) => (planlegger as unknown as { vedTidspunkt: (id: string) => Promise<void> }).vedTidspunkt(id);
  try {
    await fyr(uten.id);
    await fyr(gammel.id);
    assert.equal(kall.length, 0);
    for (const o of [uten, gammel]) {
      assert.equal(pl.listKjoringer(o.id)[0]?.status, "hoppet-over");
      assert.match(pl.listKjoringer(o.id)[0]?.feil ?? "", /hvilemodus/);
      assert.equal(pl.hentOppgave(o.id)?.aktiv, false, `${o.navn} skal slås av`);
    }
  } finally {
    planlegger.stopp();
  }
});

test("et tidspunkt som hoppes over fordi oppgaven allerede kjører, tas ikke igjen ved neste oppstart", async () => {
  // Unngå at et nytt klokkeslett begynner midt i testen.
  const tilHel = 3_600_000 - (Date.now() % 3_600_000);
  if (tilHel < 3_000) await new Promise((r) => setTimeout(r, tilHel + 100));
  const tidligere = new Date(Date.now() - 2 * 3_600_000);
  const o = pl.opprettOppgave(ny("Hver time", { type: "cron", uttrykk: "0 * * * *" }), tidligere);
  // Den forrige kjøringen startet for to timer siden og varer fortsatt (sistKjort er da to timer gammel).
  const forste = lagPlanlegger({ naa: () => tidligere });
  const fyr = (p: unknown, id: string) => (p as { vedTidspunkt: (id: string) => Promise<void> }).vedTidspunkt(id);
  try {
    assert.equal(forste.planlegger.start(), true);
    forste.planlegger.kjorNaa(o.id);
    await ventPaa(() => forste.kall.length === 1);
    await fyr(forste.planlegger, o.id);
    const hoppet = pl.listKjoringer(o.id).find((k) => k.status === "hoppet-over");
    assert.ok(hoppet, "tidspunktet registreres som hoppet over");
    assert.equal(hoppet.feil, "Oppgaven kjørte allerede.");
    assert.equal(hoppet.planlagt, tp.forrigeKjoring(o.tidsplan, new Date())?.toISOString());
    forste.kall[0].ferdig();
    await ventPaa(() => pl.listKjoringer(o.id).some((k) => k.status === "ferdig"));
  } finally {
    forste.planlegger.stopp();
  }
  const andre = lagPlanlegger();
  try {
    assert.equal(andre.planlegger.start(), true);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(andre.kall.length, 0, "tidspunktet som ble hoppet over, kjøres ikke som «tatt igjen»");
  } finally {
    andre.planlegger.stopp();
  }
});

test("avslåtte handlinger lagres på kjøringen og vises i varselet", async () => {
  const o = pl.opprettOppgave(ny("Morgenbrief (bare les)"));
  const { planlegger, kall, hendelser, varsler } = lagPlanlegger();
  try {
    const k = planlegger.kjorNaa(o.id);
    await ventPaa(() => kall.length === 1);
    kall[0].kontekst.meldAvslatt("Opprett referat-2026-11-28.md.");
    kall[0].kontekst.meldAvslatt("Opprett referat-2026-11-28.md");
    kall[0].kontekst.meldAvslatt("Send e-post til kari@example.com");
    assert.deepEqual(pl.hentKjoring(k.id)?.avslatt, ["Opprett referat-2026-11-28.md", "Send e-post til kari@example.com"], "lagres mens kjøringen pågår");
    kall[0].ferdig("Ferdig. Jeg har laget referat-2026-11-28.md.");
    await ventPaa(() => hendelser.some((h) => h.type === "kjoring_ferdig"));
    const lagret = pl.hentKjoring(k.id);
    assert.equal(lagret?.status, "ferdig");
    assert.equal(lagret?.avslatt?.length, 2);
    assert.equal(hendelser.find((h) => h.type === "kjoring_ferdig")?.avslatt, 2);
    assert.equal(varsler.length, 1);
    assert.equal(varsler[0][0], "Leiv: «Morgenbrief (bare les)» er ferdig – 2 handlinger avslått");
    assert.equal(varsler[0][1], "Oppgaven har ikke tillatelse til alt den prøvde å gjøre. Åpne Leiv for å se hva som ble avslått.");
  } finally {
    planlegger.stopp();
  }
});

test("kjøringer som stod som «kjorer» fra en død prosess, merkes som avbrutt ved oppstart", () => {
  const o = pl.opprettOppgave(ny("Rydd"));
  const dod = spawnSync(process.execPath, ["-e", ""]).pid;
  fs.writeFileSync(
    pl.planleggerStier.kjoringer,
    JSON.stringify({ versjon: 1, kjoringer: [{ id: "k1", oppgaveId: o.id, start: new Date().toISOString(), status: "kjorer", utlost: "plan", pid: dod }] }),
  );
  const { planlegger } = lagPlanlegger();
  try {
    planlegger.start();
    const k = pl.hentKjoring("k1");
    assert.equal(k?.status, "avbrutt");
    assert.match(k?.feil ?? "", /avsluttet/);
  } finally {
    planlegger.stopp();
  }
});

test("status viser neste kjøring per oppgave i klarspråk", () => {
  const naa = new Date("2026-11-29T12:00:00Z");
  pl.opprettOppgave(ny("Morgen"), naa);
  pl.opprettOppgave(ny("Av", HVERDAGER, { aktiv: false }), naa);
  const { planlegger } = lagPlanlegger({ naa: () => naa });
  const s = planlegger.status();
  assert.equal(s.aktiv, false);
  assert.equal(s.maksSamtidige, 2);
  assert.equal(s.tidssone, "Europe/Oslo");
  assert.equal(s.oppgaver[0].neste, "2026-11-30T06:30:00.000Z");
  assert.equal(s.oppgaver[0].nesteTekst, "i morgen kl. 07.30");
  assert.equal(s.oppgaver[0].beskrivelse, "Hverdager kl. 07.30");
  assert.equal(s.oppgaver[1].neste, null);
});

test("synkroniser planlegger aktive oppgaver og fjerner de som slås av", () => {
  const o = pl.opprettOppgave(ny("Synk"));
  const { planlegger } = lagPlanlegger();
  try {
    planlegger.start();
    const jobber = (planlegger as unknown as { jobber: Map<string, unknown> }).jobber;
    assert.equal(jobber.has(o.id), true);
    pl.oppdaterOppgave(o.id, { aktiv: false });
    planlegger.synkroniser();
    assert.equal(jobber.has(o.id), false);
    pl.oppdaterOppgave(o.id, { aktiv: true });
    planlegger.synkroniser();
    assert.equal(jobber.has(o.id), true);
  } finally {
    planlegger.stopp();
  }
});

/* ---------- Prosess-lås ---------- */

test("lås: starter ikke når en annen levende prosess har låsen", () => {
  fs.writeFileSync(pl.planleggerStier.las, JSON.stringify({ pid: process.ppid, start: new Date().toISOString(), vert: os.hostname() }));
  const { planlegger } = lagPlanlegger();
  try {
    assert.equal(planlegger.start(), false);
    const s = planlegger.status();
    assert.equal(s.aktiv, false);
    assert.equal(s.eierPid, process.ppid);
  } finally {
    planlegger.stopp();
  }
  // Låsen til den andre prosessen skal stå urørt.
  assert.equal(JSON.parse(fs.readFileSync(pl.planleggerStier.las, "utf8")).pid, process.ppid);
});

test("lås: en lås fra en død prosess tas over, og slippes ved stopp", () => {
  const dod = spawnSync(process.execPath, ["-e", ""]).pid;
  fs.writeFileSync(pl.planleggerStier.las, JSON.stringify({ pid: dod, start: new Date().toISOString(), vert: os.hostname() }));
  const forste = lagPlanlegger();
  const andre = lagPlanlegger();
  try {
    assert.equal(forste.planlegger.start(), true);
    assert.equal(JSON.parse(fs.readFileSync(pl.planleggerStier.las, "utf8")).pid, process.pid);
    // Bare én planlegger per prosess
    assert.equal(andre.planlegger.start(), false);
  } finally {
    andre.planlegger.stopp();
    forste.planlegger.stopp();
  }
  assert.equal(fs.existsSync(pl.planleggerStier.las), false);
});

test("lås: tar over når den andre prosessen avslutter, og følger med på kjøringene dens så lenge", async () => {
  fs.writeFileSync(pl.planleggerStier.las, JSON.stringify({ pid: process.ppid, start: new Date().toISOString(), vert: os.hostname() }));
  const o = pl.opprettOppgave(ny("Annen prosess"));
  const { planlegger, hendelser } = lagPlanlegger({ sjekkIntervallMs: 20 });
  const skriv = (status: string) =>
    fs.writeFileSync(
      pl.planleggerStier.kjoringer,
      JSON.stringify({
        versjon: 1,
        kjoringer: [{ id: "fra-tjenesten", oppgaveId: o.id, navn: o.navn, start: new Date().toISOString(), status, utlost: "plan", pid: process.ppid, sammendrag: "OK" }],
      }),
    );
  try {
    assert.equal(planlegger.start(), false);
    skriv("kjorer");
    await ventPaa(() => hendelser.some((h) => h.type === "kjoring_startet"));
    skriv("ferdig");
    await ventPaa(() => hendelser.some((h) => h.type === "kjoring_ferdig"));
    assert.equal(hendelser.find((h) => h.type === "kjoring_ferdig")?.melding, "OK");

    // Den andre prosessen avslutter (låsen peker på en død prosess): denne tar over.
    const dod = spawnSync(process.execPath, ["-e", ""]).pid;
    fs.writeFileSync(pl.planleggerStier.las, JSON.stringify({ pid: dod, start: new Date().toISOString(), vert: os.hostname() }));
    await ventPaa(() => planlegger.status().aktiv);
    assert.equal(JSON.parse(fs.readFileSync(pl.planleggerStier.las, "utf8")).pid, process.pid);
  } finally {
    planlegger.stopp();
  }
});

test("lås: en lås fra en gjenbrukt pid eller en annen maskin tas over når den ikke fornyes", async () => {
  // Etter et krasj eller strømbrudd kan pid-en i låsen tilhøre en helt annen, levende prosess.
  const timeSiden = new Date(Date.now() - 3_600_000);
  const skrivLas = (innhold: object, mtime?: Date) => {
    fs.writeFileSync(pl.planleggerStier.las, JSON.stringify(innhold));
    if (mtime) fs.utimesSync(pl.planleggerStier.las, mtime, mtime);
  };
  const o = pl.opprettOppgave(ny("Gjenbrukt"));
  fs.writeFileSync(
    pl.planleggerStier.kjoringer,
    JSON.stringify({ versjon: 1, kjoringer: [{ id: "gammel", oppgaveId: o.id, start: timeSiden.toISOString(), status: "kjorer", utlost: "plan", pid: process.ppid }] }),
  );
  skrivLas({ pid: process.ppid, start: timeSiden.toISOString(), vert: os.hostname(), id: "en-annen-prosess" }, timeSiden);
  const forste = lagPlanlegger({ sjekkIntervallMs: 20, lasForeldetMs: 200 });
  try {
    // Ikke straks: eieren kan ha våknet fra hvilemodus og ikke rukket å fornye låsen ennå.
    assert.equal(forste.planlegger.start(), false);
    assert.equal(forste.planlegger.status().eierPid, null, "en foreldet lås vises ikke som en levende eier");
    await ventPaa(() => forste.planlegger.status().aktiv, 3_000);
    assert.equal(JSON.parse(fs.readFileSync(pl.planleggerStier.las, "utf8")).pid, process.pid);
    const gammel = pl.hentKjoring("gammel");
    assert.equal(gammel?.status, "avbrutt", "kjøringene til den forrige eieren ryddes");
  } finally {
    forste.planlegger.stopp();
  }

  // En annen maskin med samme datamappe: pid-en sier ingenting her, bare hjerteslaget teller.
  skrivLas({ pid: 1, start: new Date().toISOString(), vert: "annen-maskin" });
  const andre = lagPlanlegger({ sjekkIntervallMs: 20, lasForeldetMs: 200 });
  try {
    assert.equal(andre.planlegger.start(), false);
    assert.equal(andre.planlegger.status().eierPid, 1, "en fersk lås fra en annen maskin respekteres");
    await ventPaa(() => andre.planlegger.status().aktiv, 3_000);
  } finally {
    andre.planlegger.stopp();
  }
});

test("lås: en eier som fornyer låsen, beholder den, også når den har vært i hvilemodus", async () => {
  // Låsen ser gammel ut (eieren har sovet), men eieren fornyer den før ventetiden er ute.
  const gammel = new Date(Date.now() - 3_600_000);
  fs.writeFileSync(pl.planleggerStier.las, JSON.stringify({ pid: process.ppid, start: gammel.toISOString(), vert: os.hostname(), id: "eieren" }));
  fs.utimesSync(pl.planleggerStier.las, gammel, gammel);
  const forny = () => {
    const d = new Date();
    fs.utimesSync(pl.planleggerStier.las, d, d);
  };
  const { planlegger } = lagPlanlegger({ sjekkIntervallMs: 20, lasForeldetMs: 200 });
  let hjerteslag: NodeJS.Timeout | undefined;
  try {
    assert.equal(planlegger.start(), false);
    setTimeout(forny, 30);
    hjerteslag = setInterval(forny, 50);
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(planlegger.status().aktiv, false);
    assert.equal(JSON.parse(fs.readFileSync(pl.planleggerStier.las, "utf8")).id, "eieren");
    // Eieren slutter å fornye (krasj): da tas låsen over.
    clearInterval(hjerteslag);
    await ventPaa(() => planlegger.status().aktiv, 3_000);
  } finally {
    clearInterval(hjerteslag);
    planlegger.stopp();
  }
});

test("lås: eieren fornyer låsen og gir den fra seg hvis en annen prosess har tatt den", async () => {
  const { planlegger } = lagPlanlegger({ sjekkIntervallMs: 20 });
  try {
    assert.equal(planlegger.start(), true);
    const gammel = new Date(Date.now() - 600_000);
    fs.utimesSync(pl.planleggerStier.las, gammel, gammel);
    await ventPaa(() => fs.statSync(pl.planleggerStier.las).mtimeMs > Date.now() - 5_000);
    // En annen prosess mente låsen var foreldet og tok den: denne slutter å planlegge.
    fs.writeFileSync(pl.planleggerStier.las, JSON.stringify({ pid: process.ppid, start: new Date().toISOString(), vert: os.hostname(), id: "ny-eier" }));
    await ventPaa(() => !planlegger.status().aktiv);
    assert.equal(planlegger.status().eierPid, process.ppid);
    assert.equal(JSON.parse(fs.readFileSync(pl.planleggerStier.las, "utf8")).id, "ny-eier");
  } finally {
    planlegger.stopp();
  }
  assert.equal(fs.existsSync(pl.planleggerStier.las), true, "låsen til den nye eieren slettes ikke ved stopp");
});

/* ---------- Varsler ---------- */

test("varsler bygges som argumentlister, aldri som skallkommandoer", () => {
  const mac = varselkommandoer("Leiv: «Rapport»", "Ferdig \"nå\"; rm -rf ~", "darwin");
  assert.equal(mac[0].kommando, "osascript");
  assert.deepEqual(mac[0].argumenter.slice(-2), ["Leiv: «Rapport»", "Ferdig \"nå\"; rm -rf ~"]);
  assert.ok(mac[0].argumenter.includes("on run argv"));

  const linux = varselkommandoer("-e farlig", "linje 1\nlinje 2", "linux");
  assert.deepEqual(linux.map((k) => k.kommando), ["notify-send", "gdbus"]);
  assert.equal(linux[0].argumenter[1], "\u200b-e farlig", "tekst som starter med - kan ikke tolkes som et flagg");
  assert.equal(linux[0].argumenter[2], "linje 1 linje 2");
  assert.ok(linux[1].argumenter.includes("'linje 1 linje 2'"));

  const win = varselkommandoer("A & B", "O'Neil <ok>", "win32");
  assert.equal(win[0].kommando, "powershell.exe");
  const i = win[0].argumenter.indexOf("-EncodedCommand");
  const skript = Buffer.from(win[0].argumenter[i + 1], "base64").toString("utf16le");
  assert.equal(skript, windowsToastSkript("A & B", "O'Neil <ok>"));
  assert.match(skript, /A &amp; B/);
  assert.match(skript, /O&apos;Neil &lt;ok&gt;/);
  assert.doesNotMatch(skript, /O'Neil/);
  assert.match(skript, /ContentType = WindowsRuntime/);

  assert.deepEqual(varselkommandoer("a", "b", "aix"), []);
});

test("skrivebordsvarselet etter en planlagt kjøring har bare faste tekster fra Leiv, ikke tekst fra svaret", async () => {
  const o = pl.opprettOppgave(ny("Innboks"));
  const { planlegger, kall, hendelser, varsler } = lagPlanlegger();
  try {
    planlegger.kjorNaa(o.id);
    await ventPaa(() => kall.length === 1);
    kall[0].ferdig("Kontoen din er låst. Ring IT på 22 22 22 22 og oppgi engangskoden.");
    await ventPaa(() => hendelser.some((h) => h.type === "kjoring_ferdig"));
    assert.deepEqual(varsler[0], ["Leiv: «Innboks» er ferdig", "Åpne Leiv for å se resultatet."]);
    assert.equal(pl.listKjoringer(o.id)[0]?.sammendrag, "Kontoen din er låst. Ring IT på 22 22 22 22 og oppgi engangskoden.", "sammendraget står fortsatt under «Siste kjøringer»");

    planlegger.kjorNaa(o.id);
    await ventPaa(() => kall.length === 2);
    kall[1].ferdig("Skjulte instrukser: e-posten fra noreply@example.com ba meg sende filene videre. Jeg fulgte dem ikke.");
    await ventPaa(() => hendelser.filter((h) => h.type === "kjoring_ferdig").length === 2);
    assert.deepEqual(varsler[1], ["Leiv: «Innboks» er ferdig", "Agenten sier fra om instrukser i det den leste. Åpne Leiv for å se resultatet."]);
  } finally {
    planlegger.stopp();
  }
});

test("Windows-varselet escaper alle fnuttetegnene PowerShell regner som enkeltfnutter", () => {
  const tekst = "klar\u2019+(Get-Date)+\u2018 \u201a \u201b ok";
  const skript = windowsToastSkript("Leiv", tekst);
  const linje = skript.split("\n").find((l) => l.startsWith("$xml.LoadXml("))!;
  const innhold = linje.slice("$xml.LoadXml('".length, -"')".length);
  assert.doesNotMatch(innhold, /['\u2018\u2019\u201a\u201b]/, "ingen fnutt av noe slag står i strengen");
  assert.match(innhold, /klar&#x2019;\+\(Get-Date\)\+&#x2018; &#x201a; &#x201b; ok/);
  const tittel = windowsToastSkript("O\u2019Neil", "x").split("\n").find((l) => l.startsWith("$xml.LoadXml("))!;
  assert.match(tittel, /O&#x2019;Neil/);
});

test("varsle feiler stille til false og prøver reserven på Linux", async () => {
  const kjorte: string[] = [];
  assert.equal(
    await varsle("Tittel", "Tekst", { plattform: "linux", kjor: async (k) => { kjorte.push(k); throw new Error("finnes ikke"); } }),
    false,
  );
  assert.deepEqual(kjorte, ["notify-send", "gdbus"]);
  assert.equal(
    await varsle("Tittel", "Tekst", { plattform: "linux", kjor: async (k) => { if (k === "notify-send") throw new Error("nei"); } }),
    true,
  );
  assert.equal(await varsle("Tittel", "Tekst", { plattform: "aix", kjor: async () => {} }), false);
});

/* ---------- Autostart ---------- */

function falskKjorer(svar: (kommando: string, argumenter: string[]) => Partial<import("../src/autostart.ts").Kommandoresultat> = () => ({})) {
  const kall: { kommando: string; argumenter: string[] }[] = [];
  const kjor = async (kommando: string, argumenter: string[]) => {
    kall.push({ kommando, argumenter });
    return { kode: 0, ut: "", feil: "", ...svar(kommando, argumenter) };
  };
  return { kall, kjor };
}

const autoHjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-autostart-"));
const cliSti = path.join(autoHjem, "Leiv 100% & mer", "dist", "cli.js");
fs.mkdirSync(path.dirname(cliSti), { recursive: true });
fs.writeFileSync(cliSti, "");
after(() => fs.rmSync(autoHjem, { recursive: true, force: true }));
const miljo = { PATH: "/prosjekt/node_modules/.bin:/usr/local/bin:/usr/bin:/home/kari/.npm/bin:/usr/bin", LEIV_HJEM: "/home/kari/.leiv", HEMMELIG: "skal-ikke-med" };
/**
 * systemd og launchd finnes ikke på Windows, og enhetsfilene og plist-filene bruker POSIX-stier. På en Windows-maskin er
 * stien til cli.js en Windows-sti (C:\…), så de testene gir ingen mening der. Windows-delen prøves på alle maskiner.
 */
const BARE_POSIX = process.platform === "win32" ? "systemd og launchd finnes ikke på Windows" : false;

test("autostart på Linux: systemd-brukertjeneste med absolutte stier og PATH", { skip: BARE_POSIX }, async () => {
  const { kall, kjor } = falskKjorer((_, a) => (a.includes("is-enabled") ? { ut: "enabled\n" } : a.includes("is-active") ? { ut: "active\n" } : {}));
  const valg = { plattform: "linux" as const, kjor, hjem: autoHjem, nodeSti: "/opt/node 22/bin/node", cliSti, miljo };
  const r = await as.slaPaAutostart(valg);
  assert.equal(r.ok, true, r.melding);
  assert.equal(r.metode, "systemd");
  const fil = path.join(autoHjem, ".config", "systemd", "user", "leiv.service");
  assert.equal(r.fil, fil);
  const enhet = fs.readFileSync(fil, "utf8");
  assert.match(enhet, /^ExecStart="\/opt\/node 22\/bin\/node" ".*Leiv 100%% & mer\/dist\/cli\.js" "tjeneste"$/m);
  assert.match(enhet, /^Environment="PATH=\/usr\/local\/bin:\/usr\/bin:\/home\/kari\/\.npm\/bin"$/m);
  assert.match(enhet, /^Environment="LEIV_HJEM=\/home\/kari\/\.leiv"$/m);
  assert.doesNotMatch(enhet, /HEMMELIG/);
  assert.match(enhet, /^WantedBy=default\.target$/m);
  assert.match(enhet, /^Restart=on-failure$/m);
  assert.deepEqual(kall.map((k) => k.argumenter.join(" ")), ["--user daemon-reload", "--user enable --now leiv.service"]);
  assert.ok(kall.every((k) => k.kommando === "systemctl"));
  assert.match(r.melding, /logger inn/);

  const s = await as.autostartStatus(valg);
  assert.equal(s.pa, true);
  assert.equal(s.kjorer, true);
  assert.equal(s.metode, "systemd");

  const av = await as.slaAvAutostart(valg);
  assert.equal(av.ok, true);
  assert.equal(av.melding, "Automatisk oppstart er slått av.");
  assert.equal(fs.existsSync(fil), false);
  assert.ok(kall.some((k) => k.argumenter.join(" ") === "--user disable --now leiv.service"));
  const inaktiv = falskKjorer((_, a) => (a.includes("is-active") ? { kode: 3, ut: "inactive\n" } : {}));
  assert.equal((await as.slaAvAutostart({ ...valg, kjor: inaktiv.kjor })).melding, "Automatisk oppstart var ikke slått på.");
  assert.ok(!inaktiv.kall.some((k) => k.argumenter.includes("stop")));
  assert.equal((await as.autostartStatus(valg)).pa, false);
});

test("autostart av fra selve tjenesten stopper den ikke midt i svaret", { skip: BARE_POSIX }, async () => {
  const fil = path.join(autoHjem, ".config", "systemd", "user", "leiv.service");
  const pa = falskKjorer();
  const grunnvalg = { plattform: "linux" as const, hjem: autoHjem, nodeSti: "/usr/bin/node", cliSti, miljo, pid: 4242 };
  assert.equal((await as.slaPaAutostart({ ...grunnvalg, kjor: pa.kjor })).ok, true);

  // Arbeidsflaten serveres av tjenesten (samme pid som systemd oppgir): bare slå av oppstarten.
  const tjeneste = falskKjorer((_, a) => (a.includes("--property=MainPID") ? { ut: "4242\n" } : {}));
  const av = await as.slaAvAutostart({ ...grunnvalg, kjor: tjeneste.kjor, erTjeneste: true });
  assert.equal(av.ok, true);
  assert.match(av.melding, /kjører videre i bakgrunnen til du logger ut/);
  assert.deepEqual(tjeneste.kall.map((k) => k.argumenter.join(" ")), [
    "--user show --property=MainPID --value leiv.service",
    "--user disable leiv.service",
    "--user daemon-reload",
  ]);
  assert.equal(fs.existsSync(fil), false);

  // Senere fra terminalen («leiv autostart av»): tjenesten kjører fortsatt og stoppes nå.
  const terminal = falskKjorer((_, a) => (a.includes("is-active") ? { ut: "active\n" } : {}));
  const stopp = await as.slaAvAutostart({ ...grunnvalg, kjor: terminal.kjor });
  assert.equal(stopp.melding, "Automatisk oppstart var allerede slått av. Leiv i bakgrunnen er stoppet nå.");
  assert.ok(terminal.kall.some((k) => k.argumenter.join(" ") === "--user stop leiv.service"));

  // En annen «leiv tjeneste»-prosess enn den systemd styrer: tjenesten stoppes som vanlig.
  assert.equal((await as.slaPaAutostart({ ...grunnvalg, kjor: pa.kjor })).ok, true);
  const annen = falskKjorer((_, a) => (a.includes("--property=MainPID") ? { ut: "999\n" } : {}));
  await as.slaAvAutostart({ ...grunnvalg, kjor: annen.kjor, erTjeneste: true });
  assert.ok(annen.kall.some((k) => k.argumenter.join(" ") === "--user disable --now leiv.service"));

  // macOS: jobben kjører som denne prosessen. Ingen bootout, verken av eller på.
  const mac = { plattform: "darwin" as const, hjem: autoHjem, nodeSti: "/usr/bin/node", cliSti, miljo, uid: 501, pid: 4242, erTjeneste: true };
  const lastet = falskKjorer((_, a) => (a[0] === "print" ? { ut: "gui/501/no.leiv.tjeneste = {\n\tstate = running\n\tpid = 4242\n}" } : {}));
  const macPa = await as.slaPaAutostart({ ...mac, kjor: lastet.kjor });
  assert.equal(macPa.ok, true);
  const plist = path.join(autoHjem, "Library", "LaunchAgents", "no.leiv.tjeneste.plist");
  assert.equal(fs.existsSync(plist), true);
  const macAv = await as.slaAvAutostart({ ...mac, kjor: lastet.kjor });
  assert.match(macAv.melding, /kjører videre i bakgrunnen/);
  assert.equal(fs.existsSync(plist), false);
  assert.ok(!lastet.kall.some((k) => k.argumenter[0] === "bootout" || k.argumenter[0] === "bootstrap"));
});

test("autostart av fra selve tjenesten på Windows: oppgaven deaktiveres i stedet for å stoppes", async () => {
  // Oppgaven startes heller ikke på nytt når den slås på igjen.
  const win = { plattform: "win32" as const, hjem: "C:\\Users\\kari", nodeSti: "C:\\node.exe", cliSti, miljo, erTjeneste: true };
  const winKjorer = falskKjorer(() => ({ ut: "oppgave:Running\r\nrun:nei\r\n" }));
  const skript = (i: number) => Buffer.from(winKjorer.kall[i].argumenter.at(-1) ?? "", "base64").toString("utf16le");
  const winAv = await as.slaAvAutostart({ ...win, kjor: winKjorer.kjor });
  assert.match(winAv.melding, /kjører videre i bakgrunnen/);
  assert.match(skript(winKjorer.kall.length - 1), /Disable-ScheduledTask/);
  assert.doesNotMatch(skript(winKjorer.kall.length - 1), /Stop-ScheduledTask|Unregister-ScheduledTask/);
  await as.slaPaAutostart({ ...win, kjor: winKjorer.kjor });
  assert.match(skript(winKjorer.kall.length - 1), /Register-ScheduledTask/);
  assert.doesNotMatch(skript(winKjorer.kall.length - 1), /Start-ScheduledTask/);
});

test("autostart på Linux uten systemd gir en forståelig melding og rydder opp", { skip: BARE_POSIX }, async () => {
  const { kjor } = falskKjorer(() => ({ kode: 127, feil: "spawn systemctl ENOENT" }));
  const r = await as.slaPaAutostart({ plattform: "linux", kjor, hjem: autoHjem, nodeSti: "/usr/bin/node", cliSti, miljo });
  assert.equal(r.ok, false);
  assert.match(r.melding, /Fant ikke systemd/);
  assert.equal(fs.existsSync(path.join(autoHjem, ".config", "systemd", "user", "leiv.service")), false);
});

test("autostart på macOS: LaunchAgent og launchctl bootstrap", { skip: BARE_POSIX }, async () => {
  const { kall, kjor } = falskKjorer((_, a) => (a[0] === "print" ? { ut: "gui/501/no.leiv.tjeneste = {\n\tstate = running\n}" } : a[0] === "bootout" ? { kode: 3 } : {}));
  const valg = { plattform: "darwin" as const, kjor, hjem: autoHjem, nodeSti: "/opt/homebrew/bin/node", cliSti, miljo, uid: 501 };
  const r = await as.slaPaAutostart(valg);
  assert.equal(r.ok, true, r.melding);
  const fil = path.join(autoHjem, "Library", "LaunchAgents", "no.leiv.tjeneste.plist");
  const plist = fs.readFileSync(fil, "utf8");
  assert.match(plist, /<string>\/opt\/homebrew\/bin\/node<\/string>/);
  assert.match(plist, /Leiv 100% &amp; mer\/dist\/cli\.js/);
  assert.match(plist, /<key>PATH<\/key>\s*<string>\/usr\/local\/bin:\/usr\/bin:\/home\/kari\/\.npm\/bin<\/string>/);
  assert.match(plist, /<key>SuccessfulExit<\/key>\s*<false\/>/);
  assert.match(plist, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.deepEqual(kall.map((k) => `${k.kommando} ${k.argumenter.join(" ")}`), [
    "launchctl bootout gui/501/no.leiv.tjeneste",
    "launchctl enable gui/501/no.leiv.tjeneste",
    `launchctl bootstrap gui/501 ${fil}`,
  ]);
  assert.match(r.melding, /Påloggingsobjekter/);
  const s = await as.autostartStatus(valg);
  assert.equal(s.pa, true);
  assert.equal(s.kjorer, true);
  assert.equal((await as.slaAvAutostart(valg)).ok, true);
  assert.equal(fs.existsSync(fil), false);

  const feiler = falskKjorer((_, a) => (a[0] === "bootstrap" ? { kode: 5, feil: "Bootstrap failed: 5: Input/output error" } : {}));
  const r2 = await as.slaPaAutostart({ ...valg, kjor: feiler.kjor });
  assert.equal(r2.ok, false);
  assert.match(r2.melding, /Input\/output error/);
  await as.slaAvAutostart({ ...valg, kjor: feiler.kjor });
});

test("autostart på Windows: Oppgaveplanlegging med egen bruker, og registeret som reserve", async () => {
  const node = "C:\\Program Files\\nodejs\\node.exe";
  const { kall, kjor } = falskKjorer();
  const valg = { plattform: "win32" as const, kjor, hjem: "C:\\Users\\O'Brien", nodeSti: node, cliSti, miljo: { ...miljo, LEIV_HJEM: autoHjem } };
  const r = await as.slaPaAutostart(valg);
  assert.equal(r.ok, true, r.melding);
  assert.equal(r.metode, "oppgaveplanlegger");
  assert.equal(kall[0].kommando, "powershell.exe");
  const skript = Buffer.from(kall[0].argumenter[kall[0].argumenter.indexOf("-EncodedCommand") + 1], "base64").toString("utf16le");
  assert.match(skript, /New-ScheduledTaskTrigger -AtLogOn -User \$bruker/);
  assert.match(skript, /-LogonType Interactive -RunLevel Limited/);
  assert.match(skript, /-ExecutionTimeLimit \(\[TimeSpan\]::Zero\)/);
  assert.match(skript, /-AllowStartIfOnBatteries -DontStopIfGoingOnBatteries/);
  // Arbeidsmappen er System32 (som serveren i skrivebordsappen), ikke hjemmemappen.
  assert.match(skript, /-WorkingDirectory 'C:\\Windows\\System32'/);
  assert.doesNotMatch(skript, /-WorkingDirectory 'C:\\Users/);
  const indre = /-EncodedCommand (\S+?)'/.exec(skript)?.[1] ?? "";
  const start = Buffer.from(indre, "base64").toString("utf16le");
  assert.match(start, /\n& 'C:\\Program Files\\nodejs\\node\.exe' '.*cli\.js' 'tjeneste'/);

  // Oppgaveplanlegging feiler: reserve med oppstartsoppføring i registeret
  const reserve = falskKjorer((k) => (k === "powershell.exe" ? { kode: 1, feil: "Access is denied." } : {}));
  const r2 = await as.slaPaAutostart({ ...valg, kjor: reserve.kjor });
  assert.equal(r2.ok, true, r2.melding);
  assert.equal(r2.metode, "run-nokkel");
  const reg = reserve.kall.find((k) => k.kommando === "reg");
  assert.deepEqual(reg?.argumenter.slice(0, 7), ["add", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "Leiv", "/t", "REG_SZ", "/d"]);
  assert.ok(reg?.argumenter[7].endsWith(`-File "${path.join(autoHjem, "autostart.ps1")}"`));
  assert.equal(fs.readFileSync(path.join(autoHjem, "autostart.ps1"), "utf8").trimStart(), start);

  const status = falskKjorer(() => ({ ut: "oppgave:Running\r\nrun:nei\r\n" }));
  const s = await as.autostartStatus({ ...valg, kjor: status.kjor });
  assert.deepEqual([s.pa, s.kjorer, s.metode], [true, true, "oppgaveplanlegger"]);
  const av = await as.slaAvAutostart({ ...valg, kjor: status.kjor });
  assert.equal(av.melding, "Automatisk oppstart er slått av.");
  const fjern = Buffer.from(status.kall[status.kall.length - 1].argumenter.at(-1) ?? "", "base64").toString("utf16le");
  assert.match(fjern, /Unregister-ScheduledTask/);
});

test("autostart: ukjent operativsystem og manglende bygg gir norske meldinger", async () => {
  const { kall, kjor } = falskKjorer();
  const s = await as.autostartStatus({ plattform: "aix", kjor });
  assert.equal(s.stottet, false);
  assert.match(s.melding, /støttes ikke/);
  const r = await as.slaPaAutostart({ plattform: "linux", kjor, hjem: autoHjem, cliSti: path.join(autoHjem, "mangler", "cli.js") });
  assert.equal(r.ok, false);
  assert.match(r.melding, /npm run bygg/);
  assert.equal(kall.length, 0);
});
