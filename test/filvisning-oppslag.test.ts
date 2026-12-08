/**
 * Oppslaget: visning og språk per filendelse, bildemål fra filhodet,
 * røttene med tidligere arbeidsmapper, grensene, og at listen for «Åpne» er lik den i skrivebordsappen (app/regler.ts).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-filvisning-oppslag-")));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.LEIV_INGEN_SKALLMILJO = "1";
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { visningFor, sprakFor, kanApnes, KAN_APNES, innholdstype, mimeFor } = await import("../src/filvisning/filtyper.ts");
const { lesBildemaal, svgMaal } = await import("../src/filvisning/bildemaal.ts");
const { slaOpp, rotene, finnRot, mappeinnhold, MAKS_STIER, MAKS_STILENGDE } = await import("../src/filvisning/oppslag.ts");
const { lagSigner } = await import("../src/filvisning/tilgang.ts");
const { byttArbeidsmappe } = await import("../src/okter.ts");

const FIKSTUR = path.join(import.meta.dirname, "fixtures", "filvisning");

test("visning per filendelse (2.2)", () => {
  const forventet: Record<string, string[]> = {
    bilde: ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg"],
    pdf: ["pdf"],
    pptx: ["pptx", "ppt", "odp"],
    docx: ["docx", "doc", "odt", "rtf"],
    xlsx: ["xlsx", "xlsm", "xls", "ods"],
    csv: ["csv", "tsv"],
    markdown: ["md", "markdown"],
    html: ["html", "htm"],
    kode: ["py", "r", "jl", "m", "ipynb", "js", "mjs", "cjs", "ts", "tsx", "jsx", "json", "yaml", "yml", "toml", "ini", "cfg", "sh", "bash", "zsh", "ps1", "sql", "css", "scss", "xml", "tex", "bib", "sty", "cls"],
    tekst: ["txt", "log", "out"],
  };
  for (const [visning, endelser] of Object.entries(forventet)) {
    for (const e of endelser) {
      assert.equal(visningFor(`fil.${e}`), visning, e);
      assert.equal(visningFor(`FIL.${e.toUpperCase()}`), visning, `${e} med store bokstaver`);
    }
  }
  for (const navn of ["bilde.tiff", "bilde.heic", "program.exe", "arkiv.zip", "Makefile", "lyd.mp3", ".env"]) assert.equal(visningFor(navn), "annet", navn);
});

test("språk for syntaksfarger", () => {
  const forventet: Record<string, string> = {
    py: "python", r: "r", jl: "julia", m: "matlab", ipynb: "json", js: "javascript", mjs: "javascript", jsx: "javascript",
    ts: "typescript", tsx: "typescript", json: "json", yaml: "yaml", yml: "yaml", toml: "ini", sh: "bash", zsh: "bash",
    ps1: "powershell", sql: "sql", css: "css", scss: "scss", xml: "xml", tex: "latex", bib: "latex", sty: "latex", cls: "latex",
    html: "xml", md: "markdown",
  };
  for (const [e, sprak] of Object.entries(forventet)) assert.equal(sprakFor(`fil.${e}`), sprak, e);
  assert.equal(sprakFor("fil.txt"), undefined);
  assert.equal(sprakFor("fil.png"), undefined);
});

test("typen i filruta: tekst for kode, HTML og SVG utenfor <img>", () => {
  assert.equal(innholdstype("a.png", "image"), "image/png");
  assert.equal(innholdstype("a.pdf", "iframe"), "application/pdf");
  assert.equal(innholdstype("a.svg", "image"), "image/svg+xml");
  assert.equal(innholdstype("a.svg", "document"), "text/plain; charset=utf-8");
  assert.equal(innholdstype("a.html", "document"), "text/plain; charset=utf-8");
  assert.equal(innholdstype("a.py", undefined), "text/plain; charset=utf-8");
  assert.equal(innholdstype("a.md", undefined), "text/plain; charset=utf-8");
  assert.equal(innholdstype("a.csv", undefined), "text/plain; charset=utf-8");
  assert.equal(innholdstype("a.exe", undefined), "application/octet-stream");
  assert.equal(innholdstype("a.mp4", "video"), "video/mp4");
  assert.equal(mimeFor("a.pptx"), "application/vnd.openxmlformats-officedocument.presentationml.presentation");
  assert.equal(mimeFor("a.py"), "text/plain");
});

/* ---------- Bildemål ---------- */

function malFra(navn: string, data: Buffer) {
  const fil = path.join(rot, navn);
  fs.writeFileSync(fil, data);
  const fd = fs.openSync(fil, "r");
  try {
    return lesBildemaal(fd, navn, data.length);
  } finally {
    fs.closeSync(fd);
  }
}

test("bildemål fra PNG, JPEG (med EXIF først), GIF, WebP, BMP og SVG", () => {
  const png = fs.readFileSync(path.join(FIKSTUR, "fig_fordeling.png"));
  assert.deepEqual(malFra("a.png", png), { bredde: 1200, hoyde: 675 });

  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, 0x10]), Buffer.alloc(14, 0x41)]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]);
  assert.deepEqual(malFra("a.jpg", Buffer.concat([Buffer.from([0xff, 0xd8]), app1, sof, Buffer.from([0xff, 0xd9])])), { bredde: 640, hoyde: 480 });

  const gif = Buffer.concat([Buffer.from("GIF89a"), Buffer.from([0x20, 0x03, 0x58, 0x02]), Buffer.alloc(10)]);
  assert.deepEqual(malFra("a.gif", gif), { bredde: 800, hoyde: 600 });

  const vp8x = Buffer.alloc(30);
  vp8x.write("RIFF", 0);
  vp8x.write("WEBP", 8);
  vp8x.write("VP8X", 12);
  vp8x.writeUIntLE(1599, 24, 3);
  vp8x.writeUIntLE(999, 27, 3);
  assert.deepEqual(malFra("a.webp", vp8x), { bredde: 1600, hoyde: 1000 });

  const vp8l = Buffer.alloc(30);
  vp8l.write("RIFF", 0);
  vp8l.write("WEBP", 8);
  vp8l.write("VP8L", 12);
  vp8l[20] = 0x2f;
  vp8l.writeUInt32LE((299 & 0x3fff) | ((199 & 0x3fff) << 14), 21);
  assert.deepEqual(malFra("b.webp", vp8l), { bredde: 300, hoyde: 200 });

  const bmp = Buffer.alloc(30);
  bmp.write("BM", 0);
  bmp.writeInt32LE(320, 18);
  bmp.writeInt32LE(-240, 22);
  assert.deepEqual(malFra("a.bmp", bmp), { bredde: 320, hoyde: 240 });

  assert.deepEqual(malFra("fig.svg", fs.readFileSync(path.join(FIKSTUR, "fig_fordeling.svg"))), { bredde: 768, hoyde: 432 }, "576pt × 324pt");
  assert.deepEqual(svgMaal('<svg viewBox="0 0 400 300"/>'), { bredde: 400, hoyde: 300 });
  assert.deepEqual(svgMaal('<svg width="200" viewBox="0 0 400 300"/>'), { bredde: 200, hoyde: 150 });
  assert.deepEqual(svgMaal('<svg width="100%" height="100%" viewBox="0,0,40,30"/>'), { bredde: 40, hoyde: 30 });
  assert.deepEqual(svgMaal("<svg width='120px' height='80px'/>"), { bredde: 120, hoyde: 80 });
  assert.equal(svgMaal('<svg width="100%"/>'), undefined);
  assert.equal(malFra("ødelagt.png", Buffer.from("ikke et bilde")), undefined);
  assert.equal(malFra("tom.jpg", Buffer.from([0xff, 0xd8])), undefined);
});

/* ---------- Røtter og tidligere mapper ---------- */

const signer = lagSigner();
const valg = { oktId: "okt-1", signer, k: "0123456789abcdef" };
const ny = path.join(rot, "ny");
const gammel = path.join(rot, "gammel");
const eldst = path.join(rot, "eldst");
for (const m of [ny, gammel, eldst]) fs.mkdirSync(m, { recursive: true });
fs.writeFileSync(path.join(ny, "felles.txt"), "ny");
fs.writeFileSync(path.join(gammel, "felles.txt"), "gammel");
fs.writeFileSync(path.join(gammel, "bare-gammel.py"), "print(1)");
fs.writeFileSync(path.join(eldst, "bare-eldst.md"), "# Eldst");
fs.writeFileSync(path.join(ny, ".env"), "HEMMELIG=1");
fs.writeFileSync(path.join(gammel, ".env"), "HEMMELIG=2");

test("byttArbeidsmappe legger den gamle først, uten duplikater og høyst 5", () => {
  const okt = { arbeidsmappe: "/a", tidligereMapper: [] as string[] } as never as Parameters<typeof byttArbeidsmappe>[0];
  byttArbeidsmappe(okt, "/b");
  byttArbeidsmappe(okt, "/c");
  assert.equal(okt.arbeidsmappe, "/c");
  assert.deepEqual(okt.tidligereMapper, ["/b", "/a"]);
  byttArbeidsmappe(okt, "/a");
  assert.deepEqual(okt.tidligereMapper, ["/c", "/b"], "tilbake til /a: den er gjeldende, ikke tidligere");
  byttArbeidsmappe(okt, "/a");
  assert.deepEqual(okt.tidligereMapper, ["/c", "/b"], "samme mappe: ingen endring");
  for (const m of ["/d", "/e", "/f", "/g", "/h"]) byttArbeidsmappe(okt, m);
  assert.equal(okt.tidligereMapper!.length, 5);
  assert.deepEqual(okt.tidligereMapper, ["/g", "/f", "/e", "/d", "/a"]);
});

test("røttene: gjeldende først, så de tidligere, bare mapper som finnes", () => {
  const okt = { arbeidsmappe: ny, tidligereMapper: [gammel, path.join(rot, "borte"), eldst, ny] };
  const r = rotene(okt);
  assert.deepEqual(r.map((x) => x.ekte), [ny, gammel, eldst]);
  assert.deepEqual(r.map((x) => x.gjeldende), [true, false, false]);
  assert.match(r[0]!.hash, /^[0-9a-f]{16}$/);
  assert.equal(finnRot(okt)?.ekte, ny);
  assert.equal(finnRot(okt, r[2]!.hash)?.ekte, eldst);
  assert.equal(finnRot(okt, "ffffffffffffffff"), undefined);
});

test("relative stier prøves i gjeldende mappe først, så i de tidligere", () => {
  const okt = { arbeidsmappe: ny, tidligereMapper: [gammel, eldst] };
  const felles = slaOpp(okt, "felles.txt", valg);
  assert.ok("url" in felles);
  assert.equal(felles.gjeldende, true);
  assert.equal(felles.rot, rotene(okt)[0]!.hash);
  const fraGammel = slaOpp(okt, "bare-gammel.py", valg);
  assert.ok("url" in fraGammel);
  assert.equal(fraGammel.gjeldende, false);
  assert.equal(fraGammel.rot, rotene(okt)[1]!.hash);
  assert.equal(fraGammel.visning, "kode");
  assert.equal(fraGammel.sprak, "python");
  assert.equal(fraGammel.kanApnes, false, "Python-skript åpnes ikke (de kjøres)");
  const fraEldst = slaOpp(okt, "bare-eldst.md", valg);
  assert.ok("url" in fraEldst);
  assert.equal(fraEldst.visning, "markdown");
  assert.equal(fraEldst.kanApnes, true);
  // Absolutte stier hører til roten de ligger i.
  const absolutt = slaOpp(okt, path.join(gammel, "felles.txt"), valg);
  assert.ok("url" in absolutt);
  assert.equal(absolutt.rot, rotene(okt)[1]!.hash);
  assert.deepEqual(slaOpp(okt, path.join(rot, "annen", "x.txt"), valg), { feil: "utenfor" });
  // En sperret fil i gjeldende mappe gir ikke treff i en tidligere mappe.
  assert.deepEqual(slaOpp(okt, ".env", valg), { feil: "sperret" });
  assert.deepEqual(slaOpp(okt, "finnes-ikke.txt", valg), { feil: "finnes-ikke" });
  // Uten tidligere mapper finnes bare gjeldende.
  assert.deepEqual(slaOpp({ arbeidsmappe: ny }, "bare-gammel.py", valg), { feil: "finnes-ikke" });
});

test("Filinfo har alle feltene i 2.1", () => {
  const okt = { arbeidsmappe: ny };
  fs.copyFileSync(path.join(FIKSTUR, "fig_fordeling.png"), path.join(ny, "fig fordeling.png"));
  const info = slaOpp(okt, "fig%20fordeling.png", { ...valg, naa: Date.UTC(2026, 10, 30, 12) });
  assert.ok("url" in info);
  const st = fs.statSync(path.join(ny, "fig fordeling.png"));
  assert.equal(info.sti, "fig fordeling.png");
  assert.equal(info.navn, "fig fordeling.png");
  assert.equal(info.storrelse, st.size);
  assert.equal(info.endret, st.mtime.toISOString());
  assert.equal(info.versjon, `${st.ino.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}-${st.size.toString(36)}`);
  assert.equal(info.mime, "image/png");
  assert.equal(info.visning, "bilde");
  assert.equal(info.bredde, 1200);
  assert.equal(info.hoyde, 675);
  assert.equal(info.utloper, Date.UTC(2026, 11, 1, 1));
  assert.equal(info.kanApnes, true);
  assert.ok(info.url.startsWith("/api/fil/") && info.url.endsWith(`/fig%20fordeling.png?v=${info.versjon}`));
});

test("grensene: 50 stier og 1024 tegn", () => {
  assert.equal(MAKS_STIER, 50);
  assert.equal(MAKS_STILENGDE, 1024);
  assert.deepEqual(slaOpp({ arbeidsmappe: ny }, `${"a/".repeat(512)}x.txt`, valg), { feil: "ugyldig" });
});

test("mappeinnhold: ett nivå, mapper først, uten skjulte, sperrede og node_modules", () => {
  const m = path.join(rot, "mappe");
  fs.mkdirSync(path.join(m, "figurer"), { recursive: true });
  fs.mkdirSync(path.join(m, "node_modules", "x"), { recursive: true });
  fs.mkdirSync(path.join(m, ".git"), { recursive: true });
  fs.mkdirSync(path.join(m, "Data"), { recursive: true });
  fs.writeFileSync(path.join(m, "b.py"), "1");
  fs.writeFileSync(path.join(m, "a.md"), "1");
  fs.writeFileSync(path.join(m, "id_rsa"), "x");
  fs.writeFileSync(path.join(m, "server.pem"), "x");
  fs.writeFileSync(path.join(m, ".skjult"), "x");
  fs.writeFileSync(path.join(m, "figurer", "fig.png"), "x");
  fs.symlinkSync(path.join(rot, "ny", ".env"), path.join(m, "lenke-env"));
  fs.symlinkSync(path.join(rot, "gammel", "felles.txt"), path.join(m, "lenke-ut.txt"));
  const r = rotene({ arbeidsmappe: m })[0]!;
  const innhold = mappeinnhold(r, "");
  assert.equal(innhold.sti, "");
  assert.deepEqual(innhold.mapper, [
    { navn: "Data", sti: "Data" },
    { navn: "figurer", sti: "figurer" },
  ]);
  assert.deepEqual(innhold.filer.map((f) => f.navn), ["a.md", "b.py"]);
  const under = mappeinnhold(r, "figurer");
  assert.equal(under.sti, "figurer");
  assert.deepEqual(under.filer.map((f) => f.sti), ["figurer/fig.png"]);
  assert.throws(() => mappeinnhold(r, "../ny"), (e: Error & { kode?: string }) => e.kode === "utenfor");
  assert.throws(() => mappeinnhold(r, "a.md"), (e: Error & { kode?: string }) => e.kode === "ikke-fil");
  assert.throws(() => mappeinnhold(r, "finnes-ikke"), (e: Error & { kode?: string }) => e.kode === "finnes-ikke");
});

/* ---------- «Åpne» ---------- */

test("listen for «Åpne» (4.3): dokumenter og bilder ja, skript, programmer og makroer nei", () => {
  for (const e of ["pdf", "docx", "xlsx", "pptx", "odt", "ods", "odp", "txt", "md", "csv", "tsv", "png", "jpg", "jpeg", "gif", "webp", "heic", "tif", "tiff", "mp3", "wav", "m4a", "mp4", "mov", "tex", "bib"]) {
    assert.ok(kanApnes(`fil.${e}`), e);
    assert.ok(kanApnes(`FIL.${e.toUpperCase()}`), `${e} med store bokstaver`);
  }
  for (const e of ["py", "sh", "command", "app", "exe", "bat", "cmd", "ps1", "js", "jar", "docm", "xlsm", "pptm", "dotm", "xltm", "potm", "scpt", "workflow", "lnk", "url", "webloc"]) {
    assert.ok(!kanApnes(`fil.${e}`), e);
  }
  // De gamle binærformatene åpnes ikke (Office åpner en fil agenten har laget, uten beskyttet visning), men de vises.
  for (const e of ["doc", "xls", "ppt", "rtf"]) {
    assert.ok(!kanApnes(`fil.${e}`), e);
    assert.ok(!kanApnes(`FIL.${e.toUpperCase()}`), `${e} med store bokstaver`);
  }
  assert.deepEqual(["fil.doc", "fil.xls", "fil.ppt", "fil.rtf"].map(visningFor), ["docx", "xlsx", "pptx", "docx"]);
  // Nettsider og SVG åpnes ikke i nettleseren (der har de fullt nett), men de vises i Leiv.
  for (const e of ["html", "htm", "svg"]) {
    assert.ok(!kanApnes(`fil.${e}`), e);
    assert.ok(!kanApnes(`FIL.${e.toUpperCase()}`), `${e} med store bokstaver`);
  }
  assert.deepEqual(["fil.html", "fil.svg"].map(visningFor), ["html", "bilde"]);
  assert.ok(!kanApnes("Makefile"));
});

test("listen for «Åpne» er lik kanApnes i app/regler.ts", async (t) => {
  const regler = (await import("../app/regler.ts")) as { kanApnes?: (sti: string) => boolean };
  if (typeof regler.kanApnes !== "function") return t.skip("app/regler.ts har ikke kanApnes ennå");
  const alle = new Set([...KAN_APNES, "py", "sh", "command", "exe", "docm", "xlsm", "pptm", "js", "app", "zip", "dmg", "doc", "xls", "ppt", "rtf"]);
  for (const e of alle) assert.equal(regler.kanApnes(`/tmp/fil.${e}`), kanApnes(`fil.${e}`), e);
});

test("filnavn med «%» og «#» kan slås opp, og stien etter oppslaget dekodes ikke på nytt", async () => {
  const { rensRelativ } = await import("../src/filvisning/tilgang.ts");
  const m = path.join(rot, "tegn");
  fs.mkdirSync(m);
  fs.writeFileSync(path.join(m, "50%25 rabatt.txt"), "rabatt");
  fs.writeFileSync(path.join(m, "C# notat.md"), "# C#");
  fs.writeFileSync(path.join(m, "fig baner.png"), "png");
  const okt = { arbeidsmappe: m };
  const rabatt = slaOpp(okt, "50%25 rabatt.txt", valg);
  assert.ok("url" in rabatt, JSON.stringify(rabatt));
  assert.equal(rabatt.sti, "50%25 rabatt.txt", "finnes ikke «50% rabatt.txt», brukes navnet slik det står");
  const csharp = slaOpp(okt, "C# notat.md", valg);
  assert.ok("url" in csharp, JSON.stringify(csharp));
  assert.equal(csharp.sti, "C# notat.md");
  const fig = slaOpp(okt, "fig%20baner.png", valg);
  assert.ok("url" in fig);
  assert.equal(fig.sti, "fig baner.png");
  assert.equal(rensRelativ("50%25 rabatt.txt"), "50%25 rabatt.txt");
  assert.equal(rensRelativ("./ut//fig.png"), "ut/fig.png");
  assert.equal(rensRelativ(""), ".");
  for (const ugyldig of ["../x", "a/../../x", "/etc/passwd", "C:\\x", "ut\\fig.png", "a\0b"]) assert.equal(rensRelativ(ugyldig), null, ugyldig);
});
