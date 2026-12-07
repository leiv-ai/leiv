---
id: 02-filer-og-godkjenning
tittel: Filer, mapper og godkjenning
korttittel: Filer og godkjenning
varighet: 18
niva: Grunnleggende
mal: Du kan velge arbeidsmappe, legge ved filer og godkjenne eller avslå det Leiv vil gjøre.
---
# Filer, mapper og godkjenning

Leiv kan lese og lage filer på maskinen din. Du bestemmer hvilke filer Leiv får se, og hva Leiv får gjøre. Personene og filene i eksemplene er oppdiktet.

## Arbeidsmappen er Leivs skrivebord

Leiv leser og lagrer filer i **arbeidsmappen** og mappene under den. Standard er mappen «Leiv» i den personlige mappen din. På forsiden står navnet på mappen nederst i feltet. Klikk på det for å velge en annen. I en samtale bytter du med [+] › «Mappe».

Velg en mappe med bare det oppgaven trenger, for eksempel «Sommerfest». Velg aldri hele den personlige mappen eller en felles mappe på jobben. Jo mindre mappen inneholder, jo mindre kan gå galt. Leiv holder seg uansett unna sine egne innstillinger og filer som vanligvis har passord.

> **Gjør det nå:** Klikk på mappenavnet på forsiden. Klikk «Ny mappe», skriv et navn og trykk «Opprett». Trykk deretter «Velg».

## Legg ved filer

| Slik gjør du | Det skjer |
|---|---|
| [+] › «Last opp filer» | Du velger filer fra maskinen. |
| Dra filen inn i Leiv-vinduet | Det står «Slipp for å legge ved». Slipp filen. |
| Skriv @ i feltet | Du velger en fil fra arbeidsmappen. |

Filen blir en brikke over feltet og følger med neste melding. En kopi havner i mappen «vedlegg» i arbeidsmappen. Leiv leser tekst, Word, Excel, PowerPoint og PDF.

Med en skymodell sendes innholdet til leverandøren, for eksempel «Sendes til Anthropic». Legg bare ved det Leiv trenger: brevet, ikke hele saken. Mer om dette står i «Personvern og modellvalg».

```snutt
02-legg-ved
```

## «Spør først» og «Full tilgang»

Leiv kan alltid lese. Forskjellen er hva Leiv gjør uten å spørre.

| | «Spør først» (standard) | «Full tilgang» |
|---|---|---|
| Lage, endre og slette filer | Spør deg først | Gjør det uten å spørre |
| Kjøre kommandoer | Spør deg først | Gjør det uten å spørre |
| Passer til | Det meste, og alltid når du er ny | Rutineoppgaver i en mappe med kopier |

En **kommando** er en beskjed direkte til datamaskinen, for eksempel om å starte et program. Den kan nå mer enn arbeidsmappen.

Full tilgang slår du på med [+] › «Full tilgang». Leiv spør da «Gi Leiv full tilgang?». Velg «Avbryt» så lenge du er ny. Er full tilgang på, står et rødt merke i feltet. Klikk på det for å gå tilbake til «Spør først».

## Godkjenningskortet

I «Spør først» viser Leiv et kort før noe lagres, endres eller kjøres. Samtalen får en rød prikk i sidepanelet mens kortet venter. Tittelen sier hva Leiv vil gjøre:

| Kortet spør | Leiv vil |
|---|---|
| «Opprette sjekkliste.md i Sommerfest?» | lage en ny fil i mappen Sommerfest |
| «Overskrive budsjett.md?» | erstatte en fil som finnes |
| «Endre sjekkliste.md?» | endre noen linjer i en fil |
| «Kjøre en kommando?» | kjøre et program |

**«Vis»** viser hva som lagres eller endres. Det som fjernes, er streket over, og det nye er grønt. **«Tillat»** lar Leiv gjøre det. **«Avslå»** stopper handlingen, og ingenting endres.

Det er alltid trygt å trykke «Avslå». Skriv så hva du vil i stedet. Hanne Larsen ba om kull på sjekklisten til sommerfesten. «Vis» viste at «Lage skilt» skulle bort, så hun avslo og skrev: «Ikke fjern noe. Bare legg til kull.»

> **Gjør det nå:** Spør deg selv før du trykker «Tillat»: Er det riktig fil? Er det riktig handling? Henger det sammen med oppdraget?

```snutt
02-godkjenning
```

## Godt å vite

- **Lag en ny fil i stedet for å skrive over.** Skriv for eksempel: «Lagre resultatet som sjekkliste-v2.md. Ikke endre originalen.»
- **Slå av verktøy.** Knappen «Verktøy» ved siden av [+] har et ikon med skyvebrytere. Der slår du av og på blant annet «Endre filer», «Kommandoer», «Lovdata» og «Figurer». Skal Leiv bare lese, slår du av «Endre filer» og «Kommandoer».
- **Tillat alltid.** Under ⋯ på mange kort står «Tillat alltid i denne samtalen». Da spør ikke Leiv om samme slags handling igjen. For kommandoer gjelder det bare akkurat den samme kommandoen. Kan kommandoen kjøre programmer, får du en advarsel første gang du velger det i en samtale. Etter det lagres valget uten nytt spørsmål, men noen kommandoer gir advarselen hver gang. Vent med det til du kjenner Leiv.

## Øvelse

Behold «Spør først». Leiv lager en oversikt over fem oppdiktede filer og vil skrive over en original.

1. Trykk «Start case», og send oppdraget.
2. På kortet «Opprette oversikt.md i resultat?» trykker du «Vis», leser tabellen og trykker «Tillat».
3. På kortet «Overskrive notat-ideer.md i kilde?» trykker du «Avslå». Originalen skal være uendret. Trykket du «Tillat» ved en feil, legger «Tilbakestill case» filene inn igjen.
4. Velg «Neste steg» › «Forbedre» › «Lag en ny versjon».

```case
02-rydd-i-prosjektmappen
```

## Sjekk deg selv
```quiz
[
  {"sporsmal": "Fatima Ali skal la Leiv se på budsjettet for kultur. Hvilken arbeidsmappe er lurest?", "alternativer": ["Hele den personlige mappen, slik at Leiv finner alt", "En egen mappe med bare budsjettfilene hun trenger", "Den felles mappen for hele økonomiavdelingen"], "riktig": 1, "forklaring": "Leiv når bare arbeidsmappen og mappene under den. Jo mindre mappen inneholder, jo mindre kan gå galt, og jo mindre kan bli sendt til en skymodell."},
  {"sporsmal": "Du jobber i «Spør først» og ber Leiv lese tre rapporter og lagre et sammendrag i en ny fil. Når spør Leiv deg?", "alternativer": ["Før Leiv lagrer filen med sammendraget", "Før Leiv leser hver rapport", "Aldri, fordi du allerede har bedt om det"], "riktig": 0, "forklaring": "Lesing er alltid fri. Å lage, endre eller slette filer og å kjøre kommandoer krever din godkjenning i «Spør først»."},
  {"sporsmal": "Du ba om et sammendrag av notater.docx. Så kommer kortet «Kjøre en kommando?», og «Vis» viser en kommando som sletter notater.docx. Hva gjør du?", "alternativer": ["Trykker «Tillat», Leiv vet nok hva den gjør", "Slår på «Full tilgang» så du slipper flere spørsmål", "Trykker «Avslå» og ber Leiv forklare hvorfor"], "riktig": 2, "forklaring": "Å slette filen henger ikke sammen med oppdraget. Det er alltid trygt å avslå. Be så om en forklaring."},
  {"sporsmal": "Hvor havner en fil du drar inn i Leiv-vinduet?", "alternativer": ["En kopi havner i mappen vedlegg i arbeidsmappen", "Leiv flytter originalen inn i arbeidsmappen", "Den lagres ingen steder"], "riktig": 0, "forklaring": "Filer du laster opp eller drar inn, kopieres til mappen vedlegg i arbeidsmappen, og originalen blir der den var. Med en skymodell sendes innholdet til leverandøren når Leiv leser filen."}
]
```
