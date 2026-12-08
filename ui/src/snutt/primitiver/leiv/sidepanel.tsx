/** @jsxRuntime automatic */
/* =====================================================================
   Sidepanelet (App.tsx): logo, Ny samtale, menyen, Prosjekter, Samtaler, Planlagte kjøringer og Innstillinger.
   Ankere: sidepanel.<menypunkt>, sidepanel.nyttProsjekt (+ ved «Prosjekter»), sidepanel.prosjekt:<navn>,
   sidepanel.samtale:N og sidepanel.planlagt:N. N teller radene som vises ved tidspunktet: når en ny samtale
   dukker opp øverst, flytter ankerne seg med, slik at samtale:0 alltid er den øverste synlige.
   ===================================================================== */
import type { ReactNode } from "react";
import type { Menypunkt, Radstatus, Sek, Sidepanel } from "../../format";
import { IkonFerdighet, IkonInfo, IkonInnstillinger, IkonKalender, IkonKobling, IkonKurs, IkonLov, IkonMappe, IkonPil2, IkonPluss, IkonSidepanel, IkonSok, IkonVask } from "../../../komponenter/Ikoner";
import { settAttributt, settKlasse, settStil } from "../../stil";
import { kurve, seg } from "../../tid";
import { type Del, type El, type Lk, Logo, Ordmerke, spinn } from "./felles";

/** Menyen i samme rekkefølge som appen (App.tsx, MENY). */
export const MENY: { punkt: Menypunkt; tekst: string; ikon: ReactNode }[] = [
  { punkt: "sok", tekst: "Søk", ikon: <IkonSok /> },
  { punkt: "planlagt", tekst: "Planlagt", ikon: <IkonKalender /> },
  { punkt: "koblinger", tekst: "Koblinger", ikon: <IkonKobling /> },
  { punkt: "ferdigheter", tekst: "Ferdigheter", ikon: <IkonFerdighet /> },
  { punkt: "lovsok", tekst: "Lovsøk", ikon: <IkonLov /> },
  { punkt: "sprakvask", tekst: "Språkvask", ikon: <IkonVask /> },
  { punkt: "laer", tekst: "Lær å bruke Leiv", ikon: <IkonKurs /> },
  { punkt: "om", tekst: "Om Leiv", ikon: <IkonInfo /> },
];

export function byggSidepanel(sp: Sidepanel, lk: Lk, aktivVed: (t: Sek) => string | undefined): Del {
  const { a } = lk;
  const rader = new Map<string, El | null>();
  const husk = (navn: string) => (el: El | null) => void rader.set(navn, el);
  const prosjekter = (sp.prosjekter ?? []).map((p) => (typeof p === "string" ? { navn: p, t: undefined as Sek | undefined, status: undefined } : p));
  const samtaler = sp.samtaler ?? [];
  // Planlagte kjøringer som rader (gruppen står åpen), eller bare overskriften (true).
  const planlagte = Array.isArray(sp.planlagte) ? sp.planlagte : [];
  const nye = new Map<string, Sek>();
  prosjekter.forEach((p) => p.t !== undefined && nye.set(`prosjekt:${p.navn}`, p.t));
  samtaler.forEach((s, i) => s.t !== undefined && nye.set(`rad-samtale:${i}`, s.t));
  planlagte.forEach((s, i) => s.t !== undefined && nye.set(`rad-planlagt:${i}`, s.t));
  const spinnere: (El | null)[] = [];
  /** Status over tid (Radstatus som liste): prikken og spinneren vises bare i sine tidsrom. */
  const statusOverTid: { status: Exclude<Radstatus, string>; prikk: El | null; spinner: El | null }[] = [];
  const statusNoder = (status: Radstatus | undefined) => {
    if (status === "venter") return <span className="prikk rod" />;
    if (status === "arbeider") return <span className="spinner" ref={(el) => void spinnere.push(el)} />;
    if (!Array.isArray(status)) return null;
    const x = { status, prikk: null as El | null, spinner: null as El | null };
    statusOverTid.push(x);
    return (
      <>
        <span className="prikk rod" ref={(el) => void (x.prikk = el)} style={{ display: "none" }} />
        <span className="spinner" ref={(el) => void ((x.spinner = el), spinnere.push(el))} style={{ display: "none" }} />
      </>
    );
  };
  // En gruppe der alle radene kommer senere, står skjult til den første raden kommer (ingen tom overskrift).
  const forste = (rader: { t?: Sek }[]) => (rader.length && rader.every((r) => r.t !== undefined) ? Math.min(...rader.map((r) => r.t!)) : -Infinity);
  const grupper: { el: El | null; fra: Sek }[] = [
    { el: null, fra: forste(samtaler) },
    { el: null, fra: forste(planlagte) },
  ];
  const gruppeRef = (i: number) => (el: El | null) => void (grupper[i].el = el);
  const skjultFra = (i: number) => (grupper[i].fra > -Infinity ? { display: "none" as const } : undefined);
  /** Radene i listene (indeks i lista → node), til ankerne som teller synlige rader. */
  const listerader: Record<"samtale" | "planlagt", (El | null)[]> = { samtale: [], planlagt: [] };
  const listetider: Record<"samtale" | "planlagt", (Sek | undefined)[]> = { samtale: samtaler.map((s) => s.t), planlagt: planlagte.map((s) => s.t) };
  /** Rekkefølgen ankerne pekte på sist (rad nr. i lista per synlig plass), så de bare registreres på nytt ved endring. */
  const sisteOrden: Record<string, string> = {};
  const radRef = (art: "samtale" | "planlagt", i: number) => (el: El | null) => {
    listerader[art][i] = el;
    rader.set(`rad-${art}:${i}`, el);
    // Før første tegning: ankeret peker på raden med samme plass i lista.
    lk.k.anker(`sidepanel.${art}:${i}`, el);
  };

  const node = (
    <aside className="sidepanel">
      <div className="sidepanel-topp">
        <span className="merke">
          <Logo str={30} />
          <span className="merke-navn">
            <Ordmerke hoyde={22} />
          </span>
        </span>
        <span className="knapp tekst ikonknapp liten sammenslaa">
          <IkonSidepanel />
        </span>
      </div>
      <nav className="meny-hoved">
        <span {...a("sidepanel.ny", husk("ny"))} className="menypunkt ny">
          <span className="pluss-sirkel">
            <IkonPluss />
          </span>
          <span className="tekst">Ny samtale</span>
        </span>
        {MENY.map((m) => (
          <span key={m.punkt} {...a(`sidepanel.${m.punkt}`, husk(m.punkt))} className="menypunkt">
            {m.ikon}
            <span className="tekst">{m.tekst}</span>
          </span>
        ))}
      </nav>
      <div className="sidepanel-lister">
        <section className="liste-seksjon" data-sn-gruppe="">
          <div className="liste-hode">
            <h2>Prosjekter</h2>
            <span className="knapp tekst ikonknapp liten" {...a("sidepanel.nyttProsjekt")}>
              <IkonPluss />
            </span>
          </div>
          {prosjekter.map((p) => (
            <span key={p.navn} {...a(`sidepanel.prosjekt:${p.navn}`, husk(`prosjekt:${p.navn}`))} className="listepunkt" data-sn-rad="">
              <IkonMappe />
              <span className="tekst">{p.navn}</span>
              {/* Som i appen (App.tsx): rød prikk når en samtale i prosjektet venter, spinner mens en arbeider. */}
              {statusNoder(p.status)}
            </span>
          ))}
        </section>
        {samtaler.length > 0 && (
          <section className="liste-seksjon" data-sn-gruppe="" ref={gruppeRef(0)} style={skjultFra(0)}>
            <div className="liste-hode">
              <h2>Samtaler</h2>
            </div>
            {samtaler.map((s, i) => (
              <span key={i} data-anker={`sidepanel.samtale:${i}`} ref={radRef("samtale", i)} className="listepunkt samtalepunkt" data-sn-rad="">
                <span className="tekst">{s.tittel}</span>
                {statusNoder(s.status)}
              </span>
            ))}
          </section>
        )}
        {sp.planlagte && (
          <section className="liste-seksjon" data-sn-gruppe="" ref={gruppeRef(1)} style={skjultFra(1)}>
            <div className="liste-hode">
              <h2>
                <span className={`liste-fold${planlagte.length ? " apen" : ""}`} {...a("sidepanel.planlagte")}>
                  Planlagte kjøringer
                  <IkonPil2 className="ikon" />
                </span>
              </h2>
            </div>
            {planlagte.length > 0 && (
              <div>
                {planlagte.map((s, i) => (
                  <span key={i} data-anker={`sidepanel.planlagt:${i}`} ref={radRef("planlagt", i)} className="listepunkt samtalepunkt" data-sn-rad="">
                    <span className="tekst">{s.tittel}</span>
                  </span>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
      <div className="sidepanel-bunn">
        <span {...a("sidepanel.innstillinger", husk("innstillinger"))} className="menypunkt">
          <IkonInnstillinger />
          <span className="tekst">Innstillinger</span>
          <span className={`prikk ${sp.borealis === false ? "av" : "nordlys"} borealis-prikk`} />
        </span>
      </div>
    </aside>
  );

  return {
    node,
    tegn(t) {
      // Samtale:N og planlagt:N teller radene som vises nå. Rader som ikke er kommet ennå, får plassene etter.
      const orden: Record<string, number[]> = {};
      for (const art of ["samtale", "planlagt"] as const) {
        const tider = listetider[art];
        const synlige = tider.map((x, i) => ({ x, i })).filter((r) => r.x === undefined || t >= r.x).map((r) => r.i);
        const resten = tider.map((_, i) => i).filter((i) => !synlige.includes(i));
        const rekke = [...synlige, ...resten];
        orden[art] = rekke;
        const nokkel = rekke.join(",");
        if (sisteOrden[art] === nokkel) continue;
        sisteOrden[art] = nokkel;
        rekke.forEach((i, plass) => {
          const el = listerader[art][i];
          lk.k.anker(`sidepanel.${art}:${plass}`, el);
          settAttributt(el, "data-anker", `sidepanel.${art}:${plass}`);
        });
      }
      // Valgt rad: «samtale:N» og «planlagt:N» gjelder den synlige plassen.
      const aktivInn = aktivVed(t);
      const m = aktivInn ? /^(samtale|planlagt):(\d+)$/.exec(aktivInn) : null;
      const aktiv = m ? `rad-${m[1]}:${orden[m[1]]?.[Number(m[2])] ?? -1}` : aktivInn;
      for (const [navn, el] of rader) settKlasse(el, "aktiv", navn === aktiv);
      // Nye prosjekter og samtaler glir inn (høyden vokser, 0,3 s).
      for (const [navn, fra] of nye) {
        const el = rader.get(navn);
        const p = seg(t, fra, fra + 0.3);
        settStil(el, "display", p > 0 ? "" : "none");
        settStil(el, "height", p < 1 ? `${(kurve("ut", p) * 32).toFixed(1)}px` : "");
        settStil(el, "opacity", p < 1 ? kurve("ut", p).toFixed(3) : "");
        settStil(el, "overflow", p < 1 ? "hidden" : "");
      }
      for (const x of statusOverTid) {
        const na = [...x.status].reverse().find((s) => t >= s.t && t < (s.til ?? Infinity))?.verdi;
        settStil(x.prikk, "display", na === "venter" ? "" : "none");
        settStil(x.spinner, "display", na === "arbeider" ? "" : "none");
      }
      for (const s of spinnere) settStil(s, "transform", spinn(t));
      for (const g of grupper) if (g.fra > -Infinity) settStil(g.el, "display", t >= g.fra ? "" : "none");
    },
  };
}
