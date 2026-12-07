import { Apifeil, type Melding } from "../../api";

interface Tillegg {
  id: string;
  turId: string;
  tekst: string;
  innlimt: boolean;
}

// Tekstutkast og leveringsforsøk følger samtalen i denne fanen. Tomme, ferdige utkast tas ut av minnet.
const utkast = new Map<string, Beskjedutkast>();

export function beskjedutkast(oktId?: string): Beskjedutkast {
  return (oktId && utkast.get(oktId)) || new Beskjedutkast(oktId);
}

export function bekreftBeskjed(oktId: string, melding: Melding) {
  utkast.get(oktId)?.bekreft(melding);
}

export function sjekkLagredeBeskjeder(oktId: string, meldinger: Melding[]) {
  const felt = utkast.get(oktId);
  if (!felt) return;
  for (const m of meldinger) if (m.underveis) felt.bekreft(m);
}

class Beskjedutkast {
  private tilstand = { tekst: "", sender: false, feil: "" };
  private lyttere = new Set<() => void>();
  innlimt = false;
  private revisjon = 0;
  private forsok?: { kropp: Tillegg; revisjon: number };
  constructor(private readonly oktId?: string) {}

  les = () => this.tilstand;
  lytt = (fn: () => void) => {
    this.lyttere.add(fn);
    return () => { this.lyttere.delete(fn); };
  };
  private oppdater(endring: Partial<typeof this.tilstand>) {
    this.tilstand = { ...this.tilstand, ...endring };
    if (this.oktId) {
      if (this.tilstand.tekst || this.forsok) utkast.set(this.oktId, this);
      else if (utkast.get(this.oktId) === this) utkast.delete(this.oktId);
    }
    for (const lytt of this.lyttere) lytt();
  }

  settTekst = (ny: string | ((forrige: string) => string)) => {
    const tekst = typeof ny === "string" ? ny : ny(this.tilstand.tekst);
    if (!tekst) this.innlimt = false;
    if (tekst === this.tilstand.tekst) return;
    this.revisjon++;
    if (!tekst && !this.tilstand.sender) this.forsok = undefined;
    this.oppdater({ tekst, feil: "" });
  };

  tom() {
    this.forsok = undefined;
    this.innlimt = false;
    this.oppdater({ tekst: "", sender: false, feil: "" });
  }

  bekreft(melding: Melding) {
    if (!this.forsok || melding.tilleggsId !== this.forsok.kropp.id || !melding.underveis || melding.rolle !== "bruker") return;
    const uendret = this.revisjon === this.forsok.revisjon;
    this.forsok = undefined;
    if (uendret) this.innlimt = false;
    this.oppdater({ ...(uendret ? { tekst: "" } : {}), sender: false, feil: "" });
  }

  async send(turId: string, lever: (kropp: Tillegg) => Promise<Melding>) {
    const tekst = this.tilstand.tekst.trim();
    if (!this.oktId || !tekst || this.tilstand.sender) return;
    if (this.forsok?.revisjon !== this.revisjon || this.forsok.kropp.turId !== turId) {
      this.forsok = { kropp: { id: crypto.randomUUID(), turId, tekst, innlimt: this.innlimt }, revisjon: this.revisjon };
    }
    const forsok = this.forsok;
    this.oppdater({ sender: true, feil: "" });
    try {
      this.bekreft(await lever(forsok.kropp));
      if (this.forsok === forsok) throw new Error();
    } catch (e) {
      // Kvitteringen kan allerede ha kommet på hendelsesstrømmen.
      if (this.forsok === forsok) this.oppdater({
        sender: false,
        feil: e instanceof Apifeil ? e.message : "Leiv fikk ingen bekreftelse fra ChatGPT. Sjekk samtalen før du prøver igjen.",
      });
    }
  }
}
