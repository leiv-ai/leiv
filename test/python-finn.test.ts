/**
 * Oppdagelsen av Python (src/python/finn.ts) i en falsk filrot, og linjen i instruksen når Python mangler. Leiv ser bare
 * etter filer og starter aldri noe: særlig ikke /usr/bin/python3, som på Mac uten utviklerverktøy åpner en dialog.
 */
import { test, after, mock } from "node:test";
import assert from "node:assert/strict";
import child_process from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-python-finn-")));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
fs.mkdirSync(process.env.LEIV_HJEM, { recursive: true });
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { pythontilstand, pythonlinjeForTur } = await import("../src/python/finn.ts");
const { byggSystemprompt, LEIVS_PYTHON, UTEN_PAKKER, UTEN_PYTHON } = await import("../src/agent/systemprompt.ts");
const { lesKonfig } = await import("../src/konfig.ts");

let n = 0;
/** En tom filrot med filene i `filer` (relative stier). */
function filrot(filer: string[]): string {
  const r = path.join(rot, `fs-${n++}`);
  for (const f of filer) {
    fs.mkdirSync(path.dirname(path.join(r, f)), { recursive: true });
    if (f.endsWith("/")) fs.mkdirSync(path.join(r, f), { recursive: true });
    else fs.writeFileSync(path.join(r, f), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  }
  return r;
}

test("alle tilstandene, og bare stubben i /usr/bin gir «ingen»", () => {
  const t = (filer: string[], leiv = false) => pythontilstand({ plattform: "darwin", rot: filrot(filer), leiv });
  const kjort = mock.method(child_process, "spawnSync");
  const kjort2 = mock.method(child_process, "execFileSync");
  assert.equal(t([]), "ingen");
  assert.equal(t(["usr/bin/python3"]), "ingen", "stubben teller ikke");
  assert.equal(t(["usr/bin/python3"], true), "leiv");
  assert.equal(t(["Library/Frameworks/Python.framework/Versions/3.13/bin/python3"]), "uten-pakker");
  assert.equal(
    t(["Library/Frameworks/Python.framework/Versions/3.13/bin/python3", "Library/Frameworks/Python.framework/Versions/3.13/lib/python3.13/site-packages/pandas/"]),
    "annen-med-pakker",
  );
  assert.equal(t(["Library/Frameworks/Python.framework/Versions/Current/bin/python3"]), "ingen", "bare versjonsmapper (3.x)");
  assert.equal(t(["usr/local/bin/python3"]), "uten-pakker");
  assert.equal(t(["usr/local/bin/python3", "usr/local/lib/python3.12/site-packages/pandas/"]), "annen-med-pakker");
  // Homebrew på Apple-brikke: pakkene i /opt/homebrew/lib kan ikke leses i sandkassen.
  assert.equal(t(["opt/homebrew/bin/python3", "opt/homebrew/lib/python3.13/site-packages/pandas/"]), "uten-pakker");
  assert.equal(t(["Library/Developer/CommandLineTools/usr/bin/python3", "usr/bin/python3"]), "uten-pakker");
  assert.equal(kjort.mock.callCount() + kjort2.mock.callCount(), 0, "ingenting ble startet");
  mock.restoreAll();
  for (const plattform of ["linux", "win32"] as const) assert.equal(pythontilstand({ plattform, rot: filrot(["usr/bin/python3"]) }), "ikke-aktuelt");
});

test("linjen i instruksen: uten Python eller uten pakker, på Mac, med verktøy og kommandoer, og ikke i planlagte oppgaver", () => {
  const ingen = () => "ingen" as const;
  const vanlig = { planlagt: false, utenVerktoy: false, avslatte: [] as string[], plattform: "darwin" as const, tilstand: ingen, leivsBin: () => null };
  assert.equal(pythonlinjeForTur(vanlig), "ingen");
  // Bare Apples utviklerverktøy eller Homebrew på Apple-brikke: Python uten pandas, openpyxl og matplotlib.
  assert.equal(pythonlinjeForTur({ ...vanlig, tilstand: () => "uten-pakker" }), "uten-pakker");
  for (const tilstand of ["leiv", "annen-med-pakker", "ikke-aktuelt"] as const) assert.equal(pythonlinjeForTur({ ...vanlig, tilstand: () => tilstand }), undefined, tilstand);
  for (const tilstand of ["ingen", "uten-pakker"] as const) {
    assert.equal(pythonlinjeForTur({ ...vanlig, tilstand: () => tilstand, planlagt: true }), undefined);
    assert.equal(pythonlinjeForTur({ ...vanlig, tilstand: () => tilstand, utenVerktoy: true }), undefined);
    assert.equal(pythonlinjeForTur({ ...vanlig, tilstand: () => tilstand, avslatte: ["kommandoer"] }), undefined);
    assert.equal(pythonlinjeForTur({ ...vanlig, tilstand: () => tilstand, plattform: "win32" }), undefined);
    assert.equal(pythonlinjeForTur({ ...vanlig, tilstand: () => tilstand, plattform: "linux" }), undefined);
  }
});

test("Codex får den fulle stien til Leivs Python, også i planlagte oppgaver, men ikke uten kommandoer", () => {
  const bin = "/Users/kari/.leiv/python/3.13.18-20261201-1/bin";
  const codex = { planlagt: false, utenVerktoy: false, avslatte: [] as string[], plattform: "darwin" as const, codex: true, tilstand: () => "leiv" as const, leivsBin: () => bin };
  assert.deepEqual(pythonlinjeForTur(codex), { bin });
  assert.deepEqual(pythonlinjeForTur({ ...codex, planlagt: true }), { bin });
  assert.equal(pythonlinjeForTur({ ...codex, avslatte: ["kommandoer"] }), undefined);
  assert.equal(pythonlinjeForTur({ ...codex, plattform: "linux" }), undefined);
  // Andre modeller kjører kommandoene i Leiv, der Leivs Python står først i PATH: ingen linje.
  assert.equal(pythonlinjeForTur({ ...codex, codex: false }), undefined);
  // Codex uten Leivs Python får linjene om at Python mangler, som de andre.
  assert.equal(pythonlinjeForTur({ ...codex, leivsBin: () => null, tilstand: () => "uten-pakker" }), "uten-pakker");
});

test("linjen står under «Word, PowerPoint og Excel» når Python mangler, og ellers ikke i det hele tatt", () => {
  assert.equal(
    UTEN_PYTHON,
    "Python er ikke installert på denne maskinen. Når en oppgave ville gått bedre med et lite Python-program, sier du det kort til brukeren: Leiv kan installere Python under Innstillinger › Python.",
  );
  assert.ok(UTEN_PAKKER.startsWith("Python på denne maskinen mangler vanlige pakker"));
  assert.ok(UTEN_PAKKER.includes("Innstillinger › Python"));
  const valg = { konfig: lesKonfig(), arbeidsmappe: rot, tilgang: "spor-forst" as const, leverandor: "anthropic" as const, borealisInstallert: false };
  const med = byggSystemprompt({ ...valg, python: "ingen" });
  const utenPakker = byggSystemprompt({ ...valg, python: "uten-pakker" });
  const uten = byggSystemprompt(valg);
  // Sist i avsnittet, så avsnittet ellers står ordrett (test/filvisning-agent.test.ts).
  assert.ok(med.includes(`uten at brukeren har bedt om det.\n- ${UTEN_PYTHON}\n\n#`));
  assert.ok(utenPakker.includes(`uten at brukeren har bedt om det.\n- ${UTEN_PAKKER}\n\n#`));
  assert.ok(!utenPakker.includes(UTEN_PYTHON));
  assert.ok(!uten.includes("Python er ikke installert"));
  assert.ok(!uten.includes("Python på denne maskinen"));
  assert.ok(uten.includes("uten at brukeren har bedt om det.\n\n#"), "ingen tom linje");
  assert.doesNotMatch(uten, /\{python\}/);
  assert.doesNotMatch(med, /\{python\}/);
  // Codex: den fulle stien.
  const bin = "/Users/kari/.leiv/python/3.13.18-20261201-1/bin";
  const codex = byggSystemprompt({ ...valg, leverandor: "codex", python: { bin } });
  assert.ok(codex.includes(`uten at brukeren har bedt om det.\n- ${LEIVS_PYTHON(bin)}\n\n#`));
  assert.ok(codex.includes(`\`${bin}/python3 skript.py\``));
  // Den korte instruksen (modeller uten verktøy) har den aldri.
  assert.ok(!byggSystemprompt({ ...valg, utenVerktoy: true, python: "ingen" }).includes("Python er ikke installert"));
  assert.ok(!byggSystemprompt({ ...valg, utenVerktoy: true, python: "uten-pakker" }).includes("Python på denne maskinen"));
  // lokke.ts sender med tilstanden for turen.
  const lokke = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "agent", "lokke.ts"), "utf8");
  assert.match(lokke, /python: pythonlinjeForTur\(\{ planlagt: Boolean\(planlagt\), utenVerktoy: utenVerktoy\(\), avslatte, codex: modell\.type === "codex" \}\)/);
});
