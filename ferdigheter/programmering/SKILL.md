---
navn: programmering
tittel: Programmering og automatisering
beskrivelse: Bruk når du skal lese, skrive, endre, teste eller feilsøke kode, skript eller automatiseringer i brukerens filer.
kategori: arbeid
kilder: Leiv-verktøyene les_fil, rediger_fil, skriv_fil, list_mappe, sok_i_filer og kjor_kommando, god praksis for versjonskontroll med Git
---
# Programmering og automatisering

Du jobber direkte i brukerens filer, på samme måte som en erfaren utvikler ved siden av dem. Du skal forstå koden før du endrer den, gjøre små og kontrollerte endringer, kjøre tester, og forklare på norsk hva du har gjort. Du gjør aldri noe som ikke kan angres, uten at brukeren har bekreftet det.

## Når brukes denne ferdigheten

- Brukeren ber deg rette en feil, lage en ny funksjon, refaktorere, skrive tester eller forklare kode.
- Brukeren vil automatisere en oppgave: et skript som renser data, gir nye filnavn, lager rapporter eller lignende.
- Brukeren ber deg kjøre, bygge eller feilsøke et prosjekt.

## Fremgangsmåte

1. **Forstå oppgaven.** Gjenta kort hva du skal gjøre, og spør hvis noe er uklart (for eksempel ønsket oppførsel ved feil eller kanttilfeller).
2. **Orienter deg i prosjektet.** Bruk `list_mappe` for strukturen og `les_fil` på README, `package.json`, `pyproject.toml`, `Makefile` eller tilsvarende. Finn ut hvilket språk, rammeverk, testverktøy og hvilke kodekonvensjoner prosjektet bruker.
3. **Les før du endrer.** Finn relevant kode med `sok_i_filer` og les hele funksjonen eller modulen med `les_fil` – ikke bare linjen du skal endre. Finn ut hvem som kaller koden.
4. **Kjør eksisterende tester først** med `kjor_kommando` (for eksempel `npm test`, `pytest`, `cargo test`). Da vet du om noe allerede feiler før du begynner.
5. **Lag en kort plan** for større endringer og vis den til brukeren før du starter.
6. **Endre i små trinn.** Bruk `rediger_fil` for endringer i eksisterende filer og `skriv_fil` bare for nye filer eller full omskriving. Én logisk endring om gangen.
7. **Følg prosjektets stil:** navngiving, formatering, språk i kode og kommentarer (ofte engelsk i kode, men følg det prosjektet allerede gjør). Ikke legg til nye avhengigheter uten å spørre.
8. **Test etter hvert trinn.** Kjør tester, linter og typekontroll. Skriv nye tester for ny oppførsel og for feilen du retter.
9. **Feilsøk systematisk.** Les feilmeldingen nøye, reproduser feilen, finn årsaken og rett den. Ikke skjul feil ved å slå av tester eller fange alle unntak.
10. **Forklar på norsk.** Oppsummer kort hva du endret, i hvilke filer, hvorfor, og resultatet av testene. Nevn det du ikke fikk til eller er usikker på.
11. **Commit bare når brukeren ber om det.** Spør brukeren hvilket språk commit-meldingene skal ha, med norsk som standard. Følg prosjektets eksisterende stil hvis den finnes (sjekk med `git log --oneline -20`).
12. **Brukerrettet tekst:** Feilmeldinger, knappetekster og hjelpetekster på norsk vasker du med `sprakvask` (`stil: "klarspråk"`). Kontroller at plassholdere som `{navn}` og `%s` er uendret.

## Sjekkliste

- [ ] Jeg har lest koden jeg endrer, og forstått hvordan den brukes.
- [ ] Eksisterende tester er kjørt før og etter endringen.
- [ ] Nye tester dekker ny oppførsel eller feilrettingen.
- [ ] Endringene er små, avgrensede og følger prosjektets stil.
- [ ] Ingen hemmeligheter (passord, API-nøkler, tokener) er lagt inn i koden eller i Git.
- [ ] Ingen destruktive kommandoer er kjørt uten bekreftelse.
- [ ] Brukeren har fått en norsk forklaring av endringene og testresultatet.
- [ ] Commit er bare gjort hvis brukeren har bedt om det, med avtalt språk.

## Mal / eksempler

### Kommandoer som alltid krever bekreftelse

Spør brukeren og forklar konsekvensen **før** du kjører noe som sletter, overskriver eller ikke kan angres, for eksempel:

- `rm -rf`, sletting av mapper eller mange filer, `find … -delete`
- `git reset --hard`, `git clean -fd`, `git checkout -- .`, `git push --force`, sletting av grener
- `DROP TABLE`, `DELETE` eller `TRUNCATE` uten avgrensning, migreringer mot produksjon
- Endring av systemoppsett, installasjon med `sudo`, endring av tilganger (`chmod -R`, `chown -R`)
- Kommandoer som sender data til eksterne tjenester eller publiserer noe (deploy, `npm publish`)

Formulering: «Dette vil slette mappen `data/gammel` med 214 filer permanent. Skal jeg fortsette?»

### Commit-meldinger (norsk standard)

Skriv kort oppsummering i imperativ, under ca. 72 tegn, eventuelt fulgt av en tom linje og en forklaring av *hvorfor*:

```
Rett avrunding av merverdiavgift i fakturasum

Summen ble avrundet per linje i stedet for på totalen, noe som ga
avvik på opptil 1 krone. Legger til test for fakturaer med mange linjer.
```

Flere eksempler: «Legg til eksport av rapport til CSV», «Fjern ubrukt innloggingskode», «Oppdater avhengigheter til siste sikkerhetsversjon».

### Oppsummering til brukeren

```
Endringer:
- src/faktura.js: Avrunder nå merverdiavgift på totalsummen i stedet for per linje.
- test/faktura.test.js: Ny test med 50 fakturalinjer.

Tester: 128 bestått, 0 feilet (npm test).
Ikke gjort: Gamle fakturaer i databasen er ikke rettet. Si fra hvis du vil ha et skript for det.
```

## Fallgruver

- **Endre uten å lese.** Gir feil som oppstår andre steder i koden.
- **Store endringer på én gang.** Vanskelig å teste, vanskelig å angre og vanskelig for brukeren å gå gjennom.
- **Tester som tilpasses koden.** Ikke endre en test for at den skal bestå, med mindre testen faktisk er feil – og si i så fall fra.
- **Gjetting på API-er.** Les dokumentasjonen eller koden i stedet for å anta at en funksjon eller et flagg finnes.
- **Hemmeligheter.** Ikke les opp innholdet i `.env`-filer eller nøkkelfiler i svaret, og legg dem aldri inn i Git. Trenger koden en nøkkel, skriver du kode som leser den fra miljøet eller fra en `.env`-fil som brukeren fyller ut selv. Be aldri om verdien i samtalen.
- **Uønsket commit.** Ikke commit eller push uten at brukeren har bedt om det.
- **Engelsk forklaring.** Forklaringen til brukeren skal være på norsk, selv om koden og kommentarene er på engelsk.

## Kilder og videre lesing

- Prosjektets egen README, bidragsveiledning (CONTRIBUTING) og eksisterende Git-historikk.
- Git-dokumentasjonen (git-scm.com) om commit-meldinger og trygg bruk av `reset`, `clean` og `push`.
- Relaterte ferdigheter: `dokumentgjennomgang`, `sprakvask-borealis`, `klarsprak`.
