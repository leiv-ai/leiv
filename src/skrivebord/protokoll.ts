/**
 * Meldingene mellom skrivebordsappen (app/main.ts) og Leiv-serveren som kjører som barneprosess
 * («dist/cli.js start --skrivebord»). Kanalen er Nodes IPC (stdio "ipc").
 *
 * app/protokoll.ts er en kopi (app/ kompileres for seg). test/skrivebord-oppsett.test.ts sjekker at
 * filene er like fra «Fra serveren til appen» og ut.
 */

/** Fra serveren til appen. */
export type MeldingTilApp =
  | { type: "be-om-hvelv" }
  /** `visport`: visningstjeneren for figurer og HTML, eller null når den ikke kjører. */
  | { type: "klar"; port: number; engangskode: string; versjon: string; visport: number | null }
  | { type: "feil"; melding: string }
  /** En https-adresse som skal åpnes i systemnettleseren (innloggingssider). */
  | { type: "apne-ekstern"; url: string }
  /** Svar på «ny-kode». */
  | { type: "kode"; engangskode: string }
  /** Svar på «arbeider?». */
  | { type: "arbeider"; turer: number; kjoringer: number }
  /** Et skrivebordsvarsel. Appen viser det med Electrons Notification og svarer med «varsel-levert». */
  | { type: "varsel"; id: string; tittel: string; tekst: string }
  /** Påloggingsoppføringen «Leiv» (app.setLoginItemSettings). Appen svarer med «autostart-svar». */
  | { type: "autostart"; id: string; handling: "pa" | "av" | "status" }
  /**
   * «Åpne» eller «Vis i Finder» fra panelet «Filer». `sti` er den ekte, absolutte
   * stien serveren har kontrollert. Appen kontrollerer den en gang til og svarer med «apne-fil-svar».
   */
  | { type: "apne-fil"; id: string; sti: string; handling: "apne" | "vis-i-mappe" };

/** Fra appen til serveren. */
export type MeldingFraApp =
  | { type: "apphvelv"; id: string; nokkel: string }
  | { type: "ny-kode" }
  | { type: "stopp" }
  | { type: "arbeider?" }
  | { type: "varsel-levert"; id: string; levert: boolean; grunn?: string }
  /** `merknad`: for eksempel at macOS må godkjenne oppføringen i Systeminnstillinger. */
  | { type: "autostart-svar"; id: string; pa: boolean; stottet: boolean; feil?: string; merknad?: string }
  /** Svar på «apne-fil». `feil`: teksten fra operativsystemet eller kontrollen i appen. */
  | { type: "apne-fil-svar"; id: string; ok: boolean; feil?: string };

export const MELDINGER_TIL_APP = ["be-om-hvelv", "klar", "feil", "apne-ekstern", "kode", "arbeider", "varsel", "autostart", "apne-fil"] as const;
export const MELDINGER_FRA_APP = ["apphvelv", "ny-kode", "stopp", "arbeider?", "varsel-levert", "autostart-svar", "apne-fil-svar"] as const;
