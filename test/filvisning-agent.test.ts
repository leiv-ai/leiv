/**
 * Agenten og filvisningen: verktøyet `forhandsvis_fil` står i
 * alle listene, MCP-serveren gir tekst og bilder av lysbildene til Claude Code, teksten uten LibreOffice ber agenten la
 * være å åpne programmer, og systeminstruksen har de nye avsnittene ordrett.
 *
 * Agenten skal ikke åpne Pages, Keynote eller andre programmer når brukeren ber om en Word-fil eller en PowerPoint. Instruksen
 * sier at Office-filer lages med biblioteker, og at agenten ser på dem med `forhandsvis_fil`, som aldri åpner et program.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { AddressInfo } from "node:net";

const REPO = path.resolve(import.meta.dirname, "..");
const CLI = path.join(REPO, "src", "cli.ts");
const FIKSTURER = path.join(REPO, "test", "fixtures", "filvisning");
const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-filvisning-agent-")));
const hjem = path.join(rot, "hjem");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem);
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { VERKTOY, VERKTOYGRUPPER } = await import("../src/agent/verktoy.ts");
const { claudeVerktoyregler } = await import("../src/leverandorer/ekstern.ts");
const { vurderPlanlagtInnebygd } = await import("../src/koblinger/index.ts");
const { byggSystemprompt, kortSystemprompt, MCP_TILLEGG } = await import("../src/agent/systemprompt.ts");
const { lesKonfig } = await import("../src/konfig.ts");

/* ---------- En liten MCP-klient mot `leiv mcp` over stdio ---------- */

interface Mcpsvar {
  result?: { content?: { type: string; text?: string; data?: string; mimeType?: string }[]; isError?: boolean; tools?: any[] };
  error?: { message: string };
}

class Mcp {
  private p: ChildProcessWithoutNullStreams;
  private buffer = "";
  private neste = 1;
  private ventende = new Map<number, (s: Mcpsvar) => void>();
  stderr = "";

  constructor(miljo: Record<string, string | undefined>) {
    const env: NodeJS.ProcessEnv = { ...process.env, LEIV_HJEM: hjem, LEIV_ARBEIDSMAPPE: arbeid, ...miljo };
    for (const [k, v] of Object.entries(miljo)) if (v === undefined) delete env[k];
    this.p = spawn(process.execPath, ["--import", "tsx", CLI, "mcp"], { cwd: REPO, env, stdio: ["pipe", "pipe", "pipe"] });
    this.p.stderr.on("data", (d: Buffer) => (this.stderr += d.toString("utf8")));
    this.p.stdout.on("data", (d: Buffer) => {
      this.buffer += d.toString("utf8");
      let i: number;
      while ((i = this.buffer.indexOf("\n")) >= 0) {
        const linje = this.buffer.slice(0, i).trim();
        this.buffer = this.buffer.slice(i + 1);
        if (!linje) continue;
        const m = JSON.parse(linje) as Mcpsvar & { id: number };
        this.ventende.get(m.id)?.(m);
        this.ventende.delete(m.id);
      }
    });
  }

  kall(method: string, params: unknown = {}, tidsgrense = 60_000): Promise<Mcpsvar> {
    const id = this.neste++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`Ingen svar på ${method} innen ${tidsgrense} ms.\n${this.stderr}`)), tidsgrense);
      this.ventende.set(id, (s) => {
        clearTimeout(t);
        resolve(s);
      });
      this.p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  verktoy(navn: string, args: Record<string, unknown>, tidsgrense?: number) {
    return this.kall("tools/call", { name: navn, arguments: args }, tidsgrense);
  }

  stopp(): void {
    this.p.stdin.end();
    this.p.kill();
  }
}

/** En falsk Leiv-server for POST /api/intern/forhandsvisning. Husker forespørslene. */
async function falskLeiv(svar: (kropp: any) => { status: number; json: unknown }) {
  const foresporsler: { url?: string; metode?: string; token?: string; kropp: any }[] = [];
  const server = http.createServer((req, res) => {
    let data = "";
    req.on("data", (d) => (data += d));
    req.on("end", () => {
      const kropp = data ? JSON.parse(data) : null;
      if (req.url === "/api/intern/sladd") {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ tekst: kropp.tekst }));
      }
      foresporsler.push({ url: req.url, metode: req.method, token: req.headers["x-leiv-token"] as string | undefined, kropp });
      const s = svar(kropp);
      res.writeHead(s.status, { "content-type": "application/json" });
      res.end(JSON.stringify(s.json));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, foresporsler, stopp: () => new Promise<void>((r) => server.close(() => r())) };
}

/** Et lite, ekte PNG-bilde (1 × 1, hvitt) i base64. */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC";

/* ---------- Listene ---------- */

test("forhandsvis_fil står i VERKTOY, i gruppen filer-les, i MCP_VERKTOY og i FILLESING", () => {
  const v = VERKTOY.find((x) => x.navn === "forhandsvis_fil");
  assert.ok(v, "VERKTOY");
  assert.deepEqual(v.skjema.required, ["sti"]);
  assert.match(v.beskrivelse, /uten å åpne noe program/);
  const gruppe = VERKTOYGRUPPER.find((g) => g.id === "filer-les")!;
  assert.ok(gruppe.verktoy.includes("forhandsvis_fil"), "filer-les");
  assert.equal(gruppe.fast, true, "filer-les kan ikke slås av");

  // MCP_VERKTOY: Claude Code får bruke verktøyet uten å spørre (--allowedTools), også når brukeren har slått av andre.
  assert.ok(claudeVerktoyregler([]).tillatt.includes("mcp__leiv__forhandsvis_fil"));
  const avslatt = claudeVerktoyregler(["filer-les", "kommandoer", "lovdata"]);
  assert.ok(avslatt.tillatt.includes("mcp__leiv__forhandsvis_fil"));
  assert.ok(!avslatt.nektet.includes("mcp__leiv__forhandsvis_fil"));

  // FILLESING: i planlagte oppgaver sjekkes stien som for andre leseverktøy.
  const valg = { tillatelser: "les" as const, arbeidsmappe: arbeid };
  assert.equal(vurderPlanlagtInnebygd("mcp__leiv__forhandsvis_fil", { sti: "brownsk_bevegelse.pptx" }, valg).utfall, "fri");
  assert.equal(vurderPlanlagtInnebygd("mcp__leiv__forhandsvis_fil", { sti: "../utenfor.pptx" }, valg).utfall, "nekt");
  assert.equal(vurderPlanlagtInnebygd("forhandsvis_fil", { sti: path.join(hjem, "konfig.json") }, valg).utfall, "nekt");
});

test("MCP: tools/list har forhandsvis_fil (NORSKE) med annotasjonene for et leseverktøy", { timeout: 90_000 }, async () => {
  const mcp = new Mcp({ LEIV_URL: undefined, LEIV_TOKEN: undefined, LEIV_OKT: undefined });
  try {
    const init = await mcp.kall("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    assert.match(JSON.stringify(init.result), /forhandsvis_fil/, "instruksjonene fra serveren nevner verktøyet");
    const liste = await mcp.kall("tools/list");
    const v = liste.result!.tools!.find((t) => t.name === "forhandsvis_fil");
    assert.ok(v, liste.result!.tools!.map((t) => t.name).join(", "));
    assert.deepEqual(v.annotations, { readOnlyHint: true, openWorldHint: false });
    assert.deepEqual(v.inputSchema.required, ["sti"]);
    for (const n of ["sprakvask", "sok_lov", "hent_paragraf", "last_ferdighet", "list_ferdigheter"]) {
      assert.ok(liste.result!.tools!.some((t) => t.name === n), n);
    }
  } finally {
    mcp.stopp();
  }
});

/* ---------- tools/call med en falsk Leiv-server ---------- */

test("MCP: tools/call gir teksten og bildene fra Leiv som tekst- og bildeinnhold", { timeout: 90_000 }, async () => {
  const tekst = "brownsk_bevegelse.pptx: 5 lysbilder, 1,4 MB. Forhåndsvist med LibreOffice.\n\nLysbilde 1: Brownsk bevegelse\n\nBilder av lysbilde 2–3 følger.";
  const leiv = await falskLeiv(() => ({
    status: 200,
    json: {
      tekst,
      bilder: [
        { data: PNG, mime: "image/png" },
        { data: PNG, mime: "image/jpeg" },
        { data: 42, mime: "image/png" }, // ugyldig: tas ikke med
        { data: PNG, mime: "text/html" }, // ugyldig: tas ikke med
      ],
    },
  }));
  const mcp = new Mcp({ LEIV_URL: leiv.url, LEIV_TOKEN: "hovednokkel-123", LEIV_OKT: "okt-42" });
  try {
    const svar = await mcp.verktoy("forhandsvis_fil", { sti: "brownsk_bevegelse.pptx", lysbilder: "2-3" });
    assert.equal(svar.result!.isError, false, mcp.stderr);
    assert.deepEqual(svar.result!.content, [
      { type: "text", text: tekst },
      { type: "image", data: PNG, mimeType: "image/png" },
      { type: "image", data: PNG, mimeType: "image/jpeg" },
    ]);
    assert.equal(leiv.foresporsler.length, 1);
    const f = leiv.foresporsler[0]!;
    assert.equal(f.metode, "POST");
    assert.equal(f.url, "/api/intern/forhandsvisning");
    assert.equal(f.token, "hovednokkel-123", "nøkkelen fra miljøet, aldri i argumentene");
    assert.deepEqual(f.kropp, { okt: "okt-42", sti: "brownsk_bevegelse.pptx", lysbilder: "2-3" });

    // Uten lysbilder sendes feltet ikke (serveren velger de fire første).
    await mcp.verktoy("forhandsvis_fil", { sti: "rapport.docx" });
    assert.deepEqual(leiv.foresporsler[1]!.kropp, { okt: "okt-42", sti: "rapport.docx" });
  } finally {
    mcp.stopp();
    await leiv.stopp();
  }
});

test("MCP: feil fra Leiv og manglende sti gir isError med norsk tekst, og ingen bilder", { timeout: 90_000 }, async () => {
  const leiv = await falskLeiv((k) =>
    k.sti === "utenfor.pptx" ? { status: 400, json: { feil: "Stien «../utenfor.pptx» er utenfor arbeidsmappen." } } : { status: 500, json: {} },
  );
  const mcp = new Mcp({ LEIV_URL: leiv.url, LEIV_TOKEN: "x", LEIV_OKT: "okt-1" });
  try {
    const utenfor = await mcp.verktoy("forhandsvis_fil", { sti: "utenfor.pptx" });
    assert.equal(utenfor.result!.isError, true);
    assert.deepEqual(utenfor.result!.content, [{ type: "text", text: "Stien «../utenfor.pptx» er utenfor arbeidsmappen." }]);

    const tom = await mcp.verktoy("forhandsvis_fil", { sti: "annet.pptx" });
    assert.equal(tom.result!.isError, true);
    assert.equal(tom.result!.content![0]!.text, "Leiv kunne ikke forhåndsvise filen (HTTP 500).");

    const uten = await mcp.verktoy("forhandsvis_fil", {});
    assert.equal(uten.result!.isError, true);
    assert.equal(uten.result!.content![0]!.text, "Oppgi stien til filen (sti).");
    assert.equal(leiv.foresporsler.length, 2, "uten sti spørres ikke Leiv");
  } finally {
    mcp.stopp();
    await leiv.stopp();
  }
  // Leiv svarer ikke i det hele tatt.
  const borte = new Mcp({ LEIV_URL: "http://127.0.0.1:9", LEIV_TOKEN: "x", LEIV_OKT: "okt-1" });
  try {
    const svar = await borte.verktoy("forhandsvis_fil", { sti: "a.pptx" });
    assert.equal(svar.result!.isError, true);
    assert.match(svar.result!.content![0]!.text!, /Innholdet er holdt tilbake/);
  } finally {
    borte.stopp();
  }
});

/* ---------- Frittstående (uten LEIV_URL): forhåndsvisningen lages i MCP-serveren ---------- */

test("uten LibreOffice: teksten har disposisjonen og ber agenten la være å åpne programmer, og ingen bilder", { timeout: 120_000 }, async () => {
  fs.copyFileSync(path.join(FIKSTURER, "brownsk_bevegelse.pptx"), path.join(arbeid, "brownsk_bevegelse.pptx"));
  const mcp = new Mcp({ LEIV_URL: undefined, LEIV_TOKEN: undefined, LEIV_OKT: undefined, LEIV_SOFFICE: "/finnes/ikke" });
  try {
    const svar = await mcp.verktoy("forhandsvis_fil", { sti: "brownsk_bevegelse.pptx" }, 100_000);
    assert.equal(svar.result!.isError, false, JSON.stringify(svar));
    const innhold = svar.result!.content!;
    assert.equal(innhold.length, 1, "bare tekst");
    const tekst = innhold[0]!.text!;
    assert.match(tekst, /^brownsk_bevegelse\.pptx: \d+ lysbilder, [\d,]+ (kB|MB)\./);
    assert.doesNotMatch(tekst.split("\n")[0]!, /Forhåndsvist med LibreOffice/);
    assert.match(tekst, /^Lysbilde 1: \S/m);
    assert.ok(
      tekst.endsWith(
        "LibreOffice finnes ikke på maskinen, så Leiv kan ikke lage bilder av lysbildene. Brukeren ser lysbildene i Leiv. Ikke åpne Keynote, PowerPoint eller andre programmer for å se på filen.",
      ),
      tekst.slice(-300),
    );
    // En fil utenfor arbeidsmappen gir en feil, ikke en forhåndsvisning.
    const utenfor = await mcp.verktoy("forhandsvis_fil", { sti: "../hjem/konfig.json" });
    assert.equal(utenfor.result!.isError, true);
  } finally {
    mcp.stopp();
  }
});

const soffice = ["/usr/bin/soffice", "/usr/local/bin/soffice", "/Applications/LibreOffice.app/Contents/MacOS/soffice"].find((s) => fs.existsSync(s));
let lerret = false;
try {
  await import("@napi-rs/canvas");
  lerret = true;
} catch {}

test(
  "med LibreOffice: Claude Code får PNG-bilder av lysbildene, 1280 px brede (ekte konvertering)",
  { timeout: 240_000, skip: !soffice ? "LibreOffice finnes ikke på maskinen" : !lerret ? "@napi-rs/canvas mangler" : false },
  async () => {
    fs.copyFileSync(path.join(FIKSTURER, "brownsk_bevegelse.pptx"), path.join(arbeid, "brownsk_bevegelse.pptx"));
    const mcp = new Mcp({ LEIV_URL: undefined, LEIV_TOKEN: undefined, LEIV_OKT: undefined, LEIV_SOFFICE: soffice });
    try {
      const svar = await mcp.verktoy("forhandsvis_fil", { sti: "brownsk_bevegelse.pptx", lysbilder: "1-2" }, 220_000);
      assert.equal(svar.result!.isError, false, JSON.stringify(svar).slice(0, 500));
      const [tekst, ...bilder] = svar.result!.content!;
      assert.equal(tekst!.type, "text");
      assert.match(tekst!.text!, /Forhåndsvist med LibreOffice\./);
      assert.match(tekst!.text!, /Bilder av lysbilde 1–2 følger\./);
      assert.equal(bilder.length, 2);
      for (const b of bilder) {
        assert.equal(b.type, "image");
        assert.equal(b.mimeType, "image/png");
        const png = Buffer.from(b.data!, "base64");
        assert.equal(png.subarray(1, 4).toString("ascii"), "PNG");
        assert.equal(png.readUInt32BE(16), 1280, "bredden");
      }
    } finally {
      mcp.stopp();
    }
  },
);

/* ---------- Systeminstruksen (kapittel 5) ---------- */

const VISE = `# Vise det du lager
- Svaret ditt vises i Leiv, ikke i en terminal. Leiv viser bilder, filer, presentasjoner og matematikk i samtalen. Si aldri at du bare kan svare med tekst.
- Vis en figur eller et bilde du har laget, på en egen linje: \`![Kort beskrivelse](figurer/baner.png "Figur 1: Fem simulerte baner")\`. Teksten i anførselstegn blir bildeteksten.
- Lenk til andre filer du har laget eller endret: \`[brownsk_bevegelse.pptx](brownsk_bevegelse.pptx)\`. Står lenken alene i et avsnitt, blir den et filkort som brukeren kan vise eller laste ned.
- Bruk stier relativt til arbeidsmappen, med \`/\`. Står det mellomrom i stien, skriver du den i vinkelparenteser: \`![Fordeling](<figurer/min figur.png>)\`. Bruk aldri \`file://\`.
- Vis hvert bilde bare én gang i samtalen. Senere lenker du til det.
- Bare filer i arbeidsmappen vises. Bilder fra nettet vises ikke, så lenk til dem i stedet.
- Lag figurer som PNG (gjerne 150 dpi) eller SVG.
- Skriv matematikk med \`$…$\` i teksten og \`$$…$$\` på egen linje. Et vanlig dollartegn skriver du som \`\\$\`.`;

const OFFICE = `# Word, PowerPoint og Excel
- Lag .docx, .pptx og .xlsx direkte med biblioteker, for eksempel python-docx, python-pptx og openpyxl, eller docx og pptxgenjs i JavaScript.
- Lag ikke filer for Pages, Keynote eller Numbers. Åpne eller styr aldri Keynote, Pages, Numbers, Word, PowerPoint eller Forhåndsvisning, og bruk ikke osascript eller AppleScript, med mindre brukeren ber om det. Spør heller ikke brukeren om å bruke disse programmene.
- Vil du se på en presentasjon, et dokument eller en PDF du har laget, bruker du \`forhandsvis_fil\`. Verktøyet lager forhåndsvisningen i bakgrunnen og åpner aldri noe program. Kjør ikke \`soffice\` eller andre programmer selv for å se på filen.
- Installer ikke programmer for å se på filer uten at brukeren har bedt om det.`;

test("SYSTEM_PROMPT.md: «Vise det du lager» og «Word, PowerPoint og Excel» ordrett, rett etter «Arbeid i filer»", () => {
  const mal = fs.readFileSync(path.join(REPO, "SYSTEM_PROMPT.md"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(mal.includes(`${VISE}\n\n${OFFICE}\n`), "begge avsnittene ordrett, i denne rekkefølgen");
  const overskrifter = mal.split("\n").filter((l) => l.startsWith("# "));
  const i = overskrifter.indexOf("# Arbeid i filer");
  assert.deepEqual(overskrifter.slice(i, i + 3), ["# Arbeid i filer", "# Vise det du lager", "# Word, PowerPoint og Excel"]);
  // Ingen nye plassholdere: alt som står i {krøllparentes} fylles ut i systemprompt.ts.
  const nye = `${VISE}\n${OFFICE}`;
  assert.doesNotMatch(nye, /\{\w+\}/);

  // Hele instruksen, for Claude Code og for en lokal modell: avsnittene står der, og ingen plassholdere er igjen.
  for (const leverandor of ["anthropic", "ollama"] as const) {
    const s = byggSystemprompt({ konfig: lesKonfig(), arbeidsmappe: arbeid, tilgang: "spor-forst", leverandor, borealisInstallert: true });
    assert.ok(s.includes(VISE) && s.includes(OFFICE), leverandor);
    assert.doesNotMatch(s, /\{[a-z_]+\}/);
  }
});

// `les_fil` og setningen om Word og Excel kom med casene i Lær (se også test/caser-les-fil.test.ts).
test("MCP_TILLEGG har tekstene i 5.2 ordrett, og setningene fra før står uendret", () => {
  assert.equal(
    MCP_TILLEGG,
    `
# Verktøy i denne økten
Leivs norske verktøy er tilgjengelige som MCP-verktøy fra serveren «leiv»: \`sprakvask\`, \`sok_lov\`, \`hent_paragraf\`, \`last_ferdighet\`, \`list_ferdigheter\`, \`forhandsvis_fil\`, \`les_fil\`, \`sok_i_filer\` og \`list_mappe\`. Bruk filverktøyene til å lese. I Claude Code bruker du Leivs \`kjor_kommando\` hvis oppgaven krever en kommando. Kommandoene kjører i en avgrenset arbeidsmappe uten nett. Word- og Excel-filer (.docx og .xlsx) leser du med \`les_fil\`. Hva en mappe inneholder, ser du med \`list_mappe\`. Lag og endre filer med filverktøyene dine (for eksempel Write og Edit), ikke med en kommando. I «Spør først» ser brukeren da filen i Leiv før den lagres. Når du trenger svar fra brukeren, stiller du spørsmålet i svaret ditt.

# Svarene vises i Leiv
Svarene dine vises i Leivs grafiske arbeidsflate, ikke i en terminal. Følg «Vise det du lager»: vis figurer med Markdown-bilder, og lenk til filene du har laget. Absolutte stier i arbeidsmappen virker også, men bruk aldri \`file://\`.
Vil du se på lysbilder eller sider du har laget, bruker du \`forhandsvis_fil\`. Ber en ferdighet deg gjøre filer om til bilder med \`soffice\` og \`pdftoppm\`, eller åpne Keynote, Pages eller PowerPoint, bruker du \`forhandsvis_fil\` i stedet.

# Figurer og tabeller i Leiv
Serveren «leiv» har også \`lag_figur\` og \`les_tabell\`. Grafer og diagrammer lager du med \`lag_figur\`, ikke med matplotlib, et skript eller en HTML-fil, med mindre brukeren ber om det. Verktøyet gir deg et bilde av figuren og linjen som viser den i svaret. Tall i CSV- og Excel-filer ser du på med \`les_tabell\`. Skal brukeren kunne sortere eller filtrere en tabell, lager du en CSV- eller Excel-fil og lenker til den alene i et avsnitt. I panelet Filer kan brukeren sortere og filtrere tabellen og se sammendrag. Lag ikke HTML for det.`,
  );
  // Claude Code og Codex får tillegget etter hele instruksen, der «Vise det du lager» står.
  const s = byggSystemprompt({ konfig: lesKonfig(), arbeidsmappe: arbeid, tilgang: "full", leverandor: "anthropic", borealisInstallert: false, tillegg: [MCP_TILLEGG] });
  assert.ok(s.indexOf("# Vise det du lager") < s.indexOf("# Svarene vises i Leiv"));
});

test("kortSystemprompt (modeller uten verktøy): matematikklinjen står sist under «# Språk», og ingenting om forhandsvis_fil", () => {
  const s = kortSystemprompt({ konfig: lesKonfig() });
  const sprak = s.slice(s.indexOf("# Språk"), s.indexOf("# Hva du kan gjøre")).trim().split("\n");
  assert.equal(sprak.at(-1), "- Skriv matematikk med `$…$` i teksten og `$$…$$` på egen linje.");
  // Modellen kan ikke bruke verktøy, så den skal ikke få beskjed om å bruke dem.
  assert.doesNotMatch(s, /forhandsvis_fil|Vise det du lager/);
});
