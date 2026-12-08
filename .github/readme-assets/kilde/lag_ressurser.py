#!/usr/bin/env python3
"""Lager bildene på forsiden av repoet (README.md) på nytt.

    pip install fonttools uharfbuzz pillow
    python3 .github/readme-assets/kilde/lag_ressurser.py
    python3 .github/readme-assets/kilde/lag_ressurser.py --film sti/til/leiv-film.mp4   # også demoen

- Logoen (leiv-logo.svg) er en uendret kopi av ui/src/assets/logo.svg. Den har mørk himmel og passer
  derfor i både lyst og mørkt tema.
- Ordmerket hentes fra ui/src/assets/ordmerke.svg og får faste farger: mørke bokstaver for lyst tema,
  hvite for mørkt tema, og turkis ledestjerne i begge.
- Teksten i knappene og merkene gjøres om til stier med Inter (SIL Open Font License), så bildene ser
  like ut uansett hvilke skrifter leseren har. Inter finnes i /usr/share/fonts/opentype/inter/ på
  Ubuntu (pakken fonts-inter), eller sett LEIV_INTER_MAPPE til mappen med Inter-Regular.otf og
  Inter-SemiBold.otf.
- Demoen (leiv-demo.webp) lages fra reklamefilmen: 15,0–71,6 s (fra «Gi Leiv et oppdrag» til tale),
  10 bilder i sekundet, 720 px bred med avrundede hjørner, kvalitet 82 og et nøkkelbilde hvert
  2. sekund (ellers blir det rester av tidligere bilder). Krever ffmpeg og Pillow med WebP.
  Filen må være under 8 MB.

Versjonen i merket leses fra package.json. Kjør skriptet på nytt når versjonen endres.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
import uharfbuzz as hb

ROT = Path(__file__).resolve().parents[3]
UT = ROT / ".github" / "readme-assets"
INTER = Path(os.environ.get("LEIV_INTER_MAPPE", "/usr/share/fonts/opentype/inter"))


def tall(v: float) -> str:
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


class Skrift:
    def __init__(self, fil: Path):
        self.tt = TTFont(str(fil))
        self.glyfer = self.tt.getGlyphSet()
        self.navn = self.tt.getGlyphOrder()
        self.upem = self.tt["head"].unitsPerEm
        self.hb = hb.Font(hb.Face(hb.Blob.from_file_path(str(fil))))

    def _form(self, tekst: str):
        buf = hb.Buffer()
        buf.add_str(tekst)
        buf.guess_segment_properties()
        hb.shape(self.hb, buf, {"kern": True, "liga": True})
        return buf.glyph_infos, buf.glyph_positions

    def bredde(self, tekst: str, storrelse: float) -> float:
        _, pos = self._form(tekst)
        return sum(p.x_advance for p in pos) * storrelse / self.upem

    def sti(self, tekst: str, x: float, y: float, storrelse: float) -> str:
        """SVG-sti for teksten med venstre grunnlinjepunkt i (x, y)."""
        infos, pos = self._form(tekst)
        s = storrelse / self.upem
        deler, penn_x = [], 0
        for info, p in zip(infos, pos):
            penn = SVGPathPen(self.glyfer, ntos=tall)
            tp = TransformPen(penn, (s, 0, 0, -s, x + (penn_x + p.x_offset) * s, y - p.y_offset * s))
            self.glyfer[self.navn[info.codepoint]].draw(tp)
            deler.append(penn.getCommands())
            penn_x += p.x_advance
        return "".join(deler)


def skriv(navn: str, innhold: str) -> None:
    (UT / navn).write_text(innhold + "\n", encoding="utf-8")
    print(f"skrev {navn} ({len(innhold)} byte)")


# ---------------------------------------------------------------- logoen og ordmerket

def lag_logo() -> None:
    skriv("leiv-logo.svg", (ROT / "ui" / "src" / "assets" / "logo.svg").read_text(encoding="utf-8").rstrip())


def lag_ordmerke() -> None:
    kilde = (ROT / "ui" / "src" / "assets" / "ordmerke.svg").read_text(encoding="utf-8")
    viewbox = re.search(r'viewBox="([^"]+)"', kilde).group(1)
    _, _, b, h = (float(v) for v in viewbox.split())
    stier = re.findall(r'<path d="([^"]+)"', kilde)
    if len(stier) != 2:
        sys.exit("Fant ikke de to stiene i ordmerke.svg")
    bokstaver, stjerne = stier
    varianter = {
        # Lyst tema: bokstaver i Leivs tekstfarge, stjernen i mørkere turkis så den synes på hvitt.
        "leiv-ordmerke.svg": ("#0d1726", ["#0b8f97", "#0e9aa0", "#12a7b0", "#1fb9b8"]),
        # Mørkt tema: hvite bokstaver og stjernen fra oppstartsvinduet (lys turkis).
        "leiv-ordmerke-mork.svg": ("#ffffff", ["#1fc8b4", "#2fd3c6", "#3ed6cf", "#7ff0e6"]),
    }
    for fil, (farge, prikk) in varianter.items():
        stopp = "".join(
            f'<stop offset="{o}" stop-color="{c}"/>' for o, c in zip(("0", ".5", ".8", "1"), prikk)
        )
        skriv(fil, (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{viewbox}" width="{tall(b)}" height="{tall(h)}" '
            f'role="img" aria-label="Leiv"><title>Leiv</title>'
            f'<defs><linearGradient id="p" gradientUnits="userSpaceOnUse" x1="0" y1="-58.69" x2="0" y2="-78.41">{stopp}</linearGradient></defs>'
            f'<path d="{bokstaver}" fill="{farge}"/><path d="{stjerne}" fill="url(#p)"/></svg>'
        ))


# ---------------------------------------------------------------- nedlastingsknappene

KNAPP_B, KNAPP_H = 220, 52

KNAPPER = [
    # filnavn, hovedlinje, andrelinje, primær
    ("nedlasting-mac", "Last ned for Mac", "Apple Silicon", True),
    ("nedlasting-mac-intel", "Mac med Intel", "Eldre Mac-er", False),
    ("nedlasting-windows", "Windows (beta)", "Windows 10 og 11", False),
]

# Farger: primærknappen er marineblå i lyst tema og hvit i mørkt (som primærknappen i veiviseren).
# De andre følger GitHubs egne knapper.
TEMA = {
    "lys": {
        True: dict(fyll="#143a70", kant="#143a70", tekst="#ffffff", demp="#c3d3ec"),
        False: dict(fyll="#f6f8fa", kant="#d0d7de", tekst="#1f2328", demp="#59636e"),
    },
    "mork": {
        True: dict(fyll="#f0f6fc", kant="#f0f6fc", tekst="#0b1828", demp="#3d4b63"),
        False: dict(fyll="#21262d", kant="#3d444d", tekst="#f0f6fc", demp="#9198a1"),
    },
}

# Pil ned i et brett (20 × 20), tegnet som strek.
NEDLASTING_IKON = "M10 3.5v9M6.25 9l3.75 3.75L13.75 9M3.75 13.5v1.75c0 .69.56 1.25 1.25 1.25h10c.69 0 1.25-.56 1.25-1.25V13.5"


def lag_knapper(halv: Skrift, vanlig: Skrift) -> None:
    for fil, hoved, andre, primar in KNAPPER:
        for tema, suffiks in (("lys", ""), ("mork", "-mork")):
            f = TEMA[tema][primar]
            tx = 48
            for tekst, skrift, st in ((hoved, halv, 15), (andre, vanlig, 11.5)):
                if tx + skrift.bredde(tekst, st) > KNAPP_B - 12:
                    sys.exit(f"For lang tekst i knappen: {tekst}")
            skriv(f"{fil}{suffiks}.svg", (
                f'<svg xmlns="http://www.w3.org/2000/svg" width="{KNAPP_B}" height="{KNAPP_H}" viewBox="0 0 {KNAPP_B} {KNAPP_H}" '
                f'role="img" aria-label="{hoved} ({andre})"><title>{hoved} ({andre})</title>'
                f'<rect x=".5" y=".5" width="{KNAPP_B - 1}" height="{KNAPP_H - 1}" rx="8" fill="{f["fyll"]}" stroke="{f["kant"]}"/>'
                f'<path d="{NEDLASTING_IKON}" transform="translate(16 16)" fill="none" stroke="{f["tekst"]}" '
                f'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>'
                f'<path d="{halv.sti(hoved, tx, 24, 15)}" fill="{f["tekst"]}"/>'
                f'<path d="{vanlig.sti(andre, tx, 40, 11.5)}" fill="{f["demp"]}"/></svg>'
            ))


# ---------------------------------------------------------------- merkene

def lag_merker(halv: Skrift) -> None:
    versjon = json.loads((ROT / "package.json").read_text(encoding="utf-8"))["version"]
    merker = [
        ("merke-versjon.svg", "versjon", versjon),
        ("merke-lisens.svg", "lisens", "MIT"),
    ]
    st, h, pad = 11, 20, 7
    for fil, etikett, verdi in merker:
        be = round(halv.bredde(etikett, st) + 2 * pad)
        bv = round(halv.bredde(verdi, st) + 2 * pad)
        skriv(fil, (
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{be + bv}" height="{h}" viewBox="0 0 {be + bv} {h}" '
            f'role="img" aria-label="{etikett}: {verdi}"><title>{etikett}: {verdi}</title>'
            f'<rect width="{be}" height="{h}" fill="#4b525c"/><rect x="{be}" width="{bv}" height="{h}" fill="#1d4c8f"/>'
            f'<path d="{halv.sti(etikett, pad, 14, st)}" fill="#ffffff"/>'
            f'<path d="{halv.sti(verdi, be + pad, 14, st)}" fill="#ffffff"/></svg>'
        ))


# ---------------------------------------------------------------- demoen

def lag_demo(film: Path) -> None:
    from PIL import Image, ImageDraw

    # Fra første bilde med tekst i scenen «Gi Leiv et oppdrag» til rett før talescenen tones ut.
    start, slutt, fps, b, h, radius = 15.0, 71.6, 10, 720, 405, 10
    cmd = ["ffmpeg", "-v", "error", "-ss", str(start), "-t", str(round(slutt - start, 2)), "-i", str(film), "-an",
           "-vf", f"fps={fps},scale={b}:{h}:flags=lanczos", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    # Avrundede hjørner og en tynn kant, så bildet skiller seg fra den hvite siden i lyst tema.
    maske = Image.new("L", (b, h), 0)
    ImageDraw.Draw(maske).rounded_rectangle((0, 0, b - 1, h - 1), radius=radius, fill=255)
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    n, bilder = b * h * 3, []
    while True:
        rad = p.stdout.read(n)
        if len(rad) < n:
            break
        bilde = Image.frombytes("RGB", (b, h), rad)
        ImageDraw.Draw(bilde).rounded_rectangle((0, 0, b - 1, h - 1), radius=radius, outline=(208, 215, 222), width=1)
        bilde.putalpha(maske)
        bilder.append(bilde)
    if p.wait() != 0 or not bilder:
        sys.exit("ffmpeg klarte ikke å lese filmen")
    ut = UT / "leiv-demo.webp"
    bilder[0].save(ut, save_all=True, append_images=bilder[1:], duration=round(1000 / fps), loop=0,
                   quality=82, method=4, kmin=19, kmax=20, allow_mixed=False, minimize_size=False)
    mb = ut.stat().st_size / 1e6
    print(f"skrev leiv-demo.webp ({len(bilder)} bilder, {mb:.1f} MB)")
    if mb > 8:
        sys.exit("Demoen er større enn 8 MB")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--film", type=Path, help="reklamefilmen (mp4) som demoen lages fra")
    a = ap.parse_args()
    halv = Skrift(INTER / "Inter-SemiBold.otf")
    vanlig = Skrift(INTER / "Inter-Regular.otf")
    lag_logo()
    lag_ordmerke()
    lag_knapper(halv, vanlig)
    lag_merker(halv)
    if a.film:
        lag_demo(a.film)


if __name__ == "__main__":
    main()
