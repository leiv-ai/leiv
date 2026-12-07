---
id: 06-prosjekter-og-ferdigheter
tittel: Prosjekter og ferdigheter
korttittel: Prosjekter og ferdigheter
varighet: 25
niva: Viderekommen
mal: Du kan samle en sak i et prosjekt med faste instrukser, bruke ferdighetene og lage utkast til en egen ferdighet.
---
# Prosjekter og ferdigheter

Når de første oppdragene sitter, er neste steg å slippe å gjenta deg selv. To ting hjelper:

- **Et prosjekt** husker de faste reglene for én sak.
- **En ferdighet** er en oppskrift Leiv følger hver gang samme type oppgave dukker opp.

Personene og stedene i eksemplene er oppdiktet.

## Et prosjekt samler saken

Et prosjekt er tre ting: en mappe, instrukser og samtalene om saken. Mappen blir arbeidsmappen for alle nye samtaler i prosjektet.

Slik lager du et prosjekt:

1. Trykk + ved «Prosjekter» i sidepanelet («Nytt prosjekt»).
2. Fyll ut «Navn», og velg mappe under «Mappe» med «Bytt».
3. Skriv eventuelle instrukser i feltet «Instrukser». Det er valgfritt.
4. Trykk «Opprett».

På prosjektsiden skriver du oppdraget i feltet «Hva skal vi jobbe med i …?», og en ny samtale starter i prosjektet. En eksisterende samtale flytter du inn med ⋯ øverst til høyre og «Flytt til prosjekt». Den beholder arbeidsmappen den hadde, så sjekk mappen i skrivefeltet.

Bruk knappen med tre prikker ved prosjektnavnet i sidepanelet for å velge «Endre navn» eller «Slett prosjekt». Hvis du sletter prosjektet, beholder du filene og samtalene. Det Leiv har lagret i prosjektminnet, blir slettet.

Gode prosjekter er avgrenset: «Klagesak skoleskyss» for Hanne Larsen i Fjordvik kommune, «Ph.d. kapittel 3» for Ingrid Haugen og «FORV-210 høst 2027» for Amir Rahimi ved Nordlys universitet.

> **Gjør det nå:** Lag et øvingsprosjekt, for eksempel «Planlegg en fagdag». Velg en tom arbeidsmappe. Skriv «Svar på bokmål i korte punkt» i instruksene, og prøv én melding i prosjektet.

## Instrukser som gjelder alle samtalene

Skriv inn det du ellers måtte gjenta i hvert oppdrag. Leiv følger instruksene i alle samtalene i prosjektet:

| Hva | Eksempel på instruks |
|---|---|
| Målform | «Svar alltid på nynorsk.» |
| Mottaker og tone | «Mottakerne er foreldre. Skriv klarspråk.» |
| Kilder | «Bruk bare filene i mappen Kilder. Oppgi fil og side.» |
| Dokumenter | «Skriv UTKAST øverst i alle dokumenter.» |
| Personvern | «Ingen personopplysninger i svarene.» |

Kort er bedre enn langt. Tre til seks linjer holder som regel.

Du endrer instruksene på prosjektsiden: åpne «Instrukser», skriv og trykk «Lagre». Endringen gjelder fra neste melding, også i samtaler som allerede er i gang.

```snutt
06-ett-prosjekt-per-sak
```

## Ferdigheter – Leivs oppskrifter

En ferdighet forteller Leiv hvilke trinn den skal følge, hva den skal sjekke, og hvordan resultatet skal se ut. Du får jevnere kvalitet og kortere oppdrag. Disse 20 ferdighetene følger med Leiv:

| På siden «Ferdigheter» | Ferdigheter |
|---|---|
| «Jus» | Arbeidsrett etter arbeidsmiljøloven · Enkeltvedtak etter forvaltningsloven · Offentlige anskaffelser etter anskaffelsesloven og anskaffelsesforskriften · Oppslag og sitering av norsk lov · Personvernvurderinger etter personvernforordningen og personopplysningsloven |
| «Forvaltning» | Behandling av innsynskrav etter offentleglova · Budsjett, regnskap og prognose · Høringssvar og høringsnotat · Saksframlegg og notat · Utredning av statlige tiltak og kommunal saksutredning |
| «Skriving» | Brev og e-post · Klarspråk · Nynorsk · Språkvask med NB Borealis |
| «Arbeid» | Dokumentgjennomgang · Excel: formler, rydding og analyse · Figurer og tabeller · Fyll ut mal fra kildene · Møtereferat og protokoll · Programmering og automatisering |

Slik bruker du dem:

- **Leiv velger selv.** Passer oppgaven en ferdighet, henter Leiv den. Klikk på verktøylinjen for å se om det for eksempel står «Fulgte Møtereferat og protokoll».
- **Du velger i feltet.** Skriv `/` først i feltet, eller trykk + («Legg til») og velg «Ferdighet». Ferdigheten blir en brikke over feltet og følger neste melding.
- **Du velger på siden «Ferdigheter».** Klikk en ferdighet for å lese oppskriften, og trykk «Bruk» for å starte en ny samtale med den.

Snarveiene på forsiden, som «Referat» og «Nynorsk», velger også en ferdighet (se «Kom i gang»).

> **Tips:** Les oppskriften før du bruker en ferdighet første gang. Da vet du hva Leiv skal sjekke, og hva du må sjekke selv.

```snutt
06-ferdigheter
```

## Lag en egen ferdighet

Hvis du gjentar samme type oppdrag, kan du gjøre det til en egen ferdighet. Ferdigheten er en fil som heter `SKILL.md`. Den starter med en forside mellom to linjer med `---`, og deretter kommer avsnittene «Når brukes denne ferdigheten» og «Fremgangsmåte»:

```
---
navn: ukebrev
tittel: Ukebrev til foreldre
beskrivelse: Bruk når en kontaktlærer ber om ukebrev til foreldre på barnetrinnet.
kategori: skriving
kilder: Fjordvik kommunes mal for ukebrev
---
# Ukebrev til foreldre

## Når brukes denne ferdigheten
Læreren ber om ukebrev, ukeplan eller en beskjed til foreldrene.

## Fremgangsmåte
1. Les ukeplanen i mappen Ukeplaner.
2. Skriv kort og med det viktigste først. Bruk målformen skolen bruker.
3. Sjekk at ingen elever er nevnt med navn, og at datoene stemmer.
```

Hvert felt på forsiden står på én linje. `kategori` bestemmer hvor ferdigheten står på siden: `jus`, `forvaltning`, `skriving` eller `arbeid`. Andre verdier havner under «Annet». Legg gjerne til et format, en sjekkliste og et kort eksempel. Gi ferdigheten et `navn` som ikke er brukt fra før. Har en personlig ferdighet samme `navn` som en innebygd, er det den personlige som gjelder.

Slik tar du den i bruk:

1. **Be Leiv skrive et utkast** i arbeidsmappen, slik du gjør i casen under.
2. **Les og rett utkastet.** Du kjenner oppgaven best.
3. **Flytt filen selv.** Leiv har ikke tilgang til `~/.leiv`, så dette gjør du. Skal bare du bruke ferdigheten, legger du den i `~/.leiv/ferdigheter/<navn>/SKILL.md`. Skal alle som jobber i en prosjektmappe bruke den, legger du den i `.leiv/ferdigheter/<navn>/SKILL.md` i prosjektmappen.
4. **Test den.** Ferdigheter i `~/.leiv/ferdigheter` står på siden «Ferdigheter» med merket «Egen». For ferdigheter i `.leiv/ferdigheter` i en prosjektmappe må du velge «La agenten bruke dem» før samtalen kan bruke dem. Siden «Ferdigheter» og listen som åpnes med `/`, kan vise ferdigheter fra standardmappen i Innstillinger. Du kan også teste en ferdighet ved å be Leiv lese og følge filen i samtalens arbeidsmappe.

> **Tips:** Mapper som begynner med punktum, er skjult. På Mac viser du dem i Finder med ⇧⌘. (punktum). I Utforsker i Windows slår du på «Skjulte elementer» under «Vis».

## Del oppskriften, ikke saken

- **Del ferdigheter og gode oppdrag** med kollegene som filer, i en felles mappe eller med git. Leiv har ingen deling i appen.
- **Ikke del mapper med personopplysninger.** Del oppskriften, ikke saken.
- **Gi hver ferdighet en eier** som holder den oppdatert når regler og maler endres.
- **Del erfaringer, også feilene.** «Leiv blander ofte bokmål og nynorsk i ukebrevene» er nyttig for alle.

## Øvelse

Start casen og be Leiv lage et utkast til en oppskrift fra tre eksempelinnkallinger. Etter svaret velger du «Neste steg» › «Forbedre» › «Test ferdigheten». Sjekk at den nye innkallingen markerer hvem som skal lede møtet, som uavklart. Du trenger ikke installere oppskriften for å prøve den.

```case
06-fra-eksempler-til-ferdighet
```

## Sjekk deg selv
```quiz
[
  {"sporsmal": "Ingrid har instruksen «Oppgi fil og side» i prosjektet sitt. Hun starter en ny samtale i prosjektet uten å nevne det. Hva skjer?", "alternativer": ["Leiv følger instruksen, fordi den gjelder alle samtalene i prosjektet", "Leiv glemmer den, fordi den bare gjaldt den første samtalen", "Leiv følger den bare hvis hun limer den inn i oppdraget"], "riktig": 0, "forklaring": "Instruksene i et prosjekt gjelder alle samtaler der, også nye. Derfor slipper du å gjenta dem."},
  {"sporsmal": "Hva er forskjellen på instruksene i et prosjekt og en ferdighet?", "alternativer": ["Det er det samme med to navn", "Instruksene gjelder alt i én sak. En ferdighet er en oppskrift for én type oppgave, i alle saker", "En ferdighet gjelder bare i ett prosjekt"], "riktig": 1, "forklaring": "Bruk instrukser for det som gjelder saken (målform, kilder, mottakere) og ferdigheter for det som gjelder oppgaven (referat, vedtak, ukebrev)."},
  {"sporsmal": "Leiv har skrevet et utkast til SKILL.md i arbeidsmappen din. Ferdigheten skal bare du bruke. Hva gjør du?", "alternativer": ["Ber Leiv flytte filen til ~/.leiv/ferdigheter", "Leser og retter utkastet, og flytter filen selv til ~/.leiv/ferdigheter/<navn>/SKILL.md", "Ingenting, Leiv finner den der den ligger"], "riktig": 1, "forklaring": "Leiv får ikke lese eller endre ~/.leiv, så du flytter filen selv. Først da står den på siden «Ferdigheter» med merket «Egen»."},
  {"sporsmal": "Hanne vil at kollegene skal skrive svarbrev på samme måte som henne. Hva deler hun?", "alternativer": ["Ferdigheten og noen gode oppdrag, men ikke saksdokumentene", "Hele arbeidsmappen, så kollegene ser ekte eksempler", "API-nøkkelen sin, limt inn i samtalen"], "riktig": 0, "forklaring": "Del oppskriften, ikke saken. Saksdokumenter med personopplysninger skal bare deles med dem som trenger dem. En API-nøkkel deler du aldri, og den skal aldri inn i samtalen. Hver bruker legger sin egen nøkkel inn under Innstillinger › «Kontoer»."}
]
```
