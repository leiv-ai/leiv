# Planlagte oppgaver

[Dokumentasjon](README.md) › Planlagte oppgaver

Under **Planlagt** kan du gi agenten oppgaver som kjører automatisk, for eksempel «Les e-posten fra i går og lag et sammendrag» hver hverdag kl. 07.30.

## Når

Én gang, hver uke på valgte dager, en dag i måneden eller et eget cron-uttrykk. Leiv viser de neste kjøringene i klarspråk før du lagrer, og regner med sommertid. Tidssonen er maskinens, eller Europe/Oslo hvis maskinen står på UTC (kan overstyres med `LEIV_TIDSSONE`). En oppgave kan ikke kjøre oftere enn hvert 5. minutt.

## Hva agenten får gjøre

Ingen er til stede for å godkjenne, så du velger på forhånd. Alt annet blir avslått automatisk, og agenten får beskjed om å lage et utkast i stedet.

| Tillatelse | Agenten kan | Blir avslått |
|---|---|---|
| **Bare lese og lage utkast** (standard) | lese filer i arbeidsmappen, lovdata, e-post og kalender, og åpne nettsteder du har godkjent for nettleseren | alle endringer, kommandoer, alt som sender noe ut og alle verktøy i koblinger Leiv ikke har gått gjennom |
| **Lage og endre filer i arbeidsmappen** | i tillegg lage og endre filer i arbeidsmappen og lage e-postutkast | kommandoer, sending, nettforespørsler, endringer hos andre tjenester, klikk og utfylling på nettsider (se under) og filer som får maskinen til å kjøre kommandoer senere (for eksempel `.bashrc` og `.git`) |
| **Full tilgang** | alt i arbeidsmappen, og i tillegg kommandoer i en beskyttet mappe når modellen og operativsystemet støtter det, søk på nettet og endringer i koblingene Leiv har gjennomgått | sending av e-post og annet som alltid krever et menneske, alle verktøy i koblinger Leiv ikke har gått gjennom (GitHub, Notion og egne MCP-servere), også de som er merket som lesende, og nettsteder som ikke er godkjent |

Planlagte oppgaver bruker «Om meg» og minnet, men kan ikke huske eller glemme noe (se [Om meg og minnet](personvern.md#om-meg-og-minnet)).

Uansett tillatelse får filverktøyene aldri lese eller endre Leivs egen datamappe (`~/.leiv`) eller vanlige filer med passord og nøkler (for eksempel `.ssh`, `.env` og `*.pem`). Velg en egen mappe med filene oppgaven trenger. Kommandoer kan endre eller slette filer i den uten at du får spørsmål underveis.

**Nettsteder.** En planlagt oppgave bruker bare nettsteder du har godkjent på forhånd i nettleseren eller i «Hent nettsider». Det gjelder nettleseren, verktøyet `hent_nettside` og alle nettadresser verktøyene i koblingene får, uansett tillatelse. Leiv kjenner igjen adresser som begynner med for eksempel `https://`. Adresser på maskinen og i det lokale nettverket kan aldri brukes. Kommandoer får ingen direkte nettverkstilgang. I en planlagt oppgave blokkerer nettleseren dessuten innhold fra andre nettsteder enn de godkjente. Det stopper vanlige klikk videre til andre nettsteder, men ikke alle videresendinger.

**Klikke og fylle ut på nettsider.** Som standard kan en planlagt oppgave bare lese og åpne nettsteder du har godkjent. Den kan ikke klikke, skrive, fylle ut eller sende inn skjemaer, for ingen følger med, og en nettside eller et dokument kan inneholde skjulte instrukser. Trenger oppgaven det, slår du på **«Klikke og fylle ut på nettsider»** for akkurat den oppgaven. Bryteren finnes bare med «Lage og endre filer i arbeidsmappen» eller «Full tilgang», og når oppgaven har en nettleser. Når den er på, står det rett under bryteren hva oppgaven da kan gjøre. Opplasting av filer krever uansett et menneske.

**Personopplysninger.** Bruker oppgaven en skymodell og leser en fil som ser ut til å inneholde fødselsnummer eller D-nummer, sendes ikke innholdet, for ingen er til stede for å svare på «Sende til sky?». Det står i resultatet som en avslått handling. Det gjelder også resultater fra Leivs kommandoverktøy (se [Trygghet og personvern](personvern.md#personopplysninger-før-skyen)).

## Resultatet

- Hver kjøring blir en egen samtale med oppgavens navn og tidspunktet, som du kan åpne og fortsette.
- Sammendraget under «Siste kjøringer» er starten på svaret. Sier agenten fra om instrukser den fant i det den leste, er det dette varselet som står i sammendraget, uansett hvor i svaret det står.
- Leiv varsler når kjøringen er ferdig eller feiler, og resultatet vises alltid som en samtale. Skrivebordsvarselet viser ikke tekst fra svaret, for det kan vises på skjermen mens andre ser på. Det sier bare at oppgaven er ferdig, og om agenten har sagt fra om instrukser eller fått avslått noe. Med **Innstillinger › Varsler › Send testvarsel** ser du at varslene kommer fram (se [Installasjon](installasjon.md#varsler-og-automatisk-oppstart)).
- **Var Leiv lukket?** Da kjøres oppgaven én gang ved neste oppstart, hvis det er under 12 timer siden og «Kjør hvis Leiv var slått av» er på. Ellers står den som «hoppet over».
- **Grenser:** Høyst to kjøringer går samtidig, og en kjøring stoppes etter 120 minutter.

Velg en modell som virker når du lager oppgaven. En lokal modell er et godt valg for faste, enkle oppgaver, men svært små modeller kan misforstå lange oppdrag.

«Standard» er standardmodellen din. Er den lokal og svarer ikke når oppgaven skal kjøre, stopper kjøringen med en feil. Du velger selv om oppgaven skal bruke en annen modell. Kjører oppgaven etter tidsplanen, venter den først opptil to minutter på at Ollama skal svare, for eksempel rett etter at maskinen har startet. Har du fjernet modellen en oppgave bruker, står det «Modellen finnes ikke lenger» i skjemaet, og oppgaven kjører ikke før du velger en annen modell.

Under «Modell» velger du også «Styrke», altså hvor mye modellen tenker før den svarer (se [Styrke](kontoer-og-modeller.md#styrke)).

## Leiv må kjøre

Oppgavene kjører bare når Leiv kjører og maskinen er på (ikke i dvale). Slå på **«Start Leiv når jeg logger inn»** under Planlagt, så starter Leiv i bakgrunnen når du logger inn.

Kjører du Leiv fra kildekoden, gjør du det samme fra kommandolinjen:

```bash
leiv autostart på        # macOS: LaunchAgent · Linux: systemd --user · Windows: Oppgaveplanlegging
leiv autostart status
leiv autostart av
```

Da starter `leiv tjeneste` i bakgrunnen når du logger inn. Tjenesten er den samme arbeidsflaten, bare uten å åpne nettleseren, så `leiv` åpner bare nettleseren mot den (på portene 4790–4799). Bare én Leiv-prosess kjører oppgavene om gangen. Har du likevel startet en ekstra Leiv (for eksempel med `--port`), kan du stoppe kjøringer fra den, men «Kjør nå» må gjøres i prosessen som kjører oppgavene.
