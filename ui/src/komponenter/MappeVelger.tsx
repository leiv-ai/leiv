import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { skrivebord } from "../skrivebord";
import { Modal } from "./Felles";
import { IkonMappe, IkonPluss, IkonVenstre } from "./Ikoner";

interface Mappeliste {
  sti: string;
  forelder: string | null;
  mapper: string[];
}

/** Windows-sti (C:\…) eller sti med bare omvendte skråstreker. */
const erWindows = (sti: string) => /^[A-Za-z]:\\/.test(sti) || (sti.includes("\\") && !sti.includes("/"));

/** Brødsmuler for en absolutt sti. */
function smuler(sti: string): { navn: string; sti: string }[] {
  const windows = erWindows(sti);
  const deler = sti.split(/[\\/]/).filter(Boolean);
  const ut: { navn: string; sti: string }[] = windows ? [] : [{ navn: "/", sti: "/" }];
  let akk = "";
  deler.forEach((d, i) => {
    akk = windows ? (i === 0 ? `${d}\\` : `${akk.replace(/\\$/, "")}\\${d}`) : `${akk}/${d}`;
    ut.push({ navn: d, sti: akk });
  });
  return ut;
}

const undermappe = (sti: string, navn: string) => `${sti.replace(/[\\/]$/, "")}${erWindows(sti) ? "\\" : "/"}${navn}`;

/**
 * Leivs egen mappevelger. Skjulte mapper og systemmapper (Library på Mac, AppData på Windows) vises bare med «Vis skjulte
 * mapper». Mappen brukeren velger, huskes. Med `sist` starter velgeren i den mappen når den finnes, ellers i `start`: bruk
 * det der `start` bare er standardmappen (en ny samtale eller oppgave), ikke der den er en mappe brukeren har valgt.
 */
export function MappeVelger({ start, velg, lukk, sist = false, huskValg = true, tittel = "Velg mappe" }: { start: string; velg: (sti: string) => void; lukk: () => void; sist?: boolean; huskValg?: boolean; tittel?: string }) {
  const [liste, settListe] = useState<Mappeliste | null>(null);
  const [skjulte, settSkjulte] = useState(false);
  const [feil, settFeil] = useState("");
  const [nyApen, settNyApen] = useState(false);
  const [nyLukket, settNyLukket] = useState(false);
  const app = skrivebord();
  const lukkNy = () => {
    settNyApen(false);
    settNyLukket(true);
  };
  const [nyttNavn, settNyttNavn] = useState("");
  const smulerRef = useRef<HTMLDivElement>(null);

  const last = (sti: string, valg: { skjulte?: boolean; sist?: boolean } = {}) =>
    api
      .hent<Mappeliste>(`/mapper?sti=${encodeURIComponent(sti)}${(valg.skjulte ?? skjulte) ? "&skjulte=1" : ""}${valg.sist ? "&sist=1" : ""}`)
      .then((l) => {
        settListe(l);
        settFeil("");
      })
      .catch((e: Error) => settFeil(e.message));

  useEffect(() => {
    void last(start, { sist });
  }, [start, sist]);

  // Vis alltid slutten av stien.
  useEffect(() => {
    const el = smulerRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [liste?.sti]);

  const lagMappe = async () => {
    if (!liste || !nyttNavn.trim()) return;
    try {
      const r = await api.send<{ sti: string }>("/mapper", { forelder: liste.sti, navn: nyttNavn.trim() });
      settNyttNavn("");
      lukkNy();
      await last(r.sti);
    } catch (e) {
      settFeil((e as Error).message);
    }
  };

  const velgMedSystemet = async () => {
    const sti = await app?.velgMappe().catch(() => null);
    if (sti) await last(sti);
  };

  const deler = liste ? smuler(liste.sti) : [];
  const windows = liste ? erWindows(liste.sti) : false;

  return (
    <Modal
      tittel={tittel}
      lukk={lukk}
      bredde={520}
      klasse="mv-dialog"
      fot={
        <>
          {nyApen ? (
            <form
              className="mv-ny"
              onSubmit={(e) => {
                e.preventDefault();
                void lagMappe();
              }}
            >
              <input
                className="felt"
                aria-label="Navn på ny mappe"
                placeholder="Ny mappe"
                value={nyttNavn}
                onChange={(e) => settNyttNavn(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    lukkNy();
                    settNyttNavn("");
                  }
                }}
                autoFocus
              />
              <button type="submit" className="knapp liten" disabled={!nyttNavn.trim()}>
                Opprett
              </button>
            </form>
          ) : (
            <button type="button" className="knapp tekst liten mv-ny-knapp" disabled={!liste} onClick={() => settNyApen(true)} title="Ny mappe her" autoFocus={nyLukket}>
              <IkonPluss str={16} /> Ny mappe
            </button>
          )}
          <span className="mellom" />
          <button type="button" className="knapp tekst" onClick={lukk}>
            Avbryt
          </button>
          <button
            type="button"
            className="knapp primar"
            disabled={!liste}
            onClick={() => {
              if (!liste) return;
              // Huskes til neste gang velgeren åpnes. Går det ikke, velges mappen likevel.
              if (huskValg) void api.send("/mapper/sist", { sti: liste.sti }).catch(() => undefined);
              velg(liste.sti);
            }}
            title={liste ? `Filverktøyene når bare ${liste.sti} og undermappene` : undefined}
          >
            Velg
          </button>
        </>
      }
    >
      {liste ? (
        <>
          <div className="mv-sti">
            <button
              type="button"
              className="knapp tekst ikonknapp liten"
              disabled={!liste.forelder}
              onClick={() => liste.forelder && last(liste.forelder)}
              aria-label="Opp ett nivå"
              title="Opp ett nivå"
            >
              <IkonVenstre />
            </button>
            <div className="mv-smuler" ref={smulerRef} aria-label="Gjeldende mappe" title={liste.sti}>
              {deler.map((d, i) => {
                const her = i === deler.length - 1;
                return (
                  <span key={d.sti} className="mv-smule">
                    {i >= (windows ? 1 : 2) && (
                      <span className="mv-skille" aria-hidden="true">
                        {windows ? "\\" : "/"}
                      </span>
                    )}
                    {her ? (
                      <span className="mv-her" aria-current="location">
                        {d.navn}
                      </span>
                    ) : (
                      <button type="button" onClick={() => last(d.sti)}>
                        {d.navn}
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          </div>
          <ul className="mv-liste" aria-label="Undermapper">
            {liste.mapper.length === 0 && <li className="mv-tom">Ingen undermapper</li>}
            {liste.mapper.map((m) => (
              <li key={m}>
                <button type="button" onClick={() => last(undermappe(liste.sti, m))}>
                  <IkonMappe str={17} />
                  <span>{m}</span>
                </button>
              </li>
            ))}
          </ul>
          <label className="mv-skjulte">
            <input
              type="checkbox"
              checked={skjulte}
              onChange={(e) => {
                const vis = e.currentTarget.checked;
                settSkjulte(vis);
                void last(liste.sti, { skjulte: vis });
              }}
            />
            Vis skjulte mapper
          </label>
        </>
      ) : (
        !feil && (
          <div className="mv-laster">
            <span className="spinner" aria-label="Laster" />
          </div>
        )
      )}
      {feil && <p className="sd-feil" role="alert">{feil}</p>}
      {feil && app && (
        <button type="button" className="knapp tekst liten" onClick={velgMedSystemet}>
          Velg en annen mappe
        </button>
      )}
    </Modal>
  );
}
