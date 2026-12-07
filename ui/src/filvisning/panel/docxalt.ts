/*
 * Alt-tekst for bildene i lesevisningen for Word.
 *
 * docx-preview tar ikke med beskrivelsen Word lagrer for et bilde («Alternativ tekst», `wp:docPr/@descr`), så alle
 * bildene manglet alt. Her leses beskrivelsen fra XML-en docx-preview selv har lest (valget `keepOrigin`), og hvert bilde
 * i dokumenttreet får en klasse med et løpenummer før treet tegnes. Etter tegningen får hvert <img> alt-teksten sin, og
 * klassen fjernes. Et bilde uten beskrivelse, et bilde Word har merket som pynt, og et bilde som ikke kan knyttes sikkert
 * til beskrivelsen sin, får `alt=""`.
 *
 * Bildene i treet knyttes til XML-en med relasjons-id-en (`r:embed`) innenfor samme del (dokumentet, topp- og bunntekster,
 * fotnoter). Brukes samme bilde flere ganger med ulik beskrivelse, gjelder rekkefølgen, men bare når antallet stemmer:
 * docx-preview hopper over bilder i tekstbokser og i alternativt innhold den ikke viser.
 *
 * Ren TS uten React. XML-en og treet leses med det minste av DOM-grensesnittet, så testene kan bruke @xmldom/xmldom.
 */

/** Klassen bildene merkes med før tegningen («fv-docx-alt-3»). */
export const ALTKLASSE = "fv-docx-alt-";

/** Det vi bruker av et XML-element (DOM i nettleseren, @xmldom/xmldom i testene). */
interface Xmlelement {
  localName: string | null;
  nodeType: number;
  parentNode: Xmlelement | null;
  childNodes: ArrayLike<Xmlelement>;
  attributes?: ArrayLike<{ localName: string | null; value: string }>;
}
interface Xmldokument {
  getElementsByTagName(navn: string): ArrayLike<Xmlelement>;
}

/** En node i treet docx-preview lager (bare feltene vi bruker). */
interface Treelement {
  type?: string;
  src?: string;
  className?: string;
  children?: unknown[];
}

const barn = (el: Xmlelement, navn: string): Xmlelement | undefined => {
  for (let i = 0; i < el.childNodes.length; i++) {
    const c = el.childNodes[i]!;
    if (c.nodeType === 1 && c.localName === navn) return c;
  }
  return undefined;
};

/** Attributtet med lokalnavnet `navn` («r:embed» → «embed»), som docx-preview leser dem. */
const attr = (el: Xmlelement | undefined, navn: string): string | undefined => {
  const a = el?.attributes;
  if (!a) return undefined;
  for (let i = 0; i < a.length; i++) if (a[i]!.localName === navn) return a[i]!.value;
  return undefined;
};

/** Om beskrivelsen er merket som pynt i Word («Merk som dekorativt», `adec:decorative val="1"`). */
function erPynt(docPr: Xmlelement): boolean {
  const stabel = [docPr];
  while (stabel.length) {
    const el = stabel.pop()!;
    if (el.localName === "decorative") return /^(1|true|on)$/i.test(attr(el, "val") ?? "");
    for (let i = 0; i < el.childNodes.length; i++) if (el.childNodes[i]!.nodeType === 1) stabel.push(el.childNodes[i]!);
  }
  return false;
}

/**
 * Beskrivelsene for bildene i én del, etter relasjons-id-en til bildet, i rekkefølgen de står i XML-en. Tom tekst når
 * bildet ikke har beskrivelse eller er merket som pynt.
 */
export function beskrivelser(xml: Xmldokument): Map<string, string[]> {
  const ut = new Map<string, string[]>();
  const alle = xml.getElementsByTagName("*");
  for (let i = 0; i < alle.length; i++) {
    const pic = alle[i]!;
    if (pic.localName !== "pic") continue;
    const id = attr(barn(barn(pic, "blipFill") ?? pic, "blip"), "embed");
    if (!id) continue;
    // Beskrivelsen står i nærmeste wp:inline eller wp:anchor (et bilde i en tekstboks har sin egen).
    let ramme = pic.parentNode;
    while (ramme && ramme.localName !== "inline" && ramme.localName !== "anchor") ramme = ramme.parentNode;
    const docPr = ramme ? barn(ramme, "docPr") : undefined;
    const tekst = docPr && !erPynt(docPr) ? (attr(docPr, "descr") ?? "").replace(/\s+/g, " ").trim() : "";
    ut.set(id, [...(ut.get(id) ?? []), tekst]);
  }
  return ut;
}

/** Bildene i et tre fra docx-preview, i rekkefølge. */
function bilderITre(rotter: unknown[]): Treelement[] {
  const ut: Treelement[] = [];
  const sett = new Set<unknown>();
  const besok = (node: unknown) => {
    if (!node || typeof node !== "object" || sett.has(node)) return;
    sett.add(node);
    const el = node as Treelement;
    if (el.type === "image") ut.push(el);
    if (Array.isArray(el.children)) for (const c of el.children) besok(c);
  };
  for (const r of rotter) besok(r);
  return ut;
}

/** En del av dokumentet slik docx-preview har den (WordDocument.parts). */
interface Del {
  _xmlDocument?: Xmldokument;
  body?: unknown;
  rootElement?: unknown;
  notes?: unknown;
}

/**
 * Merker bildene i dokumentet fra `parseAsync` (med `keepOrigin: true`) med `ALTKLASSE` og et løpenummer, og gir
 * alt-tekstene i samme rekkefølge. Kalles før `renderDocument`.
 */
export function merkBilder(dokument: unknown): string[] {
  const alt: string[] = [];
  const deler = (dokument as { parts?: unknown } | null)?.parts;
  if (!Array.isArray(deler)) return alt;
  for (const del of deler as Del[]) {
    if (!del || typeof del !== "object") continue;
    const bilder = bilderITre([del.body, del.rootElement, ...(Array.isArray(del.notes) ? del.notes : [])]);
    if (!bilder.length) continue;
    const tekster = del._xmlDocument ? beskrivelser(del._xmlDocument) : new Map<string, string[]>();
    const iTreet = new Map<string, number>();
    for (const b of bilder) iTreet.set(b.src ?? "", (iTreet.get(b.src ?? "") ?? 0) + 1);
    const brukt = new Map<string, number>();
    for (const b of bilder) {
      const id = b.src ?? "";
      const n = brukt.get(id) ?? 0;
      brukt.set(id, n + 1);
      const liste = tekster.get(id) ?? [];
      // Lik rekkefølge når antallet stemmer. Ellers bare når alle bruk av bildet har samme beskrivelse.
      const tekst = liste.length === iTreet.get(id) ? liste[n] : liste.length && liste.every((t) => t === liste[0]) ? liste[0] : "";
      b.className = [b.className, `${ALTKLASSE}${alt.length}`].filter(Boolean).join(" ");
      alt.push(tekst ?? "");
    }
  }
  return alt;
}

/** Gir hvert <img> under `rot` alt-teksten sin fra `merkBilder`, og `alt=""` når den mangler. Fjerner klassen. */
export function settAltTekst(rot: ParentNode, alt: string[]): void {
  for (const img of rot.querySelectorAll("img")) {
    const klasse = [...img.classList].find((k) => k.startsWith(ALTKLASSE));
    const i = klasse ? Number(klasse.slice(ALTKLASSE.length)) : NaN;
    img.setAttribute("alt", Number.isInteger(i) ? (alt[i] ?? "") : "");
    if (klasse) {
      img.classList.remove(klasse);
      if (!img.classList.length) img.removeAttribute("class");
    }
  }
}
