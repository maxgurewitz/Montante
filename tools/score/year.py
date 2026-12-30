"""The Ford · the year. A first wave for spring, autumn and winter, beside First Light in summer.

Each piece takes the tune's falling turn, F–E–D, through another season. They
are sketches to listen to: each repeats from its last bar, but has no
interlude or alternative endings yet. Concert pitch, six eighths to a bar.
"""

import sys
from pathlib import Path

import numpy as np
import phrasing
import player
import score
from player import SR


class Piece:
    def __init__(self, beats, lean, shaping, offsets, crest, seed, level=0, gentle_from=99):
        self.notes = []
        self.shaping, self.offsets, self.crest, self.seed, self.gentle_from = shaping, offsets, crest, seed, gentle_from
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
        self.grid = np.r_[0, np.cumsum(steps)].tolist()

    def seconds(self, t):
        return score.seconds(t, self.grid)

    def line(self, part, bar, music, power, art="leg"):
        self.notes.extend(score.phrase(part, bar, music, power, art))

    def play(self, part, b, t, d, pitch, power, art="leg"):
        self.notes.append(score.Note(part, b * 6 + t, d, score.key(pitch), power, art))

    # Bring one desk forward, or move it back, between two bars.
    def balance(self, part, first, last, factor):
        for n in self.notes:
            if n.part == part and first * 6 <= n.at < last * 6:
                n.power *= factor

    def render(self):
        dry = np.zeros((int((self.grid[-1] + 3.4) * SR), 2), dtype="f")
        for _, i, left, right in phrasing.performance(
            self.notes, self.seconds, self.offsets, tight_from=99, gentle_from=self.gentle_from, crest=self.crest, seed=self.seed
        ):
            dry[i : i + len(left), 0] += left
            dry[i : i + len(right), 1] += right
        mix, _, _ = player.shape_mix(player.hall(dry), self.seconds, self.shaping)
        # Begin with the first bow stroke, and let the hall ring out.
        mix = mix[round(0.16 * SR) :]
        mix[-SR:] *= np.linspace(1, 0, SR)[:, None] ** 1.5
        return mix * 10 ** (self.level / 20)


# fmt: off
# Spring. The Thaw: D major that keeps slipping back to minor. The flutes
# run the falling turn as water, one drop at a time and then without a break.
thaw = Piece(
    [(98,89),(85,92),(86,83),(82,100), (84,77),(79,81),(78,77),(81,93),
     (89,76),(77,75),(81,74),(76,85), (87,77),(75,77),(79,75),(83,96),
     (81,74),(75,73),(74,79),(85,100), (96,88),(90,109)],
    {0:[(4.5,6,1.12)],3:[(4,6,1.2)],8:[(0,2.5,1.2),(2.5,3,.62)],10:[(0,2.5,1.16),(2.5,3,.66)],12:[(0,2.5,1.22),(2.5,3,.62)],
     15:[(4,6,1.16)],16:[(3,5,1.18)],17:[(0,2.5,1.16),(2.5,3,.66)],19:[(4.5,6,1.15)],20:[(0,2.5,1.15),(2.5,3,.7)],21:[(4,6,1.2)]},
    [(0,4),(2,3.2),(4,1.2),(7,-.3),(8,-.6),(11,-.3),(12,-1.2),(15,-.4),(16,.3),(18,.3),(20,.2),(22,2.5)],
    {("vn",48):.05,("vn",72):.05,("vn",99):.05,("cl",24):.04}, crest=16*6+3, seed=512, level=-1)
p=thaw
p.line("fl",0,"""
 F#5:.5 E5:.5 D5:.5 A4:.5 D5:.5 E5:.5 F#5:1.5, -:1.5 | -:3 F#5:.5 E5:.5 D5:.5 B4:.5 D5:.5 F#5:.5 |
 B5:.5 A5:.5 F#5:.5 D5:.5 F#5:.5 A5:.5 G5:1.5, -:1.5 | -:3 G5:.5 E5:.5 C#5:.5 A4:.5 C#5:.5 E5:.5 |
 F#5:.5 E5:.5 D5:.5 A4:.5 D5:.5 E5:.5 F#5:1.5, -:1.5 | G5:.5 F#5:.5 D5:.5 B4:.5 D5:.5 F#5:.5 G5:1.5, -:1.5 |
 -:3 B5:.5 A5:.5 G5:.5 E5:.5 G5:.5 A5:.5 | -:3 G5:.5 E5:.5 C#5:.5 A4:.5 C#5:.5 E5:.5
""",[.2,.2,.23,.2,.17,.17,.18,.19])
p.line("fl2",0,"""
 -:3 A4:.5 B4:.5 D5:.5 E5:.5 D5:.5 B4:.5 | A4:.5 B4:.5 D5:.5 F#5:.5 D5:.5 B4:.5 A4:1.5, -:1.5 |
 -:3 D5:.5 B4:.5 G4:.5 B4:.5 D5:.5 E5:.5 | E5:.5 D5:.5 C#5:.5 A4:.5 C#5:.5 E5:.5 G5:1.5, -:1.5 |
 -:3 A4:.5 B4:.5 D5:.5 E5:.5 D5:.5 A4:.5 | -:3 B4:.5 D5:.5 G5:.5 F#5:.5 D5:.5 B4:.5 |
 B4:.5 D5:.5 E5:.5 G5:.5 E5:.5 D5:.5 B4:1.5, -:1.5 | A4:.5 C#5:.5 E5:.5 G5:.5 E5:.5 C#5:.5 A4:1.5, -:1.5
""",[.17,.2,.18,.2,.14,.14,.15,.16])
# Once the ice is gone the two flutes share every bar, above the tune.
water = ["F#5 A5 D6 A5 F#5 E5|D5 F#5 A5 F#5 D5 A4","F#5 B5 D6 B5 F#5 D5|B4 D5 F#5 B5 F#5 D5",
         "G5 B5 D6 B5 G5 F#5|D5 G5 B5 G5 D5 B4","A5 C#6 E6 C#6 A5 G5|E5 A5 C#6 A5 E5 C#5",
         "F5 A5 D6 A5 F5 E5|D5 F5 A5 F5 D5 A4","F5 Bb5 D6 Bb5 F5 D5|Bb4 D5 F5 Bb5 F5 D5",
         "G5 Bb5 D6 Bb5 G5 F5|D5 G5 Bb5 G5 D5 Bb4","A5 C#6 E6 C#6 A5 G5|E5 A5 C#6 A5 E5 C#5",
         "A5 D6 F#6 D6 A5 F#5|D5 F#5 A5 D6 A5 F#5","B5 D6 G6 D6 B5 G5|D5 G5 B5 G5 D5 B4",
         "B5 E6 G6 E6 B5 G5|E5 G5 B5 G5 E5 D5","C#6 E6 G6 E6 C#6 A5|G5 E5 C#5 A4 C#5 E5"]
for j, pair in enumerate(water):
    for part, start, cell in zip(("fl","fl2"), (0,3), pair.split("|")):
        for k, pitch in enumerate(cell.split()):
            p.play(part, 8+j, start+k/2, .5, pitch, [.158,.12,.128,.142,.118,.112][k]*(1.18 if j>=8 else 1), "lift" if k==5 else "leg")
p.line("fl",20,"F#5:.5 E5:.5 D5:.5 A4:.5 D5:.5 E5:.5 F#5:1.5, -:1.5 | -:3 G5:.5 E5:.5 C#5:.5 A4:.5 C#5:.5 E5:.5",[.19,.18])
p.line("fl2",20,"-:3 A4:.5 B4:.5 D5:.5 E5:.5 D5:.5 B4:.5 | A4:.5 B4:.5 D5:.5 E5:.5 D5:.5 B4:.5 A4:1.5, -:1.5",.155)
# Drops from the eaves.
p.line("vn",0,"-:5 A5 | -:2 F#5 -:3 | -:4 D5 - | -:2 E5 -:2 C#5 | -:4 A5 - | -:2 G5 -:3 | -:5 E5 | -:2 E5 -:3",.2,"pizz")
p.line("v2",0,"D5 -:5 | -:4 D5 - | B4 -:5 | -:4 A4 - | - F#4 A4 - F#4 A4 | - G4 B4 - G4 B4 | - G4 B4 - G4 B4 | - G4 C#5 - E4 G4",.19,"pizz")
p.line("va",2,"-:3 G4 -:2 | E4 -:2 G4 -:2 | D4 -:2 D4 -:2 | D4 -:2 D4 -:2 | E4 -:2 E4 -:2 | E4 -:2 C#4 -:2",.21,"pizz")
p.line("hp",0,"D3:2 -:4 | -:6 | G2:2 D3 B3:2 - | A2:2 E3 C#4:2 - | D3:2 A3 F#4:2 - | D3:2 B3 G4:2 - | E3:2 B3 G4:2 - | A2:2 E3 C#4:2 -",[.2,.2,.18,.18,.17,.17,.17,.19])
p.line("vc",4,"D3 -:5 | D3 -:5 | E3 -:5 | A2 -:2 A2 -:2",.3,"pizz")
# The clarinet finds the tune in the running water.
p.line("cl",4,"F#4:2.5_ E4:.5 D4:1.5, -:.5 A3 | B3:1.5 D4:.5 G4 B4:2, A4 | G4:1.5 F#4:.5 E4 B4:2_ G4 | A4:1.5 G4:.5 E4 C#4:2, -",[.3,.28,.31,.27])
p.line("hn",6,"-:3 E4:2, - | E4:3_ C#4:2, -",[.14,.17])
p.line("vn",8,"""
 F#5:2.5_ E5:.5 D5:1.5, -:.5 A4 | B4:1.5 C#5:.5 D5 F#5:2, B4 |
 G5:2.5_ F#5:.5 E5 D5 B4 | A4:1.5 B4:.5 C#5 E5:2, A4 |
 F5:2.5_ E5:.5 D5:2, C5 | Bb4:1.5 C5:.5 D5 F5:2 G5 |
 Bb5:2_ A5 G5:1.5 F5:.5 D5 | C#5:1.5 D5:.5 E5 G5:2, E5 |
 F#5:1.5 G5:.5 A5 D6:2_ B5 | B5:2.5_ A5:.5 G5 F#5 E5 |
 G5:2 F#5 E5:1.5 D5:.5 B4 | C#5:2 E5 A5:1.5 G5:.5 E5 |
 F#5:2.5_ E5:.5 D5:2, - | -:6
""",[.44,.38,.43,.36,.4,.4,.45,.4,.52,.48,.42,.44,.32,.3])
p.line("vc",8,"""
 D3:3_ A3:2 F#3 | B2:2 F#3 B3:2, - | G3:1.5 A3:.5 B3 D4:2 B3 | A3:3_ G3:2 E3 |
 F3:2 A3 D4:2 C4 | Bb3:3_ F3:2 D3 | G3:2 Bb3 D4:1.5 C4:.5 Bb3 | A3:2 E3 C#3:2, - |
 F#3:3_ A3:2 D4 | G3:2 B3 D4:2 B3 | E3:2 G3 B3:2 D4 | A3:3_ G3:2 E3 | D3:3_ -:3
""",[.33,.31,.35,.32,.35,.33,.36,.32,.38,.37,.36,.36,.24])
p.line("cb",8,"D2:3, -:3 | B1:3, -:3 | G2:3, -:3 | A1:3, -:3 | D2:3, -:3 | Bb1:3, -:3 | G1:3, -:3 | A1:3, -:3 | F#2:3, -:3 | G1:3, -:3 | E2:3, -:3 | A1:4, -:2 | D2:3, -:3",.2)
for j,(low,high) in enumerate([("A3 D4","F#4 A4"),("B3 D4","F#4 B4"),("B3 D4","G4 B4"),("C#4 E4","G4 A4"),
                               ("A3 D4","F4 A4"),("Bb3 D4","F4 Bb4"),("Bb3 D4","G4 Bb4"),("C#4 E4","G4 A4"),
                               ("A3 D4","F#4 A4"),("B3 D4","G4 B4"),("B3 D4","G4 B4"),("C#4 E4","G4 A4")]):
    a,b=low.split(); c,d=high.split()
    for t,k in ((1,a),(2,b),(4,a),(5,b)): p.play("va",8+j,t,1,k,.19,"portato")
    for t,k in ((1,c),(2,d),(4,c)): p.play("v2",8+j,t,1,k,.165,"portato")
p.line("hn",8,"A3:3_ -:3 | D4:3_ B3:2, - | D4:3_ -:3 | E4:2 C#4 A3:2, - | A3:3_ D4:2, - | D4:3_ Bb3:2, - | D4:3_ Bb3:2, - | E4:3_ C#4:2, - | D4:3_ F#4:2, - | G4:3_ D4:2, - | E4:3_ B3:2, - | E4:2 C#4 A3:2, - | A3:4_ -:2",[.2,.2,.21,.21,.22,.22,.24,.24,.29,.29,.27,.27,.2])
p.line("ob",9,"-:3 D5 C#5 B4 | -:6 | -:3 A4:.5 B4:.5 C#5 E5, | D5:3_ -:3 | -:3 D5:1.5 C5:.5 Bb4 | D5:3_ -:3 | E5:3_ -:3 | A5:3_ F#5:2, - | G5:3_ D5:2, - | B4:2 D5 G5:2, - | E5:3_ C#5:2, - | D5:3_ -:3",[.17,.17,.18,.17,.19,.2,.2,.21,.2,.2,.19,.16])
p.line("cl",8,"D4:3_ A4:2, - | F#4:3, -:3 | B4:3_ -:3 | E4:3_ C#5:2, - | A4:3_ -:3 | F4:2, - D4:2, - | G4:3_ -:3 | E4:3_ A4:2, - | F#4:3_ A4:2, - | B4:3_ G4:2, - | G4:3_ E4:2, - | G4:3_ -:3 | F#4:3_ A4:2, -",.17)
p.line("bn",16,"F#2:3_ A2:2 D3 | G2:3_ B2:2 D3 | E3:3_ G3:2 E3 | A2:3_ E3:2 C#3 | D3:3_ -:3",.21)
p.line("hp",16,"F#2:2 D3 A3:2 D4 | G2:2 D3 B3:2 D4 | E2:2 B2 G3:2 B3 | A2:2 E3 C#4:2 E4 | D3:2 A3 F#4:2 - | A2:2 E3 A3:2 -",[.25,.25,.23,.25,.2,.18])
p.line("v2",20,"-:4 A4 - | -:2 C#5 -:3",.19,"pizz")
p.play("gl",16,3,2,"D6",.075); p.play("gl",20,3,2,"A5",.05)

# Autumn. Dumka: a slow lament, broken into by a dance that cannot stay.
# The raised fourth, G#, belongs to the players at the village inn.
dumka = Piece(
    [(82,72,70),(72,70,76),(70,68,78),(74,70,90), (78,70,68),(68,68,72),(70,68,76),(80,72,92),
     (41,39,40),(40,39,45),(40,39,39),(40,39,45),(41,38,38),(39,38,42),(41,39,42),(43,42,58),(52,56,62),(72,76,96),
     (84,73,71),(71,70,77),(72,70,80),(84,78,104)],
    {0:[(0,3,1.12)],1:[(2,3.5,1.1)],4:[(0,3,1.12)],8:[(0,1.5,1.14)],10:[(0,1.5,1.14)],12:[(0,1.5,1.15)],14:[(0,1.5,1.2)],18:[(0,3,1.14)]},
    [(0,-1.4),(3,-1.8),(4,-.8),(7,-1.6),(8,-.7),(12,.6),(14,1),(15,.4),(17,-1.2),(18,.1),(20,0),(22,-1.8)],
    {("vc",0):.05,("vc",24):.05,("vn",108):.05,("cl",21):-.03}, crest=18*6, seed=733, level=-1)
p=dumka
p.line("vc",0,"""
 F4:3_ E4 D4:2, | Bb3:2 D4:1.5 C4:.5 Bb3:2, | A3:2 G#3 A3 F4 E4 | D4:4_ -:2 |
 A4:3_ G4 F4:2, | E4:1.5 F4:.5 G4:2 Bb3:2, | A3 C#4 E4:2 G4 E4 | D4:4_ -:2
""",[.46,.4,.42,.36,.48,.42,.45,.36])
p.line("cl",0,"-:6 | -:6 | -:6 | -:2 A4:.5 Bb4:.5 A4 G#4 A4, | C5:3_ Bb4 A4:2, | G4:1.5 A4:.5 Bb4:2 G4:2, | E4:3_ C#5:2 A4 | F4:3 A4:.5 Bb4:.5 A4 G#4",[.2,.2,.2,.26,.27,.26,.25,.26])
p.line("hp",0,"""
 D3:2 A3 D4 F4:2, | G2:2 D3 G3 Bb3:2 | A2:2 E3 A3 C#4:2 | D3 A3 D4 F4 A4:2 |
 F2:2 C3 F3 A3:2 | C3:2 G3 Bb3 E4:2 | A2:2 E3 G3 C#4:2 | D3 A3 D4 F4:3
""",[.23,.22,.22,.2,.24,.23,.23,.2])
for j,(low,high) in enumerate([("A3","D4"),("Bb3","D4"),("A3","C#4"),("A3","D4"),("C4","F4"),("Bb3","E4"),("A3","C#4"),("A3","D4")]):
    for t in (2,4):
        p.play("va",j,t,1.5,low,.2,"pizz"); p.play("v2",j,t,1.5,high,.18,"pizz")
p.line("cb",0,"D2:3, -:3 | G1:3, -:3 | A1:3, -:3 | D2:4_ -:2 | F2:3, -:3 | C2:3, -:3 | A1:4_ -:2 | D2:4_ -:2",.2)
p.line("hn",4,"A3:4_ -:2 | G3:4_ -:2 | E3:4_ -:2 | F3:4_ -:2",.15)
# Now everybody dances. The turn is over before it can be sad.
p.line("vn",8,"""
 C5:1.5^ D5:.5 F5:2, E5! D5! | C5:1.5^ A4:.5 F4:2, -:2 | D5:1.5^ E5:.5 F5:2, D5! Bb4! | G4:1.5^ C5:.5 E5:2, -:2 |
 A5:1.5^ G5:.5 F5! E5! D5! F5! | G5:1.5^ F5:.5 D5:2, Bb4:2, | Bb5:1.5^ A5:.5 G#5! F5! E5! D5! | C#5:1.5^ D5:.5 E5:2, -:2 |
 A5:2_ G5:2 E5:2 | C#5:4_ -:2 |
 F5:3_ E5 D5:2, | Bb4:2 D5:1.5 C5:.5 Bb4:2, | A4 G#4 A4 C#5 E5:2 | D5:4_ -:2
""",[.42,.38,.42,.38,.48,.45,.5,.42,.4,.32,.48,.43,.42,.3])
p.line("cl",8,"A4:1.5! -:.5 A4! -:3 | -:4 A4:.5 Bb4:.5 C5! | F4! - Bb4! -:3 | -:4 C5:.5 D5:.5 E5! | F5! - D5! -:3 | Bb4! - G4! -:3 | D5! - D5! -:3 | -:3 A4:.5 B4:.5 C#5! E5! | E5:4_ -:2 | G4:4_ -:2",[.2,.25,.2,.25,.23,.22,.24,.26,.2,.18])
p.line("ob",9,"-:4 F5:.5 G5:.5 A5! | -:6 | -:4 E5:.5 F5:.5 G5! | F5! - A5! -:3 | D5! - Bb4! -:3 | F5! - F5! -:3 | -:3 C#5:.5 D5:.5 E5! A5! | C#5:4_ -:2 | E5:4_ -:2",[.21,.2,.21,.19,.19,.21,.22,.18,.16])
p.line("fl",12,"A5! - F5:.5 G5:.5 A5! D6! A5! | Bb5! - G5! D5! G5! Bb5! | F5! - Bb5:.5 C6:.5 D6! Bb5! G#5! | A5! -:5",.18)
for j,(bass,fifth,low,high) in enumerate([("F2","C3","A3","C4"),("F2","C3","A3","C4"),("Bb2","F3","Bb3","D4"),("C3","G2","Bb3","E4"),
                                         ("D3","A2","A3","F4"),("G2","D3","Bb3","D4"),("Bb2","F3","Ab3","D4"),("A2","E3","A3","C#4")]):
    p.play("vc",8+j,0,1.5,bass,.4,"pizz")
    if j%2: p.play("vc",8+j,4,1.5,fifth,.32,"pizz")
    for t in ((2,4) if j%2==0 else (2,)):
        p.play("va",8+j,t,1,low,.27,"portato"); p.play("v2",8+j,t,1,high,.24,"portato")
p.line("cb",8,"F2:1.5, -:4.5 | F2:1.5, -:4.5 | Bb1:1.5, -:4.5 | C2:1.5, -:4.5 | D2:1.5, -:4.5 | G1:1.5, -:4.5 | Bb1:1.5, -:4.5 | A1:3, -:3 | A1:5_ - | A1:4_ -:2 | D2:3, -:3 | G1:3, -:3 | A1:3, -:3 | D2:4_ -:2",[.27]*8+[.24,.2,.22,.21,.22,.18])
p.line("bn",8,"F3! - C3! -:3 | F3! -:5 | Bb2! - F3! -:3 | C3! -:5 | D3! - A3! -:3 | G3! - D3! -:3 | Bb2! - F3! -:3 | A2:2, -:4 | A3:4_ -:2 | A2:4_ -:2",.25)
# A horn from the far side of the valley. The hunt is coming.
p.line("hn",11,"-:2 G4! G4:2, - | -:6 | -:6 | -:6 | -:2 E4! E4:2, - | A3:4_ -:2 | A3:4_ -:2 | A3:4_ -:2 | G3:4_ -:2 | G3:4_ -:2 | F3:4_ -:2",[.23,.2,.2,.2,.26,.2,.17,.19,.19,.2,.16])
# The violins remember the lament, with the cello singing against them.
p.line("vc",16,"C#4:4_ -:2 | A3:3_ G3 E3:2, | D3:2 A3:2 F4:2, | G3:2 Bb3:2 D4:2, | C#4:2 E4 C#4 G3:2 | F3:3_ A3:2, -",[.3,.29,.37,.36,.38,.26])
p.line("va",16,"G3:4_ -:2 | E3:4_ -:2 | A3:4_ -:2 | Bb3:4_ -:2 | E3:4_ -:2 | A3:4_ -:2",.19)
p.line("v2",16,"E4:4_ -:2 | G4:4_ -:2 | A4:3_ F4:2, - | G4:4_ -:2 | G4:3_ E4:2, - | F4:4_ -:2",.21)
p.line("hp",18,"D3:2 A3 D4 F4:2 | G2:2 D3 G3 Bb3:2 | A2:2 E3 G3 C#4:2 | D3 A3 D4 F4 A4:2",.23)
p.line("cl",19,"D4:4_ -:2 | -:3 E4 G4:2, | -:2 A4:.5 Bb4:.5 A4 G#4 A4,",[.17,.18,.24])
p.play("ti",8,0,1.5,"F2",.2); p.play("ti",12,0,1.5,"D3",.24); p.play("ti",15,0,2,"A2",.27); p.play("ti",18,0,2,"D3",.16)

# Winter. Under Ice: the turn is almost frozen, one note to a bar. Open
# fifths in the harp, and a slow song in the depths, as if from the riverbed.
ice = Piece(
    [(112,108),(114,106),(108,110),(104,106),(106,120), (110,98),(98,98),(100,110),(104,118),
     (104,98),(98,97),(96,97),(97,104),(108,100),(99,100),(106,124), (112,108),(114,126)],
    {5:[(0,3,1.1)],8:[(4.5,6,1.1)],13:[(0,3,1.1)],15:[(4,6,1.15)],17:[(4,6,1.1)]},
    [(0,0),(1,-1),(4,-1.4),(6,-1.4),(8,-1.6),(9,-2),(12,-1.8),(13,-1),(15,-1.4),(16,-2),(18,-1.5)],
    {("solo",6):.05,("solo",30):.05,("vc",54):.05,("solo",81):.04}, crest=13*6, seed=911, level=-3)
p=ice
p.line("solo",1,"""
 F5:5_ E5 | D5:4_ -:2 | -:1.5 Bb4:1.5 D5:2 C5 | A4:5_ - |
 F5:3_ E5:1.5 D5:1.5 | F5:2 G5 Bb5:2_ A5 | G5:3_ E5:2, - | -:3 E5:1.5 D5:.5 C5 |
 A4:4_ -:2 | A5:3_ C6:2 A5 | Bb5:3_ G5:1.5 F5:.5 D5 | F5:3_ D5:2, - |
 G5:3_ Bb5:1.5 G5:.5 Eb5 | D5:2 G5 Bb5:2_ A5 | G5:1.5 F5:.5 E5 C#5:2, A4 | F5:3_ E5:2 D5 | D5:4_ -:2
""",[.42,.36,.37,.33,.43,.45,.4,.34,.3,.4,.43,.38,.5,.49,.45,.38,.28])
p.line("hp",0,"""
 D3 A3 E4 A4 E4 A3 | D3 A3 E4 A4 E4 A3 | D3 Bb3 F4 A4 F4 Bb3 | D3 Bb3 G4 Bb4 G4 Bb3 | A2 E3 B3 E4 B3 E3 |
 D3 A3 D4 F4 D4 A3 | Bb2 F3 D4 F4 D4 F3 | C3 G3 D4 G4 D4 G3 | A2 E3 C4 E4 C4 E3 |
 D3 A3 D4 F4 D4 A3 | F2 C3 A3 C4 A3 C3 | G2 D3 Bb3 D4 Bb3 D3 | Bb2 F3 D4 F4 D4 F3 |
 Eb3 Bb3 G4 Bb4 G4 Bb3 | D3 Bb3 G4 Bb4 G4 Bb3 | A2 E3 G3 C#4 G3 E3 | D3 A3 E4 A4 E4 A3 | D3 A3 E4 A4:3
""",[.2,.19,.19,.19,.18,.2,.2,.2,.19,.18,.18,.19,.2,.23,.22,.21,.18,.16])
# Frost.
for b,t,pitch,v in [(0,3,"A5",.06),(2,3,"F6",.05),(3,4.5,"D6",.045),(4,3,"E6",.05),(7,3,"D6",.05),(8,1.5,"C6",.045),(10,4.5,"A5",.04),(13,0,"Bb5",.06),(16,1.5,"A5",.055),(17,3,"E6",.05)]:
    p.play("gl",b,t,1.5,pitch,v)
p.line("va",0,"A3:6_ | A3:6_ | Bb3:6_ | Bb3:6_ | E3:5_ - | A3:6_ | Bb3:6_ | G3:6_ | E3:5_ -",.15,"trem")
p.line("v2",1,"D4:6 | D4:6 | D4:6 | B3:5 - | D4:6 | D4:6 | D4:6 | C4:5 -",.11,"trem")
p.line("cb",1,"D2:6_ | D2:5_ - | D2:6_ | A1:5_ - | D2:5_ - | Bb1:5_ - | C2:5_ - | A1:5_ - | D2:5_ - | F2:5_ - | G1:5_ - | Bb1:5_ - | Eb2:5_ - | D2:5_ - | A1:5_ - | D2:6_ | D2:4_ -:2",.16)
p.line("cl",5,"D4:4_ -:2 | D4:3_ F4:2, - | G4:4_ -:2 | E4:3_ C4:2, -",.15)
# Far below, cellos and bassoon in octaves with the hollow second flute.
low="""
 D3:3_ F3:2 E3 | C3:3_ F3:2 A3 | Bb3:3_ A3:2 G3 | F3:3_ D3:2 F3 |
 G3:3_ Bb3:2 G3 | Bb3:3_ G3:3 | A3:3_ E3:2 C#3 | D3:5_ -"""
p.line("vc",9,low,[.38,.38,.41,.38,.46,.43,.42,.32])
p.line("bn",9,low,.19)
p.notes.extend(score.phrase("fl2",9,low,.13,"leg",2))
# A pulse as faint as footsteps on the crust.
for j,(a,b) in enumerate([("A3","D4"),("A3","C4"),("Bb3","D4"),("Bb3","D4"),("Bb3","Eb4"),("Bb3","D4"),("A3","C#4"),("A3","D4")]):
    for t in (1.5,4.5):
        p.play("va",9+j,t,1,a,.22,"pizz"); p.play("v2",9+j,t,1,b,.19,"pizz")
p.line("hn",12,"D4:5_ - | Eb4:5_ - | D4:5_ - | E4:3_ C#4:2, - | A3:6_ | A3:4_ -:2",[.17,.24,.22,.21,.15,.12])
p.line("hn2",13,"G3:5_ - | G3:5_ - | A3:5_ -",.17)
p.line("vn",13,"Bb4:6 | Bb4:6 | A4:5 - | A4:6",.13,"trem")
for b,pitch,v in [(0,"D3",.1),(5,"D3",.12),(9,"D3",.14),(11,"G2",.14),(13,"Bb2",.18),(15,"A2",.2),(16,"D3",.14)]:
    p.play("ti",b,0,2,pitch,v)
# fmt: on

# Seat the players so that each tune stands out, as the violins do in First Light.
thaw.balance("vn", 8, 21, 1.18)
for desk in ("fl", "fl2"):
    thaw.balance(desk, 16, 20, .88)
dumka.balance("vn", 8, 22, 1.34)
for desk, factor in (("vc", .82), ("va", .84), ("v2", .84), ("cl", .9), ("ob", .9), ("bn", .85)):
    dumka.balance(desk, 8, 16, factor)
for desk in ("vc", "hp", "hn", "v2"):
    dumka.balance(desk, 16, 22, .84)
ice.balance("solo", 1, 18, 1.24)
for desk in ("va", "v2", "vn", "bn", "hn", "hn2"):
    ice.balance(desk, 8, 18, .8)

pieces = {"thaw": thaw, "dumka": dumka, "ice": ice}

if __name__ == "__main__":
    from game_cues import encode

    output = Path("ford/year")
    output.mkdir(parents=True, exist_ok=True)
    for name in sys.argv[1:] or pieces:
        mix = pieces[name].render()
        print(name, round(pieces[name].grid[-1], 2), "s", len(pieces[name].notes), "notes, rms", round(float(np.sqrt(np.mean(mix**2))), 4))
        encode(output / f"{name}.mp3", mix)
