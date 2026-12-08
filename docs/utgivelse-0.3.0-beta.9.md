# Leiv 0.3.0-beta.9

> **Dette er en betaversjon.** Leiv testes fortsatt og kan ha feil. Les forslagene før du godkjenner dem, og ta sikkerhetskopi av viktige filer.

Denne versjonen er for Mac med Apple-brikke eller Intel. Appen er signert og kontrollert av Apple. Windows og Linux kommer senere.

## Hva er nytt siden beta 8

- **Python for Leiv.** Leiv kan installere sin egen Python med numpy, pandas, matplotlib, openpyxl, python-docx og python-pptx, slik at agentene kan skrive og kjøre små programmer, for eksempel for tabeller og figurer. Du trenger ikke administratorrettigheter. Nye brukere ser bryteren «Python for Leiv» på siste side i oppsettet. Den er på som standard, og Leiv laster ned cirka 76 MB i bakgrunnen. Har du Leiv fra før, installerer du Python under **Innstillinger › Python**. Der kan du også avbryte eller fjerne installasjonen.
- **Agenten sier fra.** Mangler Python på Macen, eller har Python ikke vanlige pakker som pandas og matplotlib, sier agenten fra når en oppgave ville gått bedre med et lite Python-program, og hvor du installerer det.
- **Bare for Leiv.** Python legges i Leivs egen mappe og brukes bare av kommandoer i Leiv. Leiv endrer ikke PATH og ikke skallprofilen din, og Python du har fra før, blir som den er. Leiv kontrollerer hver fil mot kontrollsummen i Leiv før den tas i bruk. Kommandoene har ikke nett, så de kan ikke installere flere pakker.
- **Bedre figurer.** Leiv sier fra til agenten når en figur viser færre rader enn dataene, for eksempel når en meny filtrerer bort alle år unntatt ett. Leiv sier også fra når en aksetittel er et kolonnenavn som «BNP_mill_kr», eller når aksen viser svært store tall i millioner, der milliarder ville vært lettere å lese. Agenten kan da rette figuren før du ser den.
- **Hardlenker stopper ikke alt.** Leiv nevner nå filene som stopper kommandoene, og sier hva du kan gjøre. Har en fil alle navnene sine inne i prosjektmappen, kan kommandoer i Leiv kjøre som vanlig.
- **Ærlig nettleser.** Leivs nettleser skjuler ikke lenger for nettstedene at et program styrer den, og Chrome viser ikke den gule advarselen om et kommandolinjeflagg. Noen nettsteder kan be deg bekrefte at du er et menneske.

Leiv samler ikke inn data om deg. Det du lagrer, ligger på maskinen din. Leiv oppdaterer seg ikke selv, så last ned nye versjoner selv.
