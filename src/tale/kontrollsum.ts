import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const feil = "Leiv kunne ikke bekrefte innholdet i talepakken. Installer talepakken på nytt i Innstillinger.";

export async function filsum(fil: string): Promise<string> {
  const fd = await fs.promises.open(fil, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  try {
    if (!(await fd.stat()).isFile()) throw new Error(feil);
    const hash = createHash("sha256");
    for await (const del of fd.createReadStream({ autoClose: false })) hash.update(del);
    return hash.digest("hex");
  } finally { await fd.close(); }
}

/** Inkluder alle filnavn og alt innhold. npm kan legge relative programlenker i .bin. */
export async function pakkesum(rot: string): Promise<string> {
  const hash = createHash("sha256");
  const ekteRot = await fs.promises.realpath(rot);
  if (!(await fs.promises.lstat(rot)).isDirectory()) throw new Error(feil);
  async function les(under: string): Promise<void> {
    const navn = await fs.promises.readdir(path.join(rot, under));
    for (const navnDel of navn.sort()) {
      const rel = path.posix.join(under, navnDel);
      const fil = path.join(rot, rel);
      const info = await fs.promises.lstat(fil);
      if (info.isDirectory()) {
        hash.update(JSON.stringify(["mappe", rel]) + "\n");
        await les(rel);
      } else if (info.isFile()) {
        hash.update(JSON.stringify(["fil", rel, await filsum(fil)]) + "\n");
      } else if (info.isSymbolicLink() && path.basename(path.dirname(fil)) === ".bin") {
        const mal = await fs.promises.readlink(fil);
        const ekte = await fs.promises.realpath(fil);
        if (path.isAbsolute(mal) || !ekte.startsWith(ekteRot + path.sep) || !(await fs.promises.stat(ekte)).isFile()) throw new Error(feil);
        hash.update(JSON.stringify(["lenke", rel, mal]) + "\n");
      } else throw new Error(feil);
    }
  }
  await les("");
  return hash.digest("hex");
}
