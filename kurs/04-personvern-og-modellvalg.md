---
id: 04-personvern-og-modellvalg
tittel: Personvern, sikkerhet og modellvalg
korttittel: Personvern og modellvalg
varighet: 20
niva: Grunnleggende
mal: Du kan se hvilke opplysninger du ikke skal dele, og velge lokal modell eller skymodell etter hva saken inneholder.
---
# Personvern, sikkerhet og modellvalg

Hovedregelen er enkel: **Del bare det Leiv trenger, og bare med en tjeneste virksomheten din har godkjent.** Personene og stedene i eksemplene er oppdiktet.

## Hvor går teksten?

Leiv samler ikke inn noe. Det du skriver og det Leiv sender med, går til KI-leverandøren du har valgt, som kan lagre det etter sine vilkår. Med lokal modell blir alt på maskinen.

- **Skymodell** kjører hos en leverandør, for eksempel Anthropic (Claude) eller OpenAI (GPT).
- **Lokal modell** kjører på maskinen din, i et program som Ollama eller LM Studio.

Slik kobler du Leiv til en modell:

| Måte | Hvor går teksten? | Hva koster det? |
|---|---|---|
| API-nøkkel fra Anthropic, OpenAI, Google eller Mistral | Til leverandøren | Du betaler per bruk hos leverandøren |
| OpenRouter | Til OpenRouter og videre til leverandøren av modellen du velger | Du betaler per bruk. Én nøkkel gir mange modeller |
| Lokal modell, for eksempel i Ollama eller NB Borealis | Blir på maskinen din | Gratis, men maskinen må ha nok minne |

API-nøkkelen legger du inn under «Innstillinger» › «Kontoer», aldri i samtalen.

Det Leiv leser for deg, som filer og vedlegg, går samme vei som det du skriver.

Hold pekeren over modellnavnet til høyre i skrivefeltet. Tipset sier «Sky – sendes til …» eller «Lokal – data forlater ikke maskinen». En ny samtale starter med standardmodellen fra «Innstillinger» › «KI-modeller», så sjekk modellen før du sender. Bytter du til en skymodell midt i en samtale, spør Leiv først: «Bytte til sky?»

> **Gjør det nå:** Hold pekeren over modellnavnet i skrivefeltet. Står det «Sky» eller «Lokal»?

```snutt
04-sky-eller-lokalt
```

## Dette deler du ikke uten avklaring

Send ikke dette til en skymodell før du vet at tjenesten er godkjent for det:

- **Taushetsbelagte opplysninger** om noens personlige forhold (forvaltningsloven § 13).
- **Særlige kategorier**, som helse, religion, politisk syn og seksuell orientering (personvernforordningen artikkel 9).
- **Fødselsnummer**, personalsaker, eksamensbesvarelser med navn og upubliserte intervjuer.
- **Forretningshemmeligheter**, for eksempel tilbud i en anskaffelse.

**Passord og nøkler** skal aldri inn i samtalen, uansett modell.

Spør deg selv: «Er det greit at denne teksten havner hos en leverandør utenfor virksomheten?» Er du i tvil, spør personvernombudet eller IT.

Har du sendt noe du ikke skulle? Si fra til lederen din eller personvernombudet med en gang. Det er riktig å si fra. Å slette samtalen i Leiv henter ikke tilbake det leverandøren har fått.

## Fjern det som avslører

**Pseudonymisering** betyr å bytte ut navnet med for eksempel «innbygger A». Da er det fortsatt personopplysninger. Teksten er først **anonym** når ingen kan finne ut hvem den handler om. Et lite sted, en sjelden diagnose eller et uvanlig yrke kan avsløre personen.

Leiv kan hjelpe deg, men da må Leiv lese originalen. Med en skymodell har leverandøren allerede fått den. Bruk derfor en lokal modell i ekte saker, eller fjern navnene selv først.

Et oppdrag du kan bruke: «Lag en anonymisert versjon av henvendelse.md i en ny fil. Bytt ut navnet med innbygger A, fjern det som kan avsløre personen, og vis i en tabell hva du endret og hvorfor.» Les resultatet selv. Leiv kan overse noe.

```snutt
04-fjern-det-som-avslorer
```

## Velg modell etter innhold

1. **Offentlig eller generelt innhold**, som en infoside om permisjon: Bruk modellen virksomheten har godkjent, gjerne en skymodell.
2. **Personopplysninger:** Fjern det som ikke trengs. Bruk en lokal modell, eller en skymodell virksomheten har avtale om.
3. **Sensitive saker**, som helse og personal: Bruk en lokal modell, og ta bare med det som trengs.

En lokal modell holder teksten på maskinen, men du må fortsatt ha lov til å behandle opplysningene.

Har du ingen lokal modell som kan lese filer? Leiv laster bare ned NB Borealis, og den kan ikke lese filer. Andre lokale modeller installerer du i Ollama eller LM Studio, om IT tillater det. Ellers kan du be om en tom mal og fylle inn opplysningene selv.

## Leivs sperrer, og hvor de slutter

- **Leiv ser bare etter fødselsnummer i filer.** Før en fil eller et vedlegg sendes til en skymodell, ser Leiv etter fødselsnummer og D-nummer. Finner Leiv noe, kommer kortet «Sende til sky?», og du velger «Tillat» eller «Avslå». Tekst du skriver eller limer inn, sjekkes ikke, og navn og diagnoser kjenner Leiv ikke igjen.
- **Du vurderer selv hva som sendes.** Sperren er et sikkerhetsnett, ikke en kontroll av alt.

## Øvelse

Hver retning viser sin case, så du ser bare casen for retningen du har valgt. Alt i casene er oppdiktet, så du kan bruke en skymodell. Finn selv navn og andre kjennetegn, som sted, alder eller en sjelden detalj, før du ser hva Leiv fjernet.

```case
04-adm-anonymiser-henvendelse
```

```case
04-fu-anonymiser-intervju
```

```case
04-pa-del-trygt
```

## Sjekk deg selv
```quiz
[
  {"sporsmal": "Du bruker en skymodell og ber Leiv lese tre filer i arbeidsmappen. Hva sendes til leverandøren?", "alternativer": ["Bare oppdraget ditt", "Oppdraget ditt og det Leiv leser i filene", "Ingenting før du trykker «Tillat»"], "riktig": 1, "forklaring": "Det Leiv leser, blir en del av samtalen og går til samme sted som oppdraget."},
  {"sporsmal": "Du limer inn en e-post med navn og diagnose og sender den til en skymodell. Stopper Leiv deg?", "alternativer": ["Ja, kortet «Sende til sky?» ser etter alle personopplysninger", "Ja, men bare i «Spør først»", "Nei, Leiv ser bare etter fødselsnummer og D-nummer i filer og vedlegg"], "riktig": 2, "forklaring": "Sperren er et sikkerhetsnett. Navn og diagnoser kjenner Leiv ikke igjen, og innlimt tekst sjekkes ikke. Du må selv vurdere hva du sender."},
  {"sporsmal": "Hanne har byttet navnet i en henvendelse med «innbygger A». Er teksten nå anonym?", "alternativer": ["Ikke nødvendigvis. Bosted eller en sjelden diagnose kan avsløre personen", "Ja, uten navn er det ingen personopplysninger", "Ja, hvis hun bruker en lokal modell"], "riktig": 0, "forklaring": "Å bytte navn er pseudonymisering. Det er fortsatt personopplysninger så lenge noen kan finne ut hvem det gjelder."},
  {"sporsmal": "Ole skal skrive en oppfølgingsplan for en sykmeldt ansatt. Hva er tryggest?", "alternativer": ["En skymodell, med fullt navn så planen blir presis", "En skymodell, og så slette samtalen etterpå", "En lokal modell og «arbeidstaker A»"], "riktig": 2, "forklaring": "Helseopplysninger er en særlig kategori. En lokal modell og færre opplysninger beskytter den ansatte. Å slette samtalen henter ikke tilbake det leverandøren har fått."}
]
```
