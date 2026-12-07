---
navn: brev-og-epost
tittel: Brev og e-post
beskrivelse: Bruk når du skriver formelle brev, svarbrev, vedtaksbrev eller e-poster på norsk til innbyggere, kunder, samarbeidspartnere eller myndigheter.
kategori: skriving
kilder: Språkrådet, klarspråk.no (DFØ og Språkrådet), forvaltningsloven, språklova
---
# Brev og e-post

Et godt brev eller en god e-post sier tidlig hva saken gjelder og hva mottakeren skal gjøre. Tonen er høflig og direkte, og mottakeren skal kunne finne igjen saken via emne og referanse.

## Når brukes denne ferdigheten

- Formelle brev fra virksomheter og offentlige organer (svar på henvendelser, informasjonsbrev, vedtaksbrev, purringer).
- E-poster til kunder, samarbeidspartnere, kolleger og myndigheter.
- Når brukeren ber deg svare på et brev eller en e-post de har mottatt.

## Fremgangsmåte

1. **Les det du svarer på.** Bruk `les_fil` på henvendelsen og tidligere korrespondanse. Noter mottakerens navn, referanse/saksnummer, dato og alle spørsmål som er stilt.
2. **Velg målform.** Svar på samme målform som henvendelsen hvis du skriver for et statsorgan eller en fylkeskommune (språklova § 15). Ellers: følg brukerens eller organisasjonens praksis.
3. **Skriv et informativt emne.** Emnefeltet skal si hva saken gjelder og helst hva som skjer: «Svar på søknad om permisjon – innvilget». Unngå «Vedr.», «Ang.» og «Henvendelse».
4. **Tiltale.** Bruk «du» til én person og «dere» til flere eller til en virksomhet, med liten forbokstav. Den gamle høflighetsformen «De/Dem/Deres» brukes ikke i vanlige brev. Unntak: faste feltnavn som «Deres ref.».
5. **Hilsen.** I e-post: «Hei, [fornavn]» eller «Hei» er vanlig også i formell sammenheng. «Kjære» passer i personlige brev. I formelle brev kan du droppe hilsen og gå rett på saken etter emnelinjen.
6. **Viktigste først.** Første avsnitt sier svaret, beslutningen eller ærendet. Bakgrunn og detaljer kommer etterpå.
7. **Svar på alle spørsmål**, gjerne i samme rekkefølge som de ble stilt.
8. **Si hva som skjer videre.** Frister, neste steg, hvem mottakeren kan kontakte, og hvordan.
9. **Avslutning.** «Med vennlig hilsen» (nynorsk: «Med venleg helsing») og avsenders navn, stilling, virksomhet og kontaktinformasjon. I uformell e-post kan «Hilsen» eller «Vennlig hilsen» brukes.
10. **Vedtaksbrev (offentlig forvaltning):** Ta med begrunnelse (forvaltningsloven §§ 24 og 25) og opplysning om klageadgang, klagefrist, klageinstans og retten til å se sakens dokumenter (forvaltningsloven § 27 tredje ledd). Hent ordlyden med `hent_paragraf`.
11. **Vask og kontroller** med `sprakvask` (`stil: "klarspråk"` for de fleste brev, `"formell"` for juridisk tunge brev, `"uformell"` for interne e-poster). Kontroller navn, datoer, beløp, saksnummer og lovhenvisninger.
12. **Send ikke** noe på vegne av brukeren. Lever utkastet og la brukeren sende selv, med mindre de uttrykkelig har bedt om noe annet.

## Sjekkliste

- [ ] Emnet sier hva saken gjelder.
- [ ] Referanse/saksnummer (vår og deres) er med når saken har det.
- [ ] Mottakerens navn er stavet riktig.
- [ ] Det viktigste står i første avsnitt.
- [ ] Alle spørsmål i henvendelsen er besvart.
- [ ] Det er tydelig hva mottakeren skal gjøre, og innen hvilken dato.
- [ ] Tiltalen er «du»/«dere» med liten forbokstav.
- [ ] Vedtaksbrev har begrunnelse og klageinformasjon.
- [ ] Vedlegg som er nevnt, er faktisk lagt ved.
- [ ] Teksten er vasket med `sprakvask` og faktakontrollert.

## Mal / eksempler

### Formelt brev

```
[Virksomhet]                                   Vår ref.: 2026/1234-3
[Adresse]                                      Deres ref.: [ref.]
                                               Dato: 29. november 2026
[Mottaker]
[Adresse]

Svar på klage på faktura nr. 45678

Vi har gått gjennom klagen din og gir deg medhold. Fakturaen er kreditert, og du trenger ikke å betale noe.

Du har fått en kreditnota på 1 250 kroner. Den er sendt til e-postadressen du oppga i klagen.

Har du spørsmål, kan du kontakte [navn] på telefon [nr.] eller e-post [adresse].

Med vennlig hilsen

[Navn]
[Stilling]
```

### E-post

```
Emne: Møte om budsjett 2027 – forslag til tidspunkt

Hei, Kari

Kan vi ha et møte om budsjettet for 2027 i uke 50? Jeg foreslår tirsdag 8. desember kl. 10–11 på Teams.

Jeg trenger innspill fra deg på punkt 3 og 4 i vedlagte utkast før møtet.

Gi meg beskjed innen fredag om tidspunktet passer.

Vennlig hilsen
Ola Nordmann
Rådgiver, økonomiavdelingen
```

### Foreløpig svar (offentlig forvaltning)

> Vi har mottatt henvendelsen din 3. november 2026. På grunn av mange saker kan vi ikke behandle den før i januar. Vi regner med å gi deg svar innen 31. januar 2027.

Etter forvaltningsloven § 11 a skal et forvaltningsorgan gi foreløpig svar når en henvendelse ikke kan besvares innen rimelig tid. I saker om enkeltvedtak gjelder dette hvis henvendelsen ikke kan besvares innen en måned.

## Fallgruver

- **Kansellistil:** «Vi viser til Deres henvendelse vedrørende …» – skriv heller «Takk for brevet ditt om …» eller gå rett på svaret.
- **Svaret begravd nederst:** Ikke begynn med lang bakgrunn.
- **Uklare frister:** «snarest» og «i nær fremtid» er ikke frister. Oppgi dato.
- **Blandet tiltale:** Ikke bland «du» og «dere» om samme mottaker.
- **Feil målform:** Svar på nynorsk når et statsorgan får en henvendelse på nynorsk.
- **Personopplysninger i e-post:** Ikke ta med fødselsnummer, helseopplysninger eller andre sensitive opplysninger i ukryptert e-post. Henvis til sikker kanal.
- **Ny forvaltningslov:** Ny forvaltningslov (LOV-2025-06-20-81) er vedtatt, men ikke satt i kraft per i dag. Kontroller med `sok_lov` hvilke paragrafer som gjelder før du henviser.

## Kilder og videre lesing

- Forvaltningsloven (LOV-1967-02-10) § 11 a (foreløpig svar), §§ 24 og 25 (begrunnelse), § 27 (underretning om vedtak).
- Språklova § 9 (klart språk) og § 15 (målform i svar til private).
- Klarspråk.no – råd om brev og vedtak; Språkrådets råd om tiltaleformer og hilsener.
- Relaterte ferdigheter: `klarsprak`, `sprakvask-borealis`, `nynorsk`.
