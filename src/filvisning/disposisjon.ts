/**
 * Disposisjonen til en pptx: tittel, punkter og talenotater per lysbilde. Brukes
 * når lysbildene ikke kan vises som bilder (lag 3 i panelet), til «Disposisjon» i panelet og i teksten fra `forhandsvis_fil`.
 *
 * Leser `ppt/presentation.xml` for rekkefølgen, `ppt/slides/slideN.xml` for teksten og `ppt/notesSlides/notesSlideN.xml`
 * (koblet via `_rels`) for notatene. Bruker `lesZip` med grensene mot zip-bomber, og leser XML-en i lineær tid
 * (`officexml.ts`). Serveren bruker `hentDisposisjon`, som gjør jobben i en egen tråd med en tidsgrense.
 */
import path from "node:path";
import { lesZip, tolkIEgenTrad, XML_GRENSER } from "../agent/dokumenter.js";
import { elementer, forsteElement, nesteTagg } from "../agent/officexml.js";
import type { Disposisjon, Lysbildetekst } from "./typer.js";

/** Dekoder XML-entiteter (&amp;, &lt;, &#229; …). */
export function dekodXml(t: string): string {
  return t.replace(/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    const l = e.toLowerCase();
    if (l === "amp") return "&";
    if (l === "lt") return "<";
    if (l === "gt") return ">";
    if (l === "quot") return '"';
    if (l === "apos") return "'";
    const kode = l.startsWith("#x") ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10);
    try {
      return String.fromCodePoint(kode);
    } catch {
      return "";
    }
  });
}

const attributt = (attr: string, navn: string): string | undefined =>
  new RegExp(`(?:^|\\s)${navn}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attr)?.slice(1).find((x) => x !== undefined);

/** Teksten i ett avsnitt (<a:p>): <a:t>-bitene, og linjeskift som mellomrom. */
function avsnittstekst(xml: string): string {
  let ut = "";
  for (let pos = 0, t = nesteTagg(xml, pos); t; t = nesteTagg(xml, pos)) {
    pos = t.til + 1;
    if (t.slutt) continue;
    if (t.navn === "a:br" || t.navn === "a:tab") ut += " ";
    else if (t.navn === "a:t" && !t.selvlukket) {
      const lukk = xml.indexOf("</a:t>", pos);
      if (lukk < 0) break;
      ut += dekodXml(xml.slice(pos, lukk));
      pos = lukk + "</a:t>".length;
    }
  }
  return ut.replace(/\s+/g, " ").trim();
}

/** Avsnittene i en tekstboks, uten tomme. */
function avsnitt(xml: string): string[] {
  return [...elementer(xml, ["a:p"])].map((e) => avsnittstekst(e.indre)).filter(Boolean);
}

/** Plassholdere som ikke er innhold (lysbildenummer, dato, bunntekst, lysbildebildet i notatene). */
const IKKE_INNHOLD = new Set(["sldNum", "dt", "ftr", "hdr", "sldImg"]);

function plassholder(sp: string): string | undefined {
  const ph = /<p:ph\b([^<>]*)\/?>/.exec(sp);
  if (!ph) return undefined;
  return attributt(ph[1]!, "type") ?? "body";
}

/** Tittel og punkter på ett lysbilde. */
export function lysbildetekst(xml: string): { tittel: string; punkter: string[] } {
  let tittel = "";
  const punkter: string[] = [];
  /** Om første punkt kom fra en tekstboks (ikke en tabell). */
  let forsteErTekst = false;
  for (const e of elementer(xml, ["p:sp", "a:tbl"])) {
    const del = e.hele;
    if (e.navn === "a:tbl") {
      for (const rad of elementer(del, ["a:tr"])) {
        const celler = [...elementer(rad.hele, ["a:tc"])].map((c) => avsnitt(c.hele).join(" "));
        if (celler.some(Boolean)) punkter.push(celler.join(" | "));
      }
      continue;
    }
    const type = plassholder(del);
    if (type && IKKE_INNHOLD.has(type)) continue;
    const tekst = avsnitt(del);
    if (!tekst.length) continue;
    if ((type === "title" || type === "ctrTitle") && !tittel) tittel = tekst.join(" ");
    else {
      if (!punkter.length) forsteErTekst = true;
      punkter.push(...tekst);
    }
  }
  // Uten tittelplassholder (vanlig med pptxgenjs og egne tekstbokser) er første tekstboks tittelen.
  if (!tittel && forsteErTekst) tittel = punkter.shift()!;
  return { tittel, punkter };
}

/** Talenotatene: tekstboksen med plassholderen «body» i notatsiden. */
export function notattekst(xml: string): string {
  const ut: string[] = [];
  for (const e of elementer(xml, ["p:sp"])) {
    if (plassholder(e.hele) !== "body") continue;
    ut.push(...avsnitt(e.hele));
  }
  return ut.join("\n");
}

/** Relasjonene i en .rels-fil: Id → { mål, type }. */
function relasjoner(xml: string | undefined): Map<string, { maal: string; type: string }> {
  const ut = new Map<string, { maal: string; type: string }>();
  for (const m of (xml ?? "").matchAll(/<Relationship\b([^<>]*)\/?>/g)) {
    const id = attributt(m[1]!, "Id");
    const maal = attributt(m[1]!, "Target");
    if (id && maal) ut.set(id, { maal, type: attributt(m[1]!, "Type") ?? "" });
  }
  return ut;
}

/** Stien til målet i en relasjon, sett fra mappen `fra` i arkivet. */
function losMaal(fra: string, maal: string): string {
  return maal.startsWith("/") ? maal.slice(1) : path.posix.normalize(path.posix.join(fra, maal));
}

/** Disposisjonen til en pptx. Kaster en norsk feil når filen ikke kan leses. */
export function lagDisposisjon(pptx: Buffer): Disposisjon {
  const filer = lesZip(
    pptx,
    (n) =>
      n === "ppt/presentation.xml" ||
      n === "ppt/_rels/presentation.xml.rels" ||
      /^ppt\/slides\/slide\d+\.xml$/.test(n) ||
      /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(n) ||
      /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(n),
    XML_GRENSER,
  );
  const tekst = (n: string) => filer.get(n)?.toString("utf8");

  // Rekkefølgen fra presentation.xml (sldIdLst). Mangler den, sorteres lysbildene etter nummeret i filnavnet.
  const relPres = relasjoner(tekst("ppt/_rels/presentation.xml.rels"));
  const liste = forsteElement(tekst("ppt/presentation.xml") ?? "", "p:sldIdLst")?.indre ?? "";
  let lysbilder = [...liste.matchAll(/<p:sldId\b([^<>]*)\/?>/g)]
    .map((m) => attributt(m[1]!, "r:id"))
    .map((id) => (id ? relPres.get(id)?.maal : undefined))
    .filter((m): m is string => Boolean(m))
    .map((m) => losMaal("ppt", m))
    .filter((n) => filer.has(n));
  if (!lysbilder.length) {
    lysbilder = [...filer.keys()]
      .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]));
  }
  if (!lysbilder.length && !filer.has("ppt/presentation.xml")) throw new Error("Filen ser ikke ut til å være en PowerPoint-presentasjon.");

  const ut: Lysbildetekst[] = lysbilder.map((fil, i) => {
    const { tittel, punkter } = lysbildetekst(tekst(fil) ?? "");
    const rels = relasjoner(tekst(`ppt/slides/_rels/${path.posix.basename(fil)}.rels`));
    const notat = [...rels.values()].find((r) => r.type.endsWith("/notesSlide"));
    const notater = notat ? notattekst(tekst(losMaal("ppt/slides", notat.maal)) ?? "") : "";
    return { nr: i + 1, tittel, punkter, notater };
  });
  return { lysbilder: ut };
}

/**
 * Disposisjonen til en pptx, lest i en egen tråd med tidsgrensen i `OFFICEGRENSE` (src/agent/dokumenter.ts), så et
 * dokument som tar lang tid å lese, ikke stopper serveren. Kaster en norsk feil når filen ikke kan leses.
 */
export function hentDisposisjon(pptx: Buffer): Promise<Disposisjon> {
  return tolkIEgenTrad({ type: "disposisjon" }, pptx, () => lagDisposisjon(pptx));
}
