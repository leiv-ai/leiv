---
navn: forvaltningsvedtak
tittel: Enkeltvedtak etter forvaltningsloven
beskrivelse: Bruk når du skal skrive, vurdere eller kvalitetssikre et enkeltvedtak eller en klagebehandling.
kategori: jus
kilder: forvaltningsloven, forvaltningsforskriften, Sivilombudets uttalelser
---
# Enkeltvedtak etter forvaltningsloven

## Når brukes denne ferdigheten

Bruk ferdigheten når brukeren ber deg om å
- avklare om en avgjørelse er et enkeltvedtak (forvaltningsloven § 2 første ledd bokstav a og b),
- skrive forhåndsvarsel, vedtaksutkast eller underretningsbrev,
- kvalitetssikre et vedtak mot saksbehandlingsreglene,
- forberede en klagesak i underinstansen eller klageinstansen.

Du lager utkast og vurderinger. Et menneske med vedtaksmyndighet må kvalitetssikre og treffe vedtaket. Du gir ikke juridisk rådgivning med endelig virkning.

## Fremgangsmåte

1. **Slå opp lovteksten.** Bruk `hent_paragraf` for hver bestemmelse du skal vise til, og `sok_lov` for særlovens hjemmel. Ikke stol på hukommelsen. Forskrifter, som forvaltningsforskriften, finnes ikke i Leivs Lovdata-oppslag. Be brukeren kontrollere dem. Se ferdigheten `lovsok`.
2. **Sjekk hvilken forvaltningslov som gjelder.** Gjeldende lov er lov 10. februar 1967 (forvaltningsloven). En ny forvaltningslov (lov 20. juni 2025 nr. 81) er vedtatt, men trer i kraft fra den tiden Kongen bestemmer. Sjekk ikrafttredelse og eventuelle overgangsregler før du skriver noe, og si fra hvis du er usikker.
3. **Sjekk taushetsplikt og personvern.** Saken inneholder ofte opplysninger om noens personlige forhold (§ 13). Ikke send slike opplysninger til skytjenester før brukeren har bekreftet at det er lov. Bruk lokal modell eller anonymiserte data når du er i tvil.
4. **Klassifiser avgjørelsen.** Er det et vedtak (utøving av offentlig myndighet, bestemmende for rettigheter eller plikter) og gjelder det bestemte personer? Hvis ikke, gjelder ikke kapittel IV–VI.
5. **Avklar habilitet** (§ 6) for saksbehandler og beslutningstaker.
6. **Saksforberedelse.**
   - Gi veiledning etter § 11 og foreløpig svar etter § 11 a (i enkeltvedtakssaker senest når henvendelsen ikke kan besvares innen en måned, § 11 a tredje ledd).
   - Sørg for at saken er så godt opplyst som mulig (§ 17 første ledd). Opplysninger om parten som parten har rett til å se, skal forelegges til uttalelse (§ 17 andre ledd).
   - Gi partsinnsyn etter §§ 18 og 19 når det kreves.
7. **Forhåndsvarsel** (§ 16). Varsle part som ikke allerede har uttalt seg, med frist for uttalelse. Bruk unntakene i § 16 tredje ledd bare når de klart passer, og dokumenter hvorfor.
8. **Skriv vedtaket.**
   - Skriftlig (§ 23).
   - Begrunnelse samtidig med vedtaket (§ 24 første ledd). Unntak finnes i § 24 andre ledd, men ikke i klagesaker.
   - Begrunnelsens innhold (§ 25): reglene vedtaket bygger på, de faktiske forholdene og hovedhensynene ved skjønnsutøvelsen.
9. **Underretning** (§ 27). Opplys om klageadgang, klagefrist, klageinstans, framgangsmåte ved klage og retten til å se sakens dokumenter (§ 27 tredje ledd). Vurder opplysninger om fritt rettsråd, veiledningsplikten og sakskostnader (§ 27 fjerde ledd). Opplys om adgangen til å be om utsatt iverksetting når det er aktuelt (§ 42).
10. **Klagebehandling i underinstansen** (§ 33). Kontroller klagerett (§ 28), klagefrist (§§ 29–31) og formkrav (§ 32). Avvis, omgjør eller send saken til klageinstansen når den er tilrettelagt (§ 33 fjerde ledd).
11. **Klagebehandling i klageinstansen** (§ 34). Klageinstansen kan prøve alle sider av saken. Ved statlig prøving av kommunale vedtak skal det legges stor vekt på det kommunale selvstyret, og det skal gå fram av vedtaket hvordan dette er vektlagt (§ 34 andre ledd). Endring til skade for klageren er bare tillatt innenfor § 34 tredje ledd.
12. **Vurder sakskostnader** (§ 36) når vedtaket endres til gunst for parten.
13. **Språkvask.** Kjør all tekst som skal til mennesker gjennom `sprakvask` (NB Borealis) hvis verktøyet er tilgjengelig. Vedtak skal være i klart språk.
14. **Lever med forbehold.** Merk utkastet som utkast, list opp hva du er usikker på, og hva saksbehandler må kontrollere.

## Sjekkliste

- [ ] Alle paragrafhenvisninger er hentet med `hent_paragraf` og gjelder gjeldende lov
- [ ] Det er avklart om ny forvaltningslov har trådt i kraft
- [ ] Brukeren har bekreftet at personopplysninger kan behandles i valgt verktøy
- [ ] Avgjørelsen er klassifisert som enkeltvedtak, med begrunnelse
- [ ] Habilitet er vurdert
- [ ] Saken er tilstrekkelig opplyst, og opplysninger er forelagt parten
- [ ] Forhåndsvarsel er sendt, eller unntak er begrunnet
- [ ] Hjemmelen i særloven er angitt presist
- [ ] Begrunnelsen viser regler, faktum og hovedhensyn
- [ ] Underretningen opplyser om klageadgang, frist, klageinstans og dokumentinnsyn
- [ ] Klagefristen er regnet riktig fra mottakstidspunktet
- [ ] Teksten er språkvasket
- [ ] Usikkerhet er markert, og et menneske skal godkjenne

## Mal

```markdown
[Organets navn]                                    Vår ref.: [saksnr.]
                                                   Dato: [dato]
[Partens navn og adresse]

VEDTAK OM [KORT BESKRIVELSE]

Vedtak
[Organet] har [innvilget/avslått/pålagt] [hva], jf. [særlov] § [x] [ledd].

Bakgrunn
[Kort om søknaden/saken, datoer og hvilke opplysninger som foreligger.
Vis til partens egen framstilling der det passer, jf. forvaltningsloven § 25 andre ledd.]

Regelverk
[Gjengi eller forklar innholdet i hjemmelen så langt det trengs for at parten skal forstå vedtaket, jf. forvaltningsloven § 25 første ledd.]

Vurdering
[Subsumsjon: faktum opp mot vilkårene, ett vilkår av gangen.
Hovedhensyn ved skjønnsutøvelsen, jf. forvaltningsloven § 25 tredje ledd.
Kommentar til partens uttalelse etter forhåndsvarselet.]

Klageadgang
Du kan klage på vedtaket. Klagefristen er tre uker fra du mottok dette brevet, jf. forvaltningsloven §§ 28 og 29. Klagen sendes til [organet], som sender den videre til [klageinstans] dersom vi ikke endrer vedtaket.
Klagen bør vise til vedtaket, si hva du ønsker endret og begrunne dette.
Du har rett til å se dokumentene i saken, jf. forvaltningsloven §§ 18 og 19.
[Ved behov: utsatt iverksetting (§ 42), fritt rettsråd og sakskostnader (§ 36).]

Med hilsen
[Navn, tittel]

--- UTKAST LAGET AV KI-AGENT. MÅ KVALITETSSIKRES FØR UTSENDING. ---
Usikkerhet: [liste]
```

## Fallgruver

- Å behandle et enkeltvedtak som en «uformell beslutning» og hoppe over forhåndsvarsel og klageopplysning.
- Standardbegrunnelser som bare gjentar lovteksten uten konkret vurdering av faktum.
- Å vise til en hjemmel uten ledd, eller til feil versjon av loven etter en endring.
- Å blande sammen partsinnsyn etter forvaltningsloven og allmenn innsynsrett etter offentleglova.
- Å regne klagefristen fra vedtaksdato i stedet for fra når underretningen kom fram (§ 29 første ledd).
- Å avvise en for sen klage uten å vurdere § 31.
- Å anta at en feil alltid gjør vedtaket ugyldig, eller aldri gjør det. Se § 41 og vurder konkret.
- Å lime inn navn, fødselsnummer eller helseopplysninger i en skytjeneste uten avklaring.

## Kilder og videre lesing

- Forvaltningsloven: https://lovdata.no/lov/1967-02-10
- Ny forvaltningslov (ikke i kraft ved siste kontroll): https://lovdata.no/lov/2025-06-20-81, Prop. 79 L (2024–2025)
- Forvaltningsforskriften: https://lovdata.no (finnes ikke i Leivs Lovdata-oppslag; brukeren må kontrollere bestemmelsen før du siterer den)
- Sivilombudets uttalelser: https://www.sivilombudet.no
- Justis- og beredskapsdepartementets lovavdeling: tolkningsuttalelser på regjeringen.no
- Ferdighetene `lovsok`, `innsyn-offentleglova` og `personvern-gdpr`
