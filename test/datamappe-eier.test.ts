import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-datamappe-")));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.on("exit", () => fs.rmSync(rot, { recursive: true, force: true }));

const konfig = await import("../src/konfig.ts");
const { sikreDatamappe, DatamappeFeil } = konfig;
const { skrivJson, skrivAtomisk } = await import("../src/stier.ts");

const uid = process.getuid?.();
const SKIP = process.platform === "win32" || uid === undefined;

function nyMappe(navn: string): string {
  const m = path.join(rot, navn);
  fs.mkdirSync(m, { recursive: true });
  return m;
}

test("datamappen godtas når brukeren eier den, og strammes inn til 0700", { skip: SKIP }, () => {
  const m = nyMappe("egen");
  fs.chmodSync(m, 0o777);
  sikreDatamappe(m, uid);
  assert.equal(fs.statSync(m).mode & 0o777, 0o700);
});

test("datamappen avvises når en annen bruker eier den", { skip: SKIP }, () => {
  const m = nyMappe("fremmed");
  assert.throws(() => sikreDatamappe(m, uid! + 4242), (e: unknown) => e instanceof DatamappeFeil && /eies av en annen bruker/.test((e as Error).message));
});

test("datamappen avvises når mappen over kan skrives av andre uten «sticky bit»", { skip: SKIP }, () => {
  const over = nyMappe("apen");
  fs.chmodSync(over, 0o777);
  const m = path.join(over, "leiv");
  try {
    assert.throws(() => sikreDatamappe(m, uid), DatamappeFeil);
    // Med «sticky bit» (som /tmp) kan ingen andre flytte mappen, og den godtas.
    fs.chmodSync(over, 0o1777);
    sikreDatamappe(m, uid);
  } finally {
    fs.chmodSync(over, 0o755);
  }
});

test("datamappen avvises under en gruppefelles mappe med skrivetilgang", { skip: SKIP }, () => {
  const felles = nyMappe("gruppefelles");
  const m = path.join(felles, "avdeling", "leiv");
  fs.mkdirSync(m, { recursive: true, mode: 0o700 });
  fs.chmodSync(felles, 0o775);
  assert.throws(() => sikreDatamappe(m, uid), DatamappeFeil);
});

test("en snarvei som datamappe godtas når brukeren eier både snarveien og mappen", { skip: SKIP }, () => {
  const mal = nyMappe("mal");
  const lenke = path.join(rot, "lenke");
  fs.symlinkSync(mal, lenke);
  sikreDatamappe(lenke, uid);
});

test("skrivJson skriver ikke gjennom en snarvei som ligger der den midlertidige fila kunne ligget", { skip: SKIP }, () => {
  const m = nyMappe("snarvei");
  const fanget = path.join(rot, "fanget.txt");
  fs.writeFileSync(fanget, "");
  fs.chmodSync(fanget, 0o666);
  const fil = path.join(m, "nokler.json");
  // Snarveier for det gamle, forutsigbare navnet og noen nærliggende prosessnumre.
  for (let p = process.pid - 2; p <= process.pid + 2; p++) fs.symlinkSync(fanget, `${fil}.${p}.tmp`);
  skrivJson(fil, { "modell-x": "HEMMELIG" }, true);
  assert.equal(fs.readFileSync(fanget, "utf8"), "");
  assert.equal(fs.lstatSync(fil).isSymbolicLink(), false);
  assert.equal(fs.statSync(fil).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(fs.readFileSync(fil, "utf8")), { "modell-x": "HEMMELIG" });
});

test("skrivAtomisk gir fila modusen den ber om, uansett umask, og etterlater ingen midlertidige filer", { skip: SKIP }, () => {
  const m = nyMappe("modus");
  const fil = path.join(m, "a.json");
  const gammel = process.umask(0o000);
  try {
    skrivAtomisk(fil, "{}", 0o600);
  } finally {
    process.umask(gammel);
  }
  assert.equal(fs.statSync(fil).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(m), ["a.json"]);
});

test("når en nøkkel slettes, slettes også gamle kopier av en ødelagt nokler.json som har med nøkkelen", () => {
  const { slettNokkel, lagreNokkel } = konfig;
  const mappe = process.env.LEIV_HJEM!;
  fs.mkdirSync(mappe, { recursive: true });
  const medNokkel = path.join(mappe, "nokler.json.odelagt-2026-12-01T10-00-00-000Z");
  const utenNokkel = path.join(mappe, "nokler.json.odelagt-2026-12-01T11-00-00-000Z");
  fs.writeFileSync(medNokkel, '{"modell-x": "HEMMELIG",');
  fs.writeFileSync(utenNokkel, '{"modell-y": "ANNEN",');
  lagreNokkel("modell-x", "HEMMELIG");
  slettNokkel("modell-x");
  assert.equal(fs.existsSync(medNokkel), false);
  assert.equal(fs.existsSync(utenNokkel), true);
});

/* ---------- Windows: eieren og tilgangslisten (lest med PowerShell, her en falsk leser) ---------- */

const { vurderWindowstilgang, tolkWindowstilgang, tolkSddl } = await import("../src/windowstilgang.ts");
const { DATAMAPPE_KONTROLLERT } = konfig;

const BRUKER = "S-1-5-21-1000-2000-3000-1001";
const ANNEN = "S-1-5-21-1000-2000-3000-1002";
const SYSTEM = "S-1-5-18";
const ADMINISTRATORER = "S-1-5-32-544";
const BRUKERE = "S-1-5-32-545";
const GODKJENTE_BRUKERE = "S-1-5-11";
const FULL = 0x1f01ff;
const ENDRE = 0x301bf;
const LESE = 0x1200a9;
const LEGGE_TIL_MAPPE = 0x4;
type Regel = { sid: string; rettigheter: number; tillat?: boolean; bareArv?: boolean };
const regel = ({ sid, rettigheter, tillat = true, bareArv = false }: Regel) => ({ sid, rettigheter, tillat, bareArv });
/** Slik en mappe i brukerprofilen ser ut: brukeren, SYSTEM og administratorene har full tilgang. */
const profil = (eier = BRUKER, ...ekstra: Regel[]) => ({
  eier,
  regler: [regel({ sid: SYSTEM, rettigheter: FULL }), regel({ sid: ADMINISTRATORER, rettigheter: FULL }), regel({ sid: BRUKER, rettigheter: FULL }), ...ekstra.map(regel)],
});
/** Mappene over: lesetilgang for alle brukere, eid av SYSTEM. */
const over = (...ekstra: Regel[]) => ({ eier: SYSTEM, regler: [...profil(SYSTEM).regler, regel({ sid: BRUKERE, rettigheter: LESE }), ...ekstra.map(regel)] });

test("Windows: datamappen i profilen godtas, og andres rett til å lese stopper ikke Leiv", () => {
  assert.equal(vurderWindowstilgang({ bruker: BRUKER, mapper: [profil(), over(), over()] }, [false, false, true]), undefined);
  assert.equal(vurderWindowstilgang({ bruker: BRUKER, mapper: [profil(BRUKER, { sid: BRUKERE, rettigheter: LESE }), over()] }), undefined);
  // Administratorene som eier (vanlig når brukeren er administrator), og domeneadministratorene.
  assert.equal(vurderWindowstilgang({ bruker: BRUKER, mapper: [profil(ADMINISTRATORER, { sid: "S-1-5-21-1000-2000-3000-512", rettigheter: FULL }), over()] }), undefined);
});

test("Windows: datamappen avvises når andre kan endre innholdet, også gjennom regler som bare arves", () => {
  const t = (...ekstra: Regel[]) => vurderWindowstilgang({ bruker: BRUKER, mapper: [profil(BRUKER, ...ekstra), over()] });
  assert.match(t({ sid: GODKJENTE_BRUKERE, rettigheter: ENDRE })!, /andre brukere kan endre/);
  assert.match(t({ sid: ANNEN, rettigheter: LEGGE_TIL_MAPPE })!, /andre brukere kan endre/);
  assert.match(t({ sid: BRUKERE, rettigheter: ENDRE, bareArv: true })!, /andre brukere kan endre/);
  // En regel som nekter, gir ingen rett.
  assert.equal(t({ sid: BRUKERE, rettigheter: FULL, tillat: false }), undefined);
  assert.match(vurderWindowstilgang({ bruker: BRUKER, mapper: [profil(ANNEN)] })!, /eies av en annen bruker/);
  assert.match(vurderWindowstilgang({ bruker: BRUKER, mapper: [] })!, /kunne ikke kontrollere/);
});

test("Windows: datamappen avvises når andre kan flytte en mappe over den eller endre tilgangen til den", () => {
  const t = (m: ReturnType<typeof over>, rot = false) => vurderWindowstilgang({ bruker: BRUKER, mapper: [profil(), m, over()] }, [false, rot, true]);
  // D:\Leiv laget av IT arver «Endre» for godkjente brukere fra rotmappen på disken.
  assert.match(t(over({ sid: GODKJENTE_BRUKERE, rettigheter: ENDRE }))!, /kan flytte den/);
  assert.match(t(over({ sid: ANNEN, rettigheter: 0x40 }))!, /kan flytte den/);
  assert.match(t(over({ sid: ANNEN, rettigheter: 0x40000 }))!, /kan flytte den/);
  assert.match(t({ eier: ANNEN, regler: over().regler })!, /kan flytte den/);
  // Regler som bare arves, gjelder ikke mappen over selv, og å lage mapper i den flytter ingenting.
  assert.equal(t(over({ sid: GODKJENTE_BRUKERE, rettigheter: ENDRE, bareArv: true }, { sid: GODKJENTE_BRUKERE, rettigheter: LEGGE_TIL_MAPPE })), undefined);
  // Rotmappen på en disk kan ikke flyttes: der teller ikke retten til å slette den.
  assert.equal(t(over({ sid: GODKJENTE_BRUKERE, rettigheter: ENDRE }), true), undefined);
});

test("Windows: sikreDatamappe leser datamappen og alle mappene over, og stopper oppstarten når tilgangen er for åpen", () => {
  const m = nyMappe(path.join("windows", "leiv"));
  let lest: string[] = [];
  const les = (mapper: (stier: string[]) => ReturnType<typeof over>[]) => (stier: string[]) => {
    lest = stier;
    return { bruker: BRUKER, mapper: mapper(stier) };
  };
  sikreDatamappe(m, undefined, { plattform: "win32", lesTilgang: les((s) => s.map((_, i) => (i === 0 ? profil() : over()))) });
  assert.equal(lest[0], fs.realpathSync(m));
  assert.equal(lest.at(-1), path.parse(m).root);
  assert.ok(lest.includes(path.dirname(m)));
  // Godkjent én gang: samme mappe leses ikke på nytt i samme prosess.
  lest = [];
  sikreDatamappe(m, undefined, { plattform: "win32", lesTilgang: les((s) => s.map(() => profil())) });
  assert.deepEqual(lest, []);

  const apen = nyMappe(path.join("windows", "apen"));
  assert.throws(
    () => sikreDatamappe(apen, undefined, { plattform: "win32", lesTilgang: les((s) => s.map((_, i) => (i === 0 ? profil(BRUKER, { sid: BRUKERE, rettigheter: ENDRE }) : over()))) }),
    (e: unknown) => e instanceof DatamappeFeil && /andre brukere kan endre/.test((e as Error).message) && /%USERPROFILE%\\\.leiv/.test((e as Error).message),
  );
  // Kan ikke tilgangen leses, stopper en valgt datamappe (LEIV_HJEM) oppstarten.
  assert.throws(
    () => sikreDatamappe(nyMappe(path.join("windows", "ukjent")), undefined, { plattform: "win32", lesTilgang: () => { throw new Error("PowerShell mangler"); } }),
    (e: unknown) => e instanceof DatamappeFeil && /fikk ikke kontrollert hvem som har tilgang/.test((e as Error).message) && /Kontakt IT/.test((e as Error).message),
  );
});

test("Windows: svaret fra PowerShell (whoami og SDDL) tolkes strengt", () => {
  const svar = [
    `"maskin\\kari","${BRUKER}"`,
    `O:${BRUKER}G:${BRUKER}D:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;${BRUKER})`,
    "O:BAG:SYD:AI(A;OICIIO;0xa0000000;;;BU)(A;;0x1301bf;;;AU)(D;;FA;;;WD)(XA;;FA;;;WD;(Member_of {SID(BA)}))(AU;SA;FA;;;WD)",
  ].join("\r\n");
  const t = tolkWindowstilgang(svar, 2);
  assert.equal(t.bruker, BRUKER);
  assert.deepEqual(t.mapper[0], profil());
  assert.equal(t.mapper[1]!.eier, ADMINISTRATORER);
  assert.deepEqual(t.mapper[1]!.regler, [
    { sid: BRUKERE, rettigheter: 0xa0000000, tillat: true, bareArv: true },
    { sid: GODKJENTE_BRUKERE, rettigheter: 0x1301bf, tillat: true, bareArv: false },
    { sid: "S-1-1-0", rettigheter: FULL, tillat: false, bareArv: false },
    // En betinget regel regnes som en vanlig regel. Revisjonsregler gir ingen tilgang og tas ikke med.
    { sid: "S-1-1-0", rettigheter: FULL, tillat: true, bareArv: false },
  ]);
  assert.throws(() => tolkWindowstilgang(svar, 3));
  assert.throws(() => tolkWindowstilgang(svar.split("\r\n").slice(1).join("\n"), 1), "brukeren mangler");
  assert.throws(() => tolkWindowstilgang(`"x","${BRUKER}"\nG:SYD:(A;;FA;;;SY)`, 1), "eieren mangler");
  assert.throws(() => tolkWindowstilgang(`"x","${BRUKER}"\nO:SYG:SY`, 1), "tilgangslisten mangler");
  assert.throws(() => tolkWindowstilgang(`"x","${BRUKER}"\nO:SYD:(A;;QQ;;;SY)`, 1), "ukjent rettighet");
});

test("Windows: SDDL med korte kontonavn, domenekontoer og uten tilgangsliste", () => {
  // Domeneadministratorene (DA) godtas, domenebrukerne (DU) og kontoer Leiv ikke kjenner, regnes som andre.
  const godkjent = tolkSddl(`O:DAG:DUD:P(A;OICI;FA;;;DA)(A;OICI;FA;;;SY)(A;OICI;FA;;;${BRUKER})`);
  assert.equal(vurderWindowstilgang({ bruker: BRUKER, mapper: [godkjent] }), undefined);
  assert.match(vurderWindowstilgang({ bruker: BRUKER, mapper: [tolkSddl(`O:${BRUKER}D:(A;;FA;;;DU)`)] })!, /andre brukere kan endre/);
  assert.match(vurderWindowstilgang({ bruker: BRUKER, mapper: [tolkSddl(`O:${BRUKER}D:(A;;FW;;;ZZ)`)] })!, /andre brukere kan endre/);
  assert.match(vurderWindowstilgang({ bruker: BRUKER, mapper: [tolkSddl("O:DUD:(A;;FA;;;SY)")] })!, /eies av en annen bruker/);
  // Uten tilgangsliste har alle full tilgang.
  assert.match(vurderWindowstilgang({ bruker: BRUKER, mapper: [tolkSddl(`O:${BRUKER}G:SYD:NO_ACCESS_CONTROL`)] })!, /andre brukere kan endre/);
  // Rettigheter skrevet som bokstaver.
  assert.equal(tolkSddl(`O:${BRUKER}D:(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;AU)`).regler[0]!.rettigheter, 0xf01ff);
});

test("Windows: skriptet kaller ingen .NET-metoder, så det virker også i «Constrained Language Mode»", () => {
  const kilde = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "windowstilgang.ts"), "utf8");
  const skript = /const SKRIPT = `([\s\S]*?)`;/.exec(kilde)![1]!;
  assert.match(skript, /Get-Acl -LiteralPath \$sti\)\.Sddl/);
  assert.match(skript, /\$env:LEIV_WHOAMI \/user \/fo csv \/nh/);
  assert.doesNotMatch(skript, /\[[A-Za-z.]+\]::|\.Get[A-Z]\w*\(|\.Split\(|ConvertTo-Json/);
});

test("Windows: går stien gjennom en snarvei, får ingen andre kunne endre noe i mappen snarveien ligger i", () => {
  const ekte = nyMappe(path.join("windows", "maal"));
  const lenkemappe = nyMappe(path.join("windows", "lenker"));
  const lenke = path.join(lenkemappe, "leiv");
  fs.symlinkSync(ekte, lenke, "junction");
  const les = (lenkemappensTilgang: ReturnType<typeof over>) => (stier: string[]) => ({
    bruker: BRUKER,
    mapper: stier.map((s, i) => (i === 0 ? profil() : s === lenkemappe ? lenkemappensTilgang : over())),
  });
  // «Endre» for alle brukere på det som lages i mappen: da arver snarveien den regelen.
  const arvbar = { eier: BRUKER, regler: [...profil().regler, regel({ sid: BRUKERE, rettigheter: ENDRE, bareArv: true })] };
  assert.throws(
    () => sikreDatamappe(lenke, undefined, { plattform: "win32", lesTilgang: les(arvbar) }),
    (e: unknown) => e instanceof DatamappeFeil && /stien går gjennom en snarvei i en mappe der andre brukere kan gjøre endringer/.test((e as Error).message),
  );
  // Den samme regelen på en vanlig mappe over datamappen flytter ingenting.
  const vanlig = nyMappe(path.join("windows", "vanlig", "leiv"));
  sikreDatamappe(vanlig, undefined, { plattform: "win32", lesTilgang: (stier) => ({ bruker: BRUKER, mapper: stier.map((s, i) => (i === 0 ? profil() : s === path.dirname(vanlig) ? arvbar : over())) }) });
  // En snarvei i en mappe bare brukeren har tilgang til, godtas.
  sikreDatamappe(lenke, undefined, { plattform: "win32", lesTilgang: les(profil()) });
});

test("Windows: standardmappen i profilen godtas når tilgangen ikke kan leses, også når LEIV_HJEM peker på den", () => {
  const forrige = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, LEIV_HJEM: process.env.LEIV_HJEM, [DATAMAPPE_KONTROLLERT]: process.env[DATAMAPPE_KONTROLLERT] };
  const feiler = () => {
    throw new Error("PowerShell er stengt");
  };
  const iProfil = (navn: string) => {
    const profilmappe = nyMappe(path.join("windows", navn));
    process.env.HOME = profilmappe;
    process.env.USERPROFILE = profilmappe;
    return path.join(profilmappe, ".leiv");
  };
  try {
    // Serveren: LEIV_HJEM er ikke satt. Mappen regnes som godtatt, også for prosessene serveren starter.
    delete process.env.LEIV_HJEM;
    delete process.env[DATAMAPPE_KONTROLLERT];
    const standard = iProfil("profil");
    sikreDatamappe(standard, undefined, { plattform: "win32", lesTilgang: feiler });
    assert.equal(process.env[DATAMAPPE_KONTROLLERT], fs.realpathSync(standard));

    // «leiv mcp» får LEIV_HJEM satt til den samme mappen, og PowerShell er like stengt der.
    delete process.env[DATAMAPPE_KONTROLLERT];
    const mcp = iProfil("profil-mcp");
    process.env.LEIV_HJEM = mcp;
    sikreDatamappe(mcp, undefined, { plattform: "win32", lesTilgang: feiler });

    // En annen mappe fra LEIV_HJEM godtas ikke uten kontroll, og meldingen sier hva som gikk galt.
    const annen = nyMappe(path.join("windows", "valgt"));
    process.env.LEIV_HJEM = annen;
    assert.throws(
      () => sikreDatamappe(annen, undefined, { plattform: "win32", lesTilgang: feiler }),
      (e: unknown) =>
        e instanceof DatamappeFeil &&
        /fikk ikke kontrollert hvem som har tilgang til mappen, fordi Windows PowerShell ikke kunne kjøre/.test((e as Error).message) &&
        /Kontakt IT hvis PowerShell er stengt/.test((e as Error).message) &&
        /fjerne LEIV_HJEM/.test((e as Error).message),
    );

    // Er standardmappen en snarvei til et annet sted, gjelder ikke unntaket. LEIV_HJEM er ikke satt, så det rådet gis ikke.
    delete process.env.LEIV_HJEM;
    const lenket = iProfil("profil-lenke");
    fs.symlinkSync(nyMappe(path.join("windows", "et-annet-sted")), lenket, "junction");
    assert.throws(
      () => sikreDatamappe(lenket, undefined, { plattform: "win32", lesTilgang: feiler }),
      (e: unknown) => e instanceof DatamappeFeil && /Kontakt IT/.test((e as Error).message) && !/LEIV_HJEM/.test((e as Error).message),
    );
  } finally {
    for (const [k, v] of Object.entries(forrige)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("Windows: avvises standardmappen, ber ikke Leiv brukeren fjerne LEIV_HJEM", () => {
  const forrige = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, LEIV_HJEM: process.env.LEIV_HJEM };
  try {
    const profilmappe = nyMappe(path.join("windows", "profil-apen"));
    process.env.HOME = profilmappe;
    process.env.USERPROFILE = profilmappe;
    delete process.env.LEIV_HJEM;
    const apen = (stier: string[]) => ({ bruker: BRUKER, mapper: stier.map((_, i) => (i === 0 ? profil(BRUKER, { sid: BRUKERE, rettigheter: ENDRE }) : over())) });
    assert.throws(
      () => sikreDatamappe(path.join(profilmappe, ".leiv"), undefined, { plattform: "win32", lesTilgang: apen }),
      (e: unknown) =>
        e instanceof DatamappeFeil &&
        /andre brukere kan endre/.test((e as Error).message) &&
        /be IT om hjelp/.test((e as Error).message) &&
        !/LEIV_HJEM/.test((e as Error).message),
    );
  } finally {
    for (const [k, v] of Object.entries(forrige)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("Windows: prosesser serveren starter, stoler på kontrollen serveren har gjort av samme mappe", () => {
  const m = nyMappe(path.join("windows", "arvet"));
  let lest = 0;
  const les = (stier: string[]) => {
    lest++;
    return { bruker: BRUKER, mapper: stier.map((_, i) => (i === 0 ? profil() : over())) };
  };
  const forrige = process.env[DATAMAPPE_KONTROLLERT];
  try {
    process.env[DATAMAPPE_KONTROLLERT] = fs.realpathSync(m);
    sikreDatamappe(m, undefined, { plattform: "win32", lesTilgang: les });
    assert.equal(lest, 0);
    // En annen mappe kontrolleres som vanlig, og blir den godtatt, får prosessene som startes herfra vite det.
    const annen = nyMappe(path.join("windows", "annen"));
    sikreDatamappe(annen, undefined, { plattform: "win32", lesTilgang: les });
    assert.equal(lest, 1);
    assert.equal(process.env[DATAMAPPE_KONTROLLERT], fs.realpathSync(annen));
  } finally {
    if (forrige === undefined) delete process.env[DATAMAPPE_KONTROLLERT];
    else process.env[DATAMAPPE_KONTROLLERT] = forrige;
  }
});

test("Windows: kontrollen av datamappen gir opp før skrivebordsappen slutter å vente på serveren", async () => {
  const { TILGANG_TIDSGRENSE_MS } = await import("../src/windowstilgang.ts");
  const main = fs.readFileSync(path.join(import.meta.dirname, "..", "app", "main.ts"), "utf8");
  const frist = Number(/const STARTFRIST_MS = ([\d_]+);/.exec(main)![1]!.replace(/_/g, ""));
  // Resten av oppstarten skal også rekke å bli ferdig, og feilmeldingen om datamappen rekke frem.
  assert.ok(TILGANG_TIDSGRENSE_MS + 10_000 <= frist, `${TILGANG_TIDSGRENSE_MS} / ${frist}`);
  assert.match(fs.readFileSync(path.join(import.meta.dirname, "..", "src", "windowstilgang.ts"), "utf8"), /timeout: TILGANG_TIDSGRENSE_MS,/);
});
