import { spawn } from "node:child_process";
import path from "node:path";
import { nodeMiljo } from "../../../kjoretid/node.mjs";

const [cache, sisteDato, ...argumenter] = process.argv.slice(2);
if (!path.isAbsolute(cache) || !sisteDato) throw new Error("Mangler oppsett for koblingen.");
const env = { ...nodeMiljo(process.env), UV_PROJECT_ENVIRONMENT: cache, UV_NO_BUILD: "1", UV_EXCLUDE_NEWER: sisteDato };
const barn = spawn("uv", argumenter, { stdio: "inherit", env, windowsHide: true });
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(signal, () => barn.kill(signal));
barn.on("error", () => { console.error("Kunne ikke starte uv for denne koblingen."); process.exitCode = 1; });
barn.on("close", kode => { process.exitCode = kode ?? 1; });
