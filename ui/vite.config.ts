import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const rot = fileURLToPath(new URL(".", import.meta.url));

/**
 * Under utvikling sender Vite sidene uten CSP, og øktnøkkelen fra lenken ligger i Vites opprinnelse. Som Leiv avviser Vite
 * derfor alt som kommer fra et annet nettsted eller en annen port (lenker, rammer og henting). Gjelder bare `vite` (serve).
 */
const bareFraEgenSide: Plugin = {
  name: "leiv-bare-fra-egen-side",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use((req, res, neste) => {
      const fra = req.headers["sec-fetch-site"];
      if (fra !== "cross-site" && fra !== "same-site") return neste();
      res.statusCode = 403;
      res.setHeader("content-type", "text/plain; charset=utf-8");
      res.end("Av sikkerhetshensyn åpnes ikke grensesnittet under utvikling fra andre nettsteder.");
    });
  },
};

export default defineConfig({
  root: rot,
  plugins: [react(), bareFraEgenSide],
  build: {
    outDir: fileURLToPath(new URL("../dist/ui", import.meta.url)),
    emptyOutDir: true,
    // Illustrasjonene i Lær (assets/laer) skal alltid være egne filer, aldri data:-adresser: utsnittene #miniatyr og
    // #kort (SVG-<view>) virker bare med en ekte adresse. Ellers gjelder Vites standardgrense.
    assetsInlineLimit: (fil: string) => (/[\\/]assets[\\/]laer[\\/]/.test(fil) ? false : undefined),
    rolldownOptions: {
      // To innganger: appen og render-siden for filmene (eksport, kontaktark og forhåndsvisning).
      input: { index: fileURLToPath(new URL("index.html", import.meta.url)), snutt: fileURLToPath(new URL("snutt.html", import.meta.url)) },
      output: {
        // Faste biblioteker i egne filer (endres sjelden, så nettleseren kan beholde dem). Sidene utenom samtalen lastes
        // med import() i App.tsx. Dette er Rolldowns avløser for Rollups manualChunks.
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 20 },
            { name: "markdown", test: /node_modules[\\/]marked[\\/]/, priority: 10 },
            // Filvisningen. Lastes først når de trengs, med import() og lazy().
            // JSZip brukes av både docx-preview og pptx-gjengiveren. Uten egen gruppe havner den i docx-biten, og
            // pptx-biten laster da hele docx-biten (prøvd med Vite 8).
            { name: "zip", test: /node_modules[\\/](jszip|pako|lie|immediate|setimmediate)[\\/]/, priority: 15 },
            { name: "katex", test: /node_modules[\\/]katex[\\/]/, priority: 10 },
            { name: "farger", test: /node_modules[\\/]highlight\.js[\\/]/, priority: 10 },
            { name: "docx", test: /node_modules[\\/]docx-preview[\\/]/, priority: 10 },
            { name: "pptx", test: /node_modules[\\/](@aiden0z|echarts|zrender|mtx-decompressor)[\\/]/, priority: 10 },
            { name: "regneark", test: /node_modules[\\/](xlsx|papaparse)[\\/]/, priority: 10 },
          ],
        },
      },
    },
  },
  server: { host: "127.0.0.1", proxy: { "/api": "http://127.0.0.1:4790" } },
});
