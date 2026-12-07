---
navn: sprakvask-borealis
tittel: Språkvask med NB Borealis
beskrivelse: Bruk alltid før du leverer norsk tekst til mennesker – vask teksten mot NB Borealis med verktøyet sprakvask og kontroller at fakta er uendret.
kategori: skriving
kilder: Nasjonalbiblioteket (NB Borealis), Språkrådet, klarspråk.no (DFØ og Språkrådet), språklova
---
# Språkvask med NB Borealis

NB Borealis er Nasjonalbibliotekets norske språkmodell. I Leiv kjører den lokalt via Ollama og er førstevalget for norsk skriving. Du skriver innholdet, Borealis vasker språket, og du kontrollerer at innholdet er det samme etterpå. Siden modellen kjører lokalt, forlater teksten ikke brukerens maskin under vasken.

## Når brukes denne ferdigheten

- Når du har skrevet norsk tekst som skal leses av mennesker: brev, e-post, saksframlegg, notater, høringssvar, referater, sammendrag, nettsidetekst og brukerrettede feilmeldinger.
- Når brukeren ber deg forbedre, forenkle eller rette en norsk tekst.
- Når du har oversatt en tekst til bokmål eller nynorsk.
- Ikke bruk den på kode, kommandoer, filstier, sitater, ordrett lovtekst, tabeller med rådata eller tekst brukeren har bedt deg om å la stå urørt.

## Fremgangsmåte

1. **Skriv innholdet ferdig først.** Få fakta, struktur og budskap på plass før du vasker. Vasken skal forbedre språket, ikke rette opp et uklart innhold.
2. **Velg målform og stil.**
   - `mal` (uten å): `"bokmål"` eller `"nynorsk"`. Bruk den målformen brukeren, mottakeren eller organisasjonen bruker. Er du i tvil, spør. Oppgi alltid `mal`. Uten den vasker verktøyet til brukerens standard målform.
   - `stil`: `"klarspråk"` for tekst til innbyggere, kunder og de fleste kolleger (standard). `"formell"` for juridiske dokumenter, styredokumenter og formelle brev. `"uformell"` for interne meldinger og chat.
3. **Del opp lange tekster.** Vask avsnitt for avsnitt eller seksjon for seksjon (omtrent 300–500 ord per kall). Da er det lettere å kontrollere resultatet, og modellen mister ikke tråden.
4. **Skjerm det som ikke skal endres.** Ta ut sitater, lovtekst, kode, tabeller og lister med tall før vasken, og sett dem inn igjen uendret etterpå.
5. **Kall `sprakvask`** med disse parameterne:
   ```json
   { "tekst": "<avsnittet>", "mal": "bokmål", "stil": "klarspråk" }
   ```
   Svaret begynner med «Vasket med … (bokmål, klarspråk)». Sjekk at målformen der er den du ba om.
6. **Kontroller den vaskede teksten** mot originalen (se sjekklisten). Lag gjerne en kort kontrolliste over alle tall, datoer, navn og henvisninger i originalen, og kryss av at hvert punkt står likt i den vaskede teksten.
7. **Rett eller forkast.** Hvis vasken har endret innhold, retter du feilen manuelt eller bruker originalformuleringen for akkurat den setningen. Vask aldri på nytt i blinde i håp om et bedre resultat – kontroller hver runde.
8. **Les helheten én gang til.** Sjekk at overganger mellom de vaskede delene henger sammen, og at terminologien er lik i hele teksten.
9. **Lever teksten** og si kort at den er språkvasket med NB Borealis. Nevn eventuelle steder der du valgte å beholde din egen formulering.

## Sjekkliste

- [ ] Alle tall, beløp, prosenter og måleenheter er identiske med originalen.
- [ ] Alle datoer, klokkeslett og frister er identiske.
- [ ] Alle navn på personer, organisasjoner, steder og produkter er stavet likt.
- [ ] Alle lovhenvisninger (lov, paragraf, ledd, bokstav), saksnumre og referanser er uendret.
- [ ] Nektelser er bevart («ikke», «aldri», «ingen», «unntatt»).
- [ ] Modalverb og forpliktelsesgrad er bevart: «skal», «må», «bør» og «kan» betyr ulike ting og må ikke byttes om.
- [ ] Vilkår og unntak («hvis», «dersom», «med mindre», «bare») er ikke fjernet.
- [ ] Ingen nye påstander, eksempler eller råd er lagt til.
- [ ] Målformen er riktig og konsekvent i hele teksten.
- [ ] Sitater, lovtekst og kode er satt inn igjen uendret.

## Mal / eksempler

### Kjennetegn på en god vask

- Budskapet, fakta og rekkefølgen på det viktigste er uendret.
- Setningene er kortere og tydeligere, med aktive verb og færre substantiveringer.
- Rettskrivingen følger offisiell norm for valgt målform (språklova § 10 gjelder for offentlige organer).
- Tonen passer mottakeren, og teksten er konsekvent i målform og former (for eksempel enten *a*- eller *en*-endinger, ikke begge).
- Fagtermer som mottakeren trenger, er beholdt og eventuelt forklart – ikke byttet ut med upresise hverdagsord.

### Eksempel på godkjent vask

**Før vask:**
> Det vil bli foretatt en gjennomgang av søknaden din innen 15. mars 2026, og det vil i den forbindelse kunne bli aktuelt med innhenting av ytterligere dokumentasjon, jf. forvaltningsloven § 17.

**Etter vask (`mal: "bokmål"`, `stil: "klarspråk"`):**
> Vi går gjennom søknaden din innen 15. mars 2026. Det kan hende vi ber deg om flere dokumenter, jf. forvaltningsloven § 17.

**Kontroll:** Dato (15. mars 2026) – uendret. Lovhenvisning (forvaltningsloven § 17) – uendret. «kunne bli aktuelt» → «det kan hende» – samme forpliktelsesgrad. Godkjent.

**Eksempel på vask som må avvises:**
> Original: «Du må sende inn klagen innen tre uker.»
> Vasket: «Du bør sende inn klagen så snart som mulig.»

Her er «må» blitt til «bør», og fristen er borte. Behold originalsetningen.

### Hvis Borealis ikke er installert

Hvis `sprakvask` returnerer en feil, ikke svarer, eller Ollama/Borealis ikke finnes:

1. Last klarspråksreglene med `last_ferdighet` (`"klarsprak"`, og `"nynorsk"` ved behov) og skriv teksten selv etter dem.
2. Gå gjennom sjekklisten over på din egen tekst.
3. Si tydelig fra til brukeren, for eksempel:
   > Merk: Teksten er ikke språkvasket med NB Borealis, fordi Borealis ikke er tilgjengelig på denne maskinen. Jeg har skrevet den etter klarspråksreglene. Installer Borealis via Ollama (se Leivs oppsettsveiledning) hvis du vil at fremtidige tekster skal vaskes.
4. Ikke påstå at teksten er vasket, og ikke send teksten til en annen nettbasert tjeneste i stedet uten at brukeren har sagt ja.

## Fallgruver

- **Blind tillit.** En språkmodell kan «forbedre» bort en frist, et forbehold eller en nektelse. Kontroller alltid.
- **Juridisk presisjon.** Juridiske begreper («enkeltvedtak», «klagefrist», «part») skal ikke byttes ut med hverdagsord som betyr noe annet.
- **Blandet målform.** Ikke vask en nynorsktekst med `mal: "bokmål"` eller uten `mal`, og ikke bland målformer i samme dokument.
- **For mye på én gang.** Hele dokumenter i ett kall gir dårligere kontroll og større fare for at innhold forsvinner.
- **Vask av sitater.** Ordrett gjengitt tekst (lovtekst, uttalelser, kildesitater) skal aldri endres.
- **Feil stil.** «uformell» passer ikke i brev til innbyggere eller i vedtak; «formell» gjør ofte innbyggerrettet tekst tyngre enn nødvendig.

## Kilder og videre lesing

- Nasjonalbiblioteket, NB AI-Lab: informasjon om NB Borealis og andre norske språkmodeller.
- Språklova § 9 (klart språk) og § 10 (offisiell rettskriving) – slå opp med `hent_paragraf`.
- Klarspråk.no (DFØ og Språkrådet): råd og sjekklister for klart språk.
- Relaterte ferdigheter: `klarsprak`, `nynorsk`, `brev-og-epost`.
