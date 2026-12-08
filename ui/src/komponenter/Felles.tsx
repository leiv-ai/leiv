import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { IkonHake, IkonKopier, IkonKryss } from "./Ikoner";
import { markdownTilHtml } from "../markdown";
import logoSvg from "../assets/logo.svg?raw";
import ordmerkeSvg from "../assets/ordmerke.svg?raw";

/* ---------- Logo: nordlyset i naturlige farger over polarnatten ---------- */
// Id-ene i logo.svg har prefikset «lv-»; hvert eksemplar får sitt eget, så flere logoer kan stå på samme side.
export function Logo({ str = 32, etikett = "Leiv" }: { str?: number; etikett?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const html = useMemo(
    () =>
      logoSvg
        .replace(/lv-/g, `lv${id}-`)
        .replace(/<title>.*?<\/title>/, "")
        .replace(/width="64" height="64"/, `width="${str}" height="${str}"`)
        .replace(/aria-label="Leiv"/, `aria-label="${etikett}"`),
    [id, str, etikett],
  );
  return <span className="logo" style={{ width: str, height: str, display: "inline-flex", flex: "none" }} dangerouslySetInnerHTML={{ __html: html }} />;
}

/* ---------- Ordmerke: «Leiv» som konturer (Sora 700), i-prikken er ledestjernen ---------- */
// Bokstavene følger currentColor. Grunnlinjen ligger på y = 0 og versalhøyden er 73 i ordmerke.svg;
// det som stikker over versalene er ledestjernen.
const OM_VB = (/viewBox="([^"]+)"/.exec(ordmerkeSvg)?.[1] ?? "0 -80 187.5 80").split(/\s+/).map(Number);
const OM_FORHOLD = OM_VB[2] / OM_VB[3];
const OM_OVER = (-OM_VB[1] - 73) / OM_VB[3];

export function Ordmerke({ hoyde = 15 }: { hoyde?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const bredde = Math.round(hoyde * OM_FORHOLD * 100) / 100;
  const html = useMemo(() => {
    let svg = ordmerkeSvg.replace(/<!--[\s\S]*?-->\s*/g, "").replace(/<title>.*?<\/title>\s*/, "");
    // Under 20 px blir gradienten i ledestjernen grumsete – da brukes én farge (--lv-prikk, satt per tema i skall.css).
    if (hoyde < 20) svg = svg.replace('fill="url(#lv-om-prikk)"', 'style="fill:var(--lv-prikk,#0FA27A)"');
    return svg
      .replace(/lv-om-/g, `lv${id}-om-`)
      .replace(/width="[^"]*" height="[^"]*"/, `width="${bredde}" height="${hoyde}"`);
  }, [id, hoyde, bredde]);
  // Negativ toppmarg: versalene (ikke ledestjernen over dem) sentreres mot det som står ved siden av.
  return (
    <span
      className="ordmerke"
      style={{ width: bredde, height: hoyde, marginTop: -Math.round(hoyde * OM_OVER * 100) / 100, display: "inline-flex", flex: "none" }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/* ---------- Markdown (rå HTML i modellsvar vises som tekst, ikke kjøres – se ../markdown.ts) ---------- */
export function Markdown({ tekst, strommer = false }: { tekst: string; strommer?: boolean }) {
  const html = useMemo(() => markdownTilHtml(tekst), [tekst]);
  return (
    <div className="markdown">
      <div dangerouslySetInnerHTML={{ __html: html }} />
      {strommer && <span className="markepeker" />}
    </div>
  );
}

/* ---------- Modal ---------- */
/** Åpne dialoger, innerst sist. */
const APNE_MODALER: HTMLElement[] = [];
const FOKUSERBARE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Dialog: role=dialog, aria-modal, tittel som navn, Esc lukker, Tab holdes inne og fokus går tilbake ved lukking.
 * `beskrevetAv` er id-en til teksten skjermlesere skal lese etter navnet (aria-describedby), for eksempel en advarsel.
 */
export function Modal({ tittel, lukk, children, fot, bredde, klasse, hode, beskrevetAv }: {
  tittel: ReactNode;
  lukk: () => void;
  children: ReactNode;
  fot?: ReactNode;
  bredde?: number;
  klasse?: string;
  /** Små knapper i hodet ved siden av Lukk (f.eks. en ⓘ). Står utenfor tittelen, så de blir ikke en del av dialognavnet. */
  hode?: ReactNode;
  /** Id-en til teksten som beskriver dialogen (aria-describedby). */
  beskrevetAv?: string;
}) {
  const tittelId = useId();
  const panel = useRef<HTMLDivElement>(null);
  // Elementet som hadde fokus før dialogen åpnet (fanges i render, før autoFocus i dialogen flytter fokus).
  const [forrige] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));

  const lukkRef = useRef(lukk);
  useLayoutEffect(() => {
    lukkRef.current = lukk;
  });

  useEffect(() => {
    const p = panel.current;
    if (!p) return;
    if (!p.contains(document.activeElement)) {
      const felt = p.querySelector<HTMLElement>(".modal-kropp :is(input, textarea, select):not([disabled])");
      (felt ?? p).focus({ preventScroll: true });
    }
    APNE_MODALER.push(p);

    // Tastene lyttes på dokumentet, så Esc og Tab virker også når fokus har falt ut av dialogen
    // (f.eks. når knappen som hadde fokus forsvant). Bare den øverste dialogen svarer.
    const tast = (e: globalThis.KeyboardEvent) => {
      if (APNE_MODALER[APNE_MODALER.length - 1] !== p || e.defaultPrevented || e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        lukkRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const alle = [...p.querySelectorAll<HTMLElement>(FOKUSERBARE)].filter((el) => el.getClientRects().length > 0);
      if (!alle.length) {
        e.preventDefault();
        p.focus();
        return;
      }
      const forste = alle[0];
      const siste = alle[alle.length - 1];
      const aktiv = document.activeElement;
      if (e.shiftKey && (aktiv === forste || aktiv === p || !p.contains(aktiv))) {
        e.preventDefault();
        siste.focus();
      } else if (!e.shiftKey && (aktiv === siste || !p.contains(aktiv))) {
        e.preventDefault();
        forste.focus();
      }
    };
    document.addEventListener("keydown", tast);

    return () => {
      document.removeEventListener("keydown", tast);
      const i = APNE_MODALER.lastIndexOf(p);
      if (i >= 0) APNE_MODALER.splice(i, 1);
      const aktiv = document.activeElement;
      const fortsattHer = !aktiv || aktiv === document.body || p.contains(aktiv);
      if (fortsattHer && forrige?.isConnected) forrige.focus({ preventScroll: true });
    };
  }, [forrige]);

  return (
    <div className="modal-bakgrunn" onMouseDown={(e) => e.target === e.currentTarget && lukk()}>
      <div
        ref={panel}
        className={`modal${klasse ? ` ${klasse}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tittelId}
        aria-describedby={beskrevetAv}
        tabIndex={-1}
        style={bredde ? { width: `min(${bredde}px, 100%)` } : undefined}
      >
        <div className="modal-hode">
          <h3 id={tittelId}>{tittel}</h3>
          {hode}
          <button type="button" className="knapp tekst ikonknapp liten modal-lukk" onClick={lukk} aria-label="Lukk" title="Lukk (Esc)">
            <IkonKryss />
          </button>
        </div>
        <div className="modal-kropp">{children}</div>
        {fot && <div className="modal-fot">{fot}</div>}
      </div>
    </div>
  );
}

/** Av/på-bryter. `på` er et eldre navn på `pa` og virker fortsatt. */
export function Bryter({ pa, på, endre, etikett, title, disabled, id, beskrevetAv }: {
  pa?: boolean;
  /** @deprecated Bruk `pa`. */
  på?: boolean;
  endre: (v: boolean) => void;
  etikett: string;
  title?: string;
  disabled?: boolean;
  id?: string;
  /** Id-en til en synlig forklaring under eller ved siden av bryteren (`aria-describedby`). */
  beskrevetAv?: string;
}) {
  const verdi = pa ?? på ?? false;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={verdi}
      aria-label={etikett}
      aria-describedby={beskrevetAv}
      title={title}
      id={id}
      className="bryter"
      disabled={disabled}
      onClick={() => endre(!verdi)}
    />
  );
}

/** Legger teksten på utklippstavlen. Sann når det gikk. */
export async function kopierTekst(tekst: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(tekst);
    return true;
  } catch {
    const felt = document.createElement("textarea");
    felt.value = tekst;
    felt.setAttribute("readonly", "");
    felt.style.position = "fixed";
    felt.style.opacity = "0";
    document.body.appendChild(felt);
    felt.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {}
    felt.remove();
    return ok;
  }
}

/** Kopier-knapp. Med `ikon` vises bare ikonet (navnet ligger i aria-label og title). */
export function KopierKnapp({ tekst, etikett = "Kopier", ikon = false, klasse = "" }: { tekst: string; etikett?: string; ikon?: boolean; klasse?: string }) {
  const [kopiert, settKopiert] = useState(false);
  const tidtaker = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(tidtaker.current), []);
  const navn = kopiert ? "Kopiert" : etikett;
  return (
    <button
      type="button"
      className={`knapp tekst liten kopier-knapp${ikon ? " ikonknapp" : ""}${kopiert ? " kopiert" : ""}${klasse ? ` ${klasse}` : ""}`}
      aria-label={ikon ? navn : undefined}
      title={ikon ? navn : undefined}
      onClick={async () => {
        if (!(await kopierTekst(tekst))) return;
        settKopiert(true);
        clearTimeout(tidtaker.current);
        tidtaker.current = setTimeout(() => settKopiert(false), 1500);
      }}
    >
      {kopiert ? <IkonHake str={15} /> : <IkonKopier str={15} />}
      {!ikon && <span aria-live="polite">{navn}</span>}
    </button>
  );
}

export function Fremdrift({ andel, nordlys = false, etikett = "Fremdrift" }: { andel: number; nordlys?: boolean; etikett?: string }) {
  const prosent = Math.round(Math.max(0, Math.min(1, andel)) * 100);
  return (
    <div className={`fremdrift${nordlys ? " nordlys" : ""}`} role="progressbar" aria-label={etikett} aria-valuenow={prosent} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ width: `${Math.max(2, prosent)}%` }} />
    </div>
  );
}

/** Liten fremdriftsring i temafargene. */
export function Ring({ andel, str = 76, tekst = true }: { andel: number; str?: number; tekst?: boolean }) {
  const strek = Math.max(2.5, Math.round(str / 12));
  const r = str / 2 - strek / 2 - 1;
  const omkrets = 2 * Math.PI * r;
  const a = Math.max(0, Math.min(1, andel));
  return (
    <svg className="ring" width={str} height={str} viewBox={`0 0 ${str} ${str}`} aria-hidden="true">
      <circle cx={str / 2} cy={str / 2} r={r} style={{ stroke: "var(--flate-3)" }} strokeWidth={strek} fill="none" />
      {a > 0 && (
        <circle
          cx={str / 2}
          cy={str / 2}
          r={r}
          style={{ stroke: "var(--primar)", transition: "stroke-dashoffset 0.3s" }}
          strokeWidth={strek}
          fill="none"
          strokeDasharray={omkrets}
          strokeDashoffset={omkrets * (1 - a)}
          strokeLinecap="round"
          transform={`rotate(-90 ${str / 2} ${str / 2})`}
        />
      )}
      {tekst && (
        <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" style={{ fill: "var(--tekst)" }} fontSize={str / 4.6} fontFamily="inherit" fontWeight="700">
          {Math.round(a * 100)} %
        </text>
      )}
    </svg>
  );
}

export function formaterDato(iso: string): string {
  const d = new Date(iso);
  const idag = new Date();
  if (d.toDateString() === idag.toDateString()) return d.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("nb-NO", { day: "numeric", month: "short" });
}

export function kortSti(sti: string, hjem?: string): string {
  if (hjem && sti.startsWith(hjem)) return "~" + sti.slice(hjem.length);
  return sti;
}
