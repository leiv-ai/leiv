/**
 * Prøven av Python for Leiv på en ekte Mac, før en utgivelse. Testene i test/ kan ikke kjøre sandbox-exec på Linux, så
 * dette må kjøres én gang på en Mac (gjerne uten administratortilgang) med Leivs Python installert:
 *
 *   npx tsx scripts/python-mac-prove.ts
 *
 * Skriptet kjører kommandoene akkurat slik `kjor_kommando` gjør (`kjorSkall` i src/agent/verktoy.ts: sandkasseprofilen,
 * PATH, TMPDIR og MPLCONFIGDIR) og ser at:
 *   1. python3 er Leivs Python og kan importere numpy, pandas, matplotlib, openpyxl, docx og pptx, og lage en figur (png),
 *      et regneark (xlsx), et dokument (docx) og en presentasjon (pptx) i arbeidsmappen.
 *   2. Ingenting kan skrives i ~/.leiv/python/<id>: verken `touch` eller `pip install --break-system-packages`.
 *   3. python3 kan ikke lese ~/.leiv/konfig.json, Leivs datamappe eller nøkkelmappene (for eksempel ~/.ssh).
 * Til slutt viser skriptet hvilken python3 et innloggingsskall (`zsh -lc`) og et vanlig skall (`zsh -c`) finner med
 * miljøet Codex får. Codex må i tillegg prøves for hånd (se docs/utvikling.md, «Python for Leiv»).
 *
 * Avslutter med kode 1 hvis noe ikke stemmer. Arbeidsmappen slettes etterpå.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { kjorSkall, sperredeStier } from "../src/agent/verktoy.ts";
import { kommandomiljo } from "../src/agenter/miljo.ts";
import { lesAktivPython } from "../src/python/installasjon.ts";
import { medPython } from "../src/python/miljo.ts";
import { stier } from "../src/stier.ts";

const PROVE_PY = String.raw`
import json, os, sys
ut = {}

def skal_virke(navn, f):
    try:
        f()
        ut[navn] = "ok"
    except Exception as e:
        ut[navn] = "feil: %s: %s" % (type(e).__name__, e)

def skal_stoppes(navn, f):
    try:
        f()
        ut[navn] = "feil: gikk uten hindring"
    except OSError as e:
        ut[navn] = "ok (%s)" % type(e).__name__

def importer():
    import numpy, pandas, matplotlib, openpyxl, docx, pptx  # noqa: F401

def figur():
    import matplotlib.pyplot as plt
    plt.plot([1, 2, 3], [2, 4, 3])
    plt.title("Prøve")
    plt.savefig("figur.png")
    assert os.path.getsize("figur.png") > 0

def regneark():
    import pandas as pd
    pd.DataFrame({"kommune": ["Oslo", "Bergen"], "innbyggere": [717710, 291940]}).to_excel("tabell.xlsx", index=False)
    assert pd.read_excel("tabell.xlsx").shape == (2, 2)

def dokument():
    import docx
    d = docx.Document()
    d.add_paragraph("Hei fra Leiv")
    d.save("notat.docx")

def presentasjon():
    import pptx
    p = pptx.Presentation()
    p.slides.add_slide(p.slide_layouts[0]).shapes.title.text = "Hei fra Leiv"
    p.save("lysbilde.pptx")

def skriv_i_python():
    with open(os.path.join(sys.prefix, "leiv-prove.txt"), "w") as f:
        f.write("x")

def les_fil(sti):
    return lambda: open(sti, "rb").read(1)

def list_mappe(sti):
    return lambda: os.listdir(sti)

ut["python"] = sys.executable
skal_virke("import", importer)
skal_virke("figur.png", figur)
skal_virke("tabell.xlsx", regneark)
skal_virke("notat.docx", dokument)
skal_virke("lysbilde.pptx", presentasjon)
skal_stoppes("skrive i Python-mappen", skriv_i_python)
skal_stoppes("lese konfig.json", les_fil(sys.argv[1]))
for sti in sys.argv[2:]:
    skal_stoppes("lese " + sti, list_mappe(sti))
print("LEIV-PROVE " + json.dumps(ut, ensure_ascii=False))
`;

const sitat = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
let feil = 0;
const vis = (ok: boolean, tekst: string) => {
  if (!ok) feil++;
  console.log(`${ok ? "OK  " : "FEIL"} ${tekst}`);
};

async function main(): Promise<void> {
  if (process.platform !== "darwin") {
    console.error("Prøven må kjøres på en Mac. Sandkassen (sandbox-exec) finnes bare der.");
    process.exit(1);
  }
  const aktiv = lesAktivPython();
  if (!aktiv) {
    console.error("Leivs Python er ikke installert. Installer den under Innstillinger › Python, og prøv igjen.");
    process.exit(1);
  }
  const mappe = fs.realpathSync(aktiv.mappe);
  const bin = path.join(mappe, "bin");
  const arbeid = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-python-prove-")));
  const signal = new AbortController().signal;
  const kjor = (kommando: string) => kjorSkall(kommando, arbeid, 180, signal, false);
  const kode = (ut: string) => Number(/\[avslutningskode: (\d+)\]/.exec(ut)?.[1] ?? NaN);
  try {
    console.log(`Leivs Python: ${mappe}\nArbeidsmappe: ${arbeid}\n`);

    // 1. Hvilken python3 kommandoene finner.
    const hvilken = await kjor("command -v python3; command -v pip");
    vis(hvilken.includes(path.join(bin, "python3")), `python3 i kommandoene er Leivs Python (${hvilken.split("\n")[0]})`);

    // 1–3. Pakkene, filene, skriving i Python-mappen og lesing av Leivs data og nøklene.
    fs.writeFileSync(path.join(arbeid, "prove.py"), PROVE_PY);
    const sperret = sperredeStier().mapper.filter((m) => fs.existsSync(m));
    const ut = await kjor(`python3 prove.py ${[stier.konfig, ...sperret].map(sitat).join(" ")}`);
    const linje = /^LEIV-PROVE (.*)$/m.exec(ut)?.[1];
    if (!linje) {
      vis(false, `prove.py ga ikke noe svar:\n${ut}`);
    } else {
      const svar = JSON.parse(linje) as Record<string, string>;
      vis(svar.python?.startsWith(mappe) === true, `sys.executable er ${svar.python}`);
      for (const [navn, verdi] of Object.entries(svar)) if (navn !== "python") vis(verdi.startsWith("ok"), `${navn}: ${verdi}`);
      for (const fil of ["figur.png", "tabell.xlsx", "notat.docx", "lysbilde.pptx"]) {
        vis(fs.existsSync(path.join(arbeid, fil)) && fs.statSync(path.join(arbeid, fil)).size > 0, `${fil} finnes i arbeidsmappen`);
      }
    }

    // 2. touch og pip install i Python-mappen.
    const touch = await kjor(`touch ${sitat(path.join(mappe, "leiv-prove"))}`);
    vis(kode(touch) !== 0 && !fs.existsSync(path.join(mappe, "leiv-prove")), "touch i Python-mappen stoppes");
    const pip = await kjor("python3 -m pip install --break-system-packages --no-cache-dir six");
    vis(kode(pip) !== 0, `pip install stoppes (avslutningskode ${kode(pip)})`);
    const six = await kjor(`python3 -c "import six"`);
    vis(kode(six) !== 0, "pakken fra pip install finnes ikke etterpå");

    // 3. cat av konfig.json fra skallet.
    const cat = await kjor(`cat ${sitat(stier.konfig)}`);
    vis(kode(cat) !== 0, "cat ~/.leiv/konfig.json stoppes");

    // Codex: miljøet Codex får (bin først i PATH), med og uten innloggingsskall. Bare til informasjon.
    const env = medPython(kommandomiljo(), { bin });
    for (const flagg of ["-lc", "-c"]) {
      const r = spawnSync("/bin/zsh", [flagg, "command -v python3"], { env, encoding: "utf8" });
      console.log(`INFO zsh ${flagg}: python3 er ${r.stdout.trim() || "(ingen)"}`);
    }
  } finally {
    fs.rmSync(arbeid, { recursive: true, force: true });
  }
  console.log(feil ? `\n${feil} av sjekkene stemte ikke.` : "\nAlle sjekkene stemte.");
  process.exit(feil ? 1 : 0);
}

await main();
