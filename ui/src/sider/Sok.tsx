import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent as TastHendelse, type ReactNode } from "react";
import type { Oktsammendrag, Prosjekt } from "../api";
import type { Navigasjon } from "../App";
import { formaterDato } from "../komponenter/Felles";
import { IkonKryss, IkonMappe, IkonSok } from "../komponenter/Ikoner";

interface Treff {
  type: "prosjekt" | "samtale";
  id: string;
  tittel: string;
  href: string;
  /** Prosjektet samtalen hører til. */
  prosjekt?: string;
  oppdatert?: string;
  hint?: string;
}

const MAKS_UTEN_SOK = 40;
const MAKS = 200;

const normaliser = (s: string) => s.toLocaleLowerCase("nb");
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Uthever ordene i teksten (alle forekomster, uavhengig av store/små bokstaver). */
function Uthev({ tekst, ord }: { tekst: string; ord: string[] }) {
  // Enkeltbokstaver treffer nesten alt – å utheve dem gir bare støy.
  const synlige = ord.filter((o) => o.length > 1);
  if (!synlige.length) return <>{tekst}</>;
  const monster = new RegExp(`(${[...synlige].sort((a, b) => b.length - a.length).map(escapeRegex).join("|")})`, "giu");
  const deler = tekst.split(monster);
  return (
    <>
      {deler.map((d, i) => (i % 2 === 1 ? <mark key={i}>{d}</mark> : <Fragment key={i}>{d}</Fragment>))}
    </>
  );
}

/** Søk i samtaler (tittel) og prosjekter (navn). ↑↓ velger, Enter åpner, Esc tømmer. */
export function Sok({ okter, prosjekter, nav }: { okter: Oktsammendrag[]; prosjekter: Prosjekt[]; nav: Navigasjon }) {
  const [sporring, settSporring] = useState("");
  const [aktiv, settAktiv] = useState(0);
  const felt = useRef<HTMLInputElement>(null);

  const ord = useMemo(() => normaliser(sporring).split(/\s+/).filter(Boolean), [sporring]);

  const { prosjekttreff, samtaletreff } = useMemo(() => {
    const passer = (t: string) => {
      const s = normaliser(t);
      return ord.every((o) => s.includes(o));
    };
    const navn = new Map(prosjekter.map((p) => [p.id, p.navn]));
    const p: Treff[] = prosjekter
      .filter((x) => passer(x.navn))
      .map((x) => ({ type: "prosjekt", id: x.id, tittel: x.navn, href: `#/prosjekt/${encodeURIComponent(x.id)}`, hint: x.mappe }));
    const s: Treff[] = [...okter]
      .sort((a, b) => b.oppdatert.localeCompare(a.oppdatert))
      .filter((o) => passer(o.tittel))
      .slice(0, ord.length ? MAKS : MAKS_UTEN_SOK)
      .map((o) => ({
        type: "samtale",
        id: o.id,
        tittel: o.tittel,
        href: `#/samtale/${encodeURIComponent(o.id)}`,
        prosjekt: o.prosjektId ? navn.get(o.prosjektId) : undefined,
        oppdatert: o.oppdatert,
      }));
    return { prosjekttreff: p, samtaletreff: s };
  }, [okter, prosjekter, ord]);

  const alle = useMemo(() => [...prosjekttreff, ...samtaletreff], [prosjekttreff, samtaletreff]);
  const valgt = Math.min(aktiv, Math.max(alle.length - 1, 0));

  // Ny søketekst: start øverst.
  useEffect(() => settAktiv(0), [sporring]);

  // Hold valgt treff synlig.
  useEffect(() => {
    document.getElementById(`sok-treff-${valgt}`)?.scrollIntoView({ block: "nearest" });
  }, [valgt]);

  // Ctrl/Cmd + K mens søket allerede er åpent: marker feltet.
  useEffect(() => {
    const tast = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        felt.current?.focus();
        felt.current?.select();
      }
    };
    window.addEventListener("keydown", tast);
    return () => window.removeEventListener("keydown", tast);
  }, []);

  const apne = (t: Treff | undefined) => {
    if (!t) return;
    nav.ga(t.type === "prosjekt" ? { side: "prosjekt", id: t.id } : { side: "samtale", id: t.id });
  };

  const tast = (e: TastHendelse<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!alle.length) return;
      settAktiv((i) => {
        const na = Math.min(i, alle.length - 1);
        return e.key === "ArrowDown" ? (na + 1) % alle.length : (na - 1 + alle.length) % alle.length;
      });
    } else if (e.key === "Enter") {
      e.preventDefault();
      apne(alle[valgt]);
    } else if (e.key === "Escape" && sporring) {
      e.preventDefault();
      settSporring("");
    }
  };

  const ingenting = !okter.length && !prosjekter.length;

  let indeks = 0;
  const rad = (t: Treff): ReactNode => {
    const i = indeks++;
    return (
      <a
        key={`${t.type}-${t.id}`}
        id={`sok-treff-${i}`}
        role="option"
        aria-selected={i === valgt}
        tabIndex={-1}
        href={t.href}
        className="sk-rad"
        title={t.hint ?? t.tittel}
        onMouseMove={() => i !== valgt && settAktiv(i)}
        onMouseDown={(e) => e.preventDefault()}
      >
        {t.type === "prosjekt" && <IkonMappe />}
        <span className="sk-rad-tittel">
          <Uthev tekst={t.tittel} ord={ord} />
        </span>
        {t.type === "samtale" && (
          <span className="sk-meta">
            {t.prosjekt && (
              <span className="sk-prosjekt">
                <IkonMappe />
                <span>{t.prosjekt}</span>
              </span>
            )}
            {t.oppdatert && <time dateTime={t.oppdatert}>{formaterDato(t.oppdatert)}</time>}
          </span>
        )}
      </a>
    );
  };

  return (
    <div className="side">
      <div className="sk-innhold">
        <h1 className="skjult-tekst">Søk</h1>
        <div className="sk-felt-ramme">
          <IkonSok />
          <input
            ref={felt}
            className="sk-felt"
            type="search"
            value={sporring}
            onChange={(e) => settSporring(e.target.value)}
            onKeyDown={tast}
            placeholder="Søk i samtaletitler og prosjektnavn"
            aria-label="Søk i samtaletitler og prosjektnavn"
            role="combobox"
            aria-expanded={alle.length > 0}
            aria-controls="sok-treffliste"
            aria-autocomplete="list"
            aria-activedescendant={alle.length ? `sok-treff-${valgt}` : undefined}
            autoComplete="off"
            spellCheck={false}
            autoFocus
          />
          {sporring && (
            <button
              type="button"
              className="sk-tom-knapp"
              aria-label="Tøm"
              title="Tøm (Esc)"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                settSporring("");
                felt.current?.focus();
              }}
            >
              <IkonKryss />
            </button>
          )}
        </div>

        <div className="skjult-tekst" role="status" aria-live="polite">
          {ord.length ? (alle.length ? `${alle.length} treff` : "Ingen treff") : ""}
        </div>

        {alle.length > 0 ? (
          <div className="sk-treff" id="sok-treffliste" role="listbox" aria-label="Treff">
            {prosjekttreff.length > 0 && (
              <div role="group" aria-labelledby="sok-gruppe-prosjekter">
                <div className="sk-gruppe" id="sok-gruppe-prosjekter" role="presentation">Prosjekter</div>
                {prosjekttreff.map(rad)}
              </div>
            )}
            {samtaletreff.length > 0 && (
              <div role="group" aria-labelledby="sok-gruppe-samtaler">
                <div className="sk-gruppe" id="sok-gruppe-samtaler" role="presentation">{ord.length ? "Samtaler" : "Nylige samtaler"}</div>
                {samtaletreff.map(rad)}
              </div>
            )}
          </div>
        ) : (
          <p className="sk-tom">{ingenting ? "Ingen samtaler ennå." : "Ingen treff. Prøv et ord fra tittelen eller prosjektnavnet."}</p>
        )}
      </div>
    </div>
  );
}
