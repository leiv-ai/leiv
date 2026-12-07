/** @jsxRuntime automatic */
/* =====================================================================
   Sidene i Leiv-vinduet: Lovsøk, Språkvask, Planlagt, Koblinger, Ferdigheter og prosjektet.
   Samme klasser og ord som sider/Lovsok.tsx, Sprakvask.tsx, Planlagt.tsx, Koblinger.tsx, Ferdigheter.tsx og Prosjekt.tsx.

   Ankere:
   - Lovsøk: sok, sok.knapp, treff:N, treff:N.merknad, paragraf, paragraf.ledd:N, paragraf.uthev:N, paragraf.kopier, paragraf.lovdata
   - Språkvask: malform:bokmal, malform:nynorsk, stil:<klarsprak|formell|uformell>, for, vask, etter, kontroll, kopier
   - Planlagt: ny («Ny oppgave»), eksempel:N, oppgave:N, oppgave:N.kjor, skjema.navn, skjema.oppdrag, skjema.tidsplan,
     skjema.forhandsvisning, skjema.modell, skjema.mappe, skjema.tilgang:<les|filer|full>, skjema.varsle, skjema.kjorHvisAv,
     skjema.verktoy, skjema.lagre, skjema.kjorNaa, kjoring:N, kjoring:N.apne
   - Koblinger: kategori:<tittel>, kobling:<navn>, kobling:<navn>.status, tilkoblet:<navn>, tilkoblet:<navn>.regel,
     tilkoblet:<navn>.meny
   - Ferdigheter: sok, kategori:<id>, ferdighet:<tittel>, ferdighet:<tittel>.egen
   - Prosjekt: prosjekt.ny (feltet), prosjekt.send, prosjekt.instrukser, prosjekt.samtale:N.
     «Nytt prosjekt»: ny.felt:N, ny.felt:N.info, ny.knapp:<tekst>
   ===================================================================== */
import type { ReactNode } from "react";
import type { FerdigheterSide, KoblingerSide, LovsokSide, PlanlagtSide, Planskjema, ProsjektSide, Sek, Skrivehendelse, SprakvaskSide, Visning } from "../../format";
import {
  IkonAdvarsel, IkonChip, IkonDatabase, IkonEpost, IkonFerdighet, IkonFil, IkonGlobus, IkonHake, IkonHoyre, IkonInfo, IkonKalender, IkonKopier, IkonKryss, IkonListe, IkonLov,
  IkonMappe, IkonNettleser, IkonOppdater, IkonPil, IkonPil2, IkonPluss, IkonSky, IkonSok, IkonSpill, IkonTerminal, IkonVask, IkonVenstre, IkonVerktoy,
} from "../../../komponenter/Ikoner";
import { forslag } from "../../skjema";
import { markdownTilHtml } from "../../../markdown";
import { settAttributt, settKlasse, settStil, settTekst } from "../../stil";
import { clamp, kurve, markorSynlig, seg, skrivetider, tegnSkrevet } from "../../tid";
import { type Del, type El, type Lk, IkonPrikker, modellInfo, spinn, trykk } from "./felles";
import { byggFelter } from "./felt";
import type { Visningsvalg } from "./samtale";

/** Den lille ⓘ-knappen ved sidetitlene (InfoKnapp i appen), lukket. */
function Info() {
  return (
    <span className="info">
      <span className="info-knapp">
        <IkonInfo />
      </span>
    </span>
  );
}

const UENDELIG = 1e9;

/** Merket foran et punkt, som i Lovdata og appen (lovtekst.ts): «a.», «b.» … eller «1.», «2.» … */
const punktmerke = (nummerering: "a" | "1" | undefined, j: number) => (nummerering === "1" ? `${j + 1}.` : `${String.fromCharCode(97 + j)}.`);

/* ---------- Felles: skrevet tekst med markør ---------- */
type Skriv = { t: Sek; tekst: string; fart?: number };
function skrevetVed(s: Skriv | undefined, t: Sek, fro: number): { tekst: string; markor: boolean; ferdig: boolean } {
  if (!s || t < s.t) return { tekst: "", markor: false, ferdig: false };
  const tider = skrivetider(s.tekst, s.fart, fro);
  const n = tegnSkrevet(tider, t - s.t);
  const siste = s.t + (tider[Math.max(0, n - 1)] ?? 0);
  return { tekst: Array.from(s.tekst).slice(0, n).join(""), markor: markorSynlig(t - siste), ferdig: n >= tider.length };
}
/** Tekst som enten står fast eller skrives fra et tidspunkt. */
const somSkriv = (v: string | Skriv | undefined): Skriv | undefined => (v && typeof v !== "string" ? { t: v.t, tekst: v.tekst, fart: v.fart } : undefined);
const fast = (v: string | Skriv | undefined) => (typeof v === "string" ? v : "");

/** Glatt rulling til et mål (app-px) fra et tidspunkt, med cubic. */
function rulling(maal: { t: Sek; y: number }[], t: Sek, varighet = 0.6): number {
  let y = 0;
  let fra = 0;
  for (const m of maal) {
    if (t < m.t) break;
    const p = kurve("cubic", seg(t, m.t, m.t + varighet));
    const ny = fra + (m.y - fra) * p;
    y = ny;
    fra = p >= 1 ? m.y : ny;
  }
  return y;
}

/* =====================================================================
   Lovsøk
   ===================================================================== */
function byggLovsok(v: LovsokSide, lk: Lk): Del {
  const { a, k } = lk;
  let sokTekst: El | null = null;
  let sokPlass: El | null = null;
  let sokMarkor: El | null = null;
  let sokKnapp: El | null = null;
  const treff: (El | null)[] = [];
  let modal: El | null = null;
  const uthev: { el: El | null; t: Sek; til?: Sek }[] = [];
  const p = v.paragraf;
  // Som Lovsok.tsx: `${korttittel || lov} ${paragraf}`, og korttittel er «Offentleglova – offl» (som i trefflisten).
  const tittel = p ? `${p.kort ? `${p.lov} – ${p.kort}` : p.lov} ${/^(artikkel|art\.)/i.test(p.paragraf) ? p.paragraf : `§ ${p.paragraf}`}` : "";

  const ledd = (p?.ledd ?? []).map((l, i) => {
    const merker = (p?.uthev ?? []).filter((u) => u.ledd === i);
    if (typeof l !== "string") {
      // Punktene: uten `tekst` markeres alle punktene, med `tekst` punktet som inneholder teksten.
      const punktMerker = merker.map((u) => {
        const n = (p?.uthev ?? []).indexOf(u);
        const j = u.tekst ? l.punkter.findIndex((x) => x.includes(u.tekst!)) : -1;
        if (u.tekst && j < 0) lk.meld(`Fant ikke «${u.tekst}» i punktene i ledd ${i + 1} av ${tittel}.`);
        return { u, n, j };
      });
      const alle = punktMerker.filter((m) => !m.u.tekst);
      // Ankeret for en utheving av hele punktlisten er leddet selv (samme node som paragraf.ledd:N).
      const leddAnker = a(`paragraf.ledd:${i}`);
      const helAnker = alle.map((m) => a(`paragraf.uthev:${m.n}`));
      return (
        <p key={i} className="lo-ledd" data-anker={leddAnker["data-anker"]} ref={(el) => [leddAnker, ...helAnker].forEach((x) => x.ref(el))}>
          {l.punkter.map((x, j) => {
            const her = punktMerker.filter((m) => m.j === j);
            let tekst: ReactNode = x;
            for (const m of her) {
              const i0 = x.indexOf(m.u.tekst!);
              const rad = { el: null as El | null, t: m.u.t, til: m.u.til };
              uthev.push(rad);
              tekst = (
                <>
                  {x.slice(0, i0)}
                  <span className="sn-lv-merk gul" {...a(`paragraf.uthev:${m.n}`, (el) => (rad.el = el))}>
                    {m.u.tekst}
                  </span>
                  {x.slice(i0 + m.u.tekst!.length)}
                </>
              );
              break;
            }
            for (const m of alle) {
              const rad = { el: null as El | null, t: m.u.t, til: m.u.til };
              uthev.push(rad);
              tekst = (
                <span className="sn-lv-merk gul" ref={(el) => void (rad.el = el)}>
                  {tekst}
                </span>
              );
            }
            return (
              <span key={j} className="lo-punkt">
                <span className="lo-punktmerke">{punktmerke(l.nummerering, j)}</span>
                <span>{tekst}</span>
              </span>
            );
          })}
        </p>
      );
    }
    // Utheving av et utdrag (eller hele leddet) med gul markør.
    let innhold: ReactNode = l;
    for (const u of merker) {
      const n = (p?.uthev ?? []).indexOf(u);
      const del = u.tekst ?? l;
      const i0: number = typeof innhold === "string" ? innhold.indexOf(del) : -1;
      if (i0 < 0) {
        lk.meld(`Fant ikke «${del}» i ledd ${i + 1} av ${tittel}.`);
        continue;
      }
      const tekst = innhold as string;
      const rad = { el: null as El | null, t: u.t, til: u.til };
      uthev.push(rad);
      innhold = (
        <>
          {tekst.slice(0, i0)}
          <span className="sn-lv-merk gul" {...a(`paragraf.uthev:${n}`, (el) => (rad.el = el))}>
            {del}
          </span>
          {tekst.slice(i0 + del.length)}
        </>
      );
    }
    return (
      <p key={i} className="lo-ledd" {...a(`paragraf.ledd:${i}`)}>
        <span className="lo-linje">{innhold}</span>
      </p>
    );
  });

  const node = (
    <div className="side sn-lv-side">
      <div className="sd-innhold">
        <div className="sd-topp">
          <h1 className="sd-tittel">
            Lovsøk
            <Info />
          </h1>
          <span className="knapp tekst ikonknapp liten">
            <IkonOppdater />
          </span>
        </div>
        <div className="lo-sok" {...a("sok")}>
          <IkonSok className="lo-sok-ikon" />
          <span className="lo-sok-felt sn-lv-sokefelt">
            <span ref={(el) => void (sokTekst = el)} />
            <span className="sn-lv-markor" ref={(el) => void (sokMarkor = el)} />
            <span className="sn-lv-plassholder" ref={(el) => void (sokPlass = el)}>
              Søk i lovene …
            </span>
          </span>
          <span className="lo-sok-knapp" {...a("sok.knapp", (el) => (sokKnapp = el))}>
            <IkonHoyre />
          </span>
        </div>
        <div className="lo-treff">
          <ul className="lo-liste">
            {(v.treff ?? []).map((x, i) => (
              <li key={i} ref={(el) => void (treff[i] = el)} style={{ display: "none" }}>
                <span className="lo-rad" {...a(`treff:${i}`)}>
                  <span className="lo-hode">
                    <span className="lo-lov">{x.kort ? `${x.lov} – ${x.kort}` : x.lov}</span>
                    {x.aar && <span className="lo-aar">{x.aar}</span>}
                    <span className="lo-paragraf">{/^(artikkel|art\.)/i.test(x.paragraf) ? x.paragraf : `§ ${x.paragraf}`}</span>
                    {x.overskrift && <span className="lo-overskrift">{x.overskrift}</span>}
                    {x.merknad && (
                      <span className="etikett varsel" {...a(`treff:${i}.merknad`)}>
                        {x.merknad}
                      </span>
                    )}
                  </span>
                  <span className="lo-utdrag">{x.utdrag}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
  // Paragrafen åpnes i en dialog over hele vinduet (som Modal i appen), også over sidepanelet.
  const overlegg = p && (
        <div className="sn-lv-dialogflate" ref={(el) => void (modal = el)} style={{ display: "none" }}>
          <div className="sn-lv-slor" />
          <div className="modal lo-modal sn-lv-modal" {...a("paragraf")} style={{ width: 720 }}>
            <div className="modal-hode">
              <h3>{tittel}</h3>
              <span className="knapp tekst ikonknapp liten modal-lukk">
                <IkonKryss />
              </span>
            </div>
            <div className="modal-kropp">
              {p.overskrift && <h4 className="lo-modal-overskrift">{p.overskrift}</h4>}
              <div className="lo-tekst">{ledd}</div>
            </div>
            <div className="modal-fot">
              <span className="lo-kilde">{p.fot ?? ""}</span>
              <span className="knapp tekst liten kopier-knapp" {...a("paragraf.kopier")}>
                <IkonKopier str={15} />
                Kopier
              </span>
              <span className="knapp liten" {...a("paragraf.lovdata")}>
                Lovdata
              </span>
            </div>
          </div>
        </div>
  );
  const sokFerdig = v.sok ? v.sok.t + (skrivetider(v.sok.tekst, v.sok.fart, k.fro).at(-1) ?? 0) : -UENDELIG;
  return {
    node,
    overlegg,
    tegn(t) {
      const s = skrevetVed(v.sok, t, k.fro);
      settTekst(sokTekst, s.tekst);
      settStil(sokPlass, "display", s.tekst ? "none" : "");
      settStil(sokMarkor, "opacity", !v.sok || t < v.sok.t || s.markor ? 1 : 0);
      settKlasse(sokKnapp, "sn-av", !s.tekst);
      const forsteTreff = v.treff?.[0]?.t;
      trykk(sokKnapp, t, forsteTreff !== undefined && forsteTreff > sokFerdig ? forsteTreff - 0.15 : undefined);
      (v.treff ?? []).forEach((x, i) => {
        const tt = x.t;
        const q = seg(t, tt, tt + 0.2);
        settStil(treff[i], "display", q > 0 ? "" : "none");
        settStil(treff[i], "opacity", q.toFixed(3));
      });
      if (p) {
        const inn = seg(t, p.t, p.t + 0.28);
        const ut = p.til !== undefined ? seg(t, p.til, p.til + 0.18) : 0;
        const synlig = t >= p.t && ut < 1;
        settStil(modal, "display", synlig ? "" : "none");
        if (synlig) {
          settStil(modal, "opacity", Math.min(kurve("ut", inn), 1 - ut).toFixed(3));
          const boks = modal?.lastElementChild as El | null;
          settStil(boks, "transform", inn < 1 ? `scale(${(0.965 + 0.035 * kurve("ut", inn)).toFixed(4)})` : "none");
        }
        for (const u of uthev) {
          const q = t < u.t ? 0 : u.til !== undefined && t >= u.til ? clamp(1 - (t - u.til) / 0.25) : kurve("ut", seg(t, u.t, u.t + 0.35));
          settStil(u.el, "--sn-p", q.toFixed(3));
          settKlasse(u.el, "pa", q > 0);
        }
      }
    },
  };
}

/* =====================================================================
   Språkvask
   ===================================================================== */
const STILER = [
  { id: "klarsprak", navn: "Klarspråk" },
  { id: "formell", navn: "Formell" },
  { id: "uformell", navn: "Uformell" },
] as const;

function byggSprakvask(v: SprakvaskSide, lk: Lk): Del {
  const { a } = lk;
  const kj = [...v.kjoringer].sort((x, y) => x.t - y.t);
  let forTekst: El | null = null;
  let forPlass: El | null = null;
  let vask: El | null = null;
  let vaskSpinner: El | null = null;
  let arbeider: El | null = null;
  let linje: El | null = null;
  let resultat: El | null = null;
  let verktoy: El | null = null;
  let kopier: El | null = null;
  let kopiIkon: El | null = null;
  let kopiHake: El | null = null;
  let kontroll: El | null = null;
  let kontrollTekst: El | null = null;
  const knapper: Record<string, El | null> = {};
  // Som .va-boks i appen (min-height 440 px), men lavere når vinduet i filmen er lavt.
  const boksHoyde = Math.max(160, Math.min(440, lk.hoyde - 230));

  const node = (
    <div className="side sn-lv-side">
      <div className="sd-innhold bredest">
        <div className="sd-topp">
          <h1 className="sd-tittel">Språkvask</h1>
          <div className="va-valg">
            <div className="segment">
              <span className="sn-lv-segknapp" {...a("malform:bokmal", (el) => (knapper.bokmal = el))}>
                Bokmål
              </span>
              <span className="sn-lv-segknapp" {...a("malform:nynorsk", (el) => (knapper.nynorsk = el))}>
                Nynorsk
              </span>
            </div>
            <div className="segment">
              {STILER.map((s) => (
                <span key={s.id} className="sn-lv-segknapp" {...a(`stil:${s.id}`, (el) => (knapper[s.id] = el))}>
                  {s.navn}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="va-felt">
          <div className="va-boks va-inn sn-lv-vaboks" {...a("for")} style={{ minHeight: boksHoyde }}>
            <span ref={(el) => void (forTekst = el)} />
            <span className="sn-lv-plassholder" ref={(el) => void (forPlass = el)}>
              Lim inn tekst …
            </span>
          </div>
          <div className="va-boks va-ut" {...a("etter")} style={{ minHeight: boksHoyde }}>
            <span className="va-arbeider" ref={(el) => void (arbeider = el)} style={{ display: "none" }}>
              <span className="nordlyslinje aktiv" ref={(el) => void (linje = el)} />
            </span>
            <div className="va-resultat" ref={(el) => void (resultat = el)} />
            <div className="va-verktoy" ref={(el) => void (verktoy = el)} style={{ display: "none" }}>
              <span className="prikk nordlys" />
              <span className="knapp tekst ikonknapp liten kopier-knapp" {...a("kopier", (el) => (kopier = el))}>
                <span ref={(el) => void (kopiIkon = el)} style={{ display: "contents" }}>
                  <IkonKopier />
                </span>
                <span ref={(el) => void (kopiHake = el)} style={{ display: "none" }}>
                  <IkonHake />
                </span>
              </span>
            </div>
          </div>
        </div>
        <div className="va-bunn">
          <p className="va-advarsel" {...a("kontroll", (el) => (kontroll = el))} style={{ visibility: "hidden" }}>
            <IkonAdvarsel str={15} /> <span ref={(el) => void (kontrollTekst = el)} />
          </p>
          {/* Som i appen: spinner i knappen, og knappen er inaktiv mens den vasker og når feltet er tomt. */}
          <span className="knapp primar" {...a("vask", (el) => (vask = el))}>
            <span className="spinner" ref={(el) => void (vaskSpinner = el)} style={{ display: "none" }} />
            Vask
          </span>
        </div>
      </div>
    </div>
  );

  return {
    node,
    tegn(t) {
      const harTekst = v.lim === undefined || t >= v.lim;
      settTekst(forTekst, harTekst ? v.for : "");
      settStil(forPlass, "display", harTekst ? "none" : "");
      if (v.lim !== undefined) settStil(forTekst, "opacity", seg(t, v.lim, v.lim + 0.2).toFixed(3));
      // Hver kjøring: valgene trykkes ved `valgT` (standard 0,35 s før «Vask»), og «Vask» ved `t`.
      // Et valg som allerede står, trykkes ikke på nytt (appens standard er Bokmål og Klarspråk).
      const valgT = (x: (typeof kj)[number]) => x.valgT ?? x.t - 0.35;
      let malform: "bokmal" | "nynorsk" = "bokmal";
      let stil: string = "klarsprak";
      let aktiv: (typeof kj)[number] | undefined;
      const trykkMal: Record<string, Sek[]> = {};
      let forrigeMal: string = "bokmal";
      let forrigeStil: string = "klarsprak";
      for (const x of kj) {
        if (x.malform !== forrigeMal) (trykkMal[x.malform] ??= []).push(valgT(x));
        if (x.stil && x.stil !== forrigeStil) (trykkMal[x.stil] ??= []).push(valgT(x));
        forrigeMal = x.malform;
        forrigeStil = x.stil ?? forrigeStil;
        if (t < valgT(x)) continue;
        malform = x.malform;
        stil = x.stil ?? stil;
        aktiv = x;
      }
      for (const m of ["bokmal", "nynorsk"]) settAttributt(knapper[m], "aria-pressed", malform === m ? "true" : "false");
      for (const s of STILER) settAttributt(knapper[s.id], "aria-pressed", stil === s.id ? "true" : "false");
      for (const [navn, tider] of Object.entries(trykkMal)) trykk(knapper[navn], t, [...tider].reverse().find((x) => x <= t));
      const vaskT = (x: (typeof kj)[number]) => x.t;
      const siste = [...kj].reverse().find((x) => vaskT(x) <= t);
      trykk(vask, t, siste ? vaskT(siste) : undefined);
      // Teksten i kontrollen settes før en tidlig retur, så et hopp bakover gir samme DOM som spilling fra 0.
      settTekst(kontrollTekst, siste?.kontroll ? `Kontroller: ${siste.kontroll}` : "");
      const vaskerNa = !!siste && t < vaskT(siste) + (siste.varighet ?? 2);
      settStil(vaskSpinner, "display", vaskerNa ? "" : "none");
      settStil(vaskSpinner, "transform", vaskerNa ? spinn(t) : "");
      settStil(vask, "opacity", vaskerNa || !harTekst ? 0.5 : "");
      if (!siste) {
        settStil(arbeider, "display", "none");
        settTekst(resultat, "");
        settStil(resultat, "opacity", "");
        settStil(verktoy, "display", "none");
        settStil(kontroll, "visibility", "hidden");
        return;
      }
      const varighet = siste.varighet ?? 2;
      const ferdig = vaskT(siste) + varighet;
      const vasker = t < ferdig;
      settStil(arbeider, "display", vasker ? "" : "none");
      settStil(linje, "background-position", `${(-200 * ((t - vaskT(siste)) / 2.4)) % 200}% 0`);
      settTekst(resultat, vasker ? "" : siste.etter);
      settStil(resultat, "opacity", vasker ? "" : seg(t, ferdig, ferdig + 0.3).toFixed(3));
      settStil(verktoy, "display", vasker ? "none" : "");
      const kopiert = v.kopiert !== undefined && t >= v.kopiert && t < v.kopiert + 1.5;
      settStil(kopiIkon, "display", kopiert ? "none" : "contents");
      settStil(kopiHake, "display", kopiert ? "contents" : "none");
      settKlasse(kopier, "kopiert", kopiert);
      trykk(kopier, t, v.kopiert);
      settStil(kontroll, "visibility", !vasker && siste.kontroll ? "visible" : "hidden");
      void aktiv;
    },
  };
}

/* =====================================================================
   Planlagt
   ===================================================================== */
const MALER = [
  { navn: "Morgenoversikt", beskrivelse: "Hverdager kl. 07.30", ikon: <IkonEpost str={17} /> },
  { navn: "Nye innsynskrav", beskrivelse: "Hver mandag kl. 08.00", ikon: <IkonMappe str={17} /> },
  { navn: "Månedsrapport", beskrivelse: "Den 1. hver måned kl. 09.00", ikon: <IkonListe str={17} /> },
];
const TILGANGER = [
  { id: "les", tittel: "Bare lese og lage utkast", tekst: "Leser filer, e-post og kalender. Svaret blir et utkast i samtalen." },
  // Samme tekst som TILLATELSER i ui/src/planlagt-api.ts: klikk og skjemaer krever bryteren «Klikke og fylle ut på nettsider».
  { id: "filer", tittel: "Lage og endre filer i arbeidsmappen", tekst: "Kan også lage e-postutkast. Kjører ingen kommandoer." },
  { id: "full", tittel: "Full tilgang", tekst: "Kan også kjøre kommandoer i arbeidsmappen og endre ting i tilkoblede tjenester, som å flytte e-post eller lage avtaler." },
] as const;
const TIDSTYPER = [
  { id: "en-gang", navn: "Én gang" },
  { id: "ukentlig", navn: "Ukentlig" },
  { id: "manedlig", navn: "Månedlig" },
  { id: "avansert", navn: "Avansert" },
] as const;
const UKEDAGER = ["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"];
const klokke = (s: string) => s.replace(":", ".");

function Prikker({ deler, klasse = "pl-meta" }: { deler: ReactNode[]; klasse?: string }) {
  return (
    <div className={klasse}>
      <div className="pl-prikker">
        {deler.filter((d) => d !== null && d !== undefined && d !== false && d !== "").map((d, i) => (
          <span key={i} className="pl-del">
            {d}
          </span>
        ))}
      </div>
    </div>
  );
}

function Status({ status, spinnerRef }: { status: "ok" | "feil" | "kjorer"; spinnerRef?: (el: El | null) => void }) {
  return (
    <span className={`pl-status ${status}`}>
      {status === "ok" && <IkonHake str={14} />}
      {status === "feil" && <IkonKryss str={14} />}
      {status === "kjorer" && <span className="spinner" ref={spinnerRef} />}
      {status === "ok" ? "Fullført" : status === "feil" ? "Feilet" : "Kjører …"}
    </span>
  );
}

/**
 * Skjemaet i Planlagt. `lagret` = skjemaet redigerer en oppgave som står i listen (samme navn): da er overskriften
 * navnet, ellers «Ny oppgave», også når skjemaet kommer fra et eksempel (Planlagt.tsx: ny ? «Ny oppgave» : original.navn).
 */
function byggSkjema(s: Planskjema, lk: Lk, lagret = false): { node: ReactNode; tegn: (t: Sek) => void } {
  const { a, k } = lk;
  const navn = { fast: fast(s.navn), skriv: somSkriv(s.navn) };
  // Som i appen: «Anbefalt» bare på en ny oppgave. Uten mal er det «Bare lese og lage utkast» (anbefaltTillatelse).
  // Kommer skjemaet fra et eksempel, oppgir forfatteren valget med `anbefalt`.
  const anbefalt = s.anbefalt ?? (navn.fast ? undefined : "les");
  const oppdrag = { fast: fast(s.oppdrag), skriv: somSkriv(s.oppdrag) };
  const felt: Record<string, El | null> = {};
  const ref = (n: string) => (el: El | null) => void (felt[n] = el);
  const info = modellInfo(s.modell);
  const dager = s.tidsplan.dager ?? [];
  let innhold: El | null = null;
  const tilgangValg: Record<string, El | null> = {};
  const merknader: Record<string, El | null> = {};
  /** Nodene siden kan rulle til, med navnet etter «skjema.» («navn», «tilgang:filer», «varsle» …). */
  const mal: Record<string, El | null> = {};
  const m = (navn: string, egen?: (el: El | null) => void) => a(`skjema.${navn}`, (el) => ((mal[navn] = el), egen?.(el)));

  // Klikk i skjemaet (scenetid, ankeret uten vinduets id): siden ruller til feltet først hvis det ikke vises,
  // og et klikk på et tilgangsvalg velger det, som i appen.
  const til = s.til ?? UENDELIG;
  const klikk = (k.klikk?.() ?? []).filter((x) => x.mal?.startsWith("skjema.") && x.t >= s.fra && x.t < til).map((x) => ({ t: x.t, felt: x.mal!.slice(7) }));
  const tilgangKlikk = klikk.filter((x) => /^tilgang:(les|filer|full)$/.test(x.felt)).map((x) => ({ t: x.t + 0.1, verdi: x.felt.slice(8) as Planskjema["tilgang"] }));

  // Rullemål: feltet står en knapp under toppen (30 % av høyden). Posisjonene måles i bildet (layout), så de stemmer
  // også når oppdraget går over flere linjer eller vinduet er smalt. `alltid` = rull selv om feltet vises.
  const plan: { t: Sek; felt: string; alltid: boolean }[] = [];
  if (navn.skriv) plan.push({ t: navn.skriv.t, felt: "navn", alltid: true });
  if (oppdrag.skriv) plan.push({ t: oppdrag.skriv.t, felt: "oppdrag", alltid: true });
  if (typeof s.varsle === "number") plan.push({ t: s.varsle - 0.6, felt: "varsle", alltid: true });
  if (typeof s.kjorHvisAv === "number") plan.push({ t: s.kjorHvisAv - 0.6, felt: "varsle", alltid: true });
  if (s.lagre !== undefined) plan.push({ t: s.lagre - 0.9, felt: "lagre", alltid: true });
  for (const x of klikk) plan.push({ t: x.t - 0.9, felt: x.felt, alltid: false });
  plan.sort((x, y) => x.t - y.t);
  /**
   * Toppen og bunnen av et felt i app-px fra toppen av skjemaet, eller null når det ikke vises. Som rulling i dokument.tsx
   * leser dette layout (offsetTop, offsetHeight), etter at alt annet i bildet er satt: det er det samme ved hopp og
   * spilling, og rullingen tåler at oppdraget går over flere linjer og at vinduet er smalt.
   */
  const posisjon = (felt: string): [number, number] | null => {
    const el = mal[felt] as HTMLElement | null;
    const rot = innhold as HTMLElement | null;
    if (!el || !rot || !el.offsetHeight) return null;
    let y = 0;
    let n: HTMLElement | null = el;
    while (n && n !== rot) {
      y += n.offsetTop;
      const forelder = n.offsetParent as HTMLElement | null;
      // Skjemaet er ikke posisjonert: kjeden går forbi det. Da er y regnet fra samme forelder som skjemaet.
      if (forelder && !rot.contains(forelder)) {
        y -= rot.offsetTop;
        break;
      }
      n = forelder;
    }
    return [y, y + el.offsetHeight];
  };
  const rullVed = (t: Sek): number => {
    if (!plan.length || t < plan[0].t || !innhold) return 0;
    const H = lk.hoyde;
    const rot = innhold as HTMLElement;
    const maks = Math.max(0, rot.offsetTop + rot.offsetHeight + 24 - H);
    const maal: { t: Sek; y: number }[] = [];
    for (const x of plan) {
      if (x.t > t) break;
      const p = posisjon(x.felt);
      if (!p) continue;
      if (!x.alltid) {
        // Feltet vises allerede (rullingen på det tidspunktet): ingen ny rulling.
        const y0 = rulling(maal, x.t);
        if (rot.offsetTop + p[0] - y0 >= 8 && rot.offsetTop + p[1] - y0 <= H - 8) continue;
      }
      maal.push({ t: x.t, y: clamp(p[0] - H * 0.3, 0, maks) });
    }
    return rulling(maal, t);
  };

  const node = (
    <div className="sn-lv-rull" ref={(el) => void (innhold = el)}>
      <span className="knapp tekst liten pl-tilbake">
        <IkonVenstre str={16} /> Planlagt
      </span>
      <div className="pl-topp">
        <div className="pl-topp-tekst">
          <h1 className="sd-tittel pl-tittel">{lagret ? navn.fast : "Ny oppgave"}</h1>
        </div>
        {s.kjorNaa !== undefined && (
          <div className="pl-topp-handlinger">
            <span className="knapp liten" {...m("kjorNaa", ref("kjorNaa"))}>
              <IkonSpill str={14} />
              Kjør
            </span>
          </div>
        )}
      </div>
      <div className="pl-skjema">
        <div className="pl-felt">
          <span className="pl-etikett">Navn</span>
          <span className="felt sn-lv-dfelt" {...m("navn")}>
            <span ref={ref("navn")}>{navn.fast}</span>
            <span className="sn-lv-markor" ref={ref("navnMarkor")} style={{ display: "none" }} />
            {!navn.fast && (
              <span className="sn-lv-plassholder" ref={ref("navnPlass")}>
                Morgenoversikt
              </span>
            )}
          </span>
        </div>
        <div className="pl-felt">
          <span className="pl-etikett">Oppdrag</span>
          <span className="felt pl-oppdrag sn-lv-dfelt omrade" {...m("oppdrag")}>
            <span ref={ref("oppdrag")}>{oppdrag.fast}</span>
            <span className="sn-lv-markor" ref={ref("oppdragMarkor")} style={{ display: "none" }} />
            {!oppdrag.fast && (
              <span className="sn-lv-plassholder" ref={ref("oppdragPlass")}>
                Hva skal Leiv gjøre?
              </span>
            )}
          </span>
        </div>
        <section className="pl-felt" {...m("tidsplan")}>
          <h2 className="pl-etikett">Tidsplan</h2>
          <div className="pl-tidsvelger">
            <div className="segment pl-segment">
              {TIDSTYPER.map((x) => (
                <span key={x.id} className="sn-lv-segknapp" aria-pressed={s.tidsplan.type === x.id ? "true" : "false"}>
                  {x.navn}
                </span>
              ))}
            </div>
            <div className={`pl-tidsfelt${s.tidsplan.type === "ukentlig" ? " pl-ukentlig" : ""}`}>
              {s.tidsplan.type === "ukentlig" && (
                <div className="pl-felt">
                  <span className="pl-etikettrad">
                    <span className="pl-etikett liten">Dager</span>
                    <span className="pl-snarveier">
                      <span className="pl-snarvei" aria-pressed={[...dager].sort().join(",") === "1,2,3,4,5" ? "true" : "false"}>
                        Hverdager
                      </span>
                      <span className="pl-snarvei" aria-pressed={new Set(dager).size === 7 ? "true" : "false"}>
                        Hver dag
                      </span>
                    </span>
                  </span>
                  <div className="pl-dager">
                    {UKEDAGER.map((d, i) => (
                      <span key={d} className="pl-dag" aria-pressed={dager.includes(i + 1) ? "true" : "false"}>
                        {d}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {s.tidsplan.type === "manedlig" && (
                <div className="pl-felt pl-smal">
                  <span className="pl-etikett liten">Dag i måneden</span>
                  <span className="felt sn-lv-dfelt">{s.tidsplan.dag ?? 1}.</span>
                </div>
              )}
              <div className="pl-felt pl-smal">
                <span className="pl-etikett liten">Klokkeslett</span>
                <span className="felt sn-lv-dfelt">{klokke(s.tidsplan.klokkeslett)}</span>
              </div>
            </div>
          </div>
          <p className="pl-forhandsvisning" {...m("forhandsvisning")}>
            {(() => {
              const [hoved, ...rest] = s.forhandsvisning.split(" · ");
              return (
                <>
                  <span className="pl-beskrivelse">{hoved}</span>
                  {rest.length > 0 && <span> · {rest.join(" · ")}</span>}
                </>
              );
            })()}
          </p>
        </section>
        <div className="pl-to">
          <div className="pl-felt">
            <span className="pl-etikett">Modell</span>
            <div className="pl-modell" {...m("modell")}>
              <span className="felt sn-lv-dfelt sn-lv-velg">
                {s.modell ? info.navn : "Standard (Claude Sonnet 5.5)"}
                <IkonPil2 str={16} className="ikon" />
              </span>
              <span className={`sted ${info.lokal ? "lokal" : "sky"}`}>
                {info.lokal ? <IkonChip className="ikon" /> : <IkonSky className="ikon" />}
                {info.lokal ? "Lokal" : "Sky"}
              </span>
            </div>
          </div>
          <div className="pl-felt">
            <span className="pl-etikett">Arbeidsmappe</span>
            <span className="pl-mappevalg" {...m("mappe")}>
              <IkonMappe str={17} />
              <span className="pl-mappe-sti">{s.mappe ?? "~/Leiv"}</span>
              <span className="pl-mappe-bytt">Bytt</span>
            </span>
          </div>
        </div>
        <section className="pl-felt">
          <h2 className="pl-etikett pl-etikettrad">
            Tilgang
            <Info />
          </h2>
          <div className="pl-valg">
            {TILGANGER.map((x) => (
              <span key={x.id} style={{ display: "contents" }}>
                <span className={`pl-valgrad${x.id === "full" ? " full" : ""}`} {...m(`tilgang:${x.id}`, (el) => (tilgangValg[x.id] = el))}>
                  <span className="sn-lv-radio" />
                  <span className="pl-valg-tittel">{x.tittel}</span>
                  {x.id === anbefalt && <span className="etikett marine">Anbefalt</span>}
                </span>
                <p className="pl-merknad" ref={(el) => void (merknader[x.id] = el)} style={{ display: "none" }}>
                  {x.tekst}
                </p>
              </span>
            ))}
          </div>
        </section>
        <ul className="pl-rader">
          <li className="pl-rad-enkel" {...m("varsle")}>
            <span className="pl-rad-tekst">Varsle meg når den er ferdig</span>
            <span className="bryter" ref={ref("varsle")} />
          </li>
          <li className="pl-rad-enkel" {...m("kjorHvisAv")}>
            <span className="pl-rad-tekst">Kjør hvis Leiv var slått av</span>
            <span className="bryter" ref={ref("kjorHvisAv")} />
          </li>
          <li className="pl-verktoy-rad" {...m("verktoy")}>
            <span className="sn-lv-summary">
              <span className="pl-rad-tekst">Verktøy og koblinger</span>
              <span className="pl-antall">6 av 6</span>
              <IkonPil2 str={16} className="pl-pil" />
            </span>
          </li>
        </ul>
        <div className="pl-fot">
          <span className="knapp tekst">Avbryt</span>
          <span className="knapp primar" {...m("lagre", ref("lagre"))}>
            Lagre
          </span>
        </div>
      </div>
    </div>
  );

  /** Valget i skjemaet: `tilgang` fra start, og det pekeren har klikket på (0,1 s etter klikket). */
  const tilgangVed = (t: Sek) => [...tilgangKlikk].reverse().find((x) => t >= x.t)?.verdi ?? s.tilgang;
  const bryterVed = (v: boolean | Sek | undefined, t: Sek) => (v === true ? 1 : typeof v === "number" ? kurve("ut", seg(t, v, v + 0.2)) : 0);

  return {
    node,
    tegn(t) {
      for (const [f, n] of [
        [navn, "navn"],
        [oppdrag, "oppdrag"],
      ] as const) {
        if (!f.skriv) continue;
        const x = skrevetVed(f.skriv, t, k.fro + (n === "navn" ? 3 : 7));
        settTekst(felt[n], x.tekst);
        settStil(felt[`${n}Plass`], "display", x.tekst ? "none" : "");
        const aktiv = t >= f.skriv.t - 0.3 && (!x.ferdig || t < f.skriv.t + 0.0001 + (skrivetider(f.skriv.tekst, f.skriv.fart, k.fro + (n === "navn" ? 3 : 7)).at(-1) ?? 0) + 0.8);
        settStil(felt[`${n}Markor`], "display", aktiv ? "" : "none");
        settStil(felt[`${n}Markor`], "opacity", t < f.skriv.t || x.markor ? 1 : 0);
      }
      const tilgang = tilgangVed(t);
      for (const x of TILGANGER) {
        settKlasse(tilgangValg[x.id], "valgt", x.id === tilgang);
        settStil(merknader[x.id], "display", x.id === tilgang ? "" : "none");
      }
      for (const [n, v] of [
        ["varsle", s.varsle],
        ["kjorHvisAv", s.kjorHvisAv],
      ] as const) {
        const p = bryterVed(v, t);
        settKlasse(felt[n], "pa", p >= 0.5);
        settStil(felt[n], "--sn-p", p.toFixed(3));
      }
      trykk(felt.lagre, t, s.lagre);
      trykk(felt.kjorNaa, t, s.kjorNaa);
      const y = rullVed(t);
      settStil(innhold, "transform", y > 0 ? `translateY(${(-y).toFixed(1)}px)` : "none");
    },
  };
}

function byggPlanlagt(v: PlanlagtSide, lk: Lk): Del {
  const { a } = lk;
  const oppgaver = v.oppgaver ?? [];
  let liste: El | null = null;
  let skjemaflate: El | null = null;
  // Skjemaet redigerer en lagret oppgave når navnet står fast og finnes i listen; ellers er det en ny oppgave.
  const lagret = !!v.skjema && typeof v.skjema.navn === "string" && oppgaver.some((o) => o.navn === v.skjema!.navn);
  const skjema = v.skjema ? byggSkjema(v.skjema, lk, lagret) : null;
  const kjorKnapper: (El | null)[] = [];
  const kjorSpinner: (El | null)[] = [];
  const kjorIkon: (El | null)[] = [];
  const statuslinjer: { kjorer: El | null; ok: El | null; spinner: El | null }[] = oppgaver.map(() => ({ kjorer: null, ok: null, spinner: null }));
  const kjoringer = v.kjoringer ?? [];
  const kjoringNoder: (El | null)[] = [];
  const kjoringSpinnere: (El | null)[] = [];
  // En kjøring med `oppgave` står under oppgaven i listen (siste kjøring på raden), ikke i «Siste kjøringer».
  const iHistorikk = kjoringer.map((x, i) => ({ x, i })).filter((k) => k.x.oppgave === undefined);
  const underOppgave = (o: number) => kjoringer.map((x, i) => ({ x, i })).filter((k) => k.x.oppgave === o);

  const historikk = iHistorikk.length > 0 && (
    <section className="pl-historikk-seksjon">
      <h2 className="pl-seksjonstittel">Siste kjøringer</h2>
      <ul className="pl-historikk">
        {iHistorikk.map(({ x, i }) => (
          <li key={i} {...a(`kjoring:${i}`, (el) => (kjoringNoder[i] = el))} style={x.t !== undefined ? { display: "none" } : undefined}>
            <Prikker
              klasse="pl-kjoring-linje"
              deler={[
                <Status key="s" status={x.status} spinnerRef={(el) => void (kjoringSpinnere[i] = el)} />,
                x.nar,
                x.varighet,
                x.utlost ? (
                  <span key="u" className="pl-utlost">
                    {x.utlost}
                  </span>
                ) : null,
                x.status !== "kjorer" ? (
                  <span key="a" className="sn-lv-lenke" {...a(`kjoring:${i}.apne`)}>
                    Åpne
                  </span>
                ) : null,
              ]}
            />
          </li>
        ))}
      </ul>
    </section>
  );

  const node = (
    <div className="side sn-lv-side">
      <div className="sd-innhold pl-side" ref={(el) => void (liste = el)}>
        <div className="sd-topp">
          <h1 className="sd-tittel">
            Planlagt
            <Info />
          </h1>
          <span className="knapp primar pl-ny" {...a("ny")}>
            <IkonPluss str={16} /> Ny
          </span>
        </div>
        {oppgaver.length > 0 && (
          <ul className="pl-liste">
            {oppgaver.map((o, i) => (
              <li key={i} className="pl-rad" {...a(`oppgave:${i}`)}>
                <div className="pl-rad-info">
                  <span className="pl-rad-navn">{o.navn}</span>
                  <Prikker deler={[o.nar, o.neste ? `Neste ${o.neste}` : null]} />
                  {underOppgave(i).map(({ x, i: n }) => (
                    <div key={`k${n}`} {...a(`kjoring:${n}`, (el) => (kjoringNoder[n] = el))} style={x.t !== undefined ? { display: "none" } : undefined}>
                      <Prikker
                        klasse="pl-meta pl-siste"
                        deler={[
                          <Status key="s" status={x.status} spinnerRef={(el) => void (kjoringSpinnere[n] = el)} />,
                          x.status !== "kjorer" ? x.nar : null,
                          x.status !== "kjorer" ? (
                            <span key="a" className="sn-lv-lenke" {...a(`kjoring:${n}.apne`)}>
                              Åpne
                            </span>
                          ) : null,
                        ]}
                      />
                    </div>
                  ))}
                  {v.kjor?.oppgave === i && (
                    <div className="pl-meta pl-siste">
                      <div className="pl-prikker">
                        <span className="pl-del" ref={(el) => void (statuslinjer[i].kjorer = el)} style={{ display: "none" }}>
                          <Status status="kjorer" spinnerRef={(el) => void (statuslinjer[i].spinner = el)} />
                        </span>
                        <span className="pl-del" ref={(el) => void (statuslinjer[i].ok = el)} style={{ display: "none" }}>
                          <Status status={v.kjor.resultat ?? "ok"} />
                        </span>
                      </div>
                    </div>
                  )}
                </div>
                <div className="pl-handlinger">
                  <span className="knapp tekst ikonknapp liten pl-kjor" {...a(`oppgave:${i}.kjor`, (el) => (kjorKnapper[i] = el))}>
                    <span ref={(el) => void (kjorIkon[i] = el)} style={{ display: "contents" }}>
                      <IkonSpill str={16} />
                    </span>
                    <span className="spinner" ref={(el) => void (kjorSpinner[i] = el)} style={{ display: "none" }} />
                  </span>
                  <span className="bryter pa" />
                  <span className="knapp tekst ikonknapp liten">
                    <IkonPrikker />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        {(v.eksempler || oppgaver.length === 0) && (
          <div className="pl-tom">
            {oppgaver.length === 0 && <p className="pl-tom-tekst">Ingen oppgaver ennå.</p>}
            <h2 className="sd-undertittel">Eksempler</h2>
            <ul className="pl-eksempler">
              {MALER.map((m, i) => (
                <li key={m.navn}>
                  <span className="pl-eksempel" {...a(`eksempel:${i}`)}>
                    <span className="pl-eksempel-ikon">{m.ikon}</span>
                    <span className="pl-eksempel-navn">{m.navn}</span>
                    <span className="pl-eksempel-plan">{m.beskrivelse}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {!skjema && historikk}
      </div>
      {skjema && (
        <div className="sn-lv-skjemaflate" ref={(el) => void (skjemaflate = el)} style={{ display: "none" }}>
          <div className="sd-innhold pl-side">
            {skjema.node}
            {historikk}
          </div>
        </div>
      )}
    </div>
  );

  return {
    node,
    tegn(t) {
      // Skjemaet er en egen side i appen (#/planlagt/ny). Som sidebyttet i vinduet («via»): listen tones ut (0,13 s),
      // så tones skjemaet inn (0,13 s), og samme vei tilbake ved `til`. Listen skimtes aldri gjennom skjemaet.
      if (v.skjema) {
        const s = v.skjema;
        const til = s.til ?? UENDELIG;
        const skjemaV = Math.min(seg(t, s.fra + 0.13, s.fra + 0.26), 1 - seg(t, til, til + 0.13));
        const listeV = t < s.fra ? 1 : t < til ? 1 - seg(t, s.fra, s.fra + 0.13) : seg(t, til + 0.13, til + 0.26);
        settStil(skjemaflate, "display", skjemaV > 0 ? "" : "none");
        settStil(skjemaflate, "opacity", skjemaV >= 1 ? "" : skjemaV.toFixed(3));
        settStil(skjemaflate, "transform", "none");
        settStil(liste, "display", listeV > 0 ? "" : "none");
        settStil(liste, "opacity", listeV >= 1 ? "" : listeV.toFixed(3));
        if (skjemaV > 0) skjema?.tegn(t);
      }
      // «Kjør nå» på en oppgave
      if (v.kjor) {
        const k = v.kjor;
        const i = k.oppgave;
        const slutt = k.t + (k.varighet ?? 3);
        const kjorer = t >= k.t && t < slutt;
        trykk(kjorKnapper[i], t, k.t);
        settStil(kjorIkon[i], "display", kjorer ? "none" : "contents");
        settStil(kjorSpinner[i], "display", kjorer ? "" : "none");
        settStil(kjorSpinner[i], "transform", spinn(t));
        const s = statuslinjer[i];
        // En kjøring under samme oppgave tar over linjen når den kommer (ingen to like linjer på raden).
        const erstattet = kjoringer.some((x) => x.oppgave === i && (x.t === undefined || t >= x.t));
        if (s) {
          settStil(s.kjorer, "display", kjorer && !erstattet ? "" : "none");
          settStil(s.spinner, "transform", spinn(t));
          settStil(s.ok, "display", t >= slutt && !erstattet ? "" : "none");
        }
      }
      kjoringer.forEach((x, i) => {
        if (x.t !== undefined) {
          const q = seg(t, x.t, x.t + 0.25);
          settStil(kjoringNoder[i], "display", q > 0 ? "" : "none");
          settStil(kjoringNoder[i], "opacity", q.toFixed(3));
        }
        settStil(kjoringSpinnere[i], "transform", spinn(t));
      });
    },
  };
}

/* =====================================================================
   Koblinger
   ===================================================================== */
/** Kategoriene slik Koblinger-siden viser dem (KATEGORIREKKEFOLGE i koblinger-api.ts). */
const KATEGORINAVN: Record<string, string> = { Verktøy: "Andre verktøy" };
/** Prikken til statusen (statusFor i koblinger-api.ts). */
const STATUSPRIKK: Record<string, string> = { Tilkoblet: "ok", Virker: "ok", "Virker ikke": "rod", Av: "av" };

/** Oppføringene i appens koblingskatalog (src/koblinger/katalog.ts) med «Anbefalt». Testen holder listen lik katalogen. */
export const KOBLINGSKATALOG: readonly { navn: string; anbefalt?: boolean }[] = [
  { navn: "Gmail", anbefalt: true },
  { navn: "Microsoft 365 og Outlook", anbefalt: true },
  { navn: "iCloud Mail" },
  { navn: "Fastmail" },
  { navn: "Annen e-post (IMAP og SMTP)" },
  { navn: "Kalender via iCal-lenke", anbefalt: true },
  { navn: "Google Workspace (avansert)" },
  { navn: "Google Kalender (avansert)" },
  { navn: "Gmail og Google Kalender fra Google" },
  { navn: "Leivs egen nettleser", anbefalt: true },
  { navn: "Min Chrome (via utvidelse)" },
  { navn: "Claude in Chrome" },
  { navn: "Filsystem (flere mapper)" },
  { navn: "Hent nettsider" },
  { navn: "GitHub" },
  { navn: "Notion" },
  { navn: "Notion (med integrasjonsnøkkel)" },
  { navn: "Egen MCP-server" },
  { navn: "Brønnøysundregistrene (Enhetsregisteret)" },
  { navn: "Kartverket (adresser og stedsnavn)" },
  { navn: "Statistisk sentralbyrå (SSB)" },
];

/**
 * Oppføringen i katalogen som en tilkoblet kobling hører til. I appen har raden under «Tilkoblet» koblingens eget navn
 * (navnForslag: «Microsoft 365 (jobb)», «Gmail (ola@eksempel.no)», «Outlook»), så navnet er fritt: det som står i
 * parentes, tas bort, og navnet kobles til oppføringen det er starten på eller en del av. Brukes til hake og ikon.
 */
export function katalogFor(navn: string): string | undefined {
  const navnene = KOBLINGSKATALOG.map((o) => o.navn);
  if (navnene.includes(navn)) return navn;
  const grunn = navn.replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();
  if (!grunn) return undefined;
  return (
    navnene.find((x) => x.toLowerCase() === grunn) ??
    navnene.find((x) => x.toLowerCase().startsWith(`${grunn} `)) ??
    navnene.find((x) => new RegExp(`(^|\\s)${grunn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`).test(x.toLowerCase()))
  );
}

/** Navnet i katalogen som ligner mest («Microsoft 365» → «Microsoft 365 og Outlook»). */
function katalognavn(navn: string): string | undefined {
  const navnene = KOBLINGSKATALOG.map((o) => o.navn);
  const n = navn.toLowerCase();
  return forslag(navn, navnene) ?? navnene.find((x) => x.toLowerCase().startsWith(n)) ?? navnene.find((x) => x.toLowerCase().includes(n));
}

function koblingsikon(navn: string, kategori: string): ReactNode {
  const n = navn.toLowerCase();
  if (/kalender/.test(n)) return <IkonKalender />;
  if (/e-?post|outlook|gmail|microsoft|google workspace|imap/.test(n) || kategori === "E-post og kalender") return <IkonEpost />;
  if (kategori === "Nettleser" || /nettleser|chrome|playwright/.test(n)) return <IkonNettleser />;
  if (kategori === "Norske data") return <IkonDatabase />;
  if (/mappe|filsystem/.test(n)) return <IkonMappe />;
  // Som TypeIkon i Koblinger.tsx.
  if (/hent nettsider/.test(n)) return <IkonGlobus />;
  if (/github/.test(n)) return <IkonTerminal />;
  if (/notion/.test(n)) return <IkonFil />;
  return <IkonVerktoy />;
}

function byggKoblinger(v: KoblingerSide, lk: Lk): Del {
  const { a } = lk;
  for (const k of v.kategorier)
    for (const x of k.koblinger)
      if (!KOBLINGSKATALOG.some((o) => o.navn === x.navn)) {
        const f = katalognavn(x.navn);
        lk.meld(`Koblingen «${x.navn}» finnes ikke i appens katalog.${f ? ` Mente du «${f}»?` : " Bruk navnet slik Koblinger-siden viser det."}`);
      }
  const tilkoblede = v.tilkoblet ? [] : v.kategorier.flatMap((k) => k.koblinger.filter((x) => x.status !== undefined).map((x) => ({ ...x, kategori: k.tittel })));
  const statuser: { el: El | null; rad: El | null; t?: Sek }[] = [];
  // Delen «Tilkoblet» som i appen (Koblingsrad i sider/Koblinger.tsx).
  const tilkoblet = v.tilkoblet ?? [];
  const nyeRader: { el: El | null; t: Sek }[] = [];
  /** Haken i katalogen for en kobling i `tilkoblet` med `t`: kommer samtidig med raden i «Tilkoblet». */
  const nyeHaker: { el: El | null; t: Sek }[] = [];
  const kategoriFor = (navn: string) => v.kategorier.find((k) => k.koblinger.some((x) => x.navn === navn))?.tittel ?? "";
  // Navnet på raden er fritt (koblingens eget navn, som i appen). Oppføringen i katalogen gir hake og ikon.
  const iKatalog = tilkoblet.map((x) => katalogFor(x.navn));
  const tilkobletFor = (katalog: string) => tilkoblet.find((_, i) => iKatalog[i] === katalog);
  // Overskriften «Tilkoblet» kommer med den første raden (ingen tom overskrift før koblingen er laget).
  const forsteRad = tilkoblet.length && tilkoblet.every((x) => x.t !== undefined) ? Math.min(...tilkoblet.map((x) => x.t!)) : -UENDELIG;
  let tilkobletSeksjon: El | null = null;
  const node = (
    <div className="side sn-lv-side">
      <div className="sd-innhold">
        <div className="sd-topp">
          <h1 className="sd-tittel">
            Koblinger
            <Info />
          </h1>
        </div>
        {tilkoblet.length > 0 && (
          <section className="kb-seksjon" ref={(el) => void (tilkobletSeksjon = el)} style={forsteRad > -UENDELIG ? { display: "none" } : undefined}>
            <h2 className="kb-overskrift">Tilkoblet</h2>
            <ul className="kb-liste">
              {tilkoblet.map((x, i) => {
                const rad = { el: null as El | null, t: x.t ?? -UENDELIG };
                if (x.t !== undefined) nyeRader.push(rad);
                const aktiv = x.status !== "Av";
                return (
                  <li key={x.navn} className={`kb-rad${aktiv ? "" : " av"}`} {...a(`tilkoblet:${x.navn}`, (el) => (rad.el = el))} style={x.t !== undefined ? { display: "none" } : undefined}>
                    <span className="kb-ikon">{koblingsikon(iKatalog[i] ?? x.navn, kategoriFor(iKatalog[i] ?? x.navn))}</span>
                    <div className="kb-rad-info">
                      <h3 className="kb-rad-navn">{x.navn}</h3>
                      <div className="kb-status">
                        <p className="kb-prikker">
                          <span className="kb-del">
                            <span className={`prikk ${STATUSPRIKK[x.status] ?? ""}`} />
                            {x.status}
                          </span>
                          {aktiv && (
                            <span className="kb-del">
                              <span className="kb-lenkeknapp">{x.verktoy} verktøy</span>
                            </span>
                          )}
                          {aktiv && (
                            <span className="kb-del">
                              <span className="kb-regelknapp sn-lv-regel" {...a(`tilkoblet:${x.navn}.regel`)}>
                                {x.regel}
                                <IkonPil2 str={13} />
                              </span>
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="kb-rad-handlinger">
                      <span className={`bryter${aktiv ? " pa" : ""}`} />
                      <span className="knapp tekst ikonknapp liten" {...a(`tilkoblet:${x.navn}.meny`)}>
                        <IkonPrikker />
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {tilkoblede.length > 0 && (
          <section className="kb-seksjon">
            <h2 className="kb-overskrift">Tilkoblet</h2>
            <ul className="kb-liste">
              {tilkoblede.map((x) => {
                const tid = typeof x.status === "object" ? x.status.t : undefined;
                const st = { el: null as El | null, rad: null as El | null, t: tid };
                statuser.push(st);
                const ok = x.status === "tilkoblet" || typeof x.status === "object";
                return (
                  <li key={x.navn} className="kb-rad" {...a(`kobling:${x.navn}`, (el) => (st.rad = el))}>
                    <span className="kb-ikon">{koblingsikon(x.navn, x.kategori)}</span>
                    <div className="kb-rad-info">
                      <h3 className="kb-rad-navn">{x.navn}</h3>
                      <div className="kb-status">
                        <p className="kb-prikker">
                          <span className="kb-del" {...a(`kobling:${x.navn}.status`)}>
                            {tid !== undefined ? (
                              <>
                                <span className="sn-lv-statusbytte" ref={(el) => void (st.el = el)}>
                                  <span className="prikk" /> Ikke testet
                                </span>
                                <span className="sn-lv-statusbytte" style={{ display: "none" }}>
                                  <span className="prikk ok" /> Tilkoblet
                                </span>
                              </>
                            ) : (
                              <>
                                <span className={`prikk${ok ? " ok" : ""}`} /> {ok ? "Tilkoblet" : "Ikke testet"}
                              </>
                            )}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="kb-rad-handlinger">
                      <span className="bryter pa" />
                      <span className="knapp tekst ikonknapp liten">
                        <IkonPrikker />
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        <section className="kb-seksjon">
          <h2 className="kb-overskrift">Legg til</h2>
          {v.kategorier.map((k) => (
            <div key={k.tittel} className="kb-gruppe" {...a(`kategori:${k.tittel}`)}>
              <h3 className="sd-undertittel kb-gruppetittel">{KATEGORINAVN[k.tittel] ?? k.tittel}</h3>
              <ul className="kb-katalog">
                {k.koblinger.map((x) => (
                  <li key={x.navn}>
                    <span className="kb-katalograd" {...(x.status === undefined ? a(`kobling:${x.navn}`) : {})}>
                      <span className="kb-ikon liten">{koblingsikon(x.navn, k.tittel)}</span>
                      <span className="kb-katalog-navn">{x.navn}</span>
                      {KOBLINGSKATALOG.find((o) => o.navn === x.navn)?.anbefalt && <span className="etikett marine">Anbefalt</span>}
                      {(x.status !== undefined || tilkobletFor(x.navn)) && (() => {
                        const tid = x.status === undefined ? tilkobletFor(x.navn)?.t : undefined;
                        const hake = { el: null as El | null, t: tid ?? -UENDELIG };
                        if (tid !== undefined) nyeHaker.push(hake);
                        return (
                          <span className="kb-lagt-til" ref={(el) => void (hake.el = el)} style={tid !== undefined ? { display: "none" } : undefined}>
                            <IkonHake str={15} />
                          </span>
                        );
                      })()}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
  return {
    node,
    tegn(t) {
      settStil(tilkobletSeksjon, "display", t >= forsteRad ? "" : "none");
      // Nye rader i «Tilkoblet» vokser inn (0,3 s), som i sidepanelet.
      for (const r of nyeRader) {
        const p = seg(t, r.t, r.t + 0.3);
        settStil(r.el, "display", p > 0 ? "" : "none");
        settStil(r.el, "opacity", p < 1 ? kurve("ut", p).toFixed(3) : "");
      }
      for (const h of nyeHaker) settStil(h.el, "display", t >= h.t ? "" : "none");
      for (const s of statuser) {
        if (s.t === undefined || !s.el) continue;
        const ny = s.el.nextElementSibling as El | null;
        const q = seg(t, s.t, s.t + 0.3);
        settStil(s.el, "display", q > 0 ? "none" : "");
        settStil(ny, "display", q > 0 ? "" : "none");
        settStil(ny, "opacity", q.toFixed(3));
      }
    },
  };
}

/* =====================================================================
   Ferdigheter
   ===================================================================== */
const KATEGORIER: { id: FerdigheterSide["ferdigheter"][number]["kategori"]; navn: string; ikon: ReactNode }[] = [
  { id: "jus", navn: "Jus", ikon: <IkonLov /> },
  { id: "forvaltning", navn: "Forvaltning", ikon: <IkonFil /> },
  { id: "skriving", navn: "Skriving", ikon: <IkonVask /> },
  { id: "arbeid", navn: "Arbeid", ikon: <IkonListe /> },
  { id: "annet", navn: "Annet", ikon: <IkonFerdighet /> },
];

function byggFerdigheter(v: FerdigheterSide, lk: Lk): Del {
  const { a, k } = lk;
  let innhold: El | null = null;
  let sokTekst: El | null = null;
  let sokPlass: El | null = null;
  const rader: { tittel: string; el: El | null }[] = [];
  const grupper: { el: El | null; titler: string[] }[] = [];
  // Rulling: overskriften i en kategori (22 px) + rader (43 px) + 26 px luft mellom gruppene. Toppen: 56 + 36 + 28 px.
  // Regnes ut fra det som vises (søket skjuler rader), og aldri forbi slutten av listen.
  const posisjoner = (filter: string) => {
    const pos: Record<string, number> = {};
    let y = 120;
    for (const kat of KATEGORIER) {
      const antall = v.ferdigheter.filter((f) => f.kategori === kat.id && (!filter || f.tittel.toLocaleLowerCase("nb").includes(filter))).length;
      if (!antall) continue;
      pos[kat.id] = y;
      y += 22 + antall * 43 + 26;
    }
    return { pos, slutt: y + 96 };
  };
  const rulleplan = [...(v.rull ?? [])].sort((x, z) => x.t - z.t);

  const node = (
    <div className="side sn-lv-side">
      <div className="sd-innhold sn-lv-rull" ref={(el) => void (innhold = el)}>
        <div className="sd-topp">
          <h1 className="sd-tittel">
            Ferdigheter
            <Info />
          </h1>
          <span className="sd-sok" {...a("sok")}>
            <IkonSok str={16} />
            <span className="sn-lv-sokefelt">
              <span ref={(el) => void (sokTekst = el)} />
              <span className="sn-lv-plassholder" ref={(el) => void (sokPlass = el)}>
                Søk
              </span>
            </span>
          </span>
        </div>
        {KATEGORIER.map((kat) => {
          const liste = v.ferdigheter.filter((f) => f.kategori === kat.id);
          if (!liste.length) return null;
          const g = { el: null as El | null, titler: liste.map((f) => f.tittel) };
          grupper.push(g);
          return (
            <section key={kat.id} className="fe-gruppe" {...a(`kategori:${kat.id}`, (el) => (g.el = el))}>
              <h2 className="sd-undertittel">{kat.navn}</h2>
              <ul className="fe-liste">
                {liste.map((f) => {
                  const rad = { tittel: f.tittel, el: null as El | null };
                  rader.push(rad);
                  return (
                    <li key={f.tittel} ref={(el) => void (rad.el = el)}>
                      <span className="fe-rad" {...a(`ferdighet:${f.tittel}`)}>
                        <span className="fe-ikon">{kat.ikon}</span>
                        <span className="fe-navn">{f.tittel}</span>
                        {f.egen && (
                          <span className="etikett marine" {...a(`ferdighet:${f.tittel}.egen`)}>
                            Egen
                          </span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
  return {
    node,
    tegn(t) {
      const s = skrevetVed(v.sok, t, k.fro + 5);
      settTekst(sokTekst, s.tekst);
      settStil(sokPlass, "display", s.tekst ? "none" : "");
      const f = s.tekst.trim().toLocaleLowerCase("nb");
      for (const r of rader) settStil(r.el, "display", !f || r.tittel.toLocaleLowerCase("nb").includes(f) ? "" : "none");
      for (const g of grupper) settStil(g.el, "display", !f || g.titler.some((x) => x.toLocaleLowerCase("nb").includes(f)) ? "" : "none");
      const { pos, slutt } = posisjoner(f);
      const maks = Math.max(0, slutt - lk.hoyde);
      let yy = 0;
      let fra = 0;
      for (const r of rulleplan) {
        if (t < r.t) break;
        const mal = clamp((pos[r.kategori] ?? 0) - 40, 0, maks);
        const p = kurve("cubic", seg(t, r.t, r.t + Math.max(0.2, r.til - r.t)));
        yy = fra + (mal - fra) * p;
        fra = p >= 1 ? mal : yy;
      }
      settStil(innhold, "transform", yy > 0 ? `translateY(${(-yy).toFixed(1)}px)` : "none");
    },
  };
}

/* =====================================================================
   Prosjektet
   ===================================================================== */
/** Siden «Nytt prosjekt» (NyttProsjekt i sider/Prosjekt.tsx). Ankere: ny.felt:N, ny.felt:N.info, ny.knapp:<tekst>. */
function byggNyttProsjekt(ny: NonNullable<ProsjektSide["ny"]>, lk: Lk): Del {
  const felter = byggFelter(ny.felt, ny.knapper, lk, { prefiks: "ny", stil: "side", fro: lk.k.fro + 13, klikk: lk.k.klikk?.() ?? [] });
  return {
    node: (
      <div className="side sn-lv-side">
        <div className="pr-innhold">
          <h1 className="pr-tittel">Nytt prosjekt</h1>
          <div className="pr-skjema">
            {felter.felt}
            <div className="pr-skjema-knapper">{felter.knapper}</div>
          </div>
        </div>
      </div>
    ),
    tegn: (t) => felter.tegn(t),
  };
}

function byggProsjekt(v: ProsjektSide, lk: Lk): Del {
  if (v.ny) return byggNyttProsjekt(v.ny, lk);
  const { a, k } = lk;
  const hendelser = v.skrivefelt?.hendelser ?? [];
  const skriv = hendelser.find((h): h is Extract<Skrivehendelse, { type: "skriv" }> => h.type === "skriv");
  const send = hendelser.find((h) => h.type === "send")?.t;
  let tekst: El | null = null;
  let plass: El | null = null;
  let markor: El | null = null;
  let sendKnapp: El | null = null;
  const node = (
    <div className="side sn-lv-side">
      <div className="pr-innhold">
        <header className="pr-hode">
          <div className="pr-hode-tekst">
            <h1 className="pr-tittel">
              <span className="pr-navneknapp">{v.navn}</span>
            </h1>
            <div className="pr-mappe">
              <IkonMappe />
              <span>{v.mappe}</span>
            </div>
          </div>
          <span className="knapp tekst ikonknapp liten pr-mer">
            <IkonPrikker />
          </span>
        </header>
        <div className="pr-start" {...a("prosjekt.ny")}>
          <span className="pr-start-felt sn-lv-prfelt">
            <span ref={(el) => void (tekst = el)} />
            <span className="sn-lv-markor" ref={(el) => void (markor = el)} style={{ display: "none" }} />
            <span className="sn-lv-plassholder" ref={(el) => void (plass = el)}>
              Hva skal vi jobbe med i {v.navn}?
            </span>
          </span>
          <span className="pr-send tom" {...a("prosjekt.send", (el) => (sendKnapp = el))}>
            <IkonPil />
          </span>
        </div>
        {/* Sammenfoldet med første linje, som i appen. instrukserApen viser hele feltet. */}
        <section className="pr-instrukser" {...a("prosjekt.instrukser")}>
          <span className="pr-fold" aria-expanded={v.instrukserApen ? "true" : "false"}>
            <IkonHoyre />
            <span>Instrukser</span>
            {!v.instrukserApen && v.instrukser?.trim() && <span className="pr-fold-hint">{v.instrukser.trim().split("\n")[0]}</span>}
          </span>
          {v.instrukserApen && (
            <div className="pr-instruks">
              <div className="felt pr-instruks-felt sn-lv-dfelt omrade">{v.instrukser ?? ""}</div>
            </div>
          )}
        </section>
        {(v.samtaler?.length ?? 0) > 0 && (
          <section className="pr-samtaler">
            <h2 className="pr-seksjon">Samtaler</h2>
            <ul className="pr-liste">
              {v.samtaler!.map((s, i) => (
                <li key={i}>
                  <span className="pr-rad" {...a(`prosjekt.samtale:${i}`)}>
                    <span className="pr-rad-tittel">{s}</span>
                    {/* Som i appen (Prosjekt.tsx): tiden til høyre, slik formaterDato viser den. */}
                    {v.tider?.[i] && <time>{v.tider[i]}</time>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
  return {
    node,
    tegn(t) {
      const sendt = send !== undefined && t >= send + 0.06;
      const s = sendt ? { tekst: "", markor: false, ferdig: true } : skrevetVed(skriv, t, k.fro + 11);
      settTekst(tekst, s.tekst);
      settStil(plass, "display", s.tekst ? "none" : "");
      const aktiv = !!skriv && t >= skriv.t - 0.3 && !sendt;
      settStil(markor, "display", aktiv ? "" : "none");
      settStil(markor, "opacity", !skriv || t < skriv.t || s.markor ? 1 : 0);
      settKlasse(sendKnapp, "tom", !s.tekst);
      trykk(sendKnapp, t, send, 0.9);
    },
  };
}

/* ---------- Velg side ---------- */
export function byggSide(v: Exclude<Visning, { type: "forside" | "samtale" }>, lk: Lk, valg: Visningsvalg): Del {
  void valg;
  switch (v.type) {
    case "lovsok":
      return byggLovsok(v, lk);
    case "sprakvask":
      return byggSprakvask(v, lk);
    case "planlagt":
      return byggPlanlagt(v, lk);
    case "koblinger":
      return byggKoblinger(v, lk);
    case "ferdigheter":
      return byggFerdigheter(v, lk);
    case "prosjekt":
      return byggProsjekt(v, lk);
  }
}

/** Til tester: Markdown i dialoger. */
export const _markdown = markdownTilHtml;
