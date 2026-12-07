/* =====================================================================
   Lydeffektene i en film: hendelsene motoren kjenner, som en ren funksjon av filmen (ingen DOM, ingen lyd).

   Effektene (lydeffekter.ts) spilles av spilleren med Web Audio og legges på MP4-opptaket med samme tider:
   - tast: mykt tastetrykk for hvert tegn som skrives (skrivefeltet, søk, formler, kommandoer og rettinger).
     Tidene er de samme som motoren bruker (skrivetider() med samme frø), så lyden treffer hvert tegn.
   - enter: et dypere trykk når meldingen sendes, med et svakt sus etter.
   - tikk: et lite tikk når et verktøysteg er ferdig, og når noe kopieres.
   - pling: en lav «pling» når et svar fra Leiv kommer.
   - klikk: når pekeren klikker (og en knapp trykkes uten peker).
   - sus: et svakt sus ved overganger mellom scener og når vinduer glir (ikke med redusert bevegelse).
   - pop: et lite «pop» når et kort eller vindu kommer inn midt i en scene.
   ===================================================================== */

import type { Element, LeivVindu, Melding, Scene, Sek, Skrivehendelse, Snutt, Verktoylinje, Godkjenning } from "./format";
import { PEKERVALG } from "./peker";
import { plassBoks } from "./regler";
import { SKRIVING, clamp, froFraTekst, hash01, overgangFor, scenetider, skrivetider } from "./tid";

export type Lydnavn = "tast" | "tastLav" | "enter" | "tikk" | "pling" | "klikk" | "pop" | "susOvergang" | "susVindu" | "susKort" | "susSendt";

export interface Lydhendelse {
  /** Global tid i filmen. */
  t: Sek;
  lyd: Lydnavn;
  /** Lineær forsterkning (som i prøven). */
  styrke: number;
  /** −1 (venstre) til 1 (høyre). */
  pan: number;
  /** Hvilken variant av lyden (tastene og suset varierer litt, som ekte lyd). */
  variant: number;
  /** For sus: stigende (opp) eller fallende (ned) klang. */
  opp?: boolean;
  /** Hva som ga lyden (for testene og feilsøking). */
  kilde: string;
}

export interface Lydvalg {
  /** Redusert bevegelse: ingen sus når vinduer glir. */
  redusert?: boolean;
}

/** Styrkene fra prøven (musikk.py i prøven: lag_effekter). */
export const STYRKE = {
  tast: 0.075,
  enter: 0.143,
  sendt: 0.06,
  tikk: 0.035,
  kopiert: 0.05,
  pling: 0.16,
  klikk: 0.2,
  grip: 0.12,
  overgang: 0.1,
  kortOvergang: 0.05,
  vindu: 0.07,
  pop: 0.1,
  popVindu: 0.12,
  godkjenning: 0.08,
} as const;

/** Antall varianter av hver lyd (lydeffekter.ts lager like mange). */
export const VARIANTER: Record<Lydnavn, number> = {
  tast: 10,
  tastLav: 4,
  enter: 2,
  tikk: 1,
  pling: 1,
  klikk: 3,
  pop: 2,
  susOvergang: 2,
  susVindu: 2,
  susKort: 2,
  susSendt: 2,
};

/** Et verktøysteg uten egen `ferdig` er ferdig senest så lenge etter `t` (samtale.tsx: STEG_MAKS). */
const STEG_MAKS = 1.5;
/** Fra klikket på Tillat/Avslå til kortet lukkes (samtale.tsx: SVARTID). */
const SVARTID = 0.25;
const UENDELIG = 1e9;

/** Kort og vinduer som får et lite «pop» når de kommer inn midt i en scene. Vinduene får det dypere popet. */
const KORT = new Set(["personkort", "kort", "varsel", "lovkort", "stempel", "tidshopp", "sjekkliste", "steg"]);
const VINDUER = new Set(["mappe", "dokument", "artikkel", "tabell", "regneark", "innboks", "epost", "kalender", "kodeeditor", "terminal", "diagram", "appvindu", "leivVindu"]);

/** Tiden når hvert verktøysteg er ferdig, som planleggVerktoy() i primitiver/leiv/samtale.tsx. */
export function stegFerdig(m: Verktoylinje, godkjenninger: Godkjenning[], hendelser: Sek[]): Sek[] {
  const ferdig = m.ferdig ?? UENDELIG;
  const besvart = (g: Godkjenning) => (g.svar ? g.svar.t + SVARTID : UENDELIG);
  return m.steg.map((s, i) => {
    const g = godkjenninger.find((x) => x.verktoy === s.verktoy && (x.fil ?? "") === (s.fil ?? "") && x.t >= s.t - 0.01);
    const egne = new Set(g ? [g.t] : []);
    const neste = Math.min(
      i < m.steg.length - 1 ? m.steg[i + 1].t : UENDELIG,
      ...hendelser.filter((h) => h > s.t + 0.001 && !egne.has(h)),
      ...godkjenninger.filter((x) => x !== g && x.t > s.t + 0.001).map((x) => x.t),
    );
    let slutt = s.ferdig ?? Math.min(neste, s.t + STEG_MAKS);
    if (g) slutt = s.ferdig !== undefined ? Math.max(s.ferdig, besvart(g) < UENDELIG ? besvart(g) : s.ferdig) : besvart(g);
    if (s.ferdig === undefined && !g && slutt > ferdig) slutt = ferdig;
    return Math.min(slutt, ferdig);
  });
}

/** Turene i en samtale: Leiv-svar, verktøylinjer og godkjenninger etter hverandre (som planlegg() i samtale.tsx). */
function turer(meldinger: Melding[]): Melding[][] {
  const ut: Melding[][] = [];
  let tur: Melding[] | null = null;
  for (const m of meldinger) {
    if (m.type === "bruker" || m.type === "system") {
      tur = null;
      continue;
    }
    const vasket = m.type === "leiv" && !!m.vasket;
    if (!tur || vasket || (tur[0]?.type === "leiv" && !!tur[0].vasket)) {
      tur = [];
      ut.push(tur);
    }
    tur.push(m);
  }
  return ut;
}

/** Midten av en plass i scenen (sp), eller null. */
function midtX(plass: unknown): number | null {
  try {
    const [x, , b] = plassBoks(plass as Parameters<typeof plassBoks>[0]);
    return x + b / 2;
  } catch {
    return null;
  }
}
const panFra = (x: number | null, maks = 0.4) => (x === null ? 0 : clamp((x - 960) / 1920, -maks, maks));
const areal = (plass: unknown) => {
  try {
    const [, , b, h] = plassBoks(plass as Parameters<typeof plassBoks>[0]);
    return b * h;
  } catch {
    return 0;
  }
};

/** Alle lydhendelsene i filmen, sortert på tid. */
export function lydhendelser(snutt: Pick<Snutt, "scener" | "varighet">, valg: Lydvalg = {}): Lydhendelse[] {
  const ut: Lydhendelse[] = [];
  const tider = scenetider(snutt.scener);
  let teller = 0;
  /** Neste variant: et fast mønster av hash, så samme film alltid gir samme lyd. */
  const variant = (lyd: Lydnavn) => Math.floor(hash01(++teller * 7919 + 17) * VARIANTER[lyd]);
  const legg = (t: Sek, lyd: Lydnavn, styrke: number, kilde: string, ekstra: Partial<Lydhendelse> = {}) => {
    if (!(t >= 0) || t > snutt.varighet) return;
    ut.push({ t: Math.round(t * 1e4) / 1e4, lyd, styrke, pan: 0, variant: variant(lyd), kilde, ...ekstra });
  };
  /** Tastetrykk for en tekst som skrives fra t0 (samme tider som motoren: skrivetider med samme frø). */
  const skriv = (t0: Sek, tekst: string, fart: number | undefined, fro: number, kilde: string, fra = -UENDELIG, til = UENDELIG) => {
    const tegn = Array.from(tekst);
    const tid = skrivetider(tekst, fart, fro);
    tegn.forEach((c, i) => {
      const t = t0 + tid[i];
      if (t < fra || t >= til) return;
      const lav = c === " " || c === "\n";
      legg(t, lav ? "tastLav" : "tast", STYRKE.tast, kilde, { pan: (hash01(fro + i * 31) - 0.5) * 0.2 });
    });
  };

  snutt.scener.forEach((sc, si) => {
    const S = tider[si].start;
    const slutt = tider[si].slutt;
    const forste = ut.length;
    const natt = (s: Scene | undefined) => !!s && ((s.bakgrunn ?? "flate") === "natt" || s.elementer.some((e) => e.type === "tittelkort" || e.type === "sluttkort"));

    /* ----- Overgangen inn i scenen ----- */
    if (si > 0) {
      const o = overgangFor(sc, snutt.scener[si - 1]);
      if (o.type === "gardin" || (o.type !== "kutt" && natt(sc) !== natt(snutt.scener[si - 1]))) {
        legg(S - 0.05, "susOvergang", STYRKE.overgang, "overgang", { opp: !natt(sc) });
      } else if (o.type !== "kutt" && o.varighet > 0) {
        legg(S - 0.03, "susKort", STYRKE.kortOvergang, "overgang", { opp: true });
      }
    }

    /* ----- Pekeren ----- */
    const klikkTider: Sek[] = [];
    for (const p of sc.peker ?? []) {
      if (p.handling === "klikk") {
        legg(S + p.t, "klikk", STYRKE.klikk, "klikk");
        klikkTider.push(p.t);
      } else if (p.handling === "dobbeltklikk") {
        legg(S + p.t - PEKERVALG.dobbel, "klikk", STYRKE.klikk, "klikk");
        legg(S + p.t, "klikk", STYRKE.klikk, "klikk");
        klikkTider.push(p.t - PEKERVALG.dobbel, p.t);
      } else if (p.handling === "grip") {
        legg(S + p.t, "klikk", STYRKE.grip, "grip");
        klikkTider.push(p.t);
      } else if (p.handling === "slipp") {
        legg(S + p.t, "pop", STYRKE.pop, "slipp", { variant: 1 });
      }
    }
    /** En knapp som trykkes uten at pekeren klikker der (dialoger og vinduer), får sitt eget klikk. */
    const trykk = (t: Sek | undefined, kilde: string) => {
      if (t === undefined || klikkTider.some((k) => Math.abs(k - t) < 0.35)) return;
      legg(S + t, "klikk", STYRKE.klikk * 0.8, kilde);
      klikkTider.push(t);
    };

    /* ----- Elementene ----- */
    /** Når kort og vinduer kommer inn (scenetid): to pop tettere enn 0,25 s blir ett. */
    const popTider: Sek[] = [];
    const elementer = (liste: Element[], toppnivaa: boolean) => {
      liste.forEach((e, i) => {
        const id = e.id ?? (toppnivaa ? `_e${i}` : "");
        const fro = froFraTekst(id);
        // Kommer inn midt i scenen.
        if ((KORT.has(e.type) || VINDUER.has(e.type)) && e.fra !== undefined && e.fra >= 0.3 && e.fra < sc.varighet - 0.3 && !popTider.some((x) => Math.abs(x - e.fra!) < 0.25)) {
          const vindu = VINDUER.has(e.type);
          legg(S + e.fra + 0.03, "pop", vindu ? STYRKE.popVindu : STYRKE.pop, `inn:${e.type}`, { variant: vindu ? 1 : 0, pan: panFra(midtX(e.plass), vindu ? 0.4 : 0.25) });
          popTider.push(e.fra);
        }
        // Vinduer som glir eller endrer størrelse.
        let plass: unknown = e.plass;
        (e.flytt ?? []).forEach((f) => {
          if (!valg.redusert) {
            const x0 = midtX(plass);
            const x1 = midtX(f.plass);
            const opp = areal(f.plass) <= areal(plass);
            legg(S + f.t, "susVindu", STYRKE.vindu, "flytt", { opp, pan: x0 !== null && x1 !== null ? clamp((x1 - x0) / 1920, -0.4, 0.4) : 0 });
          }
          plass = f.plass;
        });
        switch (e.type) {
          case "gruppe":
            elementer(e.barn, false);
            break;
          case "leivVindu":
            leivVindu(e, fro);
            break;
          case "appvindu":
            if (e.sok) skriv(S + e.sok.t, e.sok.tekst, 18, fro, "sok");
            (e.felt ?? []).forEach((f, n) => f.t !== undefined && skriv(S + f.t, f.verdi, 30, fro + n * 13, "felt"));
            trykk(e.trykk?.t, "trykk");
            break;
          case "regneark":
            for (const f of e.formler ?? []) skriv(S + f.t, f.tekst, f.fart ?? 24, fro, "formel");
            break;
          case "terminal":
            e.linjer.forEach((l, n) => {
              if (l.type !== "kommando") return;
              const tid = skrivetider(l.tekst, l.fart ?? 30, fro + n * 17);
              skriv(S + l.t, l.tekst, l.fart ?? 30, fro + n * 17, "kommando");
              const ferdig = l.t + (tid.at(-1) ?? 0);
              const neste = e.linjer[n + 1]?.t ?? sc.varighet;
              legg(S + Math.min(neste - 0.05, ferdig + 0.3), "enter", STYRKE.enter * 0.8, "kommando");
            });
            break;
          case "dokument":
          case "epost":
            for (const r of e.erstatt ?? []) {
              if (r.til === "") legg(S + r.t + 0.25, "tast", STYRKE.tast, "slett");
              else skriv(S + r.t + 0.25, r.til, r.fart, fro, "retting");
            }
            if (e.type === "epost") trykk(e.send, "send");
            break;
          case "sjekkliste":
            for (const p of e.punkter) if (p.t > 0.2) legg(S + p.t, "tikk", STYRKE.kopiert * 0.8, "sjekkliste");
            break;
          case "steg":
            for (const f of e.ferdig ?? []) if (f.t > 0.2) legg(S + f.t, "tikk", STYRKE.kopiert * 0.8, "steg");
            break;
        }
      });
    };

    /** Leiv-vinduet: skrivefeltet, samtalen, popoverne og sidene. */
    const leivVindu = (e: LeivVindu, fro: number) => {
      const visninger = [...e.visninger].sort((a, b) => a.fra - b.fra);
      visninger.forEach((v, i) => {
        const fra = v.fra;
        const til = visninger[i + 1]?.fra ?? sc.varighet;
        const iVisning = (t: Sek) => t > fra + 0.05 && t < til;
        const vis = v.visning;
        // Skrivefeltet (forsiden, samtalen og prosjektet): samme frø og rekkefølge som planleggFelt() i skrivefelt.tsx.
        const sf = "skrivefelt" in vis ? vis.skrivefelt : undefined;
        if (sf?.hendelser) {
          const frø = fro + i * 977;
          const hendelser = [...sf.hendelser].sort((a, b) => a.t - b.t);
          hendelser.forEach((h: Skrivehendelse, n) => {
            if (h.t < fra - 0.5 || h.t >= til) return;
            if (h.type === "skriv") skriv(S + h.t, h.tekst, h.fart, frø + n * 131, "skriv", S + fra - 0.5, S + til);
            else if (h.type === "erstatt") skriv(S + h.t + 0.25, h.til, h.fart, frø + n * 131, "skriv", S + fra - 0.5, S + til);
            else if (h.type === "slett") {
              const fart = h.fart ?? SKRIVING.slettFart;
              for (let k = 0; k < h.antall; k++) legg(S + h.t + k / fart, "tast", STYRKE.tast * 0.85, "slett");
            } else if (h.type === "send") {
              // Sendt med Enter, eller med et klikk på send-knappen (da høres klikket i stedet).
              if (!klikkTider.some((k) => Math.abs(k - h.t) < 0.2)) legg(S + h.t, "enter", STYRKE.enter, "send");
              legg(S + h.t + 0.05, "susSendt", STYRKE.sendt, "send", { opp: true });
            }
          });
        }
        if (vis.type === "samtale") {
          for (const tur of turer(vis.meldinger)) {
            const godkjenninger = tur.filter((m): m is Godkjenning => m.type === "godkjenning");
            const hendelser = tur.filter((m) => m.type === "leiv" || m.type === "godkjenning").map((m) => m.t);
            for (const m of tur) {
              if (m.type === "verktoy") {
                const ferdig = stegFerdig(m, godkjenninger.filter((g) => g.t >= m.t - 0.01), hendelser);
                for (const t of ferdig) if (t < UENDELIG && iVisning(t)) legg(S + t, "tikk", STYRKE.tikk, "steg", { pan: 0.2 });
              } else if (m.type === "leiv") {
                if (iVisning(m.t)) legg(S + m.t, "pling", STYRKE.pling, "svar");
                if (m.kopiert !== undefined && iVisning(m.kopiert)) legg(S + m.kopiert, "tikk", STYRKE.kopiert, "kopiert");
              } else if (m.type === "godkjenning" && iVisning(m.t)) {
                legg(S + m.t, "pop", STYRKE.godkjenning, "godkjenning", { variant: 0 });
              }
            }
          }
        } else if (vis.type === "lovsok") {
          if (vis.sok && iVisning(vis.sok.t + 0.1)) skriv(S + vis.sok.t, vis.sok.tekst, vis.sok.fart, fro, "sok");
        } else if (vis.type === "sprakvask") {
          for (const k of vis.kjoringer) {
            const ferdig = k.t + (k.varighet ?? 2);
            if (iVisning(ferdig)) legg(S + ferdig, "pling", STYRKE.pling * 0.8, "vask");
          }
          if (vis.kopiert !== undefined && iVisning(vis.kopiert)) legg(S + vis.kopiert, "tikk", STYRKE.kopiert, "kopiert");
        } else if (vis.type === "planlagt") {
          const s = vis.skjema;
          if (s && typeof s.navn !== "string") skriv(S + s.navn.t, s.navn.tekst, s.navn.fart, fro + 3, "skjema");
          if (s && typeof s.oppdrag !== "string") skriv(S + s.oppdrag.t, s.oppdrag.tekst, s.oppdrag.fart, fro + 7, "skjema");
          if (vis.kjor) {
            const ferdig = vis.kjor.t + (vis.kjor.varighet ?? 3);
            if (iVisning(ferdig)) legg(S + ferdig, "tikk", STYRKE.kopiert, "kjoring");
          }
        } else if (vis.type === "prosjekt" && vis.ny) {
          vis.ny.felt.forEach((f) => {
            if ((f.type === "tekst" || f.type === "tekstomrade") && f.skriv) skriv(S + f.skriv.t, f.skriv.tekst, f.skriv.fart, fro + 13, "felt");
          });
        }
      });
      for (const p of e.popovere ?? []) {
        if (p.type === "modellvelger" && p.sok) skriv(S + p.sok.t, p.sok.tekst, undefined, fro + 17, "sok");
        if (p.type === "dialog") {
          for (const f of p.felt ?? []) {
            if ((f.type === "tekst" || f.type === "tekstomrade") && f.skriv) skriv(S + f.skriv.t, f.skriv.tekst, f.skriv.fart, fro + 13, "felt");
            if (f.type === "kode" && f.kopiert !== undefined) legg(S + f.kopiert, "tikk", STYRKE.kopiert, "kopiert");
          }
          trykk(p.trykk?.t, "trykk");
        }
      }
    };

    elementer(sc.elementer, true);
    // Ingenting etter at scenen er slutt (overgangen til neste scene har sin egen lyd).
    for (let k = ut.length - 1; k >= forste; k--) if (ut[k].t > slutt + 0.01) ut.splice(k, 1);
  });

  ut.sort((a, b) => a.t - b.t || a.lyd.localeCompare(b.lyd));
  // To klikk nesten samtidig (peker og knapp) blir ett.
  return ut.filter((h, i) => !(h.lyd === "klikk" && ut.slice(Math.max(0, i - 3), i).some((x) => x.lyd === "klikk" && h.t - x.t < 0.06)));
}

/** Indeksen til første hendelse ved eller etter t (binærsøk i en sortert liste). */
export function forsteEtter(hendelser: readonly { t: Sek }[], t: Sek): number {
  let lo = 0;
  let hi = hendelser.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (hendelser[m].t < t) lo = m + 1;
    else hi = m;
  }
  return lo;
}
