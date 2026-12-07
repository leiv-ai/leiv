---
navn: horingssvar
tittel: Høringssvar og høringsnotat
beskrivelse: Bruk når du skal finne en høring, skrive et høringssvar på vegne av brukeren eller en organisasjon, eller utarbeide et høringsnotat som skal sendes på høring.
kategori: forvaltning
kilder: Regjeringen.no (høringer), forvaltningsloven § 37, utredningsinstruksen, DFØ
---
# Høringssvar og høringsnotat

En høring er forvaltningens måte å innhente synspunkter på før den vedtar lover, forskrifter og andre viktige tiltak. Et **høringsnotat** er dokumentet som forklarer forslaget og sendes på høring. Et **høringssvar** (høringsuttalelse) er svaret fra en høringsinstans eller en privatperson. Høringssvar til departementene publiseres normalt på regjeringen.no og er offentlige.

## Når brukes denne ferdigheten

- Brukeren vil svare på en høring fra et departement, et direktorat, en kommune eller et annet offentlig organ.
- Brukeren vil vite hvilke høringer som er åpne innen et tema.
- Brukeren skal skrive et høringsnotat og høringsbrev for sin egen virksomhet.

## Fremgangsmåte

### A. Finne og forstå høringen

1. **Finn høringen.** Statlige høringer ligger på regjeringen.no under «Høringer» (filtrer på status «På høring», departement og tema). Direktorater og kommuner publiserer høringer på egne nettsider. Be brukeren lime inn lenken eller dokumentene hvis du ikke har nettilgang.
2. **Noter nøkkelopplysninger:** tittel, avsender, saksnummer/referanse, høringsfrist og hvordan svaret skal sendes inn (digitalt skjema, e-post eller brev).
3. **Les høringsnotatet** med `les_fil`. Merk deg hvilke konkrete spørsmål avsenderen ber om svar på, og hvilke paragrafer i lov- eller forskriftsutkastet som berører brukeren.
4. **Sjekk gjeldende rett** med `sok_lov` og `hent_paragraf`, slik at du forstår hva som faktisk endres.

### B. Skrive høringssvaret

5. **Avklar standpunkt med brukeren.** Hvem svarer (person, organisasjon), hva støttes, hva er de imot, og hvilke erfaringer eller tall kan underbygge synspunktene? Du skal ikke finne på standpunkter eller fakta.
6. **Skriv hovedsynspunktene først** – i et kort sammendrag øverst.
7. **Kommenter punkt for punkt** i samme rekkefølge som høringsnotatet, med henvisning til kapittel eller paragraf i utkastet.
8. **Gi konkrete endringsforslag.** Foreslå alternativ ordlyd der det er mulig. Det er mer nyttig enn generell kritikk.
9. **Begrunn med erfaring og konsekvenser** for dem brukeren representerer.
10. **Vask og kontroller** med `sprakvask` (`stil: "formell"` eller `"klarspråk"`). Kontroller at paragrafhenvisninger, tall og sitater fra høringsnotatet er uendret.
11. **Påminn om frist og innsending.** Gi brukeren ferdig tekst og fortell hvordan den skal sendes inn. Du sender ikke inn på vegne av brukeren uten uttrykkelig beskjed.

### C. Skrive et høringsnotat

12. Bruk malen under. Forklar gjeldende rett, forslaget og konsekvensene slik at også ikke-jurister forstår dem.
13. Sett høringsfrist i tråd med utredningsinstruksen (normalt tre måneder, og som hovedregel ikke kortere enn seks uker). Kontroller gjeldende krav før du foreslår frist.
14. Husk at forskrifter skal sendes på høring til berørte, jf. forvaltningsloven § 37 andre ledd (hent ordlyden med `hent_paragraf`).

## Sjekkliste

- [ ] Riktig høring, riktig avsender og riktig saksnummer er oppgitt.
- [ ] Fristen er notert og formidlet til brukeren.
- [ ] Hovedsynspunktene står i et sammendrag øverst.
- [ ] Hver kommentar viser til kapittel eller paragraf i høringsnotatet.
- [ ] Det er gitt konkrete endringsforslag der det er mulig.
- [ ] Standpunktene er brukerens egne – ingen påstander er funnet på.
- [ ] Teksten tåler å bli publisert (ingen personopplysninger eller interne forhold som ikke skal ut).
- [ ] Teksten er vasket med `sprakvask` og faktakontrollert.

## Mal / eksempler

### Høringssvar

```
[Avsender]                                         [Sted], [dato]
Til: [Departement/organ]
Deres ref.: [saksnummer]

Høringssvar – [tittel på høringen]

1. Sammendrag
[Organisasjon] støtter forslaget om ..., men går imot ... Vi foreslår særlig at ...

2. Om oss
[Én til tre setninger om hvem dere er og hvorfor saken berører dere.]

3. Merknader til forslaget
3.1 Til kapittel 4 – [tema]
    Vi støtter / går imot ... fordi ...
3.2 Til utkastet § 5 andre ledd
    Vi foreslår ny ordlyd: «...»
    Begrunnelse: ...

4. Andre forhold
[Konsekvenser som høringsnotatet ikke har vurdert.]

Med vennlig hilsen
[Navn, rolle]
[Kontaktinformasjon]
```

### Høringsnotat

```
Høringsnotat – [tittel]
Høringsfrist: [dato]

1. Hovedinnholdet i forslaget
2. Bakgrunn
3. Gjeldende rett
4. [Departementets/virksomhetens] vurderinger og forslag
   (per tema: problem – alternativer – forslag – begrunnelse)
5. Økonomiske og administrative konsekvenser
6. Merknader til de enkelte bestemmelsene
7. Lov- eller forskriftsutkast
Vedlegg: høringsliste
```

## Fallgruver

- **Generell misnøye uten forslag.** «Vi er kritiske til forslaget» uten begrunnelse og alternativ har liten effekt.
- **Svar på noe annet enn det som er på høring.** Hold deg til forslaget; andre ønsker kan nevnes kort til slutt.
- **Oversittet frist.** Sjekk fristen før du begynner. Ved behov kan brukeren be avsenderen om utsatt frist.
- **Offentlighet.** Høringssvar publiseres som regel med avsenders navn. Ta ikke med sensitive personopplysninger.
- **Feil paragrafhenvisninger.** Skill mellom gjeldende lov og paragrafnummeret i utkastet. Skriv for eksempel «utkastet § 5», ikke bare «§ 5».
- **Gamle versjoner.** Ny forvaltningslov (LOV-2025-06-20-81) er vedtatt, men ikke satt i kraft per i dag. Kontroller med `sok_lov` hvilken lov som gjelder når du henviser.

## Kilder og videre lesing

- Regjeringen.no – oversikt over høringer, høringsnotater og innkomne høringssvar.
- Forvaltningsloven (LOV-1967-02-10) § 37 – utredningsplikt, forhåndsvarsling og uttalelser fra interesserte ved forskrifter.
- Utredningsinstruksen og DFØs veiledning om høring og konsekvensutredning (dfo.no).
- Stortinget.no – om skriftlige innspill og høringer i Stortingets komiteer.
- Relaterte ferdigheter: `saksframlegg-og-notat`, `klarsprak`, `dokumentgjennomgang`.
