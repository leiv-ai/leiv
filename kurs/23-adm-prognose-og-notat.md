---
id: 23-adm-prognose-og-notat
tittel: Økonomi 2: prognose og notat til leder
korttittel: Økonomi 2: prognose
varighet: 25
niva: Viderekommen
mal: Du kan lage en prognose for året med forutsetninger, skrive et kort notat til leder og kontrollere at hvert tall stemmer.
---
# Økonomi 2: prognose og notat til leder

Hvordan ender året? Etter september vil lederen vite om pengene holder, og hva som kan endre bildet. I denne modulen lærer du å lage en enkel prognose med forutsetninger, skrive et kort notat og kontrollere at hvert tall i notatet stemmer. Modulen bygger på «Økonomi 1: budsjettoppfølging og avvik». Personene, stedene og tallene er oppdiktet.

## Tre enkle metoder

Fatima Ali er økonomirådgiver i Fjordvik kommune. Etter september skal hun lage en prognose for Fjordvik kulturhus. En prognose er regnskapet hittil i år pluss det du venter resten av året. Velg metode post for post:

| Metode | Passer når | Eksempel fra kulturhuset |
|---|---|---|
| Hittil i år pluss gjenstående budsjett | Budsjettet er fordelt på månedene der pengene faktisk brukes | Arrangementer og strøm |
| Snitt per måned | Utgiften er omtrent lik hver måned | Vedlikehold, vikarer |
| Kjente engangsposter | Noe kommer bare én gang | Nytt lysbord i november |

**Ta engangsposter ut av snittet.** Vedlikehold er 147 000 kroner etter september. Av det var 48 000 en heisreparasjon i april. Snittet er da (147 000 − 48 000) / 9 = 11 000 kroner i måneden, ikke 16 333. Prognosen blir 147 000 + 3 × 11 000 + 95 000 for lysbordet = 275 000 kroner.

I Excel, med regnskapet hittil i B2, budsjettet for oktober–desember i C2:E2 og engangsposten som allerede er betalt, i F2:

- Gjenstående budsjett: `=B2+SUMMER(C2:E2)`. SUMMER (SUM) legger sammen cellene.
- Snitt per måned: `=B2+(B2-F2)/9*3`. Ni måneder er gått, og tre er igjen. Engangsposten trekkes fra før du deler på 9. For vedlikehold er F2 heisen på 48 000. Lysbordet i november legger du til for seg.

Formlene lærer du mer om i «Excel 1: formler uten å dele dataene».

## Skriv forutsetningene, og gi en lav og en høy prognose

En prognose er et anslag, ikke en fasit. Derfor skriver du hva hvert tall bygger på. Er noe usikkert, lager du en lav og en høy prognose:

- **Lav:** det du vet sikkert, og det som er mest sannsynlig.
- **Høy:** det som kan bli dyrere, når det er en reell mulighet. Et julearrangement som er under vurdering, hører hjemme her.
- **Begge:** kjente utgifter, som lysbordet som allerede er bestilt.

Forutsetningene skal komme fra grunnlaget: regnskapet, budsjettet og det enhetslederen har skrevet. Leiv kan ikke vite at strømprisen stiger. Står det ikke i grunnlaget, skal Leiv skrive «Mangler grunnlag» og ikke gjette, akkurat som med avvikene i «Økonomi 1».

Ferdigheten «Budsjett, regnskap og prognose» gir Leiv disse reglene. Den står på siden «Ferdigheter».

> **Gjør det nå:** Trykk «Prøv». Tallene er oppdiktet, så du kan bruke hvilken modell du vil. Regn etter selv: 106 000 × 1,15.

```oppdrag
Regnskapet for strøm og oppvarming i januar–september er 206 400 kr. Budsjettet for oktober–desember er 106 000 kr. Lag en lav prognose for året med gjenstående budsjett, og en høy prognose der oktober–desember blir 15 prosent dyrere enn budsjettert. Skriv forutsetningene og vis utregningen.
```

```snutt
23-adm-prognose-med-forutsetninger
```

## Notatet til leder: konklusjonen først

Lederen har kanskje ett minutt. Derfor står konklusjonen øverst, og notatet er høyst én side:

1. **Konklusjon:** to eller tre setninger. Hvor ender året, hvorfor, og hva foreslår du?
2. **Prognosen:** en liten tabell med lav og høy prognose mot budsjettet.
3. **Forutsetninger:** de tre eller fire som betyr mest.
4. **Hva lederen må gjøre:** for eksempel bestemme om julearrangementet blir noe av.

Konklusjonen kan være slik: «Kulturhuset ligger an til å bruke 158 400–243 300 kroner mer enn budsjettet i 2026. Hovedgrunnen er et nytt lysbord til 95 000 kroner som ikke er budsjettert. Jeg foreslår at avviket meldes i neste økonomirapport.»

Detaljene og kontrolltabellen legger du nederst eller i et vedlegg. Ferdigheten «Saksframlegg og notat» har en mal for beslutningsnotat.

## Tallkontroll: hvert tall skal stemme med tabellen

Et notat med ett feil tall mister tilliten. Be Leiv om en tallkontroll før du sender:

> List hvert tall i notatet med kilde: fil, rad og kolonne i prognose.csv eller regnskapet. Skriv om tallet stemmer. Skriv «ingen kilde» der du ikke finner kilden.

Leiv leser tabellene (det står «Leste tabellen …» i verktøylinjen) og regner summene på nytt. Svaret blir en kontrolltabell:

| Tall i notatet | Kilde | Stemmer? |
|---|---|---|
| 158 400 kr | prognose.csv: sum av prognose_lav minus sum av arsbudsjett | Ja |
| 95 000 kr | kjente-forhold.md, «Vedlikehold og utstyr» | Ja |
| 3 181 900 kr | regnskap-jan-sep.csv: summen av januar–september er 3 118 900 | Nei |

Gå gjennom tabellen selv:

- **Regn over minst én sum selv.** Leiv kan også ta feil.
- **Finn to tall i kilden** og sammenlign.
- **Rett i notatet, ikke i tabellen**, når de ikke stemmer. Tabellen er grunnlaget.

```snutt
23-adm-notatet-ma-stemme
```

## Når kollegaens utkast har feil

Ofte er det en kollega som har skrevet første utkast. Finner tallkontrollen en feil, gjør du slik:

- **Sjekk feilen i kilden selv.** Er det kollegaen eller Leiv som tar feil?
- **Ikke endre kollegaens fil.** Be Leiv lage et nytt utkast. Spør Leiv om å overskrive filen, trykker du «Avslå».
- **Si fra med kilde.** Skriv hva som er feil, hva som er riktig, og hvor det står. Leiv kan lage et utkast til meldingen, men du sender den selv.
- **Si det tydelig når konklusjonen endres.** Et merforbruk på 63 400 kroner blir 158 400–243 300 når lysbordet kommer med. Da er det ikke lenger «så lite at vi ikke trenger å gjøre noe».

Notatet du sender, er ditt ansvar, også når Leiv har kontrollert tallene.

## Prognosen i kommunen og i staten

**I kommunen** sier kommuneloven § 14-5 tredje ledd at kommunedirektøren minst to ganger i året skal rapportere om utviklingen sammenholdt med årsbudsjettet. Leddet sier videre: «Hvis utviklingen tilsier vesentlige avvik, skal kommunedirektøren foreslå endringer i årsbudsjettet.» En god prognose viser om avviket er vesentlig.

**I staten** følger virksomhetene økonomiregelverket for staten. Det finnes ikke i «Lovsøk». Les det hos Direktoratet for forvaltning og økonomistyring (DFØ), og kontroller teksten selv før du viser til den.

## Øvelse

Øv på å lage en lav og en høy prognose for et oppdiktet kulturhus, skrive notatet med konklusjonen først og finne feilene i kollegaens utkast.

```case
23-adm-prognose-kulturhuset
```

## Sjekk deg selv
```quiz
[
  {"sporsmal": "Vedlikehold er 147 000 kr etter september. Av det var 48 000 kr en heisreparasjon i april. Hvilket snitt per måned bruker du for resten av året?", "alternativer": ["16 333 kr, altså 147 000 delt på 9", "11 000 kr, altså 147 000 minus 48 000, delt på 9", "15 000 kr, det som står i budsjettet"], "riktig": 1, "forklaring": "En engangspost skal ikke med i snittet, ellers regner du med en heisreparasjon hver måned. Kjente engangsposter legger du til for seg."},
  {"sporsmal": "Hvorfor lager du en lav og en høy prognose?", "alternativer": ["Så lederen ser hvor usikker prognosen er, og hva den avhenger av", "Fordi kommuneloven krever to tall", "Fordi Leiv ikke kan regne nøyaktig"], "riktig": 0, "forklaring": "Spennet viser usikkerheten. Forutsetningene viser hva lederen kan gjøre noe med, for eksempel om julearrangementet blir noe av."},
  {"sporsmal": "Kontrolltabellen viser: «3 181 900 kr – regnskap-jan-sep.csv – Nei, summen er 3 118 900». Tallet står i kollegaens utkast. Hva gjør du?", "alternativer": ["Lar tallet stå, kollegaen kjenner tallene best", "Ber Leiv rette tallet direkte i kollegaens fil", "Summerer selv, retter tallet i ditt nye utkast og sier fra til kollegaen med kilde"], "riktig": 2, "forklaring": "Sjekk i kilden selv, rett i ditt eget utkast, og si fra med kilde. Kollegaens fil endrer du ikke."},
  {"sporsmal": "Hva står først i notatet til lederen?", "alternativer": ["Konklusjonen: hvor året ender, hvorfor, og hva du foreslår", "Bakgrunnen for budsjettet", "Kontrolltabellen med alle tallene"], "riktig": 0, "forklaring": "Lederen skal se svaret med en gang. Detaljene og kontrolltabellen står nederst eller i et vedlegg."}
]
```
