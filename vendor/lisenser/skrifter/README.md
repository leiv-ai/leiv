# Kilde til Liberation Sans

Leiv kan bruke Liberation Sans når en PDF-fil mangler en innebygd skrift. De fire skriftfilene i `pdfjs-dist` 6.5.438 er byte for byte identiske med vanlig, fet, kursiv og fet kursiv Liberation Sans i Debians pakke `fonts-liberation_1.07.4-11_all.deb`. Kildene følger med slik at du kan endre og bygge de samme skriftene. [Skriftprosjektet](https://github.com/liberationfonts/liberation-1.7-fonts) · [Skriftene i pdf.js](https://github.com/mozilla/pdf.js/tree/v6.5.438/external/standard_fonts) · [Debians binærpakke](https://deb.debian.org/debian/pool/main/f/fonts-liberation/fonts-liberation_1.07.4-11_all.deb)

## Kildefiler

| Fil | Innhold | SHA-256 |
| --- | --- | --- |
| [fonts-liberation_1.07.4.orig.tar.gz](https://deb.debian.org/debian/pool/main/f/fonts-liberation/fonts-liberation_1.07.4.orig.tar.gz) | Originale skrifttegninger i FontForge-format (SFD), byggeskript, opphavspersoner og lisenstekstene `License.txt` og `COPYING` | `ad98b7498dc2992f7f0868f79b65ce4a720a3acdb63ab3f1f1cb6881117a5406` |
| [fonts-liberation_1.07.4-11.debian.tar.xz](https://deb.debian.org/debian/pool/main/f/fonts-liberation/fonts-liberation_1.07.4-11.debian.tar.xz) | Debians endringer i skriftkilden, byggeregler og lisensopplysninger | `45ea32aab7eed82061493edbf5ef621d6fd7f074cb79ae45206014913ca5f313` |
| [fonts-liberation_1.07.4-11.dsc](https://deb.debian.org/debian/pool/main/f/fonts-liberation/fonts-liberation_1.07.4-11.dsc) | Debians signerte beskrivelse av kildepakken, med kontrollsummene til begge arkivene | `c9cb6abc8b8ab1887d78f5fc1aef1fc06a220efbfa3424ca7e8bc379242654ba` |

## Endre og bygg skriftene

1. Åpne denne mappen i en terminal på Debian med `dpkg-dev` installert. Pakk ut skriftkilden og bruk Debians tilpasninger med `dpkg-source -x fonts-liberation_1.07.4-11.dsc`.
2. Gå inn i `fonts-liberation-1.07.4`. Der ligger skriftene som `src/LiberationSans-*.sfd`. Du kan åpne dem i FontForge.
3. Installer byggeavhengighetene som står i `debian/control`, blant annet FontForge, fontTools og debhelper. Kjør `dpkg-buildpackage -b -us -uc` i den utpakkede mappen. Den ferdige Debian-pakken legges i mappen over.

## Kontroller skriftene fra betaen

Disse SHA-256-summene gjelder filene som ble distribuert. Bruk `shasum -a 256 LiberationSans-*.ttf` i mappen med TTF-filene for å sammenligne.

| Skriftfil | SHA-256 |
| --- | --- |
| `LiberationSans-Bold.ttf` | `361c61b82d575c5c35fd9157fda8b0194bcfcd0d88ea8521a4fb5dd53d33dddc` |
| `LiberationSans-BoldItalic.ttf` | `a224075ac17495ad0a3af3bc0a419ac0704a8b3fd1095456201fb9b095fc281d` |
| `LiberationSans-Italic.ttf` | `832b4406dbef23628800d3aaad21048534ac84d7e3ad955be83b8172ed8ef512` |
| `LiberationSans-Regular.ttf` | `f8ace1f892b2bd9dc1792ba7f097fa7588f84fed48321480e04de5390828221f` |
