/** Velkomst og Borealis-oppsett i terminalen første gang Leiv startes. */
import readline from "node:readline/promises";
import { lesKonfig, oppdaterKonfig, BOREALIS_27B, BOREALIS_4B } from "./konfig.js";
import { undersokMaskinvare, anbefalBorealis, BOREALIS_KRAV } from "./maskinvare.js";
import { ollamaTilgjengelig, ollamaModeller, finnBorealis, lastNedModell, ollamaInstruks, installerOllama, startOllamaTjeneste } from "./ollama.js";
import { leivsNettleser, nettleserkoblingFinnes } from "./koblinger/leivs-nettleser.js";
import { lesAktivPython, nedlastingMB, pythonTilbys } from "./python/installasjon.js";

export const farge = {
  marine: (s: string) => `\x1b[38;2;30;72;140m${s}\x1b[0m`,
  rod: (s: string) => `\x1b[38;2;160;40;60m${s}\x1b[0m`,
  fet: (s: string) => `\x1b[1m${s}\x1b[0m`,
  dempet: (s: string) => `\x1b[2m${s}\x1b[0m`,
};

export function logo(): string {
  return [
    "",
    farge.marine("   ╭──────────────────────────────────────╮"),
    farge.marine("   │  ") + farge.fet("✦ Leiv") + farge.dempet("  – KI-agenter på norsk") + farge.marine("         │"),
    farge.marine("   ╰──────────────────────────────────────╯"),
    "",
  ].join("\n");
}

export const HISTORIEN = [
  "Leiv er oppkalt etter Leiv Harang, den første lederen av Nordlysobservatoriet i Tromsø.",
  "Han ledet utforskingen av aurora borealis. Nå leder Leiv arbeidet – og Borealis tar seg av språket.",
];

export const HVORFOR_BOREALIS = [
  "NB Borealis er Nasjonalbibliotekets egen språkmodell, trent på store mengder norsk tekst.",
  "Leiv bruker den til å «språkvaske» tekst agentene skriver, slik at brev, notater og",
  "vedtak blir naturlig, korrekt norsk – på bokmål eller nynorsk.",
  "",
  "  • Den kjører lokalt på maskinen din. Teksten din sendes ikke til noen skytjeneste.",
  "  • Den er gratis og åpen, og utviklet i Norge.",
  "  • Du kan fortsatt bruke Claude, ChatGPT eller andre modeller til selve tenkearbeidet.",
];

/** Spørsmålet etter at NB Borealis er lastet ned. Samme innstilling som «Vask svar automatisk» i Innstillinger. */
export const AUTOVASK_SPORSMAL = "Skal NB Borealis språkvaske Leivs svar automatisk?";

/** Spørsmålet om Leivs nettleser (som bryteren på Klar i veiviseren). Ja er standard. */
export const NETTLESER_SPORSMAL = "Skal agenten kunne lese og bruke nettsider i Leivs nettleser?";

/** Når verken Chrome eller Edge er installert. */
export const NETTLESER_MANGLER = "Leiv fant ikke Google Chrome eller Microsoft Edge. Installer en av dem for å bruke Leivs nettleser.";

/** Spørsmålet om Python for Leiv (som bryteren på Klar i veiviseren). Ja er standard. Bare på Mac. */
export const pythonSporsmal = (mb: number = nedlastingMB()) =>
  `Skal Leiv installere Python med vanlige pakker, slik at agentene kan kjøre små programmer (cirka ${mb} MB)?`;

async function sporJaNei(rl: readline.Interface, sporsmal: string, standardJa = true): Promise<boolean> {
  const svar = (await rl.question(`${sporsmal} ${standardJa ? "[J/n]" : "[j/N]"} `)).trim().toLowerCase();
  if (!svar) return standardJa;
  return ["j", "ja", "y", "yes"].includes(svar);
}

function fremdriftslinje(fullfort: number, total: number): string {
  const andel = total ? fullfort / total : 0;
  const bredde = 30;
  const fylt = Math.round(andel * bredde);
  return `[${"█".repeat(fylt)}${"░".repeat(bredde - fylt)}] ${(andel * 100).toFixed(0).padStart(3)} %  ${(fullfort / 1024 ** 3).toFixed(1)}/${(total / 1024 ** 3).toFixed(1)} GB`;
}

/** Kjører Borealis-introduksjonen og spør om Leivs nettleser. Returnerer når brukeren har valgt. */
export async function borealisIntro(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    await borealisdel(rl, lesKonfig());
    await nettleserdel(rl);
    await pythondel(rl);
  } finally {
    rl.close();
  }
}

/**
 * Leivs nettleser (src/koblinger/leivs-nettleser.ts). Spør bare når Leiv ikke allerede har lagt den til, og brukeren ikke
 * har en nettleserkobling. Ja: er oppsettet ferdig (som ved «leiv oppstart»), legges den til med en gang. Ellers legger
 * Leiv den til når veiviseren i appen er ferdig.
 */
async function nettleserdel(rl: readline.Interface): Promise<void> {
  const k = lesKonfig();
  if (k.leivsNettleser === "lagt-til" || k.leivsNettleser === "hadde" || nettleserkoblingFinnes()) return;
  console.log("");
  if (!leivsNettleser.finn()) {
    console.log(farge.dempet(NETTLESER_MANGLER));
    return;
  }
  const ja = await sporJaNei(rl, NETTLESER_SPORSMAL);
  const etter = oppdaterKonfig((x) => {
    if (!ja) x.leivsNettleser = "av";
    else if (x.leivsNettleser === "av") delete x.leivsNettleser;
  });
  if (ja && etter.oppsettFullfort) leivsNettleser.sikre();
}

/**
 * Python for Leiv (src/python/installasjon.ts). Spør bare på Mac, og bare når Python ikke er installert og brukeren ikke
 * har svart før. Ja lagres som «ja», og serveren installerer i bakgrunnen når den starter.
 */
async function pythondel(rl: readline.Interface): Promise<void> {
  if (!pythonTilbys() || lesAktivPython() || lesKonfig().leivsPython) return;
  console.log("");
  const ja = await sporJaNei(rl, pythonSporsmal());
  oppdaterKonfig((k) => {
    k.leivsPython = ja ? "ja" : "nei";
  });
}

async function borealisdel(rl: readline.Interface, k: ReturnType<typeof lesKonfig>): Promise<void> {
  console.log(logo());
  console.log(farge.fet("Velkommen til Leiv!") + "\n");
  for (const l of HISTORIEN) console.log(farge.dempet(l));
  console.log("");
  console.log(farge.fet("Vi anbefaler at du installerer NB Borealis på maskinen din.\n"));
  for (const l of HVORFOR_BOREALIS) console.log(l);
  console.log("");

  const maskin = await undersokMaskinvare();
  const anbefaling = anbefalBorealis(maskin);
  const ollama = await ollamaTilgjengelig(k.borealis.ollamaUrl);
  const eksisterende = ollama ? finnBorealis(await ollamaModeller(k.borealis.ollamaUrl)) : undefined;

  if (eksisterende) {
    console.log(farge.marine(`✓ Du har allerede Borealis installert (${eksisterende.name}). Den blir brukt til språkvask.`));
    oppdaterKonfig((k) => {
      k.borealis.aktiv = true;
      k.borealis.modell = eksisterende.name;
    });
    return;
  }

  console.log(farge.dempet(`Maskinen din: ${maskin.minneGB} GB minne${maskin.gpuMinneGB ? `, grafikkort med ${maskin.gpuMinneGB} GB` : ""}${maskin.appleSilicon ? ", Apple Silicon" : ""}, ${maskin.ledigDiskGB} GB ledig disk.`));
  console.log(`${anbefaling.krav}`);
  console.log(`${anbefaling.forklaring}\n`);
  console.log("Vi ser at du ikke har denne modellen fra før.");

  if (anbefaling.niva === "ingen") {
    console.log("Leiv fungerer fint uten Borealis. Du kan installere den senere under Innstillinger.");
    return;
  }
  const variant = anbefaling.niva === "4b" ? "4b" : "27b";
  const krav = BOREALIS_KRAV[variant];
  const navn = variant === "4b" ? "NB Borealis 4B" : "NB Borealis 27B";
  const vil = await sporJaNei(rl, `Vil du installere ${navn} nå (ca. ${krav.nedlastingGB} GB)?`);
  if (!vil) {
    oppdaterKonfig((k) => {
      k.borealis.avslatt = true;
      k.borealis.aktiv = false;
    });
    console.log("\nGreit! Leiv brukes uten Borealis. Du kan ombestemme deg når som helst under Innstillinger → Språk.");
    return;
  }

  if (!ollama) {
    const instruks = ollamaInstruks(maskin.plattform);
    console.log("\nBorealis kjøres med Ollama, et gratis program for lokale språkmodeller. Ollama er ikke installert eller kjører ikke.");
    if (instruks.kommando && (await sporJaNei(rl, `Skal Leiv installere Ollama for deg? (${instruks.kommando.visning})`))) {
      const kode = await installerOllama(instruks, (t) => process.stdout.write(farge.dempet(t)));
      if (kode !== 0) {
        console.log(farge.rod(`\nInstallasjonen feilet. Last ned Ollama manuelt fra ${instruks.lenke} og kjør «leiv oppstart» igjen.`));
        return;
      }
    } else {
      console.log(`\n${instruks.manuelt}\nLenke: ${instruks.lenke}\nKjør «leiv oppstart» igjen når Ollama er installert.`);
      return;
    }
    await startOllamaTjeneste({ adresse: k.borealis.ollamaUrl });
    for (let i = 0; i < 20 && !(await ollamaTilgjengelig(k.borealis.ollamaUrl)); i++) await new Promise((r) => setTimeout(r, 1000));
  }

  const modell = variant === "4b" ? BOREALIS_4B : BOREALIS_27B;
  console.log(`\nLaster ned ${navn}. Dette kan ta en stund avhengig av nettet ditt …`);
  let sist = "";
  await lastNedModell(k.borealis.ollamaUrl, modell, (s) => {
    if (s.total && s.completed !== undefined) {
      const linje = fremdriftslinje(s.completed, s.total);
      if (linje !== sist) process.stdout.write(`\r${farge.marine(linje)}`);
      sist = linje;
    } else if (s.status && s.status !== sist) {
      process.stdout.write(`\n${farge.dempet(s.status)}`);
      sist = s.status;
    }
  });
  oppdaterKonfig((k) => {
    k.borealis.aktiv = true;
    k.borealis.modell = modell;
    k.borealis.avslatt = false;
    if (!k.modeller.some((m) => m.modell === modell)) k.modeller.push({ id: `borealis-${variant}`, navn: `${navn} (lokal)`, type: "ollama", modell });
  });
  console.log(farge.marine(`\n\n✓ ${navn} er installert og klar til språkvask.`));
  // Som i veiviseren i appen: på som standard, siden brukeren nettopp valgte Borealis (konfigfeltet autoVask).
  const autoVask = await sporJaNei(rl, AUTOVASK_SPORSMAL);
  oppdaterKonfig((k) => {
    k.autoVask = autoVask;
  });
}
