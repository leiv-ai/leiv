import { createHash, randomUUID } from "node:crypto";
import type { SendTurtillegg } from "../leverandorer/typer.js";
import type { Minnetilstand } from "../minne.js";
import { lagreOkt, type Okt } from "../okter.js";
import { meldingSkjult, sladdHemmeligheter } from "./hemmeligheter.js";
import type { Personvernvakt } from "./personvern.js";
import type { Hendelse, Melding } from "./typer.js";

const LUKKET = "Oppgaven kan ikke ta imot beskjeden nå. Du kan sende den som en ny melding.";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export class Tilleggsfeil extends Error {
  constructor(readonly status: 400 | 409 | 500, tekst: string) { super(tekst); }
}

/** Ett mottak per interaktiv tur. Bare leverandøren som kjører turen, kan åpne det. */
export class Turtillegg {
  private readonly id = randomUUID();
  private apen?: { send: SendTurtillegg; personvern: Personvernvakt; modellId: string; gyldig: () => boolean; kontroller: AbortController };
  private ko: Promise<void> = Promise.resolve();
  private beskjeder = new Map<string, { avtrykk: string; svar: Promise<Melding> }>();

  constructor(private readonly okt: Okt, private readonly minne: Minnetilstand, private readonly emit: (h: Hendelse) => void) {}

  get turId(): string | null { return this.apen?.gyldig() ? this.id : null; }

  registrer(send: SendTurtillegg, personvern: Personvernvakt, modellId: string, gyldig: () => boolean): void {
    this.lukk();
    if (!gyldig()) return;
    this.apen = { send, personvern, modellId, gyldig, kontroller: new AbortController() };
    this.emit({ type: "tillegg_klart", turId: this.id });
  }

  lukk(): void {
    if (!this.apen) return;
    this.apen.kontroller.abort();
    this.apen = undefined;
    this.emit({ type: "tillegg_klart", turId: null });
  }

  /** En kvittering og turens slutt kan komme samtidig. Arkiver bekreftede beskjeder før sluttsvaret. */
  async avslutt(): Promise<void> {
    this.lukk();
    await this.ko;
  }

  async motta(kropp: Record<string, unknown>): Promise<Melding> {
    const { id, turId, tekst, innlimt } = kropp;
    if (typeof id !== "string" || !UUID.test(id) || typeof tekst !== "string" || !tekst.trim() ||
        (innlimt !== undefined && typeof innlimt !== "boolean") ||
        Object.keys(kropp).some(k => !["id", "turId", "tekst", "innlimt"].includes(k))) {
      throw new Tilleggsfeil(400, "Skriv en beskjed uten vedlegg eller andre valg.");
    }
    if (turId !== this.id) throw new Tilleggsfeil(409, LUKKET);
    const avtrykk = createHash("sha256").update(JSON.stringify([tekst, innlimt !== false])).digest("hex");
    const kjent = this.beskjeder.get(id);
    if (kjent) {
      if (kjent.avtrykk !== avtrykk) throw new Tilleggsfeil(409, "Beskjeden er endret. Send den som en ny beskjed.");
      return kjent.svar;
    }
    const kanal = this.apen;
    if (!kanal?.gyldig()) throw new Tilleggsfeil(409, LUKKET);
    const { tekst: renset, funn } = sladdHemmeligheter(tekst.trim());
    const limt = innlimt !== false || /[\r\n«»“”"]/.test(renset) || renset.length > 500;
    let avsluttKvittering!: () => void;
    const etterKvittering = new Promise<void>(ferdig => { avsluttKvittering = ferdig; });
    const svar = this.ko.then(async () => {
      const signal = kanal.kontroller.signal;
      if (signal.aborted || !kanal.gyldig()) throw new Tilleggsfeil(409, LUKKET);
      const vern = await kanal.personvern.slipp("beskjed", [{ navn: "", versjon: `beskjed:${this.id}:${id}`, tekst: renset }], signal);
      if (signal.aborted || !kanal.gyldig()) throw new Tilleggsfeil(409, LUKKET);
      if (vern.holdt.length) throw new Tilleggsfeil(409, "Beskjeden ble holdt tilbake. Du kan endre teksten og prøve igjen.");
      // Når agenten kan ha sett innlimt innhold, må den be om bekreftelse før den husker noe fra det.
      if (limt) {
        this.minne.utenfra = true;
        this.minne.brukertekst = "";
      }
      const kvittering = await kanal.send(renset, signal, etterKvittering);
      const tid = new Date().toISOString();
      if (kvittering?.forrigeBlokker.length) {
        this.okt.meldinger.push({ rolle: "assistent", modellId: kanal.modellId, blokker: kvittering.forrigeBlokker, tid });
      }
      const melding: Melding = { rolle: "bruker", underveis: true, tilleggsId: id, ...(limt ? { innlimt: true } : {}), blokker: [{ type: "tekst", tekst: renset }], tid };
      this.okt.meldinger.push(melding);
      try {
        lagreOkt(this.okt);
      } catch {
        throw new Tilleggsfeil(500, "ChatGPT mottok beskjeden, men Leiv kunne ikke lagre den. Sjekk samtalen før du sender noe på nytt.");
      }
      if (funn.length) this.emit({ type: "status", tekst: meldingSkjult(funn) });
      this.emit({ type: "tillegg", melding });
      return melding;
    }).finally(avsluttKvittering);
    this.beskjeder.set(id, { avtrykk, svar });
    this.ko = svar.then(() => {}, () => {});
    return svar;
  }
}
