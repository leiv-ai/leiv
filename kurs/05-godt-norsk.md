---
id: 05-godt-norsk
tittel: Godt norsk: språkvask, nynorsk og tale
korttittel: Godt norsk
varighet: 15
niva: Grunnleggende
mal: Du kan bruke NB Borealis til språkvask og klarspråk, veksle mellom bokmål og nynorsk og snakke inn oppdrag.
---
# Godt norsk: språkvask, nynorsk og tale

En KI kan skrive tekst som høres oversatt ut, eller blande bokmål og nynorsk. Her lærer du å få klare tekster på begge målformer, og å snakke inn oppdraget. Personene i eksemplene er oppdiktet.

## Klarspråk

Klarspråk er tekst som mottakeren forstår første gang. Språklova § 9 sier: «Offentlege organ skal kommunisere på eit klart og korrekt språk som er tilpassa målgruppa.»

> **Før:** Det vises til Deres søknad mottatt 12.10. Etter en helhetsvurdering av de foreliggende opplysninger finner kommunen ikke å kunne imøtekomme søknaden.
>
> **Etter:** Du får dessverre avslag på søknaden din, som vi fikk 12. oktober. Under forklarer vi hvorfor, og hva du kan gjøre hvis du er uenig.

- Det viktigste står først.
- Skriv «du» og «vi», ikke «Deres» og «kommunen».
- Bruk korte setninger og vanlige ord.

Snarveien «Skriv» på forsiden velger ferdigheten «Klarspråk», en fast oppskrift Leiv følger.

## Språkvask med NB Borealis

**Språkvask** gjør språket bedre uten å endre innholdet. **NB Borealis** er Nasjonalbibliotekets norske språkmodell. Den kjører i **Ollama**, et hjelpeprogram for språkmodeller, på maskinen din. Vasken skjer derfor på maskinen. Men har en skymodell skrevet teksten, har den vært hos leverandøren.

Du kan vaske på to måter:

- **Leiv vasker selv** brev, notater og e-post som andre skal lese. Da står det «Språkvasket med NB Borealis» i verktøylinjen.
- **Siden «Språkvask»** i sidepanelet: Lim inn teksten til venstre, velg «Bokmål» eller «Nynorsk» og «Klarspråk», og trykk «Vask». Den vaskede teksten kommer til høyre.

**Kontrollvarselet.** Etter vasken sjekker Leiv at tall og datoer fortsatt står der. Mangler noe, ser du for eksempel: «Kontroller: «3» finnes i originalen, men ikke i den vaskede teksten.» Se om tallet står i en annen form, som «tre uker». Kontrollen sammenligner bare teksten før og etter vasken. Har Leiv skrevet om teksten først, sjekker du selv tallene mot originalen.

```snutt
05-klarsprak
```

## Slik får du NB Borealis

Åpne Innstillinger › «Språk og Borealis».

- **Lyser prikken ved «NB Borealis»?** Da er alt klart.
- **Står det «Hent Ollama»?** Da mangler Ollama, eller programmet er ikke startet. Har du Ollama, starter du det og åpner siden på nytt. Ellers trykker du «Hent Ollama» og installerer programmet.
- **Kjører Ollama?** Velg «Last ned og bruk 4B». Den lille modellen er ca. 3,3 GB og passer de fleste maskiner. Den store (27B) er ca. 17 GB og krever en kraftig maskin. Leiv merker størrelsen som passer, med «Anbefalt».

**Får du ikke installere programmer på jobb-PC-en?** Du kan fullføre modulen likevel. Be modellen du har, om klarspråk og målform, og sjekk tall og datoer selv. Casen virker også uten NB Borealis. Da sier Leiv at teksten ikke er vasket. Spør gjerne IT-avdelingen om de kan installere Ollama for deg.

## Bokmål og nynorsk

Bokmål og nynorsk er likeverdige språk (språklova § 4). Statlige organer og fylkeskommuner skal svare en innbygger på den målformen innbyggeren selv har brukt (språklova § 15). Regelen gjelder ikke kommunene.

| Når | Slik gjør du |
|---|---|
| Som standard | Innstillinger › «Språk og Borealis» › «Målform» |
| I en ny samtale | Snarveien «Nynorsk» på forsiden |
| Midt i en samtale | Skriv «Skriv om til nynorsk.» |

La gjerne en som skriver nynorsk til daglig, lese viktige tekster.

## Snakk til Leiv

Du kan snakke inn oppdraget i stedet for å skrive det.

1. Klikk mikrofonen i skrivefeltet. Holder du pekeren over, står det «Snakk».
2. Snakk norsk, og klikk igjen for å stoppe. Esc avbryter.
3. Teksten kommer i feltet. Les den, rett det som er feil, og send selv.

Første gang tilbyr Leiv å installere talepakken NB-Whisper («Installer»). Da blir talen til tekst på maskinen din. Selve oppdraget går likevel til modellen du har valgt. «Snakk» er diktering. Leiv gjør ikke lydopptak av møter om til tekst.

```snutt
05-snakk
```

## Øvelse

Du gjør et stivt brev til foreldre om til klarspråk på bokmål og nynorsk. Trykk «Start case», les oppdraget i feltet og send det. Når svaret er ferdig, åpner du «Neste steg». Der finner du «Et godt resultat», «Vis fasit» og, under «Forbedre» › «Forslag», neste steg, blant annet å vaske selv på siden «Språkvask».

```case
05-brev-til-foreldre
```

## Sjekk deg selv
```quiz
[
  {"sporsmal": "Språkvask sier «Kontroller: «3» finnes i originalen, men ikke i den vaskede teksten.» Hva gjør du?", "alternativer": ["Ignorerer varselet, NB Borealis vet best", "Sjekker om tallet står i en annen form, som «tre», og retter teksten hvis det mangler", "Vasker teksten på nytt til varselet forsvinner"], "riktig": 1, "forklaring": "Varselet betyr at et tall ikke står likt etter vasken. Ofte er det bare skrevet med bokstaver, men det kan også ha falt ut. Bare du kan avgjøre det."},
  {"sporsmal": "Du vil vaske en tekst med personopplysninger, og teksten skal ikke forlate maskinen. Hva gjør du?", "alternativer": ["Limer den inn på siden «Språkvask», der NB Borealis kjører lokalt", "Limer den inn i en samtale med en skymodell og ber om språkvask", "Det går ikke an å vaske slike tekster"], "riktig": 0, "forklaring": "NB Borealis kjører på maskinen din i Ollama. Med en skymodell sendes teksten til leverandøren før den blir vasket."},
  {"sporsmal": "Du får ikke installere Ollama på jobb-PC-en. Hva gjør du med et brev som skal skrives i klarspråk?", "alternativer": ["Lar være å skrive brevet med Leiv", "Ber modellen du har, om klarspråk og riktig målform, og sjekker tall og datoer selv", "Sender brevet uten å lese det"], "riktig": 1, "forklaring": "NB Borealis er valgfri. Uten den ber du modellen om klarspråk og kontrollerer innholdet selv."},
  {"sporsmal": "En innbygger skriver til et direktorat på nynorsk. Hvilken målform skal svaret ha?", "alternativer": ["Bokmål, fordi de fleste skriver bokmål", "Den målformen saksbehandleren foretrekker", "Nynorsk, fordi statlige organer skal bruke den målformen innbyggeren selv har brukt"], "riktig": 2, "forklaring": "Etter språklova § 15 første ledd skal statlige organer og fylkeskommuner bruke den målformen innbyggeren selv har brukt, eller har sagt fra at den ønsker."}
]
```

## Godt å vite

- Under det siste svaret kan du trykke nordlysikonet «Vask med NB Borealis». Den vaskede teksten kommer rett under.
- «Vask svar automatisk» under Innstillinger › «Språk og Borealis» lager en vasket versjon av hvert svar.
- Står det «Ollama kjører ikke.» på siden «Språkvask», trykker du «Start Ollama».
