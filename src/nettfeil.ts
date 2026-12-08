/**
 * Hva slags nettfeil en nedlasting fikk, ut fra feilkjeden fra fetch (undici legger den egentlige feilen i `cause`).
 * Brukes for norske feilmeldinger i stedet for «fetch failed» (Lovdata og Python for Leiv).
 */

const TLS_FEIL = /CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_(GET|VERIFY)|DEPTH_ZERO|HOSTNAME|ALTNAME/i;

/**
 * - `tidsavbrudd`: tidsgrensen gikk ut.
 * - `sertifikat`: forbindelsen kunne ikke kontrolleres (TLS). Det skjer ofte på nett med egen proxy, for eksempel på jobben.
 * - `nett`: ingen kontakt i det hele tatt.
 */
export type Nettfeilart = "tidsavbrudd" | "sertifikat" | "nett";

export function nettfeilart(e: unknown): Nettfeilart {
  const kjede: unknown[] = [];
  for (let x: unknown = e; x && typeof x === "object" && kjede.length < 4; x = (x as { cause?: unknown }).cause) kjede.push(x);
  const felt = (navn: "code" | "name" | "message") =>
    kjede.map((x) => (x as Record<string, unknown>)[navn]).filter((v): v is string => typeof v === "string");
  if (felt("name").some((n) => n === "TimeoutError") || felt("code").some((k) => k === "UND_ERR_HEADERS_TIMEOUT" || k === "UND_ERR_BODY_TIMEOUT")) {
    return "tidsavbrudd";
  }
  if (felt("code").some((k) => TLS_FEIL.test(k)) || felt("message").some((m) => /certificate|sertifikat|\bssl\b|\btls\b/i.test(m))) return "sertifikat";
  return "nett";
}

/** Full disk eller kvote brukt opp. */
export function erDiskFull(e: unknown): boolean {
  const kode = (e as NodeJS.ErrnoException | undefined)?.code;
  return kode === "ENOSPC" || kode === "EDQUOT";
}
