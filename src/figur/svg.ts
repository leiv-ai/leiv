/**
 * Kontroll av SVG fra figurbarnet. Ren TypeScript uten avhengigheter.
 *
 * SVG-en lages av Vega fra en spesifikasjon agenten kan ha fått fra en angriper. Den lagres i arbeidsmappen og kan åpnes
 * i en nettleser, så den skal aldri inneholde skript, lenker eller noe som henter noe. `sjekkSvg` avviser (kaster) i
 * stedet for å rense: en vasket spesifikasjon gir aldri noe av dette fra Vega, så et treff betyr en feil eller et angrep.
 */

export class Svgfeil extends Error {
  constructor(grunn: string) {
    super(`SVG-en fra figuren ble avvist: ${grunn}`);
    this.name = "Svgfeil";
  }
}

const FORBUDTE_ELEMENTER = new Set(["script", "foreignobject", "image", "a", "iframe", "object", "embed", "style", "handler", "listener", "set", "animate"]);

/** Tegnreferanser i XML («&#117;», «&#x75;», «&amp;»), dekodet én gang, som XML-tolkeren gjør. */
function dekodXml(s: string): string {
  const navngitt: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  return s.replace(/&(#x[0-9a-f]{1,8}|#[0-9]{1,10}|amp|lt|gt|quot|apos);/gi, (hel, ref: string) => {
    if (ref[0] !== "#") return navngitt[ref.toLowerCase()] ?? hel;
    const n = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "�";
  });
}

/**
 * CSS-escape dekodet («u\72l(» og «\75 rl(» er url( for CSS-tolkeren). En SVG fra Leiv skulle sende en forespørsel når
 * den ble åpnet i en nettleser, fordi kontrollen bare så etter «url(».
 */
export function dekodCss(s: string): string {
  return s.replace(/\\([0-9a-f]{1,6})[ \t\n\r\f]?|\\([^\n\r\f0-9a-f])/gi, (_hel, hex: string | undefined, tegn: string | undefined) => {
    if (tegn !== undefined) return tegn;
    const n = parseInt(hex!, 16);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "�";
  });
}

/** Fyll og strek: en farge, none, transparent, currentColor eller url(#id) i samme fil. Aldri «\» eller en adresse. */
const LOVLIG_MALING = /^\s*(none|transparent|currentcolor|#[0-9a-f]{3,8}|[a-z]{3,20}|(rgb|rgba|hsl|hsla)\(\s*[-0-9.,%\s/a-z]{1,60}\)|url\(\s*#[\w.:-]{1,100}\s*\))\s*$/i;
const MALING = new Set(["fill", "stroke", "color", "stop-color", "flood-color", "lighting-color"]);

/** Kaster `Svgfeil` når SVG-en har noe som ikke er lov. Gir SVG-en tilbake når den består. */
export function sjekkSvg(svg: string): string {
  if (typeof svg !== "string" || !svg) throw new Svgfeil("tom");
  // url( er bare lov som url(#id) (klipping og mønstre i samme fil). Gjelder også tekst og stiler, etter at XML- og
  // CSS-escape er dekodet.
  const dekodet = dekodCss(dekodXml(svg));
  for (const m of dekodet.matchAll(/url\s*\(\s*(['"]?)([^)'"]*)/gi)) {
    if (!m[2]!.trim().startsWith("#")) throw new Svgfeil("url( som ikke peker i filen");
  }
  if (/@import/i.test(dekodet)) throw new Svgfeil("@import");
  let i = 0;
  const n = svg.length;
  while (i < n) {
    const lt = svg.indexOf("<", i);
    if (lt < 0) break;
    if (svg.startsWith("<!--", lt)) {
      const slutt = svg.indexOf("-->", lt + 4);
      if (slutt < 0) throw new Svgfeil("uavsluttet kommentar");
      i = slutt + 3;
      continue;
    }
    if (svg[lt + 1] === "!") throw new Svgfeil("<!DOCTYPE, <!ENTITY eller CDATA");
    if (svg[lt + 1] === "?") {
      // Bare XML-deklarasjonen helt først.
      if (svg.slice(0, lt).trim() !== "" || !/^<\?xml\s/i.test(svg.slice(lt))) throw new Svgfeil("prosesseringsinstruksjon");
      const slutt = svg.indexOf("?>", lt);
      if (slutt < 0) throw new Svgfeil("uavsluttet deklarasjon");
      i = slutt + 2;
      continue;
    }
    let p = lt + 1;
    if (svg[p] === "/") p++;
    const navnStart = p;
    while (p < n && /[^\s/>]/.test(svg[p]!)) p++;
    const navn = svg.slice(navnStart, p).toLowerCase();
    const lokalt = navn.includes(":") ? navn.slice(navn.indexOf(":") + 1) : navn;
    if (FORBUDTE_ELEMENTER.has(lokalt)) throw new Svgfeil(`elementet <${navn}>`);
    // Attributtene, med verdier i anførselstegn (en > i en verdi avslutter ikke merket).
    while (p < n && svg[p] !== ">") {
      if (/\s|\//.test(svg[p]!)) {
        p++;
        continue;
      }
      const aStart = p;
      while (p < n && /[^\s=/>]/.test(svg[p]!)) p++;
      const attr = svg.slice(aStart, p).toLowerCase();
      while (p < n && /\s/.test(svg[p]!)) p++;
      let verdi = "";
      if (svg[p] === "=") {
        p++;
        while (p < n && /\s/.test(svg[p]!)) p++;
        const q = svg[p];
        if (q === '"' || q === "'") {
          const slutt = svg.indexOf(q, p + 1);
          if (slutt < 0) throw new Svgfeil("uavsluttet attributt");
          verdi = svg.slice(p + 1, slutt);
          p = slutt + 1;
        } else {
          const vStart = p;
          while (p < n && /[^\s>]/.test(svg[p]!)) p++;
          verdi = svg.slice(vStart, p);
        }
      }
      if (!attr) {
        p++;
        continue;
      }
      const lokalAttr = attr.includes(":") ? attr.slice(attr.indexOf(":") + 1) : attr;
      if (lokalAttr.startsWith("on")) throw new Svgfeil(`attributtet ${attr}`);
      if (lokalAttr === "href" && !verdi.trim().startsWith("#")) throw new Svgfeil(`${attr} som ikke peker i filen`);
      if (MALING.has(lokalAttr) && !LOVLIG_MALING.test(dekodXml(verdi))) throw new Svgfeil(`${attr} som ikke er en farge`);
    }
    if (p >= n) throw new Svgfeil("uavsluttet merke");
    i = p + 1;
  }
  return svg;
}
