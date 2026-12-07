---
navn: innsyn-offentleglova
tittel: Behandling av innsynskrav etter offentleglova
beskrivelse: Bruk når du skal vurdere et innsynskrav, skrive svar på innsyn, avslag med hjemmel eller forberede en klage på avslag.
kategori: forvaltning
kilder: offentleglova, offentlegforskrifta, forvaltningsloven, Sivilombudets uttalelser, Justisdepartementets rettleiar til offentleglova
---
# Behandling av innsynskrav etter offentleglova

## Når brukes denne ferdigheten

Bruk ferdigheten når en virksomhet har mottatt et krav om innsyn i saksdokumenter, journaler eller lignende registre, og du skal
- vurdere om dokumentet er omfattet av innsynsretten,
- vurdere unntak og merinnsyn,
- skrive svar (innsyn, delvis innsyn eller avslag),
- forberede klagebehandling.

Partsinnsyn i egen sak følger forvaltningsloven §§ 18 og 19, ikke offentleglova. Innsyn i egne personopplysninger følger personvernforordningen artikkel 15. Avklar hvilket regelsett kravet gjelder.

Du lager utkast og vurderinger. Et menneske i organet treffer avgjørelsen.

## Fremgangsmåte

1. **Slå opp lovteksten.** Hent hver bestemmelse med `hent_paragraf` før du siterer den. Offentleglova er skrevet på nynorsk. Bruk lovens navn og paragrafnummer slik de står. Offentlegforskrifta har egne unntak, men finnes ikke i Leivs Lovdata-oppslag. Nevn den uten paragrafnummer, og be brukeren kontrollere den på lovdata.no.
2. **Vern taushetsbelagte opplysninger.** Dokumentene kan inneholde opplysninger underlagt taushetsplikt (forvaltningsloven § 13). Ikke send dokumentene til skytjenester før brukeren har bekreftet at det er lov.
3. **Registrer mottaket og start fristen.** Kravet skal vurderes konkret og selvstendig og avgjøres uten ugrunnet opphold (offentleglova § 29 første ledd). Har innsynskreveren ikke fått svar innen fem arbeidsdager, regnes det som et avslag som kan påklages (§ 32 andre ledd). Sivilombudet har lagt til grunn at krav normalt skal avgjøres i løpet av få arbeidsdager. Si fra hvis fristen er i ferd med å gå ut.
4. **Avklar virkeområdet** (§ 2). Gjelder loven for virksomheten?
5. **Avklar om kravet er tilstrekkelig presist** (§ 28 andre ledd). Det må gjelde en bestemt sak eller i rimelig utstrekning saker av en bestemt art. Gi veiledning i stedet for å avslå hvis kravet kan presiseres.
6. **Avklar om det finnes et saksdokument** (§ 4). Vurder også om det kan kreves en sammenstilling fra databaser med enkle framgangsmåter (§ 9).
7. **Utgangspunktet er innsyn** (§ 3). Gå deretter gjennom mulige unntak, opplysning for opplysning:
   - Taushetsplikt: unntak er *pliktig* (§ 13 første ledd). Finn den konkrete bestemmelsen som pålegger taushetsplikt.
   - Organinterne dokumenter (§ 14) og dokumenter innhentet utenfra for intern saksforberedelse (§ 15). For kommuner og fylkeskommuner: sjekk begrensningene i § 16.
   - Andre unntak (§§ 17–26), for eksempel tilbud og protokoll i anskaffelser til leverandør er valgt (§ 23 tredje ledd), dokumenter i ansettelsessaker (§ 25 første ledd, men søkerlisten etter § 25 andre ledd), og fødselsnummer (§ 26 femte ledd).
   - Kontroller at vilkårene i bestemmelsen faktisk er oppfylt (for eksempel «påkravd» eller «nødvendig»).
8. **Vurder merinnsyn** (§ 11) for alle opplysninger som *kan* unntas. Organet bør gi innsyn når hensynet til offentlig innsyn veier tyngre enn behovet for unntak. Dokumenter avveiningen. Merinnsyn er ikke aktuelt for taushetsbelagte opplysninger.
9. **Del dokumentet.** Unnta bare de delene som har grunnlag. Resten av dokumentet kan bare unntas etter § 12.
10. **Skriv svaret.**
    - Ved innsyn: send dokumentet i egnet form (§ 30). Innsyn er som hovedregel gratis (§ 8).
    - Ved avslag (§ 31 første ledd): Avslaget skal være skriftlig og vise til bestemmelsen og til hvilket ledd, bokstav eller nummer som er brukt. Når § 13 brukes, skal det også vise til bestemmelsen som pålegger taushetsplikt. Opplys om klageadgang og klagefrist.
11. **Nærmere begrunnelse.** Innsynskreveren kan kreve nærmere begrunnelse innen tre uker. Den skal gis skriftlig snarest mulig og senest innen ti arbeidsdager (§ 31 andre ledd).
12. **Klage** (§ 32). Avgjørelser om å gi innsyn kan ikke påklages. Avslag påklages til nærmeste overordnede organ. For kommunale og fylkeskommunale organer er statsforvalteren klageinstans. Klagen skal forberedes og avgjøres uten ugrunnet opphold, og ellers gjelder forvaltningsloven kapittel VI så langt det passer (§ 32 tredje ledd).
13. **Språkvask** svaret med `sprakvask` (NB Borealis) hvis verktøyet er tilgjengelig.

## Sjekkliste

- [ ] Hjemlene er hentet med `hent_paragraf`
- [ ] Mottaksdato er registrert, og svarfrist er fulgt opp
- [ ] Det er avklart om kravet gjelder offentleglova, partsinnsyn eller personvern
- [ ] Hver unntatt opplysning har konkret hjemmel med ledd og bokstav
- [ ] Taushetsplikt er knyttet til en konkret lovbestemmelse
- [ ] Merinnsyn er vurdert og dokumentert for alle «kan»-unntak
- [ ] Dokumentet er sladdet i stedet for unntatt i sin helhet, eller § 12 er begrunnet
- [ ] Avslaget opplyser om klageadgang, klagefrist og retten til nærmere begrunnelse
- [ ] Ingen dokumenter er sendt til skytjenester uten avklaring
- [ ] Svaret er språkvasket og merket som utkast til saksbehandler

## Mal

```markdown
Svar på innsynskrav – [saksnr./dokumentnr.]

Vi viser til innsynskravet ditt mottatt [dato].

[Ved innsyn]
Du får innsyn i dokument [nr.]. Dokumentet er vedlagt.

[Ved delvis innsyn / avslag]
Du får [delvis innsyn i / ikke innsyn i] dokument [nr.].

Opplysningene [beskriv hvilke] er unntatt fra innsyn med hjemmel i offentleglova § [x] [ledd] [bokstav/nummer].
[Ved taushetsplikt: jf. offentleglova § 13 første ledd, jf. [lov] § [x].]

Vi har vurdert merinnsyn etter offentleglova § 11. [Kort begrunnelse for hvorfor behovet for unntak veier tyngre.] [Utelates ved taushetsplikt.]

Du kan be om en nærmere begrunnelse for avslaget innen tre uker fra du mottok dette svaret, jf. offentleglova § 31 andre ledd.

Du kan klage på avslaget til [klageinstans], jf. offentleglova § 32.
Klagefristen er tre uker fra du mottok dette svaret, jf. forvaltningsloven § 29. Klagen sendes til oss.

Med hilsen
[Navn]

--- UTKAST LAGET AV KI-AGENT. MÅ KVALITETSSIKRES. ---
```

## Fallgruver

- Å avslå med en generell henvisning til «offentleglova» eller «taushetsplikt» uten ledd, bokstav og konkret taushetspliktbestemmelse.
- Å unnta hele dokumentet når bare deler har grunnlag for unntak.
- Å glemme merinnsynsvurderingen eller å skrive den som en standardsetning uten konkret avveining.
- Å bruke § 14 på dokumenter som er sendt ut av organet, eller på dokumenter som inneholder organets endelige avgjørelse.
- Å bruke §§ 14 og 15 i kommunal sektor uten å sjekke § 16.
- Å la kravet ligge til fristen i § 32 andre ledd har gått ut.
- Å kreve begrunnelse for innsynskravet eller identitet fra innsynskreveren uten særskilt grunnlag.

## Kilder og videre lesing

- Offentleglova: https://lovdata.no/lov/2006-05-19-16
- Offentlegforskrifta: https://lovdata.no (ikke tilgjengelig i Leivs Lovdata-oppslag; brukeren må kontrollere bestemmelsen før du siterer den)
- Justis- og beredskapsdepartementets rettleiar til offentleglova (regjeringen.no)
- Sivilombudets uttalelser om innsyn: https://www.sivilombudet.no
- Ferdighetene `lovsok`, `forvaltningsvedtak` og `personvern-gdpr`
