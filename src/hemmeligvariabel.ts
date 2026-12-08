/**
 * Hvilke miljøvariabler som holder hemmeligheter. Ett felles mønster for to vern: variablene fjernes fra miljøet til
 * kommandoer, LibreOffice, pdftotext, Claude Code og Codex (`fjernHemmeligeVariabler` i src/agenter/miljo.ts), og
 * verdiene skjules hvis de likevel havner i en tekst til modellen (`kjenteHemmeligheter` i src/agent/hemmeligheter.ts).
 * Uten avhengigheter, så begge modulene kan bruke det.
 */

/**
 * Navn på variabler med nøkler, tokener og passord: TOKEN, SECRET, PASSWORD, PASSPHRASE, API_KEY og navn som slutter på
 * _KEY, CREDENTIAL, adresser til databaser (DATABASE_URL, _DSN, CONNECTION_STRING), lenker for å sende meldinger
 * (WEBHOOK), passord og tilgangsnøkler med kort navn (MYSQL_PWD, GITHUB_PAT, DB_PASS, SMTP_PASS og SSHPASS, som
 * `sshpass -e` leser passordet fra), AUTH og OAUTH som eget ord (NPM_AUTH, DOCKER_AUTH_CONFIG, men ikke GIT_AUTHOR_NAME
 * eller XAUTHORITY), AUTHKEY, BASICAUTH og AUTHENTICATION også inne i et ord (TS_AUTHKEY for Tailscale,
 * PROXY_AUTHENTICATION) og åpne økter i passordbehandlere (BW_SESSION for Bitwarden og OP_SESSION_<konto> for
 * 1Password). PWD og OLDPWD (mappen skallet står i) er ikke med, og PASS bare som eget ord på slutten (ikke PASSAGE eller
 * PASS_THROUGH).
 */
export const HEMMELIG_VARIABEL =
  /(TOKEN|SECRET|PASSWORD|PASSWD|PASSORD|PASSPHRASE|API_?KEY|_KEY$|CREDENTIAL|DATABASE_URL|_DSN$|CONNECTION_STRING|WEBHOOK|_PWD$|_PAT$|(?:^|_)PASS$|^SSHPASS$|(?:^|_)O?AUTH(?:ORIZATION)?(?:_|$)|AUTH_?KEY|BASIC_?AUTH|AUTHENTICATION|^BW_SESSION$|^OP_SESSION_)/i;

/**
 * Verdier som er en adresse med passord (`redis://:passord@vert`, `amqp://ola:passord@vert`), uansett hva variabelen
 * heter. Brukernavnet kan være tomt, som i den vanlige formen for Redis.
 */
export const ADRESSE_MED_PASSORD = /^[a-z][a-z0-9+.-]*:\/\/[^\s/@:]*:[^\s/@]+@/i;

/** Proxyvariabler (HTTPS_PROXY, ALL_PROXY, http_proxy). Claude Code og Codex trenger dem for å nå nettet. */
export const PROXYVARIABEL = /(?:^|_)PROXY$/i;
