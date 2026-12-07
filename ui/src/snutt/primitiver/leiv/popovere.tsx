/** @jsxRuntime automatic */
/* =====================================================================
   Popoverne i Leiv-vinduet:
   - modellvelgeren (ModellVelger.tsx): søk, Favoritter/Abonnement/API/Lokalt med én gruppe per tilbyder, og delen
     «Styrke» nederst (nivåene og bryteren «Ultracode» eller «Ultra»).
     Ankere: modellvelger, modellvelger.sok, modellvelger.del:<tittel>, modellvelger.gruppe:<tittel>, modellvelger.rad:<navn>,
     modellvelger.styrke, modellvelger.styrke:<nivå>, modellvelger.ultra.
   - plussmenyen (Komponist.tsx, [+]): Last opp filer, Fra arbeidsmappen, Ferdighet, Mappe, Full tilgang.
     Ankere: plussmeny, plussmeny.<opplasting|arbeidsmappe|ferdighet|mappe|fullTilgang>.
   - dialogen (Modal i Felles.tsx): «Gi Leiv full tilgang?», «Nytt prosjekt», en ferdighet med «Bruk», oppsett av en kobling.
     Ankere: <id>, <id>.lukk, <id>.felt:N, <id>.felt:N.info, <id>.valg:N.M, <id>.knapp:<tekst> (felt.tsx).
   Popoverne står i skrivefeltet til den aktive visningen. Dialogen legges over hele vinduet.
   ===================================================================== */
import type { Dialog, Modellvelger, Plussmeny, Sek, Styrkedel } from "../../format";
import { ULTRATEKST } from "../../styrke";
import { IkonFerdighet, IkonFil, IkonHake, IkonHoyre, IkonInfo, IkonKryss, IkonLas, IkonMappe, IkonOpplasting, IkonPluss, IkonSok, IkonStjerne } from "../../../komponenter/Ikoner";
import { markdownTilHtml } from "../../../markdown";
import { settAttributt, settKlasse, settStil, settTekst } from "../../stil";
import { clamp, kurve, seg } from "../../tid";
import { byggFelter, skrevet } from "./felt";
import { type Del, type El, type Lk, LabMerke, labForGruppe, labForModell, trykk } from "./felles";
import type { Popoverinfo } from "./skrivefelt";

/** Inn: skala 0,96 → 1 og ton (0,18 s) fra kanten mot knappen. Ut: ton 0,12 s. */
function popoverInnUt(el: El | null, t: Sek, fra: Sek, til: Sek, ned: boolean) {
  const inn = seg(t, fra, fra + 0.18);
  const ut = seg(t, til, til + 0.12);
  const synlig = t >= fra && ut < 1;
  settStil(el, "display", synlig ? "" : "none");
  if (!synlig) return;
  settStil(el, "opacity", (Math.min(kurve("ut", inn), 1 - ut)).toFixed(3));
  settStil(el, "transform-origin", ned ? "top" : "bottom");
  settStil(el, "transform", inn < 1 ? `scale(${(0.96 + 0.04 * kurve("ut", inn)).toFixed(4)})` : "none");
}

/* ---------- Delen «Styrke» i modellvelgeren ---------- */

/** Tiden fra klikket på et nivå eller bryteren til appen viser endringen. */
export const STYRKE_SVAR = 0.1;

/**
 * Det delen «Styrke» viser over tid: nivået som er markert og om bryteren er på. Fra `t + STYRKE_SVAR` for hver
 * hendelse. `tillegg` er teksten etter modellnavnet på knappen i skrivefeltet: «Ultracode»/«Ultra» når bryteren er på,
 * ellers nivået (som i appen, ModellVelger.tsx). Når «Ultra» (Codex) er på, er «Maks» markert og nivåene låst.
 */
export function styrkeForlop(st: Styrkedel): { t: Sek; niva?: string; ultra: boolean; tillegg?: string; last: boolean }[] {
  let niva: string | undefined = st.valgt;
  let ultra = st.ultra?.pa === true;
  const tilstand = (t: Sek) => {
    const last = ultra && st.ultra?.navn === "Ultra";
    const vist = last && st.nivaer.includes("Maks") ? "Maks" : niva;
    return { t, niva: vist, ultra, tillegg: ultra ? st.ultra?.navn : niva, last };
  };
  const ut = [tilstand(-Infinity)];
  for (const h of [...(st.hendelser ?? [])].sort((x, y) => x.t - y.t)) {
    if ("niva" in h) niva = h.niva;
    else ultra = h.ultra;
    ut.push(tilstand(h.t + STYRKE_SVAR));
  }
  return ut;
}
export const styrkeVed = (forlop: ReturnType<typeof styrkeForlop>, t: Sek) => [...forlop].reverse().find((x) => x.t <= t) ?? forlop[0];

/**
 * Høyden på delen i app-px (til rullingen i listen over), etter modellvelger.css: kant og polstring 20, overskriften 22,
 * nivåene 36 og mellomrom 8, og med bryteren 8 + 56 (bryteren og to linjer tekst).
 */
export const styrkeHoyde = (st: Styrkedel | undefined) => (!st ? 0 : 86 + (st.ultra ? 64 : 0));

/** Delen «Styrke» (ModellVelger.tsx, `.mv-styrke`): overskrift med ⓘ, nivåene i et segment og eventuelt bryteren. */
function byggStyrkedel(st: Styrkedel, lk: Lk, fra: Sek): Del {
  const { a } = lk;
  const knapper: Record<string, El | null> = {};
  let bryter: El | null = null;
  const forlop = styrkeForlop(st);
  const klikk = [...(st.hendelser ?? [])].sort((x, y) => x.t - y.t);
  const node = (
    <div {...a("modellvelger.styrke")} className="mv-styrke" role="group">
      <div className="mv-styrke-hode">
        <span className="mv-styrke-tittel">Styrke</span>
        <span className="info mv-styrke-info">
          <span className="info-knapp">
            <IkonInfo />
          </span>
        </span>
      </div>
      <div className="segment mv-styrke-valg">
        {st.nivaer.map((n) => (
          <span key={n} {...a(`modellvelger.styrke:${n}`, (el) => (knapper[n] = el))} className="sn-lv-segknapp" aria-pressed={n === st.valgt ? "true" : "false"}>
            {n}
          </span>
        ))}
      </div>
      {st.ultra && (
        <div className="mv-ultra">
          <span className="bryter-ramme">
            <span {...a("modellvelger.ultra", (el) => (bryter = el))} className={`bryter${st.ultra.pa ? " pa" : ""}`} />
            <span>{st.ultra.navn}</span>
          </span>
          <p className="mv-ultra-tekst">{ULTRATEKST}</p>
        </div>
      )}
    </div>
  );
  return {
    node,
    tegn(t) {
      const x = styrkeVed(forlop, t);
      for (const n of st.nivaer) settAttributt(knapper[n], "aria-pressed", n === x.niva ? "true" : "false");
      // «Ultra» er på: nivåene er låst på «Maks» (aria-disabled på hver knapp, som i appen).
      for (const n of st.nivaer) settAttributt(knapper[n], "aria-disabled", x.last ? "true" : null);
      settKlasse(bryter, "pa", x.ultra);
      // Trykket: knappen eller bryteren som klikkes, krymper litt (som et klikk i appen).
      for (const n of st.nivaer) trykk(knapper[n], t, [...klikk].reverse().find((h) => "niva" in h && h.niva === n && h.t <= t && h.t >= fra)?.t, 0.95);
      trykk(bryter, t, [...klikk].reverse().find((h) => "ultra" in h && h.t <= t && h.t >= fra)?.t, 0.92);
    },
  };
}

/* ---------- Modellvelgeren ---------- */
/** Høyden en popover har til rådighet i vinduet (som --pop-maks i appen): under feltet på forsiden, over feltet i samtalen. */
export function popoverPlass(lk: Lk, ned: boolean, brikker: boolean, ekstraTopp = 0): number {
  const forsideTopp = Math.max(96, lk.hoyde * 0.3 - 62) + ekstraTopp + 36 + 26 + 134 + (brikker ? 38 : 0) + 8;
  return ned ? Math.max(180, lk.hoyde - forsideTopp - 12) : Math.max(240, lk.hoyde - 190);
}

/** Plussmenyens naturlige høyde i app-px: fem valg à 36 px, skillelinjen, polstring og kant. */
export const PLUSSMENY_HOYDE = 5 * 36 + 4 + 9 + 12 + 2;

export function byggModellvelger(p: Modellvelger, lk: Lk, ned: boolean, brikker = false, ekstraTopp = 0): Del {
  const { a } = lk;
  let pop: El | null = null;
  let sokTekst: El | null = null;
  let sokPlass: El | null = null;
  let sokMarkor: El | null = null;
  let rulleflate: El | null = null;
  const rader: { navn: string; el: El | null }[] = [];
  const grupper: { el: El | null; rader: number[] }[] = [];
  const deltitler: (El | null)[] = [];
  const sett = new Set<string>();
  const sluttT = p.velg ? Math.min(p.til, p.velg.t + 0.12) : p.til;
  const hoyde = popoverPlass(lk, ned, brikker, ekstraTopp);
  const styrke = p.styrke ? byggStyrkedel(p.styrke, lk, p.t) : null;
  /** Ankerne i velgeren. To modellvelgere i samme visning har de samme navnene, og den som vises, eier dem. */
  let egne: [string, El][] | null = null;

  const node = (
    <div {...a("modellvelger", (el) => (pop = el))} className="popover kp-pop kp-modellpop mv-pop sn-lv-pop" style={{ display: "none", maxHeight: hoyde }}>
      <div className="mv-katalog">
        <div className="mv-sok" {...a("modellvelger.sok")}>
          <IkonSok str={16} />
          <span className="mv-sokefelt sn-lv-sokefelt">
            <span ref={(el) => void (sokTekst = el)} />
            <span className="sn-lv-markor" ref={(el) => void (sokMarkor = el)} />
            <span className="sn-lv-plassholder" ref={(el) => void (sokPlass = el)}>
              Søk etter modell
            </span>
          </span>
        </div>
        <div className="mv-rader">
          <div ref={(el) => void (rulleflate = el)}>
          {p.deler.map((d, di) => (
            <div key={di} className="mv-del" {...a(`modellvelger.del:${d.tittel}`)}>
              <div className="mv-deltittel" ref={(el) => void (deltitler[di] = el)}>
                {d.tittel}
              </div>
              {d.grupper.map((g, gi) => {
                const gruppe: { el: El | null; rader: number[] } = { el: null, rader: [] };
                grupper.push(gruppe);
                const favoritter = d.tittel === "Favoritter";
                return (
                  <div key={gi} className="mv-gruppe" ref={(el) => void (gruppe.el = el)}>
                    {!favoritter && (
                      <div className="mv-gruppehode" {...a(`modellvelger.gruppe:${g.tittel}`)}>
                        <span className="mv-gruppenavn">
                          <LabMerke lab={labForGruppe(g.tittel)} str={14} />
                          <span>{g.tittel}</span>
                        </span>
                      </div>
                    )}
                    {g.rader.map((r, ri) => {
                      const i = rader.length;
                      const forste = !sett.has(r.navn);
                      sett.add(r.navn);
                      const rad = { navn: r.navn, el: null as El | null };
                      rader.push(rad);
                      gruppe.rader.push(i);
                      const valgt = r.navn === p.valgt;
                      const props = forste ? a(`modellvelger.rad:${r.navn}`, (el) => (rad.el = el)) : { ref: (el: El | null) => void (rad.el = el) };
                      return (
                        <div key={ri} {...props} className={`mv-rad${valgt ? " valgt" : ""}${r.verktoy === false ? "" : ""}`}>
                          <LabMerke lab={labForModell(r.navn)} str={16} />
                          <span className="mv-navn">{r.navn}</span>
                          {favoritter && <span className="mv-hvor">{g.tittel}</span>}
                          <span className={`mv-stjerne${favoritter ? " pa" : ""}`}>
                            <IkonStjerne str={14} fill={favoritter ? "currentColor" : "none"} />
                          </span>
                          {valgt ? <IkonHake str={16} className="mv-hake" /> : <span className="mv-hake-plass" />}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          ))}
          </div>
        </div>
      </div>
      {styrke?.node}
      <div className="kp-pop-bunn">
        <span className="kp-menyvalg">
          <IkonPluss str={16} />
          <span>Legg til modell</span>
        </span>
      </div>
    </div>
  );

  const markert = [...(p.markert ?? [])].sort((x, y) => x.t - y.t);
  return {
    node,
    tegn(t, tk) {
      popoverInnUt(pop, t, p.t, sluttT, ned);
      if (t < p.t || t >= sluttT + 0.12) return;
      if (pop) {
        const rot: El = pop;
        egne ??= [rot, ...Array.from(rot.querySelectorAll<HTMLElement>("[data-anker]"))].map((el) => [el.getAttribute("data-anker") ?? "", el]);
        for (const [navn, el] of egne) if (navn) lk.bok.registrer(lk.visning, navn, el);
      }
      // Søk
      const s = skrevet(p.sok, t, lk.k.fro + 17);
      settTekst(sokTekst, s.tekst);
      settStil(sokPlass, "display", s.tekst ? "none" : "");
      settStil(sokMarkor, "opacity", (p.sok && t >= p.sok.t - 0.2 ? s.markor || t < p.sok.t : true) ? 1 : 0);
      const sok = s.tekst.trim().toLocaleLowerCase("nb");
      rader.forEach((r) => settStil(r.el, "display", !sok || r.navn.toLocaleLowerCase("nb").includes(sok) ? "" : "none"));
      grupper.forEach((g) => settStil(g.el, "display", !sok || g.rader.some((i) => rader[i].navn.toLocaleLowerCase("nb").includes(sok)) ? "" : "none"));
      deltitler.forEach((d) => settStil(d, "display", sok ? "none" : ""));
      // Aktiv rad: den valgte ved åpning, så markeringene, så raden som velges.
      let aktiv = sok ? (rader.find((r) => r.navn.toLocaleLowerCase("nb").includes(sok))?.navn ?? p.valgt) : p.valgt;
      for (const m of markert) if (m.t <= t) aktiv = m.rad;
      if (p.velg && t >= p.velg.t - 0.3) aktiv = p.velg.rad;
      const forste = rader.find((r) => r.navn === aktiv && r.el && (!sok || r.navn.toLocaleLowerCase("nb").includes(sok)));
      rader.forEach((r) => settKlasse(r.el, "aktiv", r === forste));
      // Den aktive raden rulles fram (som i appen). Høydene er appens: deltittel 29, gruppehode 30, rad 34 px.
      let y = 2;
      let aktivY = 0;
      p.deler.forEach((d, di) => {
        const synligeGrupper = d.grupper.filter((g) => g.rader.some((r) => !sok || r.navn.toLocaleLowerCase("nb").includes(sok)));
        if (!synligeGrupper.length) return;
        if (di > 0) y += 2;
        if (!sok) y += 29;
        for (const g of synligeGrupper) {
          if (d.tittel !== "Favoritter") y += 30;
          for (const r of g.rader) {
            if (sok && !r.navn.toLocaleLowerCase("nb").includes(sok)) continue;
            if (forste && r.navn === forste.navn && !aktivY) aktivY = y;
            y += 34;
          }
          y += 2;
        }
      });
      const synlig = hoyde - 44 - 47 - styrkeHoyde(p.styrke);
      // Med delen «Styrke» er listen kort: Da ruller den bare så langt at den aktive raden vises (scrollIntoView med
      // block: "nearest", som i appen), så overskriftene over blir stående når de får plass.
      const rull = p.styrke ? clamp(aktivY + 34 + 4 - synlig, 0, Math.max(0, y + 6 - synlig)) : clamp(aktivY + 17 - synlig / 2, 0, Math.max(0, y + 6 - synlig));
      settStil(rulleflate, "transform", rull > 0 ? `translateY(${(-rull).toFixed(1)}px)` : "none");
      // Trykket gjelder bare den aktive raden. De andre nullstilles hver gang, så et hopp bakover ikke lar en rad stå
      // trykket inn (raden som er aktiv, kan skifte med søket og markeringene).
      for (const r of rader) trykk(r.el, t, r === forste ? p.velg?.t : undefined, 0.97);
      styrke?.tegn(t, tk);
    },
  };
}

/* ---------- Plussmenyen ---------- */
const PLUSSVALG = ["opplasting", "arbeidsmappe", "ferdighet", "mappe", "fullTilgang"] as const;

export function byggPlussmeny(p: Plussmeny, lk: Lk, ned: boolean, mappe: string, brikker = false, ekstraTopp = 0): Del {
  const { a } = lk;
  let pop: El | null = null;
  const valg: Record<string, El | null> = {};
  const ref = (navn: string) => a(`plussmeny.${navn}`, (el) => (valg[navn] = el));
  // Menyen holder seg inne i vinduet. Får den ikke plass, sier vi fra i stedet for å klippe den stille.
  const plass = popoverPlass(lk, ned, brikker, ekstraTopp);
  if (PLUSSMENY_HOYDE > plass)
    lk.meld(
      `Plussmenyen får ikke plass ${ned ? "under feltet på forsiden" : "over feltet"} (${Math.round(plass)} av ${PLUSSMENY_HOYDE} app-px). ` +
        "Åpne den før brikkene legges i feltet, vis den i samtalen, eller gi vinduet mer høyde (mindre skala).",
    );
  const node = (
    <div {...a("plussmeny", (el) => (pop = el))} className="popover kp-pop kp-meny sn-lv-pop sn-lv-pluss" style={{ display: "none", maxHeight: plass, overflow: "hidden" }}>
      <span className="kp-menyvalg" {...ref("opplasting")}>
        <IkonOpplasting str={17} />
        <span>Last opp filer</span>
      </span>
      <span className="kp-menyvalg" {...ref("arbeidsmappe")}>
        <IkonFil str={17} />
        <span>Fra arbeidsmappen</span>
        <IkonHoyre str={15} className="kp-pil-hoyre" />
      </span>
      <span className="kp-menyvalg" {...ref("ferdighet")}>
        <IkonFerdighet str={17} />
        <span>Ferdighet</span>
        <IkonHoyre str={15} className="kp-pil-hoyre" />
      </span>
      <div className="meny-skille" />
      <span className="kp-menyvalg" {...ref("mappe")}>
        <IkonMappe str={17} />
        <span>Mappe</span>
        <span className="kp-menyvalg-verdi">{mappe}</span>
      </span>
      <span className="kp-menyvalg" {...ref("fullTilgang")}>
        <IkonLas str={17} />
        <span>Full tilgang</span>
        <span className="bryter" />
      </span>
    </div>
  );
  const markert = [...(p.markert ?? [])].sort((x, y) => x.t - y.t);
  return {
    node,
    tegn(t) {
      popoverInnUt(pop, t, p.t, p.til, ned);
      let aktiv: string | undefined;
      for (const m of markert) if (m.t <= t) aktiv = m.valg;
      for (const v of PLUSSVALG) settKlasse(valg[v], "sn-svev", v === aktiv);
    },
  };
}

/* ---------- Dialogen ---------- */
export function byggDialog(d: Dialog, lk: Lk, nr: number): Del {
  const id = d.id ?? (nr === 0 ? "dialog" : `dialog${nr + 1}`);
  const a = lk.a;
  let slor: El | null = null;
  let modal: El | null = null;
  let lukk: El | null = null;
  const lukkes = d.trykk ? d.trykk.t + 0.25 : d.til;
  const felter = byggFelter(d.felt ?? [], d.knapper, lk, {
    prefiks: id,
    stil: "dialog",
    fro: lk.k.fro,
    trykk: d.trykk,
    fare: d.fare,
    klikk: lk.k.klikk?.() ?? [],
  });
  // Klikk på X lukker dialogen (ankeret «<id>.lukk»).
  const lukkKlikk = (lk.k.klikk?.() ?? []).find((x) => x.mal === `${id}.lukk` && x.t >= d.t)?.t;

  const node = (
    <div className="sn-lv-dialogflate" style={{ display: "none" }} ref={(el) => void (slor = el)}>
      <div className="sn-lv-slor" />
      <div {...a(id, (el) => (modal = el))} className="modal sn-lv-modal" style={{ width: d.fare ? 440 : 520 }}>
        <div className="modal-hode">
          <h3>{d.tittel}</h3>
          <span className="knapp tekst ikonknapp liten modal-lukk" {...a(`${id}.lukk`, (el) => (lukk = el))}>
            <IkonKryss />
          </span>
        </div>
        {/* data-sn-flyt: får ikke feltene plass i vinduet, sier kontaktarket fra (i stedet for å klippe stille). */}
        <div className="modal-kropp" data-sn-flyt="">
          <div className={d.punkter ? "kp-fulltilgang" : undefined}>
            {d.tekst && <p className="sn-lv-dialogtekst">{d.tekst}</p>}
            {d.punkter && (
              <ul>
                {d.punkter.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            )}
          </div>
          {d.innhold && (
            <div className="sn-lv-dialoginnhold markdown">
              <div dangerouslySetInnerHTML={{ __html: markdownTilHtml(d.innhold) }} />
            </div>
          )}
          {felter.felt}
          {d.fot && <p className="fe-kilder sn-lv-dialogfot">{d.fot}</p>}
        </div>
        <div className="modal-fot">{felter.knapper}</div>
      </div>
    </div>
  );

  return {
    node,
    tegn(t) {
      // Sløret tones inn (0,2 s), dialogen løftes som .modal (skala 0,965 → 1 og ton, 0,28 s «ut»). Ut: ton 0,18 s.
      const slutt = lukkKlikk !== undefined ? Math.min(lukkes, lukkKlikk + 0.25) : lukkes;
      const inn = d.t <= 0 ? 1 : seg(t, d.t, d.t + 0.28);
      const ut = seg(t, slutt, slutt + 0.18);
      const synlig = t >= d.t && ut < 1;
      settStil(slor, "display", synlig ? "" : "none");
      if (!synlig) return;
      settStil(slor, "opacity", Math.min(d.t <= 0 ? 1 : clamp((t - d.t) / 0.2), 1 - ut).toFixed(3));
      settStil(modal, "transform", inn < 1 ? `scale(${(0.965 + 0.035 * kurve("ut", inn)).toFixed(4)})` : "none");
      settStil(modal, "opacity", inn < 1 ? kurve("ut", inn).toFixed(3) : "");
      trykk(lukk, t, lukkKlikk);
      felter.tegn(t);
    },
  };
}

/** Lager popoverne til skrivefeltet i én visning (modellvelger og plussmeny i tidsrommet). */
export function popovereForFelt(alle: { type: string; t: Sek; til: Sek }[], lk: Lk, info: Popoverinfo, fra: Sek, til: Sek): Del[] {
  const ut: Del[] = [];
  for (const p of alle) {
    if (p.til <= fra || p.t >= til) continue;
    const brikker = info.brikkerVed(p.t + 0.2);
    if (p.type === "modellvelger") ut.push(byggModellvelger(p as Modellvelger, lk, info.ned, brikker, info.ekstraTopp));
    if (p.type === "plussmeny") ut.push(byggPlussmeny(p as Plussmeny, lk, info.ned, info.mappe, brikker, info.ekstraTopp));
  }
  return ut;
}
