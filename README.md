<div align="center">

<h1><img src=".github/readme-assets/leiv-logo.svg" alt="" width="64" height="64" align="absmiddle" />&nbsp;<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme-assets/leiv-ordmerke-mork.svg"><img src=".github/readme-assets/leiv-ordmerke.svg" alt="Leiv" height="64" align="absmiddle" /></picture></h1>

En trygg arbeidsflate for KI-agenter, laget for norsk arbeidsliv.

<p><strong>Betaversjon:</strong> Leiv testes fortsatt og kan ha feil.</p>

<p>
<a href="LICENSE"><img src=".github/readme-assets/merke-lisens.svg" alt="Lisens: MIT" height="20" /></a>
<a href="https://github.com/leiv-ai/leiv/actions/workflows/ci.yml"><img src="https://github.com/leiv-ai/leiv/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI: typesjekk, tester og bygg" height="20" /></a>
</p>

<p><img src=".github/readme-assets/leiv-demo.webp" alt="Leiv i bruk: et oppdrag med vedlegg, valg av modell, godkjenning før en fil lages, lovsøk, språkvask med NB Borealis og tale til tekst" width="720" /></p>

<hr />

<p>Leiv gjør det enkelt å ta i bruk agentisk KI på norsk. KI-agentene gjør arbeidsoppgaver for deg: de leser og skriver dokumenter i mappene dine, slår opp i gjeldende lov og skriver godt norsk. Leiv spør før noe endres.</p>

<p>Du velger selv KI-modellen, og alt kjøres i samme app: europeiske modeller, lokale modeller på din egen maskin eller de store amerikanske og kinesiske modellene. Leiv er laget for norsk arbeidsliv, med norsk språk, norsk lov og norske rutiner. Kurset med filmer og øvingscaser lærer deg hvordan agentisk KI fungerer.</p>

<p>
<a href="https://github.com/leiv-ai/leiv/releases/latest/download/Leiv-mac-arm64.dmg"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme-assets/nedlasting-mac-mork.svg"><img src=".github/readme-assets/nedlasting-mac.svg" alt="Last ned Leiv for Mac med Apple Silicon" width="220" height="52" /></picture></a>
<a href="https://github.com/leiv-ai/leiv/releases/latest/download/Leiv-mac-x64.dmg"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme-assets/nedlasting-mac-intel-mork.svg"><img src=".github/readme-assets/nedlasting-mac-intel.svg" alt="Last ned Leiv for Mac med Intel" width="220" height="52" /></picture></a>
</p>

<p><a href="docs/README.md"><strong>Dokumentasjon</strong></a> · <a href="https://github.com/leiv-ai/leiv/releases"><strong>Versjoner</strong></a></p>

<p><sub>macOS 13 eller nyere · Betaversjon for Mac, signert og notarisert av Apple · Windows og Linux kommer senere</sub></p>

</div>

> [!WARNING]
> **Dette er en betaversjon.** Leiv testes fortsatt og kan ha feil, så vær forsiktig. Les forslagene før du godkjenner dem, og ta sikkerhetskopi av viktige filer. Windows og Linux kommer senere. Til da kan du [kjøre Leiv fra kildekoden](#for-utviklere).

## Kom i gang

Last ned Leiv fra [hentleiv.no](https://hentleiv.no) eller under [Versjoner](https://github.com/leiv-ai/leiv/releases). Velg pakken for Apple-brikke eller Intel. Du finner brikken under Apple-menyen › Om denne Macen.

Fant du en feil, eller savner du noe? [Opprett en sak](https://github.com/leiv-ai/leiv/issues/new/choose), så ser vi på den.

<details>
<summary><strong>Slik åpner du appen første gang</strong></summary>

**Mac.** Pakk ut zip-filen hvis du fikk en. Åpne dmg-filen og dra Leiv til Programmer. Åpne Leiv fra Programmer. Spør macOS om du vil åpne appen første gang, trykker du «Åpne». Mac-utgaven er signert med Developer ID og notarisert av Apple.

Hele veiledningen står i [Installasjon](docs/installasjon.md).

</details>

Første gang du åpner Leiv, tar en veiviser deg gjennom oppsettet, uten terminal. Du velger hvilken KI som skal jobbe, om du vil laste ned NB Borealis, og hvilken mappe agenten skal jobbe i. Se [Kontoer og modeller](docs/kontoer-og-modeller.md).

## Hva Leiv kan

- **Du velger KI-en.** Bruk en API-nøkkel fra Anthropic, OpenAI, Google eller Mistral, eller OpenRouter med mange modeller på én nøkkel. Du betaler leverandøren per bruk. Du kan også bruke en lokal modell i Ollama eller LM Studio, så samtalen blir på maskinen.
- **Agenten jobber i filene dine.** Den leser og skriver Word, Excel, PowerPoint og PDF i mappen du velger. I modusen *Spør først* godkjenner du hver endring og hver kommando som kan endre noe.
- **Analyse og figurer.** Agenten bruker Python og viser tabeller og figurer i panelet ved siden av samtalen. På Mac installerer Leiv sin egen Python uten administratorrettigheter.
- **Norsk lov.** Leiv søker i Lovdatas «Gjeldende lover» på maskinen din, og agentene henter eksakt lovtekst før de siterer. Norske ferdigheter hjelper med blant annet enkeltvedtak, innsyn, personvern, arbeidsrett, anskaffelser og høringssvar.
- **Godt norsk.** NB Borealis, språkmodellen til Nasjonalbiblioteket, vasker teksten din på bokmål eller nynorsk, lokalt på maskinen.
- **Tale, faste oppgaver og koblinger.** Snakk norsk til Leiv, gi agenten faste oppgaver og koble til e-post, kalender og nettleser. E-post sendes ikke uten at du godkjenner. Se [Planlagte oppgaver](docs/planlagte-oppgaver.md) og [Koblinger](docs/koblinger.md).

**I forskning og utdanning** kan du for eksempel be Leiv om dette:

- «Les artiklene i mappen Litteratur, og lag en tabell med problemstilling, metode, funn og kilde for hver.»
- «Analyser svarene i spørreundersøkelsen i data.xlsx, og lag figurer til kapittel 4.»
- «Lag en sensorveiledning til eksamensoppgaven.»

**I forvaltningen** kan du for eksempel be Leiv om dette:

- «Skriv et utkast til vedtak om tilskudd ut fra søknaden, med lovtekst fra Lovdata.»
- «Vurder innsynskravet etter offentleglova, og skriv et svar.»
- «Gjør notatet om til et saksframlegg, og kontroller tallene mot budsjettet i Excel.»

## Kurset

Velg **Lær å bruke Leiv** i sidepanelet. Alle retningene starter med hva en språkmodell og en KI-agent er. I **Personlig assistent** får du så fire korte øvelser om blant annet husholdningsbudsjett, handleliste og ukeplan. **Forskning og utdanning** og **Administrativt arbeid** (med maler, Excel og økonomi) har filmer og øvingsfiler.

Du velger retning første gang du åpner kurset, og kan bytte når du vil.

## Trygghet og personvern

- **Lokalt og uten konto.** Leiv kjører på maskinen din og tar bare imot forbindelser fra maskinen selv. Det finnes ingen Leiv-konto, og Leiv sender ingen bruksdata.
- **Du vet hvor dataene går.** Med en lokal modell blir samtalen på maskinen. Med en skymodell går samtalen og det agenten leser, til leverandøren du har valgt. Leverandøren kan lagre innholdet etter vilkårene for kontoen din. Ser en fil ut til å inneholde fødselsnummer, spør Leiv før den sendes.
- **Nøkkelen er din.** Du lager API-nøkkelen hos leverandøren, og Leiv lagrer den kryptert på maskinen din. Bruken skjer på din egen konto, etter leverandørens vilkår.

Les [brukervilkårene](BRUKERVILKAR.md) og [Trygghet og personvern](docs/personvern.md). Har du funnet en sårbarhet, ber vi deg melde den privat, slik det står i [SECURITY.md](SECURITY.md).

## Navnet

Leiv er oppkalt etter Leiv Harang (1902–1970), den første lederen av Nordlysobservatoriet i Tromsø. Observatoriet sto ferdig i 1928, og Harang ledet det fra 1928 til 1946. Nasjonalbibliotekets språkmodell NB Borealis ga Fabian Harang ideen til navnet. Borealis minnet ham om nordlyset og grandonkelen Leiv Harang. Leiv bruker NB Borealis til språkvask. Les mer i [Om Leiv](docs/om-leiv.md).

Fabian Harang og Erik Almedal har utviklet Leiv. Du kan kontakte dem på [hei@hentleiv.no](mailto:hei@hentleiv.no).

## For utviklere

Leiv kan også kjøres fra kildekoden, som en lokal tjeneste i nettleseren. Det krever [Node.js](https://nodejs.org) 22.22.2 eller senere i 22-serien, 24.15.0 eller senere i 24-serien, eller versjon 26 eller nyere.

```bash
git clone https://github.com/leiv-ai/leiv.git && cd leiv
npm ci
npm run bygg
node dist/cli.js
```

Kjør `npm run sjekk` og `npm test` før du sender inn en endring. Se [Utvikling](docs/utvikling.md) for kommandolinjen, arkitekturen, egne ferdigheter og bygging av skrivebordsappen. Les [CONTRIBUTING.md](CONTRIBUTING.md) og [atferdsreglene](CODE_OF_CONDUCT.md) før du bidrar.

## Lisens

Leiv er åpen kildekode under [MIT-lisensen](LICENSE). Programmer og skrifter fra andre som følger med, står i [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Lovdatas «Gjeldende lover» er åpne data under [NLOD 2.0](https://data.norge.no/nlod/no/2.0). NB Borealis og NB-Whisper er laget av [Nasjonalbiblioteket](https://ai.nb.no) og har egne lisensvilkår. Les dem før du tar modellene i bruk. Leiv laster ned modellene fra Hugging Face og distribuerer dem ikke selv.

Leiv er ikke laget av, godkjent av eller tilknyttet Anthropic, OpenAI eller Google. Claude, ChatGPT, Codex og Gemini er varemerker som tilhører disse selskapene, og andre navn og logoer tilhører eierne sine. Bruken trekkes fra din egen API-nøkkel etter leverandørens vilkår.
