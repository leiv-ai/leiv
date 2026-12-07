/* Plassering av små popovere (ⓘ-bobler o.l.) som er forankret til en knapp med position:absolute.
   På smal skjerm kan boblen havne utenfor vinduet eller bli klippet av en beholder med overflow.
   Her flyttes den vannrett inn igjen, og den gjøres smalere når det ikke er plass.
   Ren TS uten React, så regnestykket kan testes i Node. */

export interface Grense {
  venstre: number;
  hoyre: number;
}

/** Avstand til kanten av vinduet. */
export const KANTMARG = 16;
/** Avstand til kanten av en beholder som klipper (f.eks. en dialog som ruller). */
const BEHOLDERMARG = 8;

/**
 * Hvor mange piksler boblen må flyttes vannrett for å ligge innenfor grensen.
 * Er den bredere enn grensen, legges venstre kant inntil grensen (teksten brytes da med maksBredde).
 */
export function vannrettForskyvning(boble: { left: number; right: number }, grense: Grense): number {
  let dx = 0;
  if (boble.right > grense.hoyre) dx = grense.hoyre - boble.right;
  if (boble.left + dx < grense.venstre) dx = grense.venstre - boble.left;
  return dx;
}

/** Det vannrette området boblen kan vises i: vinduet minus marg, snevret inn av forfedre som klipper innholdet. */
export function synligOmrade(el: HTMLElement): Grense {
  const bredde = document.documentElement.clientWidth || window.innerWidth;
  const grense = { venstre: KANTMARG, hoyre: bredde - KANTMARG };
  for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
    if (getComputedStyle(p).overflowX === "visible") continue;
    const r = p.getBoundingClientRect();
    grense.venstre = Math.max(grense.venstre, r.left + BEHOLDERMARG);
    grense.hoyre = Math.min(grense.hoyre, r.right - BEHOLDERMARG);
  }
  return grense;
}

/** Flytter (og om nødvendig smalner) en åpen boble så hele teksten er synlig. Trygt å kalle flere ganger. */
export function holdInnenfor(el: HTMLElement): void {
  el.style.translate = "";
  el.style.maxWidth = "";
  const grense = synligOmrade(el);
  const plass = Math.max(0, grense.hoyre - grense.venstre);
  let r = el.getBoundingClientRect();
  if (r.width > plass) {
    el.style.maxWidth = `${Math.floor(plass)}px`;
    r = el.getBoundingClientRect();
  }
  const dx = vannrettForskyvning(r, grense);
  if (dx) el.style.translate = `${Math.round(dx)}px 0`;
}
