/**
 * En gjentakelse som i praksis gjentas oftere enn hver time, utvides ikke, også når den ikke bruker FREQ=SECONDLY eller
 * MINUTELY: FREQ=HOURLY eller DAILY med flere verdier i BYMINUTE og BYSECOND gir like mange forekomster. Én slik hendelse
 * fra en abonnert kalender kunne fryse Leiv i sekunder (utvidelsen skjer i Leivs prosess) og bruke mye minne. Vanlige
 * gjentakelser (hver time, daglig to ganger, ukentlig) utvides som før. Mot den ekte modulen. Ingen nettverk.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.OLLAMA_HOST = "127.0.0.1:9";
const { parseKalender, utvidKalender, forekomsterPerDogn } = await import("../src/koblinger/kalender.ts");

const ALLE = Array.from({ length: 60 }, (_, i) => i).join(",");
const TIMER = Array.from({ length: 24 }, (_, i) => i).join(",");

function kalender(regler: string[]): string {
  const hendelser = regler.map(
    (r, i) =>
      `BEGIN:VEVENT\r\nUID:h${i}@test\r\nDTSTAMP:20261201T000000Z\r\nDTSTART:20261201T000000Z\r\nDTEND:20261201T000001Z\r\nRRULE:${r}\r\nSUMMARY:Hendelse ${i}\r\nEND:VEVENT\r\n`,
  );
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//t//t//EN\r\n${hendelser.join("")}END:VCALENDAR\r\n`;
}

const fra = new Date("2026-12-01T00:00:00Z");
const til = (dager: number) => new Date(fra.getTime() + dager * 86_400_000);

test("HOURLY eller DAILY med mange verdier i BYMINUTE og BYSECOND utvides ikke, og utvidelsen går fort", () => {
  for (const regel of [
    `FREQ=HOURLY;BYMINUTE=${ALLE};BYSECOND=${ALLE}`,
    `FREQ=DAILY;BYHOUR=${TIMER};BYMINUTE=${ALLE};BYSECOND=${ALLE}`,
    `FREQ=HOURLY;BYMINUTE=0,30`,
    `FREQ=DAILY;BYMINUTE=${ALLE}`,
    `FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU;BYHOUR=${TIMER};BYMINUTE=0,1`,
  ]) {
    const t0 = Date.now();
    const r = utvidKalender(parseKalender(kalender([regel])), "Abonnert", fra, til(2));
    const ms = Date.now() - t0;
    assert.equal(r.hendelser.length, 0, `${regel.slice(0, 40)}: ${r.hendelser.length} forekomster`);
    assert.equal(r.hoppetOver, 1, regel.slice(0, 40));
    assert.ok(ms < 1_000, `${regel.slice(0, 40)}: utvidelsen tok ${ms} ms`);
  }
});

test("vanlige gjentakelser utvides som før, også hver time", () => {
  const r = utvidKalender(
    parseKalender(
      kalender([
        "FREQ=HOURLY",
        "FREQ=DAILY;BYHOUR=9;BYMINUTE=0,30",
        "FREQ=WEEKLY;BYDAY=MO,WE,FR",
        "FREQ=HOURLY;INTERVAL=2;BYMINUTE=0,30",
        `FREQ=DAILY;BYHOUR=${TIMER}`,
      ]),
    ),
    "Jobb",
    fra,
    til(7),
  );
  assert.equal(r.hoppetOver, 0);
  const per = (tittel: string) => r.hendelser.filter((h) => h.tittel === tittel).length;
  assert.equal(per("Hendelse 0"), 7 * 24, "hver time");
  assert.equal(per("Hendelse 1"), 7 * 2, "daglig kl. 9.00 og 9.30");
  assert.ok(per("Hendelse 2") >= 3, "ukentlig");
  assert.equal(per("Hendelse 3"), 7 * 24, "annenhver time, to ganger");
  assert.equal(per("Hendelse 4"), 7 * 24, "daglig hver time");
});

test("anslaget per døgn følger FREQ, INTERVAL og BY-listene", () => {
  assert.equal(forekomsterPerDogn({ freq: "HOURLY" }), 24);
  assert.equal(forekomsterPerDogn({ freq: "HOURLY", interval: 3 }), 8);
  assert.equal(forekomsterPerDogn({ freq: "HOURLY", byMinute: [0, 30], bySecond: [0, 1] }), 96);
  assert.equal(forekomsterPerDogn({ freq: "DAILY", byHour: [9], byMinute: [0, 30] }), 2);
  assert.equal(forekomsterPerDogn({ freq: "DAILY" }), 1);
  assert.equal(forekomsterPerDogn({ freq: "MINUTELY" }), 24 * 60);
  assert.equal(forekomsterPerDogn({ freq: "SECONDLY" }), 86_400);
});
