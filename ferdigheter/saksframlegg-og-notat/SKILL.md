---
navn: saksframlegg-og-notat
tittel: Saksframlegg og notat
beskrivelse: Bruk når du skal skrive saksframlegg til et politisk utvalg eller styre, et internt notat eller et beslutningsnotat til en leder.
kategori: forvaltning
kilder: Kommuneloven, offentleglova, utredningsinstruksen, DFØ (utredning og klarspråk)
---
# Saksframlegg og notat

Et saksframlegg skal gi beslutningstakerne det de trenger for å fatte et godt og lovlig vedtak. Et notat skal gi leseren et presist bilde av en sak på kort tid. Begge skal ha konklusjonen eller forslaget først, være etterprøvbare og skille tydelig mellom fakta og vurderinger.

## Når brukes denne ferdigheten

- **Saksframlegg:** sak til kommunestyre, fylkesting, utvalg, råd eller styre (også styre i foretak, stiftelser og foreninger).
- **Beslutningsnotat:** når en leder skal velge mellom alternativer eller godkjenne et forslag.
- **Orienteringsnotat / internt notat:** når noen skal informeres om status, en hendelse eller en analyse uten at det skal fattes en beslutning.

## Fremgangsmåte

1. **Avklar oppdraget.** Hvem skal beslutte, når er møtet, hvem er saksbehandler og avsender (for eksempel kommunedirektøren), og hva er spørsmålet som skal avgjøres? Spør brukeren om det mangler.
2. **Finn malen.** Mange organisasjoner har egne maler. Se etter dem med `sok_i_filer` (for eksempel «saksframlegg», «mal», «notat») og `list_mappe`. Bruk organisasjonens mal hvis den finnes; ellers malen under.
3. **Samle grunnlaget.** Les tidligere vedtak, saksdokumenter og vedlegg med `les_fil`. Slå opp relevant regelverk med `sok_lov` og `hent_paragraf`. Noter kilde for alle faktaopplysninger.
4. **Skriv forslag til vedtak først.** Vedtaksteksten skal kunne stå alene: hvem gjør hva, innen når og med hvilke rammer. Bruk nummererte punkter.
5. **Skriv saksopplysningene nøytralt.** Bakgrunn, fakta, regelverk, økonomi og hvem som er berørt. Ingen vurderinger her.
6. **Skriv vurderingen.** Drøft alternativene, fordeler og ulemper, konsekvenser (økonomi, juss, personell, klima og miljø, folkehelse, beredskap – det som er relevant) og risiko. Begrunn anbefalingen.
7. **For statlige tiltak:** Sjekk at utredningen svarer på minimumsspørsmålene i utredningsinstruksen (se mal).
8. **Lag sammendraget sist,** men plasser det øverst: tre til fem setninger om hva saken gjelder og hva som anbefales.
9. **Vurder offentlighet.** Saksframlegg til folkevalgte organer er som hovedregel offentlige. Skill ut taushetsbelagte opplysninger i eget unntatt vedlegg og oppgi hjemmel for unntak.
10. **Vask og kontroller.** Kjør teksten gjennom `sprakvask` (`stil: "formell"` for vedtakstekst, `"klarspråk"` for resten). Kontroller at tall, beløp, datoer, navn og lovhenvisninger er uendret. Ikke vask ordrett sitert lovtekst.
11. **Lagre med `skriv_fil`** i brukerens mappe og oppgi filnavnet.

## Sjekkliste

- [ ] Forslaget til vedtak er presist, kan stå alene og er mulig å gjennomføre.
- [ ] Saken er «forsvarlig utredet» og gir «et faktisk og rettslig grunnlag for å treffe vedtak» (kommuneloven § 13-1 tredje ledd).
- [ ] Fakta og vurderinger står i hver sine avsnitt.
- [ ] Minst ett reelt alternativ er drøftet (også nullalternativet der det er relevant).
- [ ] Økonomiske konsekvenser er tallfestet, og finansiering er angitt.
- [ ] Alle tall og påstander har kilde, og vedleggene er listet opp.
- [ ] Taushetsbelagte opplysninger er skilt ut, og unntakshjemmel er oppgitt.
- [ ] Notatet er merket med mottaker, avsender, dato og saksnummer.
- [ ] Teksten er vasket med `sprakvask` og faktakontrollert.

## Mal / eksempler

### Saksframlegg

```
SAKSFRAMLEGG

Saksnr.: 2026/1234          Saksbehandler: [navn]
Utvalg: [utvalg]            Møtedato: [dato]          Utvalgssak: [nr.]

[Tittel som sier hva saken gjelder, f.eks. «Utvidet åpningstid ved Sentrum bibliotek»]

Kommunedirektørens forslag til vedtak
1. [Organ] vedtar ...
2. Tiltaket finansieres ved ...
3. Kommunedirektøren legger fram en evaluering innen ...

Sammendrag
[3–5 setninger: hva saken gjelder, hva som anbefales, og hvorfor.]

Bakgrunn
[Hvorfor saken kommer opp nå. Tidligere vedtak med saksnummer og dato.]

Saksopplysninger
[Fakta, tall, regelverk, berørte parter. Ingen vurderinger.]

Økonomiske konsekvenser
[Kostnader per år, engangskostnader, finansiering.]

Vurdering
[Alternativer, fordeler og ulemper, konsekvenser, risiko.]

Konklusjon
[Kort begrunnelse for forslaget til vedtak.]

Vedlegg
1. [Tittel, dato]
```

### Beslutningsnotat

```
NOTAT
Til: [leder]   Fra: [avsender]   Dato: [dato]   Saksnr.: [nr.]
Emne: [Beslutning om ...]

Anbefaling
Vi anbefaler at du [beslutning]. Beslutningen trengs innen [dato] fordi [grunn].

Bakgrunn – kort
Alternativer
  A. [Beskrivelse – kostnad – fordeler – ulemper]
  B. [Beskrivelse – kostnad – fordeler – ulemper]
Risiko og avbøtende tiltak
Videre prosess hvis du godkjenner
```

### Minimumsspørsmål i utredningsinstruksen (statlige tiltak)

1. Hva er problemet, og hva vil vi oppnå?
2. Hvilke tiltak er relevante?
3. Hvilke prinsipielle spørsmål reiser tiltakene?
4. Hva er de positive og negative virkningene av tiltakene, hvor varige er de, og hvem blir berørt?
5. Hvilket tiltak anbefales, og hvorfor?
6. Hva er forutsetningene for en vellykket gjennomføring?

## Fallgruver

- **Vedtakstekst som ikke kan gjennomføres:** «Kommunestyret ser positivt på …» gir ingen oppdrag. Skriv hvem som skal gjøre hva.
- **Skjulte vurderinger i saksopplysningene:** Ord som «dessverre» og «heldigvis» hører hjemme i vurderingen.
- **Bare ett alternativ:** Beslutningstakerne må se at andre løsninger er vurdert.
- **Udokumenterte tall:** Oppgi alltid kilde og tidspunkt. Ikke dikt opp tall eller budsjettposter – spør brukeren.
- **Interne notater og innsyn:** Organinterne dokumenter *kan* unntas fra innsyn (offentleglova § 14), men organet skal likevel vurdere merinnsyn (offentleglova § 11). Skriv derfor som om notatet kan bli offentlig.
- **For langt:** Et beslutningsnotat bør normalt være på én til to sider. Flytt detaljer til vedlegg.

## Kilder og videre lesing

- Kommuneloven (LOV-2018-06-22-83) § 13-1 (kommunedirektørens ansvar for forsvarlig utredning) og § 11-3 (innkalling og saksliste).
- Offentleglova (LOV-2006-05-19-16) § 3 (hovedregel om innsyn), § 11 (merinnsyn), § 14 (organinterne dokumenter).
- Utredningsinstruksen (instruks om utredning av statlige tiltak) og veiledning fra DFØ (dfo.no).
- Kommunens eller virksomhetens eget delegerings- og saksbehandlingsreglement.
- Relaterte ferdigheter: `klarsprak`, `sprakvask-borealis`, `moetereferat`.
