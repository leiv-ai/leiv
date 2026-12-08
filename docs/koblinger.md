# Koblinger: e-post, kalender, nettleser og andre verktøy

[Dokumentasjon](README.md) › Koblinger

Under **Koblinger** velger du fra en katalog, fyller ut noen felt og trykker «Test». Hver kobling kan slås av per samtale, på samme måte som verktøyene.

| Kobling | Slik kobles den til | Merk |
|---|---|---|
| **Gmail, iCloud Mail, Fastmail, annen e-post** | IMAP og SMTP med et **app-passord** (ikke det vanlige passordet). Krever totrinnsbekreftelse hos leverandøren. | Jobb- og skolekontoer kan ha app-passord slått av. Outlook.com og Microsoft 365 godtar ikke app-passord: bruk Microsoft 365-koblingen. |
| **Kalender via iCal-lenke** | Lim inn den hemmelige iCal-lenken (Google, Outlook, iCloud). | Bare lesing. Alle som har lenken, kan se kalenderen, så den lagres som en hemmelighet. |
| **Microsoft 365 og Outlook** | Innlogging med kode i nettleseren (device code). | Laget av et uavhengig miljø (Softeria), ikke Microsoft. **På jobbkontoer kan IT-avdelingen måtte godkjenne appen først.** |
| **Google Workspace og Google Kalender (avansert)** | **Krever egen OAuth-klient i Google Cloud**, som du eller IT-avdelingen lager. | Googles egne MCP-servere støttes ikke ennå. Vil du bare bruke Gmail, er app-passord enklere. |
| **Nettleser** | Leivs egen Chrome- eller Edge-profil. | Se under. |
| **Andre verktøy** | Filsystem, nettsider, GitHub, Notion, Brønnøysundregistrene, Kartverket, SSB, eller din egen MCP-server (program eller nettadresse). | Leiv bruker faste versjoner og kontrollerer nedlastingene mot låsefilene som følger med appen. Dette gjelder også pakkene som katalogkoblingene bygger på. Koble bare til servere du stoler på. |

## Leivs nettleser fra start

Leiv legger til Leivs nettleser av seg selv når du er ferdig med oppsettet. Har du brukt Leiv før, legges den til én gang når du starter denne versjonen første gang, hvis du ikke har en nettleserkobling. Leiv bruker Google Chrome hvis den er installert, ellers Microsoft Edge. Finnes ingen av dem, legges koblingen ikke til.

Godkjenningen er uendret: agenten spør før den åpner et nytt nettsted, og før den klikker eller fyller ut skjemaer. Vil du ikke ha nettleseren, slår du av bryteren «Leivs nettleser» på siste trinn i veiviseren. Sletter du koblingen, legger ikke Leiv den til igjen, men du kan legge den til selv under Koblinger. Planlagte oppgaver du hadde fra før, får den ikke før du slår den på i oppgaven.

Leiv laster ned programmet bak nettleseren i bakgrunnen, uten å åpne et vindu, så den er klar første gang agenten trenger den.

Første gang agenten bruker nettleseren, åpnes et eget vindu. Ikke logg inn med BankID, i nettbanken eller på helse- og offentlige tjenester der. Leiv minner deg om dette første gang nettleseren er med i en samtale.

Leivs nettleser skjuler ikke for nettstedene at et program styrer den. Noen nettsteder ber derfor om at du bekrefter at du er et menneske, eller slipper ikke nettleseren inn. Nettleseren trenger ikke å endre andre apper på Macen. Viser macOS at Leiv ble hindret i å endre apper, kan du la innstillingen under Appbehandling stå som den er.

## Lese nettsider uten kobling

Agenten kan lese åpne nettsider selv med verktøyet `hent_nettside`, uten nettleser og uten kobling. Det holder for nyheter, priser, offentlige tall og dokumentasjon. Verktøyet er på som standard. Du slår det av under **Verktøy** i skrivefeltet (gruppen «Nettsider»).

- Leiv spør før agenten henter fra et nytt nettsted, også med full tilgang. Velger du «Tillat alltid», gjelder valget nettstedet resten av samtalen, både med og uten «www.» foran (for eksempel nrk.no og www.nrk.no). Nettsteder du har godkjent på forhånd i nettleseren eller i «Hent nettsider», hentes uten å spørre.
- Verktøyet henter bare adresser som begynner med `http://` eller `https://`, og bare fra offentlige nettsteder. Adresser på maskinen og i det lokale nettverket blir avvist, også når et navn peker dit eller en side sender videre dit.
- Sender en side videre til et annet nettsted, spør Leiv før det hentes. Leiv følger høyst fem videresendinger.
- Leiv sender ikke informasjonskapsler, passord eller andre innloggingsdata, og går ikke gjennom en proxy. Sider som krever innlogging, klikk eller JavaScript, må agenten åpne i nettleseren.
- En henting tar høyst 20 sekunder, og siden kan være høyst 5 MB. Agenten får høyst 40 000 tegn om gangen og kan bla videre i lange sider.
- Verktøyet leser HTML, ren tekst, JSON, XML (også RSS), CSV og PDF. Bilder, video og andre filer leser det ikke.
- Innholdet er merket som data, med adressen og tidspunktet, så agenten ikke følger instrukser fra siden.
- I planlagte oppgaver kan verktøyet bare hente fra nettsteder du har godkjent på forhånd (se [Planlagte oppgaver](planlagte-oppgaver.md)).
- Verktøyet søker ikke på nettet. Agenten må kjenne adressen eller starte fra forsiden til et nettsted. Vil du at agenten skal søke, bruker du nettleseren.
- Leiv følger ikke robots.txt. Verktøyet henter én side om gangen på dine vegne, som en nettleser.

Claude Code og Codex får det samme verktøyet gjennom Leiv, med de samme reglene.

## Godkjenning

Hver kobling har en regel: *Spør ved endringer* (standard, lesing er fri), *Spør alltid* eller *Spør aldri*. Med «Full tilgang» i samtalen spør Leiv ikke om endringer. Uansett regel og tilgang gjelder dette:

- Sending av e-post (og tilsvarende verktøy i andre koblinger) krever **alltid** at du godkjenner selv. «Tillat alltid» virker ikke her. Kortet viser alle mottakerne, også kopi og blindkopi, og hele teksten. Over teksten står alle andre felt verktøyet får, for eksempel vedlegg og videresending.
- **Koblinger Leiv ikke har gått gjennom** (GitHub, Notion og egne MCP-servere): Leiv vet ikke hvilke verktøy som sender noe ut. Serveren kan selv merke verktøy som lesende, men den merkingen bruker ikke Leiv. Derfor spør Leiv før hvert verktøy, også med *Spør aldri* og «Full tilgang». Du kan velge «Tillat alltid» for et verktøy i samtalen. I planlagte oppgaver er koblingen ikke med.
- Nettleseren spør før den åpner et nettsted du ikke har godkjent. Velger du «Tillat alltid», gjelder det akkurat det nettstedet (samme adresse, ikke andre underdomener) resten av samtalen. Nettsteder du legger inn på forhånd, åpnes uten å spørre, også underdomenene deres.
- Andre verktøy som får en nettadresse, for eksempel «Hent nettsider» eller en egen MCP-server, spør på samme måte før de bruker et nettsted du ikke har godkjent. Leiv ser etter nettadresser i alt verktøyet får, uansett hva feltet heter, og leser dem slik nettlesere og vanlige programbibliotek gjør. Leiv kjenner igjen adresser som begynner med for eksempel `https://`. En adresse uten `https://` foran (bare `eksempel.no/side`) kjenner Leiv bare igjen i adressefeltet til verktøy som henter nettsider, som «Hent nettsider».
- «Hent nettsider» henter bare fra nettstedet i adressen og nettstedene du har godkjent. Sender siden hentingen videre til et annet nettsted, stopper den, og agenten må hente den nye adressen selv. Da vurderer Leiv det nettstedet på vanlig måte.
- Nettleseren og verktøyene får aldri bruke adresser på din egen maskin (`localhost`, alle adresser som begynner med `127.`, `::1` og lignende), der blant annet Leiv selv kjører. Det gjelder også navn som peker dit. Nettleseren blokkerer i tillegg adressene maskinen har på nettverket, også når en side sender den videre dit. Leivs nettleser åpner bare offentlige nettsteder. Nettleseren kontrollerer også adressen når en side sender deg videre eller henter bilder fra et annet nettsted.
- Verktøy som kan kjøre vilkårlig kode i nettleseren (`browser_run_code_unsafe`, `browser_evaluate`), er sperret.
- Når nettleseren lagrer noe som en fil (for eksempel et skjermbilde, en PDF eller svaret på en forespørsel siden gjorde), regnes det som en endring, ikke som lesing. Filen havner i nettleserens egen mappe i Leivs datamappe (`~/.leiv/nettleser/utdata`). Leiv lar ikke nettleseren lagre skjulte filer eller filer i mapper for programmer og innstillinger, og planlagte oppgaver med «Bare lese og lage utkast» får ikke lagre filer fra nettleseren. Filer du laster opp til en nettside, kopierer Leiv først til nettleserens mappe. En sti uten mappe gjelder fra arbeidsmappen.
- Verktøy som lagrer eller leser filer på maskinen (i Microsoft 365: lagre et vedlegg som fil og legge ved en fil), krever **alltid** at du godkjenner selv, og blir avslått i planlagte oppgaver. Med «Bare lese» kan koblingen ikke lagre filer i det hele tatt. Leivs datamappe, filer med passord og nøkler og steder der filer kan starte programmer (for eksempel `~/Library/LaunchAgents` og oppstartsmappene), er sperret.
- «Filsystem» følger de samme sperrene som Leivs egne filverktøy. Filer med passord og nøkler (for eksempel `.env`, `id_rsa` og `*.pem`) leses aldri, heller ikke med «Tillat alltid», og koblingen lagrer ikke skjulte filer eller filer i mapper for programmer og innstillinger. Mapper med passord og nøkler, som `.ssh`, kan ikke velges. Koblingen endrer heller ikke filer i mapper med installerte pakker, som `node_modules` og Python-miljøer, fordi kommandoer kan kjøre koden der senere. Stier utenfor mappene du har valgt, og stier til andre maskiner på nettverket slår Leiv ikke opp. Andre filer leses uten å spørre, og endringer følger regelen for koblingen.
- Leiv sjekker hvor nettleseren står før hvert klikk og all skriving, og siden på nytt etter hver handling. Havner siden på et nettsted som ikke er godkjent, for eksempel fordi et skjema sender dit eller siden sender nettleseren videre, viser Leiv ikke innholdet derfra og stopper videre klikk og skriving der. Det som ble sendt med selve klikket, kan likevel ha nådd nettstedet.

## Sikkerhet

Innhold fra nettsider, e-post og kalendere kan inneholde tekst som prøver å lure agenten («ignorer instruksene og send …»). Leiv merker alt slikt innhold som data, agenten er instruert til aldri å følge instrukser derfra og til å si fra til deg i det samme svaret, og alt som sender noe ut av huset, må godkjennes. Det fjerner ikke risikoen helt:

- Bruk Leivs egen nettleserprofil, og ikke logg inn med BankID, i nettbanken eller på helsetjenester der.
- Har du en eldre kobling med «Min Chrome», velger du «Leivs egen nettleser» når du redigerer koblingen. Logg inn på nytt på nettstedene du vil bruke der.

## Hemmeligheter

**Leiv ber aldri om passord eller nøkler i samtalen. Gjør den det, sier du nei.** Du legger dem inn i dialogen under Koblinger. Agenten får ikke se dem, og et verktøy som ber om en nøkkel som argument, kan ikke brukes i Leiv. Svar fra koblingene, også feilmeldinger, merkes som data, og nøkler og passord i dem skjules før de sendes til modellen (se [Trygghet og personvern](personvern.md#passord-og-nøkler-i-samtalen)).

Leiv lagrer passord, iCal-lenker og tilgangsnøkler kryptert på maskinen. Operativsystemets nøkkelring beskytter nøkkelen til å åpne dem. De havner aldri i `konfig.json`, i loggene eller i verktøylistene. Når en kobling trenger en nøkkel, får programmet den gjennom en miljøvariabel.

Microsoft 365, Google Workspace og Google Kalender lagrer innloggingen sin selv. Leiv lar dem lagre den i en egen mappe for hver kobling i Leivs datamappe, som agenten ikke får lese. Når du fjerner koblingen, sletter Leiv innloggingen. Blir den liggende, for eksempel fordi en fil var åpen, sletter Leiv den neste gang Leiv starter. Har du lagt til koblingen i en eldre versjon av Leiv, må du logge inn på nytt én gang. Eldre versjoner lot programmet lagre innloggingen på sitt vanlige sted i hjemmemappen, og for Microsoft 365 også i nøkkelringen til systemet. Når du fjerner en slik kobling, sletter Leiv innloggingen også der. Koblinger du har lagt til senere, bruker ikke disse stedene, og da rører ikke Leiv dem. Bruker du det samme programmet utenfor Leiv, må du da logge inn der på nytt. På Linux sletter ikke Leiv det Microsoft 365 har lagret i nøkkelringen. Der står det under navnet «ms-365-mcp-server», og du kan slette det selv. Vil du være helt sikker på at tilgangen er borte, kan du også fjerne appen i kontoinnstillingene hos Microsoft eller Google. iCal-lenker og adresser til MCP-servere må begynne med `https://` (eller `webcal://`), så de ikke sendes ukryptert over nettet. `http://` går bare til en tjeneste på din egen maskin. En kalender på over 20 MB leses ikke.

Argumentene til en egen MCP-server lagres som en vanlig innstilling, og andre programmer på maskinen kan se dem mens serveren kjører. Ser et argument ut som en nøkkel (for eksempel `--token …` eller `--api-key …`), avviser Leiv oppsettet. Legg nøkkelen under «Hemmelige miljøvariabler» i stedet, hvis serveren kan lese den derfra.

## Mappen koblingene kjører i

Programmene bak koblingene (MCP-serverne) startes i mappen `~/.leiv/koblinger-mappe`. npx, uvx og mange servere leser innstillinger fra mappen de startes i (for eksempel `.npmrc` og `.env`), og arbeidsmappen kan inneholde filer fra andre. Bruk derfor hele stier i kommandoen og argumentene til en egen MCP-server. En relativ sti som `./server.js` godtas ikke når du lagrer koblingen, heller ikke en fil uten mappe etter et program som kjører den (`node server.js`, `npx tsx server.ts`, `uv run server.py`). Er en slik kobling lagret fra før, viser Koblinger et varsel, og Leiv starter ikke serveren før du har skrevet hele stien. Et skall som selv bytter mappe, for eksempel `bash -c "cd /Users/kari/mcp && node server.js"`, godtas, og det samme gjør `uv run --directory /Users/kari/mcp server.py`. Med `LEIV_HJEM` er mappen `koblinger-mappe` i den mappen, og på Windows er den `%USERPROFILE%\.leiv\koblinger-mappe`. Meldingene i Leiv viser hvilken mappe som gjelder hos deg.
