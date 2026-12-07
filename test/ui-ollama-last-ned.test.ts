/**
 * «Last ned Ollama for meg» og «Installer Ollama og NB Borealis for meg» i grensesnittet: tekstene, tilstanden fra
 * serverens hendelser, stedene knappen står, og ruten POST /api/ollama/last-ned. Bare ren logikk, kildefiler og en
 * server på 127.0.0.1, ingen nettleser og ingen nedlasting.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const { OLLAMATEKSTER, storrelsestekst, nesteTilstand, prosenttekst, mengdetekst, tidsanslag, kanAvbryte, START, OLLAMA_SIDE } = await import("../ui/src/ollamanedlasting.ts");

const rotmappe = path.resolve(import.meta.dirname, "..");
const les = (fil: string) => fs.readFileSync(path.join(rotmappe, fil), "utf8");

test("tekstene forklarer Ollama, samlet størrelse, et anslag for tiden, og at ingenting sendes ut", () => {
  assert.equal(OLLAMATEKSTER.knappBegge, "Installer Ollama og NB Borealis for meg");
  assert.equal(OLLAMATEKSTER.knappOllama, "Last ned Ollama for meg");
  assert.equal(OLLAMATEKSTER.knappBareOllama, "Bare Ollama (uten NB Borealis)");
  assert.match(OLLAMATEKSTER.hvaErOllama, /gratis program som kjører språkmodeller på din egen maskin/);
  // Ikke «NB Borealis kjører i Ollama» to ganger under Borealis-spørsmålet.
  assert.doesNotMatch(OLLAMATEKSTER.hvaErOllama, /Borealis/);
  assert.match(OLLAMATEKSTER.avbrytes, /avbryte når som helst/);
  assert.match(OLLAMATEKSTER.personvern, /sendes ingenting ut av maskinen/);
  assert.equal(
    storrelsestekst("cirka 250 MB", 0.23, { variant: "4b", nedlastingGB: 3.3 }),
    "Leiv laster ned Ollama (cirka 250 MB) og deretter NB Borealis 4B (cirka 3,3 GB). Cirka 3,5 GB i alt. Med vanlig bredbånd tar det ofte 5–15 minutter.",
  );
  assert.equal(storrelsestekst("cirka 2 GB", 2), "Leiv laster ned Ollama (cirka 2 GB). Med vanlig bredbånd tar det ofte 3–10 minutter.");
  assert.equal(tidsanslag(0.23), "Med vanlig bredbånd tar det ofte under 5 minutter.");
  assert.match(tidsanslag(5.3), /10–20 minutter/);
  assert.equal(OLLAMATEKSTER.trinn1, "Trinn 1 av 2: Ollama");
  assert.equal(OLLAMATEKSTER.trinn2, "Trinn 2 av 2: NB Borealis");
  assert.equal(OLLAMATEKSTER.sjekkIgjen, "Jeg har installert Ollama selv, sjekk igjen");
  assert.equal(OLLAMATEKSTER.finnerIkke, "Leiv finner fortsatt ikke Ollama.");
  assert.match(OLLAMATEKSTER.gaVidere, /gå videre imens/);
});

test("tilstanden: prosent under nedlastingen, tekst for kontroll og start, og lenken til ollama.com ved feil", () => {
  let t = nesteTilstand({ ...START, bestilt: "begge" }, { type: "fremdrift", steg: "laster-ned", tekst: "Laster ned Ollama …", lastet: 75e6, totalt: 234e6 });
  assert.equal(t.fase, "arbeider");
  assert.equal(prosenttekst(t.andel), "32 %");
  // Hvor mye som gjenstår, og hva som er bestilt, følger med.
  assert.equal(mengdetekst(t.lastet, t.totalt), "75 av 234 MB");
  assert.equal(mengdetekst(1.2e9, 2e9), "1,2 av 2 GB");
  assert.equal(mengdetekst(5, undefined), "");
  assert.equal(t.bestilt, "begge");
  assert.equal(kanAvbryte(t), true);
  // Installasjonsprogrammet på Windows kan ikke avbrytes.
  assert.equal(kanAvbryte(nesteTilstand(t, { type: "fremdrift", steg: "installerer", tekst: "Installerer Ollama …" })), false);
  t = nesteTilstand(t, { type: "fremdrift", steg: "kontrollerer", tekst: "Kontrollerer at fila er hel og kommer fra Ollama …" });
  assert.equal(t.andel, null);
  assert.equal(prosenttekst(t.andel), "");
  assert.match(t.tekst, /^Kontrollerer/);
  t = nesteTilstand(t, { type: "fremdrift", steg: "starter", tekst: "Starter Ollama …" });
  assert.equal(t.tekst, "Starter Ollama …");
  assert.equal(nesteTilstand(t, { type: "ferdig" }).fase, "ferdig");
  assert.equal(nesteTilstand(t, { type: "ferdig" }).bestilt, "begge");
  const feil = nesteTilstand(t, { type: "feil", melding: "Ollama er installert, men svarer ikke ennå. Vent litt og trykk på knappen igjen.", kode: "start" });
  assert.equal(feil.fase, "feil");
  assert.equal(feil.kode, "start");
  assert.equal(feil.lenke, OLLAMA_SIDE);
  assert.equal(OLLAMA_SIDE, "https://ollama.com/download");
});

test("knappen står i veiviseren, under Språk og Borealis og under Modeller, og ingen sted åpner bare ollama.com", () => {
  const veiviser = les("ui/src/sider/Veiviser.tsx");
  // Borealis-trinnet: én samlet knapp, og nedlastingen av Borealis starter når Ollama svarer.
  assert.match(veiviser, /<LastNedOllamaVisning[\s\S]*?borealis=\{\{ variant: b\.variant, nedlastingGB: krav\.nedlastingGB \}\}[\s\S]*?etterpa=\{\(\) => b\.installer\(\)\}/);
  // «Neste» vises mens Ollama lastes ned, så brukeren ikke sitter fast på trinnet.
  assert.match(veiviser, /const visNeste = [^;]*\|\| ollamaNed\.arbeider;/);
  // Ollama som allerede svarer, gir ikke knappen (statusen brukes).
  assert.match(veiviser, /const trengerOllama = [^;]*!status\.ollama\.tilgjengelig;/);
  // «Jeg har installert Ollama selv, sjekk igjen» gir alltid et svar.
  assert.match(veiviser, /b\.installer\(undefined, \{ meldIkkeFunnet: true \}\)/);
  assert.match(veiviser, /if \(valg\.meldIkkeFunnet\) settFeil\(OLLAMATEKSTER\.finnerIkke\)/);
  assert.doesNotMatch(veiviser, /title="Jeg har installert Ollama"/, "betydningen står i knappeteksten, ikke bare i title");
  // Trinn 2 av 2 når Borealis lastes ned etter Ollama, og Ollama med i tallet for nedlasting.
  assert.match(veiviser, /OLLAMATEKSTER\.trinn2/);
  assert.match(veiviser, /krav\.nedlastingGB \+ \(trengerOllama && lastNedForDeg \? lastNedForDeg\.gb : 0\)/);
  // Homebrew og winget under «Andre måter» (`andre`), ikke ved siden av hovedknappen.
  assert.match(veiviser, /andre=\{[\s\S]*?Installer med \$\{kommando\.visning\.startsWith\("brew"\) \? "Homebrew" : "winget"\}/);
  // KI-trinnet: bare Ollama.
  assert.match(veiviser, /<LastNedOllama instruks=\{status\.ollama\.instruks\} etterpa=\{sjekkIgjen\}/);
  const innstillinger = les("ui/src/sider/Innstillinger.tsx");
  assert.match(innstillinger, /<LastNedOllamaVisning[\s\S]*?await velgBorealis\(forslagVariant\)/);
  assert.match(innstillinger, /status\.anbefaling\.niva === "27b" \? "27b" : "4b"/, "27B bare med nok minne");
  assert.doesNotMatch(innstillinger, /Hent Ollama/);
  const oppsett = les("ui/src/komponenter/ModellOppsett.tsx");
  assert.match(oppsett, /<LastNedOllama instruks=\{status\.ollama\.instruks\} etterpa=\{oppdaterAlt\}/);
  const velger = les("ui/src/komponenter/samtale/ModellVelger.tsx");
  assert.doesNotMatch(velger, /window\.open\("https:\/\/ollama\.com\/download"/);
  assert.match(innstillinger, /ollamaNed\.start\(oppdater, "ollama"\)/, "«Bare Ollama» bestiller bare Ollama");
  const komponent = les("ui/src/komponenter/LastNedOllama.tsx");
  // Avbryt (ikke under installasjonen), prosent, mengde og reserve-lenken.
  assert.match(komponent, /kanAvbryte\(t\) &&/);
  assert.match(komponent, /prosenttekst\(t\.andel\)/);
  assert.match(komponent, /mengdetekst\(t\.lastet, t\.totalt\)/);
  assert.match(komponent, /OLLAMATEKSTER\.reserve/);
  assert.match(komponent, /"\/ollama\/last-ned"/);
  // Kontrollen står synlig, ikke bare i title.
  assert.match(komponent, /<p className="lno-tekst lno-dempet">\{OLLAMATEKSTER\.kontroll\}<\/p>/);
  assert.doesNotMatch(komponent, /title=\{OLLAMATEKSTER\.kontroll\}/);
  // Den felles tilstanden settes tilbake når det som skulle skje etterpå er ferdig, og feil der fanges.
  assert.match(komponent, /if \(felles === ferdig\) sett\(START\)/);
  assert.match(komponent, /try \{\s*await etterpa\?\.\(\);\s*\} catch/);
  // Knappene og fremdriften står ikke midt på siden under Språk og Borealis.
  const css = les("ui/src/stiler/sider.css");
  assert.match(css, /\.lno \{[^}]*align-items: stretch/);
});

test("nedlastingen av NB Borealis kan avbrytes i veiviseren og under Innstillinger", () => {
  assert.equal(OLLAMATEKSTER.borealisAvbrutt, "Nedlastingen av NB Borealis er avbrutt. Du kan starte den igjen når du vil.");
  const veiviser = les("ui/src/sider/Veiviser.tsx");
  // Forbindelsen får et signal, og Avbryt står ved fremdriften for NB Borealis.
  assert.match(veiviser, /"\/borealis\/installer", \{ variant: v \}[\s\S]*?\}, k\.signal\);/);
  // Avbryt står inne i blokken som bare vises under nedlastingen.
  assert.match(veiviser, /\{b\.modus === "laster" && \(\s*<div className="vv-fremdrift"[^]*?b\.avbryt\(\);[^]*?\{OLLAMATEKSTER\.avbryt\}\s*<\/button>\s*<\/div>\s*\)\}/);
  // Avbrutt er ingen feil: trinnet går tilbake dit det var, og meldingen står i en live-region som alltid finnes.
  assert.match(veiviser, /if \(k\.signal\.aborted\) \{\s*settAvbrutt\(true\);\s*settModus\(forrige\);/);
  assert.match(veiviser, /<div role="status">\{b\.avbrutt && b\.modus !== "laster" && <p [^>]*>\{OLLAMATEKSTER\.borealisAvbrutt\}<\/p>\}<\/div>/);
  // Bare én nedlasting om gangen, så Avbryt alltid når den som pågår. Meldingen forsvinner ved et nytt valg.
  assert.match(veiviser, /const installer = async \([^)]*\) => \{\s*if \(opptatt\.current\) return;\s*opptatt\.current = true;/);
  for (const f of ["lastNed", "avsla", "brukModell"]) {
    assert.match(veiviser, new RegExp(`const ${f} = async \\([^)]*\\)[^{]*\\{\\s*settFeil\\(""\\);\\s*settAvbrutt\\(false\\);`), f);
  }
  const innstillinger = les("ui/src/sider/Innstillinger.tsx");
  assert.match(innstillinger, /"\/borealis\/installer", \{ variant \}[\s\S]*?\}, k\.signal\);/);
  assert.match(innstillinger, /\{laster && \(\s*<div className="in-nedlasting"[^]*?fokusNarBorte\(e\.currentTarget, \(\) => document\.getElementById\("in-tittel"\)\);\s*stoppBorealis\.current\?\.abort\(\);[^]*?\{OLLAMATEKSTER\.avbryt\}\s*<\/button>\s*<\/div>\s*\)\}/);
  assert.match(innstillinger, /if \(stoppBorealis\.current\?\.signal\.aborted\) \{\s*settBorealisAvbrutt\(true\);/);
  assert.match(innstillinger, /<div role="status">\{borealisAvbrutt && !laster && <p [^>]*>\{OLLAMATEKSTER\.borealisAvbrutt\}<\/p>\}<\/div>/);
  assert.match(innstillinger, /const velgBorealis = async \([^)]*\) => \{\s*settFeil\(null\);\s*settBorealisAvbrutt\(false\);/);
});

test("POST /api/ollama/last-ned svarer med en norsk feil og lenken til ollama.com på Linux", { skip: process.platform !== "linux" }, async () => {
  const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-ollama-rute-")));
  process.env.LEIV_HJEM = path.join(rot, ".leiv");
  process.env.HOME = rot;
  process.env.LEIV_INGEN_SKALLMILJO = "1";
  process.env.OLLAMA_HOST = "127.0.0.1:9";
  const { startServer } = await import("../src/server.ts");
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const port = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  const leiv = await startServer({ port, planlegger: false });
  try {
    const r = await fetch(`${leiv.url}/api/ollama/last-ned`, { method: "POST", headers: { "x-leiv-token": leiv.token, "content-type": "application/json" }, body: "{}" });
    const hendelser = (await r.text()).split("\n\n").filter((d) => d.startsWith("data: ")).map((d) => JSON.parse(d.slice(6)));
    const feil = hendelser.find((h) => h.type === "feil");
    assert.ok(feil, JSON.stringify(hendelser));
    assert.match(feil.melding, /bare laste ned Ollama for deg på Mac og Windows/);
    assert.equal(feil.lenke, "https://ollama.com/download");
  } finally {
    await leiv.stopp();
    fs.rmSync(rot, { recursive: true, force: true });
  }
});
