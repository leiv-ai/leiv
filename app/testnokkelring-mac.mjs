import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

function erGitHubMac(plattform, env, konto) {
  return plattform === "darwin" && env.GITHUB_ACTIONS === "true" &&
    env.RUNNER_ENVIRONMENT === "github-hosted" && konto.username === "runner";
}

export function hjemForPakketMacprove(env, plattform = process.platform, konto = os.userInfo()) {
  if (plattform !== "darwin") return undefined;
  if (erGitHubMac(plattform, env, konto) || env.LEIV_ROYKTEST_EGEN_KONTO === "1") return konto.homedir;
  return undefined;
}

export function krevTestmaskin() {
  assert(erGitHubMac(process.platform, process.env, os.userInfo()),
    "Nøkkelringprøven krever en egen GitHub-maskin med macOS.");
}

export function sikkerhet(args) {
  // execFileSync kan gjengi testpassordet i feilmeldingen.
  try { execFileSync("/usr/bin/security", args, { stdio: "ignore", timeout: 15_000 }); }
  catch { throw new Error(`Nøkkelringkontrollen ${args[0]} mislyktes.`); }
}

export function nyTestnokkelring() {
  krevTestmaskin();
  const rot = fs.realpathSync(process.env.RUNNER_TEMP);
  const mappe = fs.mkdtempSync(path.join(rot, "leiv-testnokkelring-"));
  const fil = path.join(mappe, "test.keychain-db");
  const passord = randomBytes(24).toString("hex");
  sikkerhet(["create-keychain", "-p", passord, fil]);
  sikkerhet(["set-keychain-settings", "-lut", "1500", fil]);
  sikkerhet(["unlock-keychain", "-p", passord, fil]);
  sikkerhet(["list-keychains", "-d", "user", "-s", fil]);
  sikkerhet(["default-keychain", "-d", "user", "-s", fil]);
  return fil;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) nyTestnokkelring();
