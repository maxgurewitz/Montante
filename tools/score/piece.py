"""A piece of its own for The Ford: its tempo, its notes and its mix."""

import re

import numpy as np
import phrasing
import player
import score
from player import SR


def stretch(token):
    pitch, length, marks = re.fullmatch(r"([A-G][#b]*\d|-)(?::([\d.]+))?(.*)", token).groups()
    return f"{pitch}:{float(length or 1) * 1.5:g}{marks}"


def breathe(base, bars, beats=2, seed=1, holds=()):
    """Beats in hundredths of a second. Every fourth bar gives way a little, and
    `holds` names the bars that take more or less time than the rest."""
    rng = np.random.default_rng(seed)
    sway = [(1.05, 0.97), (0.98, 0.95), (1.0, 0.96), (0.98, 1.1)] if beats == 2 else [
        (1.1, 0.95, 0.97), (1.02, 0.94, 0.98), (1.05, 0.96, 0.94), (1.0, 0.98, 1.12)]
    holds = dict(holds)
    return [tuple(base * s * holds.get(b, 1) * rng.uniform(0.975, 1.025) for s in sway[b % 4]) for b in range(bars)]


class Piece:
    def __init__(self, beats, lean, shaping, offsets, crest, seed, level=0, gentle_from=99, tight=False):
        self.notes = []
        self.shaping, self.offsets, self.crest, self.seed, self.gentle_from = shaping, offsets, crest, seed, gentle_from
        # Keep quick bows together with the winds.
        self.tight_from = 0 if tight else 99
        # Decibels beside the other seasons.
        self.level = level
        # Centiseconds per beat, two or three to the bar. `lean` stretches a
        # span of eighths at the expense of the rest of its beat.
        steps = []
        for b, group in enumerate(beats):
            w = np.ones(12)
            for start, end, factor in lean.get(b, ()):
                w[round(2 * start) : round(2 * end)] *= factor
            for span, length in zip(np.split(w, len(group)), group, strict=True):
                steps.extend(span * length / (100 * sum(span)))
        self.bars = len(beats)
        # Endings for the bars after the first, in turn. See cadences.py.
        self.exits = ""
        # Singers, for a piece that has them. See choir.py.
        self.choir = None
        self.grid = np.r_[0, np.cumsum(steps)].tolist()

    def seconds(self, t):
        return score.seconds(t, self.grid)

    def line(self, part, bar, music, power, art="leg", octave=0):
        for n in score.phrase(part, bar, music, power, art, octave):
            self.add(n)

    # In two: four eighths fill the same bar, so each is half as long again.
    def two(self, part, bar, music, power, art="leg", octave=0):
        bars = [" ".join(stretch(token) for token in b.split()) for b in music.split("|")]
        self.line(part, bar, " | ".join(bars), power, art, octave)

    # Open the piece before a bar, and lay new bars in the gap.
    def insert(self, bar, beats, shaping):
        steps, added = np.diff(self.grid), np.diff(Piece(beats, {}, [], {}, -1, 1).grid)
        self.grid = np.r_[0, np.cumsum(np.r_[steps[: bar * 12], added, steps[bar * 12 :]])].tolist()
        more = len(beats)
        for n in self.notes:
            assert n.at >= bar * 6 or n.at + n.length <= bar * 6 + 1e-6, n
            n.at += more * 6 if n.at >= bar * 6 else 0
        self.offsets = {(part, t + more * 6 * (t >= bar * 6)): v for (part, t), v in self.offsets.items()}
        self.crest += more * 6 if self.crest >= bar * 6 else 0
        before, after = [s for s in self.shaping if s[0] < bar], [(b + more, v) for b, v in self.shaping if b >= bar]
        self.shaping = before + [(bar + b, v) for b, v in shaping] + after
        self.bars += more

    # One pitch for each desk in every bar. After a slash the harmony moves
    # with the second half. A dash keeps a desk silent.
    def chords(self, desks, bar, harmony, times, length, power, art="portato"):
        for b, halves in enumerate(harmony.split("|")):
            halves = [half.split() for half in halves.split("/")]
            for t in times:
                for desk, pitch in zip(desks, halves[t >= 3 and len(halves) > 1], strict=True):
                    if pitch != "-":
                        self.play(desk, bar + b, t, length, pitch, power, art)

    # Twelve running notes to a bar. A slash hands the second six to the next desk.
    def run(self, desks, bar, cells, power, octave=0):
        for b, cell in enumerate(cells.split("|")):
            for k, pitch in enumerate(cell.split()):
                if pitch != "-":
                    self.play(desks[k // 6 % len(desks)], bar + b, k / 2, 0.5, score.key(pitch) + 12 * octave,
                              power * [1.12, 0.84, 0.9, 1, 0.82, 0.78][k % 6], "lift" if k % 6 == 5 else "leg")

    def play(self, part, b, t, d, pitch, power, art="leg"):
        self.add(score.Note(part, b * 6 + t, d, score.key(pitch), power, art))

    # Only some desks have recordings of a bouncing bow, a light tongue or a plucked string.
    def add(self, n):
        if n.art in ("portato", "spic") and n.part not in ("vn", "v2", "va", "vc", "hn", "hn2", "bn", "tu"):
            n.art = "lift"
        if n.art == "pizz" and n.part == "cb":
            n.art = "lift"
        self.notes.append(n)

    # Decibels for several desks between two bars.
    def seat(self, first, last, **desks):
        for part, change in desks.items():
            self.balance(part, first, last, 10 ** (change / 20))

    # Bring one desk forward, or move it back, between two bars.
    def balance(self, part, first, last, factor):
        for n in self.notes:
            if n.part == part and first * 6 <= n.at < last * 6:
                n.power *= factor

    # The recording, and what an alternative ending needs to join it.
    def perform(self):
        track = []
        dry = np.zeros((int((self.grid[-1] + 3.4) * SR), 2), dtype="f")
        for at, i, left, right in phrasing.performance(
            self.notes, self.seconds, self.offsets, tight_from=self.tight_from, gentle_from=self.gentle_from, crest=self.crest, seed=self.seed
        ):
            track.append((at, i, left, right))
            dry[i : i + len(left), 0] += left
            dry[i : i + len(right), 1] += right
        choir = None
        if self.choir:
            # They stand in front, where the hall blurs their words less.
            choir = self.choir.perform(self.seconds, len(dry))
            dry += 0.45 * choir
        wet = player.hall(dry)
        if self.choir:
            wet += 0.55 * choir
        mix, envelope, trim = player.shape_mix(wet, self.seconds, self.shaping)
        # Begin with the first bow stroke, and let the hall ring out.
        mix = mix[round(0.16 * SR) :]
        mix[-SR:] *= np.linspace(1, 0, SR)[:, None] ** 1.5
        level = 10 ** (self.level / 20)
        return mix * level, track, envelope, trim * level, choir
