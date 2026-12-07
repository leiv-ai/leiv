# Falsk IMAP- og SMTP-tjener for testene

E-posttestene i `test/epost-kalender.test.ts` kjører mot en falsk IMAP-tjener og en falsk SMTP-tjener på `127.0.0.1`. Ingen ekte e-postkonto og ingen nettverk brukes.

| Fil | Hva |
|---|---|
| `imapkit.mjs` | [imapkit](https://www.npmjs.com/package/imapkit) 5.3.2 (MIT), med imap-handler 1.4.0, nodemailer 10.6.1 og punycode.js 2.3.1 |
| `smtp-server.mjs` | [smtp-server](https://www.npmjs.com/package/smtp-server) 3.21.7 (MIT-0), med nodemailer 10.6.1 og punycode.js 2.3.1 |
| `LISENSER.md` | Lisenstekstene til pakkene |
| `lokal-tls.pem`, `annen-tls.pem` | Testnøkler og sertifikater laget selv (CN `localhost`, gyldige i 100 år) for STARTTLS mot `127.0.0.1`. Brukes bare i testene. |
| `lag.mjs` | Lager de to filene på nytt med esbuild |

Filene er pakket til én fil hver, slik at testene kjører overalt (også i CI) uten ekstra pakker i `package.json`. Ikke rediger dem for hånd.

Ny versjon:

```sh
mkdir -p /tmp/epost-tjener && cd /tmp/epost-tjener && npm init -y && npm i imapkit@<versjon> smtp-server@<versjon>
cd <repoet> && node test/fikstur/epost-tjener/lag.mjs /tmp/epost-tjener
```

Oppdater versjonene her og i `LISENSER.md`, og kjør `npx tsx --test test/epost-kalender.test.ts`.
