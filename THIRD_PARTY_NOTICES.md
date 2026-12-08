# Programvare fra andre

Leiv er MIT-lisensiert (se `LICENSE`). Leiv bruker også programvare, skrifter og ikoner fra andre. Denne filen gjelder alt som følger med Leiv: skrivebordsappen for Mac og Windows (dmg og exe) og Leiv installert fra kildekoden. Til slutt står det som Leiv laster ned etter at Leiv er installert, og det som bare finnes i repoet.

Lisenstekstene finnes i pakkene, i denne oversikten eller i `vendor/lisenser/`. Versjonene av npm-pakkene står i `package-lock.json`.

Lyden i filmene i Lær (bakgrunnsmusikken og lydeffektene), illustrasjonene, nordlysbildene og Leiv-logoen er laget for Leiv og har samme lisens som Leiv (MIT). Innstillingsikonet kommer fra Feather. Modellvelgeren bruker leverandørikoner fra LobeHub.

## Oversikt

| Del av Leiv | Hvor det ligger i appen | Står under |
|---|---|---|
| Leiv-tjenesten (serveren, MCP-serveren og agentene) | `app.asar` og `app.asar.unpacked` | [I Leiv-tjenesten](#i-leiv-tjenesten) |
| Grensesnittet | `dist/ui` i `app.asar` | [I grensesnittet](#i-grensesnittet) |
| Figurer og agentens HTML-sider | `dist/visning` og `dist/figur` i `app.asar` | [Figurer og interaktive visninger](#figurer-og-interaktive-visninger) |
| npm, som installerer talepakken | `Resources/npm` | [npm i appen](#npm-i-appen) |
| Electron, Chromium og Node.js | selve appen | [Electron og Chromium](#electron-og-chromium) |
| Node.js, egen kjøretid for Leiv-serveren | `Resources/node` | [Node.js i appen](#nodejs-i-appen) |
| Data i kursene | `kurs/` i `app.asar` | [Data i kursene](#data-i-kursene) |

## I Leiv-tjenesten

Leiv-tjenesten er serveren som kjører på maskinen din. Den kjører agentene, MCP-serveren som Claude Code og Codex starter, koblingene til e-post og kalender, planlagte oppgaver og rastreringen av PDF-sider. Pakkene under er produksjonsavhengighetene i `package.json` med alt de selv trenger. I skrivebordsappen ligger pakkene i `app.asar.unpacked/node_modules`.

| Pakke | Versjon | Lisens | Kilde |
|---|---|---|---|
| `@anthropic-ai/sdk` | 1.14.0 | Apache-2.0 | https://github.com/anthropics/anthropic-sdk-typescript |
| `atomic-sleep` | 1.0.0 | MIT | https://github.com/davidmarkclements/atomic-sleep |
| `@babel/runtime` | 7.29.16 | MIT | https://github.com/babel/babel |
| `croner` | 11.0.1 | MIT | https://github.com/Hexagon/croner |
| `cross-spawn` | 7.1.2 | MIT | https://github.com/moxystudio/node-cross-spawn |
| `encoding-japanese` | 2.5.0 | MIT | https://github.com/polygonplanet/encoding.js |
| `eventsource` | 3.0.7 | MIT | https://github.com/EventSource/eventsource |
| `eventsource-parser` | 3.1.1 | MIT | https://github.com/rexxars/eventsource-parser |
| `fast-sha256` | 1.3.0 | Unlicense | https://github.com/dchest/fast-sha256-js |
| `iconv-lite` | 0.7.3 | MIT | https://github.com/pillarjs/iconv-lite |
| `imapflow` (e-post, IMAP) | 2.12.2 | MIT | https://github.com/postalsys/imapflow |
| `ip-address` | 10.7.7 | MIT | https://github.com/beaugunderson/ip-address |
| `isexe` | 2.0.0 | ISC | https://github.com/isaacs/isexe |
| `jose` | 6.2.18 | MIT | https://github.com/panva/jose |
| `json-schema-to-ts` | 3.1.1 | MIT | https://github.com/ThomasAribart/json-schema-to-ts |
| `libbase64` | 1.4.1 | MIT | https://github.com/nodemailer/libbase64 |
| `libmime` | 5.6.5 | MIT | https://github.com/nodemailer/libmime |
| `libqp` | 3.0.2 | MIT | https://github.com/nodemailer/libqp |
| `@modelcontextprotocol/client` (MCP) | 2.4.0 | Apache-2.0 | https://github.com/modelcontextprotocol/typescript-sdk |
| `@modelcontextprotocol/core` | 2.4.0 | Apache-2.0 | https://github.com/modelcontextprotocol/typescript-sdk |
| `@napi-rs/canvas` (rastrering av PDF-sider) | 1.1.1 | MIT | https://github.com/Brooooooklyn/canvas |
| `@napi-rs/canvas-<plattform>` (ferdigbygd Skia) | 1.1.1 | MIT. Skia og bibliotekene har egne vilkår, blant annet BSD-3-Clause og MPL-2.0. | [PDF-grafikk](#pdf-grafikk) |
| `@napi-rs/keyring` (systemets nøkkelring) | 2.1.2 | MIT | https://github.com/Brooooooklyn/keyring-node |
| `@napi-rs/keyring-<plattform>` | 2.1.2 | MIT. Lisensene for komponentene i plattformpakken står i `LICENSE.third-party.md`. | https://github.com/Brooooooklyn/keyring-node |
| `graceful-fs` | 4.2.12 | BlueOak-1.0.0 | https://github.com/isaacs/node-graceful-fs |
| `retry` | 0.12.0 | MIT | https://github.com/tim-kos/node-retry |
| `signal-exit` | 3.0.7 | ISC | https://github.com/tapjs/signal-exit |
| `proper-lockfile` | 4.1.2 | MIT | https://github.com/moxystudio/node-proper-lockfile |
| `node-ical` (kalender) | 0.27.6 | Apache-2.0 | https://github.com/jens-maus/node-ical |
| `nodemailer` (e-post, SMTP) | 10.6.1 | MIT-0 | https://github.com/nodemailer/nodemailer |
| `on-exit-leak-free` | 2.1.2 | MIT | https://github.com/mcollina/on-exit-or-gc |
| `@opentelemetry/api` | 1.10.0 | Apache-2.0 | https://github.com/open-telemetry/opentelemetry-js |
| `path-key` | 3.1.1 | MIT | https://github.com/sindresorhus/path-key |
| `pdfjs-dist` (pdf.js) | 6.5.438 | Apache-2.0 | https://github.com/mozilla/pdf.js |
| `pino` | 10.3.1 | MIT | https://github.com/pinojs/pino |
| `pino-abstract-transport` | 3.0.0 | MIT | https://github.com/pinojs/pino-abstract-transport |
| `pino-std-serializers` | 7.1.0 | MIT | https://github.com/pinojs/pino-std-serializers |
| `@pinojs/redact` | 0.4.0 | MIT | https://github.com/pinojs/redact |
| `pkce-challenge` | 5.0.2 | MIT | https://github.com/crouchcd/pkce-challenge |
| `postal-mime` (e-post) | 4.2.1 | MIT-0 | https://github.com/postalsys/postal-mime |
| `process-warning` | 5.1.1 | MIT | https://github.com/fastify/process-warning |
| `quick-format-unescaped` | 4.0.4 | MIT | https://github.com/davidmarkclements/quick-format |
| `real-require` | 0.2.0 og 1.0.0 | MIT | https://github.com/pinojs/real-require |
| `rrule-temporal` | 2.3.0 | MIT | https://github.com/ggaabe/rrule-temporal |
| `safe-stable-stringify` | 2.5.0 | MIT | https://github.com/BridgeAR/safe-stable-stringify |
| `safer-buffer` | 2.1.2 | MIT | https://github.com/ChALkeR/safer-buffer |
| `shebang-command` | 2.0.0 | MIT | https://github.com/kevva/shebang-command |
| `shebang-regex` | 3.0.0 | MIT | https://github.com/sindresorhus/shebang-regex |
| `smart-buffer` | 4.2.0 | MIT | https://github.com/JoshGlazebrook/smart-buffer |
| `socks` | 2.8.11 | MIT | https://github.com/JoshGlazebrook/socks |
| `sonic-boom` | 4.2.1 | MIT | https://github.com/pinojs/sonic-boom |
| `split2` | 4.2.0 | ISC | https://github.com/mcollina/split2 |
| `@stablelib/base64` | 1.0.1 | MIT | https://github.com/StableLib/stablelib |
| `standardwebhooks` | 1.3.0 | MIT. Copyright (c) 2023 Svix. | [Standard Webhooks](#standard-webhooks) |
| `temporal-polyfill` | 1.0.8 | MIT | https://github.com/fullcalendar/temporal-polyfill |
| `temporal-spec` | 1.0.1 | Apache-2.0 | https://github.com/fullcalendar/temporal-polyfill |
| `temporal-utils` | 1.0.4 | MIT | https://github.com/fullcalendar/temporal-polyfill |
| `thread-stream` | 4.2.1 | MIT | https://github.com/mcollina/thread-stream |
| `ts-algebra` | 2.0.0 | MIT | https://github.com/ThomasAribart/ts-algebra |
| `which` | 2.0.2 | ISC | https://github.com/isaacs/node-which |
| `zod` | 4.6.7 | MIT | https://github.com/colinhacks/zod |
| `@zone-eu/mailsplit` | 5.4.31 | MIT. Pakken kan brukes etter MIT eller EUPL-1.1+, og Leiv bruker MIT. | https://github.com/zone-eu/mailsplit |

`@anthropic-ai/sdk` er lisensiert under Apache-2.0 fra versjon 1.0.0. Pakken har også med MIT-lisensen for eldre bidrag (`LICENSE-MIT`). `fast-sha256` er lagt ut under The Unlicense, og `nodemailer` og `postal-mime` under MIT No Attribution (MIT-0). Begge lisensene gir alle rett til å bruke koden fritt.

pdf.js har med standardskrifter, tegnkart, en fargeprofil og dekodere i WebAssembly:
- `standard_fonts/Foxit*.pfb`: BSD-3-Clause (PDFium-forfatterne), se `standard_fonts/LICENSE_FOXIT`.
- `standard_fonts/LiberationSans-*.ttf`: Liberation Sans 1.07.4 fra Red Hat, under GNU GPL 2 med skriftunntak. Se `standard_fonts/LICENSE_LIBERATION`. De fire filene i pdf.js er identiske med filene i Debian-pakken 1.07.4-11. Den redigerbare skriftkilden, Debians tilpasninger og en [byggebeskrivelse](vendor/lisenser/skrifter/README.md) følger med i `vendor/lisenser/skrifter/`.
- `cmaps/`: BSD-3-Clause (Adobe Systems), se `cmaps/LICENSE`.
- `iccs/`: fargeprofilen er lagt ut under CC0 1.0, se `iccs/LICENSE`.
- `wasm/`: JBIG2 fra PDFium (BSD-3-Clause), OpenJPEG (BSD-2-Clause), qcms (MIT) og QuickJS (MIT), med Mozillas tillegg under Apache-2.0, BSD-2-Clause og MIT. Se `wasm/LICENSE_*`.

### PDF-grafikk

Grafikkbiblioteket som viser PDF-sider, inneholder blant annet cssparser 0.38.0, cssparser-macros 0.7.1, dtoa-short 0.3.5 og selectors 0.43.0 under Mozilla Public License 2.0. Du finner kildekoden til alle fire i mappen `kildekode/` i [arkivet med lisensmerknader](vendor/lisenser/grafikk/merknader.zip). Hver pakke har også egen nedlastingslenke i [oversikten over grafikkbibliotekene](vendor/lisenser/grafikk/KILDER.md).

### Standard Webhooks

Biblioteket i Leiv er utgitt av Svix under MIT-lisensen. [Lisensfilen](vendor/lisenser/webhooks/LICENSE) oppgir hvem som har opphavsretten, og inneholder hele MIT-lisensen. Teksten er hentet fra [bibliotekenes lisens i kildekoden til versjon 1.3.0](https://github.com/standard-webhooks/standard-webhooks/blob/daee8284cfe9d4e435ec16e3e68a8f30084d6aaf/libraries/LICENSE).

### Tegn som kan forveksles, fra Unicode

Leiv merker tegn i kommandoer som ligner på tegn skallet bruker. Listen står i `src/agent/verktoy.ts` (`FORVEKSLINGSTEGN`) og i `ui/src/usynligetegn.ts` (`FORVEKSLING`). 28 av tegnene er hentet fra [confusables.txt i Unicode 18.0.0](https://www.unicode.org/Public/18.0.0/security/confusables.txt). Det er tegnene utenfor ASCII som filen knytter til ' " \ * / ( ) < > = & $ ? eller !, og som ikke er tegnsetting eller symboler fra før, for eksempel ᑊ (U+144A) og 丶 (U+4E36). Leiv merker også tegn som ligner på vanlige bokstaver og tall. Listen `MOTPART` i de samme filene har alle bokstaver og tall som confusables.txt knytter til én bokstav A–Z, a–z eller ett tall 0–9, for eksempel gresk σ (U+03C3) og bengalsk ০ (U+09E6). Leiv har tatt med kodepunktene, ikke selve filen. Filen er utgitt av Unicode, Inc. under Unicode License v3. [Lisensteksten](vendor/lisenser/unicode/LICENSE.txt) er hentet fra https://www.unicode.org/license.txt.

### Steder for Chrome og Edge fra Playwright

Leiv ser etter Google Chrome og Microsoft Edge på de samme stedene som Playwright, så Leiv aldri sier at en nettleser finnes når Playwright ikke finner den. Listen står i `src/koblinger/leivs-nettleser.ts` (`NETTLESERSTIER`) og er hentet fra `_createChromiumChannel` i playwright-core 1.66.0-alpha-2026-11-18, som @playwright/mcp 0.0.86 bruker. Listen er den samme i [playwright-core 1.65.1](https://github.com/microsoft/playwright/blob/v1.65.1/packages/playwright-core/src/server/registry/index.ts). Leiv har tatt med stiene og rekkefølgen på mappene på Windows, og koden er skrevet på nytt. Playwright er utgitt av Microsoft Corporation under Apache-2.0 (https://github.com/microsoft/playwright).

### Sperrede porter fra WHATWG Fetch

`hent_nettside` kobler ikke til porter som nettlesere sperrer. Listen står i `src/agent/nettside.ts` (`SPERREDE_PORTER`) og er hentet fra «bad port» i [WHATWG Fetch Standard](https://fetch.spec.whatwg.org/#port-blocking), slik den var i desember 2026. Leiv har tatt med portnumrene, ikke teksten. Standarden er utgitt av WHATWG (Apple, Google, Microsoft og Mozilla) under Creative Commons Attribution 4.0 International (CC BY 4.0, https://creativecommons.org/licenses/by/4.0/).

## I grensesnittet

Disse pakkene er bygd inn i grensesnittet (`dist/ui`). Grensesnittet bruker React og marked på alle sider. Resten lastes først når det trengs. Listen er laget fra modulene Vite tok med da grensesnittet ble bygget.

| Pakke | Versjon | Lisens | Kilde |
|---|---|---|---|
| `react` | 19.3.1 | MIT | https://github.com/react/react |
| `react-dom` | 19.3.1 | MIT | https://github.com/react/react |
| `scheduler` | 0.28.0 | MIT | https://github.com/react/react |
| `marked` (Markdown) | 18.3.0 | MIT | https://github.com/markedjs/marked |
| `@fontsource-variable/inter` (skriften Inter) | 5.3.0 | OFL-1.1 | https://github.com/fontsource/font-files |
| `@fontsource/ibm-plex-mono` (skriften IBM Plex Mono) | 5.3.0 | OFL-1.1 | https://github.com/fontsource/font-files |
| `katex` (matematikk, også skriftene) | 0.18.10 | MIT. Skriftene: OFL-1.1 | https://github.com/KaTeX/KaTeX |
| `highlight.js` (syntaksfarger) | 11.12.0 | BSD-3-Clause | https://github.com/highlightjs/highlight.js |
| `docx-preview` (Word) | 0.4.1 | Apache-2.0 | https://github.com/VolodymyrBaydalka/docxjs |
| `@aiden0z/pptx-renderer` (PowerPoint uten LibreOffice) | 1.4.0 | Apache-2.0 | https://github.com/aiden0z/pptx-renderer |
| `echarts` (diagrammer i presentasjoner) | 6.1.0 | Apache-2.0 | https://github.com/apache/echarts |
| `zrender` | 6.1.0 | BSD-3-Clause | https://github.com/ecomfe/zrender |
| `tslib` (brukt av echarts og zrender) | 2.3.0 | 0BSD | https://github.com/Microsoft/tslib |
| `mtx-decompressor` (innebygde skrifter i presentasjoner, bygd inn i `@aiden0z/pptx-renderer`) | 1.4.2 | MPL-2.0 | https://github.com/ChristopherVR/mtx-decompressor |
| `jszip` | 3.10.2 | MIT. Pakken kan brukes etter MIT eller GPL-3.0-or-later, og Leiv bruker MIT. | https://github.com/Stuk/jszip |
| `pako` | 1.0.11 | MIT og Zlib | https://github.com/nodeca/pako |
| `lie` | 3.3.0 | MIT | https://github.com/calvinmetcalf/lie |
| `immediate` | 3.0.6 | MIT | https://github.com/calvinmetcalf/immediate |
| `setimmediate` | 1.0.5 | MIT | https://github.com/YuzuJS/setImmediate |
| `xlsx` (SheetJS Community Edition, Excel) | 0.20.3 | Apache-2.0 | https://git.sheetjs.com/SheetJS/sheetjs |
| `papaparse` (CSV) | 5.7.1 | MIT | https://github.com/mholt/PapaParse |

### MPL-2.0: mtx-decompressor

`mtx-decompressor` er lisensiert under Mozilla Public License 2.0 (https://mozilla.org/MPL/2.0/). Den følger med som en del av `@aiden0z/pptx-renderer`, som har bygd inn versjon 1.4.2 uten å endre kildekoden (se `THIRD_PARTY_NOTICES.md` og `licenses/` i den pakken). Leiv har heller ikke endret filene. Kildekoden finnes på https://github.com/ChristopherVR/mtx-decompressor/tree/v1.4.2. MPL-2.0 gjelder bare filene i den pakken, ikke resten av Leiv.

### Former i PowerPoint-presentasjoner

Leiv viser 28 forhåndsdefinerte former fra Ecma Internationals standard ECMA-376, del 1, femte utgave (2016). Formbeskrivelsene følger med `@aiden0z/pptx-renderer` 1.4.0. Ecma Internationals merknad om opphavsrett og vilkårene for bruk følger med Leiv. [Standarden hos Ecma International](https://ecma-international.org/publications-and-standards/standards/ecma-376/) · [Originalteksten fra pakken](vendor/lisenser/figurer/ECMA-text-copyright-notice.txt)

### Apache ECharts

`echarts` krever at denne merknaden følger med (Apache-2.0, punkt 4d):

```
Apache ECharts
Copyright 2017-2026 The Apache Software Foundation

This product includes software developed at
The Apache Software Foundation (https://www.apache.org/).
```

### Skriftene

Inter (The Inter Project Authors), IBM Plex Mono (IBM Corp.) og KaTeX-skriftene for matematikk (Design Science og Khan Academy) er lisensiert under SIL Open Font License 1.1 (https://openfontlicense.org). Lisensteksten står under [Opphavsrett i det som er bygd inn](#opphavsrett-i-det-som-er-bygd-inn). Leiv har ikke endret skriftene, og de lastes fra appen, ikke fra nettet. Koden i KaTeX er lisensiert under MIT, men skriftene er det ikke.

### Ikonene fra LobeHub

Ikonene for leverandørene i modellvelgeren (`ui/src/assets/leverandorer/`) er kopiert uendret fra npm-pakken `@lobehub/icons-static-svg` 1.106.0 (https://github.com/lobehub/lobe-icons), som er lisensiert under MIT. Lisensteksten og listen over filene står i `ui/src/assets/leverandorer/KILDER.md`. Navnene og logoene tilhører selskapene de viser til. Leiv bruker dem bare for å vise hvem som har laget en modell, og er ikke knyttet til selskapene.

### Innstillingsikonet fra Feather

Innstillingsikonet kommer fra Feather 4.29.2 (Copyright (c) 2013-2023 Cole Bemis). Leiv bruker strekene fra `settings.svg` med samme strekbredde som de andre knappene i appen. Ikonet er lisensiert under MIT. [Originalikonet i Feather](https://github.com/feathericons/feather/blob/v4.29.2/icons/settings.svg) · [Hele lisensen](vendor/lisenser/ikoner/Feather-LICENSE.txt)

### SheetJS fra vendor/

SheetJS hentes ikke fra npm-registeret. npm-pakken `xlsx` (0.18.5) er gammel og har kjente sårbarheter. Leiv bruker pakken SheetJS selv publiserer, lagret i repoet:

- Fil: `vendor/xlsx-0.20.3.tgz`
- Hentet fra: https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz
- sha256: `8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8`
- integrity (package-lock.json): `sha512-oLDq3jw7AcLqKWH2AhCpVTZl8mf6X2YReP+Neh0SJUzV/BdZYjth94tG5toiMB1PPrYtxOCfaoUCkvtuH+3AJA==`

Kontroller filen med `shasum -a 256 vendor/xlsx-0.20.3.tgz` (macOS) eller `sha256sum vendor/xlsx-0.20.3.tgz` (Linux).

## Figurer og interaktive visninger

Leiv tegner figurer med Vega-Lite og Vega, både på serveren (PNG og SVG) og i visningsrammen. Agentens HTML-sider kan bruke Chart.js og D3, som Leiv har lokalt, så sidene ikke trenger nettet. Skriften i figurene er Inter (SIL Open Font License 1.1).

Pakkene under er bygd inn i `dist/visning/` og `dist/figur/` (listen er laget fra `dist/visning/pakker.json`, som byggesteget lager fra det esbuild faktisk tok med).

| Pakke | Versjon | Lisens | Kilde |
|---|---|---|---|
| `@fontsource-variable/inter` (skriften i figurene) | 5.3.0 | OFL-1.1 | https://github.com/fontsource/font-files |
| `@kurkle/color` | 0.6.6 | MIT | https://github.com/kurkle/color |
| `chart.js` (for agentens HTML-sider) | 4.6.2 | MIT | https://github.com/chartjs/Chart.js |
| `d3` (for agentens HTML-sider) | 7.9.2 | ISC | https://github.com/d3/d3 |
| `d3-array` | 3.2.5 | ISC | https://github.com/d3/d3-array |
| `d3-axis` | 3.0.1 | ISC | https://github.com/d3/d3-axis |
| `d3-brush` | 3.0.1 | ISC | https://github.com/d3/d3-brush |
| `d3-chord` | 3.0.2 | ISC | https://github.com/d3/d3-chord |
| `d3-color` | 3.1.1 | ISC | https://github.com/d3/d3-color |
| `d3-contour` | 4.0.3 | ISC | https://github.com/d3/d3-contour |
| `d3-delaunay` | 6.0.6 | ISC | https://github.com/d3/d3-delaunay |
| `d3-dispatch` | 3.0.2 | ISC | https://github.com/d3/d3-dispatch |
| `d3-drag` | 3.0.1 | ISC | https://github.com/d3/d3-drag |
| `d3-dsv` | 3.0.2 | ISC | https://github.com/d3/d3-dsv |
| `d3-ease` | 3.0.2 | BSD-3-Clause | https://github.com/d3/d3-ease |
| `d3-fetch` | 3.0.2 | ISC | https://github.com/d3/d3-fetch |
| `d3-force` | 3.0.1 | ISC | https://github.com/d3/d3-force |
| `d3-format` | 3.1.3 | ISC | https://github.com/d3/d3-format |
| `d3-geo` | 3.1.2 | ISC | https://github.com/d3/d3-geo |
| `d3-geo-projection` | 4.0.1 | ISC | https://github.com/d3/d3-geo-projection |
| `d3-hierarchy` | 3.1.3 | ISC | https://github.com/d3/d3-hierarchy |
| `d3-interpolate` | 3.0.2 | ISC | https://github.com/d3/d3-interpolate |
| `d3-path` | 3.1.1 | ISC | https://github.com/d3/d3-path |
| `d3-polygon` | 3.0.2 | ISC | https://github.com/d3/d3-polygon |
| `d3-quadtree` | 3.0.2 | ISC | https://github.com/d3/d3-quadtree |
| `d3-random` | 3.0.2 | ISC | https://github.com/d3/d3-random |
| `d3-scale` | 4.0.3 | ISC | https://github.com/d3/d3-scale |
| `d3-scale-chromatic` | 3.1.1 | ISC | https://github.com/d3/d3-scale-chromatic |
| `d3-selection` | 3.0.1 | ISC | https://github.com/d3/d3-selection |
| `d3-shape` | 3.2.1 | ISC | https://github.com/d3/d3-shape |
| `d3-time` | 3.1.1 | ISC | https://github.com/d3/d3-time |
| `d3-time-format` | 4.1.1 | ISC | https://github.com/d3/d3-time-format |
| `d3-timer` | 3.0.2 | ISC | https://github.com/d3/d3-timer |
| `d3-transition` | 3.0.2 | ISC | https://github.com/d3/d3-transition |
| `d3-zoom` | 3.0.1 | ISC | https://github.com/d3/d3-zoom |
| `delaunator` | 5.1.0 | ISC | https://github.com/mapbox/delaunator |
| `internmap` | 2.0.3 | ISC | https://github.com/mbostock/internmap |
| `papaparse` (CSV i figurbarnet) | 5.7.1 | MIT | https://github.com/mholt/PapaParse |
| `robust-predicates` | 3.0.3 | Unlicense | https://github.com/mourner/robust-predicates |
| `topojson-client` | 3.1.0 | ISC | https://github.com/topojson/topojson-client |
| `vega` (figurene) | 6.4.0 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-canvas` | 2.0.0 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-crossfilter` | 5.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-dataflow` | 6.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-encode` | 5.2.2 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-event-selector` | 4.0.0 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-expression` | 6.2.2 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-force` | 5.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-format` | 2.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-functions` | 6.2.1 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-geo` | 5.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-hierarchy` | 5.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-interpreter` (uttrykk i figurene uten eval) | 2.3.2 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-label` | 2.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-lite` (figurene) | 6.5.0 | BSD-3-Clause | https://github.com/vega/vega-lite |
| `vega-loader` | 5.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-parser` | 7.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-projection` | 2.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-regression` | 2.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-runtime` | 7.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-scale` | 8.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-scenegraph` | 5.3.0 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-selections` | 6.1.5 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-statistics` | 2.0.0 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-time` | 3.3.0 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-transforms` | 5.2.2 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-util` | 2.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-view` | 6.2.0 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-view-transforms` | 5.2.2 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-voronoi` | 5.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `vega-wordcloud` | 5.1.3 | BSD-3-Clause | https://github.com/vega/vega |
| `xlsx` (SheetJS Community Edition, Excel i figurbarnet) | 0.20.3 | Apache-2.0 | https://git.sheetjs.com/SheetJS/sheetjs |

`robust-predicates` (brukt av D3) er lagt ut under The Unlicense, som gir alle rett til å bruke koden fritt.

Inter er lisensiert under SIL Open Font License 1.1 (https://openfontlicense.org). Skriften er ikke endret.

## Opphavsrett i det som er bygd inn

Pakkene i Leiv-tjenesten har lisensfilene sine med i `app.asar`. I grensesnittet, figurene og visningsrammen er koden bygd sammen og gjort mindre, og da forsvinner lisensfilene. Merknadene og lisenstekstene for disse pakkene står derfor her.

| Opphavsrett | Pakker |
|---|---|
| Copyright (c) Meta Platforms, Inc. and affiliates. | `react`, `react-dom`, `scheduler` |
| Copyright (c) 2018+, MarkedJS (https://github.com/markedjs/). Copyright (c) 2011-2018, Christopher Jeffrey (https://github.com/chjj/). Copyright © 2004, John Gruber | `marked` |
| Copyright (c) 2013-2020 Khan Academy and other contributors | `katex` (koden) |
| Copyright (c) 2009-2010 Design Science, Inc. Copyright (c) 2014-2018 Khan Academy | KaTeX-skriftene (`katex/dist/fonts`) |
| Copyright (c) 2006, Ivan Sagalaev. | `highlight.js` |
| Copyright (c) 2016-2023 Volodymyr Baydalka | `docx-preview` |
| Copyright (c) 2017, Baidu Inc. | `zrender` |
| Copyright (c) Microsoft Corporation. | `tslib` |
| Copyright (c) 2009-2016 Stuart Knightley, David Duponchel, Franz Buchinger, António Afonso | `jszip` |
| Copyright (C) 2014-2017 by Vitaly Puzrin and Andrei Tuputcyn | `pako` |
| Copyright (c) 2014-2018 Calvin Metcalf, Jordan Harband | `lie` |
| Copyright (c) 2012 Barnesandnoble.com, llc, Donavon West, Domenic Denicola, Brian Cavalier | `immediate` |
| Copyright (c) 2012 Barnesandnoble.com, llc, Donavon West, and Domenic Denicola | `setimmediate` |
| Copyright (C) 2012-present SheetJS LLC | `xlsx` |
| Copyright (c) 2015 Matthew Holt | `papaparse` |
| Copyright (c) 2023 LobeHub | ikonene fra `@lobehub/icons-static-svg` |
| Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter) | Inter |
| Copyright 2017 IBM Corp. All rights reserved. | IBM Plex Mono |
| Copyright (c) 2018-2024 Jukka Kurkela | `@kurkle/color` |
| Copyright (c) 2014-2024 Chart.js Contributors | `chart.js` |
| Copyright 2010-2026 Mike Bostock | `d3` og modulene `d3-*`. Noen moduler har et annet startår: `d3-contour` 2012, `d3-dsv` og `d3-geo-projection` 2013, `d3-path` 2015 og `d3-fetch` 2016. |
| Copyright 2018-2026 Observable, Inc. Copyright 2021 Mapbox | `d3-delaunay` |
| Copyright 2001 Robert Penner | `d3-ease` (i tillegg til Mike Bostock) |
| Copyright 2008-2012 Charles Karney | `d3-geo` (i tillegg til Mike Bostock) |
| Copyright 2015 Ricky Reusser | `d3-geo-projection` (i tillegg til Mike Bostock) |
| Copyright 2002 Cynthia Brewer, Mark Harrower, and The Pennsylvania State University | `d3-scale-chromatic` (i tillegg til Mike Bostock) |
| Copyright (c) 2026, Mapbox | `delaunator` |
| Copyright 2021 Mike Bostock | `internmap` |
| Copyright 2012-2019 Michael Bostock | `topojson-client` |
| Copyright (c) 2015-2023, University of Washington Interactive Data Lab | `vega` og modulene `vega-*` |
| Copyright (c) 2015, University of Washington Interactive Data Lab. | `vega-lite` |

Merknaden for Apache ECharts står under [Apache ECharts](#apache-echarts). `mtx-decompressor` er lisensiert under Mozilla Public License 2.0 (https://mozilla.org/MPL/2.0/). `robust-predicates` er lagt ut under The Unlicense og krever ingen merknad.

Lisenstekstene under gjelder med opphavsretten i tabellen.

**MIT** (`react`, `react-dom`, `scheduler`, `marked`, koden i `katex`, `jszip`, `pako`, `lie`, `immediate`, `setimmediate`, `papaparse`, `@kurkle/color`, `chart.js` og ikonene fra LobeHub):

```
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

`pako` har i tillegg kode fra zlib under zlib-lisensen ((C) 1995-2013 Jean-loup Gailly and Mark Adler).

**ISC** (`d3`, modulene `d3-*` utenom `d3-ease`, `delaunator`, `internmap` og `topojson-client`):

```
Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```

**BSD-3-Clause** (`highlight.js`, `zrender`, `d3-ease`, `vega`, `vega-lite` og modulene `vega-*`):

```
Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

**0BSD** (`tslib`):

```
Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.
```

**Apache-2.0** (`@aiden0z/pptx-renderer`, `docx-preview`, `echarts` og `xlsx` i grensesnittet og figurene, og pdf.js og de andre pakkene under Apache-2.0 i Leiv-tjenesten):

```
                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS
```

**OFL-1.1** (skriftene Inter, IBM Plex Mono og KaTeX):

```
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

## npm i appen

Skrivebordsappen har med npm 12.2.3 i `Resources/npm` (`app/kopier-npm.cjs`). Leiv bruker den bare til å installere talepakken. Den pakkede kopien bruker tar 8.1.0, glob 14.0.6 og minimatch 11.0.10 under BlueOak-1.0.0. npm er lisensiert under The Artistic License 2.0 (https://github.com/npm/cli). Den har med 149 egne pakker, hver med sin lisensfil i pakkemappen under `Resources/npm/node_modules`:

| Lisens | Antall pakker | Pakker |
|---|---|---|
| ISC | 74 | blant annet `@npmcli/*`, `graceful-fs`, `semver` og `which` |
| MIT | 45 | blant annet `node-gyp`, `undici`, `chalk` og `ip-address` |
| BlueOak-1.0.0 | 13 | `@isaacs/nonrecursive-glob-match`, `chownr`, `common-ancestor-path`, `glob`, `isexe`, `lru-cache`, `minimatch`, `minipass`, `minipass-flush`, `path-scurry` (to versjoner), `tar` og `yallist` |
| Apache-2.0 | 9 | `@sigstore/bundle`, `@sigstore/core`, `@sigstore/protobuf-specs`, `@sigstore/sign`, `@sigstore/tuf`, `@sigstore/verify`, `sigstore`, `exponential-backoff` og `qrcode-terminal` |
| BSD-2-Clause | 5 | `cidr-regex`, `http-cache-semantics`, `is-cidr`, `npm-install-checks` og `npm-user-validate` |
| BSD-3-Clause | 1 | `diff` |
| CC-BY-3.0 | 1 | `spdx-exceptions` (en liste over lisensunntak fra SPDX) |
| CC0-1.0 | 1 | `spdx-license-ids` |

## Electron og Chromium

Skrivebordsappen er bygd på Electron 45.6.1 (MIT, https://github.com/electron/electron), som inneholder Chromium og Node.js. Lisensene følger med i appen: `LICENSE.electron.txt` for Electron og `LICENSES.chromium.html` for Chromium, Node.js og bibliotekene de bruker. På Mac ligger de i `Leiv.app/Contents/Resources`, og på Windows i mappen der Leiv er installert. Appen pakkes med electron-builder (MIT), som ikke selv følger med i appen. Installasjonsprogrammet for Windows (exe) er laget med NSIS (https://nsis.sourceforge.io). NSIS er lisensiert under zlib/libpng-lisensen, med noen deler under andre frie lisenser (se https://nsis.sourceforge.io/License). Lisensen krever ingen merknad, men NSIS står her for at oversikten skal være fullstendig.

## Node.js i appen

Leiv-serveren bruker Node.js 22.23.5 under MIT-lisensen. Pakkingen henter binæren fra [Node.js-utgivelsen](https://nodejs.org/dist/v22.23.5/) og kontrollerer SHA-256. Lisensene for kjøretiden og bibliotekene den har med, ligger i `Resources/node/LICENSE` inne i appen, eller i `resources/node/LICENSE` på Windows og Linux.

## Data i kursene

- **Statistisk sentralbyrå (SSB):** to av casene i Lær (`kurs/caser/09-adm-kulturskolen-i-tall` og `kurs/caser/12-fu-et-forskningsprosjekt`) bruker tall fra statistikkbanken, tabell 14523 og 07459. Tallene er lisensiert under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Kilden og datoen står i `case.json` for hver case.
- Resten av kursene, casene, filmene og ferdighetene er laget for Leiv og har samme lisens som Leiv (MIT).

## Lastes ned etter installasjonen

Dette følger ikke med Leiv. Leiv laster det ned eller bruker det først når du velger det, og da gjelder vilkårene og lisensene til dem som har laget det. Leivs nettleser er et unntak: den lastes ned av seg selv, med mindre du slår den av i oppsettet.

- **Lovdata:** «Gjeldende lover» er åpne data under Norsk lisens for offentlige data (NLOD 2.0, https://data.norge.no/nlod/no/2.0).
- **NB Borealis:** utviklet av Nasjonalbiblioteket. Modellen har egne lisensvilkår. Ollama laster den ned fra Hugging Face.
- **Ollama:** programmet fra Ollama (MIT-lisensen, https://github.com/ollama/ollama). Med «Last ned Ollama for meg» henter Leiv Ollamas egen, uendrede utgivelse fra GitHub og installerer den i `~/Applications/Ollama.app` (Mac) eller med Ollamas eget installasjonsprogram (Windows). Leiv kopierer ingen kode fra Ollama, og vilkårene til Ollama gjelder.
- **Talepakken:** transformers.js (`@huggingface/transformers`, Apache-2.0) med pakkene den trenger, og NB-Whisper fra Nasjonalbiblioteket (https://huggingface.co/NbAiLab). Leiv installerer den i `~/.leiv/tale` med fast versjon og kontrollsum.
- **Leivs nettleser:** @playwright/mcp 0.0.86 med playwright og playwright-core 1.66.0-alpha-2026-11-18 fra Microsoft Corporation (Apache-2.0, https://github.com/microsoft/playwright-mcp). Når oppsettet er ferdig og Chrome eller Edge finnes på maskinen, legger Leiv til nettleseren og laster ned pakkene fra `registry.npmjs.org` i bakgrunnen. Versjonene og kontrollsummene står i `src/koblinger/pakker/mcp/npm-las.json`, og Leiv bruker pakkene uendret.
- **Python for Leiv:** se under.

### Python for Leiv

Når du sier ja til «Python for Leiv» (bare på Mac), laster Leiv ned uendrede filer og installerer dem i `~/.leiv/python/<versjon>`. Leiv kopierer ingen kode fra dem. Filene, adressene og kontrollsummene står i `src/python/las.json`, som `scripts/python-las.ts` lager fra utgivelsene. Lisenstekstene følger med filene: for Python i `lib/python3.13/LICENSE.txt` og for hver pakke i `*.dist-info` i `lib/python3.13/site-packages`.

- **Python 3.13.18** (CPython) fra python-build-standalone, utgivelse 20261201, variant `install_only_stripped` (https://github.com/astral-sh/python-build-standalone/releases/tag/20261201). CPython er lisensiert under Python Software Foundation License (PSF-2.0, https://docs.python.org/3/license.html). Byggeskriptene til python-build-standalone er lisensiert under MPL-2.0, men Leiv bruker bare det ferdige resultatet. Python er bygd med biblioteker som har egne lisenser, blant annet OpenSSL (Apache-2.0), SQLite (allmenn eiendom), libffi, zlib, bzip2, XZ, mpdecimal, expat og Tcl/Tk. Oversikten står i dokumentasjonen til python-build-standalone (https://gregoryszorc.com/docs/python-build-standalone/main/running.html#licensing).
- **pip 26.3** følger med Python (MIT, https://pip.pypa.io). Leiv bruker pip bare til å installere hjulene under, uten nett og med kontrollsummene i `src/python/las.json`.
- **Pakkene** kommer som ferdige hjul fra PyPI (https://pypi.org):

| Pakke | Versjon | Lisens | Hvorfor |
|---|---|---|---|
| `numpy` | 2.5.5 | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 | valgt |
| `pandas` | 3.1.1 | BSD-3-Clause | valgt |
| `matplotlib` | 3.11.2 | Matplotlib License (PSF-basert) | valgt |
| `openpyxl` | 3.1.5 | MIT | valgt |
| `python-docx` | 1.2.0 | MIT | valgt |
| `python-pptx` | 1.0.2 | MIT | valgt |
| `contourpy` | 1.4.0 | BSD-3-Clause | matplotlib |
| `cycler` | 0.12.1 | BSD-3-Clause | matplotlib |
| `fonttools` | 4.68.0 | MIT | matplotlib |
| `kiwisolver` | 1.5.1 | BSD-3-Clause | matplotlib |
| `packaging` | 26.4 | Apache-2.0 OR BSD-2-Clause | matplotlib |
| `pillow` | 13.0.0 | MIT-CMU | matplotlib og python-pptx |
| `pyparsing` | 3.3.3 | MIT | matplotlib |
| `python-dateutil` | 4.0.0 | BSD-3-Clause | pandas og matplotlib |
| `tzdata` | 2026.6 | Apache-2.0 | pandas |
| `et-xmlfile` | 2.0.0 | MIT | openpyxl |
| `lxml` | 6.1.3 | BSD-3-Clause | python-docx og python-pptx |
| `typing-extensions` | 4.16.0 | PSF-2.0 | python-docx og python-pptx |
| `xlsxwriter` | 3.3.4 | BSD-2-Clause | python-pptx |

Lisensene er hentet fra PyPI for hver versjon. `scipy` og `requests` er utelatt: scipy gjør nedlastingen cirka 29 MB større og trengs sjelden til tabeller og figurer, og requests er til nett, som kommandoer i Leiv ikke har.

Hjulene for numpy, pillow, matplotlib og lxml inneholder også ferdigbygde biblioteker med egne lisenser, blant annet OpenBLAS (BSD-3-Clause), FreeType (FreeType-lisensen), libjpeg-turbo, libtiff, libwebp, HarfBuzz og libxml2. Lisenstekstene står i `*.dist-info` for hver pakke.

## Bare i repoet

`test/fikstur/epost-tjener/` har en falsk e-posttjener for testene. Den er pakket fra npm-pakker under MIT-lisensen, og lisenstekstene står i `test/fikstur/epost-tjener/LISENSER.md`. Den brukes bare av testene og følger ikke med appen.

## LibreOffice

Leiv tar ikke med LibreOffice. Finnes LibreOffice på maskinen, bruker Leiv det i bakgrunnen (`soffice --headless`) for å gjøre Office-filer om til PDF. LibreOffice er lisensiert under MPL-2.0 (https://www.libreoffice.org/about-us/licenses/).
