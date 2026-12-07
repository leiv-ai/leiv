/**
 * Leser og utvider en kalender i en egen tråd. Bare ferdige hendelser sendes tilbake til serveren.
 */
import { parentPort, workerData } from "node:worker_threads";

const { parseKalender, utvidKalender }: typeof import("./kalender.js") = await import(workerData.modul);
const port = parentPort!;
port.once("message", ({ tekst, navn, fra, til }: { tekst: string; navn: string; fra: Date; til: Date }) => {
  try {
    port.postMessage({ utdrag: utvidKalender(parseKalender(tekst), navn, fra, til) });
  } catch {
    port.postMessage({});
  }
});
port.postMessage("klar");
