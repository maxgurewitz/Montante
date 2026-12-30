"""The Ford · voices. A choir for The Blizzard, on trial with either set of instruments."""

import copy
import sys

import dress
import winter
from choir import Choir, storm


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


pieces = {"blizzard": blizzard(dress.pieces["blizzard"]), "blizzard-old": blizzard(winter.blizzard)}
pieces["blizzard-old"].exits = ""
pieces["blizzard-old"].level += 1.1

if __name__ == "__main__":
    from year import write

    for line in pieces["blizzard"].choir.words():
        print(line)
    write(pieces, "ford/sung", sys.argv[1:])
