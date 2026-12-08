---
id: 11-koding-og-automatisering
tittel: Koding og automatisering
korttittel: Koding og automatisering
varighet: 25
niva: Viderekommen
mal: Du kan la Leiv skrive og kjøre små skript trygt i arbeidsmappen, bruke «Full tilgang» bare i en kopi, og kontrollere resultatet.
---
# Koding og automatisering

Denne modulen er valgfri. Trenger du ikke skript i jobben, kan du hoppe over den og gå videre til neste modul.

Du trenger ikke kunne programmere for å ha nytte av kode. Leiv kan skrive et lite skript, kjøre det og forklare det på norsk. Din oppgave er å si hva du vil ha, lese det Leiv vil kjøre, og kontrollere resultatet. Personene og stedene i eksemplene er oppdiktet.

## Når lønner det seg med kode?

Et skript er en liten fil med instruksjoner som maskinen følger, trinn for trinn. Det lønner seg når:

| Når | Eksempel |
|---|---|
| Noe skal gjøres mange ganger | Slå sammen tolv månedsfiler, eller gi nytt navn til 200 skannede filer |
| Tall skal regnes på | Gjennomsnitt per gruppe, eller en figur til rapporten |
| Noe skal kontrolleres | Finne dubletter eller tomme felt i en deltakerliste |
| Oppgaven kommer igjen | Månedsrapporten du lager av de samme filene hver gang |

Fatima Ali er økonomirådgiver i Fjordvik kommune. Hun har tolv CSV-filer med fakturaer, én per måned, og trenger én oversikt per leverandør. For hånd tar det en dag. Et skript gjør det på sekunder, og hun kan bruke det igjen neste år. Ingrid Haugen, ph.d.-kandidat ved Nordlys universitet, vil ha gjennomsnittlig søvn per aldersgruppe fra spørreskjemaet sitt. Med et skript kan hun regne alt på nytt når nye svar kommer inn.

Til slike oppgaver har Leiv ferdigheten «Programmering og automatisering» (se «Prosjekter og ferdigheter»). Den sier at Leiv skal lese før den endrer, lage en plan, endre i små trinn, teste og forklare på norsk.

Har du tatt «Excel 2: rydde, sortere og analysere», «Økonomi 1: budsjettoppfølging og avvik» eller «Økonomi 2: prognose og notat til leder» i retningen «Administrativt arbeid», kan du følge dem opp med et skript. Da gjøres den samme ryddingen eller utregningen likt hver måned.

> **Gjør det nå:** Tenk på en oppgave du gjør hver måned med de samme filene. Skriv den ned i én setning. Den er en god kandidat for et skript.

## Slik skriver og kjører Leiv kode

Leiv skriver og kjører kode med sine egne verktøy. Du trenger ikke noe eget kodeprogram. Det holder med en modell som kan bruke verktøy, enten med en API-nøkkel eller en lokal modell:

| Modell | Hva du får |
|---|---|
| Med en API-nøkkel, for eksempel «Claude Sonnet 5.5» under «Anthropic API» | Raske og grundige svar. Du betaler per bruk hos leverandøren, og filene Leiv leser, sendes dit |
| En lokal modell, for eksempel i Ollama | Teksten og filene blir på maskinen din. Den svarer ofte tregere, og små modeller gjør oftere feil i kode |

API-nøkkelen legger du inn under Innstillinger › «Kontoer». Lokale modeller legger du til under Innstillinger › «KI-modeller». I modellvelgeren kan du også endre «Styrke» hvis modellen støtter det (se «Modeller og styrke»).

Leiv bruker to verktøy til kode: «Endre filer» lagrer skriptet i arbeidsmappen, og «Kjøre kommandoer» starter det. I «Spør først» spør Leiv før hver fil som lagres eller endres, og før hver kommando. Det er den tryggeste måten å jobbe på.

> **Mac eller Windows?** Kommandoer virker foreløpig bare på Mac. På Windows og Linux kan Leiv lese og lage filer, men ikke kjøre skript eller git. Bruk da `les_tabell` eller et regneark (se «Har du ikke Python?»). Git og «Full tilgang» med kommandoer gjelder også bare på Mac.

**Skal Leiv jobbe uten å spørre,** må du slå på «Full tilgang» (se «Filer, mapper og godkjenning»). Da lager og endrer Leiv filer og kjører kommandoer uten kort, med noen unntak: Leiv spør fortsatt før kommandoer som rører passord eller nøkler, og før innhold med fødselsnummer sendes til en skymodell. Verktøylinjen viser fortsatt hva Leiv har gjort. Gjør det derfor slik:

1. Lag en kopi av mappen, for eksempel `analyse-kopi`, og velg kopien som arbeidsmappe.
2. Be Leiv lagre en versjon med git før du slår på full tilgang (se under).
3. Åpne [+] › «Full tilgang» og trykk «Gi full tilgang». Et rødt merke i feltet viser at full tilgang er på.
4. Når du er ferdig, klikker du på det røde merket. Sjekk at samtalen er tilbake i «Spør først».

Ingrid bruker «Full tilgang» til å rette analyseskriptet sitt, men bare i en kopi av analysemappen. Originalen ligger urørt.

**Sperren for fødselsnummer gjelder fortsatt.** Med en skymodell ser Leiv etter fødselsnummer og D-nummer i det filene og kommandoene sender tilbake til modellen, også med «Full tilgang». Navn og andre personopplysninger kjenner Leiv ikke igjen (se «Personvern, sikkerhet og modellvalg»). Bruk derfor bare filer du har lov til å sende til leverandøren, eller en lokal modell.

> **Tips:** Er du ny med kode, beholder du «Spør først» og leser kortene underveis.

```snutt
11-trygg-koding
```

## Les kommandoen før du tillater den

En kommando er en kort tekstlinje som starter et program, for eksempel `python3 oppsummer.py`. Vil Leiv kjøre en kommando i «Spør først», kommer kortet «Kjøre en kommando?». Trykk «Vis», så ser du kommandoen. Still deg tre spørsmål før du trykker «Tillat»:

1. **Henger den sammen med oppdraget?** Ba du om en oppsummering, skal Leiv ikke slette eller flytte noe.
2. **Endrer eller sletter den noe?** Ord som `rm` (slette), `mv` (flytte), `install` (installere) og `sudo` (som administrator) er tegn på at kommandoen vil endre noe. Er du usikker, trykker du «Avslå» og spør hva kommandoen gjør.
3. **Hvor virker den?** Kommandoer kjører i arbeidsmappen. Leiv stenger dem ute fra resten av maskinen og fra nettet, men de kan endre og slette alt i arbeidsmappen.

«Tillat alltid i denne samtalen» gjelder bare akkurat den samme kommandoen. En ny kommando kommer som et nytt kort. For kommandoer som leser og viser filer, som `ls`, `cat` og `grep`, lagres valget med en gang. For andre kommandoer, som `python3 oppsummer.py`, viser Leiv en advarsel første gang du velger det i en samtale. Etter det lagres valget uten ny advarsel, men noen kommandoer gir advarselen hver gang. Det gjelder for eksempel lange kommandoer, kommandoer som kan bruke steder med passord eller nøkler, og kommandoer med tegn eller mellomrom som er vanskelige å se. Da står det i advarselen hvorfor. Agenten kan endre skriptet, så den samme kommandoen kan gjøre noe annet neste gang uten at Leiv spør. Velg det bare når du stoler på det agenten jobber med. Du fjerner valget i Kontekst-panelet.

Trenger du ikke kommandoer, slår du av «Kommandoer» under «Verktøy» i skrivefeltet. Da kan Leiv fortsatt lese og skrive filer.

> **Gjør det nå:** Skal Leiv bare lese og oppsummere i dag? Slå av «Kommandoer» før du sender oppdraget.

## En trygg arbeidsflyt

Samme rekkefølge virker for de fleste skript:

1. **Be om en plan først:** «Vis planen før du skriver kode.»
2. **Be om skriptet i en egen fil,** for eksempel `slaa_sammen.py`. Da kan du lese det og bruke det igjen.
3. **Prøv på et lite utvalg først,** for eksempel én måned i stedet for tolv.
4. **Be om resultatet i en ny fil:** «Ikke endre originalfilene.»
5. **Be om en forklaring** på norsk, i noen korte punkter.

Fatimas oppdrag kan se slik ut: «Lag et skript som slår sammen de tolv CSV-filene i mappen fakturaer-2026 og summerer beløpene per leverandør. Vis planen først. Prøv på januar.csv før du kjører alle. Lagre resultatet i sammendrag.csv. Ikke endre originalfilene.»

**Git tar vare på versjonene dine.** Git er et program som lagrer en versjon av filene i en mappe hver gang du ber om det. Da ser du hva som er endret, og du kan gå tilbake. Be Leiv om dette før skriptet endres: «Sjekk om git finnes. Sett opp git i denne mappen og lagre en versjon før du endrer noe.» Gikk en endring galt, skriver du: «Gå tilbake til versjonen før endringen.»

Git fungerer bare på Mac og må være installert (se «Det som må finnes på maskinen»). Koblingen «GitHub» (se «Koblinger og planlagte oppgaver») trengs bare hvis du skal jobbe med repoer på GitHub.

> **Tips:** Legg aldri passord, nøkler eller personopplysninger i git. Det som er lagret i git, er vanskelig å fjerne helt.

```snutt
11-tolv-filer-ett-skript
```

## Kontroller resultatet

Et skript som kjører uten feil, kan likevel regne feil, for eksempel hvis en kolonne blir lest feil. Kontroller før du bruker tallene:

- **Antall:** Stemmer antall filer og rader med det du ga Leiv? Be om at skriptet skriver ut antallet, for eksempel «Leste 12 filer, 1 846 rader».
- **Stikkprøve:** Regn ut minst én sum selv fra originalfilen, og sammenlign med resultatet.
- **Det som ble hoppet over:** Spør «Var det rader du ikke kunne lese, eller tomme felt?»
- **Kjør på nytt:** De samme filene skal gi det samme resultatet.

Be Leiv lage en kort LESMEG ved skriptet: hva det gjør, hvordan du kjører det, og hvordan du sjekker resultatet. Da kan du eller en kollega gjøre det samme om et år.

> **Gjør det nå:** Bestem hvilken sum du vil kontrollere før du ber om skriptet. Åpne filen i et regneark, filtrer på én verdi, for eksempel én leverandør, og noter summen.

## Det som må finnes på maskinen

Leiv kjører skriptene på Macen din i en sandkasse. Der kan kommandoene bare starte programmer fra faste steder på maskinen. Dette virker:

- Python og git fra Apples utviklerverktøy (Command Line Tools).
- Python og git fra Homebrew, både på en Mac med Apple-brikke (M1 eller nyere) og på en Mac med Intel-brikke.
- Python fra python.org.

R fra CRAN og Anaconda kan Leiv ikke starte ennå, selv om de er installert. Python-pakker som ligger i hjemmemappen din, for eksempel fordi de er installert med `pip install --user`, kan skriptene ikke bruke.

- **Har du ikke Python?** Leiv kan lese en CSV- eller Excel-fil med verktøyet `les_tabell` og telle eller summere per gruppe uten Python. Det virker også på Windows. I verktøylinjen står det da «Leste tabellen …». Øvelsen kan du også gjøre i et regneark: Åpne de tre oppdiktede listene, filtrer på «Skolestart» og tell unike e-postadresser. Kontroller resultatet selv.
- **Leiv kan ikke installere pakker.** Kommandoene har ikke nett og kan bare skrive i arbeidsmappen, så `pip install` og `brew install` feiler. Viser kortet en slik kommando, trykker du «Avslå». Be om et skript som bare bruker det som følger med Python.
- **På en Mac** kan macOS spørre om du vil installere utviklerverktøy når Leiv sjekker Python eller git. Det er macOS som spør, ikke Leiv. Spør IT hvis du er usikker.

> **Gjør det nå:** Bruker du Mac, skriver du til Leiv: «Sjekk om Python finnes, og vis meg kommandoen før du kjører den.» Kommer kortet «Kjøre en kommando?», leser du det før du trykker «Tillat». Svaret kan for eksempel være «Python 3.9.6». På Windows ber du i stedet Leiv lese en CSV-fil med `les_tabell` og telle radene.

## Verktøy for utviklere

Programmerere bruker ofte egne kodeverktøy, for eksempel Claude Code fra Anthropic og Codex fra OpenAI. Du trenger dem ikke i kurset. Alt i modulen gjør du med Leivs egne verktøy.

## Øvelse

Start casen og be Leiv vise planen først. Godkjenn bare det du forstår. Skriptet krever Mac. På Windows ber du Leiv telle med `les_tabell` i stedet, eller du gjør øvelsen i et regneark. Før du leser fasiten, filtrer i de tre kildelistene på «Skolestart». Tell hver e-postadresse én gang, og sammenlign med `resultat/antall-per-verksted.csv` hvis skriptet ble kjørt.

```case
11-tre-lister-ett-skript
```

## Sjekk deg selv
```quiz
[
  {"sporsmal": "Ingrid vil at Leiv skal rette en feil i analyse.py og kjøre analysen flere ganger uten å spørre hver gang. Hva er tryggest?", "alternativer": ["Slå på «Full tilgang» i mappen med originalfilene", "Trykke «Tillat» på alle kortene uten å lese dem", "Kopiere mappen, velge kopien som arbeidsmappe og slå på «Full tilgang» der"], "riktig": 2, "forklaring": "Med «Full tilgang» endrer Leiv filer og kjører kommandoer uten å spørre. Derfor jobber du i en kopi, lagrer en versjon med git først, og slår av «Full tilgang» når du er ferdig. «Tillat alltid» for python3 analyse.py er heller ikke trygt her: Leiv endrer analyse.py, så kommandoen gjør noe annet neste gang."},
  {"sporsmal": "Du har bedt Leiv summere tall i en CSV-fil. Kortet «Kjøre en kommando?» viser «pip install pandas». Hva gjør du?", "alternativer": ["Trykker «Avslå» og ber om et skript som bare bruker det som følger med Python", "Trykker «Tillat», det er bare en kommando", "Slår på «Full tilgang», så slipper du flere kort"], "riktig": 0, "forklaring": "Leiv kan ikke installere pakker. Kommandoene har ikke nett og kan bare skrive i arbeidsmappen. Et skript som bare bruker det som følger med Python, gjør som regel samme nytten."},
  {"sporsmal": "Leiv har endret analyse.py, og tabellen ser feil ut. Før endringen lagret Leiv en versjon med git. Hva gjør du?", "alternativer": ["Retter koden selv, linje for linje", "Ber Leiv gå tilbake til versjonen før endringen og kjøre analysen på nytt", "Sletter mappen og begynner på nytt"], "riktig": 1, "forklaring": "Det er derfor du lagrer en versjon før endringer: Med git ser du hva som er endret, og du kan gå tilbake uten å miste noe."},
  {"sporsmal": "Skriptet melder «Leste 12 filer, 1 846 rader. Skrev sammendrag.csv». Hvordan vet Fatima at summene er riktige?", "alternativer": ["Det vet hun, siden skriptet kjørte uten feil", "Hun ber Leiv bekrefte at koden er riktig", "Hun regner ut summen for én leverandør selv fra originalfilene og sammenligner med sammendraget"], "riktig": 2, "forklaring": "Et skript kan kjøre uten feil og likevel regne feil, for eksempel hvis en kolonne blir lest feil. En stikkprøve mot originalen avslører det. Leivs egen bekreftelse er ingen kontroll."}
]
```
