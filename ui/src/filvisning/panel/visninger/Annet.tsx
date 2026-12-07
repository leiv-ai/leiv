/*
 * «Kan ikke vises her»: midt i panelet står et stort filtypeikon, navnet,
 * størrelsen og knappene [Åpne] (bare i appen) og [Last ned].
 */
import { IkonEkstern, IkonLastNed } from "../../../komponenter/Ikoner";
import { formaterStorrelse, ikonklasse, visningsnavn } from "../../filtyper";
import { apne, iAppen } from "../../handlinger";
import type { Visningsprops } from "../felles";

export default function Annet({ info, oktId, merknad = "Kan ikke vises her" }: Visningsprops & { merknad?: string }) {
  const ikon = ikonklasse(info.navn);
  return (
    <div className="fv-annet">
      <span className={`filtype ${ikon.klasse} fv-annet-ikon`} aria-hidden="true">
        {ikon.kort}
      </span>
      <span className="fv-annet-navn">{visningsnavn(info.navn)}</span>
      <span className="fv-annet-meta">
        {formaterStorrelse(info.storrelse)} · {merknad}
      </span>
      <span className="fv-annet-knapper">
        {iAppen() && info.kanApnes && (
          <button type="button" className="knapp liten" onClick={() => void apne(oktId, info)}>
            <IkonEkstern str={15} />
            Åpne
          </button>
        )}
        <a className="knapp liten" href={info.nedlasting} download={info.navn}>
          <IkonLastNed str={15} />
          Last ned
        </a>
      </span>
    </div>
  );
}
