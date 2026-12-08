/* Ren logikk for treff i Lovsøk (sider/Lovsok.tsx): hvilken lov og paragraf et treff åpner. Uten React, så testene kan
   lese den. */

/**
 * Entydig id for loven. Serveren gir `lovnokkel`, som skiller to lover med samme refid, for eksempel
 * Grunnloven på bokmål og nynorsk («lov/1814-05-17#Grunnloven (bokmål) – Grl.»). Den sendes som `lov` når den finnes.
 * Ellers: refid fra Lovdata-lenken («lov/1999-05-21-30»). Fulle titler som «Lov om …» slås ikke alltid opp riktig.
 * Lenken er «https://lovdata.no/<refid>/<paragraf-id>», også for artikler («…/emkn/a10», «…/gdpr/a6»).
 */
export function lovId(t: { lenke: string; lov: string; id?: string; lovnokkel?: string }): string {
  if (t.lovnokkel) return t.lovnokkel;
  const sti = /^https?:\/\/lovdata\.no\/(.+)$/.exec(t.lenke)?.[1];
  if (!sti) return t.lov;
  // En id som står flere ganger i loven, har «~2», «~3» … (se paragrafId i src/lovdata.ts). Lenken har ikke det.
  const del = (t.id ?? "").replace(/\s+/g, "").replace(/~\d+$/, "");
  let refid: string | undefined;
  if (del && sti.endsWith(`/${del}`)) refid = sti.slice(0, -del.length - 1);
  else refid = /^(.+)\/§[^/]*$/.exec(sti)?.[1] ?? /^((?:lov|forskrift)\/\d{4}-\d{2}-\d{2}-\d+)\//.exec(sti)?.[1];
  if (!refid) return t.lov;
  try {
    return decodeURIComponent(refid);
  } catch {
    return refid;
  }
}

/** Paragrafen som sendes til /api/lov/paragraf: rå id når serveren gir den (uendret, også med «~2»), ellers visningsformen. */
export const paragrafId = (t: { paragraf: string; id?: string }): string => t.id || t.paragraf;

/**
 * Entydig nøkkel for et treff i listen (React-nøkkel og feilen under treffet). Lenken alene er ikke nok: Grunnloven på
 * bokmål og nynorsk har samme lenke.
 */
export const treffNokkel = (t: { lenke: string; lov: string; paragraf: string; id?: string; lovnokkel?: string }): string => `${lovId(t)}|${paragrafId(t)}`;
