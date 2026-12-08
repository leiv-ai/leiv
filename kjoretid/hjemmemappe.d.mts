export function hjemmemaske(valg?: { hjem?: string; plattform?: NodeJS.Platform; latin1?: boolean }): (tekst: string) => string;
export function skjulHjemmemappe(tekst: string): string;
export function feilForLogg(e: unknown): string;
