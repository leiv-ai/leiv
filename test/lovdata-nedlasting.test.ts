/**
 * Nedlasting av lovdata: norsk tekst i stedet for «fetch failed». Uten kontakt, med en forbindelse som ikke kan
 * kontrolleres (TLS, for eksempel en proxy på firmanettet), med et HTTP-svar som ikke er 200, og når Lovdata ikke svarer.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-lovned-"));
process.env.LEIV_HJEM = hjem;

const { oppdaterLovdata, lovdataNettfeil, lovdataStatusfeil, lovdataStatus } = await import("../src/lovdata.ts");

const tjenere: (http.Server | net.Server)[] = [];
after(() => {
  for (const t of tjenere) t.close();
  fs.rmSync(hjem, { recursive: true, force: true });
});

const lytt = (t: http.Server | net.Server): Promise<number> =>
  new Promise((resolve) => {
    tjenere.push(t);
    t.listen(0, "127.0.0.1", () => resolve((t.address() as net.AddressInfo).port));
  });

/** Feilen kastes av oppdaterLovdata. Teksten er norsk, og «fetch failed» står ikke i den. */
async function feilmelding(url: string, tidsgrense?: number): Promise<string> {
  const e = await oppdaterLovdata(() => {}, { url, ...(tidsgrense ? { tidsgrense } : {}) }).then(
    () => assert.fail("nedlastingen skulle feile"),
    (e: unknown) => e as Error,
  );
  assert.doesNotMatch(e.message, /fetch failed/i);
  return e.message;
}

test("uten kontakt: «Fikk ikke kontakt med Lovdata. Sjekk nettforbindelsen og prøv igjen.»", async () => {
  // En port der ingen lytter.
  const ledig = await lytt(net.createServer());
  await new Promise<void>((r) => tjenere.pop()!.close(() => r()));
  assert.equal(await feilmelding(`http://127.0.0.1:${ledig}/gjeldende-lover.tar.bz2`), "Fikk ikke kontakt med Lovdata. Sjekk nettforbindelsen og prøv igjen.");
  // Navnet finnes ikke (som uten nett: ENOTFOUND).
  const ukjent = Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("getaddrinfo ENOTFOUND api.lovdata.no"), { code: "ENOTFOUND" }) });
  assert.equal(lovdataNettfeil(ukjent), "Fikk ikke kontakt med Lovdata. Sjekk nettforbindelsen og prøv igjen.");
  // Forbindelsen brytes midt i nedlastingen.
  const brudd = await lytt(
    http.createServer((_, res) => {
      res.writeHead(200, { "content-length": "100000" });
      res.write(Buffer.alloc(1000));
      setTimeout(() => res.socket?.destroy(), 20);
    }),
  );
  assert.equal(await feilmelding(`http://127.0.0.1:${brudd}/`), "Fikk ikke kontakt med Lovdata. Sjekk nettforbindelsen og prøv igjen.");
  assert.equal(lovdataStatus().lastetNed, false, "ingen halv indeks");
});

test("HTTP-status: «Lovdata svarte med 503. Prøv igjen senere.»", async () => {
  const port = await lytt(
    http.createServer((_, res) => {
      res.writeHead(503, { "content-type": "text/plain" });
      res.end("Service Unavailable");
    }),
  );
  assert.equal(await feilmelding(`http://127.0.0.1:${port}/`), "Lovdata svarte med 503. Prøv igjen senere.");
  assert.equal(lovdataStatusfeil(404), "Lovdata svarte med 404. Prøv igjen senere.");
});

test("Lovdata svarer ikke: tidsavbrudd med norsk tekst", async () => {
  // Tar imot forbindelsen, men svarer aldri.
  const port = await lytt(net.createServer(() => {}));
  assert.equal(await feilmelding(`http://127.0.0.1:${port}/`, 300), "Lovdata svarte ikke innen 1 sekund. Sjekk nettforbindelsen og prøv igjen.");
  const tidsavbrudd = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
  assert.equal(lovdataNettfeil(tidsavbrudd), "Lovdata svarte ikke innen 5 minutter. Sjekk nettforbindelsen og prøv igjen.");
});

test("TLS: sertifikatet kan ikke kontrolleres («… sikker forbindelse …»)", async () => {
  // Slik undici melder det når en proxy på nettet bytter ut sertifikatet (testet med env -i uten NODE_EXTRA_CA_CERTS).
  for (const code of ["SELF_SIGNED_CERT_IN_CHAIN", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "CERT_HAS_EXPIRED", "ERR_TLS_CERT_ALTNAME_INVALID", "DEPTH_ZERO_SELF_SIGNED_CERT"]) {
    const e = Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("self-signed certificate in certificate chain"), { code }) });
    assert.match(lovdataNettfeil(e), /^Fikk ikke sikker forbindelse til Lovdata: sertifikatet kunne ikke kontrolleres\./, code);
  }
  // Med en ekte TLS-tjener med selvsignert sertifikat, når openssl finnes.
  const mappe = fs.mkdtempSync(path.join(hjem, "tls-"));
  const lag = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=127.0.0.1", "-keyout", path.join(mappe, "n.pem"), "-out", path.join(mappe, "s.pem")], { encoding: "utf8" });
  if (lag.status !== 0) return;
  const port = await lytt(https.createServer({ key: fs.readFileSync(path.join(mappe, "n.pem")), cert: fs.readFileSync(path.join(mappe, "s.pem")) }, (_, res) => res.end("x")));
  assert.match(await feilmelding(`https://127.0.0.1:${port}/`), /^Fikk ikke sikker forbindelse til Lovdata: sertifikatet kunne ikke kontrolleres\./);
});
