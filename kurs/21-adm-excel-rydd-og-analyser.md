---
id: 21-adm-excel-rydd-og-analyser
tittel: Excel 2: rydde, sortere og analysere
korttittel: Excel 2: rydd og analyser
varighet: 25
niva: Viderekommen
mal: Du kan la Leiv finne rotet i en kopi av et regneark, rydde selv i Excel etter en plan og kontrollere summen.
---
# Excel 2: rydde, sortere og analysere

Et ark med 300 innkjøp ser ryddig ut, helt til summen ikke stemmer med regnskapet. Ofte er det rot som er vanskelig å se: samme avdeling stavet på flere måter, rader som står to ganger, og beløp som er lagret som tekst. Leiv finner rotet raskt i en kopi av arket. Du rydder selv i Excel. Personene, stedene og tallene i eksemplene er oppdiktet.

## Først en kopi du har lov til å bruke

Leiv kan ikke jobbe i et delt ark i skyen. Du lagrer en kopi av arket og legger den i arbeidsmappen.

- **Oppdiktede data,** eller en kopi uten opplysninger om personer, kan du bruke med hvilken modell du vil.
- **Ekte opplysninger** krever en lokal modell eller en tjeneste virksomheten har godkjent (se «Personvern og modellvalg»).
- **Taushetsbelagte opplysninger** deler du ikke. Da lager Leiv planen fra overskriftene (se under).

## Finn rotet i en kopi av arket

Fatima Ali er økonomirådgiver i Fjordvik kommune. Hun har lastet ned en kopi av innkjøpsarket og skriver:

> Se på innkjop-2026.xlsx. Finn dubletter, ulike stavemåter, tomme celler og beløp som er lagret som tekst. Oppgi bilagsnummer og rad. Ikke endre filen.

I verktøylinjen står det «Leste tabellen innkjop-2026.xlsx». Når Leiv leser tabellen, får Leiv en oversikt over hver kolonne: type, antall, tomme celler og antall ulike verdier. Leiv kan også summere per gruppe, for eksempel per avdeling. Oversikten avslører mye:

| Oversikten viser | Det betyr |
|---|---|
| Bilagsnr: 300 rader, 295 unike | Fem bilag står to ganger |
| Avdeling: 7 unike, men kommunen har 5 | Samme avdeling er stavet på flere måter |
| Sum per avdeling: «Helse og omsorg», «Helse- og omsorg» og «Helse/omsorg» | Tre stavemåter for én avdeling |
| Kategori: 4 tomme | Fire kjøp mangler kategori |

Leiv leser også radene og finner beløp som «kr 9950». Excel lagrer dem som tekst, og SUMMER (SUM) og pivottabellen hopper over dem uten å si fra. Når Leiv leser tabellen, forstår Leiv «kr» og regner dem med. Derfor kan summen fra Leiv være høyere enn summen i Excel.

```snutt
21-adm-rot-i-arket
```

## Ryddeplanen: Leiv planlegger, du rydder

Leivs filverktøy lager tekstfiler og kan ikke endre en Excel-fil. Be derfor om en ryddeplan: «Lag ryddeplan.md med stegene jeg gjør i norsk Excel.» Lagre en kopi av arket før du begynner. Slik kan planen se ut:

| Rotet | Slik rydder du i Excel |
|---|---|
| Rader som står to ganger | Merk dem først med `=ANTALL.HVIS($A$2:$A$301;A2)>1` (COUNTIF). Velg så «Data» › «Fjern duplikater» |
| Ulike stavemåter | «Erstatt» (Ctrl+H): Bytt «Helse- og omsorg» og «Helse/omsorg» med «Helse og omsorg» |
| Beløp som tekst | Merk kolonnen og erstatt «kr » med ingenting. Kontroller med `=ANTALL(F2:F296)` (COUNT): Svaret skal være like mange som radene |
| Datoer som tekst | «Data» › «Tekst til kolonner» (Text to Columns). Velg datoformatet dag, måned, år i siste trinn |
| Tomme celler | Filtrer kolonnen på «(Tomme)», og finn kategorien i bilaget |

**Fjern duplikater sletter uten å vise hvilke rader det gjelder.** Derfor merker du dublettene først og sjekker at de virkelig er like.

Er bilagsnummeret ikke nok til å skille radene, ber du Leiv om å se på flere kolonner. To kjøp kan ha samme beløp og samme dato og likevel være to ulike kjøp.

## Sorter, filtrer og summer

Når arket er ryddet, kan du analysere det med formler. FILTRER, SORTER og UNIK finnes i Microsoft 365 og i Excel 2021 og nyere.

| Formel | Gir |
|---|---|
| `=UNIK(C2:C296)` (UNIQUE) | Avdelingene, én gang hver. Ser du fem, er stavemåtene ryddet |
| `=FILTRER(A2:F296;C2:C296="Kultur")` (FILTER) | Bare kjøpene i Kultur |
| `=SORTER(FILTRER(A2:F296;C2:C296="Kultur");6;-1)` (SORT) | De samme kjøpene, største beløp først |
| `=SUMMERHVIS(C2:C296;"Kultur";F2:F296)` (SUMIF) | Summen for Kultur |

**Pivottabell** (PivotTable): Velg «Sett inn» › «Pivottabell». Dra Avdeling til «Rader» og Beløp til «Verdier». Lag pivottabellen etter ryddingen. Før ryddingen fikk Fatima sju avdelinger, dublettene talte med, og beløpene som var tekst, manglet.

> **Gjør det nå:** Åpne et regneark du bruker, og skriv `=UNIK(` med en kolonne som har kategorier eller avdelinger. Er det noen stavemåter du ikke visste om?

## Sum per gruppe og en figur fra Leiv

Leiv kan også lage svaret for deg:

- **Sum per gruppe som CSV.** Leiv summerer per avdeling og lagrer svaret som `sum-per-avdeling.csv` med semikolon mellom kolonnene. Be Leiv vise hvordan dublettene og stavemåtene er håndtert. Åpne filen i Excel med «Data» › «Fra tekst/CSV», og velg UTF-8 og semikolon. Da blir æ, ø og å riktige, og tallene havner i hver sin kolonne.
- **En figur.** Leiv kan lage en stolpefigur som vises i svaret og i panelet Filer, og en PNG-fil du kan bruke i et notat. I «Spør først» ber Leiv om tillatelse før figuren lagres.
- **Sorter og filtrer i panelet Filer.** Klikk på filen i svaret. Klikk på en kolonneoverskrift for å sortere en CSV-fil. Skriv i «Filtrer» for å se bare noen rader, og slå på «Sammendrag» for antall, sum, snitt, min og maks. I kopien av innkjøpsarket viser «Filtrer» med «kr» de sju beløpene som er tekst.

```snutt
21-adm-fra-tabell-til-svar
```

## Kontroller én sum selv

Før du bruker tallene, regner du ut minst én sum selv i det ryddede arket:

1. **Velg en gruppe** som var rotete, for eksempel Helse og omsorg.
2. **Regn i Excel:** `=SUMMERHVIS(C2:C296;"Helse og omsorg";F2:F296)`, eller filtrer på avdelingen og se summen nederst i Excel-vinduet.
3. **Sammenlign** med tallet fra Leiv og med regnskapet.

Stemmer det ikke, ser du etter de tre vanlige feilene: tall som tekst, stavemåter og dubletter.

## Når dataene er sensitive

Har arket taushetsbelagte opplysninger, gjør du som i «Excel 1: formler uten å dele dataene»: Del bare overskriftene og noen få oppdiktede rader. Leiv lager ryddeplanen og formlene ut fra dem. Du kjører planen i Excel, og du kontrollerer hvert steg med ANTALL, UNIK og en sum du regner selv.

> **Gjør det nå:** Trykk «Prøv». Oppdraget har bare overskrifter og oppdiktede rader, så du kan bruke hvilken modell du vil.

```oppdrag
Jeg har et innkjøpsark i norsk Excel (Microsoft 365) som jeg ikke kan dele. Kolonnene er A Bilagsnr, B Dato, C Avdeling, D Leverandør, E Kategori og F Beløp, med data i rad 2–301. To oppdiktede rader: B-1001; 03.01.2026; Kultur; Testleverandør; Kurs; 4500 og B-1002; 04.01.2026; Helse- og omsorg; Testleverandør; Renhold; kr 1200. Lag en ryddeplan jeg kan følge selv: dubletter, ulike stavemåter, tomme celler og beløp som er lagret som tekst. Bruk norske menynavn og funksjonsnavn med semikolon, og si hvordan jeg kontrollerer hvert steg.
```

## Gjør det igjen neste måned

- **Ferdigheten «Excel: formler, rydding og analyse»** gir Leiv reglene fra denne modulen: norske funksjonsnavn, semikolon, overskrifter i stedet for data når arket er sensitivt, og kontroll av tabellen når du har en kopi. Den står på siden «Ferdigheter».
- **Samme analyse hver måned?** I modulen «Koding og automatisering» lærer du å la Leiv skrive et lite skript som rydder og summerer på nytt når du får nye tall.

## Øvelse

Øv på å finne rotet i et oppdiktet innkjøpsark, lage en ryddeplan for Excel og forklare hvorfor pivottabellen ikke stemmer med regnskapet.

```case
21-adm-rot-i-innkjopene
```

## Sjekk deg selv
```quiz
[
  {"sporsmal": "Når Leiv leser tabellen, står det i oversikten «Bilagsnr: 300 rader, 295 unike». Hva betyr det?", "alternativer": ["Fem rader mangler bilagsnummer", "Fem bilag står to ganger i arket", "Excel har mistet fem rader"], "riktig": 1, "forklaring": "Hvert bilag skal stå én gang. Når 300 rader bare har 295 ulike bilagsnumre, står fem av dem to ganger. Merk dem med ANTALL.HVIS før du bruker «Fjern duplikater»."},
  {"sporsmal": "Beløpet «kr 9950» står til venstre i cellen. Hva skjer med det i SUMMER og i pivottabellen?", "alternativer": ["Det blir hoppet over, uten feilmelding", "Det blir regnet med som 9 950", "Excel viser #VERDI! i summen"], "riktig": 0, "forklaring": "Med «kr» foran er beløpet tekst, og Excel hopper over tekst når den summerer. Erstatt «kr » med ingenting, og kontroller med ANTALL."},
  {"sporsmal": "Leiv har laget sum-per-avdeling.csv. Hva gjør du før du legger tallene fram i budsjettmøtet?", "alternativer": ["Ingenting, Leiv har regnet med et verktøy", "Ber Leiv regne ut summene en gang til", "Regner ut minst én sum selv i det ryddede arket og sammenligner"], "riktig": 2, "forklaring": "En sum du regner selv, for eksempel med SUMMERHVIS, viser om ryddingen og Leivs tall stemmer. Ta en gruppe som var rotete."},
  {"sporsmal": "Innkjøpsarket har taushetsbelagte opplysninger. Hvordan får du hjelp til å rydde det?", "alternativer": ["Du deler overskriftene og noen oppdiktede rader. Leiv lager planen, og du kjører den i Excel", "Du lagrer en kopi og bruker en skymodell", "Det går ikke an å få hjelp"], "riktig": 0, "forklaring": "Ryddeplanen og formlene lages ut fra hvordan arket er bygd opp. Opplysningene blir i arket, og du kontrollerer hvert steg selv."}
]
```
