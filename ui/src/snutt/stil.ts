/* =====================================================================
   Skriving til DOM i tegn(t): bare det som har endret seg.
   Hver funksjon husker siste verdi per element og egenskap, så et bilde der ingenting endres, koster nesten ingenting.
   Bruk bare billige egenskaper per bilde: transform, opacity, clip-path, textContent, display og klasser.
   ===================================================================== */

type Node = HTMLElement | SVGElement;

const stiler = new WeakMap<Node, Map<string, string>>();
const tekster = new WeakMap<Node, string>();
const klasser = new WeakMap<Node, Map<string, boolean>>();
const attributter = new WeakMap<Node, Map<string, string | null>>();

/** Setter en CSS-egenskap («opacity», «transform», «--sn-p») når verdien er ny. */
export function settStil(el: Node | null | undefined, egenskap: string, verdi: string | number): void {
  if (!el) return;
  const v = typeof verdi === "number" ? String(verdi) : verdi;
  let m = stiler.get(el);
  if (!m) stiler.set(el, (m = new Map()));
  if (m.get(egenskap) === v) return;
  m.set(egenskap, v);
  el.style.setProperty(egenskap, v);
}

/** Setter textContent når teksten er ny. */
export function settTekst(el: Node | null | undefined, tekst: string): void {
  if (!el || tekster.get(el) === tekst) return;
  tekster.set(el, tekst);
  el.textContent = tekst;
}

/** Slår en klasse av eller på («svev», «trykket», «aktiv») når tilstanden er ny. */
export function settKlasse(el: Node | null | undefined, klasse: string, pa: boolean): void {
  if (!el) return;
  let m = klasser.get(el);
  if (!m) klasser.set(el, (m = new Map()));
  if (m.get(klasse) === pa) return;
  m.set(klasse, pa);
  el.classList.toggle(klasse, pa);
}

/** Setter eller fjerner (null) et attributt når verdien er ny. */
export function settAttributt(el: Node | null | undefined, navn: string, verdi: string | null): void {
  if (!el) return;
  let m = attributter.get(el);
  if (!m) attributter.set(el, (m = new Map()));
  if (m.has(navn) && m.get(navn) === verdi) return;
  m.set(navn, verdi);
  if (verdi === null) el.removeAttribute(navn);
  else el.setAttribute(navn, verdi);
}

/** Viser eller skjuler (display: none) når tilstanden er ny. */
export function settSynlig(el: Node | null | undefined, synlig: boolean): void {
  settStil(el, "display", synlig ? "" : "none");
}
