// Byggesteget for figurer og visningsrammen. Kjøres sist i «npm run bygg:server»,
// etter tsc, og bruker byggVisning fra dist/visning/bunter.js:
//   - dist/visning/bib/leiv-figur.<hash>.js   Leivs tegner i rammen (nettleser, iife, minifisert)
//   - dist/visning/kjoretid.js                kjøretiden for agentens HTML
//   - dist/figur/figur-barn.js                figurbarnet (Node, @napi-rs/canvas ekstern)
//   - Chart.js, D3 og Inter med hash, manifest.json og pakker.json (pakkene buntene tok med, til lisenslisten)
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(repo);
fs.cpSync("src/koblinger/pakker", "dist/koblinger/pakker", { recursive: true });
const { byggVisning } = await import(pathToFileURL(path.join(repo, "dist", "visning", "bunter.js")).href);
const { pakker } = await byggVisning(repo);
console.log(`Bygget figurer og visningsrammen (${Object.keys(pakker).length} pakker i dist/visning/pakker.json).`);
