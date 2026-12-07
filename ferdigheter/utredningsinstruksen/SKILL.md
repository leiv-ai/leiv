---
navn: utredningsinstruksen
tittel: Utredning av statlige tiltak og kommunal saksutredning
beskrivelse: Bruk når du skal utrede et statlig tiltak etter utredningsinstruksen, forberede en høring eller skrive et kommunalt saksframlegg.
kategori: forvaltning
kilder: utredningsinstruksen, forvaltningsloven, kommuneloven, offentleglova, DFØs veiledning, Finansdepartementets rundskriv om samfunnsøkonomiske analyser
---
# Utredning av statlige tiltak og kommunal saksutredning

## Når brukes denne ferdigheten

Bruk ferdigheten når brukeren skal
- utrede et statlig tiltak (reform, regelendring, lov, forskrift, investering, omorganisering) etter utredningsinstruksen,
- skrive høringsnotat eller oppsummere høringsinnspill,
- forberede en forskrift etter forvaltningsloven kapittel VII,
- skrive saksframlegg til et folkevalgt organ i kommune eller fylkeskommune.

Utredningsinstruksen er fastsatt ved kongelig resolusjon 19. februar 2016 nr. 184 og gjelder for statlige forvaltningsorganer. Kommuner er ikke bundet av den, men spørsmålene er nyttige også der.

Du lager utkast og analyser. Fagansvarlig og ledelse må kvalitetssikre og ta stilling til anbefalingene. Si tydelig fra når grunnlaget er tynt eller tallene er usikre.

## Fremgangsmåte

1. **Slå opp gjeldende tekst.** Hent aktuelle lovbestemmelser med `sok_lov` og `hent_paragraf` før du siterer. Utredningsinstruksen og forskrifter kan ikke hentes på den måten, for Leivs Lovdata-oppslag dekker bare lover. Be brukeren kontrollere dem på lovdata.no eller legge teksten i arbeidsmappen. Ikke oppgi punktnummer eller frister fra hukommelsen. Formuler deg uten dem til teksten er kontrollert.
2. **Vern opplysninger.** Utkast kan være organinterne og kan inneholde taushetsbelagte opplysninger (forvaltningsloven § 13). Ikke send dem til skytjenester før brukeren har bekreftet at det er lov.
3. **Avklar oppdraget.** Hvem er beslutningstaker, hva er fristen, og hvilke rammer gjelder (budsjett, politiske føringer)?
4. **Besvar de seks spørsmålene i utredningsinstruksen**, i denne rekkefølgen:
   1. Hva er problemet, og hva vil vi oppnå?
   2. Hvilke tiltak er relevante?
   3. Hvilke prinsipielle spørsmål reiser tiltakene?
   4. Hva er de positive og negative virkningene av tiltakene, hvor varige er de, og hvem blir berørt?
   5. Hvilket tiltak anbefales, og hvorfor?
   6. Hva er forutsetningene for en vellykket gjennomføring?
5. **Ta alltid med nullalternativet** (videreføring av dagens situasjon) og minst ett reelt alternativ til det anbefalte tiltaket.
6. **Forholdsmessighet.** Omfanget og dybden av utredningen skal stå i forhold til tiltakets betydning og virkninger. Små tiltak kan utredes kort. Tiltak med vesentlige virkninger krever grundigere analyse, ofte samfunnsøkonomisk analyse etter Finansdepartementets rundskriv. Begrunn valgt nivå.
7. **Virkninger.** Beskriv virkninger for berørte grupper, næringsliv, kommuner, staten, miljø og klima, personvern, likestilling og andre relevante hensyn. Kvantifiser der det er mulig. Skill mellom tall du har kilde for, og anslag.
8. **Rettslige spørsmål.** Hjemmel, forholdet til Grunnloven og EØS-retten, behov for lov- eller forskriftsendring. Se `lovsok`.
9. **Høring.**
   - Utredningen sendes normalt på offentlig høring. Instruksen har regler om høringsfrist og om når fristen kan forkortes. Be brukeren kontrollere dem, og begrunn eventuelle avvik.
   - For forskrifter: berørte institusjoner og organisasjoner skal få uttale seg før forskriften fastsettes, endres eller oppheves (forvaltningsloven § 37 andre ledd), med de unntakene som følger av § 37 fjerde ledd. Se også formkravene i § 38.
   - Oppsummer høringsinnspillene saklig og vis hvordan de er fulgt opp.
10. **Kommunal saksutredning.**
    - Kommunedirektøren skal påse at saker til folkevalgte organer er forsvarlig utredet, og utredningen skal gi et faktisk og rettslig grunnlag for vedtak (kommuneloven § 13-1 tredje ledd).
    - Innkalling og saksdokumenter: kommuneloven § 11-3. Møteoffentlighet og lukking: § 11-5. Inhabilitet for folkevalgte: § 11-10. Lokalt reglement: § 11-12.
    - Saksframlegg med vedlegg til folkevalgte organer er som hovedregel ikke organinterne (offentleglova § 16 første ledd bokstav a). Skriv som om teksten blir offentlig.
    - Gjelder saken enkeltvedtak, gjelder i tillegg forvaltningsloven. Se `forvaltningsvedtak`.
11. **Språkvask** all tekst med `sprakvask` (NB Borealis) hvis verktøyet er tilgjengelig. Utredninger og saksframlegg skal være forståelige for folkevalgte og allmennheten.

## Sjekkliste

- [ ] Lovbestemmelser er hentet med `sok_lov`/`hent_paragraf`, og brukeren har kontrollert instruksen og forskriftene (eller de er nevnt uten punkt- og paragrafnummer)
- [ ] Brukeren har bekreftet at interne og taushetsbelagte opplysninger kan behandles i valgt verktøy
- [ ] Alle seks spørsmålene er besvart
- [ ] Nullalternativet og minst ett alternativ er vurdert
- [ ] Utredningsnivået er begrunnet ut fra forholdsmessighet
- [ ] Virkninger er beskrevet for alle berørte, med kilder og usikkerhet
- [ ] Rettslige spørsmål og hjemmel er avklart
- [ ] Høringsfrist og høringsinstanser er fastsatt etter gjeldende regler
- [ ] Kommunalt saksframlegg gir faktisk og rettslig grunnlag for vedtak
- [ ] Forslag til vedtak er presist og gjennomførbart
- [ ] Teksten er språkvasket og merket som utkast

## Mal

```markdown
UTREDNING – [tiltakets navn]                       Dato: [dato]
Ansvarlig: [enhet]   Nivå: [enkel / middels / omfattende], fordi [begrunnelse]

Sammendrag (maks. én side)

1. Hva er problemet, og hva vil vi oppnå?
2. Hvilke tiltak er relevante?
   Tiltak 0: Nullalternativet
   Tiltak A: [ ]
   Tiltak B: [ ]
3. Hvilke prinsipielle spørsmål reiser tiltakene?
4. Virkninger
   | Virkning | Berørte | Tiltak 0 | Tiltak A | Tiltak B | Kilde/usikkerhet |
5. Anbefaling og begrunnelse
6. Forutsetninger for vellykket gjennomføring
Vedlegg: rettslige forhold, beregninger, høringsliste

---
SAKSFRAMLEGG (kommune)
Saksnr.: [ ]   Utvalg: [ ]   Møtedato: [ ]
Kommunedirektørens forslag til vedtak: [presist, nummererte punkter]
Saken gjelder: [ ]
Bakgrunn og fakta: [ ]
Rettslig grunnlag: [lov og paragraf, hentet med hent_paragraf]
Alternativer: [ ]
Økonomiske og administrative konsekvenser: [ ]
Vurdering: [ ]
Konklusjon: [ ]

--- UTKAST LAGET AV KI-AGENT. MÅ KVALITETSSIKRES. ---
```

## Fallgruver

- Å starte med løsningen og skrive problembeskrivelsen i etterkant.
- Å utelate nullalternativet eller bare vurdere «stråmannsalternativer».
- Å presentere anslag som sikre tall, eller å utelate kilder.
- Å gjøre utredningen like omfattende for et lite tiltak som for en stor reform, eller omvendt.
- Å sette kortere høringsfrist enn reglene tillater uten begrunnelse.
- Å skrive saksframlegg med forslag til vedtak som ikke kan gjennomføres eller mangler hjemmel.
- Å skrive vurderinger i saksframlegget som om de er interne, selv om dokumentet blir offentlig.

## Kilder og videre lesing

- Utredningsinstruksen: https://lovdata.no/forskrift/2016-02-19-184
- DFØs veiledning til utredningsinstruksen og om samfunnsøkonomiske analyser: https://dfo.no
- Forvaltningsloven kapittel VII (forskrifter): https://lovdata.no/lov/1967-02-10
- Kommuneloven: https://lovdata.no/lov/2018-06-22-83
- Offentleglova: https://lovdata.no/lov/2006-05-19-16
- Ferdighetene `lovsok`, `forvaltningsvedtak` og `innsyn-offentleglova`
