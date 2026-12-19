"""The Ford / Montante. Concert pitch. Time is in eighths within a 6/8 bar."""

from dataclasses import dataclass
from itertools import accumulate

SECTIONS = {
    0: "Before the crossing",
    8: "The merchant",
    16: "First wave",
    32: "A touch of blue",
    36: "The hunt",
    52: "The Chimera approaches",
    60: "Three heads",
    68: "Against the current",
    76: "The last charge",
    84: "The far bank",
    92: "Once more",
    100: "The fall",
    101: "Dragged away",
    108: "Before the crossing (return)",
}
# Dotted-quarter pulse. Each player shares the same underlying rubato.
# fmt: off
tempo = [
    54, 58, 60, 57, 61, 63, 59, 52,  # Before the crossing
    71, 73, 74, 69, 74, 76, 71, 65,  # The merchant
    78, 79, 81, 78, 80, 81, 80, 76, 82, 84, 86, 81, 84, 83, 80, 70,  # First wave
    64, 63, 62, 72,  # A touch of blue
    88, 89, 90, 87, 90, 92, 91, 90, 94, 95, 96, 95, 96, 94, 90, 79,  # The hunt
    64, 61, 59, 56, 51, 48, 49, 60,  # The Chimera approaches
    92, 94, 96, 92, 96, 97, 98, 93,  # Three heads
    96, 98, 101, 99, 100, 102, 103, 98,  # Against the current
    104, 106, 108, 106, 109, 110, 104, 85,  # The last charge
    74, 76, 77, 73, 74, 74, 69, 60,  # The far bank
    83, 86, 88, 89, 92, 94, 96, 98,  # Once more
    50,  # The fall
    54, 58, 55, 52, 50, 49, 43,  # Dragged away
    50, 56, 54, 43,  # Before the crossing (return)
]
# fmt: on


def times():
    import math

    # Phrase-level ebb, a slight lift to the second beat, and breath before cadences.
    lengths = []
    for b, rate in enumerate(tempo):
        for step in range(12):
            t = step / 12
            drift = (tempo[b + 1] - rate) if b + 1 < len(tempo) and b + 1 not in SECTIONS else 0
            lengths.append(
                (1 + 0.018 * math.cos(4 * math.pi * t) + 0.012 * math.cos(2 * math.pi * t))
                * 10
                / (rate + t * drift)
            )
    return [0, *accumulate(lengths)]


grid = times()


def seconds(t):
    i = min(int(t * 2), len(grid) - 2)
    return grid[i] + (t * 2 - i) * (grid[i + 1] - grid[i])


def key(s):
    if isinstance(s, int):
        return s
    return (
        12 * (int(s[-1]) + 1)
        + {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}[s[0]]
        + s.count("#")
        - s.count("b")
    )


@dataclass
class Note:
    part: str
    at: float
    length: float
    pitch: int
    power: float
    art: str


notes = []


def put(part, b, t, d, n, p, art="leg"):
    if n is None or n == "-":
        return
    assert d > 0 and p > 0
    notes.append(Note(part, b * 6 + t, d, key(n), p, art))


def line(part, b, melody, p, art="leg", octave=0):
    """One bar per |. Pitch, optional duration and dynamic modifier e.g. F5:2+."""
    for j, bar in enumerate(melody.split("|")):
        a = 0
        vol = p[j] if isinstance(p, list) else p
        for s in bar.split():
            accent = 1.13 ** (s.count("+") - s.count("~"))
            pitch, _, duration = s.rstrip("+~").partition(":")
            d = float(duration or "1")
            if pitch != "-":
                put(part, b + j, a, d, key(pitch) + octave * 12, vol * accent, art)
            a += d
        assert a == 6, (part, b + j, bar, a)


# The Ford. The falling turn F-E-D and the leap from A to F belong to the
# swordsman. A second flute answers in contrary motion. First ripples in the reeds.
line(
    "fl",
    0,
    """
 -:2 A4 D5:1.5 E5:.5 F5 | E5:2 D5 C5:1.5 A4:.5 G4 |
 A4:2 -:2 D5 E5 | F5:2.5 G5:.5 A5:2 G5 |
 F5:2 E5 D5:2 - | -:3 A4 Bb4 D5 |
 F5:1.5 E5:.5 D5 E5 C#5 A4 | D5:4~ -:2
""",
    [0.24, 0.25, 0.20, 0.29, 0.26, 0.24, 0.30, 0.21],
)
line(
    "fl2",
    0,
    """
 -:6 | -:2 A4 D5 F5 E5 | D5:1.5 A4:.5 F4 G4:2 A4 |
 Bb4:2 A4 F4:3 | - D5:1.5 C5:.5 Bb4 A4 F4 |
 G4:3 D5:2 C5 | Bb4:2 A4 G4:2 E4 | F4:3~ -:3
""",
    [0.18, 0.16, 0.20, 0.20, 0.21, 0.22, 0.18, 0.14],
)
line("hp", 0, "D3:2 A3 D4:2 - | -:3 A3 E4 A4 | Bb2:3 F3:2 D4 | -:3 A3 C4 F4", 0.19)
line("hp", 4, "G2:3 D3:1.5 G3:.5 Bb3 | -:2 G3 D4:2 F4 | A2:2 E3 C#4 E4 G4 | D3:3 A3:2 -", 0.21)
line("vc", 2, "Bb2:5 - | A2:5 - | G2:6 | Bb2:5 - | A2:5 - | D3:4~ -:2", 0.144)
line("va", 4, "-:3 D4:3 | F4:2 E4 D4:3 | E4:3 C#4:3 | D4:4 -:2", 0.135)
put("gl", 7, 0, 2, "A5", 0.111)

# A dance that limps at the seam. The merchant unwinds his wares.
line(
    "bn",
    8,
    """
 D3:1.5 A2:.5 D3 F3:2 E3 | D3:2 - A2 D3 E3 |
 F3:1.5 C3:.5 F3 A3 G3 F3 | E3:2 - C3:2 - |
 G3:1.5 D3:.5 G3 Bb3:2 A3 | F3:2 A3 D4:2 C4 |
 Bb3:2 G3 E3:2 C#3 | D3:3 -:3
""",
    [0.34, 0.30, 0.35, 0.32, 0.34, 0.33, 0.30, 0.27],
    "spic",
)
line(
    "ob",
    9,
    "-:3 A4:1.5 Bb4:.5 A4 | C5:2~ - -:2 A4 | G4:2 E4 G4:2 C5 | Bb4:3 - A4 G4 | A4:3~ -:2 A4 | G4:2 Bb4 A4:1.5 E4:.5 C#4 | D4:2 -:4",
    0.225,
)
line(
    "cl",
    8,
    "-:3 F4 A4 D5 | C#5:3 -:3 | -:2 C4 F4:2 A4 | C5:3~ -:3 | - G4 D5 F5:2 E5 | D5:2 C5 A4:2 F4 | E4:3 G4:2 E4 | F4:2~ -:4",
    0.217,
)
for j, (bass, inner, top) in enumerate(
    zip(
        ["D3", "A2", "F3", "C3", "G2", "D3", "A2", "D3"],
        ["F4", "E4", "C4", "E4", "D4", "F4", "C#4", "F4"],
        ["A4", "A4", "A4", "G4", "Bb4", "A4", "E4", "A4"],
    )
):
    b = 8 + j
    put("vc", b, 0, 1.7, bass, 0.48, "pizz")
    put("va", b, 1, 1, inner, 0.28, "pizz")
    put("v2", b, 2, 1, top, 0.29, "pizz")
    if j != 7:
        put("vc", b, 3, 1, key(bass) + 7, 0.39, "pizz")
        put("va", b, 4.5 if j % 2 == 0 else 5, 1, inner, 0.24, "pizz")
line("hp", 15, "-:2 A3 D4 E4 F4", 0.29)
line("vn", 15, "-:4 F4 A4+ | F5:2.5+ E5:.5 D5:2 A4", [0.34, 0.56])

# Concert pitch voicings from bottom to top. Moving middle voices can
# break the chord differently on each beat without moving the bass.
voicings = {
    "d": "D3 A3 D4 F4 A4 D5 F5",
    "d/f": "F3 A3 D4 F4 A4 D5 F5",
    "d/a": "A2 A3 D4 F4 A4 D5 F5",
    "b": "Bb2 F3 Bb3 D4 F4 Bb4 D5",
    "g": "G2 D3 Bb3 D4 G4 Bb4 D5",
    "g/b": "Bb2 D3 G3 D4 G4 Bb4 D5",
    "g/d": "D3 G3 Bb3 D4 G4 Bb4 D5",
    "f": "F3 A3 C4 F4 A4 C5 F5",
    "f/a": "A2 F3 C4 F4 A4 C5 F5",
    "c": "C3 G3 Bb3 E4 G4 C5 E5",
    "c/g": "G2 G3 C4 E4 G4 Bb4 E5",
    "e": "E3 G3 Bb3 D4 G4 Bb4 E5",
    "a": "A2 E3 A3 C#4 E4 G4 C#5",
    "a/c": "C#3 E3 A3 C#4 E4 A4 C#5",
    "as": "A2 E3 A3 D4 E4 G4 D5",
    "eb": "Eb3 G3 Bb3 Eb4 G4 Bb4 Eb5",
    "eb/d": "D3 G3 Bb3 Eb4 G4 Bb4 Eb5",
    "bb/d": "D3 F3 Bb3 D4 F4 Bb4 D5",
    "f7": "F3 A3 C4 Eb4 A4 C5 F5",
    "b/a": "A2 F3 Bb3 D4 F4 Bb4 D5",
    "dim": "C#3 G3 Bb3 E4 G4 Bb4 C#5",
    "dim/d": "D3 Ab3 B3 D4 F4 Ab4 D5",
    "D": "D3 A3 D4 F#4 A4 D5 F#5",
    "D/f": "F#3 A3 D4 F#4 A4 D5 F#5",
    "G": "G2 D3 B3 D4 G4 B4 D5",
    "bm": "B2 F#3 B3 D4 F#4 B4 D5",
    "em": "E3 G3 B3 E4 G4 B4 E5",
    "am": "A2 E3 A3 C4 E4 A4 C5",
}
chords = {k: list(map(key, v.split())) for k, v in voicings.items()}


def current(b, h, p, fast=False):
    # Rolling string figures which cross from viola into second violin.
    c = chords[h]
    if fast:
        cells = (
            (2, 3, 4, 3, 2, 1, 2, 3, 4, 5, 4, 3),
            (2, 3, 4, 5, 4, 3, 4, 3, 2, 3, 2, 1),
            (2, 4, 3, 4, 5, 4, 3, 2, 1, 2, 3, 4),
            (4, 3, 2, 3, 4, 5, 4, 3, 2, 4, 3, 2),
        )
        for i, idx in enumerate(cells[b % 4]):
            # In low inversions take the whole figure one chord step higher.
            pitch = c[idx + int(c[1] < key("G3"))]
            put("v2", b, i / 2, 0.50, pitch, p * (1, 0.72, 0.87, 0.79, 0.96, 0.73)[i % 6])
        for i, idx in enumerate([1, 2, 3, 1, 3, 2]):
            put("va", b, i, 0.84, c[idx], p * (0.98 if i % 3 == 0 else 0.65), "spic")
    else:
        for i, idx in enumerate(
            [[1, 2, 3, 4, 3, 2], [1, 3, 4, 5, 4, 3], [2, 3, 4, 3, 2, 1], [1, 2, 3, 4, 2, 3]][b % 4]
        ):
            put("va", b, i, 1, c[idx], p * [1, 0.85, 0.92, 1.11, 0.96, 0.88][i])
        for i, idx in enumerate([4, 3, 4] if b % 2 == 0 else [3, 4, 5]):
            put("v2", b, [0, 2, 3][i], [2, 1, 3][i], c[idx], p * (0.83 if i != 1 else 0.64))


def roots(b, h, p, drive=False):
    c = chords[h]
    put("cb", b, 0, 5.63, c[0] - 12, 0.51 * p)
    put("vc", b, 0, 2.92 if drive else 3, c[0], p, "accent" if drive else "leg")
    fifth = c[1] if c[1] > c[0] + 3 else c[2]
    put("vc", b, 3, 1.72 if drive else 3, fifth, p * 0.78)
    if drive:
        put("vc", b, 5, 0.79, c[0], p * 0.75, "spic")


def harp(b, h, p):
    c = chords[h]
    for t, idx in enumerate([0, 1, 2, 3, 4, 5, 6]):
        put("hp", b, t * 0.5, 2.15, c[idx], p * (1 - 0.026 * t))


# The main strain. An upbeat A leaps a sixth to F and folds back onto D.
theme = [
    "F5:2.5+ E5:.5 D5:2 A4",
    "Bb4:2 C5 D5:2 E5",
    "F5:3 A5:1.5+ G5:.5 F5",
    "E5:4 D5 C5",
    "Bb4:2 D5 G5:2 F5",
    "E5 D5 C#5 D5:2 A4",
    "G4:2 A4 Bb4 C5 D5",
    "C#5:3+ E5:2 A4",
    "F5:2.5 E5:.5 D5 E5 F5",
    "G5:3 Bb5:2 A5",
    "G5:1.5 F5:.5 E5 G5:2 C5",
    "A5:4 G5 F5",
    "D5:3 F5:2 D5",
    "Bb4:1.5 C5:.5 D5 E5:2 G5",
    "F5:2 E5 C#5:2 A4",
    "D5:5~ -",
]
first = ["d", "b", "f/a", "c/g", "g", "d/f", "e", "a", "d", "g", "c", "f", "b", "e", "a", "d"]
shaping = [0.59, 0.52, 0.61, 0.54, 0.56, 0.51, 0.48, 0.54, 0.64, 0.65, 0.63, 0.66, 0.54, 0.57, 0.56, 0.46]
line("vn", 17, "|".join(theme[1:]), shaping[1:])
for j, h in enumerate(first):
    b = 16 + j
    p = shaping[j]
    if j != 15:
        current(b, h, p * 0.53)
    roots(b, h, p * 0.69)
    if j in (0, 4, 8, 11, 15):
        harp(b, h, p * 0.50)
    if j in (0, 1, 5, 6, 8, 9, 10, 12, 13, 14):
        put("hn", b, 0, 5.9, chords[h][2], p * 0.36)
line(
    "cl",
    16,
    """
 A4:4 F4 A4 | D4:3 F4:2 G4 | A4:5 - | G4:3 C5:2 Bb4 |
 D5:2 C5 Bb4:2 A4 | A4:4 -:2 | Bb4:2 A4 G4:2 E4 | A4:5 -
""",
    0.224,
)
line("fl", 19, "-:3 G5 A5 C6 | Bb5:2 A5 G5:2~ -", 0.235)
line(
    "fl2",
    23,
    "-:3 E5:2 A4 | F5:2.5 E5:.5 D5 E5 F5 | G5:3 Bb5:2 A5 | G5:1.5 F5:.5 E5 G5:2 C5 | A5:4 G5 F5",
    0.223,
)
line(
    "ob",
    24,
    "A4:3 D5:3 | Bb4:2 D5 F5:2 E5 | E5:3 D5:2 C5 | C5:5 - | F5:2 E5 D5:2 C5 | Bb4:3 G4:2 Bb4 | A4:3 G4 E4 C#4 | D4:4 -:2",
    0.236,
)
line("solo", 28, "Bb4:2 A4 F4:3 | G4:3 Bb4:2 D5 | C#5:2 A4 E5:2 C#5 | D5:4 -:2", 0.172)
put("v2", 31, 0, 4, "A4", 0.168)

# The fairy's answer. The last note of the sentence hangs over the change.
line(
    "fl",
    32,
    "- A5 D6 E6:1.5 D6:.5 A5 | F5:2~ G5 A5:2 - | -:2 G5 E5:2 D5 | C#5:3 -:2 A4",
    [0.22, 0.233, 0.20, 0.20],
)
line("cl", 32, "D5:3 A4:3 | Bb4:3 - G4 Bb4 | D5:3~ Bb4 G4 E4 | A4:3~ -:3", 0.16)
for j, h in enumerate(["d", "b", "g", "a"]):
    harp(32 + j, h, [0.23, 0.21, 0.24, 0.30][j])
    put("va", 32 + j, 0, 5.7, chords[h][3], 0.119)
    put("vc", 32 + j, 0, 3, chords[h][0], 0.20, "pizz")
put("gl", 32, 2, 2, "D6", 0.13)
put("gl", 33, 3, 3, "A5", 0.101)

# Hunting calls. The melody in the cellos calls to the violins a bar above.
hunt = ["d", "d/f", "g", "a", "b", "f/a", "g", "a", "d", "c", "b", "a", "g", "e", "dim", "a"]


def drums(b, s, p, beats=(0,)):
    for i, t in enumerate(beats):
        put("ti", b, t, 1.6, s, p * (1 if i == 0 else 0.69))


def strike(b, t, p, crash=False):
    put("bd", b, t, 3, 36, p)
    if crash:
        put("cy", b, t, 3, 49, p * 0.59)


def pedal(b, d, pitch, part, vol, art="leg"):
    put(part, b, 0, d, pitch, vol, art)


for j, h in enumerate(hunt):
    b = j + 36
    v = 0.314 + 0.009 * j
    current(b, h, v, True)
    pedal(b, 5.8, chords[h][0] - 12, "cb", 0.236 + j * 0.006)
    if j > 7:
        c = chords[h]
        for t, idx in ((0, 0), (1, 1), (2, 0), (3, 1), (4.5, 1), (5, 0)):
            put("vc", b, t, 0.50 if t == 4.5 else 0.7, c[idx], v * (1.19 if t % 3 == 0 else 0.77), "spic")
        for t in [0, 3]:
            put("bn", b, t, 1.6, c[0], 0.34, "spic")
    if j in (0, 3, 4, 7, 8, 10, 11, 12, 15):
        drums(
            b, "D3" if j in (0, 4, 8, 10, 12) else "A2", 0.40 + j * 0.014, (0, 4.5) if j in (3, 7, 11) else (0,)
        )
line(
    "vc",
    36,
    """
 F3:2.5 E3:.5 D3:2 A2 | A3:3 D4:2 C4 | Bb3:3 G3:1.5 A3:.5 Bb3 | A3:4 - A2 |
 F3:2.5 E3:.5 D3:2 F3 | A3:2 C4 F4:2 E4 | D4:2 C4 Bb3 A3 G3 | A3:3 E3:2 A2
""",
    [0.55, 0.56, 0.55, 0.48, 0.60, 0.57, 0.63, 0.52],
)
line(
    "vn",
    36,
    """
 -:3 A4:1.5 D5:.5 E5 | F5:3+ A5:2 F5 | D5:2.5 C5:.5 Bb4 D5 G5 | E5:3 C#5:2 E5 |
 D5:3 - D5 E5 | F5:2 A5 C6:2 A5 | Bb5:3 A5 G5 D5 | E5:2 D5 C#5:2 A4
""",
    [0.43, 0.57, 0.56, 0.51, 0.54, 0.59, 0.65, 0.51],
)
line(
    "hn",
    36,
    "D4:3 -:3 | -:3 F4:2 A4 | G4:3 D4:2 Bb3 | C#4:4 -:2 | -:3 Bb3:2 D4 | C4:3 A3:3 | G3:3 Bb3:2 D4 | C#4:4 -:2",
    0.32,
)
line(
    "fl",
    38,
    "-:3 D6:1.5 C6:.5 Bb5 | A5:2 G5 E5:2 - | -:3 F5:1.5 G5:.5 A5 | C6:3~ -:3 | - D6 C6 Bb5 A5 G5 | A5:4 -:2",
    0.255,
)
line(
    "vn",
    44,
    """
 F5:2 E5 D5:2 A5 | G5:2 F5 E5:2 C6 | Bb5:2 A5 F5 D5 F5 | E5:1.5 F5:.5 G5 A5:2 E5 |
 G5:2 F5 D5 G5 Bb5 | A5 G5 F5 E5 D5 Bb4 | C#5 E5 G5 Bb5:1.5 A5:.5 G5 | A5:3+ E5:2 -
""",
    [0.61, 0.64, 0.69, 0.66, 0.69, 0.70, 0.76, 0.69],
)
line(
    "hn",
    44,
    "A3:2 D4 F4:2 D4 | C4:2 E4 G4:2 E4 | D4:3 F4:2 D4 | C#4:3 - A3 C#4 | D4:2 Bb3 G3:2 Bb3 | G3:3 Bb3:2 D4 | E4:2 G4 E4:2 G4 | A4:3 -:3",
    0.40,
)
line(
    "cl",
    44,
    "D5:3 F5:2 D5 | E5:3 C5:2 Bb4 | F4:2 A4 Bb4:2 D5 | C#5:4 -:2 | Bb4:3 D5:2 G5 | F5 E5 D5 Bb4:3 | Bb4:3 G4:3 | A4:4 -:2",
    0.32,
)
line("tr", 48, "-:3 G4:2 D5 | Bb4:3 G4:3 | E4:2 G4 Bb4:2 E5 | C#5:3 -:3", 0.25)
line("fl", 48, "Bb5:3 A5 G5 F5 | E5 G5 Bb5 D6:2 C6 | Bb5 A5 G5 E5 G5 Bb5 | A5:4 -:2", 0.34)
strike(44, 0, 0.38)
strike(50, 3, 0.51)
strike(51, 0, 0.69)

# The clearing. The bass lands on D while an E-flat major chord hangs
# above it. Leave almost a full bar of wind and space for the actual roar.
pedal(52, 11, "D2", "cb", 0.23)
pedal(52, 10, "D3", "vc", 0.165, "trem")
pedal(52, 9, "Bb3", "va", 0.13, "trem")
line("hn", 52, "-:2 Eb4:4 | D4:3 - C#4:2 | D4:4 -:2", 0.26)
line("bn", 52, "-:2 Eb3:4 | D3:3 - C#3:2 | D3:5 -", 0.224)
line("cl", 54, "-:3 A3 D4 Eb4 | D4:3 Bb3:2 G3 | Ab3:4 -:2", [0.112, 0.136, 0.165])
line("fl2", 53, "-:3 A4 Bb4 Eb5 | D5:3 -:3", 0.123)
put("roll", 52, 0, 2, 49, 0.18)
for b in [54, 55, 56, 57]:
    pedal(b, 5.87, "D2", "cb", 0.16 + 0.019 * (b - 54))
    pedal(b, 5.65, ["F3", "G3", "Ab3", "G3"][b - 54], "vc", 0.16 + 0.028 * (b - 54), "trem")
    pedal(b, 5.86, ["A3", "Bb3", "B3", "Bb3"][b - 54], "va", 0.123 + 0.028 * (b - 54), "trem")
    if b != 56:
        drums(b, "D3", 0.18 + 0.04 * (b - 54), (0,))
line("tb", 55, "-:3 Eb3:3 | D3:3 -:2 C#3 | D3:3 -:3", [0.20, 0.26, 0.32])
line("v2", 55, "-:3 Eb5:3 | D5:4 F5:2 | Eb5:3 D5:2 -", [0.118, 0.19, 0.22], "trem")
put("bd", 57, 3, 2, 36, 0.41)
put("cb", 58, 0, 4, "D2", 0.079)
put("roll", 59, 0, 6, 49, 0.31)
for i in range(9):
    put("ti", 59, 1.5 + 0.5 * i, 0.65, "A2", 0.045 + 0.036 * i)
    if i > 3:
        put("vc", 59, 1.5 + 0.5 * i, 0.45, "A2", 0.22 + i * 0.02, "spic")
line("hn", 59, "-:3 A3:2 Eb4", 0.37)

# Three heads. Each pair of bars has three heavy accents against two.
monster = ["d", "eb/d", "dim/d", "d", "b", "g", "dim", "a"]
strike(60, 0, 0.93, True)
line(
    "hn",
    60,
    """
 D4:2+ A3:2 D4:2 | Eb4:3+ D4:2 C4 | B3:2 Ab3:2 F3:2 | A3:3 D4:2 - |
 F4:2+ D4:2 Bb3:2 | G3:2 D4 Eb4:2 D4 | C#4:2 E4:2 G4:2 | A4:4~ -:2
""",
    [0.77, 0.80, 0.65, 0.72, 0.78, 0.72, 0.71, 0.78],
    "accent",
)
line(
    "tb",
    60,
    "D3:4 - D3 | Eb3:3 D3:2 C3 | B2:2 Ab2:2 F2:2 | A2:2 - D3:2 - | Bb2:2 F3:2 D3:2 | G2:3 D3:3 | C#3:3 E3:3 | A2:4 -:2",
    0.45,
    "accent",
)
line(
    "vn",
    60,
    """
 -:3 A5 D6:1.5 A5:.5 | Bb5:3 G5:2 Eb5 | F5 D5 B4 Ab4 B4 D5 | F5:2 E5 D5:3 |
 D5 F5 Bb5 D6:2 C6 | Bb5:2 A5 G5:2 Bb5 | G5 E5 C#5 Bb4 G4 E4 | A4 C#5 E5 A5:2 -
""",
    [0.52, 0.57, 0.54, 0.50, 0.62, 0.61, 0.59, 0.62],
)
line(
    "tr",
    62,
    "F4:2 - Ab4:2 - | A4:4 -:2 | -:2 Bb4:2 F4:2 | G4:4 -:2 | E4:2 G4:2 Bb4:2 | A4:4 -:2",
    0.31,
    "accent",
)
for j, h in enumerate(monster):
    b = 60 + j
    c = chords[h]
    pedal(b, 5.5, c[0] - 12, "cb", 0.40)
    pedal(b, 5.5, c[4], "v2", 0.275, "trem")
    pedal(b, 5.5, c[2], "bn", 0.27)
    for i in range(12):
        idx = (i + 2 * j) % 4
        put("va", b, 0.5 * i, 0.44, c[[2, 3, 4, 3][idx]], 0.44 if idx == 0 else 0.30, "spic")
    for k in range(3):
        put("vc", b, k * 2, 1.2, c[0], 0.61, "accent")
        put("vc", b, k * 2 + 1.5, 0.44, c[1], 0.35, "spic")
    drums(b, "D3" if j < 4 else "A2" if j > 5 else "G2", 0.67, [0, 2, 4] if j % 2 == 0 else [0, 3])
    if j in (2, 4, 7):
        strike(b, 0, 0.69)
    if j in (1, 3, 5):
        for i in range(6):
            put("fl", b, 3 + i * 0.5, 0.5, c[[3, 4, 5, 6, 5, 4][i]] + 12, 0.23 + i * 0.024)

# The swordsman's tune in the horns and woodwinds, above heavy low parts.
line("hn", 68, "|".join(theme[:8]), [0.61, 0.56, 0.59, 0.63, 0.57, 0.59, 0.61, 0.68], octave=-1)
line("ob", 68, "|".join(theme[:8]), 0.35)
line(
    "vn",
    68,
    """
 A5:4 F5 D5 | F5:1.5 G5:.5 A5 Bb5:2 C6 | C6:3 F5:2 A5 | G5:2 E5 C5:3 |
 D5 G5 Bb5 D6:2 C6 | A5:2 F5 E5 F5 A5 | G5 Bb5 G5 E5 D5 Bb4 | A4 E5 G5 A5:3
""",
    [0.52, 0.50, 0.55, 0.45, 0.56, 0.54, 0.57, 0.59],
)
line(
    "tb",
    68,
    "D3:3 - D3 A2 | Bb2:4 -:2 | A2:3 C3:2 F3 | E3:4 -:2 | G2:3 D3:3 | F3:3 A2:2 - | E3:2 G3:2 Bb3:2 | A3:3 A2:2 -",
    0.37,
)
for j, h in enumerate(first[:8]):
    b = 68 + j
    current(b, h, 0.41, True)
    roots(b, h, 0.59, True)
    drums(b, "A2" if j % 2 else "D3", 0.54, (0, 3, 5) if j in (3, 7) else (0,))
    if j in (0, 4):
        strike(b, 0, 0.78, j == 0)
    if j in (0, 2, 4, 6):
        harp(b, h, 0.42)

# Stretto. Contrary-motion sixteenths turn into a staircase of brass
# chords. Let the last dominant ring clear before the major-mode answer.
climb = ["d", "eb/d", "g/b", "dim", "b", "g/d", "as", "a"]
line(
    "vn",
    76,
    """
 D5:.5 E5:.5 F5:.5 G5:.5 A5:.5 Bb5:.5 A5:2 F5 |
 Eb5:.5 F5:.5 G5:.5 A5:.5 Bb5:.5 C6:.5 Bb5:2 G5 |
 G5:.5 A5:.5 Bb5:.5 C6:.5 D6:.5 Eb6:.5 D6:2 Bb5 |
 C#6:2 Bb5:2 G5:2 |
 F5:2 D6:2 Bb5:2 | G5:2 Bb5:2 D6:2 |
 E6 D6 A5 E6 D6 A5 | C#6:3+ -:2 A4
""",
    [0.65, 0.63, 0.64, 0.74, 0.72, 0.75, 0.78, 0.69],
)
line(
    "fl",
    76,
    "-:3 A5:2 F5 | G5 Bb5 Eb6 D6 C6 Bb5 | D6:2 C6 Bb5 G5 Bb5 | E6:2 C#6:2 Bb5:2 | D6:2 F6:2 D6:2 | Bb5:2 D6:2 G6:2 | A6 G6 E6 A6 G6 E6 | E6:3 -:3",
    0.35,
)
line(
    "hn",
    76,
    "D4:2 A3:2 D4:2 | Eb4:3 D4:2 C4 | Bb3:3 D4:2 G4 | E4:2 G4:2 Bb4:2 | Bb3:2 D4:2 F4:2 | D4:2 G4:2 Bb4:2 | A4:3 G4:3 | E4:3 -:2 A3",
    0.62,
    "accent",
)
line(
    "tr",
    76,
    "-:3 D5:3 | Eb5:3 D5:2 C5 | Bb4:3 - D5 G5 | E5:2 C#5:2 Bb4:2 | D5:2 F5:2 D5:2 | D5:2 G5:2 F5:2 | E5:3 D5:3 | C#5:3 -:3",
    0.50,
    "accent",
)
line(
    "tb",
    76,
    "D3:2 D3:2 A2:2 | Eb3:3 D3:2 C3 | Bb2:3 D3:3 | C#3:2 E3:2 G3:2 | F3:2 Bb2:2 D3:2 | G3:2 Bb2:2 D3:2 | A2:2 A2:2 A2:2 | A2:3 -:3",
    0.55,
    "accent",
)
for j, h in enumerate(climb):
    b = 76 + j
    c = chords[h]
    strike(b, 0, 0.70 + j * 0.043, j in (0, 4))
    if j < 7:
        current(b, h, 0.466, True)
        pedal(b, 5.9, c[0] - 12, "cb", 0.45)
    else:
        pedal(b, 3, "C#5", "v2", 0.59)
        pedal(b, 3, "A3", "va", 0.57)
        pedal(b, 3, "A1", "cb", 0.51)
    for t in [0, 2, 4] if j < 7 else [0]:
        put("vc", b, t, 1.58, c[0], 0.73, "accent")
        put("bn", b, t, 1.25, c[1], 0.46, "accent")
    drums(b, "D3" if j in (0, 1, 4, 5) else "A2", 0.80, (0, 2, 4) if j < 7 else (0,))
put("roll", 81, 1, 9, 49, 0.44)
for i in range(6):
    if i != 2:  # beat four is already in the three-accent pattern
        put("ti", 82, 3 + i * 0.5, 0.5, "A2", 0.20 + i * 0.081)

# The same intervals in sunlight, beginning with a raised third.
release = ["D", "G", "D/f", "a", "bm", "G", "em", "as"]
strike(84, 0, 0.62, True)
line(
    "vn",
    84,
    """
 F#5:2.5+ E5:.5 D5:2 A4 | B4:2 C#5 D5:2 E5 | F#5:3 A5:1.5 G5:.5 F#5 |
 E5:4 - A4 | D5:2.5 C#5:.5 B4:2 F#4 | G4:3 B4:2 D5 |
 E5:3 G5:1.5 F#5:.5 E5 | D5:3 C#5:2 A4
""",
    [0.71, 0.62, 0.64, 0.54, 0.48, 0.48, 0.50, 0.46],
)
line(
    "hn",
    84,
    "F#4:2.5 E4:.5 D4:2 A3 | B3:2 C#4 D4:2 E4 | F#4:3 A4:1.5 G4:.5 F#4 | E4:4 -:2",
    [0.45, 0.39, 0.42, 0.36],
)
line("hn2", 84, "A3:3 F#3:2 D3 | G3:3 B3:3 | D4:4 C#4 B3 | A3:4 -:2", 0.284)
line(
    "cl",
    84,
    "D5:4 A4 F#4 | G4:3 B4:2 A4 | A4:2 D5 F#5:3 | C#5:2 B4 A4 G4 E4 | F#4:2 A4 B4:3 | D5:2 C#5 B4:3 | G4 A4 B4 B4:2 G4 | A4:4 -:2",
    0.26,
)
line(
    "fl",
    85,
    "-:3 D6:2 C#6 | A5:4 F#5 D5 | E5:3~ -:3 | -:3 F#5 B5 A5 | G5:2 F#5 D5:3 | B4:2 D5 E5:2 G5 | F5:1.5 E5:.5 D5 E5:2 -",
    0.215,
)
for j, h in enumerate(release):
    b = 84 + j
    roots(b, h, 0.46 - 0.023 * j)
    if j < 4:
        current(b, h, 0.265)
    else:
        c = chords[h]
        pedal(b, 5.9, c[3], "va", 0.185)
        pedal(b, 5.95, c[4], "v2", 0.195)
    harp(b, h, 0.405 - 0.025 * j)
put("gl", 84, 0, 2, "D6", 0.18)
put("gl", 88, 0, 1, "F#5", 0.12)
put("gl", 91, 0, 1, "E6", 0.10)

# A last surge. The reprise is meant to cadence in D minor. The fatal
# blow gets there first, on the wrong bass note.
line(
    "vn",
    92,
    "|".join(theme[:7] + ["C#5:2 E5 A5:1.5 G5:.5 E5"]),
    [0.51, 0.51, 0.54, 0.54, 0.58, 0.61, 0.65, 0.72],
)
line(
    "cl",
    92,
    "-:3 D5:2 A4 | F5:2.5 E5:.5 D5:2 C5 | A4:2 C5 F5:3 | E5:3 - G4 C5 | Bb4:2 A4 G4:2 D4 | A4:4 -:2",
    0.225,
)
line(
    "vc",
    92,
    "D3:3 F3:2 A3 | Bb3:3 F3:2 D3 | F3:2 C4 A3:2 F3 | C3 G3 C4 E4:2 C4 | Bb3 D4 Bb3 G3:2 D3 | F3 A3 C#4 D4:3 | G3:2 Bb3 D4:2 E4 | E3:2 G3 C#4:2 E4",
    0.41,
)
line(
    "fl",
    94,
    "A5:2 G5 F5 D5 A5 | G5:3 E5 F5 G5 | D6:3 Bb5 G5 D5 | C#5:2 E5 F5:2 A5 | Bb5:3 D6:2 Bb5 | A5:2 G5 E5 A5 C#6",
    0.26,
)
for j, h in enumerate(first[:8]):
    b = 92 + j
    current(b, h, 0.26 + 0.017 * j, fast=j >= 2)
    pedal(b, 5.9, chords[h][0] - 12, "cb", 0.34)
    if j >= 3:
        pedal(b, 5.6, chords[h][2], "hn", 0.22 + j * 0.034)
        drums(b, "A2", 0.53, (0, 3, 5) if j == 7 else (0, 3))
    if j > 5:
        pedal(b, 5.7, chords[h][1], "tb", 0.41)
        strike(b, 0, 0.63)
for part, n in zip(
    ["cb", "vc", "va", "v2", "vn", "tb", "hn", "tr"], ["Eb2", "Eb3", "Bb3", "G4", "D5", "A2", "D4", "Bb4"]
):
    put(part, 100, 0, 0.86, n, 0.68, "accent")
strike(100, 0, 1, True)
drums(100, "D3", 0.99)

# Leave the body in silence. The cello retraces the melody two octaves
# lower. Longer breaths cut into each bar as the figure recedes.
line(
    "vc",
    101,
    """
 -:2 A2:2.5 -:.5 A2~ | F3:2.5 E3:.5 D3:2 A2 |
 Bb2:2 C3 D3:2 - | F3:2~ - A3:2.5 G3:.5 | E3:3 D3:2 - |
 Bb2:2 - A2:2 - | D2:4~ -:2
""",
    [0.20, 0.35, 0.292, 0.257, 0.218, 0.181, 0.154],
)
put("cb", 101, 0, 7, "D2", 0.067)
put("va", 104, 3, 5, "A3", 0.056, "trem")
# No new introduction. The flutes pick up the cello's last D.
line("fl2", 108, "-:3 D5:2 E5 | F5:2 E5 D5:2 - | -:3 A4 Bb4 D5 | A4:4~ -:2", [0.135, 0.163, 0.136, 0.102])
line("fl", 108, "-:6 | -:2 A4 D5 F5 A5 | G5:1.5 F5:.5 E5 D5:2 E5 | D5:4~ -:2", [0.14, 0.16, 0.19, 0.147])
line("hp", 108, "D3:2 A3 D4:3 | -:2 F4 A4:2 - | G3:2 D4 Bb4:2 - | D3:2 A3 D4:2 -", [0.126, 0.118, 0.135, 0.126])
