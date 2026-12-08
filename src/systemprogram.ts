/**
 * Windows-programmer Leiv starter selv (taskkill, tar, cmd, reg, rundll32, PowerShell, Utforsker). Node slår opp et navn
 * uten sti i arbeidsmappen til prosessen før PATH, og den er ofte hjemmemappen eller en mappe agenten kan skrive i. Derfor
 * startes de alltid med full sti i Windows-mappen og fra System32 som arbeidsmappe. På andre systemer er ingenting endret.
 */
import fs from "node:fs";
import path from "node:path";

/** Windows-mappen (C:\Windows) fra SystemRoot eller windir, bare når den er en absolutt sti. */
export function systemrot(env: NodeJS.ProcessEnv = process.env): string {
  const rot = [env.SystemRoot, env.SYSTEMROOT, env.windir, env.WINDIR].find((r) => typeof r === "string" && path.win32.isAbsolute(r) && /^[a-zA-Z]:\\/.test(r));
  return rot ?? "C:\\Windows";
}

/** C:\Windows\System32. */
export const system32 = (env: NodeJS.ProcessEnv = process.env): string => path.win32.join(systemrot(env), "System32");

/** Full sti til et program som følger med Windows: «taskkill» → C:\Windows\System32\taskkill.exe. */
export function windowsprogram(navn: string, env: NodeJS.ProcessEnv = process.env): string {
  const fil = /\.(exe|com)$/i.test(navn) ? navn : `${navn}.exe`;
  const lite = fil.toLowerCase();
  if (lite === "powershell.exe") return path.win32.join(system32(env), "WindowsPowerShell", "v1.0", "powershell.exe");
  if (lite === "explorer.exe") return path.win32.join(systemrot(env), "explorer.exe");
  return path.win32.join(system32(env), fil);
}

/**
 * Programmet og arbeidsmappen for execFile/spawn: på Windows full sti og System32 for et navn uten sti, ellers som det er.
 * En sti (med \ eller /) brukes som den er.
 */
export function systemkall(navn: string, plattform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): { fil: string; cwd?: string } {
  return plattform === "win32" && !/[\\/]/.test(navn) ? { fil: windowsprogram(navn, env), cwd: system32(env) } : { fil: navn };
}

/**
 * Full sti til et program i PATH på Windows, uten å se i arbeidsmappen og uten relative mapper i PATH. Windows og
 * cross-spawn (som MCP-SDK-en bruker) ser ellers i arbeidsmappen først. Undefined når programmet ikke finnes i PATH. Et navn
 * med sti, og alle navn på andre systemer, gis tilbake som de er.
 */
export function programIPath(navn: string, env: NodeJS.ProcessEnv = process.env, plattform: NodeJS.Platform = process.platform): string | undefined {
  if (plattform !== "win32" || /[\\/]/.test(navn)) return navn;
  const hent = (n: string) => env[Object.keys(env).find((k) => k.toUpperCase() === n) ?? n];
  const endelser = (hent("PATHEXT") || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean);
  const navnene = [...(path.extname(navn) ? [navn] : []), ...endelser.map((e) => `${navn}${e.toLowerCase()}`)];
  for (const del of (hent("PATH") ?? "").split(";")) {
    const mappe = del.trim().replace(/^"(.*)"$/, "$1");
    if (!mappe || !path.isAbsolute(mappe)) continue;
    for (const n of navnene) {
      const fil = path.join(mappe, n);
      try {
        if (fs.statSync(fil).isFile()) return fil;
      } catch {}
    }
  }
  return undefined;
}
