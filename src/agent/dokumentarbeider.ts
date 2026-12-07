/**
 * Tråden som leser Office-dokumenter for Leiv (`tolkIEgenTrad` i dokumenter.ts): teksten i docx, pptx og xlsx, og
 * disposisjonen til en pptx. Dokumentene kommer fra andre, så lesingen skjer her og ikke i serverens egen tråd. Leiv
 * stopper tråden når tidsgrensen er nådd. Hver jobb får svaret `{ ok: true, verdi }` eller `{ ok: false, feil }` med en
 * norsk feil. Tråden kan brukes til flere jobber etter hverandre.
 */
import { parentPort } from "node:worker_threads";
import { officetekst, type Officejobb } from "./dokumenter.js";
import { lagDisposisjon } from "../filvisning/disposisjon.js";

parentPort!.on("message", ({ jobb, data }: { jobb: Officejobb; data: Uint8Array }) => {
  try {
    const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const verdi = jobb.type === "disposisjon" ? lagDisposisjon(buf) : officetekst(jobb.ext, buf);
    parentPort!.postMessage({ ok: true, verdi });
  } catch (e) {
    parentPort!.postMessage({ ok: false, feil: e instanceof Error ? e.message : String(e) });
  }
});
