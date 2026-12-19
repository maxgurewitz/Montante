"""Shared phrasing for the overture and the four acts."""

import numpy as np
import player
from player import SR


def performance(notes, seconds, lead, tight_from, gentle_from, crest, seed=109):
    rng = np.random.default_rng(seed)
    previous = {}
    strings = {"vn", "v2", "vc", "va", "cb"}
    for n in sorted(notes, key=lambda x: x.at):
        voice = n.part
        start, end = n.at, n.at + n.length
        previous_end, slurred = previous.get(voice, (0, False))
        assert start >= previous_end, (n, previous_end)
        tied = slurred and previous_end == start
        previous[voice] = end, n.art in ("leg", "ten")

        def clock(t, note=n):
            overlap = 0.022 if t > note.at and note.art == "leg" and note.part in strings else 0
            return seconds(t) + lead.get((note.part, t), 0) + overlap

        # Tighter ensemble playing in quick passages keeps the strings with the reeds.
        tight_bows = start >= tight_from * 6
        at, x, pan = player.play(n, rng, tied, clock, tight_bows=tight_bows)
        if not tight_bows and voice in strings and n.art in ("leg", "ten", "lift"):
            err = at + player.bow_onset(x) - clock(start)
            at -= err - np.clip(err, -0.021, 0.008)
        length = len(x) / SR
        # Tuck passing notes into a slur. Allow the line to land with weight.
        if n.art in ("leg", "lift") and n.length <= 1 and voice not in ("hp", "cb"):
            x *= np.interp(length, [0.068, 0.136, 0.22, 0.36], [0.69, 0.80, 0.93, 1.0])
        if n.art == "ten" and length > 1.15:
            # Shape the long tones toward the next harmony.
            u = np.linspace(0, 1, len(x))
            swell = [0.72, 0.91, 1.05, 1.18, 1.05, 0.74]
            if voice == "vn" and start == crest:
                swell = [0.7, 0.89, 1.06, 1.28, 1.04, 0.78]
            if voice == "ob" or start >= gentle_from * 6:
                swell = [0.92, 1.1, 1.09, 0.94, 0.76, 0.57]
            x = (
                x
                * np.interp(u, [0, 0.13, 0.37, 0.66, 0.85, 1], swell)
                / np.interp(u, [0, 0.14, 0.42, 0.72, 1], [0.53, 0.77, 1.18, 0.95, 0.54])
            )
        if voice in strings and length > 0.29 and n.art in ("ten", "leg"):
            # A gentle overlap, particularly under the woodwind solo.
            u = np.linspace(0, 1, len(x))
            x *= np.interp(u, [0, 0.07, 0.72, 1], [0.88, 0.99, 1, 0.87])
        a = np.pi / 4 * (1 + pan)
        yield start, round((at + 0.34) * SR), x * np.cos(a), x * np.sin(a)
