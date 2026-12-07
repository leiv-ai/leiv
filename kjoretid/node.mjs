import path from "node:path";

export const uonsketNodeMiljo = /^(?:NODE_|OPENSSL_|SSL_CERT_|DYLD_|LD_|UV_|NAPI_RS_|ELECTRON_RUN_AS_NODE$)/i;

export function nodeArgumenter(argumenter, pakkerot, sti = path) {
  const konfig = pakkerot ? sti.join(pakkerot, "kjoretid", "openssl.cnf") : path.join(import.meta.dirname, "openssl.cnf");
  return ["--no-global-search-paths", "--disable-sigusr1", "--openssl-config=" + konfig, ...argumenter];
}

export function nodeMiljo(miljo) {
  return Object.fromEntries(Object.entries(miljo).filter(([navn]) => !uonsketNodeMiljo.test(navn)));
}

// Disse variablene trengs for å åpne et program i brukerens grafiske økt.
const systemnavn = new Set([
  "PATH", "HOME", "USER", "LOGNAME", "LANG", "TZ", "TMPDIR", "TEMP", "TMP",
  "SYSTEMROOT", "WINDIR", "SYSTEMDRIVE", "USERPROFILE", "APPDATA", "LOCALAPPDATA",
  "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMDATA", "PATHEXT",
  "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS",
  "XDG_RUNTIME_DIR", "XDG_DATA_HOME", "XDG_CONFIG_HOME", "XDG_CURRENT_DESKTOP",
]);

export function systemmiljo(miljo) {
  return Object.fromEntries(Object.entries(miljo).filter(([navn]) => systemnavn.has(navn.toUpperCase()) || /^LC_[A-Z_]+$/i.test(navn)));
}

export function argumenterForProgram(program, argumenter) {
  if (!/^(?:node|nodejs)(?:\.exe)?$/i.test(path.basename(program))) return [...argumenter];
  const felles = nodeArgumenter([]);
  if (felles.every((valg, i) => argumenter[i] === valg)) return [...argumenter];
  return [...felles, ...argumenter];
}
