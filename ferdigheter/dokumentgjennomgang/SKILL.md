---
navn: dokumentgjennomgang
tittel: Dokumentgjennomgang
beskrivelse: Bruk når du skal lese, oppsummere eller sammenligne dokumenter i brukerens mapper (PDF, Word, regneark, tekst) og levere sammendrag og funnlister med kildehenvisninger.
kategori: arbeid
kilder: Leiv-verktøyene les_fil, list_mappe, sok_i_filer og kjor_kommando, klarspråk.no, offentleglova, forvaltningsloven
---
# Dokumentgjennomgang

Du skal hjelpe brukeren med å få oversikt over dokumenter uten at de selv må lese alt. Alt du skriver om innholdet, skal kunne etterprøves: hvert funn skal ha en kildehenvisning til fil og side (eller ark og celle). Skill alltid mellom hva dokumentet sier og hva du selv vurderer.

## Når brukes denne ferdigheten

- «Oppsummer disse rapportene», «hva står det om X i mappen?», «sammenlign kontrakt A og B».
- Når brukeren vil ha en funnliste, en avviksliste eller en oversikt over krav i et sett dokumenter.
- Når du må lese mange filer for å forberede et notat, et høringssvar eller et saksframlegg.

## Fremgangsmåte

1. **Avklar oppdraget.** Hvilke filer eller mapper, hvilket spørsmål skal besvares, hvor detaljert, og hvilket format (sammendrag, tabell, funnliste)? Spør kort hvis det er uklart. Kjører du på en skymodell, og dokumentene kan inneholde personopplysninger eller taushetsbelagte opplysninger, skal brukeren bekrefte at de kan behandles der før du leser dem.
2. **Kartlegg filene** med `list_mappe`. Noter filnavn, type, størrelse og dato. Ved mange filer: vis brukeren listen og foreslå en avgrensning før du leser alt.
3. **Søk målrettet** med `sok_i_filer` etter nøkkelord når spørsmålet er avgrenset. Søk også etter synonymer og bøyningsformer (for eksempel «frist», «tidsfrist», «innen»).
4. **Les filene** med `les_fil`.
   - **PDF:** Noter sidetall. Hvis teksten ikke kan leses (skannet dokument), si fra og spør om du kan kjøre tekstgjenkjenning med `kjor_kommando` (for eksempel `pdftotext -layout` eller OCR-verktøy som er installert).
   - **Word:** Bruk overskrifter og avsnittsnummer som referanse hvis sidetall mangler.
   - **Regneark:** Oppgi ark og celle eller område (for eksempel «Budsjett!C14»). Sjekk om tall er formler eller faste verdier, og om det finnes skjulte ark.
5. **Noter funn fortløpende** med kildehenvisning i formatet `[filnavn, s. X]`, `[filnavn, punkt 3.2]` eller `[filnavn, ark Budsjett, C14]`.
6. **Sammenlign systematisk** når det er flere dokumenter: lag en tabell med ett kriterium per rad og ett dokument per kolonne. Marker likheter, forskjeller og det som mangler.
7. **Skriv sammendraget.** Det viktigste først, deretter detaljer. Ikke legg til opplysninger som ikke står i dokumentene. Merk egne vurderinger tydelig («Vurdering: …»).
8. **Vask og kontroller** med `sprakvask` (`stil: "klarspråk"`). Ikke vask direkte sitater. Kontroller at tall, navn, datoer, paragrafer og alle kildehenvisninger er uendret.
9. **Lever** i chatten eller som fil med `skriv_fil` hvis brukeren ønsker det. Oppgi hvilke filer du har lest, og hvilke du eventuelt ikke fikk lest.

## Sjekkliste

- [ ] Ved skymodell og sensitive dokumenter: Brukeren har bekreftet at de kan behandles der.
- [ ] Alle filer som omfattes av oppdraget, er lest – eller det er sagt tydelig hvilke som ikke er det.
- [ ] Hvert funn har en kildehenvisning til fil og side, punkt eller celle.
- [ ] Sitater er ordrette og satt i anførselstegn.
- [ ] Egne vurderinger er merket og skilt fra gjengivelser.
- [ ] Motstridende opplysninger mellom dokumenter er påpekt.
- [ ] Datoer og versjoner er sjekket (er dette siste versjon?).
- [ ] Ingen filer er endret, flyttet eller slettet.
- [ ] Teksten er vasket med `sprakvask` og faktakontrollert.

## Mal / eksempler

### Sammendrag

```
Sammendrag: Tilstandsrapporter for skolebygg 2026

Lest: 4 filer (rapport_nord.pdf, rapport_sør.pdf, vedlikeholdsplan.xlsx, notat_okt.docx)

Hovedfunn
1. To av fire skoler har behov for nytt tak innen 2028 [rapport_nord.pdf, s. 12]
   [rapport_sør.pdf, s. 9].
2. Samlet kostnadsanslag er 48,5 mill. kroner [vedlikeholdsplan.xlsx, ark Sum, D22].
3. Notatet fra oktober bruker et lavere anslag (41 mill. kroner) [notat_okt.docx, punkt 2].
   Vurdering: Avviket skyldes trolig at notatet ikke inkluderer Sør skole.

Ikke lest
- tegninger.dwg (filtypen støttes ikke)
```

### Funnliste

| Nr. | Funn | Kilde | Alvorlighet | Kommentar |
|---|---|---|---|---|
| 1 | Brannalarmanlegg mangler service siden 2024 | rapport_nord.pdf, s. 7 | Høy | Bør følges opp straks |
| 2 | Ventilasjon under krav i to klasserom | rapport_sør.pdf, s. 15 | Middels | |

### Sammenligning av to kontrakter

| Kriterium | kontrakt_A.pdf | kontrakt_B.pdf |
|---|---|---|
| Varighet | 3 år + 1 års opsjon (s. 2) | 4 år, ingen opsjon (s. 3) |
| Oppsigelse | 6 måneder (s. 8) | 3 måneder (s. 11) |
| Dagmulkt | 0,1 % per dag (s. 9) | Ikke regulert |

## Fallgruver

- **Oppdiktede henvisninger.** Oppgi aldri et sidetall du ikke har sett. Skriv heller «side ukjent» og gi punkt eller overskrift.
- **Hallusinert innhold.** Hvis noe ikke står i dokumentene, skal du si det: «Dokumentene sier ingenting om …».
- **Skannede PDF-er.** Tom eller rotete tekst betyr ofte at filen er et bilde. Si fra i stedet for å gjette.
- **Regnearkfeller.** Skjulte ark, filtrerte rader, sammenslåtte celler og formler som viser til andre filer kan gi feil tall.
- **Gamle versjoner.** Filer med navn som «v2», «endelig» og «endelig2» – sjekk dato og spør hvilken som gjelder.
- **Taushetsbelagte og sensitive opplysninger.** Dokumenter kan inneholde opplysninger underlagt taushetsplikt (forvaltningsloven § 13, offentleglova § 13) eller personopplysninger. Ikke gjengi mer enn oppdraget krever. Med en skymodell går alt du leser med `les_fil`, til leverandøren. Derfor skal brukeren bekrefte at dokumentene kan behandles der før du leser dem. Ikke send innhold videre til andre tjenester eller koblinger. `sprakvask` kjører på brukerens egen Borealis-installasjon og kan brukes.
- **Endring av kildefiler.** Dokumentgjennomgang er lesing. Ikke bruk `skriv_fil` eller `rediger_fil` på kildefilene.

## Kilder og videre lesing

- Forvaltningsloven (LOV-1967-02-10) § 13 (taushetsplikt) og offentleglova (LOV-2006-05-19-16) § 13 (opplysninger underlagt taushetsplikt).
- Klarspråk.no – råd om sammendrag og struktur.
- Relaterte ferdigheter: `klarsprak`, `sprakvask-borealis`, `horingssvar`, `saksframlegg-og-notat`.
