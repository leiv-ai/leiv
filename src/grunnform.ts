/**
 * Grunnformer for søk i norsk tekst (lovsøket). Bokmål og nynorsk, med og uten bøying, får samme grunnform, så «farlig»
 * finner «farleg» og «skolevei» finner «skolevegen». Reglene er generelle, ikke en ordliste per ord:
 *  - bøyingsendinger tas bort: -ane, -ene, -ar, -er, -en, -et, -a, -e, passiv -es og -ast (klages/klagast)
 *  - -leg og -eg blir -lig og -ig: farleg → farlig, særleg → særlig
 *  - veg blir vei, også sist i sammensatte ord: skoleveg → skolevei
 *  - -heit blir -het, -ande blir -ende og -laus blir -løs: gjeldande → gjeldende
 *  - j etter g og k foran e og a faller bort: følgjande → følgende, søkjar → søker
 *  - hv- blir kv-: hvit → kvit
 * Korte ord (under fire bokstaver) og tall beholdes som de er, bortsett fra veg → vei.
 */

/**
 * Bøyingsendinger, lengste først. Stammen som blir igjen, må ha minst tre bokstaver. Genitiv tas med der den ikke kan
 * forveksles med ordet selv («vedtakets», «elevenes», «behandlingens»), men ikke «-ens» ellers («konsekvens»).
 */
const ENDINGER = ["hetene", "heten", "heter", "heta", "erane", "arane", "arne", "erne", "enes", "anes", "ane", "ene", "ast", "are", "ere", "ets", "ar", "er", "en", "et", "es", "a", "e"];

/** -heit (nynorsk) er -het (bokmål). Endingene over tar den bøyde formen. */
const HEIT = /heit(?=(?:a|en|ene|ane|ar|er)?$)/;

function utenEnding(ord: string): string {
  if (ord.endsWith("ingens")) return ord.slice(0, -3);
  for (const e of ENDINGER) {
    if (!ord.endsWith(e) || ord.length - e.length < 3) continue;
    // «sikkerhet», «kvalitet» og «aktivitet» er ikke bøyd: -et hører til ordet.
    if (e === "et" && /(?:h|it)et$/.test(ord)) continue;
    const stamme = ord.slice(0, -e.length);
    // -het er en avledning, ikke en bøying: «sikkerheten» → «sikkerhet».
    return e.startsWith("het") ? `${stamme}het` : stamme;
  }
  return ord;
}

/** Grunnformen av et ord med små bokstaver (se toppen av filen). */
export function grunnform(ord: string): string {
  let o = ord.normalize("NFC");
  if (o.length < 4 || /\d/.test(o)) return o === "veg" ? "vei" : o;
  if (o.startsWith("hv")) o = `kv${o.slice(2)}`;
  // Nynorsk skriver ofte j etter g og k: «følgjande», «søkjar», «leggje». Ikke i «skj», som i «skjema».
  o = o.replace(/(?<=[^s])([gk])j(?=[ea])/g, "$1");
  o = o.replace(HEIT, "het");
  if (o.endsWith("ande") && o.length > 6) o = `${o.slice(0, -4)}ende`;
  const stamme = utenEnding(o);
  // Etter en bøyingsending kan én ending til stå igjen: «lærarar» → «lærar» → «lær» (som «lærere» → «lær»), og
  // «skjemaet» → «skjema» → «skjem» (som «skjema» → «skjem»).
  const igjen = stamme !== o && !stamme.endsWith("het") ? /(?:ar|er|a|e)$/.exec(stamme) : null;
  o = igjen && stamme.length - igjen[0].length >= 3 ? stamme.slice(0, -igjen[0].length) : stamme;
  if (o.endsWith("veg")) o = `${o.slice(0, -3)}vei`;
  else if (o.length >= 5) o = o.replace(/eg(het)?$/, "ig$1");
  if (o.endsWith("laus") && o.length >= 6) o = `${o.slice(0, -4)}løs`;
  return o;
}

/** Ordene i en tekst med små bokstaver: bokstaver og tall, alt annet skiller. */
export function ordI(tekst: string): string[] {
  return tekst.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/**
 * Deler et sammensatt ord i to kjente ord («skoleskyss» → skole + skyss, «arbeidsgiver» → arbeid + giver). `kjent` sier om en
 * grunnform finnes i teksten det søkes i. Første del må ha minst fire bokstaver og andre minst tre, og en binde-s eller
 * binde-e mellom delene tas bort. Gir grunnformene til delene, eller null. Finnes flere delinger, velges den der den korteste
 * delen er lengst.
 */
export function delSammensatt(ord: string, kjent: (grunnform: string) => boolean): [string, string] | null {
  if (ord.length < 7 || /\d/.test(ord)) return null;
  let best: [string, string] | null = null;
  let bestLengde = 0;
  for (let i = 4; i <= ord.length - 3; i++) {
    const hode = ord.slice(i);
    const g2 = grunnform(hode);
    if (!kjent(g2)) continue;
    for (const forste of [ord.slice(0, i), ...(/[se]$/.test(ord.slice(0, i)) && i > 4 ? [ord.slice(0, i - 1)] : [])]) {
      const g1 = grunnform(forste);
      if (!kjent(g1)) continue;
      const lengde = Math.min(forste.length, hode.length);
      if (lengde > bestLengde) {
        best = [g1, g2];
        bestLengde = lengde;
      }
    }
  }
  return best;
}
