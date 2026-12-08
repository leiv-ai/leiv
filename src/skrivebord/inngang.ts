/**
 * «leiv start --skrivebord»: Leiv-serveren slik skrivebordsappen starter den.
 *
 * app/main.ts starter denne prosessen med egen Node og
 * stdio "ipc". Serveren er den samme som ellers. Forskjellen er at den ikke åpner nettleseren eller spør i terminalen,
 * at porten og engangskoden går til appen over IPC, og at den stopper når appen ber om det eller er borte.
 * Tilgangsnøkkelen forlater aldri denne prosessen. Appen får bare engangskoder (ett minutt, én gang).
 */
import { mottaApphvelv } from "../nokkelhvelv.js";
import fs from "node:fs";
import path from "node:path";
import tls from "node:tls";
import { startServer, STANDARD_PORT, type Serverinstans } from "../server.js";
import { stier, sikreMappe } from "../stier.js";
import { feilForLogg } from "../loggvask.js";
import type { MeldingFraApp, MeldingTilApp } from "./protokoll.js";
import type { Portkilde } from "../portvalg.js";

import { VERSJON } from "../versjon.js";

/**
 * Stoler på operativsystemets rotsertifikater i tillegg til Nodes egne. Appen holder NODE_EXTRA_CA_CERTS utenfor
 * serverens oppstartsmiljø. Systemets sertifikater trengs ved TLS-inspeksjon (vanlig i kommuner og
 * bedrifter). npm kjører i en egen prosess og får de samme sertifikatene som fil (npm_config_cafile), med mindre
 * brukeren har satt en egen.
 */
export function brukSystemetsSertifikater(miljo: NodeJS.ProcessEnv = process.env): { antall: number; fil?: string } {
  const t = tls as typeof tls & {
    getCACertificates?: (type?: "default" | "system" | "bundled" | "extra") => string[];
    setDefaultCACertificates?: (sertifikater: string[]) => void;
  };
  if (typeof t.getCACertificates !== "function" || typeof t.setDefaultCACertificates !== "function") return { antall: 0 };
  try {
    const alle = [...new Set([...t.getCACertificates("default"), ...t.getCACertificates("system")])];
    t.setDefaultCACertificates(alle);
    if (miljo.npm_config_cafile) return { antall: alle.length };
    const fil = path.join(sikreMappe(stier.tmp), "ca-sertifikater.pem");
    fs.writeFileSync(fil, alle.join("\n"), { mode: 0o600 });
    miljo.npm_config_cafile = fil;
    return { antall: alle.length, fil };
  } catch (e) {
    console.error(`Kunne ikke lese systemets sertifikater: ${feilForLogg(e)}`);
    return { antall: 0 };
  }
}

/**
 * Feilen når alle de ti portene fra `forste` er tatt. På en maskin som deles med andre kan de andre brukerne (eller mange
 * Leiv-brukere) holde dem. Miljøvariabelen LEIV_PORT velger en annen første port, for appen og for «leiv tjeneste».
 * Kom porten fra `--port`, er rådet å velge en annen med `--port`, for det flagget går foran LEIV_PORT. For «leiv tjeneste»
 * (`tjeneste`) får tjenesten LEIV_PORT fra automatisk oppstart, så rådet er å slå den på igjen etter endringen.
 */
export function ingenLedigPort(forste: number, kilde: Portkilde | null = null, valg: { tjeneste?: boolean } = {}): string {
  const forslag = forste < 60_000 ? forste + 1000 : 20_000;
  const rad =
    kilde === "--port"
      ? `Velg en annen første port med --port (for eksempel --port ${forslag}).`
      : valg.tjeneste
        ? `Velg en annen første port med miljøvariabelen LEIV_PORT (for eksempel LEIV_PORT=${forslag}). Bruker du automatisk oppstart, kjører du «leiv autostart på» igjen etterpå, så tjenesten får den nye porten.`
        : `Velg en annen første port med miljøvariabelen LEIV_PORT (for eksempel LEIV_PORT=${forslag}), og start Leiv på nytt.`;
  return `Fant ingen ledig port mellom ${forste} og ${forste + 9}. Portene brukes av andre programmer, kanskje av andre brukere på maskinen. ${rad}`;
}

const kodeFra = (instans: Serverinstans): string => new URL(instans.engangsadresse()).searchParams.get("kode") ?? "";

/** Hvor mange samtaler og planlagte kjøringer som pågår (for «Leiv arbeider fortsatt. Avslutte likevel?»). */
async function arbeider(instans: Serverinstans): Promise<{ turer: number; kjoringer: number }> {
  const hent = async (sti: string) => {
    const r = await fetch(`http://127.0.0.1:${instans.port}/api/${sti}`, {
      headers: { "x-leiv-token": instans.token },
      signal: AbortSignal.timeout(2000),
    });
    return (await r.json()) as Record<string, unknown>;
  };
  try {
    const [okter, planlagte] = await Promise.all([hent("okter"), hent("planlagte")]);
    const kjoringer = Number((planlagte.planlegger as { kjorer?: number } | undefined)?.kjorer ?? 0) || 0;
    const aktive = Array.isArray(okter.aktive) ? okter.aktive.length : 0;
    // Planlagte kjøringer er også aktive turer. Tell dem bare én gang.
    return { turer: Math.max(0, aktive - kjoringer), kjoringer };
  } catch {
    return { turer: 0, kjoringer: 0 };
  }
}

/**
 * Starter serveren for appen. Gir instansen når den lytter og appen har fått «klar». Kaster en feil (etter å ha sendt
 * «feil» til appen) hvis den ikke kan starte.
 */
export async function startSkrivebordsserver(valg: { forstePort?: number; portfeil?: string } = {}): Promise<Serverinstans> {
  // Variabelen skal ikke arves av agenter og skallkommandoer.
  delete process.env.ELECTRON_RUN_AS_NODE;
  const send = (m: MeldingTilApp) => {
    try {
      process.send?.(m);
    } catch {}
  };
  if (typeof process.send !== "function") {
    throw new Error("«leiv start --skrivebord» brukes bare av skrivebordsappen. Start Leiv med «leiv» i stedet.");
  }
  process.env.LEIV_SKRIVEBORD = "1";

  try {
    // En ugyldig LEIV_PORT sendes til appen som en vanlig startfeil (på norsk).
    if (valg.portfeil) throw new Error(valg.portfeil);
    if (process.env.LEIV_APPHVELV === "1") {
      delete process.env.LEIV_APPHVELV;
      await new Promise<void>((resolve, reject) => {
        const feil = () => avslutt(new Error("Leiv fikk ikke åpnet nøkkelhvelvet fra skrivebordsappen."));
        const tid = setTimeout(feil, 15_000);
        const motta = (m: MeldingFraApp) => {
          if (m?.type !== "apphvelv") return;
          try { mottaApphvelv(m.id, m.nokkel); avslutt(); }
          catch { feil(); }
        };
        function avslutt(e?: Error) {
          clearTimeout(tid);
          process.off("message", motta);
          process.off("disconnect", feil);
          if (e) reject(e); else resolve();
        }
        process.on("message", motta);
        process.once("disconnect", feil);
        send({ type: "be-om-hvelv" });
      });
    }
    brukSystemetsSertifikater();
    const forste = valg.forstePort ?? STANDARD_PORT;
    let instans: Serverinstans | undefined;
    for (let port = forste; port < forste + 10 && !instans; port++) {
      try {
        instans = await startServer({ port, planlegger: true, startOllama: true, leivsNettleser: true, leivsPython: true });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE") throw e;
      }
    }
    if (!instans) throw new Error(ingenLedigPort(forste));
    const kjorende = instans;

    let stopper = false;
    const stopp = (kode: number) => {
      if (stopper) return;
      stopper = true;
      const nod = setTimeout(() => process.exit(kode), 5000);
      nod.unref();
      void kjorende
        .stopp()
        .catch(() => {})
        .finally(() => process.exit(kode));
    };

    process.on("message", (m: unknown) => {
      const melding = m as Partial<MeldingFraApp> | null;
      if (melding?.type === "ny-kode") send({ type: "kode", engangskode: kodeFra(kjorende) });
      else if (melding?.type === "stopp") stopp(0);
      else if (melding?.type === "arbeider?") void arbeider(kjorende).then((a) => send({ type: "arbeider", ...a }));
    });
    // Appen er borte (krasj eller tvungen avslutning). Det skal aldri ligge igjen en server uten app.
    process.on("disconnect", () => stopp(0));
    process.on("SIGTERM", () => stopp(0));
    process.on("SIGINT", () => stopp(0));

    send({ type: "klar", port: kjorende.port, engangskode: kodeFra(kjorende), versjon: VERSJON, visport: kjorende.visport ?? null });
    console.log(`Leiv kjører for skrivebordsappen på ${kjorende.url}.`);
    return kjorende;
  } catch (e) {
    send({ type: "feil", melding: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}
