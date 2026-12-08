/**
 * Listen over kontrollerte testtreff for gitleaks (`LEIV_GITLEAKS_FIKSTURER` i scripts/offentlig/lag-forste-commit.sh)
 * stemmer med testfilene: hver linje har Git-objekthashen til fila slik den er nå, og linjenummeret finnes i fila. Ellers
 * stopper skriptet med «Fiksturfilen er endret», og den første commiten blir ikke laget før listen er rettet.
 * Listen ligger i arbeidsrepoet og er ikke med i det offentlige repoet. Der hoppes testen over.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const REPO = path.join(import.meta.dirname, "..");
const LISTE = path.join(REPO, "overlevering", "utgivelse", "gitleaks-testfiksturer.txt");

/** Det samme som «git hash-object --no-filters»: SHA-1 av «blob <lengde>\0» og innholdet. */
function objekthash(data: Buffer): string {
  return crypto.createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");
}

test("listen over kontrollerte testtreff for gitleaks har hashen til testfilene slik de er nå", { skip: !fs.existsSync(LISTE) && "listen finnes bare i arbeidsrepoet" }, () => {
  const linjer = fs.readFileSync(LISTE, "utf8").split("\n").filter((l) => l.trim());
  assert.ok(linjer.length > 0);
  const avvik: string[] = [];
  for (const linje of linjer) {
    const m = /^([0-9a-f]{40}) (test\/[A-Za-z0-9_./-]+):([A-Za-z0-9_-]+):([1-9][0-9]*)$/.exec(linje);
    assert.ok(m, `Ugyldig linje: ${linje}`);
    const [, hash, sti, regel, nr] = m;
    const fil = path.join(REPO, sti!);
    if (!fs.existsSync(fil)) {
      avvik.push(`${sti} finnes ikke`);
      continue;
    }
    const data = fs.readFileSync(fil);
    if (objekthash(data) !== hash) avvik.push(`${sti}: hashen er ${objekthash(data)}, ikke ${hash}`);
    const tekstlinje = data.toString("utf8").split("\n")[Number(nr) - 1];
    if (tekstlinje === undefined) avvik.push(`${sti}: linje ${nr} finnes ikke`);
    else if (regel === "private-key" && !tekstlinje.includes("PRIVATE KEY")) avvik.push(`${sti}: linje ${nr} har ingen testnøkkel`);
  }
  assert.deepEqual(avvik, [], "Oppdater listen med «git hash-object --no-filters <fil>» og kontroller linjenumrene");
});
