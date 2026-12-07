import { useId, useState } from "react";
import { api, type Oktsammendrag, type Prosjekt } from "../api";
import { PROSJEKT_SLETT_TILLEGG } from "../minnetekster";
import { Modal } from "./Felles";

export type Prosjekthandling = "navn" | "slett";

export function EndreProsjektnavn({ prosjekt, lukk, lagret }: { prosjekt: Prosjekt; lukk: () => void; lagret: () => void }) {
  const [navn, settNavn] = useState(prosjekt.navn);
  const [lagrer, settLagrer] = useState(false);
  const [feil, settFeil] = useState("");
  const skjema = useId();
  const nyttNavn = navn.trim();
  const kanLagre = nyttNavn.length > 0 && nyttNavn !== prosjekt.navn && !lagrer;

  const lagre = async () => {
    if (!kanLagre) return;
    settLagrer(true);
    settFeil("");
    try {
      await api.send(`/prosjekter/${encodeURIComponent(prosjekt.id)}`, { navn: nyttNavn }, "PATCH");
      lagret();
    } catch (e) {
      settFeil((e as Error).message);
      settLagrer(false);
    }
  };
  const avbryt = () => { if (!lagrer) lukk(); };

  return (
    <Modal tittel="Endre navn" lukk={avbryt} bredde={420} fot={
      <>
        <button type="button" className="knapp tekst" onClick={avbryt} disabled={lagrer}>Avbryt</button>
        <button type="submit" className="knapp primar" form={skjema} disabled={!kanLagre}>Lagre</button>
      </>
    }>
      <form id={skjema} onSubmit={(e) => { e.preventDefault(); void lagre(); }}>
        <input
          className="felt"
          aria-label="Navn på prosjektet"
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          value={navn}
          maxLength={120}
          disabled={lagrer}
          onChange={(e) => settNavn(e.target.value)}
        />
      </form>
      {feil && <p className="feilmelding" role="alert">{feil}</p>}
    </Modal>
  );
}

export function BekreftSlettProsjekt({ prosjekt, lukk, slettet }: { prosjekt: Prosjekt; lukk: () => void; slettet: () => void }) {
  const [sletter, settSletter] = useState(false);
  const [feil, settFeil] = useState("");
  const avbryt = () => { if (!sletter) lukk(); };

  const slett = async () => {
    if (sletter) return;
    settSletter(true);
    settFeil("");
    try {
      const { okter } = await api.hent<{ okter: Oktsammendrag[] }>("/okter");
      await api.slett(`/prosjekter/${encodeURIComponent(prosjekt.id)}`);
      // Samtaler skal stå i den vanlige listen. Listen fanger også opp samtaler som fortsatt peker på et slettet prosjekt.
      await Promise.allSettled(
        okter.filter((o) => o.prosjektId === prosjekt.id).map((o) => api.send(`/okter/${encodeURIComponent(o.id)}`, { prosjektId: null }, "PATCH")),
      );
      slettet();
    } catch (e) {
      settFeil((e as Error).message);
      settSletter(false);
    }
  };

  return (
    <Modal tittel="Slette prosjektet?" lukk={avbryt} bredde={420} fot={
      <>
        <button type="button" className="knapp tekst" onClick={avbryt} autoFocus disabled={sletter}>Avbryt</button>
        <button type="button" className="knapp fare" onClick={() => void slett()} disabled={sletter}>Slett</button>
      </>
    }>
      <p className="pr-bekreft">«{prosjekt.navn}» slettes. Filene i mappen og samtalene beholdes. {PROSJEKT_SLETT_TILLEGG}</p>
      {feil && <p className="feilmelding" role="alert">{feil}</p>}
    </Modal>
  );
}
