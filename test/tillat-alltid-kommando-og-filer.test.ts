/**
 * «Tillat alltid» på en kommando gjelder bare Leivs eget kjor_kommando. Lesekommandoer lagres uten advarsel
 * (test/tillat-alltid-lesekommandoer.test.ts), andre kommandoer i kjor_kommando får kjor1: etter advarselen
 * (test/tillat-alltid-alle-kommandoer.test.ts), og Bash får aldri valget. Claude Code kjører kommandoer gjennom det samme
 * verktøyet, og dens egne Bash, PowerShell og Monitor er slått av (får de likevel et kort, har det aldri valget). Slike kommandoer gjør det
 * samme uansett hva filene inneholder, så valget står når Claude Code endrer en fil (Write, Edit). Når arbeidsmappen i samtalen byttes, glemmes valgene for kommandoer, mens
 * valgene for filverktøy og nettsteder står. Leivs egen løkke prøves i test/godkjenning-tur.test.ts. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-alltid-kommando-")));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
const arbeid = path.join(rot, "Analyse");
const annen = path.join(rot, "Annet");
fs.mkdirSync(arbeid);
fs.mkdirSync(annen);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { vurderInternGodkjenning } = await import("../src/agent/interngodkjenning.ts");
const { nyOkt, byttArbeidsmappe } = await import("../src/okter.ts");
const { claudeArgumenter } = await import("../src/leverandorer/ekstern.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

function lagTur() {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  const kort: string[] = [];
  const tur = {
    okt,
    arbeidsmappe: arbeid,
    signal: new AbortController().signal,
    emit: (h: { type: string; navn?: string }) => {
      if (h.type === "godkjenning") kort.push(String(h.navn));
    },
    vent: async () => "alltid" as const,
  };
  return { okt, kort, tur };
}

test("Leivs kjor_kommando: en lesende kommando som er tillatt alltid, står etter at agenten har endret en fil", async () => {
  const { okt, kort, tur } = lagTur();
  fs.writeFileSync(path.join(arbeid, "data.csv"), "a\nb\n");
  const kommando = () => vurderInternGodkjenning({ okt: okt.id, navn: "kjor_kommando", input: { kommando: "pwd; wc -l data.csv" } }, tur as never);
  const skriv = (fil: string) => vurderInternGodkjenning({ okt: okt.id, navn: "Write", input: { file_path: path.join(arbeid, fil), content: "1\n" } }, tur as never);

  assert.deepEqual(await kommando(), { godkjent: true });
  assert.deepEqual(await kommando(), { godkjent: true });
  assert.deepEqual(kort, ["kjor_kommando"], "samme kommando spør ikke igjen");

  assert.deepEqual(await skriv("data.csv"), { godkjent: true });
  assert.deepEqual(kort, ["kjor_kommando", "Write"]);
  assert.equal(okt.alltidTillatt.length, 2, "valget for kommandoen står");
  assert.deepEqual(await kommando(), { godkjent: true });
  assert.deepEqual(kort, ["kjor_kommando", "Write"]);
});

test("Claude Codes Bash: et svar med «alltid» lagres ikke, og kommandoen får kortet hver gang", async () => {
  const { okt, kort, tur } = lagTur();
  const bash = () => vurderInternGodkjenning({ okt: okt.id, navn: "Bash", input: { command: "pwd; wc -l data.csv" } }, tur as never);
  assert.deepEqual(await bash(), { godkjent: true });
  assert.deepEqual(await bash(), { godkjent: true });
  assert.deepEqual(kort, ["Bash", "Bash"]);
  assert.deepEqual(okt.alltidTillatt, []);
});

test("når arbeidsmappen byttes, glemmes valgene for kommandoer, men ikke for filer og nettsteder", () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  okt.alltidTillatt.push("kommando:python3 analyse.py", `fil:skriv_fil@${arbeid}`, "domene:nav.example");
  byttArbeidsmappe(okt, annen);
  assert.deepEqual(okt.alltidTillatt, [`fil:skriv_fil@${arbeid}`, "domene:nav.example"]);
});

test("Claude Code kjører kommandoer gjennom Leivs kjor_kommando: egne kommandoverktøy er slått av, og «Tillat alltid» på ls -la står", async () => {
  const tom = { servere: {}, tillatt: [], nektet: [], ekstraArgumenter: [], codexKonfig: [], codexMiljo: {}, trengerGodkjenning: false, koblinger: [], meldinger: [] };
  for (const tilgang of ["spor-forst", "full"] as const) {
    const arg = claudeArgumenter({ systemFil: "/tmp/s.md", mcpFil: "/tmp/m.json", tilgang, avslatteGrupper: [], koblinger: tom as never, planlagt: false, arbeidsmappe: arbeid });
    const nektet = arg[arg.indexOf("--disallowedTools") + 1]!.split(" ");
    const verktoy = arg[arg.indexOf("--tools") + 1]!.split(",");
    for (const navn of ["Bash", "PowerShell", "Monitor"]) {
      assert.ok(nektet.includes(navn), `${navn} er slått av (${tilgang})`);
      assert.ok(!verktoy.includes(navn), `${navn} står ikke i --tools (${tilgang})`);
    }
  }

  const { okt, kort, tur } = lagTur();
  const ls = () => vurderInternGodkjenning({ okt: okt.id, navn: "kjor_kommando", input: { kommando: "ls -la" } }, tur as never);
  assert.deepEqual(await ls(), { godkjent: true });
  assert.deepEqual(kort, ["kjor_kommando"]);
  assert.deepEqual(okt.alltidTillatt, [`kommando:ls -la\0lese2:${arbeid}`]);
  assert.deepEqual(await ls(), { godkjent: true });
  assert.deepEqual(kort, ["kjor_kommando"], "neste ls -la godkjennes uten kort");
});

test("docs/personvern.md sier at resultatet av kommandoer sjekkes, og at agenten bruker Leivs kommandoverktøy", () => {
  const tekst = fs.readFileSync(new URL("../docs/personvern.md", import.meta.url), "utf8");
  const avsnitt = tekst.split("\n").find((l) => l.startsWith("**Hva som blir sjekket.**"));
  assert.ok(avsnitt, "avsnittet om hva som blir sjekket finnes");
  assert.match(avsnitt, /resultatet av kommandoer/);
  assert.doesNotMatch(avsnitt, /Alle kommandoer får kortet/);
  assert.match(tekst, /\*\*Kommandoer\.\*\* Agenten bruker Leivs kommandoverktøy\./);
  assert.doesNotMatch(tekst, /Claude Codes egne kommandoverktøy \(Bash, PowerShell og Monitor\) må alltid godkjennes/);
});
