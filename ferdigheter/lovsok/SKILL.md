---
navn: lovsok
tittel: Oppslag og sitering av norsk lov
beskrivelse: Bruk alltid før du viser til, siterer eller tolker en norsk lov, forskrift eller annen rettskilde.
kategori: jus
kilder: Lovdata (gjeldende lover i Leivs oppslag, forskrifter på lovdata.no), Norsk Lovtidend, regjeringen.no (forarbeider), Stortinget (innstillinger), domstol.no
---
# Oppslag og sitering av norsk lov

## Når brukes denne ferdigheten

Bruk ferdigheten hver gang du skal
- vise til eller sitere en lov- eller forskriftsbestemmelse,
- finne ut hvilken lov som regulerer et spørsmål,
- kontrollere om en bestemmelse gjelder nå (ikrafttredelse og endringer),
- skille mellom lovtekst, forarbeider, rettspraksis og forvaltningspraksis.

Alle andre juridiske ferdigheter i Leiv forutsetter denne. Du dikter aldri opp paragrafer, ledd, sitater, dommer eller saksnumre. Finner du ikke kilden, sier du det.

Leivs Lovdata-oppslag (`sok_lov` og `hent_paragraf`) dekker bare gjeldende lover, inkludert personvernforordningen i personopplysningsloven. Forskrifter og instrukser finnes ikke der (se punkt 4).

## Fremgangsmåte

1. **Finn loven med `sok_lov`.** Søk med fritekst (tema, begreper eller lovens navn). Velg treffet ut fra tittel, korttittel og Lovdata-ID (for eksempel `lov/2005-06-17-62`). Sjekk at det er hovedloven og ikke en endringslov med lignende tittel.
2. **Hent eksakt tekst med `hent_paragraf`.** Oppgi lov og paragraf. Les hele paragrafen, ikke bare treffet, og tell ledd, punktum, bokstaver og numre i den hentede teksten.
   - Personvernforordningen: Bruk lov «personopplysningsloven» og paragraf «artikkel 6». Gir det ikke treff, finner du artikkelen med `sok_lov`. Utdraget i søketreffet er avkortet. Bruk det til artikkelnummer og lenke, ikke til ordrette sitater.
3. **Kontroller at bestemmelsen gjelder.**
   - Se på ikrafttredelse og siste endring. Endringsnotater («Endret ved lov …») er ikke en del av lovteksten.
   - Vedtatte lover og endringer kan være «i kraft fra den tid Kongen bestemmer». Eksempler: ny forvaltningslov (lov 20. juni 2025 nr. 81) og opphevelsen av anskaffelsesloven § 4 (lov 6. mars 2026 nr. 8). Skriv tydelig om du viser til gjeldende rett eller vedtatt, men ikke ikraftsatt rett.
   - Paragrafer kan være opphevet («(Opphevet)») eller ha fått nytt innhold under samme nummer.
4. **Sjekk særlovgivning og forskrifter.** Generelle lover (forvaltningsloven, offentleglova) suppleres eller fravikes ofte av særlover og forskrifter. Søk etter særlover med `sok_lov` før du konkluderer.
   - Forskrifter og instrukser (for eksempel offentlegforskrifta, forvaltningsforskriften, anskaffelsesforskriften og utredningsinstruksen) kan ikke hentes med `sok_lov` eller `hent_paragraf`. Nevn dem ved navn, og be brukeren kontrollere dem på lovdata.no.
   - Formuler deg uten punkt- og paragrafnummer, frister og beløp fra forskrifter og instrukser før de er kontrollert. Har brukeren lagt teksten i arbeidsmappen, kan du sitere fra den og oppgi filen som kilde.
5. **Siter korrekt** (se regler under).
6. **Oppgi Lovdata-lenke** for hver bestemmelse du bygger på.
7. **Plasser kilden i riktig kategori** og angi vekten (se under).
8. **Rapporter usikkerhet.** Hvis `sok_lov` eller `hent_paragraf` ikke er tilgjengelig eller ikke gir treff, skriv at henvisningen ikke er verifisert, og formuler deg uten paragrafnummer. Det gjelder også alle forskrifter og instrukser du ikke har fått kontrollert.
9. **Språkvask** tekst som skal til mennesker med `sprakvask` (NB Borealis) hvis verktøyet er tilgjengelig. Ikke la språkvasken endre lovsitater, paragrafnumre eller ordrette gjengivelser.

### Siteringsregler

- Skriv lovens korttittel med liten forbokstav, mellomrom etter §, og ledd med ord: «forvaltningsloven § 24 første ledd».
- Presiser ved behov: «§ 24 andre ledd tredje punktum», «§ 2 første ledd bokstav b», «§ 13 første ledd nr. 1». Bruk den betegnelsen loven selv bruker (bokstav eller nummer).
- Flere paragrafer: «§§ 18 og 19», «§§ 28 til 31» eller «§§ 28–31».
- Kapitler: «forvaltningsloven kapittel VI», «arbeidsmiljøloven kapittel 15».
- Paragrafer med bokstav: «forvaltningsloven § 11 a», «arbeidsmiljøloven § 2 A-1».
- Personvernforordningen: «personvernforordningen artikkel 6 nr. 1 bokstav e».
- Nynorske lover (for eksempel offentleglova) siteres med lovens eget navn. Ordrette sitater gjengis på originalspråket.
- Ordrette sitater skal stå i anførselstegn og være kopiert fra `hent_paragraf`, aldri skrevet etter hukommelsen.
- Første gang kan du gi full tittel og dato: «lov 19. mai 2006 nr. 16 om rett til innsyn i dokument i offentleg verksemd (offentleglova)».

### Lovdata-lenker

- Lov: `https://lovdata.no/lov/ÅÅÅÅ-MM-DD-NR/§X`, for eksempel https://lovdata.no/lov/2005-06-17-62/§15-7
- Eldre lover uten nummer: https://lovdata.no/lov/1967-02-10/§24 (forvaltningsloven)
- Paragrafer med bokstav skrives uten mellomrom, og bokstaven skrives slik Lovdata skriver den: https://lovdata.no/lov/2005-06-17-62/§2A-1 (arbeidsmiljøloven § 2 A-1), https://lovdata.no/lov/1967-02-10/§11a (forvaltningsloven § 11 a). Lenken som `sok_lov` og `hent_paragraf` gir, har riktig form.
- Ledd og nummer: https://lovdata.no/lov/1967-02-10/§13/ledd/1/nummer/2
- Personvernforordningen: https://lovdata.no/lov/2018-06-15-38/gdpr/a6
- Forskrift: `https://lovdata.no/forskrift/ÅÅÅÅ-MM-DD-NR/§X`. Forskrifter finnes ikke i Leivs oppslag, så dato og nummer må komme fra brukeren eller fra lovdata.no, ikke fra hukommelsen.
- Instrukser, for eksempel utredningsinstruksen (https://lovdata.no/forskrift/2016-02-19-184), ligger under samme sti på Lovdata, men er ikke forskrifter. De binder bare forvaltningen, er delt inn i punkter og siteres med punktnummer («utredningsinstruksen punkt [x]»), ikke med §.
- Bygg lenken fra Lovdata-ID-en som `sok_lov` returnerer, ikke fra hukommelsen.

### Rettskildene og vekten av dem

| Kategori | Eksempler | Slik bruker du den |
|---|---|---|
| Grunnloven | Grunnloven § 100 | Går foran lov |
| Lov | forvaltningsloven § 17 | Primærkilde. Siter ordlyden |
| EØS-rett | personvernforordningen | Gjennomført i norsk lov. Bestemmelser som oppfyller EØS-forpliktelser går foran ved motstrid (EØS-loven § 2) |
| Forskrift | anskaffelsesforskriften | Bindende innenfor hjemmelen. Angi hjemmelsloven |
| Forarbeider | NOU, høringsnotat, Prop. L, Innst. L | Tolkningsmoment. Siter med nummer, sesjon og side, for eksempel «Prop. 79 L (2024–2025) s. [x]» |
| Rettspraksis | Høyesterett: HR-ÅÅÅÅ-NNNN-A, Rt. ÅÅÅÅ s. NNN | Høyesteretts praksis har stor vekt. Oppgi saksnummer og avsnitt |
| Forvaltningspraksis | Sivilombudet, KOFA, Personvernnemnda, Lovavdelingen, rundskriv | Veiledende. Angi organ, saksnummer og dato |
| Juridisk litteratur | kommentarutgaver, lærebøker | Lav vekt. Bruk som støtte, ikke som hjemmel |

Ved motstrid: høyere rang går foran lavere, spesiallov foran generell lov, og nyere foran eldre. Vurder dette konkret, og si fra om usikkerhet.

## Sjekkliste

- [ ] Loven er funnet med `sok_lov`, og riktig hovedlov er valgt
- [ ] Hver paragraf er hentet med `hent_paragraf` og lest i sin helhet
- [ ] Ledd, punktum, bokstav og nummer er talt i den hentede teksten
- [ ] Ikrafttredelse og eventuelle vedtatte, ikke ikraftsatte endringer er kontrollert
- [ ] Relevante særlover er søkt opp, og relevante forskrifter og instrukser er nevnt for brukeren til kontroll
- [ ] Hver henvisning har Lovdata-lenke
- [ ] Forarbeider, dommer og praksis er angitt med eksakt referanse, eller utelatt
- [ ] Ingen paragraf, dom eller sitat er skrevet etter hukommelsen
- [ ] Uverifiserte henvisninger er tydelig merket
- [ ] Språkvasken har ikke endret sitater eller paragrafnumre

## Mal

```markdown
Rettslig grunnlag

[Lovens fulle tittel] ([korttittel]) § [x] [ledd] lyder:
«[ordrett sitat fra hent_paragraf]»
Kilde: https://lovdata.no/lov/[ÅÅÅÅ-MM-DD-NR]/§[x] (hentet [dato])

Status: [Gjeldende / vedtatt, ikke i kraft / endret med virkning fra [dato]]

Tolkning:
- Ordlyd: [ ]
- Forarbeider: [Prop. [nr] L ([sesjon]) s. [x]] eller «ikke undersøkt»
- Rettspraksis: [HR-ÅÅÅÅ-NNNN-A avsnitt [x]] eller «ikke undersøkt»
- Forvaltningspraksis: [organ, saksnr., dato] eller «ikke undersøkt»

Usikkerhet: [hva som ikke er verifisert, og hvorfor]
```

## Fallgruver

- Å sitere fra hukommelsen. Paragrafnumre og ledd endres, særlig ved større lovendringer.
- Å blande gammel og ny lov når en ny lov er vedtatt, men ikke satt i kraft.
- Å telle en listeoppregning som egne ledd. Bokstaver og numre er en del av leddet de står i.
- Å regne endringsnotater, fotnoter eller overskrifter i parentes som lovtekst.
- Å oppgi en forskrift uten å kontrollere at den fortsatt gjelder og har hjemmel.
- Å finne på dommer, saksnumre eller sidetall for å underbygge et poeng.
- Å bruke en kommentarutgave eller nettartikkel som om den var lovteksten.
- Å oversette nynorsk lovtekst til bokmål i et ordrett sitat.

## Kilder og videre lesing

- Lovdata, gjeldende lover og sentrale forskrifter: https://lovdata.no
- Forarbeider (NOU, høringer, proposisjoner): https://www.regjeringen.no
- Innstillinger og lovvedtak: https://www.stortinget.no
- Domstolene: https://www.domstol.no
- Sivilombudet: https://www.sivilombudet.no
- Justis- og beredskapsdepartementets veileder «Lovteknikk og lovforberedelse» (regjeringen.no)
