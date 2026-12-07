---
navn: moetereferat
tittel: Møtereferat og protokoll
beskrivelse: Bruk når du skal lage referat, protokoll eller møtebok og en liste over oppfølgingspunkter fra møtenotater, en agenda eller en lydtranskripsjon.
kategori: arbeid
kilder: Kommuneloven § 11-4, aksjeloven § 6-29, personopplysningsloven, klarspråk.no
---
# Møtereferat og protokoll

Et godt referat gjør det mulig for alle – også de som ikke var til stede – å se hva som ble besluttet, hvem som skal gjøre hva, og innen når. Skill mellom:

- **Referat:** oppsummering av drøftinger, beslutninger og oppfølgingspunkter (vanlig i prosjekter og interne møter).
- **Protokoll / møtebok:** formelt dokument med vedtak og avstemninger. Krav finnes blant annet i kommuneloven § 11-4 (møtebok i folkevalgte organer) og aksjeloven § 6-29 (styreprotokoll).

## Når brukes denne ferdigheten

- Brukeren gir deg stikkordsnotater, en agenda, en chatlogg eller en lydtranskripsjon fra et møte.
- Brukeren ber om «referat», «protokoll», «møtebok», «oppsummering av møtet» eller «oppfølgingspunkter».
- Brukeren vil oppdatere en aksjonsliste med punkter fra et nytt møte.

## Fremgangsmåte

1. **Finn kildene.** Bruk `list_mappe` og `les_fil` for notater, agenda, saksdokumenter og eventuell transkripsjon. Spør etter innkallingen hvis den mangler – den gir saksnumre og deltakerliste.
2. **Avklar type og mal.** Referat eller protokoll? Har organisasjonen en mal (søk med `sok_i_filer` etter «referat» eller «protokoll»)? Bruk den hvis den finnes.
3. **Hent rammedata:** møte, dato, tid, sted (eller digitalt), møteleder, referent, til stede, forfall.
4. **Gå gjennom sak for sak** i agendaens rekkefølge. Skill for hver sak mellom
   - **Beslutning/vedtak** – det som faktisk ble bestemt (gjengi vedtak ordrett hvis det finnes),
   - **Oppfølgingspunkt** – hva, ansvarlig og frist,
   - **Kort drøfting** – bare det som trengs for å forstå beslutningen.
5. **Ved lydtranskripsjon:**
   - Fjern fyllord, gjentakelser og småprat. Referatet skal ikke være ordrett.
   - Ikke tillegg navngitte personer meninger du er usikker på. Bruk «Det ble påpekt at …» hvis det er uklart hvem som sa hva.
   - Merk uklare eller uhørbare passasjer med **[uklart i opptaket]** i stedet for å gjette.
   - Pass særlig på tall, navn og datoer – transkripsjoner har ofte feil her. Kontroller mot saksdokumentene.
6. **Lag oppfølgingstabellen.** Hvert punkt skal ha én ansvarlig person (ikke «alle») og en konkret frist. Mangler det, skriv **[ansvarlig ikke avklart]** / **[frist ikke avklart]** og si fra til brukeren.
7. **Protokoll:** Ta med det loven eller vedtektene krever – for eksempel tid og sted, hvem som møtte og hvem som hadde forfall, saker, vedtak og avstemningsresultat (kommuneloven § 11-4), eller hvem som stemte for og imot når en styrebeslutning ikke er enstemmig (aksjeloven § 6-29 andre ledd).
8. **Vask og kontroller** med `sprakvask` (`stil: "klarspråk"`, eller `"formell"` for protokoller). Ikke vask ordrette vedtak. Kontroller at navn, datoer, frister, beløp og stemmetall er uendret.
9. **Lagre med `skriv_fil`** og gi brukeren en kort oversikt: antall beslutninger, antall oppfølgingspunkter og eventuelle uavklarte punkter.

## Sjekkliste

- [ ] Rammedata (møte, dato, sted, deltakere, forfall, referent) er med.
- [ ] Hver sak har nummer og tittel som i agendaen.
- [ ] Beslutninger er tydelig merket og skilt fra drøfting.
- [ ] Hvert oppfølgingspunkt har én ansvarlig og en dato.
- [ ] Ingen sitater eller meninger er tillagt personer uten grunnlag.
- [ ] Uklare passasjer er merket, ikke gjettet.
- [ ] Protokollen oppfyller kravene i loven, vedtektene eller reglementet som gjelder.
- [ ] Teksten er vasket med `sprakvask` og faktakontrollert.

## Mal / eksempler

```
REFERAT

Møte: Prosjektgruppen for nytt fagsystem
Dato og tid: 26. november 2026, kl. 09.00–10.30
Sted: Møterom Fjorden / Teams
Til stede: Kari Nordmann (møteleder), Ola Hansen, Aisha Khan
Forfall: Per Olsen
Referent: [navn]

Sak 12/26 Status for anskaffelsen
Beslutning: Prosjektgruppen anbefaler leverandør B. Anbefalingen legges fram for styringsgruppen 10. desember.
Drøfting: Leverandør B har lavest totalkostnad over fem år. Det ble påpekt at opplæringsplanen må konkretiseres.

Sak 13/26 Opplæring
Beslutning: Opplæringen starter i februar 2027.

Oppfølgingspunkter
| Nr. | Hva                                      | Ansvarlig   | Frist       |
|-----|------------------------------------------|-------------|-------------|
| 1   | Lage notat til styringsgruppen           | Kari N.     | 4. des. 2026 |
| 2   | Konkretisere opplæringsplanen            | Aisha K.    | 15. jan. 2027 |
| 3   | Avklare datamigrering med leverandør B   | [ansvarlig ikke avklart] | [frist ikke avklart] |

Neste møte: 10. desember 2026 kl. 09.00
```

**Fra transkripsjon til referat:**
> Transkripsjon: «Eh, ja, nei, jeg tenker at vi … altså vi må nesten få det notatet klart før styringsgruppa, Kari, kan du ta det? – Ja, jeg tar det, til fjerde.»
>
> Referat: «Kari N. lager notat til styringsgruppen innen 4. desember 2026.»

## Fallgruver

- **Referat som ordrett transkripsjon.** Det blir for langt og vanskelig å bruke.
- **«Alle» som ansvarlig.** Da følger ingen opp. Krev én navngitt person.
- **Vage frister** som «snart» eller «til neste møte» uten dato.
- **Oppdiktede detaljer.** Fyll aldri inn ansvarlig, frist eller vedtak som ikke kommer fram av kildene.
- **Personopplysninger.** Lydopptak og transkripsjoner kan inneholde personopplysninger. Ikke ta med mer enn formålet krever, og minn brukeren på å slette opptak når de ikke lenger trengs, i tråd med personvernforordningen (gjelder som norsk lov etter personopplysningsloven § 1).
- **Offentlighet.** Møtebøker for folkevalgte organer skal som hovedregel være tilgjengelige for allmennheten (kommuneloven § 11-4). Skriv med det i tankene.

## Kilder og videre lesing

- Kommuneloven (LOV-2018-06-22-83) § 11-4 (møtebok) og § 11-6 (lyd- og bildeopptak).
- Aksjeloven (LOV-1997-06-13-44) § 6-29 (styreprotokoll).
- Personopplysningsloven (LOV-2018-06-15-38) § 1 og personvernforordningen; Datatilsynets veiledning om opptak.
- Relaterte ferdigheter: `klarsprak`, `sprakvask-borealis`, `saksframlegg-og-notat`.
