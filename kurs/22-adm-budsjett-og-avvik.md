---
id: 22-adm-budsjett-og-avvik
tittel: Økonomi 1: budsjettoppfølging og avvik
korttittel: Økonomi 1: avvik
varighet: 25
niva: Viderekommen
mal: Du kan sammenligne budsjett og regnskap, skille ekte avvik fra periodisering og få forklaringer som bygger på grunnlaget.
---
# Økonomi 1: budsjettoppfølging og avvik

Bruker vi pengene slik budsjettet sa? Det spørsmålet skal noen svare på hver måned eller hvert tertial. Leiv kan regne ut avvikene raskt, men bare enhetslederen vet hvorfor de finnes. I denne modulen lærer du å finne de ekte avvikene og å få forklaringer som bygger på grunnlaget. Personene, stedene og tallene er oppdiktet.

## Budsjett mot regnskap

Fatima Ali er økonomirådgiver i Fjordvik kommune. Hun skal følge opp budsjettet for Fjordvik bibliotek etter andre tertial, altså januar–august. Hun har budsjettet per post og måned i Excel, og regnskapet per post og måned som CSV fra økonomisystemet.

Sammenlign alltid samme periode:

- **Budsjett hittil i år:** summen av budsjettet for januar–august, ikke årsbudsjettet.
- **Avvik i kroner:** regnskap minus budsjett. Et positivt tall betyr at dere har brukt mer enn budsjettert.
- **Avvik i prosent:** avviket delt på budsjettet.

| Post | Budsjett jan–aug | Regnskap jan–aug | Avvik | Avvik i prosent |
|---|---|---|---|---|
| Strøm og oppvarming | 135 000 | 171 200 | 36 200 | 26,8 % |
| Bøker og andre medier | 320 000 | 312 600 | −7 400 | −2,3 % |

I Excel, med budsjettet i B2 og regnskapet i C2, blir avviket `=C2-B2` og prosenten `=HVISFEIL((C2-B2)/B2;"")`. HVISFEIL (IFERROR) gir en tom celle i stedet for en feil når budsjettet er 0. Formlene lærer du mer om i «Excel 1: formler uten å dele dataene».

**Bestem hva som er vesentlig.** Ellers får du en lang liste med små avvik. Fatima forklarer avvik over 10 000 kroner og over 5 prosent.

> **Gjør det nå:** Trykk «Prøv». Tallene er oppdiktet, så du kan bruke hvilken modell du vil. Regn etter selv: 171 200 − 135 000.

```oppdrag
Budsjettet for strøm og oppvarming i januar–august er 135 000 kr. Regnskapet er 171 200 kr. Regn ut avviket i kroner og i prosent av budsjettet, og vis utregningen. Si om det er merforbruk eller mindreforbruk.
```

## Ikke alle avvik er avvik

Etter august viser lisensene 169 000 kroner mot 120 000 kroner i budsjettet. Det er 49 000 kroner over, eller 40,8 prosent. Det ser ut som et stort avvik.

Men årslisensen for bibliotekssystemet, 149 000 kroner, betales i mars for hele året. Budsjettet er fordelt likt med 15 000 kroner per måned. I tillegg betales om lag 2 500 kroner i måneden for andre programmer, så for hele året ventes 149 000 + 12 × 2 500 = 179 000 kroner mot 180 000 i budsjettet. Pengene er brukt tidligere enn budsjettet viser, ikke mer.

Å fordele utgiftene på månedene der de faktisk kommer, heter **periodisering**. Spør derfor om hvert avvik: Gjelder det hele året, eller bare når pengene er betalt?

- **Typiske eksempler:** årslisenser, forsikringer, husleie som betales per kvartal, feriepenger i juni og et arrangement som er flyttet.
- **Neste år:** Legg lisensen i mars i budsjettet, så slipper du å forklare den igjen.

```snutt
22-adm-avvik-som-ikke-er-avvik
```

## Forklaringen skal bygge på grunnlaget

Leiv ser tallene, men ikke hva som har skjedd. En språkmodell kan finne på en grunn som høres riktig ut, for eksempel «høye strømpriser». Derfor ber du om tre ting:

1. **Bruk bare grunnlaget.** Legg ved notater fra enhetslederen, vedtak eller e-poster, uten personopplysninger.
2. **Oppgi kilde** for hver forklaring: fil og avsnitt.
3. **Skriv «Mangler forklaring»** der grunnlaget ikke forklarer avviket.

Notatet fra enhetslederen forklarer vikarene (utvidet åpningstid i sommer) og arrangementene (et forfatterbesøk er flyttet til oktober). Det sier ingenting om strøm. Da skal det stå «Mangler forklaring», og Fatima spør enhetslederen. Et ærlig «Mangler forklaring» er bedre enn en gjetning i en rapport til politikerne.

Ferdigheten «Budsjett, regnskap og prognose» gir Leiv disse reglene. Den står på siden «Ferdigheter».

```snutt
22-adm-forklar-avviket
```

## Kontroller én sum og ett avvik selv

Kontroller tallene før du bruker dem:

- **Én sum:** Summer postene selv, og sammenlign med summeraden. Den er ofte laget med SUMMER (SUM), for eksempel `=SUMMER(B2:B7)`. En vanlig feil er at noen har lagt til en rad nederst etter at summen ble laget. Da tar summen ikke med den nye raden.
- **Ett avvik:** Velg ett avvik og regn det ut med kalkulator eller i Excel.
- **Formlene ser du i Excel.** Leiv leser bare verdiene i en Excel-fil, ikke formlene. Leiv kan se at summen ikke stemmer, men du må åpne arket for å se hvilken formel som er feil, og rette den selv.
- **Tabeller tilbake som CSV.** Be om semikolon, og åpne filen med «Data › Fra tekst/CSV». Rydding og sortering lærer du i «Excel 2: rydde, sortere og analysere».

## Lønn er personopplysninger

Lønn per person er personopplysninger. Bruk summer, for eksempel lønn for alle faste stillinger eller per avdeling. Har en gruppe bare én eller to ansatte, kan også summen vise hvem det gjelder. Da slår du sammen gruppene.

Trenger du å se på lønn per person, gjør du det i lønnssystemet. Skal Leiv lese slike opplysninger, gjelder det samme som i modulen «Personvern og modellvalg»: Bruk en lokal modell eller en tjeneste virksomheten har godkjent, og ta bare med det som trengs.

## Rapportering i kommunen og i staten

**I kommunen** sier kommuneloven § 14-5 tredje ledd: «Kommunedirektøren skal minst to ganger i året rapportere til kommunestyret eller fylkestinget om utviklingen i inntekter og utgifter, sammenholdt med årsbudsjettet.» Hvis utviklingen tilsier vesentlige avvik, skal kommunedirektøren foreslå endringer i årsbudsjettet. Mange kommuner rapporterer etter første og andre tertial. Be gjerne Leiv slå opp paragrafen i Lovdata, så ser du teksten selv.

**I staten** følger virksomhetene økonomiregelverket for staten. Det finnes ikke i «Lovsøk». Les det på nettsidene til Direktoratet for forvaltning og økonomistyring (DFØ), og kontroller teksten selv før du viser til den.

## Øvelse

Øv på å finne de ekte avvikene for et oppdiktet bibliotek etter andre tertial, forklare dem bare fra grunnlaget og kontrollere summeraden i budsjettet.

```case
22-adm-avvik-i-andre-tertial
```

## Sjekk deg selv
```quiz
[
  {"sporsmal": "Lisensene er 49 000 kr over budsjett etter august. Årslisensen betales i mars, og budsjettet er fordelt likt på tolv måneder. Hva skriver du i rapporten?", "alternativer": ["At lisensene har et merforbruk på 49 000 kr som må dekkes inn", "At det ikke er et avvik for året: Utgiften kom tidligere enn budsjettet viser", "At lisensen bør sies opp"], "riktig": 1, "forklaring": "Dette er periodisering. For hele året forventes 179 000 kr mot 180 000 kr i budsjettet. Spør alltid om avviket gjelder hele året, eller bare når pengene er betalt."},
  {"sporsmal": "Notatet fra enhetslederen sier ingenting om strøm, men strøm er 36 200 kr over budsjett. Leiv skriver «trolig høye strømpriser». Hva gjør du?", "alternativer": ["Lar det stå, det høres rimelig ut", "Ber Leiv skrive «Mangler forklaring» og spør enhetslederen", "Tar posten ut av rapporten"], "riktig": 1, "forklaring": "Forklaringen bygger ikke på grunnlaget og kan være feil. Der grunnlaget mangler, skal det stå «Mangler forklaring», og du spør den som vet."},
  {"sporsmal": "Postene i budsjettet for mars er til sammen 499 000 kr, men summeraden viser 459 000 kr. Hva er den mest sannsynlige grunnen?", "alternativer": ["Summeraden tar ikke med én av radene", "Leiv har lest filen feil", "Regnskapet er ført feil"], "riktig": 0, "forklaring": "Differansen er 40 000 kr, som er Inventar og utstyr i mars. Raden står nederst og er ikke med i SUMMER-formelen. Leiv ser bare verdiene, så du åpner arket og retter formelen selv."},
  {"sporsmal": "Du vil at Leiv skal forklare lønnsavviket. Hva legger du ved?", "alternativer": ["Lønnslisten med navn og lønn for hver ansatt", "Lønn som én sum for alle de faste stillingene, og notatet om lønnsoppgjøret", "Ingenting, Leiv kan ikke se på lønn"], "riktig": 1, "forklaring": "Lønn per person er personopplysninger. En sum holder for å forklare avviket, og notatet gir grunnen."}
]
```
