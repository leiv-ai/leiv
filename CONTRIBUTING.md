# Bidra til Leiv

Takk for at du vil bidra! Leiv er et norsk prosjekt, og det skal merkes i alt vi lager.

## Språk
- **Alt brukeren ser, er på norsk** (bokmål som standard, nynorsk der det passer). Det gjelder grensesnitt, feilmeldinger, instrukser til agentene, ferdigheter og kurs.
- **Koden bruker norske navn** på funksjoner, variabler og filer (`lesKonfig`, `sprakvask`, `arbeidsmappe`). Unngå æ, ø og å i filnavn og kode-identifikatorer (`okter`, ikke `økter`). Tekst og kommentarer kan selvsagt ha æøå.
- Skriv i klarspråk: korte setninger, aktiv form, det viktigste først.

## Gjenbruk fra andre

Når du kopierer eller tilpasser kode, figurer, skrifter eller annet innhold, registrer det i [lisensoversikten](THIRD_PARTY_NOTICES.md) i samme endring. Oppgi filen i Leiv, lenke til originalen med versjon eller commit, rettighetshaveren, lisensen og hva du endret. Dette gjelder også når en KI-agent henter inn materialet.

Les vilkårene for den konkrete filen. Hvis tillatelsen til gjenbruk er uklar, avklar den før du tar filen inn. Behold originale merknader og lisenstekster ordrett. Legg nødvendige vedlegg i `vendor/lisenser/` og lenk til dem fra oversikten. Dersom lisensen krever tilgang til kildekoden, sørg for at mottakerne får tilgang til riktig versjon. Kontroller ved utgivelse at tekstene og kildevedleggene faktisk følger med nedlastingen.

## Ferdigheter og kurs
- Ferdigheter ligger i `ferdigheter/<navn>/SKILL.md` og følger formatet i [docs/utvikling.md](docs/utvikling.md#lag-egne-ferdigheter).
- Alle paragrafhenvisninger skal kontrolleres mot gjeldende lovtekst (`leiv lov vis <lov> <paragraf>`). Kan du ikke kontrollere noe, formuler det uten paragrafnummer.
- Kursmoduler ligger i `kurs/` og må ha en `oppdrag`-blokk (øvelse) og en `quiz`-blokk med gyldig JSON. Testene sjekker dette.

## Språkvask av innhold
Alt brukerrettet innhold (kurs, filmer, ferdigheter, dokumentasjon og tekster i grensesnittet) skal språkvaskes med NB Borealis før det publiseres. Du trenger Ollama med NB Borealis på maskinen.

1. **Forslag:** `npm run sprakvask -- --forslag kurs/05-godt-norsk.md` lar Borealis foreslå en ny versjon av hver tekst som ikke er vasket før. Forslagene havner i `ut/sprakvask/forslag.json`, og `ut/sprakvask/rapport.md` viser original, forslag, endringene og advarslene. Svarene lagres i `~/.leiv/sprakvask-buffer/`, så en avbrutt kjøring fortsetter der den slapp.
2. **Redaktørens beslutning:** Fyll inn `beslutning` for hver tekst i `forslag.json`:
   - `godtatt`: Borealis-teksten brukes.
   - `delvis`: skriv `sluttekst` og `grunn`. Sluttteksten vaskes én gang til neste gang du kjører `--forslag`.
   - `avvist`: skriv `grunn`.
   - `uendret`: Borealis endret ingenting. Dette er fylt inn på forhånd.

   Bruk Borealis' forslag med mindre det endrer fakta, UI-ord eller sitater, eller gjør teksten dårligere. Hvert avslag begrunnes i loggen.

   Kode, lenker, nettadresser, filnavn, `[plassholdere]` og markeringer i filmene byttes ut før vasken. Det som står i «», står synlig: endrer Borealis et sitat eller UI-ord, settes det tilbake, og advarselen viser forslaget. `godtatt` beholder da sitatet, og med `delvis` tar du forslaget inn selv. Er beskyttet tekst eller en lovhenvisning (`§ 14`, `artikkel 22`) endret, er forslaget utrygt og kan ikke godtas. Bruk `delvis`.
3. **Registrer:** `npm run sprakvask -- --registrer ut/sprakvask/forslag.json --skriv-inn` fører beslutningene i loggen `sprakvask.json` i rotmappen og skriver sluttteksten inn i filene.
4. **Sjekk:** `npm run sprakvask -- --sjekk` lister tekstene som mangler. Porten `test/kurs-sprakvask.test.ts` gjør det samme for `kurs/`.

For README og tekster i grensesnittet bruker du `--fil README.md` eller `--tekst "…" --kilde <fil>`. `npm run sprakvask -- --felt` viser hvilke felt i filmene som er med.

**Rydd i loggen:** Når en tekst skrives om eller slettes, blir den gamle posten liggende i `sprakvask.json`. `npm run sprakvask -- --rydd` fjerner postene for tekster som ikke lenger står i kurset, i markdown eller i koden. Med `--prov` ser du bare hva som ville blitt fjernet. Kjør den før en utgivelse.

**Målform:** Borealis skriver teksten om til målformen den får, så nynorsk som vaskes som bokmål, blir bokmål. Verktøyet gjetter målformen per tekst. I en film setter `"//": "sprakvask: nynorsk"` målformen for et objekt og alt under det, og på siden «Språkvask» følger `etter` målformen til kjøringen (`malform`). Ellers legger du fila eller teksten inn under `overstyr` i `sprakvask.json`. Et nynorsk sitat i en bokmålstekst setter du i «».

**Casene i Lær (`kurs/caser/`):** Porten tar med tekstene i hver `case.json` (feltene i `CASEFELT` i `scripts/sprakvask/uttrekk.ts`), tekstfilene i `filer/` og tekstkildene til Word-filene i `tekstkilde/`, og `kurs/caser/tekster.json`. En fil med feil med vilje, ordrett tale, stikkord eller nynorsk som skal stå, har `"sprakvask": false` og en grunn i `case.json`, og hoppes over. CSV, Excel, Word og tabellene fra SSB vaskes ikke. Vask en case med `npm run sprakvask -- --forslag kurs/caser/<id>`. Plassholdere (`{tittel}`), stier (`kilde/…`, `resultat/…`), kolonnelister med semikolon og UTKAST, USIKKER og OPPDIKTET står ordrett. Kontroller tall og datoer i fellene etter vasken.

**Skrivefeltet i filmene:** En melding som skrives i flere biter (eller etter en snarvei, med en @-omtale eller en retting), vaskes som meldingen den blir til. Endres meldingen, retter du bitene i `hendelser` likt for hånd. Advarselen sier fra, og porten stopper en bit som ikke lenger står i meldingen.

## Før du sender inn
```bash
npm run sjekk
npm test
npm run bygg
```

## Sikkerhet
- Verktøy som endrer filer eller kjører kommandoer, skal gå gjennom godkjenning i modusen «Spør først».
- Alle filstier skal gå gjennom `trygSti`, slik at agenten ikke kommer seg ut av arbeidsmappen.
- Serveren skal bare lytte på 127.0.0.1.
