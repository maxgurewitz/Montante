"""The Ford · voices. A choir for three of the songs, on trial with either set of instruments."""

import copy
import sys

import bosses
import dress
import winter
from choir import Choir, guard, hall, storm


def blizzard(piece):
    p = copy.deepcopy(piece)
    c = p.choir = Choir(storm, seed=41)
    # Men, under the horns.
    c.sing(8, "men", .56,
        T="A3:3 A3:1.5 A3:1.5 | Bb3:3 D4:1.5 D4:1.5 | Bb3:3 Bb3:1.5 Bb3:1.5 | C#4:3 E4:1.5 -:1.5",
        B="D3:3 D3:1.5 D3:1.5 | Bb2:3 Bb2:1.5 Bb2:1.5 | E3:3 E3:1.5 E3:1.5 | A2:3 A2:1.5 -:1.5")
    # The storm drops, and women can be heard a long way off, under the traveller's fiddle.
    c.sing(12, "far", .34,
        S="F5:3 D5:1.5 C5:1.5 | A4:4 -:2 | Bb4:3 D5:1.5 D5:1.5 | C#5:4 -:2",
        A="A4:3 A4:1.5 A4:1.5 | F4:4 -:2 | G4:3 Bb4:1.5 Bb4:1.5 | G4:4 -:2")
    # All of them. The second line of the hymn returns to the words of the first.
    c.sing(16, "hymn", .72,
        S="F5:3 F5:2 E5 | D5:3 D5:1.5 -:1.5 | Bb4:3 D5:2 C5 | A4:3 A4:1.5 -:1.5",
        A="A4:3 A4:2 A4 | F4:3 F4:1.5 -:1.5 | F4:3 F4:2 F4 | E4:3 E4:1.5 -:1.5",
        T="D4:3 D4:2 D4 | A3:3 A3:1.5 -:1.5 | Bb3:3 Bb3:2 Bb3 | C#4:3 C#4:1.5 -:1.5",
        B="D3:3 D3:2 D3 | D3:3 D3:1.5 -:1.5 | Bb2:3 Bb2:2 Bb2 | A2:3 A2:1.5 -:1.5")
    c.sing(20, "hymn", .76,
        S="F5:3 E5:1.5 D5:1.5 | F5:3 F5:1.5 -:1.5 | G5:3 E5:2 E5 | E5:3 G5:1.5 -:1.5",
        A="A4:3 A4:1.5 A4:1.5 | Bb4:3 Bb4:1.5 -:1.5 | Bb4:3 Bb4:2 Bb4 | C#5:3 C#5:1.5 -:1.5",
        T="D4:3 D4:1.5 D4:1.5 | D4:3 F4:1.5 -:1.5 | E4:3 G4:2 G4 | E4:3 E4:1.5 -:1.5",
        B="D3:3 D3:1.5 D3:1.5 | Bb2:3 Bb2:1.5 -:1.5 | E3:3 E3:2 E3 | A2:3 A2:1.5 -:1.5")
    c.sing(24, "plea", .84,
        S="G5:3 F5:1.5 G5:1.5 | G5:3 F5:1.5 Eb5:1.5 | E5:3 E5:2 G5 | C#5:3 E5:1.5 E5:1.5",
        A="Bb4:3 Bb4:1.5 Bb4:1.5 | Bb4:3 Bb4:1.5 Bb4:1.5 | C#5:3 C#5:2 C#5 | A4:3 G4:1.5 G4:1.5",
        T="D4:3 D4:1.5 D4:1.5 | Eb4:3 Eb4:1.5 G4:1.5 | E4:3 E4:2 E4 | E4:3 C#4:1.5 C#4:1.5",
        B="G3:3 D3:1.5 G3:1.5 | Eb3:3 Bb2:1.5 Eb3:1.5 | A2:3 A3:2 A3 | A2:3 A2:1.5 A2:1.5")
    # Three shouts with the drums.
    c.sing(28, "blows", .9, S="F5:1.7 -:.3 E5:1.7 -:.3 D5:1.8 -:.2", A="A4:1.7 -:.3 G4:1.7 -:.3 F4:1.8 -:.2",
        T="D4:1.7 -:.3 C#4:1.7 -:.3 A3:1.8 -:.2", B="D3:1.7 -:.3 A2:1.7 -:.3 D3:1.8 -:.2")
    # What the wind leaves of them.
    c.sing(29, "far", .3, A="D4:3 D4:1.5 D4:1.5 | Eb4:4 -:2 | D4:4 -:2", T="A3:3 A3:1.5 A3:1.5 | Bb3:4 -:2 | A3:4 -:2")
    # Those who have the same tune make way.
    p.seat(16, 28, tr=-2.5, ob=-4, tb=-1, og2=-2, og3=-2)
    return p


# The giant's guard of honor, all men. They sing his praises until he trips, and
# start again as if nothing had happened.
def polonaise(piece):
    p = copy.deepcopy(piece)
    c = p.choir = Choir(guard, seed=43, level=4)
    p.level += .2

    # Two lines of tenors over the basses, with the same words.
    def men(bar, text, power, high, low, B, unsung=0):
        c.sing(bar, text, power, unsung, T=high, B=B)
        c.sing(bar, text, power * 0.9, unsung, T=low)

    men(1, "step", .61, "-:3 D4:1.5 D4:1 -:.5 | -:3 Eb4:1.5 Eb4:1 -:.5", "-:3 A3:1.5 A3:1 -:.5 | -:3 Bb3:1.5 Bb3:1 -:.5", "-:3 D3:1.5 D3:1 -:.5 | -:3 Eb3:1.5 Eb3:1 -:.5")
    high = "F4:2 F4 F4:2 - | G4:2 G4 G4:2 - | E4:2 E4 G4:2 - | F4:2 F4 D4 -:2"
    low = "D4:2 D4 D4:2 - | D4:2 D4 D4:2 - | C#4:2 C#4 C#4:2 - | D4:2 D4 A3 -:2"
    bass = "D3:2 D3 A2:2 - | G3:2 G3 D3:2 - | A2:2 A2 A3:2 - | D3:2 D3 A2 -:2"
    men(4, "king", .66, high, low, bass)
    high2 = "F4:2 F4 F4:2 - | F4:2 F4 F4:2 - | G4:2 G4 E4:2 -"
    low2 = "C4:2 C4 C4:2 - | D4:2 D4 D4:2 - | Bb3:2 Bb3 Bb3:2 -"
    bass2 = "F3:2 F3 C3:2 - | Bb2:2 Bb2 F3:2 - | E3:2 E3 E3:2 -"
    # He goes down the stairs before the last word is out.
    men(8, "might", .72, high2 + " | E4 E4 -:4", low2 + " | C#4 C#4 -:4", bass2 + " | A2 A2 -:4", unsung=1)
    # On tiptoe, so that he won't hear how sorry they are.
    c.sing(12, "sorry", .3, T="D4:2 D4:1.5 -:2.5 | Eb4:2 C4:1.5 -:2.5 | D4:2 D4:1.5 -:2.5 | Eb4:2 Eb4:1.5 -:2.5",
        B="Bb2:2 Bb2:1.5 -:2.5 | F3:2 F3:1.5 -:2.5 | G3:2 G3:1.5 -:2.5 | Eb3:2 Eb3:1.5 -:2.5")
    p.seat(4, 12, tb=-1.5, hn=-1.5)
    p.seat(18, 26, tb=-1.5, hn=-1.5)
    men(18, "king", .9, high, low, bass)
    men(22, "might", .95, high2 + " | E4:2 G4 E4 -:2", low2 + " | C#4:2 C#4 C#4 -:2", bass2 + " | A2:2 A2 A2 -:2")
    return p


# The dancers themselves. They come through the wall behind the orchestra, and
# their last words are the ones they came in with.
def mazurka(piece):
    p = copy.deepcopy(piece)
    c = p.choir = Choir(hall, seed=47, level=6)
    c.sing(8, "dance", .44, S="A4:2 A4:2 A4:2 | B4:5 - | Bb4:2 Bb4:2 Bb4:2 | C#5:4 -:2", A="F4:2 F4:2 F4:2 | F4:5 - | G4:2 G4:2 G4:2 | G4:4 -:2")
    c.sing(12, "dance", .48, S="D5:2 D5:2 D5:2 | C#5:5 - | D5:2 A4:2 C#5:2 | D5:4 -:2", A="G4:2 G4:2 G4:2 | E4:5 - | F4:2 F4:2 E4:2 | F4:4 -:2")
    # For eight bars they are alive, and the men are with them.
    c.sing(16, "lamps", .66, S="D5:2 D5:2 Bb4:2 | C5:4 -:2 | Bb4:2 Bb4:2 Eb5:2 | D5:4 -:2", A="G4:2 G4:2 G4:2 | F#4:4 -:2 | G4:2 G4:2 G4:2 | F#4:4 -:2")
    c.sing(16, "lamps", .52, T="D4:2 D4:2 D4:2 | A3:4 -:2 | Bb3:2 Bb3:2 Bb3:2 | A3:4 -:2", B="G3:2 G3:2 G3:2 | F#3:4 -:2 | Eb3:2 Eb3:2 Eb3:2 | D3:4 -:2")
    c.sing(20, "lamps", .69, S="Eb5:2 Eb5:2 C5:2 | D5:4 -:2 | Bb4:2 C#5:2 Bb4:2 | A4:4 -:2", A="G4:2 G4:2 G4:2 | F4:4 -:2 | E4:2 G4:2 G4:2 | E4:4 -:2")
    c.sing(20, "lamps", .57, T="C4:2 C4:2 C4:2 | Bb3:4 -:2 | Bb3:2 E4:2 E4:2 | C#4:4 -:2", B="C3:2 C3:2 C3:2 | Bb2:4 -:2 | E3:2 E3:2 E3:2 | A2:4 -:2")
    c.sing(24, "dance", .46, S="Bb4:2 Bb4:2 Bb4:2 | A4:5 - | A4:2 A4:2 A4:2 | A4:4 -:2", A="G4:2 G4:2 G4:2 | E4:5 - | F4:2 F4:2 E4:2 | D4:4 -:2")
    # The violins shimmer on the very notes the women sing, and would hide them.
    p.seat(8, 16, vn=-9, solo=-2, fl=-5, hn=-2, ob=-2)
    p.seat(16, 24, vn=-2, fl=-3, cl=-3, hn=-2, v2=-2)
    return p


pieces = {}
for name, sing, old, level in (("blizzard", blizzard, winter.blizzard, 1.1), ("polonaise", polonaise, bosses.polonaise, .5), ("mazurka", mazurka, winter.mazurka, 0)):
    pieces[name] = sing(dress.pieces[name])
    other = pieces[f"{name}-old"] = sing(old)
    other.exits = ""
    other.level += level

if __name__ == "__main__":
    from year import write

    for name in ("blizzard", "polonaise", "mazurka"):
        print(f"{name}:", *pieces[name].choir.words(), sep="\n  ")
    write(pieces, "ford/sung", sys.argv[1:])
