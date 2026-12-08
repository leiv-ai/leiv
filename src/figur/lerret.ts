import { createRequire } from "node:module";

type Lerret = typeof import("@napi-rs/canvas");
const krev = createRequire(import.meta.url);

/** Figurbarnet får plattformmodulen før det låser lasteren. */
export function plattformlerret(): Lerret {
  const barn = (globalThis as Record<symbol, Lerret>)[Symbol.for("leiv.figurbarn.lerret")];
  if (barn) return barn;
  const plattform: typeof import("../../kjoretid/plattform.cjs") = krev("../../kjoretid/plattform.cjs");
  return plattform.lastLerret();
}
