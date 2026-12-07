---
id: 20-adm-excel-formler
tittel: Excel 1: formler uten å dele dataene
korttittel: Excel 1: formler
varighet: 25
niva: Viderekommen
mal: Du kan få hjelp med Excel-formler uten å dele dataene, og kontrollere formelen selv før du stoler på den.
---
# Excel 1: formler uten å dele dataene

Mange regneark ligger i en delt mappe i skyen, for eksempel i SharePoint eller OneDrive, og inneholder opplysninger som ikke skal deles. Leiv kan ikke åpne eller endre slike ark. Men du trenger ikke dataene for å få hjelp med en formel. Det holder å vise hvordan arket er bygd opp. Personene, stedene og tallene i eksemplene er oppdiktet.

## Del overskriftene, ikke dataene

Fatima Ali er økonomirådgiver i Fjordvik kommune. Hun følger opp et delt ark med utbetalinger av økonomisk stønad. Opplysningene er taushetsbelagte. Hun vil vite hvor mye som er utbetalt i husleie i sone Nord.

Slik ber hun om formelen:

1. **Kopier bare rad 1,** med overskriftene. Si hvilken kolonne hver overskrift står i.
2. **Skriv to eller tre oppdiktede rader** som ligner de ekte. Bruk «Testperson A», ikke ekte navn.
3. **Si hvor dataene står,** for eksempel «rad 2–41», og at det er norsk Excel.
4. **Si hva svaret skal bli,** med ord: «summen av Beløp når Sone er Nord og Stønadskode er 320».

Formelen lages ut fra overskriftene. Ingen opplysninger fra det ekte arket forlater skyen.

> **Gjør det nå:** Trykk «Prøv». Oppdraget følger de fire stegene for Fatimas ark. Det har bare overskrifter og oppdiktede rader, så du kan bruke hvilken modell du vil.

```oppdrag
Jeg har et regneark i norsk Excel med opplysninger jeg ikke kan dele. Kolonnene er A Saksnr, B Navn, C Sone, D Stønadskode, E Utbetalt og F Beløp. Dataene står i rad 2–41. To oppdiktede rader: S-9001; Testperson A; Nord; 320; 03.10.2026; 6500 og S-9002; Testperson B; Vest; 310; 14.10.2026; 4200. Gi meg en formel som gir summen av Beløp når Sone er Nord og Stønadskode er 320. Bruk norske funksjonsnavn og semikolon, og forklar formelen del for del.
```

```snutt
20-adm-bare-overskriftene
```

## Lim inn selv, og kontroller tre rader

Du limer inn formelen i arket selv. Før du bruker svaret, kontrollerer du det:

- **Velg tre rader:** én som skal telle med, én som ikke skal det, og én som er litt spesiell, for eksempel en ny kode eller en tom celle.
- **Regn selv,** med kalkulator eller ved å merke cellene. Summen står nederst i Excel-vinduet.
- **Sammenlign med formelen.** Stemmer det ikke, lim inn formelen og svaret i Leiv og spør hvorfor.

Har du en kopi med oppdiktede data, eller en kopi du har lov til å bruke, kan Leiv også regne etter på den.

## Be om forklaring, del for del

En formel du ikke forstår, kan du ikke kontrollere. Be Leiv forklare: «Forklar formelen del for del, i en tabell.» Slik kan svaret se ut:

`=SUMMER.HVIS.SETT($F$2:$F$41;$C$2:$C$41;"Nord";$D$2:$D$41;320)`

| Del | Betyr |
|---|---|
| `SUMMER.HVIS.SETT` | Summerer tallene som oppfyller alle vilkårene (SUMIFS i engelsk Excel) |
| `$F$2:$F$41` | Tallene som summeres: Beløp |
| `$C$2:$C$41;"Nord"` | Vilkår 1: Sone skal være Nord |
| `$D$2:$D$41;320` | Vilkår 2: Stønadskode skal være 320 |
| `$` | Låser området, så det ikke flytter seg når du kopierer formelen |

Alle områdene må ha like mange rader. `C2:C40` sammen med `F2:F41` gir feilen `#VERDI!`.

## Fem funksjoner du møter ofte

| Norsk | Engelsk | Hva den gjør |
|---|---|---|
| `FINN.RAD` | VLOOKUP | Slår opp en verdi i første kolonne i en tabell og henter en verdi fra samme rad |
| `XOPPSLAG` | XLOOKUP | Som FINN.RAD, men med eksakt treff som standard, og den tåler at kolonner flyttes |
| `SUMMER.HVIS.SETT` | SUMIFS | Summerer med ett eller flere vilkår |
| `ANTALL.HVIS` | COUNTIF | Teller cellene som oppfyller ett vilkår, for eksempel `=ANTALL.HVIS($C$2:$C$41;"Nord")` |
| `HVISFEIL` | IFERROR | Viser noe annet enn en feil, for eksempel «Ukjent kode» |

**FINN.RAD trenger USANN (FALSE).** Uten USANN leter FINN.RAD etter nærmeste treff, ikke eksakt treff. Finnes ikke koden, får du verdien for koden like under, uten noen feilmelding. Er tabellen ikke sortert, kan svaret bli helt feil. Skriv derfor alltid USANN til slutt:

`=HVISFEIL(FINN.RAD(D2;$H$2:$I$6;2;USANN);"Ukjent kode")`

Med XOPPSLAG blir det samme slik: `=XOPPSLAG(D2;$H$2:$H$6;$I$2:$I$6;"Ukjent kode")`. XOPPSLAG finnes i nyere versjoner av Excel. Si hvilken versjon du har, hvis du er usikker.

```snutt
20-adm-finn-rad-som-bommer
```

## Norsk tallformat og datoer som tekst

- **Semikolon og norske navn.** Formler fra engelske nettsider bruker komma og engelske navn. Be Leiv om norsk Excel, så slipper du å oversette.
- **Desimalkomma og mellomrom.** I norsk Excel skrives 1 250,50 med komma før desimalene. Skriv de oppdiktede radene slik de står i arket ditt.
- **Tall lagret som tekst.** Beløp som er limt inn fra et annet system, kan bli tekst. Excel hopper over dem i SUMMER og SUMMER.HVIS.SETT, uten å si fra. Tegnene er at tallet står til venstre i cellen, og ofte en grønn trekant i hjørnet. Sjekk med `=ANTALL(F2:F41)` (COUNT): Svaret skal være like mange som radene. Rett ved å skrive tallet inn på nytt, eller fjern mellomrommet med «Erstatt» (Ctrl+H).
- **Datoer lagret som tekst.** Står «05.10.2026» til venstre i cellen, er det tekst. Da virker ikke vilkår som «etter 1. oktober». `DATOVERDI` (DATEVALUE) gjør teksten om til en dato.

> **Gjør det nå:** Åpne et regneark du bruker ofte. Skriv `=ANTALL(` og merk en kolonne med beløp. Stemmer antallet med antall rader?

## Det Leiv kan, og det Leiv ikke kan

- **Leiv jobber ikke i delte ark i skyen.** Du limer inn formelen, og du retter i arket selv.
- **Leiv leser bare verdiene, ikke formlene.** Med en lokal kopi leser Leiv Excel-filen som tekst («Leste …») eller som tabell («Leste tabellen …»). Begge gir verdiene i cellene. Formlene, fargene og celleadressene kommer ikke med, og som tekst heter arkene «sheet1», «sheet2» og så videre. Vil du ha en formel kontrollert, limer du den inn i samtalen.
- **Leiv kan få en annen sum enn Excel.** Når Leiv leser en tabell, forstår Leiv norsk tallformat. Da regnes «7 750» med som et tall, selv om Excel har lagret det som tekst. Får du ulike summer, se etter tall som er lagret som tekst.
- **Leiv lager tekstfiler.** Formlene kommer i svaret eller i en Markdown-fil. Tabeller kommer som CSV med semikolon.
- **Ferdigheten «Excel: formler, rydding og analyse»** gir Leiv disse reglene: norske navn, semikolon, overskrifter i stedet for data, og forklaring del for del. Den står på siden «Ferdigheter».

Skal Leiv lese en kopi med ekte opplysninger, gjelder det samme som i modulen «Personvern og modellvalg»: Bruk en lokal modell eller en tjeneste virksomheten har godkjent, og ta bare med det som trengs. I modulen «Excel 2: rydde, sortere og analysere» lærer du å la Leiv lese en kopi av arket.

## Øvelse

Øv på å rette tre formler fra et delt ark når du bare har overskriftene, og kontroller formlene mot et oppdiktet øvingsark.

```case
20-adm-formler-uten-data
```

## Sjekk deg selv
```quiz
[
  {"sporsmal": "Arket ditt ligger i skyen og inneholder taushetsbelagte opplysninger. Du trenger en formel. Hva gir du Leiv?", "alternativer": ["En kopi av hele arket, så formelen blir riktig", "Overskriftene, hvor dataene står, og to eller tre oppdiktede rader", "Ingenting, Leiv kan ikke hjelpe med formler i slike ark"], "riktig": 1, "forklaring": "Formelen lages ut fra hvordan arket er bygd opp, ikke fra innholdet. Overskrifter og oppdiktede rader holder, og opplysningene blir der de er."},
  {"sporsmal": "=FINN.RAD(D2;$H$2:$I$6;2) gir «Strøm» for kode 340, men koden finnes ikke i tabellen. Hvorfor?", "alternativer": ["Uten USANN leter FINN.RAD etter nærmeste treff og tar koden like under", "Tabellen må stå i et annet ark", "FINN.RAD kan ikke slå opp tall"], "riktig": 0, "forklaring": "Uten USANN (FALSE) gir FINN.RAD nærmeste treff uten feilmelding. Med USANN blir svaret #I/T, og HVISFEIL kan vise «Ukjent kode». XOPPSLAG gir eksakt treff som standard."},
  {"sporsmal": "SUMMER.HVIS.SETT gir 56 800 for sone Sør, men fagsystemet viser 72 900. Hva bør du sjekke først?", "alternativer": ["Om Excel trenger en oppdatering", "Om formelen bør bruke komma i stedet for semikolon", "Om noen beløp er lagret som tekst, for eksempel med =ANTALL(F2:F41)"], "riktig": 2, "forklaring": "Excel hopper over tall som er lagret som tekst, uten å si fra. ANTALL teller bare tall, så et lavere antall enn radene viser at noe er tekst."},
  {"sporsmal": "Du har lagt ved en lokal kopi av arket. Leiv sier at formelen i G2 er riktig. Hva vet du da?", "alternativer": ["At Leiv har kontrollert formelen i G2", "Ingenting om formelen: Leiv leser bare verdiene, ikke formlene, så du må lime den inn", "At formelen er riktig i alle rader"], "riktig": 1, "forklaring": "Når Leiv leser en Excel-fil, kommer bare verdiene med. Lim inn formelen i samtalen, og kontroller den på tre rader du regner selv."}
]
```
