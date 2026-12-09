/**
 * Forsiden av repoet (README.md og utkastet README.en.md), dokumentasjonen i docs/ og bildene i .github/readme-assets/:
 * lenker og bilder finnes, nedlastingsknappene går til nedlastingssiden,
 * hvert bilde med mørk variant har begge filene, Node-kravet er det samme som i package.json,
 * og demoen holder seg under 8 MB.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RESSURSER = path.join(ROT, ".github", "readme-assets");
const les = (fil: string) => fs.readFileSync(path.join(ROT, fil), "utf8");

const REPO = "https://github.com/leiv-ai/leiv";
/** Nedlastingssiden. Installasjonsveiledningen lenker hit, og versjonene ligger under REPO/releases. */
const NEDLASTING = "https://hentleiv.no";
/** Mac-knappene laster ned den nyeste dmg-filen direkte fra utgivelsene. */
const DMG = `${REPO}/releases/latest/download`;

/** README.en.md er et utkast som README.md ikke lenker til ennå, men lenkene i den skal virke. */
const FORSIDER = ["README.md", "README.en.md"].filter((f) => fs.existsSync(path.join(ROT, f)));
const DOKUMENTER = [...FORSIDER, ...fs.readdirSync(path.join(ROT, "docs")).filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`)];

/** Fjerner kodeblokker og kode i linjen, så eksempler ikke regnes som lenker eller overskrifter. */
const utenKode = (md: string) => md.replace(/^```[\s\S]*?^```/gm, "").replace(/`[^`\n]*`/g, "");

/** Overskriftsankeret GitHub lager: små bokstaver, bare bokstaver, tall, mellomrom, _ og -, og mellomrom blir -. */
function anker(overskrift: string): string {
  return overskrift
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

function ankre(md: string): Set<string> {
  return new Set([...utenKode(md).matchAll(/^#{1,6}\s+(.+?)\s*#*$/gm)].map((m) => anker(m[1])));
}

/** Alle lenkemål i en Markdown-fil: [tekst](mål), href, src og srcset. */
function lenkemal(md: string): string[] {
  const tekst = utenKode(md);
  return [
    ...[...tekst.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((m) => m[1]),
    ...[...tekst.matchAll(/\s(?:href|src|srcset)="([^"]+)"/g)].map((m) => m[1]),
  ];
}

test("ankrene følger GitHub, også med æøå", () => {
  assert.equal(anker("For utviklere"), "for-utviklere");
  assert.equal(anker("Hvis noe går galt"), "hvis-noe-går-galt");
  assert.equal(anker("Koblinger: e-post, kalender, nettleser og andre verktøy"), "koblinger-e-post-kalender-nettleser-og-andre-verktøy");
});

test("alle lokale lenker og bilder i README og docs finnes, også ankrene", () => {
  const feil: string[] = [];
  for (const dok of DOKUMENTER) {
    for (const mal of lenkemal(les(dok))) {
      if (/^(https?:|mailto:)/.test(mal)) continue;
      const [sti, ank] = mal.split("#");
      const fil = sti ? path.normalize(path.join(path.dirname(dok), decodeURIComponent(sti))) : dok;
      if (!fs.existsSync(path.join(ROT, fil))) {
        feil.push(`${dok}: ${mal} finnes ikke`);
        continue;
      }
      if (ank && fil.endsWith(".md") && !ankre(les(fil)).has(decodeURIComponent(ank))) feil.push(`${dok}: ankeret #${ank} finnes ikke i ${fil}`);
    }
  }
  assert.deepEqual(feil, []);
});

test("Mac-knappene laster ned den nyeste dmg-filen, og det finnes ingen Windows-pakke eller lenke til det private testområdet", () => {
  const readme = les("README.md");
  const mac = [...readme.matchAll(/<a href="([^"]+)"><picture>[^\n]+alt="Last ned Leiv for Mac med (Apple Silicon|Intel)"/g)];
  assert.deepEqual(mac.map(m => [m[1], m[2]]), [[`${DMG}/Leiv-mac-arm64.dmg`, "Apple Silicon"], [`${DMG}/Leiv-mac-x64.dmg`, "Intel"]]);
  assert.doesNotMatch(readme, /nedlasting-windows|Leiv-windows/);
  const installasjon = les("docs/installasjon.md");
  assert.ok(installasjon.includes(`(${NEDLASTING})`));
  assert.ok(installasjon.includes(`(${REPO}/releases)`));
  assert.doesNotMatch(installasjon, /Leiv-windows/);
  // Bare de faste navnene, som alltid peker på den nyeste utgivelsen, ikke filer med versjonsnummer.
  assert.doesNotMatch(readme, /releases\/download\/v|Leiv-\d[^)\s"]*\.dmg/);
  assert.doesNotMatch(installasjon, /releases\/(?:latest|download)\/[^)\s"]*Leiv-[^)\s"]*mac/i);
  for (const dok of [...DOKUMENTER, "SECURITY.md", "CONTRIBUTING.md", "BRUKERVILKAR.md"]) {
    assert.doesNotMatch(les(dok), /leiv-ai\/leiv-beta|betatesten/, dok);
  }
});

test("hvert bilde med mørk variant har begge filene, og alle bilder har alt-tekst", () => {
  const readme = les("README.md");
  const bilder = [...readme.matchAll(/<picture>([\s\S]*?)<\/picture>/g)];
  assert.ok(bilder.length >= 3, "ordmerket og de to Mac-knappene skal ha lys og mørk variant");
  for (const [, inni] of bilder) {
    const mork = /<source media="\(prefers-color-scheme: dark\)" srcset="([^"]+)">/.exec(inni)?.[1];
    const lys = /<img src="([^"]+)"/.exec(inni)?.[1];
    assert.ok(mork && lys, `ufullstendig <picture>: ${inni}`);
    assert.equal(mork, lys.replace(/\.svg$/, "-mork.svg"));
  }
  for (const dok of FORSIDER) {
    for (const [img] of les(dok).matchAll(/<img\s[^>]*>/g)) {
      // Logoen står ved siden av navnet i overskriften og er pynt, så den har tom alt-tekst.
      if (img.includes('src=".github/readme-assets/leiv-logo.svg"')) assert.match(img, /\salt=""/, `${dok}: logoen skal ha alt="": ${img}`);
      else assert.match(img, /\salt="[^"]+"/, `${dok} mangler alt-tekst: ${img}`);
    }
  }
});

test("toppen av forsiden: logo, ordmerke, merker for leiv-ai/leiv, dokumentasjon og versjoner", () => {
  const readme = les("README.md");
  const topp = readme.slice(0, readme.indexOf("</div>"));
  assert.match(topp, /<h1><img src="\.github\/readme-assets\/leiv-logo\.svg" alt=""[^>]*>&nbsp;<picture>[\s\S]*leiv-ordmerke\.svg[\s\S]*<\/picture><\/h1>/);
  assert.match(topp, /<a href="LICENSE"><img src="\.github\/readme-assets\/merke-lisens\.svg"/);
  assert.match(topp, new RegExp(`<a href="${REPO}/actions/workflows/ci\\.yml"><img src="${REPO}/actions/workflows/ci\\.yml/badge\\.svg\\?branch=main"`));
  assert.ok(fs.existsSync(path.join(ROT, ".github", "workflows", "ci.yml")), "CI-merket viser til ci.yml");
  assert.match(topp, new RegExp(`<a href="docs/README\\.md"><strong>Dokumentasjon</strong></a> · <a href="${REPO}/releases"><strong>Versjoner</strong></a>`));
  // Logoen er en kopi av appens logo, så de to ikke glir fra hverandre.
  assert.equal(fs.readFileSync(path.join(RESSURSER, "leiv-logo.svg"), "utf8").trim(), les("ui/src/assets/logo.svg").trim());
});

test("forsiden har delene i fast rekkefølge og lenker til docs i stedet for å gjenta dem", () => {
  const readme = les("README.md");
  const deler = [...readme.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(deler, ["Kom i gang", "Hva Leiv kan", "Kurset", "Trygghet og personvern", "Navnet", "For utviklere", "Lisens"]);
  for (const mal of ["docs/installasjon.md", "docs/kontoer-og-modeller.md", "docs/personvern.md", "SECURITY.md", "docs/utvikling.md", "CONTRIBUTING.md"]) {
    assert.ok(readme.includes(`](${mal})`), `lenken til ${mal} mangler`);
  }
  const ord = readme.split(/\s+/).length;
  assert.ok(ord <= 1200, `forsiden har ${ord} ord, men skal være kort; detaljene står i docs/`);
});

test("lenker til versjoner, Actions og kildekoden går til leiv-ai/leiv, og README.md lenker ikke til det engelske utkastet ennå", () => {
  const leivsLenker = /github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git\b|\/(?:releases|actions|issues|pulls|security|discussions)\b)/g;
  for (const dok of DOKUMENTER) {
    for (const m of les(dok).matchAll(leivsLenker)) {
      assert.equal(m[1], "leiv-ai/leiv", `${dok}: «${m[0]}»`);
    }
  }
  // Eieren har ikke bestemt om README.en.md skal brukes. Fjern denne sjekken når språkvalget legges inn.
  assert.doesNotMatch(les("README.md"), /README\.en\.md/);
  if (FORSIDER.includes("README.en.md")) assert.match(les("README.en.md"), /^<!-- UTKAST:/);
});

test("SVG-ene er selvstendige: ingen skript, eksterne ressurser eller skrifter", () => {
  const svger = fs.readdirSync(RESSURSER).filter((f) => f.endsWith(".svg"));
  assert.ok(svger.length >= 10);
  for (const fil of svger) {
    const svg = fs.readFileSync(path.join(RESSURSER, fil), "utf8");
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*>/, fil);
    assert.match(svg, /<title>[^<]+<\/title>/, `${fil} mangler <title>`);
    assert.doesNotMatch(svg, /<script|<image|<foreignObject|@import|url\(\s*["']?https?:|href="https?:|<text/i, fil);
    assert.match(svg, /<\/svg>\s*$/, fil);
  }
  for (const fil of svger.filter((f) => f.startsWith("nedlasting-") && !f.endsWith("-mork.svg"))) {
    assert.ok(svger.includes(fil.replace(/\.svg$/, "-mork.svg")), `${fil} mangler mørk variant`);
  }
});

test("knappene har riktig tekst og ingen leverandørtekst", () => {
  const tittel = (fil: string) => /<title>([^<]+)<\/title>/.exec(fs.readFileSync(path.join(RESSURSER, fil), "utf8"))?.[1];
  assert.equal(tittel("nedlasting-mac.svg"), "Last ned for Mac (Apple Silicon)");
  assert.equal(tittel("nedlasting-mac-intel.svg"), "Mac med Intel (Eldre Mac-er)");
  assert.equal(tittel("nedlasting-windows.svg"), "Windows (beta) (Windows 10 og 11)");
  const forbudt = /Fortsett med (Claude|ChatGPT|Google)|Logg inn med (Claude|ChatGPT|Google)/;
  for (const dok of DOKUMENTER) assert.doesNotMatch(les(dok), forbudt, dok);
});

test("Node-kravet følger npm som pakkes med Leiv og er oppgitt i utviklingsdokumentasjonen", () => {
  const las = JSON.parse(les("package-lock.json")).packages;
  const krav = JSON.parse(les("package.json")).engines.node;
  assert.equal(krav, las["node_modules/npm"].engines.node);
  assert.equal(krav, las[""].engines.node);
  const versjoner = /^\^(\d+\.\d+\.\d+) \|\| \^(\d+\.\d+\.\d+) \|\| >=(\d+)\.0\.0$/.exec(krav);
  assert.ok(versjoner, krav);
  const [, forste, andre, nyeste] = versjoner;
  const tekst = `${forste} eller senere i ${forste.split(".")[0]}-serien, ${andre} eller senere i ${andre.split(".")[0]}-serien, eller versjon ${nyeste} eller nyere`;
  for (const fil of ["README.md", "docs/utvikling.md"]) assert.ok(les(fil).includes(tekst), fil);
  for (const fil of ["AGENTS.md", "CLAUDE.md"]) assert.ok(les(fil).includes("Node som angitt i package.json"), fil);
});

test("forsiden sier at betaen er for Mac, og systemkravene stemmer med byggeoppsettet", () => {
  const readme = les("README.md");
  assert.doesNotMatch(readme, /merke-versjon\.svg|Privat beta \d+/);
  assert.match(readme, /macOS 13 eller nyere/);
  assert.match(readme, /Betaversjon for Mac, signert og notarisert av Apple/);
  assert.doesNotMatch(readme, /Windows 10 og 11/);
  if (fs.existsSync(path.join(ROT, "electron-builder.yml"))) {
    const minste = /minimumSystemVersion:\s*"?(\d+)/.exec(les("electron-builder.yml"))?.[1];
    if (minste) assert.equal(minste, "13", "README sier macOS 13 eller nyere");
  }
});

test("demoen er en animert WebP på 720 px og under 8 MB", () => {
  const fil = path.join(RESSURSER, "leiv-demo.webp");
  const data = fs.readFileSync(fil);
  assert.ok(data.length <= 8 * 1024 * 1024, `${(data.length / 1e6).toFixed(1)} MB`);
  assert.equal(data.toString("ascii", 0, 4), "RIFF");
  assert.equal(data.toString("ascii", 8, 16), "WEBPVP8X");
  const flagg = data[20];
  assert.ok(flagg & 0x02, "WebP-filen er ikke animert");
  const bredde = 1 + data.readUIntLE(24, 3);
  assert.equal(bredde, 720);
  assert.match(les("README.md"), /<img src="\.github\/readme-assets\/leiv-demo\.webp" alt="[^"]+" width="720" \/>/);
});

test("forsiden sier rett ut hva som ikke er ferdig", () => {
  const readme = les("README.md");
  assert.match(readme, /Windows og Linux kommer senere/);
  assert.match(readme, /signert med Developer ID og notarisert av Apple/);
  assert.doesNotMatch(readme, /Åpne likevel|Kjør likevel/);
  assert.match(readme, /Dette er en betaversjon/);
  assert.match(readme, /ikke laget av, godkjent av eller tilknyttet Anthropic, OpenAI eller Google/);
  assert.match(les("docs/README.md"), /## Ikke ferdig ennå/);
});
