/*
 * «Hvert bilde vises stort én gang per samtale» på tvers av svarene (ettBilde.ts). Hvert svar (AgentTur) melder inn
 * tekstene sine og elementet sitt. Svarene ordnes etter plassen i dokumentet, og `forsteBilder` avgjør hvilke bilder
 * som vises stort. Alt skjer i layout-effekter, så endringen kommer før siden tegnes (ingen blinking).
 */
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { forsteBilder, perTekst } from "./ettBilde";

interface Post {
  el: RefObject<HTMLElement | null>;
  tekster: string[];
  sist: string;
  ved: (sett: Set<number>[]) => void;
}

const samtaler = new Map<string, Set<Post>>();

const signatur = (sett: Set<number>[]) => sett.map((s) => [...s].sort((a, b) => a - b).join(",")).join("|");

/** `sist` før et svar har fått beskjed første gang. Ingen signatur kan ha denne verdien. */
export const UMELDT = "\u0000";

/**
 * Tekstene i hvert svar (i samtalens rekkefølge) og signaturen hvert svar sist fikk. Gir de nye settene, eller null for
 * et svar der ingenting er endret. Et svar som ikke har fått beskjed før (`UMELDT`), får alltid beskjed, også når ingen
 * av bildene skal vises stort (signaturen ""). Ellers ville svaret beholdt sine egne bilder fra startverdien.
 */
export function nyeSett(tekstlister: readonly string[][], sist: readonly string[]): ({ sett: Set<number>[]; sig: string } | null)[] {
  const forste = forsteBilder(tekstlister.flat());
  let forskyvning = 0;
  return tekstlister.map((tekster, i) => {
    const sett = perTekst(forste, tekster.length, forskyvning);
    forskyvning += tekster.length;
    const sig = signatur(sett);
    return sig === sist[i] ? null : { sett, sig };
  });
}

function beregn(okt: string): void {
  const poster = [...(samtaler.get(okt) ?? [])].filter((p) => p.el.current?.isConnected);
  poster.sort((a, b) => {
    const ea = a.el.current!;
    const eb = b.el.current!;
    if (ea === eb) return 0;
    return ea.compareDocumentPosition(eb) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
  const nye = nyeSett(
    poster.map((p) => p.tekster),
    poster.map((p) => p.sist),
  );
  poster.forEach((p, i) => {
    const ny = nye[i];
    if (!ny) return;
    p.sist = ny.sig;
    p.ved(ny.sett);
  });
}

/**
 * Bildene som skal vises stort i hver av tekstene i ett svar (indeksene er `data-nr`). Før svaret er meldt inn, gjelder
 * bare svarets egne tekster.
 */
export function useForsteBilder(okt: string | undefined, tekster: string[], el: RefObject<HTMLElement | null>): Set<number>[] {
  const nokkel = tekster.join("\u0001");
  const [sett, settSett] = useState<Set<number>[]>(() => perTekst(forsteBilder(tekster), tekster.length));
  const post = useRef<Post | null>(null);

  useLayoutEffect(() => {
    const id = okt ?? "";
    const p: Post = { el, tekster: nokkel ? nokkel.split("\u0001") : [], sist: UMELDT, ved: settSett };
    post.current = p;
    let liste = samtaler.get(id);
    if (!liste) samtaler.set(id, (liste = new Set()));
    liste.add(p);
    beregn(id);
    return () => {
      liste.delete(p);
      if (!liste.size) samtaler.delete(id);
      else beregn(id);
    };
    // Tekstene oppdateres i effekten under, uten å melde svaret ut og inn igjen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [okt, el]);

  useLayoutEffect(() => {
    const p = post.current;
    if (!p) return;
    const nye = nokkel ? nokkel.split("\u0001") : [];
    if (nye.join("\u0001") === p.tekster.join("\u0001")) return;
    p.tekster = nye;
    beregn(okt ?? "");
  }, [nokkel, okt]);

  // Har antallet tekster endret seg før effekten har kjørt, gjelder svarets egne tekster til den har kjørt.
  return sett.length === tekster.length ? sett : perTekst(forsteBilder(tekster), tekster.length);
}
