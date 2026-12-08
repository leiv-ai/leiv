/**
 * Filene for GitHub i roten og i .github/ (se «Filene for GitHub» i docs/utvikling.md): YAML-filene kan leses,
 * versjonen i CITATION.cff følger package.json, atferdsreglene har ingen e-postadresse, og de lokale lenkene i
 * SECURITY.md, CODE_OF_CONDUCT.md og THIRD_PARTY_NOTICES.md finnes. Arbeidsflytene sjekkes i arbeidsflyter-herding.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const les = (fil: string) => fs.readFileSync(path.join(ROT, fil), "utf8");
type Obj = Record<string, any>;

const SKJEMAER = fs
  .readdirSync(path.join(ROT, ".github", "ISSUE_TEMPLATE"))
  .filter((f) => /\.ya?ml$/.test(f))
  .map((f) => `.github/ISSUE_TEMPLATE/${f}`);

test("YAML-filene for GitHub kan leses", () => {
  for (const fil of [...SKJEMAER, ".github/dependabot.yml", ".github/zizmor.yml", "CITATION.cff"]) {
    assert.doesNotThrow(() => yaml.load(les(fil)), fil);
    assert.equal(typeof yaml.load(les(fil)), "object", fil);
  }
});

test("skjemaene for saker: tomme saker er av, og hvert skjema har navn, beskrivelse og felter", () => {
  const oppsett = yaml.load(les(".github/ISSUE_TEMPLATE/config.yml")) as Obj;
  assert.equal(oppsett.blank_issues_enabled, false);
  assert.ok((oppsett.contact_links as Obj[]).some((l) => l.url === "https://github.com/leiv-ai/leiv/security/policy"), "lenken til sikkerhetsmeldinger");
  const skjemaer = SKJEMAER.filter((f) => !f.endsWith("/config.yml"));
  assert.ok(skjemaer.length >= 2);
  for (const fil of skjemaer) {
    const skjema = yaml.load(les(fil)) as Obj;
    assert.ok(skjema.name && skjema.description, `${fil}: navn og beskrivelse`);
    assert.ok(Array.isArray(skjema.body) && skjema.body.length > 0, `${fil}: body`);
    const ider = (skjema.body as Obj[]).filter((f) => f.id).map((f) => f.id);
    assert.equal(new Set(ider).size, ider.length, `${fil}: id-ene må være unike`);
    // Hvert skjema ber om at saken ikke har personopplysninger eller nøkler.
    assert.ok((skjema.body as Obj[]).some((f) => f.type === "checkboxes" && f.attributes.options.some((o: Obj) => o.required)), `${fil}: avkrysningen for personvern`);
  }
});

test("dependabot.yml: npm og actions med ventetid, og Electron og npm i en egen gruppe", () => {
  const oppsett = yaml.load(les(".github/dependabot.yml")) as Obj;
  assert.equal(oppsett.version, 2);
  const npm = (oppsett.updates as Obj[]).find((u) => u["package-ecosystem"] === "npm")!;
  const actions = (oppsett.updates as Obj[]).find((u) => u["package-ecosystem"] === "github-actions")!;
  assert.ok(npm && actions);
  for (const u of [npm, actions]) assert.ok(u.cooldown?.["default-days"] >= 7, `${u["package-ecosystem"]}: cooldown`);
  assert.deepEqual(Object.keys(npm.groups)[0], "electron-og-npm", "gruppen for Electron og npm må stå først");
  assert.deepEqual([...npm.groups["electron-og-npm"].patterns].sort(), ["electron", "npm"]);
  assert.deepEqual([...npm.groups.utvikling["exclude-patterns"]].sort(), ["electron", "npm"]);
  assert.ok((npm.ignore as Obj[]).some((i) => i["dependency-name"] === "xlsx" && !i["update-types"]), "SheetJS fra vendor/ oppdateres alltid for hånd");
});

test("talepakken har egen package.json og låsefil, som Dependabot og npm audit i CI følger med på", () => {
  const mappe = "src/tale/talepakke";
  const pakkefil = JSON.parse(les(`${mappe}/package.json`));
  const las = JSON.parse(les(`${mappe}/package-lock.json`));
  assert.deepEqual(las.packages[""].dependencies, pakkefil.dependencies, "npm ci krever at roten stemmer med package.json");
  // Leiv installerer det som står i mappen.
  const kilde = les("src/tale/talepakke.ts");
  assert.match(kilde, /from "\.\/talepakke\/package\.json"/);
  assert.match(kilde, /from "\.\/talepakke\/package-lock\.json"/);

  const oppsett = yaml.load(les(".github/dependabot.yml")) as Obj;
  const tale = (oppsett.updates as Obj[]).find((u) => u["package-ecosystem"] === "npm" && u.directory === `/${mappe}`);
  assert.ok(tale, "Dependabot følger med på talepakken");
  assert.ok(tale!.cooldown?.["default-days"] >= 7, "cooldown");

  const ci = yaml.load(les(".github/workflows/ci.yml")) as Obj;
  const steg = Object.values(ci.jobs as Obj).flatMap((j: Obj) => (j.steps ?? []) as Obj[]);
  const revisjon = (mappeNavn: string | undefined, krav: RegExp) =>
    steg.some((x) => x["working-directory"] === mappeNavn && typeof x.run === "string" && krav.test(x.run) && !/\|\|\s*true/.test(x.run));
  assert.ok(revisjon(mappe, /npm audit --package-lock-only --audit-level=high/), "audit av talepakken");
  assert.ok(revisjon(undefined, /npm audit --package-lock-only --omit=dev --audit-level=high/), "audit av pakkene som følger med appen");
  assert.ok(steg.some((x) => typeof x.run === "string" && x.run.includes("scripts/npm-som-folger-med.mjs")), "npm som følger med appen");
});

test("CI og eksporten stopper ved kjente feil i Electron og bibliotekene som bygges inn i grensesnittet", async () => {
  const { I_APPEN, feilIAppen } = await import("../scripts/pakker-i-appen.mjs");
  const pakke = JSON.parse(les("package.json"));
  const las = JSON.parse(les("package-lock.json"));
  // Alle utviklingsavhengigheter grensesnittet, visningen, figurene og Electron-skallet bruker når Leiv kjører, står i
  // listen. esbuild bunter bare under bygging og i testene (src/visning/bunter.ts).
  const bareUnderBygging = new Set(["esbuild"]);
  const dev = new Set(Object.keys(pakke.devDependencies));
  const brukt = new Set<string>();
  const ga = (mappe: string) => {
    for (const e of fs.readdirSync(path.join(ROT, mappe), { withFileTypes: true })) {
      const fil = path.join(mappe, e.name);
      if (e.isDirectory()) ga(fil);
      else if (/\.(tsx?|mts|css)$/.test(e.name)) {
        const tekst = les(fil);
        for (const m of tekst.matchAll(/(?:^|\n)\s*import\s+(?!type\b)[^;]*?from\s+"([^"]+)"|import\(\s*"([^"]+)"\s*\)|pakkefil\(\s*"([^"]+)"|@import\s+"([^"]+)"/g)) {
          const sti = m[1] ?? m[2] ?? m[3] ?? m[4]!;
          const navn = sti.startsWith("@") ? sti.split("/").slice(0, 2).join("/") : sti.split("/")[0]!;
          if (dev.has(navn) && !bareUnderBygging.has(navn)) brukt.add(navn);
        }
      }
    }
  };
  for (const mappe of ["ui/src", "src"]) ga(mappe);
  brukt.add("electron");
  const mangler = [...brukt].filter((n) => !I_APPEN.includes(n));
  assert.deepEqual(mangler, [], "legg pakkene inn i I_APPEN i scripts/pakker-i-appen.mjs");
  for (const n of I_APPEN) assert.ok(dev.has(n), `${n} står ikke under devDependencies`);

  // Feil i en pakke i appen, også i noe den bruker, stopper. Byggeverktøy og npm (kontrolleres for seg) gjør det ikke.
  const rapport = (navn: string, node: string, alvor = "high") => ({ vulnerabilities: { [navn]: { severity: alvor, nodes: [node], via: [] } } });
  assert.deepEqual(feilIAppen(rapport("katex", "node_modules/katex"), las, pakke), ["katex (high)"]);
  assert.deepEqual(feilIAppen(rapport("electron", "node_modules/electron", "critical"), las, pakke), ["electron (critical)"]);
  const iVega = Object.keys(las.packages).find((p) => /^node_modules\/d3-[a-z-]+$/.test(p) && las.packages["node_modules/vega"]);
  if (iVega) assert.equal(feilIAppen(rapport("d3-x", iVega), las, pakke).length, 1, iVega);
  assert.deepEqual(feilIAppen(rapport("katex", "node_modules/katex", "moderate"), las, pakke), []);
  assert.deepEqual(feilIAppen(rapport("electron-builder", "node_modules/electron-builder", "critical"), las, pakke), []);
  assert.deepEqual(feilIAppen(rapport("tar", "node_modules/npm/node_modules/tar"), las, pakke), []);

  const ci = yaml.load(les(".github/workflows/ci.yml")) as Obj;
  const steg = Object.values(ci.jobs as Obj).flatMap((j: Obj) => (j.steps ?? []) as Obj[]);
  const kontroll = steg.find((x) => typeof x.run === "string" && x.run.includes("node scripts/pakker-i-appen.mjs"));
  assert.ok(kontroll, "CI kjører kontrollen");
  assert.doesNotMatch(String(kontroll!.run).split("\n").find((l) => l.includes("pakker-i-appen.mjs"))!, /\|\|\s*true/, "kontrollen får stoppe");
  assert.match(les("scripts/offentlig/lag-forste-commit.sh"), /npm audit --package-lock-only --json \| node scripts\/pakker-i-appen\.mjs/);
});

test("versjonen i CITATION.cff er den samme som i package.json", () => {
  const sitat = yaml.load(les("CITATION.cff")) as Obj;
  assert.equal(String(sitat.version), JSON.parse(les("package.json")).version);
  assert.equal(sitat["repository-code"], "https://github.com/leiv-ai/leiv");
});

test("atferdsreglene har ingen e-postadresse, og meldinger går gjennom det private skjemaet", () => {
  const regler = les("CODE_OF_CONDUCT.md");
  assert.doesNotMatch(regler, /[\w.%+-]+@[\w-]+(\.[\w-]+)+/, "e-postadresse");
  assert.doesNotMatch(regler, /mailto:/);
  assert.match(regler, /https:\/\/github\.com\/leiv-ai\/leiv\/security\/advisories\/new/);
});

test("malen for pull requests bruker et nøkkelord GitHub forstår", () => {
  const mal = les(".github/pull_request_template.md");
  assert.match(mal, /Closes #<nummer>/);
  assert.doesNotMatch(mal, /«Lukker #/);
});

/** Overskriftsankeret GitHub lager (samme regel som i readme-forside.test.ts). */
const anker = (overskrift: string) =>
  overskrift
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
const utenKode = (md: string) => md.replace(/^```[\s\S]*?^```/gm, "").replace(/`[^`\n]*`/g, "");
const ankre = (md: string) => new Set([...utenKode(md).matchAll(/^#{1,6}\s+(.+?)\s*#*$/gm)].map((m) => anker(m[1]!)));

test("lokale lenker og ankre i SECURITY.md, CODE_OF_CONDUCT.md og THIRD_PARTY_NOTICES.md finnes", () => {
  const feil: string[] = [];
  let antall = 0;
  for (const dok of ["SECURITY.md", "CODE_OF_CONDUCT.md", "THIRD_PARTY_NOTICES.md"]) {
    const tekst = utenKode(les(dok));
    const mal = [
      ...[...tekst.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((m) => m[1]!),
      ...[...tekst.matchAll(/^\[[^\]]+\]:\s*(\S+)/gm)].map((m) => m[1]!),
    ];
    for (const lenke of mal) {
      if (/^(https?:|mailto:)/.test(lenke)) continue;
      antall++;
      const [sti, ank] = lenke.split("#");
      const fil = sti ? path.normalize(path.join(path.dirname(dok), decodeURIComponent(sti))) : dok;
      if (!fs.existsSync(path.join(ROT, fil))) feil.push(`${dok}: ${lenke} finnes ikke`);
      else if (ank && fil.endsWith(".md") && !ankre(les(fil)).has(decodeURIComponent(ank))) feil.push(`${dok}: ankeret #${ank} finnes ikke i ${fil}`);
    }
  }
  assert.deepEqual(feil, []);
  assert.ok(antall >= 3, `bare ${antall} lokale lenker`);
});
