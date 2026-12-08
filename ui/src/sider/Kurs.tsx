import { Suspense, lazy, useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { api, type Casefremdriftpost, type Kursoversikt, type Laermappestatus, type SporId } from "../api";
import type { Navigasjon } from "../App";
import { IkonVenstre } from "../komponenter/Ikoner";
import { Modulvisning } from "./kurs/Modulvisning";
import { Sporside } from "./kurs/Sporside";
import { Sporvalg } from "./kurs/Sporvalg";
import { Film, FilmPlassholder } from "./kurs/Film";
import { hjemFraForslag } from "../kurscase";
import "../stiler/kurs.css";
import "../stiler/kurs-natt.css";

/*
 * Lær. Rutene:
 *   #/kurs                 sporsiden, eller sporvalget når ingen retning er valgt
 *   #/kurs/retning         sporvalget («Bytt retning»)
 *   #/kurs/<modul-id>      modulsiden
 *   #/kurs/snutt/<id>      forfattervisningen (bare i utviklingsmodus eller med ?forfatter)
 */

/** Forfattervisningen lastes bare når den finnes i bygget og blir åpnet. */
type Forfatterprops = { id: string };
const forfatterfiler = import.meta.glob<{ default?: ComponentType<Forfatterprops>; Forfattervisning?: ComponentType<Forfatterprops> }>(
  "../snutt/Forfattervisning.tsx",
);
const lastForfatter = Object.values(forfatterfiler)[0];
const Forfattervisning = lastForfatter
  ? lazy(() => lastForfatter().then((m) => ({ default: (m.default ?? m.Forfattervisning) as ComponentType<Forfatterprops> })))
  : undefined;

/** Forfattervisningen er for dem som lager filmer: i utviklingsmodus, eller med ?forfatter i adressen. */
export function forfattermodus(): boolean {
  if (import.meta.env.DEV) return true;
  const iHash = location.hash.split("?")[1] ?? "";
  return new URLSearchParams(location.search).has("forfatter") || new URLSearchParams(iHash).has("forfatter");
}

export function Kurs({ id, snutt, nav, hjemmemappe }: {
  id?: string;
  snutt?: string;
  nav: Navigasjon;
  /** Hjemmemappen fra status (valgfri). Uten den finner siden den selv. */
  hjemmemappe?: string;
}) {
  const [data, settData] = useState<Kursoversikt | null>(null);
  const [feil, settFeil] = useState("");
  const [fokusTittel, settFokusTittel] = useState(false);

  useEffect(() => {
    api
      .hent<Kursoversikt>("/kurs")
      // En server uten caser (eldre versjon) gir ingen kort: som om Lær-mappen er avslått og ingen caser finnes.
      .then((d) => settData({ ...d, caser: d.caser ?? [], casefremdrift: d.casefremdrift ?? {}, laermappe: d.laermappe ?? { valgt: false, avslatt: true, forslag: "" } }))
      .catch((e: Error) => settFeil(e.message));
  }, []);

  const velgSpor = useCallback(
    async (spor: SporId) => {
      const r = await api.send<{ valgtSpor: SporId | null }>("/kurs/spor", { spor });
      settData((d) => (d ? { ...d, valgtSpor: r.valgtSpor } : d));
      settFokusTittel(true);
      if (id) nav.ga({ side: "kurs" });
      document.querySelector(".side")?.scrollTo(0, 0);
    },
    [id, nav],
  );

  const fokusBrukt = useCallback(() => settFokusTittel(false), []);
  // «Fullfør» på siste modul: til sporsiden med fokus på h1 (knappen du sto på, er borte).
  const tilSporsiden = useCallback(() => {
    settFokusTittel(true);
    nav.ga({ side: "kurs" });
  }, [nav]);
  const settFremdrift = useCallback((modulId: string, resultat: Kursoversikt["fremdrift"][string]) => {
    settData((d) => d ? { ...d, fremdrift: { ...d.fremdrift, [modulId]: resultat } } : d);
  }, []);

  // Caser i Lær: Lær-mappen og fremdriften i casene endres fra kortene og sporsiden.
  const oppdaterLaermappe = useCallback((laermappe: Laermappestatus) => settData((d) => (d ? { ...d, laermappe } : d)), []);
  const oppdaterCasefremdrift = useCallback(
    (id: string, post: Casefremdriftpost | null) =>
      settData((d) => {
        if (!d) return d;
        const casefremdrift = { ...d.casefremdrift };
        if (post) casefremdrift[id] = post;
        else delete casefremdrift[id];
        return { ...d, casefremdrift };
      }),
    [],
  );

  // Hjemmemappen, så stiene kan vises med ~ (kortSti). Forslaget ~/Leiv/Lær gir den. Er Lær-mappen valgt, spørres serveren.
  // Forslaget leses alt i den første tegningen, så stien i Lær-kortet ikke blir kortere (og siden hopper) etterpå.
  const [hjemFunnet, settHjem] = useState<string>();
  const hjem = hjemmemappe ?? hjemFunnet ?? (data && !data.laermappe.valgt ? hjemFraForslag(data.laermappe.forslag) : undefined);
  const hjemSpurt = useRef(false);
  useEffect(() => {
    if (!data || hjemSpurt.current || hjemmemappe) return;
    hjemSpurt.current = true;
    const fra = data.laermappe.valgt ? undefined : hjemFraForslag(data.laermappe.forslag);
    if (fra) settHjem(fra);
    else
      api
        .hent<{ hjemmemappe?: string }>("/status")
        .then((s) => s.hjemmemappe && settHjem(s.hjemmemappe))
        .catch(() => {});
  }, [data, hjemmemappe]);

  if (snutt && forfattermodus()) return <Forfatterside id={snutt} />;

  if (!data) {
    return (
      <div className="side ku-side">
        <div className="sd-innhold">
          {feil ? <p className="sd-feil">{feil}</p> : <div className="ku-laster" aria-busy="true"><span className="spinner" aria-label="Laster" /></div>}
        </div>
      </div>
    );
  }

  if (id && id !== "retning") {
    return (
      <Modulvisning
        key={id}
        id={id}
        spor={data.spor}
        moduler={data.moduler}
        valgtSpor={data.valgtSpor}
        fremdrift={data.fremdrift}
        fullfort={settFremdrift}
        tilSporsiden={tilSporsiden}
        nav={nav}
        caser={data.caser}
        laermappe={data.laermappe}
        casefremdrift={data.casefremdrift}
        hjem={hjem}
        oppdaterLaermappe={oppdaterLaermappe}
        oppdaterCasefremdrift={oppdaterCasefremdrift}
      />
    );
  }

  const valgt = data.spor.find((s) => s.id === data.valgtSpor);
  if (id === "retning" || !valgt) return <Sporvalg spor={data.spor} valgt={valgt?.id ?? null} velg={velgSpor} fokusTittel={id === "retning"} />;
  return (
    <Sporside
      spor={valgt}
      moduler={data.moduler}
      fremdrift={data.fremdrift}
      fokusTittel={fokusTittel}
      fokusBrukt={fokusBrukt}
      caser={data.caser}
      laermappe={data.laermappe}
      casefremdrift={data.casefremdrift}
      hjem={hjem}
      oppdaterLaermappe={oppdaterLaermappe}
    />
  );
}

/** #/kurs/snutt/<id>: forfattervisningen, eller spilleren alene til den finnes. */
function Forfatterside({ id }: { id: string }) {
  if (Forfattervisning) {
    return (
      <Suspense fallback={<div className="side-laster" aria-busy="true" />}>
        <Forfattervisning id={id} />
      </Suspense>
    );
  }
  return (
    <div className="side ku-side">
      <div className="sd-innhold bred ku-modul">
        <div className="ku-kolonne">
          <a className="knapp tekst liten ku-tilbake" href="#/kurs">
            <IkonVenstre str={16} /> Lær
          </a>
          <h1>Film</h1>
          <p className="ku-forfatter-id">kurs/snutter/{id}.json</p>
          {/^[a-z0-9][a-z0-9-]{2,79}$/.test(id) ? (
            <Film info={{ id, tittel: id, varighet: 0 }} overtittel="1 · Forhåndsvisning" teller="Film 1 av 1" />
          ) : (
            <FilmPlassholder tekst="Ugyldig navn på filmen." />
          )}
        </div>
      </div>
    </div>
  );
}
