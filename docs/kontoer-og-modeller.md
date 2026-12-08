# Kontoer og modeller

[Dokumentasjon](README.md) › Kontoer og modeller

Du velger selv hvilken KI som jobber i Leiv, og du kan ha flere. Alt settes opp i veiviseren eller under **Innstillinger › Kontoer**, uten terminal. Det finnes ingen Leiv-konto.

| Valg | Hva du trenger | Hvor samtalen går |
|---|---|---|
| API-nøkler | Nøkkel fra Anthropic, OpenAI eller Mistral | Leverandøren nøkkelen hører til |
| Gemini | API-nøkkel fra Google AI Studio | Google |
| OpenRouter | Nøkkel fra OpenRouter. Gir mange modeller med én nøkkel. | OpenRouter og leverandøren av modellen |
| Lokal modell | Ollama, LM Studio eller NB Borealis på maskinen | Ingen steder. Alt blir på maskinen. |
| Eget endepunkt | Adresse til en OpenAI-kompatibel tjeneste (for eksempel vLLM, Azure eller virksomhetens egen server). Bruk `https://` for en tjeneste på en annen maskin, også i ditt eget nettverk. | Den tjenesten. Et program på maskinen behandles som en skytjeneste til du bekrefter at modellen bare kjører der. |

## Hva er en API-nøkkel?

En API-nøkkel er en kode du lager hos leverandøren. Den kobler Leiv til kontoen din der, og du betaler per bruk. Prisen avhenger ofte av hvor mye tekst modellen leser og skriver. Bruken skjer på din egen konto, etter leverandørens vilkår. Lag nøkkelen her:

- Anthropic: [Anthropic Console](https://platform.claude.com/settings/keys)
- OpenAI: [OpenAI Platform](https://platform.openai.com/api-keys)
- Google: [Google AI Studio](https://aistudio.google.com/apikey) (se [Gemini](#gemini))
- Mistral: [Mistral-konsollen](https://console.mistral.ai/api-keys)
- OpenRouter: [OpenRouter](https://openrouter.ai/settings/keys)

Vil du ikke sende tekst ut av maskinen, velger du en [lokal modell](#lokale-modeller).

## Gemini

Gemini API er beregnet på utviklere som bruker tjenesten i arbeidet. Google krever at brukerne er minst 18 år. Apper som bruker denne tjenesten, kan heller ikke være rettet mot mindreårige eller være laget slik at mindreårige sannsynligvis vil bruke dem. I EØS, Sveits og Storbritannia krever Google betalt tilgang. [Googles vilkår for Gemini API](https://ai.google.dev/gemini-api/terms)

Lag en API-nøkkel i [Google AI Studio](https://aistudio.google.com/apikey) og lim den inn ved «Google Gemini» under API-nøklene. Leiv tester nøkkelen før den lagres. I Norge må nøkkelen høre til et prosjekt med betaling slått på. Med betalt tilgang bruker ikke Google innholdet ditt til å forbedre produktene sine.

## API-nøkler

I veiviseren, eller under Innstillinger › Kontoer, kan du legge inn API-nøkler fra Anthropic, OpenAI, Mistral og OpenRouter (se [Hva er en API-nøkkel?](#hva-er-en-api-nøkkel)). Leiv lagrer nøklene kryptert på maskinen din. Operativsystemets nøkkelring beskytter nøkkelen til å åpne dem. De står aldri i `konfig.json`, i logger eller i samtalene.

## Lokale modeller

Leiv finner [Ollama](https://ollama.com) og [LM Studio](https://lmstudio.ai) når de kjører på maskinen, og viser modellene du har lastet ned. En lokal modell sender ingenting ut av maskinen. Små modeller er raske, men gjør flere feil i lange oppdrag enn de store skymodellene.

## NB Borealis

[NB Borealis](https://ai.nb.no/borealis/) er Nasjonalbibliotekets norske språkmodell. Leiv bruker den lokalt til språkvask: teksten agenten skriver til mennesker, gjøres naturlig og korrekt på bokmål eller nynorsk. Etterpå kontrollerer Leiv at tall, datoer og lovhenvisninger fortsatt står der, og varsler hvis noe har falt bort eller kommet til, for eksempel en paragraf eller et navn som ikke sto i teksten.

- **4B** (cirka 3,3 GB) er rask og passer de fleste maskiner.
- **27B** (cirka 17 GB) gir bedre tekst, men trenger mye minne.

Hvis 27B går tregt, åpner du **Innstillinger › Språk og Borealis** og velger 4B. Er 4B allerede installert, kan du ta den i bruk med én gang. Ellers kan du laste den ned der.

Borealis kjører i Ollama og lastes ned fra Hugging Face. Modellen har egne lisensvilkår fra Nasjonalbiblioteket. Les dem før du tar den i bruk. Sier du nei takk, virker Leiv uten Borealis.

### Har du ikke Ollama?

Ollama er et gratis program som kjører språkmodeller på maskinen din. På Mac og Windows trykker du **Installer Ollama og NB Borealis for meg** i veiviseren eller under **Innstillinger › Språk og Borealis**. Da laster Leiv ned Ollama (trinn 1) og deretter NB Borealis (trinn 2). Du trenger ikke terminalen, Homebrew, winget eller et administratorpassord. Vil du bare ha Ollama, trykker du **Bare Ollama (uten NB Borealis)**. Under **Innstillinger › Modeller** kommer du til den samme siden med **Legg til modell › Ollama › Last ned**.

- **Størrelse og tid:** Ollama er cirka 250 MB på Mac og cirka 2 GB på Windows. NB Borealis 4B er cirka 3,3 GB. Med vanlig bredbånd tar det ofte 5–15 minutter på Mac. Du kan gå videre i veiviseren imens, og du kan avbryte nedlastingen når som helst.
- **Kontroll:** Leiv henter Ollamas egen utgivelse fra GitHub og kontrollerer at fila er hel (SHA-256 fra GitHub) og signert av Ollama, før den installeres. På Mac kontrollerer også macOS (Gatekeeper) at appen er godkjent av Apple. Stemmer ikke noe, installeres ingenting, og du får lenken til ollama.com.
- **Hvor:** På Mac legges Ollama i mappen Programmer i hjemmemappen din (`~/Applications/Ollama.app`). På Windows installerer Ollamas eget installasjonsprogram Ollama for deg alene (`%LOCALAPPDATA%\Programs\Ollama`). Har du Ollama fra før, eller kjører Ollama allerede, laster ikke Leiv ned noe, men starter den du har.
- **Når Ollama starter:** På Mac starter Leiv Ollama selv når Leiv starter, så NB Borealis virker også etter en omstart. På Windows starter Ollama av seg selv når du logger på. Installasjonen på Windows kan ikke avbrytes når den først er i gang.
- **Andre måter:** Under **Andre måter** finner du lenken til ollama.com, Homebrew eller winget, og **Jeg har installert Ollama selv, sjekk igjen**.
- **Linux:** Leiv kjører ikke installasjonsskript fra nettet. Installer Ollama med pakkebehandleren eller veiledningen på ollama.com.

Når NB Borealis kjører, sendes ingenting ut av maskinen.

## Modellvelgeren

Modellvelgeren i skrivefeltet viser alle modellene du har tilgang til, gruppert etter leverandør, med søk og favoritter. Modeller som krever installasjon eller nøkkel, har knappen for det rett i listen. Små ikoner viser hvem som har laget modellen.

**Bytte modell midt i en samtale.** Den nye modellen får med samtalen så langt, så mye som får plass. Er den for lang, kortes store verktøyresultater og vedlegg ned først, og så utelates de eldste meldingene. Under «Byttet til …» står det hva som følger med. Står det at noe ikke følger med, forklarer du sammenhengen i neste melding. Det Leiv har husket mens du brukte en lokal modell, sendes ikke til skymodeller før du tillater det (se [Om meg og minnet](personvern.md#om-meg-og-minnet)).

Ollama bruker bare cirka 4 000 tokens som standard på maskiner uten stort skjermkort. Leivs instruks og verktøyliste er alene lengre enn det. For modeller med verktøy, for eksempel Qwen3, ber Leiv derfor om plass til opptil 16 000 tokens, så modellen ser både instruksen og samtalen. Det bruker mer minne. Modeller uten verktøy, som NB Borealis, har en kortere instruks og bruker Ollamas standard. I LM Studio velger du hvor mange tokens modellen får plass til, når du laster den.

## Styrke

**Styrke** er hvor mye modellen tenker før den svarer. Høyere styrke gir grundigere svar på krevende oppgaver, men tar lengre tid og koster mer eller bruker mer av kvoten. Du velger styrke tre steder:

- nederst i modellvelgeren i skrivefeltet, under «Styrke». Valget gjelder samtalen fra neste melding.
- under **Innstillinger › KI-modeller**, som standard for nye samtaler med hver modell.
- i feltet «Styrke» når du lager en planlagt oppgave.

Du ser bare nivåene modellen har. Noen lokale modeller har bare «Av» og «På», og modeller uten styrke, som NB Borealis, viser ingenting. Velger du ikke selv, bruker Leiv «Høy» med Anthropic API. Andre tjenester bestemmer selv.
