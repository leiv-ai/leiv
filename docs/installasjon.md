# Installasjon

[Dokumentasjon](README.md) › Installasjon

## Systemkrav

| | |
|---|---|
| **Mac** | macOS 13 Ventura eller nyere, med Apple Silicon (M1 eller nyere) eller Intel |
| **Minne** | Med Claude, ChatGPT, Gemini eller andre skymodeller holder en vanlig arbeidsmaskin. Lokale modeller trenger mer, se under. |
| **Disk** | Plass til appen, og i tillegg til det du velger å laste ned: NB Borealis 4B (cirka 3,3 GB), NB Borealis 27B (cirka 17 GB) og talepakken (cirka 780 MB). |

NB Borealis 4B går på maskiner med 8 GB minne eller mer. 27B trenger mye minne, helst 32 GB eller et kraftig grafikkort. Leiv ser på maskinen din og anbefaler en størrelse.

## Last ned

Last ned Leiv fra [hentleiv.no](https://hentleiv.no). Alle versjonene ligger også under [Versjoner](https://github.com/leiv-ai/leiv/releases) på GitHub. Det finnes én pakke for Mac med Apple-brikke (`Leiv-mac-arm64.dmg`) og én for Mac med Intel (`Leiv-mac-x64.dmg`).

> **Dette er en betaversjon.** Leiv testes fortsatt og kan ha feil, så vær varsom. Les forslagene før du godkjenner dem, og ta sikkerhetskopi av viktige filer.

Betaen finnes bare for Mac. Windows og Linux kommer senere. Til da kan du [kjøre Leiv fra kildekoden](utvikling.md).

**Hvilken Mac har jeg?** Velg Apple-menyen › Om denne Macen. Står det «Brikke» og Apple M1, M2, M3 eller nyere, har du Apple Silicon. Står det «Prosessor» og Intel, velger du Intel-versjonen.

### Kontrollsummer

Under [Versjoner](https://github.com/leiv-ai/leiv/releases) finner du kontrollsummene for filene i hver versjon (`SHA256SUMS.txt`). Sammenlign med summen for akkurat den filen du har lastet ned.

- **Mac:** Legg `SHA256SUMS.txt` i samme mappe som dmg-filen, åpne Terminal i mappen og skriv `shasum -a 256 Leiv-mac-arm64.dmg`. Bruk filnavnet på din DMG. Sammenlign hele summen med raden for samme fil i `SHA256SUMS.txt`.

Signaturen viser hvem som har laget filen. Mac-utgaven er signert med Developer ID og notarisert av Apple.

Offentlige utgivelser har også en attestering fra GitHub for hver fil. Den viser at filen er bygget av arbeidsflyten i `leiv-ai/leiv`, og fra hvilken commit. Har du GitHubs kommandolinjeverktøy `gh`, kontrollerer du filen slik: `gh attestation verify Leiv-mac-arm64.dmg --repo leiv-ai/leiv`.

## Mac

Mac-utgaven er signert med Developer ID og notarisert av Apple.

1. Pakk ut zip-filen hvis du fikk en. Åpne dmg-filen og dra Leiv til Programmer. Åpner du Leiv rett fra dmg-filen eller fra Nedlastinger, spør Leiv én gang om den skal flytte seg til Programmer. Svar «Flytt til Programmer», så starter Leiv på nytt derfra. Ligger det en nyere Leiv i Programmer fra før, lar Leiv den ligge og sier fra.
2. Åpne Leiv fra Programmer. Spør macOS om du vil åpne appen første gang, trykker du «Åpne».

Første gang en agent jobber i Dokumenter, Skrivebord eller Nedlastinger, og første gang du bruker mikrofonen, spør macOS om Leiv skal få tilgang.

## Første oppstart

Introduksjonen har fire korte sider. De forklarer hva Leiv kan gjøre, hvordan modellene virker, hvilke modeller du kan bruke, og hvordan du velger en arbeidsmappe.

På den fjerde siden kan du beholde mappen som vises, velge en annen eller opprette **Dokumenter/Leiv**. Legg bare filene du trenger til oppgaven i mappen. Ber systemet om tilgang til Dokumenter, kan du avslå og velge en mappe et annet sted. Hvis Dokumenter allerede har en mappe som heter Leiv, kan du velge den selv.

Etter introduksjonen fortsetter oppsettet i appen.

1. **Velg hvilken KI Leiv skal jobbe med.**
   - *Lokal modell* i Ollama eller LM Studio, som du installerer fra nettsidene deres. En lokal modell er gratis, og teksten blir på maskinen din.
   - *API-nøkler* fra OpenRouter, Anthropic, OpenAI, Google Gemini eller Mistral. OpenRouter gir mange modeller med én nøkkel. Hver rad har en lenke til siden der du lager nøkkelen. Du betaler leverandøren per bruk, på din egen konto. Hos de fleste må du legge inn betaling før nøkkelen virker. Et ChatGPT- eller Claude-abonnement gir ikke en API-nøkkel.
   - *Eget endepunkt* for en OpenAI-kompatibel tjeneste.

   Du kan koble til flere modeller senere under **Innstillinger › Kontoer**. Les mer i [Kontoer og modeller](kontoer-og-modeller.md).
2. **NB Borealis.** Leiv anbefaler 4B eller 27B ut fra minnet og disken. Modellen kjører i Ollama. Steget kan hoppes over.
3. **Om deg.** Her kan du fortelle hvordan du vil at Leiv skal hjelpe deg. Du kan også hoppe over dette trinnet.
4. **Klar.** På Mac står bryteren **Python for Leiv**. Den er på som standard. Når du trykker Start, laster Leiv ned Python med vanlige pakker i bakgrunnen (cirka 76 MB), så agentene kan skrive og kjøre små programmer, for eksempel for tabeller og figurer. Du trenger ikke administratortilgang. Last ned lovdata (gjeldende lover fra Lovdata) og start kurset «Lær å jobbe med meg» hvis du vil. Velg **Personlig assistent** for å prøve Leiv til hverdagsoppgaver. Du kan også velge **Forskning og utdanning** eller **Administrativt arbeid**. Du velger retning første gang du åpner **Lær å bruke Leiv**, og kan bytte når du vil. Filmene i kurset ligger i `kurs/snutter/` og spilles av i Leiv, uten nedlasting.

Under **Innstillinger › Om Leiv** kan du velge **Vis introduksjonen** for å lese de fire sidene igjen. Velg **Kjør hele oppsettet** hvis du også vil se kontovalgene.

## Python for Leiv

Leiv kan installere sin egen Python på Mac. Python legges i `~/.leiv/python` og brukes bare av kommandoer i Leiv. Leiv endrer ikke PATH og ikke skallprofilen din, og Python du har fra før, blir som den er.

- **Hva du får:** Python 3.13 med numpy, pandas, matplotlib, openpyxl, python-docx og python-pptx. Leiv laster ned cirka 76 MB og bruker cirka 300 MB på disken. Under installasjonen trengs cirka 500 MB ledig plass.
- **Hvor det kommer fra:** Python hentes fra python-build-standalone på GitHub, og pakkene fra PyPI. Leiv kontrollerer hver fil mot kontrollsummen i Leiv før den tas i bruk. Se [Programvare fra andre](../THIRD_PARTY_NOTICES.md#python-for-leiv).
- **Installere, avbryte og fjerne:** under **Innstillinger › Python**. Avbryter du, eller noe går galt, blir ingenting endret. Etter at du har avbrutt, laster Leiv ikke ned Python igjen før du trykker **Installer**.
- **Nye versjoner:** Kommer en ny versjon av Leiv med nyere Python eller nyere pakker, laster Leiv den ned i bakgrunnen når Leiv starter. Den gamle brukes til den nye er ferdig installert og testet. Har du avbrutt, trykker du **Oppdater** under **Innstillinger › Python**.
- **Flere pakker:** Kommandoer i Leiv har ikke nett, så `pip install` virker ikke der. Pakkene er faste.
- **Har du Leiv fra før,** blir ingenting installert før du trykker **Installer**.

## Varsler og automatisk oppstart

- **Varsler.** Varsler fra Leiv, for eksempel når en planlagt oppgave er ferdig, kommer fra «Leiv». Første gang spør macOS om du vil tillate dem. Trykk **Innstillinger › Varsler › Send testvarsel** i Leiv for å se at de kommer fram. Kommer det ikke noe varsel, ser du etter Leiv under Systeminnstillinger › Varslinger (Mac) eller Innstillinger › System › Varsler (Windows).
- **Start Leiv når jeg logger inn** (under Planlagt) legger Leiv inn som påloggingsobjekt med navnet «Leiv». Leiv starter da uten vindu, og planlagte oppgaver kjører. Klikk på Leiv i Dock eller Start-menyen for å åpne vinduet.
- **Når du lukker vinduet.** På Mac kjører Leiv videre, så planlagte oppgaver går. Avslutt med ⌘Q. På Windows avsluttes Leiv når du lukker vinduet.

Appen bruker de samme dataene som `leiv` i terminalen (`~/.leiv`).

## Oppdatere

Leiv oppdaterer seg ikke selv ennå. Last ned den nye versjonen og legg den over den gamle: dra Leiv til Programmer og velg «Erstatt». Samtaler og innstillinger blir liggende. Det appvinduet husker selv, for eksempel tema, om sidepanelet er åpent, forslag du har lukket og hvor langt du kom i en film, kan bli nullstilt én gang etter en oppdatering.

## Avinstallere

Avslutt Leiv og dra den fra Programmer til papirkurven.

Dataene dine ligger i mappen `.leiv` i hjemmemappen din (`~/.leiv` på Mac, `C:\Users\<navn>\.leiv` på Windows): samtaler, innstillinger, nøkler, lovdata, talepakken og Python for Leiv. Slett mappen hvis du vil fjerne alt. Lokale modeller ligger i Ollama eller LM Studio og fjernes der.

Har du slått på «Start Leiv når jeg logger inn», må du slå det av før du avinstallerer.

## Hvis noe går galt

- **«Leiv kunne ikke starte».** Meldingen viser hvor loggfila ligger (`~/.leiv/logg/skrivebord.log`). Ta med den hvis du ber om hjelp, men les gjennom den først (se under).
- **«Leiv må åpnes på nytt».** Lukk Leiv og åpne appen igjen. Skjer det på nytt, ta med `~/.leiv/logg/skrivebord.log` når du ber om hjelp. Linjene med «Tilgang: 401» viser hvilke forespørsler Leiv avviste, men aldri selve nøkkelen.
- **Før du deler loggen.** Leiv skriver hjemmemappen som `~` (på Windows `%USERPROFILE%`) og planlagte oppgaver med id, ikke navn. Loggen kan likevel inneholde navn på filer og mapper og andre opplysninger om deg. Les gjennom den og fjern personopplysninger før du sender den til noen eller legger den ved en sak på GitHub. En sak på GitHub kan alle lese.
- **Varsler vises ikke.** Trykk **Innstillinger › Varsler › Send testvarsel** og se [Varsler og automatisk oppstart](#varsler-og-automatisk-oppstart). Resultatet av en planlagt oppgave står uansett som en samtale i Leiv.
