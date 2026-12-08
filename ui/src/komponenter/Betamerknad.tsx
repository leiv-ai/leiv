import { BETAMERKNAD, erBetaversjon } from "../beta";
import { IkonInfo } from "./Ikoner";

/** Den korte merknaden om betaversjonen (beta.ts). Viser ingenting når versjonen ikke er en beta. */
export function Betamerknad({ versjon, klasse }: { versjon: string | undefined; klasse: string }) {
  if (!erBetaversjon(versjon)) return null;
  return (
    <p className={`betamerknad ${klasse}`} role="note">
      <IkonInfo str={16} />
      <span>
        <strong>{BETAMERKNAD.tittel}</strong> {BETAMERKNAD.tekst}
      </span>
    </p>
  );
}
