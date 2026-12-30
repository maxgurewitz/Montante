"""The Ford · guests. New instruments for eight of the songs, on trial beside the old versions.

Each function adds to a copy of a finished piece. Bars and tempo stay as they
are, so a listener can change between the two versions at any moment.
"""

import copy
import sys

import autumn
import bosses
import spring
import winter
from score import key

pieces = {}


def dress(name, piece, level=0):
    def put_on(fn):
        p = copy.deepcopy(piece)
        fn(p)
        p.level += level
        p.exits = ""
        pieces[name] = p
        return p
    return put_on


def drop(p, first, last, *parts):
    p.notes = [n for n in p.notes if not (n.part in parts and first * 6 <= n.at < last * 6)]


def hits(p, part, bars, places, power, length=.5):
    for b in bars:
        for t, v in places:
            p.play(part, b, t, length, 60, power * v)


# Legs of bone, and pincers of wood. Each time it divides, more of them click.
@dress("oberek", bosses.oberek, 0)
def centipede(p):
    tune = bosses.whirl
    p.line("xy", 0, tune + "D5! F5! A5! D5:2^ -", .32, octave=1)
    hits(p, "wc", (1, 3, 5), [(4.5, .8), (5, 1), (5.5, 1.2)], .3)
    hits(p, "rt", (7, 15), [(5, 1)], .34, 1)
    hits(p, "wc", range(8, 15), [(2, .7), (5, 1)], .22)
    patter = [(1, 1), (4, .9), (2, .8), (5, .8), (2.5, .7), (5.5, .7), (0.5, .6), (3.5, .6)]
    for b in range(16, 24):
        hits(p, "wc", (b,), sorted(patter[: b - 15]), .26)
    round_ = [bosses.crawl[(b + 1) % 4] for b in range(20, 24)]
    p.line("xy", 20, " | ".join(round_), .32, octave=1)
    # Hardly a leg moves while it lies in the dark.
    for b in (25, 27, 29, 45, 47):
        hits(p, "wc", (b,), [(5, .7), (5.5, 1)], .16)
    hits(p, "wc", (31,), [(2, .5), (3, .6), (4, .8), (4.5, .8), (5, 1), (5.5, 1.1)], .24)
    hits(p, "wc", (49,), [(3, .5), (4, .7), (5, .9), (5.5, 1)], .24)
    for b, low in enumerate(("D5", "Eb5", "E5")):
        for t, up in ((0, 0), (1.5, 0), (3, 12), (4.5, 12)):
            for k, s in enumerate((0, -1, 7)):
                p.play("xy", 32 + b, t + k * .5, .5, key(low) + up + s, .36)
        hits(p, "wc", (32 + b,), [(t, 1) for t in (0, 1.5, 3, 4.5)], .28)
    p.play("rt", 35, 0, 3, 60, .34)
    p.play("rt", 35, 3, 3, 60, .42)
    # The bones wait for the second half of the last dance.
    p.line("xy", 40, " | ".join((tune + bosses.end).split("|")[4:]), .44, octave=1)
    hits(p, "wc", range(36, 43), [(1, .8), (2, 1), (4, .8), (5, 1)], .24)


# Real bells, a long way off. They come nearer for his call, and go on without him.
@dress("sleigh", winter.sleigh, 0.5)
def sleigh(p):
    for n in p.notes:
        if n.part == "gl":
            n.power *= .5
    near = [.5, .55, .6, .62, .65, .65, .7, .7, .72, .75, .8, .85, .85, .9, .9, .95, .95, 1, 1.15, 1.1, 1.2, 1.1, 1, .9, .7, .55, .42, .3]
    for b, v in enumerate(near):
        hits(p, "sb", (b,), [(0, 1), (1.5, .45), (3, .8), (4.5, .5)], .28 * v, 1)


# The hall has a piano. It plays by itself, a little out of tune, until the
# others come through the wall, and again when they have gone.
@dress("mazurka", winter.mazurka, 0.8)
def mazurka(p):
    def piano(first, tune, bass, chords, power):
        p.line("pn", first, tune, power)
        p.line("ps", first, tune, power)
        for n in p.notes:
            if n.part == "ps" and n.at >= first * 6:
                n.pitch += .17
        p.line("pl", first, bass, power * .8)
        p.chords(["pm", "pm2"], first, chords, (2, 4), 1.6, power * .5, "leg")
    p.shaping = [(0, -6), (7, -5), (8, -.8), (15, -.2), (16, -.3), (20, .7), (23, -.6), (24, -5), (28, -6)]
    drop(p, 0, 8, "solo", "va", "v2", "hp")
    piano(0, winter.ghost, "D2:6 | D2:6 | G2:6 | A2:6 | G2:6 | A2:6 | A2:6 | D2:6", winter.hall, .62)
    p.chords(["pm", "pm2"], 8, winter.hall, (2, 4), 1.6, .2, "leg")
    # Only its top strings answer the dancers.
    p.line("pn", 11, "-:2 A5:.5 C#6:.5 E6 C#6 A5 | -:6 | -:6 | -:6 | -:2 A5:.5 D6:.5 F6 D6 A5", .3)
    drop(p, 24, 28, "solo", "va", "v2", "hp", "fl2")
    piano(24, " | ".join(winter.ghost.split("|")[4:]), "G2:6 | A2:6 | A2:6 | D2:6", "Bb3 D4 | A3 C#4 | A3 D4 | A3 D4", .52)


# A tambourine, as for the bears that danced at fairs, and the grinding of teeth.
@dress("goral", bosses.goral, -0.4)
def bear(p):
    hits(p, "tm", range(4, 12), [(1.5, .7), (3, 1), (4.5, .7)], .44, 1)
    hits(p, "tm", (15, 19, 23), [(0, .6), (1.5, .7), (3, .85), (4.5, 1)], .4, 1)
    hits(p, "tm", range(24, 40), [(0, .8), (1.5, .8), (3, 1), (4.5, .8)], .52, 1)
    for b, t, d, v in ((3, 3, 3, .2), (21, 3, 3, .24), (27, 3, 3, .34), (31, 3, 3, .38), (35, 0, 6, .4), (38, 0, 12, .46)):
        p.play("rl", b, t, d, 60, v)


# One stroke of the gong, and he sees nothing more.
@dress("polonaise", bosses.polonaise, 0.2)
def cyclops(p):
    p.play("go", 12, 0, 21, 60, .46)


@dress("wedding", spring.wedding, 0.4)
def wedding(p):
    hits(p, "tg", (0, 4), [(0, 1)], .12, 4)
    hits(p, "tm", range(8, 16), [(2, .8), (4, 1)], .2, 1)
    hits(p, "tg", range(8, 16, 2), [(0, 1)], .17, 4)
    hits(p, "tm", range(24, 27), [(0, .8), (2, .9), (3, .5), (4, 1), (5, .6)], .28, .8)
    hits(p, "tm", (27,), [(0, 1.1)], .28, 2)
    hits(p, "tg", (24, 26), [(0, 1), (3, .7)], .2, 3)


# Hooves. They fall silent while the quarry is alone.
@dress("chase", autumn.chase, 0.6)
def hunt(p):
    trot = [(0, 1), (2, .5), (2.5, .6), (3, .85), (5, .5), (5.5, .6)]
    hits(p, "sn", range(4, 12), trot, .2)
    hits(p, "sn", range(12, 16), trot, .25)
    hits(p, "sn", (23,), [(k * .5, .4 + .06 * k) for k in range(12)], .3)
    hits(p, "sn", range(24, 31), trot, .32)
    hits(p, "sn", (31,), [(0, 1), (3, 1)], .32)


# The cold has a weight, down in the pipes.
@dress("blizzard", winter.blizzard, 0.5)
def blizzard(p):
    upper = {"Dm": "A3 F4", "A7": "A3 E4", "Bb": "Bb3 F4", "Gm": "Bb3 G4", "Eo": "Bb3 E4", "Eb": "Bb3 G4"}
    for b, c in enumerate(winter.gale2):
        for part, pitch in zip(("og2", "og3"), upper[c].split()):
            p.play(part, 16 + b, 0, 6, pitch, .25)
        p.play("og", 16 + b, 0, 6, key(winter.roots[c]) - (12 if key(winter.roots[c]) >= 48 else 0), .37)
    p.play("og", 29, 0, 15, "D2", .22)
    p.play("og2", 29, 0, 15, "A3", .12)


if __name__ == "__main__":
    from year import write

    write(pieces, "ford/trial", sys.argv[1:])
