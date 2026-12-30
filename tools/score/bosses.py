"""The Ford · the bosses. Three dances from the Poland of Chopin, Moniuszko and Wieniawski.

The Chimera keeps the battle of the main score. The Centipede has an oberek that
divides as it does, the Cyclops a polonaise for an elephant, who can't see his feet,
and the Bear a highland dance with good manners, wrong notes and very little sanity.
"""

import numpy as np
from piece import Piece, breathe
from score import Note, key

# A Hundred Feet. An oberek, two of its turns to the bar. The violins whirl over
# plucked legs that never all land together.
oberek = Piece(breathe(54, 36, seed=81, holds={7:1.06,15:1.08,23:1.03,27:1.12,35:1.1}),
    {b:[(1.5,3,1.06)] for b in range(8, 16)},
    [(0,1),(8,.6),(15,1),(16,-.6),(20,.4),(24,.4),(27,1),(28,.8),(36,.6)], {("vn",0):.02}, crest=28*6, seed=811, tight=True)
p=oberek
whirl="""
 A5:.5 G#5:.5 A5:.5 F5:.5 D5! A5:.5 G#5:.5 A5:.5 F5:.5 D5! | E5:.5 F5:.5 G5:.5 F5:.5 E5! D5! A4:2^ |
 G5:.5 F#5:.5 G5:.5 E5:.5 C#5! G5:.5 F#5:.5 G5:.5 E5:.5 C#5! | D5:.5 E5:.5 F5:.5 E5:.5 D5! C#5! A4:2^ |
 A5:.5 G#5:.5 A5:.5 F5:.5 D5! A5:.5 G#5:.5 A5:.5 F5:.5 D5! | Bb5:.5 A5:.5 Bb5:.5 G5:.5 D5! G5:.5 F5:.5 G5:.5 D5:.5 Bb4! |
 E5:.5 F5:.5 E5:.5 D5:.5 C#5! G5:.5 F5:.5 E5:.5 D5:.5 C#5! | """
p.line("vn",0,whirl+"D5! F5! A5! D5:2^ -",[.5,.46,.5,.46,.52,.52,.5,.5])
legs="D3 / A2 | D3 / A2 | A2 / E3 | D3 / A2 | D3 / A2 | G2 / D3 | A2 / E3 | D3 / A2"
trot="A3 D4 F4 | A3 D4 F4 | G3 C#4 E4 | A3 D4 F4 / G3 C#4 E4 | A3 D4 F4 | Bb3 D4 G4 | G3 C#4 E4 | A3 D4 F4"
p.chords(["vc"],0,legs,(0,3),1,.46,"pizz"); p.chords(["va","v2","cl"],0,trot,(1,2,4,5),.6,.2,"spic")
p.line("bn",0,"D3! -:2 A2! -:2 | D3! -:2 A2! -:2 | A2! -:2 E3! -:2 | D3! -:2 A2! -:2 | D3! -:2 A2! -:2 | G2! -:2 D3! -:2 | A2! -:2 E3! -:2 | D3! -:2 A2! -:2",.26)
p.line("cb",0,"D2:2, -:4 | -:6 | A1:2, -:4 | -:6 | D2:2, -:4 | G1:2, -:4 | A1:2, -:4 | D2:2, -:4",.3)
p.line("fl",1,"-:4 A5:.5 Bb5:.5 A5! | -:6 | -:4 C#6:.5 D6:.5 E6! | -:6 | -:6 | -:6 | -:4 A5:.5 Bb5:.5 C6!",.2)
# In F the reeds find the tune of a village band, over the drone of its bass.
reeds="""
 C5:.5 D5:.5 C5! A5:1.5_ G5:.5 F5! C5! | D5:.5 E5:.5 D5! Bb5:1.5_ A5:.5 G5! D5! | C5:.5 D5:.5 E5! Bb5:1.5_ A5:.5 G5! E5! | A5:2^ F5! A4! C5! F5! |
 F5:1.5 E5:.5 D5! A5:2^ F5! | G5:1.5 F5:.5 D5! Bb5:2^ G5! | G5:1.5 F5:.5 Eb5! Bb5:2^ G5! | C#5! E5! G5! A5:2^ -"""
p.line("ob",8,reeds,[.42,.42,.44,.44,.46,.5,.52,.54]); p.line("cl",8,reeds,.27,octave=-1)
p.line("vc",8,"F2^ C3! C3! F2^ C3! C3! | Bb2^ F3! F3! G2^ D3! D3! | C3^ G3! G3! C3^ G3! G3! | F2^ C3! C3! F2^ C3! C3! | D3^ A3! A3! D3^ A3! A3! | G2^ D3! D3! G2^ D3! D3! | Eb3^ Bb3! Bb3! Eb3^ Bb3! Bb3! | A2^ E3! E3! A2^ -:2",.34)
p.line("cb",8,"F1:5_ - | Bb1:3 G1:2, - | C2:5_ - | F1:5_ - | D2:5_ - | G1:5_ - | Eb2:5_ - | A1:4_ -:2",.26)
p.chords(["va","v2"],8,"A3 F4 | Bb3 F4 / Bb3 G4 | Bb3 E4 | A3 F4 | A3 F4 | Bb3 G4 | Bb3 G4 | A3 C#4",(2,5),.7,.3,"spic")
p.line("vn",9,"-:3 G5:.5 F#5:.5 G5:.5 F#5:.5 G5! | -:6 | -:3 F5:.5 E5:.5 F5:.5 E5:.5 F5! | -:3 A5:.5 G#5:.5 A5:.5 G#5:.5 A5! | -:3 Bb5:.5 A5:.5 Bb5:.5 A5:.5 Bb5! | -:3 Bb5:.5 A5:.5 Bb5:.5 A5:.5 Bb5! | A5:.5 G5:.5 E5:.5 C#5:.5 A4! C#5:.5 E5:.5 G5:.5 Bb5:.5 A5!",.26)
# Cut in two, it goes on in both halves. Each bar fits over every other, so the
# round can divide until the whole orchestra is crawling.
crawl=["A4! D5! F5^ E5:1.5 D5:.5 C#5!","F5! E5! D5! G5:1.5^ F5:.5 E5!","D5:.5 E5:.5 F5! D5! C#5:.5 D5:.5 E5! C#5!","F5:.5 E5:.5 D5:.5 E5:.5 F5:.5 A5:.5 G5:.5 F5:.5 E5:.5 C#5:.5 A4!"]
def crawler(part,first,power,octave=0,last=24):
    p.line(part,first," | ".join(crawl[(b-first)%4] for b in range(first,last)),power,octave=octave)
crawler("vc",16,.46,-1); crawler("va",17,.4,-1); crawler("vn",18,.44); crawler("fl",19,.3,1); crawler("bn",20,.3,-2); crawler("cl",21,.26); crawler("ob",22,.28)
p.chords(["cb"],16,"D2 / A1 | "*7+"D2 / A1",(0,3),1.4,.34,"lift"); p.chords(["v2"],20,"F4 / E4 | "*3+"F4 / E4",(1,2,4,5),.6,.2,"spic")
# Only heads and tails now, each half a bar behind the last, and climbing.
for b,(low,high,bass) in enumerate([("D4","A4","D3"),("Eb4","Bb4","Eb3"),("E4","B4","E3")]):
    q=24+b
    for part,t,o,v in [("vc",0,-12,.5),("va",1.5,0,.44),("vn",3,12,.5),("fl",4.5,12,.34)]:
        for k,s in enumerate((0,-1,7)): p.play(part,q,t+k*.5,.5,key(low)+o+s,v,"lift" if k==2 else "leg")
    p.play("cb",q,0,3,key(bass)-12,.36); p.play("hn",q,0,2,key(low),.36,"accent"); p.play("hn",q,3,2,key(high),.38,"accent"); p.play("tb",q,3,2,bass,.36,"accent"); p.play("ti",q,3,1,"D3" if b<2 else "A2",.3)
for part,o,v in [("vn",0,.6),("va",-1,.5),("vc",-1,.54),("fl",1,.34),("cl",0,.34),("ob",0,.34)]:
    p.line(part,27,"A4:.5 Bb4:.5 C#5:.5 A4:.5 C#5:.5 D5:.5 E5:.5 C#5:.5 E5:.5 G5:.5 Bb5:.5 G5:.5",v,octave=o)
p.line("cb",27,"A1:5_ -",.4); p.line("hn",27,"C#4:3^ E4:3^",.46); p.line("tr",27,"E5:3^ G5:3^",.36); p.line("tb",27,"A2:3^ C#3:3^",.4); p.play("roll",27,0,6,49,.24)
# All of it at once. The horns throw the swordsman's falling turn across the whirl.
end="E5:.5 F5:.5 G5:.5 E5:.5 C#5:.5 A4:.5 C#5:.5 E5:.5 G5:.5 Bb5:.5 A5^"
p.line("vn",28,whirl+end,.6); p.line("fl",28,whirl+end,.3,octave=1); p.line("cl",28,whirl+end,.28)
call="F5:2.5_ E5:.5 D5:3^ | D5:3^ A4:3^ | G5:2.5_ F5:.5 E5:3^ | F5:3^ E5:3^ | F5:2.5_ E5:.5 D5:3^ | G5:3^ Bb5:3^ | G5:2.5_ F5:.5 E5:3^ | C#5:2^ E5:2^ A5:2^"
p.line("hn",28,call,.62,octave=-1); p.line("tr",28,call,.36)
p.line("tb",28,"D3:3^ A2:3^ | D3:3^ A2:3^ | A2:3^ E3:3^ | D3:3^ A2:3^ | D3:3^ A2:3^ | G2:3^ D3:3^ | A2:3^ E3:3^ | A2:2^ C#3:2^ E3:2^",.38)
p.line("vc",28,"D3^ A3! A3! A2^ A3! A3! | D3^ A3! A3! A2^ A3! A3! | A2^ G3! G3! E3^ G3! G3! | D3^ A3! A3! A2^ G3! G3! | D3^ A3! A3! A2^ A3! A3! | G2^ G3! G3! D3^ G3! G3! | A2^ G3! G3! E3^ G3! G3! | A2:2^ C#3:2^ E3:2^",.5)
p.line("cb",28,"D2:3^ A1:3^ | D2:3^ A1:3^ | A1:3^ E2:3^ | D2:3^ A1:3^ | D2:3^ A1:3^ | G1:3^ D2:3^ | A1:3^ E2:3^ | A1:5_ -",.4)
p.chords(["va","v2"],28,"D4 F4 | D4 F4 | C#4 E4 | D4 F4 / C#4 E4 | D4 F4 | D4 G4 | C#4 E4 | C#4 G4",(1,2,4,5),.7,.34,"spic"); p.line("bn",28,"D3! -:2 A2! -:2 | D3! -:2 A2! -:2 | A2! -:2 E3! -:2 | D3! -:2 A2! -:2 | D3! -:2 A2! -:2 | G2! -:2 D3! -:2 | A2! -:2 E3! -:2 | A2:5_ -",.32)
for b,t,k,v in [(0,0,"D3",.3),(2,0,"A2",.24),(4,0,"D3",.28),(6,0,"A2",.28),(12,0,"D3",.28),(15,0,"A2",.36),(16,0,"D3",.24),(20,0,"D3",.26),(22,3,"A2",.28),(27,0,"A2",.38),(28,0,"D3",.52),(29,3,"A2",.38),(30,0,"A2",.44),(31,0,"D3",.4),(32,0,"D3",.48),(33,3,"D3",.4),(34,0,"A2",.46),(35,0,"A2",.5),(35,2,"A2",.5),(35,4,"A2",.54)]: p.play("ti",b,t,1.5,k,v)
p.play("bd",28,0,2,36,.42); p.play("cy",28,0,3,49,.13); p.play("roll",35,0,6,49,.18)

# The One-Eyed Polonaise. Three heavy beats with the polonaise's quick pair after
# the first. He was a king once, or has been told so. The tuba has his tune, the
# greatest drum his feet, and neither can see where it is going.
polonaise = Piece(breathe(61, 26, beats=3, seed=82, holds={3:1.12,7:1.05,11:1.14,12:1.12,13:1.12,14:1.12,15:1.14,16:1.08,17:1.2,25:1.14}),
    {b:[(1.5,2,.86)] for b in (4,6,8,10,18,20,22,24)},
    [(0,0),(3,.6),(4,.6),(10,.8),(12,-2.4),(16,-1.6),(17,.2),(18,1),(26,.6)], {}, crest=18*6, seed=823)
p=polonaise
def step(desks,bar,harmony,power,art="stacc"):
    p.chords(desks,bar,harmony,(0,2,3,4,5),.8,power,art); p.chords(desks,bar,harmony,(1,1.5),.4,power*.8,art)
def feet(bar,power,places=(0,3)):
    for i,t in enumerate(places): p.play("gd",bar,t,2,43,power*(1 if i==0 else .72)); p.play("bd",bar,t,2,36,power*(.8 if i==0 else .5))
# An elephant's call: up into the note, a shake, and down again.
def trumpet(bar,t,d,power,top="A5"):
    for part,down in (("tr",0),("hn",-8),("tb",-24)):
        p.add(Note(part,bar*6+t,d,key(top)+down,power*(1.1 if part=="tr" else .9),"leg",(7,5,.55)))
# Down the stairs, on every drum there is.
def tumble(bar,t,power):
    for k,(part,note) in enumerate([("td",36),("td",36),("ti","D3"),("td",36),("ti","A2"),("gd",41)]): p.play(part,bar,t+k*.5,.5,note,power*(.7+.07*k))
def fall(bar,t,note,power): p.play("fa",bar,t,1.5,note,power)
# He is heard before he is seen, and not by accident.
step(["tu"],0,"D2 | D2 | Eb2",.5); step(["vc"],0,"D3 | D3 | Eb3 | D3 / A2",.34,"spic"); p.line("cb",0,"D2:2, -:2 D2! D2! | D2:2, -:2 D2! D2! | Eb2:2, -:2 Eb2! Eb2! | D2:2, - A1:3_",.34)
for b in range(3): feet(b,.62+.06*b); [p.play("ti",b,t,1,"D3",.3+.05*b) for t in (0,3,4,5)]
p.line("hn",0,"-:3 A3:1.5_ Bb3:.5 A3, | -:3 D4:1.5_ Eb4:.5 D4, | -:3 G4:1.5_ F4:.5 Eb4, | -:6",[.42,.46,.52,.4])
p.line("tb",0,"-:6 | -:3 A3:1.5_ Bb3:.5 A3, | -:3 Bb3:1.5_ Ab3:.5 G3, | -:6",.38)
trumpet(3,0,3,.62); tumble(3,3,.62)
king="""
 D5:1.5_ A4:.5 D5:.5 E5:.5 F5:2_ E5, | D5:.5 C#5:.5 D5! G5:2_ F5:.5 E5:.5 D5, | C#5:1.5_ D5:.5 E5, G5:1.5_ F5:.5 E5, | F5! D5:.5 E5:.5 F5:1.5_ E5:.5 D5:2, |
 A5:1.5_ F5:.5 A5:.5 Bb5:.5 C6:2_ A5, | Bb5:.5 A5:.5 Bb5! D6:2_ C6:.5 Bb5:.5 F5, | G5:1.5_ F5:.5 E5, Bb5:1.5_ A5:.5 G5, | E5! C#5:.5 D5:.5 E5:1.5_ D5:.5 C#5:2,"""
# The tune walks in the tuba and the trombone, with the horns above. The strings only
# hold up the train of his cloak.
p.line("tu",4,king,.72,octave=-2); p.line("tb",4,king,.42,octave=-2); p.line("hn",4,king,.44,octave=-1)
step(["va","v2"],4,"D4 F4 | D4 G4 | C#4 E4 | D4 F4 | C4 F4 | D4 F4 | Bb3 E4 | C#4 E4",.27,"spic")
p.line("cb",4,"D2:2^ -:2 D2! D2! | G1:2^ -:2 G1! G1! | A1:2^ -:2 A1! A1! | D2:2^ -:4 | F1:2^ -:2 F1! F1! | Bb1:2^ -:2 Bb1! Bb1! | E2:2^ -:2 E2! E2! | A1:2^ -:4",.4)
p.line("vc",4,"D2:2^ -:4 | G2:2^ -:4 | A2:2^ -:4 | D3:2^ -:4 | F2:2^ -:4 | Bb2:2^ -:4 | E2:2^ -:4 | A2:2^ -:4",.4)
for b in range(4,11): feet(b,.74,(0,3) if b!=9 else (0,3.5))
feet(11,.74,(0,))
p.line("vn",8," | ".join(king.split("|")[4:8]),.36); p.line("cl",4,king,.26,octave=-1)
# Small birds, who find him very funny.
p.line("fl",5,"-:4 D6:.5 Eb6:.5 D6! | -:6 | -:4 A5:.5 Bb5:.5 A5! | -:6 | -:4 D6:.5 Eb6:.5 D6! | -:6 | -:6",.24); p.line("ob",5,"-:4 Bb5:.5 C6:.5 Bb5! | -:6 | -:4 F5:.5 G5:.5 F5! | -:6 | -:4 F5:.5 G5:.5 F5! | -:6 | -:6",.24)
# He treads on his own foot at the end of each phrase.
fall(7,4,"C#4",.62); fall(11,2.5,"Bb3",.66); tumble(11,3,.66)
# Struck blind. He remembers a nocturne from before the hole in his face, and
# dances it on the tips of his toes. The drum still knows where he is.
p.line("tu",12,"D5:2.5_ Eb5:.5 F5:2_ D5, | C5:2_ A4 Eb5:1.5_ D5:.5 C5, | Bb4:2_ D5 G5:2_ F5, | G5:1.5_ F5:.5 Eb5 Bb4:2, - | -:6 | -:6",[.62,.58,.62,.56,.5,.5],octave=-2)
p.line("cl",12,"-:6 | -:6 | -:3 -:1.5 D5:.5 Eb5:.5 F5:.5 | Bb5:2_ G5 Eb5:2, - | -:6 | -:6",.28); p.line("solo",16,"Bb5:2_ A5:.5 G5:.5 E5:2_ G5 | A5:3_ -:3",[.62,.5])
p.line("hp",12,"Bb3 F4 D5 F5 D5 F4 | A3 Eb4 C5 Eb5 C5 Eb4 | Bb3 D4 G4 Bb4 G4 D4 | Bb3 Eb4 G4 Bb4 G4 Eb4 | Bb3 D4 E4 Bb4 E4 D4 | A3 C#4 E4 A4:3",.24)
p.line("cb",12,"Bb1:2 -:4 | F1:2 -:4 | G1:2 -:4 | Eb2:2 -:4 | E2:2 -:4 | A1:2 -:4",.24,"lift"); p.line("va",12,"F3:5_ - | Eb4:3_ C4:2, - | D4:3_ Bb3:2, - | Bb3:5_ - | Bb3:5_ - | G3:3_ C#4:3_",.16)
for b in range(12,16):
    for t in (0,2,4): p.play("gd",b,t,1,43,.2 if t==0 else .13)
# And there was the pond.
fall(16,4.5,"C#4",.5); tumble(17,0,.56); trumpet(17,3,3,.66); p.play("roll",17,2,4,49,.24)
# He gets up angry, with every drum. The bass runs in chains of four, as in
# Chopin's great A flat, and the tuba stamps.
bars=king.split("|"); bars[4:6]=["A5:1.5_ F5:.5 F5:.5 G5:.5 A5:2_ F5,","D5:.5 C5:.5 D5! Bb5:2_ A5:.5 G5:.5 F5,"]
p.line("tr",18," | ".join(bars[:8]),.5); p.line("hn",18,king,.66,octave=-1); p.line("tb",18,king,.5,octave=-2); p.line("vn",18,king,.4); p.line("ob",18,king,.24)
chain={"D":"D3 C3 Bb2 A2 D3 C3 Bb2 A2 D3 C3 Bb2 A2","G":"G3 F3 Eb3 D3 G3 F3 Eb3 D3 G3 F3 Eb3 D3","A":"A3 G3 F3 E3 A3 G3 F3 E3 A3 G3 F3 E3","F":"F3 E3 D3 C3 F3 E3 D3 C3 F3 E3 D3 C3","B":"Bb3 A3 G3 F3 Bb3 A3 G3 F3 Bb3 A3 G3 F3","E":"E3 D3 C#3 Bb2 E3 D3 C#3 Bb2 E3 D3 C#3 Bb2"}
for b,c in enumerate("DGADFBE"): p.run(["vc"],18+b,chain[c],.44); p.run(["bn"],18+b,chain[c],.26)
p.line("vc",25,"A2^ C#3! E3! G3! A3:2^",.5); p.line("bn",25,"A2^ C#3! E3! G3! A3:2^",.34)
step(["tu"],18,"D2 | G2 | A2 | D2 | F2 | Bb1 | E2 | A1",.62); step(["va","v2"],18,"D4 F4 | D4 G4 | C#4 E4 | D4 F4 | C4 F4 | D4 F4 | Bb3 E4 | C#4 E4",.34,"spic")
p.line("cb",18,"D2:3^ D2:2^ - | G1:3^ G1:2^ - | A1:3^ A1:2^ - | D2:3^ D2:2^ - | F1:3^ F1:2^ - | Bb1:3^ Bb1:2^ - | E2:3^ E2:2^ - | A1:2^ -:2 A1:2^",.44)
for b in range(18,26): feet(b,.92,(0,2,4) if b in (18,22,25) else (0,3))
for b,k in [(18,"D3"),(19,"D3"),(20,"A2"),(21,"D3"),(22,"A2"),(23,"D3"),(24,"A2"),(25,"A2")]:
    for t,d,f in ((0,1,1),(1,.5,.5),(1.5,.5,.55),(2,1,.7),(3,1,.75),(4,1,.6),(5,1,.6)): p.play("ti",b,t,d,k,.52*f)
    for t in (1,1.5,4.5,5,5.5): p.play("td",b,t,.5,36,.4)
fall(21,4,"C#4",.7); fall(25,4.5,"B3",.7)
p.play("cy",18,0,3,49,.15); p.play("cy",22,0,3,49,.12); p.play("roll",3,2,4,49,.2); p.play("roll",25,2,4,49,.2)

# After You. A dance from the Tatra mountains, two beats to the bar, in the mode
# of its fiddlers with the fourth raised and the seventh lowered. The bassoon
# asks very nicely. Hunger has cost it its wits, so some of the notes are wrong.
goral = Piece(breathe(47, 40, seed=83, holds={0:1.6,1:1.7,2:1.55,3:1.75,11:1.05,19:1.12,20:1.6,21:1.65,22:1.55,23:1.6,31:1.04,39:1.14}),
    {}, [(0,-2.4),(3,-1.8),(4,.8),(12,.8),(19,.6),(20,-3),(23,-1.6),(24,1),(32,1),(40,.4)], {("bn",0):.05}, crest=24*6, seed=837, tight=True)
p=goral
p.two("bn",0,"A3_ B3:.5 C4:.5 B3 A3, | G#3:.5 A3:.5 B3 A3:2, | F#3 G#3:.5 A3:.5 G#3 F#3, | E3:.5 F#3:.5 G#3 A3:2,",[.6,.54,.6,.56])
p.line("vc",0,"D3:5_ - | D3:5_ - | D3:5_ - | A2:5_ -",.24); p.line("va",0,"A3:5_ - | A3:5_ - | A3:5_ - | E3:5_ -",.14)
# Its stomach answers for it.
p.line("cb",0,"-:6 | -:3 D2:1.5^ C2:1.5^ | -:6 | -:3 D2:1.5^ A1:1.5^",.5); p.line("tb",1,"-:3 D3:1.5^ C3:1.5^ | -:6 | -:3 D3:1.5^ A2:1.5^",.34)
p.two("cl",1,"- - F#4:.5 G#4:.5 A4 | - - - - | - - G#4:.5 A4:.5 B4",.18)
fiddle="""
 A5:.5 G#5:.5 A5! F#5! D5! | G#5:.5 F#5:.5 E5! F#5:2^ | E5:.5 F#5:.5 G#5! B5! G#5! | F#5:.5 E5:.5 D5! D5:2^ |
 C6:.5 B5:.5 A5! C6! A5! | A5:.5 G#5:.5 F#5! A5:2^ | G#5:.5 A5:.5 B5! G#5! E5! | F#5:.5 E5:.5 D5! D5:2^"""
second="""
 F#5:.5 E5:.5 F#5! D5! A4! | E5:.5 D5:.5 C#5! D5:2^ | B4:.5 D5:.5 E5! G#5! E5! | D5:.5 C#5:.5 A4! A4:2^ |
 A5:.5 G#5:.5 F#5! A5! F#5! | F#5:.5 E5:.5 D5! F#5:2^ | E5:.5 F#5:.5 G#5! E5! B4! | D5:.5 C#5:.5 A4! A4:2^"""
p.two("vn",4,fiddle,[.58,.54,.58,.54,.6,.56,.58,.54]); p.two("v2",4,second,.4); p.two("cl",8," | ".join(second.split("|")[4:]),.24)
def stamp(bar,roots,power,cb=.36):
    for b,(x,y) in enumerate(roots):
        for t,k in ((0,x),(1.5,y),(3,x),(4.5,y)): p.play("vc",bar+b,t,1.2,k,power*(1 if t in (0,3) else .7),"accent" if t in (0,3) else "stacc")
        for t in (0,3): p.play("cb",bar+b,t,1.4,key(x)-(12 if key(x)>=40 else 0),cb,"accent")
D,E,A,G=("D3","A3"),("E3","B3"),("A2","E3"),("G2","D3"); drone=[D,D,E,D,D,D,E,D]
stamp(4,drone,.5); p.chords(["va"],4,"F#4 | F#4 | G#4 | F#4 | F#4 | F#4 | G#4 | F#4",(1.5,4.5),1,.34,"spic"); p.chords(["bn"],4,"D3 | D3 | E3 | D3 | D3 | D3 | E3 | D3",(0,3),1.2,.3,"stacc")
p.two("fl",7,"- - A5:.5 B5:.5 A5! | - - - - | - - - - | - - - - | - - A5:.5 B5:.5 C6!",.26)
# Hunger. The horns push across the beat, as in a krakowiak, and the mode goes dark.
maw="""
 D4:.5 F4^ D4:.5 A4! F4! | G4:.5 F4^ E4:.5 F4:2^ | E4:.5 G4^ E4:.5 Bb4! G4! | A4:.5 G4^ E4:.5 F4:2^ |
 F4:.5 A4^ F4:.5 D5! A4! | Bb4:.5 A4^ G4:.5 Bb4:2^ | A4:.5 G4^ F4:.5 E4! C#4! | D4! A3! D4:2^"""
p.two("hn",12,maw,[.6,.56,.6,.58,.62,.62,.6,.6]); p.two("tb",12,maw,.38,octave=-1); p.two("bn",12,maw,.36,octave=-1); p.two("va",12,maw,.3)
F,C,Bb=("F2","C3"),("C3","G3"),("Bb2","F3"); stamp(12,[D,D,C,F,D,G,A,D],.48)
p.chords(["v2"],12,"D5 | D5 | C5 | C5 | D5 | D5 | C#5 | D5",(1.5,4.5),1,.3,"spic")
p.two("vn",13,"- - F5:.5 E5:.5 D5! | - - - - | - - A5:.5 G5:.5 F5! | - - - - | - - Bb5:.5 A5:.5 G5! | A5:.5 G5:.5 E5! G5:.5 E5:.5 C#5! | D5:.5 E5:.5 F5:.5 G5:.5 A5:2^",.46)
# It remembers itself. Would you mind, just this once?
p.two("cl",20,"A4_ B4:.5 C5:.5 B4 A4, | G#4:.5 A4:.5 B4 A4:2, | - - - - | - - - -",.42); p.two("solo",22,"D6_ C6:.5 B5:.5 A5 F#5, | E5:.5 F#5:.5 G5 E5:2_",[.46,.42])
p.line("vc",20,"D3:5_ - | D3:5_ - | D3:5_ - | A2:5_ -",.24); p.line("va",20,"F#3:5_ - | F#3:5_ - | F#3:5_ - | G3:3_ C#4:3_",.16); p.line("hp",20,"D3:1.5 A3:1.5 D4:3 | D3:1.5 A3:1.5 F#4:3 | D3:1.5 A3:1.5 D4:3 | A2:1.5 E3:1.5 C#4:3",.3)
p.line("cb",21,"-:3 D2:1.5^ C2:1.5^ | -:6 | A1:1.5^ A1:1.5^ A1:1.5^ A1:1.5^",[.5,.4,.52]); p.line("tb",21,"-:3 D3:1.5^ C3:1.5^ | -:6 | -:3 A2:1.5^ A2:1.5^",.38); p.play("roll",23,1,5,49,.24)
for t in (0,1.5,3,4.5): p.play("ti",23,t,1.4,"A2",.18+.06*t)
# No more manners. The whole village band, and the bear in the middle of it.
p.two("vn",24,fiddle,.64); p.two("fl",24,fiddle,.3); p.two("ob",24,second,.34); p.two("cl",24,second,.28); p.two("v2",24,second,.44); p.two("tr",24,"D5^ - A4^ D5! | E5^ - D5:2^ | E5^ - B4^ E5! | D5^ - D5:2^ | F#5^ - D5^ F#5! | E5^ - F#5:2^ | E5^ - B4^ E5! | D5^ - D5:2^",.4)
p.two("hn",24,"D4:.5 F#4^ D4:.5 A4! F#4! | G#4:.5 F#4^ E4:.5 F#4:2^ | E4:.5 G#4^ E4:.5 B4! G#4! | A4:.5 G#4^ E4:.5 F#4:2^ | F#4:.5 A4^ F#4:.5 C5! A4! | A4:.5 G#4^ F#4:.5 A4:2^ | B4:.5 G#4^ E4:.5 G#4! E4! | F#4! E4! D4:2^",.6)
stamp(24,drone,.54,.42); p.chords(["tb"],24,"D3 | D3 | E3 | D3 | D3 | D3 | E3 | D3",(0,3),1.2,.4,"accent"); p.chords(["bn"],24,"D3 | D3 | E3 | D3 | D3 | D3 | E3 | D3",(0,1.5,3,4.5),1.2,.34,"stacc"); p.chords(["va"],24,"F#4 | F#4 | G#4 | F#4 | F#4 | F#4 | G#4 | F#4",(1.5,4.5),1,.38,"spic")
gallop="""
 D5:.5 F#5:.5 A5:.5 F#5:.5 G#5:.5 F#5:.5 E5:.5 D5:.5 | E5:.5 G#5:.5 B5:.5 G#5:.5 A5:.5 G#5:.5 F#5:.5 E5:.5 | F#5:.5 A5:.5 D6:.5 A5:.5 C6:.5 A5:.5 F#5:.5 A5:.5 | G#5:.5 B5:.5 E6:.5 B5:.5 D6:.5 B5:.5 G#5:.5 E5:.5 |
 F5:.5 Bb5:.5 D6:.5 Bb5:.5 C6:.5 Bb5:.5 A5:.5 F5:.5 | G5:.5 Bb5:.5 D6:.5 Bb5:.5 C6:.5 Bb5:.5 A5:.5 G5:.5 | E5:.5 G5:.5 A5:.5 G5:.5 C#6:.5 A5:.5 G5:.5 E5:.5 | C#5^ E5^ G5^ A5^"""
p.two("vn",32,gallop,.62); p.two("fl",32,gallop,.32); p.two("cl",32,gallop,.28,octave=-1)
over="A4:3_ F#4 | B4:3_ G#4 | D5:3_ A4 | B4:2^ G#4:2^ | D5:3_ Bb4 | D5:2^ Bb4:2^ | A4:2^ G4:2^ | E4^ G4^ A4^ C#5^"
p.two("hn",32,over,.62); p.two("tr",32,over,.42); p.two("ob",32,over,.3)
stamp(32,[D,E,D,E,Bb,G,A,A],.56,.44); p.chords(["tb"],32,"D3 | E3 | D3 | E3 | Bb2 | G2 | A2 | A2",(0,3),1.3,.42,"accent"); p.chords(["bn"],32,"D3 | E3 | D3 | E3 | Bb2 | G2 | A2 | A2",(0,1.5,3,4.5),1.2,.34,"stacc")
p.chords(["va","v2"],32,"D4 F#4 | B3 E4 | A3 F#4 | B3 G#4 | D4 F4 | D4 G4 | C#4 G4 | C#4 G4",(1.5,4.5),1,.38,"spic")
for b,k,v in [(4,"D3",.42),(6,"A2",.3),(8,"D3",.38),(11,"D3",.34),(12,"D3",.4),(16,"D3",.4),(18,"A2",.4),(19,"D3",.42),(24,"D3",.56),(26,"A2",.36),(28,"D3",.48),(31,"D3",.44),(32,"D3",.52),(34,"D3",.46),(38,"A2",.5),(39,"A2",.54)]: p.play("ti",b,0,1.4,k,v); p.play("ti",b,3,1.4,k,v*.8)
p.play("bd",4,0,2,36,.36); p.play("bd",12,0,2,36,.36); p.play("bd",24,0,2,36,.5); p.play("cy",24,0,3,49,.15); p.play("bd",32,0,2,36,.42); p.play("roll",38,0,12,49,.2)

# Something is wrong with it, and now and then it shows. The tune stumbles, a wrong
# note is left hanging with nobody to cover it, and there is a silence in which
# everyone looks at the floor. Then the dance goes on, a little too briskly.
# For each bar: how long the note hangs and how long nobody dares to breathe, in
# seconds, and who gives the game away by how many semitones.
slips = {
    1: (1.0, .6, {"bn": 1}),
    7: (.85, .6, {"v2": 6}),
    11: (1.05, .75, {"v2": 6, "cl": 1}),
    15: (.85, .55, {"tb": 1}),
    19: (1.1, .8, {"tb": 1, "bn": 6}),
    21: (1.0, .65, {"cl": 1}),
    27: (.8, .5, {"vn": 1, "cl": 1}),
    31: (.95, .65, {"vn": 1, "tr": 6}),
    35: (1.05, .75, {"vn": 1, "tr": 1}),
    # The worst is the last. After it the music begins again, all politeness.
    39: (1.7, 1.2, {"tr": 1, "fl": 1, "cl": 6}),
}
drums = ("ti", "bd", "cy", "tm")
# Everyone else lets go at once. Guests that come later need this too.
def freeze(p):
    kept = []
    for n in p.notes:
        bar, t = divmod(n.at + 1e-6, 6)
        slip = slips.get(int(bar))
        if slip and n.part not in slip[2] and n.part != "fl2":
            if t > 3.1 or 3 <= t and n.length < 1 and n.part not in drums:
                continue
            if t < 3:
                n.length = min(n.length, 3 - t)
            elif n.part not in drums:
                n.length = .6
        kept.append(n)
    p.notes = kept
def slip(p):
    steps = np.diff(p.grid)
    for bar, (hang, silence, wrong) in slips.items():
        a = bar * 12
        steps[a + 3 : a + 6] *= 1.18
        steps[a + 6 : a + 9] = hang / 3
        steps[a + 9 : a + 12] = silence / 3
        for later, pace in ((1, .88), (2, .95)):
            if bar + later < p.bars:
                steps[a + 12 * later : a + 12 * later + 12] *= pace
        for part, shift in wrong.items():
            found = [n for n in p.notes if n.part == part and abs(n.at - bar * 6 - 3) < .01]
            assert len(found) == 1, (bar, part)
            n = found[0]
            # It droops when it notices.
            n.pitch, n.length, n.art, n.slide = n.pitch + shift, 1.5, "leg", (0, .7, .22)
            n.power *= 1.25
            p.notes = [m for m in p.notes if m.part != part or not bar * 6 + 3.01 < m.at < bar * 6 + 6]
        for n in p.notes:
            # Softly, softly.
            if bar * 6 + 6 <= n.at < bar * 6 + 9:
                n.power *= .82
    p.grid = np.r_[0, np.cumsum(steps)].tolist()
    freeze(p)
slip(goral)
# A thin ringing in its ears, for as long as it forgets itself.
for bar, v in ((1, .1), (11, .14), (19, .15), (21, .13), (31, .17), (35, .17), (39, .22)): p.play("fl2", bar, 3, 1.5, "Eb6", v)
# In the last dances the flute has already begun to lose its head a bar before.
for n in goral.notes:
    if n.part == "fl" and int(n.at // 6) in (26, 30, 34, 38): n.pitch += 1; n.power *= 1.5

# Keep the tune in front of the dancing.
oberek.seat(0, 8, vn=1.5, vc=-2.5, ti=-4)
oberek.seat(8, 16, ob=2, cl=1.5, cb=-4, vc=-2.5, vn=-1, ti=-3)
oberek.seat(24, 28, vn=1, hn=1.5, cb=-3, vc=-1.5, ti=-2)
oberek.seat(28, 36, vn=1, hn=1, ti=-3, cb=-1.5, vc=-1)
goral.seat(4, 12, vn=2, cl=1.5, v2=-1, ti=-4, vc=-2.5, cb=-3, va=-1)
goral.seat(12, 20, hn=1.5, ti=-3, cb=-2.5, vc=-1.5)
goral.seat(20, 24, cl=2.5, solo=4, cb=-4, hp=-3.5)
goral.seat(24, 40, vn=1.5, hn=1, ti=-3, cb=-1.5, vc=-1)
polonaise.seat(0, 4, gd=-2.5, bd=-3, ti=-3, cb=-4, vc=-1, hn=3, tb=3, tu=2, tr=1)
polonaise.seat(4, 12, gd=0, bd=-5, cb=-4, hn=2.5, tb=2.5)
polonaise.seat(16, 18, solo=5, gd=-2, ti=-3, hp=-1, tr=2, hn=1, tb=1)
polonaise.seat(18, 26, tr=3.5, hn=3, tb=2.5, vn=2, ob=2, gd=-2.5, bd=-7, ti=-5, td=-1, cb=-5, tu=-2, vc=-1)
# Decibels beside the Chimera's battle.
# The kujawiak, the slow sister of the oberek, which the village bands play in
# turn with it. The centipede lies curled up in the dark, and thinks. Once when it
# has finished dividing, and once more before it begins again.
oberek.insert(24, breathe(62, 8, 3, seed=91, holds={3:1.07,6:1.06,7:1.18}), [(0,-3.6),(4,-2.6),(7,-3.4)])
oberek.insert(44, breathe(62, 6, 3, seed=92, holds={0:1.1,3:1.07,5:1.2}), [(0,-2.8),(2,-2.4),(6,-3.2)])
p=oberek
p.line("solo",24,"""
 A4:2_ D5:1.5 E5:.5 F5:2 | E5:1.5_ F5:.5 E5 D5 A4:2, | Bb4:2_ D5:1.5 F5:.5 G5:2 | F5:1.5_ E5:.5 D5 C#5 E5:2, |
 A5:3_ G5 F5:2 | F5:1.5_ E5:.5 D5:2 Bb4:2, | G4_ Bb4 E5:2 D5 C#5 | D5:4, -:2""",[.6,.54,.6,.56,.66,.58,.56,.46])
p.line("cl",24,"-:6 | -:4 F4 E4 | D4:4_ -:2 | -:6 | F4:3_ E4 D4:2 | D4:4_ -:2 | -:6 | -:2 F4_ E4 D4:2,",.24)
p.line("vc",24,"D3:5_ - | D3:5_ - | G2:5_ - | A2:5_ - | F2:5_ - | Bb2:5_ - | E3:2, A2:3_ - | D3:5_ -",.3)
p.line("hp",24,"D3:2 A3 D4 F4:2 | D3:2 A3 D4 F4:2 | G2:2 D3 G3 Bb3:2 | A2:2 E3 G3 C#4:2 | F2:2 C3 A3 D4:2 | Bb2:2 F3 Bb3 D4:2 | E3:2 A2 G3 C#4:2 | D3 A3 D4 F4 A4:2",.26)
p.chords(["va","v2"],24,"A3 F4 | A3 F4 | Bb3 D4 | G3 C#4 | A3 D4 | Bb3 D4 | Bb3 D4 / G3 C#4 | A3 D4",(2,4),1.4,.2,"pizz")
# One leg after another, it wakes.
p.line("bn",31,"-:2 A2! Bb2! B2! C#3!",.3); p.line("cb",24,"D2:4_ -:2 | -:6 | G1:4_ -:2 | A1:4_ -:2 | F1:4_ -:2 | Bb1:4_ -:2 | E2:2, A1:2, -:2 | D2:4_ -:2",.22)
p.line("vc",44,"C4:2_ F4:1.5 G4:.5 A4:2 | G4:1.5_ A4:.5 G4 F4 E4:2, | D4:2_ F4:1.5 G4:.5 Bb4:2 | A4:1.5_ G4:.5 F4 E4 C#4:2, | D4:2_ E4 F4 A4:2 | A4:4, -:2",[.56,.5,.56,.52,.54,.46])
p.line("cl",44,"-:6 | -:4 Bb4 C5 | D5:4_ -:2 | -:6 | A4:4_ D5:2, | C#5:4_ -:2",.24)
p.line("hp",44,"F2:2 C3 F3 A3:2 | C3:2 G3 Bb3 E4:2 | Bb2:2 F3 Bb3 D4:2 | A2:2 E3 G3 C#4:2 | D3:2 A3 D4 F4:2 | A2:2 E3 G3 C#4:2",.26)
p.line("cb",44,"F1:4_ -:2 | C2:4_ -:2 | Bb1:4_ -:2 | A1:4_ -:2 | D2:4_ -:2 | A1:4_ -:2",.22)
p.chords(["va","v2"],44,"A3 C4 | Bb3 E4 | Bb3 D4 | G3 C#4 | A3 D4 | G3 C#4",(2,4),1.4,.2,"pizz")
# The whirl again, still half asleep.
p.line("solo",47,"-:6 | -:6 | A5:.5 G#5:.5 A5:.5 F5:.5 D5, -:3",.4)
oberek.level, polonaise.level, goral.level = 1.2, .8, .8

# Ways out for when the boss falls, a little over two seconds apart at most, as
# far as the bars allow. Where only a few are playing, so few finish.
def leave(p, *gentle):
    ways, last, loud = [], 0, 0
    for b in range(1, p.bars):
        if p.seconds(b * 6 + 6) - p.seconds(last * 6) < 2.4:
            ways.append(".")
            continue
        last = b
        soft = any(first < b <= end for first, end in gentle)
        ways.append("open" if soft else ("brass", "dark")[loud % 2])
        loud += not soft
    p.exits = " ".join(ways)
leave(oberek, (24, 32), (44, 50))
leave(polonaise, (12, 18))
leave(goral, (0, 4), (20, 24))

pieces = {"oberek": oberek, "polonaise": polonaise, "goral": goral}
