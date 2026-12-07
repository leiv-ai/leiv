/* Den faste teksten om hvor «Om meg» og minnet går, med én linje om standardmodellen nå (minnetekster.ts). */
import { DATALINJE, MINNE, OM_MEG, mottakerlinje } from "../minnetekster";
import type { Minneoversikt } from "../api";
import { InfoKnapp } from "./InfoKnapp";

export function Minnehjelp({ omMeg = false }: { omMeg?: boolean }) {
  return (
    <InfoKnapp etikett={omMeg ? OM_MEG.hjelpEtikett : MINNE.hjelpEtikett} forhandsvis>
      {omMeg ? OM_MEG.forklaring : MINNE.forklaring}
      {!omMeg && <span className="mi-hjelp-avsnitt">{MINNE.deling}</span>}
    </InfoKnapp>
  );
}

export function Datalinje({ mottaker, klasse = "" }: { mottaker?: Minneoversikt["mottaker"]; klasse?: string }) {
  return (
    <div className={`mi-datalinje${klasse ? ` ${klasse}` : ""}`} role="note">
      <p>{DATALINJE}</p>
      {mottaker && <p className="mi-mottaker">{mottakerlinje(mottaker)}</p>}
    </div>
  );
}
