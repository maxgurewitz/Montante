"""Alternative endings for The Ford. Bar numbers refer to the listening score."""

from dataclasses import replace

from score import notes, phrase, seconds

# Each entry names the first bar to replace. Finish the current gesture,
# borrowing the falling turn from the tune. The letters describe where
# the bass goes next, rather than the chord that is being left.
exits = {
    "title":    (1,  "reed answer reed answer reed answer rest"),
    "merchant": (9,  "dance lift dance lift dance lift"),
    "wave":     (17, "settle sigh fifth sigh fifth settle fifth settle sigh fifth sigh settle sigh fifth ."),
    "hunt":     (37, "settle sigh fifth settle sigh settle fifth settle fifth sigh fifth settle sigh fifth ."),
    "reprise":  (93, "settle sigh fifth sigh fifth settle ."),
    "healing":  (33, "spark spark breath"),
    "healing-wave": (33, "bow bow breath"),
    "healing-approach": (33, "omen omen omen"),
    "approach": (53, "roll roll roll roll roll roll ."),
    "battle":   (61, "brass dark brass open brass dark brass open brass dark brass open brass dark brass open brass dark brass open brass dark ."),
    "victory":  (85, "major lift major lift major lift ."),
}


def close(name, bar):
    # Durations are in dotted-quarter beats. Short links land their D on
    # the new downbeat and let it ring beneath the next soloist.
    last = seconds(6 * bar) - seconds(6 * bar - 3)
    beat = max(.56, min(.96, last))
    parts = []

    def add(part, music, power, art="leg"):
        parts.extend(phrase(part, 0, music, power, art))

    if name == "roll":
        # Preserve the actual horn, rising timpani and cello pickup to bar 60.
        parts = [replace(n, at=n.at - 354) for n in notes if 354 <= n.at < 360]
        return parts, lambda t: seconds(354 + t) - seconds(354), 6

    if name in ("reed", "answer", "rest"):
        if name != "rest":
            add("fl", "E5 D5:2, -:3" if name == "reed" else "A4:2, -:4", .166)
            add("cl", "A4:2, -:4" if name == "reed" else "F4 E4 D4:2, -:2", .131)
        add("vc", "D3:1.5 -:4.5", .269, "pizz")
        add("bn", "-:2 A2! -:3", .186)
        return parts, lambda t: t * .292, 3

    if name in ("lift", "dance", "major"):
        # Pick up the violin anacrusis from bar 15, with its chromatic bass.
        if name == "major":
            add("ob", "E5:2, D5 C#5:2, -", .224)
            add("v2", "A4:3_ G4:2, -", .15)
        elif name == "dance":
            add("bn", "E3:1.5 D3:.5 C#3, -:3", .29)
            add("cl", "G4:2 E4, -:3", .168)
        else:
            add("bn", "D3! -:5", .222)
            add("ob", "D4:2, -:4", .18)
        add("vc", "A2:2 E3 F3:.5 G3:.5 A3:.5 Bb3:.5 C#4", .256)
        add("vn", "-:4 F4, A4+", .334)
        return parts, lambda t: min(t, 3) * beat / 3 + max(0, t - 3) * .229, 6

    if name in ("settle", "sigh", "fifth"):
        # Different paths to D minor from the descending bass. Keep the
        # final D under the harp, then release the bow before the high flute.
        if name == "sigh":
            add("vn", "F5:1.5 E5:.5 D5 A4:2, -", .332)
            add("vc", "F3:2 E3 D3:2, -", .263)
            add("cl", "A4:2, - F4:2, -", .148)
        elif name == "fifth":
            add("vn", "E5 D5:.5 C#5:1.5 D5:2, -", .362)
            add("vc", "A2:2, - D3:2, -", .313)
            add("va", "G4:1.5 E4:1.5 F4:2, -", .183)
        else:
            add("vn", "D5:2.5_ -:3.5", .296)
            add("vc", "D3:2, -:4", .29)
            add("va", "F4:2, -:4", .162)
        add("hn", "A3:4, -:2", .182)
        return parts, lambda t: t * (beat + .17) / 3, 3

    if name == "omen":
        # The bottom drops out of the fairy's answer. The horn borrows
        # the monster's sigh, then the bass of the walk-in takes over.
        add("fl", "F5:2 E5 D5:2, -" if bar == 33 else "G5:1.5 F5:.5 E5 D5:2, -", .162)
        add("cl", "Bb4:2 A4 G4:2, -", .122)
        add("hn", "-:2 A3 Bb3:2, -", .155)
        add("vc", "D3:3_ Eb3:2, -", .145)
        add("cb", "-:3 D2:3_", .12)
        return parts, lambda t: min(t, 3) * .28 + max(0, t - 3) * .39, 6

    if name == "bow":
        # Let the first violins pick up the flute's last A.
        add("fl", "F5:1.5 E5:.5 D5, -:3" if bar == 33 else "G5 E5 D5, -:3", .178)
        add("cl", "Bb4:2, - A4:1.5, -:1.5", .137)
        add("vc", "G2:2 D3 A2:2, -", .18)
        add("va", "-:3 E4:2, -", .135)
        add("vn", "-:4 F4, A4+", .213)
        return parts, lambda t: min(t, 3) * .292 + max(0, t - 3) * .26, 6

    if name in ("spark", "breath"):
        # Answer the fairy's high D with a lower echo. An open A will
        # carry either the fast first bow or the boss's low D pedal.
        if name == "spark":
            add("fl", "F5:1.5 E5:.5 D5, -:2 A4!", .171)
            add("cl", "Bb4:2, - A4:2, -", .144)
            add("hp", "Bb3 F4 D5 A3:2, -", .135)
            add("va", "-:3 C#4:2, -", .128)
            return parts, lambda t: min(t, 3) * .293 + max(0, t - 3) * .238, 6
        add("fl", "C#5:1.5, -:.5 A4! -:3", .16)
        add("hp", "A3:2, -:4", .15)
        return parts, lambda t: t * .26, 3

    # Keep the mode undecided until the oboe answers in D major. Let the
    # brass broaden and die over a dominant rather than cutting the tutti.
    assert name in ("brass", "dark", "open")
    if name == "open":
        add("hn", "D4:3, -:3", .32)
        add("vc", "D3:3, -:3", .26)
        add("v2", "A4:3, -:3", .199)
        return parts, lambda t: t * .291, 3
    add("vn", "G5:1.5 E5:.5 D5 C#5:2, -" if name == "dark" else "E5:2 D5 C#5:2, -", .417)
    add("hn", "A3:2 Bb3 A3:2, -" if name == "dark" else "A3:3 E4:2, -", .39)
    add("vc", "A2:3_ E3:2, -", .385)
    add("cb", "A1:3, -:3", .294)
    add("va", "G4:3_ E4:2, -", .218)
    return parts, lambda t: min(t, 3) * beat / 3 + max(0, t - 3) * .305, 6
