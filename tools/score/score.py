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
# The two dotted-quarter beats are conducted separately. Leave time on
# arrivals and let the answering figures borrow it back. Bars are zero-based.
# fmt: off
pulses = [
    (46, 56), (58, 64), (50, 71), (52, 58), (55, 50), (56, 69), (64, 76), (46, 54),  # reeds
    (77, 86), (69, 89), (79, 84), (66, 75), (81, 89), (84, 76), (78, 67), (58, 73),  # merchant
    (67, 81), (84, 87), (80, 72), (75, 90), (82, 84), (89, 81), (84, 92), (71, 78),  # first wave
    (74, 89), (85, 76), (92, 94), (70, 82), (78, 86), (89, 93), (82, 68), (58, 52),
    (54, 72), (63, 53), (58, 66), (56, 89),  # healing
    (90, 96), (87, 94), (94, 99), (86, 83), (92, 99), (98, 102), (99, 102), (91, 88),  # hunt
    (95, 101), (99, 103), (98, 104), (107, 94), (99, 105), (107, 109), (109, 104), (80, 64),
    (56, 65), (58, 62), (58, 55), (54, 63), (48, 56), (47, 42), (43, 46), (57, 79),  # the clearing
    (85, 99), (82, 102), (98, 103), (92, 90), (96, 101), (98, 103), (104, 110), (96, 80),
    (90, 104), (103, 106), (97, 100), (93, 104), (102, 106), (106, 109), (110, 113), (94, 90),
    (109, 103), (111, 107), (116, 110), (103, 106), (102, 106), (106, 111), (116, 108), (71, 67),
    (54, 70), (75, 79), (74, 63), (58, 69), (66, 73), (74, 79), (71, 64), (61, 60),  # victory
    (79, 88), (89, 94), (89, 93), (91, 97), (98, 100), (102, 104), (106, 108), (109, 114),
    (47, 42),  # fatal blow
    (46, 54), (43, 60), (62, 54), (48, 41), (56, 49), (50, 43), (36, 46),  # dragged away
    (46, 58), (54, 65), (61, 55), (42, 35),
]
# A small number of local agogic accents and pickups within a beat.
# Each entry stretches the indicated span in eighth notes by a time ratio.
inflections = {
    0: [(3, 4.5, 1.24), (4.5, 5, .65)], 3: [(0, 2.5, 1.15), (2.5, 3, .70)],
    6: [(3, 5, .81), (5, 6, 1.31)], 7: [(4, 6, 1.28)],
    8: [(0, 1.5, 1.11), (1.5, 2, .61)], 12: [(0, 1.5, 1.1), (1.5, 2, .72)],
    15: [(2, 4, 1.14), (4, 6, .8)],
    16: [(0, 2.5, 1.15), (2.5, 3, .68)], 18: [(3, 4.5, 1.17), (4.5, 6, .82)],
    23: [(3, 5, 1.12), (5, 6, .77)], 25: [(3, 5, 1.14), (5, 6, .79)],
    27: [(0, 2, 1.18), (4, 6, .8)], 30: [(3, 5, 1.12), (5, 6, 1.32)],
    32: [(1, 2, .77), (2, 3, 1.34), (4.5, 6, .76)], 35: [(5, 6, .79)],
    51: [(4, 6, 1.3)], 57: [(3, 4, 1.27)], 58: [(4, 6, 1.24)],
    59: [(0, 2, 1.2), (4, 6, .84)], 60: [(0, 2, 1.14), (2, 4, .86)],
    67: [(4, 6, 1.24)], 75: [(4, 6, 1.18)], 83: [(0, 3, 1.26), (3, 5, 1.34), (5, 6, .76)],
    84: [(0, 2.5, 1.2), (2.5, 3, .7)], 86: [(3, 4.5, 1.25), (4.5, 6, .76)],
    91: [(3, 5, 1.2), (5, 6, .74)], 100: [(1, 6, 1.11)],
    101: [(2, 4, 1.19), (5, 6, .67)], 102: [(0, 2.5, 1.21), (2.5, 3, .61)],
    104: [(3, 5.5, 1.15), (5.5, 6, .62)], 106: [(1, 3, 1.24)],
    110: [(0, 1.5, 1.17), (1.5, 2, .7)], 111: [(4, 6, .68)],
}
# fmt: on
tempo = [downbeat for downbeat, _ in pulses]


def times():
    lengths = []
    for b, pair in enumerate(pulses):
        for step in range(12):
            duration = 10 / pair[step // 6]
            for start, stop, stretch in inflections.get(b, ()):
                if start <= step / 2 < stop:
                    duration *= stretch
            lengths.append(duration)
    return [0, *accumulate(lengths)]


grid = times()


def seconds(t, timeline=grid):
    i = min(int(t * 2), len(timeline) - 2)
    return timeline[i] + (t * 2 - i) * (timeline[i + 1] - timeline[i])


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
    # How far it climbs into its pitch, how far it sags and how much it shakes, in semitones.
    slide: tuple = ()

    @property
    def played_length(self):
        """Sounding length before release, in eighths, shared with the MIDI."""
        if self.art == "stacc":
            return min(self.length * 0.36, 0.63)
        if self.art == "portato":
            return self.length * 0.67
        if self.art == "spic":
            return min(self.length * 0.55, 0.91)
        if self.art == "pizz":
            return min(self.length * 0.61, 1.34)
        return self.length * {"leg": 0.99, "ten": 1, "trem": 0.97, "accent": 0.63, "lift": 0.71}[self.art]


notes = []


def put(part, b, t, d, n, p, art="leg"):
    if n is None or n == "-":
        return
    assert d > 0 and p > 0
    notes.append(Note(part, b * 6 + t, d, key(n), p, art))


def phrase(part, b, melody, p, art="leg", octave=0):
    """Bar separator |, duration in eighths, optional articulation and +/~ dynamics."""
    marks = {"!": "stacc", "=": "portato", "_": "ten", ",": "lift", "^": "accent"}
    for j, bar in enumerate(melody.split("|")):
        a = 0
        vol = p[j] if isinstance(p, list) else p
        for s in bar.split():
            accent = 1.13 ** (s.count("+") - s.count("~"))
            token = s.rstrip("+~")
            stroke = marks.get(token[-1], art)
            pitch, _, duration = token.rstrip("".join(marks)).partition(":")
            d = float(duration or "1")
            if pitch != "-":
                yield Note(part, (b + j) * 6 + a, d, key(pitch) + octave * 12, vol * accent, stroke)
            a += d
        assert a == 6, (part, b + j, bar, a)


def line(part, b, melody, p, art="leg", octave=0):
    notes.extend(phrase(part, b, melody, p, art, octave))


# The falling turn F-E-D and the leap from A to F belong to the swordsman.
# The reeds exchange fragments across the rests. Their last two notes
# become the anacrusis to the first long violin phrase.
line(
    "fl",
    0,
    """
 -:2 A4! D5:1.5_ E5:.5 F5, | E5:2 D5, C5:1.5 A4:.5 G4! |
 A4:1.5, -:2.5 D5:.5 E5:.5 F5:.5 G5:.5 | F5:2.5_ G5:.5 A5:2_ G5, |
 F5:1.5 E5:.5 D5:2, -:2 | -:3 A4! Bb4! D5 |
 F5:1.5_ E5:.5 D5 E5:.5 D5:.5 C#5:.5 Bb4:.5 A4 | D5:3.5~ -:2.5
""",
    [0.24, 0.23, 0.18, 0.31, 0.22, 0.21, 0.28, 0.16],
)
line(
    "fl2",
    0,
    """
 -:6 | -:2 A4! D5 F5:.5 G5:.5 E5, | D5:1.5 A4:.5 F4 G4:2 A4, |
 Bb4:2_ A4 F4:2, - | - D5:1.5 C5:.5 Bb4 A4:.5 G4:.5 F4, |
 G4:3 D5:2_ C5 | Bb4:2 A4 G4:2 E4 | F4:2, -:4
""",
    [0.18, 0.15, 0.21, 0.20, 0.22, 0.22, 0.18, 0.14],
)
line(
    "cl",
    2,
    "Bb3:3_ -:2 C4 | D4:3 C4:2, - | -:3 F4:1.5 E4:.5 D4 | Bb3:3_ B3:2, - | -:2 E4:.5 F4:.5 G4:.5 E4:.5 C#4:2, | D4:3~ -:3",
    0.143,
)
line("hp", 0, "D3:2 A3 D4:2 - | -:3 A3 E4 A4 | Bb2:3 F3:2 D4 | -:6", 0.169)
line("hp", 4, "G2:3 D3:1.5 G3:.5 Bb3 | -:6 | A2:2 E3 C#4 E4 G4 | D3:2 -:4", 0.17)
line("vc", 2, "Bb2:5 - | A2:5, - | G2:6 | G2:2.5 A2:.5 Bb2:2 G#2 | A2:4, -:2 | D3:2~ -:4", 0.144)
line("va", 4, "-:3 D4:3 | F4:2 E4 D4:3 | E4:3 C#4:2, - | D4:3~ -:3", 0.124)

# The merchant. Slurred pairs against an offbeat village dance, interrupted
# by a bassoon holding its breath two beats longer than expected.
line(
    "bn",
    8,
    """
 D3:1.5^ A2:.5! D3! F3:2_ E3! | D3! -:2 A2! D3:.5 E3:.5 F3! |
 F3:1.5^ C3:.5! F3! A3 G3! F3! | E3:3.5_ -:.5 C3! - |
 G3:1.5^ D3:.5! G3! Bb3:2 A3! | F3:2 A3! D4:2_ C4, |
 Bb3:1.5 G3:.5 E3! E3:2 C#3, | D3! -:5
""",
    [0.34, 0.278, 0.35, 0.299, 0.34, 0.31, 0.278, 0.28],
)
line(
    "ob",
    9,
    """
 -:3 A4:1.5_ Bb4:.5 A4! | C5:2~ -:3 A4! | G4:1.5 E4:.5 G4! -:2 C5 |
 Bb4:2.5 A4:.5 G4, -:2 | -:3 A4! C5! F5! |
 E5:2_ D5 C#5:.5 B4:.5 A4, - | D4:2, -:4
""",
    0.211,
)
line(
    "cl",
    8,
    """
 -:3 F4! A4! D5! | C#5:2.5_ -:3.5 | -:2 C4! F4:2 A4! | C5:1.5 Bb4:.5 A4:.5 G4:.5 -:3 |
 - G4! D5! F5:2 E5 | D5:2 C5 A4:2, - | -:2 Bb4 A4:1.5 G4:.5 E4 | F4:1.5~ -:4.5
""",
    0.215,
)
for j, (bass, inner, top) in enumerate(
    zip(
        ["D3", "A2", "F3", "C3", "G2", "D3", "A2", "D3"],
        ["F4", "E4", "C4", "E4", "D4", "F4", "C#4", "F4"],
        ["A4", "A4", "A4", "G4", "Bb4", "A4", "E4", "A4"],
    )
):
    b = 8 + j
    put("vc", b, 0, 1.5, bass, 0.44, "pizz")
    if j != 7:
        put("va", b, 1, 1, inner, 0.27, "pizz")
        put("v2", b, 2, 1, top, 0.28, "pizz")
    if j in (0, 2, 4, 5):
        put("vc", b, 3, 1, key(bass) + 7, 0.32, "pizz")
        put("va", b, 4.5 if j % 2 == 0 else 5, 1, inner, 0.224, "pizz")
line("vc", 15, "-:2 D3 E3:.5 F3:.5 G3:.5 A3:.5 Bb3:.5 C#4:.5", 0.248)
line("vn", 15, "-:4 F4, A4+", 0.34)


# Chord tones for the quick inner string figuration.
voicings = {
    "d": "D3 A3 D4 F4 A4 D5 F5",
    "d/f": "F3 A3 D4 F4 A4 D5 F5",
    "b": "Bb2 F3 Bb3 D4 F4 Bb4 D5",
    "g": "G2 D3 Bb3 D4 G4 Bb4 D5",
    "g/b": "Bb2 D3 G3 D4 G4 Bb4 D5",
    "g/d": "D3 G3 Bb3 D4 G4 Bb4 D5",
    "f/a": "A2 F3 C4 F4 A4 C5 F5",
    "c": "C3 G3 Bb3 E4 G4 C5 E5",
    "c/g": "G2 G3 C4 E4 G4 Bb4 E5",
    "e": "E3 G3 Bb3 D4 G4 Bb4 E5",
    "a": "A2 E3 A3 C#4 E4 G4 C#5",
    "as": "A2 E3 A3 D4 E4 G4 D5",
    "eb/d": "D3 G3 Bb3 Eb4 G4 Bb4 Eb5",
    "dim": "C#3 G3 Bb3 E4 G4 Bb4 C#5",
}
chords = {k: list(map(key, v.split())) for k, v in voicings.items()}


def current(b, h, p, viola_bow="stacc"):
    # Six bows to a group. Sometimes the answering half bars are left to
    # the woodwinds. The last note of each slur lifts clear of the next.
    c = chords[h]
    cells = (
        (2, 3, 4, 3, 2, 1, 2, 3, 4, 5, 4, 3),
        (2, 3, 4, 5, 4, 3, 4, 3, 2, 3, 2, 1),
        (2, 4, 3, 4, 5, 4, 3, 2, 1, 2, 3, 4),
        (4, 3, 2, 3, 2, 1, 3, 4, 5, 4, 3, 2),
    )
    for i, idx in enumerate(cells[b % 4]):
        if (b in (44, 45, 72, 79) and i >= 6) or (b in (47, 71, 94) and i < 6):
            continue
        pitch = c[idx + int(c[1] < key("G3"))]
        art = "lift" if i % 6 == 5 else "leg"
        put("v2", b, i / 2, 0.5, pitch, p * (1, 0.80, 0.84, 0.93, 0.72, 0.58)[i % 6], art)
    for i in (1, 2, 4) if b % 2 else (1, 4, 5):
        put("va", b, i, 1, c[1 if i in (1, 4) else 2], p * 0.84, viola_bow)


# First strain. The melody takes its time over a descending bass. Its
# answering phrase slips past the expected D minor cadence into B flat.
theme = [
    "F5:2.5_+ E5:.5 D5:1.5, -:.5 A4",
    "Bb4:1.5 C5:.5 D5:3_ E5,",
    "F5:3 A5:1.5_+ G5:.5 F5,",
    "E5:4_ D5:.5 C5:.5 Bb4,",
    "Bb4:2 D5! G5:2_ F5",
    "E5:.5 D5:.5 C#5! - D5:2 A4,",
    "G4:2 A4:.5 Bb4:.5 C5:.5 D5:.5 E5, -",
    "C#5:3_+ E5:1.5, -:.5 A4",
    "F5:2.5_ E5:.5 D5 E5! F5!",
    "G5:3 Bb5:2_ A5,",
    "G5:1.5 F5:.5 E5, -:.5 G5:1.5 C5",
    "A5:4_+ G5:.5 F5:.5 Eb5",
    "D5:3_ F5:1.5 D5:.5 Bb4,",
    "Bb4:1.5 C5:.5 D5 E5:1.5, -:.5 G5",
    "F5:1.5 E5:.5 D5 C#5:2_ A4,",
    "D5:4_~ -:2",
]
shaping = [0.55, 0.48, 0.57, 0.48, 0.53, 0.47, 0.45, 0.48, 0.57, 0.62, 0.57, 0.65, 0.55, 0.52, 0.49, 0.34]
line("vn", 16, "|".join(theme), shaping)
line(
    "vc",
    16,
    """
 D4:3_ C4:2 Bb3 | G3:1.5 A3:.5 Bb3 D4:2 C4, | F3:2 G3 A3:1.5 G3:.5 F3 |
 E3:2 G3 C4:2, - | -:2 Bb3 A3:2 G3 | F#3:2 E3 F#3:2 D3 |
 E3:3 G3:2, - | A3:2 G3 F3:.5 E3:.5 C#3, - |
 D3:2 F3 Bb3:2 A3 | Bb3:1.5 A3:.5 G3 D4:2, - | - G3! Bb3! C4:2 E4 |
 F4:3_ C4:1.5 Bb3:.5 A3 | Bb3:4_ A3 G3 | G#3:2 B3 D4:2, - |
 A3:2 G3 E3:1.5, -:1.5 | D3:3~ -:3
""",
    [0.32, 0.31, 0.28, 0.29, 0.29, 0.34, 0.31, 0.266, 0.37, 0.38, 0.36, 0.40, 0.36, 0.33, 0.27, 0.183],
)
line(
    "cb",
    16,
    """
 D2:3, C2:2, - | Bb1:3, -:3 | A1:4, -:2 | C2:4, -:2 |
 G2:3, -:3 | F#2:3, -:3 | E2:3, -:3 | A1:4, -:2 |
 Bb1:3, -:3 | G2:3, -:3 | C2:3, E2:2, - | F2:3, -:3 |
 Bb1:3, -:3 | E2:3, -:3 | A1:4, -:2 | D2:3, -:3
""",
    0.205,
)
# Offbeat slurs and pizzicato leave the lower half of the tune exposed.
line(
    "va",
    16,
    """
 - A3 D4 F4 E4 D4, | - G3 Bb3 D4:2, - | - F3 A3 C4 F4 A3, | -:2 G3 C4 E4 G4, |
 - G3 Bb3 D4:2, - | - A3! D4! - C4! A3! | - G3! Bb3! - E4! G4! | - A3 E4 G4:1.5, -:1.5 |
 - F3 Bb3 D4 F4 A4, | - Bb3 D4 G4 F4 D4, | - C4 E4 G4, - G3 |
 A3:3_ C4 Bb3 A3 | F3 Bb3 D4, - D4 F4 | B3:2, - - D4! B3! |
 - A3 D4 E4:2, - | F3:3~ -:3
""",
    0.225,
)
line(
    "v2",
    16,
    """
 A4:3_ G4:2 F4, | D4:2, - - F4! G4! | A4:3_ C5:1.5 Bb4:.5 A4 |
 G4:3_ G4:2, - | D4:2, - Bb4:2 A4 | G4 F#4! - A4:2 F#4, |
 E4:2, G4! - Bb4! G4! | A4:2 G4 E4:1.5, -:1.5 |
 D5:2.5 C5:.5 Bb4:2, - | D5:3_ G5:2 F5 | E5:2 C5, - Bb4 G4 |
 F4:2 G4 A4:3 | Bb4:2 A4 Bb4:2, - | B4:2, - E4:2 G#4, |
 A4:3 G4:1.5, -:1.5 | A4:2, -:4
""",
    0.221,
)
line(
    "cl",
    16,
    "-:3 A4:1.5 F4:.5 D4 | G4:3, -:3 | -:6 | C5:2 Bb4 A4:2 G4 | G4:2, - -:2 D4 | D4:3~ -:3 | -:3 Bb4:.5 C5:.5 D5:.5 E5:.5 F5, | E5:3~ -:3",
    0.193,
)
line("hn", 18, "C4:3, -:3 | -:6 | Bb3:3, -:3 | A3:3~ -:3", 0.187)
line("hn", 24, "F4:3, -:3 | G4:3_ D4:2, - | C4:3 Bb3:3 | C4:4_ -:2 | D4:3, -:3", 0.252)
line(
    "ob",
    24,
    """
 -:3 F4! G4! A4! | Bb4:2 A4 G4:2, - | Bb4:3 C5:2, - | C5:4 -:2 |
 - F4 A4 Bb4:2 F4 | E4:3 G#4:2 B4 | A4:1.5 Bb4:.5 A4 G4 E4, - | D4:3~ -:3
""",
    0.19,
)
line("fl", 25, "-:3 Bb5:2_ A5, | G5:1.5 F5:.5 E5, -:2 C5 | A5:4_ G5! F5! | F5:2, -:4", 0.20)
line("solo", 28, "F5:2 Eb5 D5:2 Bb4 | B4:3~ -:3 | -:3 G4 E4, - | F4:2, -:4", 0.155)

# Healing. The oboe's D gives way to an unaccompanied flute and a distant echo.
line(
    "fl",
    32,
    "- A5! D6:1.5_ E6:.5 D6:.5 C6:.5 A5, | F5:2~ G5! A5:2, - | -:2 G5 E5:2 D5 | C#5:2_ -:3 A4!",
    [0.213, 0.196, 0.186, 0.175],
)
line("cl", 32, "-:3 D5:2 A4 | Bb4:3, - G4! Bb4! | D5:3_~ Bb4 G4 E4 | A4:2, -:4", 0.157)
line("hp", 32, "-:2 D4:.5 F4:.5 A4:.5 D5:.5 F5, - | Bb3:2 F4 D5:2, - | -:3 G3 D4 Bb4 | A3:2, -:4", 0.151)
line("va", 33, "D4:4, -:2 | Bb3:4 -:2 | C#4:2, -:4", 0.113)
put("gl", 32, 2, 2, "D6", 0.085)


# In the Hunt, = marks a softly separated portato bow.
# A scherzo. The opening leap passes between the cellos and the first
# violins. The middle parts dart in and out of the gaps between calls.
def drums(b, pitch, p, beats=(0,)):
    for i, t in enumerate(beats):
        put("ti", b, t, 1.5, pitch, p * (1 if i == 0 else 0.59))


def pedal(b, d, pitch, part, vol, art="leg"):
    put(part, b, 0, d, pitch, vol, art)


line(
    "vc",
    36,
    """
 F3:2.5_ E3:.5 D3=~ - A2=~ | A3:2, - D4:2 C4= | Bb3:2, - G3:1.5 A3:.5 Bb3= | A3:2.5, -:2.5 A2=~ |
 F3:2.5_ E3:.5 D3:2 F3= | A3:1.5 C4:.5 - F4:2 E4, | D4:2 C4= Bb3=~ A3= G3=~ | A3:3_ E3:1.5, -:.5 A2=
""",
    [0.44, 0.39, 0.41, 0.35, 0.49, 0.45, 0.53, 0.46],
)
line(
    "vn",
    36,
    """
 -:3 A4= D5:.5 E5:.5 F5=~ | -:3 A5= G5=~ F5=~ | D5:1.5 C5:.5 Bb4= - D5= G5= | E5:2.5, -:.5 C#5:1.5=~ -:.5 E5= |
 D5:3.5_ -:.5 D5= E5= | F5:2 A5= C6:2_ A5, | Bb5:3_ A5= G5=~ D5=~ | E5:1.5 D5:.5 C#5:2.5, -:.5 A4
""",
    [0.283, 0.315, 0.29, 0.304, 0.39, 0.44, 0.49, 0.36],
)
line(
    "bn",
    36,
    "D3! -:2 F3! -:2 | D3! -:5 | G2! -:2 D3! -:2 | A2! -:5 | Bb2! -:2 D3! -:2 | C3! -:2 F3! -:2 | G3:2, - D3! -:2 | A2:3, -:3",
    0.23,
)
line(
    "cl",
    36,
    "-:2 A4! - F4! A4! | D5:1.5 F5:.5 E5, -:3 | -:3 Bb4 A4! G4! | A4! -:2 E4! G4! A4! | Bb4:2, -:4 | -:3 F5:2, - | G5:2 F5, - D5! Bb4! | A4:3~ -:3",
    0.203,
)
line(
    "v2",
    36,
    "- A4= - - F4= - | - F4= A4= -:3 | - D4= - - Bb4= - | - E4= -:4 | - F4= - - Bb4= - | - F4= A4= - F4= A4= | - D4= G4= - D4= G4= | E4:3, -:3",
    0.232,
)
line(
    "va",
    36,
    "- D4= F4= - - D4= | - A3= D4= -:3 | - Bb3= - - D4= - | - C#4= -:4 | - D4= - - F4= - | - C4= D4= - C4= F4= | - Bb3= D4= - Bb3= D4= | C#4:2, -:4",
    0.22,
)
line("hn", 40, "-:3 Bb3:2 D4, | C4:2, - A3:2, - | G3:2 Bb3 D4:2, - | C#4:2, -:4", 0.24)
line(
    "fl",
    38,
    "-:3 D6:1.5 C6:.5 Bb5! | A5! - - E5! G5! A5! | -:3 F5:.5 G5:.5 A5! Bb5! | C6:2~ -:4 | - D6 C6 Bb5! A5! G5! | A5:3~ -:3",
    0.19,
)

# Each ascent starts a little sooner. The tutti catches on a diminished
# seventh before the horn is left alone on the dominant.
line(
    "vn",
    44,
    """
 F5:1.5 E5:.5 D5:1.5= -:1.5 A5 | G5:1.5 F5:.5 E5:1.5= -:1.5 C6 | Bb5:2_ A5 F5= D5= F5= | E5:1.5 F5:.5 G5 A5:2_ E5, |
 G5:2 F5= D5 G5 Bb5, | A5 G5 F5 E5= D5= Bb4= | C#5 E5 G5 Bb5:1.5_ A5:.5 G5 | A5:2.5^ -:3.5
""",
    [0.446, 0.48, 0.53, 0.49, 0.55, 0.54, 0.66, 0.66],
)
line(
    "vc",
    44,
    "D3^ - A3= D4:1.5 C4:.5 A3= | C3^ - G3= C4:1.5 Bb3:.5 G3= | Bb2:2, - D3= F3= Bb3= | A2:2, - C#3= E3= A3= | G2:2, - Bb2 D3 G3 | E3= G3= Bb3= D4:2, - | C#4:1.5^ Bb3:.5 G3:2^ E3= C#3= | A2:2.5^ -:3.5",
    0.428,
)
line(
    "cb",
    44,
    "D2:2, -:4 | C2:2, -:4 | Bb1:2, -:4 | A1:2, -:4 | G2:2, -:4 | E2:2, -:4 | C#2:3^ -:3 | A1:2.5^ -:3.5",
    0.26,
)
line(
    "hn",
    44,
    "A3! -:2 F4:2, - | G3! -:2 E4:2, - | D4:2, - F4:2, - | C#4:3, -:3 | D4:2 Bb3 G3:2, - | G3:3 Bb3:2 D4 | E4:2 G4:2 Bb4:2 | A4:3_ E4:1.5, -:1.5",
    0.291,
)
line(
    "cl",
    44,
    "-:3 F5:1.5 E5:.5 D5! | -:3 E5:1.5 D5:.5 C5! | F4:2, - Bb4:2 D5 | C#5:3_ -:3 | Bb4:2 D5 G5:2, - | F5 E5 D5 Bb4:2, - | Bb4:2 G4:2 E4:2 | C#4:1.5^ -:4.5",
    0.26,
)
line("fl", 48, "Bb5:3_ A5! G5! F5! | E5 G5 Bb5 D6:2 C6! | Bb5 A5 G5 E5 G5 Bb5 | A5:1.5^ -:4.5", 0.276)
for j, h in enumerate(["d", "c", "b", "a", "g", "e", "dim"]):
    current(44 + j, h, 0.29 + 0.016 * j, "portato")
drums(50, "A2", 0.344, (3, 5))
drums(51, "A2", 0.51)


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
line("hn", 59, "-:3 A3:2_ Eb4,", 0.34)

# The Chimera has borrowed the player's falling turn. Its sigh is now
# E flat over D. Successive entries start two eighths apart, in three
# registers. Listen for the same sixth in the bassoon and the first horn.
line(
    "bn",
    60,
    "F3:1.5_ Eb3:.5 D3! -:2 A2! | Eb3:3_ D3 C3! Bb2! | B2:1.5 Ab3:.5 F3! - D3! B2! | C#3:2 E3 A3:2, - | -:2 C3! F3:1.5_ E3:.5 D3! | B2:3_ - D3! G3! | Bb3:2 G3 E3:1.5, -:1.5 | A2:2^ -:4",
    0.385,
)
line(
    "hn",
    60,
    "-:2 F4:1.5_ Eb4:.5 D4! A3! | Eb4:3_ D4:2 C4, | B3:2^ Ab3! - F3! - | A3:3_ E4:2, - | F4:1.5_ E4:.5 D4! -:2 A3! | G3:2 B3 D4:2 G4, | G4:1.5_ F4:.5 E4 C#4:1.5, -:.5 A3! | E4:3_ -:3",
    [0.45, 0.54, 0.45, 0.46, 0.55, 0.5, 0.59, 0.43],
)
line(
    "tb",
    60,
    "D3:2^ -:4 | -:6 | D3:2^ -:2 B2! - | A2:3, -:3 | D3:2^ -:4 | -:3 G2:2, - | G2:2^ - E3:2^ - | A2:2^ -:4",
    0.32,
)
line(
    "vn",
    60,
    """
 -:4 F5:1.5_ Eb5:.5 | D5:2, - G5:1.5 Bb5:.5 Eb6! | D6:2_ B5:.5 Ab5:.5 F5! D5! B4! |
 C#5:1.5 D5:.5 E5 A5:2_ A4 | F5:1.5 E5:.5 D5 A5:2 C6 |
 B5:2_ A5 G5:2, - | G5 E5 C#5 Bb4! G4! E4! | A4:.5 C#5:.5 E5 A5:2_ -:2
""",
    [0.369, 0.51, 0.53, 0.48, 0.50, 0.54, 0.535, 0.59],
)
line(
    "va",
    60,
    "D4! - A3! - F4! - | G4:3_ F4:2 Eb4 | D4! - B3! - Ab3! - | A3:2_ G3 E3:2, - | F3! - A3! - D4! - | D4:3_ G4:2, - | Bb3:2, G3! - E3! G3! | C#4:2^ -:4",
    0.362,
)
line(
    "vc",
    60,
    "D3:2^ A2! - D3! - | Eb3:1.5 D3:.5 Eb3! - G3! Bb3! | B3:1.5 Ab3:.5 F3! - D3! - | E3:2 C#3 A2:2, - | D3:2^ A2! - D3! - | G3:2 F3 D3 B2! G2! | G3:1.5 E3:.5 C#3! - Bb2! G2! | A2:2^ -:4",
    0.50,
)
line(
    "cb",
    60,
    "D2:3^ -:3 | D2:4, -:2 | D2:3^ -:3 | C#2:3, -:3 | C2:3^ -:3 | B1:4, -:2 | Bb1:3^ G2:2, - | A1:2^ -:4",
    0.32,
)
line(
    "v2",
    60,
    "A4:5, - | Bb4:3_ G4:2, - | Ab4:4, -:2 | G4:2 F4 E4:2, - | F4:5, - | G4:2 D4 G4:2, - | G4:2 E4 C#4:2, - | E4:2^ -:4",
    0.216,
    "trem",
)
line(
    "cl",
    61,
    "-:3 G4:.5 Bb4:.5 Eb5:.5 G5:.5 F5:.5 Eb5:.5 | D5:2, -:4 | -:3 A4:.5 C#5:.5 E5:.5 A5:.5 G5:.5 E5:.5 | F5:2, -:4 | -:3 B4:.5 D5:.5 G5:.5 B5:.5 A5:.5 G5:.5 | E5:2, -:4 | -:3 E4:.5 F4:.5 G4:.5 Bb4:.5 A4:.5 C#5:.5",
    0.239,
)
drums(60, "D3", 0.48)
drums(64, "D3", 0.45)
drums(67, "A2", 0.42)


# The swordsman's tune in the horns and woodwinds, above heavy low parts.
first = ["d", "b", "f/a", "c/g", "g", "d/f", "e", "a"]
line("hn", 68, "|".join(theme[:8]), [0.61, 0.56, 0.59, 0.63, 0.57, 0.59, 0.61, 0.68], octave=-1)
line("ob", 68, "|".join(theme[:4]), 0.293)
line("cl", 72, "|".join(theme[4:8]), 0.315)
line(
    "vn",
    68,
    """
 A5:3.5_ -:.5 F5! D5! | F5:1.5 G5:.5 A5 Bb5:2 C6, | C6:3_ F5:2 A5, | G5:2 E5 C5:2, - |
 D5! G5! Bb5! D6:2_ C6 | A5:1.5 F5:.5 - E5 F5 A5 | G5 Bb5 G5 E5! D5! Bb4! | A4 E5 G5 A5:2, -
""",
    [0.52, 0.50, 0.55, 0.45, 0.56, 0.54, 0.57, 0.59],
)
line(
    "tb",
    68,
    "D3:3, - D3! A2! | Bb2:3, -:3 | A2:3 C3:2, - | E3:3, -:3 | G2:3 D3:2, - | F3:2, - A2:2, - | E3:2^ G3:2^ Bb3:2^ | A3:2, -:4",
    0.37,
)
line(
    "vc",
    68,
    "D3:2 A3! D4:2 C4! | Bb3:2 A3 G3:2, - | F3:1.5 A3:.5 C4! - F4! C4! | E4:2 D4 C4:2 Bb3 | G3:2^ - D3! G3! Bb3! | A3:2, F3! - A3 D4 | Bb3:2 G3 E3:2, - | A2:2, - E3:2, -",
    0.423,
)
for j, h in enumerate(first):
    current(68 + j, h, 0.342)
    put("cb", 68 + j, 0, 3, chords[h][0] - 12, 0.26, "lift")
drums(72, "D3", 0.37)
drums(75, "A2", 0.47, (0, 4, 5))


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
 C#6:2_ Bb5:2! G5:2! |
 F5:2^ D6:2! Bb5:2! | G5:2^ Bb5:2! D6:2_ |
 E6 D6 A5! E6 D6 A5! | C#6:3_+ -:2 A4
""",
    [0.65, 0.63, 0.64, 0.74, 0.72, 0.75, 0.78, 0.69],
)
line(
    "fl",
    76,
    "-:3 A5:2 F5 | G5 Bb5 Eb6 D6! C6! Bb5! | D6:2 C6 Bb5 G5 Bb5 | E6:2 C#6:2! Bb5:2! | D6:2 F6:2! D6:2! | Bb5:2 D6:2! G6:2_ | A6 G6 E6! A6 G6 E6! | E6:3_ -:3",
    0.35,
)
line(
    "hn",
    76,
    "D4:3_ C4 Bb3 A3, | G3:3_ Bb3:2 D4 | D4:3_ F4:2 G4, | E4:2 G4:2 Bb4:2 | Bb3:2 D4:2 F4:2 | D4:2 G4:2 Bb4:2 | A4:3_ G4:3_ | E4:3_ -:2 A3",
    [0.39, 0.42, 0.44, 0.47, 0.50, 0.56, 0.60, 0.53],
    "accent",
)
line(
    "tr",
    76,
    "-:6 | -:6 | -:3 - D5! G5! | E5:2 C#5:2 Bb4:2 | D5:2 F5:2 D5:2 | D5:2 G5:2 F5:2 | E5:3 D5:3 | C#5:3 -:3",
    0.36,
    "accent",
)
line(
    "tb",
    76,
    "D3:3, -:3 | Eb3:3, -:3 | Bb2:3 D3:3 | C#3:2 E3:2 G3:2 | F3:2 Bb2:2 D3:2 | G3:2 Bb2:2 D3:2 | A2:2 A2:2 A2:2 | A2:3 -:3",
    0.38,
    "accent",
)
for j, h in enumerate(climb):
    b = 76 + j
    c = chords[h]
    if j in (0, 4, 7):
        drums(b, "D3" if j == 0 else "A2", 0.44 + 0.042 * j)
    if j < 7:
        current(b, h, 0.39)
        pedal(b, 5.9, c[0] - 12, "cb", 0.45)
    else:
        pedal(b, 3, "C#5", "v2", 0.59)
        pedal(b, 3, "A3", "va", 0.57)
        pedal(b, 3, "A1", "cb", 0.51)
    for t in [0, 2, 4] if j < 7 else [0]:
        put("vc", b, t, 2, c[0], 0.54, "accent" if t == 0 else "stacc")
        put("bn", b, t, 1, c[1], 0.35, "stacc")

put("roll", 81, 1, 9, 49, 0.26)
for i in range(6):
    put("ti", 82, 3 + i * 0.5, 0.5, "A2", 0.13 + i * 0.062)

# A solo oboe finds the raised third before the strings take up the tune.
# The second phrase darkens through G minor and borrows a sigh from the
# Chimera. The resolution waits for the next wave.
line(
    "ob",
    84,
    """
 F#5:2.5_+ E5:.5 D5:1.5, -:.5 A4 | B4:1.5 C#5:.5 D5:3_ E5, |
 F#5:3_ A5:1.5_ G5:.5 F#5, | E5:4_ -:2
""",
    [0.342, 0.303, 0.344, 0.278],
)
line(
    "vn",
    84,
    """
 -:3 A4:2, - | -:2 G4:.5 A4:.5 B4 C#5 D5, | D5:3_ C#5:2 D5 | E5:4_ - A4 |
 D5:2.5_ C#5:.5 B4:2 F#4, | G4:2.5 A4:.5 B4:1.5 D5:.5 G5 |
 F5:1.5_ Eb5:.5 D5 G5:1.5 F5:.5 Eb5 | D5:3_ C#5:1.5, -:.5 A4
""",
    [0.13, 0.201, 0.294, 0.31, 0.485, 0.51, 0.55, 0.38],
)
line(
    "v2",
    85,
    "-:3 D4:2, - | F#4:4_ G4 F#4 | A4:3, -:3 | F#4:3_ D4:2, - | D4:2, - G4:3 | Bb4:3_ G4:2 Bb4 | A4:2, - G4:1.5, -:1.5",
    0.172,
)
line(
    "va",
    84,
    "- A3 D4 F#4:2, - | G3 B3 D4 G4:2, - | A3:2 D4 F#4:2, - | C#4:3, -:3 | B3:3 A3:2, - | B3:4, -:2 | G3:3 Bb3:2, - | D4:3 C#4, -:2",
    0.171,
)
line(
    "vc",
    84,
    "D3:3_ F#3:2, - | G3:3_ F#3 E3! D3! | A3:2 F#3 D3:3 | A2:3, -:3 | B2:2 F#3 D4:2 C#4 | B3:1.5 A3:.5 G3 D4:2 B3 | Bb3:3_ G3:2, - | F3:2 E3 A2:1.5, -:1.5",
    [0.16, 0.188, 0.21, 0.178, 0.308, 0.312, 0.324, 0.245],
)
line("hn", 84, "A3:4~ -:2 | B3:3~ -:3 | D4:4, -:2 | C#4:3, -:3", 0.154)
line("hn2", 86, "A3:4, -:2 | A3:3, -:3", 0.12)
line(
    "cl",
    84,
    "-:3 F#4:1.5 A4:.5 D5, | G4:3, -:3 | -:3 A4:1.5 B4:.5 D5 | C#5:2 B4 A4:1.5, -:1.5 | -:3 B4:2, - | B4:3~ -:3 | D5:2 C5 Bb4:2, - | A4:3, -:3",
    0.152,
)
line("fl", 88, "-:3 F#5! B5! A5! | G5:2 F#5 D5:2, - | -:3 Bb5:1.5 A5:.5 G5 | F5:1.5 E5:.5 D5 E5, -:2", 0.174)
line(
    "hp",
    84,
    "D3:.5 A3:.5 D4:.5 F#4:.5 A4 D5:2, - | -:6 | -:6 | -:6 | B2:.5 F#3:.5 D4:.5 F#4:.5 B4 -:3",
    0.185,
)
line("cb", 88, "B1:3, -:3 | G2:3, -:3 | G2:2, - Eb2:2, - | A1:3, -:3", 0.157)


# A last surge. The reprise is meant to cadence in D minor. The fatal
# blow gets there first, on the wrong bass note.
line(
    "vn",
    92,
    "|".join(theme[:7] + ["C#5:2^ E5! A5:1.5 G5:.5 E5"]),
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
    "D3:3, F3:2 A3 | Bb3:3_ F3:2 D3! | F3:2 C4! A3:2 F3! | C3 G3 C4 E4:2 C4, | Bb3! D4! Bb3! G3:2 D3 | F3 A3 C#4 D4:3_ | G3:2 Bb3 D4:2 E4, | E3:2^ G3! C#4:2^ E4!",
    0.41,
)
line(
    "fl",
    94,
    "A5:2 G5 F5! D5! A5! | G5:3_ E5 F5 G5 | D6:3 Bb5! G5! D5! | C#5:2 E5 F5:2, A5! | Bb5:3 D6:2_ Bb5 | A5:2 G5 E5! A5! C#6!",
    0.26,
)
for j, h in enumerate(first):
    b = 92 + j
    if j < 2:
        put("va", b, 1, 1, chords[h][2], 0.252, "pizz")
        put("v2", b, 2, 1, chords[h][4], 0.276, "pizz")
    else:
        current(b, h, 0.26 + 0.017 * j)
    pedal(b, 5.9, chords[h][0] - 12, "cb", 0.34)
    if j >= 3:
        pedal(b, 5.6, chords[h][2], "hn", 0.16 + j * 0.034)
    if j == 7:
        drums(b, "A2", 0.42, (3, 4, 5))
    if j > 5:
        pedal(b, 5.7, chords[h][1], "tb", 0.41)

for part, n in zip(
    ["cb", "vc", "va", "v2", "vn", "tb", "hn", "tr"], ["Eb2", "Eb3", "Bb3", "G4", "D5", "A2", "D4", "Bb4"]
):
    put(part, 100, 0, 0.86, n, 0.68, "accent")
put("bd", 100, 0, 3, 36, 1)
put("cy", 100, 0, 3, 49, 0.59)
drums(100, "D3", 0.99)

# Leave the body in silence. The cello retraces the melody two octaves
# lower. Longer breaths cut into each bar as the figure recedes.
line(
    "vc",
    101,
    """
 -:2 A2:2_ - A2,~ | F3:2.5_ E3:.5 D3:1.5, -:.5 A2~ |
 Bb2:1.5 C3:.5 D3:2.5, -:1.5 | F3:1.5,~ -:1.5 A3:2.5_ G3:.5 | E3:3_ D3:1.5, -:1.5 |
 Bb2:1.5, -:1.5 A2:1.5, -:1.5 | D2:4_~ -:2
""",
    [0.20, 0.35, 0.292, 0.257, 0.218, 0.181, 0.154],
)
put("cb", 101, 0, 7, "D2", 0.067)
put("va", 104, 3, 5, "A3", 0.056, "trem")
# No new introduction. The flutes pick up the cello's last D.
line(
    "fl2",
    108,
    "-:3 D5:2 E5 | F5:2_ E5 D5:1.5, -:1.5 | -:3 A4! Bb4! D5, | A4:3~ -:3",
    [0.135, 0.163, 0.136, 0.102],
)
line("fl", 108, "-:6 | -:2 A4 D5 F5 A5 | G5:1.5_ F5:.5 E5 D5:2 E5, | D5:4_~ -:2", [0.14, 0.16, 0.19, 0.147])
line(
    "hp", 108, "D3:2 A3 D4:3 | -:2 F4 A4:2 - | G3:2 D4 Bb4:2 - | D3:2 A3 D4:2 -", [0.126, 0.118, 0.135, 0.126]
)
