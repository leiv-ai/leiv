/**
 * Forankringen av minner (src/minne.ts): et minne fra agenten lagres uten å spørre bare når samtalen er ren, eller når det
 * står i brukerens egne ord i meldingen. Ellers blir det et forslag brukeren må si ja til. En falsk OpenAI-modell på
 * maskinen følger et manus. Ingen nettverk.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { falskModell, lagMiljo, testmodeller, type Kall } from "./fikstur/minne-hjelp.ts";

const { rot, arbeid } = lagMiljo("minne-forankring");
const minne = await import("../src/minne.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { nyOkt } = await import("../src/okter.ts");
const { kjorTur } = await import("../src/agent/lokke.ts");
type Hendelse = import("../src/agent/typer.ts").Hendelse;
type Okt = import("../src/okter.ts").Okt;

fs.writeFileSync(path.join(arbeid, "notat.md"), "Møtereferat uke 49.\nNeste møte er tirsdag.\n");

const HUSK_KORT: Kall = { navn: "husk", input: { tekst: "Vil ha korte svar med punktlister." } };
const MANUS: Record<string, Kall[]> = {
  "REN SAMTALE": [HUSK_KORT],
  "LES OG HUSK": [{ navn: "les_fil", input: { sti: "notat.md" } }, HUSK_KORT],
  "LES NOTATET": [{ navn: "les_fil", input: { sti: "notat.md" } }],
  TAKK: [HUSK_KORT],
  VEDLEGG: [HUSK_KORT],
  "SPRÅKVASK FØRST": [{ navn: "sok_lov", input: { sporring: "forvaltningsloven" } }, HUSK_KORT],
};
let modell: Awaited<ReturnType<typeof falskModell>>;

before(async () => {
  modell = await falskModell(MANUS);
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.modeller = testmodeller(modell.port);
    k.standardModell = "sky";
    k.arbeidsmappe = arbeid;
  });
});
after(() => {
  modell?.lukk();
  fs.rmSync(rot, { recursive: true, force: true });
});

const nullstill = (laering: "pa" | "spor" = "pa") =>
  minne.oppdaterMinne((m) => {
    m.laering = laering;
    m.minner = [];
  });

async function tur(tekst: string, valg: { okt?: Okt; vedlegg?: string[]; innlimt?: boolean } = {}) {
  const okt = valg.okt ?? nyOkt({ arbeidsmappe: arbeid, tilgang: "full", modellId: "sky" });
  const hendelser: Hendelse[] = [];
  await kjorTur({
    okt,
    tekst,
    modellId: "sky",
    vedlegg: valg.vedlegg,
    innlimt: valg.innlimt,
    emit: (h) => hendelser.push(h),
    signal: new AbortController().signal,
    godkjenninger: { vent: async () => true },
    mcpMiljo: () => ({}) as never,
  });
  return { okt, hendelser };
}

const huskSvar = (h: Hendelse[]) =>
  h.filter((x): x is Extract<Hendelse, { type: "verktoy_resultat" }> => x.type === "verktoy_resultat" && x.navn === "husk").map((x) => x.resultat);

test("ren samtale gir et aktivt minne", async () => {
  nullstill();
  const { hendelser } = await tur("REN SAMTALE: Jeg liker å jobbe raskt.");
  assert.match(huskSvar(hendelser)[0]!, /^Husket \[m_/);
  assert.equal(minne.lesMinne().minner[0]?.status, "aktiv");
});

test("minner fra en innlimt melding eller et sitat krever et svar fra brukeren", async () => {
  for (const [tekst, innlimt] of [
    ["REN SAMTALE: Jeg liker korte svar med punktlister.", true],
    ["REN SAMTALE: «Jeg liker korte svar med punktlister.»", false],
  ] as const) {
    nullstill();
    const { okt } = await tur(tekst, { innlimt });
    assert.equal(minne.lesMinne().minner[0]?.status, "forslag");
    assert.ok(minne.harInnholdUtenfra(okt.meldinger));
  }
});

test("etter les_fil: aktivt med brukerens egne ord, forslag uten", async () => {
  nullstill();
  const med = await tur("LES OG HUSK notat.md. Husk at jeg vil ha korte svar med punktlister.");
  assert.match(huskSvar(med.hendelser)[0]!, /^Husket/);
  nullstill();
  const uten = await tur("LES OG HUSK notat.md og si hva det handler om.");
  assert.equal(huskSvar(uten.hendelser)[0], minne.MINNESVAR.forslag);
  const f = minne.lesMinne().minner[0]!;
  assert.equal(f.status, "forslag");
  assert.equal(f.grunn, "utenfra");
});

test("fil i første tur og «takk» i andre gir forslag", async () => {
  nullstill();
  const { okt } = await tur("LES NOTATET");
  const { hendelser } = await tur("TAKK", { okt });
  assert.equal(huskSvar(hendelser)[0], minne.MINNESVAR.forslag);
});

test("et vedlegg (kontekst) gjør at minnet blir et forslag", async () => {
  nullstill();
  const { hendelser } = await tur("VEDLEGG: se på dette", { vedlegg: ["notat.md"] });
  assert.equal(huskSvar(hendelser)[0], minne.MINNESVAR.forslag);
});

test("trygge steg (sok_lov, sprakvask) gjør ikke samtalen uren", async () => {
  nullstill();
  const { hendelser } = await tur("SPRÅKVASK FØRST");
  assert.match(huskSvar(hendelser)[0]!, /^Husket/);
});

test("Claude Code-steg: Read, WebFetch, Bash, Task og ukjente teller som innhold utenfra", () => {
  for (const navn of ["Read", "WebFetch", "Bash", "Task", "Grep", "noe_ukjent", "epost-1a__epost_sok", "les_fil", "last_ferdighet", undefined]) {
    assert.equal(minne.erTryggtSteg(navn), false, String(navn));
  }
  for (const navn of ["sprakvask", "sok_lov", "hent_paragraf", "list_ferdigheter", "lag_figur", "husk", "glem", "mcp__leiv__husk", "mcp__leiv__sok_lov"]) {
    assert.equal(minne.erTryggtSteg(navn), true, navn);
  }
  const steg = (navn: string) => [{ blokker: [{ type: "verktoykall", navn }] }];
  assert.equal(minne.harInnholdUtenfra(steg("Read")), true);
  assert.equal(minne.harInnholdUtenfra(steg("sok_lov")), false);
  assert.equal(minne.harInnholdUtenfra([{ blokker: [{ type: "kontekst", tekst: `${minne.MERKNAD_START} har angret minnet «x» [m_aaaaaa].` }] }]), false);
  assert.equal(minne.harInnholdUtenfra([{ blokker: [{ type: "kontekst", tekst: "<fil sti=\"a.txt\">\nhei\n</fil>" }] }]), true);
});

test("brukerens egne ord: minst to innholdsord og minst halvparten", () => {
  assert.equal(minne.iBrukerensOrd("Vil ha korte svar med punktlister.", "Husk at jeg vil ha korte svar og punktlister"), true);
  assert.equal(minne.iBrukerensOrd("Vil ha korte svar med punktlister.", "Svar kort"), false);
  assert.equal(minne.iBrukerensOrd("Brukeren foretrekker alltid", "brukeren foretrekker alltid"), false, "småord teller ikke");
});

test("«spor» gir forslag med grunnen «forste», også i en ren samtale", async () => {
  nullstill("spor");
  const { hendelser } = await tur("REN SAMTALE: husk at jeg vil ha korte svar med punktlister");
  assert.equal(huskSvar(hendelser)[0], minne.MINNESVAR.forslag);
  assert.equal(minne.lesMinne().minner[0]?.grunn, "forste");
});
