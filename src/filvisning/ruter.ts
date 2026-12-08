/**
 * API-rutene for filvisningen: filer i samtalen og panelet «Filer».
 *
 * server.ts kaller `monterFilvisning()` én gang i `startServer`. To innganger:
 * - `filrute`: GET|HEAD /api/fil/<signatur>/<navn>. Kalles i `rute()` etter vertssjekken og FØR tokenkontrollen, fordi
 *   adressen brukes i <img>, <iframe> og nedlastinger, som ikke kan sende x-leiv-token. Signaturen er tilgangen.
 * - `rute`: alt annet. Kalles etter token-, Origin- og Sec-Fetch-Site-kontrollen, som for src/agenter/ruter.ts.
 *
 * | Metode og rute                                  | Svar                                                  |
 * |-------------------------------------------------|-------------------------------------------------------|
 * | POST /api/okter/:id/filer/oppslag               | Oppslagssvar                                          |
 * | GET\|HEAD /api/fil/<signatur>/<navn>            | Filen                                                 |
 * | POST /api/okter/:id/filer/forhandsvisning       | SSE med Forhandsvisningshendelse                      |
 * | GET  /api/okter/:id/filer/disposisjon?sti=&rot= | Disposisjon (bare pptx, ellers 415)                   |
 * | GET  /api/okter/:id/filer/mappe?sti=&rot=       | Mappeinnhold                                          |
 * | POST /api/okter/:id/filer/apne                  | { ok: true }, eller 501 bare-i-appen utenfor appen    |
 * | GET  /api/filvisning/status                     | Filvisningsstatus                                     |
 * | POST /api/intern/forhandsvisning                | { tekst, bilder } (bare hovednøkkelen)                |
 * | POST /api/okter/:id/filer/tabell                | Tabellsammendrag                                      |
 * | POST /api/okter/:id/filer/figur/forhandsvis     | Figurforhandsvisning                                  |
 * | POST /api/okter/:id/filer/figur/lagre           | Figurlagring                                          |
 * | POST /api/okter/:id/filer/figur/eksport         | Eksportsvar                                           |
 * | POST /api/intern/figur                          | { tekst, bilder, feil? } (bare hovednøkkelen)         |
 */
import fs from "node:fs";
import path from "node:path";
import type { Okt } from "../okter.js";
import type { Rute, Ruteforesporsel, Rutehjelp } from "../rutekontekst.js";
import { iSkrivebordsapp, sporApp } from "../skrivebord/kanal.js";
import { kommandoKjorer } from "../agent/kommandogrupper.js";
import { hentDisposisjon } from "./disposisjon.js";
import { endelse, kanApnes } from "./filtyper.js";
import { Forhandsfeil, FORHANDSFEIL, forhandsvisForAgent, lagForhandsvisning, planleggRydding, standardSider, stoppForhandsvisninger, tilForhandsvisning, tolkSider } from "./forhandsvis.js";
import { MAKS_INN, buffermappe, finnSoffice, merkBrukt } from "./konvertering.js";
import { MAKS_STIER, MAKS_STILENGDE, finnRot, mappeinnhold, slaOpp, type Oppslagsvalg, type Rot } from "./oppslag.js";
import { rastreringVirker } from "./rastrer.js";
import {
  FEILTEKST,
  Filtilgangsfeil,
  UTVIKLINGSNOKKEL,
  apneTrygt,
  erBufferkrav,
  filfeilsvar,
  kortHash,
  lagSigner,
  rensRelativ,
  sendFil,
  type Apnetfil,
  type Signer,
} from "./tilgang.js";
import type { Filfeil, Filinfo, Filvisningsstatus, Forhandsvisningshendelse, Oppslagssvar } from "./typer.js";
import { figurruter, type Figurgodkjenning } from "../figur/ruter.js";
import { figurerVirker } from "../figur/jobb.js";

export interface Filvisningskontekst {
  /** Økten, også den i minnet mens agenten jobber (`aktive.get(id)?.okt ?? hentOkt(id)` i server.ts). */
  hentOkt(id: string): Okt | undefined;
  /** Arbeidsmappen til turen som går i økten, eller undefined når ingen tur går (2.10, den interne ruta). */
  aktivArbeidsmappe(oktId: string): string | undefined;
  /** De første 16 hex-tegnene av sha256 for hver øktnøkkel som finnes nå. En adresse med annen `k` gjelder ikke. */
  gyldigeNokkelhasher(): Set<string>;
  /** Om nøkkelen i x-leiv-token er hovednøkkelen (da er `k = "utv"`). */
  erHovednokkel(oppgitt: string | undefined): boolean;
  /** `--utvikling`: forespørsler uten nøkkel godtas, og `k = "utv"` gjelder. */
  utvikling: boolean;
  /** Sender en hendelse til alle som lytter på GET /api/hendelser. */
  sendHendelse(data: unknown): void;
  /** Visningstjeneren, når den kjører. */
  visning?(): { port: number } | null;
  /** Godkjenningen for `lag_figur` fra MCP (POST /api/intern/figur), i turen som går i økten. */
  godkjennFigur?: Figurgodkjenning;
}

export interface Filvisningsruter {
  /** /api/okter/:id/filer/*, /api/filvisning/* og POST /api/intern/forhandsvisning. Etter tokenkontrollen. */
  rute: Rute;
  /** GET|HEAD /api/fil/<signatur>/<navn>. Etter vertssjekken, før tokenkontrollen. `kropp` er alltid {}. */
  filrute: Rute;
  /** Om forespørselen hører til `rute` (server.ts sender den hit før de andre øktrutene). */
  gjelder(del: string[]): boolean;
  /** Kalles når serveren stopper (køen for konvertering, barneprosesser). */
  stopp(): Promise<void>;
  /** Signereren for filruta og visningstjeneren (samme hemmelighet). */
  signer: Signer;
}

/** Rutene som går gjennom `rute`: metode og stien etter /api, med «:id» for økten. */
export const FILVISNINGSRUTER = [
  "POST /okter/:id/filer/oppslag",
  "POST /okter/:id/filer/forhandsvisning",
  "GET /okter/:id/filer/disposisjon",
  "GET /okter/:id/filer/mappe",
  "POST /okter/:id/filer/apne",
  "GET /filvisning/status",
  "POST /intern/forhandsvisning",
  "POST /okter/:id/filer/tabell",
  "POST /okter/:id/filer/figur/forhandsvis",
  "POST /okter/:id/filer/figur/lagre",
  "POST /okter/:id/filer/figur/eksport",
  "POST /intern/figur",
] as const;

/** Tekstene i svarene fra rutene. */
export const RUTETEKST = {
  fantIkkeOkt: "Fant ikke samtalen.",
  fantIkkeMappe: "Mappen hører ikke til samtalen.",
  lenkeUtlopt: "Lenken er utløpt.",
  ugyldigOpprinnelse: "Ugyldig opprinnelse.",
  metode: "Metoden støttes ikke.",
  stierListe: `«stier» må være en liste med 1–${MAKS_STIER} stier.`,
  stiForLang: `En sti kan ha høyst ${MAKS_STILENGDE} tegn.`,
  manglerSti: "Mangler «sti».",
  ugyldigeSider: "«sider» må være «alle», «ingen» eller for eksempel «1-7».",
  bareForhandsvisning: "Bare presentasjoner, dokumenter og PDF-er kan forhåndsvises.",
  barePptx: "Disposisjonen finnes bare for PowerPoint-filer (pptx).",
  forStor: "Filen er for stor (over 100 MB).",
  ugyldigHandling: "«handling» må være «apne» eller «vis-i-mappe».",
  kanIkkeApnes: "Denne filtypen åpnes ikke fra Leiv. Bruk «Vis i mappe».",
  bareIAppen: "Finnes bare i skrivebordsappen.",
  appenSvarteIkke: "Skrivebordsappen svarte ikke.",
  kunneIkkeApne: "Kunne ikke åpne filen.",
  kommandoKjorer: "Agenten kjører en kommando. Vent til den er ferdig, og trykk «Åpne» igjen.",
  bufferFinnesIkke: "Forhåndsvisningen er fjernet.",
} as const;

/** Stien etter /api med «:id» i stedet for økt-id-en, så den kan slås opp i FILVISNINGSRUTER. */
function mal(del: string[]): string {
  const d = del.slice(1);
  if (d[0] === "okter" && d.length >= 2) d[1] = ":id";
  return "/" + d.join("/");
}

const tekst = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

export function monterFilvisning(ctx: Filvisningskontekst): Filvisningsruter {
  const signer = lagSigner();
  // Hurtigbufferen ryddes ved oppstart, og rastreringen sjekkes én gang (svaret brukes i status og forhåndsvisninger).
  planleggRydding(5_000);
  void rastreringVirker();

  const gjelder = (del: string[]) =>
    (del[1] === "okter" && Boolean(del[2]) && del[3] === "filer") ||
    del[1] === "filvisning" ||
    (del[1] === "intern" && (del[2] === "forhandsvisning" || del[2] === "figur"));

  /** Nøkkelhashen adressene bindes til: øktnøkkelen som ba om oppslaget, eller «utv» (hovednøkkelen, utviklingsmodus). */
  const nokkelFor = (f: Ruteforesporsel): string | null => {
    const t = f.req.headers["x-leiv-token"];
    const oppgitt = typeof t === "string" ? t : undefined;
    if (oppgitt && ctx.erHovednokkel(oppgitt)) return UTVIKLINGSNOKKEL;
    if (oppgitt) {
      const hash = kortHash(oppgitt);
      if (ctx.gyldigeNokkelhasher().has(hash)) return hash;
    }
    return ctx.utvikling ? UTVIKLINGSNOKKEL : null;
  };

  const filfeil = (h: Rutehjelp, e: unknown) => {
    if (e instanceof Filtilgangsfeil) return h.json(e.status, { feil: e.message, kode: e.kode });
    throw e;
  };

  /** Roten fra `rot` (hash) eller gjeldende arbeidsmappe. Svarer 404 og gir undefined når den ikke finnes. */
  const rotFra = (okt: Okt, hash: string | undefined | null, h: Rutehjelp): Rot | undefined => {
    const rot = finnRot(okt, hash || undefined);
    if (!rot) h.json(404, { feil: RUTETEKST.fantIkkeMappe, kode: "finnes-ikke" });
    return rot;
  };

  /** Stien etter oppslaget (Filinfo.sti): relativ, uten «..», og ikke roten selv. */
  const relativSti = (sti: unknown): string | null => {
    const r = typeof sti === "string" && sti ? rensRelativ(sti) : null;
    return r && r !== "." ? r : null;
  };

  const status = async (): Promise<Filvisningsstatus> => {
    const vis = ctx.visning?.() ?? null;
    const [rastrering, figurer] = await Promise.all([rastreringVirker(), figurerVirker()]);
    return {
      libreoffice: Boolean(finnSoffice()),
      rastrering,
      visning: vis ? { port: vis.port, verter: ["vis.localhost", "localhost", "127.0.0.1"] } : null,
      figurer,
    };
  };
  const figur = figurruter({ signer, godkjenn: ctx.godkjennFigur, hentOkt: ctx.hentOkt, aktivArbeidsmappe: ctx.aktivArbeidsmappe });

  async function oppslag(okt: Okt, valg: Oppslagsvalg, kropp: Record<string, unknown>, h: Rutehjelp) {
    const stier = kropp.stier;
    if (!Array.isArray(stier) || stier.length < 1 || stier.length > MAKS_STIER || !stier.every((s) => typeof s === "string")) {
      return h.json(400, { feil: RUTETEKST.stierListe });
    }
    if (stier.some((s: string) => s.length > MAKS_STILENGDE)) return h.json(400, { feil: RUTETEKST.stiForLang });
    // Uten prototype: en fil som heter «constructor», «toString» eller «__proto__» skal også få svar.
    const filer: Record<string, Filinfo | Filfeil> = Object.create(null);
    for (const s of stier as string[]) if (!Object.hasOwn(filer, s)) filer[s] = slaOpp(okt, s, valg);
    const svar: Oppslagssvar = { filer };
    return h.json(200, svar);
  }

  async function forhandsvisning(f: Ruteforesporsel, okt: Okt, valg: Oppslagsvalg, h: Rutehjelp) {
    const sti = relativSti(f.kropp.sti);
    if (!sti) return h.json(400, { feil: RUTETEKST.manglerSti });
    const navn = path.posix.basename(sti);
    const standard = standardSider(navn);
    if (!standard) return h.json(415, { feil: RUTETEKST.bareForhandsvisning });
    const sider = tolkSider(tekst(f.kropp.sider) ?? standard);
    if (!sider) return h.json(400, { feil: RUTETEKST.ugyldigeSider });
    const rot = rotFra(okt, tekst(f.kropp.rot), h);
    if (!rot) return;
    const sse = h.sse() as (data: Forhandsvisningshendelse) => void;
    // Lukker klienten, sendes ingenting mer (jobben fortsetter likevel).
    let lukket = false;
    f.res.on("close", () => (lukket = true));
    const send = (data: Forhandsvisningshendelse) => {
      if (!lukket && !f.res.destroyed) sse(data);
    };
    const ferdig = () => {
      if (!f.res.writableEnded && !f.res.destroyed) f.res.end();
    };
    let apnet: Apnetfil;
    try {
      apnet = apneTrygt(rot.ekte, sti);
    } catch (e) {
      if (!(e instanceof Filtilgangsfeil)) throw e;
      send({ type: "feil", kode: e.kode, melding: e.message });
      return ferdig();
    }
    // Lukker klienten, fortsetter jobben: resultatet havner i hurtigbufferen.
    try {
      const r = await lagForhandsvisning(apnet, navn, sider, (antall, av) => send({ type: "fremdrift", ferdig: antall, av }));
      send({ type: "klar", forhandsvisning: tilForhandsvisning(r, navn, valg) });
    } catch (e) {
      const feil = e instanceof Forhandsfeil ? e : new Forhandsfeil("kunne-ikke", (e as Error).message);
      send({ type: "feil", kode: feil.kode, melding: feil.message });
    }
    ferdig();
  }

  async function disposisjon(f: Ruteforesporsel, okt: Okt, h: Rutehjelp) {
    const sti = relativSti(f.url.searchParams.get("sti"));
    if (!sti) return h.json(400, { feil: RUTETEKST.manglerSti });
    if (endelse(sti) !== "pptx") return h.json(415, { feil: RUTETEKST.barePptx });
    const rot = rotFra(okt, f.url.searchParams.get("rot"), h);
    if (!rot) return;
    let apnet: Apnetfil;
    try {
      apnet = apneTrygt(rot.ekte, sti);
    } catch (e) {
      return filfeil(h, e);
    }
    let data: Buffer;
    try {
      if (apnet.st.size > MAKS_INN) return h.json(413, { feil: RUTETEKST.forStor });
      data = Buffer.alloc(apnet.st.size);
      fs.readSync(apnet.fd, data, 0, data.length, 0);
    } finally {
      fs.closeSync(apnet.fd);
    }
    try {
      return h.json(200, await hentDisposisjon(data));
    } catch (e) {
      return h.json(422, { feil: (e as Error).message });
    }
  }

  async function apne(f: Ruteforesporsel, okt: Okt, h: Rutehjelp) {
    const sti = relativSti(f.kropp.sti);
    if (!sti) return h.json(400, { feil: RUTETEKST.manglerSti, kode: "ugyldig" });
    const handling = f.kropp.handling;
    if (handling !== "apne" && handling !== "vis-i-mappe") return h.json(400, { feil: RUTETEKST.ugyldigHandling, kode: "ugyldig" });
    const rot = rotFra(okt, tekst(f.kropp.rot), h);
    if (!rot) return;
    if (!iSkrivebordsapp()) return h.json(501, { feil: RUTETEKST.bareIAppen, kode: "bare-i-appen" });
    let apnet: Apnetfil;
    try {
      apnet = apneTrygt(rot.ekte, sti);
    } catch (e) {
      return filfeil(h, e);
    }
    fs.closeSync(apnet.fd);
    if (handling === "apne" && !kanApnes(apnet.ekte)) return h.json(403, { feil: RUTETEKST.kanIkkeApnes, kode: "kan-ikke-apnes" });
    // Mens en kommando fra agenten kjører, kan den endre filene i arbeidsmappen. «Åpne» venter derfor til den er ferdig,
    // så filen appen kontrollerer, er den samme som åpnes (src/agent/kommandogrupper.ts).
    if (handling === "apne" && kommandoKjorer()) return h.json(409, { feil: RUTETEKST.kommandoKjorer, kode: "kommando-kjorer" });
    const svar = await sporApp((id) => ({ type: "apne-fil", id, sti: apnet.ekte, handling }), "apne-fil-svar", 10_000);
    if (!svar) return h.json(502, { feil: RUTETEKST.appenSvarteIkke });
    if (!svar.ok) return h.json(502, { feil: svar.feil || RUTETEKST.kunneIkkeApne });
    return h.json(200, { ok: true });
  }

  async function intern(f: Ruteforesporsel, h: Rutehjelp) {
    const okt = ctx.hentOkt(tekst(f.kropp.okt) ?? "");
    if (!okt) return h.json(404, { feil: RUTETEKST.fantIkkeOkt });
    const sti = tekst(f.kropp.sti);
    if (!sti?.trim()) return h.json(400, { feil: RUTETEKST.manglerSti });
    const arbeidsmappe = ctx.aktivArbeidsmappe(okt.id) ?? okt.arbeidsmappe;
    try {
      return h.json(200, await forhandsvisForAgent(arbeidsmappe, sti, tekst(f.kropp.lysbilder)));
    } catch (e) {
      return h.json(400, { feil: (e as Error).message });
    }
  }

  const rute: Rute = async (f, h) => {
    const sti = mal(f.del);
    const kjente = FILVISNINGSRUTER.filter((r) => r.endsWith(` ${sti}`));
    if (!kjente.length) return h.json(404, { feil: `Ukjent adresse: ${f.metode} ${sti}` });
    if (!kjente.some((r) => r.startsWith(`${f.metode} `))) return h.json(405, { feil: RUTETEKST.metode });
    const r = `${f.metode} ${sti}`;
    if (r === "GET /filvisning/status") return h.json(200, await status());
    if (r === "POST /intern/forhandsvisning") return intern(f, h);
    if (r === "POST /intern/figur") return figur.intern(f, h);

    const okt = ctx.hentOkt(f.del[2]!);
    if (!okt) return h.json(404, { feil: RUTETEKST.fantIkkeOkt });
    const k = nokkelFor(f);
    if (!k) return h.json(401, { feil: "Mangler tilgang." });
    const valg: Oppslagsvalg = { oktId: okt.id, signer, k };
    switch (r) {
      case "POST /okter/:id/filer/oppslag":
        return oppslag(okt, valg, f.kropp, h);
      case "POST /okter/:id/filer/forhandsvisning":
        return forhandsvisning(f, okt, valg, h);
      case "GET /okter/:id/filer/disposisjon":
        return disposisjon(f, okt, h);
      case "GET /okter/:id/filer/mappe": {
        const rot = rotFra(okt, f.url.searchParams.get("rot"), h);
        if (!rot) return;
        try {
          return h.json(200, mappeinnhold(rot, f.url.searchParams.get("sti") ?? ""));
        } catch (e) {
          return filfeil(h, e);
        }
      }
      case "POST /okter/:id/filer/tabell":
      case "POST /okter/:id/filer/figur/forhandsvis":
      case "POST /okter/:id/filer/figur/lagre":
      case "POST /okter/:id/filer/figur/eksport": {
        const rot = rotFra(okt, tekst(f.kropp.rot), h);
        if (!rot) return;
        return figur.rute(r, f, okt, rot, valg, h);
      }
      case "POST /okter/:id/filer/apne":
        return apne(f, okt, h);
    }
    return h.json(404, { feil: `Ukjent adresse: ${r}` });
  };

  /** Navnet i Content-Disposition for en fil i hurtigbufferen: navnet sist i adressen når endelsen stemmer. */
  const buffernavn = (del: string[], n: string): string => {
    const fraAdresse = (del[3] ?? "").replace(/[\\/\0-\x1f]/g, "_").slice(0, 200);
    return fraAdresse && path.extname(fraAdresse).toLowerCase() === path.extname(n) ? fraAdresse : n;
  };

  /**
   * Røttene til en økt for filruta, mellomlagret i 2 sekunder: en side med mange bilder skal ikke lese samtalen fra disken
   * for hvert bilde. Bare mappene (og at økten finnes) huskes.
   */
  const oktbuffer = new Map<string, { tid: number; okt: Pick<Okt, "arbeidsmappe" | "tidligereMapper"> | undefined }>();
  const oktForFil = (id: string) => {
    const naa = Date.now();
    const lagret = oktbuffer.get(id);
    if (lagret && naa - lagret.tid < 2_000) return lagret.okt;
    const okt = ctx.hentOkt(id);
    if (oktbuffer.size > 100) oktbuffer.clear();
    const kopi = okt ? { arbeidsmappe: okt.arbeidsmappe, tidligereMapper: okt.tidligereMapper } : undefined;
    oktbuffer.set(id, { tid: naa, okt: kopi });
    return kopi;
  };

  const filrute: Rute = (f, h) => {
    void h;
    const { req, res } = f;
    if (f.metode !== "GET" && f.metode !== "HEAD") return filfeilsvar(res, 405, RUTETEKST.metode);
    const fraNettsted = req.headers["sec-fetch-site"];
    if (fraNettsted !== undefined && fraNettsted !== "same-origin" && fraNettsted !== "none") return filfeilsvar(res, 403, RUTETEKST.ugyldigOpprinnelse);
    const krav = signer.verifiser(f.del[2] ?? "");
    const nokkelGjelder = krav && (krav.k === UTVIKLINGSNOKKEL ? ctx.utvikling : ctx.gyldigeNokkelhasher().has(krav.k));
    if (!krav || !nokkelGjelder) return filfeilsvar(res, 403, RUTETEKST.lenkeUtlopt);
    const okt = oktForFil(krav.o);
    if (!okt) return filfeilsvar(res, 404, RUTETEKST.fantIkkeOkt);
    const lastNed = f.url.searchParams.get("last-ned") === "1";

    if (erBufferkrav(krav)) {
      const mappe = path.join(buffermappe(), krav.b);
      let fd: number;
      try {
        fd = fs.openSync(path.join(mappe, krav.n), fs.constants.O_RDONLY | (process.platform === "win32" ? 0 : fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK));
      } catch {
        return filfeilsvar(res, 404, RUTETEKST.bufferFinnesIkke);
      }
      const st = fs.fstatSync(fd);
      if (!st.isFile()) {
        fs.closeSync(fd);
        return filfeilsvar(res, 404, RUTETEKST.bufferFinnesIkke);
      }
      merkBrukt(mappe);
      return sendFil(req, res, { fd, st }, buffernavn(f.del, krav.n), lastNed);
    }

    const rot = finnRot(okt, krav.r);
    if (!rot) return filfeilsvar(res, 404, RUTETEKST.fantIkkeMappe);
    let apnet: Apnetfil;
    try {
      apnet = apneTrygt(rot.ekte, krav.s);
    } catch (e) {
      if (e instanceof Filtilgangsfeil) return filfeilsvar(res, e.status, FEILTEKST[e.kode]);
      throw e;
    }
    return sendFil(req, res, apnet, path.posix.basename(krav.s), lastNed);
  };

  return { rute, filrute, gjelder, stopp: async () => stoppForhandsvisninger(), signer };
}

export { FORHANDSFEIL };
