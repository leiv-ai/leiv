/**
 * «Tillat alltid» for kommandoer som leser og viser filer i arbeidsmappen lagres uten advarsel: hele kommandoteksten er én
 * eller flere enkle kommandoer fra en fast liste med programmer (som ls, cat, head, wc, grep og find), med valg som bare
 * leser, og hver sti ligger i arbeidsmappen. Nøkkelen er den normaliserte kommandoteksten (`kommando:`), og den lagrede
 * nøkkelen har i tillegg versjonen av regelen og arbeidsmappen. Alle andre kommandoer i Leivs kommandoverktøy får nøkkelen
 * `kjor1:<kommando>`, som bare lagres etter en advarsel (test/tillat-alltid-alle-kommandoer.test.ts). Her betyr «ingen
 * nøkkel» at kommandoen ikke er en lesekommando. Mot de ekte modulene (alltidNokkelFor, alltidKommando, lagringsnokkel,
 * erAlltidTillatt og vurderInternGodkjenning). Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-lesekommandoer-")));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
delete process.env.CDPATH;

const { alltidNokkelFor, alltidKommando, lagringsnokkel, erAlltidTillatt, ALLTID_IKKE_LAGRET } = await import("../src/agent/verktoy.ts");
const { vurderPlanlagtInnebygd } = await import("../src/koblinger/index.ts");
const { vurderInternGodkjenning } = await import("../src/agent/interngodkjenning.ts");
const { nyOkt, lagreOkt, hentOkt } = await import("../src/okter.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

const windows = process.platform === "win32";

let nr = 0;
/** En ny arbeidsmappe med filene `filer` (relativ sti -> innhold). */
function nyMappe(filer: Record<string, string> = {}): string {
  const mappe = path.join(rot, `prosjekt-${++nr}`);
  fs.mkdirSync(mappe, { recursive: true });
  for (const [navn, innhold] of Object.entries(filer)) {
    fs.mkdirSync(path.dirname(path.join(mappe, navn)), { recursive: true });
    fs.writeFileSync(path.join(mappe, navn), innhold);
  }
  return mappe;
}

const VANLIGE_FILER = {
  "a.txt": "hei\n",
  "data.csv": "navn,alder\nola,40\nkari,38\n",
  "b.csv": "x\n",
  "notat.md": "mønster\n",
  "sub/c.md": "ord\n",
  "Møter/referat.txt": "ord\n",
};
fs.writeFileSync(path.join(rot, "hemmelig.txt"), "utenfor\n");
const arbeid = nyMappe(VANLIGE_FILER);

/** Claude Codes kommandoverktøy. De får aldri nøkkel, heller ikke for kommandoer som får nøkkel i Leivs eget. */
const CLAUDE_KOMMANDOVERKTOY = ["Bash", "PowerShell", "Monitor"];

/**
 * Nøkkelen for en lesekommando i Leivs eget kommandoverktøy (`kommando:`), ellers tom tekst. En kommando som ikke er en
 * lesekommando, får i stedet `kjor1:<kommando>` (lagres bare etter advarselen). Hver gang kontrolleres det også at den
 * samme kommandoen ikke gir nøkkel i Claude Codes kommandoverktøy, og at et lagret valg for den ikke gjelder der.
 */
function kort(kommando: string, mappe = arbeid): string {
  const alle = alltidNokkelFor("kjor_kommando", { kommando }, mappe);
  if (alle && !alle.startsWith("kommando:")) assert.equal(alle, `kjor1:${kommando}`, kommando);
  const nokkel = alle.startsWith("kommando:") ? alle : "";
  const lagret = nokkel ? lagringsnokkel(nokkel, mappe, "kjor_kommando") : "";
  for (const claude of CLAUDE_KOMMANDOVERKTOY) {
    assert.equal(alltidNokkelFor(claude, { command: kommando, kommando }, mappe), "", `${claude}: ${kommando}`);
    if (nokkel) {
      assert.equal(lagringsnokkel(nokkel, mappe, claude), "", `${claude}: ${kommando}`);
      assert.equal(erAlltidTillatt([lagret], nokkel, mappe, claude), false, `${claude}: ${kommando}`);
    }
  }
  return nokkel;
}

test("kommandoer som bare leser og viser filer i arbeidsmappen, får nøkkelen kommando:<kommando>", () => {
  for (const k of [
    "ls",
    "ls -la",
    "ls *",
    "cat a.txt",
    "head -n 5 data.csv",
    "wc -l *.csv",
    "grep -n 'mønster' notat.md",
    "grep -rn ord .",
    "find . -name '*.md'",
    "cd sub && ls",
    "sort data.csv | uniq -c",
    "du -sh *",
    "pwd",
    "tail -n 2 data.csv",
    "cut -d, -f1 data.csv | sort | uniq",
    "cat a.txt | tr a-z A-Z",
    "ls sub/*.md",
    "ls Møter",
    "stat a.txt; file notat.md",
    "md5sum a.txt b.csv",
    "diff a.txt notat.md",
    "cmp a.txt b.csv",
    "echo ferdig",
    "date +%Y-%m-%d",
    "grep -c ord \"notat.md\"",
    "nl a.txt",
    "column -t -s, data.csv",
    "df -h .",
    "basename sub/c.md",
    "realpath notat.md",
    "uniq -c data.csv",
    "find sub -type f",
    "true && false",
    "whoami; id; uname -a",
    "grep -rn --include='*.py' def .",
    "grep -rn --include=*.py def .",
    "grep -rn --exclude='*.log' def .",
    "grep -rn --exclude-dir=node_modules def .",
    "find . -name '*.md' -type f -print",
    "find sub -maxdepth 1 -iname '*.MD' -ls",
    "find . -newer a.txt",
    "find . -mtime -7",
    "find . -mmin -60 -type f",
    "find . -size -1k",
    "find . -type f -mtime -1 | head",
    "find . -size +1M",
    "grep 'a?' a.txt",
    "head -20 data.csv",
    "ls | head -20",
    "tail -5 data.csv",
    "cat notat.md | head -20",
    "find . -type f -name \"*.md\" | head -20",
  ]) {
    assert.equal(kort(k), `kommando:${k}`, k);
  }
});

test("nøkkelen er kommandoteksten skrevet på én måte", () => {
  assert.equal(kort("  ls   -la  "), "kommando:ls -la");
  assert.equal(kort("cd sub&&ls"), "kommando:cd sub && ls");
  assert.equal(kort("sort data.csv|uniq -c"), "kommando:sort data.csv | uniq -c");
  assert.equal(kort("ls ;pwd"), "kommando:ls; pwd");
});

test("programmer utenfor listen gir ingen nøkkel", () => {
  for (const k of [
    "rm a.txt",
    "git status",
    "git log",
    "sed -n 1p a.txt",
    "awk '{print}' a.txt",
    "less a.txt",
    "more a.txt",
    "xargs cat",
    "env ls",
    "tee b.txt",
    "xxd a.txt",
    "rg ord",
    "jq . data.csv",
    "python3 analyse.py",
    "node x.js",
    "npm test",
    "make",
    "bash -c ls",
    "sh skript",
    "zsh",
    "curl https://example.com",
    "touch ny.txt",
    "mkdir ny",
    "cp a.txt b.txt",
    "LS",
    "Cat a.txt",
    "/bin/ls",
    "./ls",
    "'ls'",
    "\"cat\" a.txt",
    "l's'",
    "command ls",
    "X=1 ls",
    "ls | sh",
    "cat a.txt | python3",
    "ls && rm a.txt",
  ]) {
    assert.equal(kort(k), "", k);
  }
});

test("valg som skriver filer, kjører andre programmer, følger snarveier eller leser lister med filer, gir ingen nøkkel", () => {
  for (const k of [
    "sort -o ut.txt data.csv",
    "sort --output=ut.txt data.csv",
    "sort --out=ut.txt data.csv",
    "sort -uo ut.txt data.csv",
    "sort --compress-program=gzip data.csv",
    "sort -T . data.csv",
    "sort --files0-from=liste data.csv",
    "wc --files0-from=liste",
    "du --files0-from=liste",
    "uniq data.csv ut.txt",
    "uniq -c data.csv ut.txt",
    "find . -delete",
    "find . -exec cat",
    "find . -execdir cat",
    "find . -ok cat",
    "find . -fprint ut.txt",
    "find . -fprintf ut.txt %p",
    "find . -fls ut.txt",
    "find -L .",
    "find -H .",
    "find . -follow",
    "find -- . -delete",
    "find -- . -name a -delete",
    "find -- . -maxdepth 0 -exec sh -c 'echo ola' '{}' +",
    "find -- . -fprint ut.txt",
    "find . -name -- -delete",
    "find -P .",
    "find -dL .",
    "find -sL .",
    "find -xH .",
    "find -f/etc -name passwd",
    "find -fsub -ls",
    "find -sf/etc .",
    "find -false",
    "find . -xtype l",
    "find . -files0-from liste",
    "find . -newer ../hemmelig.txt",
    "grep -R ord .",
    "grep --dereference-recursive ord .",
    "grep -f a.txt notat.md",
    "grep --file=a.txt notat.md",
    "grep -d recurse ord .",
    "grep --directories=recurse ord .",
    "grep --exclude-from=a.txt ord .",
    "ls -L",
    "ls --dereference",
    "du -L",
    "tree -o ut.txt",
    "tree -R",
    "tree -l",
    "tree --fromfile a.txt",
    "file -C",
    "file -m a.txt notat.md",
    "file -f a.txt",
    "file -z a.txt",
    "file -Z a.txt",
    "file -zb a.txt",
    "file --uncompress a.txt",
    "file --unc a.txt",
    "file --uncompress-noreport a.txt",
    "file -p a.txt",
    "file --preserve-date a.txt",
    "file -S a.txt",
    "file --no-sandbox a.txt",
    "date -s 2030-01-01",
    "date --set=2030-01-01",
    "date 0101",
    "md5sum -c a.txt",
    "sha256sum --check a.txt",
    "shasum -c a.txt",
    "shasum a.txt",
    "shasum --CHECK a.txt",
    "md5sum --CHECK a.txt",
    "sort --OUTPUT=ut.txt data.csv",
    "grep --include-from=a.txt ord .",
    "grep --inc=a.txt ord .",
    "grep --EXCLUDE-FROM=a.txt ord .",
    "diff -r sub sub",
    "diff -l a.txt notat.md",
    "diff a.txt sub",
    "cmp a.txt sub",
  ]) {
    assert.equal(kort(k), "", k);
  }
});

test("tegn utenfor grammatikken gir ingen nøkkel: variabler, kode, omdirigering, mønstre og kontrolltegn", () => {
  for (const k of [
    "echo $HOME",
    'echo "$HOME"',
    "echo `id`",
    "cat a.txt > b.txt",
    "cat a.txt >> b.txt",
    "cat < a.txt",
    "ls 2>/dev/null",
    "ls &",
    "ls || pwd",
    "ls\npwd",
    "ls\tsub",
    "ls # kommentar",
    "ls (sub)",
    "ls {a,b}.txt",
    "ls [ab].txt",
    "ls !x",
    "cat a\\.txt",
    "=ls",
    "cat a~b",
    "ls ~ola",
    "cat 'a.txt",
    "grep 'a\\b' a.txt",
    'grep "a!" a.txt',
    'grep "a?" a.txt',
    "cat café.txt",
    "ls ^x",
    "ls |",
    "| ls",
    "",
    "   ",
    `ls ${"a ".repeat(120)}`,
  ]) {
    assert.equal(kort(k), "", JSON.stringify(k));
  }
  // I enkle anførselstegn er tegnene tekst, som i et søkemønster.
  for (const k of ["grep -n '^ola,[0-9]+$' data.csv", "grep -E '(kari|ola)' data.csv", "grep -c '#!' a.txt", "find . -name '*.csv'", "grep 'a?' a.txt"]) {
    assert.equal(kort(k), `kommando:${k}`, k);
  }
});

test("tegn rundt kommandoen som skallet leser som en del av det siste ordet, gir ingen nøkkel", () => {
  for (const tegn of ["\r", "\v", "\f", "\u00a0", "\u2028", "\u3000", "\ufeff", "\t", "\n"]) {
    assert.equal(kort(`cat a.txt${tegn}`), "", JSON.stringify(tegn));
    assert.equal(kort(`${tegn}cat a.txt`), "", JSON.stringify(tegn));
    assert.equal(alltidKommando(`cat a.txt${tegn}`, arbeid, "kjor_kommando"), null, JSON.stringify(tegn));
  }
  // Et lagret valg for «cat a.txt» gjelder ikke for en kommando med slike tegn.
  const lagret = lagringsnokkel(kort("cat a.txt"), arbeid, "kjor_kommando");
  assert.equal(erAlltidTillatt([lagret], kort("cat a.txt\r"), arbeid, "kjor_kommando"), false);
  // Vanlige mellomrom først og sist er greie.
  assert.equal(kort(" cat a.txt "), "kommando:cat a.txt");
});

test("? utenfor anførselstegn gir ingen nøkkel, fordi skallet kan la ? treffe én byte", () => {
  const mappe = nyMappe({ "æ": "x\n", "ø": "y\n", "a.txt": "z\n" });
  for (const k of ["uniq ??", "sort ????", "cat ?.txt", "cat a.tx?", "ls ?"]) assert.equal(kort(k, mappe), "", k);
  assert.equal(kort("grep -c 'a?' a.txt", mappe), "kommando:grep -c 'a?' a.txt");
});

test("navn som ikke er gyldig UTF-8, gjør at * gir ingen nøkkel", { skip: process.platform !== "linux" && "bare Linux tillater slike filnavn" }, () => {
  const mappe = nyMappe({ "a.txt": "x\n" });
  const ugyldig = Buffer.concat([Buffer.from(path.join(mappe, "b")), Buffer.from([0xff])]);
  fs.symlinkSync(path.join(rot, "hemmelig.txt"), ugyldig);
  for (const k of ["cat *", "head b*", "md5sum *", "ls *"]) assert.equal(kort(k, mappe), "", k);
  assert.equal(kort("cat a.txt", mappe), "kommando:cat a.txt");
  // Også en vanlig fil med et slikt navn.
  const vanlig = nyMappe({ "a.txt": "x\n" });
  fs.writeFileSync(Buffer.concat([Buffer.from(path.join(vanlig, "h")), Buffer.from([0xfe])]), "y\n");
  assert.equal(kort("cat *", vanlig), "");
});

test("* og ? står bare i siste del av en sti, treffer ikke navn med «.» først, og hvert treff må ligge i arbeidsmappen", () => {
  for (const k of ["cat */c.md", "ls su*/c.md", "ls ../*", "ls ~/*", "ls .*", "cat .e*", "ls **", "ls sub/**", "cat '*'*", "cd s*"]) {
    assert.equal(kort(k), "", k);
  }
  const mappe = nyMappe({ "a.txt": "x\n", ".skjult": "y\n" });
  assert.equal(kort("cat *", mappe), "kommando:cat *");
  // Et treff som begynner med -, ville blitt et valg.
  fs.writeFileSync(path.join(mappe, "-delete"), "");
  assert.equal(kort("find *", mappe), "");
  fs.rmSync(path.join(mappe, "-delete"));
  // Et treff som er en snarvei ut av arbeidsmappen.
  if (!windows) {
    fs.symlinkSync(path.join(rot, "hemmelig.txt"), path.join(mappe, "lenke.txt"));
    assert.equal(kort("cat *", mappe), "");
    assert.equal(kort("cat *.md", mappe), "kommando:cat *.md");
  }
  // For mange treff.
  const mange = nyMappe();
  for (let i = 0; i < 2001; i++) fs.writeFileSync(path.join(mange, `f${i}.txt`), "");
  assert.equal(kort("ls *.txt", mange), "");
  assert.equal(kort("ls f1*.txt", mange), "kommando:ls f1*.txt");
});

test("* treffer ikke skjulte navn, så en skjult fil i mappen gir fortsatt nøkkel for cat *", () => {
  const mappe = nyMappe({ "a.txt": "x\n", ".env": "NOKKEL=1\n", ".vault-token": "t\n" });
  for (const k of ["cat *", "head -n 1 *", "wc -l *", "ls *", "du -sh *"]) assert.equal(kort(k, mappe), `kommando:${k}`, k);
});

test("stier utenfor arbeidsmappen, snarveier ut, sperrede filer og filer med flere navn gir ingen nøkkel", () => {
  for (const k of ["cat ../hemmelig.txt", "ls ..", "ls ~", "cat ~/hemmelig.txt", `cat ${path.join(rot, "hemmelig.txt")}`, "ls /", "cat sub/../../hemmelig.txt", "head -n 1 ~/.ssh/id_rsa"]) {
    assert.equal(kort(k), "", k);
  }
  const mappe = nyMappe({ "a.txt": "x\n", ".env": "NOKKEL=1\n", "id_rsa": "privat\n", ".git/config": "[core]\n" });
  for (const k of ["cat .env", "grep NOKKEL .env", "cat id_rsa", "cat .git/config", "ls .git", "grep -rn NOKKEL ."]) {
    assert.equal(kort(k, mappe), "", k);
  }
  if (!windows) {
    const lenker = nyMappe({ "a.txt": "x\n" });
    fs.symlinkSync(path.join(rot, "hemmelig.txt"), path.join(lenker, "lenke"));
    fs.symlinkSync(rot, path.join(lenker, "ut"));
    fs.symlinkSync("a.txt", path.join(lenker, "inne"));
    fs.linkSync(path.join(rot, "hemmelig.txt"), path.join(lenker, "hard.txt"));
    // Et program som slutter å lese valg etter den første filen, leser «-x» som et filnavn.
    fs.symlinkSync(path.join(rot, "hemmelig.txt"), path.join(lenker, "-x"));
    for (const k of ["cat lenke", "ls ut", "cat ut/hemmelig.txt", "ls ut/", "cat hard.txt", "wc -l *.txt", "cat a.txt -x", "head -nlenke a.txt"]) {
      assert.equal(kort(k, lenker), "", k);
    }
    assert.equal(kort("cat inne", lenker), "kommando:cat inne");
    // grep -r leser hver fil i mappen, også filer med flere navn.
    assert.equal(kort("grep -rn x .", lenker), "");
  }
});

test("grep -r går gjennom mappene den får og finner ingen sperrede filer, og -r uten mappe leter der kommandoen står", () => {
  const mappe = nyMappe({ "a.txt": "x\n", "sub/b.txt": "y\n", "privat/.env": "NOKKEL=1\n" });
  assert.equal(kort("grep -rn x sub", mappe), "kommando:grep -rn x sub");
  assert.equal(kort("grep -rn -e x sub", mappe), "kommando:grep -rn -e x sub");
  for (const k of ["grep -rn x privat", "grep -rn x .", "grep -r x", "grep -rn -A 2 x", "grep -rn -e x", "grep -rn --include '*.txt' x", "cat a.txt | grep -r x"]) {
    assert.equal(kort(k, mappe), "", k);
  }
  // Uten -r leser grep fra røret.
  assert.equal(kort("cat a.txt | grep x", mappe), "kommando:cat a.txt | grep x");
  fs.rmSync(path.join(mappe, "privat"), { recursive: true });
  assert.equal(kort("grep -r x", mappe), "kommando:grep -r x");
});

test("en sperret fil i roten gir ingen nøkkel for grep -r uten mappe, men grep -r i en undermappe får nøkkel", () => {
  const mappe = nyMappe({ "sub/c.md": "x\n", ".env": "NOKKEL=1\n" });
  assert.equal(kort("grep -rn x sub", mappe), "kommando:grep -rn x sub");
  assert.equal(kort("grep -rn x", mappe), "");
});

test("grep går gjennom hver mappe den får, også uten -r", () => {
  const mappe = nyMappe({ "sub/c.md": "ord\n", "konfig/.env": "NOKKEL=1\n", "konfig/id_rsa": "privat\n", "a.txt": "ord\n" });
  for (const k of ["grep ord konfig", "grep -n ord .", "grep -2 ord konfig", "grep -n ord sub konfig", "grep ord *", "grep -l ord ./konfig"]) {
    assert.equal(kort(k, mappe), "", k);
  }
  for (const k of ["grep -n ord sub", "grep -n ord a.txt sub/c.md"]) {
    assert.equal(kort(k, mappe), `kommando:${k}`, k);
  }
  // Filene fra et globmønster leses som de står.
  assert.equal(kort("grep -c ord *.txt", mappe), "kommando:grep -c ord *.txt");
});

test("grep med ~ først i en sti går gjennom den samme mappen som uten ~", () => {
  // Testen setter HOME til `rot`, så arbeidsmappen ligger under hjemmemappen, som den vanligvis gjør.
  const mappe = nyMappe({ "sub/.env": "PASSORD=x\n", "sub/a.txt": "ord\n", "ren/b.txt": "ord\n" });
  const navn = path.relative(rot, mappe).split(path.sep).join("/");
  for (const k of [
    "grep -r PASSORD sub",
    `grep -r PASSORD ~/${navn}/sub`,
    `grep -r PASSORD ~/${navn}`,
    `grep PASSORD ~/${navn}/sub`,
    `grep -r PASSORD ~/${navn}/*`,
  ]) {
    assert.equal(kort(k, mappe), "", k);
  }
  assert.equal(kort(`grep -rn ord ~/${navn}/ren`, mappe), `kommando:grep -rn ord ~/${navn}/ren`);
});

test("et globmønster uten treff blir stående som det er", () => {
  const mappe = nyMappe({ "a.txt": "ord\n", ".env": "PASSORD=x\n" });
  for (const k of ["cat *.md", "grep -r PASSORD *.md", "ls *.TXT"]) assert.equal(kort(k, mappe), `kommando:${k}`, k);
  assert.equal(kort("ls *.txt", mappe), "kommando:ls *.txt");
});

test("grep får bare kjente valg, og verdien til et valg kan ikke begynne med -", () => {
  const mappe = nyMappe({ "a.txt": "ord\n", "liste.txt": "a.txt\n", "d/b.txt": "ord\n" });
  for (const k of [
    "grep -n -i -w -x -v -c -l -o -h -H -E -F ord a.txt",
    "grep -A5 ord a.txt",
    "grep -A 5 -B 1 -C 2 -m 3 ord a.txt",
    "grep -nA5 ord a.txt",
    "grep -e ord -e annet a.txt",
    "grep -rn --include=*.txt --exclude=*.log --exclude-dir=d ord .",
    "egrep -n 'o|a' a.txt",
    "fgrep -c ord a.txt",
  ]) {
    assert.equal(kort(k, mappe), `kommando:${k}`, k);
  }
  for (const k of [
    "grep --from=liste.txt ord",
    "grep --from liste.txt ord",
    "grep -r --dereference-files ord d",
    "grep --dereference-files ord d",
    "grep -S ord d",
    "grep -P ord a.txt",
    "grep -z ord a.txt",
    "grep -2 ord a.txt",
    "grep -0 ord a.txt",
    "grep -y ord a.txt",
    "grep --recursive ord",
    "grep --color=always ord a.txt",
    "grep --line-number ord a.txt",
    "grep --inc=*.txt ord .",
    "grep --INCLUDE=*.txt ord .",
    "grep -Ax ord a.txt",
    "grep -e -r ord",
    "grep -A -r ord a.txt",
    "grep --include -r ord a.txt",
    "grep -e ord -- a.txt",
  ]) {
    assert.equal(kort(k, mappe), "", k);
  }
});

test("-- gir ingen nøkkel, for det kan være verdien til et valg, og da leses valgene etter det som valg", () => {
  for (const k of [
    "sort --random-source -- -o ut.txt data.csv",
    "sort --random-source -- --compress-program=sh data.csv",
    "sort -- data.csv",
    "tree -I -- -o ut.txt",
    "tree -- -o ut.txt",
    "diff -I -- -l a.txt notat.md",
    "grep -e x -e -- -r .",
    "ls -I -- -L",
    "file -F -- -C -m a.txt",
    "cat -- a.txt",
    "uniq -- data.csv",
  ]) {
    assert.equal(kort(k), "", k);
  }
});

test("uniq får ingen valg etter filen, for BSD uniq leser dem som navnet på utfilen", () => {
  for (const k of ["uniq a.txt -c", "uniq data.csv -u", "uniq - -c"]) assert.equal(kort(k), "", k);
  assert.equal(kort("uniq -c -f 1 data.csv"), "kommando:uniq -c -f 1 data.csv");
});

test("hvert program får bare valgene på sin egen liste, og alle andre valg gir ingen nøkkel", () => {
  for (const k of [
    "ls -lhtr",
    "ls -1 -A -d -F -R -S sub",
    "tail -n +2 data.csv",
    "head -c5 a.txt",
    "sort -k 2 -t, -n -r data.csv",
    "sort -fhuV data.csv",
    "wc -l -w -c -m a.txt",
    "du -d 1 -h -a -c -k .",
    "df -k .",
    "stat -c %s a.txt",
    "tree -L 2 -a -d -f -s -h -F",
    "cat -n a.txt",
    "diff -u a.txt notat.md",
    "cut -c 1-3 a.txt",
    "uname -sr",
    "id -un",
    "echo -n ferdig",
    "date -u +%H:%M",
  ]) {
    assert.equal(kort(k), `kommando:${k}`, k);
  }
  for (const k of [
    "df --sync",
    "df --sync .",
    "wc --libxo=json a.txt",
    "wc --libxo json a.txt",
    "df --libxo=json",
    "ls --libxo=json",
    "du --libxo=json",
    "ls -l --libxo=json",
    "tree --info",
    "tree --infofile=a.txt",
    "tree --gitignore",
    "tree --gitfile=a.txt",
    "tree -I x",
    "tree -L x",
    "tail -f a.txt",
    "tail -F a.txt",
    "head -n x a.txt",
    "head -n -1 a.txt",
    "head -n",
    "cat -u a.txt",
    "cat --show-all a.txt",
    "ls --color=always",
    "ls -lZ",
    "sort --version-sort data.csv",
    "sort -R data.csv",
    "wc -L a.txt",
    "du -x .",
    "df -l",
    "stat -L a.txt",
    "stat --printf=%s a.txt",
    "file -L a.txt",
    "readlink -e a.txt",
    "realpath -e a.txt",
    "date -r a.txt",
    "date -d 2030-01-01",
    "echo -e ferdig",
    "true --help",
    "md5sum -b a.txt",
    "uname -i",
  ]) {
    assert.equal(kort(k), "", k);
  }
});

test("--libxo gir ingen nøkkel, heller ikke når verdien er en sti tilbake til arbeidsmappen", { skip: windows }, () => {
  const mappe = nyMappe({ "a.txt": "ord\n", "evil.enc": "x\n" });
  const tilbake = `${"../".repeat(mappe.split("/").length + 2)}${mappe.slice(1)}/evil`;
  assert.equal(kort("wc -l a.txt", mappe), "kommando:wc -l a.txt");
  for (const k of [`wc --libxo=encoder=${tilbake} a.txt`, `wc --libxo @${tilbake} a.txt`, `wc --libxo=@${tilbake} a.txt`, `df --libxo encoder=${tilbake}`]) {
    assert.equal(kort(k, mappe), "", k);
  }
});

test("tree --info og --gitignore gir ingen nøkkel, for da leser tree filer kommandoen ikke nevner, også gjennom snarveier", { skip: windows }, () => {
  const ute = path.join(rot, `ute-tree-${nr}`);
  fs.mkdirSync(ute, { recursive: true });
  fs.writeFileSync(path.join(ute, "conf"), "*\n\tUser kari\n");
  const mappe = nyMappe({ "a.txt": "ord\n" });
  fs.symlinkSync(path.join(ute, "conf"), path.join(mappe, ".info"));
  fs.symlinkSync(path.join(ute, "conf"), path.join(mappe, ".gitignore"));
  assert.equal(kort("tree", mappe), "kommando:tree");
  for (const k of ["tree --info", "tree --gitignore", "tree -a --info .", "tree --info --gitignore"]) assert.equal(kort(k, mappe), "", k);
});

test("et globmønster med mappedel følger mappedelen nøyaktig", { skip: windows }, () => {
  const mappe = nyMappe({ "docs/d.txt": "ord\n" });
  for (const k of ["cat docs/*", "ls docs/*.txt", "grep -c ord docs/*", "wc -l ./docs/*", "cd docs && cat *"]) assert.equal(kort(k, mappe), `kommando:${k}`, k);
});

test("to anførselstegn rett etter hverandre og = først i et ord gir ingen nøkkel, for zsh leser dem på en annen måte", () => {
  for (const k of [
    "ls 'a''b'",
    "ls 'a'\"b\"",
    "cat 'a''.txt'",
    "cat 'a'\".txt\"",
    "cat \"a\"'.txt'",
    "grep 'a''b' notat.md",
    "grep 'a'\"b\" notat.md",
    "grep \"a\"'b' notat.md",
    "echo hei 'og''du'",
    "cat =ls",
    "ls =ls",
    "echo =x",
    "=ls",
    "cat ''=ls",
    'head ""=ls',
    "wc -c ''=sh",
    "find . -newer ''=ls",
    "date --reference==ls",
    "echo a==b",
    "cat a=b:=ls",
    "ls a=b=c",
  ]) {
    assert.equal(alltidKommando(k, arbeid, "kjor_kommando"), null, k);
    assert.equal(kort(k), "", k);
  }
  // Ett = inne i et ord, og anførselstegn med vanlig tekst mellom, er greit.
  for (const k of ["grep -c '=' a.txt", "grep -c a'=' a.txt", "cut -d= -f1 a.txt", "grep -c '==' a.txt", "grep -rn --include=*.md ord .", "grep -c 'a'b'c' a.txt"]) {
    assert.equal(kort(k), `kommando:${k}`, k);
  }
});

test("file pakker ikke ut, setter ikke tidene tilbake og slår ikke av sandkassen", () => {
  for (const k of ["file -z a.txt", "file -Z a.txt", "file -zb a.txt", "file -bz a.txt", "file --uncompress a.txt", "file --unc a.txt", "file -p a.txt", "file --preserve-date a.txt", "file --pres a.txt", "file -S a.txt"]) {
    assert.equal(kort(k), "", k);
  }
  assert.equal(kort("file a.txt"), "kommando:file a.txt");
  assert.equal(kort("file -b a.txt"), "kommando:file -b a.txt");
});

test("grep -r gir ingen nøkkel når mappen den går gjennom, har skjulte filer og mapper eller filer med hemmeligheter", () => {
  const mappe = nyMappe({
    "a.txt": "hemmelig\n",
    ".git/config": "[remote \"origin\"]\n\turl = https://ola:hemmelig@example.com/x.git\n",
    ".aws/credentials": "[default]\naws_secret_access_key = hemmelig\n",
    ".kube/config": "token: hemmelig\n",
    "sub/notat.md": "hemmelig\n",
    "sub/.docker/config.json": "{\"auth\": \"hemmelig\"}\n",
    "ren/notat.md": "hemmelig\n",
  });
  for (const k of [
    "cat .git/config", "cat .aws/credentials", "grep hemmelig .kube/config", "grep -r hemmelig .git",
    "grep -rn hemmelig", "grep -rn hemmelig .", "grep -rln hemmelig .", "grep -r hemmelig sub", "grep -rn x .", "grep hemmelig sub",
  ]) {
    assert.equal(alltidKommando(k, mappe, "kjor_kommando"), null, k);
    assert.equal(kort(k, mappe), "", k);
  }
  assert.equal(kort("grep -rn hemmelig ren", mappe), "kommando:grep -rn hemmelig ren");
  assert.equal(kort("grep -n hemmelig a.txt", mappe), "kommando:grep -n hemmelig a.txt");
  assert.equal(alltidKommando("cd sub && grep -r hemmelig", mappe, "kjor_kommando"), null);
  assert.equal(alltidKommando("cd ren && grep -r hemmelig", mappe, "kjor_kommando"), "cd ren && grep -r hemmelig");
  // En fil som heter config eller id_rsa i en vanlig mappe, gir heller ingen nøkkel for grep -r.
  for (const [navn, innhold] of [["config", "[core]\n"], ["id_rsa", "privat\n"], ["kari.pem", "privat\n"]] as const) {
    const m = nyMappe({ "a.txt": "x\n", [`sub/${navn}`]: innhold });
    assert.equal(kort("grep -rn x .", m), "", navn);
    assert.equal(kort("grep -rn x sub", m), "", navn);
    assert.equal(kort("grep -n x a.txt", m), "kommando:grep -n x a.txt", navn);
  }
});

test("grep -r godtar .DS_Store fra Finder på Mac som en vanlig fil, i roten og i undermapper", () => {
  const mappe = nyMappe({ "Brev/a.txt": "hei\n", ".DS_Store": "\u0000\u0000\u0000\u0001Bud1", "Brev/.DS_Store": "\u0000\u0000\u0000\u0001Bud1" });
  for (const k of ["grep -rn hei .", "grep -rn hei Brev", "grep -ri hei", "grep -rl hei *", "grep hei Brev/a.txt", "cat Brev/*"]) {
    assert.equal(kort(k, mappe), `kommando:${k}`, k);
  }
  // Bare akkurat dette navnet, og bare som en vanlig fil med ett navn. Ellers gjelder regelen for skjulte filer.
  const lik = (navn: string) => nyMappe({ "Brev/a.txt": "hei\n", [`Brev/${navn}`]: "x\n" });
  for (const navn of [".ds_store", ".DS_Store2", ".DS_Store/x"]) assert.equal(kort("grep -rn hei Brev", lik(navn)), "", navn);
  if (!windows) {
    const lenke = nyMappe({ "Brev/a.txt": "hei\n" });
    fs.symlinkSync(path.join(rot, "hemmelig.txt"), path.join(lenke, "Brev", ".DS_Store"));
    assert.equal(kort("grep -rn hei Brev", lenke), "");
    const flere = nyMappe({ "Brev/a.txt": "hei\n", "kopi.txt": "x\n" });
    fs.linkSync(path.join(flere, "kopi.txt"), path.join(flere, "Brev", ".DS_Store"));
    assert.equal(kort("grep -rn hei Brev", flere), "");
  }
  // Nevner kommandoen filen selv, er den en skjult fil som før.
  assert.equal(kort("cat .DS_Store", mappe), "");
});

test("en mappe som står flere ganger, gås gjennom én gang, og kontrollen av én kommando har en samlet grense", () => {
  const mappe = nyMappe();
  const antallMapper = 25;
  for (let m = 0; m < antallMapper; m++) {
    fs.mkdirSync(path.join(mappe, "d", `m${m}`), { recursive: true });
    for (let f = 0; f < 500; f++) fs.writeFileSync(path.join(mappe, "d", `m${m}`, `f${f}.txt`), "");
  }
  const tid = (k: string) => {
    const start = performance.now();
    const svar = alltidKommando(k, mappe, "kjor_kommando");
    return { svar, ms: performance.now() - start };
  };
  const mange = `grep -r x${" d".repeat(95)}`;
  for (const [k, ventet] of [
    ["grep -r x d", "grep -r x d"],
    [mange, mange],
    ["cat d/m0/*", "cat d/m0/*"],
    // Til sammen flere enn 20 000 filer og mapper, også når hver mappe alene er under grensen.
    [`grep -r x d ${Array.from({ length: antallMapper }, (_, m) => `d/m${m}`).join(" ")}`, null],
    [`cat ${Array.from({ length: antallMapper }, (_, m) => `d/m${m}/*`).join(" ")}`, null],
    [`grep -r x d; grep -r x d/m0; ${Array.from({ length: 20 }, (_, m) => `ls d/m${m}/*`).join("; ")}`, null],
  ] as const) {
    const { svar, ms } = tid(k);
    assert.equal(svar, ventet, k.slice(0, 60));
    assert.ok(ms < 5_000, `${k.slice(0, 60)}: ${Math.round(ms)} ms`);
  }
});

test("en fil eller mappe Leiv ikke får lese, gir ingen nøkkel i stedet for en feil", () => {
  const mappe = nyMappe({ "laast/a.txt": "x\n", "laast/b.txt": "y\n", "apen/a.txt": "z\n" });
  const laast = path.join(mappe, "laast");
  const ekteLstat = fs.lstatSync;
  // Som en mappe med lesetilgang uten søketilgang (modus 0644): navnene kan leses, men ikke filene i den.
  (fs as { lstatSync: unknown }).lstatSync = ((sti: fs.PathLike, valg?: fs.StatSyncOptions) => {
    if (path.dirname(String(sti)) === laast) throw Object.assign(new Error(`EACCES: permission denied, lstat '${sti}'`), { code: "EACCES" });
    return ekteLstat(sti, valg);
  }) as typeof fs.lstatSync;
  try {
    for (const k of ["cat laast/*", "cd laast && cat a.txt", "grep -r x laast"]) {
      assert.doesNotThrow(() => alltidNokkelFor("kjor_kommando", { kommando: k }, mappe), k);
      assert.equal(alltidKommando(k, mappe, "kjor_kommando"), null, k);
    }
    assert.equal(alltidKommando("cat apen/*", mappe, "kjor_kommando"), "cat apen/*");
  } finally {
    (fs as { lstatSync: unknown }).lstatSync = ekteLstat;
  }
  // Med ekte rettigheter, når testen ikke kjører som root (root får lese alt).
  if (!windows && process.getuid?.() !== 0) {
    fs.chmodSync(laast, 0o644);
    try {
      for (const k of ["cat laast/*", "cd laast && cat a.txt"]) assert.equal(alltidKommando(k, mappe, "kjor_kommando"), null, k);
    } finally {
      fs.chmodSync(laast, 0o755);
    }
  }
});

test("find godtar et tall med + eller - etter leddene for tid, størrelse, rettigheter og lenker", () => {
  for (const k of [
    "find . -mtime -7", "find . -mmin -60 -type f", "find . -size -1k", "find . -type f -mtime -1 | head", "find . -atime +30",
    "find . -amin -5", "find . -ctime -2", "find . -cmin -10", "find . -links -2", "find . -perm -644", "find . -size +1M", "find . -mtime 3",
  ]) {
    assert.equal(kort(k, arbeid), `kommando:${k}`, k);
  }
  for (const k of [
    "find . -mtime -7x", "find . -name -7", "find . -type -7", "find . -mtime --7", "find . -size -1kb", "find . -perm -u+w",
    "find . -mtime -delete", "find . -size -1 -delete", "find . -7", "find . -maxdepth -1", "find . -newer -7", "find -L . -mtime -7",
  ]) {
    assert.equal(kort(k, arbeid), "", k);
  }
});

test("head og tail får den korte formen -TALL, bare med sifre", () => {
  for (const k of ["head -20 data.csv", "tail -5 data.csv", "ls | head -20", "cat a.txt | tail -1", "head -0 a.txt"]) {
    assert.equal(kort(k, arbeid), `kommando:${k}`, k);
  }
  for (const k of ["tail +2f data.csv", "tail +2r data.csv", "tail +2 data.csv", "head +2 a.txt", "sort +1 data.csv", "uniq +1 data.csv", "tail -5f data.csv", "head -2x a.txt", "tail -f data.csv", "head -20 -q a.txt", "head --20 a.txt", "cat -20 a.txt", "wc -20 a.txt", "head -20 ../hemmelig.txt"]) {
    assert.equal(kort(k, arbeid), "", k);
  }
});

test("globtreff og stier etter cd med navn der passord og nøkler ofte ligger, gir ingen nøkkel", () => {
  const mappe = nyMappe({ "a.txt": "x\n", "id_rsa2": "-----BEGIN PRIVATE KEY-----\n", "bash_history": "ls\n", "sub/zsh_history": "ls\n", "sub/b.txt": "y\n" });
  for (const k of ["cat id_rsa2", "cat bash_history", "grep -r pw sub", "cat *", "cat id*", "cat *history", "head -n 3 *", "ls *", "cat sub/*", "grep -c pw sub/*", "cd sub && cat *"]) {
    assert.equal(alltidKommando(k, mappe, "kjor_kommando"), null, k);
    assert.equal(kort(k, mappe), "", k);
  }
  assert.equal(kort("cat a.txt", mappe), "kommando:cat a.txt");
  assert.equal(kort("cat a*", mappe), "kommando:cat a*");
  assert.equal(kort("cat sub/b*", mappe), "kommando:cat sub/b*");
});

test("programmer som bare viser navn, får nøkkel for mapper som config, men ikke for skjulte filer og mapper", () => {
  const mappe = nyMappe({ "config/app.yml": "a: 1\n", "a.txt": "x\n", "config2": "x\n", ".gitignore": "ut\n", ".github/ci.yml": "x\n" });
  fs.writeFileSync(path.join(mappe, "config/config"), "x\n");
  for (const k of ["ls *", "du -sh *", "ls -l *", "ls config", "stat config", "find config -type f", "tree config", "cat config/app.yml"]) {
    assert.equal(kort(k, mappe), `kommando:${k}`, k);
  }
  for (const k of ["cat .gitignore", "ls -la .github", "cat config/config", "ls .github"]) {
    assert.equal(kort(k, mappe), "", k);
  }
});

test("nettverksstier gir ingen nøkkel", () => {
  for (const k of ["cat //vert/delt/x.txt", "ls //vert", "ls //vert.example/delt", "cat a.txt //vert/x"]) assert.equal(kort(k), "", k);
  if (process.platform === "darwin") assert.equal(kort("ls /net/vert/delt"), "");
});

test("cd har ett argument, holder seg i arbeidsmappen og gjelder bare Leivs eget kommandoverktøy", () => {
  assert.equal(kort("cd sub && cat c.md"), "kommando:cd sub && cat c.md");
  assert.equal(kort("cd sub && cat ../a.txt"), "kommando:cd sub && cat ../a.txt");
  assert.equal(kort("cd sub && cat ../../hemmelig.txt"), "");
  for (const k of ["cd .. && ls", "cd sub/.. && ls", "cd", "cd ~", "cd -", "cd -P sub", "cd sub sub", "cd finnes-ikke && ls", "cd a.txt && ls", "cd sub; ls", "ls; cd sub && ls", "cd sub | ls", "ls | cd sub"]) {
    assert.equal(kort(k), "", k);
  }
  process.env.CDPATH = rot;
  try {
    assert.equal(kort("cd sub && ls"), "", "med CDPATH kan cd gå til en annen mappe");
  } finally {
    delete process.env.CDPATH;
  }
  if (!windows) {
    const mappe = nyMappe({ "ekte/b.txt": "x\n" });
    fs.symlinkSync("ekte", path.join(mappe, "snarvei"));
    assert.equal(kort("cd snarvei && ls", mappe), "", "cd gjennom en snarvei");
    assert.equal(kort("cd ekte && ls", mappe), "kommando:cd ekte && ls");
  }
  // En cd til arbeidsmappen først endrer ingenting og står ikke i nøkkelen, slik kortet heller ikke viser den.
  for (const k of [`cd ${arbeid} && ls`, `cd "${arbeid}" && ls`, `cd '${arbeid}' && ls`, `cd ${arbeid}/ && ls`]) assert.equal(kort(k), "kommando:ls", k);
  assert.equal(kort(`cd ${arbeid} && cat a.txt | wc -l`), "kommando:cat a.txt | wc -l");
  assert.equal(kort(`cd ${arbeid} && cd sub && ls`), "kommando:cd sub && ls");
  assert.equal(kort("cd . && ls"), "kommando:cd . && ls");
  assert.equal(kort(`cd ${arbeid}/sub && ls`), `kommando:cd ${arbeid}/sub && ls`);
  assert.equal(kort(`cd ${arbeid}; ls`), "");
  const lagret = lagringsnokkel(kort(`cd ${arbeid} && ls`), arbeid, "kjor_kommando");
  assert.equal(erAlltidTillatt([lagret], kort("ls"), arbeid, "kjor_kommando"), true);
});

test("med en tom eller relativ del i PATH, eller en del i arbeidsmappen, får ingen kommandoer nøkkel", () => {
  const path0 = process.env.PATH;
  try {
    for (const p of [`.${path.delimiter}${path0}`, `${path0}${path.delimiter}`, `bin${path.delimiter}${path0}`, `${path.join(arbeid, "sub")}${path.delimiter}${path0}`]) {
      process.env.PATH = p;
      assert.equal(kort("ls"), "", p);
    }
  } finally {
    process.env.PATH = path0;
  }
  assert.equal(kort("ls"), "kommando:ls");
});

test("Claude Codes Bash, PowerShell, Monitor og ukjente verktøy får ingen nøkkel, og uten arbeidsmappe lagres ingenting", () => {
  for (const navn of [...CLAUDE_KOMMANDOVERKTOY, "mcp__ukjent__kjor"]) {
    for (const k of ["ls", "cat a.txt", "pwd; wc -l data.csv", "grep -n ord notat.md"]) {
      assert.equal(alltidNokkelFor(navn, { command: k, kommando: k }, arbeid), "", `${navn}: ${k}`);
      assert.equal(alltidKommando(k, arbeid, navn), null, `${navn}: ${k}`);
    }
  }
  assert.equal(alltidNokkelFor("kjor_kommando", { kommando: "ls" }), "");
  assert.equal(lagringsnokkel("kommando:ls"), "");
  assert.equal(lagringsnokkel("kommando:ls", path.join(rot, "finnes-ikke"), "kjor_kommando"), "");
  assert.equal(alltidKommando("ls", arbeid), null, "uten verktøy");
  assert.equal(alltidKommando("ls", arbeid, "kjor_kommando"), "ls");
});

test("den lagrede nøkkelen har versjonen og arbeidsmappen, og eldre lagrede valg gjelder ikke", () => {
  const nokkel = kort("ls -la");
  const lagret = lagringsnokkel(nokkel, arbeid, "kjor_kommando");
  assert.equal(lagret, `kommando:ls -la\u0000lese2:${arbeid}`);
  assert.equal(erAlltidTillatt([lagret], nokkel, arbeid, "kjor_kommando"), true);
  // Det samme lagrede valget gjelder ikke i Claude Codes kommandoverktøy, og der lagres ingenting.
  for (const navn of CLAUDE_KOMMANDOVERKTOY) {
    assert.equal(erAlltidTillatt([lagret], nokkel, arbeid, navn), false, navn);
    assert.equal(lagringsnokkel(nokkel, arbeid, navn), "", navn);
  }
  assert.equal(erAlltidTillatt([lagret], nokkel, arbeid), false, "uten verktøy");
  // Valg lagret med en eldre regel: uten versjon eller med et fingeravtrykk av filene.
  assert.equal(erAlltidTillatt(["kommando:ls -la"], nokkel, arbeid, "kjor_kommando"), false);
  assert.equal(erAlltidTillatt(["kommando:ls -la\u00000123456789abcdef"], nokkel, arbeid, "kjor_kommando"), false);
  assert.equal(erAlltidTillatt([`kommando:ls -la\u0000lese1:${arbeid}`], nokkel, arbeid, "kjor_kommando"), false);
  // En annen arbeidsmappe.
  const annen = nyMappe(VANLIGE_FILER);
  assert.equal(erAlltidTillatt([lagret], kort("ls -la", annen), annen, "kjor_kommando"), false);
  // En annen kommando.
  assert.equal(erAlltidTillatt([lagret], kort("ls"), arbeid, "kjor_kommando"), false);
  assert.equal(erAlltidTillatt([lagret], "", arbeid, "kjor_kommando"), false);
});

test("et lagret valg kontrolleres på nytt: en fil som er blitt en snarvei ut, gjør at Leiv spør igjen", { skip: windows && "snarveier krever egne rettigheter på Windows" }, () => {
  const mappe = nyMappe({ "rapport.txt": "x\n" });
  const nokkel = kort("cat rapport.txt", mappe);
  const lagret = lagringsnokkel(nokkel, mappe, "kjor_kommando");
  assert.equal(erAlltidTillatt([lagret], nokkel, mappe, "kjor_kommando"), true);
  fs.rmSync(path.join(mappe, "rapport.txt"));
  fs.symlinkSync(path.join(rot, "hemmelig.txt"), path.join(mappe, "rapport.txt"));
  assert.equal(erAlltidTillatt([lagret], nokkel, mappe, "kjor_kommando"), false);
  assert.equal(lagringsnokkel(nokkel, mappe, "kjor_kommando"), "");
});

/**
 * En tur fra Claude Code (/intern/godkjenning) som svarer `svar` på hvert kort. `forSvar` kjøres før hvert svar. `kall`
 * sender kommandoen fra Claude Codes `Bash`, eller fra Leivs eget kommandoverktøy gjennom MCP-serveren (`kjor_kommando`).
 */
function claudeTur(mappe: string, svar: "alltid" | true, forSvar: () => void = () => {}) {
  const okt = nyOkt({ arbeidsmappe: mappe, tilgang: "spor-forst", modellId: "cc" });
  const kort: { navn: string; alltid?: boolean; alltidRisiko?: boolean }[] = [];
  const status: string[] = [];
  const tur = {
    okt,
    arbeidsmappe: mappe,
    signal: new AbortController().signal,
    emit: (h: { type: string; navn?: string; tekst?: string; alltid?: boolean; alltidRisiko?: boolean }) => {
      if (h.type === "godkjenning") kort.push({ navn: h.navn ?? "", ...(h.alltid === false ? { alltid: false } : {}), ...(h.alltidRisiko ? { alltidRisiko: true } : {}) });
      if (h.type === "status") status.push(h.tekst ?? "");
    },
    vent: async () => {
      forSvar();
      return svar;
    },
  };
  const kall = (kommando: string, navn: "Bash" | "kjor_kommando" = "Bash") =>
    vurderInternGodkjenning({ okt: okt.id, navn, input: navn === "Bash" ? { command: kommando } : { kommando } }, tur as never);
  return { okt, kort, status, kall };
}

test("Claude Code: Leivs kommandoverktøy husker en lesende kommando som er tillatt alltid, men Bash spør hver gang", async () => {
  const mappe = nyMappe({ "data.csv": "a\nb\n", "analyse.py": "print(1)\n" });
  const { okt, kort, status, kall } = claudeTur(mappe, "alltid");
  assert.deepEqual(await kall("pwd; wc -l data.csv", "kjor_kommando"), { godkjent: true });
  assert.deepEqual(await kall("pwd; wc -l data.csv", "kjor_kommando"), { godkjent: true });
  assert.deepEqual(kort, [{ navn: "kjor_kommando" }]);
  assert.deepEqual(okt.alltidTillatt, [`kommando:pwd; wc -l data.csv\u0000lese2:${mappe}`]);
  // Den samme kommandoen i Claude Codes Bash: kortet hver gang, uten «Tillat alltid», og ingenting lagres.
  for (const k of ["pwd; wc -l data.csv", "wc -l data.csv", "cat data.csv"]) assert.deepEqual(await kall(k), { godkjent: true }, k);
  assert.deepEqual(kort.slice(1), [{ navn: "Bash", alltid: false }, { navn: "Bash", alltid: false }, { navn: "Bash", alltid: false }]);
  // python3 kan kjøre hva som helst. Kortet har «Tillat alltid», men med advarselen først (`alltidRisiko`). Serveren
  // lagrer bare valget når advarselen er bekreftet (src/server.ts). Her svarer turen «alltid» direkte.
  assert.deepEqual(await kall("python3 analyse.py", "kjor_kommando"), { godkjent: true });
  assert.deepEqual(kort.at(-1), { navn: "kjor_kommando", alltidRisiko: true });
  assert.deepEqual(okt.alltidTillatt.slice(1), [`kjor1:python3 analyse.py\u0000${mappe}`]);
  assert.deepEqual(status, []);
});

test("Claude Code: et lagret kommandovalg gjelder aldri Claude Codes Bash", async () => {
  const mappe = nyMappe({ "a.txt": "x\n", "sub/b.txt": "y\n" });
  const { okt, kort, kall } = claudeTur(mappe, true);
  okt.alltidTillatt = ["pwd; cat *", "cat a.txt", "ls"].map((k) => lagringsnokkel(alltidNokkelFor("kjor_kommando", { kommando: k }, mappe), mappe, "kjor_kommando"));
  assert.equal(okt.alltidTillatt.filter(Boolean).length, 3);
  for (const k of ["pwd; cat *", "cat a.txt", "ls"]) assert.deepEqual(await kall(k), { godkjent: true }, k);
  assert.deepEqual(kort, [{ navn: "Bash", alltid: false }, { navn: "Bash", alltid: false }, { navn: "Bash", alltid: false }]);
  // I Leivs eget kommandoverktøy gjelder valget.
  assert.deepEqual(await kall("cat a.txt", "kjor_kommando"), { godkjent: true });
  assert.equal(kort.length, 3);
});

test("Claude Code: blir en fil en snarvei ut før brukeren svarer, lagres ikke valget, og brukeren får beskjed", { skip: windows && "snarveier krever egne rettigheter på Windows" }, async () => {
  const mappe = nyMappe({ "data.csv": "a\n" });
  const { okt, kort, status, kall } = claudeTur(mappe, "alltid", () => {
    if (fs.lstatSync(path.join(mappe, "data.csv")).isSymbolicLink()) return;
    fs.rmSync(path.join(mappe, "data.csv"));
    fs.symlinkSync(path.join(rot, "hemmelig.txt"), path.join(mappe, "data.csv"));
  });
  assert.deepEqual(await kall("pwd; cat data.csv", "kjor_kommando"), { godkjent: true });
  assert.deepEqual(status, [ALLTID_IKKE_LAGRET]);
  assert.deepEqual(okt.alltidTillatt, []);
  assert.equal(kort.length, 1);
});

test("kommandovalg lagret med en eldre regel fjernes når økten leses, så de ikke vises som tillatelser", () => {
  const mappe = nyMappe({ "a.txt": "x\n" });
  const okt = nyOkt({ arbeidsmappe: mappe, tilgang: "spor-forst", modellId: "cc" });
  const gjeldende = `kommando:ls\u0000lese2:${mappe}`;
  okt.alltidTillatt = ["kommando:python3 analyse.py", "kommando:ls -la\u00000123456789abcdef", `kommando:cat a.txt\u0000lese1:${mappe}`, gjeldende, "domene:example.com", "fil:les_fil@" + mappe];
  lagreOkt(okt);
  assert.deepEqual(hentOkt(okt.id)!.alltidTillatt, [gjeldende, "domene:example.com", "fil:les_fil@" + mappe]);
});

test("en planlagt oppgave får ikke endre filer i pakkemapper", () => {
  const mappe = nyMappe({ "package.json": "{}\n", "node_modules/pakke/index.js": "module.exports = 1\n", "miljo/pyvenv.cfg": "home = /usr\n", "skript.py": "print(1)\n" });
  const skriv = (sti: string) => vurderPlanlagtInnebygd("skriv_fil", { sti: path.join(mappe, sti), innhold: "x" }, { tillatelser: "skriv", arbeidsmappe: mappe });
  for (const sti of ["node_modules/pakke/index.js", "miljo/lib/modul.py", "ny/pyvenv.cfg", "ny/CACHEDIR.TAG"]) {
    const v = skriv(sti);
    assert.equal(v.utfall, "nekt", sti);
    assert.match(v.grunn ?? "", /installerte pakker/, sti);
  }
  assert.equal(skriv("skript.py").utfall, "fri");
});
