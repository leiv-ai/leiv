import type { Status } from "../api";
import { borealisvalg } from "../oppstart";

export type Borealisvariant = "4b" | "27b";

export function BorealisStorrelser({ status, opptatt, velg }: {
  status: Status;
  opptatt: boolean;
  velg: (variant: Borealisvariant, installert?: string) => void;
}) {
  const b = status.borealis;
  const niva = status.anbefaling.niva;
  const disk = status.maskinvare.ledigDiskGB;
  const { kan27b } = borealisvalg(status.maskinvare.minneGB, niva, status.borealisKrav["27b"].minneGB);
  const anbefalt = niva === "27b" || niva === "27b-tregt" ? "27b" : niva;
  return (
    <div role="group" aria-label="Modellstørrelse">
      {(["4b", "27b"] as const).map((v) => {
        const navn = b.varianter?.[v];
        const krav = status.borealisKrav[v];
        const nokDisk = disk === 0 || disk >= krav.diskGB;
        if (!navn && (niva === "ingen" || !nokDisk || (v === "27b" && !kan27b))) return null;
        const iBruk = Boolean(navn && navn === b.modell && status.konfig.borealis.aktiv);
        const detaljer = [navn ? "Installert" : `${krav.nedlastingGB.toLocaleString("nb-NO")} GB nedlasting`];
        if (v === anbefalt) detaljer.push("Anbefalt");
        if (v === "27b" && niva !== "27b") detaljer.push("Kan gå tregt på denne maskinen.");
        return (
          <div key={v} className="in-rad">
            <span className="in-navn-tekst">
              <span>{v === "4b" ? "Liten (4B)" : "Stor (27B)"}</span>
              <span className="in-beskrivelse">{detaljer.join(" · ")}</span>
            </span>
            <button type="button" className="knapp liten" aria-pressed={iBruk} aria-disabled={iBruk || opptatt}
              onClick={() => { if (!iBruk && !opptatt) velg(v, navn); }}>
              {iBruk ? `${v.toUpperCase()} i bruk` : navn ? `Bruk ${v.toUpperCase()}` : `Last ned og bruk ${v.toUpperCase()}`}
            </button>
          </div>
        );
      })}
      {niva === "ingen" && <p className="in-beskrivelse">{status.anbefaling.forklaring}</p>}
    </div>
  );
}
