"""The Ford · Winter. Four waves, in concert pitch. The last brings the first one back as a storm."""

import score
from piece import Piece, breathe

# fmt: off
# Winter. Under Ice: the turn is almost frozen, one note to a bar. Open
# fifths in the harp, and a slow song in the depths, as if from the riverbed.
ice = Piece(
    [(116,112),(119,110),(112,114),(108,110),(110,125), (114,102),(102,102),(104,114),(108,123),
     (108,102),(102,101),(100,101),(101,108),(112,104),(103,104),(110,129), (116,112),(119,131)],
    {5:[(0,3,1.1)],8:[(4.5,6,1.1)],13:[(0,3,1.1)],15:[(4,6,1.15)],17:[(4,6,1.1)]},
    [(0,0),(1,-1),(4,-1.4),(6,-1.4),(8,-1.6),(9,-2),(12,-1.8),(13,-1),(15,-1.4),(16,-2),(18,-1.5)],
    {("solo",6):.05,("solo",30):.05,("vc",54):.05,("solo",81):.04}, crest=13*6, seed=911, level=-1.6)
p=ice
p.line("solo",1,"""
 F5:5_ E5 | D5:4_ -:2 | -:1.5 Bb4:1.5 D5:2 C5 | A4:5_ - |
 F5:3_ E5:1.5 D5:1.5 | F5:2 G5 Bb5:2_ A5 | G5:3_ E5:2, - | -:3 E5:1.5 D5:.5 C5 |
 A4:4_ -:2 | A5:3_ C6:2 A5 | Bb5:3_ G5:1.5 F5:.5 D5 | F5:3_ D5:2, - |
 G5:3_ Bb5:1.5 G5:.5 Eb5 | D5:2 G5 Bb5:2_ A5 | G5:1.5 F5:.5 E5 C#5:2, A4 | F5:3_ E5:2 D5 | D5:4_ -:2
""",[.42,.36,.37,.33,.43,.45,.4,.34,.3,.4,.43,.38,.5,.49,.45,.38,.28])
p.line("hp",0,"""
 D3 A3 E4 A4 E4 A3 | D3 A3 E4 A4 E4 A3 | D3 Bb3 F4 A4 F4 Bb3 | D3 Bb3 G4 Bb4 G4 Bb3 | A2 E3 B3 E4 B3 E3 |
 D3 A3 D4 F4 D4 A3 | Bb2 F3 D4 F4 D4 F3 | C#3 G3 E4 G4 E4 G3 | A2 E3 C4 E4 C4 E3 |
 D3 A3 D4 F4 D4 A3 | F2 D3 A3 D4 A3 D3 | G2 D3 Bb3 D4 Bb3 D3 | Bb2 F3 D4 F4 D4 F3 |
 Eb3 Bb3 G4 Bb4 G4 Bb3 | D3 Bb3 G4 Bb4 G4 Bb3 | A2 E3 G3 C#4 G3 E3 | D3 A3 E4 A4 E4 A3 | D3 A3 E4 A4:3
""",[.2,.19,.19,.19,.18,.2,.2,.2,.19,.18,.18,.19,.2,.23,.22,.21,.18,.16])
# Frost.
for b,t,pitch,v in [(0,3,"A5",.06),(2,3,"F6",.05),(3,4.5,"D6",.045),(4,3,"E6",.05),(7,3,"D6",.05),(8,1.5,"C6",.045),(10,4.5,"A5",.04),(13,0,"Bb5",.06),(16,1.5,"A5",.055),(17,3,"E6",.05)]:
    p.play("gl",b,t,1.5,pitch,v)
p.line("va",0,"A3:6_ | A3:6_ | Bb3:6_ | Bb3:6_ | E3:5_ - | A3:6_ | Bb3:6_ | G3:6_ | E3:5_ -",.15,"trem")
p.line("v2",1,"D4:6 | D4:6 | D4:6 | B3:5 - | D4:6 | D4:6 | E4:6 | C4:5 -",.11,"trem")
p.line("cb",1,"D2:6_ | D2:5_ - | D2:6_ | A1:5_ - | D2:5_ - | Bb1:5_ - | C#2:5_ - | A1:5_ - | D2:5_ - | F2:5_ - | G1:5_ - | Bb1:5_ - | Eb2:5_ - | D2:5_ - | A1:5_ - | D2:6_ | D2:4_ -:2",.16)
p.line("cl",5,"D4:4_ -:2 | D4:3_ F4:2, - | G4:4_ -:2 | E4:3_ C4:2, -",.15)
# Far below, cellos and bassoon in octaves with the hollow second flute.
low="""
 D3:3_ F3:2 E3 | D3:3_ F3:2 A3 | Bb3:3_ A3:2 G3 | F3:3_ D3:2 F3 |
 G3:3_ Bb3:2 G3 | Bb3:3_ G3:3 | A3:3_ E3:2 C#3 | D3:5_ -"""
p.line("vc",9,low,[.38,.38,.41,.38,.46,.43,.42,.32])
p.line("bn",9,low,.19)
p.notes.extend(score.phrase("fl2",9,low,.13,"leg",2))
# A pulse as faint as footsteps on the crust.
for j,(a,b) in enumerate([("A3","D4"),("A3","D4"),("Bb3","D4"),("Bb3","D4"),("Bb3","Eb4"),("Bb3","D4"),("A3","C#4"),("A3","D4")]):
    for t in (1.5,4.5):
        p.play("va",9+j,t,1,a,.22,"pizz"); p.play("v2",9+j,t,1,b,.19,"pizz")
p.line("hn",12,"D4:5_ - | Eb4:5_ - | D4:5_ - | E4:3_ C#4:2, - | A3:6_ | A3:4_ -:2",[.17,.24,.22,.21,.15,.12])
p.line("hn2",13,"G3:5_ - | G3:5_ - | A3:5_ -",.17)
p.line("vn",13,"Bb4:6 | Bb4:6 | A4:5 - | A4:6",.13,"trem")
for b,pitch,v in [(0,"D3",.1),(5,"D3",.12),(9,"D3",.14),(11,"G2",.14),(13,"Bb2",.18),(15,"A2",.2),(16,"D3",.14)]:
    p.play("ti",b,0,2,pitch,v)
# Seat the players so that the tune stands out, as the violins do in First Light.
ice.balance("solo", 1, 18, 1.24)
for desk in ("va", "v2", "vn", "bn", "hn", "hn2"):
    ice.balance(desk, 8, 18, .8)

# The Lone Sleigh. In two, at a tired trot. One bell, one traveller, and a
# song about someone who is no longer there. It never leaves the minor.
sleigh = Piece(breathe(65, 28, seed=41, holds={1:1.02,9:1.08,17:1.06,20:1.05,22:1.05,23:1.22,25:1.05,27:1.14}),
    {b:[(0,3,1.1)] for b in (2,6,10,14,18,20,24)},
    [(0,-1.2),(2,-1),(9,-1),(10,-.2),(17,.2),(20,1),(22,.7),(24,-1),(28,-2)], {("vn",60):.05,("vn",108):.05,("vn",120):.05,("vc",144):.05}, crest=20*6, seed=923)
p=sleigh
for b,bell in enumerate("A A A A D A D A A D A A D A D A A D A D D G D A D A A A".split()):
    for t,v in ((0,.1),(3,.07),(4.5,.045)): p.play("gl",b,t,1.4,{"A":"A5","D":"D6","G":"G5"}[bell],v)
road = "D3/A2 | D3/A2 | D3/A2 | Bb2/F2 | G2/D3 | A2/E3 | G2/Bb2 | D3/A2 | A2/E3 | D3/A2"
fields = "A3 D4 | A3 D4 | A3 D4 | F3 D4 | Bb3 D4 | A3 C#4 | Bb3 D4 | A3 D4 | G3 C#4 | A3 D4"
p.chords(["vc"],0,road,(0,3),1.5,.3,"pizz"); p.chords(["va","v2"],0,fields,(1.5,4.5),1.3,.17,"pizz")
parting = """
 A4:2_ F4 E4 | D4:3_ E4 | F4:2_ G4 Bb4 | A4:4_ |
 Bb4:2_ A4 G4 | F4:2_ E4 D4 | E4 F4 E4 C#4 | D4:3_ -"""
p.two("cl",2,parting,[.44,.38,.42,.4,.46,.42,.42,.36])
p.two("hn",5,"-:2 E4:2_ | D4:4_ | -:4 | -:2 G3:2_ | F3:3_ -",.17)
p.line("cb",4,"G1:5_ - | A1:5_ - | G1:5_ - | D2:5_ - | A1:5_ - | D2:5_ -",.2)
# The violins remember it higher, and the cellos keep sinking by step.
p.two("vn",10,parting,[.48,.43,.47,.46,.52,.48,.48,.4],octave=1)
p.two("vc",10,"D4:2_ C4:2 | Bb3:2_ A3:2 | G3:2_ F3 G3 | A3:2_ G3 E3 | G3:2_ Bb3:2 | A3:2_ F3:2 | G3:2_ E3:2 | D3 E3 F3 G3",.34)
p.chords(["va","v2"],10,"F3 D4 | F3 D4 | Bb3 D4 | A3 C#4 | Bb3 D4 | A3 D4 | G3 C#4 | A3 D4",(1.5,4.5),1.3,.19)
p.line("cb",10,"D2:5_ - | Bb1:5_ - | G1:5_ - | A1:5_ - | G1:5_ - | D2:5_ - | A1:5_ - | D2:5_ -",.25)
p.two("hp",10,"D3 A3 D4 A3 | Bb2 F3 D4 F3 | G2 D3 Bb3 D3 | A2 E3 C#4 E3 | G2 D3 Bb3 D3 | D3 A3 D4 A3 | A2 E3 G3 C#4 | D3 A3 D4:2",.2)
p.two("ob",13,"-:2 E5:.5 F5:.5 E5, | -:4 | -:2 A4:.5 Bb4:.5 A4, | -:4 | -:2 F5 E5",.19)
# He calls out once, and nobody answers.
p.two("vn",18,"A5:3_ G5 | F5:2_ E5 D5 | Bb5:3_ A5 | G5:2_ F5 E5 | F5:2_ E5 D5 | C#5:4_",[.54,.5,.6,.54,.52,.44])
p.two("solo",18,"A5:3_ G5 | F5:2_ E5 D5 | Bb5:3_ A5 | G5:2_ F5 E5 | F5:2_ E5 D5 | C#5:4_",.26)
p.two("vc",18,"F3:2_ A3 D4 | D4:2_ C4 Bb3 | G3:2_ Bb3 D4 | E3:2_ G3 Bb3 | Bb3:2_ A3 F3 | E3:2_ G3 E3",.42)
p.line("cb",18,"F2:5_ - | Bb1:5_ - | G1:5_ - | E2:5_ - | Bb1:5_ - | A1:5_ -",.3)
p.chords(["va","v2"],18,"A3 D4 | Bb3 D4 | Bb3 D4 | Bb3 D4 | Bb3 D4 | A3 E4",(0,),5.7,.24,"trem")
p.two("hn",18,"D4:4_ | F4:3_ D4 | D4:4_ | E4:3_ D4 | D4:4_ | E4:2_ C#4:2",.28); p.two("bn",18,"F3:4_ | Bb2:4_ | G2:4_ | E3:4_ | Bb2:4_ | A2:4_",.24)
p.two("fl",20,"D5:4_ | -:4 | -:4 | -:2 G5:.5 A5:.5 G5,",.2)
p.play("ti",20,0,2,"G2",.2); p.play("ti",23,0,2,"A2",.16)
# The song goes on without him, down in the cellos, until only the bell is left.
p.two("vc",24,"Bb3:2_ A3 G3 | F3:2_ E3 D3 | E3 F3 E3 C#3 | D3:3_ -",[.48,.43,.42,.36])
p.chords(["va","v2"],24,"Bb3 D4 | A3 D4 | G3 C#4 | A3 D4",(1.5,4.5),1.3,.16,"pizz"); p.line("cb",24,"G1:5_ - | D2:5_ - | A1:5_ - | D2:4_ -:2",.2)
p.two("cl",25,"-:2 A4:2_ | G4:4_ | F4:3_ -",.18); p.two("fl2",27,"-:2 F5 E5",.13)

# Ghost Mazurka. Nobody has danced in this hall for a hundred years. The
# raised fourth is out of tune with the candles, and the memory hurts more than the cold.
mazurka = Piece(breathe(49, 28, 3, seed=77, holds={3:1.06,7:1.1,15:1.08,16:1.08,19:1.08,22:1.06,23:1.2,26:1.06,27:1.16}),
    {b:[(2,4,.92),(4,6,1.12)] for b in (0,2,4,8,10,12,24)},
    [(0,-1.6),(7,-1.4),(8,-.4),(15,-.2),(16,-.3),(20,.7),(23,-.4),(24,-1),(28,-2)], {("solo",4):.04,("solo",52):.04,("vc",96):.05}, crest=20*6, seed=937)
p=mazurka
ghost = """
 F5:1.5_ E5:.5 D5:2 A5:2^ | G#5:1.5 A5:.5 F5:2 D5:2, | E5:1.5 F5:.5 G5:2 Bb4:2^ | A4:4_ -:2 |
 Bb4:1.5 C5:.5 D5:2 F5:2^ | E5:1.5 D5:.5 C#5:2 G5:2^ | F5:1.5 E5:.5 D5 C#5 E5:2 | D5:4_ -:2"""
hall = "A3 D4 | G#3 D4 | Bb3 E4 | A3 C#4 | Bb3 D4 | A3 C#4 | A3 D4 | A3 D4"
p.line("solo",0,ghost,[.52,.48,.5,.42,.5,.52,.5,.42])
p.chords(["va","v2"],0,hall,(2,4),1.5,.19,"pizz"); p.line("hp",0,"D3:2, -:4 | D3:2, -:4 | G2:2, -:4 | A2:2, E3:2 A3:2 | G2:2, -:4 | A2:2, -:4 | A2:2, -:4 | D3:2, A3:2 D4:2",.26)
p.line("cl",3,"-:3 E4 F4 E4 | D4:3, -:3 | -:6 | A4:4_ G4:2 | F4:4_ -:2",.17); p.play("gl",3,4,2,"A5",.045); p.play("gl",7,4,2,"D6",.045)
# More of them come through the wall.
p.line("solo",8,ghost,[.54,.5,.52,.46,.54,.56,.52,.44],octave=0); p.line("fl",8,ghost,.24,octave=0)
p.line("vn",8,"A4:6_ | B4:6_ | Bb4:6_ | C#5:5_ - | D5:6_ | C#5:6_ | D5:4_ C#5:2 | D5:4_ -:2",.14,"trem")
p.line("vc",8,"D3:2 F3 A3 D4:2, | D3:2 F3 G#3 B3:2, | G2:2 D3 G3 Bb3:2, | A2:2 E3 G3 C#4:2, | G2:2 D3 Bb3 D4:2, | A2:2 E3 A3 G3:2, | F3:2 A3:2 A2:2 | D3:2, A3 G3 F3 E3",.32); p.line("cb",8,"D2:3, -:3 | D2:3, -:3 | G1:3, -:3 | A1:3, -:3 | G1:3, -:3 | A1:3, -:3 | A1:3, -:3 | D2:3, -:3",.24)
p.chords(["va","v2"],8,hall,(2,4),1.5,.23,"pizz"); p.line("hn",9,"-:4 D4:2 | D4:4_ -:2 | -:4 E4:2 | D4:4_ -:2 | E4:4_ -:2 | A3:4_ -:2 | -:4 A3:2",.18); p.line("ob",11,"-:2 A4 Bb4 C#5 E5, | D5:4_ -:2 | -:6 | -:6 | -:2 D5 E5 F5 A5,",.2)
# As it was, on the last night. G minor, sung by the violins to the cellos.
lamps = """
 D5:1.5_ Eb5:.5 D5:2 Bb4:2, | C5:1.5 D5:.5 C5:2 A4:2, | Bb4:1.5 C5:.5 D5:2 G5:2^ | F#5:4_ -:2 |
 G5:1.5_ F5:.5 Eb5:2 C5:2, | F5:1.5 Eb5:.5 D5:2 Bb4:2, | E5:1.5 D5:.5 C#5:2 Bb4:2^ | A4:4_ C#5:2"""
p.line("vn",16,lamps,[.48,.45,.5,.47,.55,.52,.48,.38])
p.line("vc",16,"G3:3_ A3 Bb3:2 | F#3:3_ E3 D3:2 | Eb3:3_ F3 G3:2 | D3:3_ C4 A3:2 | C3:3_ D3 Eb3:2 | Bb2:3_ C3 D3:2 | E3:3_ F3 G3:2 | A2:4_ -:2",.38)
p.line("hn",16,"D4:4_ Bb3:2 | A3:4_ C4:2 | Bb3:4_ Eb4:2 | D4:4_ -:2 | C4:3_ D4 Eb4:2 | D4:4_ Bb3:2 | D4:2_ C#4:4 | E4:4_ -:2",.26)
p.line("cb",16,"G1:3, -:3 | F#2:3, -:3 | Eb2:3, -:3 | D2:3, -:3 | C2:3, -:3 | Bb1:3, -:3 | E2:3, -:3 | A1:4_ -:2",.24)
p.chords(["va","v2"],16,"Bb3 G4 | A3 D4 | Bb3 G4 | A3 D4 | G3 Eb4 | Bb3 F4 | Bb3 E4 | A3 E4",(2,4),1.4,.22)
p.line("fl",17,"-:4 F#5 A5 | G5:3, -:3 | -:2 A5 C6 D6:2, | C6:3, -:3 | -:4 F5 D5 | Bb4:3, -:3",.2); p.line("cl",16,"G4:4_ -:2 | F#4:4_ -:2 | G4:4_ -:2 | F#4 A4 C5 D5 A4:2, | Eb4:4_ -:2 | F4:4_ -:2 | G4:4_ -:2 | G4:4_ -:2",.2)
p.line("hp",16,"G2:2 D3 G3 Bb3:2 | F#2:2 D3 A3 C4:2 | Eb3:2 Bb3 Eb4 G4:2 | D3:2 A3 C4 F#4:2 | C3:2 G3 C4 Eb4:2 | Bb2:2 F3 Bb3 D4:2 | E3:2 Bb3 D4 E4:2 | A2:2 E3 A3 C#4:2",.24)
# A cold draught. Only the first dancer is left.
p.line("solo",24,"Bb4:1.5 C5:.5 D5:2 F5:2^ | E5:1.5 D5:.5 C#5:2 G5:2^ | F5:1.5 E5:.5 D5 C#5 E5:2 | D5:4_ -:2",[.46,.48,.44,.36]); p.line("fl2",24,"Bb4:1.5 C5:.5 D5:2 F5:2^ | E5:1.5 D5:.5 C#5:2 G5:2^ | F5:1.5 E5:.5 D5 C#5 E5:2 | D5:4_ -:2",.14,octave=0)
p.chords(["va","v2"],24,"Bb3 D4 | A3 C#4 | A3 D4 | A3 D4",(2,4),1.5,.18,"pizz"); p.line("vc",24,"G2:4_ -:2 | A2:4_ -:2 | A2:4_ -:2 | D3:4_ -:2",.24); p.line("hp",24,"G2:2, -:4 | A2:2, -:4 | A2:2, -:4 | D3:2, A3:2 D4:2",.24); p.play("gl",27,4,2,"A5",.05)
for b,k in [(8,"D3"),(16,"D3"),(20,"D3"),(23,"A2")]: p.play("ti",b,0,2,k,.16)

# The Blizzard. The frozen tune of Under Ice, in brass, through whirling
# chromatic snow. For four bars the sleigh can be heard, and is lost.
blizzard = Piece(breathe(57, 32, seed=53, holds={3:1.05,11:1.08,12:1.06,15:1.1,27:1.12,28:1.02,30:1.1,31:1.2}),
    {}, [(0,-1.6),(3,0),(4,-.2),(11,.3),(12,-1.4),(15,-.6),(16,.8),(24,1.1),(28,1),(30,-1),(32,-2)], {("solo",72):.04}, crest=20*6, seed=953)
p=blizzard
whirl={"Dm":"A4 D5 F5 E5 Eb5 D5 C#5 D5 F5 A5 G#5 A5","Bb":"Bb5 A5 F5 D5 C#5 D5 Bb4 D5 F5 E5 F5 D5","Gm":"G4 Bb4 D5 G5 F#5 G5 Bb5 A5 G5 D5 C#5 D5",
       "A7":"A5 G#5 A5 G5 E5 C#5 Bb4 A4 C#5 E5 G5 E5","Eb":"Bb4 Eb5 G5 F#5 G5 Bb5 A5 Bb5 G5 Eb5 D5 Eb5","Eo":"G4 Bb4 E5 Eb5 E5 G5 Bb5 A5 Bb5 G5 E5 D5"}
gale="Dm Eb Dm A7 Dm Dm Bb A7 Dm Bb Eo A7".split()
trem={"Dm":"A3 F4","Eb":"Bb3 G4","A7":"A3 E4","Bb":"Bb3 F4","Gm":"Bb3 G4","Eo":"Bb3 G4"}
roots={"Dm":"D3","Eb":"Eb3","A7":"A2","Bb":"Bb2","Gm":"G2","Eo":"E3"}
for b,c in enumerate(gale):
    p.run(["cl"] if b<2 else ["vn"],b,whirl[c],.24+.03*min(b,3) if b<4 else .29)
    if b>=2: p.run(["fl"],b,whirl[c],.17,1 if c in ("Dm","Gm") else 0)
    p.chords(["va","v2"],b,trem[c],(0,),5.7,.2 if b<4 else .24,"trem")
    p.play("cb",b,0,5,score.key(roots[c])-12,.3)
p.line("vc",0,"D3:3_ -:3 | Eb3:3_ D3:3 | D3:3_ F3:3 | A2 C#3 E3 G3 E3 C#3",[.3,.34,.38,.42])
p.line("hn",0,"-:6 | -:6 | -:3 F4:3 | E4:3_ C#4:3",.32)
frozen = """
 F4:5_ E4 | D4:4_ -:2 | -:1.5 Bb3:1.5 D4:2 C4 | A3:5_ - |
 F4:3_ E4:1.5 D4:1.5 | F4:2 G4 Bb4:2_ A4 | G4:3_ E4:3, | A4:3_ G4:1.5 E4:1.5"""
p.line("hn",4,frozen,[.54,.5,.5,.48,.54,.58,.54,.54]); p.line("tb",4,"D3:5_ - | F3:3_ E3:1.5 D3:1.5 | Bb2:5_ - | A2:5_ - | D3:5_ - | Bb2:5_ - | E3:5_ - | A2:5_ -",.3)
for b,c in enumerate(gale[4:]):
    k=roots[c]; fifth={"D3":"A2","Bb2":"F3","A2":"E3","E3":"Bb2"}[k]
    for t,x in ((0,k),(1.5,k),(3,fifth),(4.5,k)): p.play("vc",4+b,t,1.2,x,.4,"spic")
p.line("bn",4,"D3:5_ - | D3:5_ - | Bb2:5_ - | A2:5_ - | D3:5_ - | Bb2:5_ - | E3:5_ - | A2:5_ -",.26)
# The bell, somewhere to the left, and a few notes of the traveller's song.
for b in range(12,16):
    for k,t in enumerate((0,1.5,3,4.5)): p.play("gl",b,t,1.2,"A5" if k%2 else "D6",.06-.008*(b-12))
p.two("solo",12,"A5:2_ F5 E5 | D5:3_ E5 | F5:2_ G5 Bb5 | A5:4_",[.44,.4,.44,.44]); p.chords(["va","v2"],12,"A3 D4 | A3 D4 | Bb3 D4 | A3 C#4",(0,),5.7,.15,"trem"); p.line("cb",12,"D2:5_ - | D2:5_ - | G1:5_ - | A1:5_ -",.24)
p.line("vc",12,"D3:2, -:4 | D3:2, -:4 | G2:2, -:4 | A2 C#3 E3 G3 A3 C#4",[.28,.28,.28,.42],"pizz"); p.run(["cl"],15,whirl["A7"],.24,-1); p.play("roll",15,0,6,49,.24)
# White on every side.
gale2="Dm Dm Bb A7 Dm Bb Eo A7 Gm Eb A7 A7".split()
high = """
 F5:5_ E5 | D5:4_ -:2 | -:1.5 Bb4:1.5 D5:2 C5 | A4:5_ - |
 F5:3_ E5:1.5 D5:1.5 | F5:2 G5 Bb5:2_ A5 | G5:3_ E5:3, | A5:3_ G5:1.5 E5:1.5 |
 Bb5:3_ A5:1.5 G5:1.5 | G5:3_ F5:1.5 Eb5:1.5 | E5:2 G5 A5:2 G5 | C#5:3_ E5:3"""
p.line("tr",16,high,.38); p.line("hn",16,high,.52,octave=-1); p.line("ob",16,high,.26)
for b,c in enumerate(gale2):
    p.run(["vn"],16+b,whirl[c],.33); p.run(["fl"],16+b,whirl[c],.18,1 if c in ("Dm","Gm") else 0); p.run(["cl"],16+b,whirl[c],.2,-1)
    p.chords(["va","v2"],16+b,trem[c],(0,),5.7,.3,"trem")
    k=roots[c]; fifth={"D3":"A2","Bb2":"F3","A2":"E3","E3":"Bb2","G2":"D3","Eb3":"Bb2"}[k]
    for t,x in ((0,k),(1.5,k),(3,fifth),(4.5,k)): p.play("vc",16+b,t,1.3,x,.48,"accent")
    p.play("cb",16+b,0,5,score.key(k)-12,.34); p.play("bn",16+b,0,5,k,.28)
p.line("tb",16,"D3:5_ - | F3:3_ E3:1.5 D3:1.5 | Bb2:5_ - | A2:5_ - | D3:5_ - | Bb2:5_ - | E3:5_ - | A2:5_ - | G2:5_ - | Eb3:5_ - | A2:5_ - | A2:5_ -",.38)
# The turn itself, struck three times. Then only wind.
for part,music,v in [("vn","F5:2^ E5:2^ D5:2^",.6),("tr","F5:2^ E5:2^ D5:2^",.36),("hn","F4:2^ E4:2^ D4:2^",.5),("v2","A4:2^ G4:2^ F4:2^",.42),("va","D4:2^ C#4:2^ A3:2^",.42),("vc","D3:2^ A2:2^ D3:2^",.52),("cb","D2:2^ A1:2^ D2:2^",.38),("tb","D3:2^ A2:2^ D3:2^",.42),("fl","F6:2^ E6:2^ D6:2^",.24)]: p.line(part,28,music,v)
p.run(["cl"],29,whirl["Dm"],.22); p.run(["cl"],30,whirl["Eb"],.17,-1); p.chords(["va","v2"],29,"A3 D4 | Bb3 Eb4 | A3 D4",(0,),5.7,.18,"trem"); p.line("cb",29,"D2:5_ - | D2:5_ - | D2:5_ -",.24); p.line("vc",29,"D3:5_ - | D3:5_ - | D3:4_ -:2",.22)
p.line("solo",30,"-:3 F5:3_ | E5:3_ D5:2, -",.3); p.play("gl",31,3,2,"D6",.05)
for b,t,k,v in [(1,0,"D3",.2),(3,0,"A2",.3),(3,3,"A2",.32),(4,0,"D3",.4),(6,0,"D3",.26),(7,0,"A2",.32),(8,0,"D3",.34),(11,0,"A2",.36),(11,3,"A2",.36),(15,3,"A2",.32),(16,0,"D3",.5),(17,3,"D3",.36),(19,0,"A2",.42),(20,0,"D3",.46),(22,0,"G2",.4),(23,0,"A2",.44),(24,0,"G2",.46),(25,0,"G2",.42),(26,0,"A2",.46),(27,0,"A2",.44),(27,3,"A2",.5),(28,0,"D3",.52),(28,2,"A2",.5),(28,4,"D3",.56),(30,0,"D3",.14)]: p.play("ti",b,t,1.8,k,v)
p.play("bd",16,0,2,36,.4); p.play("cy",16,0,3,49,.13); p.play("bd",28,4,2,36,.44); p.play("roll",27,0,6,49,.24)

mazurka.seat(8, 16, vc=-2)
mazurka.seat(16, 24, vn=.5, vc=-3, hp=-2.5)
blizzard.seat(0, 4, vn=1, cl=1, vc=-4, cb=-5)
blizzard.seat(4, 12, hn=1, cb=-2.5, vc=-1.5)
blizzard.seat(12, 16, solo=1, vc=-4, cb=-5)
blizzard.seat(16, 28, ti=-2.5, cb=-2)
blizzard.seat(28, 29, vn=2, ti=-5, cb=-2.5, vc=-1)
blizzard.seat(29, 32, cb=-6, vc=-3)
blizzard.seat(12, 16, gl=5)
# Decibels beside the four acts of summer.
sleigh.level, mazurka.level, blizzard.level = -1, -.6, 0
# How to leave a wave at any bar.
ice.exits = "frost toll"
sleigh.exits = "toll frost"
mazurka.exits = "turn veil"
blizzard.exits = "shadow low"

# Between the waves. Three bars while the fairy heals, each on its way to the next tune.
rime = Piece([(98,73),(84,87),(122,94)], {0:[(1,2.5,1.2)],2:[(4,6,.85)]}, [(0,0),(3,0)], {}, crest=-1, seed=961, level=-7.2)
p=rime
p.line("solo",0,"F5:3_ E5:2, - | D5:4_ -:2 | -:6",[.27,.24,.2]); p.line("cl",1,"-:3 F4:2, - | E4:2 G4 E4:2, -",.16)
p.line("hp",0,"D3 A3 E4 A4:2 - | Bb2 F3 D4 F4:2 - | A2:2 E3 A3:2 -",.18); p.line("va",0,"A3:5_ - | Bb3:5_ - | A3:4_ -:2",.1,"trem")
p.play("gl",1,3,2,"D6",.06); p.play("gl",2,0,2,"A5",.07); p.play("gl",2,3,2,"A5",.08)
lantern = Piece([(98,73),(84,87),(122,94)], {0:[(1,2.5,1.2)],2:[(4,6,.85)]}, [(0,0),(3,0)], {}, crest=-1, seed=962, level=-7.2)
p=lantern
p.line("cl",0,"F4:2.5_ E4:.5 D4:2, - | G4:3, -:3 | C#4:4_ -:2",.19); p.line("solo",1,"-:3 Bb4:1.5 A4:.5 G#4 | A4:3_ -:3",[.27,.24])
p.line("hp",0,"D3:2 A3 F4:2 - | G2:2 D3 Bb3:2 - | A2:2 E3 C#4:2 -",.19); p.line("vc",0,"D3:5_ - | G2:4_ -:2 | A2:4_ -:2",.15)
p.play("gl",0,0,2,"A5",.07); p.play("gl",1,0,2,"D6",.05)
whiteout = Piece([(98,73),(84,87),(122,94)], {0:[(1,2.5,1.2)],2:[(4,6,.85)]}, [(0,0),(3,0)], {}, crest=-1, seed=963, level=-7.2)
p=whiteout
p.line("fl2",0,"F5:2.5_ Eb5:.5 D5:2, - | -:3 Bb5 A5 G5 | A5:2.5, -:3.5",[.2,.18,.16])
p.line("cl",1,"D4:.5 C#4:.5 D4:.5 Eb4:.5 E4:.5 F4:.5 E4:.5 Eb4:.5 D4:.5 C#4:.5 D4, | -:3 C#4:.5 D4:.5 E4:.5 G4:.5 E4",.17)
p.line("vc",0,"D3:5_ - | Eb3:5_ - | A2:5_ -",.17,"trem"); p.line("cb",0,"D2:5_ - | Eb2:5_ - | A1:4_ -:2",.15); p.line("hn",1,"-:3 G4:3 | E4:3, -:3",.17)
p.line("hp",0,"D3:2 A3 D4:2 - | Eb3:2 Bb3 G4:2 - | A2:2 E3 -:3",.17); p.play("roll",2,2,3,49,.14)
pieces = {"ice": ice, "rime": rime, "sleigh": sleigh, "lantern": lantern, "mazurka": mazurka, "whiteout": whiteout, "blizzard": blizzard}
