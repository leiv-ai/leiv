/*
 * KaTeX lastes først når et svar har matematikk. Biten «katex» med CSS og
 * skrifter hentes med import(), så hovedbunten ikke blir tyngre. Selve settingen skjer i markdown.ts (`KATEX_VALG`),
 * som får KaTeX som valgfri avhengighet og kan testes i Node.
 */
import type { KatexLik } from "../markdown";

let lastet: KatexLik | undefined;
let laster: Promise<KatexLik> | undefined;

/** KaTeX når den alt er lastet, ellers undefined. */
export function katexNaa(): KatexLik | undefined {
  return lastet;
}

/** Laster KaTeX og CSS-en én gang. Mislykkes lastingen, kan den prøves igjen senere. */
export function lastKatex(): Promise<KatexLik> {
  if (lastet) return Promise.resolve(lastet);
  laster ??= Promise.all([import("katex"), import("katex/dist/katex.min.css")])
    .then(([m]) => {
      const k = ((m as { default?: KatexLik }).default ?? m) as KatexLik;
      lastet = k;
      return k;
    })
    .catch((e: unknown) => {
      laster = undefined;
      throw e;
    });
  return laster;
}
