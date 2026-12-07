/*
 * «Lagret i Nedlastinger». Hovedprosessen i skrivebordsappen legger kopien
 * rett i Nedlastinger og sender `leiv:nedlastet` med en id. «Vis i Finder» ber hovedprosessen vise filen. Siden sender
 * aldri en sti. Meldingen står i 8 sekunder (lenger mens pekeren er over den) og kan lukkes.
 */
import { useEffect, useRef, useState } from "react";
import { IkonHake, IkonKryss } from "../../komponenter/Ikoner";
import "../../stiler/filvisning.css";
import { nedlastingsbro, visIMappeTekst } from "../handlinger";
import { visningsnavn } from "../filtyper";

interface Melding {
  id: string;
  navn: string;
}

const VARIGHET = 8000;

export default function Nedlastingsmelding() {
  const [meldinger, settMeldinger] = useState<Melding[]>([]);
  const tidtakere = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const fjern = (id: string) => {
    clearTimeout(tidtakere.current.get(id));
    tidtakere.current.delete(id);
    settMeldinger((m) => m.filter((x) => x.id !== id));
  };
  const planlegg = (id: string) => {
    clearTimeout(tidtakere.current.get(id));
    tidtakere.current.set(id, setTimeout(() => fjern(id), VARIGHET));
  };

  useEffect(() => {
    const bro = nedlastingsbro();
    const av = bro?.onNedlastet?.((n) => {
      settMeldinger((m) => [...m.filter((x) => x.id !== n.id), { id: n.id, navn: n.navn }].slice(-3));
      planlegg(n.id);
    });
    const t = tidtakere.current;
    return () => {
      av?.();
      t.forEach((x) => clearTimeout(x));
      t.clear();
    };
    // planlegg bruker bare ref og settere.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!meldinger.length) return null;
  const vis = nedlastingsbro()?.visNedlasting;
  return (
    <div className="fv-nedlastet-liste" role="status" aria-live="polite">
      {meldinger.map((m) => (
        <div key={m.id} className="fv-nedlastet" onPointerEnter={() => clearTimeout(tidtakere.current.get(m.id))} onPointerLeave={() => planlegg(m.id)}>
          <span className="fv-nedlastet-ikon" aria-hidden="true">
            <IkonHake str={16} />
          </span>
          <span className="fv-nedlastet-tekst">
            <span className="fv-nedlastet-tittel">Lagret i Nedlastinger</span>
            <span className="fv-nedlastet-navn" title={visningsnavn(m.navn)}>
              {visningsnavn(m.navn)}
            </span>
          </span>
          {vis && (
            <button
              type="button"
              className="knapp tekst liten fv-nedlastet-vis"
              onClick={() => {
                void vis(m.id).catch(() => {});
                fjern(m.id);
              }}
            >
              {visIMappeTekst()}
            </button>
          )}
          <button type="button" className="knapp tekst ikonknapp liten fv-nedlastet-lukk" aria-label="Lukk" title="Lukk" onClick={() => fjern(m.id)}>
            <IkonKryss str={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
