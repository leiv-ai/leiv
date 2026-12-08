/** @jsxRuntime automatic */
/* =====================================================================
   Forsiden og samtalen i Leiv-vinduet (sider/Samtale.tsx og komponenter/samtale/Logg.tsx).
   Meldinger: brukermelding, svar fra Leiv (ordstrøm, Stoppet, Kopiert, markeringer), verktøylinje, godkjenning
   og systemlinje. Leiv-svar, verktøylinjer og godkjenninger etter hverandre blir én tur, slik som i appen.
   Ankere (under vinduets id): <melding-id> med .avsnitt:N, .tabell(:N), .tabell.hode, .tabell.rad:N, .tabell.kolonne:N,
   .tabell.celle:R:K, .lenke:N, .merk:<id>, .knapper, .kopier, .vask, .provIgjen, .vedlegg:N, .linje, .steg:N, .tittel,
   .vis, .kommando, .forhandsvisning, .tillat, .avsla, .mer, .tillatAlltid, .forslag. En avslått godkjenning uten steg i turen får linjen
   <id>.verktoy (med .linje).
   Hodet: kontekst og meny.
   ===================================================================== */
import type { ReactNode } from "react";
import type { Brukermelding, Forside, Godkjenning, Leivsvar, Melding, Popover, Samtale, Sek, Verktoylinje } from "../../format";
import { IkonFerdighet, IkonHake, IkonHoyre, IkonKopier, IkonKryss, IkonMappe, IkonOppdater, IkonSidepanel } from "../../../komponenter/Ikoner";
import { filmHandling, inputFraFilm, stegTekst } from "../../../komponenter/samtale/stegtekst";
import { FORSLAG_ETTER_SAMTALE, FORSLAG_ETTER_TUR, MENY_NAVN, MENY_TEGN, forslagsbiter } from "../../../komponenter/samtale/tilgangsvalg";
import type { Godkjenningsforesporsel, LoggSteg } from "../../../komponenter/samtale/typer";
import { markdownTilHtml } from "../../../markdown";
import { settAttributt, settKlasse, settStil, settTekst } from "../../stil";
import { clamp, frac, kurve, seg } from "../../tid";
import { type Del, type El, type Lk, Filtype, IkonPrikker, IkonVaskNordlys, Logo, enheterVed, lagStrom, spinn, trykk, visMed } from "./felles";

/** Tiden fra klikket på Tillat/Avslå til kortet lukkes og verktøylinjen svarer. */
const SVARTID = 0.25;
import { type Popoverinfo, byggSkrivefelt } from "./skrivefelt";
import { styrkeForlop } from "./popovere";

const UENDELIG = 1e9;

/* =====================================================================
   Meldinger
   ===================================================================== */

/** Id-er for meldinger uten id: svar1, svar2 …, godkjenning, godkjenning2 …, verktoy1 …, bruker1 … */
function medIder(meldinger: Melding[]): (Melding & { _id: string })[] {
  const teller: Record<string, number> = {};
  return meldinger.map((m) => {
    const type = m.type;
    teller[type] = (teller[type] ?? 0) + 1;
    const n = teller[type];
    const egen = "id" in m && m.id ? m.id : undefined;
    const standard =
      type === "leiv" ? `svar${n}` : type === "godkjenning" ? (n === 1 ? "godkjenning" : `godkjenning${n}`) : type === "verktoy" ? `verktoy${n}` : type === "bruker" ? `bruker${n}` : `system${n}`;
    return { ...m, _id: egen ?? standard };
  });
}

/** Når et Leiv-svar er ferdig strømmet (eller stoppet). */
function svarSlutt(m: Leivsvar, varighet: Sek): Sek {
  return m.stoppet !== undefined ? m.stoppet : m.t + varighet;
}

interface Tur {
  meldinger: (Melding & { _id: string })[];
  start: Sek;
  /** Brukermeldingen turen svarer på (for «arbeider»). */
  fra: Sek;
  slutt: Sek;
  vasket: boolean;
}

/** Hvor lenge et svar strømmer (sekunder). */
function stromtid(m: Leivsvar, fro: number): number {
  const s = lagStrom(m.tekst, "x", [], m.strom ?? 14, fro);
  return s.tider.length ? s.tider[s.tider.length - 1] : 0;
}

export interface Samtaleinfo {
  /** Leiv arbeider (Stopp vises i skrivefeltet). */
  arbeider(t: Sek): boolean;
  stoppKlikk: Sek[];
}

/** Turene i samtalen og når Leiv arbeider. */
function planlegg(meldinger: (Melding & { _id: string })[], fro: number, sceneslutt: Sek): { deler: (Tur | (Melding & { _id: string }))[]; info: Samtaleinfo } {
  const deler: (Tur | (Melding & { _id: string }))[] = [];
  let tur: Tur | null = null;
  let sisteBruker = -UENDELIG;
  const stoppKlikk: Sek[] = [];
  for (const m of meldinger) {
    if (m.type === "bruker" || m.type === "system") {
      tur = null;
      if (m.type === "bruker") sisteBruker = m.t;
      deler.push(m);
      continue;
    }
    const vasket = m.type === "leiv" && !!m.vasket;
    if (!tur || vasket || tur.vasket) {
      tur = { meldinger: [], start: m.t, fra: Math.max(sisteBruker, -UENDELIG), slutt: m.t, vasket };
      deler.push(tur);
    }
    tur.meldinger.push(m);
    let slutt = m.t;
    if (m.type === "leiv") {
      slutt = svarSlutt(m, stromtid(m, fro));
      if (m.stoppet !== undefined) stoppKlikk.push(m.stoppet);
    } else if (m.type === "verktoy") {
      // Uten `ferdig` er linjen ferdig når siste steg er ferdig (høyst 1,5 s etter at det startet).
      // Steg som venter på godkjenning, holdes åpne av godkjenningen (under).
      slutt = m.ferdig ?? Math.max(m.t, ...m.steg.map((s) => s.ferdig ?? s.t + 1.5));
    }
    else if (m.type === "godkjenning") slutt = m.svar ? m.svar.t + SVARTID : sceneslutt;
    tur.slutt = Math.max(tur.slutt, slutt);
  }
  const turer = deler.filter((d): d is Tur => "meldinger" in d);
  return {
    deler,
    info: {
      arbeider: (t) => turer.some((x) => !x.vasket && t >= (x.fra > -UENDELIG ? x.fra : x.start) && t < x.slutt),
      stoppKlikk,
    },
  };
}

/* ---------- Brukermelding ---------- */
function byggBruker(m: Brukermelding & { _id: string }, lk: Lk): Del {
  const { a } = lk;
  let art: El | null = null;
  let boble: El | null = null;
  const node = (
    <article {...a(m._id, (el) => (art = el))} className="logg-bruker" style={{ display: "none" }}>
      {(m.ferdighet || (m.vedlegg?.length ?? 0) > 0) && (
        <ul className="logg-bruker-vedlegg">
          {m.ferdighet && (
            <li className="brikke ferdighet">
              <IkonFerdighet str={14} />
              <span className="navn">{m.ferdighet}</span>
            </li>
          )}
          {(m.vedlegg ?? []).map((v, i) => (
            <li key={i} {...a(`${m._id}.vedlegg:${i}`)} className="brikke">
              <Filtype navn={v} />
              <span className="navn">{v.split("/").pop()}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="logg-boble" ref={(el) => void (boble = el)}>
        {m.tekst}
      </div>
    </article>
  );
  return {
    node,
    tegn(t) {
      if (t < m.t) {
        settStil(art, "display", "none");
        return;
      }
      settStil(art, "display", "");
      const p = seg(t, m.t, m.t + 0.3);
      settStil(art, "max-height", p < 1 ? `${(kurve("ut", p) * 420).toFixed(1)}px` : "none");
      settStil(art, "overflow", p < 1 ? "hidden" : "");
      settStil(boble, "opacity", p < 1 ? kurve("ut", p).toFixed(3) : "");
      settStil(boble, "transform", p < 1 ? `translateY(${((1 - kurve("ut", p)) * 8).toFixed(2)}px)` : "none");
    },
  };
}

/* ---------- Svar fra Leiv (ordstrøm) ---------- */
/**
 * Et svar fra Leiv. Knapperaden (Kopier, vask, Prøv igjen) er som Handlinger i Logg.tsx: én rad per tur, nederst i turen,
 * først når turen er ferdig (ikke mens verktøy eller godkjenninger pågår), og bare på den siste turen.
 */
function byggSvar(m: Leivsvar & { _id: string }, lk: Lk, knapperSynlig: (t: Sek) => boolean, visKnapper: boolean, turSlutt: Sek = -UENDELIG): Del & { slutt: Sek; knapperNode: ReactNode } {
  const { a, k } = lk;
  const fro = k.fro + m.t * 1000;
  const strom = lagStrom(m.tekst, m._id, m.markeringer ?? [], m.strom ?? 14, fro);
  for (const x of strom.mangler) lk.meld(`Fant ikke markeringen «${x}» i svaret ${m._id}. Utdraget må stå i teksten slik den vises, i samme avsnitt, og fet eller kursiv tekst må være med i sin helhet.`);
  const varighet = strom.tider.length ? strom.tider[strom.tider.length - 1] : 0;
  const slutt = svarSlutt(m, varighet);
  let blokk: El | null = null;
  let ord: { el: El; n: number }[] = [];
  let blokker: { el: El; n: number }[] = [];
  let merker: { el: El; id: string }[] = [];
  let peker: El | null = null;
  let stoppet: El | null = null;
  let knapper: El | null = null;
  let kopier: El | null = null;
  let kopiHake: El | null = null;
  let kopiIkon: El | null = null;
  let forrigeN = -1;

  const innhold = (el: HTMLDivElement | null) => {
    if (!el) return;
    ord = Array.from(el.querySelectorAll<HTMLElement>("[data-o]")).map((e) => ({ el: e, n: Number(e.dataset.o) }));
    blokker = Array.from(el.querySelectorAll<HTMLElement>("[data-b]")).map((e) => ({ el: e, n: Number(e.dataset.b) }));
    merker = Array.from(el.querySelectorAll<HTMLElement>("[data-merk]")).map((e) => ({ el: e, id: e.dataset.merk ?? "" }));
    for (const e of Array.from(el.querySelectorAll<HTMLElement>("[data-anker]"))) lk.bok.registrer(lk.visning, e.dataset.anker ?? "", e);
  };

  const node = (
    <div {...a(m._id, (el) => (blokk = el))} className="sn-lv-svar" style={{ display: "none" }}>
      <div className="markdown">
        <div ref={innhold} dangerouslySetInnerHTML={{ __html: strom.html }} />
        <span className="markepeker" ref={(el) => void (peker = el)} style={{ display: "none" }} />
      </div>
      {m.stoppet !== undefined && (
        <div className="logg-system" ref={(el) => void (stoppet = el)} style={{ display: "none" }}>
          Stoppet
        </div>
      )}
    </div>
  );
  const knapperNode = visKnapper && (
        <div {...a(`${m._id}.knapper`, (el) => (knapper = el))} className="logg-handlinger synlig" style={{ display: "none" }}>
          <span {...a(`${m._id}.kopier`, (el) => (kopier = el))} className="logg-ikonknapp">
            <span ref={(el) => void (kopiIkon = el)} style={{ display: "contents" }}>
              <IkonKopier str={16} />
            </span>
            <span ref={(el) => void (kopiHake = el)} style={{ display: "none" }}>
              <IkonHake str={16} />
            </span>
          </span>
          {!m.vasket && (
            <span {...a(`${m._id}.vask`)} className="logg-ikonknapp">
              <IkonVaskNordlys />
            </span>
          )}
          <span {...a(`${m._id}.provIgjen`)} className="logg-ikonknapp">
            <IkonOppdater str={16} />
          </span>
        </div>
  );

  const knapperFra = Math.max(slutt, turSlutt);
  return {
    node,
    slutt,
    knapperNode,
    tegn(t) {
      if (t < m.t) {
        settStil(blokk, "display", "none");
        settStil(knapper, "display", "none");
        return;
      }
      settStil(blokk, "display", "");
      const grense = m.stoppet !== undefined ? Math.min(t, m.stoppet) : t;
      const n = enheterVed(strom.tider, grense - m.t);
      if (n !== forrigeN) {
        for (const o of ord) settStil(o.el, "display", o.n < n ? "" : "none");
        for (const b of blokker) settStil(b.el, "display", b.n < n ? "" : "none");
        forrigeN = n;
      }
      const strommer = t < slutt;
      settStil(peker, "display", strommer ? "" : "none");
      settStil(peker, "opacity", frac(t) < 0.5 ? 1 : 0);
      if (stoppet && m.stoppet !== undefined) {
        const p = seg(t, m.stoppet + 0.2, m.stoppet + 0.4);
        settStil(stoppet, "display", p > 0 ? "" : "none");
        settStil(stoppet, "opacity", p.toFixed(3));
      }
      // Markeringer
      for (const x of merker) {
        const mk = m.markeringer?.find((y) => y.id === x.id);
        if (!mk) continue;
        const p = t < mk.t ? 0 : mk.til !== undefined && t >= mk.til ? clamp(1 - (t - mk.til) / 0.25) : kurve("ut", seg(t, mk.t, mk.t + 0.3));
        settStil(x.el, "--sn-p", p.toFixed(3));
        settKlasse(x.el, "pa", p > 0);
      }
      // Knappene nederst i turen: 0,3 s etter at turen er ferdig
      if (knapper) {
        const p = seg(t, knapperFra + 0.3, knapperFra + 0.6);
        const vis = p > 0 && knapperSynlig(t);
        settStil(knapper, "display", vis ? "" : "none");
        settStil(knapper, "opacity", p.toFixed(3));
        const kopiert = m.kopiert !== undefined && t >= m.kopiert && t < m.kopiert + 1.5;
        settStil(kopiIkon, "display", kopiert ? "none" : "contents");
        settStil(kopiHake, "display", kopiert ? "contents" : "none");
        settStil(kopier, "color", kopiert ? "var(--ok)" : "");
        trykk(kopier, t, m.kopiert);
      }
    },
  };
}

/* ---------- Verktøylinjen ---------- */
interface Stegplan {
  t: Sek;
  ferdig: Sek;
  avslatt?: Sek;
  loggsteg: LoggSteg;
}

/** Et steg uten egen `ferdig` er ferdig senest så lenge etter `t`. */
export const STEG_MAKS = 1.5;

/**
 * Verktøylinjen som en ren funksjon av t: ikon, tekst og om Språkvask står med (som Verktoylinje i Logg.tsx).
 * `hendelser` er når svar fra Leiv og godkjenninger i turen begynner: et steg uten `ferdig` er ferdig når neste steg
 * eller neste hendelse begynner, men høyst 1,5 s etter `t`. Et steg som venter på godkjenning, er ferdig når
 * kortet er besvart.
 */
export function planleggVerktoy(m: Verktoylinje, godkjenninger: Godkjenning[], hendelser: Sek[] = []) {
  const ferdig = m.ferdig ?? UENDELIG;
  // Appen svarer når kortet lukkes (0,25 s etter klikket på Tillat/Avslå), aldri i selve klikket.
  const besvart = (g: Godkjenning) => (g.svar ? g.svar.t + SVARTID : UENDELIG);
  const steg: Stegplan[] = m.steg.map((s, i) => {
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
    return {
      t: s.t,
      ferdig: Math.min(slutt, ferdig),
      avslatt: g?.svar?.valg === "avsla" ? besvart(g) : undefined,
      loggsteg: { id: String(i), navn: s.verktoy, input: inputFraFilm(s) },
    };
  });
  const foresporsler: Godkjenningsforesporsel[] = godkjenninger.map((g, i) => ({ id: String(i), navn: g.verktoy, input: inputFraFilm(g), beskrivelse: g.beskrivelse ?? "" }));
  const venter = (t: Sek) => godkjenninger.some((g) => g.t <= t && t < besvart(g));
  const erVask = (s: Stegplan) => /(^|__)sprakvask$/.test(s.loggsteg.navn);
  const brytpunkter = [...new Set([m.t, ...steg.flatMap((s) => [s.t, s.ferdig, s.avslatt ?? s.t]), ferdig, ...godkjenninger.flatMap((g) => [g.t, g.svar ? besvart(g) : g.t])])]
    .filter((x) => x < UENDELIG)
    .sort((x, y) => x - y);

  /** Linjen ved t: ikon, tekst og om Språkvask står med. */
  const linje = (t: Sek): { synlig: boolean; ikon: "spinner" | "hake" | "kryss"; tekst: string; vask: boolean; prikk: boolean } => {
    const startet = steg.filter((s) => s.t <= t);
    if (!startet.length || t < m.t) return { synlig: false, ikon: "hake", tekst: "", vask: false, prikk: false };
    const ferdigVed = (s: Stegplan) => t >= s.ferdig || t >= ferdig || (s.avslatt !== undefined && t >= s.avslatt);
    const v = venter(t);
    const aktivt = !v && t < ferdig ? [...startet].reverse().find((s) => !ferdigVed(s)) : undefined;
    if (aktivt) {
      const tekst = stegTekst(aktivt.loggsteg, true, foresporsler);
      return { synlig: true, ikon: "spinner", tekst: `${tekst} …`, vask: false, prikk: erVask(aktivt) };
    }
    const vises = v ? startet.filter(ferdigVed) : startet;
    if (v && !vises.length) return { synlig: false, ikon: "hake", tekst: "", vask: false, prikk: false };
    const vasket = vises.some((s) => erVask(s) && s.avslatt === undefined);
    const andre = vises.filter((s) => !erVask(s));
    const avslatte = andre.filter((s) => s.avslatt !== undefined && t >= s.avslatt);
    const brukte = andre.length - avslatte.length;
    const biter: string[] = [];
    if (brukte > 0) biter.push(`Brukte ${brukte} verktøy`);
    if (avslatte.length) {
      biter.push(
        biter.length === 0 && avslatte.length === 1
          ? stegTekst({ ...avslatte[0].loggsteg, feil: true, resultat: "Brukeren avslo handlingen." }, false, foresporsler)
          : `${avslatte.length} avslått`,
      );
    }
    const tekst = biter.length ? biter.join(" · ") : vasket ? "" : "Ferdig";
    return { synlig: true, ikon: avslatte.length ? "kryss" : "hake", tekst: biter.length && vasket ? `${tekst} · ` : tekst, vask: vasket, prikk: false };
  };
  return { ferdig, steg, foresporsler, erVask, brytpunkter, linje };
}

function byggVerktoy(m: Verktoylinje & { _id: string }, lk: Lk, godkjenninger: Godkjenning[], hendelser: Sek[] = []): Del {
  const { a } = lk;
  const { ferdig, steg, foresporsler, erVask, brytpunkter, linje } = planleggVerktoy(m, godkjenninger, hendelser);
  let rot: El | null = null;
  let knapp: El | null = null;
  let spinner: El | null = null;
  let hake: El | null = null;
  let kryss: El | null = null;
  let prikk: El | null = null;
  let tekst: El | null = null;
  let vask: El | null = null;
  let liste: El | null = null;
  const rader: { li: El | null; spinner: El | null; hake: El | null; kryss: El | null; tekst: El | null }[] = steg.map(() => ({ li: null, spinner: null, hake: null, kryss: null, tekst: null }));
  const utfoldetFra = m.utfoldet === true ? -UENDELIG : typeof m.utfoldet === "number" ? m.utfoldet : UENDELIG;

  const node = (
    <div {...a(m._id, (el) => (rot = el))} className="logg-verktoy" style={{ display: "none" }}>
      <span {...a(`${m._id}.linje`, (el) => (knapp = el))} className="logg-verktoy-linje" aria-expanded="false">
        <span className="spinner" ref={(el) => void (spinner = el)} style={{ display: "none" }} />
        <span ref={(el) => void (hake = el)} style={{ display: "contents" }}>
          <IkonHake str={15} />
        </span>
        <span ref={(el) => void (kryss = el)} style={{ display: "none" }}>
          <IkonKryss str={15} />
        </span>
        <span className="prikk nordlys" ref={(el) => void (prikk = el)} style={{ display: "none" }} />
        <span className="logg-verktoy-tekst">
          <span ref={(el) => void (tekst = el)} />
          <span ref={(el) => void (vask = el)} style={{ display: "none" }}>
            <span className="prikk nordlys" /> Språkvasket med NB Borealis
          </span>
        </span>
        <IkonHoyre str={14} className="ikon logg-pil" />
      </span>
      <ul className="logg-steg-liste" ref={(el) => void (liste = el)} style={{ display: "none" }}>
        {steg.map((s, i) => (
          <li key={i} {...a(`${m._id}.steg:${i}`, (el) => (rader[i].li = el))} className="logg-steg">
            <span className="logg-steg-knapp">
              <span className="logg-steg-status">
                <span className="spinner" ref={(el) => void (rader[i].spinner = el)} />
                <span ref={(el) => void (rader[i].hake = el)} style={{ display: "none" }}>
                  <IkonHake str={13} />
                </span>
                <span ref={(el) => void (rader[i].kryss = el)} style={{ display: "none" }}>
                  <IkonKryss str={13} />
                </span>
              </span>
              {erVask(s) && <span className="prikk nordlys" />}
              <span className="logg-steg-tekst" ref={(el) => void (rader[i].tekst = el)} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );

  return {
    node,
    tegn(t) {
      const l = linje(t);
      settStil(rot, "display", l.synlig ? "" : "none");
      if (!l.synlig) return;
      settStil(spinner, "display", l.ikon === "spinner" ? "" : "none");
      settStil(spinner, "transform", spinn(t));
      settStil(hake, "display", l.ikon === "hake" ? "contents" : "none");
      settStil(kryss, "display", l.ikon === "kryss" ? "contents" : "none");
      settStil(prikk, "display", l.prikk ? "" : "none");
      settTekst(tekst, l.tekst);
      settStil(vask, "display", l.vask ? "" : "none");
      // Teksten byttes med en kort toning (0,15 s) ved hvert steg.
      const sist = [...brytpunkter].reverse().find((x) => x <= t) ?? m.t;
      const p = seg(t, sist, sist + 0.15);
      settStil(knapp, "opacity", p < 1 ? (0.35 + 0.65 * p).toFixed(3) : "");
      // Utfoldet: én linje per steg
      const apen = t >= utfoldetFra;
      settAttributt(knapp, "aria-expanded", apen ? "true" : "false");
      settStil(liste, "display", apen ? "" : "none");
      if (!apen) return;
      steg.forEach((s, i) => {
        const r = rader[i];
        settStil(r.li, "display", t >= s.t ? "" : "none");
        const avslatt = s.avslatt !== undefined && t >= s.avslatt;
        const ferdigNa = avslatt || t >= s.ferdig || t >= ferdig;
        settStil(r.spinner, "display", ferdigNa ? "none" : "");
        settStil(r.spinner, "transform", spinn(t));
        settStil(r.hake, "display", ferdigNa && !avslatt ? "contents" : "none");
        settStil(r.kryss, "display", avslatt ? "contents" : "none");
        const ls: LoggSteg = avslatt ? { ...s.loggsteg, feil: true, resultat: "Brukeren avslo handlingen." } : ferdigNa ? { ...s.loggsteg, resultat: "" } : s.loggsteg;
        settTekst(r.tekst, stegTekst(ls, true, foresporsler));
      });
    },
  };
}

/* ---------- Godkjenningskortet ---------- */
function Forhandsvisning({ f }: { f: NonNullable<Godkjenning["forhandsvisning"]> }) {
  if (f.type === "dokument") {
    return (
      <div className="logg-dok">
        <div className="markdown">
          <div dangerouslySetInnerHTML={{ __html: markdownTilHtml(f.innhold) }} />
        </div>
      </div>
    );
  }
  if (f.type === "diff") {
    return (
      <div className="logg-diff">
        <div className="logg-diff-del">
          {f.innhold.split("\n").map((linje, i) => {
            const type = linje.startsWith("+") ? "inn" : linje.startsWith("-") ? "ut" : "lik";
            const tekst = type === "lik" ? linje.replace(/^ {1,2}/, "") : linje.slice(1).replace(/^ /, "");
            return (
              <div key={i} className={`logg-diff-linje ${type}`}>
                <span className="logg-diff-tegn">{type === "ut" ? "−" : type === "inn" ? "+" : " "}</span>
                <span>{tekst || " "}</span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }
  if (f.type === "kommando") return <pre className="logg-forhand">$ {f.innhold.replace(/^\$\s*/, "")}</pre>;
  if (f.type === "epost") return <pre className="logg-forhand logg-forhand-tekst">{f.innhold}</pre>;
  return <pre className="logg-forhand">{f.innhold}</pre>;
}

/**
 * Godkjenninger som er tillatt (Tillat eller Tillat alltid), med tidspunktet for klikket. Til linjen «Mange spørsmål? …»
 * (visForslag i tilgangsvalg.ts): den vises mens et kort venter, når minst 3 er godkjent i turen eller 5 i samtalen.
 */
export interface Godkjentliste {
  iTuren: Sek[];
  iSamtalen: Sek[];
}
const godkjentTider = (meldinger: Melding[]) =>
  meldinger.flatMap((m) => (m.type === "godkjenning" && m.svar && m.svar.valg !== "avsla" ? [m.svar.t] : []));

/**
 * Verktøyene som kjører en kommando (KOMMANDOVERKTOY i src/agent/verktoy.ts). I appen har alle kommandokort i Leivs eget
 * kommandoverktøy ⋯ med «Tillat alltid» (`alltidNokkelFor`). For kommandoer som gjør mer enn å lese og vise filer, viser
 * appen en advarsel før valget lagres. Claude Codes Bash, PowerShell og Monitor får aldri valget, og linjen «Mange
 * spørsmål?» foreslår da bare full tilgang. Filmen viser kortene likt.
 */
const FILM_KOMMANDOVERKTOY = new Set(["kjor_kommando", "Bash", "PowerShell", "Monitor"]);
const FILM_ALLTID_KOMMANDOVERKTOY = new Set(["kjor_kommando"]);

/** true når kortet i filmen har ⋯ med «Tillat alltid» (se `FILM_KOMMANDOVERKTOY`). */
function filmkortHarAlltid(g: Godkjenning): boolean {
  return !FILM_KOMMANDOVERKTOY.has(g.verktoy) || FILM_ALLTID_KOMMANDOVERKTOY.has(g.verktoy);
}

function byggGodkjenning(g: Godkjenning & { _id: string }, lk: Lk, godkjent: Godkjentliste = { iTuren: [], iSamtalen: [] }): Del {
  const { a } = lk;
  const alltid = filmkortHarAlltid(g);
  const valg = alltid ? { alltid: true, full: true } : { alltid: false, full: true };
  const h = filmHandling(g);
  const f = g.forhandsvisning;
  const apenFra = !f ? UENDELIG : f.apen === true ? -UENDELIG : typeof f.apen === "number" ? f.apen : UENDELIG;
  const svar = g.svar;
  const lukkes = svar ? svar.t + SVARTID : UENDELIG;
  let kort: El | null = null;
  let vis: El | null = null;
  let forhand: El | null = null;
  let tillat: El | null = null;
  let avsla: El | null = null;
  let mer: El | null = null;
  let meny: El | null = null;
  let svart: El | null = null;
  let kommando: El | null = null;
  let forslag: El | null = null;
  const node = (
    <div className="logg-godkjenninger">
      <section {...a(g._id, (el) => (kort = el))} className="logg-godkjenning" style={{ display: "none" }}>
        <div className="logg-godkjenning-topp">
          <span {...a(`${g._id}.tittel`)} className="logg-godkjenning-tittel">
            {h.setning}
            {h.mappe && <span className="logg-godkjenning-mappe"> i {h.mappe}</span>}?
          </span>
          {/* Som i appen har hvert kort «Vis» (uten `forhandsvisning` åpner den ingenting i filmen). */}
          <span {...a(`${g._id}.vis`, (el) => (vis = el))} className="knapp tekst liten">
            Vis
          </span>
        </div>
        {/* Kommandoen på én linje under «Kjøre en kommando?», mens forhåndsvisningen er lukket (Logg.tsx). */}
        {h.kommando && (
          <code {...a(`${g._id}.kommando`, (el) => (kommando = el))} className="logg-godkjenning-kommando">
            {h.kommando}
          </code>
        )}
        {f && (
          <div {...a(`${g._id}.forhandsvisning`, (el) => (forhand = el))} className="sn-lv-forhand" style={{ display: "none" }}>
            <Forhandsvisning f={f} />
          </div>
        )}
        <div className="logg-godkjenning-knapper">
          <span {...a(`${g._id}.tillat`, (el) => (tillat = el))} className="knapp primar liten logg-tillat">
            Tillat
          </span>
          <span {...a(`${g._id}.avsla`, (el) => (avsla = el))} className="knapp tekst liten rod">
            Avslå
          </span>
          {alltid && (
            <span className="logg-meny-ramme">
              <span {...a(`${g._id}.mer`, (el) => (mer = el))} className="knapp tekst ikonknapp liten">
                <IkonPrikker />
              </span>
              <span className="popover logg-meny sn-lv-pop" ref={(el) => void (meny = el)} style={{ display: "none" }}>
                <span role="menuitem" {...a(`${g._id}.tillatAlltid`)}>Tillat alltid i denne samtalen</span>
              </span>
            </span>
          )}
        </div>
      </section>
      {svar && (
        <div className="logg-svart" ref={(el) => void (svart = el)} style={{ display: "none" }}>
          {svar.valg === "avsla" ? <IkonKryss str={14} /> : <IkonHake str={14} />} {svar.valg === "avsla" ? "Avslått" : "Tillatt"}
        </div>
      )}
      <p {...a(`${g._id}.forslag`, (el) => (forslag = el))} className="logg-forslag" style={{ display: "none" }}>
        <span>
          {/* Full tilgang fjerner kortet. ⋯ med «Tillat alltid» står ikke på kortene fra Claude Codes Bash (se filmkortHarAlltid). */}
          {forslagsbiter(valg).map((b, i) =>
            "tekst" in b ? (
              b.tekst
            ) : "lenke" in b ? (
              <span key={i} className="logg-forslag-lenke">
                {b.lenke}
              </span>
            ) : (
              <span key={i} role="img" aria-label={MENY_NAVN}>
                {MENY_TEGN}
              </span>
            ),
          )}
        </span>
        <span className="knapp tekst ikonknapp liten logg-forslag-lukk">
          <IkonKryss str={14} />
        </span>
      </p>
    </div>
  );
  return {
    node,
    tegn(t) {
      // Kortet vokser inn (0,35 s), og faller sammen til «✓ Tillatt» 0,25 s etter svaret (0,3 s).
      if (t < g.t) {
        settStil(kort, "display", "none");
        settStil(svart, "display", "none");
        return;
      }
      const inn = seg(t, g.t, g.t + 0.35);
      const ut = seg(t, lukkes, lukkes + 0.3);
      settStil(kort, "display", ut < 1 ? "" : "none");
      const hoyde = inn < 1 ? kurve("ut", inn) * 520 : ut > 0 ? (1 - kurve("ut", ut)) * 520 : -1;
      settStil(kort, "max-height", hoyde >= 0 ? `${hoyde.toFixed(1)}px` : "none");
      settStil(kort, "overflow", hoyde >= 0 ? "hidden" : "");
      settStil(kort, "opacity", inn < 1 ? kurve("ut", inn).toFixed(3) : ut > 0 ? (1 - clamp(ut * 1.6)).toFixed(3) : "");
      const p = seg(t, lukkes + 0.15, lukkes + 0.45);
      settStil(svart, "display", p > 0 ? "" : "none");
      settStil(svart, "opacity", p.toFixed(3));
      // Forhåndsvisningen åpnes (0,3 s) og «Vis» blir «Skjul». Kommandolinjen står bare mens den er lukket.
      settStil(kommando, "display", t >= apenFra ? "none" : "");
      if (f) {
        const pv = seg(t, apenFra, apenFra + 0.3);
        settStil(forhand, "display", t >= apenFra ? "" : "none");
        settStil(forhand, "max-height", pv < 1 ? `${(kurve("ut", pv) * 300).toFixed(1)}px` : "none");
        settStil(forhand, "overflow", pv < 1 ? "hidden" : "");
        settTekst(vis, t >= apenFra ? "Skjul" : "Vis");
        trykk(vis, t, apenFra > -UENDELIG && apenFra < UENDELIG ? apenFra : undefined);
      }
      // «Mange spørsmål? …» mens kortet venter, etter mange godkjenninger (visForslag i tilgangsvalg.ts).
      const venter = t >= g.t + 0.35 && t < (svar ? svar.t : UENDELIG);
      const foer = (x: Sek[]) => x.filter((y) => y <= t).length;
      settStil(forslag, "display", venter && (foer(godkjent.iTuren) >= FORSLAG_ETTER_TUR || foer(godkjent.iSamtalen) >= FORSLAG_ETTER_SAMTALE) ? "" : "none");
      // Svaret: knappen trykkes (0,12 s). Svev 0,3 s før.
      const valgt = svar?.valg === "tillat" ? tillat : svar?.valg === "avsla" ? avsla : svar ? mer : null;
      for (const el of [tillat, avsla, mer]) {
        settKlasse(el, "sn-svev", !!svar && el === valgt && t >= svar.t - 0.3 && t < svar.t + 0.12);
        trykk(el, t, svar && el === valgt ? svar.t : undefined);
      }
      // «Tillat alltid»: menyen står 0,7 s før valget.
      if (svar?.valg === "tillatAlltid") {
        const menyApen = t >= svar.t - 0.7 && t < svar.t + 0.1;
        settStil(meny, "display", menyApen ? "" : "none");
        trykk(mer, t, svar.t - 0.7);
      }
    },
  };
}

/* ---------- Systemlinje ---------- */
function byggSystem(m: Melding & { type: "system"; _id: string }, lk: Lk): Del {
  let el: El | null = null;
  return {
    node: (
      <div {...lk.a(m._id, (x) => (el = x))} className="logg-system" style={{ display: "none" }}>
        {m.tekst}
      </div>
    ),
    tegn(t) {
      visMed(el, seg(t, m.t, m.t + 0.25));
    },
  };
}

/* ---------- Turen: merke, svar, verktøylinje og godkjenninger ---------- */
/**
 * En avslått godkjenning vises i verktøylinjen som «✗ Avslått: <handling>», som i appen. Står ikke steget i en
 * verktøylinje i turen, legges det til i den siste linjen før kortet, eller i en ny linje rett før kortet.
 */
export function medAvslatteSteg(meldinger: (Melding & { _id: string })[]): (Melding & { _id: string })[] {
  let ut = [...meldinger];
  const linjer = () => ut.filter((m): m is Verktoylinje & { _id: string } => m.type === "verktoy");
  for (const g of meldinger) {
    if (g.type !== "godkjenning" || g.svar?.valg !== "avsla") continue;
    const harSteg = linjer().some((l) => l.steg.some((s) => s.verktoy === g.verktoy && (s.fil ?? "") === (g.fil ?? "") && s.t <= g.t + 0.01));
    if (harSteg) continue;
    const steg = { t: g.t, verktoy: g.verktoy, ...(g.fil ? { fil: g.fil } : {}), ...(g.kommando ? { kommando: g.kommando } : {}), ...(g.mottaker ? { mottaker: g.mottaker } : {}) };
    const besvart = g.svar.t + SVARTID;
    const forrige = [...linjer()].reverse().find((l) => l.t <= g.t);
    if (forrige) {
      const ny = { ...forrige, steg: [...forrige.steg, steg].sort((x, y) => x.t - y.t), ...(forrige.ferdig !== undefined ? { ferdig: Math.max(forrige.ferdig, besvart) } : {}) };
      ut = ut.map((m) => (m === forrige ? ny : m));
    } else {
      const i = ut.indexOf(g);
      ut.splice(i, 0, { type: "verktoy", _id: `${g._id}.verktoy`, t: g.t, steg: [steg] });
    }
  }
  return ut;
}

function byggTur(turInn: Tur, lk: Lk, nesteBruker: Sek, iSamtalen: Sek[] = []): Del {
  let art: El | null = null;
  const tur = { ...turInn, meldinger: medAvslatteSteg(turInn.meldinger) };
  const godkjent: Godkjentliste = { iTuren: godkjentTider(tur.meldinger), iSamtalen };
  const godkjenninger = tur.meldinger.filter((m): m is Godkjenning & { _id: string } => m.type === "godkjenning");
  // Når svar og godkjenninger i turen begynner (et steg er ferdig når noe annet begynner).
  const hendelser = tur.meldinger.filter((m) => m.type === "leiv" || m.type === "godkjenning").map((m) => m.t);
  const sisteLeiv = [...tur.meldinger].reverse().find((m) => m.type === "leiv");
  let knapperad: ReactNode = null;
  const deler: Del[] = tur.meldinger.map((m) => {
    if (m.type === "leiv") {
      const svar = byggSvar(m, lk, (t) => t < nesteBruker, m === sisteLeiv && m.knapper !== false, tur.slutt);
      if (m === sisteLeiv) knapperad = svar.knapperNode;
      return svar;
    }
    if (m.type === "verktoy") return byggVerktoy(m, lk, godkjenninger.filter((g) => g.t >= m.t - 0.01), hendelser);
    if (m.type === "godkjenning") return byggGodkjenning(m, lk, godkjent);
    return { node: null, tegn: () => {} };
  });
  const merke: ReactNode = tur.vasket ? (
    <div className="logg-merke borealis">
      <span className="prikk nordlys" /> Språkvasket med NB Borealis
    </div>
  ) : (
    <div className="logg-merke">
      <Logo str={18} />
    </div>
  );
  return {
    node: (
      <article className={`logg-tur${tur.vasket ? " borealis" : ""}`} ref={(el) => void (art = el)} style={{ display: "none" }}>
        {merke}
        {deler.map((d, i) => (
          <div key={i} style={{ display: "contents" }}>
            {d.node}
          </div>
        ))}
        {knapperad}
      </article>
    ),
    tegn(t, tk) {
      settStil(art, "display", t >= tur.start ? "" : "none");
      if (t < tur.start) return;
      for (const d of deler) d.tegn(t, tk);
    },
  };
}

/* =====================================================================
   Visningene
   ===================================================================== */

export interface Visningsvalg {
  popovere: Popover[];
  /** Kontekstpanelet er åpent (Kontekst-knappen er aktiv). */
  panelApen: (t: Sek) => boolean;
  /** Visningens tidsrom (for modellbytter fra modellvelgeren). */
  fra: Sek;
  til: Sek;
  /** Bygger popoverne inne i skrivefeltet. */
  lagPopovere: (lk: Lk, info: Popoverinfo) => Del[];
}

const modellbytter = (v: Visningsvalg) =>
  v.popovere.flatMap((p) => (p.type === "modellvelger" && p.velg && p.velg.t >= v.fra && p.velg.t < v.til ? [{ t: p.velg.t, rad: p.velg.rad, p }] : [])).map((x) => {
    const rad = x.p.type === "modellvelger" ? x.p.deler.flatMap((d) => d.grupper.flatMap((g) => g.rader)).find((r) => r.navn === x.rad) : undefined;
    return { t: x.t, modell: { navn: x.rad, sted: rad?.sted ?? "sky" } as const };
  });

/**
 * Valg under «Styrke» i modellvelgerne i visningens tidsrom: tillegget på knappen i skrivefeltet bytter med dem
 * («Claude Opus 5.5 · Høy», «· Ultracode»), som i appen.
 */
const tilleggbytter = (v: Visningsvalg) =>
  v.popovere.flatMap((p) => {
    if (p.type !== "modellvelger" || !p.styrke) return [];
    return styrkeForlop(p.styrke)
      .slice(1)
      .filter((x) => x.t >= v.fra && x.t < v.til)
      .map((x) => ({ t: x.t, tillegg: x.tillegg }));
  });

/** Modellvelgeren og plussmenyen i visningens tidsrom (knappen som åpnet dem, markeres). */
const apnePopovere = (v: Visningsvalg) =>
  v.popovere.flatMap((p) => (p.type !== "dialog" && p.til > v.fra && p.t < v.til ? [{ type: p.type, t: p.t, til: p.til, velg: p.type === "modellvelger" ? p.velg : undefined }] : []));

export function byggForside(v: Forside, lk: Lk, valg: Visningsvalg): Del {
  const felt = byggSkrivefelt(v.skrivefelt, lk, {
    variant: "stor",
    snarveier: v.snarveier !== false,
    ned: true,
    ekstraTopp: v.prosjekt ? 40 : 0,
    popovere: (info) => valg.lagPopovere(lk, info),
    modellbytter: modellbytter(valg),
    tilleggbytter: tilleggbytter(valg),
    apne: apnePopovere(valg),
  });
  return {
    node: (
      <div className="samtale">
        <div className="samtale-hoved">
          <div className="forside">
            <div className="forside-midt">
              {v.prosjekt && (
                <span className="forside-prosjekt">
                  <IkonMappe str={14} /> {v.prosjekt}
                </span>
              )}
              <h1 className="forside-sporsmal">{v.sporsmal ?? "Hva skal vi jobbe med i dag?"}</h1>
              <div className="forside-felt">{felt.node}</div>
              {felt.snarveier}
            </div>
          </div>
          {felt.overlegg}
        </div>
      </div>
    ),
    tegn: felt.tegn,
  };
}

export function byggSamtale(v: Samtale, lk: Lk, valg: Visningsvalg): Del {
  const { a } = lk;
  const meldinger = medIder(v.meldinger);
  const { deler, info } = planlegg(meldinger, lk.k.fro, lk.k.sceneVarighet);
  const brukere = meldinger.filter((m) => m.type === "bruker").map((m) => m.t);
  const iSamtalen = godkjentTider(meldinger);
  const bygde: Del[] = deler.map((d) => {
    if ("meldinger" in d) {
      const neste = brukere.find((b) => b > d.start) ?? UENDELIG;
      return byggTur(d, lk, neste, iSamtalen);
    }
    if (d.type === "bruker") return byggBruker(d, lk);
    if (d.type === "system") return byggSystem(d, lk);
    return { node: null, tegn: () => {} };
  });
  const felt = byggSkrivefelt(v.skrivefelt, lk, {
    variant: "normal",
    arbeider: info.arbeider,
    stoppKlikk: info.stoppKlikk,
    popovere: (i) => valg.lagPopovere(lk, i),
    modellbytter: modellbytter(valg),
    tilleggbytter: tilleggbytter(valg),
    apne: apnePopovere(valg),
  });
  let kontekst: El | null = null;
  const node = (
    <div className="samtale">
      <div className="samtale-hoved">
        <header className="samtale-hode">
          <div className="samtale-tittel">
            <h1>{v.tittel}</h1>
            {v.mappe !== "" && (
              <span className="samtale-sted">
                <IkonMappe str={13} />
                <span>{v.mappe ?? "Leiv"}</span>
              </span>
            )}
          </div>
          <div className="samtale-hode-knapper">
            <span {...a("kontekst", (el) => (kontekst = el))} className="knapp tekst ikonknapp liten">
              <IkonSidepanel className="ikon speilet" />
            </span>
            <span {...a("meny")} className="knapp tekst ikonknapp liten">
              <IkonPrikker />
            </span>
          </div>
        </header>
        <div className="samtale-strom sn-lv-strom">
          <div className="sn-lv-strom-indre">
            <div className="samtale-logg">
              {bygde.map((d, i) => (
                <div key={i} style={{ display: "contents" }}>
                  {d.node}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="samtale-bunn">
          <div className="samtale-bunn-indre">{felt.node}</div>
        </div>
        {felt.overlegg}
      </div>
    </div>
  );
  return {
    node,
    tegn(t, tk) {
      for (const d of bygde) d.tegn(t, tk);
      felt.tegn(t, tk);
      settKlasse(kontekst, "aktiv", valg.panelApen(t));
    },
  };
}

/** Til tester og andre visninger (prosjekt): samtalens plan. */
export const _intern = { medIder, planlegg, stromtid, planleggVerktoy, medAvslatteSteg, filmkortHarAlltid };
