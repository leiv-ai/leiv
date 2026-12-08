/**
 * Broen fra skrivebordsappen til grensesnittet: window.leivApp (typene står i ui/src/skrivebord.ts). Siden kjører med
 * sandbox og contextIsolation, så dette er det eneste den får. Grensesnittet faller tilbake til nettleseroppførsel når
 * broen mangler. Kompileres til preload.cjs (en sandkasset preload kan ikke være en ES-modul).
 *
 * Preload kjører også i rammene inni siden (nodeIntegrationInSubFrames, uten Node). Der gis ingen bro. En ramme inni en
 * visningsramme får i stedet kjøretiden for visningene fra hovedprosessen, og den kjøres før rammens egne skript.
 */
import { contextBridge, ipcRenderer } from "electron";

/** Samme kanal som KJORETID_KANAL i regler.ts (preload kan ikke importere den). */
const KJORETID_KANAL = "leiv:kjoretid";

if (process.isMainFrame) visBro();
else giKjoretid();

function giKjoretid(): void {
  let kode: unknown = null;
  try {
    kode = ipcRenderer.sendSync(KJORETID_KANAL);
  } catch {
    kode = "window.stop();";
  }
  if (typeof kode !== "string" || !kode) return;
  try {
    // Kjøres i rammens egen verden. Funksjonen lages her, så rammens CSP (uten eval) ikke gjelder den.
    contextBridge.executeInMainWorld({ func: new Function(kode) as () => void });
  } catch {
    // Kunne ikke kjøretiden kjøres, lastes ikke rammen videre.
    window.stop();
  }
}

function visBro(): void {
  contextBridge.exposeInMainWorld("leivApp", {
    skrivebord: true,
    plattform: process.platform,
    /** Operativsystemets mappevelger. Gir hele stien, eller null hvis brukeren avbryter. */
    velgMappe: (): Promise<string | null> => ipcRenderer.invoke("leiv:velg-mappe"),
    dokumentmappe: (): Promise<string> => ipcRenderer.invoke("leiv:dokumentmappe"),
    /** Åpner en https-adresse i standardnettleseren, for eksempel innloggingssiden. */
    apneEksternt: (url: string): Promise<void> => ipcRenderer.invoke("leiv:apne-eksternt", String(url)),
    /**
     * Kalles når «Last ned» har lagret en fil i Nedlastinger. `navn` er navnet filen
     * fikk, for eksempel «rapport (2).pdf». Gir en funksjon som slutter å lytte.
     */
    onNedlastet: (f: (n: { id: string; navn: string }) => void): (() => void) => {
      const lytter = (_e: unknown, n: { id: string; navn: string }) => f({ id: String(n.id), navn: String(n.navn) });
      ipcRenderer.on("leiv:nedlastet", lytter);
      return () => ipcRenderer.removeListener("leiv:nedlastet", lytter);
    },
    /** Viser en nedlastet fil i Finder eller Filutforsker. Siden sender bare id-en, aldri en sti. */
    visNedlasting: (id: string): Promise<void> => ipcRenderer.invoke("leiv:vis-nedlasting", String(id)),
    /**
     * «Lagre bilde» av en interaktiv side: et skjermbilde av rektangelet i vinduet (CSS-
     * piksler), lagret i Nedlastinger som `navn`.png. Siden får «leiv:nedlastet» som ved andre nedlastinger.
     */
    lagreBildeAvRamme: (rekt: { x: number; y: number; bredde: number; hoyde: number }, navn: string): Promise<{ ok: boolean; feil?: string }> =>
      ipcRenderer.invoke("leiv:bilde-av-ramme", { x: Number(rekt?.x), y: Number(rekt?.y), bredde: Number(rekt?.bredde), hoyde: Number(rekt?.hoyde), navn: String(navn) }),
  });
}
