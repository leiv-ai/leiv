<!--
Takk for bidraget! Les CONTRIBUTING.md først.
Gjelder pull requesten en sak, skriv «Closes #<nummer>» under «Hva og hvorfor». Da lukker GitHub saken når pull requesten
blir flettet. GitHub forstår bare engelske nøkkelord som Closes og Fixes, ikke «Lukker».
Ikke ta med personopplysninger, API-nøkler eller dokumenter fra arbeidsmappen, heller ikke i skjermbilder.
Sårbarheter meldes privat, se SECURITY.md.
-->

## Hva og hvorfor

-

## Slik er det testet

- [ ] `npm run sjekk`
- [ ] `npm test`
- [ ] `npm run bygg`
- [ ] Skjermbilder, hvis endringen synes i grensesnittet

## Innhold og språk

- [ ] Gjenbruk fra andre er dokumentert med opphav, lisens og eventuelle endringer, eller bidraget inneholder ingen ny gjenbruk.
- [ ] Ny tekst som brukeren ser, er på norsk og i klarspråk.
- [ ] Teksten er språkvasket med NB Borealis (`npm run sprakvask`), eller jeg ber vedlikeholderne gjøre det.
- [ ] Lovhenvisninger er kontrollert mot Lovdata (`leiv lov vis <lov> <paragraf>`).

## Sikkerhet

- [ ] Nye verktøy som endrer filer eller kjører kommandoer, går gjennom godkjenningen i «Spør først».
- [ ] Nye filstier går gjennom `trygSti`.
- [ ] Nye kall ut på nettet er beskrevet i `docs/personvern.md`.
