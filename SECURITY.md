# Sikkerhet

Leiv kjører KI-agenter som leser og skriver filer, kjører kommandoer og kobler seg til e-post og kalender. Vi tar derfor alle meldinger om sårbarheter på alvor.

## Slik melder du en sårbarhet

Meld sårbarheter privat, ikke i en offentlig sak eller pull request. Bruk heller ikke **Gi tilbakemelding** i Leiv til dette. Saker på GitHub er offentlige, og sårbarheter skal meldes i skjemaet under.

1. Gå til fanen **Security** i [leiv-ai/leiv](https://github.com/leiv-ai/leiv/security).
2. Trykk **«Report a vulnerability»**, eller gå rett til [skjemaet for private meldinger](https://github.com/leiv-ai/leiv/security/advisories/new).

Bare du og vedlikeholderne ser meldingen. Hvis du ikke kommer inn i skjemaet, kan du skrive til [hei@hentleiv.no](mailto:hei@hentleiv.no). Beskriv kort hva det gjelder, uten å legge ved nøkler eller personopplysninger. Du kan skrive på norsk eller engelsk.

Ta med:

- versjonen av Leiv og operativsystemet
- hvilken del av Leiv det gjelder
- hva som skjer, og hva det kan føre til for brukeren
- hvordan vi kan få det til å skje, så kort som mulig

Ikke send med ekte personopplysninger, nøkler eller dokumenter. Prøv bare ut sårbarheter på din egen maskin og med dine egne kontoer.

## Hva som er med

- **Appen:** skrivebordsappen, vinduet, installasjonsfilene og installasjonen. Betaen gis foreløpig bare ut for Mac (dmg). Windows og Linux kommer senere.
- **Serveren:** tjenesten Leiv kjører på maskinen din, nøkkelen som beskytter den, og grensesnittet i nettleseren.
- **Agentene:**
  - verktøyene og godkjenningen i «Spør først»
  - sperrene rundt arbeidsmappen og Leivs egen datamappe
  - MCP-serveren (`leiv mcp`) som Claude Code, Codex og andre MCP-klienter kan starte
  - ferdighetene, planlagte oppgaver og koblingene (e-post, kalender og nettleser)
  - visningen av filer, figurer og HTML-sider
- **Nedlastinger Leiv gjør for deg:** talepakken og Ollama, og kontrollen av dem.
- **Byggeinnstillingene** (`src/bygginnstillinger.ts`). Det som er slått av i utgivelsene, skal ikke kunne slås på der.
- **Byggingen og utgivelsene** i dette repoet (arbeidsflytene i `.github/workflows/`).

## Hva som ikke er med

- **Feil i programmer og tjenester fra andre**, for eksempel Claude Code, Codex, Ollama, LM Studio, LibreOffice, Electron og selve KI-modellene. Meld dem til leverandøren. Bruker Leiv et slikt program på en utrygg måte, er det med.
- **Kjente begrensninger** som er beskrevet i [Trygghet og personvern](docs/personvern.md), for eksempel at en modell kan bli påvirket av instrukser i det den leser. Det er en sårbarhet når det fører til at Leiv gjør noe du ikke har godkjent, eller sender data ut uten at du vet om det.
- **Det du selv har gitt lov til**, for eksempel filendringer i en valgt prosjektmappe. Hvis agenten overskrider den tekniske tilgangsgrensen, vil vi ha beskjed også når «Full tilgang» er valgt.
- **Angrep som krever at noen allerede styrer brukerkontoen din** eller er administrator på maskinen.
- **Testdata i `test/`.** Nøklene og adressene der er falske eller offentlige og følger ikke med appen.

## Versjoner som får rettinger

Leiv er en betaversjon. Vi retter sårbarheter i den nyeste utgivelsen og i `main`. Eldre versjoner får ikke rettinger, så oppdater til den nyeste.

## Hva du kan vente deg

- Leiv vedlikeholdes av få personer. Vi prøver å svare innen en uke, men det kan ta lengre tid i ferier.
- Vi sier fra om vi kan gjenskape feilen og hva vi gjør videre. Vi kan ikke love en fast frist for rettingen, men vi holder deg oppdatert i meldingen.
- Når rettingen er ute, publiserer vi en sikkerhetsrådgivning. Vil du, nevner vi deg der.
- Vent med å gjøre sårbarheten kjent til rettingen er ute, eller til vi har avtalt en dato sammen.

Leiv har ingen dusør for sårbarheter.

## Ansvarlig bruk

Leiv gir agentene tilgang til filer, kommandoer, nettet og tjenester du kobler til. Det kan brukes til mye nyttig, men også misbrukes. Leiv advarer og spør før agenten gjør noe, men det er du som bestemmer. Du har ansvaret for det du ber agenten gjøre, og for det du godkjenner.

- Bruk Leiv bare på maskiner, filer, kontoer og systemer du eier eller har lov til å bruke. Det gjelder også når du prøver ut sårbarheter.
- Ikke bruk Leiv til å angripe, overvåke eller skade andre.
- Les advarselen før du velger «Tillat alltid» eller «Full tilgang», og gi ikke agenten mer tilgang enn oppgaven krever.
- Hvis du oppdager en sårbarhet i andres programmer eller tjenester, varsle eieren først, og vent med å offentliggjøre den.

Leiv kan ikke hindre alt misbruk. Sikringene gjør det vanskeligere og fanger mange feil, men de er ingen garanti. KI kan ta feil og kan bli påvirket av instrukser i det den leser. Reglene og ansvaret står i [brukervilkårene](BRUKERVILKAR.md), særlig i punkt 6, 8 og 9.
