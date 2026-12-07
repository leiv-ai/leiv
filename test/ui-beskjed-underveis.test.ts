import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { Apifeil, type Melding } from "../ui/src/api.ts";
import { bekreftBeskjed, beskjedutkast, sjekkLagredeBeskjeder } from "../ui/src/komponenter/samtale/beskjedutkast.ts";
import { personverntekst } from "../ui/src/komponenter/samtale/personverntekst.ts";
import { erstattesFra } from "../ui/src/komponenter/samtale/forsok.ts";

const melding = (id: string, tekst: string): Melding => ({
  rolle: "bruker", underveis: true, tilleggsId: id, blokker: [{ type: "tekst", tekst }], tid: new Date().toISOString(),
});

test("bekreftelse følger samtalen, også etter sidebytte, og bevarer tekst skrevet i mellomtiden", async () => {
  const a = beskjedutkast("en");
  a.settTekst("Ta også med tirsdag.");
  a.innlimt = true;
  let id = "";
  const svar = Promise.withResolvers<Melding>();
  const sendt = a.send("tur-1", async (kropp) => {
    assert.equal(kropp.innlimt, true);
    id = kropp.id;
    return svar.promise;
  });
  await a.send("tur-1", () => assert.fail("Trykk nummer to skal ikke sende noe."));
  assert.equal(a.les().sender, true);
  assert.equal(beskjedutkast("en").les().tekst, "Ta også med tirsdag.");
  assert.equal(beskjedutkast("to").les().tekst, "");
  bekreftBeskjed("to", melding(id, "Ta også med tirsdag."));
  assert.equal(a.les().sender, true);
  a.settTekst("Et nytt utkast");
  bekreftBeskjed("en", melding(id, "Ta også med tirsdag."));
  svar.reject(new Error());
  await sendt;
  assert.deepEqual(a.les(), { sender: false, tekst: "Et nytt utkast", feil: "" });
});

test("feil og feil kvittering bevarer teksten, nytt forsøk på samme tur beholder id-en", async () => {
  const felt = beskjedutkast("tre");
  felt.settTekst("Skriv kort.");
  let id = "";
  await felt.send("første", async (kropp) => {
    id = kropp.id;
    throw new Apifeil("Oppgaven tok slutt.", 409);
  });
  assert.equal(felt.les().tekst, "Skriv kort.");
  assert.equal(felt.les().feil, "Oppgaven tok slutt.");
  await felt.send("første", async (kropp) => {
    assert.equal(kropp.id, id);
    return melding("annen", "Skriv kort.");
  });
  assert.match(felt.les().feil, /ingen bekreftelse/);
  await felt.send("neste", async (kropp) => {
    assert.notEqual(kropp.id, id);
    assert.equal(kropp.turId, "neste");
    return melding(kropp.id, "Skriv kort.");
  });
  assert.deepEqual(felt.les(), { sender: false, feil: "", tekst: "" });
});

test("en slettet samtale gir slipp på utkastet selv om et tidligere svar fremdeles er på vei", async () => {
  const felt = beskjedutkast("slettet");
  felt.settTekst("Et utkast.");
  const lever = Promise.withResolvers<Melding>();
  const sending = felt.send("tur", () => lever.promise);
  felt.tom();
  lever.reject(new Error());
  await sending;
  assert.deepEqual(beskjedutkast("slettet").les(), { tekst: "", sender: false, feil: "" });
});

test("personvernkortet navngir beskjeden, og en ny melding med samme tekst får egen plass i historikken", () => {
  const kort = personverntekst({ kilde: "beskjed", funn: "fødselsnummer", mottaker: "OpenAI" });
  assert.equal(kort.funn, "Beskjeden din ser ut til å inneholde fødselsnummer.");
  assert.equal(kort.mottaker, "Beskjeden sendes til OpenAI hvis du tillater det.");
  const okt = { meldinger: [melding("1", "Ta med søndag.")] };
  assert.equal(erstattesFra(okt, "Ta med søndag.", false), -1);
  assert.equal(erstattesFra({ ...okt, feil: "stoppet" }, "Ta med søndag.", true), -1);
});

test("en lagret beskjed bekrefter leveringen etter et sidebytte når begge kvitteringene uteble", async () => {
  const felt = beskjedutkast("fire");
  felt.settTekst("Ta med lørdag.");
  let lagret: Melding;
  await felt.send("tur", async kropp => {
    lagret = melding(kropp.id, kropp.tekst);
    throw new Error();
  });
  const tilbake = beskjedutkast("fire");
  assert.ok(tilbake.les().feil);
  sjekkLagredeBeskjeder("annen", [lagret!]);
  sjekkLagredeBeskjeder("fire", [melding("annen", "Ta med lørdag.")]);
  assert.equal(tilbake.les().tekst, "Ta med lørdag.");
  sjekkLagredeBeskjeder("fire", [lagret!]);
  assert.deepEqual(tilbake.les(), { tekst: "", sender: false, feil: "" });
});

test("ChatGPT får en beskjed i samme samtale fra skrivefeltet, med egen stoppknapp og hele forløpet i historikken",
  { timeout: 120_000, skip: process.platform === "win32" }, async (t) => {
    const { chromium } = await import("playwright-core");
    const lokalChrome = process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome";
    const executablePath = process.env.LEIV_CHROMIUM || (fs.existsSync(lokalChrome) ? lokalChrome : chromium.executablePath());
    if (!fs.existsSync(executablePath)) return t.skip("Chromium er ikke installert.");
    const { lagTesthjem, settTilstand } = await import("./fixtures/agenter/hjelp.ts");
    const h = lagTesthjem("beskjed-i-nettleser", { agenter: ["codex", "claude"] });
    process.env.LEIV_UI = path.join(h.rot, "grensesnitt");
    settTilstand(h, { status: "chatgpt", turtillegg: true });
    const { build } = await import("vite");
    await build({ configFile: path.resolve("ui/vite.config.ts"), logLevel: "silent", build: { outDir: process.env.LEIV_UI } });
    const { oppdaterKonfig } = await import("../src/konfig.ts");
    const { nyOkt, hentOkt, listOkter } = await import("../src/okter.ts");
    const { hentAgentstatus } = await import("../src/agenter/index.ts");
    const { startServer } = await import("../src/server.ts");
    oppdaterKonfig(k => {
      k.oppsettFullfort = true;
      k.autoVask = false;
      k.arbeidsmappe = h.arbeid;
      k.modellkatalog.offentligeOppslag = false;
      k.modeller = [
        { id: "prove", navn: "ChatGPT", type: "codex", modell: "gpt-5.5" },
        { id: "annen", navn: "Annen prøvemodell", type: "codex", modell: "gpt-5.5" },
      ];
      k.standardModell = "annen";
    });
    assert.equal((await hentAgentstatus("codex")).installasjon?.sti, path.join(h.bin, "codex"));
    const okt = nyOkt({ modellId: "prove", arbeidsmappe: h.arbeid, tilgang: "spor-forst" });
    const ledig = net.createServer();
    await new Promise<void>(r => ledig.listen(0, "127.0.0.1", r));
    const port = (ledig.address() as net.AddressInfo).port;
    await new Promise<void>(r => ledig.close(() => r()));
    const leiv = await startServer({ port, planlegger: false });
    t.after(() => leiv.stopp());
    const chrome = await chromium.launch({ executablePath });
    t.after(() => chrome.close());
    const profil = await chrome.newContext({ viewport: { width: 1100, height: 780 } });
    await profil.route("**/*", r => new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort());
    const side = await profil.newPage();
    await side.goto(leiv.engangsadresse());
    await side.getByRole("button", { name: "Send", exact: true }).waitFor();
    // Åpne en eksisterende samtale før oppslaget etter samtalen, arbeidsmappen og modellen er ferdig.
    const oppslag = Promise.withResolvers<void>();
    const visSamtale = Promise.withResolvers<void>();
    await side.route("**/api/okter/" + okt.id, async r => {
      oppslag.resolve();
      await visSamtale.promise;
      await r.continue();
    });
    await side.evaluate(id => { location.hash = "#/samtale/" + id; }, okt.id);
    await oppslag.promise;
    const felt = side.getByRole("textbox", { name: "Melding til Leiv" });
    try {
      await felt.fill("Lag en plan for mandag.");
      assert.equal(await side.getByRole("button", { name: "Send", exact: true }).isDisabled(), true,
        "Det går an å skrive mens samtalen lastes. Mottakeren må være klar før sending.");
      await felt.press("Enter");
      assert.equal(await felt.inputValue(), "Lag en plan for mandag.");
    } finally { visSamtale.resolve(); }
    await side.getByRole("heading", { name: "Hva skal vi jobbe med i dag?" }).waitFor();
    assert.equal(await felt.inputValue(), "Lag en plan for mandag.");
    const forsteMelding = side.waitForRequest(r => r.method() === "POST" && /\/okter\/[^/]+\/melding$/.test(r.url()));
    await felt.press("Enter");
    const foresporsel = await forsteMelding;
    assert.equal(new URL(foresporsel.url()).pathname, "/api/okter/" + okt.id + "/melding");
    assert.equal(foresporsel.postDataJSON().modellId, "prove");
    assert.deepEqual(listOkter().map(o => o.id), [okt.id]);
    await side.getByText("Jeg har begynt.", { exact: true }).first().waitFor();
    const beskjed = side.getByRole("button", { name: "Send beskjed", exact: true });
    const stopp = side.getByRole("button", { name: "Stopp", exact: true });
    const tekst = "Ta med tirsdag.\nSkriv kort.";
    await felt.fill("Ta med tirsdag.");
    await felt.press("Shift+Enter");
    await felt.press("End");
    await felt.pressSequentially("Skriv kort.");
    assert.equal(await felt.inputValue(), tekst);
    // En ny fane kan også nå den aktive turen gjennom hendelsesstrømmen.
    const annenFane = await profil.newPage();
    await annenFane.goto(leiv.url + "/#/samtale/" + okt.id);
    await annenFane.getByRole("button", { name: "Send beskjed", exact: true }).waitFor();
    await annenFane.close();

    const start = Promise.withResolvers<void>();
    const fortsett = Promise.withResolvers<void>();
    const ider: string[] = [];
    await side.route("**/api/okter/*/tillegg", async r => {
      ider.push(r.request().postDataJSON().id);
      if (ider.length > 1) return r.continue();
      start.resolve();
      await fortsett.promise;
      await r.fulfill({ status: 409, json: { feil: "Prøv å sende beskjeden på nytt." } });
    });
    await felt.press("Enter");
    await start.promise;
    assert.equal(await beskjed.isDisabled(), true);
    assert.equal(await stopp.isEnabled(), true);
    assert.equal(await felt.inputValue(), tekst);
    await felt.press("Enter");
    fortsett.resolve();
    await side.getByRole("alert").filter({ hasText: "Prøv å sende beskjeden på nytt." }).waitFor();
    assert.equal(await felt.inputValue(), tekst);
    await beskjed.click();
    await side.getByText("Jeg tok med beskjeden.", { exact: true }).first().waitFor();
    await stopp.waitFor({ state: "detached" });
    assert.equal(await felt.inputValue(), "");
    assert.equal(ider.length, 2);
    assert.equal(ider[0], ider[1]);
    await side.reload();
    await side.getByText("Sendt underveis", { exact: true }).waitFor();
    assert.deepEqual(await side.locator(".logg-boble, .svar-markdown").allTextContents().then(ts => ts.map(s => s.trim()).filter(Boolean)),
      ["Lag en plan for mandag.", "Jeg har begynt.", tekst, "Jeg tok med beskjeden."]);
    assert.equal(hentOkt(okt.id)?.meldinger.filter(m => m.underveis).length, 1);

    const neste = nyOkt({ modellId: "prove", arbeidsmappe: h.arbeid, tilgang: "spor-forst" });
    await felt.fill("Et usendt utkast i den første samtalen.");
    const sendtVedBytte: string[] = [];
    side.on("request", r => {
      const sti = new URL(r.url()).pathname;
      if (r.method() === "POST" && (sti === "/api/okter" || sti.endsWith("/melding"))) sendtVedBytte.push(sti);
    });
    await side.route("**/api/okter/" + neste.id, r => r.fulfill({ status: 503, json: { feil: "Samtalen er utilgjengelig." } }), { times: 1 });
    await side.evaluate(id => {
      const send = document.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!;
      location.hash = "#/samtale/" + id;
      send.click(); // Den gamle siden kan ennå ligge i vinduet frem til hashchange er behandlet.
    }, neste.id);
    await side.getByText("Fant ikke samtalen.", { exact: true }).waitFor();
    assert.deepEqual(sendtVedBytte, []);
    await side.evaluate(id => { location.hash = "#/samtale/" + id; }, okt.id);
    await side.getByText("Sendt underveis", { exact: true }).waitFor();
    assert.equal(await felt.inputValue(), "Et usendt utkast i den første samtalen.");
    await side.evaluate(id => { location.hash = "#/samtale/" + id; }, neste.id);
    await side.getByRole("heading", { name: "Hva skal vi jobbe med i dag?" }).waitFor();
    assert.equal(await felt.inputValue(), "");
    await felt.fill("Lag en plan for uka.");
    await felt.press("Enter");
    await side.getByText("Jeg har begynt.", { exact: true }).first().waitFor();
    const venter = Promise.withResolvers<void>();
    const slipp = Promise.withResolvers<void>();
    await side.route("**/api/okter/*/tillegg", async r => {
      venter.resolve();
      await slipp.promise;
      await r.continue();
    });
    await felt.fill("Ta med helgen.");
    await beskjed.click();
    await venter.promise;
    try {
      await stopp.click();
      await stopp.waitFor({ state: "detached" });
    } finally { slipp.resolve(); }
    await side.getByRole("alert").waitFor();
    assert.equal(await felt.inputValue(), "Ta med helgen.");
    assert.equal(hentOkt(neste.id)?.meldinger.some(m => m.underveis), false);
  });
