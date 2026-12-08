#!/usr/bin/env python3
"""Bakgrunnsmusikken til filmene i Lær (kurs/snutter/<id>.json), laget fra bunnen med numpy og scipy.

Ingen lydfiler fra nettet og ingen samples: hver tone er regnet ut her. Lyden har samme lisens som Leiv (MIT).
Lydeffektene (tastetrykk, Enter, tikk, pling, klikk og sus) lages ikke her, men i spilleren
(ui/src/snutt/lydeffekter.ts), så de alltid treffer bildet, også ved 0,75× og 1,25×.

Musikken er den som ble valgt etter prøven for «Ditt første oppdrag» (1. desember 2026):
- rolig og lys, rundt 60 slag i minuttet i D-dur med lydisk farge (Gmaj9♯11 gir «nordlys»-klangen)
- myke flater, lav bass, en enkel klokkemelodi i pentaton og små glimt høyt oppe, med romklang
- kapittelgrensene faller på taktstreker: hvert kapittel deles i hele takter (rundt 4 s), og sluttkortet får
  sluttakkorden. Tempoet justeres derfor litt per kapittel (52–68 slag i minuttet). Sluttkortet er ingen
  kapittelgrense: går hele takter på 4 s opp innen ett slag fra det, kommer sluttakkorden på taktstreken
- en forsiktig arpeggio spiller gjennom kapitlene der Leiv jobber (en tur i samtalen, en språkvask, eller Leiv
  som skriver et dokument), som i prøven: der lå den over hele «Leiv jobber» (0:28–1:00) og «Fortsett» (1:12–1:28)
- tittel- og sluttkortet har flest glimt, som nordlyset i bildet
- nivået er −20 LUFS (integrert, EBU R 128), stereo 48 kHz, Opus i WebM (48 kbit/s)

Bruk:
  python3 scripts/snutt-musikk.py               lager musikk for filmene som er nye eller endret (se manifestet)
  python3 scripts/snutt-musikk.py <id> …        lager musikk for disse filmene
  python3 scripts/snutt-musikk.py --alle        lager musikk for alle filmene på nytt
  python3 scripts/snutt-musikk.py --sjekk       sjekker bare: kode 1 når en film mangler musikk eller er endret
  python3 scripts/snutt-musikk.py --plan <id>   skriver takter, akkorder og «Leiv jobber» for én film (uten lyd)
  --wav <mappe>                                 skriver også musikken som WAV (32-bit flyttall) dit, for kontroll

Lydfilene og manifestet ligger i ui/src/snutt/lyd/. Manifestet har en SHA-256 av hver films JSON-fil, og
test/snutt-lyd.test.ts feiler når en film er endret uten at musikken er laget på nytt.
Krav: Python 3.10 eller nyere, numpy og scipy (scripts/snutt-musikk-krav.txt) og ffmpeg med libopus.
--sjekk og --plan trenger bare Python (numpy og scipy lastes først når lyden lages).
Kode 0: ferdig. Kode 1: --sjekk fant filmer uten oppdatert musikk. Kode 2: feil bruk, eller noe mangler.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import math
import time
import zlib
from dataclasses import dataclass, field
from pathlib import Path

# numpy og scipy lastes først når lyden lages (last_numpy), så --sjekk og --plan virker uten dem.
np = wavfile = butter = fftconvolve = lfilter = sosfilt = None


def last_numpy() -> None:
    global np, wavfile, butter, fftconvolve, lfilter, sosfilt
    if np is not None:
        return
    try:
        import numpy as np
        from scipy.io import wavfile
        from scipy.signal import butter, fftconvolve, lfilter, sosfilt
    except ImportError:  # pragma: no cover - forklares for utvikleren
        print("Mangler numpy eller scipy. Installer med: python3 -m pip install -r scripts/snutt-musikk-krav.txt", file=sys.stderr)
        sys.exit(2)

ROT = Path(__file__).resolve().parents[1]
SNUTTER = ROT / "kurs" / "snutter"
UT = ROT / "ui" / "src" / "snutt" / "lyd"
MANIFEST = UT / "manifest.json"

SR = 48000
MAL_LUFS = -20.0
BITRATE = "48k"
# Øk når musikken endres for alle filmer (testen krever da at alt lages på nytt).
# 2: arpeggioen følger kapitlene der Leiv jobber, og sluttakkorden kommer på taktstreken (som i prøven).
VERSJON = 2
TAKT = 4.0  # sekunder i en takt ved 60 slag i minuttet
TAB = 8192


def mtof(m: float) -> float:
    return 440.0 * 2 ** ((m - 69) / 12)


# =====================================================================
# Filmen: tider, kapitler, tittel- og sluttkort, og når Leiv jobber
# =====================================================================


@dataclass
class Plan:
    id: str
    varighet: float
    kapitler: list[float]
    tittel_slutt: float
    slutt_start: float | None
    arbeid: list[tuple[float, float]] = field(default_factory=list)


def scenetider(scener: list[dict]) -> list[tuple[float, float]]:
    """Global start og slutt for hver scene (som scenetider() i ui/src/snutt/tid.ts)."""
    ut, slutt = [], 0.0
    for s in scener:
        start = float(s.get("start", slutt))
        slutt = start + float(s["varighet"])
        ut.append((start, slutt))
    return ut


def elementer(liste: list[dict]):
    """Alle elementer, også barna i grupper."""
    for e in liste:
        yield e
        if e.get("type") == "gruppe":
            yield from elementer(e.get("barn", []))


def antall_ord(tekst: str) -> int:
    return len(re.findall(r"[^\s|*#>`_-]+", tekst))


def turer(meldinger: list[dict], sceneslutt: float) -> list[tuple[float, float]]:
    """Når Leiv arbeider i en samtale: fra brukermeldingen til turen er ferdig (som planlegg() i samtale.tsx).

    Strømmetiden for et svar er regnet omtrent (ord / ord per sekund). Det holder for musikken, som uansett
    følger hele takter.
    """
    ut: list[list[float]] = []
    tur: list[float] | None = None
    siste_bruker: float | None = None
    for m in meldinger:
        ty = m.get("type")
        if ty in ("bruker", "system"):
            tur = None
            if ty == "bruker":
                siste_bruker = float(m["t"])
            continue
        vasket = ty == "leiv" and bool(m.get("vasket"))
        t = float(m["t"])
        if tur is None or vasket:
            tur = [siste_bruker if siste_bruker is not None else t, t, 1.0 if vasket else 0.0]
            ut.append(tur)
        slutt = t
        if ty == "leiv":
            fart = m.get("strom", 14)
            slutt = float(m["stoppet"]) if "stoppet" in m else t + (antall_ord(m.get("tekst", "")) / fart if fart else 0.0)
        elif ty == "verktoy":
            slutt = float(m["ferdig"]) if "ferdig" in m else max([t] + [float(s.get("ferdig", s["t"] + 1.5)) for s in m.get("steg", [])])
        elif ty == "godkjenning":
            slutt = float(m["svar"]["t"]) + 0.25 if m.get("svar") else sceneslutt
        tur[1] = max(tur[1], slutt)
    return [(a, b) for a, b, vasket in ut if not vasket and b > a]


def analyser(snutt: dict) -> Plan:
    varighet = float(snutt["varighet"])
    tider = scenetider(snutt["scener"])
    tittel_slutt = 0.0
    slutt_start = None
    arbeid: list[tuple[float, float]] = []
    for (start, slutt), sc in zip(tider, snutt["scener"]):
        typer = {e.get("type") for e in elementer(sc.get("elementer", []))}
        if "tittelkort" in typer:
            tittel_slutt = max(tittel_slutt, slutt)
        if "sluttkort" in typer and slutt_start is None:
            slutt_start = start
        for e in elementer(sc.get("elementer", [])):
            ty = e.get("type")
            if ty == "leivVindu":
                visninger = sorted(e.get("visninger", []), key=lambda v: v.get("fra", 0))
                for i, v in enumerate(visninger):
                    vis = v.get("visning", {})
                    fra = float(v.get("fra", 0))
                    til = float(visninger[i + 1]["fra"]) if i + 1 < len(visninger) else sc["varighet"]
                    biter: list[tuple[float, float]] = []
                    if vis.get("type") == "samtale":
                        biter = turer(vis.get("meldinger", []), sc["varighet"])
                    elif vis.get("type") == "sprakvask":
                        # Borealis vasker teksten (sider.tsx: 2 s når varigheten mangler).
                        biter = [(float(k["t"]), float(k["t"]) + float(k.get("varighet", 2))) for k in vis.get("kjoringer", [])]
                    elif vis.get("type") == "planlagt" and isinstance(vis.get("kjor"), dict):
                        k = vis["kjor"]
                        biter = [(float(k["t"]), float(k["t"]) + float(k.get("varighet", 3)))]
                    for a, b in biter:
                        a, b = max(a, fra), min(b, til)
                        if b > a:
                            arbeid.append((start + a, start + b))
                # Spinneren i sidepanelet: en samtale eller et prosjekt der Leiv arbeider.
                panel = e.get("sidepanel") or {}
                for rad in [*(panel.get("samtaler") or []), *(x for x in (panel.get("prosjekter") or []) if isinstance(x, dict))]:
                    status = rad.get("status")
                    if isinstance(status, list):
                        for s in status:
                            if s.get("verdi") == "arbeider":
                                arbeid.append((start + float(s["t"]), start + float(s.get("til", sc["varighet"]))))
            # Leiv skriver selv: ord for ord i et dokument eller en e-post, kode, eller celler som fylles.
            skriv = e.get("skriv") if ty in ("dokument", "epost", "kodeeditor") else e.get("fyll") if ty == "regneark" else None
            if isinstance(skriv, dict) and "t" in skriv:
                if ty == "kodeeditor":
                    lengde = len(e.get("kode", "")) / float(skriv.get("fart", 40))
                elif ty == "regneark":
                    lengde = sum(len(r) for r in e.get("rader", [])) / float(skriv.get("fart", 28))
                else:
                    tekst = json.dumps(e.get("blokker", e.get("tekst", "")), ensure_ascii=False)
                    lengde = antall_ord(tekst) / float(skriv.get("fart", 10))
                a = start + float(skriv["t"])
                arbeid.append((a, min(slutt, a + max(1.0, lengde))))
    arbeid.sort()
    return Plan(snutt["id"], varighet, [float(k["start"]) for k in snutt["kapitler"]], tittel_slutt, slutt_start, arbeid)


# =====================================================================
# Komposisjonen: takter, akkorder, melodi og arpeggio
# =====================================================================

AKKORDER = {
    "Dmaj9": ([50, 57, 61, 64, 66], 38),
    "Bm9": ([47, 54, 57, 61, 62], 35),
    "Gmaj9#11": ([43, 50, 54, 57, 61], 43),
    "A6sus2": ([45, 52, 59, 62, 66], 45),
    "Em9": ([52, 55, 59, 62, 66], 40),
    "Asus4": ([45, 52, 57, 62, 64], 45),
}
# Akkordene i hvert kapittel (to takter hver, rullerer) og kadensen i siste takt før neste kapittel.
# For «Ditt første oppdrag» gir dette, med deler() og aktive_takter(), samme akkorder, melodi og arpeggio som den
# godkjente prøven (skript/musikk.py: PROGRESJON og MELODI). test/snutt-lyd.test.ts sjekker arpeggioen.
MALER = [
    (["Dmaj9", "Bm9", "Gmaj9#11"], "A6sus2"),
    (["Dmaj9", "Bm9", "Gmaj9#11", "Em9"], "Asus4"),
    (["Gmaj9#11", "Bm9", "Em9"], "A6sus2"),
    (["Bm9", "Gmaj9#11", "Dmaj9", "Em9"], "A6sus2"),
]
# Melodien: motiver per akkord, (slag, midi, styrke), i rekkefølgen fra prøven. Et motiv brukes når det får plass
# i akkorden (antall takter). Hver akkord tar neste motiv som passer, så melodien varierer.
MOTIVER = {
    "Bm9": [
        (2, [(0, 78, 0.7), (1, 81, 0.6), (1.5, 83, 0.75), (3, 81, 0.6), (4, 76, 0.65)]),
        (2, [(0, 78, 0.65), (1, 83, 0.7), (3, 81, 0.6), (4, 78, 0.65)]),
        (2, [(0, 81, 0.6), (1, 78, 0.55), (2, 74, 0.55), (3, 78, 0.55), (4, 83, 0.65)]),
        (1, [(0, 78, 0.65), (1, 81, 0.6), (2, 83, 0.65)]),
    ],
    "Gmaj9#11": [
        (2, [(0, 74, 0.6), (0.5, 78, 0.6), (1, 81, 0.7), (2.5, 85, 0.6), (4, 83, 0.7), (6, 81, 0.55)]),
        (2, [(0, 86, 0.6), (1.5, 85, 0.5), (2, 83, 0.6), (3, 81, 0.55), (4, 78, 0.65), (6, 81, 0.6)]),
        (2, [(0, 83, 0.6), (2, 81, 0.55), (3, 78, 0.55), (4, 74, 0.6)]),
        (1, [(0, 81, 0.6), (1, 83, 0.55), (1.5, 86, 0.6), (3, 85, 0.55)]),
    ],
    "A6sus2": [
        (1, [(0, 83, 0.6), (0.5, 81, 0.55), (1, 78, 0.6), (2, 76, 0.65)]),
        (1, [(0, 76, 0.55), (1, 78, 0.55), (2, 83, 0.6)]),
        (1, [(0, 81, 0.6), (2, 78, 0.55), (3, 76, 0.55)]),
    ],
    "Dmaj9": [
        (2, [(0, 81, 0.7), (2, 78, 0.6), (2.5, 76, 0.55), (3, 74, 0.65)]),
        (2, [(0, 78, 0.6), (1, 81, 0.6), (2, 86, 0.65), (4, 85, 0.55), (5, 81, 0.6)]),
        (1, [(0, 74, 0.6), (1, 78, 0.55), (2, 81, 0.6)]),
    ],
    "Em9": [
        (1, [(0, 79, 0.6), (1, 78, 0.55), (2, 76, 0.65)]),
        (1, [(0, 83, 0.55), (1, 79, 0.55), (2, 78, 0.6)]),
    ],
    "Asus4": [
        (1, [(0, 76, 0.55), (1, 78, 0.55), (2, 81, 0.65)]),
        (1, [(0, 81, 0.55), (1, 79, 0.5), (2, 76, 0.6)]),
    ],
}
INNLEDNING = [(0.6, 81, 0.45), (1.5, 78, 0.4), (2.5, 76, 0.38)]  # sekunder, over tittelkortet
AVSLUTNING = [(0, 74, 0.5), (0.4, 78, 0.5), (0.8, 81, 0.5), (1.5, 88, 0.45), (3.0, 86, 0.5)]  # sekunder, sluttkortet
PENTA_HOY = [86, 88, 90, 93, 95, 98, 100]  # D6 E6 F#6 A6 B6 D7 E7


@dataclass
class Akkord:
    navn: str
    start: float
    slutt: float
    takter: int
    slag: float  # lengden på ett slag i denne delen (s)
    innledning: bool = False
    avslutning: bool = False


def deler(plan: Plan) -> list[tuple[float, float, bool]]:
    """Delene musikken følger: kapitlene, og sluttkortet som egen del. (start, slutt, er_sluttkort).

    Sluttkortet er ingen kapittelgrense. Ender hele takter på 4 s (60 slag i minuttet) fra forrige kapittel høyst ett
    slag før sluttkortet, begynner sluttakkorden på den taktstreken, litt før bildet. I prøven: kapitlet fra 1:12,
    sluttakkorden ved 1:28 og sluttkortet ved 1:29. Ellers begynner sluttakkorden med sluttkortet.
    """
    grenser = sorted({0.0, *[k for k in plan.kapitler if 0 < k < plan.varighet]})
    s = plan.slutt_start
    if s is not None and all(abs(s - g) >= 3.0 for g in grenser) and s < plan.varighet - 2.0:
        g = max(x for x in grenser if x < s)
        takt = g + math.floor((s - g) / TAKT + 1e-9) * TAKT
        if takt > g and s - takt <= TAKT / 4 + 1e-6:
            s = takt
        grenser = sorted(grenser + [s])
    grenser.append(plan.varighet)
    ut = []
    for a, b in zip(grenser, grenser[1:]):
        if b - a > 1e-6:
            ut.append((a, b, s is not None and a >= s - 3.0))
    if s is None and ut:
        ut[-1] = (ut[-1][0], ut[-1][1], True)
    return ut


def antall_takter(lengde: float) -> int:
    return max(1, int(math.floor(lengde / TAKT + 0.5)))


def akkordplan(plan: Plan) -> list[Akkord]:
    ut: list[Akkord] = []
    vanlige = 0
    for a, b, sluttkort in deler(plan):
        n = antall_takter(b - a)
        takt = (b - a) / n
        slag = takt / 4
        if sluttkort:
            ut.append(Akkord("Dmaj9", a, b, n, slag, avslutning=True))
            continue
        akkorder, kadens = MALER[vanlige % len(MALER)]
        vanlige += 1
        liste: list[tuple[str, int]] = []
        if n == 1:
            liste = [(akkorder[0] if a == 0 else kadens, 1)]
        else:
            igjen, i = n - 1, 0
            while igjen > 0:
                lengde = min(2, igjen)
                navn = akkorder[i % len(akkorder)]
                if liste and liste[-1][0] == navn:
                    navn = akkorder[(i + 1) % len(akkorder)]
                liste.append((navn, lengde))
                igjen -= lengde
                i += 1
            liste.append((kadens, 1))
        t = a
        for navn, lengde in liste:
            ut.append(Akkord(navn, t, t + lengde * takt, lengde, slag, innledning=(a == 0 and t == 0)))
            t += lengde * takt
    return ut


def melodi(akkorder: list[Akkord]) -> list[tuple[float, int, float]]:
    teller: dict[str, int] = {}
    ut = []
    for k in akkorder:
        if k.innledning:
            ut += [(k.start + dt, m, v) for dt, m, v in INNLEDNING]
            continue
        if k.avslutning:
            ut += [(k.start + dt, m, v) for dt, m, v in AVSLUTNING if k.start + dt < k.slutt - 1.0]
            continue
        varianter = MOTIVER[k.navn]
        i = teller.get(k.navn, 0)
        for j in range(len(varianter)):
            takter, noter = varianter[(i + j) % len(varianter)]
            if takter <= k.takter:
                teller[k.navn] = i + j + 1
                ut += [(k.start + slag * k.slag, m, v) for slag, m, v in noter]
                break
    return ut


def kapitler_med_arbeid(plan: Plan) -> list[tuple[float, float]]:
    """Kapitlene (delene før sluttkortet) der Leiv jobber, som i prøven.

    Et kapittel er med når det har den største delen av en jobb (en tur i samtalen begynner gjerne like før
    kapittelgrensen), eller når Leiv jobber i minst halve kapitlet. Til sammen minst ett slag (1 s) arbeid.
    """
    kap = [(a, b) for a, b, slutt in deler(plan) if not slutt]
    def overlapp(a, b, x, y):
        return max(0.0, min(b, y) - max(a, x))
    med = set()
    for x, y in plan.arbeid:
        o = [overlapp(a, b, x, y) for a, b in kap]
        if o and max(o) > 0:
            med.add(o.index(max(o)))
    for i, (a, b) in enumerate(kap):
        sum_arbeid = sum(overlapp(a, b, x, y) for x, y in plan.arbeid)
        if sum_arbeid >= 0.5 * (b - a):
            med.add(i)
        elif sum_arbeid < TAKT / 4:
            med.discard(i)
    return [kap[i] for i in sorted(med)]


def aktive_takter(plan: Plan, akkorder: list[Akkord]) -> list[tuple[float, float]]:
    """Taktene der arpeggioen spiller: hele kapitlene der Leiv jobber (kapitler_med_arbeid), aldri på tittel- og
    sluttkortet. Hull på inntil to takter fylles, og et område er minst tre takter."""
    takter = []
    for k in akkorder:
        lengde = (k.slutt - k.start) / k.takter
        for i in range(k.takter):
            takter.append((k.start + i * lengde, k.start + (i + 1) * lengde, k.avslutning))
    kapitler = kapitler_med_arbeid(plan)
    def i_kapittel(a, b):
        return any(x - 1e-6 <= a and b <= y + 1e-6 for x, y in kapitler)
    aktiv = [not slutt and a >= plan.tittel_slutt - 1e-6 and i_kapittel(a, b) for a, b, slutt in takter]
    # Fyll hull på inntil to takter.
    idx = [i for i, x in enumerate(aktiv) if x]
    for x, y in zip(idx, idx[1:]):
        if y - x <= 3 and not any(takter[j][2] for j in range(x, y)):
            for j in range(x, y):
                aktiv[j] = True
    # Sammenhengende områder, forlenget til minst tre takter (framover, så bakover).
    omrader = []
    i = 0
    while i < len(aktiv):
        if not aktiv[i]:
            i += 1
            continue
        j = i
        while j + 1 < len(aktiv) and aktiv[j + 1]:
            j += 1
        while j - i < 2 and j + 1 < len(takter) and not takter[j + 1][2]:
            j += 1
        while j - i < 2 and i - 1 >= 0 and takter[i - 1][0] >= plan.tittel_slutt - 1e-6:
            i -= 1
        omrader.append((takter[i][0], takter[j][1]))
        i = j + 1
    # Slå sammen områder som møtes.
    ut: list[tuple[float, float]] = []
    for a, b in omrader:
        if ut and a <= ut[-1][1] + 1e-6:
            ut[-1] = (ut[-1][0], max(ut[-1][1], b))
        else:
            ut.append((a, b))
    return ut


# =====================================================================
# Instrumentene (de samme som i den godkjente prøven)
# =====================================================================


class Synth:
    def __init__(self, varighet: float, fro: int):
        self.N = int(round(SR * varighet))
        self.varighet = varighet
        self.rng = np.random.default_rng(fro)

    def buss(self):
        return np.zeros((2, self.N))

    def legg(self, b, sig, t0, pan=0.0, gain=1.0):
        """Legg et mono- eller stereosignal inn i bussen fra t0 (s), med konstant-effekt panorering."""
        i = int(round(t0 * SR))
        if sig.ndim == 1:
            gl, gr = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
            sig = np.vstack([sig * gl, sig * gr])
        j0 = max(0, -i)
        n = min(sig.shape[1] - j0, self.N - max(i, 0))
        if n <= 0:
            return
        b[:, max(i, 0):max(i, 0) + n] += sig[:, j0:j0 + n] * gain

    @staticmethod
    def lp(x, fc, orden=2):
        return sosfilt(butter(orden, fc, "low", fs=SR, output="sos"), x)

    @staticmethod
    def hp(x, fc, orden=2):
        return sosfilt(butter(orden, fc, "high", fs=SR, output="sos"), x)

    @staticmethod
    def bolgetabell(f, lys):
        """Én periode av en båndbegrenset, myk sagtann (harmoniske opp til 9 kHz)."""
        x = np.arange(TAB) / TAB
        w = np.zeros(TAB)
        for h in range(1, 40):
            if f * h > 9000:
                break
            w += (1 / h) * np.exp(-(h - 1) / lys) * np.sin(2 * np.pi * h * x)
        return w / np.max(np.abs(w))

    def flate(self, m, varighet, anslag=2.2, slipp=3.5, lys=6.5, detune=6.0):
        """Flate (pad): tre svakt forstemte stemmer per kanal, langsom vibrato og pust."""
        rng = self.rng
        f = mtof(m)
        n = int((varighet + slipp) * SR)
        t = np.arange(n) / SR
        tab = self.bolgetabell(f, lys)
        ut = np.zeros((2, n))
        for k, c in enumerate((-detune, detune)):
            for d in (c, -0.6 * c, 0.25 * c):
                ff = f * 2 ** (d / 1200) * (1 + 0.0015 * np.sin(2 * np.pi * rng.uniform(0.15, 0.3) * t + rng.uniform(0, 6.3)))
                fase = (np.cumsum(ff) / SR + rng.uniform(0, 1)) % 1.0
                ut[k] += tab[(fase * TAB).astype(np.int64) % TAB]
        a = np.clip(t / anslag, 0, 1)
        a = 0.5 - 0.5 * np.cos(np.pi * a)
        r = np.clip((t - varighet) / slipp, 0, 1)
        r = 0.5 + 0.5 * np.cos(np.pi * r)
        pust = 1 + 0.12 * np.sin(2 * np.pi * 0.11 * t + rng.uniform(0, 6.3))
        return ut * (a * r * pust) / 3

    def klokke(self, m, styrke=0.8, lengde=4.0, tau=1.3):
        """Myk celesta/klokke: nesten harmoniske deltoner med ulik demping."""
        f = mtof(m)
        n = int(lengde * SR)
        t = np.arange(n) / SR
        s = np.zeros(n)
        for ratio, amp, dm in ((1.0, 1.0, 1.0), (2.0, 0.28, 1.7), (3.0, 0.08, 2.6), (4.07, 0.06, 3.4), (5.43, 0.025, 4.5)):
            if f * ratio > 12000:
                continue
            s += amp * np.sin(2 * np.pi * f * ratio * t + self.rng.uniform(0, 6.3)) * np.exp(-t * dm / tau)
        s *= np.clip(t / 0.006, 0, 1)
        s *= np.clip((lengde - t) / 0.3, 0, 1)
        return s * styrke

    def glitter(self, m, styrke=0.25):
        """Høy, myk sinus med langsomt anslag: små lysglimt i himmelen."""
        rng = self.rng
        f = mtof(m)
        lengde = rng.uniform(2.5, 4.0)
        n = int(lengde * SR)
        t = np.arange(n) / SR
        s = np.sin(2 * np.pi * f * t) + 0.15 * np.sin(2 * np.pi * 2 * f * t)
        env = np.clip(t / rng.uniform(0.25, 0.6), 0, 1) ** 2 * np.exp(-t / (lengde / 3.2))
        return s * env * styrke

    @staticmethod
    def plukk(m, styrke=0.5):
        """Kort, mørk plukketone til arpeggioen."""
        f = mtof(m)
        n = int(1.6 * SR)
        t = np.arange(n) / SR
        s = (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t / 0.12)
             + 0.1 * np.sin(2 * np.pi * 3 * f * t) * np.exp(-t / 0.06))
        s *= np.exp(-t / 0.45) * np.clip(t / 0.004, 0, 1)
        return s * styrke

    @staticmethod
    def bass(m, varighet, styrke=0.5):
        f = mtof(m)
        n = int((varighet + 1.5) * SR)
        t = np.arange(n) / SR
        s = np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * 2 * f * t) + 0.08 * np.sin(2 * np.pi * 3 * f * t)
        a = 0.5 - 0.5 * np.cos(np.pi * np.clip(t / 1.0, 0, 1))
        r = 0.5 + 0.5 * np.cos(np.pi * np.clip((t - varighet) / 1.5, 0, 1))
        return s * a * r * styrke

    def impulsrespons(self, rt60=3.6, pre=0.025):
        n = int(rt60 * 1.15 * SR)
        t = np.arange(n) / SR
        ir = np.zeros((2, n + int(pre * SR)))
        for k in range(2):
            st = self.rng.standard_normal(n)
            lys = st * 10 ** (-3 * t / (rt60 * 0.45))  # diskanten dør fortere ut
            mork = self.lp(st, 1800) * 10 ** (-3 * t / rt60) * 1.6
            x = (0.5 * lys + mork) * np.clip(t / 0.04, 0, 1)
            ir[k, int(pre * SR):] = x
        return ir / np.sqrt(np.sum(ir ** 2) / 2)

    def klang(self, b, ir):
        return np.vstack([fftconvolve(b[k], ir[k])[: self.N] for k in range(2)])


def lag_musikk(plan: Plan) -> tuple[np.ndarray, dict]:
    last_numpy()
    akkorder = akkordplan(plan)
    noter = melodi(akkorder)
    aktive = aktive_takter(plan, akkorder)
    syn = Synth(plan.varighet, zlib.crc32(plan.id.encode()) ^ 20261201)
    rng = syn.rng
    b_flate, b_klokke, b_glitter, b_arp, b_bass = syn.buss(), syn.buss(), syn.buss(), syn.buss(), syn.buss()

    def arp_styrke(t: float) -> float:
        # Første gang kommer arpeggioen langsomt inn (1,5 takt), senere over én takt, og den går ut over 3/4 takt.
        # I prøven: inn over 6 s fra 0:28 og over 4 s fra 1:12, ut over 3 s.
        for nr, (a, b) in enumerate(aktive):
            if a - 1e-6 <= t < b:
                takt = 4 * next(k.slag for k in akkorder if k.start - 1e-6 <= t < k.slutt + 1e-6)
                inn = np.clip((t - a) / ((1.5 if nr == 0 else 1.0) * takt), 0, 1)
                ut = np.clip((b - t) / (0.75 * takt), 0, 1)
                return float(min(inn, ut))
        return 0.0

    for k in akkorder:
        toner, rot = AKKORDER[k.navn]
        lengde = k.slutt - k.start
        for m in toner:
            syn.legg(b_flate, syn.flate(m, lengde + 0.4), k.start - 0.2, gain=0.16)
        syn.legg(b_bass, syn.bass(rot, lengde), k.start, gain=0.2)
        figur = [toner[1] + 12, toner[2] + 12, toner[3] + 12, toner[4] + 12, toner[3] + 12, toner[2] + 12]
        steg = k.slag / 2
        for i in range(int(round(lengde / steg))):
            t = k.start + i * steg
            g = arp_styrke(t)
            if g <= 0:
                continue
            syn.legg(b_arp, syn.plukk(figur[i % len(figur)], 0.5 * rng.uniform(0.75, 1.0)), t + rng.uniform(-0.008, 0.008),
                     pan=0.35 if i % 2 else -0.35, gain=0.17 * g)
    for t, m, v in noter:
        syn.legg(b_klokke, syn.klokke(m, v), t + rng.uniform(-0.01, 0.01), pan=rng.uniform(-0.25, 0.25), gain=0.36)
    # Glimt: tett på tittel- og sluttkortet (nordlys), glissent ellers.
    slutt_start = plan.slutt_start if plan.slutt_start is not None else plan.varighet
    t = 0.2
    while t < plan.varighet - 2.5:
        tett = t < plan.tittel_slutt + 1.0 or t > slutt_start - 1.5
        syn.legg(b_glitter, syn.glitter(int(rng.choice(PENTA_HOY)), rng.uniform(0.6, 1.0)), t, pan=rng.uniform(-0.8, 0.8),
                 gain=0.17 if tett else 0.10)
        t += rng.uniform(0.35, 0.8) if tett else rng.uniform(2.0, 4.0)
    ir = syn.impulsrespons()
    torr = b_flate * 0.75 + b_klokke * 0.7 + b_glitter * 0.25 + b_arp * 0.8 + b_bass
    vat = syn.klang(b_flate * 0.45 + b_klokke * 0.55 + b_glitter * 0.9 + b_arp * 0.35 + b_bass * 0.05, ir) * 0.32
    mix = syn.hp(torr + vat, 45)
    # Myk inn- og uttoning: lyset stiger inn, og siste tone klinger ut.
    tt = np.arange(syn.N) / SR
    mix *= np.clip(tt / 0.4, 0, 1) * (0.5 + 0.5 * np.cos(np.pi * np.clip((tt - (plan.varighet - 3.2)) / 3.2, 0, 1)))
    mix = np.tanh(mix * 1.2) / 1.2
    mix *= 10 ** ((MAL_LUFS - lufs(mix)) / 20)
    info = {
        "akkorder": [(round(k.start, 3), k.navn, k.takter) for k in akkorder],
        "arpeggio": [(round(a, 2), round(b, 2)) for a, b in aktive],
        "arbeid": [(round(a, 2), round(b, 2)) for a, b in plan.arbeid],
    }
    return mix, info


# =====================================================================
# Lydstyrke (ITU-R BS.1770-4 / EBU R 128), uten pyloudnorm
# =====================================================================


def lufs(x: np.ndarray) -> float:
    """Integrert lydstyrke i LUFS for et stereosignal (2, n) ved 48 kHz: K-veiing, 400 ms blokker, absolutt og relativ terskel."""
    last_numpy()
    b1, a1 = [1.53512485958697, -2.69169618940638, 1.19839281085285], [1.0, -1.69065929318241, 0.73248077421585]
    b2, a2 = [1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621]
    k = lfilter(b2, a2, lfilter(b1, a1, x, axis=-1), axis=-1)
    blokk, steg = int(0.4 * SR), int(0.1 * SR)
    n = 1 + (k.shape[1] - blokk) // steg
    if n < 1:
        return -70.0
    kum = np.concatenate([np.zeros((k.shape[0], 1)), np.cumsum(k ** 2, axis=1)], axis=1)
    starter = np.arange(n) * steg
    z = (kum[:, starter + blokk] - kum[:, starter]) / blokk
    sl = -0.691 + 10 * np.log10(np.sum(z, axis=0) + 1e-20)
    over = sl > -70.0
    if not over.any():
        return -70.0
    rel = -0.691 + 10 * np.log10(np.mean(np.sum(z[:, over], axis=0))) - 10.0
    med = over & (sl > rel)
    return float(-0.691 + 10 * np.log10(np.mean(np.sum(z[:, med], axis=0))))


# =====================================================================
# Filer: koding med ffmpeg og manifestet
# =====================================================================


def sha256(fil: Path) -> str:
    return hashlib.sha256(fil.read_bytes()).hexdigest()


def les_manifest() -> dict:
    if MANIFEST.exists():
        m = json.loads(MANIFEST.read_text("utf-8"))
        if m.get("format") == 1:
            return m
    return {"format": 1, "filmer": {}}


def skriv_manifest(m: dict) -> None:
    m["filmer"] = dict(sorted(m["filmer"].items()))
    m["sum_bytes"] = sum(f["bytes"] for f in m["filmer"].values())
    MANIFEST.write_text(json.dumps(m, ensure_ascii=False, indent=2) + "\n", "utf-8")


def kod(mix: np.ndarray, ut: Path, wav_mappe: Path | None) -> None:
    last_numpy()
    with tempfile.TemporaryDirectory(prefix="leiv-musikk-") as midl:
        wav = Path(midl) / "musikk.wav"
        wavfile.write(wav, SR, mix.T.astype(np.float32))
        if wav_mappe:
            wav_mappe.mkdir(parents=True, exist_ok=True)
            shutil.copy(wav, wav_mappe / f"{ut.stem}.wav")
        midlertidig = Path(midl) / ut.name
        subprocess.run(
            ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(wav), "-c:a", "libopus", "-b:a", BITRATE,
             "-vbr", "constrained", "-application", "audio", "-frame_duration", "20", "-map_metadata", "-1",
             "-fflags", "+bitexact", "-flags:a", "+bitexact", str(midlertidig)],
            check=True,
        )
        shutil.move(str(midlertidig), ut)


def utdaterte(manifest: dict, filer: list[Path]) -> list[str]:
    """Filmene som mangler musikk, er endret, eller er laget med en eldre versjon av skriptet."""
    ut = []
    for f in filer:
        post = manifest["filmer"].get(f.stem)
        if (not post or post.get("json") != sha256(f) or post.get("versjon") != VERSJON
                or not (UT / post.get("fil", "")).is_file() or (UT / post["fil"]).stat().st_size != post.get("bytes")):
            ut.append(f.stem)
    return ut


def main(argv: list[str]) -> int:
    p = argparse.ArgumentParser(description="Lager bakgrunnsmusikken til filmene i Lær.", add_help=True)
    p.add_argument("id", nargs="*", help="filmene (id i kurs/snutter/). Uten: de som er nye eller endret")
    p.add_argument("--alle", action="store_true", help="lag musikk for alle filmene på nytt")
    p.add_argument("--sjekk", action="store_true", help="bare sjekk om musikken passer filmene")
    p.add_argument("--plan", action="store_true", help="skriv planen (takter, akkorder, arpeggio) uten å lage lyd")
    p.add_argument("--wav", type=Path, help="skriv også WAV-filer hit")
    a = p.parse_args(argv)

    alle = sorted(SNUTTER.glob("*.json"))
    manifest = les_manifest()
    if a.sjekk:
        mangler = utdaterte(manifest, alle)
        borte = sorted(set(manifest["filmer"]) - {f.stem for f in alle})
        for id_ in mangler:
            print(f"✗ {id_}: musikken mangler eller passer ikke filmen lenger")
        for id_ in borte:
            print(f"✗ {id_}: musikk for en film som ikke finnes")
        if mangler or borte:
            print("Kjør python3 scripts/snutt-musikk.py for å lage musikken på nytt.")
            return 1
        print(f"Musikken passer alle {len(alle)} filmene.")
        return 0

    if a.id:
        filer = [SNUTTER / f"{x.removesuffix('.json')}.json" for x in a.id]
        finnes_ikke = [f.name for f in filer if not f.exists()]
        if finnes_ikke:
            print(f"Fant ikke {', '.join(finnes_ikke)} i kurs/snutter/.", file=sys.stderr)
            return 2
    elif a.alle:
        filer = alle
    else:
        filer = [SNUTTER / f"{x}.json" for x in utdaterte(manifest, alle)]

    if a.plan:
        for f in filer:
            plan = analyser(json.loads(f.read_text("utf-8")))
            akk = akkordplan(plan)
            print(f"{plan.id} ({plan.varighet} s), kapitler {plan.kapitler}, tittelkort til {plan.tittel_slutt}, sluttkort fra {plan.slutt_start}")
            print("  deler:", [(round(x, 2), round(y, 2), s) for x, y, s in deler(plan)])
            print("  akkorder:", [(round(k.start, 2), k.navn, k.takter) for k in akk])
            print("  Leiv jobber:", [(round(x, 1), round(y, 1)) for x, y in plan.arbeid])
            print("  arpeggio:", [(round(x, 2), round(y, 2)) for x, y in aktive_takter(plan, akk)])
        return 0

    last_numpy()
    if not shutil.which("ffmpeg"):
        print("Fant ikke ffmpeg. Installer ffmpeg med libopus (brew install ffmpeg / apt install ffmpeg).", file=sys.stderr)
        return 2
    UT.mkdir(parents=True, exist_ok=True)
    # Musikk for filmer som ikke finnes lenger, fjernes.
    for id_ in sorted(set(manifest["filmer"]) - {f.stem for f in alle}):
        (UT / manifest["filmer"][id_]["fil"]).unlink(missing_ok=True)
        del manifest["filmer"][id_]
        print(f"Fjernet musikken for {id_} (filmen finnes ikke lenger).")
    if not filer:
        skriv_manifest(manifest)
        print(f"Musikken passer alle {len(alle)} filmene. Ingenting å lage.")
        return 0
    for f in filer:
        t0 = time.time()
        snutt = json.loads(f.read_text("utf-8"))
        if snutt.get("id") != f.stem:
            print(f"{f.name}: id-en ({snutt.get('id')}) er ikke lik filnavnet.", file=sys.stderr)
            return 2
        plan = analyser(snutt)
        mix, info = lag_musikk(plan)
        ut = UT / f"{plan.id}.webm"
        kod(mix, ut, a.wav)
        manifest["filmer"][plan.id] = {
            "fil": ut.name,
            "json": sha256(f),
            "versjon": VERSJON,
            "varighet": plan.varighet,
            "lufs": round(lufs(mix), 1),
            "bytes": ut.stat().st_size,
            "arpeggio": info["arpeggio"],
            "akkorder": info["akkorder"],
        }
        skriv_manifest(manifest)
        print(f"{plan.id}: {plan.varighet:g} s, {len(info['akkorder'])} akkorder, arpeggio {info['arpeggio']}, "
              f"{ut.stat().st_size / 1024:.0f} KB, {time.time() - t0:.1f} s", flush=True)
    tot = sum(x["bytes"] for x in manifest["filmer"].values())
    print(f"Til sammen {len(manifest['filmer'])} filmer, {tot / 1048576:.1f} MB.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
