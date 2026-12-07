/* Broen fra skrivebordsappen (app/preload.cts). I nettleseren finnes den ikke, og alt faller tilbake til
   vanlig nettleseroppførsel. */

export interface LeivApp {
  skrivebord: true;
  /** «darwin», «win32» eller «linux». */
  plattform: string;
  /** Mappevelgeren i operativsystemet. Gir hele stien, eller null hvis brukeren avbryter. */
  velgMappe(): Promise<string | null>;
  /** Operativsystemets Dokumenter-mappe, også når brukeren har flyttet den. */
  dokumentmappe?(): Promise<string>;
  /**
   * Åpner en https-adresse i standardnettleseren (for eksempel innloggingssiden). Appen åpner også mailto-adressen til
   * tilbakemeldingen i e-postprogrammet, men ingen andre mailto-adresser (`adresseFraSiden` i app/regler.ts).
   */
  apneEksternt(url: string): Promise<void>;
  /**
   * «Last ned» i appen lagrer filen rett i Nedlastinger. Funksjonen kalles når
   * filen er lagret, med en id til `visNedlasting` og navnet filen fikk («rapport (2).pdf»). Gir en funksjon som slutter
   * å lytte. Valgfri: eldre app-bygg har den ikke.
   */
  onNedlastet?(f: (n: { id: string; navn: string }) => void): () => void;
  /** Viser en nedlastet fil i Finder eller Filutforsker (id fra `onNedlastet`). Valgfri, som `onNedlastet`. */
  visNedlasting?(id: string): Promise<void>;
  /**
   * «Lagre bilde» av en interaktiv side: skjermbilde av rektangelet (CSS-piksler i
   * vinduet) til Nedlastinger som `navn`.png. Valgfri: eldre app-bygg har den ikke.
   */
  lagreBildeAvRamme?(rekt: { x: number; y: number; bredde: number; hoyde: number }, navn: string): Promise<{ ok: boolean; feil?: string }>;
}

declare global {
  interface Window {
    leivApp?: LeivApp;
  }
}

/** Broen når Leiv kjører som skrivebordsapp, ellers undefined. */
export function skrivebord(): LeivApp | undefined {
  return typeof window === "undefined" ? undefined : window.leivApp;
}

/**
 * Åpner en ekstern https-adresse: i appen via systemnettleseren, ellers i en ny fane. Bruk helst en vanlig lenke
 * (`<a href target="_blank" rel="noreferrer">`) der brukeren klikker; denne er for knapper.
 */
export function apneEksternt(url: string): void {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return;
  }
  if (u.protocol !== "https:") return;
  const app = skrivebord();
  if (app) void app.apneEksternt(u.toString());
  else window.open(u.toString(), "_blank", "noopener,noreferrer");
}

/**
 * Åpner en mailto-adresse i e-postprogrammet: i appen via broen (som bare godtar adressen til tilbakemeldingen), ellers
 * med `location`, som lar siden stå. Andre protokoller avvises.
 */
export function apneEpost(url: string): void {
  if (!url.startsWith("mailto:")) return;
  const app = skrivebord();
  if (app) void app.apneEksternt(url);
  else window.location.href = url;
}
