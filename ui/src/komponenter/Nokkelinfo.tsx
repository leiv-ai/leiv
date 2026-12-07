import { NOKKELTEKSTER } from "../oppstart";

/** Innholdet i «Om API-nøkler» (veiviseren og Kontoer): prisen, trinnene og hvor nøkkelen går. */
export function Nokkelinfo() {
  return (
    <>
      <span className="info-avsnitt">{NOKKELTEKSTER.pris}</span>
      <ol className="info-trinn">
        {NOKKELTEKSTER.trinn.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ol>
      <span className="info-avsnitt">{NOKKELTEKSTER.info}</span>
    </>
  );
}
