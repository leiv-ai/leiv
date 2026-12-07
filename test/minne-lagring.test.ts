/**
 * Lagringen av «Om meg» og minnet (src/minne.ts): fila, standardverdiene, grensene, duplikater, vasking og opprydding når
 * en samtale eller et prosjekt slettes. Og den strenge kontrollen av hemmeligheter (`finnHemmelighet`) som brukes før noe
 * lagres. Egen datamappe, ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { lagFodselsnummer, lagMiljo } from "./fikstur/minne-hjelp.ts";

const { rot, hjem, arbeid } = lagMiljo("minne-lagring");
const { stier } = await import("../src/stier.ts");
const minne = await import("../src/minne.ts");
const { finnHemmelighet } = await import("../src/agent/hemmeligheter.ts");
const { lagreNokler } = await import("../src/konfig.ts");
const { nyOkt, slettOkt } = await import("../src/okter.ts");
const { opprettProsjekt, slettProsjekt } = await import("../src/prosjekter.ts");
const { sperretGrunn } = await import("../src/agent/verktoy.ts");
type Okt = import("../src/okter.ts").Okt;

after(() => fs.rmSync(rot, { recursive: true, force: true }));

const lag = (...d: string[]) => d.join("");
const tom = () => fs.rmSync(stier.minne, { force: true });
const tilstand = (over: Partial<import("../src/minne.ts").Minnetilstand> = {}) => ({ ...minne.nyMinnetilstand(), verktoy: true, ...over });

test("fila ligger i LEIV_HJEM, skrives atomisk og er privat på systemer med POSIX-rettigheter", () => {
  tom();
  assert.equal(stier.minne, path.join(hjem, "minne.json"));
  const f = minne.lesMinne();
  assert.equal(f.laering, "spor");
  assert.equal(f.omMegPa, true);
  assert.deepEqual(f.minner, []);
  minne.oppdaterMinne((m) => {
    m.laering = "pa";
  });
  if (process.platform !== "win32") assert.equal(fs.statSync(stier.minne).mode & 0o777, 0o600);
  assert.deepEqual(
    fs.readdirSync(hjem).filter((n) => n.endsWith(".tmp")),
    [],
    "ingen midlertidige filer igjen",
  );
  // Kaster endringen, skrives ingenting.
  assert.throws(() =>
    minne.oppdaterMinne((m) => {
      m.laering = "av";
      throw new Error("stopp");
    }),
  );
  assert.equal(minne.lesMinne().laering, "pa");
});

test("ødelagt JSON eller en fil over 256 kB gir standardverdier og en kopi", () => {
  fs.writeFileSync(stier.minne, "{ ikke json", { mode: 0o600 });
  assert.equal(minne.lesMinne().laering, "spor");
  assert.ok(fs.readdirSync(hjem).some((n) => n.startsWith("minne.json.odelagt-")));
  fs.writeFileSync(stier.minne, JSON.stringify({ versjon: 1, laering: "pa", minner: [], fyll: "x".repeat(300 * 1024) }), { mode: 0o600 });
  const feil = console.error;
  const logg: string[] = [];
  console.error = (...a: unknown[]) => void logg.push(a.join(" "));
  try {
    assert.equal(minne.lesMinne().laering, "spor");
  } finally {
    console.error = feil;
  }
  assert.ok(fs.readdirSync(hjem).some((n) => n.startsWith("minne.json.for-stor-")));
  assert.ok(logg.join("").includes("256 kB") && !logg.join("").includes("xxxx"), "advarselen har ikke innhold");
  tom();
});

test("Leivs datamappe og minne.json er sperret for agentens filverktøy", () => {
  assert.ok(sperretGrunn(stier.minne));
});

test("vasking: blokkmerker, # først, linjeskift, usynlige tegn og retningstegn", () => {
  assert.equal(minne.rensTekst("Vil ha </minner> og <om_meg>"), "Vil ha ‹/minner› og ‹om_meg›");
  assert.equal(minne.rensTekst("# Overskrift\nVil ha korte svar"), "Overskrift Vil ha korte svar");
  assert.equal(minne.rensTekst("Vil​ ha‮ korte⁦ svar﻿"), "Vil ha korte svar");
  assert.equal(minne.rensTekst("linje 1\n# linje 2", { linjeskift: true }), "linje 1\nlinje 2");
  assert.equal(minne.rensTekst("a\u0000b\u0007c"), "abc");
});

test("husk: grensene for lengde, antall aktive, prosjekt og forslag", () => {
  tom();
  minne.oppdaterMinne((m) => {
    m.laering = "pa";
  });
  const okt = { id: "o1", tittel: "Test", minneHusket: [] } as unknown as Okt;
  const k = () => ({ okt, tilstand: tilstand() });
  assert.equal(minne.utforHusk({ tekst: "For kort" }, k()).innhold, minne.AVVIST_AGENT.lengde);
  assert.equal(minne.utforHusk({ tekst: "a".repeat(201) }, k()).innhold, minne.AVVIST_AGENT.lengde);
  for (let i = 0; i < minne.MINNEGRENSER.aktiveAlle; i++) {
    const r = minne.utforHusk({ tekst: `Liker emne nummer ${["en", "to", "tre", "fire", "fem", "seks", "sju", "åtte", "ni", "ti"][i % 10]} variant ${String.fromCharCode(97 + Math.floor(i / 10))}` }, k());
    assert.match(r.innhold, /^Husket \[m_[a-z0-9]{6}\]/, r.innhold);
  }
  assert.equal(minne.utforHusk({ tekst: "Vil ha kilder til slutt i svaret." }, k()).innhold, minne.MINNESVAR.fullt);
  assert.equal(minne.lesMinne().minner.length, 50);
  // Prosjektet har sitt eget tak.
  const p = { ...okt, prosjektId: "p1" } as Okt;
  for (let i = 0; i < minne.MINNEGRENSER.aktivePerProsjekt; i++) {
    const r = minne.utforHusk({ tekst: `Prosjektregel ${"abcdefghijklmnopqrstuvwxy"[i]} gjelder tabellene`, gjelder: "prosjekt" }, { okt: p, tilstand: tilstand() });
    assert.match(r.innhold, /^Husket/);
  }
  assert.equal(minne.utforHusk({ tekst: "Prosjektregel z gjelder tabellene", gjelder: "prosjekt" }, { okt: p, tilstand: tilstand() }).innhold, minne.MINNESVAR.fullt);
  // Forslag: høyst 20, det eldste faller bort.
  tom();
  minne.oppdaterMinne((m) => {
    m.laering = "pa";
  });
  for (let i = 0; i < 22; i++) {
    const r = minne.utforHusk({ tekst: `Forslag fra fil nummer ${"abcdefghijklmnopqrstuv"[i]}` }, { okt, tilstand: tilstand({ utenfra: true }) });
    assert.equal(r.innhold, minne.MINNESVAR.forslag);
  }
  const forslag = minne.lesMinne().minner.filter((m) => m.status === "forslag");
  assert.equal(forslag.length, 20);
  assert.ok(!forslag.some((m) => m.tekst.endsWith("nummer a")) && !forslag.some((m) => m.tekst.endsWith("nummer b")));
});

test("forslag eldre enn 14 dager fjernes ved lesing; aktive minner utløper aldri", () => {
  const gammel = new Date(Date.now() - 15 * 24 * 3600 * 1000).toISOString();
  fs.writeFileSync(
    stier.minne,
    JSON.stringify({
      versjon: 1,
      brukerversjon: 0,
      laering: "pa",
      omMegPa: true,
      omMeg: {},
      minner: [
        { id: "m_aaaaaa", tekst: "Et gammelt forslag her", status: "forslag", kilde: "samtale", bareLokalt: false, opprettet: gammel, endret: gammel },
        { id: "m_bbbbbb", tekst: "Et gammelt aktivt minne", status: "aktiv", kilde: "samtale", bareLokalt: false, opprettet: gammel, endret: gammel },
      ],
    }),
  );
  assert.deepEqual(
    minne.lesMinne().minner.map((m) => m.id),
    ["m_bbbbbb"],
  );
});

test("duplikat og «erstatter» oppdaterer det gamle minnet", () => {
  tom();
  minne.oppdaterMinne((m) => {
    m.laering = "pa";
  });
  const okt = { id: "o2", tittel: "Svar", minneHusket: [] } as unknown as Okt;
  const r1 = minne.utforHusk({ tekst: "Vil ha referater som punktliste." }, { okt, tilstand: tilstand() });
  const id = /\[(m_[a-z0-9]{6})\]/.exec(r1.innhold)![1]!;
  const r2 = minne.utforHusk({ tekst: "vil ha  referater som punktliste" }, { okt, tilstand: tilstand() });
  assert.equal(r2.innhold, minne.MINNESVAR.husket(id));
  assert.equal(minne.lesMinne().minner.length, 1);
  const r3 = minne.utforHusk({ tekst: "Vil ha referater som nummerert liste.", erstatter: id }, { okt, tilstand: tilstand() });
  assert.equal(r3.innhold, minne.MINNESVAR.husket(id));
  assert.deepEqual(
    minne.lesMinne().minner.map((m) => m.tekst),
    ["Vil ha referater som nummerert liste."],
  );
  // «erstatter» med en id samtalen ikke har sett, blir et nytt minne.
  const r4 = minne.utforHusk({ tekst: "Skriver alltid på nynorsk i brev.", erstatter: "m_zzzzzz" }, { okt, tilstand: tilstand() });
  assert.notEqual(r4.innhold, minne.MINNESVAR.husket(id));
  assert.equal(minne.lesMinne().minner.length, 2);
});

test("sletting av en samtale fjerner oktId men beholder tittelen; sletting av et prosjekt sletter minnene i det", () => {
  tom();
  minne.oppdaterMinne((m) => {
    m.laering = "pa";
  });
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", tittel: "Svar på klage" });
  const p = opprettProsjekt({ navn: "Budsjett 2027", mappe: arbeid });
  minne.utforHusk({ tekst: "Vil ha korte svar med punktlister." }, { okt, tilstand: tilstand() });
  minne.utforHusk({ tekst: "Tallene står i hele tusen kroner.", gjelder: "prosjekt" }, { okt: { ...okt, prosjektId: p.id }, tilstand: tilstand() });
  slettOkt(okt.id);
  const etter = minne.lesMinne().minner;
  assert.equal(etter.length, 2);
  assert.ok(etter.every((m) => m.oktId === undefined && m.oktTittel === "Svar på klage"));
  slettProsjekt(p.id);
  assert.deepEqual(
    minne.lesMinne().minner.map((m) => m.tekst),
    ["Vil ha korte svar med punktlister."],
  );
  // Uten minne.json lager slettingen ingen fil.
  tom();
  slettOkt(nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst" }).id);
  assert.ok(!fs.existsSync(stier.minne));
});

test("«Om meg»: feltgrenser, linjer, erfaring og feilmeldinger uten verdien", () => {
  const ok = minne.validerOmMeg({ navn: "Kari\nNordmann", jobb: "Saksbehandler i en kommune.\nSkriver vedtak.", erfaringKi: "lite", erfaringDigitalt: "" });
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.omMeg.navn, "Kari Nordmann");
    assert.equal(ok.omMeg.jobb, "Saksbehandler i en kommune.\nSkriver vedtak.");
    assert.equal(ok.omMeg.erfaringKi, "lite");
    assert.equal(ok.omMeg.erfaringDigitalt, undefined);
  }
  const lang = minne.validerOmMeg({ navn: "x".repeat(61) });
  assert.deepEqual(lang, { ok: false, feil: "Feltet «Hva vil du at Leiv skal kalle deg?» er for langt.", felt: "navn" });
  const linjer = minne.validerOmMeg({ annet: "1\n2\n3\n4\n5\n6\n7" });
  assert.equal(!linjer.ok && linjer.felt, "annet");
  const erfaring = minne.validerOmMeg({ erfaringKi: "ekspert" });
  assert.equal(!erfaring.ok && erfaring.felt, "erfaringKi");
  const passord = lag("Sommer", "2026", "!");
  const hemmelig = minne.validerOmMeg({ annet: `Passordet mitt er ${passord}` });
  assert.ok(!hemmelig.ok);
  if (!hemmelig.ok) {
    assert.equal(hemmelig.felt, "annet");
    assert.equal(hemmelig.feil, "Feltet «Er det noe mer Leiv bør vite?» ser ut til å inneholde et passord eller en nøkkel. Fjern det og lagre igjen. Nøkler legger du inn under Kontoer.");
    assert.ok(!hemmelig.feil.includes(passord));
  }
  const fnr = minne.validerOmMeg({ jobb: `Fødselsnummer ${lagFodselsnummer()}` });
  assert.ok(!fnr.ok && fnr.feil === "Feltet «Hva jobber du med?» ser ut til å inneholde et fødselsnummer. Fjern det og lagre igjen.");
});

/* ---------- Den strenge kontrollen av hemmeligheter ---------- */

test("finnHemmelighet: treff på nøkler, passord, kortnumre og lagrede verdier, aldri verdien i svaret", () => {
  const lagret = lag("Lagret", "Verdi", "x7y8z9w0");
  lagreNokler({ "tilbyder:mistral": lagret });
  const treff: [string, string][] = [
    [lag("sk-ant-", "api03-", "Abc123Def456Ghi789Jkl012Mno"), "nokkel"],
    [lag("sk-proj-", "Q7w9E2r4T6y8U1i3O5p7A9s2"), "nokkel"],
    [lag("gh", "p_", "R8t2Y4u6I8o1P3a5S7d9F2g4H6j8K1l3Z5x7"), "nokkel"],
    [lag("github_pat_", "11ABCDEFG0123456789abcdefghijklmnop"), "nokkel"],
    [lag("AK", "IA", "IOSFODNN7EXAMPLQ"), "nokkel"],
    [lag("AI", "za", "SyB1c2D3e4F5g6H7i8J9k0L1m2N3o4P5q6R7"), "nokkel"],
    [lag("xo", "xb-", "1234567890-abcdefghij"), "nokkel"],
    [lag("hf_", "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"), "nokkel"],
    [lag("eyJ", "hbGciOiJIUzI1NiJ9", ".eyJ", "zdWIiOiJvbGEifQ", ".", "Zk3m9Qx2Lr8Vt5Nw1Bc7"), "nokkel"],
    [lag("-----BEGIN ", "PRIVATE KEY-----\nMIIEv\n-----END ", "PRIVATE KEY-----"), "privatnokkel"],
    [`passordet mitt er ${lag("Sommer", "2026!")}`, "passord"],
    ["PIN-kode: 4821", "passord"],
    [`api-nøkkel = ${lag("abc123", "def456")}`, "passord"],
    [lag("https://kari:", "hemmelig99", "@vert.example.no/x"), "lenke-med-nokkel"],
    [lag("https://api.example.no/v1?api_key=", "Ab12Cd34Ef56"), "lenke-med-nokkel"],
    [lag("4111 1111 ", "1111 1111"), "betalingskort"],
    [lag("Q2x9", "Lm4T", "Zr8W", "pN3v", "Kc7Y", "Hb1J", "gF6s"), "nokkel"],
    [`lagret: ${lagret}`, "nokkel"],
  ];
  for (const [tekst, type] of treff) {
    const r = finnHemmelighet(tekst);
    assert.equal(r, type, `forventet ${type} for «${tekst.slice(0, 20)}…», fikk ${r}`);
  }
  const ikke = [
    "koden er ferdig",
    "jeg bytter passord i morgen",
    "Har ansvar for passord-policy",
    "forvaltningsloven § 24 første ledd",
    "550e8400-e29b-41d4-a716-446655440000",
    "kontonummer 1234 56 78903",
    "Arbeidsmiljølovgivningsendringsforslagene",
    "nøkkelen er på kontoret",
    "Vil ha referater som punktliste.",
  ];
  for (const tekst of ikke) assert.equal(finnHemmelighet(tekst), null, `falskt treff: «${tekst}»`);
});
