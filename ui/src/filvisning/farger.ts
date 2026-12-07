/*
 * Syntaksfarger med highlight.js. Kjernen og 15 språk lastes latt
 * med import() første gang en kodeblokk eller en kodefil vises, og havner i biten «farger». Fargene settes med
 * `--kode-*`-tokenene i svar.css og filvisning.css, så lyst og mørkt tema følger seg selv.
 *
 * Brukes av svarene (SvarMarkdown via `lastFarger`) og av kodevisningen i panelet (`lastFarger` og `delILinjer`).
 * Modulen selv importerer ikke highlight.js, så den kan brukes i Node (testene).
 */

/** (kode, språk) → HTML med `<span class="hljs-…">`, eller undefined når språket er ukjent. */
export type Fargelegg = (kode: string, sprak: string) => string | undefined;

/** Språkene som lastes (highlight.js-navn). */
export const SPRAK = ["python", "latex", "r", "javascript", "typescript", "json", "yaml", "bash", "sql", "xml", "css", "markdown", "julia", "matlab", "ini"] as const;

/** Navn modellene og filendelsene bruker, som highlight.js ikke kjenner av seg selv. */
const ALIAS: Record<string, string> = {
  py: "python",
  python3: "python",
  tex: "latex",
  bib: "latex",
  sty: "latex",
  cls: "latex",
  jl: "julia",
  m: "matlab",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  ts: "typescript",
  tsx: "typescript",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  console: "bash",
  yml: "yaml",
  html: "xml",
  htm: "xml",
  svg: "xml",
  md: "markdown",
  toml: "ini",
  cfg: "ini",
  scss: "css",
  ipynb: "json",
  jsonc: "json",
};

/** highlight.js-navnet for et språk, eller undefined når det ikke er blant de 15. */
export function sprakNavn(sprak: string | undefined): string | undefined {
  if (!sprak) return undefined;
  const s = sprak.trim().toLowerCase();
  const navn = ALIAS[s] ?? s;
  return (SPRAK as readonly string[]).includes(navn) ? navn : undefined;
}

interface Hljs {
  highlight(kode: string, valg: { language: string; ignoreIllegals?: boolean }): { value: string };
  getLanguage(navn: string): unknown;
}

/** Kjernen og de 15 språkene, hver med sin import(), så Vite legger dem i biten «farger» (ui/vite.config.ts). */
async function lastKjerne(): Promise<Hljs & { registerLanguage(navn: string, def: unknown): void }> {
  const [kjerne, ...defs] = await Promise.all([
    import("highlight.js/lib/core"),
    import("highlight.js/lib/languages/python"),
    import("highlight.js/lib/languages/latex"),
    import("highlight.js/lib/languages/r"),
    import("highlight.js/lib/languages/javascript"),
    import("highlight.js/lib/languages/typescript"),
    import("highlight.js/lib/languages/json"),
    import("highlight.js/lib/languages/yaml"),
    import("highlight.js/lib/languages/bash"),
    import("highlight.js/lib/languages/sql"),
    import("highlight.js/lib/languages/xml"),
    import("highlight.js/lib/languages/css"),
    import("highlight.js/lib/languages/markdown"),
    import("highlight.js/lib/languages/julia"),
    import("highlight.js/lib/languages/matlab"),
    import("highlight.js/lib/languages/ini"),
  ]);
  const hljs = kjerne.default as unknown as Hljs & { registerLanguage(navn: string, def: unknown): void };
  SPRAK.forEach((navn, i) => {
    if (!hljs.getLanguage(navn)) hljs.registerLanguage(navn, defs[i].default);
  });
  return hljs;
}

let fargelegg: Fargelegg | undefined;
let laster: Promise<Fargelegg> | undefined;

/** Fargeleggeren når den alt er lastet, ellers undefined. */
export function fargeleggNaa(): Fargelegg | undefined {
  return fargelegg;
}

/** Laster highlight.js med de 15 språkene én gang. Mislykkes lastingen, kan den prøves igjen senere. */
export function lastFarger(): Promise<Fargelegg> {
  if (fargelegg) return Promise.resolve(fargelegg);
  laster ??= lastKjerne()
    .then((hljs) => {
      const f: Fargelegg = (kode, sprak) => {
        const navn = sprakNavn(sprak);
        if (!navn || !hljs.getLanguage(navn)) return undefined;
        try {
          return hljs.highlight(kode, { language: navn, ignoreIllegals: true }).value;
        } catch {
          return undefined;
        }
      };
      fargelegg = f;
      return f;
    })
    .catch((e: unknown) => {
      laster = undefined;
      throw e;
    });
  return laster;
}

/** Escaper tekst til HTML (for kode uten farger). */
export function escapeHtml(tekst: string): string {
  return tekst.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * Deler HTML fra highlight.js i linjer, slik at hver linje kan stå med sitt eget linjenummer. Et `<span>` som går over
 * flere linjer (kommentarer, strenger over flere linjer), lukkes på slutten av linjen og åpnes igjen på neste.
 */
export function delILinjer(html: string): string[] {
  const linjer: string[] = [];
  const apne: string[] = [];
  let linje = "";
  const re = /<span[^>]*>|<\/span>|\n|[^<\n]+|</g;
  for (const [biten] of html.matchAll(re)) {
    if (biten === "\n") {
      linjer.push(linje + "</span>".repeat(apne.length));
      linje = apne.join("");
    } else if (biten.startsWith("<span")) {
      apne.push(biten);
      linje += biten;
    } else if (biten === "</span>") {
      apne.pop();
      linje += biten;
    } else linje += biten;
  }
  linjer.push(linje + "</span>".repeat(apne.length));
  return linjer;
}
