/**
 * Rutene for caser i Lær. Monteres i src/server.ts med ett kall, etter at nøkkelen, Origin og
 * Sec-Fetch-Site er sjekket og kroppen er lest (se src/rutekontekst.ts), og før GET /kurs/:id og POST /kurs/:id/fullfort,
 * så /kurs/caser/… og /kurs/laermappe aldri treffer modulrutene.
 *
 *   GET  /kurs                          kursoversikten med casene, Lær-mappen og fremdriften i casene
 *   GET  /kurs/caser/:id                casen med status og fremdrift (Casesvar)
 *   POST /kurs/laermappe                {} | { forelder } | { gjenopprett: true } | { avsla: true }, de tre første med caser?
 *   POST /kurs/laermappe/apne           åpner Lær-mappen
 *   POST /kurs/caser/:id/tilbakestill   flytter casemappen til Arkiv og legger inn originalene
 *   POST /kurs/caser/:id/apne           åpner casemappen
 *
 * Ingen av rutene tar en sti fra klienten, bortsett fra `forelder`. Stiene regnes ut fra case-id-en og den lagrede Lær-mappen.
 * Feil svares med `{ feil, kode, sti? }`, der `feil` kommer fra kurs/caser/tekster.json.
 */
import { kursoversikt, lesKursmodul, modulplass } from "./innhold.js";
import {
  Laermappefeil,
  apneCasemappe,
  avslaLaermappe,
  caseoversikt,
  casemappe,
  casestatus,
  lagLaermappe,
  lesCase,
  lesCasefremdrift,
  liggerI,
  tilbakestillCase,
  type Casesvar,
} from "./kurscaser.js";
import type { Ruteforesporsel, Rutehjelp } from "./rutekontekst.js";

/**
 * Svarer på kursrutene for caser og gir true, eller gir false når forespørselen hører til en annen rute.
 * `aktiveMapper` gir arbeidsmappen til hver tur som går nå (samtaler og planlagte kjøringer), til 409 «arbeider».
 */
export async function kurscaserute(f: Ruteforesporsel, h: Rutehjelp, aktiveMapper: () => string[]): Promise<boolean> {
  const { metode: m, del, kropp } = f;
  if (del[1] !== "kurs") return false;
  if (del.length === 2) {
    if (m !== "GET") return false;
    h.json(200, { ...kursoversikt(), ...caseoversikt() });
    return true;
  }
  if (del[2] !== "caser" && del[2] !== "laermappe") return false;

  const ukjent = () => h.json(404, { feil: `Ukjent adresse: ${m} /${del.slice(1).join("/")}` });
  try {
    if (del[2] === "laermappe") {
      if (m === "POST" && del.length === 3) {
        if (kropp.avsla === true) h.json(200, { laermappe: avslaLaermappe() });
        else h.json(200, lagLaermappe({ forelder: kropp.forelder, gjenopprett: kropp.gjenopprett === true, caser: kropp.caser }));
      } else if (m === "POST" && del.length === 4 && del[3] === "apne") {
        await apneCasemappe(null);
        h.json(200, { ok: true });
      } else ukjent();
      return true;
    }

    // /kurs/caser/:id …
    const id = del[3];
    if (!id || del.length > 5) {
      ukjent();
      return true;
    }
    if (m === "GET" && del.length === 4) {
      const c = lesCase(id);
      if (!c) throw new Laermappefeil(404, "ukjent-case");
      const { status, filer } = await casestatus(id);
      const modul = lesKursmodul(c.modul)?.modul;
      const svar: Casesvar = {
        kurscase: c,
        modul: modul ? { id: modul.id, tittel: modul.tittel, korttittel: modul.korttittel, nummer: modulplass(modul.id, c.spor) } : null,
        mappe: casemappe(id),
        status,
        filer,
        fremdrift: lesCasefremdrift()[id] ?? null,
      };
      h.json(200, svar);
    } else if (m === "POST" && del[4] === "tilbakestill") {
      const mapper = aktiveMapper();
      h.json(200, tilbakestillCase(id, (mappe) => mapper.some((a) => liggerI(a, mappe))));
    } else if (m === "POST" && del[4] === "apne") {
      await apneCasemappe(id);
      h.json(200, { ok: true });
    } else ukjent();
    return true;
  } catch (e) {
    if (!(e instanceof Laermappefeil)) throw e;
    h.json(e.status, { feil: e.message, kode: e.kode, ...(e.sti ? { sti: e.sti } : {}) });
    return true;
  }
}
