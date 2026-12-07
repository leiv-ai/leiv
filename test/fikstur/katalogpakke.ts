import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const pakkerot = path.resolve(import.meta.dirname, "../../src/koblinger/pakker");

export function installerTestpakke(datamappe: string, navn: string, program: string): string {
  const relativ = path.relative(fs.realpathSync(os.tmpdir()), fs.realpathSync(path.dirname(datamappe)));
  if (!relativ || relativ.startsWith("..") || path.isAbsolute(relativ)) throw new Error("Testpakken krever en egen midlertidig profil.");
  const lasfil = path.join(pakkerot, path.basename(navn), "npm-las.json");
  const innhold = fs.readFileSync(lasfil);
  const sum = createHash("sha256").update(innhold).digest("hex");
  const plattform = [process.platform, process.arch, process.versions.modules].join("-");
  const pakke = JSON.parse(innhold.toString()).packages["node_modules/" + navn];
  const [bin] = Object.values<string>(pakke.bin);
  const fil = path.join(datamappe, "koblingspakker", plattform, sum, "node_modules", navn, bin!);
  fs.mkdirSync(path.dirname(fil), { recursive: true });
  fs.writeFileSync(fil, program);
  return lasfil;
}
