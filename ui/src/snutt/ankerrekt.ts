/* =====================================================================
   Boksen til et anker i skjermkoordinater. Vanligvis noden selv (getBoundingClientRect), men en node med
   `data-sn-kolonne="K"` står for hele kolonne K i tabellen den hører til (overskriftscellen og cellene under),
   slik at «svar2.tabell.kolonne:1» rammer inn hele kolonnen.
   ===================================================================== */

export interface Rekt {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export function ankerRekt(el: Element): Rekt {
  const r = el.getBoundingClientRect();
  const k = el.getAttribute("data-sn-kolonne");
  const tabell = k !== null ? el.closest("table") : null;
  if (!tabell) return r;
  let { left, top, right, bottom } = r;
  for (const rad of Array.from(tabell.rows)) {
    const celle = rad.cells[Number(k)];
    if (!celle) continue;
    const c = celle.getBoundingClientRect();
    if (c.width < 0.01 && c.height < 0.01) continue;
    left = Math.min(left, c.left);
    top = Math.min(top, c.top);
    right = Math.max(right, c.right);
    bottom = Math.max(bottom, c.bottom);
  }
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

/**
 * Er midten av ankeret klippet bort av en forelder med overflow (rullet ut av syne i et vindu, eller utenfor en
 * boks)? Da vises ikke det pekeren sikter på, selv om noden har en størrelse. Går opp til `rot` (scenelaget).
 */
export function klippetBort(el: Element, rot: Element | null): boolean {
  const r = ankerRekt(el);
  const x = (r.left + r.right) / 2;
  const y = (r.top + r.bottom) / 2;
  for (let p = el.parentElement; p && p !== rot; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (s.overflowX === "visible" && s.overflowY === "visible") continue;
    const q = p.getBoundingClientRect();
    if (q.width < 0.01 && q.height < 0.01) continue;
    if (x < q.left - 1 || x > q.right + 1 || y < q.top - 1 || y > q.bottom + 1) return true;
  }
  return false;
}
