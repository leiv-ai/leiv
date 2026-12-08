/**
 * Enkle lesende kommandoer fra Claude Code (src/agent/lesekommando.ts). Alle kommandoer fra Claude Codes Bash får
 * kommandokortet. Når brukeren har godkjent en enkel lesende kommando, ser Leiv etter personopplysninger i det den skriver
 * ut. En kommando er bare enkel når hvert valg står i listen over tillatte valg for programmet. Ukjente valg, forkortede
 * langvalg, samlinger av kortvalg med en ukjent bokstav og langvalg med «=» gjør den ikke enkel, og det samme gjør valg som
 * leses ulikt med GNU (Linux og Git Bash på Windows) og BSD (macOS). Kan ikke Leiv vite hvilke filer en kommando leser,
 * eller hva den skriver ut fra dem, er den ikke enkel.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { lagTesthjem } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("lesekommando-valg");
const { tolkLesekommando, tekstFraLesekommando, lesekommandoFraGrep } = await import("../src/agent/lesekommando.ts");
const { vurderInternGodkjenning } = await import("../src/agent/interngodkjenning.ts");
const { MAKS_LES_FIL } = await import("../src/agent/verktoy.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { nyOkt } = await import("../src/okter.ts");
type Hendelse = import("../src/agent/typer.ts").Hendelse;

/** Et gyldig fødselsnummer for en dato «DDMMÅÅ». */
function lagNummer(dato: string, fra = 100): string {
  for (let i = fra; i < 1000; i++) {
    const d = [...`${dato}${i}`].map(Number);
    const k = (v: number[]) => {
      const r = 11 - (v.reduce((s, x, j) => s + x * d[j]!, 0) % 11);
      return r === 11 ? 0 : r;
    };
    const k1 = k([3, 7, 6, 1, 8, 9, 4, 5, 2]);
    if (k1 === 10) continue;
    d.push(k1);
    const k2 = k([5, 4, 3, 2, 7, 6, 5, 4, 3, 2]);
    if (k2 === 10) continue;
    return `${dato}${i}${k1}${k2}`;
  }
  throw new Error("fant ikke");
}
const FNR = lagNummer("150387");
const a = h.arbeid;

// 12 linjer, fødselsnummeret på linje 3 (ikke blant de siste 10, og ikke i de to første).
const LINJER = Array.from({ length: 12 }, (_, i) => (i === 2 ? `Søker: ${FNR}` : `linje ${i + 1} skoleskyss`));
fs.writeFileSync(path.join(a, "brev.txt"), `${LINJER.join("\n")}\n`);
fs.writeFileSync(path.join(a, "notat.txt"), "Møtet er flyttet til torsdag.\n");
// Fødselsnummeret står på den siste linjen.
fs.writeFileSync(path.join(a, "slutt.txt"), `første linje\nandre linje\nSøker: ${FNR}\n`);
for (const m of ["m1", "m2"]) fs.mkdirSync(path.join(a, m, "under"), { recursive: true });
fs.writeFileSync(path.join(a, "m1", "sak.txt"), `Sak: ${FNR}\n`);
fs.writeFileSync(path.join(a, "m2", "sak.txt"), "Sak: ingen\n");
fs.writeFileSync(path.join(a, "m1", "under", "sak.txt"), `Under: ${FNR}\n`);
fs.writeFileSync(path.join(a, "m2", "under", "sak.txt"), "Under: ingen\n");
fs.writeFileSync(path.join(a, "sak.txt"), "Sak: ingen\n");

oppdaterKonfig((k) => {
  k.arbeidsmappe = a;
  k.modeller = [{ id: "cc", navn: "Claude Haiku 5.5", type: "claude-code", modell: "claude-haiku-5-5" }];
  k.standardModell = "cc";
});

/**
 * En tur i «Spør først» med Claude Code. Alle kort avslås. Med `tillatKommandoer` tillater brukeren kommandokortet fra Bash,
 * og avslår «Sende til sky?».
 */
function lagTur(mappe = a, { tillatKommandoer = false } = {}) {
  const okt = nyOkt({ arbeidsmappe: mappe, tilgang: "spor-forst", modellId: "cc" });
  const kort: { navn: string; beskrivelse: string }[] = [];
  const svar = new Map<string, (godkjent: boolean) => void>();
  const tur = {
    okt,
    arbeidsmappe: mappe,
    signal: new AbortController().signal,
    emit: (e: Hendelse) => {
      if (e.type !== "godkjenning") return;
      kort.push({ navn: e.navn, beskrivelse: e.beskrivelse });
      svar.get(e.id)?.(tillatKommandoer && e.navn === "Bash");
    },
    vent: (id: string) => new Promise<boolean>((r) => svar.set(id, r)),
  };
  const bash = (command: string) => vurderInternGodkjenning({ okt: okt.id, navn: "Bash", input: { command } }, tur);
  const grep = (input: Record<string, unknown>) => vurderInternGodkjenning({ okt: okt.id, navn: "Grep", input }, tur);
  return { kort, bash, grep };
}

const enkel = (k: string) => tolkLesekommando(k) !== null;

/* ---------- Valgene ---------- */

test("vanlige lesende kommandoer med kjente valg er fortsatt enkle", () => {
  for (const k of [
    "cat brev.txt", "cat -n brev.txt", "cat -ns brev.txt", "cat --number brev.txt", "cat -A brev.txt",
    "head brev.txt", "head -n 5 brev.txt", "head -n5 brev.txt", "head -5 brev.txt", "head --lines 5 brev.txt", "head -c 100 brev.txt", "head -q -n 2 brev.txt notat.txt",
    "tail brev.txt", "tail -n 3 brev.txt", "tail -3 brev.txt", "tail -n +2 brev.txt", "tail --lines 3 brev.txt",
    "grep skoleskyss brev.txt", "grep -n skoleskyss brev.txt", "grep -rn torsdag .", "grep -rni 'Søker' .", "grep -c x brev.txt", "grep -l x brev.txt",
    "grep -e torsdag -e fredag notat.txt", "grep -A 2 -B1 navn brev.txt", "grep -C3 navn brev.txt", "grep --ignore-case navn brev.txt",
    "grep --regexp navn brev.txt", "grep --after-context 2 navn brev.txt", "grep -r --include '*.txt' torsdag .", "grep -- -x brev.txt",
    "grep -E 'torsdag|fredag' notat.txt", "egrep 'a|b' notat.txt", "fgrep a.b notat.txt", "grep -rn skoleskyss . 2>/dev/null | head -20",
    "sed -n '1,20p' brev.txt", "sed -n '5p' brev.txt", "sed -n '$p' brev.txt", "sed -n '3,$p' brev.txt",
    "sort brev.txt", "sort -n brev.txt", "sort -rn brev.txt", "sort -k 2 brev.txt", "sort -t , -k2,2n brev.txt", "sort -u brev.txt", "sort --reverse brev.txt",
    "uniq brev.txt", "uniq -c brev.txt", "sort brev.txt | uniq -c | sort -rn", "cut -d , -f 1 brev.txt", "cut -f1,3 brev.txt", "cut -c 1-5 brev.txt",
    "nl brev.txt", "nl -ba brev.txt", "diff brev.txt notat.txt", "diff -u brev.txt notat.txt", "diff -q brev.txt notat.txt", "diff -U 3 brev.txt notat.txt",
    "ls", "ls -la", "ls -lah saker", "ls -R", "ls --all", "wc -l brev.txt", "wc -lw brev.txt notat.txt", "du -sh .", "du -d 1 .", "file brev.txt",
    "stat brev.txt", "stat -c %s brev.txt", "pwd", "echo hei", "basename a/b.txt", "dirname a/b.txt", "realpath brev.txt", "cat brev.txt | tr a-z A-Z",
    "find . -name '*.txt'", "find . -type f", "find . -maxdepth 2 -type d", "find . -type f -name '*.md' -mtime -7", "find . -size +1M", "find saker -iname x -o -iname y",
  ]) {
    assert.ok(enkel(k), k);
  }
});

test("forkortede langvalg gir kort (GNU godtar forkortelser, og de kan bety noe annet)", () => {
  for (const k of [
    "sort --compress sh brev.txt", "sort -r --compress x brev.txt", "sort --comp sh brev.txt", "sort --out x brev.txt", "sort --outp x brev.txt",
    "sort --files0 navn.txt", "sort --temp /tmp brev.txt", "sort --rev brev.txt", "sort --numeric brev.txt",
    "diff --rec m1 m2", "diff --recur m1 m2", "diff --new m1 m2", "diff --to m1 m2", "diff --from m1 m2",
    "tail --fol brev.txt", "tail --foll brev.txt", "tail --ret brev.txt", "tail --pi 1 brev.txt", "head --line 5 brev.txt", "head --byt 5 brev.txt",
    "grep --rec x .", "grep --fil monstre.txt brev.txt", "grep --deref x .", "grep --perl x brev.txt", "grep --ignore x brev.txt", "grep --cont 3 x brev.txt",
    "wc --files0 navn.txt", "du --files0 navn.txt", "cat --num brev.txt", "ls --recur", "uniq --cou brev.txt", "cut --field 1 brev.txt",
  ]) {
    assert.equal(tolkLesekommando(k), null, k);
  }
});

test("langvalg med «=» gir kort når navnet foran «=» ikke står helt i listen, eller verdien ikke passer", () => {
  for (const k of [
    "sort --compress=sh brev.txt", "sort -r --compress=x brev.txt", "sort --compress-program=sh brev.txt", "sort --out=x brev.txt", "sort --output=ut.txt brev.txt",
    "sort --files0=navn.txt", "sort --files0-from=navn.txt", "sort --ke=2 brev.txt", "sort --key=x brev.txt",
    "diff --rec=x m1 m2", "diff --unified=3 brev.txt notat.txt", "head --li=5 brev.txt", "head --lines=-5 brev.txt", "tail --lines= brev.txt", "tail --pid=1 brev.txt",
    "grep --reg=x brev.txt", "grep --context=x y brev.txt", "grep --inc=x.txt -r y .", "grep --color=always x brev.txt", "grep --directories=rec x .",
    "wc --files0-from=navn.txt", "du --max-depth=1 .", "cut --delimiter=ab -f1 brev.txt", "ls --color=always", "ls --sort=size", "cat --number=1 brev.txt",
  ]) {
    assert.equal(tolkLesekommando(k), null, k);
  }
  // Valg der verdien er valgfri, går bare med «=»: uten blir det neste ordet et filnavn.
  for (const k of ["grep --color x brev.txt", "grep --color never x brev.txt", "ls --color", "ls --color auto", "grep --context 3 x brev.txt"]) {
    assert.equal(tolkLesekommando(k), null, k);
  }
});

test("langvalg med «=» går når navnet står helt i listen, og verdien sjekkes", () => {
  for (const k of [
    "head --lines=5 brev.txt", "tail --lines=5 brev.txt", "tail --lines=+2 brev.txt", "grep --color=never x brev.txt", "grep --color=auto x brev.txt",
    "ls --color=auto", "ls -la --color=never", "grep --include='*.txt' -r y .", "grep --exclude='*.log' -r y .", "grep --regexp=x brev.txt",
    "grep --context=3 x brev.txt", "sort --key=2 brev.txt", "sort --field-separator=, brev.txt", "cut --delimiter=, -f1 brev.txt", "grep --directories=recurse x .",
  ]) {
    assert.ok(enkel(k), k);
  }
  assert.deepEqual(tolkLesekommando("head --lines=5 brev.txt")!.lesninger, [{ sti: "brev.txt", hvordan: "forste", linjer: 5 }]);
  assert.deepEqual(tolkLesekommando("tail --lines=+2 brev.txt")!.lesninger, [{ sti: "brev.txt", hvordan: "fra", linje: 2 }]);
  // Verdien står blant ordene Leiv sjekker, også etter «=».
  assert.ok(tolkLesekommando("grep -r --exclude-dir=/etc x .")!.ord.includes("/etc"));
});

test("grep: --include og --exclude etter filene går, og ordene sjekkes også som filer", () => {
  for (const k of [`grep -rn foo --include="*.ts" .`, `grep --include="*.ts" -rn foo .`, `grep -rn foo . --include "*.ts"`, `grep -rn foo . --include="*.ts"`, "grep -rn foo . --exclude-dir node_modules"]) {
    assert.ok(enkel(k), k);
  }
  // Med POSIXLY_CORRECT leser grep ordene etter en fil som filnavn.
  const les = tolkLesekommando(`grep -rn foo . --include "*.ts"`)!;
  assert.deepEqual(les.lesninger.map((l) => l.sti), [".", "--include", "*.ts"]);
  // Andre valg etter en fil gir fortsatt kort.
  for (const k of ["grep -rn foo . -i", "grep -rn foo . --ignore-case", "grep -rn foo . --include=x --rec", "grep foo brev.txt --regexp x"]) {
    assert.equal(tolkLesekommando(k), null, k);
  }
});

test("ukjente valg og samlinger av kortvalg med en ukjent bokstav gir kort", () => {
  for (const k of [
    "sort -o ut.txt brev.txt", "sort -ro ut.txt brev.txt", "sort -nro ut.txt brev.txt", "sort -T /tmp brev.txt", "sort -S 1 brev.txt", "sort -S1 brev.txt",
    "sort --parallel 2 brev.txt", "sort --random-source brev.txt brev.txt", "sort --batch-size 2 brev.txt", "sort --debug brev.txt",
    "diff -r m1 m2", "diff -ur m1 m2", "diff -N a b", "diff -x '*.o' a b", "diff -X liste a b", "diff -S a m1 m2", "diff -e a b", "diff -D X a b",
    "tail -f brev.txt", "tail -F brev.txt", "tail -nf 3 brev.txt", "tail -s 1 brev.txt", "tail -z brev.txt", "head -z brev.txt", "head -x brev.txt",
    "grep -f monstre.txt brev.txt", "grep -R x .", "grep -P x brev.txt", "grep -z x brev.txt", "grep -a x brev.txt", "grep -U x brev.txt", "grep -y x brev.txt",
    "grep -T x brev.txt", "grep -rnf monstre.txt .", "grep -X x brev.txt", "grep --label x brev.txt", "grep --line-buffered x brev.txt",
    "cat -l brev.txt", "cat -x brev.txt", "uniq -z brev.txt", "cut -w brev.txt", "nl -s x brev.txt", "nl -b pFødsel brev.txt", "wc -x brev.txt",
    "ls -I x", "du -L .", "du -X liste .", "file -f navn.txt", "file -m magi brev.txt", "file -z brev.txt", "realpath --relative-to . x", "echo -x hei",
    "find . -exec cat {} +", "find . -delete", "find . -fprint ut.txt", "find . -fls ut.txt", "find . -fprintf ut.txt %p", "find -L .", "find . -follow",
    "find . -files0-from navn.txt", "find . -printf %p", "find . -ok cat", "find . -execdir cat", "find . -regex x", "find . -newerXY x",
  ]) {
    assert.equal(tolkLesekommando(k), null, k);
  }
});

test("verdiene til valgene må se ut som det valget venter", () => {
  for (const k of [
    "head -n -5 brev.txt", "head -n 5k brev.txt", "head -n x brev.txt", "head -n", "tail -n abc brev.txt", "head -c -5 brev.txt",
    "grep -A x navn brev.txt", "grep -m x navn brev.txt", "grep -d skip2 x .", "grep -D recurse x brev.txt", "grep -e",
    "sort -k 'x;y' brev.txt", "sort -t ab brev.txt", "sort -k", "cut -f a brev.txt", "cut -d ab -f1 brev.txt", "uniq -f x brev.txt",
    "diff -U x a b", "du -d x .", "nl -b x brev.txt", "find . -type q", "find . -maxdepth x", "find . -name", "find . -mtime soon",
  ]) {
    assert.equal(tolkLesekommando(k), null, k);
  }
});

/* ---------- Plattformene ---------- */

test("GNU: gamle valg med «+» og tall som valg gir kort", () => {
  // tail +2 skriver ut fra linje 2 med GNU coreutils (ikke de siste 10 linjene).
  for (const k of ["tail +2 brev.txt", "tail +2", "head +2 brev.txt", "sort +1 brev.txt", "sort +1 -2 brev.txt", "uniq +1 brev.txt", "diff +a b"]) {
    assert.equal(tolkLesekommando(k), null, k);
  }
  // grep -5 er fem linjer før og etter hvert treff med GNU og BSD. tail -5f følger fila.
  for (const k of ["grep -5 navn brev.txt", "grep -rn5 navn .", "tail -5f brev.txt", "tail -5c brev.txt", "head -5c brev.txt"]) {
    assert.equal(tolkLesekommando(k), null, k);
  }
});

test("BSD og macOS: valg etter en fil, valg som betyr noe annet der, og valgfrie verdier gir kort", () => {
  // macOS slutter å lese valg ved første fil: «-n» blir da et filnavn som Leiv ikke har lest.
  for (const k of ["cat brev.txt -n", "head brev.txt -n 5", "grep navn brev.txt -i", "sort brev.txt -r", "ls saker -la", "wc brev.txt -l", "diff a b -u"]) {
    assert.equal(tolkLesekommando(k), null, k);
  }
  // tail -r skriver ut hele fila baklengs på macOS. grep -Z, -J og -O betyr noe annet der.
  for (const k of ["tail -r brev.txt", "grep -Z x brev.txt", "grep -J x brev.txt", "grep -O x .", "grep -S x .", "grep -p x .", "cat -l brev.txt", "find -E . -regex x", "find -x .", "find -s ."]) {
    assert.equal(tolkLesekommando(k), null, k);
  }
  // grep -C og --context har valgfri verdi på macOS: «-C 3 navn brev.txt» søker der etter «3» i «navn» og «brev.txt», med to
  // linjer rundt. Leiv sjekker begge lesningene. «--context 3» gir kort.
  const c3 = tolkLesekommando("grep -C 3 navn brev.txt")!;
  assert.deepEqual(c3.lesninger.map((l) => l.sti), ["brev.txt", "navn"]);
  const treff = c3.lesninger[0] as Extract<NonNullable<typeof c3>["lesninger"][number], { hvordan: "treff" }>;
  assert.ok(treff.monster!.test("navn") && treff.monster!.test("rom 3"));
  assert.equal(treff.foran, 3);
  assert.deepEqual(tolkLesekommando("grep -C 1 -e navn brev.txt")!.lesninger.map((l) => [l.sti, (l as typeof treff).foran]), [["brev.txt", 2], ["1", 2]]);
  for (const k of ["grep -n -C 2 navn brev.txt", "grep -rC 3 navn .", "grep -C3 navn brev.txt"]) assert.ok(enkel(k), k);
  assert.deepEqual(tolkLesekommando("grep -C3 navn brev.txt")!.lesninger.map((l) => l.sti), ["brev.txt"]);
  assert.equal(tolkLesekommando("grep --context 3 navn brev.txt"), null);
  // Samme betydning med GNU og BSD.
  for (const k of ["stat -f %z brev.txt", "stat -L brev.txt", "ls -lG", "du -d 1 .", "sort -R brev.txt", "cat -e brev.txt", "cat -t brev.txt", "cat -v brev.txt"]) {
    assert.ok(enkel(k), k);
  }
});

test("Windows: stier med omvendt skråstrek og programmer fra Windows gir kort", () => {
  // Omvendt skråstrek er et spesialtegn i skallet (Git Bash).
  for (const k of ["cat saker\\sak1.txt", "type brev.txt", "findstr navn brev.txt", "more brev.txt", "fc brev.txt notat.txt", "powershell Get-Content brev.txt", "cmd /c type brev.txt"]) {
    assert.equal(tolkLesekommando(k), null, k);
  }
  // find kan være FIND.EXE fra Windows, som søker etter tekst i anførselstegn i filene.
  for (const k of [`find '"Søker"' brev.txt`, `find . -name '"x"'`, `find '"Søker"' brev.txt -name x`]) {
    assert.equal(tolkLesekommando(k), null, k);
  }
  // sort.exe fra Windows: «/o fil» skriver. Ordet «/o» står blant ordene Leiv sjekker.
  const sortWin = tolkLesekommando("sort /o ut.txt brev.txt");
  assert.ok(sortWin && sortWin.ord.includes("/o"));
});

test("ordene som ikke er valg, og verdiene til valgene, sjekkes som stier", () => {
  assert.deepEqual(tolkLesekommando("head -n 5 brev.txt")!.ord, ["brev.txt", "5"]);
  assert.deepEqual(tolkLesekommando("grep -e navn -r --exclude-dir /etc .")!.ord, ["navn", ".", "/etc"]);
  assert.deepEqual(tolkLesekommando("find . -newer /etc/passwd")!.ord, [".", "/etc/passwd"]);
  // Et skilletegn (cut -d, sort -t) leser ingenting, og sjekkes ikke som sti.
  assert.deepEqual(tolkLesekommando("sort -t / -k 2 brev.txt")!.ord, ["brev.txt", "2"]);
  assert.deepEqual(tolkLesekommando("cut -d/ -f2 brev.txt")!.ord, ["brev.txt", "2"]);
  assert.deepEqual(tolkLesekommando("cut --delimiter=/ -f2 brev.txt")!.ord, ["brev.txt", "2"]);
  assert.deepEqual(tolkLesekommando("sort --field-separator=/ brev.txt")!.ord, ["brev.txt"]);
  // Program som heter det samme som en egenskap på objekter i JavaScript.
  for (const k of ["constructor x", "toString x", "__proto__ x", "hasOwnProperty x"]) assert.equal(tolkLesekommando(k), null, k);
});

/* ---------- Det Leiv leser på forhånd ---------- */

const tekst = (k: string) => {
  const l = tekstFraLesekommando(tolkLesekommando(k)!, a);
  return l === undefined ? undefined : l.map((x) => x.tekst).join("\n");
};

test("sed -n '$p' sjekker den siste linjen, og sed med flere filer gir kort", () => {
  assert.ok(tekst("sed -n '$p' slutt.txt")?.includes(FNR));
  assert.ok(tekst("sed -n '$,1p' slutt.txt")?.includes(FNR));
  assert.equal(tekst("sed -n '1,2p' slutt.txt")?.includes(FNR), false);
  // Er den andre linjen før den første, skriver sed ut den første.
  assert.ok(tekst("sed -n '3,1p' slutt.txt")?.includes(FNR));
  assert.ok(tekst("sed -n '3,2p' brev.txt")?.includes(FNR));
  // sed teller linjene i alle filene etter hverandre.
  assert.equal(tolkLesekommando("sed -n '10,20p' notat.txt brev.txt"), null);
});

test("en mappe der programmet ikke søker i undermapper, gir kort: Leiv vet ikke hvilke filer som leses", () => {
  // diff mappe1 mappe2 sammenligner filene i mappene.
  assert.equal(tekst("diff m1 m2"), undefined);
  assert.equal(tekst("diff sak.txt m1"), undefined);
  assert.equal(tekst("cat m1"), undefined);
  assert.equal(tekst("grep x m1"), undefined);
  // grep -r leser mappene selv.
  assert.ok(tekst("grep -rn Under m1")?.includes(FNR));
  // Bare navn: ingen lesing.
  assert.equal(tekst("ls m1"), "");
});

test("noe som verken er en fil eller en mappe, gir kort", { skip: process.platform === "win32" ? "navngitte rør finnes ikke slik på Windows" : false }, () => {
  const ror = path.join(a, "ror");
  const r = spawnSync("mkfifo", [ror]);
  if (r.status !== 0) return;
  try {
    assert.equal(tekst("cat ror"), undefined);
    assert.equal(tekst("grep -r x ."), undefined);
  } finally {
    fs.rmSync(ror);
  }
});

test("linjer lenger ut i en stor fil enn Leiv leser, gir kort", { timeout: 120_000 }, () => {
  const fil = path.join(a, "stor.txt");
  const fd = fs.openSync(fil, "w");
  const bit = `${"x".repeat(99)}\n`.repeat(10_000);
  for (let i = 0; i * bit.length <= MAKS_LES_FIL; i++) fs.writeSync(fd, bit);
  fs.writeSync(fd, `Søker: ${FNR}\n`);
  fs.closeSync(fd);
  try {
    assert.ok(fs.statSync(fil).size > MAKS_LES_FIL);
    assert.equal(tekst("cat stor.txt"), undefined);
    assert.equal(tekst("grep -n Søker stor.txt"), undefined);
    assert.equal(tekst("sed -n '1,$p' stor.txt"), undefined);
    assert.equal(tekst("tail -n +2 stor.txt"), undefined);
    // De første og siste linjene ligger innenfor det Leiv leser.
    assert.equal(tekst("head -n 3 stor.txt")?.split("\n").length, 3);
    assert.ok(tekst("tail -n 1 stor.txt")?.includes(FNR));
  } finally {
    fs.rmSync(fil);
  }
});

test("Claude Codes Grep med multiline sjekker hele filene", () => {
  const les = lesekommandoFraGrep({ pattern: "Søker", path: "slutt.txt", output_mode: "content", multiline: true });
  assert.equal((les.lesninger[0] as { monster: unknown }).monster, null);
  const vanlig = lesekommandoFraGrep({ pattern: "Søker", path: "slutt.txt", output_mode: "content" });
  assert.ok((vanlig.lesninger[0] as { monster: unknown }).monster instanceof RegExp);
});

/* ---------- Godkjenningen ---------- */

test("forkortede og ukjente valg får kommandokortet, og ingenting kjøres når brukeren avslår", async () => {
  for (const k of ["sort --compress=x brev.txt", "sort --out=kopi.txt brev.txt", "sort --files0=navn.txt", "diff --rec m1 m2", "diff m1 m2", "tail +2 brev.txt", "grep -5 Søker brev.txt"]) {
    const t = lagTur();
    const r = await t.bash(k);
    assert.equal(r.godkjent, false, k);
    assert.deepEqual(t.kort.map((x) => x.navn), ["Bash"], k);
    assert.equal(t.kort[0]!.beskrivelse, `Kjøre kommandoen: ${k}`);
  }
  assert.equal(fs.existsSync(path.join(a, "kopi.txt")), false);
});

test("vanlige lesende kommandoer uten personopplysninger får bare kommandokortet", async () => {
  const k = ["cat notat.txt", "head -n 2 brev.txt", "sort -rn notat.txt", "diff -u notat.txt sak.txt", "grep -rn torsdag .", "ls -la m1", "find . -name '*.txt'"];
  const t = lagTur(a, { tillatKommandoer: true });
  for (const kommando of k) assert.deepEqual(await t.bash(kommando), { godkjent: true }, kommando);
  assert.deepEqual(t.kort.map((x) => x.beskrivelse), k.map((kommando) => `Kjøre kommandoen: ${kommando}`));
  // Avslår brukeren kortet, kjøres ingenting, og Leiv leser ikke fila.
  const u = lagTur();
  assert.equal((await u.bash("cat notat.txt")).godkjent, false);
  assert.deepEqual(u.kort.map((x) => x.navn), ["Bash"]);
});

test("Claude Codes Grep i arbeidsmappen får kort når Leiv ikke kan vite hva søket skriver ut", async () => {
  const ror = path.join(a, "m2", "ror");
  if (process.platform === "win32" || spawnSync("mkfifo", [ror]).status !== 0) return;
  try {
    const t = lagTur();
    const r = await t.grep({ pattern: "Sak", path: a, output_mode: "content" });
    assert.equal(r.godkjent, false);
    assert.deepEqual(t.kort.map((x) => x.navn), ["Grep"]);
    assert.match(t.kort[0]!.beskrivelse, /^Søke etter «Sak» i /);
    // Bare filnavn: ingenting å sjekke, og ingen kort.
    const u = lagTur();
    assert.deepEqual(await u.grep({ pattern: "Sak", path: a, output_mode: "files_with_matches" }), { godkjent: true });
    assert.deepEqual(u.kort, []);
  } finally {
    fs.rmSync(ror);
  }
});

test("kommandoer som leser noe annet enn det Leiv sjekker, får et kort, og ingenting kjøres når det avslås", async () => {
  const utenfor = path.join(path.dirname(a), "utenfor");
  fs.mkdirSync(utenfor, { recursive: true });
  fs.writeFileSync(path.join(utenfor, "nokkel.txt"), `PRIVAT ${FNR}\n`);
  fs.mkdirSync(path.join(a, "d"));
  fs.symlinkSync(utenfor, path.join(a, "d", "l"));
  fs.symlinkSync(utenfor, path.join(a, "lenke"));
  fs.writeFileSync(path.join(a, "liste.txt"), `${path.join(utenfor, "nokkel.txt")}\u0000`);
  for (const m of ["2025", "2026"]) fs.mkdirSync(path.join(a, "personal", m), { recursive: true });
  fs.writeFileSync(path.join(a, "personal", "2025", "ansatt.txt"), `Fødselsnummer: ${FNR}\n`);
  fs.writeFileSync(path.join(a, "personal", "2026", "ansatt.txt"), "Fødselsnummer: ukjent\n");
  try {
    const varianter = [
      // file med valg som leser andre filer eller kjører noe.
      "file --compile brev.txt", "file -C -m magi brev.txt", "file -C brev.txt", "file -m magi brev.txt", "file --magic-file magi brev.txt",
      // sort med valg som leser filnavn fra en fil eller kjører et program, også forkortet og med «=».
      "sort --files0=liste.txt", "sort --files0 liste.txt", "sort --files0-from liste.txt", "sort --files0-from=liste.txt", "sort --fil=liste.txt",
      "sort --compress-program sh brev.txt", "sort --compress-program=sh brev.txt", "sort --compress-prog=sh brev.txt", "sort --compress-prog sh brev.txt",
      "sort --comp=sh brev.txt", "sort -r --compress=x brev.txt", "sort -r --compress-program x brev.txt",
      // grep i undermapper med forkortede valg, og gjennom snarveier ut av mappen.
      "grep --rec Søker .", "grep --recursive=x Søker .", "grep --rec=yes Søker .", "grep -r --deref PRIVAT d", "grep -r --dereference-recursive PRIVAT d",
      "grep -R PRIVAT d", "grep -r PRIVAT lenke", "grep -rn PRIVAT lenke/", "cat lenke/nokkel.txt", "grep -r PRIVAT d/l",
      // diff med mapper: Leiv vet ikke hvilke filer som sammenlignes.
      "diff personal/2025 personal/2026", "diff -q personal/2025 personal/2026", "diff personal/2025 personal/2026/ansatt.txt",
      "diff personal/2026/ansatt.txt personal/2025", "diff -u personal/2025 personal/2026/ansatt.txt", "diff m1 m2", "diff --rec m1 m2",
      // tail med «+», sed med den siste linjen, baklengs område og flere filer.
      "tail +2 brev.txt", "tail +3 slutt.txt", "tail -n +3 slutt.txt", "sed -n '$p' slutt.txt", "sed -n '$,1p' slutt.txt", "sed -n '3,1p' slutt.txt",
      "sed -n '1,3p' notat.txt slutt.txt", "sed -n '$p' notat.txt slutt.txt", "sed -n '2p' notat.txt brev.txt",
    ];
    for (const k of varianter) {
      const t = lagTur();
      const r = await t.bash(k);
      assert.equal(r.godkjent, false, k);
      assert.ok(t.kort.length >= 1, `${k}: ingen kort`);
    }
  } finally {
    for (const p of ["d", "lenke", "liste.txt", "personal"]) fs.rmSync(path.join(a, p), { recursive: true, force: true });
    fs.rmSync(utenfor, { recursive: true, force: true });
  }
});

/** Vanlige kommandoer fra Claude Code (de fleste fra regresjonslisten). De er enkle, og får bare kommandokortet i «Spør først». */
const VANLIGE = [
  "ls", "ls -la", "ls -lah", "ls -la src/", "ls -1", "ls -R", "ls -lt", "ls --color=auto", "ls -la --color=never",
  "cat README.md", "cat -n src/a.ts", "cat a.txt b.txt", "head -50 a.txt", "head -n 50 a.txt", "head -n50 a.txt", "head -c 200 a.txt",
  "tail -n 20 a.txt", "tail -20 a.txt", "tail -n +5 a.txt", "head --lines=5 a.txt", "head --lines 5 a.txt",
  "grep -n foo a.txt", "grep -rn foo .", "grep -rn foo src/", `grep -rn "foo" src`, "grep -rni foo src", "grep -rl foo .",
  "grep -c foo a.txt", "grep -i foo a.txt", "grep -E 'a|b' a.txt", "grep -v foo a.txt", "grep -A 3 -B 3 foo a.txt",
  "grep -C 3 foo a.txt", "grep -C3 foo a.txt", "grep -n -C 2 foo a.txt", `grep --include="*.ts" -rn foo .`, `grep -rn foo --include="*.ts" .`,
  `grep -rn --include "*.ts" foo .`, `grep -rn foo . --include "*.ts"`, "grep -rn foo . 2>/dev/null", "grep -o foo a.txt", "grep -w foo a.txt",
  "grep -rh foo .", "grep -rH foo .", "grep -l foo a.txt b.txt", "grep -e foo -e bar a.txt", "grep -F 'a.b' a.txt", "grep -m 5 foo a.txt",
  "grep --color=never foo a.txt", "grep -n foo a.txt | head -20", "grep -rn foo . | head -20", "grep -rn foo . | wc -l",
  `find . -name "*.ts"`, "find . -name '*.ts' -type f", "find . -type f -name '*.md' | head", "find . -maxdepth 2 -type d", "find src -name '*.ts' | wc -l",
  "find . -type f -newer a.txt", "find . -iname '*.pdf'", "find . -name '*.ts' -not -path './node_modules/*'", "find . -type f -size +1M",
  "wc -l a.txt", "wc -l a.txt b.txt", "wc -w a.txt", "sort a.txt", "sort -u a.txt", "sort a.txt | uniq -c", "sort a.txt | uniq -c | sort -rn",
  "sort -t, -k2 a.csv", "sort -t , -k 2 -n a.csv", "sort -k2,2n a.csv", "sort -rn a.txt | head", "cut -d, -f1 a.csv", "cut -d ',' -f 1,3 a.csv",
  "cut -f2 a.tsv", "cut -c1-10 a.txt", "cut -d / -f2 a.txt", "sort -t / -k2 a.txt", "diff a.txt b.txt", "diff -u a.txt b.txt", "diff -q a b",
  "diff --brief a.txt b.txt", "uniq a.txt", "uniq -c a.txt", "nl a.txt", "sed -n '1,50p' a.txt", "sed -n 10p a.txt",
  "sed -n '1,$p' a.txt", "du -sh .", "du -h -d 1 .", "file a.pdf", "file -b a.pdf", "stat a.txt", "pwd", "echo hello",
  "realpath a.txt", "basename /x/a.txt", "dirname a/b.txt", "cat a.txt | head -20", "cat a.txt | tr a-z A-Z", "cat a.txt | wc -l", "head -5 a.csv | cut -d, -f1",
  "head -n 5 a.txt b.txt", "head -q -n 1 a.txt b.txt", "egrep 'a|b' a.txt", "fgrep a.b a.txt",
  "tail --lines=5 a.txt", "grep --color=auto foo a.txt", "ls --color=never", "grep -rn foo . --exclude-dir=node_modules",
];

test("110 vanlige kommandoer fra Claude Code er enkle, og får bare kommandokortet", async () => {
  assert.equal(VANLIGE.length, 110);
  assert.equal(new Set(VANLIGE).size, 110);
  for (const k of VANLIGE) assert.ok(enkel(k), k);
  const mappe = path.join(path.dirname(a), "vanlig");
  for (const m of ["src", "node_modules"]) fs.mkdirSync(path.join(mappe, m), { recursive: true });
  const filer: Record<string, string> = {
    "README.md": "# Prosjekt\n", "a.txt": "foo\nbar\nhallo foo\n", "b.txt": "bar\nfoo\n", "a": "en\n", "b": "to\n", "a.csv": "1,ola,30\n2,kari,41\n",
    "a.tsv": "1\tola\n", "a.pdf": "%PDF-1.4\n", "a.log": "start\n", "src/a.ts": "export const foo = 1;\n", "node_modules/x.ts": "foo\n",
  };
  for (const [navn, innhold] of Object.entries(filer)) fs.writeFileSync(path.join(mappe, navn), innhold);
  try {
    for (const k of VANLIGE) {
      const t = lagTur(mappe, { tillatKommandoer: true });
      const r = await t.bash(k);
      assert.deepEqual(r, { godkjent: true }, k);
      assert.deepEqual(t.kort.map((x) => x.navn), ["Bash"], k);
    }
  } finally {
    fs.rmSync(mappe, { recursive: true, force: true });
  }
});

test("linjeskift fra Windows, U+2028 og UTF-16: det grep og Claude Codes Grep skriver ut, blir sjekket", async () => {
  fs.writeFileSync(path.join(a, "crlf.txt"), `Navn: Ola\r\nSøker: ${FNR}\r\nslutt\r\n`);
  fs.writeFileSync(path.join(a, "cr.txt"), `Søker:\r${FNR}\n`);
  fs.writeFileSync(path.join(a, "ls2028.txt"), `Søker:  ${FNR}\n`);
  fs.writeFileSync(path.join(a, "utf16.txt"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`Navn: Ola\nSøker: ${FNR}\n`, "utf16le")]));
  try {
    for (const k of ["grep -x 'Søker.*' crlf.txt", "grep 'Søker.*$' crlf.txt", "grep '^Søker: .*$' crlf.txt", "grep -x '.*' crlf.txt", "grep -xi 'søker.*' crlf.txt",
      "grep -E 'Søker: [0-9]*$' crlf.txt", "egrep -x 'Søker.*' crlf.txt", "grep 'Søker:.1' cr.txt", "grep -x 'Søker: .*' ls2028.txt", "grep -x 'Søker: [0-9]*' crlf.txt",
      "grep Søker utf16.txt", "cat utf16.txt", "tail -n 1 utf16.txt"]) {
      const tolket = tolkLesekommando(k);
      // Mønstre Leiv ikke kan oversette, gir hele fila.
      assert.ok(tolket, k);
      assert.ok(tekst(k)?.includes(FNR), k);
    }
    for (const input of [
      { pattern: "Søker.*$", path: "crlf.txt", output_mode: "content" },
      { pattern: "^Søker: .*$", path: "crlf.txt", output_mode: "content" },
      { pattern: "Søker:.1", path: "cr.txt", output_mode: "content" },
      { pattern: "Søker", path: "utf16.txt", output_mode: "content" },
      { pattern: "søker", path: "brev.txt", output_mode: "content", "-i": "true" },
    ]) {
      const t = lagTur();
      const r = await t.grep(input);
      assert.equal(r.godkjent, false, JSON.stringify(input));
      assert.ok(t.kort.length >= 1, JSON.stringify(input));
    }
  } finally {
    for (const f of ["crlf.txt", "cr.txt", "ls2028.txt", "utf16.txt"]) fs.rmSync(path.join(a, f));
  }
});

/** En fil som starter med BOM for UTF-16, men der resten er vanlig tekst (eller blandet: en overskrift i UTF-16, så UTF-8). */
function lagBomFiler(mappe: string) {
  fs.writeFileSync(path.join(mappe, "bom-tekst.txt"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`Navn: Ola\nSøker: ${FNR}\n`)]));
  fs.writeFileSync(path.join(mappe, "bom-be-tekst.txt"), Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(`Navn: Ola\nSøker: ${FNR}\n`)]));
  fs.writeFileSync(path.join(mappe, "blandet.txt"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Navn,Dato\r\n", "utf16le"), Buffer.from(`Ola,Søker: ${FNR}\r\n`)]));
  return ["bom-tekst.txt", "bom-be-tekst.txt", "blandet.txt"];
}
const BOM_KOMMANDOER = (f: string) => [`cat ${f}`, `head -2 ${f}`, `head -n 2 ${f}`, `sed -n 2p ${f}`, `sed -n '1,$p' ${f}`, `tail -n 1 ${f}`, `tail -n +2 ${f}`, `grep Søker ${f}`, `grep -n Søker ${f}`];

test("en fil med BOM for UTF-16 sjekkes både som UTF-16 og slik bytene skrives ut", async () => {
  const filer = lagBomFiler(a);
  try {
    for (const f of filer) {
      // I den blandede fila har overskriften NUL-tegn, og grep skriver bare at fila er binær (se testen mot ekte GNU).
      for (const k of BOM_KOMMANDOER(f).filter((k) => !(f === "blandet.txt" && k.startsWith("grep")))) {
        assert.ok(tolkLesekommando(k), k);
        assert.ok(tekst(k)?.includes(FNR), k);
        const t = lagTur();
        const r = await t.bash(k);
        assert.equal(r.godkjent, false, k);
        assert.ok(t.kort.length >= 1, `${k}: ingen kort`);
      }
    }
    // Ekte UTF-16 sjekkes fortsatt som UTF-16, også av Claude Codes Grep.
    fs.writeFileSync(path.join(a, "utf16.txt"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`Navn: Ola\nSøker: ${FNR}\n`, "utf16le")]));
    for (const k of ["cat utf16.txt", "tail -n 1 utf16.txt", "grep Søker utf16.txt"]) assert.ok(tekst(k)?.includes(FNR), k);
    for (const f of ["bom-tekst.txt", "bom-be-tekst.txt", "utf16.txt"]) {
      const t = lagTur();
      const r = await t.grep({ pattern: "Søker", path: f, output_mode: "content" });
      assert.equal(r.godkjent, false, f);
    }
  } finally {
    for (const f of [...filer, "utf16.txt"]) fs.rmSync(path.join(a, f), { force: true });
  }
});

test("grep -r: en fil som leses av flere ord i kommandoen, telles bare én gang mot grensen", async () => {
  const { REKURSIV_GRENSE } = await import("../src/agent/lesekommando.ts");
  const mappe = path.join(path.dirname(a), "telling");
  fs.mkdirSync(path.join(mappe, "nm"), { recursive: true });
  fs.writeFileSync(path.join(mappe, "a.txt"), "foo\n");
  for (let i = 0; i < 6; i++) fs.writeFileSync(path.join(mappe, "nm", `f${i}.txt`), "foo\n");
  const gammel = REKURSIV_GRENSE.filer;
  REKURSIV_GRENSE.filer = 10;
  try {
    for (const k of ["grep -rn foo --exclude-dir nm .", "grep -rn foo . --exclude-dir nm", "grep -rn foo . nm"]) {
      const les = tolkLesekommando(k)!;
      assert.ok(les, k);
      // Sju filer i alt, selv om nm leses både fra «.» og for seg.
      assert.ok(tekstFraLesekommando(les, mappe) !== undefined, k);
    }
    for (let i = 6; i < 12; i++) fs.writeFileSync(path.join(mappe, "nm", `f${i}.txt`), "foo\n");
    assert.equal(tekstFraLesekommando(tolkLesekommando("grep -rn foo .")!, mappe), undefined);
  } finally {
    REKURSIV_GRENSE.filer = gammel;
    fs.rmSync(mappe, { recursive: true, force: true });
  }
});

test("Claude Codes Grep: det største av -A/-B og -C gjelder, også når tallene er tekst", () => {
  // Fødselsnummeret står på linje 3. «linje 5» er treffet, og -C 2 tar med linje 3.
  const sjekk = (input: Record<string, unknown>) => tekstFraLesekommando(lesekommandoFraGrep({ pattern: "linje 5 ", path: "brev.txt", output_mode: "content", ...input }), a)!.map((l) => l.tekst).join("\n");
  assert.equal(sjekk({ "-B": 1 }).includes(FNR), false);
  assert.ok(sjekk({ "-B": 1, "-C": 2 }).includes(FNR));
  assert.ok(sjekk({ "-B": 1, context: 2 }).includes(FNR));
  assert.ok(sjekk({ "-C": "2" }).includes(FNR));
  assert.ok(sjekk({ "-B": "2" }).includes(FNR));
});

/* ---------- Mot ekte GNU coreutils ---------- */

const gnu = (() => {
  if (process.platform === "win32") return false;
  try {
    return /GNU coreutils/.test(execFileSync("sort", ["--version"], { encoding: "utf8" })) && /GNU grep/.test(execFileSync("grep", ["--version"], { encoding: "utf8" }));
  } catch {
    return false;
  }
})();

test("det Leiv sjekker, dekker det kommandoen skriver ut (ekte GNU coreutils og grep)", { skip: gnu ? false : "krever GNU coreutils og GNU grep" }, () => {
  const kommandoer = [
    "cat brev.txt", "cat -n brev.txt", "head -n 2 brev.txt", "head -n 3 brev.txt", "head -3 brev.txt", "head -c 30 brev.txt",
    "tail brev.txt", "tail -n 10 brev.txt", "tail -n 12 brev.txt", "tail -n +2 brev.txt", "tail -n +4 brev.txt", "tail -1 slutt.txt",
    "sed -n '3p' brev.txt", "sed -n '1,2p' brev.txt", "sed -n '$p' slutt.txt", "sed -n '2,$p' slutt.txt",
    "grep skoleskyss brev.txt", "grep -n Søker brev.txt", "grep -A 1 'linje 2' brev.txt", "grep -B1 'linje 4' brev.txt", "grep -C1 'linje 2 ' brev.txt",
    "grep -v skoleskyss brev.txt", "grep -i SØKER brev.txt", "grep -rn Sak m1", "grep -rn Under .", "grep -r -h Sak .", "grep -o '[0-9]*' brev.txt",
    "grep -e Søker -e linje brev.txt", "grep -w Søker brev.txt", "grep -x 'linje 1 skoleskyss' brev.txt", "grep -F 'Søker:' brev.txt", "grep -E 'Søk|Sak' brev.txt",
    "sort brev.txt", "sort -r brev.txt", "uniq brev.txt", "cut -d : -f 2 brev.txt", "cut -c 1-10 brev.txt", "nl brev.txt", "diff brev.txt slutt.txt", "diff -u brev.txt slutt.txt",
    "cat brev.txt | head -n 1", "sort brev.txt | uniq -c", "grep -c Søker brev.txt", "ls -R", "wc -l brev.txt",
    "head --lines=3 brev.txt", "tail --lines=+3 brev.txt", "tail --lines=10 brev.txt", "sed -n '3,1p' brev.txt", "sed -n '3,2p' slutt.txt",
    "grep -C 1 'linje 2 ' brev.txt", "grep -n -C 2 'linje 5 ' brev.txt", "grep --context=1 'linje 4 ' brev.txt", "grep --color=never Søker brev.txt",
    "grep -rn Søker --include=brev.txt .", "grep -rn Søker . --include brev.txt", "grep -rn Søker . --exclude=slutt.txt", "ls --color=auto",
  ];
  for (const k of kommandoer) {
    const les = tolkLesekommando(k);
    assert.ok(les, k);
    const sjekket = tekstFraLesekommando(les, a);
    assert.ok(sjekket !== undefined, k);
    const ut = spawnSync("bash", ["-c", k], { cwd: a, encoding: "utf8" }).stdout;
    if (ut.includes(FNR)) assert.ok(sjekket.some((l) => l.tekst.includes(FNR)), `${k}: skriver ut fødselsnummeret, men Leiv sjekket det ikke`);
  }
  // Kommandoer som skriver ut fødselsnummeret uten at Leiv ville sjekket det, gir kort.
  for (const k of ["tail +2 brev.txt", "grep -2 'linje 2 ' brev.txt", "diff m1 m2", "sed -n '2,4p' notat.txt brev.txt"]) {
    const ut = spawnSync("bash", ["-c", k], { cwd: a, encoding: "utf8" }).stdout;
    assert.ok(ut.includes(FNR), `${k} skriver ut fødselsnummeret`);
    const les = tolkLesekommando(k);
    assert.ok(les === null || tekstFraLesekommando(les, a) === undefined, k);
  }
});

test("filer med BOM: det Leiv sjekker, dekker det kommandoen skriver ut (ekte GNU coreutils og grep)", { skip: gnu ? false : "krever GNU coreutils og GNU grep" }, () => {
  const filer = lagBomFiler(a);
  try {
    for (const f of filer) {
      for (const k of BOM_KOMMANDOER(f)) {
        const les = tolkLesekommando(k);
        assert.ok(les, k);
        const sjekket = tekstFraLesekommando(les, a);
        assert.ok(sjekket !== undefined, k);
        // GNU grep i C-lokalet skriver ut linjen med bytene slik de er.
        for (const LC_ALL of ["C", "C.UTF-8"]) {
          const ut = spawnSync("bash", ["-c", k], { cwd: a, encoding: "utf8", env: { ...process.env, LC_ALL } }).stdout;
          if (ut.includes(FNR)) assert.ok(sjekket.some((l) => l.tekst.includes(FNR)), `${k} (${LC_ALL}): skriver ut fødselsnummeret, men Leiv sjekket det ikke`);
        }
      }
    }
  } finally {
    for (const f of filer) fs.rmSync(path.join(a, f), { force: true });
  }
});

test("et forkortet valg for sort får kommandokortet", async () => {
  const k = "sort --compress=x brev.txt";
  const t = lagTur();
  const r = await t.bash(k);
  assert.equal(r.godkjent, false);
  assert.deepEqual(t.kort.map((x) => x.navn), ["Bash"]);
});

/* ---------- Stier slik operativsystemet løser dem ---------- */

/** «hjem/Dokumenter/prosjekt» med snarveiene «ref -> ..» og «ut -> hjem/Dokumenter», og en fil med fødselsnummer i hjem. */
function lagLenkemappe() {
  const hjem = path.join(path.dirname(a), "lenkehjem");
  const prosjekt = path.join(hjem, "Dokumenter", "prosjekt");
  fs.mkdirSync(path.join(prosjekt, "sub"), { recursive: true });
  fs.mkdirSync(path.join(hjem, ".ssh"));
  fs.writeFileSync(path.join(hjem, ".ssh", "id_ed25519"), "-----BEGIN OPENSSH PRIVATE KEY-----\nTEST\n-----END OPENSSH PRIVATE KEY-----\n");
  fs.writeFileSync(path.join(hjem, "selvangivelse.txt"), `Kari Nordmann ${FNR}\n`);
  fs.writeFileSync(path.join(prosjekt, "brev.txt"), "Hei\n");
  fs.symlinkSync("..", path.join(prosjekt, "ref"));
  fs.symlinkSync(path.join(hjem, "Dokumenter"), path.join(prosjekt, "ut"));
  return { hjem, prosjekt };
}

const utenSnarveier = process.platform === "win32" ? "snarveier og «..» løses annerledes på Windows" : false;

test("«..» etter en snarvei løses slik operativsystemet gjør: snarveien følges først", { skip: utenSnarveier }, async () => {
  const { trygSti } = await import("../src/agent/verktoy.ts");
  const { hjem, prosjekt } = lagLenkemappe();
  try {
    // ref -> .. er Dokumenter, så ref/.. er hjemmemappen, utenfor arbeidsmappen.
    assert.throws(() => trygSti(prosjekt, "ref/../selvangivelse.txt"), /utenfor arbeidsmappen/);
    assert.throws(() => trygSti(prosjekt, "ref/.."), /utenfor arbeidsmappen/);
    assert.throws(() => trygSti(prosjekt, "ut/../selvangivelse.txt"), /utenfor arbeidsmappen/);
    // Uten snarvei foran «..» er stien den samme som før.
    assert.equal(trygSti(prosjekt, "sub/../brev.txt"), path.join(fs.realpathSync(prosjekt), "brev.txt"));
    assert.equal(trygSti(prosjekt, "ny/../brev.txt"), path.join(fs.realpathSync(prosjekt), "brev.txt"));
    // Det Leiv leser på forhånd, er fila kommandoen faktisk leser.
    const lest = tekstFraLesekommando(tolkLesekommando("cat ref/../selvangivelse.txt")!, prosjekt);
    assert.ok(lest?.some((l) => l.tekst.includes(FNR)));
  } finally {
    fs.rmSync(hjem, { recursive: true, force: true });
  }
});

test("et ord med «..», eller som går gjennom en snarvei ut av mappen: Leiv sjekker fila kommandoen faktisk leser", { skip: utenSnarveier }, async () => {
  const { hjem, prosjekt } = lagLenkemappe();
  try {
    for (const k of [
      "cat ref/../selvangivelse.txt", "head -n 3 ref/../selvangivelse.txt", "ls -a ref/..", "grep -rn Kari ref/..", "grep -r -h -A1 PRIVATE ref/..",
      "cat sub/../brev.txt", "cat ref/prosjekt/brev.txt", "cat ut/prosjekt/brev.txt", "grep -r Hei ut/prosjekt", "grep '..' brev.txt",
    ]) {
      const t = lagTur(prosjekt);
      const r = await t.bash(k);
      assert.equal(r.godkjent, false, k);
      assert.deepEqual(t.kort.map((x) => x.navn), ["Bash"], k);
    }
    // Vanlige stier i arbeidsmappen får også bare kommandokortet, også hele stien.
    for (const k of ["cat brev.txt", "cat ./brev.txt", "ls sub", "ls -la", `cat ${path.join(prosjekt, "brev.txt")}`, "grep -rn Hei ."]) {
      const t = lagTur(prosjekt, { tillatKommandoer: true });
      assert.deepEqual(await t.bash(k), { godkjent: true }, k);
      assert.deepEqual(t.kort.map((x) => x.navn), ["Bash"], k);
    }
    // Godkjenner brukeren kommandoen, sjekker Leiv fila den faktisk leser.
    const okt = nyOkt({ arbeidsmappe: prosjekt, tilgang: "spor-forst", modellId: "cc" });
    const kort: string[] = [];
    let svar = 0;
    const tur = {
      okt,
      arbeidsmappe: prosjekt,
      signal: new AbortController().signal,
      emit: (e: Hendelse) => {
        if (e.type === "godkjenning") kort.push(e.navn);
      },
      vent: async () => svar++ === 0,
    };
    const r = await vurderInternGodkjenning({ okt: okt.id, navn: "Bash", input: { command: "cat ref/../selvangivelse.txt" } }, tur);
    assert.equal(r.godkjent, false);
    assert.deepEqual(kort, ["Bash", "personopplysninger"]);
  } finally {
    fs.rmSync(hjem, { recursive: true, force: true });
  }
});

/* ---------- Kontrolltegn og C-lokalet ---------- */

test("ord med linjeskift eller andre kontrolltegn gir kort", async () => {
  for (const k of [
    "grep -F 'Søker\nqqq' brev.txt", "fgrep 'abc\nSøker' brev.txt", "grep -F -e 'abc\nSøker' brev.txt", "grep -e 'abc\nSøker' brev.txt",
    "grep 'abc\nSøker' brev.txt", "grep -F 'Søker\tx' brev.txt", "grep -F 'Søker\u0085x' brev.txt", "cat 'brev.txt\r'",
  ]) {
    assert.equal(tolkLesekommando(k), null, JSON.stringify(k));
    const t = lagTur();
    const r = await t.bash(k);
    assert.equal(r.godkjent, false, JSON.stringify(k));
    assert.deepEqual(t.kort.map((x) => x.navn), ["Bash"], JSON.stringify(k));
  }
});

/** grep-mønstre som treffer «Søker: …» i C-lokalet (byte), men ikke med UTF-8: «ø» er to byte, og ikke en bokstav for -w. */
const C_LOKALE = ["grep -w S brev.txt", "grep -F -w S brev.txt", "grep 'S..ker' brev.txt", "grep -x 'S..ker: .*' brev.txt", "grep -E 'S.{2}ker' brev.txt"];

test("grep: mønsteret sjekkes både slik grep leser det med UTF-8 og i C-lokalet", async () => {
  for (const k of C_LOKALE.filter((k) => !k.includes("{"))) {
    assert.ok(tekst(k)?.includes(FNR), k);
    const t = lagTur(a, { tillatKommandoer: true });
    const r = await t.bash(k);
    assert.equal(r.godkjent, false, k);
    assert.deepEqual(t.kort.map((x) => x.navn), ["Bash", "personopplysninger"], k);
  }
  // I ren ASCII-tekst gir alle lokalene det samme, og bare treffene sjekkes.
  fs.writeFileSync(path.join(a, "ascii.txt"), `linje 1 skoleskyss\nSoker: ${FNR}\n`);
  try {
    for (const k of ["grep -w Q ascii.txt", "grep -w skoleskyss ascii.txt", "grep 'sk..eskyss' ascii.txt", "grep -i SKOLESKYSS ascii.txt"]) {
      assert.equal(tekst(k)?.includes(FNR), false, k);
    }
    assert.ok(tekst("grep -w Soker ascii.txt")?.includes(FNR));
  } finally {
    fs.rmSync(path.join(a, "ascii.txt"));
  }
});

/** En elevliste med et navn der «ı» (uten prikk) står for «i». */
const ELEVLISTE = `Klasse 7B\nElev: Yıldız Aydın ${FNR}\nElev: Per Olsen\n`;

test("grep: når treffene kan avhenge av lokalet eller programmet, sjekkes hele fila", async () => {
  fs.writeFileSync(path.join(a, "elevliste.txt"), ELEVLISTE);
  // Latin-1 der «æ«» står som E6 AB: bytene er ikke gyldig UTF-8.
  fs.writeFileSync(path.join(a, "latin1.txt"), Buffer.concat([Buffer.from("Navn: S"), Buffer.from([0xe6, 0xab]), Buffer.from(`ter fnr ${FNR}\n`)]));
  try {
    for (const k of [
      "grep -i yildiz elevliste.txt", "egrep -i yildiz elevliste.txt", "fgrep -i yildiz elevliste.txt", "grep -i -F 'yildiz aydin' elevliste.txt",
      "grep -i YILDIZ elevliste.txt", "grep -w Y elevliste.txt", "grep 'Y.ld' elevliste.txt", "grep 'S..ter' latin1.txt", "grep -i 'yıldız' elevliste.txt",
    ]) {
      assert.ok(tekst(k)?.includes(FNR), k);
      const t = lagTur(a, { tillatKommandoer: true });
      const r = await t.bash(k);
      assert.equal(r.godkjent, false, k);
      assert.deepEqual(t.kort.map((x) => x.navn), ["Bash", "personopplysninger"], k);
    }
    // Claude Codes Grep med -i: det samme.
    const t = lagTur();
    assert.equal((await t.grep({ pattern: "yildiz", path: "elevliste.txt", output_mode: "content", "-i": true })).godkjent, false);
    assert.deepEqual(t.kort.map((x) => x.navn), ["personopplysninger"]);
    // Vanlige søk etter tekst går fortsatt etter treffene, og uten funn uten kort.
    assert.equal(tekst("grep Olsen elevliste.txt")?.includes(FNR), false);
    const u = lagTur(a, { tillatKommandoer: true });
    for (const k of ["grep Olsen elevliste.txt", "grep -i torsdag notat.txt", "grep -rn -i torsdag m2"]) assert.deepEqual(await u.bash(k), { godkjent: true }, k);
    assert.deepEqual(u.kort.map((x) => x.navn), ["Bash", "Bash", "Bash"]);
  } finally {
    for (const f of ["elevliste.txt", "latin1.txt"]) fs.rmSync(path.join(a, f));
  }
});

test("grep med -i og tegn utenfor ASCII: det Leiv sjekker, dekker det grep skriver ut (ekte GNU grep)", { skip: gnu ? false : "krever GNU coreutils og GNU grep" }, () => {
  fs.writeFileSync(path.join(a, "elevliste.txt"), ELEVLISTE);
  try {
    for (const k of ["grep -i yildiz elevliste.txt", "grep -i AYDIN elevliste.txt", "grep -i -w aydin elevliste.txt", "grep -F -i 'yildiz aydin' elevliste.txt"]) {
      const sjekket = tekst(k);
      for (const LC_ALL of ["C", "C.UTF-8"]) {
        const ut = spawnSync("bash", ["-c", k], { cwd: a, encoding: "utf8", env: { ...process.env, LC_ALL } }).stdout;
        // Bretter grep «ı» til «I» (glibc i et UTF-8-lokale), skriver den ut linjen med nummeret.
        if (ut.includes(FNR)) assert.ok(sjekket?.includes(FNR), `${k} (${LC_ALL}): skriver ut fødselsnummeret, men Leiv sjekket det ikke`);
      }
    }
  } finally {
    fs.rmSync(path.join(a, "elevliste.txt"));
  }
});

test("tekst i UTF-32 med BOM: det cat, grep og Claude Codes Grep skriver ut, blir sjekket", async () => {
  const tabell = `Navn\tFødselsnummer\r\nKari Nordmann\t${FNR}\r\n`;
  const utf32 = (koding: "le" | "be", innhold = tabell) => {
    const tegn = [0xfeff, ...[...innhold].map((t) => t.codePointAt(0)!)];
    const b = Buffer.alloc(tegn.length * 4);
    tegn.forEach((t, i) => (koding === "le" ? b.writeUInt32LE(t, i * 4) : b.writeUInt32BE(t, i * 4)));
    return b;
  };
  fs.writeFileSync(path.join(a, "pasienter-le.txt"), utf32("le"));
  fs.writeFileSync(path.join(a, "pasienter-be.txt"), utf32("be"));
  fs.writeFileSync(path.join(a, "notat32.txt"), utf32("le", "Møtet er flyttet til torsdag.\n"));
  try {
    for (const f of ["pasienter-le.txt", "pasienter-be.txt"]) {
      for (const k of [`grep Kari ${f}`, `grep -n Nordmann ${f}`, `cat ${f}`, `head -n 2 ${f}`, `tail -n 1 ${f}`, `sed -n 2p ${f}`]) {
        assert.ok(tekst(k)?.includes(FNR), k);
        const t = lagTur(a, { tillatKommandoer: true });
        assert.equal((await t.bash(k)).godkjent, false, k);
        assert.deepEqual(t.kort.map((x) => x.navn), ["Bash", "personopplysninger"], k);
      }
      const t = lagTur();
      assert.equal((await t.grep({ pattern: "Kari", path: f, output_mode: "content" })).godkjent, false, f);
    }
    // Uten fødselsnummer, og bare antall: bare kommandokortet.
    const t = lagTur(a, { tillatKommandoer: true });
    for (const k of ["cat notat32.txt", "grep torsdag notat32.txt", "grep -c Kari pasienter-le.txt"]) assert.deepEqual(await t.bash(k), { godkjent: true }, k);
    assert.deepEqual(t.kort.map((x) => x.navn), ["Bash", "Bash", "Bash"]);
  } finally {
    for (const f of ["pasienter-le.txt", "pasienter-be.txt", "notat32.txt"]) fs.rmSync(path.join(a, f));
  }
});

test("grep i C-lokalet og med UTF-8: det Leiv sjekker, dekker det grep skriver ut (ekte GNU grep)", { skip: gnu ? false : "krever GNU coreutils og GNU grep" }, () => {
  for (const k of C_LOKALE) {
    const les = tolkLesekommando(k);
    const sjekket = les && tekstFraLesekommando(les, a);
    for (const LC_ALL of ["C", "C.UTF-8"]) {
      const ut = spawnSync("bash", ["-c", k], { cwd: a, encoding: "utf8", env: { ...process.env, LC_ALL } }).stdout;
      if (ut.includes(FNR)) assert.ok(sjekket === null || sjekket === undefined || sjekket.some((l) => l.tekst.includes(FNR)), `${k} (${LC_ALL}): skriver ut fødselsnummeret, men Leiv sjekket det ikke`);
    }
  }
  // Minst én av dem skriver faktisk ut nummeret i C-lokalet, så testen prøver noe.
  assert.ok(spawnSync("bash", ["-c", "grep -w S brev.txt"], { cwd: a, encoding: "utf8", env: { ...process.env, LC_ALL: "C" } }).stdout.includes(FNR));
});

/* ---------- file ---------- */

/** Filer der `file` skriver ut tekst med fødselsnummeret: kommentaren i en JPEG, navnet i en gzip og tekst i UTF-16. */
function lagMetadatafiler(): string[] {
  const kommentar = Buffer.from(`Pasient Kari Nordmann ${FNR}`);
  const lengde = kommentar.length + 2;
  fs.writeFileSync(
    path.join(a, "skann.jpg"),
    Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xfe, lengde >> 8, lengde & 255]),
      kommentar,
      Buffer.from([0xff, 0xd9]),
    ]),
  );
  // gzip med det opprinnelige filnavnet i hodet (FNAME), og tomt innhold.
  fs.writeFileSync(path.join(a, "arkiv.gz"), Buffer.concat([Buffer.from([0x1f, 0x8b, 8, 8, 0, 0, 0, 0, 0, 3]), Buffer.from(`vedtak_${FNR}.pdf\0`), Buffer.from([3, 0]), Buffer.alloc(8)]));
  // Tekst i UTF-16 inne i en binær fil (som tittelen i et gammelt Office-dokument).
  fs.writeFileSync(path.join(a, "gammel.doc"), Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(64), Buffer.from(`Søker ${FNR}`, "utf16le"), Buffer.alloc(64)]));
  return ["skann.jpg", "arkiv.gz", "gammel.doc"];
}

test("file skriver ut tekst fra inne i fila, og fila sjekkes som når den leses", async () => {
  const filer = lagMetadatafiler();
  try {
    for (const k of ["file skann.jpg", "file -b arkiv.gz", "file gammel.doc", "file skann.jpg arkiv.gz"]) {
      assert.ok(tekst(k)?.includes(FNR), k);
      const t = lagTur(a, { tillatKommandoer: true });
      const r = await t.bash(k);
      assert.equal(r.godkjent, false, k);
      assert.deepEqual(t.kort.map((x) => x.navn), ["Bash", "personopplysninger"], k);
    }
    // Ekte file: skriver den ut fødselsnummeret, har Leiv sjekket det.
    for (const f of filer) {
      const ut = spawnSync("file", [f], { cwd: a, encoding: "utf8" });
      if (ut.status === 0 && ut.stdout.includes(FNR)) assert.ok(tekst(`file ${f}`)?.includes(FNR), f);
    }
    // Filer uten fødselsnummer, og mapper, får bare kommandokortet.
    for (const k of ["file notat.txt", "file m1", "file -b notat.txt"]) {
      const t = lagTur(a, { tillatKommandoer: true });
      assert.deepEqual(await t.bash(k), { godkjent: true }, k);
      assert.deepEqual(t.kort.map((x) => x.navn), ["Bash"], k);
    }
  } finally {
    for (const f of filer) fs.rmSync(path.join(a, f), { force: true });
  }
});

/** En fil i UTF-8 med én linje i Latin-1 (ugyldig UTF-8), som fra et eldre system. Fødselsnummeret står i den første linjen. */
const BLANDET = Buffer.concat([Buffer.from(`Fødselsnummer: ${FNR}\nlinje to\n`), Buffer.from("Notat: Bj"), Buffer.from([0xf8]), Buffer.from("rn\n")]);

test("grep med linjer før og etter treffet: har fila tegn utenfor ASCII, sjekkes hele fila", async () => {
  fs.writeFileSync(path.join(a, "blandet.txt"), BLANDET);
  fs.writeFileSync(path.join(a, "ascii-kontekst.txt"), `Soker: ${FNR}\nlinje to\nlinje tre\nNotat: Bjorn\nslutt\n`);
  try {
    for (const k of ["fgrep -A1 Notat blandet.txt", "egrep -n -A1 Notat blandet.txt", "grep -C1 Notat blandet.txt", "grep -B1 Notat blandet.txt", "grep -A 1 Notat blandet.txt"]) {
      assert.ok(tekst(k)?.includes(FNR), k);
      const t = lagTur(a, { tillatKommandoer: true });
      const r = await t.bash(k);
      assert.equal(r.godkjent, false, k);
      assert.deepEqual(t.kort.map((x) => x.navn), ["Bash", "personopplysninger"], k);
      // Treffene har ikke fødselsnummeret, fila har det: kortet og meldingen sier at det er fila.
      assert.equal(t.kort[1]!.beskrivelse, "Sende treffene fra «blandet.txt» til Anthropic (fila ser ut til å inneholde fødselsnummer)", k);
      assert.match(r.melding!, /^Ikke sendt: «blandet\.txt» ser ut til å inneholde fødselsnummer/, k);
    }
    // «-NUM» (linjer rundt treffet i GNU grep) er ikke en enkel kommando.
    assert.equal(enkel("grep -2 Notat blandet.txt"), false);
    // I ren ASCII-tekst sjekkes fortsatt bare treffene og linjene rundt dem.
    assert.equal(tekst("grep -A1 Notat ascii-kontekst.txt")?.includes(FNR), false);
    assert.equal(tekst("grep -B1 Notat ascii-kontekst.txt")?.includes(FNR), false);
    // Uten linjer rundt treffet: bare treffet.
    assert.equal(tekst("fgrep Notat blandet.txt")?.includes(FNR), false);
    // Står fødselsnummeret i treffene, sier kortet at det er treffene.
    const t = lagTur(a, { tillatKommandoer: true });
    await t.bash("grep Fødselsnummer blandet.txt");
    assert.equal(t.kort[1]!.beskrivelse, "Sende treffene fra «blandet.txt» til Anthropic (ser ut til å inneholde fødselsnummer)");
  } finally {
    for (const f of ["blandet.txt", "ascii-kontekst.txt"]) fs.rmSync(path.join(a, f));
  }
});

test("grep med linjer rundt treffet i en fil med ugyldig UTF-8: det Leiv sjekker, dekker det grep skriver ut (ekte GNU grep)", { skip: gnu ? false : "krever GNU coreutils og GNU grep" }, () => {
  fs.writeFileSync(path.join(a, "blandet.txt"), BLANDET);
  try {
    for (const k of ["grep -A1 Notat blandet.txt", "grep -E -n -A1 Notat blandet.txt", "grep -F -C1 Notat blandet.txt", "grep -A2 Notat blandet.txt"]) {
      const sjekket = tekst(k);
      for (const LC_ALL of ["C", "C.UTF-8"]) {
        const ut = spawnSync("bash", ["-c", k], { cwd: a, encoding: "utf8", env: { ...process.env, LC_ALL } }).stdout;
        if (ut.includes(FNR)) assert.ok(sjekket?.includes(FNR), `${k} (${LC_ALL}): skriver ut fødselsnummeret, men Leiv sjekket det ikke`);
      }
    }
  } finally {
    fs.rmSync(path.join(a, "blandet.txt"));
  }
});

test("BOM for UTF-32 med annen tekst etter: alle lesningene sjekkes, eller kommandoen får kort", async () => {
  const tabell = `Navn\tFødselsnummer\nKari Nordmann\t${FNR}\n`;
  const filer: Record<string, Buffer> = {
    // FF FE 00 00 og så UTF-16LE (ripgrep og Claude Code leser FF FE som UTF-16LE).
    "c16.txt": Buffer.concat([Buffer.from([0xff, 0xfe, 0, 0]), Buffer.from(tabell, "utf16le")]),
    "c8.txt": Buffer.concat([Buffer.from([0xff, 0xfe, 0, 0]), Buffer.from(tabell)]),
    "d8.txt": Buffer.concat([Buffer.from([0, 0, 0xfe, 0xff]), Buffer.from(tabell)]),
  };
  for (const [navn, innhold] of Object.entries(filer)) fs.writeFileSync(path.join(a, navn), innhold);
  try {
    for (const f of Object.keys(filer)) {
      for (const k of [`grep Kari ${f}`, `cat ${f}`, `head -n 2 ${f}`]) {
        const s = tekst(k);
        assert.ok(s === undefined || s.includes(FNR), k);
        const t = lagTur();
        assert.equal((await t.bash(k)).godkjent, false, k);
      }
      const t = lagTur();
      assert.equal((await t.grep({ pattern: "Kari", path: f, output_mode: "content" })).godkjent, false, f);
    }
  } finally {
    for (const f of Object.keys(filer)) fs.rmSync(path.join(a, f));
  }
});
