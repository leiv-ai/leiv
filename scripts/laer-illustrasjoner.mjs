#!/usr/bin/env node
// Illustrasjonene i Lær. Alle motivene er tegnet i kode
// for Leiv. Ingen forlegg fra nettet, ingen ikoner fra andre, ingen tekst, bokstaver eller runer.
//
// Hver fil er et forgrunnsmotiv med gjennomsiktig himmel. I mørkt tema er himmelen natt-bildene fra appen
// (assets/oppstart/natt-*.webp) eller .nl-himmel bak. I lyst tema er den den lyse vinterhimmelen i kurs-natt.css, og
// motivet er dag-utgaven i dag/*.svg (paletten DAG). Stilen følger logoen: mørk silhuett (#050B17), tynn kantlinje i
// nordlysgrønt der nordlyset treffer, snø i svakt lysblått og få varme vinduslys. Ingen filter.
//
// Hele fila er 1200 × 300 (båndet, 4:1). <view id="miniatyr"> er 3:2 tett rundt motivet (MINIATYR), <view id="kort">
// er 2:1, og <view id="fortsett"> er et kvadrat rundt motivet («Fortsett»-kortet fra 861 px). Bruk: fil.svg#miniatyr,
// fil.svg#kort og fil.svg#fortsett.
//
// Deterministisk og uten avhengigheter:
//   node scripts/laer-illustrasjoner.mjs [utmappe]            skriver ui/src/assets/laer/*.svg og dag/*.svg
//   node scripts/laer-illustrasjoner.mjs --oversikt <fil.html> kontrollark med alle utsnittene (for utviklere)
import fs from 'node:fs';
import path from 'node:path';

const F = (n) => +n.toFixed(1);
const P = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${F(x)} ${F(y)}`).join('') + 'Z';

// Fargene for hvert tema. NATT står på natthimmelen (mørkt tema), DAG på den lyse vinterhimmelen (lyst tema): lyst land,
// blågrå silhuetter, grønn kant og varmt lys. Samme motiv og samme former i begge.
const NATT = {
  land: '#050B17', mid: '#0B1A35', fjern: '#10284F', kant: '#7DFFBE', linje: '#CFE6FF', lys: '#FFE3A6', gronn: '#7DFFBE',
  sti: '#CFE6FF', bekk: '#CFE6FF', spor: '#F4FFFA', vannlys: '#F4FFFA', neste: '#F4FFFA', nesteKant: '', glod: '#FFD98A',
  mork: '#010207', skygge: '#060E1F', kulp: '#16406E', strom: '#BFF7DF', flagg: '#CFE6FF',
  landTopp: '#060D1B', landBunn: '#010207', midTopp: '#0E2142', midBunn: '#081329', midKant: '#7DFFBE', fjernTopp: '#143061', fjernBunn: '#0C1F40',
  snoe: '#DDEBFF', glodGronn: '#7DFFBE', glodGronn2: '#2DEB97', straale: '#F4FFFA', straale2: '#C9FFE4', vannTopp: '#0A1A36', vannBunn: '#02060F',
};
const DAG = {
  land: '#2C4766', mid: '#3F5D7E', fjern: '#C9D8EA', kant: '#2A9A6E', linje: '#7F98B3', lys: '#FFD36A', gronn: '#3CC98C',
  sti: '#55728F', bekk: '#8DBCE6', spor: '#55728F', vannlys: '#3F86C8', neste: '#FFFFFF', nesteKant: '#2C4766', glod: '#F0B13A',
  mork: '#18304D', skygge: '#22405F', kulp: '#8DBCE6', strom: '#FFFFFF', flagg: '#55728F',
  landTopp: '#F7FAFD', landBunn: '#E7EFF7', midTopp: '#BDD0E5', midBunn: '#A9BFD8', midKant: '#FFFFFF', fjernTopp: '#DCE7F3', fjernBunn: '#CEDCEC',
  snoe: '#FFFFFF', glodGronn: '#3CC98C', glodGronn2: '#2DB87C', straale: '#F6C24E', straale2: '#FFE9AE', vannTopp: '#D2E2F2', vannBunn: '#BACFE6',
};
let C = NATT;

// ---------- Byggeklosser ----------
function defs() {
  return `<defs>
<linearGradient id="land" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.landTopp}"/><stop offset="1" stop-color="${C.landBunn}"/></linearGradient>
<linearGradient id="mid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.midTopp}"/><stop offset="1" stop-color="${C.midBunn}"/></linearGradient>
<linearGradient id="fjern" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.fjernTopp}" stop-opacity=".9"/><stop offset="1" stop-color="${C.fjernBunn}" stop-opacity=".9"/></linearGradient>
<linearGradient id="kam" x1="0" y1="0" x2="1200" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${C.kant}" stop-opacity="0"/><stop offset=".45" stop-color="${C.kant}" stop-opacity=".16"/><stop offset=".78" stop-color="${C.kant}" stop-opacity=".42"/><stop offset="1" stop-color="${C.kant}" stop-opacity=".2"/></linearGradient>
<linearGradient id="snoe" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.snoe}" stop-opacity=".5"/><stop offset="1" stop-color="${C.snoe}" stop-opacity="0"/></linearGradient>
<radialGradient id="glod"><stop offset="0" stop-color="${C.glod}" stop-opacity=".55"/><stop offset=".4" stop-color="${C.glod}" stop-opacity=".16"/><stop offset="1" stop-color="${C.glod}" stop-opacity="0"/></radialGradient>
<radialGradient id="gronnglod"><stop offset="0" stop-color="${C.glodGronn}" stop-opacity=".6"/><stop offset=".35" stop-color="${C.glodGronn2}" stop-opacity=".2"/><stop offset="1" stop-color="${C.glodGronn2}" stop-opacity="0"/></radialGradient>
<linearGradient id="straale-v" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="${C.straale}" stop-opacity=".55"/><stop offset="1" stop-color="${C.straale2}" stop-opacity="0"/></linearGradient>
<linearGradient id="straale-h" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${C.straale}" stop-opacity=".55"/><stop offset="1" stop-color="${C.straale2}" stop-opacity="0"/></linearGradient>
<linearGradient id="vann" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.vannTopp}"/><stop offset="1" stop-color="${C.vannBunn}"/></linearGradient>
</defs>`;
}

/** Fjell langt bak (svakt), midtre fjell og nært land. `land` er stien for nært land (lukket). */
function scene({ fjern, mid, land, kam }) {
  return [
    fjern ? `<path d="${fjern}" fill="url(#fjern)"/>` : '',
    mid ? `<path d="${mid}" fill="url(#mid)"/>` : '',
    mid ? `<path d="${apen(mid)}" fill="none" stroke="${C.midKant}" stroke-opacity=".13" stroke-width="1.2" stroke-linejoin="round"/>` : '',
    `<path d="${land}" fill="url(#land)"/>`,
    `<path d="${kam ?? apen(land)}" fill="none" stroke="url(#kam)" stroke-width="1.4" stroke-linejoin="round"/>`,
  ].join('');
}
/** Fjerner «M0 300 V…» i starten og «V300Z» på slutten, så bare kammen tegnes. */
function apen(d) {
  return d.replace(/^M\s*-?[\d.]+\s+300\s*V\s*([\d.]+)/, (_, y) => `M${d.match(/^M\s*(-?[\d.]+)/)[1]} ${y}`).replace(/V\s*300\s*Z\s*$/, '').replace(/L\s*1200\s+300\s*Z\s*$/, '');
}

/** Gran: smal, lagdelt silhuett. */
function gran(x, y, h, kant = 0.22) {
  const w = h * 0.4;
  const pts = [[x, y - h], [x + w * 0.2, y - h * 0.74], [x + w * 0.1, y - h * 0.74], [x + w * 0.34, y - h * 0.48], [x + w * 0.18, y - h * 0.48], [x + w * 0.5, y - h * 0.14], [x + w * 0.06, y - h * 0.14], [x + w * 0.06, y], [x - w * 0.06, y], [x - w * 0.06, y - h * 0.14], [x - w * 0.5, y - h * 0.14], [x - w * 0.18, y - h * 0.48], [x - w * 0.34, y - h * 0.48], [x - w * 0.1, y - h * 0.74], [x - w * 0.2, y - h * 0.74]];
  return `<path d="${P(pts)}" fill="${C.land}" stroke="${C.kant}" stroke-opacity="${kant}" stroke-width=".9" stroke-linejoin="round"/>`;
}
function granrad(liste) {
  return liste.map(([x, y, h, k]) => gran(x, y, h, k)).join('');
}

/**
 * Varden: seks ujevne steiner stablet oppover, størst nederst. Hver stein buler ut på sidene, og mellom steinene går
 * omrisset inn (fugene), så varden leses som en steinhaug og ikke som en glatt kuppel. Samme form som vardeform() i
 * ui/src/sider/kurs/landskapsgeometri.ts. Steinene: [bunn, topp, venstre, høyre, loddrett fuge (x) eller null].
 */
const STEINER = [
  [0, 7.4, -10.4, 9.9, -1.4],
  [7.4, 13.6, -8.4, 9.0, 2.8],
  [13.6, 19.4, -7.9, 6.6, -2],
  [19.4, 25, -5.6, 6.4, 1.2],
  [25, 30.2, -4.9, 4, null],
  [30.2, 34.6, -3.1, 3.2, null],
];
export function vardeOmriss() {
  const v = [];
  const h = [];
  STEINER.forEach(([b, t, l, r], i) => {
    const hoy = t - b;
    // Nederst står steinen bredt på bakken. Ellers er hjørnene avrundet inn mot fugen.
    v.push([l * (i ? 0.78 : 0.92), b + (i ? 0.5 : 0)], [l, b + hoy * 0.32], [l * 0.97, b + hoy * 0.68], [l * 0.8, t - 0.45]);
    h.unshift([r * 0.8, t - 0.45], [r * 0.98, b + hoy * 0.7], [r, b + hoy * 0.3], [r * (i ? 0.76 : 0.92), b + (i ? 0.5 : 0)]);
  });
  const [, t, l, r] = STEINER[STEINER.length - 1];
  return [...v, [l * 0.45, t], [0.3, t + 0.3], [r * 0.45, t], ...h];
}
export function vardeFuger() {
  const ut = [];
  for (let i = 1; i < STEINER.length; i++) {
    const [b, , l, r] = STEINER[i];
    const [, , pl, pr] = STEINER[i - 1];
    // Fugen følger undersiden av steinen over, litt på skrå.
    ut.push([[Math.max(l, pl) * 0.8 + 0.4, b + (i % 2 ? 0.4 : -0.3)], [Math.min(r, pr) * 0.8 - 0.4, b + (i % 2 ? -0.3 : 0.4)]]);
  }
  for (const [b, t, , , x] of STEINER) if (x !== null) ut.push([[x, b + 0.7], [x + 0.5, t - 0.7]]);
  return ut;
}

/** Varde i (x, y) med størrelsen s. `tent` = lyser (fullført), `neste` = hvit. */
function varde(x, y, s = 1, { tent = false, neste = false, kant = 0.4 } = {}) {
  // Stiene skrives relativt (l) og med korte tall, som i landskapsgeometri.ts.
  const kort = (n) => String(F(n)).replace(/^(-?)0\./, '$1.');
  const rekke = (tall) => tall.map(kort).reduce((ut, t, i) => ut + (i && !t.startsWith('-') ? ' ' : '') + t, '');
  const relativ = (pts) => {
    const a = pts.map(([dx, dy]) => [F(x + dx * s), F(y - dy * s)]);
    return `M${rekke(a[0])}l${rekke(a.slice(1).flatMap(([px, py], i) => [px - a[i][0], py - a[i][1]]))}`;
  };
  const kropp = relativ(vardeOmriss()) + 'Z';
  const fuger = vardeFuger().map((linje) => relativ(linje)).join('');
  const glod = tent ? `<circle cx="${F(x)}" cy="${F(y - 15 * s)}" r="${F(38 * s)}" fill="url(#gronnglod)"/>` : '';
  const kropps = tent
    ? `<path d="${kropp}" fill="${C.gronn}"/>`
    : neste
      ? `<path d="${kropp}" fill="${C.neste}"${C.nesteKant ? ` stroke="${C.nesteKant}" stroke-width="${F(Math.max(0.8, 0.9 * s))}" stroke-linejoin="round"` : ''}/>`
      : `<path d="${kropp}" fill="${C.land}" stroke="${C.kant}" stroke-opacity="${kant}" stroke-width="${F(Math.max(0.8, 0.9 * s))}" stroke-linejoin="round"/>`;
  const fugefarge = tent ? '#0B3B2A' : neste ? '#0B1828' : C.kant;
  const fugestrek = s < 0.55 ? '' : `<path d="${fuger}" fill="none" stroke="${fugefarge}" stroke-opacity="${tent || neste ? 0.6 : kant * 0.55}" stroke-width="${F(Math.max(0.6, 0.8 * s))}" stroke-linecap="round"/>`;
  return `${glod}${kropps}${fugestrek}`;
}

/** Vindu med varmt lys og en svak glorie. */
function vindu(x, y, w, h, glorie = true) {
  return `${glorie ? `<circle cx="${F(x + w / 2)}" cy="${F(y + h / 2)}" r="${F(Math.max(w, h) * 2.6)}" fill="url(#glod)"/>` : ''}<rect x="${F(x)}" y="${F(y)}" width="${F(w)}" height="${F(h)}" rx=".6" fill="${C.lys}"/>`;
}

/** Stiplet sti. */
function sti(d, opasitet = 0.5) {
  return `<path d="${d}" fill="none" stroke="${C.sti}" stroke-opacity="${opasitet}" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="1.5 6"/>`;
}

/** Silhuett med kantlys. */
function silhuett(d, kant = 0.38, ekstra = '') {
  return `<path d="${d}" fill="${C.land}" stroke="${C.kant}" stroke-opacity="${kant}" stroke-width="1.1" stroke-linejoin="round"${ekstra}/>`;
}
function strek(d, opasitet = 0.5, bredde = 1.2, farge = C.linje) {
  return `<path d="${d}" fill="none" stroke="${farge}" stroke-opacity="${opasitet}" stroke-width="${bredde}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

/** Vannflate med speilinger. */
function vann(yTopp, x0 = 0, x1 = 1200, speil = []) {
  const linjer = [];
  for (let i = 0; i < 7; i++) {
    const y = yTopp + 7 + i * 5.5;
    const a = x0 + 90 + ((i * 97) % 140);
    linjer.push(`M${F(a)} ${F(y)}h${F(60 + ((i * 53) % 90))}`, `M${F(a + 260 + ((i * 31) % 120))} ${F(y)}h${F(40 + ((i * 41) % 70))}`, `M${F(a + 520 + ((i * 71) % 90))} ${F(y)}h${F(50 + ((i * 29) % 80))}`);
  }
  const sp = speil.map(([x, y, w, h]) => `<rect x="${F(x)}" y="${F(y)}" width="${F(w)}" height="${F(h)}" fill="${C.lys}" opacity=".32"/>`).join('');
  const form = `M${x0} 300C${x0 + 30} ${yTopp + 18} ${x0 + 50} ${yTopp} ${x0 + 110} ${yTopp}H${x1}V300Z`;
  return `<path d="${form}" fill="url(#vann)"/><path d="${linjer.join('')}" stroke="${C.sti}" stroke-opacity=".14" stroke-width="1" stroke-linecap="round"/>${sp}<path d="M${x0 + 80} ${yTopp + 1}C${x0 + 100} ${yTopp} ${x0 + 110} ${yTopp} ${x0 + 130} ${yTopp}H${x1}" fill="none" stroke="${C.kant}" stroke-opacity=".18" stroke-width="1"/>`;
}

// Standardterreng: fjern rekke, midtre fjell rundt motivet (x 800–1150), nært land.
const FJERN = 'M0 300V264C120 260 220 256 300 248C380 240 430 214 500 210C560 206 600 226 650 222C720 214 760 176 830 170C880 166 900 190 940 188C1000 184 1040 150 1100 146C1150 143 1180 160 1200 158V300Z';
const LAND = 'M0 300V266C120 262 220 270 340 264C460 258 560 260 700 258C820 256 900 250 1000 252C1100 254 1150 248 1200 246V300Z';

// ---------- Motivene ----------
const motiver = {
  // 1 · Kom i gang: skilt ved stien og første varde, fjellet i bakgrunnen.
  '01-kom-i-gang': () => {
    const mid = 'M560 300V262C640 252 700 232 760 226C820 220 860 214 900 196C950 172 990 118 1020 112C1046 108 1076 150 1110 176C1140 198 1170 204 1200 206V300Z';
    const land = 'M0 300V266C140 262 260 270 380 264C520 258 640 262 760 258C840 255 900 246 960 248C1040 252 1110 244 1200 242V300Z';
    return [
      scene({ fjern: FJERN, mid, land }),
      `<path d="M1020 112C1030 110 1040 122 1050 134L1036 130L1026 140L1014 128L1002 134C1008 124 1013 114 1020 112Z" fill="url(#snoe)"/>`,
      sti('M760 300C800 286 860 272 900 262C950 250 980 232 1000 210C1012 196 1016 170 1020 140', 0.45),
      // skiltet
      silhuett('M876 262V188h4V262Z', 0.45),
      silhuett('M852 196h52l9 7-9 7h-52Z', 0.5),
      silhuett('M904 216h-50l-9 6.5 9 6.5h50Z', 0.5),
      strek('M860 203h34M862 222h32', 0.35, 1),
      varde(936, 254, 1.15, { tent: true }),
      granrad([[1090, 246, 44], [1112, 244, 58], [1136, 244, 40], [1160, 242, 50], [1182, 242, 36], [790, 258, 30], [808, 257, 40]]),
    ].join('');
  },

  // 2 · Filer, mapper og godkjenning: stabbur (lagring) og en grind (godkjenning).
  '02-filer-og-godkjenning': () => {
    const mid = 'M520 300V258C600 246 660 224 730 220C800 216 840 196 900 184C960 172 1020 150 1080 154C1130 158 1170 176 1200 178V300Z';
    const stabbur = [
      // stolper
      silhuett('M962 252V238h7V252ZM1002 252V238h7V252ZM1042 252V238h7V252Z', 0.35),
      // nedre etasje
      silhuett('M956 238V200h100V238Z', 0.45),
      // øvre etasje med utkraging
      silhuett('M944 200V176h124V200Z', 0.45),
      // tak
      silhuett('M928 178L1006 132L1084 178Z', 0.6),
      strek('M956 210h100M956 222h100M944 188h124', 0.16, 1),
      // dør med lys i sprekken og trapp
      `<rect x="992" y="180" width="16" height="20" fill="${C.land}" stroke="${C.linje}" stroke-opacity=".45" stroke-width="1"/>`,
      vindu(999, 182, 2.2, 16),
      strek('M986 238L998 200', 0.35, 1.2),
    ].join('');
    const grind = [
      silhuett('M826 262V214h6V262ZM894 262V214h6V262Z', 0.45),
      strek('M832 222h62M832 236h62M832 250h62M834 250L892 222', 0.55, 1.6),
      // gjerdet videre
      strek('M720 262V232M760 262V230M800 262V228M720 240h106M720 252h106', 0.3, 1.2),
      strek('M900 236h40M900 250h40M940 258V236', 0.3, 1.2),
    ].join('');
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      sti('M600 300C660 284 760 270 862 262C920 258 940 256 960 254', 0.45),
      grind,
      stabbur,
      granrad([[1110, 250, 52], [1134, 250, 66], [1160, 248, 44], [1184, 247, 56], [690, 260, 32], [672, 261, 24]]),
    ].join('');
  },

  // 3 · Stol, men sjekk: fyrlykta som lyser over sjøen.
  '03-stol-men-sjekk': () => {
    const mid = 'M520 300V258C600 250 680 236 740 238C790 240 820 226 860 224C900 222 940 238 980 240C1040 244 1100 222 1200 214V300Z';
    const land = 'M0 300V268C120 264 220 270 340 266C460 262 560 266 660 264C700 263 730 264 752 270C772 276 786 288 792 300Z';
    return [
      `<path d="${FJERN}" fill="url(#fjern)"/>`,
      `<path d="${mid}" fill="url(#mid)"/>`,
      vann(252, 600, 1200, [[1000, 262, 8, 2], [996, 270, 14, 1.6], [1002, 278, 6, 1.4]]),
      `<path d="${land}" fill="url(#land)"/>`,
      `<path d="M0 268C120 264 220 270 340 266C460 262 560 266 660 264C700 263 730 264 752 270C772 276 786 288 792 300" fill="none" stroke="url(#kam)" stroke-width="1.4"/>`,
      // lysstråler
      `<path d="M1000 160L760 128L760 196Z" fill="url(#straale-v)" opacity=".75"/>`,
      `<path d="M1000 160L1200 132L1200 182Z" fill="url(#straale-h)" opacity=".6"/>`,
      // skjæret
      silhuett('M930 262C944 246 966 238 1000 238C1034 238 1056 248 1072 262Z', 0.4),
      // tårnet
      silhuett('M982 240L988 172H1012L1018 240Z', 0.5),
      strek('M985 214H1015M987 194H1013', 0.3, 1),
      silhuett('M978 172H1022V168H978Z', 0.5),
      `<rect x="988" y="150" width="24" height="18" fill="#FFF4D6"/>`,
      `<circle cx="1000" cy="159" r="30" fill="url(#glod)"/>`,
      strek('M994 150V168M1006 150V168', 0.5, 1, C.land),
      silhuett('M986 150C986 140 1014 140 1014 150Z', 0.5),
      strek('M1000 140V134', 0.5, 1.4),
      // en liten båt
      silhuett('M820 262h40l-6 6h-28Z', 0.35),
      strek('M840 262V244', 0.4, 1),
      silhuett('M841 245L856 260H841Z', 0.3),
    ].join('');
  },

  // 4 · Personvern og modellvalg: hytta med lys i vinduet (lokalt) og en sky over fjellet (sky). Skyen svever godt
  // over fjellet, med grønn kant, så de to ikke flyter sammen.
  '04-personvern-og-modellvalg': () => {
    const mid = 'M520 300V260C600 248 660 230 740 226C820 222 860 206 910 200C960 194 1000 206 1040 206C1090 206 1140 198 1200 192V300Z';
    const sky = 'M1032 150C1016 150 1008 140 1013 131C1017 123 1027 120 1034 124C1036 110 1052 101 1066 105C1074 95 1095 95 1103 108C1118 104 1134 115 1129 128C1142 131 1145 147 1131 150Z';
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      `<path d="${sky}" fill="${C.mid}" stroke="${C.kant}" stroke-opacity=".62" stroke-width="1.4" stroke-linejoin="round"/>`,
      strek('M1030 141C1056 139 1092 141 1122 139', 0.2, 1),
      silhuett('M900 254V212h104V254Z', 0.45),
      silhuett('M886 216L952 170L1018 216Z', 0.66),
      silhuett('M976 192V172h11V200Z', 0.45),
      strek('M982 166C976 158 988 152 982 142', 0.28, 1.2),
      vindu(913, 224, 17, 14),
      vindu(974, 224, 17, 14),
      `<rect x="943" y="226" width="16" height="28" fill="${C.land}" stroke="${C.linje}" stroke-opacity=".35" stroke-width="1"/>`,
      sti('M760 300C820 286 880 272 930 262C944 259 948 257 951 254', 0.4),
      granrad([[872, 256, 44], [854, 258, 32], [1040, 252, 46], [1062, 251, 58], [1150, 248, 52], [1174, 247, 38]]),
    ].join('');
  },

  // 5 · Godt norsk: bautasteinen, smal, høy og massiv, med en lys og en mørk side, og en lavere stein ved siden av.
  // Ingen innhogde tegn.
  '05-godt-norsk': () => {
    const mid = 'M520 300V262C600 250 680 232 760 228C840 224 880 210 940 208C1000 206 1040 214 1100 206C1150 198 1180 190 1200 188V300Z';
    // Omrisset og ryggen som deler steinen i en lys venstre side og en mørk høyre side.
    const stein = 'M968 258L964 222L967 190L972 160L980 144L994 132L1004 138L1012 152L1016 178L1019 214L1016 258Z';
    const hoyre = 'M994 132L1004 138L1012 152L1016 178L1019 214L1016 258H996L998 214L996 170Z';
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      silhuett('M926 263C948 254 980 252 1010 253C1042 252 1070 254 1092 263Z', 0.3),
      `<path d="${stein}" fill="url(#mid)"/>`,
      `<path d="${hoyre}" fill="${C.skygge}" fill-opacity=".8"/>`,
      `<path d="${stein}" fill="none" stroke="${C.kant}" stroke-opacity=".45" stroke-width="1.3" stroke-linejoin="round"/>`,
      strek('M964 222L967 190L972 160L980 144L994 132', 0.9, 1.7, C.gronn),
      strek('M976 196L982 204M972 232L980 228M1004 186L1008 196', 0.3, 1),
      `<path d="M1036 258L1034 236L1040 216L1050 210L1058 218L1062 240L1060 258Z" fill="url(#mid)" stroke="${C.kant}" stroke-opacity=".45" stroke-width="1.1" stroke-linejoin="round"/>`,
      strek('M1034 236L1040 216L1050 210', 0.7, 1.3, C.gronn),
      granrad([[880, 258, 40], [902, 257, 54], [1110, 250, 46], [1134, 249, 60], [1158, 248, 40]]),
    ].join('');
  },

  // 6 · Prosjekter og ferdigheter: tre naust ved sjøen, ett per sak. Ulik høyde, lys i gluggen på det midterste, og
  // speilingen i sjøen som noen få vannrette streker.
  '06-prosjekter-og-ferdigheter': () => {
    const mid = 'M520 300V256C600 246 660 226 740 222C820 218 860 200 930 192C990 186 1040 198 1100 188C1150 180 1180 178 1200 178V300Z';
    // Land fram til en smal strand der naustene står. Sjøen ligger foran stranden.
    const kam = 'M0 266C140 262 260 270 380 264C520 258 640 262 760 258C800 256 830 254 860 254H1200';
    const land = `${kam}V261H872C858 263 848 280 842 300H0Z`;
    const naust = (x, w, h, lys) => {
      const tak = 254 - h;
      const topp = tak - w * 0.42;
      return [
        silhuett(`M${x} 255V${tak}h${w}V255Z`, 0.42),
        silhuett(`M${x - 8} ${tak + 2}L${x + w / 2} ${F(topp)}L${x + w + 8} ${tak + 2}Z`, 0.64),
        `<rect x="${F(x + w * 0.27)}" y="${tak + 10}" width="${F(w * 0.46)}" height="${h - 9}" fill="${C.land}" stroke="${C.linje}" stroke-opacity=".35" stroke-width="1"/>`,
        strek(`M${x + w / 2} ${tak + 10}V255`, 0.25, 1),
        lys ? vindu(x + w / 2 - 4, F(topp + (tak - topp) * 0.48), 8, 7) : '',
      ].join('');
    };
    // Speilingen: korte streker under hvert naust, svakere nedover.
    const speil = [[862, 70], [940, 86], [1036, 72]].flatMap(([x, w]) => [0, 1, 2].map((i) => `M${x + 6 + i * 6} ${268 + i * 7}h${w - 12 - i * 12}`)).join('');
    return [
      `<path d="${FJERN}" fill="url(#fjern)"/>`,
      `<path d="${mid}" fill="url(#mid)"/>`,
      `<path d="${apen(mid)}" fill="none" stroke="${C.kant}" stroke-opacity=".13" stroke-width="1.2"/>`,
      `<path d="M760 300V262H1200V300Z" fill="url(#vann)"/>`,
      `<path d="${land}" fill="url(#land)"/>`,
      `<path d="M872 261.5H1200" stroke="${C.kant}" stroke-opacity=".22" stroke-width="1"/>`,
      `<path d="${kam}" fill="none" stroke="url(#kam)" stroke-width="1.4"/>`,
      naust(866, 60, 38), naust(944, 76, 56, true), naust(1040, 62, 44),
      `<path d="${speil}" stroke="${C.linje}" stroke-opacity=".3" stroke-width="1.4" stroke-linecap="round"/>`,
      `<rect x="979" y="271" width="6" height="2" fill="${C.lys}" opacity=".45"/><rect x="980" y="278" width="4" height="1.6" fill="${C.lys}" opacity=".3"/>`,
      granrad([[1128, 250, 50], [1152, 249, 62], [1178, 248, 44], [836, 256, 40], [818, 257, 30]]),
    ].join('');
  },

  // 7 FU · Litteratur og kilder: kilden som velder fram fra en sprekk ved foten av berget, samler seg i en kulp og renner
  // videre som en bekk fram mot forgrunnen. Vannet er blått med lyse strømstreker.
  '07-fu-litteratur-og-kilder': () => {
    const mid = 'M520 300V258C600 246 660 228 740 222C820 216 880 200 940 194C1000 188 1060 198 1110 190C1150 184 1180 182 1200 182V300Z';
    // Berget er en ujevn knaus med hyller, bratt mot høyre, så det ikke ligner en kuppel.
    const berg = 'M878 256L890 236L902 230L914 212L930 206L944 190L962 186L976 170L996 166L1010 156L1030 162L1044 158L1060 176L1068 194L1084 206L1090 230L1100 256Z';
    const sprekk = 'M1018 206L1024 218L1019 230L1025 242L1021 256L1010 256L1014 242L1008 230L1013 216Z';
    const vann = C.kulp;
    const lys = C.strom;
    // Strømstrekene: korte, buede streker i ulike lengder, tettere og lengre nærmere.
    const strom = (liste) => `<path d="${liste.map(([x, y, l, b]) => `M${x} ${y}q${F(-l / 2)} ${F(b)} ${-l} ${F(b * 1.6)}`).join('')}" fill="none" stroke="${lys}" stroke-opacity=".7" stroke-width="1.2" stroke-linecap="round"/>`;
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      `<path d="${berg}" fill="${C.land}" stroke="${C.kant}" stroke-opacity=".5" stroke-width="1.3" stroke-linejoin="round"/>`,
      strek('M914 212L924 226L932 246M962 186L968 204L960 222M1030 162L1036 182L1048 192M1068 194L1062 214', 0.24, 1),
      granrad([[1000, 168, 22, 0.35], [1016, 160, 28, 0.35], [944, 192, 18, 0.3]]),
      `<path d="${sprekk}" fill="${C.mork}" stroke="${C.kant}" stroke-opacity=".45" stroke-width="1"/>`,
      // Vannet som velder ut av sprekken og ned i kulpen.
      strek('M1016 238C1015 246 1013 252 1010 259M1020 246C1020 251 1019 255 1017 260', 0.85, 1.6, C.vannlys),
      // Kulpen og bekken: blått vann med lys kant, bredere nærmere.
      `<path d="M1046 262C1046 268 1028 272 1004 272C996 272 988 271 980 270C952 273 926 278 900 284C878 290 862 296 856 300H826C840 290 862 280 890 274C922 267 950 264 972 262C978 256 994 254 1010 254C1030 254 1046 257 1046 262Z" fill="${vann}"/>`,
      `<path d="M972 262C978 256 994 254 1010 254C1030 254 1046 257 1046 262M972 262C950 264 922 267 890 274C862 280 840 290 826 300" fill="none" stroke="${C.kant}" stroke-opacity=".4" stroke-width="1"/>`,
      `<path d="M996 261C1004 259 1018 259 1026 262M1002 266C1010 264 1018 264 1024 266" fill="none" stroke="${lys}" stroke-opacity=".6" stroke-width="1" stroke-linecap="round"/>`,
      strom([[968, 265, 12, 1], [946, 270, 9, 1], [926, 272, 14, 1.6], [956, 266, 6, 0.6], [906, 278, 16, 2.4], [886, 286, 12, 2.6], [870, 289, 20, 4], [850, 296, 14, 3]]),
      granrad([[1102, 252, 50], [1126, 251, 64], [1150, 250, 44], [862, 258, 42], [842, 259, 30]]),
    ].join('');
  },

  // 7 ADM · Brev, e-post og møtereferat: postkassestativet ved veien med tre kasser og et brev, og stolpen med
  // ledningen lenger bak.
  '07-adm-brev-epost-og-referat': () => {
    const mid = 'M520 300V258C600 246 680 232 760 228C840 224 900 206 960 200C1020 194 1060 204 1110 196C1150 190 1180 184 1200 184V300Z';
    const kasse = (x) => [silhuett(`M${x} 222h32v-17c0-12-32-12-32 0Z`, 0.55), strek(`M${x + 5} 211h22`, 0.32, 1), silhuett(`M${x + 26} 214h4v-14h-4Z`, 0.3)].join('');
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      `<path d="M720 300C790 282 880 268 1000 264C1080 261 1140 259 1200 258" fill="none" stroke="${C.sti}" stroke-opacity=".14" stroke-width="12"/>`,
      // Stolpen lenger bak: tynnere og svakere.
      silhuett('M1092 254V136h3V254Z', 0.32),
      silhuett('M1080 146h28v3h-28Z', 0.32),
      strek('M1082 147C1040 162 990 164 930 156M1106 147C1150 160 1180 162 1200 160', 0.28, 1),
      // Stativet med tre kasser.
      silhuett('M924 256V222h5V256ZM1034 256V222h5V256Z', 0.45),
      silhuett('M916 226h128v-4h-128Z', 0.5),
      kasse(922), kasse(964), kasse(1006),
      `<path d="M972 202l15-6 5 12-15 6Z" fill="${C.neste}" fill-opacity=".9"/>`,
      strek('M975 203l9 1', 0.5, 0.8, '#0B1828'),
      granrad([[872, 260, 40], [892, 259, 54], [1136, 248, 50], [1160, 247, 62], [1184, 246, 42]]),
    ].join('');
  },

  // 8 FU · Akademisk skriving og formidling: bålet der historiene fortelles, med tre sittende personer, gnister og varmt
  // lys på kantene.
  '08-fu-skriving-og-formidling': () => {
    const mid = 'M520 300V258C600 248 660 228 740 222C820 216 880 200 950 194C1010 188 1060 198 1110 190C1150 184 1180 180 1200 180V300Z';
    // En sittende person med knærne opp. `v` er 1 når personen ser mot høyre, -1 mot venstre.
    const person = (x, y, s, v) => {
      const k = (dx, dy) => `${F(x + dx * s * v)} ${F(y + dy * s)}`;
      const kropp = `M${k(-10, 0)}C${k(-12, -12)} ${k(-11, -22)} ${k(-6, -27)}L${k(0, -29)}C${k(5, -27)} ${k(8, -22)} ${k(13, -17)}L${k(19, -15)}L${k(24, 0)}Z`;
      const lys = `M${k(0, -29)}C${k(5, -27)} ${k(8, -22)} ${k(13, -17)}L${k(19, -15)}L${k(24, 0)}`;
      return `<path d="${kropp}" fill="${C.land}"/><circle cx="${F(x - 1 * s * v)}" cy="${F(y - 35 * s)}" r="${F(6.2 * s)}" fill="${C.land}"/>` +
        strek(lys, 0.6, 1.2, C.glod) + `<path d="M${k(3, -38)}A${F(6.2 * s)} ${F(6.2 * s)} 0 0 ${v > 0 ? 1 : 0} ${k(3, -32)}" fill="none" stroke="${C.glod}" stroke-opacity=".6" stroke-width="1.1"/>`;
    };
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      `<circle cx="1000" cy="244" r="78" fill="url(#glod)"/>`,
      person(980, 246, 0.72, 1),
      person(946, 254, 1.05, 1),
      person(1056, 254, 1.05, -1),
      `<path d="M986 254C978 238 990 226 992 212C998 224 1006 226 1004 214C1018 226 1018 242 1012 254Z" fill="${C.lys}"/>`,
      `<path d="M994 254C991 244 996 236 999 228C1002 238 1008 241 1005 254Z" fill="#FFF7E3"/>`,
      strek('M980 256L1020 248M982 248L1018 256', 0.7, 2.4, '#2A1D10'),
      `<g fill="${C.lys}"><circle cx="1006" cy="200" r="1.4" opacity=".9"/><circle cx="994" cy="190" r="1.1" opacity=".7"/><circle cx="1012" cy="180" r="1" opacity=".55"/><circle cx="998" cy="168" r=".9" opacity=".4"/><circle cx="1016" cy="160" r=".8" opacity=".3"/></g>`,
      granrad([[880, 258, 46], [900, 257, 60], [1130, 250, 50], [1156, 249, 64], [1180, 248, 42]]),
    ].join('');
  },

  // 8 ADM · Vedtak, innsyn og lovverk: tinghuset med gavl og fire søyler, og lyset fra døra som faller på trappen.
  '08-adm-saksbehandling-og-lovverk': () => {
    const mid = 'M520 300V258C600 246 680 228 760 224C840 220 880 204 950 196C1010 190 1060 198 1110 190C1150 184 1180 178 1200 178V300Z';
    const soyler = [944, 966, 1025, 1047].map((x) => silhuett(`M${x} 246V198h9V246ZM${x - 2} 202h13v-4h-13Z`, 0.45)).join('');
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      silhuett('M940 246V196h120V246Z', 0.18),
      vindu(990, 210, 20, 36),
      soyler,
      silhuett('M914 260h172v-5h-172ZM922 255h156v-5h-156ZM930 250h140v-4h-140Z', 0.42),
      `<path d="M990 246H1010L1026 260H974Z" fill="${C.glod}" fill-opacity=".32"/>`,
      silhuett('M932 196V186h136V196Z', 0.5),
      silhuett('M926 187L1000 148L1074 187Z', 0.68),
      strek('M944 183L1000 154L1056 183Z', 0.26, 1),
      `<circle cx="1000" cy="173" r="5" fill="none" stroke="${C.linje}" stroke-opacity=".5" stroke-width="1.2"/>`,
      granrad([[874, 258, 44], [896, 257, 58], [1112, 250, 50], [1138, 249, 64], [1164, 248, 44]]),
    ].join('');
  },

  // 9 FU · Undervisning og vurdering: skolestua med en rad tente vinduer, klokketårnet og en vimpel på stanga.
  '09-fu-undervisning-og-vurdering': () => {
    const mid = 'M520 300V258C600 246 670 230 750 226C830 222 880 206 950 198C1010 192 1060 200 1110 192C1150 186 1180 180 1200 180V300Z';
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      silhuett('M900 254V210h156V254Z', 0.45),
      silhuett('M890 213L914 192H1042L1066 213Z', 0.64),
      silhuett('M968 194V168h24V194Z', 0.5),
      silhuett('M964 170L980 148L996 170Z', 0.66),
      `<path d="M975 188v-8a5 5 0 0 1 10 0v8Z" fill="${C.mork}" stroke="${C.linje}" stroke-opacity=".4" stroke-width=".9"/>`,
      ...[908, 928, 948, 1001, 1021, 1041].map((x) => vindu(x, 220, 9, 14)),
      `<rect x="971" y="228" width="18" height="26" fill="${C.land}" stroke="${C.linje}" stroke-opacity=".35" stroke-width="1"/>`,
      silhuett('M1088 254V156h3V254Z', 0.45),
      `<path d="M1091 158C1104 160 1116 163 1130 165C1116 167 1104 170 1091 172Z" fill="${C.flagg}" fill-opacity=".5"/>`,
      granrad([[872, 258, 44], [856, 259, 32], [1130, 250, 50], [1156, 249, 64], [1180, 248, 42]]),
    ].join('');
  },

  // 9 ADM · Saksframlegg, høring og utredning: fem bygg som stiger som et søylediagram, med vinduslys i rutemønster og en grønn
  // kurve gjennom toppene.
  '09-adm-saksframlegg-og-tall': () => {
    const mid = 'M520 300V258C600 246 680 230 760 226C840 222 890 210 960 204C1020 198 1060 206 1110 198C1150 192 1180 188 1200 188V300Z';
    const hoyder = [30, 46, 62, 80, 98];
    const punkter = [];
    const bygg = hoyder.map((h, i) => {
      const x = 912 + i * 36;
      const topp = 254 - h;
      punkter.push([x + 15, topp - 12]);
      const vinduer = [];
      for (let r = 0; r * 11 + 9 < h - 4; r++) {
        for (let c = 0; c < 2; c++) if ((r * 2 + c + i) % 3 !== 1) vinduer.push(vindu(x + 7 + c * 11, topp + 7 + r * 11, 5, 5, false));
      }
      return silhuett(`M${x} 254V${topp}h30V254Z`, 0.48) + vinduer.join('');
    }).join('');
    const kurve = punkter.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      `<circle cx="1000" cy="214" r="80" fill="url(#glod)" opacity=".45"/>`,
      bygg,
      strek(kurve, 0.8, 1.6, C.gronn),
      punkter.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="${C.gronn}"/>`).join(''),
      granrad([[872, 258, 44], [892, 257, 56], [1120, 250, 48], [1146, 249, 62], [1172, 248, 42]]),
    ].join('');
  },

  // 10 · Koblinger og planlagte oppgaver: taubanen opp fjellsiden, med to master, vaieren, én gondol med lys og en hytte
  // nederst og en øverst.
  '10-koblinger-og-planlagt': () => {
    const fjell = 'M700 300V262C780 258 860 252 920 244C980 234 1022 206 1058 160C1074 138 1086 116 1096 108C1110 100 1130 108 1150 124C1170 138 1186 146 1200 150V300Z';
    const vaier = (dy) => `M884 ${232 + dy}L1080 ${114 + dy}`;
    const mast = (x, fot, topp) => silhuett(`M${x - 5} ${fot}L${x - 1.5} ${topp}H${x + 1.5}L${x + 5} ${fot}Z`, 0.5) +
      strek(`M${x - 4} ${F(fot - (fot - topp) * 0.3)}L${x + 3} ${F(fot - (fot - topp) * 0.6)}M${x + 4} ${F(fot - (fot - topp) * 0.3)}L${x - 3} ${F(fot - (fot - topp) * 0.6)}`, 0.3, 0.8) +
      silhuett(`M${x - 9} ${topp + 1}h18v-3h-18Z`, 0.55);
    return [
      `<path d="${FJERN}" fill="url(#fjern)"/>`,
      `<path d="${fjell}" fill="url(#mid)"/>`,
      `<path d="${apen(fjell)}" fill="none" stroke="${C.kant}" stroke-opacity=".35" stroke-width="1.3" stroke-linejoin="round"/>`,
      `<path d="M1096 108C1110 100 1130 108 1150 124L1132 120L1120 128L1106 116L1092 118Z" fill="url(#snoe)"/>`,
      `<path d="${LAND}" fill="url(#land)"/>`,
      `<path d="${apen(LAND)}" fill="none" stroke="url(#kam)" stroke-width="1.4"/>`,
      mast(932, 244, 200), mast(1006, 214, 157),
      strek(vaier(0), 0.8, 1.8),
      strek(vaier(5), 0.55, 1.4),
      // Gondolen mellom mastene.
      strek('M968 179V190', 0.6, 1.2),
      silhuett('M956 190h24v18h-24Z', 0.6),
      vindu(959, 194, 7, 7, false), vindu(970, 194, 7, 7, false),
      `<circle cx="968" cy="199" r="24" fill="url(#glod)" opacity=".65"/>`,
      // Hytta nederst og stasjonen øverst.
      silhuett('M850 254V232h38V254Z', 0.45),
      silhuett('M844 234L869 218L894 234Z', 0.62),
      vindu(858, 240, 8, 7),
      silhuett('M1074 118V102h32V118Z', 0.5),
      silhuett('M1068 104L1090 90L1112 104Z', 0.66),
      vindu(1086, 106, 7, 6),
      granrad([[822, 258, 40], [804, 259, 30], [1150, 250, 50], [1174, 249, 62], [1196, 248, 44]]),
    ].join('');
  },

  // 11 · Koding og automatisering: kvernhuset, der vannhjulet går av seg selv. Hjulet er stort med eiker og skovler, og
  // bekken renner under. Hjulet står stille (ingen animasjon).
  '11-koding-og-automatisering': () => {
    const mid = 'M520 300V258C600 246 680 230 760 226C840 222 890 208 950 200C1010 192 1060 198 1110 190C1150 184 1180 178 1200 178V300Z';
    const cx = 1056, cy = 220, r = 40;
    const vinkler = [0, 45, 90, 135, 180, 225, 270, 315].map((v) => (v * Math.PI) / 180);
    const eiker = vinkler.map((a) => `M${cx} ${cy}L${F(cx + (r - 5) * Math.cos(a))} ${F(cy + (r - 5) * Math.sin(a))}`).join('');
    const skovler = vinkler.map((a) => {
      const a2 = a + Math.PI / 8;
      return `M${F(cx + (r - 6) * Math.cos(a2))} ${F(cy + (r - 6) * Math.sin(a2))}L${F(cx + (r + 4) * Math.cos(a2))} ${F(cy + (r + 4) * Math.sin(a2))}`;
    }).join('');
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      // Renna som fører vannet inn over hjulet.
      silhuett('M1150 254V176h4V254ZM1118 254V180h4V254Z', 0.3),
      silhuett('M1062 176L1160 170V176L1062 182Z', 0.5),
      strek('M1064 182C1062 186 1060 190 1060 194', 0.75, 1.6, C.vannlys),
      // Kvernhuset.
      silhuett('M916 256V206h96V256Z', 0.45),
      silhuett('M904 210L964 174L1024 210Z', 0.66),
      vindu(932, 220, 12, 13),
      `<rect x="966" y="228" width="16" height="28" fill="${C.land}" stroke="${C.linje}" stroke-opacity=".35" stroke-width="1"/>`,
      // Hjulet.
      `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${C.land}" fill-opacity=".85" stroke="${C.kant}" stroke-opacity=".6" stroke-width="2"/>`,
      `<circle cx="${cx}" cy="${cy}" r="${r - 6}" fill="none" stroke="${C.kant}" stroke-opacity=".35" stroke-width="1.2"/>`,
      strek(eiker, 0.5, 1.4),
      strek(skovler, 0.55, 2.2),
      `<circle cx="${cx}" cy="${cy}" r="5" fill="${C.linje}" fill-opacity=".65"/>`,
      // Bekken under hjulet og fram mot forgrunnen.
      `<path d="M1120 262C1090 262 1060 264 1030 268C990 274 950 284 920 300" fill="none" stroke="${C.bekk}" stroke-opacity=".3" stroke-width="9" stroke-linecap="round"/>`,
      strek('M1100 262C1074 263 1050 265 1026 269', 0.7, 1.2, C.vannlys),
      strek('M1012 272C990 277 968 284 950 292', 0.55, 1.1, C.vannlys),
      granrad([[880, 258, 44], [862, 259, 32], [1176, 248, 50], [1194, 247, 40]]),
    ].join('');
  },

  // 13 · Modeller og styrke: tre topper i stigende høyde, én for hver styrke. Varden på den laveste er slukket, den
  // midterste er hvit og den høyeste lyser. Snø på den høyeste toppen.
  '13-modeller-og-styrke': () => {
    const mid = 'M520 300V262C600 252 680 238 760 234C840 230 880 222 930 220C990 218 1040 214 1100 208C1150 202 1180 198 1200 196V300Z';
    return [
      `<path d="${FJERN}" fill="url(#fjern)"/>`,
      `<path d="${mid}" fill="url(#mid)"/>`,
      `<path d="${apen(mid)}" fill="none" stroke="${C.kant}" stroke-opacity=".13" stroke-width="1.2" stroke-linejoin="round"/>`,
      silhuett('M990 264C1022 214 1052 152 1075 130C1098 152 1128 214 1160 264Z', 0.55),
      `<path d="M1075 130C1084 138 1092 148 1099 160L1088 155L1080 164L1071 153L1060 159C1066 148 1070 138 1075 130Z" fill="url(#snoe)"/>`,
      silhuett('M916 264C942 230 964 192 982 178C1000 192 1022 230 1048 264Z', 0.45),
      silhuett('M846 264C870 246 890 224 905 216C920 224 940 246 964 264Z', 0.35),
      `<path d="${LAND}" fill="url(#land)"/>`,
      `<path d="${apen(LAND)}" fill="none" stroke="url(#kam)" stroke-width="1.4" stroke-linejoin="round"/>`,
      varde(905, 216, 0.5, { kant: 0.55 }),
      varde(982, 178, 0.6, { neste: true }),
      varde(1075, 130, 0.78, { tent: true }),
      sti('M780 300C820 286 856 274 886 264', 0.4),
      granrad([[860, 258, 36], [838, 259, 28], [1166, 248, 46], [1188, 247, 34]]),
    ].join('');
  },

  // 12 FU · Hele forskningsløpet: toppen, med stien og fire tente varder, observatoriet på toppen.
  '12-fu-hele-forskningslopet': () => topp('fu'),
  // 12 ADM · En uke i forvaltningen: toppen, med stien og fire tente varder, Fjordvik ved foten.
  '12-adm-en-uke-i-forvaltningen': () => topp('adm'),

  // 18 · Språkmodeller og agenter: steiner lagt én og én over bekken, slik modellen skriver ett ord om gangen. Den neste
  // steinen er bare stiplet (den som forutsies), og varden på andre siden er målet agenten jobber mot.
  '18-sprakmodell-og-ki-agenter': () => {
    const mid = 'M520 300V258C600 248 680 230 760 226C840 222 880 206 940 200C1000 194 1050 206 1110 196C1150 190 1180 186 1200 186V300Z';
    const stein = (x, y, w, h) => `M${x - w} ${y}C${x - w} ${F(y - h)} ${x + w} ${F(y - h)} ${x + w} ${y}Z`;
    const steiner = [[870, 268, 15, 15], [900, 264, 14, 14], [929, 261, 13, 13], [956, 258, 12, 12]];
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      vann(262, 820, 1020, []),
      ...steiner.map(([x, y, w, h], i) => silhuett(stein(x, y, w, h), F(0.3 + i * 0.12))),
      `<circle cx="983" cy="252" r="16" fill="url(#gronnglod)" opacity=".7"/>`,
      `<path d="${stein(983, 256, 11, 11)}" fill="none" stroke="${C.spor}" stroke-opacity=".75" stroke-width="1.3" stroke-dasharray="3 3"/>`,
      varde(1040, 250, 1.15, { tent: true }),
      granrad([[1100, 250, 48], [1124, 249, 62], [1150, 248, 44], [800, 258, 34], [818, 257, 44]]),
    ].join('');
  },

  // 19 ADM · Maler og klipp og lim: vedskjulet med kubber stablet i like rader, slik malen gir alle samme form.
  '19-adm-maler-og-klipp-og-lim': () => {
    const mid = 'M520 300V258C600 246 680 228 760 224C840 220 890 204 950 198C1010 192 1060 204 1110 194C1150 188 1180 184 1200 184V300Z';
    const kubber = [];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 8; c++) {
        const x = 943 + c * 13 + (r % 2) * 3;
        const y = 244 - r * 11.5;
        kubber.push(`<circle cx="${F(x)}" cy="${F(y)}" r="5.6" fill="${C.mid}" stroke="${C.kant}" stroke-opacity=".42" stroke-width=".9"/><circle cx="${F(x)}" cy="${F(y)}" r="2" fill="none" stroke="${C.linje}" stroke-opacity=".28" stroke-width=".8"/>`);
      }
    }
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      silhuett('M930 252V194h122V252Z', 0.32),
      ...kubber,
      silhuett('M930 252V196h5V252ZM1047 252V196h5V252Z', 0.5),
      silhuett('M918 198L991 166L1064 198L1060 202L991 172L922 202Z', 0.65),
      strek('M930 198H1052', 0.3, 1),
      silhuett('M1074 252V240h22V252Z', 0.4),
      `<circle cx="1085" cy="238" r="4.6" fill="${C.mid}" stroke="${C.kant}" stroke-opacity=".42" stroke-width=".9"/>`,
      granrad([[878, 256, 42], [898, 255, 56], [1120, 250, 50], [1146, 249, 62], [1172, 248, 42]]),
    ].join('');
  },

  // 20 ADM · Excel 1: formler: hesjen, med staur og streng i rader og kolonner som et regneark. Én rute lyser.
  '20-adm-excel-formler': () => {
    const mid = 'M520 300V258C600 248 680 232 760 228C840 224 890 210 950 206C1010 202 1060 210 1110 202C1150 196 1180 192 1200 192V300Z';
    const staur = [912, 952, 992, 1032, 1072];
    const rader = [214, 226, 238];
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      ...rader.slice(0, 2).map((y, i) => `<path d="M${staur[0]} ${y}H${staur[4]}V${y + 10}H${staur[0]}Z" fill="${C.mid}" stroke="${C.kant}" stroke-opacity="${F(0.3 + i * 0.1)}" stroke-width=".9"/>`),
      silhuett(staur.map((x) => `M${x - 2} 254V198h4V254Z`).join(''), 0.5),
      strek(rader.map((y) => `M${staur[0] - 4} ${y}H${staur[4] + 4}`).join('') + 'M908 202H1076', 0.6, 1.1),
      `<rect x="993" y="227" width="38" height="10" fill="${C.lys}" opacity=".55"/>`,
      `<circle cx="1012" cy="232" r="22" fill="url(#glod)"/>`,
      strek('M912 198L904 186M952 198L946 186M992 198L986 186M1032 198L1026 186M1072 198L1066 186', 0.35, 1),
      granrad([[872, 257, 40], [890, 256, 52], [1110, 250, 48], [1134, 249, 60], [1160, 248, 42]]),
    ].join('');
  },

  // 21 ADM · Excel 2: rydde, sortere og analysere: en ujevn steinrøys til venstre og et ryddig steingjerde til høyre.
  '21-adm-excel-rydd-og-analyser': () => {
    const mid = 'M520 300V258C600 246 680 228 760 224C840 220 890 206 950 200C1010 194 1060 204 1110 196C1150 190 1180 186 1200 186V300Z';
    const roys = [[900, 254, 13, 11], [920, 255, 9, 8], [910, 244, 8, 8], [932, 252, 7, 6], [894, 241, 6, 5], [926, 244, 6, 6]];
    const blokker = [];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 5; c++) {
        const x = 968 + c * 22 + (r % 2 ? 11 : 0);
        const w = r % 2 && c === 4 ? 11 : 20;
        blokker.push(`M${x} ${253 - r * 10}h${w}v-8.6h-${w}Z`);
      }
    }
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      ...roys.map(([x, y, w, h]) => silhuett(`M${x - w} ${y}C${x - w} ${y - h} ${x + w} ${y - h} ${x + w} ${y}Z`, 0.38)),
      silhuett(blokker.join(''), 0.55),
      sti('M944 262C950 256 956 252 964 250', 0.5),
      `<circle cx="1036" cy="226" r="40" fill="url(#gronnglod)" opacity=".35"/>`,
      granrad([[858, 258, 40], [876, 257, 52], [1110, 250, 48], [1136, 249, 62], [1162, 248, 42]]),
    ].join('');
  },

  // 22 ADM · Økonomi 1: budsjett og avvik: skålvekta på benken, med budsjettet i den ene skåla og regnskapet i den andre.
  '22-adm-budsjett-og-avvik': () => {
    const mid = 'M520 300V258C600 248 680 230 760 226C840 222 890 206 950 200C1010 194 1060 206 1110 196C1150 190 1180 186 1200 186V300Z';
    const skal = (x, y) => [strek(`M${x} ${F(y - 26)}L${x - 14} ${y}M${x} ${F(y - 26)}L${x + 14} ${y}`, 0.5, 1), silhuett(`M${x - 18} ${y}h36c-3 8-10 11-18 11s-15-3-18-11Z`, 0.55)].join('');
    const mynter = (x, y, n) => Array.from({ length: n }, (_, i) => `<rect x="${x - 7}" y="${F(y - 3.6 * (i + 1))}" width="14" height="3" rx="1.2" fill="${C.lys}" opacity=".7"/>`).join('');
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      silhuett('M930 254V238h4V254ZM1066 254V238h4V254ZM926 240h148v-6H926Z', 0.4),
      silhuett('M996 234V170h8V234ZM986 236h28v-4h-28Z', 0.55),
      strek('M956 182L1044 172', 0.75, 2.2),
      `<circle cx="1000" cy="177" r="3.4" fill="${C.gronn}"/>`,
      skal(956, 208), skal(1044, 198),
      mynter(956, 208, 4), mynter(1044, 198, 2),
      `<circle cx="1000" cy="200" r="60" fill="url(#glod)" opacity=".35"/>`,
      granrad([[880, 257, 42], [900, 256, 56], [1112, 250, 48], [1136, 249, 62], [1162, 248, 42]]),
    ].join('');
  },

  // 23 ADM · Økonomi 2: prognose og notat: værstasjonen med hytta på bein og vindmåleren, og en sky som kommer inn.
  '23-adm-prognose-og-notat': () => {
    const mid = 'M520 300V258C600 246 680 228 760 224C840 220 890 204 950 198C1010 192 1060 204 1110 194C1150 188 1180 184 1200 184V300Z';
    const sky = 'M1062 148C1050 148 1044 140 1048 133C1051 127 1058 125 1064 128C1066 118 1078 112 1088 115C1095 108 1110 109 1115 118C1126 116 1136 124 1132 133C1141 135 1143 147 1132 148Z';
    return [
      scene({ fjern: FJERN, mid, land: LAND }),
      `<path d="${sky}" transform="translate(-26 4)" fill="${C.mid}" stroke="${C.kant}" stroke-opacity=".55" stroke-width="1.3" stroke-linejoin="round"/>`,
      // hytta på bein, med lameller
      silhuett('M936 254V226h4V254ZM972 254V226h4V254Z', 0.45),
      silhuett('M930 228V192h52V228Z', 0.5),
      silhuett('M926 194L956 182L986 194Z', 0.6),
      strek('M934 200h44M934 207h44M934 214h44M934 221h44', 0.3, 1),
      // vindmåleren: mast, pil og tre skåler
      silhuett('M1016 254V150h4V254Z', 0.55),
      strek('M996 166H1044M1040 161L1046 166L1040 171', 0.7, 1.6),
      silhuett('M996 160L986 166L996 172Z', 0.6),
      strek('M1018 150V140M1018 140L1006 134M1018 140L1030 134M1018 140V128', 0.55, 1.2),
      `<circle cx="1006" cy="134" r="2.6" fill="${C.gronn}"/><circle cx="1030" cy="134" r="2.6" fill="${C.gronn}"/><circle cx="1018" cy="128" r="2.6" fill="${C.gronn}"/>`,
      `<path d="M1050 176h36M1058 186h30M1046 196h26" stroke="${C.linje}" stroke-opacity=".3" stroke-width="1.2" stroke-linecap="round" stroke-dasharray="6 5"/>`,
      vindu(950, 236, 6, 6),
      granrad([[880, 257, 42], [900, 256, 56], [1120, 250, 48], [1146, 249, 62], [1172, 248, 42]]),
    ].join('');
  },

  // Hjemmeoppgavene bruker samme lille nabolag med ulike motiver i forgrunnen.
  '14-pa-forste-oppdrag': () => nabolag([
    silhuett('M936 252V185h11v67ZM927 183l15-27 15 27Z', 0.65),
    vindu(934, 184, 16, 17),
    sti('M860 298Q899 270 939 253', 0.6),
  ]),
  '15-pa-husholdningsbudsjett': () => nabolag([
    silhuett('M940 250v-28h20v28ZM966 250v-46h20v46ZM992 250v-67h20v67Z', 0.7),
    strek('M936 254h80', 0.6, 2),
    strek('M943 209l29-25 28-17', 0.68, 2.5, C.lys),
  ]),
  '16-pa-middager-og-handleliste': () => nabolag([
    silhuett('M918 216h87l-10 34h-66Z', 0.8),
    strek('M928 217l22-42m46 42-23-42', 0.8, 3, C.lys),
    strek('M941 225l3 16m16-16v16m18-16-3 16', 0.65, 2),
  ]),
  '17-pa-ukeplan': () => nabolag([
    silhuett('M922 246v-69h93v69ZM922 194h93', 0.8),
    strek('M939 170v13m15-13v13m15-13v13m15-13v13m15-13v13', 0.7, 3),
    strek('M940 198v44m16-44v44m16-44v44m16-44v44M927 212h83m-83 15h83', 0.4),
    vindu(960, 215, 8, 8),
  ]),
  'retning-personlig': () => nabolag([
    silhuett('M910 251v-41l33-26 33 26v41Z', 0.55),
    strek('M902 211l41-33 41 33', 0.75, 2),
    vindu(921, 219, 11, 12), vindu(949, 218, 14, 12),
    sti('M800 300Q866 270 944 251'),
  ]),

  // Reserve for en modul uten egen illustrasjon: ryggen med én varde.
  standard: () => {
    const mid = 'M520 300V258C600 246 680 226 760 220C840 214 900 186 960 172C1010 162 1060 176 1110 170C1150 166 1180 160 1200 160V300Z';
    return [scene({ fjern: FJERN, mid, land: LAND }), varde(1000, 252, 1.4, { kant: 0.55 }), granrad([[900, 256, 44], [922, 255, 58], [1100, 250, 48], [1126, 249, 62], [1152, 248, 42]])].join('');
  },

  // Retningene (sporvalget): målet for hver retning sett på avstand.
  'retning-forskning': () => {
    const mid = 'M420 300V256C520 246 600 222 700 212C800 202 860 170 940 150C1000 136 1040 140 1090 156C1140 172 1180 180 1200 180V300Z';
    const land = 'M0 300V266C140 262 260 270 380 264C520 258 640 262 760 258C840 255 880 236 940 226C1000 218 1040 232 1090 244C1140 252 1170 250 1200 248V300Z';
    return [
      scene({ fjern: FJERN, mid, land }),
      // observatoriet: kuppel med åpen luke og et kort teleskop
      silhuett('M970 228V206h72V228Z', 0.45),
      silhuett('M966 208A40 36 0 0 1 1046 208Z', 0.6),
      `<path d="M1000 173L1012 172L1014 208L1002 208Z" fill="${C.lys}" fill-opacity=".28"/>`,
      `<path d="M1004 190L1024 166L1029 170L1009 194Z" fill="${C.land}" stroke="${C.kant}" stroke-opacity=".5" stroke-width="1"/>`,
      strek('M972 214H1040', 0.18, 1),
      vindu(980, 214, 8, 8),
      // en person som ser opp
      silhuett('M908 238v-16c0-4 2-6 4-6s4 2 4 6v16ZM912 211a3.6 3.6 0 1 0 .1 0Z', 0.4),
      sti('M760 300C820 282 870 262 912 244', 0.4),
      `<path d="M1028 166L1150 72" stroke="${C.spor}" stroke-opacity=".16" stroke-width="1" stroke-dasharray="2 6"/>`,
      granrad([[860, 254, 40], [880, 252, 54], [1110, 246, 48], [1134, 247, 62], [1160, 248, 44], [1182, 247, 34]]),
    ].join('');
  },
  'retning-administrasjon': () => {
    const mid = 'M420 300V256C520 244 600 220 700 210C800 200 870 160 950 146C1010 136 1050 150 1100 160C1150 170 1180 172 1200 172V300Z';
    const land = 'M0 300V266C140 262 260 270 380 264C520 258 640 262 760 258C820 256 860 252 1200 252V300Z';
    return [
      scene({ fjern: FJERN, mid, land }),
      vann(264, 820, 1200, [[915, 270, 6, 1.6], [975, 272, 8, 1.6], [1001, 270, 6, 1.6], [1072, 274, 6, 1.6]]),
      by(),
    ].join('');
  },
};

/** Huset og stien bak hverdagens motiver. */
function nabolag(forgrunn) {
  return [
    scene({ fjern: FJERN, land: LAND }),
    granrad([[850, 256, 46], [872, 256, 60], [1138, 249, 63], [1166, 248, 50]]),
    silhuett('M1026 252v-47l42-32 42 32v47Z', 0.65),
    silhuett('M1018 206l50-40 50 40-4 5-46-34-46 34Z', 0.65),
    silhuett('M1088 183v-21h10v29Z', 0.55),
    vindu(1038, 213, 14, 16), vindu(1083, 212, 14, 16),
    strek('M1061 251v-25h12v25', 0.5),
    ...forgrunn,
  ].join('');
}

/** Fjordvik: rådhuset med klokketårn og små hus langs fjorden. */
function by() {
  const hus = (x, w, h, vind) => [
    silhuett(`M${x} 252V${252 - h}h${w}V252Z`, 0.4),
    silhuett(`M${x - 4} ${254 - h}L${x + w / 2} ${238 - h}L${x + w + 4} ${254 - h}Z`, 0.55),
    ...vind.map(([dx, dy]) => vindu(x + dx, 252 - h + dy, 5, 6)),
  ].join('');
  return [
    hus(880, 28, 22, [[6, 7]]),
    hus(912, 32, 26, [[6, 8], [20, 8]]),
    // rådhuset
    silhuett('M950 252V204h100V252Z', 0.45),
    silhuett('M986 204V156h28V204Z', 0.5),
    silhuett('M982 158L1000 128L1018 158Z', 0.6),
    `<circle cx="1000" cy="172" r="6" fill="none" stroke="${C.linje}" stroke-opacity=".6" stroke-width="1.2"/>`,
    strek('M1000 168V172L1003 174', 0.6, 1),
    ...[0, 1, 2, 3, 4].map((i) => vindu(958 + i * 18, 216, 10, 12)),
    `<rect x="992" y="234" width="16" height="18" fill="${C.land}" stroke="${C.linje}" stroke-opacity=".35" stroke-width="1"/>`,
    hus(1060, 30, 24, [[6, 8]]),
    hus(1094, 26, 20, [[10, 7]]),
    granrad([[1140, 250, 44], [1162, 249, 58], [1186, 248, 40], [850, 256, 36], [834, 257, 26]]),
  ].join('');
}

/** Modul 12 («Alt samlet»): toppen. Stien med fire tente varder (de fire delene) og en stor varde øverst. */
function topp(retning) {
  const mid = 'M480 300V258C560 246 640 226 700 216C780 202 840 180 880 160C920 140 960 108 1000 84C1018 74 1032 74 1046 86C1080 112 1130 150 1200 168V300Z';
  const land = 'M0 300V266C140 262 260 270 380 264C520 258 640 262 760 258C840 255 900 250 1000 252C1100 254 1150 248 1200 246V300Z';
  const stien = 'M760 300C800 280 840 262 880 244C920 226 900 210 930 196C960 182 940 160 966 146C990 132 1000 116 1020 92';
  const foten = retning === 'adm'
    ? [vann(270, 640, 1200, [[855, 276, 5, 1.4], [885, 278, 6, 1.4]]),
      silhuett('M840 266V250h22V266ZM868 266V246h26V266Z', 0.4),
      silhuett('M836 252L851 240L866 252ZM864 248L881 234L898 248Z', 0.5),
      vindu(846, 254, 4, 5), vindu(874, 252, 4, 5), vindu(884, 252, 4, 5)].join('')
    : [silhuett('M818 264V250h36V264Z', 0.4), silhuett('M815 251A21 18 0 0 1 857 251Z', 0.55),
      `<path d="M833 234L839 233L840 251L834 251Z" fill="${C.lys}" fill-opacity=".3"/>`,
      `<path d="M835 242L846 230L849 232L838 244Z" fill="${C.land}" stroke="${C.kant}" stroke-opacity=".5" stroke-width=".9"/>`,
      vindu(823, 255, 5, 5)].join('');
  return [
    `<path d="${FJERN}" fill="url(#fjern)"/>`,
    `<path d="${mid}" fill="url(#land)"/>`,
    `<path d="${apen(mid)}" fill="none" stroke="${C.kant}" stroke-opacity=".38" stroke-width="1.3" stroke-linejoin="round"/>`,
    `<path d="M1000 84C1018 74 1032 74 1046 86C1056 94 1066 104 1078 116L1060 110L1048 122L1032 106L1016 116L1002 104L990 110C994 100 996 90 1000 84Z" fill="url(#snoe)"/>`,
    `<path d="${land}" fill="url(#land)"/>`,
    `<path d="${apen(land)}" fill="none" stroke="url(#kam)" stroke-width="1.4"/>`,
    foten,
    sti(stien, 0.5),
    varde(880, 244, 0.7, { tent: true }),
    varde(930, 196, 0.7, { tent: true }),
    varde(966, 146, 0.7, { tent: true }),
    varde(1000, 108, 0.66, { tent: true }),
    varde(1024, 82, 1.05, { tent: true }),
    granrad([[700, 262, 36], [722, 261, 48], [1130, 250, 46], [1156, 249, 58], [1180, 248, 40]]),
  ].join('');
}

/** Utsnittene. `kort` (2:1) er felles. `miniatyr` (3:2) er tett rundt motivet i hver fil, så motivet fyller minst
 * halvparten av bredden og nordlyset høyst den øverste tredjedelen. */
const VIEW = {
  miniatyr: '840 108 240 160',
  kort: '640 30 540 270',
};
const MINIATYR = {
  '01-kom-i-gang': '826 110 240 160',
  '02-filer-og-godkjenning': '860 110 240 160',
  '03-stol-men-sjekk': '895 130 210 140',
  '04-personvern-og-modellvalg': '876 88 276 184',
  '05-godt-norsk': '916 126 201 134',
  '06-prosjekter-og-ferdigheter': '856 116 258 172',
  '07-fu-litteratur-og-kilder': '860 116 240 160',
  '07-adm-brev-epost-og-referat': '904 160 150 100',
  '08-fu-skriving-og-formidling': '910 150 180 120',
  '08-adm-saksbehandling-og-lovverk': '900 138 200 133',
  '09-fu-undervisning-og-vurdering': '880 108 246 164',
  '09-adm-saksframlegg-og-tall': '896 130 204 136',
  '10-koblinger-og-planlagt': '912 86 204 136',
  '11-koding-og-automatisering': '900 106 250 167',
  '12-fu-hele-forskningslopet': '780 42 333 222',
  '13-modeller-og-styrke': '840 84 312 208',
  '12-adm-en-uke-i-forvaltningen': '780 42 333 222',
  '14-pa-forste-oppdrag': '886 148 192 128',
  '18-sprakmodell-og-ki-agenter': '850 144 234 156',
  '19-adm-maler-og-klipp-og-lim': '890 150 216 144',
  '20-adm-excel-formler': '880 156 210 140',
  '21-adm-excel-rydd-og-analyser': '878 156 216 144',
  '22-adm-budsjett-og-avvik': '900 136 200 133',
  '23-adm-prognose-og-notat': '900 110 240 160',
  '15-pa-husholdningsbudsjett': '900 152 186 124',
  '16-pa-middager-og-handleliste': '879 150 192 128',
  '17-pa-ukeplan': '884 144 198 132',
  'retning-personlig': '862 131 237 158',
  'retning-forskning': '886 138 204 136',
  'retning-administrasjon': '866 100 270 180',
  standard: '918 164 162 108',
};

/** Utsnittet i «Fortsett»-kortet fra 861 px, der bildedelen er omtrent kvadratisk (fra 3:4 til 5:4, etter teksten ved
 * siden av). Kvadratet står på bakken under motivet og rommer hele miniatyrutsnittet med litt luft. preserveAspectRatio
 * er «meet»: hele utsnittet synes alltid, og resten av bildedelen viser landet til sidene eller himmelen over. */
function fortsett(navn) {
  if (FORTSETT[navn]) return FORTSETT[navn];
  const [x, y, w] = (MINIATYR[navn] ?? VIEW.miniatyr).split(' ').map(Number);
  const side = Math.round(Math.max(w * 1.12, 306 - y));
  // I 5:4 vises 1,25 × siden i bredden: midten flyttes så landet når ut til begge kantene (0–1200).
  const midt = Math.min(Math.max(x + w / 2, side * 0.625), 1200 - side * 0.625);
  return `${Math.floor((midt - side / 2) * 10) / 10} ${300 - side} ${side} ${side}`;
}
/** Egne utsnitt for kortet der miniatyren er strammere enn motivet (hele taubanen og hele postkassestativet med stolpen). */
const FORTSETT = {
  '07-adm-brev-epost-og-referat': '876 41 259 259',
  '10-koblinger-og-planlagt': '827.5 -5 305 305',
};

/** Bare gradientene fila bruker, på én linje (mindre filer). */
function brukteDefs(kropp) {
  const brukt = new Set([...kropp.matchAll(/url\(#([\w-]+)\)/g)].map((m) => m[1]));
  const deler = defs().split('\n').filter((l) => /^<(linear|radial)Gradient/.test(l) && brukt.has(/id="([\w-]+)"/.exec(l)[1]));
  return deler.length ? `<defs>${deler.join('')}</defs>` : '';
}

/** Skriver natt-utgaven i `utmappe` og dag-utgaven i `utmappe/dag`, med samme filnavn. */
export function lagIllustrasjoner(utmappe) {
  const ut = [];
  for (const [tema, palett, mappe] of [['natt', NATT, utmappe], ['dag', DAG, path.join(utmappe, 'dag')]]) {
    C = palett;
    fs.mkdirSync(mappe, { recursive: true });
    for (const [navn, lag] of Object.entries(motiver)) {
      const kropp = lag();
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 300" preserveAspectRatio="xMaxYMax slice">` +
        brukteDefs(kropp) +
        `<view id="miniatyr" viewBox="${MINIATYR[navn] ?? VIEW.miniatyr}" preserveAspectRatio="xMidYMax slice"/>` +
        `<view id="kort" viewBox="${VIEW.kort}" preserveAspectRatio="xMidYMax slice"/>` +
        `<view id="fortsett" viewBox="${fortsett(navn)}" preserveAspectRatio="xMidYMax meet"/>` +
        kropp + `</svg>\n`;
      const fil = path.join(mappe, `${navn}.svg`);
      fs.writeFileSync(fil, svg);
      ut.push({ navn, tema, fil, bytes: Buffer.byteLength(svg) });
    }
  }
  C = NATT;
  return ut;
}

export { varde, gran, NATT, DAG, defs };

/** Kontrollarket: hvert motiv som miniatyr (1× og 3×), kort og bånd på natthimmelen. Bare for utviklere. */
function lagOversikt(fil, mappe) {
  const rel = (p) => path.relative(path.dirname(path.resolve(fil)), p).split(path.sep).join('/');
  const natt = (n) => rel(path.join(ROT, `ui/src/assets/oppstart/natt-${n}-1600.webp`));
  const rad = (navn) => {
    const svg = rel(path.join(mappe, `${navn}.svg`));
    return `<div class="rad"><code>${navn}</code><span class="m" style="width:72px;height:48px"><img src="${svg}#miniatyr" alt=""></span>` +
      `<span class="m" style="width:216px;height:144px"><img src="${svg}#miniatyr" alt=""></span><span class="k"><img src="${svg}#kort" alt=""></span>` +
      `<span class="b"><i></i><img src="${svg}" alt=""></span>` +
      [[241, 324], [294, 294], [294, 234]].map(([w, h]) => `<span class="k" style="width:${w}px;height:${h}px"><img src="${svg}#fortsett" alt=""></span>`).join('') + '</div>';
  };
  const html = `<!doctype html><meta charset="utf-8"><title>Lær: illustrasjonene</title><style>
body{margin:0;padding:20px;background:#eef1f6;font:12px system-ui}code{width:220px}
.rad{display:flex;align-items:flex-end;gap:14px;margin:0 0 14px}
.m,.k,.b{position:relative;overflow:hidden;border-radius:6px;background:#03060f url(${natt(1)}) 56% 4%/320% auto}
.k{width:320px;height:160px;background-size:cover;background-position:50% 0}.b{width:640px;height:170px;background:#03060f}
.b i{position:absolute;left:0;right:0;top:0;height:210%;background:url(${natt(2)}) 50% 0/cover}
img{position:absolute;inset:0;width:100%;height:100%}.b img{object-fit:cover;object-position:right bottom}
</style>${Object.keys(motiver).map(rad).join('\n')}`;
  fs.writeFileSync(fil, html);
}

const ROT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = process.argv.slice(2);
  const i = arg.indexOf('--oversikt');
  const utmappe = path.resolve(arg.find((a, j) => !a.startsWith('--') && (i < 0 || j !== i + 1)) ?? path.join(ROT, 'ui/src/assets/laer'));
  const r = lagIllustrasjoner(utmappe);
  for (const x of r) console.log(`${x.tema}/${x.navn}`.padEnd(40), x.bytes, 'B');
  if (i >= 0) lagOversikt(arg[i + 1], utmappe);
}
