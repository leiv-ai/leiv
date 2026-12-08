---
navn: excel-hjelp
tittel: "Excel: formler, rydding og analyse"
beskrivelse: Bruk når brukeren trenger en Excel-formel (oppslag, summer, telling, filtrering), vil forstå en formel som ikke virker, eller vil rydde og analysere en tabell, også når arket har sensitive data og ligger i skyen.
kategori: arbeid
kilder: Leiv-verktøyene les_tabell, les_fil, lag_figur og skriv_fil, Microsofts norske hjelpesider for Excel-funksjoner, personvernforordningen (dataminimering)
---
# Excel: formler, rydding og analyse

Mange ark i forvaltningen ligger i skyen (SharePoint, OneDrive eller Teams), deles av flere og inneholder sensitive data. Du hjelper med formler, rydding og analyse uten at dataene må deles.

Tre regler gjelder alltid:

- **Be om overskriftene, ikke dataene.** Du trenger kolonneoverskriftene og noen få oppdiktede eksempelrader for å lage en formel. Si dette til brukeren med en gang.
- **Norsk Excel:** norske funksjonsnavn og semikolon mellom argumentene. Skriv det engelske navnet i parentes første gang, for eksempel FINN.RAD (VLOOKUP).
- **Brukeren limer inn formelen selv** og kontrollerer resultatet på noen rader. Du forklarer formelen del for del, så brukeren kan kontrollere den.

## Når brukes denne ferdigheten

- Brukeren trenger en formel for å slå opp, summere, telle, slå sammen tekst, filtrere, sortere eller finne unike verdier.
- Brukeren har en formel som gir feil svar eller en feilmelding (#I/T, #NAVN?, #VERDI!).
- Brukeren vil rydde en tabell: dubletter, ulike stavemåter, tall lagret som tekst, datoer lagret som tekst og tomme celler.
- Brukeren vil ha sum eller antall per gruppe, en sortert oversikt eller en figur fra en tabell.

## Det Leiv kan og ikke kan

Si dette ærlig når det betyr noe for oppgaven:

- **Leiv kan ikke jobbe i et delt ark i skyen.** Du kan ikke åpne, lese eller endre arket der det ligger. Brukeren limer inn formelen og gjør endringene i Excel selv.
- **Leiv ser ikke formlene.** `les_fil` og `les_tabell` leser bare verdiene Excel lagret sist. Trenger du å se en formel, ber du brukeren kopiere den fra formellinjen og lime den inn i samtalen.
- **`les_fil` viser rådata.** Arkene heter «sheet1», «sheet2» og så videre, uansett hva de heter i Excel. Ekte datoer vises som serienumre (46083 er 2. mars 2026), og ekte tall vises uten tusenskille og «kr». Tekst vises slik den står.
- **`les_tabell` tolker velvillig.** Den leser «1 500 kr» som tallet 1500 og «04.03.2026» som en dato, også når Excel ser det som tekst. Excel tar ikke med tall lagret som tekst i SUMMER (SUM). Summen fra `les_tabell` kan derfor bli høyere enn summen i arket.
- **Resultatene lagres som tekstfiler:** CSV med semikolon eller en Markdown-tabell. Ber brukeren om en Excel-fil, kan du lage den med et skript (`kjor_kommando`, for eksempel med openpyxl) når brukeren har slått på «Kjøre kommandoer».

## Fremgangsmåte

### A. Lag en formel uten å dele dataene

1. **Spør etter det du trenger**, i ett kort spørsmål:
   - hva formelen skal gjøre, med et eksempel på svaret brukeren venter
   - kolonneoverskriftene med kolonnebokstav, for eksempel «A: fakturanr, B: dato, C: avdeling, D: beløp», og raden der dataene starter
   - navnet på arket når formelen henter fra et annet ark
   - tre til fem **oppdiktede** eksempelrader med samme form som de ekte (samme slags tall, datoer og tekst)
   - om Excel er på norsk eller engelsk, og om det er Microsoft 365 eller en eldre versjon

   Skriv rett ut: «Du trenger ikke dele dataene. Lim inn bare overskriftene og noen få oppdiktede rader.»
2. **Limer brukeren inn ekte data likevel**, bruker du bare overskriftene og formen. Gjenta ikke verdiene i svaret eller i filer, og si kort fra at oppdiktede rader er nok neste gang.
3. **Velg funksjon** (se «Funksjonene» under). Bruk XOPPSLAG (XLOOKUP) i Microsoft 365 og Excel 2021, ellers FINN.RAD (VLOOKUP) med USANN (FALSE).
4. **Skriv formelen:**
   - norske funksjonsnavn og semikolon (`;`) mellom argumentene
   - desimalkomma i tall i formelen, for eksempel `0,25`
   - kolonnebokstavene og arknavnene brukeren oppga
   - dollartegn for områder som ikke skal flytte seg når formelen kopieres nedover, for eksempel `$A$2:$A$400`
   - samme antall rader i alle områdene i én formel
5. **Forklar formelen del for del**, i en kort punktliste: hva hvert argument gjør, og hva formelen gir tilbake når den ikke finner noe.
6. **Regn ut svaret for de oppdiktede radene selv**, og vis det i en liten tabell (rad, forventet svar). Da har brukeren noe å sammenligne med.
7. **Be brukeren kontrollere:** lim formelen inn i én celle, kopier den nedover, og sammenlign tre rader med det du har regnet for hånd. Se etter feilmeldinger og tomme svar.
8. **Gir formelen feil svar**, bruker du feilsøkingstabellen under. Be om formelen slik den står i formellinjen, og om én oppdiktet rad som gir feil.

### B. Rydd og analyser en lokal kopi

Bruk denne delen når en eksportert kopi (.xlsx eller .csv) ligger i arbeidsmappen.

1. **Personvern først.** Kopien skal være oppdiktet, eller brukeren skal ha lov til å bruke den. Med en skymodell sendes det du leser, til KI-leverandøren. Ekte personopplysninger skal da være dekket av en avtale virksomheten har, ellers bruker brukeren en lokal modell. Leiv viser kortet «Sende til sky?» når en fil ser ut til å ha fødselsnummer eller D-nummer, men kortet fanger ikke navn, lønn eller helseopplysninger. Lønn per person er personopplysninger: bruk summer.
2. **Les tabellen med `les_tabell`.** Du får antall rader, kolonnene med type, tomme celler, unike verdier og summer. Velg ark med `ark`. Arkene i filen står i svaret.
3. **Se på rådataene med `les_fil`** når du skal finne tall og datoer lagret som tekst (se tabellen under). Les gjerne bare de første 50 linjene med `antall_linjer`.
4. **Finn rotet:**

   | Problem | Slik finner du det |
   |---|---|
   | Ulike stavemåter («Helse», «helse», «Helse og omsorg») | `les_tabell` med `grupper_etter` på kolonnen og uten `verdi`. Da får du antall rader per verdi. Se etter navn som nesten er like. |
   | Mellomrom foran eller bak | To grupper som ser like ut i svaret. I radene fra `les_tabell` står mellomrommet før semikolonet: `Helse ;`. |
   | Dubletter | `les_tabell` med `grupper_etter` på en kolonne som skal være unik, for eksempel fakturanummer. Grupper med antall 2 eller mer er dubletter. Uten en slik kolonne bruker du et skript, eller ANTALL.HVIS.SETT (COUNTIFS) i en hjelpekolonne i Excel. |
   | Tall lagret som tekst | `les_fil` viser «1 500 kr» eller «1 500», mens ekte tall vises som 1500. Be brukeren sammenligne summen fra `les_tabell` med SUMMER i arket. |
   | Datoer lagret som tekst | `les_fil` viser ekte datoer som serienumre (46083) og tekstdatoer som «04.03.2026». |
   | Tomme celler | Kolonnen «Tomme» i svaret fra `les_tabell`. |

   `les_tabell` viser høyst 50 grupper og høyst 100 rader. Er det flere, bruker du et skript med `kjor_kommando`, eller sier hva du ikke har sett.
5. **Lag en ryddeplan**, for eksempel `resultat/ryddeplan.md`. Leiv endrer aldri originalfilen. For hvert problem skriver du hva det er, hvor mange rader det gjelder, ett eksempel og hvordan brukeren retter det i Excel:
   - Data › Fjern duplikater
   - Data › Tekst til kolonner (også for å gjøre tekst om til tall og datoer)
   - den grønne trekanten i cellen › Konverter til tall
   - Ctrl+H (erstatt) for ulike stavemåter
   - en hjelpekolonne med TRIMME (TRIM), TALLVERDI (NUMBERVALUE) eller DATOVERDI (DATEVALUE)
   - Sett inn › Pivottabell for sum per gruppe

   Navnene på menyene kan variere litt mellom versjonene av Excel.
6. **Kontroller formelen mot dataene.** Har brukeren en formel (for eksempel SUMMER.HVIS.SETT per avdeling), regner du det samme med `les_tabell` (`grupper_etter` og `verdi`) og sammenligner. Er svarene ulike, finner du årsaken: ulike stavemåter, tall som tekst eller områder i ulik størrelse.
7. **Lag sum per gruppe som CSV.** Bruk `les_tabell` med `grupper_etter` og `verdi`, og skriv resultatet med `skriv_fil`, for eksempel `resultat/sum-per-avdeling.csv`:
   - semikolon som skilletegn og én overskriftsrad
   - tall uten tusenskille og med desimalkomma, for eksempel `12600` og `1250,50`
   - én rad per gruppe, gjerne med antall rader i en egen kolonne

   Si hvilke stavemåter du har slått sammen, og at «1 500 kr» er regnet med selv om Excel ser det som tekst. Les CSV-filen med `les_tabell` etterpå: summen av gruppene skal være lik summen for hele kolonnen.
8. **Lag en figur** med `lag_figur` når brukeren vil se tallene. Følg ferdigheten «Figurer og tabeller».
9. **Lever kort.** Lenk til CSV-filen alene i et avsnitt. Si at brukeren kan sortere og filtrere den i panelet Filer, og åpne den i Excel med Data › Fra tekst/CSV og UTF-8, så æ, ø og å blir riktige.

## Funksjonene

Funksjonsnavnene er kontrollert mot Microsofts norske hjelpesider. Har brukeren Excel på engelsk, bruker du de engelske navnene. Skilletegnet følger de regionale innstillingene: semikolon med norske innstillinger, ellers ofte komma.

| Norsk (engelsk) | Brukes til | Eksempel |
|---|---|---|
| FINN.RAD (VLOOKUP) | Slå opp en verdi i første kolonne og hente fra en kolonne til høyre | `=FINN.RAD(C2;Avdelinger!$A$2:$B$20;2;USANN)` |
| XOPPSLAG (XLOOKUP) | Slå opp i én kolonne og hente fra en annen, i alle retninger | `=XOPPSLAG(C2;Avdelinger!$A$2:$A$20;Avdelinger!$B$2:$B$20;"Mangler")` |
| SUMMERHVIS (SUMIF) | Summere rader som oppfyller ett vilkår | `=SUMMERHVIS($C$2:$C$400;"Helse";$D$2:$D$400)` |
| SUMMER.HVIS.SETT (SUMIFS) | Summere rader som oppfyller ett eller flere vilkår | `=SUMMER.HVIS.SETT($D$2:$D$400;$C$2:$C$400;"Helse";$B$2:$B$400;">="&DATO(2026;1;1))` |
| ANTALL.HVIS (COUNTIF) | Telle rader som oppfyller et vilkår, også dubletter | `=ANTALL.HVIS($A$2:$A$400;A2)>1` |
| HVISFEIL (IFERROR) | Vise tekst i stedet for feilmelding | `=HVISFEIL(FINN.RAD(C2;Avdelinger!$A$2:$B$20;2;USANN);"Mangler")` |
| TEKST.KOMBINER (TEXTJOIN) | Slå sammen tekst fra flere celler med et skilletegn | `=TEKST.KOMBINER(", ";SANN;B2:D2)` |
| FILTRER (FILTER) | Vise bare radene som oppfyller et vilkår | `=FILTRER(A2:D400;C2:C400="Helse";"Ingen treff")` |
| SORTER (SORT) | Sortere et område, her etter kolonne 4, størst først | `=SORTER(A2:D400;4;-1)` |
| UNIK (UNIQUE) | Liste de ulike verdiene i en kolonne | `=SORTER(UNIK(C2:C400))` |

Viktig å vite:

- **FINN.RAD trenger USANN.** Uten USANN (eller med SANN) leter Excel etter nærmeste verdi i en sortert liste. Er listen ikke sortert, gir formelen feil rad uten feilmelding. Med USANN gir den #I/T når verdien ikke finnes.
- **XOPPSLAG** gir eksakt treff uten ekstra argument, og det fjerde argumentet er teksten når verdien ikke finnes.
- **I norsk Excel heter FILTER FILTRER, og SUMIF heter SUMMERHVIS uten punktum.** Skriver du FILTER eller SUMMER.HVIS, får du #NAVN?.
- **XOPPSLAG, FILTRER, SORTER og UNIK** finnes i Microsoft 365 og Excel 2021 eller nyere, og TEKST.KOMBINER fra Excel 2019. I eldre versjoner bruker du FINN.RAD eller INDEKS (INDEX) med SAMMENLIGNE (MATCH).
- **FILTRER, SORTER og UNIK fyller flere celler.** Cellene under og til høyre må være tomme.
- **HVISFEIL kan skjule feil som betyr noe.** Bruk en tekst som «Mangler», ikke 0, så feilen synes i summer og kontroller.
- **SUMMER.HVIS.SETT** har sumområdet først. Alle områdene må ha like mange rader.

Hjelpefunksjoner til rydding: TRIMME (TRIM) fjerner mellomrom foran og bak, BYTT.UT (SUBSTITUTE) bytter ut tekst, TALLVERDI (NUMBERVALUE) og VERDI (VALUE) gjør tekst om til tall, DATOVERDI (DATEVALUE) gjør tekst om til dato, ERTALL (ISNUMBER) og ERTEKST (ISTEXT) viser hva en celle er, og ANTALL (COUNT) teller tall mens ANTALLA (COUNTA) teller alle celler som ikke er tomme. Er ANTALL mindre enn ANTALLA i en beløpskolonne, er noen beløp lagret som tekst.

Eksempel: `=TALLVERDI(BYTT.UT(D2;"kr";"");",")` gjør «1 500 kr» om til tallet 1500.

## Feilsøking

| Det brukeren ser | Vanlig årsak | Slik retter du det |
|---|---|---|
| #NAVN? | Funksjonsnavnet er på feil språk eller feilstavet | Bruk norske navn i norsk Excel, for eksempel FILTRER og ikke FILTER |
| #I/T | Verdien finnes ikke: mellomrom, tall mot tekst eller feil område | TRIMME, gjør tekst om til tall, kontroller området |
| #VERDI! | Områdene i SUMMER.HVIS.SETT har ulik størrelse, eller tekst der det skal være tall | Like mange rader i alle områdene |
| Feil treff uten feilmelding | FINN.RAD uten USANN | Legg til USANN som siste argument |
| For lav sum | Tall lagret som tekst tas ikke med | Gjør teksten om til tall, sammenlign ANTALL og ANTALLA |
| Formelen vises som tekst i cellen | Cellen er formatert som tekst | Sett formatet til Standard og skriv formelen på nytt |

## Sjekkliste

- [ ] Du har bedt om kolonneoverskrifter og oppdiktede eksempelrader, ikke om dataene.
- [ ] Ekte verdier brukeren limte inn, er ikke gjentatt i svaret eller i filer.
- [ ] Formelen bruker norske funksjonsnavn, semikolon og desimalkomma, eller engelske navn når Excel er på engelsk.
- [ ] Det engelske navnet står i parentes første gang hver funksjon nevnes.
- [ ] FINN.RAD har USANN for eksakt treff, og alle områdene i én formel har like mange rader.
- [ ] Formelen er forklart del for del, og du har regnet ut svaret for eksempelradene.
- [ ] Brukeren er bedt om å lime inn formelen selv og kontrollere den på tre rader.
- [ ] Du har sagt at Leiv ikke kan jobbe i et delt ark i skyen, og at `les_fil` og `les_tabell` ikke ser formler, når det betyr noe for oppgaven.
- [ ] Med en lokal kopi: tabellen er lest med `les_tabell`, og tall og datoer lagret som tekst er sjekket med `les_fil`.
- [ ] Ryddeplanen angir hva, hvor mange rader, ett eksempel og hvordan det rettes i Excel. Originalfilen er uendret.
- [ ] CSV-filen har semikolon som skilletegn, tall uten tusenskille, og summen av gruppene samsvarer med totalen.
- [ ] Med en skymodell er dataene enten oppdiktet eller dekket av en avtale.

## Eksempel

Eksemplet er oppdiktet. Fjordvik kommune har et delt ark med innkjøp. Brukeren limer inn bare overskriftene og tre oppdiktede rader.

Ark «Data», dataene starter i rad 2:

| A: fakturanr | B: dato | C: avdeling | D: beløp |
|---|---|---|---|
| 1001 | 02.03.2026 | Helse | 1 200 |
| 1002 | 03.03.2026 | Skole | 450 |
| 1003 | 03.03.2026 | Helse | 800 |

Ark «Avdelinger»: A: avdeling, B: ansvarsnummer (Helse 4100, Skole 2100, Kultur 3100).

**Oppdrag:** «Jeg vil ha ansvarsnummeret i kolonne E.»

**Formel i E2:** `=XOPPSLAG(C2;Avdelinger!$A$2:$A$20;Avdelinger!$B$2:$B$20;"Mangler")`

- `C2` er avdelingen du slår opp.
- `Avdelinger!$A$2:$A$20` er kolonnen der Excel leter etter avdelingen.
- `Avdelinger!$B$2:$B$20` er kolonnen svaret hentes fra.
- `"Mangler"` vises når avdelingen ikke finnes, for eksempel ved en skrivefeil.
- Dollartegnene gjør at områdene står fast når du kopierer formelen nedover.

Har du ikke XOPPSLAG: `=FINN.RAD(C2;Avdelinger!$A$2:$B$20;2;USANN)`.

**Kontroll:** rad 2 skal gi 4100, rad 3 skal gi 2100 og rad 4 skal gi 4100. Lim inn formelen i E2, kopier den nedover, og sammenlign tre rader du kjenner.

**Sum per avdeling som CSV** (fra en lokal, oppdiktet kopi):

```
avdeling;antall;sum_belop
Helse;2;2000
Skole;1;450
```
