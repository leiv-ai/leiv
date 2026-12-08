---
navn: personvern-gdpr
tittel: Personvernvurderinger etter personvernforordningen og personopplysningsloven
beskrivelse: Bruk når du skal vurdere behandlingsgrunnlag, informasjonsplikt, DPIA, databehandleravtale, avvik eller bruk av KI på personopplysninger.
kategori: jus
kilder: personopplysningsloven, personvernforordningen (GDPR), Datatilsynets veiledere, Personvernnemndas avgjørelser
---
# Personvernvurderinger etter personvernforordningen og personopplysningsloven

## Når brukes denne ferdigheten

Bruk ferdigheten når brukeren skal
- starte en ny behandling av personopplysninger eller endre formålet med en eksisterende,
- vurdere behandlingsgrunnlag eller skrive personvernerklæring,
- vurdere om det trengs en vurdering av personvernkonsekvenser (DPIA),
- inngå eller kontrollere en databehandleravtale,
- håndtere et brudd på personopplysningssikkerheten (avvik),
- bruke KI-verktøy, inkludert denne harnessen, på personopplysninger.

Personvernforordningen gjelder som norsk lov gjennom personopplysningsloven § 1. Siter artiklene som «personvernforordningen artikkel 6 nr. 1 bokstav e».

Du lager utkast og vurderinger. Den behandlingsansvarlige og personvernombudet må kvalitetssikre og ta beslutningene.

## Fremgangsmåte

1. **Stopp før du behandler data.** Ikke send personopplysninger til skytjenester (inkludert eksterne språkmodeller) før brukeren har bekreftet at det er rettslig grunnlag, databehandleravtale og lovlig overføring. Gjelder saken et forvaltningsorgan, gjelder også taushetsplikten i forvaltningsloven § 13. Bruk syntetiske eller anonymiserte eksempler til du har bekreftelse.
2. **Slå opp teksten.** Hent paragrafene i personopplysningsloven med `hent_paragraf`. Forordningen ligger i samme lov i Lovdata, så bruk lovnavnet «personopplysningsloven», ikke «GDPR» eller «personvernforordningen». For en artikkel prøver du `hent_paragraf` med paragraf «artikkel 6». Gir det ikke treff, finner du artikkelen med `sok_lov` på overskriften eller innholdet (for eksempel «behandlingens lovlighet»). Treffet bekrefter artikkelnummer og lenke, men gir bare et utdrag. Siter da ikke ordrett, men gjengi innholdet med egne ord og be brukeren kontrollere ordlyden på lovdata.no. Sjekk særlovgivning med `sok_lov`.
3. **Kartlegg behandlingen.** Formål, kategorier av registrerte og opplysninger, kilder, mottakere, lagringstid, systemer, databehandlere og eventuelle overføringer til land utenfor EØS. Dette er også grunnlaget for protokollen etter artikkel 30.
4. **Rollefordeling.** Hvem er behandlingsansvarlig, felles behandlingsansvarlige og databehandler?
5. **Behandlingsgrunnlag** (artikkel 6 nr. 1). Velg ett grunnlag per formål og begrunn det.
   - For bokstav c og e må det finnes et supplerende rettsgrunnlag i nasjonal rett eller EØS-rett (artikkel 6 nr. 3). Finn og siter det.
   - Offentlige myndigheter kan ikke bruke bokstav f når de utfører sine oppgaver (artikkel 6 nr. 1 andre ledd).
   - Samtykke er sjelden egnet der det er en skjev maktbalanse, for eksempel mellom arbeidsgiver og arbeidstaker eller forvaltning og innbygger.
6. **Særlige kategorier** (artikkel 9). Finn unntak i artikkel 9 nr. 2, og eventuelt personopplysningsloven § 6 (arbeidsforhold), § 7 (tillatelse eller forskrift) eller § 9 (arkiv, forskning og statistikk). Opplysninger om straffedommer og lovovertredelser: se artikkel 10 og personopplysningsloven § 11. Fødselsnummer: personopplysningsloven § 12.
7. **Prinsippene** (artikkel 5). Kontroller formålsbegrensning, dataminimering, riktighet, lagringsbegrensning og integritet. Vurder innebygd personvern (artikkel 25).
8. **Informasjonsplikt** (artikkel 12–14). Velg artikkel 13 når opplysningene samles inn fra den registrerte, artikkel 14 når de hentes fra andre. Sjekk unntakene i personopplysningsloven § 16.
9. **DPIA** (artikkel 35). Vurder om behandlingen sannsynligvis gir høy risiko, særlig ved ny teknologi, profilering, særlige kategorier i stor skala eller systematisk overvåking (artikkel 35 nr. 3). Sjekk Datatilsynets liste over behandlinger som alltid krever DPIA. Rådfør med personvernombudet (artikkel 35 nr. 2). Er restrisikoen høy, kreves forhåndsdrøfting med Datatilsynet (artikkel 36).
10. **Databehandleravtale** (artikkel 28). Kontroller at avtalen dekker minimumsinnholdet i artikkel 28 nr. 3, og at underdatabehandlere krever forhåndstillatelse (artikkel 28 nr. 2).
11. **Sikkerhet** (artikkel 32). Tilgangsstyring, kryptering, logging, sletting.
12. **Avvik** (artikkel 33 og 34). Meld til Datatilsynet uten ugrunnet opphold og om mulig innen 72 timer etter at virksomheten fikk kjennskap til bruddet, med mindre det sannsynligvis ikke medfører risiko. Underrett de registrerte når det sannsynligvis gir høy risiko. Dokumenter alle avvik, også de som ikke meldes.
13. **Språkvask** tekst til registrerte og ledelse med `sprakvask` (NB Borealis) hvis verktøyet er tilgjengelig.

### Særlig om KI på personopplysninger

- **Nytt formål?** Bruk av eksisterende data i et KI-verktøy kan være et nytt formål. Vurder forenlighet (artikkel 6 nr. 4) eller nytt grunnlag.
- **Leverandør.** Avklar om leverandøren er databehandler, om den bruker data til egen trening, hvor data lagres, og om det skjer overføring utenfor EØS (kapittel V, artikkel 44 flg.).
- **Automatiserte avgjørelser.** Avgjørelser som utelukkende er basert på automatisert behandling, og som har rettsvirkning eller i betydelig grad påvirker den registrerte på tilsvarende måte, er bare tillatt på vilkårene i artikkel 22 nr. 2. I forvaltningen krever det typisk særskilt hjemmel i lov og egnede tiltak for å verne den registrerte (bokstav b), for eksempel skatteforvaltningsloven § 5-11 andre ledd. Når Leiv brukes, lager agenten bare utkast, og et menneske treffer vedtaket.
- **Lokale modeller.** Lokale modeller (for eksempel via Ollama) kan redusere overføringsrisikoen, men behandlingen krever fortsatt grunnlag, sikkerhet og protokoll.
- **DPIA.** Ny teknologi på personopplysninger utløser ofte DPIA. Gjør vurderingen før bruk.
- **KI-forordningen.** EUs KI-forordning (forordning (EU) 2024/1689) kan stille tilleggskrav. Sjekk med `sok_lov` om den er gjennomført i norsk rett og i kraft før du viser til den.

## Sjekkliste

- [ ] Brukeren har bekreftet at data kan behandles i valgt verktøy
- [ ] Paragrafer er hentet med `hent_paragraf`, og artikler er hentet med `hent_paragraf` eller funnet med `sok_lov`. Ordrette sitater er bare kopiert fra hentet tekst
- [ ] Behandlingen er kartlagt (formål, data, registrerte, mottakere, lagringstid)
- [ ] Roller er avklart
- [ ] Behandlingsgrunnlag er valgt per formål, med supplerende rettsgrunnlag ved bokstav c og e
- [ ] Unntak for særlige kategorier er angitt
- [ ] Informasjon til de registrerte er utformet
- [ ] Behovet for DPIA er vurdert og dokumentert
- [ ] Databehandleravtale foreligger og dekker artikkel 28 nr. 3
- [ ] Overføring utenfor EØS er vurdert
- [ ] Rutine for avvik og 72-timersfristen er kjent
- [ ] Personvernombudet er involvert der det finnes
- [ ] Usikkerhet er markert

## Mal

```markdown
PERSONVERNVURDERING – [behandlingens navn]   Versjon [x], [dato]
Behandlingsansvarlig: [virksomhet]   Personvernombud: [navn]

1. Formål og beskrivelse
2. Kategorier av registrerte og personopplysninger (særlige kategorier? ja/nei)
3. Kilder, mottakere, databehandlere, overføring utenfor EØS
4. Behandlingsgrunnlag
   Formål A: personvernforordningen artikkel 6 nr. 1 bokstav [x], jf. [supplerende rettsgrunnlag]. [Begrunnelse.]
   Artikkel 9 nr. 2 bokstav [x] / personopplysningsloven § [x]: [begrunnelse]
5. Prinsippene i artikkel 5: [vurdering per prinsipp]
6. Informasjon til de registrerte (artikkel 13/14): [hvordan og når]
7. Behov for DPIA (artikkel 35): [ja/nei, begrunnelse]
8. Risiko og tiltak: [risiko | sannsynlighet | konsekvens | tiltak | restrisiko]
9. KI-spesifikke forhold: [modell, lokal/sky, trening, menneskelig kontroll]
10. Konklusjon og oppfølging

--- UTKAST LAGET AV KI-AGENT. MÅ GODKJENNES AV BEHANDLINGSANSVARLIG. ---
Usikkerhet: [liste]
```

## Fallgruver

- Å velge samtykke som grunnlag i offentlig sektor eller arbeidsforhold uten å vurdere frivillighet.
- Å vise til artikkel 6 nr. 1 bokstav e uten å finne det supplerende rettsgrunnlaget.
- Å tro at pseudonymiserte data er anonyme. Pseudonymiserte data er fortsatt personopplysninger.
- Å regne 72-timersfristen fra når avviket skjedde, i stedet for fra når virksomheten fikk kjennskap til det.
- Å lime inn ekte personopplysninger i en ekstern språkmodell «bare for å teste».
- Å la et KI-verktøy i praksis treffe avgjørelser som formelt sies å være manuelle.
- Å glemme å oppdatere protokollen og personvernerklæringen etter endringer.

## Kilder og videre lesing

- Personopplysningsloven med personvernforordningen: https://lovdata.no/lov/2018-06-15-38
- Datatilsynet (veiledere, DPIA-liste, avviksmelding): https://www.datatilsynet.no
- Personvernnemnda: https://www.personvernnemnda.no
- Det europeiske personvernrådet (EDPB), retningslinjer: https://www.edpb.europa.eu
- Ferdighetene `lovsok`, `forvaltningsvedtak` og `arbeidsrett`
