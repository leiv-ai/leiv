/**
 * Felles form for API-ruter som bor utenfor server.ts (src/agenter/ruter.ts og src/modellkatalog.ts).
 *
 * server.ts har allerede sjekket vertsnavnet, nøkkelen (hodet x-leiv-token med hovednøkkelen eller en øktnøkkel),
 * Origin og Sec-Fetch-Site, og lest JSON-kroppen, før en rute her får forespørselen. Rutene skal derfor ikke gjøre det
 * på nytt, men de skal heller ikke slippe noe ut av den kontrollen (for eksempel ved å lytte på en egen port).
 */
import type http from "node:http";

export interface Ruteforesporsel {
  /** HTTP-metoden, for eksempel «GET» eller «POST». */
  metode: string;
  /** Stien delt opp og dekodet: ["api", "agenter", "claude-code", "logg-inn"]. */
  del: string[];
  url: URL;
  /** JSON-kroppen. {} for GET og for tom kropp. Alltid et objekt (server.ts avviser alt annet med 400). */
  kropp: Record<string, unknown>;
  req: http.IncomingMessage;
  res: http.ServerResponse;
}

export interface Rutehjelp {
  /** Svarer med JSON og `cache-control: no-store`. */
  json(status: number, data: unknown): void;
  /**
   * Starter en SSE-strøm (200, text/event-stream) med hjerteslag («: hjerteslag») hvert 25. sekund. Funksjonen som
   * returneres, sender én hendelse. Ruten avslutter selv med `res.end()`. Lukker klienten, kommer `res.on("close")`.
   */
  sse(): (data: unknown) => void;
  /** Sender en hendelse til alle som lytter på GET /api/hendelser (andre faner og vinduer). */
  sendHendelse(data: unknown): void;
}

export type Rute = (f: Ruteforesporsel, h: Rutehjelp) => Promise<void> | void;

/** Svaret fra en rute som ikke er bygget ennå. */
export const IKKE_FERDIG = { feil: "Ikke ferdig.", kode: "ikke-ferdig" } as const;

/** Rute som svarer 501 «Ikke ferdig» på alt. */
export const ikkeFerdig: Rute = (_f, h) => h.json(501, IKKE_FERDIG);
