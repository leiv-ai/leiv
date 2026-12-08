/**
 * Leivs Python i kommandoene: bin-mappen først i PATH, PYTHON*-variabler som kunne hentet kode andre steder fra fjernes,
 * og pip, matplotlib og __pycache__ er stilt inn. Uten Leivs Python endres ingenting. Codex får den samme PATH og får
 * lese Python-mappen. Hvor linjen om Python står i instruksen, og når.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-python-miljo-")));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
fs.mkdirSync(process.env.LEIV_HJEM, { recursive: true });
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { medPython } = await import("../src/python/miljo.ts");
const { lesAktivPython, pythonMappe } = await import("../src/python/installasjon.ts");
const { codexProsessmiljo, codexPython } = await import("../src/leverandorer/ekstern.ts");

const BIN = "/Users/kari/.leiv/python/3.13.18-20261201-1/bin";

test("uten Leivs Python endres ingenting", () => {
  const env = { PATH: "/usr/bin:/bin", PYTHONPATH: "/annet" };
  assert.equal(medPython(env, null), env);
  assert.deepEqual(env, { PATH: "/usr/bin:/bin", PYTHONPATH: "/annet" });
});

test("med Leivs Python: først i PATH, ingen PYTHONHOME, PYTHONPATH eller PYTHONSTARTUP, og faste innstillinger", () => {
  const env = {
    PATH: `/opt/homebrew/bin:${BIN}:/usr/bin`,
    PYTHONHOME: "/x",
    PYTHONPATH: "/y",
    PYTHONSTARTUP: "/z.py",
    PYTHONUSERBASE: "/u",
    LANG: "nb_NO.UTF-8",
  };
  const ut = medPython(env, { bin: BIN }, "darwin");
  assert.equal(ut.PATH, `${BIN}:/opt/homebrew/bin:/usr/bin`);
  for (const n of ["PYTHONHOME", "PYTHONPATH", "PYTHONSTARTUP", "PYTHONUSERBASE"]) assert.equal(ut[n], undefined, n);
  assert.equal(ut.PYTHONNOUSERSITE, "1");
  assert.equal(ut.PYTHONDONTWRITEBYTECODE, "1");
  assert.equal(ut.MPLBACKEND, "Agg");
  assert.equal(ut.PIP_NO_INDEX, "1");
  assert.equal(ut.LANG, "nb_NO.UTF-8");
  assert.equal(env.PYTHONPATH, "/y", "originalen endres ikke");
  // Uten PATH fra før.
  assert.equal(medPython({}, { bin: BIN }, "darwin").PATH, BIN);
  // Windows: Path med annen skrivemåte og ; som skille.
  const win = medPython({ Path: "C:\\Windows", PythonPath: "C:\\x" }, { bin: "C:\\leiv\\python" }, "win32");
  assert.equal(win.Path, "C:\\leiv\\python;C:\\Windows");
  assert.equal(win.PythonPath, undefined);
});

test("Codex: Leivs Python først i PATH, og mappen er med blant det Codex får lese", () => {
  const koblinger = { servere: {}, codexMiljo: {} } as never;
  const uten = codexProsessmiljo({}, koblinger);
  assert.equal(uten.PIP_NO_INDEX, undefined);
  assert.equal(codexPython(), null);
  // Installert Python (falsk programfil).
  const id = "3.13.18-20261201-1";
  const bin = path.join(pythonMappe(), id, "bin");
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, process.platform === "win32" ? "python.exe" : "python3"), "");
  fs.writeFileSync(path.join(pythonMappe(), "aktiv.json"), JSON.stringify({ id, versjon: "3.13.18", pakker: { numpy: "2.5.5" } }));
  try {
    assert.equal(lesAktivPython()?.id, id);
    const py = codexPython()!;
    assert.equal(py.mappe, fs.realpathSync(path.join(pythonMappe(), id)));
    assert.equal(py.bin, path.join(py.mappe, "bin"));
    const med = codexProsessmiljo({}, koblinger, undefined, undefined, false, py);
    const nokkel = Object.keys(med).find((k) => k.toUpperCase() === "PATH")!;
    assert.equal(med[nokkel]!.split(path.delimiter)[0], py.bin);
    assert.equal(med.PIP_NO_INDEX, "1");
    // Kilden: mappen legges til lesbare ved siden av codexLesbareMapper, og TMPDIR og MPLCONFIGDIR peker til turens mappe.
    const kilde = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "leverandorer", "ekstern.ts"), "utf8");
    assert.match(kilde, /lesbare: \[\.\.\.codexLesbareMapper\(program\.sti\), \.\.\.\(python \? \[python\.mappe\] : \[\]\)\]/);
    assert.match(kilde, /TMPDIR: tmp, \.\.\.\(python \? \{ MPLCONFIGDIR: tmp \} : \{\}\)/);
  } finally {
    fs.rmSync(pythonMappe(), { recursive: true, force: true });
  }
  // aktiv.json uten programfila, eller med en id som ikke er gyldig, gjelder ikke.
  fs.mkdirSync(pythonMappe(), { recursive: true });
  fs.writeFileSync(path.join(pythonMappe(), "aktiv.json"), JSON.stringify({ id: "../../annet", versjon: "3.13.18" }));
  assert.equal(lesAktivPython(), null);
  fs.writeFileSync(path.join(pythonMappe(), "aktiv.json"), JSON.stringify({ id, versjon: "3.13.18" }));
  assert.equal(lesAktivPython(), null);
});

test("kjor_kommando: PATH og miljø fra medPython, også i planlagte oppgaver, og en egen midlertidig mappe per kommando", () => {
  const kilde = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "agent", "verktoy.ts"), "utf8");
  const kjor = kilde.slice(kilde.indexOf("async function kjorSkall("), kilde.indexOf("/** Leivs og Claude Codes verktøy som endrer filer"));
  // Planlagte oppgaver og vanlige samtaler går gjennom den samme linjen.
  assert.match(kjor, /const grunnmiljo = planlagt \? kommandomiljo\(\{ PATH: process\.env\.PATH, LANG: process\.env\.LANG \}, \[\], false\) : kommandomiljo\(\);\n\s+const env = medPython\(grunnmiljo, pythonmappe \? \{ bin: path\.join\(pythonmappe, "bin"\) \} : null\);/);
  assert.match(kjor, /isolertSkall\(kommando, cwd, process\.platform, rotmapper\(\)\.agentmapper, \{ python: pythonmappe, tmp \}\)/);
  assert.match(kjor, /env\.TMPDIR = tmp;/);
  // Den midlertidige mappen slettes når kommandoen er ferdig, også når den ikke startet.
  assert.equal((kjor.match(/ryddTmp\(\);/g) ?? []).length, 2);
});
