---
id: 13-modeller-og-styrke
tittel: Modeller og styrke: hvor mye skal Leiv tenke?
korttittel: Modeller og styrke
varighet: 15
niva: Grunnleggende
mal: Du kan velge en modell du har lov til å bruke, justere styrken etter behov og sjekke svaret.
---
# Modeller og styrke: hvor mye skal Leiv tenke?

## Det korte svaret

- Bruk den modellen du har lov til å bruke på jobb.
- La «Styrke» stå på standard. Den passer til det meste.
- Velg «Høy» når tall og paragrafer må stemme. Kontroller likevel selv.

Det er trygt å prøve seg fram. Holder du pekeren over et nivå, ser du hvilket som er standard. Klikker du på det, er du tilbake der du startet.

## Velg modell

Klikk modellnavnet til høyre i skrivefeltet. Da åpnes modellvelgeren. Tenk på to ting:

1. **Hvor går teksten?** En skymodell behandler teksten hos en leverandør. En lokal modell gjør det på maskinen din. Hva du kan sende, lærer du i «Personvern og modellvalg».
2. **Hva skal Leiv gjøre?** Små modeller er raske og holder til korte omskrivinger. Store modeller er grundigere og passer når oppgaven har flere steg. Skal Leiv lese filer eller lage dokumenter, må modellen kunne bruke verktøy. Holder du pekeren over modellen og ser «Kan ikke bruke verktøy (bare samtale)», kan den bare svare i samtalen.

Standardmodellen for nye samtaler velger du under Innstillinger › «KI-modeller».

## Hva er styrke?

«Styrke» står nederst i modellvelgeren. Den angir hvor grundig modellen skal tenke før den svarer. Nivåene varierer fra modell til modell, og noen modeller, som NB Borealis, har ingen styrke.

| Nivå | Passer til |
|---|---|
| Standard | Det meste |
| «Lav» | Enkle tekster du leser selv. Gir raskt svar |
| «Høy» | Når tall, kilder og detaljer må stemme. Tar lengre tid |

Når samtalen har meldinger, viser Leiv valget som en linje, for eksempel «Styrke: Høy». I en ny, tom samtale ser du valget i modellvelgeren.

Et tydelig oppdrag betyr mer enn høy styrke. Høy styrke kan ikke gjette det du ikke har skrevet.

## Hva koster det?

En **token** er en liten tekstbit. Med en API-nøkkel betaler du per bruk hos leverandøren, og prisen avhenger av hvor mange tokens modellen leser og skriver. Høy styrke og lange dokumenter bruker flere tokens og koster mer. Mange leverandører lar deg sette en bruksgrense. En lokal modell koster ingenting å bruke, men den bruker maskinen din, og høy styrke gjør at svaret kommer senere.

> **Gjør det nå:** Åpne modellvelgeren. Se hvilken modell som er valgt, og om den kjører i skyen eller lokalt. Finn «Styrke», og la standarden stå.

```snutt
13-velg-styrke
```

## Øvelse

Du kontrollerer de samme tallene to ganger, på «Lav» og på «Høy», og sammenligner. Personene, stedet og tallene er oppdiktet.

1. Velg en modell som har «Styrke» og kan bruke verktøy.
2. Trykk «Start case». Oppdraget står i feltet.
3. **Før du sender:** Åpne modellvelgeren og velg «Lav» under «Styrke». Send så oppdraget.
4. Når svaret er ferdig, trykker du «Neste steg» over skrivefeltet. Under «Forbedre» trykker du «Forslag» og følger «Bytt til Høy», «Kontroller på Høy» og «Sammenlign».
5. Til slutt trykker du «Vis fasit» under «Et godt resultat» i «Neste steg». Sjekk hvem som hadde rett.

Glemte du «Lav»? Det går fint. Da sammenligner du standarden med «Høy». Har modellen ingen styrke, gjør du én kontroll og sammenligner den med fasiten.

```case
13-to-styrker
```

## Sjekk deg selv
```quiz
[
  {"sporsmal": "Hanne skal gjøre om en kort e-post til klarspråk og leser svaret selv. Hvilken styrke passer?", "alternativer": ["Standard eller «Lav»", "«Maks»", "«Høy», for sikkerhets skyld"], "riktig": 0, "forklaring": "En enkel tekst du kontrollerer selv, trenger lite tenking. Standarden holder, og «Lav» gir raskere svar og bruker færre tokens."},
  {"sporsmal": "Et vedtaksutkast har beregninger og lovhenvisninger som må stemme. Hva er lurest?", "alternativer": ["«Lav», fordi vedtak skal være korte", "«Høy», og du kontrollerer tallene og paragrafene selv etterpå", "«Maks», så slipper du å kontrollere"], "riktig": 1, "forklaring": "Høyere styrke gir grundigere arbeid, men erstatter ikke din egen kontroll. Du har ansvaret for vedtaket."},
  {"sporsmal": "Du er usikker på hvilken styrke du skal velge til et kort utkast. Hva gjør du?", "alternativer": ["Velger den høyeste for å være trygg", "Ber Leiv skrive så langt som mulig", "Lar standarden stå, skriver et tydelig oppdrag og leser utkastet"], "riktig": 2, "forklaring": "Standarden holder til det meste. Et tydelig oppdrag betyr mer enn høy styrke."},
  {"sporsmal": "Virksomheten din har godkjent én KI-modell. En kollega sier at en annen modell er bedre. Hva gjør du?", "alternativer": ["Bruker den godkjente modellen", "Bytter til den andre modellen med en gang", "Bruker den andre modellen bare for tekster med personopplysninger"], "riktig": 0, "forklaring": "Bruk den modellen du har lov til å bruke. Vil du prøve en annen, spør den som har ansvaret for KI i virksomheten."}
]
```

## Godt å vite

- **Ollama** kan også kjøre modeller i skyen. Slike modeller har ofte «cloud» til slutt i navnet. Skal teksten bli på maskinen, bruker du en modell du har lastet ned.
- Noen modeller kan lastes ned og kjøres på maskinen, også modeller fra Kina, som Qwen og DeepSeek. Følg virksomhetens regler før du laster ned.

## Kilder

Hentet 1. desember 2026: [Anthropic om styrke](https://platform.claude.com/docs/en/build-with-claude/effort), [OpenAI om resonnering](https://developers.openai.com/api/docs/guides/reasoning) og [Ollama om skymodeller](https://docs.ollama.com/cloud).
