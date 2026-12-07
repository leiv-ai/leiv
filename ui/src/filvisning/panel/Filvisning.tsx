/*
 * Én fil i panelet: verktøylinjen, visningen for filtypen og tilstandene
 * («Henter …», «Finner ikke filen», «Filen er slettet», «Kan ikke vise denne filen», «Ligger utenfor arbeidsmappen»,
 * «Kunne ikke vise filen», «For stor til å vises her»). Tilstandene er én linje midt i innholdet, aldri røde.
 */
import { Suspense, lazy, useCallback, useEffect, useState, type ComponentType } from "react";
import { IkonEkstern, IkonLastNed } from "../../komponenter/Ikoner";
import type { Filtilstand, Posisjon } from "../kontekst";
import { apne, iAppen } from "../handlinger";
import type { Filinfo } from "../typer";
import { Henter, Tilstandslinje, type Visningsmeta, type Visningsprops } from "./felles";
import { filfeiltekst, forStor, forStorTekst } from "./hjelpere";
import { Verktoylinje } from "./Verktoylinje";

const Bilde = lazy(() => import("./visninger/Bilde"));
const Pdf = lazy(() => import("./visninger/Pdf"));
const Pptx = lazy(() => import("./visninger/Pptx"));
const Docx = lazy(() => import("./visninger/Docx"));
const Xlsx = lazy(() => import("./visninger/Xlsx"));
const Csv = lazy(() => import("./visninger/Csv"));
const Kode = lazy(() => import("./visninger/Kode"));
const Markdown = lazy(() => import("./visninger/Markdown"));
const Annet = lazy(() => import("./visninger/Annet"));
const Figur = lazy(() => import("./visninger/Figur"));
const Html = lazy(() => import("./visninger/Html"));

function visningFor(info: Filinfo): { K: ComponentType<Visningsprops & { sprak?: string }>; sprak?: string } {
  switch (info.visning) {
    case "bilde":
      return { K: Bilde };
    case "pdf":
      return { K: Pdf };
    case "pptx":
      return { K: Pptx };
    case "docx":
      return { K: Docx };
    case "xlsx":
      return { K: Xlsx };
    case "csv":
      return { K: Csv };
    case "markdown":
      return { K: Markdown };
    case "html":
      return { K: Html };
    case "figur":
      return { K: Figur };
    case "kode":
    case "tekst":
      return { K: Kode };
    default:
      return { K: Annet };
  }
}

/** Knappene i tilstandslinjen: Åpne (i appen) og Last ned. */
function ApneOgLastNed({ info, oktId, lastNed = true }: { info: Filinfo; oktId: string; lastNed?: boolean }) {
  return (
    <>
      {iAppen() && info.kanApnes && (
        <button type="button" className="knapp liten" onClick={() => void apne(oktId, info)}>
          <IkonEkstern str={15} />
          Åpne
        </button>
      )}
      {lastNed && (
        <a className="knapp liten" href={info.nedlasting} download={info.navn}>
          <IkonLastNed str={15} />
          Last ned
        </a>
      )}
    </>
  );
}

export interface FilvisningProps {
  oktId: string;
  arbeidsmappe?: string;
  tilstand: Filtilstand;
  /** Siste versjon som ble vist (for «Filen er slettet»). */
  sist?: Filinfo;
  posisjon: Posisjon;
  settPosisjon(p: Posisjon): void;
  oppdatert: boolean;
  smal: boolean;
  mobil: boolean;
  lukkFane(): void;
}

export function Filvisning({ oktId, arbeidsmappe, tilstand, sist, posisjon, settPosisjon, oppdatert, smal, mobil, lukkFane }: FilvisningProps) {
  const [last, settLast] = useState(0);
  const [meta, settMetaRa] = useState<Visningsmeta>({});
  const [feilet, settFeilet] = useState(false);
  const slettet = tilstand.status === "feil" && (tilstand.feil === "finnes-ikke" || tilstand.feil === "ikke-fil") && sist;
  const info = tilstand.status === "klar" ? tilstand.info : slettet ? sist : undefined;
  const nokkel = info ? `${info.rot}:${info.sti}` : "";

  useEffect(() => {
    settMetaRa({});
    settFeilet(false);
  }, [nokkel]);
  const settMeta = useCallback(
    (m: Visningsmeta) => settMetaRa((f) => (f.saeregent === m.saeregent && f.tittel === m.tittel && f.lastNed === m.lastNed && f.meny === m.meny ? f : m)),
    [],
  );
  const vedFeil = useCallback(() => settFeilet(true), []);
  const lastInn = useCallback(() => {
    settFeilet(false);
    settLast((n) => n + 1);
  }, []);

  if (!info) {
    if (tilstand.status === "henter") return <Henter />;
    if (tilstand.feil === "finnes-ikke" || tilstand.feil === "ikke-fil") {
      return (
        <Tilstandslinje tekst={filfeiltekst(tilstand.feil)}>
          <button type="button" className="knapp liten" onClick={lukkFane}>
            Lukk fane
          </button>
        </Tilstandslinje>
      );
    }
    return <Tilstandslinje tekst={filfeiltekst(tilstand.feil)} />;
  }

  const { K, sprak } = visningFor(info);
  let innhold;
  if (forStor(info)) {
    innhold = (
      <Tilstandslinje tekst={forStorTekst(info.storrelse)}>
        <ApneOgLastNed info={info} oktId={oktId} />
      </Tilstandslinje>
    );
  } else if (feilet) {
    innhold = (
      <Tilstandslinje tekst="Kunne ikke vise filen">
        <button type="button" className="knapp liten" onClick={lastInn}>
          Prøv igjen
        </button>
        <ApneOgLastNed info={info} oktId={oktId} lastNed={false} />
      </Tilstandslinje>
    );
  } else {
    innhold = (
      <Suspense fallback={<Henter />}>
        <K
          key={`${nokkel}:${last}`}
          info={info}
          oktId={oktId}
          posisjon={posisjon}
          settPosisjon={settPosisjon}
          smal={smal}
          mobil={mobil}
          settMeta={settMeta}
          last={last}
          feilet={vedFeil}
          sprak={sprak}
        />
      </Suspense>
    );
  }

  return (
    <div className={`fv-fil${slettet ? " slettet" : ""}${smal || mobil ? " smal" : ""}`}>
      {!mobil && <Verktoylinje info={info} meta={meta} oppdatert={oppdatert} oktId={oktId} arbeidsmappe={arbeidsmappe} lastInn={lastInn} lukkFane={lukkFane} />}
      {slettet && (
        <div className="fv-slettet" role="status">
          <span>Filen er slettet</span>
          <button type="button" className="knapp liten" onClick={lukkFane}>
            Lukk fane
          </button>
        </div>
      )}
      <div className={`fv-innhold fv-innhold-${info.visning}`} inert={slettet ? true : undefined}>
        {innhold}
      </div>
    </div>
  );
}
