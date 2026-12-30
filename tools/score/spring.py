"""The Ford · Spring. Four waves, in concert pitch. The last brings the first one back as a storm."""

import score
from piece import Piece, breathe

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
# Seat the players so that the tune stands out, as the violins do in First Light.
thaw.balance("vn", 8, 21, 1.18)
for desk in ("fl", "fl2"):
    thaw.balance(desk, 16, 20, .88)

# The Leaping Dance, a skočná. In two, very quick, on the balls of the feet.
skocna = Piece(breathe(42, 40, seed=21, holds={15:1.06,23:1.12,31:1.14,39:1.08}),
    {}, [(0,-1.5),(8,-.8),(16,-.8),(24,-1),(29,-.2),(32,.6),(40,.2)], {}, crest=-1, seed=521, tight=True)
p=skocna
leap = """
 F#5 E5:.5 D5:.5 A4! D5! | E5:.5 F#5:.5 G5! F#5! A5! | B5 A5:.5 G5:.5 E5! G5! | F#5:.5 E5:.5 D5! E5:2, |
 F#5 E5:.5 D5:.5 A4! D5! | E5:.5 F#5:.5 G5! A5! B5! | A5:.5 G5:.5 E5:.5 C#5:.5 D5:.5 E5:.5 C#5! | D5! A4! D5:2,"""
leap_bass = "D3/A2 | A2/D3 | G2/B2 | D3/A2 | D3/F#2 | E3/D3 | A2/E3 | D3/-"
leap_chords = "A3 F#4 | C#4 G4/A3 F#4 | B3 G4 | A3 F#4/C#4 E4 | A3 F#4 | B3 G4/A3 F#4 | C#4 G4 | A3 F#4/- -"
swing=[.42,.38,.44,.38,.42,.42,.4,.44]
p.two("vn",0,leap,swing)
p.two("cl",8,leap,[.8*x for x in swing],octave=-1); p.two("vn",8,leap,swing); p.two("fl",12,"-:4 | -:2 A5! B5! | C#6! A5! G5! E5! | F#5! A5! D6!, -",.2)
p.two("ob",8,"A4:3, - | -:2 D5! F#5! | G5:3, - | -:2 C#5:2, | A4:3, -",.19)
for b in (0,8,32):
    p.chords(["vc"],b,leap_bass,(0,3),1.5,.34,"pizz")
    p.chords(["va","v2"],b,leap_chords,(1.5,4.5),1.2,.2 if b<32 else .24,"pizz" if b==0 else "portato")
p.chords(["bn"],8,leap_bass,(0,3),1.5,.22,"stacc")
# In B minor the dancers take each other by the arm.
p.two("vn",16,"D5:3_ B4 | F#4 G4 A4 B4 | C#5:3_ A4 | E4 F#4 G4 A4 | B4:2_ D5 B4 | C#5:2_ E5 C#5 | D5 E5 F#5 G5 | A5:4,",[.4,.36,.4,.36,.4,.42,.46,.46])
p.two("cl",16,"-:2 F#4:.5 G4:.5 F#4! | D4! -:3 | -:2 E4:.5 F#4:.5 E4! | C#4! -:3 | -:2 G4:.5 A4:.5 G4! | -:2 A4:.5 B4:.5 A4! | B4:2, G4:2, | -:2 E4! G4!",.2)
p.two("fl",17,"-:2 D5! F#5! | -:4 | -:2 C#5! E5! | D5:.5 E5:.5 G5! B5! - | E5:.5 G5:.5 A5! C#6! - | F#5! A5! B5! G5! | E5:.5 F#5:.5 G5:.5 A5:.5 B5:.5 C#6:.5 A5!",.19)
p.chords(["vc"],16,"B2/F#2 | B2/D3 | A2/E3 | A2/C#3 | G2/D3 | A2/E3 | B2/E3 | A2/A2",(0,3),1.5,.34,"pizz")
p.chords(["va","v2"],16,"B3 F#4 | B3 D4 | A3 E4 | A3 C#4 | B3 D4 | A3 E4 | B3 D4/B3 E4 | C#4 G4",(1.5,4.5),1.2,.2)
p.two("hn",16,"B3:4_ | D4:3, - | A3:4_ | C#4:3, - | D4:4_ | E4:3, - | D4:2 E4:2 | E4:4_",.2)
# A cloud over the green: the same steps in the minor, from the cellos.
p.two("vc",24,"F3 E3:.5 D3:.5 A2! D3! | E3:.5 F3:.5 G3! F3:2, | G3 F3:.5 E3:.5 D3! Bb2! | C#3:.5 D3:.5 E3! A2:2, | Bb2! -:3 | C3! - Eb3! - | A2! - A2! - | A2:2, A2!, -",[.46,.44,.46,.44,.36,.36,.38,.4])
p.two("bn",24,"F3 E3:.5 D3:.5 A2! D3! | E3:.5 F3:.5 G3! F3:2, | G3 F3:.5 E3:.5 D3! Bb2! | C#3:.5 D3:.5 E3! A2:2,",.28)
p.two("vn",24,"-:4 | -:2 A4! D5! | -:4 | -:2 C#5! E5! | F5 E5:.5 D5:.5 Bb4! D5! | C5:.5 D5:.5 Eb5! G5:2, | E5:.5 F5:.5 G5:.5 E5:.5 C#5! Bb4! | A4:.5 B4:.5 C#5:.5 D5:.5 E5:.5 F#5:.5 G5:.5 G#5:.5",[.2,.25,.2,.25,.42,.42,.42,.44])
p.chords(["va","v2"],24,"A3 D4 | A3 D4 | Bb3 D4 | A3 C#4 | Bb3 F4 | C4 G4 | C#4 G4 | C#4 G4",(1.5,4.5),1.2,.2)
p.two("fl",28,"F5 E5:.5 D5:.5 F5! Bb5! | G5! - Bb5:2, | -:4 | -:2 E5:.5 F#5:.5 G5:.5 G#5:.5",.2)
p.two("hn",28,"D4:3, - | Eb4:3, - | E4:4_ | E4:3, -",.24)
# Everybody.
p.two("vn",32,leap,[1.12*x for x in swing]); p.two("fl",32,leap,.24,octave=1); p.two("cl",32,leap,.24)
p.two("hn",32,"D4! D4! F#4:2, | E4:2 D4:2, | G4! G4! E4:2, | D4:2 C#4:2, | D4! D4! F#4:2, | G4:2 F#4:2, | E4:4_ | D4! D4! D4:2,",.3)
p.two("tr",32,"-:4 | -:2 A4! A4! | -:4 | -:2 A4:2, | -:4 | -:2 A4! B4! | A4:4_ | A4! A4! F#4:2,",.2)
p.chords(["bn"],32,leap_bass,(0,3),1.5,.28,"stacc"); p.chords(["cb"],32,"D2 | A1/D2 | G1 | D2/A1 | D2 | E2/D2 | A1 | D2/-",(0,3),1.5,.26)
for b in range(8): p.play("cb",24+b,0,2,["D2","D2","G1","A1","Bb1","C2","A1","A1"][b],.24); p.play("cb",16+b,0,2,["B1","B1","A1","A1","G1","A1","B1","A1"][b],.22)
for b,t,k in [(31,3,"A2"),(32,0,"D3"),(34,0,"G2"),(36,0,"D3"),(38,0,"A2"),(38,3,"A2"),(39,0,"D3"),(39,3,"D3")]: p.play("ti",b,t,2,k,.3)
for b in (32,36): p.play("gl",b,0,1.5,"D6",.06)

# Village Wedding. A sousedská, the slow neighbourly dance in three. The pipes
# hold their drone while clarinet and oboe play in thirds, as at any inn.
wedding = Piece(breathe(45, 28, 3, seed=5, holds={0:1.08,7:1.08,15:1.08,20:1.03,23:1.2,27:1.12}),
    {b:[(0,3,1.1)] for b in (0,2,4,8,10,12,16,18,24)},
    [(0,-1),(8,0),(15,0),(16,-1.6),(21,-.6),(24,.8),(27,.3),(28,-.4)], {("vn",48):.04,("solo",96):.05}, crest=8*6, seed=533)
p=wedding
bride = """
 B4:3_ A4 G4:2 | D4 G4 B4 D5 B4:2, | C5:3_ B4 A4:2 | D4 F#4 A4 C5 A4:2, |
 B4:3_ A4 G4 B4 | D5:2_ E5 D5 C5 B4 | A4:2 C5 B4 A4 F#4 | G4:4, -:2"""
groom = """
 G4:3_ F#4 D4:2 | B3 D4 G4 B4 G4:2, | A4:3_ G4 F#4:2 | - D4 F#4 A4 F#4:2, |
 G4:3_ F#4 D4 G4 | B4:2_ C5 B4 A4 G4 | F#4:2 A4 G4 F#4 D4 | D4:4, -:2"""
p.line("cl",0,groom,[.33,.31,.33,.31,.33,.36,.34,.3]); p.line("ob",0,bride,[.33,.31,.33,.31,.33,.37,.34,.3])
p.line("bn",0,"G2:5_ - | G2:5_ - | G2:5_ - | G2:5_ - | G2:5_ - | G2:5_ - | D3:5_ - | G2:5_ -",.24)
p.line("vc",0,"D3:5_ - | D3:5_ - | D3:5_ - | D3:5_ - | D3:5_ - | D3:5_ - | A2:5_ - | D3:3_ E3 F#3:2",.22)
dance = "B3 D4 | B3 D4 | A3 F#4 | A3 F#4 | B3 G4 | B3 G4 | C4 F#4 | B3 D4"
p.chords(["va","v2"],0,dance,(2,4),1.4,.17,"pizz")
p.line("fl",3,"-:4 D5:.5 E5:.5 F#5 | G5:2, -:4 | -:6 | -:4 D5 C5 | B4:2, B4 C5 D5 F#5",.2)
# The strings join, and a horn walks beside them.
p.line("vn",8,bride.replace("G4:4, -:2","G4:2 B4 A4 G4 F#4"),[.44,.4,.45,.41,.45,.5,.47,.42],octave=1)
p.line("v2",8,groom.replace("- D4 F#4 A4 F#4:2,","D4 F#4 A4 F#4 D4:2,").replace("D4:4, -:2","D4:2 G4 F#4 E4 D4"),.24,octave=0)
p.line("hn",8,"D4:4_ B3:2 | G3:2 B3 D4:3, | F#4:4_ E4:2 | D4:3_ C4 A3:2, | G3:2 B3 D4:3 | G4:4_ E4:2 | F#4:2 E4 D4 C4 A3 | B3:4_ -:2",.27)
p.line("vc",8,"G2:2 D3 G3 B3:2 | G3:2, B2 D3 G3:2 | D3:2 A3 C4 A3:2 | F#3:2, D3 E3 F#3:2 | G3:3_ F#3 E3:2 | B2:2 C3 E3 G3:2 | D3:2 A3 F#3 D3 C3 | B2:2 G3 F#3 E3 D#3",.33)
p.line("cb",8,"G1:2, -:4 | G1:2, -:4 | D2:2, -:4 | D2:2, -:4 | G1:2, -:4 | B1:2, C2:2, -:2 | D2:2, -:4 | G1:2, -:2 B1:2",.26)
p.chords(["va"],8,"D4 | D4 | C4 | C4 | D4 | D4 | C4 | D4",(2,4),1.4,.2)
p.line("fl",8,"-:3 D6 B5 G5 | -:6 | -:3 C6 A5 F#5 | -:6 | -:3 B5 D6 B5 | G5:3_ E5 G5:2, | F#5 A5 C6 A5 F#5:2, | G5:3, -:3",.19)
p.line("cl",9,"-:4 B4:.5 C5:.5 D5 | -:6 | -:4 A4:.5 B4:.5 C5 | -:6 | D5:3_ C5 B4:2, | A4:3, -:3 | B4:3, -:3",.2)
# E minor. The bride looks back at her mother's house.
p.line("solo",16,"""
 G5:3_ F#5 E5:2 | B4 E5 G5 B5 G5:2, | A5:3_ G5 F#5:2 | B4 D#5 F#5 A5 F#5:2, |
 G5:3_ F#5 E5 G5 | C6:2_ B5 A5 G5 E5 | D5 F#5 A5 C6 B5 A5 | F#5:2 A4 B4 C5 D5""",[.42,.38,.43,.39,.43,.48,.44,.38])
p.line("vc",16,"E3:3_ F#3 G3:2 | G3:2 F#3 E3:3, | D#3:3_ E3 F#3:2 | A3:2 G3 F#3:3, | E3:3_ F#3 G3:2 | A3:2 G3 E3 C3 E3 | D3:3_ F#3 A3:2 | C4:2 B3 A3 F#3:2,",.32)
p.line("hp",16,"E2:2 B2 E3 G3:2 | E2:2 B2 E3 G3:2 | D#3:2 F#3 A3 B3:2 | B2:2 F#3 A3 D#4:2 | E2:2 B2 E3 G3:2 | C3:2 G3 C4 E4:2 | D3:2 A3 C4 F#4:2 | D3:2 A3 C4:3",.22)
p.chords(["va","v2"],16,"B3 E4 | B3 E4 | B3 D#4 | A3 D#4 | B3 E4 | C4 E4 | C4 D4 | C4 D4",(2,4),1.4,.16)
p.line("hn",20,"E4:4_ -:2 | E4:4_ C4:2, | D4:5_ - | D4:4_ -:2",.2)
p.line("cl",21,"-:2 E4 G4 C5:2, | A4:4_ -:2 | A4:3_ F#4 D4:2,",.18)
# The whole village for the last turn.
end = " B4:3_ A4 G4 B4 | D5:2_ E5 D5 C5 B4 | A4:2 C5 B4 A4 F#4 | G4:4, -:2"
low = " G4:3_ F#4 D4 G4 | B4:2_ C5 B4 A4 G4 | F#4:2 A4 G4 F#4 D4 | D4:4, -:2"
p.line("vn",24,end,[.5,.54,.5,.42],octave=1); p.line("fl",24,end,.26,octave=1); p.line("ob",24,low,.25); p.line("cl",24,low,.25)
p.line("tr",24,"D4! D4! G4:2, B4:2 | B4:2_ C5 B4 A4 G4 | F#4:4_ -:2 | G4:2, D4:2, -:2",.18)
p.line("hn",24,"D4:4_ G4:2 | G4:4_ E4:2 | D4:4_ C4:2 | B3:4_ -:2",.3)
p.line("vc",24,"G3:2 D3 G2 B2 D3 | G3:2 C3 E3 G3:2 | D3:2 A3 F#3 D3:2 | G2:4_ -:2",.38); p.line("cb",24,"G1:3, -:3 | B1:2, C2:2, -:2 | D2:4, -:2 | G1:4, -:2",.28)
p.line("bn",24,"G2:4, -:2 | G2:2, C3:2, -:2 | D3:4, -:2 | G2:4, -:2",.24)
p.chords(["va","v2"],24,"B3 G4 | D4 G4 | C4 F#4 | B3 D4",(2,4),1.4,.24)
for b,k,v in [(24,"G2",.24),(26,"D3",.28),(27,"G2",.3)]: p.play("ti",b,0,2,k,v)
p.play("gl",24,2,2,"D6",.06); p.play("gl",26,2,2,"C6",.05)

# The Flood. The meltwater of the first wave comes down all at once. The tune
# of The Thaw has gone to the brass, over a river in violas and cellos.
flood = Piece(breathe(63, 28, seed=9, holds={3:1.06,11:1.06,15:1.1,23:1.12,27:1.16}),
    {b:[(0,2.5,1.14),(2.5,3,.72)] for b in (4,8,16,20)},
    [(0,-1),(4,-.6),(11,-.2),(12,-1),(16,.6),(22,1.1),(24,0),(28,-1)], {("vn",24):.04}, crest=16*6, seed=547)
p=flood
river={"Dm":"D3 F3 A3 D4 A3 F3 D3 F3 A3 F4 D4 A3","Bb":"D3 F3 Bb3 D4 Bb3 F3 D3 F3 Bb3 F4 D4 Bb3","Gm":"D3 G3 Bb3 D4 Bb3 G3 D3 G3 Bb3 G4 D4 Bb3",
       "A7":"E3 G3 A3 C#4 A3 G3 E3 A3 C#4 G4 E4 C#4","FC":"F3 A3 C4 F4 C4 A3 E3 G3 Bb3 E4 C4 G3","Eo":"E3 G3 Bb3 D4 Bb3 G3 E3 G3 Bb3 G4 D4 Bb3","Eb":"Eb3 G3 Bb3 Eb4 Bb3 G3 Eb3 G3 Bb3 G4 Eb4 Bb3"}
course="Dm Bb Dm A7 Dm Bb Gm A7 Dm FC Eo A7 Bb Gm Eb A7 Dm Bb Gm A7 Dm Bb Eo A7 Dm Gm A7 Dm".split()
for b,c in enumerate(course): p.run(["va"],b,river[c],.24 if b<16 else .27)
for b in range(4): p.run(["vc"],b,river[course[b]],.28,-1 if course[b] not in ("Dm","Bb") else 0)
p.line("cb",0,"D2:5_ - | D2:5_ - | D2:5_ - | A1:5_ - | D2:3, -:3 | Bb1:3, -:3 | G1:3, -:3 | A1:3, -:3 | D2:3, -:3 | F2:3 E2:2, - | E2:3, -:3 | A1:4, -:2 | Bb1:4, -:2 | G1:4, -:2 | Eb2:4, -:2 | A1:5_ - | D2:4, -:2 | Bb1:4, -:2 | G1:4, -:2 | A1:4, -:2 | F2:4, -:2 | Bb1:4, -:2 | E2:4, -:2 | A1:5_ - | D2:5_ - | D2:5_ - | A1:5_ - | D2:4_ -:2",.28)
p.line("hn",0,"F4:2.5_ E4:.5 D4:3_ | -:6 | A4:2.5_ G4:.5 F4:3_ | E4:3_ C#4:2, -",[.34,.3,.36,.36])
p.line("bn",1,"F3:2.5_ E3:.5 D3:3_ | -:6 | A2:2 C#3 E3:2, -",.28)
p.line("vn",4,"""
 F5:2.5_ E5:.5 D5:2, A4 | Bb4:1.5 C5:.5 D5 F5:2, D5 | G5:2.5_ F5:.5 E5 D5 Bb4 | A4:1.5 Bb4:.5 C#5 E5:2, A4 |
 F5:2.5_ G5:.5 A5:2, F5 | C6:2_ A5 G5:2 E5 | Bb5:2_ A5 G5 E5 D5 | E5:2 C#5 A4:2, - |
 -:3 F5:1.5^ E5:.5 D5 | -:3 Bb5:1.5^ A5:.5 G5 | -:3 G5:1.5^ F5:.5 Eb5 | C#5 E5 G5 A5 G5 E5""",[.48,.44,.5,.45,.5,.54,.5,.44,.46,.5,.5,.52])
p.line("v2",4,"A4:3_ F4:2, - | F4:3_ Bb4:2, - | Bb4:3_ G4:2, - | E4:3_ G4:2, - | A4:3_ C5:2, - | C5:3 Bb4:2, - | G4:3_ Bb4:2, - | G4:3_ E4:2, - | D4:5 - | D4:5 - | Eb4:5 - | E4:5 -",.23)
p.line("vc",4,"D3:3_ A3:2 F3 | Bb2:3_ F3:2 D3 | G2:3_ D3:2 G3 | A2:3_ E3:2 C#3 | D3:3_ F3:2 A3 | F3:3 E3:2 C3 | E3:3_ G3:2 Bb3 | A3:2 G3 E3:2 C#3",.36)
p.line("hn",6,"D4:3_ Bb3:2, - | C#4:3_ E4:2, - | D4:3_ F4:2, - | A4:3 G4:2, - | E4:3_ D4:2, - | E4:3_ C#4:2, - | F4:2.5_ E4:.5 D4:3, | Bb4:2.5_ A4:.5 G4:3, | G4:2.5_ F4:.5 Eb4:3, | E4:3_ C#4:3",[.25]*6+[.4,.42,.42,.4])
p.line("tb",12,"Bb2:5_ - | G2:5_ - | Eb3:5_ - | A2:5_ -",.26); p.line("vc",12,"Bb2^ -:2 D3^ F3 Bb3 | G2^ -:2 G3^ F3 D3 | Eb3^ -:2 G3^ Bb3 Eb3 | A2 C#3 E3 G3 E3 C#3",.4)
p.line("fl",8,"-:3 D5:.5 E5:.5 F5 A5 | A5:2, - Bb5:2, - | G5:3_ Bb5:2, - | A5:2, -:4 | -:3 F5:1.5^ E5:.5 D5 | -:3 Bb5:1.5^ A5:.5 G5 | -:3 G5:1.5^ F5:.5 Eb5 | A5:.5 Bb5:.5 C#6 D6 E6:2, -",.24)
spate = """
 F5:2.5_ E5:.5 D5:3, | F5:2 D5 Bb4:3, | G5:2.5_ F5:.5 E5 D5 Bb4 | A4:2 C#5 E5:3, |
 A5:2.5_ G5:.5 F5:3, | Bb5:2.5_ A5:.5 G5 F5 D5 | E5:2 G5 Bb5:2_ G5 | A5:3_ E5:2 C#5"""
p.line("tr",16,spate,.36); p.line("hn",16,spate,.46,octave=-1); p.line("ob",16,spate,.24)
for b,c in enumerate(course[16:24]): p.run(["vn"],16+b,river[c],.3,1); p.run(["fl"],16+b,river[c],.15,2)
p.chords(["v2"],16,"F4 | F4 | G4 | G4 | A4 | F4 | G4 | G4",(0,),5.6,.3,"trem")
p.line("tb",16,"D3:4_ -:2 | Bb2:4_ -:2 | G2:4_ -:2 | A2:4_ -:2 | F3:4_ -:2 | Bb2:4_ -:2 | E3:4_ -:2 | A2:5_ -",.32)
p.line("vc",16,"D3^ -:2 A2^ D3 F3 | Bb2^ -:2 F3^ D3 Bb2 | G2^ -:2 D3^ G3 Bb3 | A2^ -:2 C#3^ E3 A3 | F3^ -:2 A3^ F3 C3 | Bb2^ -:2 F3^ Bb3 F3 | E3^ -:2 G3^ Bb3 G3 | A2 C#3 E3 G3 E3 C#3",.42)
p.line("bn",16,"D3:4, -:2 | Bb2:4, -:2 | G2:4, -:2 | A2:4, -:2 | F3:4, -:2 | Bb2:4, -:2 | E3:4, -:2 | A2:5_ -",.26)
# The water drops by a hand's breadth, and rises again.
p.line("vc",24,"D3:3_ A3:2 F3 | G3:3_ Bb3:2 G3 | E3:2 G3 C#3:2 E3 | D3:4_ -:2",[.42,.4,.38,.34]); p.line("vn",24,"D5^ -:2 F5:1.5 E5:.5 D5 | -:3 Bb4:1.5 A4:.5 G4 | A4:3_ G4:2 E4 | F4:4_ -:2",[.46,.4,.36,.3])
p.line("cl",24,"-:6 | D5:3_ Bb4:2, - | C#5:3_ E4:2, - | D4:3_ -:3",.24); p.line("hn",24,"D4:4_ -:2 | -:6 | -:3 E4:2, - | F4:2.5_ E4:.5 D4:2, -",.28)
for b,k,v in [(0,"D3",.22),(3,"A2",.24),(4,"D3",.26),(11,"A2",.28),(12,"D3",.3),(13,"G2",.3),(15,"A2",.36),(16,"D3",.46),(18,"G2",.4),(19,"A2",.42),(20,"D3",.42),(23,"A2",.48),(24,"D3",.42)]: p.play("ti",b,0,2,k,v)
p.play("ti",15,3,2,"A2",.36); p.play("ti",23,3,2,"A2",.46); p.play("bd",16,0,2,36,.36); p.play("roll",15,0,6,49,.2); p.play("roll",23,0,6,49,.22); p.play("cy",16,0,3,49,.12)

wedding.seat(8, 16, vn=.5, vc=-1.5)
wedding.seat(16, 24, solo=1, vc=-3, hp=-2.5)
wedding.seat(24, 28, vn=.5, vc=-1, ti=-2)
flood.seat(0, 4, hn=1.5, cb=-3.5, vc=-3)
flood.seat(12, 16, vc=-2, cb=-2.5, ti=-2)
flood.seat(16, 24, tr=.5, ti=-2.5, cb=-1.5, vc=-.5)
# Decibels beside the four acts of summer.
skocna.level, wedding.level, flood.level = -1, -1.1, .2
# How to leave a wave at any bar.
thaw.exits = "drip bank"
skocna.exits = "hop heel"
wedding.exits = "pipe drone"
flood.exits = "shadow low"

# Between the waves. Three bars while the fairy heals, each on its way to the next tune.
eaves = Piece([(98,73),(84,87),(122,94)], {0:[(1,2.5,1.2)],2:[(4,6,.85)]}, [(0,0),(3,0)], {}, crest=-1, seed=561, level=-7.2)
p=eaves
p.line("fl",0,"- A5:.5! D6:1.5_ E6:.5 D6:.5 A5:1.5, -:.5 | F#5:2.5_ G5:.5 A5:1.5, -:1.5 | -:3 F#5:.5 E5:.5 D5! A4!",[.227,.192,.18])
p.line("cl",0,"-:3 D4:2, - | B3:3_ - D4! F#4! | G4:1.5 A4:.5 B4 A4:2, -",.165)
p.line("hp",0,"D3:2 D4:.5 F#4:.5 A4 D5:2 | B2:2 F#3 D4:2 - | E3:2 B3 A3:2 -",.188)
p.line("va",1,"D4:3_ -:3 | B3:2, - C#4:2, -",.126); p.play("gl",0,1.5,2,"D6",.072)
blossom = Piece([(98,73),(84,87),(122,94)], {0:[(1,2.5,1.2)],2:[(4,6,.85)]}, [(0,0),(3,0)], {}, crest=-1, seed=562, level=-7.2)
p=blossom
p.line("ob",0,"D5:2.5_ B4:.5 A4:2, - | G4:1.5 A4:.5 B4 D5:2, - | C5:3_ B4 A4:2,",[.22,.2,.19])
p.line("cl",0,"-:3 F#4:2, - | E4:2, - G4:2, - | E4:2, - F#4:2, -",.15)
p.line("hp",0,"D3:2 F#3 A3:2 - | E3:2 G3 B3:2 - | A2:2 E3 D3:2 -",.19)
p.line("vc",0,"D3:4_ -:2 | E3:3, -:3 | A2:2, - D3:2, -",.16); p.line("hn",2,"-:3 D4:2, -",.13)
freshet = Piece([(98,73),(84,87),(122,94)], {0:[(1,2.5,1.2)],2:[(4,6,.85)]}, [(0,0),(3,0)], {}, crest=-1, seed=563, level=-7.2)
p=freshet
p.line("fl",0,"-:2 G5:.5 A5:.5 B5:2_ D6 | Bb5:2 A5 F5:1.5 D5:.5 Bb4 | A4:2.5, -:3.5",[.21,.185,.145])
p.line("hp",0,"G2:2 D3 B3:1.5 D4:.5 G4 | Bb2:2 F3 Bb3:2 D4 | A2:2 E3 -:3",.18)
p.line("hn",0,"-:3 D4:2, - | -:3 D4:3 | E4:3, -:3",.179); p.line("bn",1,"-:3 F3:1.5 E3:.5 D3 | C#3:2.5, -:2.5 A2!",.201)
p.line("vc",0,"G2:5_ - | Bb2:3_ -:3 | A2:5_ -",.156,"trem"); p.line("va",2,"E3:2, - C#4:2, -",.133); p.play("roll",2,2,3,49,.132)
pieces = {"thaw": thaw, "eaves": eaves, "skocna": skocna, "blossom": blossom, "wedding": wedding, "freshet": freshet, "flood": flood}
