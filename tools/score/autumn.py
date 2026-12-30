"""The Ford · Autumn. Four waves, in concert pitch. The last brings the first one back as a storm."""

import score
from piece import Piece, breathe

# fmt: off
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
# A horn from the far side of the valley. The chase is coming.
p.line("hn",11,"-:2 G4! G4:2, - | -:6 | -:6 | -:6 | -:2 E4! E4:2, - | A3:4_ -:2 | A3:4_ -:2 | A3:4_ -:2 | G3:4_ -:2 | G3:4_ -:2 | F3:4_ -:2",[.23,.2,.2,.2,.26,.2,.17,.19,.19,.2,.16])
# The violins remember the lament, with the cello singing against them.
p.line("vc",16,"C#4:4_ -:2 | A3:3_ G3 E3:2, | D3:2 A3:2 F4:2, | G3:2 Bb3:2 D4:2, | C#4:2 E4 C#4 G3:2 | F3:3_ A3:2, -",[.3,.29,.37,.36,.38,.26])
p.line("va",16,"G3:4_ -:2 | E3:4_ -:2 | A3:4_ -:2 | Bb3:4_ -:2 | E3:4_ -:2 | A3:4_ -:2",.19)
p.line("v2",16,"E4:4_ -:2 | G4:4_ -:2 | A4:3_ F4:2, - | G4:4_ -:2 | G4:3_ E4:2, - | F4:4_ -:2",.21)
p.line("hp",18,"D3:2 A3 D4 F4:2 | G2:2 D3 G3 Bb3:2 | A2:2 E3 G3 C#4:2 | D3 A3 D4 F4 A4:2",.23)
p.line("cl",19,"D4:4_ -:2 | -:3 E4 G4:2, | -:2 A4:.5 Bb4:.5 A4 G#4 A4,",[.17,.18,.24])
p.play("ti",8,0,1.5,"F2",.2); p.play("ti",12,0,1.5,"D3",.24); p.play("ti",15,0,2,"A2",.27); p.play("ti",18,0,2,"D3",.16)
# Seat the players so that the tune stands out, as the violins do in First Light.
dumka.balance("vn", 8, 22, 1.34)
for desk, factor in (("vc", .82), ("va", .84), ("v2", .84), ("cl", .9), ("ob", .9), ("bn", .85)):
    dumka.balance(desk, 8, 16, factor)
for desk in ("vc", "hp", "hn", "v2"):
    dumka.balance(desk, 16, 22, .84)

# The Hunt. Two horns call across the valley, and the strings give chase.
# The quarry runs in clarinet and flute, always half a bar ahead.
chase = Piece(breathe(52, 32, seed=31, holds={3:1.1,11:1.05,15:1.08,23:1.1,31:1.06}),
    {b:[(0,2,1.08)] for b in (4,8,24,28)},
    [(0,-.6),(4,-.4),(12,.2),(16,-1.6),(21,-1),(24,.8),(31,.5),(32,0)], {}, crest=-1, seed=751, tight=True)
p=chase
p.line("hn",0,"F4:2= F4= A4:2= F4= | C4:2= C4= F4:3, | F4:2= F4= A4:2= F4= | Bb4:2= A4= G4:3,",[.5,.46,.48,.5])
p.line("hn2",0,"A3:2= A3= C4:2= A3= | A3:2= A3= A3:3, | A3:2= A3= C4:2= A3= | D4:2= C4= Bb3:3,",[.44,.4,.42,.44])
p.chords(["va","v2"],0,"C4 F4 | A3 F4 | C4 F4 | Bb3 E4",(0,),5.6,.15,"trem")
p.line("vc",0,"F2 -:5 | F2 -:5 | F2 -:5 | C3 -:2 C#3 -:2",.36,"pizz")
p.line("fl",1,"-:3 -:3 | -:6 | -:3 E5:.5 F5:.5 G5! Bb5!",.18)
riders = """
 D5:2_ E5! F5:2_ E5! | D5:2_ A4! F4:2, A4! | Bb4:2_ D5! G5:2_ F5! | E5 D5 C#5 A4:2, A4! |
 D5:2_ E5! F5:2_ G5! | A5:2_ F5! D5:2_ F5! | G5 F5 E5 C#5:2_ E5! | D5:2^ - D5:2, -"""
gallop = "A3 D4 | A3 D4 | Bb3 D4 | A3 C#4 | A3 D4 | A3 F4 | Bb3 E4/A3 G4 | A3 D4"
ground = "D3/A2 | D3/F2 | G2/D3 | A2/E3 | D3/C3 | F2/A2 | E3/A2 | D3/A2"
p.line("vn",4,riders,[.44,.4,.45,.42,.46,.5,.48,.42])
p.chords(["va","v2"],4,gallop,(1,2),.9,.2,"spic"); p.chords(["va","v2"],4,gallop,(4,5),.9,.18,"spic")
p.chords(["vc"],4,ground,(0,3),2,.36,"pizz"); p.chords(["bn"],4,ground,(0,3),1,.24,"stacc")
p.line("cl",4,"-:6 | -:3 F4 G4 A4! | G4:3_ -:3 | -:3 E4 F4 G4! | F4:3_ -:3 | -:3 A4 Bb4 C5! | Bb4:3 A4:2, - | F4:2, -:4",.23)
p.line("hn",8,"-:6 | -:6 | -:3 E4:3 | D4:2 D4 F4:2, -",.24)
# Again, from the next hill, and with trumpets.
p.line("hn",12,"F4:2= F4= Bb4:2= F4= | D4:2= D4= F4:3, | F4:2= F4= Bb4:2= F4= | E4:3_ C#4:3,",[.5,.46,.5,.46])
p.line("hn2",12,"D4:2= D4= F4:2= D4= | Bb3:2= Bb3= D4:3, | D4:2= D4= F4:2= D4= | G3:3_ A3:3,",[.44,.4,.44,.4])
p.line("tr",13,"-:3 F4:2= F4= | Bb4:2= Bb4= D5:2= Bb4= | A4:3_ E4:3,",.28)
p.line("vn",12,"-:6 | -:3 F5:.5 G5:.5 A5:.5 Bb5:.5 C6:.5 D6:.5 | F5:3, -:3 | C#5:.5 D5:.5 E5:.5 F5:.5 G5:.5 A5:.5 Bb5 G5 E5",.4)
p.line("fl",13,"-:3 D5:.5 Eb5:.5 F5:.5 G5:.5 A5:.5 Bb5:.5 | D6:3, -:3 | -:3 G5 E5 C#5",.2)
p.chords(["va","v2"],12,"Bb3 D4 | Bb3 F4 | Bb3 D4 | A3 E4",(1,2),.9,.22,"spic"); p.chords(["va","v2"],12,"Bb3 D4 | Bb3 F4 | Bb3 D4 | G3 C#4",(4,5),.9,.2,"spic")
p.chords(["vc"],12,"Bb2/F3 | Bb2/D3 | Bb2/F3 | A2/E3",(0,3),2,.38,"pizz"); p.line("cb",12,"Bb1:3, -:3 | Bb1:3, -:3 | Bb1:3, -:3 | A1:3, -:3",.26)
# The quarry, alone in the reeds.
p.line("cl",16,"Bb4:.5 A4:.5 G4! D5! Bb4! G4! - | -:6 | D5:.5 C5:.5 Bb4! G4! Bb4! D5! - | -:6 | Bb4:.5 C5:.5 D5! F5! D5! Bb4! - | C5:3_ A4:2, - | Bb4:3_ -:3 | A4:3_ G4:2, -",.42)
p.line("fl",17,"A5:.5 G5:.5 F5! A5! F5! D5! - | -:6 | F5:.5 E5:.5 D5! A4! D5! F5! - | -:3 F5:.5 G5:.5 Bb5! D6! | C6:.5 Bb5:.5 A5! F5! A5! C6! - | -:3 E5:.5 F5:.5 G5! Bb5! | A5:.5 Bb5:.5 C#6! A5! E6:2, -",.38)
p.chords(["vc"],16,"G2/D3 | D3/A2 | G2/Bb2 | D3/F2 | Bb2/D3 | F3/A2 | E3/Bb2 | A2/A2",(0,3),2,.3,"pizz")
p.chords(["va","v2"],16,"Bb3 D4 | A3 D4 | Bb3 D4 | A3 D4 | Bb3 D4 | A3 C4 | Bb3 D4 | A3 C#4",(2,5),1,.18,"pizz")
p.line("hn",18,"-:6 | -:3 A3:2= A3= | D4:3, -:3 | C4:2= C4= F4:3, | -:6 | E4:2= E4= A4:3,",[.1,.18,.18,.24,.1,.36])
p.line("vn",21,"-:6 | E5:.5 F5:.5 G5! E5! Bb5! G5! E5! | C#5:.5 D5:.5 E5! G5! A5! G5! E5!",[.2,.34,.42])
p.play("roll",23,0,6,49,.2)
# Hounds, horns and riders together.
p.line("vn",24,riders,[.5,.46,.52,.48,.52,.56,.56,.5]); p.line("fl",24,riders,.24,octave=1); p.line("cl",24,riders,.24)
p.line("hn",24,"F4:2= F4= A4:2= F4= | D4:2= D4= F4:3, | D4:2= D4= G4:2= D4= | E4:2= E4= A4:3, | F4:2= F4= A4:2= F4= | A4:2= A4= F4:3, | G4:2= E4= C#4:2= E4= | D4:2^ - D4:2, -",.42)
p.line("hn2",24,"A3:2= A3= D4:2= A3= | A3:2= A3= A3:3, | Bb3:2= Bb3= D4:2= Bb3= | C#4:2= C#4= E4:3, | A3:2= A3= D4:2= A3= | D4:2= D4= A3:3, | Bb3:3 A3:3 | A3:2^ - A3:2, -",.34)
p.line("tr",27,"-:3 A4:2= A4= | A4:3, -:3 | -:3 A4:2= A4= | Bb4:3 A4:3 | A4:2^ - F4:2, -",.26)
p.chords(["va","v2"],24,gallop,(1,2),.9,.27,"spic"); p.chords(["va","v2"],24,gallop,(4,5),.9,.25,"spic")
p.chords(["vc"],24,ground,(0,3),1.6,.42,"accent"); p.chords(["bn"],24,ground,(0,3),1,.3,"stacc")
p.line("cb",24,"D2:2, -:4 | D2:2, -:4 | G1:2, -:4 | A1:2, -:4 | D2:2, -:4 | F2:2, -:4 | E2:2, - A1:2, - | D2:2^ - D2:2, -",.3)
p.line("tb",24,"D3:2^ -:4 | -:6 | G2:2^ -:4 | A2:2^ -:4 | D3:2^ -:4 | F3:2^ -:4 | E3:2^ - A2:2^ - | D3:2^ - D3:2, -",.26)
for b,t,k,v in [(12,0,"D3",.2),(15,3,"A2",.28),(23,3,"A2",.3),(24,0,"D3",.42),(26,0,"G2",.34),(27,0,"A2",.36),(28,0,"D3",.38),(30,3,"A2",.38),(31,0,"D3",.42),(31,3,"D3",.3)]: p.play("ti",b,t,2,k,v)

# Furiant. A proud dance in three that insists on counting two: the accents
# of every first pair of bars fall on one, three and five.
furiant = Piece(breathe(38, 32, 3, seed=12, holds={7:1.12,15:1.12,16:1.12,17:1.08,18:1.1,19:1.12,20:1.08,21:1.06,22:1.04,23:1.16,31:1.12}),
    {b:[(0,3,1.08)] for b in (16,18,20)},
    [(0,-.4),(8,.3),(15,.2),(16,-1.8),(22,-.8),(24,.9),(32,.3)], {("ob",96):.04}, crest=-1, seed=763, tight=True)
p=furiant
proud = """
 F5:2^ E5:2= D5:2^ | A4:2= F5:2^ E5:2= | D5:2^ A4 Bb4 C5:2 | D5:4^ -:2 |
 G5:2^ F5:2= E5:2^ | C5:2= G5:2^ F5:2= | E5:2^ D5 C5 Bb4 G4 | A4:4^ -:2"""
second = """
 D5:2^ C#5:2= A4:2^ | F4:2= D5:2^ C#5:2= | A4:2^ F4 G4 A4:2 | A4:4^ -:2 |
 E5:2^ D5:2= C5:2^ | G4:2= E5:2^ D5:2= | C5:2^ Bb4 A4 G4 E4 | E4:4^ -:2"""
p.line("vn",0,proud,[.5,.48,.46,.44,.5,.48,.46,.42]); p.line("v2",0,second,.27)
def stamp(p,b,power,brass=0):
    # Two against three: strokes on every other beat across the bar line.
    for i,(one,two) in enumerate([("D3","A2"),("D3","D3"),("C3","G2"),("G2","A2")]):
        at=b+2*i
        hits=[(0,0),(0,4),(1,2)] if i%2==0 else [(0,0),(1,0)]
        for n,(j,t) in enumerate(hits):
            k=one if (n%2==0 or i==3 and n==0) else two
            if i%2: k=(one,two)[n]
            p.play("vc",at+j,t,1.8,k,power,"accent"); p.play("cb",at+j,t,1.6,score.key(k)-12,power*.72,"accent")
            p.play("bn",at+j,t,1.2,k,power*.66,"stacc")
            if brass: p.play("tb",at+j,t,1.4,k,brass,"accent")
        for j in (0,1):
            chord=[("A3","D4"),("A3","D4"),("G3","C4"),("Bb3","E4") if j==0 else ("A3","C#4")][i]
            for t in ((2,) if i%2==0 and j==0 else (4,) if i%2==0 else (2,4)):
                if i%2==0 and j==1: t=0
                p.play("va",at+j,t,1.2,chord[0],power*.62,"spic")
stamp(p,0,.4)
p.line("cl",2,"-:2 F4 G4 A4:2, | F4:4, -:2 | -:6 | -:6 | -:2 F4 E4 D4 Bb3 | C#4:4, -:2",.25)
# Turned up, with winds.
p.line("vn",8,proud,[.54,.52,.5,.46,.54,.52,.5,.46]); p.line("fl",8,proud,.25,octave=1); p.line("ob",8,proud,.24); p.line("v2",8,second,.3)
stamp(p,8,.44)
p.line("hn",8,"D4:2^ -:2 D4:2^ | -:2 D4:2^ -:2 | F4:4 E4:2 | F4:2, D4:2, -:2 | C4:2^ -:2 C4:2^ | -:2 C4:2^ -:2 | G4:4 E4:2 | E4:2, C#4:2, -:2",.36)
p.line("cl",10,"-:2 F4 G4 A4:2, | D5:.5 C5:.5 Bb4 A4! F4! D4! - | -:6 | -:6 | -:2 F4 E4 D4 Bb3 | C#5:.5 Bb4:.5 A4 G4! E4! C#4! -",.25)
# The girls' verse: oboe, then horn, over a plucked waltz.
verse = """
 D5:4_ C5:2 | Bb4:3_ C5 D5:2, | Eb5:4_ D5:2 | C5:4, F4:2 |
 D5:4_ Eb5:2 | F5:3_ G5 F5:2, | E5:2_ D5 C#5 Bb4 G4 | A4:4^ -:2"""
p.line("ob",16,verse,[.42,.38,.43,.36,.42,.46,.44,.38]); p.line("vn",20,"D5:4_ Eb5:2 | F5:3_ G5 F5:2, | E5:2_ D5 C#5 Bb4 G4 | A4:4^ -:2",[.34,.4,.42,.42])
p.line("hn",16,"F4:4_ -:2 | D4:4_ F4:2, | G4:4_ -:2 | F4:2 Eb4 D4 C4:2, | F4:4_ G4:2 | A4:3_ G4 F4:2, | G4:4_ E4:2 | E4:4, -:2",.25)
p.chords(["vc"],16,"Bb2 | G2 | C3 | F2 | Bb2 | D3 | E3 | A2",(0,),2,.36,"pizz")
p.chords(["va","v2"],16,"F3 D4 | G3 D4 | G3 Eb4 | A3 Eb4 | F3 D4 | A3 D4 | Bb3 D4 | A3 C#4",(2,4),1.6,.21,"pizz")
p.line("cl",16,"-:6 | -:4 F4 G4 | -:6 | -:2 A4 Bb4 C5:2, | Bb4:4_ -:2 | A4:4_ -:2 | G4:4_ -:2 | E4:.5 F4:.5 G4:.5 A4:.5 Bb4:.5 C#5:.5 D5:.5 E5:.5 F5:.5 G5:.5 G#5:.5 E5:.5",.22)
# And down with the boots.
p.line("vn",24,proud,[.58,.56,.54,.5,.58,.58,.56,.54]); p.line("fl",24,proud,.28,octave=1); p.line("ob",24,proud,.26); p.line("cl",24,second,.27); p.line("v2",24,second,.33)
p.line("tr",24,"D5:2^ -:2 D5:2^ | -:2 D5:2^ -:2 | D5:4 C5:2 | D5:2, A4:2, -:2 | E5:2^ -:2 E5:2^ | -:2 E5:2^ -:2 | E5:4 D5:2 | C#5:4^ -:2",.26)
p.line("hn",24,"F4:2^ E4:2= D4:2^ | A3:2= F4:2^ E4:2= | D4:2^ A3 Bb3 C4:2 | D4:4^ -:2 | G4:2^ F4:2= E4:2^ | C4:2= G4:2^ F4:2= | E4:2^ D4 C4 Bb3 G3 | A3:4^ -:2",.4)
stamp(p,24,.5,.3)
for b,t,k,v in [(8,0,"D3",.3),(10,0,"D3",.26),(12,0,"G2",.28),(14,0,"G2",.26),(15,0,"A2",.3),(23,2,"A2",.24),(23,4,"A2",.3),(24,0,"D3",.42),(24,4,"D3",.36),(25,2,"D3",.38),(27,0,"D3",.34),(28,0,"G2",.4),(28,4,"G2",.36),(29,2,"G2",.38),(30,0,"G2",.34),(31,0,"A2",.44)]: p.play("ti",b,t,1.6,k,v)
for b in (24,28): p.play("cy",b,0,2,49,.1)

# Leaf Fall. The lament of the first wave in a gale: horns and cellos sing it
# in three against the two of the storm, while leaves come down from desk to desk.
leaves = Piece(breathe(56, 32, seed=17, holds={3:1.06,11:1.08,15:1.12,16:1.2,17:1.22,18:1.24,19:1.16,29:1.1,30:1.04,31:1.12}),
    {b:[(0,3,1.06)] for b in (4,8,20,24)},
    [(0,-1),(4,-.3),(12,.2),(15,.6),(16,-1.6),(19,-1),(20,.7),(28,1.1),(31,.7),(32,-.4)], {("solo",96):.05}, crest=24*6, seed=777)
p=leaves
fall={"Dm":"F6 E6 D6 A5 F5 E5 D5 A4 F4 E4 D4 A3","Gm":"D6 C6 Bb5 G5 D5 C5 Bb4 G4 D4 C4 Bb3 G3","A7":"E6 C#6 Bb5 A5 G5 E5 C#5 Bb4 A4 G4 E4 C#4",
      "Bb":"F6 D6 C6 Bb5 F5 D5 Bb4 A4 F4 D4 C4 Bb3","Fm":"C6 A5 G5 F5 E5 C5 A4 G4 F4 E4 D4 C4"}
for b,c in enumerate("Dm Bb Gm A7".split()): p.run(["fl","cl"],b,fall[c],.36)
p.line("vc",0,"D3:2, -:4 | Bb2:2, -:4 | G2:2, -:4 | A2:2, - A2 C#3 E3",.38,"pizz"); p.line("cb",0,"D2:5_ - | D2:5_ - | G1:5_ - | A1:5_ -",.26)
p.chords(["va","v2"],0,"A3 D4 | Bb3 D4 | Bb3 D4 | A3 C#4",(0,),5.7,.2,"trem"); p.line("hn",0,"-:6 | F4:3_ E4 D4:2, | -:6 | E4:3_ C#4:3",.26)
lament = """
 F4:3_ E4 D4:2, | Bb3:2 D4:1.5 C4:.5 Bb3:2, | A3 G#3 A3 C#4 E4:2 | D4:4_ -:2 |
 A4:3_ G4 F4:2, | G4:1.5 A4:.5 Bb4:2 G4:2, | E4 F4 E4 C#4 A3:2, | D4:4_ -:2"""
storm = "Dm Gm A7 Dm Dm Gm A7 Dm".split()
p.line("vc",4,lament,[.56,.5,.52,.46,.58,.58,.54,.48]); p.line("hn",4,lament,[.42,.38,.4,.36,.44,.44,.42,.38])
for b,c in enumerate(storm): p.run(["vn","v2"],4+b,fall[c],.27)
p.chords(["va"],4,"A3 | Bb3 | A3 | A3 | A3 | Bb3 | A3 | A3",(1,2,4,5),.9,.24,"spic")
p.line("cb",4,"D2:3, -:3 | G1:3, -:3 | A1:3, -:3 | D2:3, -:3 | F2:3, -:3 | G1:3, -:3 | A1:3, -:3 | D2:3, -:3",.3); p.line("bn",4,"D3! - A2! -:3 | G2! - D3! -:3 | A2! - E3! -:3 | D3! - A2! -:3 | F2! - C3! -:3 | G2! - D3! -:3 | A2! - E3! -:3 | D3! - A2! -:3",.28)
p.line("ob",7,"-:3 F5:1.5 E5:.5 D5 | -:6 | -:6 | -:6 | -:3 F5:1.5 E5:.5 D5",.27)
# Higher branches.
p.line("vn",12,"D5^ F5 Bb5 A5^ F5 D5 | Eb5^ G5 C6 Bb5^ G5 Eb5 | E5^ G5 Bb5 D6^ Bb5 G5 | C#5 E5 A5 G5 E5 C#5",[.46,.48,.52,.5])
p.line("fl",12,"Bb5! - D6! -:3 | C6! - Eb6! -:3 | D6! - E6! -:3 | C#6:.5 Bb5:.5 A5 G5 E5:2, -",.24)
p.chords(["v2"],12,"F4 | G4 | G4 | E4",(0,),5.7,.24,"trem"); p.chords(["va"],12,"Bb3 | C4 | Bb3 | A3",(0,),5.7,.22,"trem")
p.line("vc",12,"Bb2^ -:2 F3^ -:2 | C3^ -:2 G3^ -:2 | E3^ -:2 Bb2^ -:2 | A2:3_ G3 E3 C#3",.46); p.line("cb",12,"Bb1:3, -:3 | C2:3, -:3 | E2:3, -:3 | A1:5_ -",.3)
p.line("hn",12,"D4:3^ F4:2, - | Eb4:3^ G4:2, - | D4:3^ G4:2, - | A4:3_ -:3",.38); p.line("tb",12,"Bb2:3^ -:3 | C3:3^ -:3 | E3:3^ -:3 | A2:3^ -:3",.28)
# The wind drops. One leaf, and the cello where it began.
p.line("vc",16,"F4:3_ E4 D4:2, | Bb3:2 D4:1.5 C4:.5 Bb3:2, | A3:2 G#3 A3 F4 E4 | C#4:2 E4 A3:2, -",[.44,.38,.4,.36])
p.line("hp",16,"D3:2 A3 D4 F4:2 | G2:2 D3 G3 Bb3:2 | A2:2 E3 A3 C#4:2 | A2 E3 G3 C#4:3",.24)
p.line("fl",16,"-:4 A5 F5 | D5:2, -:4 | -:4 E5 C#5 | -:6",.18); p.line("cl",17,"-:2 G4:3_ F4 | E4:4_ -:2 | -:3 G4 Bb4 C#5",.2)
p.play("gl",16,3,2,"F6",.045); p.play("gl",18,3,2,"E6",.045); p.line("vn",19,"-:3 A4:.5 Bb4:.5 C#5:.5 E5:.5 G5:.5 A5:.5",.42); p.play("roll",19,0,6,49,.2)
# Everything that was still on the trees.
full = """
 F5:3_ E5 D5:2, | Bb4:2 D5:1.5 C5:.5 Bb4:2, | A4 G#4 A4 C#5 E5:2 | D5:4_ -:2 |
 A5:3_ G5 F5:2, | G5:1.5 A5:.5 Bb5:2 G5:2, | E5 F5 E5 C#5 A4:2, | D5:4_ -:2 | G5:1.5 A5:.5 Bb5:2 D6:2, | C#6:2 Bb5 A5 G5 E5"""
p.line("vn",20,full,[.58,.54,.55,.5,.6,.6,.56,.52,.6,.6]); p.line("tr",20,full.split("| G5:1.5 A5:.5 Bb5:2 D6")[0],.3); p.line("tr",28,"D5:4_ -:2 | E5:4_ -:2",.28)
p.line("hn",20,full.split("| G5:1.5 A5:.5 Bb5:2 D6")[0],.44,octave=-1); p.line("hn",28,"Bb4:3_ G4:3 | A4:3_ G4 E4 C#4",.44)
for b,c in enumerate(storm+["Gm","A7"]): p.run(["fl","cl"],20+b,fall[c],.25); p.run(["v2"],20+b,fall[c],.3,-1 if c in ("Dm","Bb") else 0) if c not in ("Dm","Gm","A7") else p.chords(["v2"],20+b,{"Dm":"F4","Gm":"G4","A7":"G4"}[c],(0,),5.7,.3,"trem")
p.chords(["va"],20,"A3 | Bb3 | A3 | A3 | A3 | Bb3 | A3 | A3 | Bb3 | A3",(0,),5.7,.28,"trem")
p.line("vc",20,"D3^ - A2= D3 F3 A3 | G2^ - D3= G3 Bb3 D4 | A2^ - E3= A3 C#4 E4 | D3^ - A3= F3 D3 A2 | F2^ - C3= F3 A3 C4 | G2^ - D3= G3 Bb3 D4 | A2^ - E3= A3 G3 E3 | D3^ - A3= F3 D3 A2 | G2^ - D3= G3 Bb3 D4 | A2 C#3 E3 G3 E3 C#3",.46)
p.line("cb",20,"D2:3, -:3 | G1:3, -:3 | A1:3, -:3 | D2:3, -:3 | F2:3, -:3 | G1:3, -:3 | A1:3, -:3 | D2:3, -:3 | G1:3, -:3 | A1:5_ -",.34)
p.line("tb",20,"D3:4_ -:2 | G2:4_ -:2 | A2:4_ -:2 | D3:2, A2:2, -:2 | F3:4_ -:2 | G2:4_ -:2 | A2:4_ -:2 | D3:2, A2:2, -:2 | G2:5_ - | A2:5_ -",.34); p.line("bn",20,"D3:3, -:3 | G2:3, -:3 | A2:3, -:3 | D3:3, -:3 | F2:3, -:3 | G2:3, -:3 | A2:3, -:3 | D3:3, -:3 | G2:3, -:3 | A2:3, -:3",.28)
# Three blows, and the last leaves go round the whole orchestra.
p.line("vn",30,"F5:2^ E5:2^ D5:2^ | F5:.5 E5:.5 D5:.5 A4:.5 F4 -:3",[.6,.44]); p.line("tr",30,"D5:2^ C#5:2^ A4:2^ | -:6",.34); p.line("hn",30,"F4:2^ E4:2^ D4:2^ | D4:4_ -:2",[.46,.24]); p.line("tb",30,"D3:2^ A2:2^ D3:2^ | -:6",.4)
p.line("vc",30,"D3:2^ A2:2^ D3:2^ | -:3 A3:.5 F3:.5 E3:.5 D3:.5 A2",.5); p.line("cb",30,"D2:2^ A1:2^ D2:2^ | D2:4_ -:2",.36); p.line("va",30,"A3:2^ G3:2^ F3:2^ | -:2 F4:.5 E4:.5 D4:.5 A3:.5 F3:2,",.4); p.line("v2",30,"A4:2^ G4:2^ F4:2^ | -:6",.4)
for b,t,k,v in [(4,0,"D3",.28),(8,0,"D3",.28),(12,0,"D3",.28),(14,0,"G2",.3),(15,0,"A2",.36),(19,3,"A2",.24),(20,0,"D3",.46),(21,0,"G2",.36),(22,0,"A2",.38),(23,0,"D3",.38),(24,0,"D3",.42),(25,0,"G2",.38),(26,0,"A2",.4),(27,0,"D3",.4),(28,0,"G2",.42),(29,0,"A2",.44),(30,0,"D3",.5),(30,2,"A2",.46),(30,4,"D3",.52)]: p.play("ti",b,t,1.8,k,v)
p.play("bd",20,0,2,36,.36); p.play("cy",20,0,3,49,.12); p.play("bd",30,4,2,36,.4); p.play("roll",29,0,6,49,.22)

leaves.seat(0, 4, fl=1.5, cl=1.5, cb=-4, vc=-3)
leaves.seat(12, 16, vc=-1.5, ti=-2)
leaves.seat(20, 30, vn=1, tr=1, ti=-2.5, vc=-1)
leaves.seat(30, 32, vn=2, ti=-3, vc=-2.5, cb=-3)
chase.seat(12, 16, vc=-2)
chase.seat(24, 32, vn=1, ti=-3)
furiant.seat(24, 32, vn=1.5, ti=-4)
furiant.seat(16, 20, vc=-1.5)
# Decibels beside the four acts of summer.
chase.level, furiant.level, leaves.level = -1, -.7, .3
# How to leave a wave at any bar.
dumka.exits = "lament hearth"
chase.exits = "call spur skip"
furiant.exits = "stamp bow-out"
leaves.exits = "shadow low"

# Between the waves. Three bars while the fairy heals, each on its way to the next tune.
dusk = Piece([(98,73),(84,87),(122,94)], {0:[(1,2.5,1.2)],2:[(4,6,.85)]}, [(0,0),(3,0)], {}, crest=-1, seed=781, level=-7.2)
p=dusk
p.line("cl",0,"F4:2.5_ E4:.5 D4:2, - | -:6 | -:3 G4 A4 Bb4,",[.21,.2,.17])
p.line("hn",1,"F4:2= F4= A4:2= F4= | C4:2= C4= E4:2, -",[.25,.22]); p.line("hn2",1,"A3:2= A3= C4:2= A3= | G3:2= G3= Bb3:2, -",[.2,.18])
p.line("hp",0,"D3:2 A3 D4:2 - | F2:2 C3 A3:2 - | C3:2 G3 Bb3:2 -",.19); p.line("vc",0,"D3:4_ -:2 | F2:3, -:3 | C3:4, -:2",.16)
clearing = Piece([(98,73),(84,87),(122,94)], {0:[(1,2.5,1.2)],2:[(4,6,.85)]}, [(0,0),(3,0)], {}, crest=-1, seed=782, level=-7.2)
p=clearing
p.line("bn",0,"A3:2_ G3 F3:2, - | E3:1.5 F3:.5 G3 Bb3:2, - | A3:2, - A2! C#3! E3!",[.23,.21,.21])
p.line("ob",0,"-:3 D5:1.5 C5:.5 A4 | Bb4:3_ G4:2, - | C#5:2, -:4",[.2,.18,.15])
p.line("hp",0,"D3:2 A3 D4:2 - | G2:2 D3 Bb3:2 - | A2:2 E3 C#4:2 -",.18); p.line("vc",0,"D3:4_ -:2 | G2:3, -:3 | A2:4_ -:2",.15); p.line("hn",1,"-:3 D4:2, - | E4:3, -:3",.15)
embers = Piece([(98,73),(84,87),(122,94)], {0:[(1,2.5,1.2)],2:[(4,6,.85)]}, [(0,0),(3,0)], {}, crest=-1, seed=783, level=-7.2)
p=embers
p.line("vc",0,"F4:2.5_ E4:.5 D4:2, - | Bb3:3_ A3:2 G3 | A3:2, -:4",[.32,.28,.24])
p.line("fl",1,"-:3 D6:.5 A5:.5 F5:.5 E5:.5 D5! | -:3 C#6:.5 A5:.5 G5:.5 E5:.5 C#5!",.17); p.line("cl",0,"-:3 A4:2, - | -:3 D4:3 | C#4:3, -:3",.15)
p.line("hp",0,"D3:2 A3 D4:2 - | G2:2 D3 Bb3:2 - | A2:2 E3 -:3",.18); p.line("va",1,"D4:4_ -:2 | E4:4_ -:2",.12,"trem"); p.play("ti",2,3,2,"A2",.12)
pieces = {"dumka": dumka, "dusk": dusk, "chase": chase, "clearing": clearing, "furiant": furiant, "embers": embers, "leaves": leaves}
