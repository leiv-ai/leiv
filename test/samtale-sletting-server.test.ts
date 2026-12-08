/**
 * Når brukeren sletter en samtale (DELETE /api/okter/:id), slettes også det Claude Code og Codex har lagret om den, og
 * sammendragene fra planlagte kjøringer som hørte til samtalen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { lagTesthjem } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("samtale-sletting");
const claudeId = "3f2c9a1e-0b7d-4c55-9e21-6a8b4d2f1c00";
const gammelId = "aa11bb22-0000-4000-8000-000000000001";
const codexId = "019a0000-1111-7222-8333-444455556666";

const { nyOkt, lagreOkt } = await import("../src/okter.ts");
const { planleggerStier } = await import("../src/planlegger/planlegger.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { startServer } = await import("../src/server.ts");

after(() => fs.rmSync(h.rot, { recursive: true, force: true }));

test("sletting av en samtale fjerner agentenes lagrede økter og sammendragene fra planlagte kjøringer", { skip: process.platform === "win32" }, async () => {
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.arbeidsmappe = h.arbeid;
  });
  const okt = nyOkt({ arbeidsmappe: h.arbeid, tilgang: "spor-forst", modellId: "cc" });
  // En økt hos Claude Code som senere ble byttet ut (ny arbeidsmappe), og de som gjelder nå.
  okt.eksterne = { "claude-code": gammelId };
  lagreOkt(okt);
  okt.eksterne = { "claude-code": claudeId, "codex:gpt": codexId };
  lagreOkt(okt);

  const hjem = process.env.HOME!;
  const prosjekt = path.join(hjem, ".claude", "projects", "-arbeid");
  const filer = [
    path.join(prosjekt, `${claudeId}.jsonl`),
    path.join(prosjekt, `${gammelId}.jsonl`),
    path.join(hjem, ".claude", "file-history", claudeId, "a@v1"),
    path.join(hjem, ".codex", "sessions", "2026", "12", "02", `rollout-2026-12-02T09-00-00-${codexId}.jsonl`),
  ];
  for (const f of filer) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, "{}");
  }
  const annen = path.join(prosjekt, "bbbbbbbb-0000-4000-8000-000000000009.jsonl");
  fs.writeFileSync(annen, "{}");
  fs.writeFileSync(
    planleggerStier.kjoringer,
    JSON.stringify({
      versjon: 1,
      kjoringer: [
        { id: "k1", oppgaveId: "o1", start: "2026-12-01T08:00:00.000Z", status: "ferdig", utlost: "plan", oktId: okt.id, sammendrag: "Ola Nordmann har fått svar." },
        { id: "k2", oppgaveId: "o1", start: "2026-12-01T09:00:00.000Z", status: "ferdig", utlost: "plan", oktId: "en-annen", sammendrag: "Behold meg." },
      ],
    }),
  );

  const leiv = await startServer({ port: 7843, planlegger: false });
  try {
    const r = await fetch(`${leiv.url}/api/okter/${okt.id}`, { method: "DELETE", headers: { "x-leiv-token": leiv.token } });
    assert.equal(r.status, 200);
  } finally {
    await leiv.stopp();
  }

  for (const f of filer) assert.equal(fs.existsSync(f), false, f);
  assert.equal(fs.existsSync(path.join(hjem, ".claude", "file-history", claudeId)), false);
  assert.equal(fs.existsSync(annen), true);
  const kjoringer = JSON.parse(fs.readFileSync(planleggerStier.kjoringer, "utf8")).kjoringer;
  assert.equal(kjoringer[0].oktId, undefined);
  assert.equal(kjoringer[0].sammendrag, undefined);
  assert.equal(kjoringer[0].status, "ferdig");
  assert.equal(kjoringer[1].sammendrag, "Behold meg.");
});
