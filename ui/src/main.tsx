// Først: tilgang.ts leser øktnøkkelen fra /#okt= og fjerner den fra adressen før App leser ruten.
import { sjekkTilgang, utenTilgang, vedNyNokkel, vedUtenTilgang } from "./tilgang";
import { Fragment, StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./stiler/tokens.css";
import "./stiler/grunn.css";
import "./stiler/skall.css";
import "./stiler/samtale.css";
import "./stiler/komponist.css";
import "./stiler/modellvelger.css";
import "./stiler/kontekst.css";
import "./stiler/veiviser.css";
import "./stiler/sider.css";
import "./stiler/planlagt.css";
import "./stiler/koblinger.css";
import "./stiler/prosjekt.css";
import { App } from "./App";
import { Logo } from "./komponenter/Felles";

try {
  const tema = localStorage.getItem("leiv-tema");
  if (tema === "lys" || tema === "mork") document.documentElement.dataset.tema = tema;
} catch {}

/** Brukes når serveren ikke sa hvordan Leiv åpnes (samme tekst som serveren gir på standardporten). */
const STANDARDTEKST = "Skriv «leiv» i en terminal for å åpne arbeidsflaten.";

/** «Skriv «leiv» i en terminal …» med kommandoen som kode, slik serverens egne sider viser den. */
function medKode(tekst: string) {
  return tekst.split(/«([^»]+)»/).map((bit, i) => (i % 2 ? <code key={i}>{bit}</code> : <Fragment key={i}>{bit}</Fragment>));
}

/** Rolig helside når nøkkelen mangler eller ikke gjelder lenger (for eksempel etter at Leiv er startet på nytt). */
function MaApnesPaNytt({ melding }: { melding: string }) {
  const tekst = melding.replace(/^Mangler tilgang\.\s*/, "").trim() || STANDARDTEKST;
  useEffect(() => {
    document.title = "Leiv";
  }, []);
  return (
    <main className="tilgang-side">
      <div className="tilgang-innhold">
        <Logo str={44} />
        <h1 className="tilgang-tittel">Leiv må åpnes på nytt</h1>
        <p className="tilgang-tekst">{medKode(tekst)}</p>
      </div>
    </main>
  );
}

type Tilstand = { type: "sjekker" } | { type: "klar" } | { type: "ute"; melding: string };

// Tilgangssjekken starter straks modulene er lastet, før noe annet kan kalle API-et (for eksempel tale.ts når vinduet får
// fokus). Kall mot API-et venter til den er ferdig (kallApi), så de sendes med nøkkelen serveren har godtatt.
const forsteSjekk = sjekkTilgang();

/** Sjekker tilgangen før App vises, og bytter til «Leiv må åpnes på nytt» hvis et kall mot API-et får 401. */
function Rot() {
  const [tilstand, settTilstand] = useState<Tilstand>(() => {
    const tapt = utenTilgang();
    return tapt === null ? { type: "sjekker" } : { type: "ute", melding: tapt };
  });

  useEffect(() => {
    let aktiv = true;
    void forsteSjekk.then((r) => {
      if (!aktiv) return;
      settTilstand((f) => (f.type === "ute" ? f : r.ok === false ? { type: "ute", melding: r.melding } : { type: "klar" }));
    });
    const slutt = vedUtenTilgang((melding) => settTilstand({ type: "ute", melding }));
    return () => {
      aktiv = false;
      slutt();
    };
  }, []);

  // Leiv åpnet på nytt i en annen fane: den nye nøkkelen gjelder her også. Last siden på nytt når den virker.
  const ute = tilstand.type === "ute";
  useEffect(() => {
    if (!ute) return;
    return vedNyNokkel(() => {
      void sjekkTilgang().then((r) => {
        if (r.ok === true) location.reload();
      });
    });
  }, [ute]);

  if (tilstand.type === "ute") return <MaApnesPaNytt melding={tilstand.melding} />;
  if (tilstand.type === "sjekker") {
    // Samme som App viser mens status hentes, så ingenting blinker.
    return (
      <div style={{ display: "grid", placeItems: "center", height: "100%" }}>
        <Logo str={48} />
      </div>
    );
  }
  return <App />;
}

createRoot(document.getElementById("rot")!).render(
  <StrictMode>
    <Rot />
  </StrictMode>,
);
