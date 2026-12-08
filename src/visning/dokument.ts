/**
 * Dokumentene og hodene visningstjeneren svarer med.
 *
 * - Figurdokumentet har ingen innebygde skript: spesifikasjonen står som data i `<script type="application/json">`, og
 *   bare Leivs tegner fra /vis/bib/ kjøres. CSP-en har verken 'unsafe-inline' eller 'unsafe-eval' i script-src.
 * - HTML-dokumentet er agentens side med Leivs kjøretid først. CSP-en har 'unsafe-inline' (sidene er laget slik), men
 *   aldri 'unsafe-eval' eller 'wasm-unsafe-eval'. connect-src er 'none', så siden kan ikke sende noe ut.
 */

/** Permissions-Policy med alle funksjonene av. */
export const PERMISSIONS_POLICY =
  "accelerometer=(), autoplay=(), bluetooth=(), camera=(), clipboard-read=(), clipboard-write=(), display-capture=(), encrypted-media=(), " +
  "fullscreen=(), gamepad=(), geolocation=(), gyroscope=(), hid=(), idle-detection=(), local-fonts=(), magnetometer=(), microphone=(), midi=(), " +
  "payment=(), picture-in-picture=(), publickey-credentials-get=(), screen-wake-lock=(), serial=(), storage-access=(), usb=(), web-share=(), " +
  "window-management=(), xr-spatial-tracking=()";

/** CSP for figurer. `v` er visningsverten slik forespørselen kalte den («http://vis.localhost:51234»), `l` Leivs opprinnelser. */
export function cspFigur(v: string, l: string): string {
  return (
    `sandbox allow-scripts; default-src 'none'; script-src ${v}/vis/bib/; style-src ${v}/vis/bib/ 'unsafe-inline'; font-src ${v}/vis/bib/; ` +
    `img-src data: blob:; media-src 'none'; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; object-src 'none'; ` +
    `manifest-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors ${l}`
  );
}

/**
 * CSP for agentens HTML. `require-trusted-types-for 'script'` stopper javascript:-adresser i en nestet ramme som ikke har
 * kjøretiden (den lager standardregelen for Trusted Types i siden selv og i rammer appen gir den til).
 */
export function cspHtml(v: string, l: string): string {
  return (
    `sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' ${v}/vis/bib/; style-src 'unsafe-inline' ${v}/vis/bib/; ` +
    `font-src data: ${v}/vis/bib/; img-src data: blob:; media-src data: blob:; connect-src 'none'; frame-src 'none'; child-src 'none'; ` +
    `worker-src 'none'; object-src 'none'; manifest-src 'none'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'; ` +
    `frame-ancestors ${l}`
  );
}

/** Hodene på alle dokumentsvar og feilsvar, utenom CSP og innholdstype. */
export const DOKUMENTHODER: Record<string, string> = {
  "permissions-policy": PERMISSIONS_POLICY,
  "x-dns-prefetch-control": "off",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "cache-control": "no-store",
  "cross-origin-resource-policy": "same-origin",
};

/**
 * Leivs opprinnelser (frame-ancestors): 127.0.0.1 og localhost på Leivs port, og Vite i utviklingsmodus. Chromium godtar
 * ikke IPv6-adresser i CSP («http://[::1]:5001» gir en feil i konsollen og ignoreres), og Leiv åpnes alltid på 127.0.0.1.
 */
export function leivsOpprinnelser(leivport: number, utvikling: boolean): string {
  const l = [`http://127.0.0.1:${leivport}`, `http://localhost:${leivport}`];
  if (utvikling) l.push("http://127.0.0.1:5173", "http://localhost:5173");
  return l.join(" ");
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** JSON som trygt kan stå i et <script>-element: <, U+2028 og U+2029 som \u-koder. */
export function jsonISkript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/** Tittelen i en spesifikasjon («BNP for Fastlands-Norge»), eller «Figur». */
export function tittelFra(spes: unknown): string {
  if (spes && typeof spes === "object" && !Array.isArray(spes)) {
    const t = (spes as Record<string, unknown>).title;
    if (typeof t === "string" && t.trim()) return t.trim().slice(0, 200);
    if (t && typeof t === "object" && !Array.isArray(t)) {
      const tekst = (t as Record<string, unknown>).text;
      if (typeof tekst === "string" && tekst.trim()) return tekst.trim().slice(0, 200);
      if (Array.isArray(tekst)) return tekst.filter((x) => typeof x === "string").join(" ").slice(0, 200) || "Figur";
    }
  }
  return "Figur";
}

/**
 * Figurdokumentet. `innhold` er en vasket spesifikasjon, eller `{ feil }` når figuren ikke kunne vaskes (tegneren
 * sender da meldingen til Leiv, og kortet viser «Kunne ikke tegne figuren»).
 */
export function figurdokument(innhold: { spes: unknown } | { feil: string }, tegner: string): string {
  const tittel = "spes" in innhold ? tittelFra(innhold.spes) : "Figur";
  const data = "spes" in innhold ? innhold.spes : { leivFeil: innhold.feil };
  return (
    `<!doctype html><html lang="nb"><head><meta charset="utf-8"><title>${escapeHtml(tittel)}</title>\n` +
    `<script type="application/json" id="leiv-spes">${jsonISkript(data)}</script>\n` +
    `<script src="/vis/bib/${escapeHtml(tegner)}"></script></head><body></body></html>`
  );
}

/** Kjente CDN-adresser for Chart.js 4 og D3 7 som skrives om til Leivs lokale kopier. */
const CDN: { lokal: string; monster: RegExp }[] = [
  { lokal: "/vis/bib/chart.js", monster: /^https:\/\/(cdn\.jsdelivr\.net\/npm\/chart\.js@4|unpkg\.com\/chart\.js@4|cdnjs\.cloudflare\.com\/ajax\/libs\/Chart\.js\/4\.)/i },
  { lokal: "/vis/bib/d3.js", monster: /^https:\/\/(d3js\.org\/d3\.v7|cdn\.jsdelivr\.net\/npm\/d3@7|unpkg\.com\/d3@7|cdnjs\.cloudflare\.com\/ajax\/libs\/d3\/7\.)/i },
];

/**
 * Skriver om `<script src="https://cdn…/chart.js@4…">` og D3 7 til de lokale kopiene, og fjerner `integrity` og
 * `crossorigin` fra det samme merket. Bare innenfor `<script …>`-merket.
 *
 * Uttrykket stopper ved neste `<` og tar lineær tid. Med `[^>]*` leste det til slutten av filen fra hver `<script` uten
 * `>`, og en HTML-fil på 600 kB fra agenten frøs hele serveren i 36 s.
 */
export function skrivOmCdn(html: string): string {
  return html.replace(/<script\b[^<>]*>/gi, (merke) => {
    const src = /\ssrc\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(merke);
    if (!src) return merke;
    const adresse = (src[2] ?? src[3] ?? src[4] ?? "").trim();
    const treff = CDN.find((c) => c.monster.test(adresse));
    if (!treff) return merke;
    return merke
      .replace(src[0], ` src="${treff.lokal}"`)
      .replace(/\s(integrity|crossorigin)(\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/gi, "");
  });
}

/** Fjerner en doktype i starten (etter mellomrom og kommentarer, uansett store og små bokstaver). */
export function fjernDoktype(html: string): string {
  let i = 0;
  for (;;) {
    const rest = html.slice(i);
    const mellomrom = /^\s+/.exec(rest);
    if (mellomrom) {
      i += mellomrom[0].length;
      continue;
    }
    if (rest.startsWith("<!--")) {
      const slutt = html.indexOf("-->", i + 4);
      if (slutt < 0) return html;
      i = slutt + 3;
      continue;
    }
    break;
  }
  const doktype = /^<!doctype[^>]*>/i.exec(html.slice(i));
  return doktype ? html.slice(0, i) + html.slice(i + doktype[0].length) : html;
}

/** Høyst så store HTML-sider (2 MB) og figurer (5 MB) visningstjeneren leverer. */
export const MAKS_HTML = 2 * 1024 * 1024;
export const MAKS_FIGUR = 5 * 1024 * 1024;

/**
 * HTML-dokumentet: UTF-8 (BOM fjernes, ugyldige tegn blir U+FFFD), doktypen i starten fjernes, CDN-adressene skrives
 * om, og svaret begynner med `<!doctype html>` og Leivs kjøretid, foran alt agenten har skrevet.
 */
export function htmldokument(bytes: Uint8Array, kjoretid: string): string {
  let tekst = new TextDecoder("utf-8", { fatal: false, ignoreBOM: false }).decode(bytes);
  if (tekst.charCodeAt(0) === 0xfeff) tekst = tekst.slice(1);
  const kropp = skrivOmCdn(fjernDoktype(tekst));
  // Kjøretiden kan ikke avslutte sitt eget <script>-element.
  const skript = kjoretid.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
  return `<!doctype html>\n<script>${skript}</script>\n${kropp}`;
}
