/**
 * Meldingene mellom visningsrammen og Leiv.
 *
 * Rammen (figur eller HTML fra agenten) får en MessagePort i håndtrykket «leiv-kanal». Alt den sender, leses i Workeren
 * ui/src/visning/ramme.worker.ts med `tolkFraRamme`, aldri på hovedtråden. Leiv sender bare temaet til rammen.
 *
 * ui/src/visning/protokoll.ts er en kopi fra linjen «Felles» og ut. test/visning-protokoll.test.ts sjekker at de er like.
 */

/* ---- Felles ---- */
export const RAMME_SANDBOX = "allow-scripts";
export const PROTOKOLLVERSJON = 1;
export type FraRamme =
  | { type: "klar"; versjon: 1; art: "figur" | "html" }
  | { type: "hoyde"; px: number }
  | { type: "livstegn" }
  | { type: "parametre"; verdier: Record<string, string | number | boolean | null> }
  | { type: "feil"; melding: string }
  | { type: "sperret"; direktiv: string };
export type TilRamme = { type: "tema"; tema: "lys" | "mork" };
export const GRENSER = {
  hoydeMin: 50,
  hoydeMaks: 4000,
  klarInnenMs: 10_000,
  livstegnFristMs: 5_000,
  meldingerPerSekund: 30,
  vindusmeldingerPerSekund: 20,
  parametreMaks: 20,
  nokkelMaks: 64,
  verdiMaks: 200,
  tekstMaks: 300,
  direktivMaks: 64,
} as const;

/** Verdien til en egen dataegenskap (aldri en getter eller noe fra prototypen), ellers undefined. */
function egen(o: object, navn: string): unknown {
  const d = Object.getOwnPropertyDescriptor(o, navn);
  return d && "value" in d ? d.value : undefined;
}

/** Et vanlig objekt (ikke liste, funksjon, dato, kart …), slik `structuredClone` lager det. */
function vanligObjekt(v: unknown): v is object {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function tolkVerdier(v: unknown): Record<string, string | number | boolean | null> | null {
  if (!vanligObjekt(v)) return null;
  const navn = Object.getOwnPropertyNames(v);
  if (navn.length > GRENSER.parametreMaks || Object.getOwnPropertySymbols(v).length) return null;
  const ut: Record<string, string | number | boolean | null> = Object.create(null);
  for (const n of navn) {
    if (!n || n.length > GRENSER.nokkelMaks) return null;
    const d = Object.getOwnPropertyDescriptor(v, n);
    if (!d || !("value" in d)) return null;
    const x = d.value;
    if (x === null || typeof x === "boolean") ut[n] = x;
    else if (typeof x === "number") {
      if (!Number.isFinite(x)) return null;
      ut[n] = x;
    } else if (typeof x === "string") {
      if (x.length > GRENSER.verdiMaks) return null;
      ut[n] = x;
    } else return null;
  }
  return ut;
}

/** Gir meldingen når den er gyldig, ellers null. Leser bare kjente felt, og lager et nytt objekt. */
export function tolkFraRamme(data: unknown): FraRamme | null {
  if (!vanligObjekt(data)) return null;
  const type = egen(data, "type");
  switch (type) {
    case "klar": {
      const versjon = egen(data, "versjon");
      const art = egen(data, "art");
      if (versjon !== PROTOKOLLVERSJON || (art !== "figur" && art !== "html")) return null;
      return { type: "klar", versjon: 1, art };
    }
    case "hoyde": {
      const px = egen(data, "px");
      if (typeof px !== "number" || !Number.isFinite(px) || px < 0 || px > GRENSER.hoydeMaks) return null;
      return { type: "hoyde", px: Math.max(GRENSER.hoydeMin, Math.round(px)) };
    }
    case "livstegn":
      return { type: "livstegn" };
    case "parametre": {
      const verdier = tolkVerdier(egen(data, "verdier"));
      return verdier ? { type: "parametre", verdier } : null;
    }
    case "feil": {
      const melding = egen(data, "melding");
      if (typeof melding !== "string") return null;
      return { type: "feil", melding: melding.slice(0, GRENSER.tekstMaks) };
    }
    case "sperret": {
      const direktiv = egen(data, "direktiv");
      if (typeof direktiv !== "string" || direktiv.length > GRENSER.direktivMaks) return null;
      return { type: "sperret", direktiv };
    }
    default:
      return null;
  }
}
