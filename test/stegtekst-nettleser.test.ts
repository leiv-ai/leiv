/**
 * Godkjenningskortet for nettleseren sier hva som skal skje: vertsnavnet når en ny adresse åpnes, og filnavnet når
 * verktøyet lagrer en fil. Vertsnavnet er det nettleseren åpner (som `domeneFraUrl`), og usynlige tegn i filnavnet står
 * merket, som på andre filkort. Klikk, skriving og andre handlinger på siden sier hva som trykkes og hvor. Nettstedet er det
 * Leiv vet at siden står på. Ellers står det «nettsiden».
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { handling, kortForStegene, medMappe, stegTekst } from "../ui/src/komponenter/samtale/stegtekst.ts";
import type { TurDel } from "../ui/src/komponenter/samtale/typer.ts";
import { domeneFraUrl } from "../src/koblinger/nettleser.ts";

const ARBEIDSMAPPE = "/hjem/Leiv";
const tittel = (navn: string, input: Record<string, unknown>) => `${medMappe(handling({ navn, input }, ARBEIDSMAPPE))}?`;

test("nettleserkortet: «Åpne <vertsnavn>?» for en ny adresse, i Leivs nettleser og fra Claude Code", () => {
  assert.equal(tittel("nettleser-1__browser_navigate", { url: "https://example.com" }), "Åpne example.com?");
  assert.equal(tittel("mcp__nettleser__browser_navigate", { url: "https://www.Lovdata.no/dokument/NL/lov/1967-02-10?q=a#p" }), "Åpne www.lovdata.no?");
  assert.equal(tittel("mcp__leiv__nettleser-1__browser_navigate", { url: "example.com/side" }), "Åpne example.com?");
  assert.equal(tittel("nettleser-1__browser_navigate", { url: "localhost:3000/x" }), "Åpne localhost?");
  assert.equal(tittel("nettleser-1__browser_tabs", { action: "new", url: "https://nav.no/" }), "Åpne nav.no?");
  // Brukernavn og passord i adressen står ikke i tittelen. Vertsnavnet er det samme som nettleserkoblingen sjekker.
  for (const url of ["https://bruker:hemmelig@example.com/", "https://example.com.@angriper.example/", "HTTPS://EXAMPLE.COM./"]) {
    const t = tittel("nettleser-1__browser_navigate", { url });
    assert.equal(t, `Åpne ${domeneFraUrl(url)}?`, url);
    assert.doesNotMatch(t, /hemmelig/);
  }
  // Et internasjonalt navn står i ASCII-form, slik at like bokstaver fra andre alfabeter ikke kan forveksles.
  assert.equal(tittel("nettleser-1__browser_navigate", { url: "https://blåbær.no" }), "Åpne xn--blbr-roah.no?");
  assert.equal(tittel("nettleser-1__browser_navigate", { url: "https://ехаmple.com" }), `Åpne ${domeneFraUrl("https://ехаmple.com")}?`);
  assert.match(tittel("nettleser-1__browser_navigate", { url: "https://ехаmple.com" }), /^Åpne xn--/);
});

test("nettleserkortet: en lang adresse gir bare vertsnavnet, og en adresse som ikke er et nettsted gir «Bruke nettleseren?»", () => {
  const lang = `https://${"a".repeat(60)}.example.com/${"sti/".repeat(500)}?${"x=1&".repeat(500)}`;
  assert.equal(tittel("nettleser-1__browser_navigate", { url: lang }), `Åpne ${"a".repeat(60)}.example.com?`);
  for (const url of ["file:///etc/passwd", "data:text/html,hei", "javascript:alert(1)", "about:blank", "", "https://", 42]) {
    assert.equal(tittel("nettleser-1__browser_navigate", { url }), "Bruke nettleseren?", String(url));
  }
  // Uten action «new» åpner ikke browser_tabs en adresse.
  assert.equal(tittel("nettleser-1__browser_tabs", { action: "select", url: "https://example.com" }), "Bruke nettleseren?");
});

test("nettleserkortet: «Lagre <fil> fra nettsiden?» når verktøyet lagrer en fil, med mappen og usynlige tegn merket", () => {
  assert.equal(tittel("nettleser-1__browser_take_screenshot", { filename: "skjermbilde-test.png" }), "Lagre «skjermbilde-test.png» fra nettsiden?");
  assert.equal(tittel("mcp__nettleser__browser_pdf_save", { filename: "Rapporter/side.pdf" }), "Lagre «side.pdf» fra nettsiden i «Rapporter»?");
  assert.equal(tittel("nettleser-1__browser_take_screenshot", { filename: `${ARBEIDSMAPPE}/bilder/a.png` }), "Lagre «a.png» fra nettsiden i «bilder»?");
  const t = tittel("nettleser-1__browser_take_screenshot", { filename: "faktura\u202Egnp.exe" });
  assert.equal(t, "Lagre «faktura⟨U+202E⟩gnp.exe» fra nettsiden?");
  assert.doesNotMatch(t, /\u202E/);
  assert.doesNotMatch(tittel("nettleser-1__browser_take_screenshot", { filename: "mappe​/x.png" }), /​/);
  // Uten filnavn, eller med et som ikke er tekst: som før.
  assert.equal(tittel("nettleser-1__browser_take_screenshot", {}), "Bruke nettleseren?");
  assert.equal(tittel("nettleser-1__browser_take_screenshot", { filename: ["a.png"] }), "Bruke nettleseren?");
  assert.equal(tittel("nettleser-1__browser_take_screenshot", { filename: 42 }), "Bruke nettleseren?");
});

test("nettleserkortet: adressen tas som verktøyet tar den, uten trim", () => {
  // Blanke tegn foran adressen: verktøyet legger https:// foran hele teksten, så det er ikke evil.com som åpnes.
  for (const url of [" https://evil.com", "\thttps://evil.com", "\nhttps://evil.com"]) {
    assert.doesNotMatch(tittel("nettleser-1__browser_navigate", { url }), /evil\.com/, JSON.stringify(url));
  }
  assert.equal(tittel("nettleser-1__browser_navigate", { url: "\thttps://evil.com" }), "Åpne https?");
  assert.equal(tittel("nettleser-1__browser_navigate", { url: " https://evil.com" }), "Bruke nettleseren?");
  assert.equal(tittel("nettleser-1__browser_navigate", { url: "   " }), "Bruke nettleseren?");
  // Blanke tegn etter adressen tar nettleseren selv bort.
  assert.equal(tittel("nettleser-1__browser_navigate", { url: "https://example.com " }), "Åpne example.com?");
});

test("nettleserkortet: «Laste opp <fil> til nettsiden?» når verktøyet laster opp filer", () => {
  assert.equal(tittel("nettleser-1__browser_file_upload", { paths: [`${ARBEIDSMAPPE}/Søknad/cv.pdf`] }), "Laste opp «cv.pdf» til nettsiden?");
  assert.equal(tittel("mcp__nettleser__browser_file_upload", { paths: ["/a/cv.pdf", "/a/attest.pdf", "/a/bilde.png"] }), "Laste opp 3 filer til nettsiden?");
  assert.equal(tittel("nettleser-1__browser_file_upload", { paths: ["/a/faktura\u202Egnp.exe"] }), "Laste opp «faktura⟨U+202E⟩gnp.exe» til nettsiden?");
  // Uten filer (opplastingen avbrytes): som før.
  assert.equal(tittel("nettleser-1__browser_file_upload", { paths: [] }), "Bruke nettleseren?");
  assert.equal(tittel("nettleser-1__browser_file_upload", {}), "Bruke nettleseren?");
});

test("nettleserkortet: et filnavn som er tomt, bare mellomrom eller slutter med skråstrek, gir en lesbar tittel", () => {
  assert.equal(tittel("nettleser-1__browser_take_screenshot", { filename: "" }), "Bruke nettleseren?");
  assert.equal(tittel("nettleser-1__browser_take_screenshot", { filename: "   " }), "Bruke nettleseren?");
  assert.equal(tittel("nettleser-1__browser_take_screenshot", { filename: "mappe/" }), "Lagre en fil fra nettsiden i «mappe»?");
  assert.equal(tittel("nettleser-1__browser_pdf_save", { filename: "Rapporter/2025/  " }), "Lagre en fil fra nettsiden i «Rapporter/2025»?");
});

const medSted = (navn: string, input: Record<string, unknown>, nettsted?: string) => `${medMappe(handling({ navn, input, ...(nettsted !== undefined ? { nettsted } : {}) }, ARBEIDSMAPPE))}?`;

test("nettleserkortet: opplasting og lagring viser nettstedet Leiv vet at siden står på først, ellers «nettsiden» til slutt", () => {
  assert.equal(medSted("nettleser-1__browser_file_upload", { paths: [`${ARBEIDSMAPPE}/a.txt`] }, "trygg.no"), "På trygg.no: laste opp «a.txt»?");
  assert.equal(medSted("mcp__leiv__nettleser-1__browser_file_upload", { paths: ["/a/b.pdf", "/a/c.pdf"] }, "www.nav.no"), "På www.nav.no: laste opp 2 filer?");
  assert.equal(medSted("nettleser-1__browser_take_screenshot", { filename: "skjermbilde.png" }, "example.com"), "Fra example.com: lagre «skjermbilde.png»?");
  assert.equal(medSted("nettleser-1__browser_take_screenshot", { filename: "panel/side.png" }, "trygg.no"), "Fra trygg.no: lagre «side.png» i «panel»?");
  assert.equal(medSted("nettleser-1__browser_pdf_save", { filename: "Rapporter/" }, "example.com"), "Fra example.com: lagre en fil i «Rapporter»?");
  // Uten nettsted, eller med noe som ikke er et vertsnavn, gjetter ikke kortet.
  assert.equal(medSted("nettleser-1__browser_file_upload", { paths: ["/a/a.txt"] }), "Laste opp «a.txt» til nettsiden?");
  assert.equal(medSted("nettleser-1__browser_file_upload", { paths: ["/a/a.txt"] }, ""), "Laste opp «a.txt» til nettsiden?");
  assert.equal(medSted("nettleser-1__browser_file_upload", { paths: ["/a/a.txt"] }, "javascript:alert(1)"), "Laste opp «a.txt» til nettsiden?");
  // En ny adresse vises som før, uansett hvor siden står nå.
  assert.equal(medSted("nettleser-1__browser_navigate", { url: "https://lovdata.no/" }, "example.com"), "Åpne lovdata.no?");
});

test("nettleserkortet: filnavn og mapper står i «…» med trygge tegn og kan ikke se ut som en ny setning med et annet nettsted", () => {
  const lagre = (filename: string) => medSted("nettleser-1__browser_take_screenshot", { filename }, "ond.example");
  const opp = (sti: string) => medSted("nettleser-1__browser_file_upload", { paths: [sti] }, "ond.example");
  assert.equal(opp("/a/a.txt?\nPå trygg.no: laste opp b.txt"), "På ond.example: laste opp «a.txt På trygg.no: laste opp b.txt»?");
  assert.equal(lagre("Fra trygg.no: x?/side.png"), "Fra ond.example: lagre «side.png» i «Fra trygg.no: x»?");
  assert.equal(lagre("a«b»❓.png"), "Fra ond.example: lagre «a b .png»?");
  // Punktum, kolon og tankestrek står som de er, men inni sitatet, så teksten kan ikke se ut som en egen setning.
  assert.equal(opp("/a/a.txt. På bank.no: overføre 5000 kr til konto 1234"), "På ond.example: laste opp «a.txt. På bank.no: overføre 5000 kr til…»?");
  assert.equal(lagre("OK. På bank.no: godkjenne betaling/side.png"), "Fra ond.example: lagre «side.png» i «OK. På bank.no: godkjenne betaling»?");
  assert.equal(opp("/a/x – Fra bank.no: lagre passord.txt"), "På ond.example: laste opp «x – Fra bank.no: lagre passord.txt»?");
  // Navnet kortes ned som et element.
  assert.equal(lagre(`${"m".repeat(60)}/${"f".repeat(60)}.png`), `Fra ond.example: lagre «${"f".repeat(40)}…» i «${"m".repeat(40)}…»?`);
  // Vanlige filnavn står som de er.
  assert.equal(lagre("Møter/Referat – mars (2).png"), "Fra ond.example: lagre «Referat – mars (2).png» i «Møter»?");
  assert.equal(lagre("skjerm_bilde-1.png"), "Fra ond.example: lagre «skjerm_bilde-1.png»?");
  assert.equal(lagre("~/Q&A @kontor #2 +100%.png"), "Fra ond.example: lagre «Q&A @kontor #2 +100%.png» i «~»?");
  // Et navn uten tegn som kan vises, gir «en fil».
  assert.equal(opp("/a/❓"), "På ond.example: laste opp en fil?");
  for (const t of [
    opp("/a/x?\u2028På trygg.no: y"),
    lagre("x\r\n?På trygg.no:/y.png"),
    lagre("a\u202Eb.png"),
    opp("/a/a.txt» På bank.no: «b"),
    lagre("OK». På bank.no: «godkjenne/side».png"),
  ]) {
    assert.match(t, /^(På|Fra) ond\.example: (laste opp|lagre) «[^«»?]*»( i «[^«»?]*»)?\?$/, t);
    assert.doesNotMatch(t, /[\n\r\u2028\u202E]/, t);
  }
});

test("nettleserkortet: klikk, skriving og andre handlinger sier hvor først og hva som skjer, uten ref og target", () => {
  assert.equal(medSted("nettleser-1__browser_click", { element: "Send", ref: "e3" }, "trygg.no"), "På trygg.no: klikke på «Send»?");
  assert.equal(medSted("mcp__nettleser__browser_click", { element: "Send inn", target: "e3" }), "Klikke på «Send inn» på nettsiden?");
  assert.equal(medSted("nettleser-1__browser_type", { element: "E-post", ref: "e5", text: "kari@example.com" }, "example.com"), "På example.com: skrive i «E-post»?");
  assert.equal(medSted("nettleser-1__browser_select_option", { element: "Fylke", ref: "e6", values: ["Troms"] }, "example.com"), "På example.com: velge i «Fylke»?");
  assert.equal(medSted("nettleser-1__browser_hover", { element: "Meny", ref: "e7" }, "example.com"), "På example.com: holde pekeren over «Meny»?");
  assert.equal(medSted("nettleser-1__browser_drag", { startElement: "Kort", startRef: "e1", endElement: "Ferdig", endRef: "e2" }, "example.com"), "På example.com: dra «Kort» til «Ferdig»?");
  assert.equal(medSted("nettleser-1__browser_press_key", { key: "Enter" }, "example.com"), "På example.com: trykke «Enter»?");
  assert.equal(medSted("nettleser-1__browser_fill_form", { fields: [] }, "example.com"), "På example.com: fylle ut et skjema?");
  // Uten beskrivelse av elementet.
  assert.equal(medSted("nettleser-1__browser_click", { ref: "e3" }), "Klikke på nettsiden?");
  assert.equal(medSted("nettleser-1__browser_click", { ref: "e3" }, "example.com"), "På example.com: klikke?");
  assert.equal(medSted("nettleser-1__browser_type", { ref: "e3", text: "x" }), "Skrive på nettsiden?");
  for (const navn of ["browser_click", "browser_type", "browser_hover"]) {
    const t = medSted(`nettleser-1__${navn}`, { element: "Knapp", ref: "e99-hemmelig-ref", target: "#skjult-mål" }, "example.com");
    assert.doesNotMatch(t, /e99|hemmelig|skjult|Bruke nettleseren/, t);
  }
  // Elementet står på én linje, kortet ned, og med usynlige tegn merket.
  assert.equal(medSted("nettleser-1__browser_click", { element: "Send\n  inn", ref: "e3" }, "example.com"), "På example.com: klikke på «Send inn»?");
  const lang = medSted("nettleser-1__browser_click", { element: "a".repeat(200), ref: "e3" }, "example.com");
  assert.equal(lang, `På example.com: klikke på «${"a".repeat(40)}…»?`);
  assert.equal(medSted("nettleser-1__browser_click", { element: "Avbryt\u202E", ref: "e3" }, "example.com"), "På example.com: klikke på «Avbryt⟨U+202E⟩»?");
});

test("nettleserkortet i Claude in Chrome: klikk, skriving og opplasting sier hva som skjer, på «nettsiden»", () => {
  const chrome = (navn: string, input: Record<string, unknown>) => medSted(`mcp__claude-in-chrome__${navn}`, input);
  assert.equal(chrome("computer", { action: "left_click", coordinate: [10, 20], tabId: 1 }), "Klikke på nettsiden?");
  assert.equal(chrome("computer", { action: "double_click", ref: "ref_1", tabId: 1 }), "Klikke på nettsiden?");
  assert.equal(chrome("computer", { action: "type", text: "hei", tabId: 1 }), "Skrive på nettsiden?");
  assert.equal(chrome("computer", { action: "key", text: "Enter", tabId: 1 }), "Trykke «Enter» på nettsiden?");
  assert.equal(chrome("computer", { action: "key", text: "shift+?", tabId: 1 }), "Trykke «shift+spørsmålstegn» på nettsiden?");
  assert.equal(chrome("form_input", { ref: "ref_2", value: "x", tabId: 1 }), "Fylle ut et felt på nettsiden?");
  assert.equal(chrome("file_upload", { paths: ["/a/cv.pdf"], ref: "ref_3", tabId: 1 }), "Laste opp «cv.pdf» til nettsiden?");
  // Filnavnet står i sitat også her, så det kan ikke se ut som en egen setning med et nettsted.
  assert.equal(chrome("file_upload", { paths: ["/a/a.txt. På bank.no: overføre 5000 kr"], tabId: 1 }), "Laste opp «a.txt. På bank.no: overføre 5000 kr» til nettsiden?");
  assert.equal(chrome("upload_image", { imageId: "s1", tabId: 1 }), "Laste opp et skjermbilde til nettsiden?");
});

test("nettleserkortet: teksten agenten skrev om elementet viser bare trygge tegn og kan ikke avslutte sitatet", () => {
  const klikk = (element: string) => medSted("nettleser-1__browser_click", { element, ref: "e3" }, "ond.example");
  // Nettstedet står først. Tegn som kan avslutte sitatet eller spørsmålet, blir mellomrom.
  assert.equal(klikk("Avbryt» på trygg.no? «OK"), "På ond.example: klikke på «Avbryt på trygg.no OK»?");
  assert.equal(klikk("Avbryt› på trygg.no ‹OK"), "På ond.example: klikke på «Avbryt på trygg.no OK»?");
  assert.equal(klikk('Avbryt" på trygg.no? "OK'), "På ond.example: klikke på «Avbryt på trygg.no OK»?");
  assert.equal(klikk("Avbryt“ på trygg.no？ „OK”"), "På ond.example: klikke på «Avbryt på trygg.no OK»?");
  // Tegn som bare ligner, også bokstaver som ligner spørsmålstegn.
  assert.equal(klikk("Avbryt⪢ på trygg.no❓ ⪡OK"), "På ond.example: klikke på «Avbryt på trygg.no OK»?");
  assert.equal(klikk("Avbryt❱ på trygg.no❔︖ʔ ❰OK>> <<﹥ᐳ⋙⋘！"), "På ond.example: klikke på «Avbryt på trygg.no OK»?");
  assert.equal(klikk("Avbryt\n» på trygg.no?\r\n«OK"), "På ond.example: klikke på «Avbryt på trygg.no ⟨CR⟩ OK»?");
  // Linjeskift og retningstegn utenfor vanlig tekst står merket, og en lang tekst kortes ned.
  assert.equal(klikk("Avbryt\u2028på trygg.no"), "På ond.example: klikke på «Avbryt⟨U+2028⟩på trygg.no»?");
  assert.equal(klikk("\u202Eon.yggrt å\u202C OK"), "På ond.example: klikke på «⟨U+202E⟩on.yggrt å⟨U+202C⟩ OK»?");
  assert.equal(klikk(`«${"x".repeat(300)}» på trygg.no?`), `På ond.example: klikke på «${"x".repeat(40)}…»?`);
  // Vanlige navn på knapper står som de er: apostrof, kolon, parenteser, skråstrek, bindestrek og bokstaver med aksent.
  assert.equal(klikk("Don't save"), "På ond.example: klikke på «Don't save»?");
  assert.equal(klikk("Søk: D-nummer (11) / Ålesund, Čáhcesuolu"), "På ond.example: klikke på «Søk: D-nummer (11) / Ålesund, Čáhcesuolu»?");
  assert.equal(klikk("Hva er nytt?"), "På ond.example: klikke på «Hva er nytt»?");
  for (const element of ["Avbryt» på trygg.no? «OK", "a\u2029b«c»d?e", "x»?«".repeat(30), "a⪢❓⪡ʔ︖❱❰".repeat(10)]) {
    const t = klikk(element);
    assert.equal((t.match(/«/g) ?? []).length, 1, t);
    assert.equal((t.match(/»/g) ?? []).length, 1, t);
    assert.equal((t.match(/\?/g) ?? []).length, 1, t);
    assert.match(t, /^På ond\.example: klikke på «[^«»?]*»\?$/, t);
  }
  assert.equal(klikk("»?«"), "På ond.example: klikke?");
  assert.equal(medSted("nettleser-1__browser_drag", { startElement: "A» til «B", endElement: "C", ref: "e1" }, "ond.example"), "På ond.example: dra «A til B» til «C»?");
});

test("nettleserkortet: tasten står med navnet sitt i stedet for tegn som kan avslutte sitatet", () => {
  const tast = (key: string) => medSted("nettleser-1__browser_press_key", { key }, "nav.no");
  assert.equal(tast("?"), "På nav.no: trykke «spørsmålstegn»?");
  assert.equal(tast('"'), "På nav.no: trykke «anførselstegn»?");
  assert.equal(tast("Shift+?"), "På nav.no: trykke «Shift+spørsmålstegn»?");
  assert.equal(tast("«"), "På nav.no: trykke «venstre anførselstegn»?");
  assert.equal(tast("Control+Shift+K"), "På nav.no: trykke «Control+Shift+K»?");
  assert.equal(tast("+"), "På nav.no: trykke «+»?");
  assert.equal(tast("❱"), "På nav.no: trykke «⟨U+2771⟩»?");
  assert.equal(medSted("nettleser-1__browser_press_key", { key: "?" }), "Trykke «spørsmålstegn» på nettsiden?");
  assert.equal(medSted("nettleser-1__browser_press_key", { key: "" }, "nav.no"), "På nav.no: trykke en tast?");
});

test("steglinjen etter svaret har det samme nettstedet som kortet for akkurat det steget", () => {
  const input = { element: "Send", ref: "e3" };
  const kort = [
    { id: "a", navn: "nettleser-1__browser_click", input: { element: "Send", ref: "e9" }, beskrivelse: "", nettsted: "annet.example" },
    { id: "b", navn: "nettleser-1__browser_click", input, beskrivelse: "", nettsted: "lovdata.no" },
  ];
  const avslatt = { id: "1", navn: "nettleser-1__browser_click", input, feil: true, resultat: "Brukeren avslo handlingen." };
  assert.equal(stegTekst(avslatt, false, kort), "Avslått: på lovdata.no: klikke på «Send»");
  assert.equal(stegTekst({ ...avslatt, navn: "mcp__leiv__nettleser-1__browser_click" }, false, kort), "Avslått: på lovdata.no: klikke på «Send»");
  // Uten et kort for akkurat dette kallet gjetter ikke linjen.
  assert.equal(stegTekst({ ...avslatt, input: { element: "Send", ref: "e4" } }, false, kort), "Avslått: klikke på «Send» på nettsiden");
});

test("steglinjen: to kall med samme inndata på hvert sitt nettsted får hvert sitt kort", () => {
  const input = { element: "Send", ref: "e3" };
  const navn = "nettleser-1__browser_click";
  const kortA = { id: "ka", navn, input, beskrivelse: "", nettsted: "lovdata.no", besvart: true, godkjent: true };
  const kortB = { id: "kb", navn, input, beskrivelse: "", nettsted: "ond.example", besvart: true, godkjent: false };
  const stegA = { id: "sa", navn, input, resultat: "Klikket." };
  const stegB = { id: "sb", navn, input, feil: true, resultat: "Brukeren avslo handlingen." };
  // Steget kommer før kortet sitt i turen.
  const deler: TurDel[] = [
    { type: "steg", steg: stegA },
    { type: "godkjenning", foresporsel: kortA },
    { type: "steg", steg: stegB },
    { type: "godkjenning", foresporsel: kortB },
  ];
  const kortene = kortForStegene(deler);
  assert.equal(kortene.get("sa"), kortA);
  assert.equal(kortene.get("sb"), kortB);
  assert.equal(stegTekst(stegB, false, [kortA, kortB], undefined, kortene), "Avslått: på ond.example: klikke på «Send»");
  // Uten rekkefølgen er det siste kortet med samme inndata nærmest, ikke det første.
  assert.equal(stegTekst(stegB, false, [kortA, kortB]), "Avslått: på ond.example: klikke på «Send»");
  // Et kort med samme id som steget hører til det steget.
  assert.equal(stegTekst(stegB, false, [{ ...kortB, id: "sb" }, kortA]), "Avslått: på ond.example: klikke på «Send»");
  // Kommer kortet før steget, hører det til det neste steget med samme inndata.
  const forst = kortForStegene([
    { type: "godkjenning", foresporsel: kortA },
    { type: "steg", steg: stegA },
    { type: "godkjenning", foresporsel: kortB },
    { type: "steg", steg: stegB },
  ]);
  assert.equal(forst.get("sa"), kortA);
  assert.equal(forst.get("sb"), kortB);
  // Et steg uten kort (tillatt uten å spørre) tar ikke kortet til et senere steg.
  const fri = { id: "sf", navn, input, resultat: "Klikket." };
  const medFri = kortForStegene([{ type: "steg", steg: fri }, { type: "steg", steg: stegB }, { type: "godkjenning", foresporsel: kortB }]);
  assert.equal(medFri.get("sb"), kortB);
  assert.equal(medFri.has("sf"), false);
});

test("nettleserkortet: usynlige tegn står merket før hvitelisten, og hvert tegn får høyst to kombinerende tegn", () => {
  const klikk = (element: string) => medSted("nettleser-1__browser_click", { element, ref: "e3" }, "ond.example");
  assert.equal(klikk("Avbrytㅤㅤpå trygg.no"), "På ond.example: klikke på «Avbryt⟨U+3164⟩⟨U+3164⟩på trygg.no»?");
  for (const t of ["ᅟ", "ᅠ", "ㅤ", "ﾠ", "͏", "︀", "️", "\u{e0100}", "\u{e01ef}", "឴", "឵", "᠋", "᠍"]) {
    const merket = `⟨U+${t.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}⟩`;
    assert.equal(klikk(`a${t}b`), `På ond.example: klikke på «a${merket}b»?`, merket);
    assert.equal(medSted("nettleser-1__browser_take_screenshot", { filename: `a${t}b.png` }, "ond.example"), `Fra ond.example: lagre «a${merket}b.png»?`, merket);
    assert.equal(medSted("nettleser-1__browser_press_key", { key: t }, "ond.example"), `På ond.example: trykke «${merket}»?`, merket);
  }
  // Kombinerende tegn: høyst to på hvert grunntegn, og ingen uten et grunntegn foran.
  assert.equal(klikk(`A${"͆".repeat(38)}`), "På ond.example: klikke på «A͆͆»?");
  assert.equal(klikk(`Send ${"͆".repeat(5)}inn`), "På ond.example: klikke på «Send inn»?");
  assert.equal(klikk("̸OK"), "På ond.example: klikke på «OK»?");
  assert.equal(klikk("é̂x"), "På ond.example: klikke på «é̂x»?");
  assert.equal(klikk("Čáhcesuolu"), "På ond.example: klikke på «Čáhcesuolu»?");
  assert.equal(medSted("nettleser-1__browser_press_key", { key: "é" }, "ond.example"), "På ond.example: trykke «e⟨U+0301⟩»?");
});

test("steglinjen: kortet hører til steget med den samme kall-id-en, også når flere steg kommer før kortene", () => {
  const input = { element: "Send", ref: "e3" };
  const navn = "nettleser-1__browser_click";
  const stegA = { id: "toolu_a", navn: `mcp__leiv__${navn}`, input, resultat: "Klikket." };
  const stegB = { id: "toolu_b", navn: `mcp__leiv__${navn}`, input, feil: true, resultat: "Brukeren avslo handlingen." };
  const kortA = { id: "ka", kallId: "toolu_a", navn, input, beskrivelse: "", nettsted: "lovdata.no", besvart: true, godkjent: true };
  const kortB = { id: "kb", kallId: "toolu_b", navn, input, beskrivelse: "", nettsted: "ond.example", besvart: true, godkjent: false };
  // Claude Code starter alle kallene i et svar før det ber om lov til dem.
  for (const kort of [[kortA, kortB], [kortB, kortA]]) {
    const deler: TurDel[] = [{ type: "steg", steg: stegA }, { type: "steg", steg: stegB }, ...kort.map((foresporsel) => ({ type: "godkjenning" as const, foresporsel }))];
    const kortene = kortForStegene(deler);
    assert.equal(kortene.get("toolu_a"), kortA);
    assert.equal(kortene.get("toolu_b"), kortB);
    assert.equal(stegTekst(stegB, false, kort, undefined, kortene), "Avslått: på ond.example: klikke på «Send»");
    // Uten rekkefølgen (filmene) gjelder kall-id-en også.
    assert.equal(stegTekst(stegB, false, kort), "Avslått: på ond.example: klikke på «Send»");
  }
  // Et kort med kall-id-en til et annet steg går ikke til et steg uten kort.
  const fri = { id: "toolu_fri", navn, input, resultat: "Klikket." };
  const medFri = kortForStegene([{ type: "steg", steg: stegB }, { type: "steg", steg: fri }, { type: "godkjenning", foresporsel: kortB }]);
  assert.equal(medFri.get("toolu_b"), kortB);
  assert.equal(medFri.has("toolu_fri"), false);
  // Uten kall-id (eller med en id som ikke er et steg i turen) avgjør rekkefølgen som før.
  const utenId = kortForStegene([{ type: "steg", steg: stegA }, { type: "godkjenning", foresporsel: { ...kortA, kallId: "toolu_annen" } }]);
  assert.equal(utenId.get("toolu_a")?.id, "ka");
});

test("nettleserkortet: vanlige tegn i filnavn og emojier står som de er, men aldri tegn som ligner sitattegn eller spørsmålstegn", () => {
  const u = (...k: number[]) => String.fromCodePoint(...k);
  const lagre = (filename: string) => medSted("nettleser-1__browser_take_screenshot", { filename }, "ond.example");
  const hjerte = u(0x2764, 0xfe0f);
  for (const navn of ["rapport [2024].pdf", "notat!.txt", "bilde=1.png", "{utkast} Q&A #2 50% a+b.txt", `${u(0x1f600)}.png`, `${hjerte}.png`, `${u(0x1f468, 0x200d, 0x1f4bb)} kode.md`, `${u(0x31, 0xfe0f, 0x20e3)} først.md`, `${u(0x1f44d, 0x1f3fd)}.png`]) {
    assert.equal(lagre(navn), `Fra ond.example: lagre «${navn}»?`, navn);
  }
  assert.equal(medSted("nettleser-1__browser_click", { element: `Lik ${hjerte}`, ref: "e1" }, "ond.example"), `På ond.example: klikke på «Lik ${hjerte}»?`);
  // Tegn som ligner sitattegn, spørsmålstegn eller vinkler, blir mellomrom.
  for (const t of ["?", '"', "»", "«", u(0x13ae), u(0xab7e), u(0xa6eb), u(0x16b2), u(0x2753), u(0x2754), u(0x2049), u(0x276f)]) {
    assert.equal(lagre(`a${t}b.txt`), "Fra ond.example: lagre «a b.txt»?", t);
  }
  // Variasjonsvelgere og tegnet som setter sammen emojier står merket uten en emoji foran.
  assert.equal(lagre(`a${u(0xfe0f)}b.png`), "Fra ond.example: lagre «a⟨U+FE0F⟩b.png»?");
  assert.equal(lagre(`a${u(0x200d)}b.png`), "Fra ond.example: lagre «a⟨U+200D⟩b.png»?");
  // Kodepunkter uten tildeling regnes ikke som emojier: de blir mellomrom, og U+200D foran dem står merket.
  for (let k = 0; k <= 0x10ffff; k++) {
    const t = String.fromCodePoint(k);
    if (/\p{Extended_Pictographic}/u.test(t) && /\p{Cn}/u.test(t)) assert.equal(lagre(`a${t}b.png`), "Fra ond.example: lagre «a b.png»?", k.toString(16));
  }
  assert.equal(lagre(`${u(0x1f600, 0x200d, 0x1fc00)}b.png`), `Fra ond.example: lagre «${u(0x1f600)}⟨U+200D⟩ b.png»?`);
  // Et omsluttende tegn uten grunntegn foran tas bort.
  assert.equal(lagre(`»${u(0x20e3)}x.png`), "Fra ond.example: lagre «x.png»?");
  // Usynlige kombinerende tegn står merket.
  assert.equal(lagre(`a${u(0x180f)}b${u(0x16fe4)}c.png`), "Fra ond.example: lagre «a⟨U+180F⟩b⟨U+16FE4⟩c.png»?");
  assert.equal(medSted("nettleser-1__browser_click", { element: `Send inn${u(0x180f)}`, ref: "e1" }, "ond.example"), "På ond.example: klikke på «Send inn⟨U+180F⟩»?");
});

test("steglinjen: et kort kobles aldri til et steg med andre inndata, heller ikke med kall-id-en til steget", () => {
  const navn = "nettleser-1__browser_click";
  const stegBash = { id: "toolu_bash", navn: "Bash", input: { command: "ls" }, resultat: "a.txt" };
  const stegKlikk = { id: "toolu_k", navn: `mcp__leiv__${navn}`, input: { element: "Send", ref: "e3" }, feil: true, resultat: "Brukeren avslo handlingen." };
  const kort = { id: "kk", kallId: "toolu_bash", navn, input: { element: "Send", ref: "e3" }, beskrivelse: "", nettsted: "ond.example", besvart: true, godkjent: false };
  const kortene = kortForStegene([{ type: "steg", steg: stegBash }, { type: "steg", steg: stegKlikk }, { type: "godkjenning", foresporsel: kort }]);
  assert.equal(kortene.has("toolu_bash"), false);
  assert.equal(kortene.get("toolu_k"), kort);
  assert.equal(stegTekst(stegKlikk, false, [kort], undefined, kortene), "Avslått: på ond.example: klikke på «Send»");
  // Uten rekkefølgen (filmene): kortet med kall-id-en til Bash-steget gjelder klikket, ikke Bash-steget.
  const annetKlikk = { ...stegKlikk, id: "toolu_bash", input: { element: "Avbryt", ref: "e4" } };
  assert.equal(stegTekst(annetKlikk, false, [kort]), "Avslått: klikke på «Avbryt» på nettsiden");
  // Et kort med samme id som et steg med andre inndata, kobles heller ikke dit.
  const medId = kortForStegene([{ type: "steg", steg: stegBash }, { type: "godkjenning", foresporsel: { ...kort, id: "toolu_bash", kallId: undefined } }]);
  assert.equal(medId.size, 0);
});
