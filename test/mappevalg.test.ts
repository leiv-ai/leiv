/**
 * Mappevelgeren: systemmapper som Library vises ikke, og en ny samtale starter i mappen brukeren sist valgte, ikke
 * i ~/Leiv.
 * - Skjulte mapper (punktum), Library i hjemmemappen på Mac, AppData og de gamle snarveiene på Windows og systemmappene
 *   øverst på disken skjules, med mindre «Vis skjulte mapper» er krysset av.
 * - Mappen brukeren valgte, huskes og brukes som start når den fortsatt finnes.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-mappevalg-"));
process.env.LEIV_HJEM = path.join(hjem, "data");
process.env.HOME = hjem;
process.env.USERPROFILE = hjem;
process.env.LEIV_INGEN_SKALLMILJO = "1";

const { erSkjultMappe, listMapper, sistBrukteMappe, huskMappe, opprettLeivmappe, kanApneArbeidsmappe } = await import("../src/mappevalg.ts");

after(() => fs.rmSync(hjem, { recursive: true, force: true }));

test("opprettelse gir bare en ny undermappe og lar eksisterende innhold ligge", () => {
  const dokumenter = fs.mkdtempSync(path.join(hjem, "Testdokumenter-"));
  const sti = path.join(dokumenter, "Leiv");
  assert.equal(fs.existsSync(sti), false);
  assert.equal(opprettLeivmappe(dokumenter), sti);
  assert.equal(kanApneArbeidsmappe(sti), true);
  const fil = path.join(sti, "behold.txt");
  fs.writeFileSync(fil, "Behold");
  assert.throws(() => opprettLeivmappe(dokumenter), /finnes allerede/);
  assert.equal(fs.readFileSync(fil, "utf8"), "Behold");
  assert.equal(kanApneArbeidsmappe(fil), false);
  assert.throws(() => opprettLeivmappe(fil), /får ikke opprette/);
  assert.throws(() => opprettLeivmappe("Dokumenter"), /Velg mappen/);
  assert.throws(() => opprettLeivmappe(path.join(dokumenter, "borte")), /får ikke opprette/);
  assert.deepEqual(fs.readdirSync(dokumenter), ["Leiv"]);
});

test("Mac: Library i hjemmemappen og Unix-mappene øverst er skjult, men ikke Library andre steder", () => {
  const mac = { plattform: "darwin" as const, hjem: "/Users/kari" };
  assert.equal(erSkjultMappe("/Users/kari", "Library", mac), true);
  assert.equal(erSkjultMappe("/Users/kari/", "library", mac), true, "Mac skiller ikke store og små bokstaver");
  assert.equal(erSkjultMappe("/Users/kari", ".config", mac), true);
  for (const synlig of ["Documents", "Desktop", "Leiv", "utvikling"]) assert.equal(erSkjultMappe("/Users/kari", synlig, mac), false, synlig);
  // Et prosjekt kan ha en egen mappe som heter Library.
  assert.equal(erSkjultMappe("/Users/kari/utvikling/spill", "Library", mac), false);
  for (const n of ["usr", "private", "bin", "var"]) assert.equal(erSkjultMappe("/", n, mac), true, n);
  for (const n of ["Users", "Applications", "Volumes", "Library"]) assert.equal(erSkjultMappe("/", n, mac), false, n);
});

test("Windows: AppData og snarveiene i brukermappen og systemmappene på C:\\ er skjult", () => {
  const win = { plattform: "win32" as const, hjem: "C:\\Users\\Kari" };
  for (const n of ["AppData", "appdata", "Application Data", "Local Settings", "Start Menu", ".vscode"]) {
    assert.equal(erSkjultMappe("C:\\Users\\Kari", n, win), true, n);
  }
  for (const n of ["Documents", "Desktop", "OneDrive", "Leiv"]) assert.equal(erSkjultMappe("C:\\Users\\Kari", n, win), false, n);
  for (const n of ["$Recycle.Bin", "$WinREAgent", "System Volume Information", "ProgramData", "Recovery", "Config.Msi"]) {
    assert.equal(erSkjultMappe("C:\\", n, win), true, n);
  }
  for (const n of ["Users", "Program Files", "Windows"]) assert.equal(erSkjultMappe("C:\\", n, win), false, n);
  assert.equal(erSkjultMappe("D:\\Prosjekter", "AppData", win), false, "bare i brukermappen");
});

test("Linux: bare mapper som begynner med punktum", () => {
  const linux = { plattform: "linux" as const, hjem: "/home/kari" };
  assert.equal(erSkjultMappe("/home/kari", ".cache", linux), true);
  assert.equal(erSkjultMappe("/home/kari", "Library", linux), false);
  assert.equal(erSkjultMappe("/", "usr", linux), false);
});

test("listMapper skjuler skjulte mapper, og viser dem med «skjulte»", () => {
  const rot = path.join(hjem, "liste");
  for (const n of ["Dokumenter", ".skjult", "Ærlig", "arkiv"]) fs.mkdirSync(path.join(rot, n), { recursive: true });
  fs.writeFileSync(path.join(rot, "fil.txt"), "");
  assert.deepEqual(listMapper(rot), ["arkiv", "Dokumenter", "Ærlig"]);
  assert.deepEqual(listMapper(rot, true), [".skjult", "arkiv", "Dokumenter", "Ærlig"]);
  assert.throws(() => listMapper(path.join(rot, "finnes-ikke")));
});

test("sist brukte mappe huskes bare når den finnes, og glemmes når den er borte", () => {
  assert.equal(sistBrukteMappe(), undefined);
  const mappe = path.join(hjem, "utvikling", "Leiv", "prosjekt");
  fs.mkdirSync(mappe, { recursive: true });
  assert.equal(huskMappe("relativ/sti"), false);
  assert.equal(huskMappe(path.join(hjem, "finnes-ikke")), false);
  assert.equal(huskMappe(42), false);
  assert.equal(huskMappe(mappe), true);
  assert.equal(sistBrukteMappe(), mappe);
  fs.rmSync(mappe, { recursive: true });
  assert.equal(sistBrukteMappe(), undefined, "en slettet mappe brukes ikke");
});
