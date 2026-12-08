/** @jsxRuntime automatic */
/* =====================================================================
   Felt og knapper i dialoger og på siden «Nytt prosjekt».
   - Felt: tekst, tekstomrade, mappe, valg, kode og status. Hvert felt kan komme (`t`) og gå (`til`).
     Et tekstfelt med `tips` får ⓘ (InfoKnapp). Klikker pekeren på ⓘ, vises tipset til neste klikk.
     `kode.kopiert` gir «✓ Kopiert» i 1,5 s på knappen (KopierKnapp i appen).
   - Knapper: tekst eller { tekst, t, til, primar, fare }. Den siste synlige er primærknappen, med mindre en knapp
     har `primar`.
   Ankere (med prefikset, for eksempel «dialog» eller «ny»): <prefiks>.felt:N, <prefiks>.felt:N.info,
   <prefiks>.valg:N.M, <prefiks>.knapp:<tekst>.
   ===================================================================== */
import type { ReactNode } from "react";
import type { Dialogfelt, Dialogknapp, Sek } from "../../format";
import { IkonHake, IkonInfo, IkonKopier, IkonMappe } from "../../../komponenter/Ikoner";
import { settKlasse, settStil, settTekst } from "../../stil";
import { clamp, markorSynlig, skrivetider, tegnSkrevet } from "../../tid";
import { type El, type Lk, spinn, trykk } from "./felles";

const UENDELIG = 1e9;

/** Skrevet tekst i et felt ved t (med markør). */
export function skrevet(skriv: { t: Sek; tekst: string; fart?: number } | undefined, t: Sek, fro: number): { tekst: string; markor: boolean } {
  if (!skriv || t < skriv.t) return { tekst: "", markor: false };
  const tider = skrivetider(skriv.tekst, skriv.fart, fro);
  const n = tegnSkrevet(tider, t - skriv.t);
  const siste = skriv.t + (tider[Math.max(0, n - 1)] ?? 0);
  return { tekst: Array.from(skriv.tekst).slice(0, n).join(""), markor: markorSynlig(t - siste) };
}

/** Synlighet 0–1 for noe som kommer ved `fra` og går ved `til` (ton 0,2 s inn, 0,15 s ut). */
export function overTid(t: Sek, fra: Sek | undefined, til: Sek | undefined): number {
  const a = fra === undefined ? 1 : clamp((t - fra) / 0.2);
  const b = til === undefined ? 1 : clamp(1 - (t - til) / 0.15);
  if (fra !== undefined && t < fra) return 0;
  if (til !== undefined && t >= til + 0.15) return 0;
  return Math.min(a, b);
}
function vis(el: El | null, v: number) {
  settStil(el, "display", v > 0 ? "" : "none");
  settStil(el, "opacity", v >= 1 ? "" : v.toFixed(3));
}

export interface Feltvalg {
  /** «dialog» eller «ny»: ankerne blir <prefiks>.felt:N. */
  prefiks: string;
  /** «dialog» = appens Modal (sn-lv-*), «side» = siden «Nytt prosjekt» (pr-*). */
  stil: "dialog" | "side";
  /** Frø til skrivingen. */
  fro: number;
  /** Knappen som trykkes, og når (dialogens `trykk`). Markøren i feltene slukkes da. */
  trykk?: { t: Sek; knapp: string };
  /** Klikkene i scenen (scenetid), med ankeret relativt til elementet. Til tipsboblene. */
  klikk: { t: Sek; mal: string | null }[];
}

export interface ByggetFelter {
  felt: ReactNode[];
  /** Knappene i rekkefølge (til modal-fot eller pr-skjema-knapper). */
  knapper: ReactNode[];
  tegn(t: Sek): void;
}

/** Normaliserer knappene: tekst → { tekst }. */
export const somKnapper = (k: (string | Dialogknapp)[]): Dialogknapp[] => k.map((x) => (typeof x === "string" ? { tekst: x } : x));

/** Primærknappen ved t: den med `primar`, ellers den siste synlige. */
export function primarVed(knapper: Dialogknapp[], t: Sek): string | undefined {
  const synlige = knapper.filter((k) => (k.t === undefined || t >= k.t) && (k.til === undefined || t < k.til));
  const eksplisitt = synlige.find((k) => k.primar);
  if (eksplisitt) return eksplisitt.tekst;
  if (knapper.some((k) => k.primar !== undefined)) return synlige.filter((k) => k.primar !== false).at(-1)?.tekst;
  return synlige.at(-1)?.tekst;
}

export function byggFelter(felt: Dialogfelt[], knapperInn: (string | Dialogknapp)[], lk: Lk, v: Feltvalg & { fare?: boolean }): ByggetFelter {
  const { a } = lk;
  const p = v.prefiks;
  const side = v.stil === "side";
  const etikettKlasse = side ? "pr-etikett" : "sn-lv-etikett";
  const knapper = somKnapper(knapperInn);
  const knappEl: Record<string, El | null> = {};
  const feltEl: (El | null)[] = [];
  const skrivefelt: { el: El | null; markor: El | null; plass: El | null; skriv?: { t: Sek; tekst: string; fart?: number }; fra: string; n: number }[] = [];
  const valgrader: { el: El | null; i: number; tider: { t: Sek; indeks: number }[] | number }[] = [];
  const statuser: { el: El | null; spinner: El | null; t?: Sek; til?: Sek; n: number }[] = [];
  const bobler: { el: El | null; knapp: El | null; navn: string }[] = [];
  const kopier: { el: El | null; ikon: El | null; hake: El | null; tekst: El | null; navn: string; kopiert: Sek }[] = [];

  const Info = ({ n, tips }: { n: number; tips: string }) => {
    const b = { el: null as El | null, knapp: null as El | null, navn: `${p}.felt:${n}.info` };
    bobler.push(b);
    return (
      <span className={`info sn-lv-info${side ? " pr-info" : ""}`}>
        <span className="info-knapp" {...a(b.navn, (el) => (b.knapp = el))}>
          <IkonInfo />
        </span>
        <span className="info-boble" ref={(el) => void (b.el = el)} style={{ display: "none" }}>
          {tips}
        </span>
      </span>
    );
  };

  const noder = felt.map((f, n) => {
    const rot = (el: El | null) => void (feltEl[n] = el);
    const stil = f.t !== undefined ? { display: "none" as const } : undefined;
    if (f.type === "tekst" || f.type === "tekstomrade") {
      const x: (typeof skrivefelt)[number] = { el: null, markor: null, plass: null, skriv: f.skriv, fra: f.verdi ?? "", n };
      skrivefelt.push(x);
      const etikett = f.tips ? (
        <div className={side ? "pr-etikett-rad" : "sn-lv-etikettrad"}>
          <label className={etikettKlasse}>{f.etikett}</label>
          <Info n={n} tips={f.tips} />
        </div>
      ) : (
        <label className={etikettKlasse}>{f.etikett}</label>
      );
      return (
        <div key={n} className={side ? "sn-lv-prfelt-gruppe" : "felt-gruppe"} ref={rot} style={stil}>
          {etikett}
          <span {...a(`${p}.felt:${n}`)} className={`felt sn-lv-dfelt${f.type === "tekstomrade" ? ` omrade${side ? " pr-instruks-felt" : ""}` : ""}`}>
            <span ref={(el) => void (x.el = el)}>{f.verdi ?? ""}</span>
            <span className="sn-lv-markor" ref={(el) => void (x.markor = el)} style={{ display: "none" }} />
            {f.plassholder && !f.verdi && (
              <span className="sn-lv-plassholder" ref={(el) => void (x.plass = el)}>
                {f.plassholder}
              </span>
            )}
          </span>
        </div>
      );
    }
    if (f.type === "mappe") {
      if (side) {
        // Som NyttProsjekt: knappen .pr-mappevalg med sti og «Bytt».
        return (
          <div key={n} className="sn-lv-prfelt-gruppe" ref={rot} style={stil}>
            <span className="pr-etikett">{f.etikett}</span>
            <span className="pr-mappevalg" {...a(`${p}.felt:${n}`)}>
              <IkonMappe />
              <span className="pr-mappevalg-sti">{f.sti}</span>
              <span className="pr-mappevalg-bytt" {...a(`${p}.knapp:${f.knapp ?? "Bytt"}`, (el) => (knappEl[f.knapp ?? "Bytt"] = el))}>
                {f.knapp ?? "Bytt"}
              </span>
            </span>
          </div>
        );
      }
      return (
        <div key={n} className="felt-gruppe" ref={rot} style={stil}>
          <label className={etikettKlasse}>{f.etikett}</label>
          <span className="sn-lv-mapperad" {...a(`${p}.felt:${n}`)}>
            <span className="felt sn-lv-dfelt mono">
              <IkonMappe str={16} className="ikon" /> {f.sti}
            </span>
            <span className="knapp" {...a(`${p}.knapp:${f.knapp ?? "Velg"}`, (el) => (knappEl[f.knapp ?? "Velg"] = el))}>
              {f.knapp ?? "Velg"}
            </span>
          </span>
        </div>
      );
    }
    if (f.type === "valg") {
      return (
        <div key={n} className={side ? "sn-lv-prfelt-gruppe" : "felt-gruppe"} {...a(`${p}.felt:${n}`, rot)} style={stil}>
          <label className={etikettKlasse}>{f.etikett}</label>
          <div className="sn-lv-valgliste">
            {f.valg.map((x, i) => {
              const rad: (typeof valgrader)[number] = { el: null, i, tider: f.valgt };
              valgrader.push(rad);
              return (
                <span key={i} {...a(`${p}.valg:${n}.${i}`, (el) => (rad.el = el))} className="sn-lv-valg">
                  <span className="sn-lv-radio" />
                  <span>
                    <strong>{x.navn}</strong>
                    {x.forklaring && <small>{x.forklaring}</small>}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      );
    }
    if (f.type === "kode") {
      const k = { el: null as El | null, ikon: null as El | null, hake: null as El | null, tekst: null as El | null, navn: f.knapp ?? "", kopiert: f.kopiert ?? UENDELIG };
      if (f.knapp && f.kopiert !== undefined) kopier.push(k);
      return (
        <div key={n} className={side ? "sn-lv-prfelt-gruppe" : "felt-gruppe"} ref={rot} style={stil}>
          <label className={etikettKlasse}>{f.etikett}</label>
          <span className="sn-lv-koderad" {...a(`${p}.felt:${n}`)}>
            <span className="sn-lv-kode">{f.kode}</span>
            {f.knapp && (
              <span className="knapp tekst liten kopier-knapp" {...a(`${p}.knapp:${f.knapp}`, (el) => ((knappEl[f.knapp!] = el), (k.el = el)))}>
                {f.kopiert !== undefined && (
                  <>
                    <span ref={(el) => void (k.ikon = el)} style={{ display: "contents" }}>
                      <IkonKopier str={15} />
                    </span>
                    <span ref={(el) => void (k.hake = el)} style={{ display: "none" }}>
                      <IkonHake str={15} />
                    </span>
                  </>
                )}
                <span className="sn-lv-fast">
                  <span ref={(el) => void (k.tekst = el)}>{f.knapp}</span>
                  {f.kopiert !== undefined && <span className="sn-lv-fast-maal">{f.knapp.length >= "Kopiert".length ? f.knapp : "Kopiert"}</span>}
                </span>
              </span>
            )}
          </span>
        </div>
      );
    }
    if (f.type !== "status") return null;
    const st: (typeof statuser)[number] = { el: null, spinner: null, t: f.t, til: f.til, n };
    statuser.push(st);
    return (
      <p key={n} className={`sn-lv-status${f.ok ? " ok" : ""}`} {...a(`${p}.felt:${n}`, (el) => ((st.el = el), (feltEl[n] = el)))} style={stil}>
        {f.ok ? <IkonHake str={15} /> : <span className="spinner" ref={(el) => void (st.spinner = el)} />}
        {f.tekst}
      </p>
    );
  });

  // Klassen ved start (knappene uten t). tegn() setter den på nytt når knapper kommer og går.
  const forstePrimar = primarVed(knapper, -UENDELIG + 1);
  const knappnoder = knapper.map((k) => (
    <span
      key={k.tekst}
      {...a(`${p}.knapp:${k.tekst}`, (el) => (knappEl[k.tekst] = el))}
      className={`knapp ${k.tekst === forstePrimar ? ((k.fare ?? v.fare) ? "fare" : "primar") : "tekst"}`}
      style={k.t !== undefined ? { display: "none" } : undefined}
    >
      {k.tekst}
    </span>
  ));

  // Klikkene som lukker en åpen tipsboble: alle klikk etter at den ble åpnet.
  const klikk = [...v.klikk].sort((x, y) => x.t - y.t);
  const bobleTid = (navn: string, t: Sek): boolean => {
    let apen = false;
    for (const k of klikk) {
      if (k.t > t) break;
      apen = k.mal === navn ? !apen : false;
    }
    return apen;
  };

  return {
    felt: noder,
    knapper: knappnoder,
    tegn(t) {
      // Felt som kommer og går (statusene erstatter hverandre: en ny status med t skjuler den forrige).
      felt.forEach((f, n) => {
        if (f.type === "status") return;
        if (f.t === undefined && f.til === undefined) return;
        vis(feltEl[n], overTid(t, f.t, f.til));
      });
      statuser.forEach((s, i) => {
        const neste = statuser.slice(i + 1).find((x) => x.t !== undefined)?.t;
        const slutt = s.til !== undefined ? Math.min(s.til, neste ?? UENDELIG) : neste;
        const synlig = (s.t === undefined || t >= s.t) && (slutt === undefined || t < slutt);
        settStil(s.el, "display", synlig ? "" : "none");
        settStil(s.spinner, "transform", spinn(t));
      });
      // Felt som skrives (18 tegn/s)
      skrivefelt.forEach((f, i) => {
        if (!f.skriv) return;
        const s = skrevet(f.skriv, t, v.fro + 31 * (i + 1));
        settTekst(f.el, f.fra + s.tekst);
        settStil(f.plass, "display", f.fra || s.tekst ? "none" : "");
        settStil(f.markor, "display", t >= f.skriv.t - 0.3 && (!v.trykk || t < v.trykk.t) && !skrivefelt.some((g) => g.skriv && g.skriv.t > (f.skriv?.t ?? 0) && t >= g.skriv.t - 0.3) ? "" : "none");
        settStil(f.markor, "opacity", t < f.skriv.t || s.markor ? 1 : 0);
      });
      for (const r of valgrader) {
        let valgt = typeof r.tider === "number" ? r.tider : 0;
        if (typeof r.tider !== "number") for (const x of r.tider) if (x.t <= t) valgt = x.indeks;
        settKlasse(r.el, "valgt", r.i === valgt);
      }
      // Tipsboblene (ⓘ): åpne fra klikket til neste klikk.
      for (const b of bobler) {
        const apen = bobleTid(b.navn, t);
        settStil(b.el, "display", apen ? "" : "none");
        settKlasse(b.knapp, "sn-apen", apen);
      }
      // «Kopier koden» → «✓ Kopiert» i 1,5 s.
      for (const k of kopier) {
        const kopiert = t >= k.kopiert && t < k.kopiert + 1.5;
        settStil(k.ikon, "display", kopiert ? "none" : "contents");
        settStil(k.hake, "display", kopiert ? "contents" : "none");
        settTekst(k.tekst, kopiert ? "Kopiert" : k.navn);
        settKlasse(k.el, "kopiert", kopiert);
        trykk(k.el, t, k.kopiert < UENDELIG ? k.kopiert : undefined);
      }
      // Knappene: kommer og går, primærknappen er den siste synlige (eller den med `primar`).
      const primar = primarVed(knapper, t);
      for (const k of knapper) {
        const el = knappEl[k.tekst];
        if (k.t !== undefined || k.til !== undefined) vis(el, overTid(t, k.t, k.til));
        const erPrimar = k.tekst === primar;
        const fare = erPrimar && (k.fare ?? v.fare ?? false);
        settKlasse(el, "primar", erPrimar && !fare);
        settKlasse(el, "fare", fare);
        settKlasse(el, "tekst", !erPrimar);
      }
      // Knappen som trykkes
      for (const [navn, el] of Object.entries(knappEl)) {
        if (kopier.some((k) => k.navn === navn)) continue;
        const valgt = v.trykk?.knapp === navn;
        settKlasse(el, "sn-svev", valgt && t >= v.trykk!.t - 0.3 && t < v.trykk!.t + 0.12);
        trykk(el, t, valgt ? v.trykk!.t : undefined);
      }
    },
  };
}
