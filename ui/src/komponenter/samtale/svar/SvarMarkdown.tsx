/*
 * Svar fra Leiv som Markdown med filer, bilder og matematikk.
 * - Teksten deles i blokker (svarBlokker i markdown.ts), og hver blokk er sin egen memo-komponent. Mens svaret
 *   strømmer, er det bare siste blokk som tegnes på nytt.
 * - Plassholderne (`.leiv-fil`) fylles med createPortal: Bilde, FilLenke, Filkort og lysbildekortet.
 * - KaTeX lastes først når svaret har matematikk, og farger i kodeblokker først når det har en kodeblokk med språk.
 * - `grunnmappe` brukes for Markdown-filer i panelet: relative stier slås sammen med filens mappe.
 */
import { Component, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { lastKatex, katexNaa } from "../../../filvisning/matte";
import { harKodeblokk, harMatte, svarBlokker, type KatexLik } from "../../../markdown";
import "../../../stiler/svar.css";
import { Bilde } from "./Bilde";
import { FilLenke } from "./FilLenke";
import { Filkort, navnFraStreng } from "./Filkort";
import { Figurplass, Htmlplass, Lysbildeplass, useFargelegg } from "./fraPanelet";
import { visningsart } from "./utvalg";

export interface SvarMarkdownProps {
  tekst: string;
  /** Svaret strømmer: markøren vises, og en uferdig blokk på slutten vises rolig. */
  strommer?: boolean;
  /** Mappen til Markdown-filen i panelet (relativ til roten). */
  grunnmappe?: string;
  /** Turen pågår: et bilde som ikke finnes ennå, viser «Venter på …». Uten verdi gjelder `arbeider` i konteksten. */
  arbeider?: boolean;
  /** Bildene (`data-nr`) som vises stort. Andre blir fil-lenker («hvert bilde én gang»). Uten verdi vises alle. */
  forste?: ReadonlySet<number>;
  /** Filkortet (strengen slik modellen skrev den) som blir lysbildekortet i svaret. */
  lysbildekort?: string;
  /** .md-filer i panelet: et enkelt linjeskift er et mellomrom, som i vanlig Markdown (se `vanligeLinjeskift` i markdown.ts). */
  vanligeLinjeskift?: boolean;
}

/** KaTeX når teksten har matematikk. Undefined til den er lastet (kilden vises dempet så lenge). */
function useKatex(trengs: boolean): KatexLik | undefined {
  const [k, settK] = useState<KatexLik | undefined>(katexNaa);
  useEffect(() => {
    if (!trengs || k) return;
    let aktiv = true;
    lastKatex()
      .then((ny) => {
        if (aktiv) settK(() => ny);
      })
      .catch(() => {});
    return () => {
      aktiv = false;
    };
  }, [trengs, k]);
  return trengs ? k : undefined;
}

interface Plassvalg {
  grunnmappe?: string;
  arbeider?: boolean;
  forste?: ReadonlySet<number>;
  lysbildekort?: string;
}

type Plass =
  | { type: "bilde"; el: HTMLElement; ra: string; tittel: string; alt: string; nr: number }
  | { type: "lenke"; el: HTMLElement; ra: string; etikett: string }
  | { type: "kort"; el: HTMLElement; ra: string };

/** Teksten i en fil-lenke (HTML fra Markdown), tatt ut av plassholderen før portalen fyller den. */
const etiketter = new WeakMap<HTMLElement, string>();

function finnPlasser(rot: HTMLElement): Plass[] {
  const ut: Plass[] = [];
  for (const el of rot.querySelectorAll<HTMLElement>(".leiv-fil")) {
    const d = el.dataset;
    if (d.leivBilde !== undefined) ut.push({ type: "bilde", el, ra: d.leivBilde, tittel: d.tittel ?? "", alt: d.alt ?? "", nr: Number(d.nr ?? -1) });
    else if (d.leivLenke !== undefined) {
      let etikett = etiketter.get(el);
      if (etikett === undefined) {
        etikett = el.innerHTML;
        etiketter.set(el, etikett);
        el.textContent = "";
      }
      ut.push({ type: "lenke", el, ra: d.leivLenke, etikett });
    } else if (d.leivKort !== undefined) ut.push({ type: "kort", el, ra: d.leivKort });
  }
  return ut;
}

function Plassinnhold({ plass, valg }: { plass: Plass; valg: Plassvalg }) {
  // Figurer (.vl.json) og HTML-sider blir figurkort og HTML-kort. «Hvert bilde én gang»
  // gjelder også dem.
  const art = plass.type === "lenke" ? undefined : visningsart(plass.ra);
  if (plass.type === "bilde") {
    if (valg.forste && !valg.forste.has(plass.nr)) return <FilLenke ra={plass.ra} etikett={navnFraStreng(plass.ra)} grunnmappe={valg.grunnmappe} ikon />;
    if (art === "figur") return <Figurplass ra={plass.ra} tittel={plass.tittel || undefined} alt={plass.alt || undefined} arbeider={valg.arbeider} grunnmappe={valg.grunnmappe} />;
    if (art === "html") return <Htmlplass ra={plass.ra} grunnmappe={valg.grunnmappe} />;
    return <Bilde ra={plass.ra} tittel={plass.tittel || undefined} alt={plass.alt || undefined} arbeider={valg.arbeider} grunnmappe={valg.grunnmappe} />;
  }
  if (plass.type === "lenke") return <FilLenke ra={plass.ra} etikettHtml={plass.etikett} grunnmappe={valg.grunnmappe} ikon />;
  if (art === "figur") return <Figurplass ra={plass.ra} arbeider={valg.arbeider} grunnmappe={valg.grunnmappe} />;
  if (art === "html") return <Htmlplass ra={plass.ra} grunnmappe={valg.grunnmappe} />;
  if (valg.lysbildekort !== undefined && plass.ra === valg.lysbildekort) return <Lysbildeplass ra={plass.ra} grunnmappe={valg.grunnmappe} />;
  return <Filkort ra={plass.ra} grunnmappe={valg.grunnmappe} arbeider={valg.arbeider} />;
}

const Blokk = memo(function Blokk({ html, valg }: { html: string; valg: Plassvalg }) {
  const ref = useRef<HTMLDivElement>(null);
  const [plasser, settPlasser] = useState<Plass[]>([]);
  // Etter at HTML-en er satt inn, før siden tegnes: finn plassholderne og fyll dem.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const nye = finnPlasser(el);
    settPlasser((gamle) => (gamle.length === 0 && nye.length === 0 ? gamle : nye));
  }, [html]);
  return (
    <>
      <div ref={ref} className="svar-blokk" dangerouslySetInnerHTML={{ __html: html }} />
      {plasser.map((p, i) => createPortal(<Plassinnhold plass={p} valg={valg} />, p.el, `${i}`))}
    </>
  );
});

/**
 * Feiler gjengivelsen av ett svar, står teksten som ren tekst i stedet, og resten av samtalen og panelet vises som før.
 * Prøver igjen når teksten endres.
 */
class Svargrense extends Component<{ tekst: string; children: ReactNode }, { feil: boolean; tekst: string }> {
  state = { feil: false, tekst: this.props.tekst };
  static getDerivedStateFromError() {
    return { feil: true };
  }
  static getDerivedStateFromProps(p: { tekst: string }, s: { feil: boolean; tekst: string }) {
    return p.tekst === s.tekst ? null : { feil: false, tekst: p.tekst };
  }
  render() {
    if (!this.state.feil) return this.props.children;
    return (
      <div className="markdown svar-markdown">
        <p style={{ whiteSpace: "pre-wrap" }}>{this.props.tekst}</p>
      </div>
    );
  }
}

export const SvarMarkdown = memo(function SvarMarkdown(p: SvarMarkdownProps) {
  return (
    <Svargrense tekst={p.tekst}>
      <SvarMarkdownIndre {...p} />
    </Svargrense>
  );
});

const SvarMarkdownIndre = memo(function SvarMarkdownIndre({ tekst, strommer = false, grunnmappe, arbeider, forste, lysbildekort, vanligeLinjeskift }: SvarMarkdownProps) {
  const katex = useKatex(harMatte(tekst));
  const fargelegg = useFargelegg(harKodeblokk(tekst));
  const blokker = useMemo(
    () => svarBlokker(tekst, { filer: true, katex, fargelegg, strommer, vanligeLinjeskift }),
    [tekst, katex, fargelegg, strommer, vanligeLinjeskift],
  );
  const valg = useMemo<Plassvalg>(() => ({ grunnmappe, arbeider, forste, lysbildekort }), [grunnmappe, arbeider, forste, lysbildekort]);
  return (
    <div className="markdown svar-markdown">
      {blokker.map((b) => (
        <Blokk key={b.nokkel} html={b.html} valg={valg} />
      ))}
      {strommer && <span className="markepeker" />}
    </div>
  );
});
