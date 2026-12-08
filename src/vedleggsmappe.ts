export const VELG_VEDLEGG_PA_NYTT = "Arbeidsmappen er byttet. Legg ved filene på nytt før du sender meldingen.";
export const SKJERMET_NYTT_FORSOK = "Du valgte å holde denne meldingen på maskinen. Skriv en ny melding og velg selv hvilke filer du vil dele.";

/** Relative vedleggsstier gjelder mappen der meldingen ble sendt. Eldre meldinger mangler denne opplysningen. */
export function maVelgeVedleggPaNytt(
  melding: { vedlegg?: readonly unknown[]; vedleggsmappe?: string } | undefined,
  okt: { arbeidsmappe: string; tidligereMapper?: readonly string[] },
): boolean {
  if (!melding?.vedlegg?.length) return false;
  return melding.vedleggsmappe === undefined ? Boolean(okt.tidligereMapper?.length) : melding.vedleggsmappe !== okt.arbeidsmappe;
}
