/* Linjen i samtalen når Leiv husker eller glemmer noe (husk og glem, også fra Claude Code og Codex). Den stopper ikke
   turen. Tilstanden og knappene kommer fra GET /api/minne, så linjen stemmer også etter at turen er ferdig og etter
   endringer i Innstillinger. Teksten i et avvist kall vises aldri. Tekstene står i minnetekster.ts. */
import { useState } from "react";
import { minneApi, type Minne } from "../../api";
import { angretMinne, hentMinne, huskAngret, minnevisning, useMinneoversikt, type Minnesteg, type Minnesvar } from "../../minne";
import { SAMTALE } from "../../minnetekster";
import { IkonBokmerke } from "../Ikoner";
import "../../stiler/minne.css";

/** `stegId` er verktøykallets id. `lokal`: turen brukte en lokal modell. */
export function Minnelinje({ stegId, minne, oktId, lokal }: { stegId: string; minne: Minnesteg; oktId?: string; lokal: boolean }) {
  const oversikt = useMinneoversikt(stegId);
  const [svar, settSvar] = useState<Minnesvar | undefined>();
  const [opptatt, settOpptatt] = useState(false);
  const [feil, settFeil] = useState("");
  const v = minnevisning(minne, oversikt, { oktId, svar });

  const utfor = async (handling: () => Promise<unknown>, etter?: Minnesvar) => {
    if (opptatt) return;
    settOpptatt(true);
    settFeil("");
    try {
      await handling();
      if (etter) settSvar(etter);
    } catch (e) {
      settFeil((e as Error).message || SAMTALE.feil);
    }
    await hentMinne();
    settOpptatt(false);
  };

  const endre = (id: string) => {
    location.hash = `#/innstillinger/minne?endre=${encodeURIComponent(id)}`;
  };

  let innhold: React.ReactNode = null;
  let knapper: React.ReactNode = null;
  let tittel: string | undefined;
  switch (v.type) {
    case "laster":
      return null;
    case "husket":
      innhold = (
        <>
          <strong>{v.prosjekt ? SAMTALE.husketProsjekt : SAMTALE.husket}</strong> {v.minne.tekst}
        </>
      );
      knapper = (
        <>
          <Knapp
            tekst={SAMTALE.angre}
            onClick={() =>
              utfor(async () => {
                const r = await minneApi.slett(v.minne.id, { angre: true });
                huskAngret(r.minne);
              })
            }
          />
          <Knapp tekst={SAMTALE.endre} tittel={SAMTALE.endreTittel} onClick={() => endre(v.minne.id)} />
        </>
      );
      break;
    case "angret": {
      innhold = SAMTALE.angret;
      // «Husk likevel» legger tilbake det samme minnet. Etter omstart lages det på nytt fra steget, med samme valg for sky.
      const gjenopprett: Minne = angretMinne(v.id) ?? {
        id: v.id,
        tekst: v.tekst,
        status: "aktiv",
        kilde: "samtale",
        bareLokalt: lokal,
        ...(oktId ? { oktId } : {}),
        opprettet: new Date().toISOString(),
        endret: new Date().toISOString(),
      };
      knapper = v.tekst || angretMinne(v.id) ? <Knapp tekst={SAMTALE.huskLikevel} onClick={() => utfor(() => minneApi.gjenopprett(gjenopprett))} /> : null;
      break;
    }
    case "forslag":
      if (v.forste) {
        innhold = (
          <>
            <strong>{SAMTALE.forsteTittel}</strong> {SAMTALE.forsteSporsmal} {SAMTALE.forsteForst} «{v.minne.tekst}»
          </>
        );
        knapper = (
          <>
            <Knapp
              tekst={SAMTALE.jaHusk}
              primar
              onClick={() =>
                utfor(async () => {
                  await minneApi.innstillinger({ laering: "pa" });
                  await minneApi.endre(v.minne.id, { status: "aktiv" });
                }, "ja")
              }
            />
            <Knapp
              tekst={SAMTALE.ikkeNa}
              onClick={() =>
                utfor(async () => {
                  await minneApi.innstillinger({ laering: "av" });
                  await minneApi.slett(v.minne.id);
                }, "ikke-na")
              }
            />
            <a className="knapp lenke liten mi-les-mer" href="#/innstillinger/minne">
              {SAMTALE.lesMer}
            </a>
          </>
        );
        break;
      }
      tittel = v.minne.grunn === "utenfra" ? SAMTALE.forslagUtenfraTittel : undefined;
      innhold = (
        <>
          <strong>{SAMTALE.forslag}</strong> «{v.minne.tekst}»{v.minne.grunn === "helse" && <> {SAMTALE.helse}</>}
        </>
      );
      knapper = (
        <>
          <Knapp tekst={SAMTALE.husk} primar onClick={() => utfor(() => minneApi.endre(v.minne.id, { status: "aktiv" }), "ja")} />
          <Knapp tekst={SAMTALE.neiTakk} onClick={() => utfor(() => minneApi.slett(v.minne.id), "nei")} />
        </>
      );
      break;
    case "besvart":
      innhold = v.ja ? SAMTALE.besvartJa : SAMTALE.besvartNei;
      break;
    case "ikke-na":
      innhold = SAMTALE.ikkeNaSvar;
      break;
    case "glemt":
      innhold = v.minne ? (
        <>
          <strong>{SAMTALE.glemte}</strong> {v.minne.tekst}
        </>
      ) : (
        SAMTALE.glemteUkjent
      );
      knapper = v.minne ? <Knapp tekst={SAMTALE.angre} onClick={() => utfor(() => minneApi.gjenopprett(v.minne as Minne))} /> : null;
      break;
    case "gjenopprettet":
      innhold = SAMTALE.gjenopprettet;
      break;
    case "avvist":
      innhold = SAMTALE.avvist(v.grunn);
      break;
    case "fullt":
      innhold = SAMTALE.fullt;
      knapper = (
        <a className="knapp lenke liten" href="#/innstillinger/minne">
          {SAMTALE.lesMer}
        </a>
      );
      break;
  }

  return (
    <div className={`mi-linje ${v.type}`} title={tittel} aria-busy={opptatt || undefined}>
      <span className="mi-linje-ikon" aria-hidden="true">
        <IkonBokmerke str={15} />
      </span>
      <span className="mi-linje-tekst">{innhold}</span>
      {knapper && <span className="mi-linje-knapper">{knapper}</span>}
      {feil && (
        <span className="mi-linje-feil" role="alert">
          {feil}
        </span>
      )}
    </div>
  );
}

function Knapp({ tekst, onClick, primar, tittel }: { tekst: string; onClick: () => unknown; primar?: boolean; tittel?: string }) {
  return (
    <button type="button" className={`knapp liten${primar ? "" : " tekst"} mi-linje-knapp`} title={tittel} onClick={() => void onClick()}>
      {tekst}
    </button>
  );
}
