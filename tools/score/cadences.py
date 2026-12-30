"""Alternative endings for The Ford. The title uses the overture’s own bar numbers."""

from dataclasses import replace

from score import notes, phrase, seconds

# Each entry names the first bar to replace. Finish the current gesture,
# borrowing the falling turn from the tune. The letters describe where
# the bass goes next, rather than the chord that is being left.
exits = {
    "title":    (1,  "reed answer reed answer reed answer rest"),
    "cello":    (9,  "answer reed answer reed answer reed rest"),
    "strings":  (17, "falling rest answer falling reed falling dominant falling dominant"),
    "horns":    (27, "horn falling horn dominant horn falling dominant"),
    "oboe":     (35, "reed answer reed answer sigh rest reed answer rest"),
    # Four Acts has its own bar numbers. The last act leads to the boss
    # directly, so its endings leave the bass on D under the incoming E flat.
    "dawn":     (1,  "sigh settle fifth settle sigh settle fifth settle sigh settle fifth sigh settle fifth settle settle sigh settle fifth settle fifth sigh settle"),
    "pursuit":  (28, "skip pluck skip pluck skip pluck skip pluck "
                     "sigh settle settle sigh sigh settle settle settle "
                     "settle sigh sigh settle sigh fifth sigh settle sigh settle crest"),
    "waltz":    (59, "turn veil turn veil turn veil turn veil turn veil turn veil turn veil turn veil turn veil turn veil turn veil turn"),
    "storm":    (86, "shadow low shadow low shadow low shadow low shadow low shadow low shadow low shadow low shadow low shadow low shadow low shadow low shadow low shadow low shadow low shadow"),
    "merchant": (9,  "dance lift dance lift dance lift"),
    "wave":     (17, "settle sigh fifth sigh fifth settle fifth settle sigh fifth sigh settle sigh fifth settle"),
    "hunt":     (37, "settle sigh fifth settle sigh settle fifth settle fifth sigh fifth settle sigh fifth settle"),
    "reprise":  (93, "settle sigh fifth sigh fifth settle fifth"),
    "healing":  (34, "spark breath"),
    "healing-wave": (33, "echo bow breath"),
    "approach": (53, "roll roll roll roll roll roll ."),
    "battle":   (61, "brass dark brass open brass dark brass open brass dark brass open brass dark brass open brass dark brass open brass dark ."),
    "victory":  (85, "major lift major lift major lift ."),
}


def close(name, bar, clock_at):
    # Durations are in dotted-quarter beats. Short links land their D on
    # the new downbeat and let it ring beneath the next soloist.
    last = clock_at(6 * bar) - clock_at(6 * bar - 3)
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

    if name in ("falling", "dominant", "horn"):
        # Turn the F and B-flat phrases towards the merchant's D minor.
        # The pizzicato pickup anticipates the bassoon's offbeat dance.
        if name == "horn":
            add("hn", "Bb3 A3:2, -:3", .22)
            add("v2", "D5:2, -:4", .139)
        elif name == "falling":
            add("vn", "F5:1.5 E5:.5 D5, -:3", .234)
            add("va", "A3:2, -:4", .131)
        else:
            add("vn", "E5 D5:.5 C#5:1.5, -:3", .212)
            add("cl", "G4:2, -:4", .139)
        add("vc", "A2:1.5 -:4.5", .26, "pizz")
        add("bn", "-:2 A2! -:3", .167)
        return parts, lambda t: t * (beat + .1) / 3, 3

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

    if name == "crest":
        # At the top of the run the leading tone still needs its high D.
        # Hold the bow into the oboe's entrance even on an early clear.
        add("vn", "D6:4_ -:2", .346)
        add("vc", "D3:4_ -:2", .304)
        add("hn", "D4:3_ -:3", .217)
        add("ti", "D3:2 -:4", .307)
        return parts, lambda t: t * .31, 3

    if name in ("skip", "pluck"):
        # The pursuit ends with just the two pursuers and the pizzicato bass.
        if name == "skip":
            add("cl", "F5:1.5 E5:.5 D5! -:3", .224)
            add("bn", "-:2 A2! -:3", .193)
        else:
            add("bn", "A3! F3! D3! -:3", .236)
            add("cl", "A4:2, -:4", .165)
        add("vc", "D3:2 -:4", .334, "pizz")
        add("va", "- A3 -:4", .205, "pizz")
        return parts, lambda t: t * .228, 3

    if name in ("turn", "veil"):
        # Finish a waltz step on the common D of G minor and B flat.
        add("vc", "D3:3, -:3", .252)
        add("va", "-:2 Bb3= -:3", .177)
        if name == "turn":
            add("vn", "F5:1.5 Eb5:.5 D5:2, -:2", .256)
        else:
            add("hn", "Bb3:2 A3:2, -:2", .196)
            add("cl", "D4:3, -:3", .156)
        return parts, lambda t: t * .206, 4

    if name in ("drip", "bank"):
        # Spring. No third, as the tune may be in either mode.
        add("fl", "E5:.5 D5:.5 A4 D5:1.5, -:2.5" if name == "drip" else "A4:2, -:4", .2)
        add("cl" if name == "drip" else "vn", "A4:2, -:4" if name == "drip" else "E5 D5:2, -:3", .17 if name == "drip" else .3)
        add("vc", "D3:2.5, -:3.5", .28)
        add("hp", "D3 A3 D4:2 -:2", .17)
        return parts, lambda t: t * .27, 3

    if name in ("hop", "heel"):
        add("vn" if name == "hop" else "cl", "E5! D5! A4! -:3" if name == "hop" else "A4! E4! D4! -:3", .32 if name == "hop" else .26)
        add("vc", "D3:2 -:4", .36, "pizz")
        add("va", "- A3 -:4", .22, "pizz")
        add("bn", "D3! - A2! -:3", .2)
        return parts, lambda t: t * .22, 3

    if name in ("pipe", "drone"):
        add("ob" if name == "pipe" else "cl", "E5 D5 A4:2, -:2" if name == "pipe" else "E4 D4 A4:2, -:2", .25)
        add("vc", "D3:4, -:2", .28)
        add("hn", "A3:4, -:2", .17)
        return parts, lambda t: t * .27, 3

    if name in ("lament", "hearth"):
        # Autumn. A sigh short enough for the slow bars around it.
        add("vn" if name == "lament" else "cl", "F5 E5 D5:2, -:2" if name == "lament" else "A4 G#4 A4:2, -:2", .32 if name == "lament" else .25)
        add("vc", "D3:4, -:2", .3)
        add("va", "A3:3, -:3", .15)
        add("hp", "D3 A3 D4:2 -:2", .17)
        return parts, lambda t: t * .27, 3

    if name in ("call", "spur"):
        # Autumn. The horn has the last word in the hunt.
        add("hn", "A3= A3= D4:2, -:2" if name == "call" else "D4:3, -:3", .34)
        add("vn", "D5:2, -:4" if name == "call" else "E5! F5! D5:2, -:2", .3)
        add("vc", "D3:2 -:4", .36, "pizz")
        add("bn", "D3! A2! D3! -:3", .22)
        return parts, lambda t: t * .235, 3

    if name in ("stamp", "bow-out"):
        add("vn", "E5^ D5:2^ -:3" if name == "stamp" else "F5 E5 D5:2, -:2", .38)
        add("vc", "A2^ D3:2^ -:3", .4)
        add("cb", "A1^ D2:2^ -:3", .27)
        add("va", "G3^ F3:2^ -:3", .27)
        return parts, lambda t: t * .25, 3

    if name in ("frost", "toll"):
        # Winter. Everything falls onto the bell.
        add("solo" if name == "frost" else "cl", "E5 D5:3, -:2" if name == "frost" else "F4:.5 E4:.5 D4:3, -:2", .34 if name == "frost" else .27)
        add("vc", "D3:3, -:3", .26)
        add("va", "A3:3, -:3", .16)
        add("gl", "A5:2 -:4", .085)
        return parts, lambda t: t * .26, 3

    if name in ("low", "shadow"):
        add("cb", "D2:4, -:2", .217)
        add("vc", "D3:3, -:3", .23, "trem")
        add("hn", "F4:1.5 Eb4:.5 D4:2, -:2" if name == "shadow" else "A3:3, -:3", .267)
        if name == "low":
            add("ti", "D3:1.5 -:4.5", .269)
        return parts, lambda t: t * .262, 3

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

    if name == "echo":
        # Two answering bars for a return to the strings. The oboe takes
        # the flute's turn down an octave, then yields to the violin pickup.
        add("ob", "F4:2 G4 A4:1.5 Bb4:.5 A4, | G4:1.5 F4:.5 E4 D4:2, -", .196)
        add("fl", "-:3 D5:2 F5, | Bb4:2 A4, -:3", .147)
        add("va", "D4:3_ F4:2, - | D4:2, - C#4:2, -", .127)
        add("vc", "Bb2:2 - F3:2 - | G2:2 D3 A2:2 -", .218, "pizz")
        add("hp", "Bb3 F4 D5:2, -:2 | -:3 A3 E4 A4", .125)
        add("vn", "-:6 | -:4 F4, A4+", .213)
        def answer(t):
            if t < 6:
                return seconds(198 + t) - seconds(198)
            return seconds(204) - seconds(198) + min(t - 6, 3) * .292 + max(0, t - 9) * .26
        return parts, answer, 12

    if name == "bow":
        # Let the first violins pick up the flute's last A.
        add("fl", "G5 E5 D5, -:3", .178)
        add("cl", "Bb4:2, - A4:1.5, -:1.5", .137)
        add("vc", "G2:2 D3 A2:2, -", .18)
        add("va", "-:3 E4:2, -", .135)
        add("vn", "-:4 F4, A4+", .213)
        return parts, lambda t: min(t, 3) * .292 + max(0, t - 3) * .26, 6

    if name in ("spark", "breath"):
        # Answer the fairy's high D with a lower echo before the Hunt.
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
