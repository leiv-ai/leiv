import { spawn } from "node:child_process";
import path from "node:path";
import { systemmiljo } from "./node.mjs";

const macApner = [
  'ObjC.import("AppKit")',
  'const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile',
  'const adresse = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding)',
  'if (!$.NSWorkspace.sharedWorkspace.openURL($.NSURL.URLWithString(adresse))) throw Error("Kunne ikke åpne adressen.")',
].join("\n");

/** Adressen er kontrollert av kalleren. På Mac leses den gjennom et privat rør. */
export function apneSystemadresse(adresse) {
  const env = systemmiljo(process.env);
  let program = "xdg-open";
  let argumenter = [adresse];
  let cwd;
  if (process.platform === "darwin") {
    program = "/usr/bin/osascript";
    argumenter = ["-l", "JavaScript", "-e", macApner];
  } else if (process.platform === "win32") {
    const valgt = Object.entries(env).find(([navn]) => navn.toUpperCase() === "SYSTEMROOT")?.[1];
    const rot = /^[a-z]:\\/i.test(valgt ?? "") ? valgt : "C:\\Windows";
    cwd = path.win32.join(rot, "System32");
    program = path.win32.join(cwd, "rundll32.exe");
    argumenter = ["url.dll,FileProtocolHandler", adresse];
  }
  return new Promise((resolve, reject) => {
    const barn = spawn(program, argumenter, { env, cwd, stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
    barn.once("error", reject);
    barn.once("close", kode => kode === 0 ? resolve() : reject(new Error("Kunne ikke åpne adressen.")));
    barn.stdin.on("error", reject);
    barn.stdin.end(process.platform === "darwin" ? adresse : undefined);
  });
}
