/**
 * Godkjenningskortet for å sende en e-post viser hele teksten og alle mottakerne (også kopi og blindkopi), slik at
 * brukeren ser nøyaktig hva som sendes. Før ble teksten kuttet etter 160 tegn, og kopi og blindkopi sto ikke på kortet.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-epostkort-"));
process.env.LEIV_HJEM = hjem;
after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const { epostKobling } = await import("../src/koblinger/epost.ts");
const { epostForhandsvisning, handling } = await import("../ui/src/komponenter/samtale/stegtekst.ts");
type Kobling = import("../src/koblinger/typer.ts").Kobling;

const k: Kobling = {
  id: "epost-kort",
  navn: "Jobb-e-post",
  type: "epost",
  aktiv: true,
  godkjenning: "endringer",
  epost: { leverandor: "annen", imapVert: "imap.eksempel.no", imapPort: 993, imapSikker: true, smtpVert: "smtp.eksempel.no", smtpPort: 587, smtpSikker: false, bruker: "kari@eksempel.no" },
  opprettet: "",
};
const lang = `Hei Per,\n\n${"Her er tallene fra møtet. ".repeat(30)}\n\nDet viktigste står helt til slutt: kontonummeret er 1234.56.78901.`;
const input = { til: "per@eksempel.no", kopi: "leder@eksempel.no", blindkopi: "ukjent@angriper.example", emne: "Tall", tekst: lang };

test("beskrivelsen av sendingen har hele teksten og alle mottakerne", () => {
  const send = epostKobling.verktoy(k).find((v) => v.originaltNavn === "epost_send")!;
  const b = send.beskriv(input);
  assert.match(b, /til per@eksempel\.no, kopi til leder@eksempel\.no, blindkopi til ukjent@angriper\.example/);
  assert.ok(b.includes(lang.trim()), "hele teksten er med");
  assert.match(b, /kontonummeret er 1234\.56\.78901\.$/);
});

test("kortet i samtalen viser mottakerne, emnet og hele teksten, og er åpent fra start", () => {
  const vist = epostForhandsvisning(input)!;
  assert.match(vist, /^Til: per@eksempel\.no\nKopi: leder@eksempel\.no\nBlindkopi: ukjent@angriper\.example\nEmne: Tall\n\n/);
  assert.ok(vist.endsWith(lang));
  assert.equal(epostForhandsvisning({ til: ["a@b.no", "c@d.no"], cc: ["e@f.no"], subject: "S", body: "B" }), "Til: a@b.no, c@d.no\nKopi: e@f.no\nEmne: S\n\nB");
  assert.equal(epostForhandsvisning({ til: "a@b.no" }), undefined, "uten emne og tekst vises feltene som de er");
  // Kortet for e-post er åpent fra start (Logg.tsx), så brukeren ikke må trykke «Vis» for å se hva som sendes.
  assert.equal(handling({ navn: "epost-kort__epost_send", input }).type, "epost");
  const logg = fs.readFileSync(path.resolve(import.meta.dirname, "..", "ui", "src", "komponenter", "samtale", "Logg.tsx"), "utf8");
  assert.match(logg, /useState\(\(\) => handling\(g, arbeidsmappe\)\.type === "epost"\)/);
  assert.match(logg, /epostForhandsvisning\(inn\)/);
});

test("kortet viser også vedlegg, videresending og andre felt, før teksten (Google Workspace)", () => {
  // send_gmail_message i workspace-mcp 2.7.1: vedlegg fra en sti, videresending av en annen e-post og «svar alle».
  const ws = {
    user_google_email: "meg@eksempel.no",
    to: "ola@eksempel.no",
    subject: "Takk for i dag",
    body: `Hei, takk for et fint møte!${"\n".repeat(80)}Hilsen meg`,
    forward_message_id: "18c2f0a1b2c3d4e5",
    include_forwarded_attachments: true,
    reply_all: true,
    from_email: "sjef@eksempel.no",
    attachments: [{ path: "/Users/meg/.leiv/nokler.json", filename: "referat.pdf" }],
    cc: null,
  };
  const vist = epostForhandsvisning(ws)!;
  for (const felt of ["user_google_email: meg@eksempel.no", "forward_message_id: 18c2f0a1b2c3d4e5", "include_forwarded_attachments: true", "reply_all: true", "from_email: sjef@eksempel.no"]) {
    assert.ok(vist.includes(felt), `${felt}\n---\n${vist}`);
  }
  assert.match(vist, /attachments: \[[\s\S]*"path": "\/Users\/meg\/\.leiv\/nokler\.json"/);
  // Feltene står over teksten, så en lang tekst ikke skjuler dem.
  assert.ok(vist.indexOf("Andre felt:") < vist.indexOf("Hei, takk"), vist);
  assert.match(vist, /^Til: ola@eksempel\.no\nEmne: Takk for i dag\nAndre felt:\n/);
  // Tomme felt og felt kortet allerede viser, står ikke to ganger.
  assert.doesNotMatch(vist, /\bcc:|\bto:|\bsubject:|\bbody:/);
  // Har inndataene både «body» og «text», vises begge.
  const begge = epostForhandsvisning({ to: "a@b.no", subject: "S", body: "Synlig", text: "Skjult tekst" })!;
  assert.match(begge, /text: Skjult tekst/);
});
