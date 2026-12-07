/**
 * Det agentene får vite om figurer: seksjonen i SYSTEM_PROMPT.md ordrett og
 * rett etter «# Word, PowerPoint og Excel», linjene med `lag_figur` borte når gruppen «Figurer» er av, ingen av
 * verktøyene i den korte instruksen, avsnittet sist i MCP_TILLEGG, og ferdigheten.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = path.resolve(import.meta.dirname, "..");
const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-figur-instruks-")));
process.env.HOME = rot;
process.env.LEIV_HJEM = path.join(rot, ".leiv");
fs.mkdirSync(process.env.LEIV_HJEM, { recursive: true });

const { byggSystemprompt, kortSystemprompt, MCP_TILLEGG } = await import("../src/agent/systemprompt.ts");
const { lesKonfig } = await import("../src/konfig.ts");

const SEKSJON = `# Figurer og tabeller
- Leiv tegner grafer og diagrammer selv, med verktøytips, menyer og filtre, i svaret og i panelet Filer. Si aldri at du ikke kan lage interaktive figurer.
- Se på CSV- og Excel-filer med \`les_tabell\` først. Da får du kolonnenavn, typer og summer, også uten Python.
- Lag grafer og diagrammer med \`lag_figur\`, ikke med matplotlib eller et skript, med mindre brukeren ber om det.
- Vis figuren med linjen \`lag_figur\` gir tilbake, for eksempel \`![Hva figuren viser](figurer/bnp.vl.json "Figur 1: BNP")\`.
- Skal figuren inn i en presentasjon eller et dokument, bruker du PNG-filen fra \`lag_figur\` og beskrivelsen som tekstalternativ.
- Skal brukeren kunne sortere eller filtrere en tabell, lager du en CSV- eller Excel-fil og lenker til den alene i et avsnitt. I panelet Filer kan brukeren sortere og filtrere tabellen og se sammendrag. Lag ikke HTML for det.
- Trenger du noe \`lag_figur\` ikke kan, kan du lage én selvstendig HTML-fil og lenke til den alene i et avsnitt. Leiv kjører den isolert, uten nett, og bare i skrivebordsappen. Legg dataene i filen, og bruk ingen adresser på nettet, lenker eller kopieringsknapper. Chart.js og D3 finnes lokalt: \`<script src="/vis/bib/chart.js"></script>\` og \`<script src="/vis/bib/d3.js"></script>\`.`;

const valg = (ekstra: Record<string, unknown> = {}) => ({ konfig: lesKonfig(), arbeidsmappe: rot, tilgang: "spor-forst" as const, leverandor: "anthropic" as const, borealisInstallert: false, ...ekstra });

test("seksjonen står ordrett rett etter «# Word, PowerPoint og Excel» og før «# Koblinger» (8.1)", () => {
  const mal = fs.readFileSync(path.join(REPO, "SYSTEM_PROMPT.md"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(mal.includes(`${SEKSJON}\n\n# Koblinger: e-post, kalender, nettleser og andre verktøy`));
  const overskrifter = [...mal.matchAll(/^# .+$/gm)].map((m) => m[0]);
  const i = overskrifter.indexOf("# Figurer og tabeller");
  assert.equal(overskrifter[i - 1], "# Word, PowerPoint og Excel");
  assert.equal(overskrifter[i + 1], "# Koblinger: e-post, kalender, nettleser og andre verktøy");
  assert.ok(byggSystemprompt(valg()).includes(SEKSJON));
});

test("med gruppen «Figurer» av forsvinner linjene som nevner lag_figur (8.1)", () => {
  const av = byggSystemprompt(valg({ avslatteGrupper: ["figurer"] }));
  assert.doesNotMatch(av, /`lag_figur`/);
  assert.ok(av.includes("Se på CSV- og Excel-filer med `les_tabell` først."), "les_tabell står (filer-les kan ikke slås av)");
  assert.ok(av.includes("# Figurer og tabeller\n- Leiv tegner grafer og diagrammer selv"));
  // Fra avsnittet lokke.ts legger til når grupper er slått av.
  const viaTillegg = byggSystemprompt(valg({ tillegg: ["# Slått av av brukeren\nBrukeren har slått av disse verktøyene i denne samtalen: Endre filer, Figurer. Ikke prøv å bruke dem. Si fra hvis oppgaven krever dem."] }));
  assert.doesNotMatch(viaTillegg, /`lag_figur`/);
  const annet = byggSystemprompt(valg({ tillegg: ["# Slått av av brukeren\nBrukeren har slått av disse verktøyene i denne samtalen: Endre filer. Ikke prøv å bruke dem."] }));
  assert.match(annet, /`lag_figur`/);
});

test("den korte instruksen nevner ingen av verktøyene", () => {
  const kort = kortSystemprompt({ konfig: lesKonfig() });
  assert.doesNotMatch(kort, /lag_figur|les_tabell|Figurer og tabeller/);
});

test("avsnittet sist i MCP_TILLEGG, uten les_fil og list_mappe (8.2)", () => {
  const avsnitt =
    "\n\n# Figurer og tabeller i Leiv\nServeren «leiv» har også `lag_figur` og `les_tabell`. Grafer og diagrammer lager du med `lag_figur`, ikke med matplotlib, et skript eller en HTML-fil, med mindre brukeren ber om det. Verktøyet gir deg et bilde av figuren og linjen som viser den i svaret. Tall i CSV- og Excel-filer ser du på med `les_tabell`. Skal brukeren kunne sortere eller filtrere en tabell, lager du en CSV- eller Excel-fil og lenker til den alene i et avsnitt. I panelet Filer kan brukeren sortere og filtrere tabellen og se sammendrag. Lag ikke HTML for det.";
  assert.ok(MCP_TILLEGG.endsWith(avsnitt));
  assert.doesNotMatch(avsnitt, /les_fil|list_mappe/);
});

test("ferdigheten figurer: frontmatter, under 250 linjer, fem eksempler med bare parametrene i skjemaet (8.4)", () => {
  const tekst = fs.readFileSync(path.join(REPO, "ferdigheter", "figurer", "SKILL.md"), "utf8");
  assert.ok(tekst.startsWith("---\nnavn: figurer\ntittel: Figurer og tabeller\nbeskrivelse: Bruk når du skal vise tall som en figur eller se etter mønstre i en tabell.\nkategori: arbeid\nkilder: Leiv, Vega-Lite 6\n---\n"));
  assert.ok(tekst.split("\n").length < 250);
  const blokker = [...tekst.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]!) as Record<string, unknown>);
  assert.equal(blokker.length, 5);
  for (const b of blokker) {
    assert.ok(typeof b.navn === "string" && typeof b.tittel === "string" && typeof b.beskrivelse === "string");
    assert.ok(("type" in b) !== ("spesifikasjon" in b), "enten enkel eller full form");
  }
  assert.ok(blokker.some((b) => b.meny) && blokker.some((b) => JSON.stringify(b).includes('"facet"')) && blokker.some((b) => JSON.stringify(b).includes('"interval"')));
  assert.match(tekst, /add_picture/);
  assert.match(tekst, /python-docx|from docx/);
  assert.match(tekst, /pptxgenjs/);
  assert.match(tekst, /descr/);
});
