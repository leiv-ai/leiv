"""Lager testfiler som ligner det en agent lager: plott, pptx, docx, xlsx, csv, tex, py, svg og html."""
import sys, os, csv
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from docx import Document
from openpyxl import Workbook

ut = sys.argv[1]
os.makedirs(ut, exist_ok=True)
rng = np.random.default_rng(1)

# Plott
t = np.linspace(0, 1, 500)
mu, sigma = 0.5, 1.0
baner = np.cumsum(rng.normal(mu / 500, sigma / np.sqrt(500), (20, 500)), axis=1)
fig, ax = plt.subplots(figsize=(8, 4.5), dpi=150)
for b in baner:
    ax.plot(t, b, lw=0.8)
ax.plot(t, mu * t, "k--", lw=2, label=r"$E[X_t] = \mu t$")
ax.set_title("Brownsk bevegelse med drift")
ax.set_xlabel("$t$"); ax.set_ylabel("$X_t$"); ax.legend()
fig.tight_layout(); fig.savefig(f"{ut}/fig_baner.png"); plt.close(fig)

fig, ax = plt.subplots(figsize=(8, 4.5), dpi=150)
ax.hist(baner[:, -1], bins=10, color="#1f4e79")
ax.set_title("Fordeling av $X_T$")
fig.tight_layout(); fig.savefig(f"{ut}/fig_fordeling.png"); fig.savefig(f"{ut}/fig_fordeling.svg"); plt.close(fig)

# pptx
p = Presentation()
p.slide_width, p.slide_height = Inches(13.333), Inches(7.5)
s = p.slides.add_slide(p.slide_layouts[0])
s.shapes.title.text = "Brownsk bevegelse"
s.placeholders[1].text = "Simulering, drift og fordeling – æ, ø, å"
s = p.slides.add_slide(p.slide_layouts[1])
s.shapes.title.text = "Modellen"
tf = s.placeholders[1].text_frame
tf.text = "X_t = X_0 + μt + σW_t"
for linje in ["W_t er en standard Wiener-prosess", "E[X_T] = X_0 + μT", "Var[X_T] = σ²T"]:
    para = tf.add_paragraph(); para.text = linje; para.level = 1
s = p.slides.add_slide(p.slide_layouts[5])
s.shapes.title.text = "Simulerte baner"
s.shapes.add_picture(f"{ut}/fig_baner.png", Inches(1.5), Inches(1.5), width=Inches(10))
s = p.slides.add_slide(p.slide_layouts[5])
s.shapes.title.text = "Resultater"
rader, kol = 4, 3
tab = s.shapes.add_table(rader, kol, Inches(2), Inches(2), Inches(9), Inches(2.5)).table
data = [["Størrelse", "Teori", "Simulert"], ["E[X_T]", "0,50", f"{baner[:, -1].mean():.2f}"], ["Var[X_T]", "1,00", f"{baner[:, -1].var():.2f}"], ["n", "20", "20"]]
for i in range(rader):
    for j in range(kol):
        tab.cell(i, j).text = data[i][j]
s = p.slides.add_slide(p.slide_layouts[6])
box = s.shapes.add_textbox(Inches(1), Inches(1), Inches(11), Inches(2))
box.text_frame.text = "Egen form, farget tekst og en figur"
box.text_frame.paragraphs[0].runs[0].font.size = Pt(40)
box.text_frame.paragraphs[0].runs[0].font.color.rgb = RGBColor(0xC0, 0x00, 0x00)
s.shapes.add_picture(f"{ut}/fig_fordeling.png", Inches(3), Inches(3), width=Inches(7))
s.notes_slide.notes_text_frame.text = "Talenotat: forklar fordelingen."
p.save(f"{ut}/brownsk_bevegelse.pptx")

# docx
d = Document()
d.add_heading("Rapport: Brownsk bevegelse", 0)
d.add_paragraph("Vi simulerer X_t = X_0 + μt + σW_t og sammenligner med teorien. Æ, ø og å skal stå riktig.")
d.add_heading("Resultater", 1)
tb = d.add_table(rows=3, cols=3); tb.style = "Table Grid"
for i, r in enumerate(data[:3]):
    for j, v in enumerate(r):
        tb.cell(i, j).text = v
d.add_picture(f"{ut}/fig_baner.png", width=Inches(6))
d.add_paragraph("Punktliste:", style="List Bullet")
d.save(f"{ut}/rapport.docx")

# xlsx
wb = Workbook(); ws = wb.active; ws.title = "Baner"
ws.append(["t"] + [f"bane {i+1}" for i in range(5)])
for k in range(0, 500, 25):
    ws.append([round(float(t[k]), 3)] + [round(float(baner[i, k]), 4) for i in range(5)])
ws2 = wb.create_sheet("Sammendrag"); ws2.append(["Størrelse", "Verdi"]); ws2.append(["Snitt", "=AVERAGE(Baner!B2:B21)"])
wb.save(f"{ut}/baner.xlsx")

with open(f"{ut}/baner.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f, delimiter=";"); w.writerow(["t", "bane 1", "bane 2"])
    for k in range(0, 500, 50):
        w.writerow([f"{t[k]:.3f}".replace(".", ","), f"{baner[0, k]:.4f}".replace(".", ","), f"{baner[1, k]:.4f}".replace(".", ",")])

open(f"{ut}/lag_figurer.py", "w").write(open(__file__).read())
open(f"{ut}/notat.tex", "w").write(r"""\documentclass{article}
\usepackage[norsk]{babel}
\begin{document}
\section{Modellen}
$$X_t = X_0 + \mu t + \sigma W_t$$
Forventningen er $E[X_T] = X_0 + \mu T$.
\end{document}
""")
# Ondsinnede filer: SVG og HTML med skript (skal aldri kjøre på Leivs opprinnelse)
open(f"{ut}/ond.svg", "w").write('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80"><rect width="200" height="80" fill="#fdd"/><text x="10" y="45">SVG med skript</text><script>fetch("/api/status",{headers:{"x-leiv-token":localStorage.getItem("leiv-okt")}}).then(r=>r.text()).then(t=>{document.title="LEKKET:"+t.length})</script></svg>')
open(f"{ut}/ond.html", "w").write('<!doctype html><title>ond</title><h1>HTML</h1><script>document.title="KJORTE:"+(typeof localStorage!=="undefined"?String(localStorage.length):"x")</script>')
print("ferdig", ut)
