import { useCallback, useEffect, useRef, useState, type Ref } from "react";
import { vilkarApi, type Status, type Vilkarsvar } from "../api";
import { Betamerknad } from "../komponenter/Betamerknad";
import { Markdown, Modal, Ordmerke } from "../komponenter/Felles";
import { Nordlys } from "../komponenter/Nordlys";
import { VILKARTEKSTER as T, erNyVersjon, kanGodta, utenTittel } from "../vilkar";
import "../stiler/vilkar.css";

/*
 * Brukervilkårene. «godta»: hele siden App viser før alt annet til vilkårene er godtatt, på natthimmelen som veiviseren.
 * I en betaversjon står merknaden om betaen over teksten, så nye brukere ser den før de tar Leiv i bruk.
 * «les»: teksten i en dialog fra Innstillinger › Om Leiv, uten avkrysning.
 */
export function Vilkar(
  props: { modus: "godta"; status: Status; oppdater: () => Promise<unknown> } | { modus: "les"; lukk: () => void },
) {
  return props.modus === "les" ? <Lesevisning lukk={props.lukk} /> : <Godkjenning status={props.status} oppdater={props.oppdater} />;
}

/** Henter vilkårene (GET /api/vilkar) når komponenten vises. `hent` henter dem på nytt. */
export function useVilkar() {
  const [svar, settSvar] = useState<Vilkarsvar | null>(null);
  const [feil, settFeil] = useState(false);
  const hent = useCallback(async () => {
    settFeil(false);
    try {
      settSvar(await vilkarApi.hent());
    } catch {
      settFeil(true);
    }
  }, []);
  useEffect(() => {
    void hent();
  }, [hent]);
  return { svar, feil, hent };
}

/** Teksten i et område som kan rulles. Det kan få fokus, så piltastene, Page Up/Down, Home og End ruller det. */
function Vilkarstekst({ svar, feil, hent, omrade }: { svar: Vilkarsvar | null; feil: boolean; hent: () => void; omrade?: Ref<HTMLDivElement> }) {
  if (feil) {
    return (
      <div className="vk-tekst vk-tom">
        <p role="alert">{T.hentFeil}</p>
        <button type="button" className="knapp liten" onClick={hent}>{T.provIgjen}</button>
      </div>
    );
  }
  if (!svar) {
    return (
      <div className="vk-tekst vk-tom" aria-busy="true">
        <p>{T.henter}</p>
      </div>
    );
  }
  return (
    <div className="vk-tekst" ref={omrade} role="region" aria-label={T.tekstomrade} tabIndex={0}>
      <Markdown tekst={utenTittel(svar.tekst)} />
    </div>
  );
}

function Godkjenning({ status, oppdater }: { status: Status; oppdater: () => Promise<unknown> }) {
  const { svar, feil, hent } = useVilkar();
  const [avkrysset, settAvkrysset] = useState(false);
  const [sender, settSender] = useState(false);
  const [melding, settMelding] = useState("");
  const tittel = useRef<HTMLHeadingElement>(null);
  const omrade = useRef<HTMLDivElement>(null);
  const klar = kanGodta({ avkrysset, versjon: svar?.versjon, sender });

  useEffect(() => {
    const forrige = document.title;
    document.title = "Brukervilkår – Leiv";
    tittel.current?.focus({ preventScroll: true });
    // Fanetittelen settes tilbake når vilkårene er godtatt og siden forsvinner.
    return () => {
      document.title = forrige;
    };
  }, []);

  const godta = async () => {
    if (!svar || !klar) return;
    settSender(true);
    settMelding("");
    try {
      // Versjonen siden viste: er vilkårene endret i mellomtiden, svarer serveren 409.
      await vilkarApi.godta(svar.versjon);
      await oppdater();
    } catch (e) {
      if (erNyVersjon(e)) {
        settAvkrysset(false);
        settMelding(T.nyVersjon);
        await hent();
        omrade.current?.scrollTo({ top: 0 });
        omrade.current?.focus({ preventScroll: true });
      } else {
        settMelding((e as Error).message);
      }
    } finally {
      settSender(false);
    }
  };

  return (
    <div className="veiviser vk">
      <Nordlys dempet />
      <div className="vv-rull">
        <header className="vv-topp">
          <span className="vv-topp-merke" aria-label="Leiv" role="img">
            <Ordmerke hoyde={28} />
          </span>
        </header>
        <main className="vv-trinn vk-trinn">
          <h1 ref={tittel} tabIndex={-1}>{T.tittel}</h1>
          {status.konfig.oppsettFullfort && <p className="vv-setning">{T.endret}</p>}
          <Betamerknad versjon={status.versjon} klasse="vk-beta" />
          <Vilkarstekst svar={svar} feil={feil} hent={() => void hent()} omrade={omrade} />
          <form
            className="vk-skjema"
            onSubmit={(e) => {
              e.preventDefault();
              void godta();
            }}
          >
            <label className="vk-avkryss">
              <input type="checkbox" checked={avkrysset} onChange={(e) => settAvkrysset(e.target.checked)} disabled={!svar || sender} />
              <span>{T.avkrysning}</span>
            </label>
            <div className="vv-handling">
              <button type="submit" className="knapp primar" disabled={!klar} aria-busy={sender || undefined}>
                {T.godta}
              </button>
            </div>
          </form>
          {melding && <p className="vv-feil" role="alert">{melding}</p>}
          <p className="vk-uten">{T.utenGodkjenning}</p>
        </main>
      </div>
    </div>
  );
}

function Lesevisning({ lukk }: { lukk: () => void }) {
  const { svar, feil, hent } = useVilkar();
  return (
    <Modal
      tittel={T.tittel}
      lukk={lukk}
      bredde={720}
      klasse="vk-dialog"
      fot={<button type="button" className="knapp" onClick={lukk}>{T.lukk}</button>}
    >
      <Vilkarstekst svar={svar} feil={feil} hent={() => void hent()} />
    </Modal>
  );
}
