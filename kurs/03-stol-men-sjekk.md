---
id: 03-stol-men-sjekk
tittel: Stol, men sjekk
korttittel: Stol, men sjekk
varighet: 18
niva: Grunnleggende
mal: Du kan avsløre vanlige feil i KI-svar og kontrollere tall, sitater, kilder og lovhenvisninger før du bruker dem.
---
# Stol, men sjekk

Leiv skriver flytende og overbevisende. Derfor kan en feil se profesjonell ut. Det betyr ikke at du må mistro alt. Feilene er lette å finne når du vet hvor de pleier å gjemme seg. Det Leiv skriver, er et utkast til du har kontrollert det. Personene i eksemplene er oppdiktet.

## Hallusinasjoner: troverdig, men feil

En **hallusinasjon** er når språkmodellen finner på noe som høres riktig ut, men som ikke stemmer. Modellen slår ikke opp svaret slik et søk gjør. Den skriver det som pleier å stå i slike tekster (se «Hva er en språkmodell, og hva er KI-agenter?»). Den sier ikke fra når den gjetter, så et feil svar høres like sikkert ut som et riktig.

Typiske hallusinasjoner:

- en paragraf som ikke finnes, eller riktig paragraf med feil innhold
- et sitat som er pyntet på
- tall som er regnet feil
- artikler og rapporter som ikke finnes

Ph.d.-kandidaten Ingrid ba om fem artikler uten å gi Leiv noen kilder. Én fantes ikke. Da la hun artiklene sine i mappen `Litteratur` og skrev: «Bruk bare PDF-ene i mappen Litteratur.»

> **Tips:** Jo mer presist noe ser ut, som en eksakt prosent eller et ordrett sitat, desto viktigere er det å sjekke det.

```snutt
03-kilden-som-ikke-fantes
```

## Be om kilder i oppdraget

Skriv kravene i samme melding som selve oppgaven. For eksempel:

«Lag et sammendrag av høringsinnspillene i mappen Høring. Oppgi fil og side for hver påstand. Skriv USIKKER der du ikke finner kilde. Ikke finn på kilder.»

Andre setninger du kan bruke: «Vis utregningen for alle tall.» «Skill mellom det som står i kilden, og din egen vurdering.»

Klikk på verktøylinjen over svaret, for eksempel «Brukte 3 verktøy». Da ser du stegene. «Leste lie-2023.pdf» betyr at Leiv leste filen, ikke at sitatet er riktig. Men nå vet du hvor du skal sjekke.

> **Gjør det nå:** Skriv i samme samtale som et utkast: «Gå gjennom utkastet og list opp alle påstander, tall og henvisninger jeg bør kontrollere.»

## Sjekk paragrafen selv i Lovsøk

«Lovsøk» i sidepanelet søker i lovene fra Lovdata og i personvernforordningen (GDPR). Søket skjer på maskinen din, og ingenting sendes ut. Forskrifter og rundskriv finner du på lovdata.no.

1. Klikk «Lovsøk». Står det «Lovdata er ikke lastet ned.», trykker du «Last ned» (ca. 6 MB, gratis).
2. Skriv for eksempel «offentleglova 14», og trykk Enter.
3. Klikk på treffet, og les hele paragrafen. Sier den det utkastet påstår?

Merket «Ikke i kraft» betyr at loven er vedtatt, men ikke gjelder ennå. Et eksempel er den nye forvaltningsloven fra 2025. Til den trer i kraft, gjelder forvaltningsloven fra 1967. Paragrafnumrene er ulike: Taushetsplikten står i § 13 i loven fra 1967, men i §§ 30 til 39 i den nye.

```snutt
03-sjekk-paragrafen
```

## Sjekk tall og sitater

| Hva | Slik sjekker du |
|---|---|
| Tall | Regn ut minst ett tall selv. Sjekk at summene stemmer. |
| Sitater | Finn sitatet i originalen. Står det ordrett? |
| Kilder | Søk på tittelen i bibliotekets søk eller på nettstedet til den som skal ha laget den. Finner du den ikke, bruker du den ikke. |
| Navn og datoer | Kontroller mot saksdokumentene, ikke mot Leivs sammendrag. |

Også språkvask kan endre et tall. Vasker du en tekst selv på siden «Språkvask», får du et varsel hvis et tall, en dato eller en henvisning har falt bort. Rett teksten før du bruker den.

## Du har ansvaret

Leiv er et hjelpemiddel. Når et brev sendes eller en sak legges fram, er det du og virksomheten din som har ansvaret.

- Les alt før det går videre.
- Vær ekstra nøye når teksten gjelder rettigheter, økonomi eller helse.
- Gjør Leiv samme feil flere ganger, si fra til lederen din eller IT.

> **Gjør det nå:** Skriv ned tre ting du alltid kontrollerer før noe fra Leiv går videre, for eksempel tall, navn og lovhenvisninger.

## Øvelse

Et oppdiktet notat har fire feil og én påstand uten kilde. Leiv kontrollerer først, og så sjekker du kontrollen.

1. Trykk «Start case», og send oppdraget. Leiv lager en kontrolltabell.
2. Åpne «Neste steg» › «Filene», og les notatet. Regn ut andelen elever som sover under sju timer, og slå opp én paragraf i Lovsøk. Er du enig med Leiv?
3. Skiller Leiv mellom feil og USIKKER? Se på «Vis fasit» til slutt.

```case
03-finn-feilene
```

## Sjekk deg selv
```quiz
[
  {"sporsmal": "Leiv viser til artikkelen «Berg og Holm (2021)» med DOI. Du finner den ikke i noen database. Hva gjør du?", "alternativer": ["Spør Leiv om artikkelen finnes, og bruker den hvis Leiv sier ja", "Regner den som mulig oppdiktet, og bruker den ikke før du har funnet den", "Bruker den, siden DOI-en ser riktig ut"], "riktig": 1, "forklaring": "Språkmodeller kan lage referanser som ser ekte ut. Å spørre Leiv hjelper ikke, for Leiv kan gjette igjen. En kilde du ikke finner, kan du ikke bruke."},
  {"sporsmal": "Tor har fått et utkast som viser til offentleglova § 14. Hva er den mest pålitelige kontrollen?", "alternativer": ["Spørre Leiv om henvisningen er riktig", "Bruke det første treffet i et nettsøk", "Søke opp paragrafen i Lovsøk og lese hele teksten"], "riktig": 2, "forklaring": "Lovsøk viser lovteksten fra Lovdata, ikke en tekst språkmodellen har skrevet. Der ser du om paragrafen sier det utkastet påstår, og om loven er i kraft."},
  {"sporsmal": "Kilden sier at skjermbruk «kan henge sammen med» kortere søvn. Utkastet sier at skjermbruk «fører til» kortere søvn. Er sitatet riktig?", "alternativer": ["Nei, utkastet gjør en sammenheng om til en årsak", "Ja, det betyr omtrent det samme", "Ja, hvis verktøylinjen viser at Leiv leste filen"], "riktig": 0, "forklaring": "Et sitat kan være nesten riktig og likevel si noe annet. At Leiv leste filen, betyr ikke at gjengivelsen er riktig."},
  {"sporsmal": "Hvilken setning i et oppdrag gjør kontrollen enklest?", "alternativer": ["«Skriv så overbevisende som mulig»", "«Bare gi meg svaret, uten forklaring»", "«Oppgi kilde for hver påstand, og skriv USIKKER der du ikke finner kilde»"], "riktig": 2, "forklaring": "Når Leiv må oppgi kilde og merke usikkerhet, ser du raskt hva som er dekket av kilder, og hva du må sjekke selv."}
]
```
