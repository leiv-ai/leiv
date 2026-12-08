/*
 * Lag 2 for PowerPoint: `@aiden0z/pptx-renderer` gjengir lysbildene i
 * grensesnittet når LibreOffice mangler. Lastes bare med import() fra lysbilder.ts og havner i biten «pptx».
 *
 * - Bare lysbildet som vises og miniatyrene gjengis, hver i sin egen beholder (`renderThumbnailToContainer`, som
 *   legger lysbildet ut i egen størrelse og skalerer det med `transform: scale`).
 * - `pdfjs: false`: pdf.js hentes aldri i grensesnittet. `externalMedia: "block"`: ingen bilder fra nettet.
 * - Zip-grensene er bibliotekets anbefalte (`RECOMMENDED_ZIP_LIMITS`), og filen er høyst 50 MB.
 */
import { PptxViewer, RECOMMENDED_ZIP_LIMITS, buildPresentation, parseZip } from "@aiden0z/pptx-renderer";

export interface Aidenvisning {
  antall: number;
  /** Lysbildets egen størrelse i piksler (forholdet brukes til plassen). */
  bredde: number;
  hoyde: number;
  /** Tegner lysbilde `nr` (fra 1) i `el`, `bredde` piksler bredt. Gir en funksjon som fjerner det igjen. */
  tegn(nr: number, el: HTMLElement, bredde: number): () => void;
  lukk(): void;
}

/** Høyst så store filer gis til gjengiveren. */
export const MAKS_AIDEN_BYTES = 50 * 1024 * 1024;

export async function apnePresentasjon(bytes: ArrayBuffer): Promise<Aidenvisning> {
  if (bytes.byteLength > MAKS_AIDEN_BYTES) throw new Error("For stor");
  const filer = await parseZip(bytes, RECOMMENDED_ZIP_LIMITS);
  const presentasjon = buildPresentation(filer);
  // Gjengiveren vil ha en beholder. Den står utenfor skjermen og brukes ikke til noe annet.
  const vert = document.createElement("div");
  vert.setAttribute("aria-hidden", "true");
  vert.style.cssText = "position:fixed;left:-20000px;top:0;width:10px;height:10px;overflow:hidden;visibility:hidden;";
  document.body.append(vert);
  const viewer = new PptxViewer(vert, { pdfjs: false, externalMedia: "block", fitMode: "none" });
  viewer.load(presentasjon);
  let lukket = false;
  return {
    antall: presentasjon.slides.length,
    bredde: presentasjon.width,
    hoyde: presentasjon.height,
    tegn(nr, el, bredde) {
      if (lukket) return () => {};
      let h: { dispose(): void } | null = null;
      try {
        h = viewer.renderThumbnailToContainer(nr - 1, el, { width: Math.max(1, bredde) });
      } catch (e) {
        console.warn("Kunne ikke gjengi lysbildet", e);
      }
      // Lenker i lysbildene: gjengiveren tillater bare http, https og mailto. De åpnes ikke herfra.
      for (const a of el.querySelectorAll("a")) a.removeAttribute("href");
      return () => h?.dispose();
    },
    lukk() {
      if (lukket) return;
      lukket = true;
      try {
        viewer.destroy();
      } catch {
        // Allerede revet ned.
      }
      vert.remove();
    },
  };
}
