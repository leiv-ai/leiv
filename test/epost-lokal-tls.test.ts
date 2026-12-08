/**
 * E-post mot en server på denne maskinen (127.0.0.1, for eksempel Proton Mail Bridge): passordet sendes bare over TLS,
 * og bare til serveren med sertifikatet Leiv festet første gang. Mot falske IMAP- og SMTP-servere på 127.0.0.1 som
 * skriver ned alt de mottar.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import tls from "node:tls";
import type { AddressInfo } from "node:net";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-epost-lokal-tls-"));
process.env.LEIV_HJEM = hjem;

const { epostKobling } = await import("../src/koblinger/epost.ts");
type Kobling = import("../src/koblinger/typer.ts").Kobling;

after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const PASSORD = "bridge-passord-lokal-91";
const B64 = Buffer.from(PASSORD).toString("base64");
const FIKSTUR = path.join(import.meta.dirname, "fikstur", "epost-tjener");
const SERTIFIKAT_A = fs.readFileSync(path.join(FIKSTUR, "lokal-tls.pem"), "utf8");
const SERTIFIKAT_B = fs.readFileSync(path.join(FIKSTUR, "annen-tls.pem"), "utf8");
const signal = new AbortController().signal;

function kobling(o: Partial<NonNullable<Kobling["epost"]>>, id: string): Kobling {
  return {
    id,
    navn: "Bridge",
    type: "epost",
    aktiv: true,
    godkjenning: "endringer",
    epost: {
      leverandor: "annen",
      imapVert: "127.0.0.1",
      imapPort: 1,
      imapSikker: false,
      smtpVert: "127.0.0.1",
      smtpPort: 1,
      smtpSikker: false,
      bruker: "ola@eksempel.no",
      ...o,
    },
    opprettet: new Date().toISOString(),
  };
}
const ctx = () => ({ hemmelighet: () => PASSORD, signal, arbeidsmappe: hjem });

/** En falsk IMAP-server som svarer på alt, godtar innlogging uten TLS og skriver ned alt den mottar. */
function imapUtenTls(mottatt: string[]): net.Server {
  return net.createServer((s) => {
    s.write("* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN] klar\r\n");
    s.on("data", (d) => {
      const tekst = d.toString("latin1");
      mottatt.push(tekst);
      for (const l of tekst.split("\r\n").filter(Boolean)) {
        const [tagg] = l.split(" ");
        if (/ STARTTLS/i.test(l)) s.write(`${tagg} BAD Ukjent kommando\r\n`);
        else if (/ (LOGIN|AUTHENTICATE)/i.test(l)) s.write(`${tagg} OK innlogget\r\n`);
        else s.write(`${tagg} OK\r\n`);
      }
    });
    s.on("error", () => {});
  });
}

/** En falsk SMTP-server uten STARTTLS som godtar AUTH PLAIN og skriver ned alt den mottar. */
function smtpUtenTls(mottatt: string[]): net.Server {
  return net.createServer((s) => {
    s.write("220 lokal ESMTP\r\n");
    s.on("data", (d) => {
      const tekst = d.toString("latin1");
      mottatt.push(tekst);
      if (/^EHLO/i.test(tekst)) s.write("250-lokal\r\n250 AUTH PLAIN LOGIN\r\n");
      else if (/^AUTH/i.test(tekst)) s.write("235 OK\r\n");
      else if (/^QUIT/i.test(tekst)) s.end("221 Ha det\r\n");
      else s.write("250 OK\r\n");
    });
    s.on("error", () => {});
  });
}

/** En falsk IMAP-server med TLS fra start og sertifikatet `pem`. Avviser innlogging og skriver ned det den mottar. */
function imapMedTls(pem: string, mottatt: string[]): tls.Server {
  return tls.createServer({ key: pem, cert: pem }, (s) => {
    s.write("* OK [CAPABILITY IMAP4rev1] klar\r\n");
    s.on("data", (d) => {
      const tekst = d.toString("latin1");
      mottatt.push(tekst);
      for (const l of tekst.split("\r\n").filter(Boolean)) {
        const [tagg] = l.split(" ");
        if (/ CAPABILITY/i.test(l)) s.write(`* CAPABILITY IMAP4rev1\r\n${tagg} OK\r\n`);
        else if (/ LOGIN/i.test(l)) s.write(`${tagg} NO [AUTHENTICATIONFAILED] Feil passord\r\n`);
        else if (/ LOGOUT/i.test(l)) s.end(`* BYE\r\n${tagg} OK\r\n`);
        else s.write(`${tagg} OK\r\n`);
      }
    });
    s.on("error", () => {});
  });
}

async function lytt(srv: net.Server, port = 0): Promise<number> {
  await new Promise<void>((r) => srv.listen(port, "127.0.0.1", () => r()));
  return (srv.address() as AddressInfo).port;
}
const lukk = (srv: net.Server) => new Promise<void>((r) => srv.close(() => r()));
const harPassord = (mottatt: string[]) => mottatt.some((t) => t.includes(PASSORD) || t.includes(B64));

test("mot en IMAP-server på denne maskinen uten TLS sendes ikke passordet", async () => {
  const mottatt: string[] = [];
  const srv = imapUtenTls(mottatt);
  const port = await lytt(srv);
  try {
    const r = await epostKobling.utfor(kobling({ imapPort: port }, "lokal-uten-tls"), "epost_sok", {}, ctx());
    assert.equal(r.feil, true, r.innhold);
    assert.match(r.innhold, /tilbyr ikke kryptert tilkobling/);
    assert.ok(!harPassord(mottatt), JSON.stringify(mottatt));
  } finally {
    await lukk(srv);
  }
});

test("mot en SMTP-server på denne maskinen uten STARTTLS sendes ikke passordet", async () => {
  const imap: string[] = [];
  const smtp: string[] = [];
  const imapSrv = imapUtenTls(imap);
  const smtpSrv = smtpUtenTls(smtp);
  const imapPort = await lytt(imapSrv);
  const smtpPort = await lytt(smtpSrv);
  try {
    const r = await epostKobling.test(kobling({ imapPort, smtpPort }, "lokal-smtp-uten-tls"), { hemmelighet: () => PASSORD, signal });
    assert.equal(r.ok, false);
    assert.match(r.melding, /tilbyr ikke kryptert tilkobling/);
    assert.ok(!harPassord(smtp), JSON.stringify(smtp));
    assert.ok(!smtp.some((t) => /^AUTH/i.test(t)), JSON.stringify(smtp));
  } finally {
    await lukk(imapSrv);
    await lukk(smtpSrv);
  }
});

test("sertifikatet festes første gang, og en server med et annet sertifikat på samme port får ikke passordet", async () => {
  const forste: string[] = [];
  const ekte = imapMedTls(SERTIFIKAT_A, forste);
  const port = await lytt(ekte);
  const k = kobling({ imapPort: port, imapSikker: true }, "lokal-festet");
  try {
    // Første gang: sertifikatet festes, og innloggingen går over TLS til serveren (som avviser passordet her).
    const r = await epostKobling.utfor(k, "epost_sok", {}, ctx());
    assert.equal(r.feil, true);
    assert.match(r.innhold, /Innloggingen ble avvist/);
    assert.ok(forste.some((t) => / LOGIN /i.test(t)), "passordet ble sendt over TLS til den første serveren");
    // Samme sertifikat igjen: godtas.
    const igjen = await epostKobling.utfor(k, "epost_sok", {}, ctx());
    assert.match(igjen.innhold, /Innloggingen ble avvist/);
  } finally {
    await lukk(ekte);
  }

  // Et annet program på den samme porten, med et annet sertifikat.
  const andre: string[] = [];
  const falsk = imapMedTls(SERTIFIKAT_B, andre);
  await lytt(falsk, port);
  try {
    const r = await epostKobling.utfor(k, "epost_sok", {}, ctx());
    assert.equal(r.feil, true);
    assert.match(r.innhold, /er et annet enn første gang Leiv koblet til, så Leiv sendte ikke passordet/);
    assert.ok(!harPassord(andre), JSON.stringify(andre));
    assert.deepEqual(andre, []);
  } finally {
    await lukk(falsk);
  }
});
