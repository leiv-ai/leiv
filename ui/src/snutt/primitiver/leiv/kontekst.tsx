/** @jsxRuntime automatic */
/* =====================================================================
   Kontekstpanelet (KontekstPanel.tsx): Modell, Mappe (de nyeste filene), Vedlegg, Verktøy og Tillatelser.
   Glir inn fra høyre (320 app-px, 0,3 s «ut»), og samtalen krymper samtidig.
   Ankere: panel, panel.seksjon:<tittel>, panel.fil:<navn>, panel.verktoy:<navn>.
   ===================================================================== */
import type { ReactNode } from "react";
import type { Kontekstpanel, Sek } from "../../format";
import { IkonFerdighet, IkonFil, IkonKryss, IkonLov, IkonMappe, IkonPluss, IkonTerminal, IkonVask, IkonKobling, IkonEpost, IkonKalender, IkonNettleser } from "../../../komponenter/Ikoner";
import { settStil } from "../../stil";
import { clamp, kurve, seg } from "../../tid";
import { type Del, type El, type Lk, Filtype, IkonNordlys, StedIkon, modellInfo } from "./felles";

/** Verktøygruppene i appen (VERKTOYGRUPPER med kortnavnene fra VERKTOY_KORT). */
const STANDARDVERKTOY: { navn: string; pa: boolean }[] = [
  { navn: "Lese filer", pa: true },
  { navn: "Endre filer", pa: true },
  { navn: "Kommandoer", pa: true },
  { navn: "Lovdata", pa: true },
  { navn: "Språkvask", pa: true },
  { navn: "Ferdigheter", pa: true },
];

function verktoyIkon(navn: string): ReactNode {
  const n = navn.toLowerCase();
  if (/lese filer/.test(n)) return <IkonFil str={16} />;
  if (/endre filer/.test(n)) return <IkonVask str={16} />;
  if (/kommando/.test(n)) return <IkonTerminal str={16} />;
  if (/lovdata/.test(n)) return <IkonLov str={16} />;
  if (/språkvask|borealis/.test(n)) return <IkonNordlys str={16} />;
  if (/ferdighet/.test(n)) return <IkonFerdighet str={16} />;
  if (/e-?post|mail/.test(n)) return <IkonEpost str={16} />;
  if (/kalender/.test(n)) return <IkonKalender str={16} />;
  if (/nettleser/.test(n)) return <IkonNettleser str={16} />;
  return <IkonKobling str={16} />;
}

export interface ByggetPanel extends Del {
  /** Hvor langt panelet er kommet inn (0–1): samtalen krymper med 320 × p app-px. */
  andel(t: Sek): number;
}

export function byggKontekst(paneler: Kontekstpanel[], lk: Lk): ByggetPanel {
  const sortert = [...paneler].sort((x, y) => x.fra - y.fra);
  const andel = (t: Sek): number => {
    let v = 0;
    for (const p of sortert) {
      if (t < p.fra) continue;
      const inn = kurve("ut", seg(t, p.fra, p.fra + 0.3));
      const ut = p.til !== undefined ? kurve("ut", seg(t, p.til, p.til + 0.3)) : 0;
      v = Math.max(v, clamp(inn - ut));
    }
    return v;
  };
  const noder: { rot: El | null; nye: { el: El | null; t: Sek }[] }[] = sortert.map(() => ({ rot: null, nye: [] }));
  // Flere paneler kan ha samme ankere: bare det aktive panelet er registrert hos motoren.
  const perPanel = sortert.map(() => new Map<string, El>());
  let aktivtPanel = 0;
  const node = (
    <div className="sn-lv-panelramme">
      {sortert.map((p, n) => {
        const info = modellInfo(p.modell);
        const verktoy = p.verktoy ?? STANDARDVERKTOY;
        const ak = (navn: string, egen?: (el: El | null) => void) => ({
          "data-anker": navn,
          ref: (el: El | null) => {
            if (el) perPanel[n].set(navn, el);
            if (n === aktivtPanel) lk.k.anker(navn, el);
            egen?.(el);
          },
        });
        return (
          <div key={n} className="kontekst-ramme apen sn-lv-panel" {...ak("panel", (el) => (noder[n].rot = el))} style={{ display: "none" }}>
            <aside className="kontekstpanel">
              <header className="kt-hode">
                <h2>Kontekst</h2>
                <span className="knapp tekst ikonknapp liten kt-lukk">
                  <IkonKryss str={16} />
                </span>
              </header>
              <div className="kt-kropp">
                <section className="kt-seksjon" {...ak("panel.seksjon:Modell")}>
                  <h3 className="kt-overskrift">Modell</h3>
                  <div className="kt-rad">
                    <span className="kt-ikon">
                      <StedIkon info={info} str={16} />
                    </span>
                    <span className="kt-navn">
                      {info.navn}
                      <span className="kt-tillegg">{info.lokal ? "Lokalt" : "Sky"}</span>
                    </span>
                    <span className="knapp tekst liten kt-handling">Bytt</span>
                  </div>
                </section>
                {p.mappe && (
                  <section className="kt-seksjon" {...ak("panel.seksjon:Mappe")}>
                    <h3 className="kt-overskrift">Mappe</h3>
                    <div className="kt-rad">
                      <span className="kt-ikon">
                        <IkonMappe str={16} />
                      </span>
                      <span className="kt-navn">{p.mappe.navn}</span>
                      <span className="knapp tekst liten kt-handling">Bytt</span>
                    </div>
                    <ul className="kt-liste">
                      {p.mappe.filer.slice(0, 5).map((f) => (
                        <li
                          key={f.navn}
                          className="kt-rad kt-fil"
                          {...ak(`panel.fil:${f.navn}`, (el) => {
                            if (f.ny) noder[n].nye.push({ el, t: f.t ?? p.fra });
                          })}
                        >
                          <Filtype navn={f.navn} />
                          <span className="kt-navn">{f.navn}</span>
                          <span className="knapp tekst ikonknapp liten kt-legg-ved">
                            <IkonPluss str={16} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {(p.vedlegg?.length ?? 0) > 0 && (
                  <section className="kt-seksjon" {...ak("panel.seksjon:Vedlegg")}>
                    <h3 className="kt-overskrift">Vedlegg</h3>
                    <ul className="kt-liste">
                      {p.vedlegg!.map((v) => (
                        <li key={v} className="kt-rad kt-fil">
                          <Filtype navn={v} />
                          <span className="kt-navn">{v}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                <section className="kt-seksjon" {...ak("panel.seksjon:Verktøy")}>
                  <h3 className="kt-overskrift">Verktøy</h3>
                  <div className="kt-liste">
                    {verktoy.map((v, i) => (
                      <span key={v.navn} className={`kt-rad kt-bryterrad${v.pa ? "" : " av"}${i === 0 && !p.verktoy ? " fast" : ""}`} {...ak(`panel.verktoy:${v.navn}`)}>
                        <span className="kt-ikon">{verktoyIkon(v.navn)}</span>
                        <span className="kt-navn">{v.navn}</span>
                        <span className="bryter" aria-checked={v.pa ? "true" : "false"} aria-disabled={i === 0 && !p.verktoy ? "true" : undefined} />
                      </span>
                    ))}
                  </div>
                </section>
                {(p.tillatelser?.length ?? 0) > 0 && (
                  <section className="kt-seksjon" {...ak("panel.seksjon:Tillatelser")}>
                    <h3 className="kt-overskrift">Tillatelser</h3>
                    <ul className="kt-liste">
                      {p.tillatelser!.map((x) => (
                        <li key={x} className="kt-rad">
                          <span className="kt-ikon">
                            <IkonTerminal str={16} />
                          </span>
                          <span className="kt-navn">{x}</span>
                          <span className="knapp tekst liten kt-handling">Trekk tilbake</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            </aside>
          </div>
        );
      })}
    </div>
  );
  return {
    node,
    andel,
    tegn(t) {
      let na = 0;
      sortert.forEach((p, n) => {
        if (t >= p.fra) na = n;
      });
      if (na !== aktivtPanel) {
        aktivtPanel = na;
        for (const [navn, el] of perPanel[na]) lk.k.anker(navn, el);
      }
      sortert.forEach((p, n) => {
        const r = noder[n].rot;
        const neste = sortert[n + 1];
        const aktiv = t >= p.fra && (neste === undefined || t < neste.fra);
        const inn = kurve("ut", seg(t, p.fra, p.fra + 0.3));
        const ut = p.til !== undefined ? kurve("ut", seg(t, p.til, p.til + 0.3)) : 0;
        const v = aktiv ? clamp(inn - ut) : 0;
        settStil(r, "display", v > 0 ? "" : "none");
        settStil(r, "transform", v < 1 ? `translateX(${((1 - v) * 320).toFixed(1)}px)` : "none");
        // Ny fil: kort --ok-bg som tones bort over 1,2 s.
        for (const f of noder[n].nye) {
          const q = seg(t, f.t, f.t + 1.2);
          settStil(f.el, "display", t >= f.t ? "" : "none");
          settStil(f.el, "background", q > 0 && q < 1 ? `color-mix(in srgb, var(--ok-bg) ${((1 - q) * 100).toFixed(0)}%, transparent)` : "");
        }
      });
    },
  };
}
