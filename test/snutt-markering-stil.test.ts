/**
 * Markeringene i et svar i Leiv-vinduet (lagStrom i ui/src/snutt/primitiver/leiv/felles.tsx): stilen blir en klasse i
 * HTML-en som settes inn i filmen. Bare de kjente stilene (gul, understrek, stryk, ring) slipper gjennom; alt annet blir
 * «gul», så teksten i en film aldri blir HTML. Gyldige stiler virker som før.
 */
import * as React from "react";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { Markering } from "../ui/src/snutt/format.ts";

// Ikoner.tsx har ikke /** @jsxRuntime automatic */, så JSX-en der blir React.createElement når tsx kjører den.
(globalThis as Record<string, unknown>).React = React;

const { lagStrom } = await import("../ui/src/snutt/primitiver/leiv/felles.tsx");
const { valider } = await import("../ui/src/snutt/format.ts");

const TEKST = "Fristen er **tre uker** etter at vedtaket er mottatt.";

/** Klassene på markeringsspennene i HTML-en. */
const merkeklasser = (html: string) => [...html.matchAll(/<span class="sn-lv-merk ([^"]*)"/g)].map((m) => m[1]);

test("en ukjent stil på en markering blir «gul» og kommer aldri inn i HTML-en", () => {
  const onde = [
    'gul"><img src=x onerror="alert(1)">',
    "gul' onmouseover='alert(1)",
    "gul\"><script>alert(1)</script><span class=\"",
    "ring onclick=alert(1)",
    "<b>",
    "",
  ];
  for (const stil of onde) {
    for (const tekst of ["tre uker", "vedtaket er mottatt"]) {
      const m = { id: "m1", t: 1, tekst, stil } as unknown as Markering;
      const { html, mangler } = lagStrom(TEKST, "svar", [m]);
      assert.deepEqual(mangler, [], `${tekst} ble funnet`);
      assert.deepEqual(merkeklasser(html), ["gul"], JSON.stringify(stil));
      assert.ok(!html.includes("onerror") && !html.includes("<img") && !html.includes("<script") && !html.includes("onmouseover") && !html.includes("onclick"), html);
    }
  }
  // Andre typer enn tekst (fra JSON) blir også «gul».
  for (const stil of [42, null, { toString: () => '"><img src=x>' }, ["gul"]]) {
    const { html } = lagStrom(TEKST, "svar", [{ id: "m1", t: 1, tekst: "tre uker", stil } as unknown as Markering]);
    assert.deepEqual(merkeklasser(html), ["gul"], String(stil));
  }
});

test("de kjente stilene virker som før, og uten stil blir det «gul»", () => {
  for (const stil of ["gul", "understrek", "stryk", "ring"] as const) {
    const { html } = lagStrom(TEKST, "svar", [{ id: "m1", t: 1, tekst: "vedtaket er mottatt", stil }]);
    assert.deepEqual(merkeklasser(html), [stil]);
    assert.match(html, /data-merk="m1"/);
  }
  assert.deepEqual(merkeklasser(lagStrom(TEKST, "svar", [{ id: "m1", t: 1, tekst: "tre uker" }]).html), ["gul"]);
});

test("valider() avviser en film med en ukjent stil på en markering, og godtar de kjente", () => {
  // Render-siden viser bare filmer uten feil fra en adresse eller en fil (ui/src/snutt/render.tsx).
  const med = (stil: string) => {
    const s = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures/snutter/oppdrag-og-godkjenning.json"), "utf8"));
    s.scener[1].elementer[0].visninger[1].visning.meldinger[1].markeringer = [{ id: "m1", t: 12, tekst: "notatene", stil }];
    return valider(s);
  };
  for (const stil of ["gul", "understrek", "stryk", "ring"]) assert.deepEqual(med(stil).feil, [], stil);
  const r = med('gul"><img src=x onerror=alert(1)>');
  assert.ok(
    r.feil.some((f) => /markeringer\[0\]\.stil$/.test(f.sti)),
    `ingen feil på stilen: ${r.feil.map((f) => `${f.sti}: ${f.tekst}`).join(" | ")}`,
  );
});
