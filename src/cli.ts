#!/usr/bin/env node
/** Kommandolinjen til Leiv. Skriv «leiv hjelp» for oversikt. */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { beskyttTidligereNokler } from "./nokkelhvelv.js";
import { startServer, STANDARD_PORT } from "./server.js";
import { lesKonfig, sikreDatamappe } from "./konfig.js";
import { startTjenestelogg } from "./loggvask.js";
import { borealisIntro, farge, logo } from "./oppstart.js";
import { startMcpServer } from "./mcp.js";
import { sprakvask } from "./borealis.js";
import { oppdaterLovdata, sokLov, hentParagrafFraTekst, lovdataStatus } from "./lovdata.js";
import { listFerdigheter } from "./innhold.js";
import { nyOkt } from "./okter.js";
import { kjorTur } from "./agent/lokke.js";
import { startGodkjenningstjeneste } from "./agent/interngodkjenning.js";
import { kommandoIGodkjenning, terminalsporsmal, utenStyretegn } from "./terminaltekst.js";
import type { Hendelse } from "./agent/typer.js";
import { listOppgaver, listKjoringer } from "./planlegger/planlegger.js";
import { beskrivTidsplan, formaterTidspunkt, nesteKjoringer, TIDSSONE } from "./planlegger/tidsplan.js";
import { autostartStatus, slaAvAutostart, slaPaAutostart } from "./autostart.js";
import { listKoblinger, koblingsstatus, testKobling, lukkKoblinger } from "./koblinger/index.js";
import { finnKatalog } from "./koblinger/katalog.js";
import { klientbevis, lesTilgangsnokkel, tilgangsbevis } from "./tilgang.js";
import { tolkArgumenter } from "./argumenter.js";
import { standardUtenTilsyn } from "./agenter/tilgjengelighet.js";
import { ingenLedigPort, startSkrivebordsserver } from "./skrivebord/inngang.js";
import { VERSJON } from "./versjon.js";
import { lesForstePort } from "./portvalg.js";
import { apneAdresseSikkert } from "./apne-adresse.js";
import { system32 } from "./systemprogram.js";
import { VILKAR_CLI, VILKAR_VERSJON, godtaVilkar, kreverVilkar, lesVilkar, vilkarErGodtatt, vilkarGodtatt } from "./vilkar.js";

/** Windows: serveren kjører fra System32 (se `start`). Finnes ikke mappen, står arbeidsmappen som den er. */
function tilSystem32(): void {
  try {
    process.chdir(system32());
  } catch {}
}

const HJELP = `${logo()}
${farge.fet("Bruk:")} leiv <kommando> [valg]

${farge.fet("Kommandoer")}
  start               Starter Leiv og åpner arbeidsflaten i nettleseren (standard)
  oppstart            Kjører velkomsten og Borealis-oppsettet på nytt
  kjor "<oppdrag>"    Gir et oppdrag til agenten direkte i terminalen
  vask [fil]          Språkvasker tekst med NB Borealis (fra fil eller standard inn)
  lov oppdater        Laster ned gjeldende lover fra Lovdata (åpne data)
  lov sok <ord>       Søker i gjeldende lover
  lov vis <lov> <§>   Viser en paragraf, f.eks. «leiv lov vis forvaltningsloven 24»
  ferdigheter         Lister ferdighetene agentene kan bruke
  modeller            Lister modellene du har koblet til
  planlagte           Lister de planlagte oppgavene og når de kjører neste gang
  koblinger           Lister koblingene (e-post, kalender, nettleser, verktøy)
  koblinger test <id> Tester en kobling
  tjeneste            Kjører Leiv i bakgrunnen uten å åpne nettleseren (for planlagte oppgaver)
  autostart på|av     Slår automatisk oppstart av tjenesten ved innlogging på eller av
  autostart status    Viser om automatisk oppstart er på
  mcp                 Kjører Leivs norske verktøy som MCP-server (stdio)
  vilkar              Viser brukervilkårene og om du har godtatt dem
  vilkar --godta      Godtar brukervilkårene (du bekrefter at du er 18 år eller eldre og har lest dem)
  filvisning          Viser om LibreOffice, bilder av sider og figurer virker (JSON)
  versjon             Viser versjonen (også «--version»)
  hjelp               Viser denne hjelpen (også «--help» og «-h»)

${farge.fet("Valg")}
  --port <nr>         Port for arbeidsflaten (standard ${STANDARD_PORT})
  --ikke-apne         Ikke åpne nettleseren automatisk
  --modell <id>       Velg modell for «kjor»
  --mappe <sti>       Arbeidsmappe for «kjor» (standard: gjeldende mappe)
  --full              Gi agenten full tilgang i «kjor» (ellers spør den først)
  --nynorsk           Bruk nynorsk i «vask»
  --stil <stil>       klarspråk, formell eller uformell i «vask»
  --godta             Godta brukervilkårene i «vilkar»

${farge.dempet("Du må godta brukervilkårene før du kan bruke Leiv. Til da virker bare kommandoene som ikke sender noe ut,\nkjører agenten eller laster ned noe: start, tjeneste, vilkar, lov sok, lov vis, ferdigheter, modeller, planlagte,\nkoblinger, autostart av og status, filvisning, versjon og hjelp.")}
`;

const STATUSTEKST: Record<string, string> = {
  kjorer: "kjører",
  ferdig: "ferdig",
  feil: "feilet",
  avbrutt: "avbrutt",
  "hoppet-over": "hoppet over",
};
/** Samme navn som i grensesnittet (Koblinger → Godkjenning). */
const REGELTEKST: Record<string, string> = { endringer: "Spør ved endringer", alltid: "Spør alltid", aldri: "Spør aldri" };

function valg(args: string[], navn: string): string | undefined {
  const i = args.indexOf(`--${navn}`);
  return i >= 0 ? args[i + 1] : undefined;
}
const flagg = (args: string[], navn: string) => args.includes(`--${navn}`);


/** Stopper serveren pent ved Ctrl+C og når systemet ber tjenesten avslutte (SIGTERM). Kode 0, så tjenesten ikke startes på nytt. */
function stoppVedSignal(stopp: () => Promise<void>) {
  let stopper = false;
  const avslutt = () => {
    if (stopper) process.exit(0);
    stopper = true;
    const nod = setTimeout(() => process.exit(0), 5000);
    nod.unref();
    void stopp()
      .catch(() => {})
      .finally(() => process.exit(0));
  };
  process.on("SIGINT", avslutt);
  process.on("SIGTERM", avslutt);
}

interface KjorendeLeiv {
  adresse: string;
  nokkel: string;
  /** true hvis denne prosessen kjører de planlagte oppgavene. */
  planlegger: boolean;
}

/**
 * Kontakter Leiv på porten med nøkkelen fra datamappen (se tilgang.ts). Gir null når ingenting svarer, og «fremmed» når noe
 * annet enn denne brukerens Leiv svarer (for eksempel et program fra en annen bruker på samme maskin). Da skal «leiv» ikke
 * åpne nettleseren mot porten: en falsk arbeidsflate kunne bedt om API-nøkler og passord.
 */
async function kontaktLeiv(port: number): Promise<KjorendeLeiv | "fremmed" | null> {
  const adresse = `http://127.0.0.1:${port}`;
  const nokkel = lesTilgangsnokkel(port);
  const utfordring = crypto.randomBytes(16).toString("hex");
  let r: Response;
  try {
    r = await fetch(`${adresse}/api/leiv`, {
      headers: nokkel ? { "x-leiv-klientbevis": klientbevis(nokkel, utfordring), "x-leiv-utfordring": utfordring } : {},
      redirect: "manual",
      signal: AbortSignal.timeout(2000),
    });
  } catch {
    return null;
  }
  if (!nokkel || r.status !== 200 || r.headers.get("x-leiv-bevis") !== tilgangsbevis(nokkel, utfordring)) return "fremmed";
  const data = (await r.json().catch(() => ({}))) as { planlegger?: boolean };
  return { adresse, nokkel, planlegger: Boolean(data.planlegger) };
}

/**
 * Finner en Leiv som allerede kjører på portene «leiv tjeneste» bruker (4790–4799). Kjører flere, velges den som kjører
 * de planlagte oppgavene. Da åpner «leiv» den i stedet for å starte en ny prosess som bare kan følge med.
 */
async function finnKjorendeLeiv(forste: number): Promise<KjorendeLeiv | null> {
  let forsteFunnet: KjorendeLeiv | null = null;
  for (let port = forste; port < forste + 10; port++) {
    const leiv = await kontaktLeiv(port);
    if (!leiv || leiv === "fremmed") continue;
    if (leiv.planlegger) return leiv;
    forsteFunnet ??= leiv;
  }
  return forsteFunnet;
}

/** Åpner arbeidsflaten til en Leiv som kjører: nettleseren får en engangskode, som serveren bytter mot en øktnøkkel. */
async function apneKjorende(leiv: KjorendeLeiv): Promise<void> {
  try {
    const r = await fetch(`${leiv.adresse}/api/engangskode`, {
      method: "POST",
      headers: { "x-leiv-token": leiv.nokkel },
      signal: AbortSignal.timeout(3000),
    });
    const { kode } = (await r.json()) as { kode?: string };
    if (!r.ok || !kode) throw new Error(`svar ${r.status}`);
    // Adressen har en engangskode. Den skal ikke stå i argumentene til en prosess andre brukere kan lese (se apne-adresse.ts).
    apneAdresseSikkert(`${leiv.adresse}/?kode=${encodeURIComponent(kode)}`);
  } catch (e) {
    console.error(farge.rod(`Kunne ikke åpne arbeidsflaten (${e instanceof Error ? e.message : String(e)}). Prøv «leiv» på nytt.`));
    process.exitCode = 1;
  }
}

async function lesStdin(): Promise<string> {
  const deler: Buffer[] = [];
  for await (const d of process.stdin) deler.push(d as Buffer);
  return Buffer.concat(deler).toString("utf8");
}

async function hoved() {
  // Samme tidssone overalt: kalenderen og datoer i svarene bruker prosessens lokale tid, planleggeren TIDSSONE.
  // Står maskinen på UTC (vanlig i containere), er TIDSSONE Europe/Oslo, og da skal lokal tid også være det.
  if (process.env.TZ !== TIDSSONE) process.env.TZ = TIDSSONE;
  const args = process.argv.slice(2);
  const { kommando, resten, ukjentValg } = tolkArgumenter(args);
  if (ukjentValg) {
    console.error(`Ukjent valg «${ukjentValg}».\n`);
    console.log(HJELP);
    process.exitCode = 1;
    return;
  }
  if (kommando === "versjon") {
    console.log(`leiv ${VERSJON}`);
    return;
  }
  if (kommando === "hjelp") {
    console.log(HJELP);
    return;
  }
  // Tjenesten skriver rett til loggfilene til automatisk oppstart: hjemmemappen byttes ut, og loggene på Mac roteres.
  if (kommando === "tjeneste") startTjenestelogg();
  // Skrivebordsserveren sender oppstartsfeil til appvinduet fra startServer.
  // Automatisk oppstart må kunne slås av også mens en eldre tjeneste bruker nøklene.
  if (kommando !== "autostart" && !(kommando === "start" && flagg(args, "skrivebord"))) {
    sikreDatamappe();
    await beskyttTidligereNokler();
  }

  if (kreverVilkar(kommando, resten) && !vilkarErGodtatt()) {
    console.error(VILKAR_CLI);
    process.exitCode = 1;
    return;
  }

  switch (kommando) {
    case "vilkar": {
      if (flagg(args, "godta")) {
        const fra = vilkarGodtatt(lesKonfig());
        if (!fra) godtaVilkar();
        console.log(
          fra
            ? `Du har allerede godtatt brukervilkårene for Leiv (versjon ${VILKAR_VERSJON}).`
            : `Du har godtatt brukervilkårene for Leiv (versjon ${VILKAR_VERSJON}). Med det bekrefter du at du er 18 år eller eldre og har lest vilkårene.`,
        );
        return;
      }
      process.stdout.write(`${lesVilkar().trimEnd()}\n\n`);
      const k = lesKonfig();
      if (vilkarGodtatt(k)) {
        const dato = new Date(k.vilkar!.godtatt).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric", timeZone: TIDSSONE });
        console.log(farge.fet(`Du godtok disse vilkårene (versjon ${VILKAR_VERSJON}) ${dato}.`));
      }
      else {
        console.log(farge.fet(`Du har ikke godtatt disse vilkårene (versjon ${VILKAR_VERSJON}) ennå.`));
        console.log("Godta dem med «leiv vilkar --godta». Da bekrefter du at du er 18 år eller eldre og har lest vilkårene.");
      }
      return;
    }
    case "start": {
      // Windows slår opp programmer uten sti (pdftotext, ollama, npx …) i arbeidsmappen før PATH, og terminalen står ofte i
      // hjemmemappen. Serveren kjører derfor fra System32 (se src/systemprogram.ts).
      if (process.platform === "win32") tilSystem32();
      // Skrivebordsappen (app/main.ts) starter serveren slik: ingen nettleser, ingen spørsmål, port og kode over IPC.
      if (flagg(args, "skrivebord")) {
        // Appen gjør LEIV_PORT om til --port. Er variabelen satt, er det den brukeren må rette.
        const miljo = process.env.LEIV_PORT?.trim() ? process.env.LEIV_PORT : undefined;
        let forstePort: number | undefined;
        let portfeil: string | undefined;
        try {
          forstePort = (miljo !== undefined ? lesForstePort(undefined, miljo) : lesForstePort(valg(args, "port"), undefined)).port;
        } catch (e) {
          portfeil = e instanceof Error ? e.message : String(e);
        }
        await startSkrivebordsserver({ forstePort, portfeil });
        return;
      }
      // Kjører Leiv allerede (for eksempel som tjeneste i bakgrunnen), åpnes den. Med --port startes alltid en ny.
      if (valg(args, "port") === undefined && !flagg(args, "utvikling")) {
        const kjorende = await finnKjorendeLeiv(STANDARD_PORT);
        if (kjorende) {
          console.log(`${farge.fet("Leiv kjører allerede på")} ${farge.marine(kjorende.adresse)} ${farge.dempet("(for eksempel som tjeneste i bakgrunnen).")}`);
          if (!flagg(args, "ikke-apne")) await apneKjorende(kjorende);
          return;
        }
      }
      const k = lesKonfig();
      // Borealis-oppsettet kan installere Ollama og laste ned modellen, så det venter til vilkårene er godtatt (i arbeidsflaten).
      if (!k.oppsettFullfort && !k.borealis.aktiv && !k.borealis.avslatt && process.stdin.isTTY && !flagg(args, "utvikling") && vilkarErGodtatt(k)) {
        await borealisIntro();
      }
      const port = lesForstePort(valg(args, "port"), undefined, { ti: false }).port;
      let instans: Awaited<ReturnType<typeof startServer>>;
      try {
        instans = await startServer({ port, utvikling: flagg(args, "utvikling"), startOllama: true, leivsNettleser: true, leivsPython: true });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE") throw e;
        const leiv = await kontaktLeiv(port);
        if (leiv && leiv !== "fremmed") {
          console.log(`${farge.fet("Leiv kjører allerede på")} ${farge.marine(leiv.adresse)} ${farge.dempet("(for eksempel som tjeneste i bakgrunnen).")}`);
          if (!flagg(args, "ikke-apne")) await apneKjorende(leiv);
          return;
        }
        // Et annet program (kanskje fra en annen bruker på maskinen) har porten. Åpne ikke nettleseren mot det.
        throw new Error(`Port ${port} brukes av et annet program, ikke av Leiv. Start Leiv på en annen port, for eksempel med «leiv start --port ${port + 1}».`);
      }
      stoppVedSignal(instans.stopp);
      console.log(logo());
      console.log(`${farge.fet("Leiv kjører på")} ${farge.marine(instans.url)}`);
      console.log(farge.dempet("Arbeidsflaten er bare tilgjengelig fra din egen maskin. Trykk Ctrl+C for å avslutte.\n"));
      // Utviklingsmodus krever også en nøkkel. Grensesnittet på Vite (npm run utvikling:ui) får en øktnøkkel i fragmentet,
      // som nettleseren aldri sender videre. Den gjelder til serveren startes på nytt. Vite sender /api videre til port 4790
      // (ui/vite.config.ts), så med en annen port ville lenken gått til en annen server. Da lages ingen nøkkel.
      if (flagg(args, "utvikling") && port === STANDARD_PORT) {
        console.log(`${farge.fet("Grensesnittet under utvikling (npm run utvikling:ui):")} ${farge.marine(`http://127.0.0.1:5173/#okt=${instans.lagOktnokkel()}`)}\n`);
      } else if (flagg(args, "utvikling")) {
        console.log(farge.dempet(`Grensesnittet på Vite (npm run utvikling:ui) bruker bare Leiv på port ${STANDARD_PORT}. Start uten --port for å få lenken til det.\n`));
      }
      if (!flagg(args, "ikke-apne") && !flagg(args, "utvikling")) apneAdresseSikkert(instans.engangsadresse());
      return;
    }
    case "tjeneste": {
      // Som «start», men uten nettleser og velkomst. Brukes av automatisk oppstart (launchd, systemd, Oppgaveplanlegging).
      if (process.platform === "win32") tilSystem32();
      // LEIV_PORT velger en annen første port, som i skrivebordsappen (for eksempel når andre bruker 4790–4799).
      // En ugyldig verdi gir en norsk feil, og med --port nevner feilen --port (flagget går foran LEIV_PORT).
      const { port: forste, kilde } = lesForstePort(valg(args, "port"), process.env.LEIV_PORT);
      let instans: Awaited<ReturnType<typeof startServer>> | undefined;
      for (let port = forste; port < forste + 10 && !instans; port++) {
        try {
          instans = await startServer({ port, tjeneste: true, startOllama: true, leivsNettleser: true, leivsPython: true });
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE") throw e;
        }
      }
      if (!instans) throw new Error(ingenLedigPort(forste, kilde, { tjeneste: true }));
      stoppVedSignal(instans.stopp);
      console.log(`Leiv kjører som tjeneste på ${instans.url} (planlagte oppgaver kjøres i bakgrunnen, tidssone ${TIDSSONE}).`);
      return;
    }
    case "autostart": {
      const under = (resten[0] ?? "status").toLowerCase();
      if (under === "på" || under === "pa" || under === "paa") {
        const r = await slaPaAutostart();
        (r.ok ? console.log : console.error)(r.ok ? r.melding : farge.rod(r.melding));
        if (!r.ok) process.exitCode = 1;
      } else if (under === "av") {
        const r = await slaAvAutostart();
        (r.ok ? console.log : console.error)(r.ok ? r.melding : farge.rod(r.melding));
        if (!r.ok) process.exitCode = 1;
      } else if (under === "status") {
        console.log((await autostartStatus()).melding);
      } else {
        console.error("Bruk: leiv autostart på | av | status");
        process.exitCode = 1;
      }
      return;
    }
    case "planlagte": {
      const oppgaver = listOppgaver();
      if (!oppgaver.length) {
        console.log("Ingen planlagte oppgaver ennå. Lag en under «Planlagt» i arbeidsflaten.");
        return;
      }
      const naa = new Date();
      for (const o of oppgaver) {
        const neste = o.aktiv ? nesteKjoringer(o.tidsplan, 1, naa)[0] : undefined;
        const sist = listKjoringer(o.id, 1)[0];
        const status = !o.aktiv ? farge.dempet("av") : neste ? `neste ${formaterTidspunkt(neste, naa, o.tidsplan.tidssone || TIDSSONE)}` : farge.dempet("ingen flere kjøringer");
        console.log(`${o.aktiv ? "●" : "○"} ${farge.fet(o.navn)} ${farge.dempet(`(${o.id})`)}`);
        console.log(`  ${beskrivTidsplan(o.tidsplan)} – ${status}`);
        if (sist) console.log(farge.dempet(`  Sist: ${STATUSTEKST[sist.status] ?? sist.status} ${formaterTidspunkt(new Date(sist.start), naa)}${sist.feil ? ` – ${sist.feil}` : ""}`));
      }
      return;
    }
    case "koblinger": {
      const koblinger = listKoblinger();
      if (resten[0] === "test") {
        const id = resten[1];
        const valgte = id ? koblinger.filter((k) => k.id === id) : koblinger.filter((k) => k.aktiv);
        if (!valgte.length) {
          console.error(id ? `Fant ingen kobling med id «${id}».` : "Ingen aktive koblinger å teste.");
          process.exitCode = 1;
          return;
        }
        for (const k of valgte) {
          const r = await testKobling(k.id);
          console.log(`${r.ok ? farge.marine("✓") : farge.rod("✗")} ${farge.fet(k.navn)}: ${r.melding}`);
          if (!r.ok) process.exitCode = 1;
        }
        await lukkKoblinger();
        return;
      }
      if (!koblinger.length) {
        console.log("Ingen koblinger ennå. Legg til e-post, kalender, nettleser eller andre verktøy under «Koblinger» i arbeidsflaten.");
        return;
      }
      for (const k of koblinger) {
        const katalog = k.katalogId ? finnKatalog(k.katalogId)?.navn : undefined;
        const s = koblingsstatus(k.id);
        console.log(`${k.aktiv ? "●" : "○"} ${farge.fet(k.navn)} ${farge.dempet(`(${k.id})`)}`);
        console.log(`  ${katalog ?? k.type} · ${k.aktiv ? "på" : "av"} · ${REGELTEKST[k.godkjenning] ?? k.godkjenning}`);
        if (s.sisteTest) console.log(farge.dempet(`  Sist testet: ${s.sisteTest.melding}`));
      }
      console.log(farge.dempet("\nTest en kobling med «leiv koblinger test <id>»."));
      return;
    }
    case "oppstart":
      await borealisIntro();
      return;
    case "mcp":
      startMcpServer();
      return;
    case "vask": {
      const fil = resten[0];
      const tekst = fil && fil !== "-" ? fs.readFileSync(fil, "utf8") : await lesStdin();
      const r = await sprakvask(tekst, {
        mal: flagg(args, "nynorsk") ? "nynorsk" : undefined,
        stil: (valg(args, "stil") as "klarspråk" | "formell" | "uformell") ?? undefined,
      });
      if (!r.vasket) {
        console.error(farge.rod(r.melding ?? "Teksten ble ikke vasket."));
        process.exitCode = 1;
        return;
      }
      process.stdout.write(r.tekst + "\n");
      for (const a of r.advarsler) console.error(farge.rod(`⚠ ${a}`));
      return;
    }
    case "lov": {
      const [under, ...ord] = resten;
      if (under === "oppdater") {
        await oppdaterLovdata((t) => console.log(t));
      } else if (under === "sok") {
        const r = sokLov(ord.join(" "));
        if (!Array.isArray(r)) {
          process.exitCode = 1;
          return console.error(r.feil);
        }
        for (const t of r) console.log(`${farge.fet(`${t.korttittel || t.lov} ${t.paragraf}`)} ${t.overskrift}\n${t.utdrag}\n${farge.dempet(t.lenke)}\n`);
      } else if (under === "vis") {
        // «offentleglova § 14» og «Grunnloven § 100» med § som eget ord virker også.
        const r = hentParagrafFraTekst(ord);
        if ("feil" in r) {
          process.exitCode = 1;
          return console.error(r.feil);
        }
        console.log(`${farge.fet(`${r.korttittel} ${r.paragraf}`)} ${r.overskrift}\n\n${r.tekst}\n\n${farge.dempet(r.lenke)}`);
      } else {
        const s = lovdataStatus();
        console.log(s.lastetNed ? `${s.antallLover} lover lastet ned ${s.hentet}.` : "Lovdata er ikke lastet ned. Kjør «leiv lov oppdater».");
      }
      return;
    }
    case "filvisning": {
      // For CI og feilsøking: finnes LibreOffice, og kan sidene bli bilder?
      const { finnSoffice } = await import("./filvisning/konvertering.js");
      const { rastreringVirker } = await import("./filvisning/rastrer.js");
      // Figurbarnet: virker det med tillatelsesmodellen i Node? Uten den tegner ikke Leiv figurer (CI krever begge).
      const { figurbarnet } = await import("./figur/jobb.js");
      const { virker, tillatelser } = await figurbarnet();
      console.log(JSON.stringify({ libreoffice: Boolean(finnSoffice()), rastrering: await rastreringVirker(), figurbarnet: { virker, tillatelser } }));
      return;
    }
    case "ferdigheter":
      for (const f of listFerdigheter(process.cwd())) {
        const hvor = f.kilde === "egen" ? " (egen)" : f.kilde === "prosjekt" ? " (fra arbeidsmappen)" : "";
        console.log(`${farge.fet(f.navn.padEnd(26))} ${farge.dempet(`[${f.kategori}]`)} ${f.tittel}${farge.dempet(hvor)}`);
        for (const a of f.advarsler ?? []) console.log(farge.dempet(`  Toppen av SKILL.md: ${a}`));
      }
      return;
    case "modeller": {
      const k = lesKonfig();
      if (!k.modeller.length) console.log("Ingen modeller koblet til ennå. Start Leiv med «leiv» og følg oppsettet.");
      for (const m of k.modeller) console.log(`${m.id === k.standardModell ? "★" : " "} ${farge.fet(m.id.padEnd(28))} ${m.navn} ${farge.dempet(`(${m.type}${m.modell ? `: ${m.modell}` : ""})`)}`);
      return;
    }
    case "kjor": {
      const oppdrag = resten.join(" ").trim();
      if (!oppdrag) return console.error("Skriv oppdraget i anførselstegn, f.eks. leiv kjor \"Lag et sammendrag av referat.docx\"");
      const k = lesKonfig();
      const mappe = path.resolve(valg(args, "mappe") ?? process.cwd());
      // Samme regel som planlagte oppgaver: standardmodellen slik den er lagret, og en lokal standard byttes aldri med en
      // skymodell (`standardUtenTilsyn`).
      const standard = valg(args, "modell") ? undefined : await standardUtenTilsyn(k);
      if (standard?.feil) {
        console.error(standard.feil);
        process.exitCode = 1;
        return;
      }
      const modellId = valg(args, "modell") ?? standard?.modellId;
      const okt = nyOkt({ arbeidsmappe: mappe, tilgang: flagg(args, "full") ? "full" : "spor-forst", modellId });
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      const kontroller = new AbortController();
      process.on("SIGINT", () => kontroller.abort());
      rl.on("SIGINT", () => kontroller.abort());
      const ventende = new Map<string, (ok: boolean) => void>();
      const vent = (id: string) => new Promise<boolean>((resolve) => ventende.set(id, resolve));
      // Spørsmålene stilles ett om gangen. Uten svar fra terminalen (stdin er lukket eller turen stoppes) avslås handlingen.
      let sporsmal = Promise.resolve();
      let ingenTerminal = false;
      // Spørsmålet viser handlingen uten styretegn: tegn som ikke synes eller kan forveksles, står som en kode, med en
      // linje som sier hvorfor (src/terminaltekst.ts), så det som står i terminalen, er det som blir kjørt.
      const spor = (id: string, h: Extract<Hendelse, { type: "godkjenning" }>) => {
        const vist = terminalsporsmal(h.beskrivelse, kommandoIGodkjenning(h.input));
        const beskrivelse = vist.tekst;
        const merknader = vist.merknader.map((m) => `\n  ${m}`).join("");
        sporsmal = sporsmal.then(async () => {
          const svar = ventende.get(id);
          ventende.delete(id);
          if (!svar) return;
          try {
            const tekst = await rl.question(farge.rod(merknader ? `\n? ${beskrivelse}.${merknader}\nTillate? [j/N] ` : `\n? ${beskrivelse}. Tillate? [j/N] `), { signal: kontroller.signal });
            svar(/^j/i.test(tekst.trim()));
          } catch {
            svar(false);
            if (kontroller.signal.aborted) return;
            process.stdout.write(farge.rod(`\nAvslått: ${beskrivelse}. Leiv kan ikke spørre deg her, fordi terminalen ikke tar imot svar.\n`));
            if (!ingenTerminal) {
              ingenTerminal = true;
              process.stdout.write(farge.dempet("Kjør i en vanlig terminal for å svare, eller bruk --full hvis agenten skal få endre filer i mappen uten å spørre.\n"));
            }
          }
        });
      };
      // Svaret fra modellen, verktøy og statuslinjer skrives uten styretegn (`utenStyretegn`), så de ikke kan flytte markøren,
      // slette linjer eller se ut som et spørsmål fra Leiv.
      const emit = (h: Hendelse) => {
        if (h.type === "tekst") process.stdout.write(utenStyretegn(h.tekst));
        else if (h.type === "verktoy_start") process.stdout.write(farge.dempet(`\n⟶ ${utenStyretegn(h.navn)} ${utenStyretegn(JSON.stringify(h.input).slice(0, 140))}\n`));
        else if (h.type === "verktoy_resultat" && h.feil) process.stdout.write(farge.rod(`  ✗ ${utenStyretegn(h.resultat.slice(0, 300))}\n`));
        else if (h.type === "status") process.stdout.write(farge.dempet(`\n${utenStyretegn(h.tekst)}\n`));
        else if (h.type === "godkjenning") spor(h.id, h);
      };
      // Claude Code og Codex spør gjennom Leivs MCP-server, som trenger en adresse å spørre. Den får en
      // midlertidig tjeneste i denne prosessen, med samme regler og samme sikkerhet som i arbeidsflaten.
      const tjeneste = await startGodkjenningstjeneste(() => ({ okt, arbeidsmappe: mappe, signal: kontroller.signal, emit, vent }));
      // Codex kan ikke be om lov til sine egne handlinger, så «Spør først» betyr at Codex bare leser (se codexSandkasse).
      if (okt.tilgang === "spor-forst" && k.modeller.find((m) => m.id === modellId)?.type === "codex") {
        process.stdout.write(farge.dempet("Codex kan ikke spørre om lov underveis, så uten --full kan Codex bare lese filene i mappen.\n"));
      }
      try {
        await kjorTur({
          okt,
          tekst: oppdrag,
          innlimt: true,
          signal: kontroller.signal,
          mcpMiljo: () => ({ LEIV_URL: tjeneste.url, LEIV_TOKEN: tjeneste.token }),
          godkjenninger: { vent },
          emit,
        });
        console.log("");
      } finally {
        rl.close();
        await tjeneste.lukk();
      }
      return;
    }
    default:
      console.error(`Ukjent kommando «${kommando}».\n`);
      console.log(HJELP);
      process.exitCode = 1;
  }
}

hoved().catch((e) => {
  console.error(farge.rod(e instanceof Error ? e.message : String(e)));
  process.exit(1);
});
