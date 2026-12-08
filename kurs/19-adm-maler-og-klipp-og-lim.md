---
id: 19-adm-maler-og-klipp-og-lim
tittel: Maler og klipp og lim
korttittel: Maler og klipp og lim
varighet: 25
niva: Viderekommen
mal: Du kan la Leiv fylle ut en mal og samle opplysninger fra mange filer, med kilde for hvert felt og hver rad.
---
# Maler og klipp og lim

Mye kontorarbeid går ut på å fylle ut maler og hente de samme opplysningene fra mange filer. Leiv gjør letingen. Du kontrollerer og bruker resultatet. Modulen bygger på «Brev, e-post og møtereferat» (modul 9). Personene, lagene og tallene i eksemplene er oppdiktet.

## Malen gir alle samme svar

Virksomheten har maler for svarbrev, vedtak og skjemaer. Da får alle samme svar, i samme form, uansett hvem som skriver.

Det som tar tid, er sjelden selve teksten. Det er å finne det som skal inn i hvert felt: navnet på søkeren, beløpet, satsen som gjelder i år og datoen for utbetaling. Opplysningene ligger spredt i søknader, regler og e-poster.

Her kan Leiv hjelpe. Leiv leser kildene, finner verdien til hvert felt og viser hvor den står. Du kontrollerer det Leiv fant.

## Slik fyller Leiv ut en mal

Ferdigheten «Fyll ut mal fra kildene» gir Leiv en fast arbeidsmåte:

1. Leiv leser malen og finner feltene, for eksempel plassholdere i klammer som [beløp].
2. For hvert felt leter Leiv i kildene og setter inn verdien.
3. Leiv lager en **kontrolliste** med én rad per felt: verdien, filen og avsnittet den står i.
4. Finner ikke Leiv grunnlag for et felt, står det «Mangler grunnlag». Leiv dikter aldri opp innhold.
5. Malen endres aldri. Utkastet lagres som en ny fil.

Du velger ferdigheten selv ved å skrive `/` først i feltet. Leiv kan også hente den selv. Da står det «Fulgte Fyll ut mal fra kildene» i verktøylinjen (modul 8).

Hanne Larsen er saksbehandler i Fjordvik kommune. I mappen Tilskudd 2026 har hun brevmalen, åtte søknader om aktivitetstilskudd og to filer med satser – én for 2025 og én for 2026. Hun skriver:

> Fyll ut mal-svarbrev-tilskudd.docx for soknad-03.md, med satsene for 2026. Lag svarbrevet og en kontrolliste med fil og avsnitt for hvert felt. Merk UTKAST.

Et utdrag av kontrollisten:

| Felt | Verdi | Kilde |
|---|---|---|
| [lag] | Strandvik speidergruppe | soknad-03.md, avsnitt 1 |
| [sats] | 150 | satser-2026.md, «Satser» |
| [beløp] | 8 700 | Regnet ut: 3 000 + 38 × 150 |
| [saksnummer] | Mangler grunnlag | Står ikke i noen av filene |

Speidergruppa regnet selv med fjorårets sats. Kontrollisten viser at Leiv brukte satsen for 2026. Saksnummeret henter Hanne fra arkivsystemet.

> **Gjør det nå:** Ta en mal du bruker ofte. Bytt ut alt som kan avsløre personer eller saker, og lagre den i arbeidsmappen. Skriv: «List feltene i malen, og si hvilken opplysning hvert felt trenger.» Fant Leiv alle feltene?

```snutt
19-adm-fyll-ut-malen
```

## Fra Leiv til Word

Leivs filverktøy lager tekstfiler, for eksempel `.txt` og `.md`. Før filen lagres, kommer kortet «Opprette …?», og «Vis» viser teksten (modul 3).

Virksomhetens mal i Word har logo, topptekst og faste stiler. Du fyller den ut selv:

1. Åpne malen i Word, og lagre en kopi med nytt navn.
2. Bytt ut hver plassholder med verdien fra kontrollisten.
3. Sjekk at ingen [klammer] står igjen.

Vil du heller kopiere hele teksten, åpner du utkastet i panelet Filer og velger «Kopier innhold» under ⋯. Knappen «Kopier» under svaret tar med formateringstegn. Ser du stjerner (**) eller # i Word, ber du Leiv om ren tekst uten formatering.

Ber du om en Word-fil, lager Leiv den med en kommando, for eksempel med Python. Da kommer kortet «Kjøre en kommando?». Det virker bare når verktøyet finnes på maskinen, og oppsettet kan bli annerledes enn i malen. Kontroller filen før du bruker den.

## Klipp og lim fra mange filer

Mye tid går med til å hente de samme opplysningene fra mange dokumenter: navn, beløp og status fra tjue søknader, eller frister fra ti avtaler. Det kan Leiv gjøre for deg.

Be om én tabell med faste kolonner, én rad per fil og en kolonne med kilden:

> Les søknadene i mappen soknader. Lag oversikt-soknader.csv med semikolon og kolonnene lag;kontaktperson;medlemmer_under_20;sokt_belop;kilde. Én rad per søknad. Skriv Mangler der søknaden ikke oppgir noe.

- **Kilde per rad** gjør at du kan sjekke hver rad mot filen.
- **«Mangler»** viser hva du må spørre om. Står det «rundt 30 medlemmer», skal Leiv ikke gjøre det om til et eksakt tall.
- **Semikolon** gjør at norsk Excel deler kolonnene riktig. Bruk «Data › Fra tekst/CSV» og velg UTF-8, så blir æ, ø og å riktige.

Du kan også åpne CSV-filen i panelet Filer og sortere og filtrere der. Ta stikkprøver: Sjekk tre tilfeldige rader mot søknadene.

Søknader inneholder ofte navn, e-post og andre personopplysninger. Bruk en lokal modell, eller en skymodell virksomheten har avtale for (modul 5).

```snutt
19-adm-mange-filer-en-tabell
```

## Før du bruker resultatet

| Kontroller | Hvorfor |
|---|---|
| Kontrollisten | Hvert felt skal ha en kilde du kan slå opp |
| «Mangler grunnlag» og «Mangler» | Det er dette du må finne ut selv |
| Satser og datoer | Leiv kan bruke feil fil når to filer ligner |
| Utregninger | Regn ut minst ett beløp selv |
| Malen | Den skal være uendret |

Skal du heller lage formler i Excel, finner du det i neste modul, «Excel 1: formler uten å dele dataene».

## Øvelse

Fyll ut en brevmal og lag en oversikt over åtte søknader. To feller er lagt inn med vilje.

```case
19-adm-svarbrev-fra-malen
```

## Sjekk deg selv
```quiz
[
  {"sporsmal": "Leiv har fylt ut en svarbrevmal. Feltet [saksnummer] står som «Mangler grunnlag». Hva gjør du?", "alternativer": ["Ber Leiv prøve igjen til feltet er fylt ut", "Henter saksnummeret selv, for eksempel fra arkivsystemet", "Sender brevet med feltet tomt"], "riktig": 1, "forklaring": "«Mangler grunnlag» betyr at ingen av kildene har opplysningen. Leiv skal ikke finne på et nummer som ser riktig ut. Du henter det selv."},
  {"sporsmal": "Mappen inneholder både satser-2025.md og satser-2026.md, og en søknad regner med fjorårets sats. Hvordan ser du hvilken sats Leiv brukte?", "alternativer": ["I kontrollisten, der hvert felt har fil og avsnitt", "Det kan du ikke se, så du må regne ut alt på nytt", "Leiv bruker alltid den nyeste filen, så du slipper å sjekke"], "riktig": 0, "forklaring": "Kontrollisten viser kilden for hvert felt. Står det satser-2025.md, har Leiv brukt feil fil."},
  {"sporsmal": "Hvorfor lagrer Leiv utkastet som en ny fil i stedet for å skrive i malen?", "alternativer": ["Fordi Leiv ikke kan lese Word-filer", "Fordi malen skal kunne brukes igjen uendret", "Fordi tekstfiler er sikrere enn Word-filer"], "riktig": 1, "forklaring": "Malen er den faste formen alle bruker. Leiv leser den, men endrer den aldri. Utkastet blir en ny fil som du kontrollerer."},
  {"sporsmal": "Leiv samler tjue søknader i én tabell. En søknad sier «rundt 30 medlemmer». Hva bør stå i kolonnen for medlemmer under 20 år?", "alternativer": ["30", "Mangler, og filnavnet står i kolonnen kilde", "Et anslag ut fra de andre lagene"], "riktig": 1, "forklaring": "«Rundt 30 medlemmer» sier ikke hvor mange som er under 20 år. Leiv skal skrive Mangler, så du vet hva du må spørre søkeren om."}
]
```
