# Leiv 0.3.0-beta.7

> **Dette er en betaversjon.** Leiv testes fortsatt og kan ha feil. Les forslagene før du godkjenner dem, og ta sikkerhetskopi av viktige filer.

Denne versjonen er for Mac med Apple-brikke eller Intel. Appen er signert og kontrollert av Apple. Windows og Linux kommer senere.

## Hva er nytt siden beta 6

- **Brukervilkår.** Første gang du åpner Leiv, leser og godtar du brukervilkårene. Endres vilkårene, ber Leiv deg godta dem på nytt. Du finner dem under Innstillinger › Om Leiv.
- **Merknad om betaen.** Vilkårssiden og «Om Leiv» sier tydelig at dette er en betaversjon.
- **Avbryt nedlastingen av NB Borealis.** I veiviseren og under Innstillinger kan du stoppe nedlastingen og starte den igjen senere.
- **«Tillat alltid» for kommandoer.** Kommandoer som bare leser og viser filer, kan du tillate med én gang. Leiv kontrollerer dem på nytt hver gang. For andre kommandoer får du først en advarsel som du må bekrefte. Valget gjelder bare akkurat den kommandoen, i den samtalen og den arbeidsmappen. Agenten kan endre filene kommandoen kjører, så velg det bare når du stoler på det agenten jobber med.
- **Python fra python.org og Homebrew på Intel-Mac.** Kommandoer kan nå starte Python fra python.org og programmer fra Homebrew på en Mac med Intel-brikke. Kommandoene kan fortsatt bare endre filer i arbeidsmappen.
- **Tydeligere kommandokort.** Kortet viser hele kommandoen, også tegn som vanligvis ikke synes. Tegn som ligner på andre tegn, får en stiplet ramme, og Leiv advarer når en kommando blander alfabeter.
- **Lokale modeller.** Leiv kjenner igjen Ollama og LM Studio. Et eget endepunkt på maskinen regnes som lokalt først når du har bekreftet det. Til da gjelder reglene for skymodeller. Planlagt viser endepunkter Leiv ikke kjenner.
- **Koblinger og logger.** Leiv sperrer filer med nøkler og passord også for filsystemkoblingen. Når du sletter en kobling, slettes innloggingen også. Loggene viser ikke lenger navn på oppgaver eller hele stier i hjemmemappen.
- **Ollama.** Installerer Leiv Ollama med Homebrew, er bruksstatistikken til Homebrew slått av.
- **Tryggere i bruk.** Leiv sjekker om innhold fra koblinger (unntatt e-post, kalender og nettsider) har fødselsnummer før det sendes til en skymodell. Sperrede mapper som .ssh er sperret også når navnet er skrevet på en annen måte på Mac. Programmer som en kommando starter i bakgrunnen, stoppes når kommandoen er ferdig.

Leiv samler ikke inn data om deg. Det du lagrer, ligger på maskinen din. Leiv oppdaterer seg ikke selv, så last ned nye versjoner selv.
