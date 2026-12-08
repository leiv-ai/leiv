---
navn: nynorsk
tittel: Nynorsk
beskrivelse: Bruk når du skal skrive på nynorsk, oversette tekst fra bokmål til nynorsk eller vurdere hvilken målform en offentlig tekst skal ha.
kategori: skriving
kilder: Språkrådet, Nynorskordboka (ordbøkene.no), rettskrivingsreformen for nynorsk 2012, språklova
---
# Nynorsk

God nynorsk er et eget skriftspråk med eget ordforråd, egen bøyning og egen setningsbygning – ikke bokmål med nynorske ord. Du skal skrive korrekt etter offisiell rettskriving og velge naturlige nynorske formuleringer. Instruksene her er på bokmål; eksemplene er på nynorsk.

## Når brukes denne ferdigheten

- Når brukeren, mottakeren eller organisasjonen bruker nynorsk.
- Når du skal oversette en tekst fra bokmål til nynorsk.
- Når du svarer på en henvendelse skrevet på nynorsk til et statsorgan eller en fylkeskommune.
- Når du skal vurdere målbruk etter språklova, for eksempel om et statsorgan har brukt nok nynorsk.

### Målbruk i offentlig sektor etter språklova

Slå opp ordrett tekst med `hent_paragraf` før du siterer. Hovedpunktene i språklova (LOV-2021-05-21-42):

- **§ 4:** Bokmål og nynorsk er likeverdige språk og jamstilte skriftspråk i offentlige organer.
- **§ 10:** Offentlige organer skal følge offisiell rettskriving for bokmål og nynorsk.
- **§ 11:** Kommuner og fylkeskommuner kan vedta å kreve bokmål eller nynorsk fra statsorganer, eller være språklig nøytrale.
- **§ 13:** Sentrale statsorganer skal over tid bruke minst 25 prosent av både bokmål og nynorsk i allment tilgjengelige dokumenter. Regionale statsorganer har egne regler knyttet til «fleirtalsspråket i tenestekrinsen».
- **§ 14:** Statsorganer skal gjøre skjemaer og andre selvbetjeningstjenester tilgjengelige på bokmål og nynorsk samtidig.
- **§ 15:** Statsorganer og fylkeskommuner skal svare private (personer og virksomheter) på den målformen de selv har brukt, eller har sagt at de ønsker. Overfor kommuner og fylkeskommuner med språkvedtak skal det vedtatte skriftspråket brukes.
- **§ 3 andre ledd:** Reglene i §§ 12–18 gjelder blant annet ikke for kommunene (bokstav a) og ikke for intern saksbehandling (bokstav e). Etter tredje ledd gjelder §§ 12–18 bare den administrative delen av universiteter, statlige høgskoler og andre statlige skoler, videregående skoler, domstoler, forliksråd og påtalemyndigheten.

## Fremgangsmåte

1. **Avklar målformen.** Spør hvis du er usikker. For offentlige organer gjelder språklova (se over). For private brukere gjelder brukerens ønske.
2. **Skriv innholdet direkte på nynorsk når du kan.** Det gir bedre setningsbygning enn ord-for-ord-oversettelse.
3. **Ved oversettelse: omformuler, ikke bytt ord.** Les en setning på bokmål, finn ut hva den betyr, og skriv den slik en nynorskbruker ville sagt det. Løs opp substantiveringer, s-genitiv og s-passiv (se eksempler).
4. **Velg former og vær konsekvent.** Rettskrivingen fra 2012 har valgfrie former (for eksempel *-e*- eller *-a*-infinitiv, *vi* eller *me*, *kome* eller *komme*). Velg ett sett former og bruk dem i hele teksten. Følg husnormalen til organisasjonen hvis den har en.
5. **Slå opp ord du er usikker på** i Nynorskordboka. Ikke gjett på om et bokmålsord er tillatt på nynorsk.
6. **Vask teksten** med `sprakvask` og `mal: "nynorsk"` (stil etter mottakeren, oftest `"klarspråk"`). Parameteren heter `mal`, uten å. Uten den vasker verktøyet til brukerens standard målform, som ofte er bokmål.
7. **Kontroller vasken.** Svaret skal begynne med «Vasket med … (nynorsk, …)». Står det bokmål, forkaster du resultatet og vasker på nytt med `mal: "nynorsk"`. Fakta, tall, navn og lovhenvisninger skal være uendret (se `sprakvask-borealis`). Sjekk i tillegg at vasken ikke har sneket inn bokmålsformer.
8. **Lever** og opplys om at teksten er på nynorsk og vasket med NB Borealis – eller at den ikke er vasket, hvis Borealis ikke er tilgjengelig.

## Sjekkliste

- [ ] Ingen rene bokmålsord: *ikke, noen, noe, hva, hvordan, mye, bare, selv, mulig, uke, allerede, fremtid*.
- [ ] Pronomen er riktige: *eg, ho, dei* (de på bokmål) og *de/dykk* (dere på bokmål).
- [ ] Substantiv er bøyd riktig, også hunkjønn: *ei avgjerd – avgjerda*, *eit dokument – dokumenta*.
- [ ] Verb er bøyd riktig: *ho skriv – skreiv – har skrive*; *vi kastar – kasta – har kasta*.
- [ ] S-genitiv er omskrevet (*vedtaket til kommunen*, ikke *kommunens vedtak*).
- [ ] S-passiv er brukt bare etter modalverb (*skal sendast*); ellers *blir/vert + partisipp*.
- [ ] Bokmålsendinger som *-het* og *-else* er erstattet (*moglegheit*, *forståing*).
- [ ] Valgfrie former er brukt konsekvent i hele teksten.
- [ ] Teksten er vasket med `sprakvask` (`mal: "nynorsk"`), svaret sier «nynorsk», og teksten er kontrollert.

## Mal / eksempler

### Ikke «bokmål med nynorske ord»

| Bokmål | Dårlig nynorsk | God nynorsk |
|---|---|---|
| Kommunens behandling av søknaden vil bli foretatt innen utgangen av mai. | Kommunens behandling av søknaden vil bli foretatt innan utgangen av mai. | Kommunen handsamar søknaden innan utgangen av mai. |
| Vi har mottatt søknaden din og vil gi svar i løpet av to uker. | Vi har motteke søknaden din og vil gi svar i løpet av to veker. | Vi har fått søknaden din og svarar innan to veker. |
| Dere må sende inn dokumentene innen fredag. | Dere må sende inn dokumentane innan fredag. | De må sende inn dokumenta innan fredag. |
| Hvis du har spørsmål, kan du kontakte oss. | Hvis du har spørsmål, kan du kontakte oss. | Har du spørsmål, kan du ta kontakt med oss. |
| Søknaden behandles fortløpende. | Søknaden behandlast fortløpande. | Vi handsamar søknadene fortløpande. |

### Vanlige ordbytter

| Bokmål | Nynorsk |
|---|---|
| ikke, noen, noe | ikkje, nokon, noko |
| hva, hvem, hvor, hvordan, hvorfor | kva, kven, kvar, korleis, kvifor |
| mye, bare, selv | mykje, berre, sjølv |
| mulig, mulighet | mogleg, moglegheit |
| uke, allerede, fremtid | veke, allereie, framtid |
| anbefale, beslutning | tilrå, avgjerd (eller vedtak) |
| forståelse, opplevelse | forståing, oppleving |

### Kort brevmal på nynorsk

```
Svar på søknad om tilskot til kulturtiltak

Du får 25 000 kroner i tilskot til konserten i Ålesund 14. juni 2026.

Vi har lagt vekt på at tiltaket er ope for alle, og at det har god lokal forankring.
Pengane blir utbetalte når vi har fått rapport og rekneskap, seinast 1. september 2026.

Har du spørsmål, kan du ta kontakt med sakshandsamaren på telefon 12 34 56 78.

Med venleg helsing
```

## Fallgruver

- **Ord-for-ord-oversettelse.** Gir stiv tekst med bokmålssyntaks. Omformuler setningen.
- **Blanding av valgfrie former.** *Å skrive* og *å kjøpa* i samme tekst virker uryddig.
- **«Dei» og «de».** På nynorsk er *dei* = de/dem (tredje person), mens *de* = dere (andre person flertall). Dette er en vanlig og meningsforstyrrende feil.
- **Utdaterte normer.** Det er ikke lenger skille mellom hovedformer og sideformer (læreboknormal) etter 2012. Bruk gjeldende Nynorskordboka, ikke eldre ordlister.
- **Feil målform i svar.** Et statsorgan som svarer en innbygger på bokmål etter en henvendelse på nynorsk, bryter språklova § 15.
- **Vask med feil målform.** Kalles `sprakvask` uten `mal: "nynorsk"`, vasker verktøyet til brukerens standard målform og kan gjøre teksten om til bokmål. Sjekk målformen i svaret fra verktøyet.

## Kilder og videre lesing

- Språklova (LOV-2021-05-21-42), særlig §§ 4, 10, 11, 13, 14 og 15. Bruk `sok_lov` og `hent_paragraf`.
- Språkrådet: rettskrivingsreformen for nynorsk 2012, råd om nynorsk og målbruk i staten (sprakradet.no).
- Nynorskordboka på ordbøkene.no.
- Relaterte ferdigheter: `sprakvask-borealis`, `klarsprak`.
