---
navn: figurer
tittel: Figurer og tabeller
beskrivelse: Bruk når du skal vise tall som en figur eller se etter mønstre i en tabell.
kategori: arbeid
kilder: Leiv, Vega-Lite 6
---
# Figurer og tabeller

## Når brukes denne ferdigheten

Bruk ferdigheten når brukeren vil se tall som en graf eller et diagram, vil ha en figur til en presentasjon eller et dokument, eller ber deg se etter mønstre i en CSV- eller Excel-fil.

Leiv tegner figurene selv. Du beskriver figuren med `lag_figur`, og Leiv lager en interaktiv figur (med verktøytips og menyer) i svaret og i panelet Filer, og en PNG-fil til presentasjoner og dokumenter. Du trenger verken Python, matplotlib eller en nettleser.

## Fremgangsmåte

1. **Les tabellen med `les_tabell`.** Du får kolonnene med type (tall, årstall, dato eller tekst), antall, tomme celler, sum, snitt, min og maks, og de første radene. Norske tall («1 234,5») og SSB-tegn («..», «:») leses riktig.
2. **Grupper når du sammenligner.** Med `grupper_etter` og `verdi` får du sum eller snitt per gruppe, størst først.
3. **Si hva som skiller seg ut.** Nevn det største og minste, utviklingen over tid og uvanlige verdier. Skriv tallene med norsk format («3 177,6 mrd. kr», «−3,0 %»).
4. **Bruk riktige kolonnenavn.** Navnene i `lag_figur` må være nøyaktig som i svaret fra `les_tabell`.

## Når passer en figur?

- En figur passer når brukeren skal se en utvikling, en sammenligning eller et mønster.
- Ett eller to tall skriver du heller i teksten.
- Når brukeren trenger nøyaktige verdier, lager du en tabell i svaret eller lenker til filen.
- Skal brukeren kunne sortere eller filtrere tabellen, lager du en CSV- eller Excel-fil og lenker til den alene i et avsnitt. I panelet Filer kan brukeren sortere og filtrere tabellen og se sammendrag. Lag ikke HTML for det.

## Velg figurtype etter jobben

| Jobben | Type i `lag_figur` |
|---|---|
| Utvikling over tid | `linje` (eller `areal` for en sum som vokser) |
| Sammenligning av grupper | `stolpe`, eller `liggende_stolpe` når navnene er lange eller gruppene er mange |
| Del av en helhet | stablede stolper (full form, se eksempel 3), eller `kake` bare med høyst seks deler |
| Sammenheng mellom to tall | `punkt` |
| Fordeling av ett tall | `histogram` |

## Gode figurer

- **Tittelen sier funnet**, ikke bare emnet: «BNP har vokst hvert år unntatt 2020» er bedre enn «BNP».
- **Undertittelen gir enhet og kilde**: «Mrd. kr, faste priser. Kilde: SSB».
- **Aksene har lesbare titler med enhet**: skriv `title` i full form («BNP, mrd. kr», ikke kolonnenavnet «BNP_mill_kr»). Er tallene på aksen i millioner og større enn 100 000, deler du dem på 1 000 og viser milliarder. Bruk samme enhet i figuren og i svaret.
- **Beskrivelsen** er én til to setninger om hva figuren viser og hovedfunnet. Den blir tekstalternativet (for skjermlesere) og bildeteksten i dokumenter.
- Årstall skrives uten tusenskille (2025, ikke 2 025). Leiv ordner det når kolonnen er et årstall.
- Aldri to y-akser. Lag heller to figurer.
- Høyst fire serier i samme figur. Slå sammen resten til «Andre».
- Vis alle radene. En utvikling over tid vises best som linje med alle årene.
- Bruk `meny` bare når brukeren ber om en meny, for eksempel for å bytte mellom nivå og vekst i samme figur. Det samme gjelder filtre og menyer i full form (`params` med `bind`). PNG-filen viser bare startverdien.

## Eksempler

### 1. Linje med meny (BNP)

Filen har kolonnene «år», «mål» og «verdi», med to mål: nivå og årlig vekst.

```json
{
  "navn": "bnp",
  "tittel": "BNP for Fastlands-Norge",
  "undertittel": "Mrd. kr og prosent, faste priser. Kilde: SSB",
  "beskrivelse": "BNP for Fastlands-Norge 2014–2025. Nivået stiger fra 2 690 til 3 178 mrd. kr, med et fall i 2020.",
  "data": { "fil": "data/bnp.csv" },
  "type": "linje",
  "x": "år",
  "y": "verdi",
  "meny": "mål",
  "format": "lysbilde"
}
```

### 2. Stolper som fremheves ved klikk (full form)

Klikk på en avdeling i forklaringen fremhever stolpene for den.

```json
{
  "navn": "sykefravaer-kvartal",
  "tittel": "Helse og omsorg har høyest sykefravær",
  "undertittel": "Prosent av avtalte dagsverk",
  "beskrivelse": "Sykefravær per avdeling og kvartal. Helse og omsorg ligger høyest i alle kvartaler.",
  "data": { "fil": "sykefravaer.csv" },
  "spesifikasjon": {
    "params": [{ "name": "valgt", "select": { "type": "point", "fields": ["avdeling"] }, "bind": "legend" }],
    "mark": { "type": "bar", "tooltip": true },
    "encoding": {
      "x": { "field": "kvartal", "type": "nominal", "title": null },
      "xOffset": { "field": "avdeling" },
      "y": { "field": "fravær", "type": "quantitative", "title": "Prosent" },
      "color": { "field": "avdeling", "type": "nominal", "title": null },
      "opacity": { "condition": { "param": "valgt", "value": 1 }, "value": 0.25 }
    }
  }
}
```

### 3. Stablede stolper (del av en helhet, full form)

```json
{
  "navn": "utgifter",
  "tittel": "Lønn er den største utgiften",
  "undertittel": "Mill. kr. Kilde: regnskapet",
  "beskrivelse": "Utgifter per år, fordelt på art. Lønn utgjør rundt to tredjedeler hvert år.",
  "data": { "fil": "regnskap.xlsx", "ark": "Utgifter" },
  "spesifikasjon": {
    "mark": { "type": "bar", "tooltip": true },
    "encoding": {
      "x": { "field": "år", "type": "ordinal", "title": null },
      "y": { "aggregate": "sum", "field": "beløp", "type": "quantitative", "stack": "zero", "title": "Mill. kr" },
      "color": { "field": "art", "type": "nominal", "title": null }
    }
  }
}
```

I enkel form (`stolpe` med `farge`) står stolpene ved siden av hverandre i stedet for oppå hverandre.

### 4. Punkter med intervallvalg (full form)

Brukeren kan dra et område i figuren for å se på et utsnitt.

```json
{
  "navn": "inntekt-utdanning",
  "tittel": "Høyere utdanning henger sammen med høyere inntekt",
  "undertittel": "Kommuner. Kilde: SSB",
  "beskrivelse": "Andel med høyere utdanning og median inntekt i 356 kommuner. Sammenhengen er tydelig positiv.",
  "data": { "fil": "data/kommuner.csv" },
  "spesifikasjon": {
    "params": [{ "name": "utsnitt", "select": { "type": "interval", "encodings": ["x"] } }],
    "mark": { "type": "point", "filled": true, "tooltip": true },
    "encoding": {
      "x": { "field": "andel høyere utdanning", "type": "quantitative", "title": "Andel med høyere utdanning (%)" },
      "y": { "field": "median inntekt", "type": "quantitative", "title": "Median inntekt (kr)" },
      "opacity": { "condition": { "param": "utsnitt", "value": 1 }, "value": 0.3 }
    }
  }
}
```

### 5. Små multipler (én liten figur per gruppe)

```json
{
  "navn": "befolkning-fylker",
  "tittel": "Folketallet vokser mest rundt de store byene",
  "undertittel": "Antall personer 1. januar. Kilde: SSB",
  "beskrivelse": "Folketall 2015–2025 i hvert fylke. Oslo og Akershus vokser mest, Nordland og Finnmark minst.",
  "data": { "fil": "befolkning.xlsx" },
  "spesifikasjon": {
    "facet": { "field": "fylke", "type": "nominal", "title": null },
    "columns": 4,
    "spec": {
      "width": 160,
      "height": 100,
      "mark": "line",
      "encoding": {
        "x": { "field": "år", "type": "ordinal", "title": null },
        "y": { "field": "folketall", "type": "quantitative", "title": null }
      }
    }
  }
}
```

Full form er en vanlig Vega-Lite 6-spesifikasjon. Dataene legger Leiv inn selv. Adresser (`url`), lenker (`href`), bilder og `bind.element` er ikke lov, og `config` brukes ikke: Leiv bruker sitt eget tema.

## Vise figuren

`lag_figur` gir tilbake en linje du skal bruke i svaret, for eksempel:

`![BNP for Fastlands-Norge 2014–2025.](figurer/bnp.vl.json "Figur 1: BNP for Fastlands-Norge")`

Den blir et interaktivt figurkort i svaret. Brukeren kan laste figuren ned som PNG, SVG og CSV, og åpne den i panelet Filer.

Les advarslene i svaret. Hvis en advarsel sier at figuren viser færre rader enn dataene, retter du figuren og lager den på nytt før du svarer brukeren. Det samme gjelder advarsler om titler og tall på aksene.

## Figuren i presentasjoner og dokumenter

Bruk PNG-filen fra `lag_figur` (sett `format` til «lysbilde» for presentasjoner og «dokument» for Word), og beskrivelsen som tekstalternativ.

PNG-filen viser det første valget i menyen. Trenger du et annet valg i presentasjonen, lager du en egen figur for det valget, uten meny.

**PowerPoint med python-pptx:**

```python
from pptx import Presentation
from pptx.util import Cm

prs = Presentation()
lysbilde = prs.slides.add_slide(prs.slide_layouts[6])
bilde = lysbilde.shapes.add_picture("figurer/bnp.png", Cm(1.5), Cm(1.5), width=Cm(22))
# Tekstalternativet
bilde._element.nvPicPr.cNvPr.set("descr", "BNP for Fastlands-Norge 2014–2025. Nivået stiger fra 2 690 til 3 178 mrd. kr.")
prs.save("presentasjon.pptx")
```

**Word med python-docx:**

```python
from docx import Document
from docx.shared import Cm

dok = Document()
dok.add_picture("figurer/bnp.png", width=Cm(16))
bilde = dok.inline_shapes[-1]
bilde._inline.docPr.set("descr", "BNP for Fastlands-Norge 2014–2025. Nivået stiger fra 2 690 til 3 178 mrd. kr.")
dok.add_paragraph("Figur 1: BNP for Fastlands-Norge. Kilde: SSB.")
dok.save("notat.docx")
```

**PowerPoint med pptxgenjs:**

```javascript
const pptxgen = require("pptxgenjs");
const pptx = new pptxgen();
const lysbilde = pptx.addSlide();
lysbilde.addImage({ path: "figurer/bnp.png", x: 0.5, y: 0.5, w: 9, h: 5.06, altText: "BNP for Fastlands-Norge 2014–2025." });
pptx.writeFile({ fileName: "presentasjon.pptx" });
```

Se på resultatet med `forhandsvis_fil` før du leverer.

## Når `lag_figur` ikke er nok

Trenger du noe `lag_figur` ikke kan (for eksempel et nettverk eller en animasjon), kan du lage én selvstendig HTML-fil med dataene i filen og lenke til den alene i et avsnitt. Leiv kjører den isolert og uten nett, og bare i skrivebordsappen. Chart.js og D3 finnes lokalt: `<script src="/vis/bib/chart.js"></script>` og `<script src="/vis/bib/d3.js"></script>`. Bruk ingen nettadresser, lenker eller kopieringsknapper.

## Sjekkliste

- [ ] Tabellen er lest med `les_tabell`, og kolonnenavnene i figuren er de samme.
- [ ] Figurtypen passer jobben (utvikling, sammenligning, del av helhet, sammenheng eller fordeling).
- [ ] Tittelen sier funnet, og undertittelen gir enhet og kilde.
- [ ] Beskrivelsen sier hva figuren viser og hovedfunnet, i én til to setninger.
- [ ] Høyst fire serier, ingen to y-akser, og årstall uten tusenskille.
- [ ] Svaret fra `lag_figur` har ingen advarsel om rader som mangler, eller du har rettet figuren.
- [ ] Figuren vises i svaret med linjen fra `lag_figur`.
- [ ] I presentasjoner og dokumenter brukes PNG-filen, med beskrivelsen som tekstalternativ.
