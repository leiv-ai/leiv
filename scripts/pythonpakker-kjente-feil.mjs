#!/usr/bin/env node
/**
 * Kontrollerer Python-pakkene i låsefilene til katalogkoblingene (`src/koblinger/pakker/<navn>/uv.lock`) mot kjente feil
 * i OSV (osv.dev). Leiv starter disse koblingene med `uv run --frozen`, så brukerne kjører nøyaktig de låste versjonene til
 * låsefilen oppdateres i en ny versjon av Leiv.
 *
 * Skriptet stopper (avslutter med 1) ved kjente feil med høy, kritisk eller ukjent alvorlighet, og når OSV ikke svarer.
 * Feil med middels eller lav alvorlighet gir et varsel. Bare navn og versjon på pakkene fra låsefilene sendes til OSV.
 *
 * Bruk: node scripts/pythonpakker-kjente-feil.mjs [uv.lock …]   (uten filer: alle låsefilene for katalogkoblingene)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OSV = "https://api.osv.dev/v1";
const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PAKKEMAPPE = path.join(ROT, "src", "koblinger", "pakker");

/** Låsefilene for katalogkoblingene som bruker Python. */
export function uvLaser(mappe = PAKKEMAPPE) {
  return fs
    .readdirSync(mappe, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(mappe, e.name, "uv.lock")))
    .map((e) => path.join(mappe, e.name, "uv.lock"))
    .sort();
}

/** Pakkene fra PyPI i en uv.lock, som { navn, versjon }. Prosjektet selv (virtual/editable) er ikke med. */
export function pakkerILas(tekst) {
  const pakker = [];
  for (const blokk of tekst.split(/^\[\[package\]\]$/m).slice(1)) {
    const hode = blokk.split(/^\[/m)[0];
    const navn = /^name = "([^"]+)"$/m.exec(hode)?.[1];
    const versjon = /^version = "([^"]+)"$/m.exec(hode)?.[1];
    const kilde = /^source = \{ registry = "([^"]+)" \}$/m.exec(hode)?.[1];
    if (!navn || !versjon || !kilde) continue;
    if (new URL(kilde).origin !== "https://pypi.org") throw new Error(`${navn} ${versjon} kommer fra ${kilde}, ikke fra PyPI.`);
    pakker.push({ navn, versjon });
  }
  return pakker;
}

const RANG = { lav: 1, middels: 2, hoy: 3, kritisk: 4 };
const FRA_OSV = { LOW: "lav", MODERATE: "middels", MEDIUM: "middels", HIGH: "hoy", CRITICAL: "kritisk" };

/** Alvorligheten OSV oppgir for én feil (fra GitHub-databasen), eller undefined når den ikke står der. */
export function alvorFor(feil) {
  const angitt = String(feil.database_specific?.severity ?? "").toUpperCase();
  return FRA_OSV[angitt];
}

/**
 * Samler oppføringene som beskriver den samme feilen (samme ID eller alias), og gir hver gruppe den høyeste alvorligheten
 * som er oppgitt. Er ingen oppgitt, er alvorligheten «ukjent».
 */
export function grupper(feilListe) {
  const grupper = [];
  for (const feil of feilListe) {
    const ider = new Set([feil.id, ...(feil.aliases ?? [])]);
    const treff = grupper.filter((g) => [...ider].some((id) => g.ider.has(id)));
    const ny = { ider, alvor: alvorFor(feil) };
    for (const g of treff) {
      for (const id of g.ider) ny.ider.add(id);
      if (g.alvor && (!ny.alvor || RANG[g.alvor] > RANG[ny.alvor])) ny.alvor = g.alvor;
      grupper.splice(grupper.indexOf(g), 1);
    }
    grupper.push(ny);
  }
  return grupper.map((g) => ({ ider: [...g.ider].sort(), alvor: g.alvor ?? "ukjent" }));
}

/** Om en feil med denne alvorligheten skal stoppe kontrollen. */
export const stopper = (alvor) => alvor === "hoy" || alvor === "kritisk" || alvor === "ukjent";

async function hentJson(hent, url, kropp) {
  const svar = await hent(url, kropp ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(kropp) } : {});
  if (!svar.ok) throw new Error(`OSV svarte ${svar.status} for ${url}.`);
  return svar.json();
}

/**
 * De kjente feilene i pakkene, som { navn, versjon, ider, alvor }. `hent` er fetch (kan byttes ut i testene).
 * Feil som er trukket tilbake i OSV, telles ikke.
 */
export async function kjenteFeil(pakker, hent = fetch) {
  const unike = [...new Map(pakker.map((p) => [`${p.navn}==${p.versjon}`, p])).values()];
  const sporring = (p, side) => ({ package: { name: p.navn, ecosystem: "PyPI" }, version: p.versjon, ...(side ? { page_token: side } : {}) });
  const ider = new Map(unike.map((p) => [p, new Set()]));
  for (let i = 0; i < unike.length; i += 500) {
    const bolk = unike.slice(i, i + 500);
    const { results = [] } = await hentJson(hent, `${OSV}/querybatch`, { queries: bolk.map((p) => sporring(p)) });
    if (results.length !== bolk.length) throw new Error("OSV svarte ikke for alle pakkene.");
    for (const [j, resultat] of results.entries()) {
      const p = bolk[j];
      for (const v of resultat.vulns ?? []) ider.get(p).add(v.id);
      for (let side = resultat.next_page_token; side; ) {
        const neste = await hentJson(hent, `${OSV}/query`, sporring(p, side));
        for (const v of neste.vulns ?? []) ider.get(p).add(v.id);
        side = neste.next_page_token;
      }
    }
  }
  const detaljer = new Map();
  const ut = [];
  for (const [p, sett] of ider) {
    if (!sett.size) continue;
    const liste = [];
    for (const id of sett) {
      if (!detaljer.has(id)) detaljer.set(id, await hentJson(hent, `${OSV}/vulns/${encodeURIComponent(id)}`));
      const feil = detaljer.get(id);
      if (!feil.withdrawn) liste.push(feil);
    }
    for (const g of grupper(liste)) ut.push({ navn: p.navn, versjon: p.versjon, ...g });
  }
  return ut;
}

const ORD = { lav: "lav", middels: "middels", hoy: "høy", kritisk: "kritisk", ukjent: "ukjent" };
export const beskriv = (f) => `${f.navn} ${f.versjon} (${ORD[f.alvor]} alvorlighet): ${f.ider.map((id) => `https://osv.dev/vulnerability/${id}`).join(", ")}`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const filer = process.argv.length > 2 ? process.argv.slice(2) : uvLaser();
  if (!filer.length) {
    console.error("Fant ingen uv.lock å kontrollere.");
    process.exit(1);
  }
  let stopp = 0;
  for (const fil of filer) {
    const relativ = path.relative(ROT, path.resolve(fil));
    const pakker = pakkerILas(fs.readFileSync(fil, "utf8"));
    if (!pakker.length) {
      console.error(`${relativ} har ingen pakker fra PyPI.`);
      process.exit(1);
    }
    let feil;
    try {
      feil = await kjenteFeil(pakker);
    } catch (e) {
      console.error(`Fikk ikke kontrollert ${relativ} mot OSV: ${e instanceof Error ? e.message : e}`);
      process.exit(1);
    }
    for (const f of feil) {
      const type = stopper(f.alvor) ? "error" : "warning";
      if (type === "error") stopp++;
      console.log(`::${type} title=Python-pakker i ${relativ}::${beskriv(f)}`);
    }
    console.log(`${relativ}: ${pakker.length} pakker kontrollert, ${feil.length} kjente feil.`);
  }
  if (stopp) console.log(`${stopp} kjente feil med høy, kritisk eller ukjent alvorlighet. Oppdater låsefilen før utgivelsen.`);
  process.exit(stopp ? 1 : 0);
}
