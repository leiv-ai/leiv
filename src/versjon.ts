import { readFileSync } from "node:fs";

const pakke = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };

/** Samme versjon i CLI, lokal server og den pakkede skrivebordsappen. */
export const VERSJON = pakke.version;
