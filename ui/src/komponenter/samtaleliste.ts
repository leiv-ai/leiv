/* Ren logikk for samtalelisten i sidepanelet (App.tsx). Uten React, så testene kan lese den. */

/** Det sidepanelet trenger av en samtale. Serveren setter `planlagt` i /api/okter for kjøringer av planlagte oppgaver. */
export interface Samtalepunkt {
  id: string;
  planlagt?: { oppgaveId?: string };
}

/** Samtalen er laget av en planlagt oppgave. */
export const erPlanlagt = (o: Samtalepunkt): boolean => Boolean(o.planlagt);

/**
 * Den nyeste kjøringen av hver planlagte oppgave (listen fra serveren har den nyeste først). Er en eldre kjøring åpen,
 * står den også med, så brukeren ser hvor hen er.
 */
export function sisteKjoringer<T extends Samtalepunkt>(planlagte: readonly T[], valgtOkt?: string): T[] {
  const sett = new Set<string>();
  return planlagte.filter((o) => {
    const oppgave = o.planlagt?.oppgaveId ?? o.id;
    const ny = !sett.has(oppgave);
    sett.add(oppgave);
    return ny || o.id === valgtOkt;
  });
}
