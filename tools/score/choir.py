"""A choir that sings in no language.

The vowels are recordings of real singers. The consonants are made here, partly
by closing the singers' own sound as lips and tongue would, partly from breath.
A tune needs only notes: the words come from a small invented vocabulary, in
which every word keeps its pronunciation. The same `text` always gives the same
words, so a refrain can return.
"""

import hashlib
import re
from functools import cache
from pathlib import Path
from typing import NamedTuple

import numpy as np
import score
import soundfile as sf
from player import SR
from scipy import signal

samples = Path("samples/choir")
real = r"(sash|hash|mos|ros|los)es|h[aeiou]t|sh[aeiou]t|vom|du|sun|vuman|you|men|ge?y|gei|gay|yey|yoi|buye|nud.*|naz.*|.*(dik|kok|kunt|fuk|fak|fag|nig|rap|tit|kum).*"
# Where each part stands, and its decibels.
seats = {"S": (-0.35, 7.5), "A": (0.3, 7), "T": (-0.12, 7.5), "B": (0.15, 8)}
# Three desks to a part. Each borrows a recording from a different pitch, and
# with it other throats, and none of them speaks at quite the same time.
desks = 3


class Dialect(NamedTuple):
    onsets: str
    vowels: str
    codas: str
    words: int = 16


# Broad and solemn, like a hymn in a wooden church.
storm = Dialect("m n l v r r s sh k d t ny ly v h", "ah ah ah oh oh eh eh oo ah-ee oh-oo ee", "- - - n m s")

# Blunt and pompous, for a giant's own guard.
guard = Dialect("b b br g gr gr d h m b k", "oh oh oo ah ah oo oh-oo eh", "m m n - k", 14)
# A breath on cold glass.
hall = Dialect("l l sh sh n m v ly h s", "oo oo oo oh ee oo-ee eh ah", "- - - n s", 14)

# Shouted from one mountain to the next.
mountain = Dialect("h h y y d r b g z k", "ah ah eh oh ah-ee oh-ee oo", "- - - y n", 14)
# Bright and open, for a wedding.
village = Dialect("l d n y y r t m v ly b", "ah ah eh eh ee oh ah-ee oo", "- - - - n y", 14)
# Nothing in it stops the breath.
water = Dialect("l l v n m sh h y ly s", "ah ah oh oh oo ah-oo eh oh-oo", "- - - - n", 14)
# Dark and soft, for an old grief.
steppe = Dialect("d m n ny ly v s t r h", "oh oh oh oo oo ah eh oo-eh", "- - - m n s", 14)


class Syllable(NamedTuple):
    onset: str
    vowel: str
    glide: str
    coda: str
    stressed: bool


def seeded(*key):
    return np.random.default_rng(int.from_bytes(hashlib.sha256(repr(key).encode()).digest()[:8]))


@cache
def vocabulary(dialect):
    rng, words = seeded("words", *dialect), []
    onsets, vowels, codas = (field.split() for field in dialect[:3])
    while len(words) < dialect.words:
        count = (2, 3, 2, 1)[len(words) % 4]
        word, last = [], ("", "")
        for i in range(count):
            while (pair := (rng.choice(onsets), rng.choice(vowels))) and (pair[0] == last[0] or pair[1] == last[1]):
                pass
            vowel, _, glide = pair[1].partition("-")
            word.append(Syllable(str(pair[0]), vowel, glide, str(rng.choice(codas)).strip("-") if i == count - 1 else "", i == 0))
            last = pair
        # Now and then chance makes a word that means something.
        if not re.fullmatch(real, spell(word)) and tuple(word) not in words:
            words.append(tuple(word))
    return words


# Exactly `count` syllables, in whole words.
def sentence(dialect, text, count):
    rng, words, out = seeded("sentence", text), vocabulary(dialect), []
    recent = []
    while len(out) < count:
        fits = [w for w in words if len(w) <= count - len(out)]
        fresh = [w for w in fits if w not in recent[-4:]] or fits
        recent.append(fresh[rng.integers(len(fresh))])
        out.extend(recent[-1])
    return out


def spell(syllables):
    # "y" at the end of a word is a glide of its own.
    letters = {"ah": "a", "oh": "o", "eh": "e", "oo": "u", "ee": "i", "": ""}
    return "".join((" " if s.stressed else "") + s.onset + letters[s.vowel] + letters[s.glide] + s.coda for s in syllables).strip()


@cache
def recordings(part):
    found = {}
    for path in (samples / part).glob("*.wav"):
        _, vowel, level, name = path.stem.split("_")
        found.setdefault((vowel, level), []).append((score.key(re.sub(r"s(\d)", r"#\1", name)), path))
    assert found, f"No singers in {samples / part}. Run fetch.py"
    return {k: sorted(v) for k, v in found.items()}


@cache
def recording(path):
    y, rate = sf.read(path, dtype="float32")
    assert rate == SR
    steady = y[int(0.9 * SR) : int(4.5 * SR)]
    return y * 0.1 / np.sqrt(np.mean(steady**2))


# The steady middle of a recorded vowel, for as long as asked.
def tone(part, vowel, level, pitch, length, desk, rng):
    choices = sorted(recordings(part)[vowel, level], key=lambda c: abs(c[0] - pitch))
    # Further than this and they would sound like children, or giants.
    choices = [c for c in choices if abs(c[0] - pitch) <= 3] or choices[:1]
    root, path = choices[desk % len(choices)]
    y = recording(path)
    speed = 2 ** ((pitch - root + rng.normal(0, 0.05)) / 12)
    n = int(length * SR)
    start = rng.uniform(0.85, max(0.86, len(y) / SR - 1.6 - length * speed)) * SR
    at = np.minimum(start + np.arange(n) * speed, len(y) - 1)
    return np.stack([np.interp(at, np.arange(len(y)), y[:, c]) for c in (0, 1)], 1)


def through(y, *bands):
    """Zero phase, so that a filtered copy can be blended with the original."""
    out = np.zeros_like(y)
    for low, high, gain in bands:
        shape = signal.butter(2, high, fs=SR, output="sos") if not low else signal.butter(1, (low, high), "bandpass", fs=SR, output="sos")
        out += gain * signal.sosfiltfilt(shape, y, axis=0)
    return out


class Consonant(NamedTuple):
    seconds: float
    # What still sounds while the mouth is closed: bands of the voice itself.
    closed: tuple = ()
    opening: float = 0.035
    # Breath: a band, how loud, and which part of the consonant it fills.
    breath: tuple = ()
    # The sound the mouth opens through.
    via: str = ""
    trill: bool = False


consonants = {
    "m": Consonant(0.10, ((0, 420, 0.75),), 0.03),
    "n": Consonant(0.09, ((0, 480, 0.65), (1300, 1900, 0.12)), 0.03),
    "ny": Consonant(0.10, ((0, 480, 0.65), (1900, 2600, 0.12)), 0.03, via="ee"),
    "l": Consonant(0.08, ((0, 560, 0.7), (2300, 3200, 0.16)), 0.045),
    "ly": Consonant(0.085, ((0, 560, 0.7), (2300, 3200, 0.16)), 0.04, via="ee"),
    "v": Consonant(0.08, ((0, 520, 0.5),), 0.04, (900, 6500, 0.09, 0, 1)),
    "z": Consonant(0.095, ((0, 480, 0.42),), 0.03, (4600, 10500, 0.2, 0, 1)),
    "r": Consonant(0.115, ((0, 1300, 0.55),), 0.03, trill=True),
    "h": Consonant(0.08, (), 0.05, (700, 3800, 0.17, 0, 1.2)),
    "s": Consonant(0.125, (), 0.025, (4800, 11500, 0.3, 0, 1)),
    "sh": Consonant(0.125, (), 0.03, (2100, 6500, 0.32, 0, 1)),
    "k": Consonant(0.095, (), 0.022, (1300, 4600, 0.5, 0.55, 1.1)),
    "t": Consonant(0.09, (), 0.02, (3200, 9500, 0.45, 0.55, 1.05)),
    "d": Consonant(0.08, ((0, 330, 0.4),), 0.02, (2600, 7000, 0.28, 0.75, 1.05)),
    "g": Consonant(0.08, ((0, 330, 0.4),), 0.028, (1200, 3400, 0.28, 0.72, 1.1)),
    "b": Consonant(0.08, ((0, 330, 0.45),), 0.022, (300, 1500, 0.3, 0.72, 1.1)),
    "br": Consonant(0.15, ((0, 1200, 0.55),), 0.03, (300, 1500, 0.3, 0, 0.3), trill=True),
    "gr": Consonant(0.15, ((0, 1200, 0.55),), 0.03, (1200, 3400, 0.3, 0, 0.3), trill=True),
    "y": Consonant(0.07, ((0, 700, 0.6),), 0.04, via="ee"),
    "": Consonant(0.03, (), 0.05),
}


def ramp(t, start, length):
    return np.sin(0.5 * np.pi * np.clip((t - start) / length, 0, 1)) ** 2


def breath(t, band, start, end, rng):
    low, high, loud = band
    y = signal.sosfilt(signal.butter(2, (low, high), "bandpass", fs=SR, output="sos"), rng.normal(size=len(t)))
    envelope = ramp(t, start, min(0.025, (end - start) * 0.4)) * (1 - ramp(t, end - (end - start) * 0.4, (end - start) * 0.6))
    return loud * 0.1 * y / (np.sqrt(np.mean(y * y)) + 1e-9) * envelope


# One syllable of one desk. Its vowel lands at `on`, so its consonant comes
# earlier. `room` is how much time the note before can give up for that.
def utter(part, syllable, pitch, level, on, off, room, last, desk, rng, swell=0.12):
    c = consonants[syllable.onset]
    lead = min(c.seconds, room)
    tail = 0.16 if last else 0.05
    length = lead + off - on + tail
    t = np.arange(int(length * SR)) / SR - lead
    y = tone(part, syllable.vowel, level, pitch, length, desk, rng)
    held = off - on
    if c.via:
        # Through a short "ee", as in "nyet".
        w = ramp(t, 0.02, 0.09)[:, None]
        y = y * np.sqrt(w) + tone(part, c.via, level, pitch, length, desk, rng) * np.sqrt(1 - w)
    glide = syllable.glide or ("ee" if syllable.coda == "y" else "")
    if glide and held > 0.34:
        w = ramp(t, held - 0.24, 0.16)[:, None]
        y = y * np.sqrt(1 - w) + 0.9 * tone(part, glide, level, pitch, length, desk, rng) * np.sqrt(w)
    opened = ramp(t, -c.opening * 0.5, c.opening)[:, None]
    closed = through(y, *c.closed) if c.closed else np.zeros_like(y)
    if c.trill:
        # The tongue taps two or three times.
        closed *= (0.55 + 0.45 * np.cos(2 * np.pi * 24 * (t + lead) + rng.uniform(-0.6, 0.6)))[:, None]
    y = y * opened + closed * (1 - opened) * ramp(t, -lead, 0.025)[:, None]
    end = held
    if syllable.coda in ("m", "n"):
        shut = ramp(t, held - 0.13, 0.045)[:, None]
        y = y * (1 - shut) + through(y, *consonants[syllable.coda].closed) * shut
    elif syllable.coda == "s":
        end = held - 0.09
    elif syllable.coda == "k":
        end = held - 0.06
    y *= (1 - ramp(t, end - (0.02 if last else 0.04), tail if last else 0.06))[:, None]
    # The first syllable of a word leans forward, and every long one swells a little.
    y *= (1.1 if syllable.stressed else 0.92) * (1 + swell * np.sin(np.pi * np.clip(t / max(held, 0.1), 0, 1)))[:, None]
    noise = np.zeros(len(t))
    if c.breath:
        *band, a, b = c.breath
        noise += breath(t, band, -lead + a * lead, -lead + b * lead, rng)
    if syllable.coda == "s":
        noise += breath(t, (4800, 11500, 0.24), end - 0.02, end + 0.11, rng)
    elif syllable.coda == "k":
        noise += breath(t, (1300, 4600, 0.4), held + 0.01, held + 0.05, rng)
    # A desk is not one point in the room.
    side = np.pi / 4 * (1 + np.clip(seats[part][0] + 0.35 * (desk - 1), -0.9, 0.9))
    return lead, y + noise[:, None] * [np.cos(side), np.sin(side)]


# The sounds of a whisper: a hard edge, then breath through a half open mouth.
whispered = {"ts": (4200, 11000, 0.075, 0.0), "t": (3400, 9500, 0.022, 0.04), "k": (1500, 4300, 0.026, 0.06), "sh": (2100, 6200, 0.1, 0.0), "ch": (2300, 6800, 0.055, 0.0)}


def hiss(sound, rng):
    low, high, long, open_ = whispered[sound]
    t = np.arange(int(0.2 * SR)) / SR - 0.03
    y = breath(t, (low, high, 1.0), -0.004, long, rng)
    if open_:
        for hz, loud in ((rng.uniform(550, 750), 0.12), (rng.uniform(1500, 2100), 0.3), (2700, 0.22)):
            y += breath(t, (hz * 0.88, hz * 1.13, loud), long * 0.6, long + open_, rng)
    return y


class Choir:
    def __init__(self, dialect=None, seed=1, level=0, swell=0.12):
        self.dialect, self.seed, self.level, self.swell, self.verses, self.whispers = dialect, seed, level, swell, [], []

    # Every part sings the same words at the same time. `unsung` syllables were
    # still to come when something stopped them.
    def sing(self, bar, text, power, unsung=0, **parts):
        verse = {part: [n for n in score.phrase(part, bar, music, power)] for part, music in parts.items()}
        counts = {len(v) for v in verse.values()}
        assert len(counts) == 1, (bar, {p: len(v) for p, v in verse.items()})
        starts = {tuple(n.at for n in v) for v in verse.values()}
        assert len(starts) == 1, (bar, starts)
        words = sentence(self.dialect, text, (count := counts.pop()) + unsung)[:count]
        self.verses.append((words, verse))
        return self

    # Breath alone, from one mouth close by. `hits` are (eighth, sound), and
    # `side` runs from -1 at the left to 1.
    def whisper(self, bar, hits, power, side=0):
        self.whispers.extend((bar * 6 + t, sound, power, side) for t, sound in hits)
        return self

    def words(self):
        return [spell(words) for words, _ in self.verses]

    def perform(self, seconds, length):
        out = np.zeros((length, 2), dtype="f")
        for v, (words, verse) in enumerate(self.verses):
            for part, notes in verse.items():
                pan, db = seats[part]
                sides = np.array([np.cos(np.pi / 4 * (1 + pan)), np.sin(np.pi / 4 * (1 + pan))]) * 2**0.5
                for desk in range(desks):
                    rng = seeded(self.seed, v, part, desk)
                    late = rng.normal(0.008, 0.012)
                    clock = [seconds(n.at) + late + rng.normal(0, 0.009) for n in notes]
                    for i, (n, word) in enumerate(zip(notes, words, strict=True)):
                        joined = i + 1 < len(notes) and notes[i + 1].at <= n.at + n.length + 0.01
                        off = clock[i + 1] - consonants[words[i + 1].onset].seconds if joined else seconds(n.at + n.length) + late - 0.03
                        off = max(off, clock[i] + 0.12)
                        room = max(0.03, clock[i] - clock[i - 1] - 0.12) if i else 1
                        level = "p" if n.power < 0.35 else "mf" if n.power < 0.62 else "f"
                        lead, y = utter(part, word, n.pitch, level, clock[i], off, room, not joined, desk, rng, self.swell)
                        at = int((clock[i] - lead + 0.34) * SR)
                        y = y[: length - at]
                        out[at : at + len(y)] += y * sides * n.power * 10 ** ((db + self.level) / 20) / desks**0.5
        for i, (at, sound, power, side) in enumerate(self.whispers):
            y = hiss(sound, seeded(self.seed, "whisper", i)) * power * 10 ** (self.level / 20)
            start = int((seconds(at) + 0.34 - 0.03) * SR)
            angle = np.pi / 4 * (1 + side)
            out[start : start + len(y)] += y[:, None] * [np.cos(angle), np.sin(angle)] * 2**0.5
        return out
