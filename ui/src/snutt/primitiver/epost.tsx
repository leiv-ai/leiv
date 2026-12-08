/** @jsxRuntime automatic */
/* =====================================================================
   E-post: innboks og epost. Nøytralt e-postprogram uten produktnavn eller logo.

   Ankere:
   - innboks: rad:N (N fra 0), filter
   - epost: emne, avsender, mottaker, tekst, vedlegg:N, send, status, merk:<id>
   Animasjoner: radene kommer ovenfra (0,06 s mellom), nye rader (med `t`) vokser inn,
   valgt rad får --flate-valgt. Utkast skrives ord for ord, `erstatt` markerer og skriver over, «Send» trykkes (0,12 s)
   og statuslinjen tones inn.
   ===================================================================== */

import type { ReactNode } from "react";
import { IkonBinders, IkonSok } from "../../komponenter/Ikoner";
import type { Epost, Innboks } from "../format";
import { registrer, type Primitiv } from "../primitiv";
import { settKlasse, settStil, settTekst } from "../stil";
import { kurve, markorSynlig, seg } from "../tid";
import { Filflis, glidInn, type N, ordplan, Tekstbok, tall, tegnTekstbok, tonInn, trykkKnapp } from "./dokument";

/** «Innbygger B (oppdiktet)» → «IB». */
export function initialer(navn: string): string {
  const ord = navn
    .replace(/\(.*?\)/g, "")
    .replace(/<.*?>/g, "")
    .split(/[\s@.]+/)
    .filter((o) => /^\p{L}/u.test(o));
  return (ord.length >= 2 ? ord[0][0] + ord[ord.length - 1][0] : (ord[0] ?? "?").slice(0, 2)).toUpperCase();
}

const KORT_INN = { type: "loft", varighet: 0.5, avstand: 24, kurve: "utmyk" } as const;
const KORT_UT = { type: "ton", varighet: 0.3 } as const;
const RADHOYDE = 116;

/* =====================================================================
   innboks
   ===================================================================== */

const innboks: Primitiv<Innboks> = {
  type: "innboks",
  standard: { inn: KORT_INN, ut: KORT_UT, plass: "midt" },
  bygg(e, k) {
    const a = k.ankerProps;
    const rader: N[] = [];
    const valgt = [...(e.valgt ?? [])].sort((x, y) => x.t - y.t);
    for (const v of valgt) if (v.rad < 0 || v.rad >= e.rader.length) k.meld(`valgt: rad ${v.rad} finnes ikke (innboksen har ${e.rader.length} rader, første er 0).`);
    return {
      node: (
        <div className="sn-ib">
          <div className="sn-ib-topp">
            <span className="sn-ib-konto sn-linje">{e.konto ?? "Innboks"}</span>
            <span className="sn-ib-filter" {...a("filter")}>
              <IkonSok str={22} />
              <span className={`sn-linje${e.filter ? "" : " tom"}`}>{e.filter ?? "Søk"}</span>
            </span>
          </div>
          <div className="sn-ib-liste">
            {e.rader.map((r, i) => (
              <div key={i} className="sn-ib-rad" {...a(`rad:${i}`, (el) => (rader[i] = el))}>
                <span className="sn-ib-prikk" />
                <span className="sn-ib-innhold">
                  <span className="sn-ib-linje1">
                    <span className="sn-ib-fra sn-linje">{r.fra}</span>
                    {r.vedlegg && <IkonBinders str={20} className="sn-ib-binders" />}
                    <span className="sn-ib-tid">{r.tid}</span>
                  </span>
                  <span className="sn-ib-emne sn-linje">{r.emne}</span>
                  {r.utdrag && <span className="sn-ib-utdrag sn-linje">{r.utdrag}</span>}
                </span>
              </div>
            ))}
          </div>
        </div>
      ),
      tegn(lokalT, tk) {
        const t = lokalT;
        const fra = e.fra ?? 0;
        let v = -1;
        for (const x of valgt) if (x.t <= t) v = x.rad;
        e.rader.forEach((r, i) => {
          const el = rader[i];
          if (r.t !== undefined && r.t > fra + 0.05) {
            // Ny e-post: raden vokser inn øverst i listen (0,35 s).
            const p = kurve("ut", seg(t, r.t, r.t + 0.35));
            settStil(el, "display", t < r.t ? "none" : "");
            settStil(el, "height", p >= 1 ? "" : `${(RADHOYDE * p).toFixed(1)}px`);
            settStil(el, "opacity", tall(kurve("sine", seg(t, r.t + 0.1, r.t + 0.4))));
          } else glidInn(el, t, fra + 0.15 + i * 0.06, 0.25, 8, tk.redusert);
          // Raden går (et utkast som er sendt): den tones ut og krymper (0,35 s), og radene under glir opp.
          if (r.borte !== undefined && t >= r.borte) {
            const q = kurve("ut", seg(t, r.borte, r.borte + 0.35));
            settStil(el, "display", q >= 1 ? "none" : "");
            settStil(el, "height", q >= 1 ? "" : `${(RADHOYDE * (1 - q)).toFixed(1)}px`);
            settStil(el, "opacity", tall(1 - kurve("sine", seg(t, r.borte, r.borte + 0.2))));
          } else if (r.borte !== undefined && !(r.t !== undefined && r.t > fra + 0.05)) {
            // Før raden går (også etter et hopp bakover): som før.
            settStil(el, "display", "");
            settStil(el, "height", "");
          }
          settKlasse(el, "valgt", i === v);
          // En ulest e-post blir lest når den åpnes.
          settKlasse(el, "ulest", !!r.ulest && !valgt.some((x) => x.rad === i && x.t <= t));
        });
      },
    };
  },
  tekster: () => [],
};

/* =====================================================================
   epost
   ===================================================================== */

/** Avsnitt (tom linje mellom) med linjeskift (to mellomrom eller \n) i hvert. */
function avsnitt(tekst: string): string[][] {
  return tekst
    .trim()
    .split(/\n\s*\n/)
    .map((a) => a.split(/ {2,}\n|\n/).map((l) => l.trimEnd()));
}

const epost: Primitiv<Epost> = {
  type: "epost",
  standard: { inn: KORT_INN, ut: KORT_UT, plass: "midt" },
  bygg(e, k) {
    const a = k.ankerProps;
    const utkast = e.modus === "utkast";
    const bok = new Tekstbok(a, [], e.erstatt ?? [], !!e.skriv);
    const kropp: ReactNode = avsnitt(e.tekst).map((linjer, i) => (
      <p key={i}>
        {linjer.map((l, j) => (
          <span key={j}>
            {j > 0 && <br />}
            {bok.tekst(l)}
          </span>
        ))}
      </p>
    ));
    for (const x of bok.mangler()) k.meld(`Fant ikke ${x} i e-posten «${e.emne}».`);
    for (const x of bok.overlapper()) k.meld(x);
    if (e.send !== undefined && !utkast) k.meld("«send» virker bare i modus «utkast».");
    const tider = e.skriv ? ordplan(bok.ord?.antall ?? 0, e.skriv.fart, k.fro) : [];
    let send: N = null;
    let status: N = null;
    let etikett: N = null;
    let etikettTekst: N = null;
    const vedlegg = e.vedlegg ?? [];
    const meta: [string, string, string][] = [];
    if (e.avsender) meta.push(["Fra", e.avsender, "avsender"]);
    meta.push(["Til", e.mottaker, "mottaker"]);
    if (e.kopi) meta.push(["Kopi", e.kopi, "kopi"]);
    return {
      node: (
        <div className={`sn-ep ${utkast ? "utkast" : "les"}`}>
          <div className="sn-ep-hode">
            {!utkast && <span className="sn-ep-avatar">{initialer(e.avsender ?? e.mottaker)}</span>}
            <div className="sn-ep-hodetekst">
              {utkast && (
                <span className="sn-ep-etikett" ref={(el) => void (etikett = el)}>
                  <span ref={(el) => void (etikettTekst = el)}>Utkast</span>
                </span>
              )}
              <div className="sn-ep-emne" {...a("emne")}>
                {e.emne}
              </div>
              <div className="sn-ep-meta">
                {meta.map(([n, v, anker]) => (
                  <div key={n} className="sn-ep-metarad">
                    <span className="sn-ep-metanavn">{n}</span>
                    <span className="sn-ep-metaverdi sn-linje" {...a(anker)}>
                      {v}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            {e.dato && <span className="sn-ep-dato">{e.dato}</span>}
          </div>
          {vedlegg.length > 0 && (
            <div className="sn-ep-vedlegg">
              {vedlegg.map((v, i) => (
                <span key={i} className="sn-ep-vedleggbrikke" {...a(`vedlegg:${i}`)}>
                  <Filflis navn={v} />
                  <span className="sn-linje">{v}</span>
                </span>
              ))}
            </div>
          )}
          <div className="sn-ep-tekst" {...a("tekst")}>
            {kropp}
          </div>
          {(utkast || e.status) && (
            <div className="sn-ep-fot">
              <span className="sn-ep-status sn-linje" {...a("status", (el) => (status = el))}>
                {e.status?.tekst ?? ""}
              </span>
              {utkast && (
                <span className="sn-ep-send" {...a("send", (el) => (send = el))}>
                  Send
                </span>
              )}
            </div>
          )}
        </div>
      ),
      tegn(lokalT) {
        const t = lokalT;
        let synlige = Infinity;
        let markor = false;
        if (e.skriv) {
          const alle = bok.ord?.antall ?? 0;
          synlige = t < e.skriv.t ? 0 : tider.filter((x) => x <= t - e.skriv!.t).length;
          const slutt = e.skriv.t + (tider.at(-1) ?? 0);
          markor = t >= e.skriv.t && (synlige < alle || (t - slutt < 1.2 && markorSynlig(t - slutt)));
        }
        tegnTekstbok(bok, t, k.fro, synlige, markor);
        if (e.status) tonInn(status, t, e.status.t, 0.3);
        trykkKnapp(send, t, e.send);
        const sendt = e.send !== undefined && t >= e.send + 0.25;
        settKlasse(send, "sendt", e.send !== undefined && t >= e.send);
        settKlasse(etikett, "sendt", sendt);
        settTekst(etikettTekst, sendt ? "Sendt" : "Utkast");
      },
    };
  },
  tekster: () => [],
};

registrer(innboks, epost);
