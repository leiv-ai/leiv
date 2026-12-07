/*
 * ⋯ «Flere valg» på bilder og filkort i svaret. En liten meny (role="menu") med piltaster, Home og End. Esc lukker og
 * gir fokus tilbake til knappen. Et punkt er en knapp, eller en lenke (Last ned).
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { IkonHake } from "../../Ikoner";
import { IkonPrikker } from "./ikoner";

export interface Menypunkt {
  etikett: string;
  ikon?: ReactNode;
  /** Knapp: kalles ved valg. Gir den `true` (eller et løfte som gir `true`), står det «Kopiert» et øyeblikk. */
  gjor?: () => unknown;
  /** Lenke: adressen, og filnavnet for `download`. */
  href?: string;
  lastNed?: string;
  /** Et valg som er på eller av (role="menuitemcheckbox"), med en hake når det er på. */
  valgt?: boolean;
  /** Så lenge «Kopiert» står (ms). Standard 900. */
  kopiertMs?: number;
}

type Omrade = { top: number; bottom: number; left: number; right: number };

/** Elementene rundt `el` som ruller (overflow auto eller scroll). */
function rulleforeldre(el: Element): Element[] {
  const ut: Element[] = [];
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (/auto|scroll/.test(`${s.overflowX} ${s.overflowY}`)) ut.push(p);
  }
  return ut;
}

/** Det som er synlig av vinduet innenfor rullecontainerne. */
function synligOmrade(rullere: Element[]): Omrade {
  const o: Omrade = { top: 0, left: 0, bottom: window.innerHeight, right: window.innerWidth };
  for (const el of rullere) {
    const r = el.getBoundingClientRect();
    o.top = Math.max(o.top, r.top);
    o.left = Math.max(o.left, r.left);
    o.bottom = Math.min(o.bottom, r.bottom);
    o.right = Math.min(o.right, r.right);
  }
  return o;
}

const inni = (r: DOMRect, o: Omrade) => r.top >= o.top - 1 && r.bottom <= o.bottom + 1 && r.left >= o.left - 1 && r.right <= o.right + 1;
const utenfor = (r: DOMRect, o: Omrade) => r.bottom <= o.top || r.top >= o.bottom || r.right <= o.left || r.left >= o.right;

export function Flerevalg({
  etikett = "Flere valg",
  punkter,
  klasse = "",
  ikon,
  tittel = "Flere valg",
}: {
  etikett?: string;
  punkter: Menypunkt[];
  klasse?: string;
  /** Ikonet på knappen (standard ⋯). */
  ikon?: ReactNode;
  /** `title` på knappen. */
  tittel?: string;
}) {
  const [apen, settApen] = useState(false);
  const [opp, settOpp] = useState(false);
  const [kopiert, settKopiert] = useState<string | null>(null);
  const ramme = useRef<HTMLDivElement>(null);
  const knapp = useRef<HTMLButtonElement>(null);
  const meny = useRef<HTMLDivElement>(null);
  const menyId = useId();
  const tidtaker = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(tidtaker.current), []);

  const lukk = useCallback((tilbake: boolean) => {
    settApen(false);
    if (tilbake) knapp.current?.focus();
  }, []);

  // Åpner oppover når det ikke er plass under knappen. Menyen legges så i nettleserens øverste lag (popover), på samme
  // sted. Da ligger den over alt annet i Leiv, også over godkjenningskortene, mens svaret den står i, blir i sitt eget lag
  // under kortene. Den følger knappen når siden rulles. Rulles knappen helt ut av samtalen eller panelet den står i, eller
  // menyen over kanten (når den fikk plass der), lukkes menyen, så den ikke blir liggende over resten av Leiv.
  useLayoutEffect(() => {
    if (!apen) return;
    const el = meny.current;
    const r = ramme.current;
    const rullere = r ? rulleforeldre(r) : [];
    const synlig = synligOmrade(rullere);
    const k = knapp.current?.getBoundingClientRect();
    const m = el?.getBoundingClientRect();
    const oppover = k && m ? k.bottom + m.height + 12 > synlig.bottom && k.top - synlig.top > m.height + 12 : false;
    settOpp(oppover);
    let rydd = () => {};
    if (el && r && m && typeof el.showPopover === "function") {
      const start = r.getBoundingClientRect();
      const dx = m.left - start.left;
      // Oppover: menyen slutter 4 px over rammen (som `.svar-meny.opp`).
      const dy = oppover ? -(m.height + 4) : m.top - start.top;
      let passet = false;
      const plasser = () => {
        const n = r.getBoundingClientRect();
        el.style.left = `${n.left + dx}px`;
        el.style.top = `${n.top + dy}px`;
      };
      const flytt = () => {
        plasser();
        const o = synligOmrade(rullere);
        const k = knapp.current?.getBoundingClientRect();
        if (!k || utenfor(k, o) || (passet && !inni(el.getBoundingClientRect(), o))) lukk(false);
      };
      try {
        el.setAttribute("popover", "manual");
        el.showPopover();
        // Nettleserens egne regler for popover (midt på siden, egen farge) og CSS-en for menyen i rammen gjelder ikke her.
        Object.assign(el.style, { position: "fixed", margin: "0", right: "auto", bottom: "auto", color: "inherit" });
        plasser();
        passet = inni(el.getBoundingClientRect(), synligOmrade(rullere));
        window.addEventListener("scroll", flytt, true);
        window.addEventListener("resize", flytt);
        rydd = () => {
          window.removeEventListener("scroll", flytt, true);
          window.removeEventListener("resize", flytt);
        };
      } catch {
        // Uten popover står menyen der CSS-en plasserer den.
        el.removeAttribute("popover");
      }
    }
    el?.querySelector<HTMLElement>("[role='menuitem'], [role='menuitemcheckbox']")?.focus();
    return rydd;
  }, [apen]);

  useEffect(() => {
    if (!apen) return;
    const klikk = (e: PointerEvent) => {
      if (ramme.current && !ramme.current.contains(e.target as Node)) lukk(false);
    };
    document.addEventListener("pointerdown", klikk);
    return () => document.removeEventListener("pointerdown", klikk);
  }, [apen, lukk]);

  const tast = (e: React.KeyboardEvent) => {
    const alle = [...(meny.current?.querySelectorAll<HTMLElement>("[role='menuitem'], [role='menuitemcheckbox']") ?? [])];
    const i = alle.indexOf(document.activeElement as HTMLElement);
    const til = (n: number) => {
      e.preventDefault();
      alle[(n + alle.length) % alle.length]?.focus();
    };
    if (e.key === "ArrowDown") til(i + 1);
    else if (e.key === "ArrowUp") til(i - 1);
    else if (e.key === "Home") til(0);
    else if (e.key === "End") til(alle.length - 1);
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      lukk(true);
    } else if (e.key === "Tab") lukk(false);
  };

  const velg = async (p: Menypunkt) => {
    const svar = await p.gjor?.();
    if (svar === true) {
      settKopiert(p.etikett);
      clearTimeout(tidtaker.current);
      tidtaker.current = setTimeout(() => {
        settKopiert(null);
        lukk(true);
      }, p.kopiertMs ?? 900);
    } else lukk(true);
  };

  return (
    <div className={`svar-meny-ramme${klasse ? ` ${klasse}` : ""}`} ref={ramme}>
      <button
        ref={knapp}
        type="button"
        className="knapp tekst ikonknapp liten svar-ikonknapp"
        aria-label={etikett}
        title={tittel}
        aria-haspopup="menu"
        aria-expanded={apen}
        aria-controls={apen ? menyId : undefined}
        onClick={() => settApen(!apen)}
      >
        {ikon ?? <IkonPrikker />}
      </button>
      {apen && (
        <div ref={meny} id={menyId} className={`popover svar-meny${opp ? " opp" : ""}`} role="menu" aria-label={etikett} onKeyDown={tast}>
          {punkter.map((p) =>
            p.href ? (
              <a key={p.etikett} role="menuitem" tabIndex={-1} href={p.href} download={p.lastNed ?? ""} onClick={() => lukk(true)}>
                {p.ikon}
                <span>{p.etikett}</span>
              </a>
            ) : p.valgt !== undefined ? (
              <button key={p.etikett} type="button" role="menuitemcheckbox" aria-checked={p.valgt} tabIndex={-1} onClick={() => void velg(p)}>
                {p.valgt ? <IkonHake str={16} /> : <span className="svar-meny-tom" aria-hidden="true" />}
                <span>{p.etikett}</span>
              </button>
            ) : (
              <button key={p.etikett} type="button" role="menuitem" tabIndex={-1} onClick={() => void velg(p)}>
                {kopiert === p.etikett ? <IkonHake str={16} /> : p.ikon}
                <span>{kopiert === p.etikett ? "Kopiert" : p.etikett}</span>
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
