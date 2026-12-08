/** @jsxRuntime automatic */
/* =====================================================================
   leivVindu: Leiv slik appen ser ut i dag, med sidepanel, visninger som byttes over tid, popovere,
   dialog og kontekstpanel. Innholdet bygges i app-px med appens egne klasser og skaleres med `skala`
   (standard 1,6: brødtekst 15 px → 24 sp).
   Ankere står i fila for hver del (sidepanel.tsx, skrivefelt.tsx, samtale.tsx, popovere.tsx, kontekst.tsx, sider.tsx).
   ===================================================================== */
import type { LeivVindu, Menypunkt, Sek, Visning, Visningsnokkel } from "../../format";
import { plassBoks } from "../../regler";
import { registrer, type Primitiv } from "../../primitiv";
import { settStil } from "../../stil";
import { kurve, seg } from "../../tid";
import { type Del, type El, type Lk, lagAnkerbok } from "./felles";
import { byggKontekst } from "./kontekst";
import { byggDialog, popovereForFelt } from "./popovere";
import { byggForside, byggSamtale, type Visningsvalg } from "./samtale";
import { byggSidepanel } from "./sidepanel";
import { byggSide } from "./sider";

/** Menypunktet som er valgt i sidepanelet når forfatteren ikke har oppgitt `aktiv`. */
const STANDARD_AKTIV: Partial<Record<Visning["type"], Menypunkt>> = {
  forside: "ny",
  lovsok: "lovsok",
  sprakvask: "sprakvask",
  planlagt: "planlagt",
  koblinger: "koblinger",
  ferdigheter: "ferdigheter",
};

function aktivRad(v: Visningsnokkel): string | undefined {
  if (v.aktiv) return v.aktiv;
  // «Nytt prosjekt»: ingen rad er valgt, prosjektet finnes ikke ennå.
  if (v.visning.type === "prosjekt") return v.visning.ny ? undefined : `prosjekt:${v.visning.navn}`;
  return STANDARD_AKTIV[v.visning.type];
}

/** Hvilken visning som gjelder ved t (den siste som har startet). */
function visningVed(visninger: Visningsnokkel[], t: Sek): number {
  let i = 0;
  visninger.forEach((v, j) => {
    if (v.fra <= t) i = j;
  });
  return i;
}

const leivVindu: Primitiv<LeivVindu> = {
  type: "leivVindu",
  standard: { inn: { type: "loft", varighet: 0.5, avstand: 24, kurve: "utmyk" }, ut: { type: "ton", varighet: 0.3 }, plass: "vindu" },
  bygg(e, k) {
    const [, , bredde, hoyde] = plassBoks(e.plass ?? "vindu");
    const skala = e.skala ?? 1.6;
    const B = Math.round((bredde / skala) * 100) / 100;
    const H = Math.round((hoyde / skala) * 100) / 100;
    const bok = lagAnkerbok(k);
    const meld = (tekst: string) => k.meld(tekst);
    const global: Lk = { k, a: bok.global, visning: -1, bok, hoyde: H, meld };
    const visninger = [...e.visninger].sort((x, y) => x.fra - y.fra);
    if (!visninger.length) meld("leivVindu har ingen visninger.");
    const popovere = e.popovere ?? [];

    const panel = byggKontekst(e.panel ?? [], global);
    const sidepanel = e.sidepanel === false ? null : byggSidepanel(e.sidepanel ?? {}, global, (t) => (visninger.length ? aktivRad(visninger[visningVed(visninger, t)]) : undefined));
    const dialoger = popovere.filter((p) => p.type === "dialog").map((d, n) => byggDialog(d, global, n));

    const deler: Del[] = visninger.map((v, i) => {
      const lk: Lk = { k, a: bok.forVisning(i), visning: i, bok, hoyde: H, meld };
      const fra = v.fra;
      const til = visninger[i + 1]?.fra ?? Number.POSITIVE_INFINITY;
      const valg: Visningsvalg = {
        popovere,
        panelApen: (t) => panel.andel(t) > 0.5,
        fra,
        til,
        lagPopovere: (l, info) => popovereForFelt(popovere, l, info, fra, til),
      };
      const vis = v.visning;
      if (vis.type === "forside") return byggForside(vis, lk, valg);
      if (vis.type === "samtale") return byggSamtale(vis, lk, valg);
      return byggSide(vis, lk, valg);
    });

    const flater: (El | null)[] = [];
    const overlegg: (El | null)[] = [];
    let visningsramme: El | null = null;
    const node = (
      <div className="sn-lv" style={{ width: B, height: H, transform: `scale(${skala})`, ["--lv-h" as string]: `${H}px` }}>
        <div className={`sn-lv-ramme${sidepanel ? "" : " uten-sidepanel"}`}>
          {sidepanel?.node}
          <main className="hovedinnhold sn-lv-hoved">
            <div className="sn-lv-visninger" ref={(el) => void (visningsramme = el)}>
              {deler.map((d, i) => (
                <div key={i} className="sn-lv-visning" ref={(el) => void (flater[i] = el)} style={i === 0 ? undefined : { display: "none" }}>
                  {d.node}
                </div>
              ))}
            </div>
            {panel.node}
          </main>
          {deler.map((d, i) =>
            d.overlegg ? (
              <div key={`o${i}`} ref={(el) => void (overlegg[i] = el)} style={{ display: i === 0 ? "contents" : "none" }}>
                {d.overlegg}
              </div>
            ) : null,
          )}
          {dialoger.map((d, i) => (
            <div key={i} style={{ display: "contents" }}>
              {d.node}
            </div>
          ))}
        </div>
      </div>
    );

    return {
      node,
      tegn(t, tk) {
        if (!visninger.length) return;
        const i = visningVed(visninger, t);
        bok.byttVisning(i);
        const v = visninger[i];
        const overgang = i === 0 ? "kutt" : (v.overgang ?? "via");
        const p = t - v.fra;
        // via: flaten tones gjennom hvitt på 0,26 s (sidepanelet står). skyv: det nye glir 14 app-px opp og tones inn.
        const ny = overgang === "via" ? seg(p, 0.13, 0.26) : overgang === "skyv" ? kurve("ut", seg(p, 0, 0.3)) : 1;
        const gammel = overgang === "via" ? 1 - seg(p, 0, 0.13) : overgang === "skyv" ? 1 - seg(p, 0, 0.12) : 0;
        deler.forEach((d, j) => {
          const el = flater[j];
          const synlig = j === i ? ny : j === i - 1 ? gammel : 0;
          settStil(el, "display", synlig > 0 || j === i ? "" : "none");
          settStil(overlegg[j], "display", synlig > 0 || j === i ? "contents" : "none");
          settStil(el, "opacity", synlig >= 1 ? "" : synlig.toFixed(3));
          settStil(el, "transform", j === i && overgang === "skyv" && ny < 1 ? `translateY(${((1 - ny) * 14).toFixed(2)}px)` : "none");
          if (j === i || (j === i - 1 && gammel > 0)) d.tegn(j === i ? t : Math.min(t, v.fra), tk);
        });
        // Kontekstpanelet: samtalen krymper mens panelet glir inn.
        const andel = panel.andel(t);
        settStil(visningsramme, "right", andel > 0 ? `${(andel * 320).toFixed(1)}px` : "0px");
        panel.tegn(t, tk);
        sidepanel?.tegn(t, tk);
        for (const d of dialoger) d.tegn(t, tk);
      },
    };
  },
  tekster: () => [],
};

registrer(leivVindu);
