# Lab-ikonene i modellvelgeren

Ikonene er de ensfargede variantene (`fill="currentColor"`) fra LobeHub sin ikonpakke. De er kopiert uendret fra den
publiserte npm-pakken og hentes aldri fra nettet når Leiv kjører. `LabIkon.tsx` fjerner `<title>` og de faste målene
når ikonet vises. Pakken er **ikke** en avhengighet i `package.json`.

- Pakke: `@lobehub/icons-static-svg`, versjon **1.106.0** (lastet ned med `npm pack @lobehub/icons-static-svg` 29.11.2026)
- Kilde: https://github.com/lobehub/lobe-icons
- Lisens: MIT (teksten står nederst)

Navnene og merkene tilhører de respektive selskapene. Ikonene vises bare i modellvelgeren og i Innstillinger › Modeller,
der de viser hvem som har laget modellen.

| Fil i Leiv | Fil i pakken | Brukes for |
|---|---|---|
| `amazon.svg` | `icons/nova.svg` | Amazon (Nova-modellene) |
| `anthropic.svg` | `icons/anthropic.svg` | Kildearkiv. I appen vises et nøytralt ikon ved navnet Anthropic. |
| `cohere.svg` | `icons/cohere.svg` | Cohere |
| `deepseek.svg` | `icons/deepseek.svg` | DeepSeek |
| `google.svg` | `icons/google.svg` | Google (Gemini, Gemma) |
| `ibm.svg` | `icons/ibm.svg` | IBM (Granite) |
| `lmstudio.svg` | `icons/lmstudio.svg` | LM Studio (tilbyder) |
| `meta.svg` | `icons/meta.svg` | Meta (Llama) |
| `microsoft.svg` | `icons/microsoft.svg` | Microsoft (Phi) |
| `minimax.svg` | `icons/minimax.svg` | MiniMax |
| `mistral.svg` | `icons/mistral.svg` | Mistral AI |
| `moonshot.svg` | `icons/moonshot.svg` | Moonshot AI (Kimi) |
| `nvidia.svg` | `icons/nvidia.svg` | NVIDIA (Nemotron) |
| `ollama.svg` | `icons/ollama.svg` | Ollama (tilbyder) |
| `openai.svg` | `icons/openai.svg` | OpenAI |
| `openrouter.svg` | `icons/openrouter.svg` | OpenRouter (tilbyder) |
| `qwen.svg` | `icons/qwen.svg` | Qwen |
| `xai.svg` | `icons/xai.svg` | xAI (Grok) |
| `zhipu.svg` | `icons/zai.svg` | Z.ai / Zhipu (GLM) |

NB Borealis bruker Leivs eget nordlysikon (`IkonNordlys` i `LabIkon.tsx`), og ukjente laber bruker `IkonChip`.

## MIT-lisensen

```
MIT License

Copyright (c) 2023 LobeHub

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
