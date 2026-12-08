/**
 * Reglene for arbeidsflytene i .github/workflows/ (se «Filene for GitHub» i docs/utvikling.md), for alle filene:
 * bare lesetilgang som standard, ingen pull_request_target, actions festet til full SHA, persist-credentials: false på
 * hver utsjekking, ingen npm-buffer i utgivelsesbygget og ingen ${{ }} rett i run (bortsett fra faste verdier fra matrix).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAPPE = path.join(REPO, ".github", "workflows");
type Obj = Record<string, any>;

const FLYTER = fs
  .readdirSync(MAPPE)
  .filter((f) => /\.ya?ml$/.test(f))
  .map((navn) => {
    const tekst = fs.readFileSync(path.join(MAPPE, navn), "utf8");
    return { navn, tekst, flyt: yaml.load(tekst) as Obj };
  });

/** Jobbene som får skrive, og hva de får skrive. Alt annet er bare lesetilgang. */
const SKRIVETILGANG: Record<string, Record<string, string>> = {
  "skrivebordsapp.yml:utgivelse": { contents: "write", "id-token": "write", attestations: "write" },
};

test("arbeidsflytene finnes og kan leses", () => {
  const navn = FLYTER.map((f) => f.navn).sort();
  for (const n of ["ci.yml", "skrivebordsapp.yml"]) assert.ok(navn.includes(n), n);
  for (const { navn, flyt } of FLYTER) assert.ok(flyt?.jobs && Object.keys(flyt.jobs).length > 0, `${navn}: ingen jobber`);
});

test("ingen arbeidsflyt bruker pull_request_target eller workflow_run", () => {
  for (const { navn, flyt, tekst } of FLYTER) {
    const utlosere = typeof flyt.on === "string" ? [flyt.on] : Array.isArray(flyt.on) ? flyt.on : Object.keys(flyt.on ?? {});
    assert.ok(!utlosere.includes("pull_request_target"), `${navn}: pull_request_target`);
    assert.ok(!utlosere.includes("workflow_run"), `${navn}: workflow_run`);
    assert.doesNotMatch(tekst, /pull_request_target/, navn);
  }
});

test("permissions: bare contents: read som standard, og skrivetilgang bare der den er begrunnet", () => {
  for (const { navn, flyt, tekst } of FLYTER) {
    assert.deepEqual(flyt.permissions, { contents: "read" }, `${navn}: permissions øverst`);
    for (const [jobb, innhold] of Object.entries(flyt.jobs as Obj)) {
      const tillatt = SKRIVETILGANG[`${navn}:${jobb}`];
      if (innhold.permissions === undefined) {
        assert.equal(tillatt, undefined, `${navn}: ${jobb} skulle hatt egne permissions`);
        continue;
      }
      assert.equal(typeof innhold.permissions, "object", `${navn}: ${jobb} bruker en snarvei som read-all eller write-all`);
      for (const [omrade, verdi] of Object.entries(innhold.permissions as Obj)) {
        if (verdi === "write") assert.equal(tillatt?.[omrade], "write", `${navn}: ${jobb} får skrive til ${omrade}`);
        else assert.ok(verdi === "read" || verdi === "none", `${navn}: ${jobb}: ${omrade}: ${verdi}`);
      }
    }
    // Hver linje med skrivetilgang har en kommentar om hvorfor.
    for (const linje of tekst.split("\n").filter((l) => /^\s+\w[\w-]*: write\b/.test(l))) {
      assert.match(linje, /# \S/, `${navn}: skrivetilgang uten begrunnelse: «${linje.trim()}»`);
    }
  }
});

/** Alle steg i alle jobber, med jobbnavnet. */
function alleSteg(flyt: Obj): { jobb: string; steg: Obj }[] {
  return Object.entries(flyt.jobs as Obj).flatMap(([jobb, innhold]) => ((innhold.steps ?? []) as Obj[]).map((steg) => ({ jobb, steg })));
}

test("hver action er festet til en full commit-SHA med versjonen i en kommentar", () => {
  let antall = 0;
  for (const { navn, tekst } of FLYTER) {
    for (const linje of tekst.split("\n").filter((l) => /^\s*(-\s+)?uses:/.test(l))) {
      antall++;
      // Lokale actions (./) og docker:// har ingen versjon å feste.
      if (/uses:\s*["']?(\.\/|docker:\/\/)/.test(linje)) continue;
      assert.match(linje, /uses:\s*[\w.-]+\/[\w./-]+@[0-9a-f]{40}\s+#\s*v\d+(\.\d+){0,2}\s*$/, `${navn}: «${linje.trim()}»`);
    }
    // Gjenbrukbare arbeidsflyter på jobbnivå må også festes.
    const flyt = yaml.load(tekst) as Obj;
    for (const [jobb, innhold] of Object.entries(flyt.jobs as Obj)) {
      if (typeof innhold.uses === "string" && !innhold.uses.startsWith("./")) assert.match(innhold.uses, /@[0-9a-f]{40}$/, `${navn}: ${jobb}`);
    }
  }
  assert.ok(antall >= 5, `bare ${antall} uses-linjer`);
});

test("hver utsjekking har persist-credentials: false", () => {
  let antall = 0;
  for (const { navn, flyt } of FLYTER) {
    for (const { jobb, steg } of alleSteg(flyt)) {
      if (!String(steg.uses ?? "").startsWith("actions/checkout@")) continue;
      antall++;
      assert.equal(steg.with?.["persist-credentials"], false, `${navn}: ${jobb}: utsjekkingen beholder GitHub-nøkkelen`);
    }
  }
  assert.ok(antall >= 3, `bare ${antall} utsjekkinger`);
});

test("utgivelsesbygget bruker ingen npm-buffer", () => {
  const { flyt } = FLYTER.find((f) => f.navn === "skrivebordsapp.yml")!;
  for (const { jobb, steg } of alleSteg(flyt)) {
    if (!String(steg.uses ?? "").startsWith("actions/setup-node@")) continue;
    assert.equal(steg.with?.cache, undefined, `${jobb}: cache`);
    assert.equal(steg.with?.["package-manager-cache"], false, `${jobb}: package-manager-cache`);
  }
  for (const { jobb, steg } of alleSteg(flyt)) assert.ok(!String(steg.uses ?? "").startsWith("actions/cache@"), `${jobb}: actions/cache`);
});

test("ingen ${{ }} rett i run, bortsett fra faste verdier fra matrix", () => {
  for (const { navn, flyt } of FLYTER) {
    for (const [jobb, innhold] of Object.entries(flyt.jobs as Obj)) {
      // Verdiene i matrisen er faste når hver verdi er en kort tekst uten uttrykk.
      const matrise = (innhold.strategy?.matrix ?? {}) as Obj;
      const rader = [...((matrise.include ?? []) as Obj[])];
      for (const [nokkel, verdier] of Object.entries(matrise)) {
        if (nokkel !== "include" && nokkel !== "exclude" && Array.isArray(verdier)) for (const v of verdier) rader.push({ [nokkel]: v });
      }
      const fast = (nokkel: string) => rader.length > 0 && rader.every((r) => typeof r[nokkel] === "string" && /^[\w.-]+$/.test(r[nokkel]));
      for (const steg of (innhold.steps ?? []) as Obj[]) {
        if (typeof steg.run !== "string") continue;
        for (const [uttrykk, innhold2] of steg.run.matchAll(/\$\{\{\s*(.*?)\s*\}\}/g)) {
          const m = /^matrix\.([\w-]+)$/.exec(innhold2!);
          assert.ok(m && fast(m[1]!), `${navn}: ${jobb}: «${steg.name ?? steg.run.split("\n")[0]}» har ${uttrykk} rett i run. Bruk env.`);
        }
      }
    }
  }
});


test("pull requests kan kjøre CI, og utgivelsesflyten har egne utløsere", () => {
  const ci = FLYTER.find((f) => f.navn === "ci.yml")!.flyt;
  const skrivebord = FLYTER.find((f) => f.navn === "skrivebordsapp.yml")!.flyt;
  assert.deepEqual(Object.keys(ci.on).sort(), ["pull_request", "push"]);
  assert.deepEqual(Object.keys(skrivebord.on).sort(), ["push", "workflow_dispatch"]);
  assert.deepEqual(skrivebord.on.push.tags, ["v*"]);
  for (const { jobb, steg } of alleSteg(ci)) {
    assert.doesNotMatch(JSON.stringify(steg), /secrets\./, jobb);
  }
});
