---
navn: okonomi
tittel: Budsjett, regnskap og prognose
beskrivelse: Bruk når du skal følge opp et budsjett mot regnskapet, forklare avvik, periodisere, lage en prognose for resten av året, lage et enkelt kostnadsoverslag eller skrive et notat til leder om økonomien.
kategori: forvaltning
kilder: Kommuneloven § 14-1, § 14-2, § 14-4 og § 14-5, økonomiregelverket i staten (DFØ), Leiv-verktøyene les_tabell, les_fil, kjor_kommando, skriv_fil og lag_figur, personvernforordningen (dataminimering)
---
# Budsjett, regnskap og prognose

Mye av arbeidet i forvaltningen er økonomi: å sammenligne budsjett og regnskap, forklare avvik og si hvordan året kommer til å ende. Du regner, setter opp tabellene og skriver utkastet. Brukeren kontrollerer og har ansvaret.

Fire regler gjelder alltid:

- **Hvert tall har en kilde.** Tallet kommer fra en fil (fil, ark og rad) eller fra en beregning du kan vise. Du dikter aldri opp tall, beløp eller budsjettposter.
- **Du regner med verktøy, ikke i hodet.** Bruk `les_tabell` eller et skript. Hvert tall i teksten skal stemme med beregningen.
- **Avvik forklares bare fra grunnlaget.** Finner du ingen forklaring i filene, skriver du «Mangler forklaring».
- **Lønn per person er personopplysninger.** Bruk summer per post eller enhet, aldri enkeltpersoner.

## Når brukes denne ferdigheten

- Brukeren vil sammenligne budsjett og regnskap per måned, tertial eller år, og se avvik i kroner og prosent.
- Brukeren vil vite om et avvik er reelt, eller om det skyldes når en kostnad er bokført (periodisering).
- Brukeren trenger forklaringer på avvikene, for eksempel til en tertialrapport.
- Brukeren vil ha en prognose for resten av året.
- Brukeren trenger et enkelt kostnadsoverslag for et tiltak.
- Brukeren skal skrive et notat til leder om økonomistatus.

## Fremgangsmåte

### A. Les grunnlaget

1. **Finn filene** med `list_mappe`: budsjett, regnskap og notater med forklaringer. Spør hvis det er uklart hvilket år, hvilken periode eller hvilken enhet det gjelder.
2. **Personvern først.** Med en skymodell sendes det du leser, til KI-leverandøren. Ekte tall med personopplysninger skal være dekket av en avtale virksomheten har. Ellers bruker brukeren en lokal modell eller oppdiktede data. Kortet «Sende til sky?» fanger fødselsnummer, men ikke navn og lønn.
3. **Les hver tabell med `les_tabell`.** Du får kolonnene, typene og summene. Velg ark med `ark`. Se etter:
   - **summerader** («Sum», «Totalt»). De gir dobbelt sum hvis du tar dem med. Regn totalen selv, og sammenlign med summeraden i filen. Er de ulike, sier du fra.
   - **fortegn.** Noen regnskap viser inntekter som negative tall. Si hvilken regel du bruker.
   - **tall lagret som tekst** («1 500 kr»). Se ferdigheten «Excel: formler, rydding og analyse».
4. **Lønnsdata:** Les bare de kolonnene du trenger, og summer per post, enhet eller måned. Gjenta aldri navn og lønn per person i svar eller filer. Er en gruppe så liten at én person kan kjennes igjen, slår du den sammen med en annen.

### B. Sammenlign budsjett og regnskap

1. **Gjør periodene like.** Budsjett og regnskap må gjelde samme poster og samme måneder. Er budsjettet bare for hele året, periodiserer du det (se C).
2. **Regn ut avviket for hver post:**
   - avvik i kroner = regnskap − budsjett
   - avvik i prosent = avvik i kroner ÷ budsjett × 100, med én desimal
   - er budsjettet 0, skriver du «–» i stedet for prosent

   Skriv regelen for fortegn over tabellen, for eksempel: «Positivt avvik betyr at vi har brukt mer enn budsjettert.» For inntekter er det motsatt, så hold inntekter og utgifter hver for seg.
3. **Regn med verktøy:**
   - Én dimensjon (sum per post): `les_tabell` med `grupper_etter` og `verdi`, én gang for budsjettet og én gang for regnskapet.
   - To dimensjoner (post og måned): bruk et skript med `kjor_kommando` når brukeren har slått på «Kjøre kommandoer». Lagre skriptet ved siden av resultatet, for eksempel `resultat/avvik.py`, så tallene kan lages på nytt.
4. **Lagre tabellen som CSV** med `skriv_fil`, for eksempel `resultat/avvik.csv`: semikolon, én overskriftsrad, tall uten tusenskille og med desimalkomma. Les filen med `les_tabell` etterpå: summen av postene skal være lik totalen.
5. **Marker de vesentlige avvikene.** Spør hvilken grense virksomheten bruker. Har den ingen, foreslår du en, for eksempel 5 prosent og 50 000 kroner, og skriver at grensen er et forslag.

### C. Periodiser

Periodisering betyr å fordele et beløp på de månedene det gjelder for. Uten periodisering ser en årlig kostnad betalt i mars ut som et stort avvik i mars.

1. **Budsjett:** Fordel årsbudsjettet jevnt (en tolvdel per måned) eller etter et kjent mønster, for eksempel feriepenger i juni eller strøm som er høyest om vinteren. Oppgi hvilken metode du har brukt.
2. **Regnskap:** Finn poster som er betalt for flere måneder om gangen, for eksempel årslisenser, forsikringer og husleie per kvartal. Grunnlaget kan være fakturateksten, et notat eller en forklaring fra brukeren.
3. **Vis begge tallene:** avviket slik det står i regnskapet, og avviket etter periodisering. Skriv hva som er periodisert og hvorfor.
4. **Endre aldri regnskapet.** Periodiseringen er en analyse, ikke en bokføring.

### D. Forklar avvikene

1. **Bruk bare grunnlaget:** notater fra enhetsleder, e-poster, vedtak og fakturatekster i arbeidsmappen.
2. **Oppgi kilden til hver forklaring** (fil og avsnitt eller rad).
3. **Mangler grunnlaget**, skriver du «Mangler forklaring» og foreslår hvem som kan svare, for eksempel enhetslederen. Gjett aldri, heller ikke når forklaringen virker opplagt.
4. **Skill mellom** et reelt avvik (mer eller mindre bruk), et periodiseringsavvik (riktig beløp, feil måned) og en mulig feil i tallene (for eksempel en summerad som ikke stemmer).

### E. Lag en prognose for resten av året

1. **Prognosen = regnskapet hittil i år + forventet for månedene som gjenstår.**
2. **Velg metode for månedene som gjenstår,** og skriv den ut:
   - snitt per måned hittil, uten engangsposter
   - periodisert budsjett for de gjenstående månedene
   - kjente forhold: engangskostnader, nye stillinger, prisøkninger og lønnsoppgjør som står i grunnlaget
3. **Skriv forutsetningene som en nummerert liste** over tallene, med kilde for hver forutsetning.
4. **Gi en lav og en høy prognose** når usikkerheten er stor, og si hva som skiller dem.
5. **Sammenlign med årsbudsjettet:** forventet avvik i kroner og prosent.
6. **Lagre prognosen som CSV**, for eksempel `resultat/prognose.csv`, med én rad per post og kolonnene hittil, gjenstående, prognose, årsbudsjett og avvik.

### F. Lag et enkelt kostnadsoverslag

1. **Del tiltaket opp** i poster: mengde × pris per enhet.
2. **Hver pris har en kilde:** avtale, tilbud, fjorårets regnskap eller en sats. Mangler prisen, skriver du «Mangler grunnlag» og ber brukeren om den.
3. **Skriv om beløpene er med eller uten merverdiavgift,** og hvilket år prisene gjelder.
4. **Skill engangskostnader fra årlige kostnader.**
5. **Vis usikkerheten** som et spenn (lavt og høyt overslag), ikke som én sikker sum.

### G. Skriv notatet til leder

1. **Konklusjonen først:** én til tre setninger om hvordan det ligger an, og hva leder bør gjøre eller vite. For eksempel: «Lønn i svømmehallen ligger an til et merforbruk på 65 000 kroner (1,8 prosent) i 2026. Ingen tiltak trengs nå.» Gjelder tallet bare én post, sier du hvilken.
2. **Deretter en kort tabell** med de viktigste postene, avvikene og prognosen.
3. **Forklaringene og forutsetningene** i korte punkter. «Mangler forklaring» står synlig.
4. **Høyst én side.** Detaljene står i CSV-filene.
5. **Lag en kontrolltabell** under notatet: hvert tall i teksten, verdien i beregningen og kilden. Leser du et tall i notatet som ikke stemmer med tabellen, retter du notatet.
6. **Vask teksten** med `sprakvask` og kontroller etterpå at alle tall, beløp, datoer og lovhenvisninger er uendret.
7. **Lagre som utkast** med `skriv_fil`, for eksempel `resultat/notat-til-leder-UTKAST.md`.

### H. Regelverk

- **Kommuner og fylkeskommuner:** Slå opp med `hent_paragraf` før du viser til kommuneloven. Disse paragrafene er relevante:
  - § 14-1: grunnleggende krav til økonomiforvaltningen
  - § 14-2: kommunestyret vedtar blant annet årsbudsjettet og økonomireglementet
  - § 14-4: økonomiplanen og årsbudsjettet skal være i balanse og være realistiske, fullstendige og oversiktlige
  - § 14-5 tredje ledd: kommunedirektøren skal minst to ganger i året rapportere til kommunestyret om utviklingen i inntekter og utgifter, sammenholdt med årsbudsjettet, og foreslå endringer ved vesentlige avvik

  Vis også til kommunens eget økonomireglement når brukeren har det.
- **Staten:** Statlige virksomheter følger økonomiregelverket i staten (reglement og bestemmelser om økonomistyring). Det finnes ikke i Lovsøk. Nevn det uten punktnumre, og be brukeren kontrollere det hos DFØ (dfo.no) eller på lovdata.no. Krav til rapportering kan også stå i tildelingsbrevet.
- **Andre regler** bruker du bare når du har slått dem opp, eller når brukeren har kontrollert dem.

## Sjekkliste

- [ ] Hvert tall i tabellene og teksten har en kilde (fil, ark og rad, eller en beregning).
- [ ] Tallene er regnet med `les_tabell` eller et skript, og summerader er ikke talt to ganger.
- [ ] Summen av postene stemmer med totalen. Summerader som ikke stemmer, er nevnt.
- [ ] Avvikene står i kroner og prosent, og regelen for fortegn står over tabellen.
- [ ] Budsjett og regnskap gjelder samme periode, og periodiseringen er forklart.
- [ ] Hver avviksforklaring har kilde. Avvik uten grunnlag er merket «Mangler forklaring».
- [ ] Prognosen har forutsetningene skrevet ut, med kilde, og gjerne en lav og en høy prognose.
- [ ] Kostnadsoverslaget har kilde for hver pris, sier om beløpene er med merverdiavgift, og viser et spenn.
- [ ] Notatet har konklusjonen først, er på høyst én side og har en kontrolltabell der alle tallene stemmer.
- [ ] Lønn og andre personopplysninger er summert, og ingen enkeltpersoner kan kjennes igjen.
- [ ] Lovhenvisningene er slått opp. Økonomiregelverket i staten er nevnt uten punktnumre.
- [ ] Teksten er vasket med `sprakvask`, og tallene er uendret etter vasken.
- [ ] Originalfilene er uendret. Resultatene er lagret som nye filer.

## Eksempel

Eksemplet er oppdiktet. Fatima Ali er økonomirådgiver i Fjordvik kommune. Hun ber om en avviksanalyse for svømmehallen for januar til august 2026. Grunnlaget er `budsjett-svommehall-2026.xlsx`, `regnskap-svommehall-jan-aug.csv` og `notater-fra-driftsleder.md`.

**Avvik januar–august 2026.** Positivt avvik betyr at vi har brukt mer enn budsjettert.

| Post | Budsjett hittil | Regnskap hittil | Avvik kr | Avvik % | Forklaring |
|---|---|---|---|---|---|
| Lønn | 2 400 000 | 2 460 000 | 60 000 | 2,5 | Vikar i mai og juni for 50 000 kroner (notat fra driftsleder, punkt 2) |
| Lisenser | 80 000 | 120 000 | 40 000 | 50,0 | Periodisering: årslisensen på 120 000 kroner ble betalt i mars. Periodisert regnskap er 80 000, og avviket er 0. |
| Strøm | 160 000 | 136 000 | −24 000 | −15,0 | Mangler forklaring. Spør driftslederen. |
| Sum | 2 640 000 | 2 716 000 | 76 000 | 2,9 | |

**Prognose for lønn 2026.** Årsbudsjettet er 3 600 000 kroner.

Forutsetninger:

1. Regnskapet hittil i år er 2 460 000 kroner (`regnskap-svommehall-jan-aug.csv`).
2. Vikaren i mai og juni (50 000 kroner) var en engangskostnad (notat fra driftsleder, punkt 2).
3. Snitt per måned uten vikaren er (2 460 000 − 50 000) ÷ 8 = 301 250 kroner.
4. Ingen kjente engangsposter resten av året.

| | Gjenstående 4 måneder | Prognose | Avvik mot årsbudsjett |
|---|---|---|---|
| Lav (budsjettert 300 000 per måned) | 1 200 000 | 3 660 000 | 60 000 (1,7 %) |
| Forventet (snitt uten vikar) | 1 205 000 | 3 665 000 | 65 000 (1,8 %) |
| Høy (snitt med vikar, 307 500 per måned) | 1 230 000 | 3 690 000 | 90 000 (2,5 %) |

**`resultat/avvik.csv`:**

```
post;budsjett_hittil;regnskap_hittil;avvik_kr;avvik_prosent;forklaring
Lønn;2400000;2460000;60000;2,5;Vikar i mai og juni (notat fra driftsleder, punkt 2)
Lisenser;80000;120000;40000;50,0;Periodisering: årslisens betalt i mars
Strøm;160000;136000;-24000;-15,0;Mangler forklaring
```

**Kontrolltabell for notatet:**

| Tall i notatet | Verdi i beregningen | Kilde | Stemmer |
|---|---|---|---|
| merforbruk 65 000 kroner | 65 000 | `resultat/prognose.csv`, rad Lønn | Ja |
| 1,8 prosent | 1,8 | 65 000 ÷ 3 600 000 × 100 | Ja |
