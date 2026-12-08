---
id: 18-sprakmodell-og-ki-agenter
tittel: Hva er en språkmodell, og hva er KI-agenter?
korttittel: Språkmodeller og agenter
varighet: 10
niva: Grunnleggende
mal: Du kan forklare hvordan en språkmodell lages, hva en KI-agent er, og hva Leiv gjør.
---
# Hva er en språkmodell, og hva er KI-agenter?

Her får du en enkel forklaring før du begynner. Du kan fullføre modulen uten å ha koblet til en modell.

## Hvordan lages en språkmodell?

En **språkmodell** er et dataprogram som skriver tekst. Den er trent på svært mye tekst, som bøker, nettsider og artikler. Slik lærer den hvilke ord som pleier å komme etter hverandre.

Etterpå trenes modellen med eksempler og tilbakemeldinger fra mennesker, slik at den svarer som en hjelpsom assistent og følger instrukser.

Det modellen vet, stopper på datoen treningen sluttet. Den lærer ikke av samtalene dine. Uten verktøy vet den derfor ikke hva som skjedde i går.

Når du spør om noe, skriver modellen svaret litt om gangen, ett ord eller en del av et ord. For hver bit gjetter den hva som mest sannsynlig kommer etter.

Modellen slår ikke opp i en fasit. Derfor kan den ta feil og «finne på» noe som høres riktig ut.

Et oppdiktet eksempel: Du spør «Når åpner biblioteket i Fjordvik på lørdager?» Fjordvik er et oppdiktet sted, men modellen kan likevel svare «Biblioteket åpner klokka 10.» Det høres riktig ut, men det er gjettet.

```snutt
18-neste-ord
```

## Fra chat til agent

I en vanlig KI-chat skriver du et spørsmål og får et svar ut fra det modellen lærte under treningen.

En **KI-agent** er en språkmodell som får **verktøy**: små programmer den kan be om å bruke. Et verktøy kan lese en fil, slå opp i Lovdata, regne ut en sum eller lage et dokument.

Agenten jobber i **flere steg** mot et **mål**. Den bestemmer selv hvilket verktøy den bruker, ser på resultatet og tar neste steg.

Hvor fritt agenten får jobbe, bestemmer programmet den kjører i. I Leiv spør agenten deg i modusen «Spør først» før den gjør noe som betyr noe, for eksempel før den lagrer en fil.

**Agentisk KI** er denne måten å jobbe på: KI som legger en plan, bruker verktøy og gjør oppgaven ferdig, mens du følger med og bestemmer.

## Et bilde fra hverdagen

Tenk deg en ny kollega. Hun får en oppgave og en verktøykasse. Hun lager en plan, bruker verktøyene og viser deg utkastet. Før noe sendes eller endres, spør hun deg.

En KI-agent i Leiv jobber på samme måte. Den er rask, men kjenner ikke rutinene deres, og den kan ta feil. Du har ansvaret for det som sendes eller lagres.

## Hva er Leiv?

Leiv er en plattform for agentisk KI på norsk. Du velger modellen: en API-nøkkel (en kode du lager hos leverandøren, som kobler Leiv til kontoen din der, og du betaler per bruk), OpenRouter (mange modeller med én nøkkel) eller en lokal modell på maskinen din. Modellen tolker oppgaven, foreslår hva Leiv skal gjøre, og skriver svar til deg.

Leiv gir modellen:

- **Verktøy:** lese og lage filer, slå opp i lover og lage figurer.
- **Norsk språk:** språkvask med NB Borealis, Lovdata og norske ferdigheter – ferdige oppskrifter for vanlige oppgaver.
- **Trygge rammer:** en arbeidsmappe, godkjenningskort før Leiv endrer noe, og sperrer, for eksempel mot å sende filer med fødselsnummer til en skymodell uten at du har sagt ja. Mer om dette i «Personvern, sikkerhet og modellvalg».

Leiv samler ikke inn noe. Det du skriver og det Leiv sender med, går til KI-leverandøren du har valgt, som kan lagre det etter sine vilkår. Med lokal modell blir alt på maskinen.

```snutt
18-kollega-med-verktoy
```

## Øvelse

Her ser du forskjellen på å huske og å slå opp. Lovdata må være lastet ned først. Klikk «Lovsøk» i sidepanelet. Står det «Lovdata er ikke lastet ned.», trykker du «Last ned» (ca. 6 MB, gratis).

Trykk så «Prøv», les oppdraget i den nye samtalen, og send med pilen.

```oppdrag
Slå opp forvaltningsloven § 11 i Lovdata og forklar med to korte setninger hva den sier. Si hvilket verktøy du brukte.
```

Verktøyet «Lovdata» er slått på som standard. Når svaret er ferdig, klikker du på linjen «Brukte … verktøy» over svaret. Står det «Slo opp forvaltningsloven § 11», har Leiv hentet lovteksten og ikke bare husket den. Paragrafen handler om forvaltningens plikt til å veilede.

Har du ikke koblet til en modell? Søk opp paragrafen selv i «Lovsøk» i sidepanelet, og svar på spørsmålene under.

## Sjekk deg selv
```quiz
[
  {"sporsmal": "Du spør en språkmodell uten verktøy når biblioteket i det oppdiktede Fjordvik åpner, og får et sikkert svar. Hvorfor kan svaret være feil?", "alternativer": ["Modellen leste en gammel nettside om biblioteket", "Modellen skriver det som pleier å passe, bit for bit, og har ingen fasit å slå opp i", "Modellen prøver å lure deg med vilje"], "riktig": 1, "forklaring": "En språkmodell gjetter neste ord ut fra mønstre i teksten den er trent på. Svaret kan høres riktig ut uten å være det."},
  {"sporsmal": "Hva gjør en KI-agent til en agent?", "alternativer": ["Den svarer raskere enn en vanlig chat", "Den kan ikke ta feil fordi den bruker verktøy", "Den bruker verktøy og jobber i flere steg mot et mål"], "riktig": 2, "forklaring": "Verktøy, flere steg og et mål skiller en agent fra en chat. I Leiv spør agenten deg først i modusen «Spør først», men ikke alle agenter gjør det. En agent kan fortsatt ta feil, så du sjekker resultatet."},
  {"sporsmal": "Hvem gjør hva når du bruker Leiv?", "alternativer": ["Modellen du velger, tolker oppgaven og skriver svaret. Leiv gir den verktøy, norsk språk og trygge rammer", "Leiv er selve språkmodellen og lagrer samtalene dine på en server", "Leiv sender alt til en norsk server før modellen svarer"], "riktig": 0, "forklaring": "Leiv er en plattform for agentisk KI på norsk. Leiv samler ikke inn noe. Det du sender, går til leverandøren du har valgt, eller blir på maskinen med en lokal modell."}
]
```
