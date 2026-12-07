/* Små lab-ikoner i modellvelgeren og i Innstillinger › Modeller. Ensfargede SVG-er fra
   LobeHub (@lobehub/icons-static-svg, MIT), kopiert inn i assets/leverandorer/ (se KILDER.md der). De hentes aldri fra
   nettet. Ikonene står bare i modellvelgeren og i Innstillinger › Modeller, aldri på knapper eller i Kontoer. */
import type { ReactNode, SVGProps } from "react";
import { IkonChip } from "./Ikoner";
import type { Ikonnavn } from "../modellkatalog";
import amazon from "../assets/leverandorer/amazon.svg?raw";
import cohere from "../assets/leverandorer/cohere.svg?raw";
import deepseek from "../assets/leverandorer/deepseek.svg?raw";
import google from "../assets/leverandorer/google.svg?raw";
import ibm from "../assets/leverandorer/ibm.svg?raw";
import lmstudio from "../assets/leverandorer/lmstudio.svg?raw";
import meta from "../assets/leverandorer/meta.svg?raw";
import microsoft from "../assets/leverandorer/microsoft.svg?raw";
import minimax from "../assets/leverandorer/minimax.svg?raw";
import mistral from "../assets/leverandorer/mistral.svg?raw";
import moonshot from "../assets/leverandorer/moonshot.svg?raw";
import nvidia from "../assets/leverandorer/nvidia.svg?raw";
import ollama from "../assets/leverandorer/ollama.svg?raw";
import openai from "../assets/leverandorer/openai.svg?raw";
import openrouter from "../assets/leverandorer/openrouter.svg?raw";
import qwen from "../assets/leverandorer/qwen.svg?raw";
import xai from "../assets/leverandorer/xai.svg?raw";
import zhipu from "../assets/leverandorer/zhipu.svg?raw";

type IkonP = SVGProps<SVGSVGElement> & { str?: number };

/** Nordlys over horisonten – bare for NB Borealis (Leivs eget ikon, ikke fra LobeHub). */
export const IkonNordlys = ({ str = 18, ...p }: IkonP) => (
  <svg width={str} height={str} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    <path d="M3 14.5c2.6-5.2 5.4-7 8.6-4.6 3.2 2.4 6 1 9.4-4.4" />
    <path d="M3 19c2.8-3.6 5.6-4.6 8.6-2.8 3 1.8 5.8 1 9.4-2.7" opacity=".55" />
    <path d="M6 10.5V6M9.5 8.2V4M13 9.6V5.5M16.5 9V4.5" opacity=".45" />
  </svg>
);

/** Fjerner <title> (verktøytipset skal komme fra raden) og faste mål, slik at ikonet følger størrelsen og tekstfargen. */
function rens(svg: string): string {
  return svg
    .replace(/<title>[\s\S]*?<\/title>/g, "")
    .replace(/\s(?:width|height|style)="[^"]*"/g, "")
    .replace("<svg", '<svg width="100%" height="100%" aria-hidden="true" focusable="false"');
}

const FILER: Record<Exclude<Ikonnavn, "nb" | "annen" | "anthropic">, string> = {
  amazon, cohere, deepseek, google, ibm, lmstudio, meta, microsoft, minimax, mistral, moonshot, nvidia, ollama, openai, openrouter, qwen, xai, zhipu,
};
const RENSET = Object.fromEntries(Object.entries(FILER).map(([n, svg]) => [n, rens(svg)])) as Record<keyof typeof FILER, string>;

/** Lab- eller tilbyderikonet. 16 px på rader, 14 px i overskrifter og i knappen i skrivefeltet. Alltid aria-hidden. */
export function LabIkon({ ikon, str = 16, className = "" }: { ikon: Ikonnavn; str?: number; className?: string }): ReactNode {
  const klasse = `lab-ikon ${className}`.trim();
  if (ikon === "nb") return <IkonNordlys str={str} className={`${klasse} nb`} />;
  if (ikon === "annen" || ikon === "anthropic" || !RENSET[ikon]) return <IkonChip str={str} className={`${klasse} annen`} />;
  return <span className={klasse} style={{ width: str, height: str }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: RENSET[ikon] }} />;
}
