"""The Ford · Four Acts. Concert pitch, with independent places to leave each act."""

import numpy as np
import phrasing
import player
import score

# Every act is a rondo in miniature. The last bars can turn back to the first
# theme or hand the melody to a three-bar interlude. The last leads to the boss.
cues = {"dawn": 0, "rill": 24, "pursuit": 27, "hush": 55, "waltz": 58, "omen": 82, "storm": 85}
notes = []


def line(part, bar, music, power, art="leg"):
    notes.extend(score.phrase(part, bar, music, power, art))


def play(part, b, t, d, pitch, power, art="leg"):
    notes.append(score.Note(part, b * 6 + t, d, score.key(pitch), power, art))


# Centiseconds per conducting beat, with three beats to a bar for the waltz.
# Each phrase has its own high point. Time accumulates on the sustained notes
# and the pickups run ahead. The interludes fit the fairy's healing gesture.
# fmt: off
beats = [
  (98,60),(68,59),(106,76),(68,88), (68,56),(59,64),(69,92),(123,65),
  (82,58),(62,54),(82,69),(107,64), (62,54),(62,67),(93,64),(114,81),
  (105,68),(64,58),(71,121),(66,54), (60,67),(70,62),(81,99),(133,76),
  (111,85),(108,70),(103,83),

  (75,48),(48,52),(59,47),(58,82), (66,46),(49,48),(57,52),(87,58),
  (65,52),(58,49),(75,54),(58,79), (84,55),(59,49),(63,46),(99,64),
  (74,56),(61,52),(73,59),(55,77), (64,51),(53,49),(63,53),(83,54),
  (72,51),(57,64),(80,92),(106,87),
  (113,74),(82,75),(121,92),

  (71,52,49),(55,45,51),(75,56,44),(50,42,71),
  (62,46,41),(48,42,48),(64,55,45),(71,74,55),
  (55,44,47),(57,40,43),(73,52,48),(61,43,57),
  (51,46,42),(55,42,43),(80,62,49),(88,44,62),
  (80,50,43),(55,40,48),(66,42,44),(56,44,60),
  (59,45,41),(54,48,52),(66,54,78),(77,73,56),
  (98,73),(84,87),(122,94),

  (78,53),(57,51),(59,50),(67,63), (69,49),(52,47),(53,45),(85,60),
  (49,46),(50,47),(65,46),(53,65), (57,48),(57,44),(64,52),(105,69),
  (89,66),(66,51),(73,58),(52,72), (58,48),(54,46),(51,47),(67,44),
  (50,47),(47,42),(57,51),(56,48), (72,55),(63,43),(80,75),(88,93)
]
# Positions within a bar in eighths, durations in relative time.
lean = {
  0:[(0,2.5,1.25),(2.5,3,.55)], 2:[(3,4.5,1.4),(4.5,5,.7)], 4:[(0,1.5,1.35)],
  6:[(3,5.5,1.22),(5.5,6,.55)], 7:[(4,6,.73)], 10:[(0,1.5,1.36)], 11:[(4,6,.74)],
  14:[(0,2.5,1.23),(2.5,3,.57)],15:[(4.5,6,.66)],16:[(0,2.5,1.29),(2.5,3,.56)],
  18:[(3,5.5,1.15),(5.5,6,.48)],21:[(0,1.5,1.35)],22:[(4,6,.66)],23:[(4.5,6,.69)],
  24:[(1,2.5,1.4)],26:[(4,6,.8)],27:[(0,1.5,1.61),(1.5,2,.76)],30:[(4,6,.62)],
  33:[(0,1.5,1.46)],34:[(0,2,1.32)],37:[(0,2.5,1.38),(2.5,3,.59)],39:[(0,1.5,1.39)],
  42:[(4,6,.73)],43:[(0,1.5,1.29)],45:[(3,5,1.23)],46:[(5,6,.67)],
  47:[(3,5,1.21)],49:[(3,5,1.27)],51:[(0,1.5,1.35)],53:[(3,5,1.27)],54:[(4,6,.72)],
  55:[(0,2.5,1.26),(2.5,3,.46)],57:[(4.5,6,.66)],
  58:[(0,1.5,1.29),(1.5,2,.66)],60:[(0,1.5,1.37)],64:[(4,5.5,1.15)],65:[(5,6,.6)],
  68:[(0,1.5,1.3)],72:[(0,1.5,1.32)],74:[(0,1.5,1.44),(1.5,2,.56)],
  77:[(4,5.5,1.22)],80:[(4,5.5,1.33)],81:[(4,6,.78)],84:[(4.5,6,.62)],
  85:[(0,1.5,1.46),(1.5,2,.68)],89:[(0,1.5,1.26)],92:[(0,2.5,1.42),(2.5,3,.63)],
  99:[(3,4.5,1.26)],100:[(0,2.5,1.2),(2.5,3,.44)],101:[(0,1.5,1.38)],
  103:[(0,2.5,1.34),(2.5,3,.65)],108:[(0,1.5,1.39)],113:[(0,2.5,1.33),(2.5,3,.57)],
  115:[(0,1.5,1.49)],116:[(4,6,.67)],
}
# fmt: on


def conduct():
    increments = []
    for b, group in enumerate(beats):
        w = np.ones(12)
        for start, end, factor in lean.get(b, ()):
            w[round(2 * start) : round(2 * end)] *= factor
        for span, length in zip(np.split(w, len(group)), group, strict=True):
            increments.extend(span * length / (100 * sum(span)))
    return np.r_[0, np.cumsum(increments)].tolist()


grid = conduct()


def seconds(t):
    return score.seconds(t, grid)


# fmt: off
# I. First light. F–E–D is the flute's turn, sung in long bows above a
# quicker broken sixth. The tune's second half begins a beat early in the cello.
line("vn",0,"""
 F5:2.5_ E5:.5 D5:1.5, -:.5 A4 | C5:1.5 Bb4:.5 A4 G4:2, C5 |
 A5:3_ G5:1.5 F5:.5 E5 | D5:2 C5 Bb4:1.5, -:1.5 |
 G5:1.5 F5:.5 E5 D5:2, Bb4 | A4 C#5 E5 F5:.5 E5:.5 D5, - |
 Bb4:2 D5 G5:2.5_ F5:.5 | E5:3.5_ -:2.5 |
 -:3 D5:.5 E5:.5 F5 G5, | E5:3, -:2 C5 |
 F5:1.5_ G5:.5 A5 C6:2, Bb5 | A5:4_ -:2 |
 -:3 F5 G5 A5 | Bb5:2 G5 E5:1.5 D5:.5 C5 |
 A5:2.5_ G5:.5 F5 E5 D5 | C#5:3.5_ -:1.5 A4 |
 F5:2.5_ E5:.5 D5 A4:.5 Bb4:.5 C5 | D5:2 Bb4 G4 A4 Bb4 |
 F5:1.5 G5:.5 A5 D6:2.5_ C6:.5 | Bb5:2, G5 A5:.5 G5:.5 F5 E5 |
 D5:1.5 E5:.5 F5 G5:2, D5 | Bb5:2 A5 G5 F5 E5 |
 F5:2 D5 C#5:1.5 D5:.5 E5 | D5:4_ -:2
""",[.445,.32,.464,.347,.386,.341,.445,.321,.267,.29,.417,.376,.293,.348,.396,.338,.474,.407,.515,.42,.405,.48,.422,.28])
line("vc",0,"""
 D3:3 F3:1.5 A3:.5 F3 | C3:2 G3 E3:2, - |
 F3:2 A3 C4:2 Bb3 | Bb2:2 D3 F3:2, - |
 G2:2 D3 G3:2 F3 | F#3:2 E3 D3:2, - |
 G3:1.5 A3:.5 Bb3 D4:2, - | A2:2, - A3:.5 Bb3:.5 C#4 A3 |
 D4:2.5_ C4:.5 Bb3 F3 D3 | G3:1.5 A3:.5 Bb3 C4:2 E4 |
 F4:3_ C4:2 Bb3 | A3:2 C4 F4:1.5 E4:.5 C4 |
 D4:2 F4 Bb3:2 D4 | E4:2 C4 G3:2 C4 |
 F4:3_ E4:2 D4 | A3:2 E3 C#3:1.5, -:1.5 |
 D3:2 F3 A3:2 C4 | Bb3:1.5 C4:.5 D4 G3:2, - |
 Bb3:3 A3:2 F3 | G3:2 Bb3 C4:2 C3 |
 Bb2:2 D3 G3:2 Bb3 | E3:2 G3 Bb3:2 G3 |
 A3:2 F3 E3:2 C#3 | D3:3, -:3
""",[.244,.217,.226,.235,.251,.217,.285,.27,.389,.347,.357,.339,.392,.325,.353,.269,.318,.31,.369,.32,.305,.332,.286,.204])
line("cb",0,"D2:3, -:3 | C2:3, -:3 | A1:4, -:2 | Bb1:3, -:3 | G2:3, -:3 | F#2:3, -:3 | G2:3, -:3 | A1:3, -:3",.164)
line("cb",8,"Bb1:3, -:3 | C2:3, -:3 | F2:3, -:3 | -:6 | Bb1:3, -:3 | C2:3, -:3 | A1:3, -:3 | A1:3, -:3",.145)
line("cb",16,"D2:3, -:3 | G2:2, -:4 | Bb1:5_ - | C2:2, -:4 | G2:3, -:3 | E2:2, -:4 | A1:5_ - | D2:2, -:4",.205)
line("v2",0,"""
 A4:3_ F4:2, - | G4:2, - - E4= G4= | F4:3_ A4 G4 F4 | D4:2, - - D4= F4= |
 Bb4:3, -:3 | A4:2, - F#4:2, - | G4:3 Bb4:2, - | A4:3_ -:3 |
 - D4= - F4:2, - | - E4= - G4:2, - | C5:3_ A4:2 G4 | F4:3, -:3 |
 D5:3_ Bb4:2 A4 | G4:2, - C5:2, - | C5:2 Bb4 A4 G4 F4 | E4:2, - - C#4= E4= |
 A4:3 D5:2 C5 | Bb4:2 G4 D4:2, - | D5:3_ F5:2, - | D5:2, - C5:2, - |
 Bb4:2 A4 Bb4:2, - | G4:2 Bb4 E5:2, - | D5:3 A4:2, - | F4:2, -:4
""",.197)
line("va",0,"""
 - A3 D4 F4:.5 E4:.5 D4 A3, | - G3 C4 E4:2, - | - A3 C4 F4 A4 C4, | - F3 Bb3 D4:2, - |
 - G3 Bb3 D4 G4 D4, | - A3 D4 F#4:1.5, -:1.5 | - Bb3 D4 G4 D4 Bb3, | E4:3_ -:3 |
 F3:3_ -:3 | - G3= C4= -:3 | - A3 C4 F4:2, - | - C4= F4= -:3 |
 - F3 Bb3 D4 F4 Bb3, | - G3 C4 E4:2, - | - A3 C4 F4:2, - | - A3 E4 G4:2, - |
 - A3 D4 F4 A4 D4, | - Bb3 D4 G4 D4 Bb3, | - F3 Bb3 D4 F4 A4, | - G3 C4 E4 G4 C4, |
 - G3 Bb3 D4 G4 D4, | - G3 Bb3 D4 E4 Bb3, | A3:2 D4 C#4:2, - | A3:2, -:4
""",.18)
line("cl",0,"-:3 A4:.5 G4:.5 F4 D4, | E4:3, -:2 G4 | C5:3_ -:3 | -:3 D4 F4 Bb4 | D5:2, - Bb4:2, - | -:3 D5:.5 C5:.5 A4! F#4! | G4:3, -:3 | -:3 C#4:2, -",.185)
line("ob",8,"F4:2 D4 Bb4:2, - | G4:2, - C5:2, - | A4:3_ -:3 | -:3 C5:.5 D5:.5 E5 F5, | F5:2 D5 Bb4:2, - | C5:3, -:3 | -:3 A4 G4 F4 | E4:2, -:4",.176)
line("fl",10,"-:3 A5:.5 Bb5:.5 C6 A5! | F5:3_ -:3 | -:3 D5! F5! Bb5! | G5:2, -:4",.177)
line("fl",16,"-:3 A4! D5! F5! | G5:2, -:3 D5 | F5:2 G5 A5:2.5_ G5:.5 | F5:3 E5:2, - | -:3 D5 G5 Bb5 | G5:3_ -:3 | -:2 A4 D5:.5 E5:.5 G5 E5 | F5:2, -:4",.208)
line("hn",14,"C4:3_ -:3 | A3:3, -:3 | D4:3_ -:2 A3 | G3:3, -:3 | F4:3_ D4:2, - | C4:3_ -:3 | G3:2 Bb3 D4:3 | E4:3, -:3 | E4:3_ A3:2, - | D4:2, -:4",.223)
line("hp",7,"A2:2 E3 A3:2 - | Bb2:2 F3 -:3 | -:6 | F2:2 C3 -:3 | -:6 | Bb2:2 F3 -:3",.147)
# The first interlude answers the flute in the clarinet's low register.
line("fl",24,"- A5:.5! D6:1.5_ E6:.5 D6:.5 A5:1.5, -:.5 | F5:2.5_ G5:.5 A5:1.5, -:1.5 | -:3 F5:.5 E5:.5 D5! -", [.227,.192,.16])
line("cl",24,"-:3 D4:2, - | Bb3:3_ - D4! F4! | G4:1.5 A4:.5 Bb4 A4:2, -",.165)
line("hp",24,"D3:2 D4:.5 F4:.5 A4 D5:2 | Bb2:2 F3 D4:2 - | G2:2 D3 A3:2 -",.188)
line("va",25,"D4:3_ -:3 | Bb3:2, - C#4:2, -",.126)
play("gl",24,1.5,2,"D6",.072)
# fmt: on

# fmt: off
# II. The Pursuit. A nimble question from the bassoon, repeated by the
# clarinet one octave up. Two entries overlap and a third comes in too soon.
line("bn",27,"""
 F3:1.5_ E3:.5 D3! -:2 A2! | D3! A3! F3! D3:2, - |
 -:3 G3! F3! D3! | C#3:2 E3 A2:2, - |
 Bb2! D3! F3! - D3! - | A2! C3! F3! -:2 C3! |
 G3:1.5 A3:.5 Bb3! A3! G3! E3! | A2:3, -:3
""",[.359,.301,.264,.255,.264,.244,.299,.259])
line("cl",27,"""
 -:3 F4:1.5 E4:.5 D4! | -:3 D4:.5 E4:.5 F4! A4! |
 Bb4:1.5 A4:.5 G4! - D5! Bb4! | A4:2.5, -:2.5 A4! |
 D5:1.5 C5:.5 Bb4! - F5! D5! | C5:1.5 Bb4:.5 A4! - F4! A4! |
 Bb4 D5! G5! E5:1.5 D5:.5 C#5! | D5:2, -:2 F4! G4!
""",[.275,.231,.281,.234,.293,.244,.313,.213])
line("vn",27,"""
 -:3 A4= - F4= | -:2 A4= F5:1.5 E5:.5 D5= | -:2 Bb4= G5:1.5 F5:.5 D5= | E5:2, -:4 |
 -:2 D5= Bb4= D5= F5= | -:2 C5= A4= C5= F5= | E5:2, -:2 G5= E5= | F5:2.5_ -:3.5
""",[.174,.232,.28,.252,.237,.244,.27,.297])
line("vc",27,"D3:2 - A2:2 - | D3:2 - F3:2 - | G2:2 - D3:2 - | A2:2 -:4 | Bb2:2 - F3:2 - | A2:2 - F3:2 - | G2:2 - A2:2 - | D3:2 -:4",.309,"pizz")
line("va",27,"- A3 D4 - F4 - | - A3 D4 -:2 A3 | - Bb3 D4 -:2 D4 | - E4 -:4 | - Bb3 D4 -:2 D4 | - A3 C4 -:2 C4 | - Bb3 D4 - C#4 E4 | - A3 D4 -:3",.213,"pizz")
line("v2",27,"-:2 F4 -:2 A4 | -:2 D5 -:3 | -:2 G4 -:2 Bb4 | - C#5 -:4 | -:2 F4 -:2 Bb4 | -:2 F4 -:2 A4 | -:2 G4 - E4 A4 | -:2 F4 -:3",.202,"pizz")
line("fl",31,"-:3 F5:1.5 G5:.5 F5! | -:3 C5! F5! A5! | G5! - D6! C#6:2 A5! | D6:2, -:2 D5:.5 E5:.5 F5!",[.174,.19,.232,.18])
# A singing interruption, in B flat. Let the woodwinds take the next beat.
line("vn",35,"""
 F5:2.5_ D5:.5 Bb4:2 A4 | G4:2 Bb4 D5:1.5 C5:.5 Bb4 |
 G5:2.5_ F5:.5 Eb5:1.5 D5:.5 C5 | D5:3, -:2 F5 |
 Bb5:1.5_ A5:.5 G5 F5 D5 Bb4 | C5:2 Eb5 G5:1.5 F5:.5 Eb5 |
 D5:1.5 C5:.5 Bb4 A4 C5 Eb5 | D5:5_ -:1
""",[.35,.319,.391,.302,.425,.367,.357,.311])
line("vc",35,"Bb2:2 F3 D3= - F3= | G2:2 D3 Bb2= - D3= | Eb3:3_ G3:2 Eb3 | D3:3, -:2 D3= | G2:3_ -:2 D3 | C3:2 Eb3 G3:2 C3 | F3:2 D3 F3:2 F2 | Bb2:2, -:4",.269)
line("v2",35,"D5:2, - - F4= D4= | Bb4:2, - - D4= G4= | Eb4:2, - - Bb4= G4= | F4:3, -:3 | D5:2, - Bb4:2, - | Eb4:3_ - G4= C5= | F4:2= - - A4= C5= | Bb4:2, -:4",.211)
line("va",35,"- F3= Bb3= - D4= - | - D3= G3= - Bb3= - | - G3= Bb3= - Eb4= - | - F3= Bb3= -:3 | - G3= Bb3= D4:2, - | - G3= C4= -:2 Eb4= | - Bb3= D4= - C4= Eb4= | D4:3, -:3",.193)
line("hn",35,"Bb3:3_ -:3 | G3:3, -:3 | Bb3:3 Eb4:2, - | D4:3, -:3 | G3:3_ Bb3:2, - | C4:3_ -:3 | D4:2, - C4:2, - | Bb3:3, -:3",.228)
line("fl",35,"-:3 Bb4 D5 F5 | G5:2, -:3 D5 | Eb5:3_ -:3 | - D5:.5 Eb5:.5 F5 G5! A5! Bb5! | D6:2, -:4 | -:3 G5 A5 Bb5 | F5:2, - Eb5:2, - | D5:2, -:4",.177)
line("cl",35,"Bb4:2, - F4:2, - | -:3 G4 Bb4 D5 | G4:2, -:4 | F4:.5 G4:.5 A4 Bb4 D5! C5! Bb4! | Bb4:2, - D5:2, - | G4:3_ -:3 | - D4! F4! A4:2, - | Bb4:2, - F4:.5 G4:.5 A4:2",.201)
line("bn",39,"D3:2, - - G3! Bb3! | C3! - G3! - Eb3! - | F3:2, - - C3! F3! | Bb2:3_ - A2 C#3",.238)
# The last note of each entry sings on under the next one. Hand the
# melody up through the strings and reeds without everyone lifting at once.
for b,part,offset,octave,power in [(43,"vc",0,0,.33),(43,"va",3,1,.254),(44,"v2",0,1,.29),
                                   (44,"cl",2,1,.28),(44,"vn",4,2,.32),(45,"fl",0,2,.235)]:
    for t,d,pitch,art,weight in [(0,1.5,"F3","leg",1), (1.5,.5,"E3","leg",.78),(2,3.5,"D3","ten",.88)]:
        play(part,b,offset+t,d,score.key(pitch)+12*octave,power*weight,art)
line("cb",43,"D2:4, -:2 | D2:3, -:3 | Bb1:4, -:2 | A1:2, -:4",.208)
line("bn",43,"-:3 A2! D3! F3! | D3:3_ -:3 | Bb2! - D3! F3:2, - | A2:3, -:3",.236)
line("vc",44,"D3:3, - D3 F3 | Bb2:3_ D3 F3 Bb3 | A3:1.5 G3:.5 E3 C#3:2 A2", .286)
line("vn",45,"-:3.5 D5:.5 F5 Bb5 | A5:1.5 G5:.5 E5 C#5:2 A4",.338)
line("va",45,"- D4= F4= - Bb3= D4= | E4:2, -:2 C#4= E4=",.207)
line("vn",47,"""
 D5:1.5 E5:.5 F5 A5:3_ | C6:1.5 Bb5:.5 A5 F5:2 E5 |
 G5:1.5 A5:.5 Bb5 D6:2_ Bb5 | A5:2.5_ G5:.5 F5 E5 C#5 |
 F5:1.5 E5:.5 D5:2 F5 A5 | Bb5:1.5 A5:.5 G5:2 E5 G5 |
 A5:2 D6 C#6:2_ A5 | D6:4.5_ -:1.5
""",[.369,.386,.425,.36,.391,.435,.487,.356])
line("vc",47,"D3^ - A3= D4:2, - | C3^ - F3= A3:2, - | G2^ - D3= Bb3:2, - | A2:2, - A3= G3= E3= | Bb2^ - F3= Bb3:2, - | G2^ - D3= E3:2, - | A2 D3 F3 E3:2 C#3 | D3:4_ -:2",.328)
line("cb",47,"D2:3, -:3 | C2:2, -:4 | G2:2, -:4 | A1:3, -:3 | Bb1:2, -:4 | G2:2, -:4 | A1:3_ -:3 | D2:2, -:4",.203)
line("hn",47,"-:3 D4:2, - | -:3 C4:2, - | -:3 Bb3:2, - | A3:3_ -:3 | F4:2, - D4:2, - | D4:2, - Bb3:2, - | A3:3 E4:2, - | D4:4_ -:2",.256)
line("cl",47,"- A4! F4! - F5:.5 E5:.5 D5! | - F4! A4! - C5:.5 Bb4:.5 A4! | - G4! D5! - Bb4:.5 A4:.5 G4! | E4:2, -:4 | -:3 F4:.5 G4:.5 Bb4 D5 | -:3 G4:.5 A4:.5 Bb4 E5 | F5:2, - E5:2, - | D5! -:5",.227)
line("fl",49,"Bb5:2, -:4 | -:3 E5! G5! A5! | D6:2, -:4 | -:3 D6! Bb5! G5! | F5:2 A5 G5 E5 C#5 | D5:3_ -:3",.207)
for j,(lower,upper) in enumerate([("A3 D4 F4","A4 D5"),("F3 A3 C4","A4 C5"),("G3 Bb3 D4","Bb4 D5"),
                                   ("A3 C#4 E4","A4 E5"),("F3 Bb3 D4","Bb4 D5"),("G3 Bb3 E4","G4 Bb4"),
                                   ("A3 C#4 E4","A4 E5")]):
    for t,k in [(1,0),(2,1),(4,2)]:
        play("va",47+j,t,1,lower.split()[k],.198,"portato")
    for t,k in [(1,1),(4,0),(5,1)]:
        play("v2",47+j,t,1,upper.split()[k],.188,"portato")
play("ti",53,3,1.5,"A2",.29)
play("ti",54,0,2,"D3",.366)
# A held breath in the oboe. Change the grouping of the harp's six notes
# under the same falling figure, so the waltz has already begun.
line("ob",55,"F5:2.5_ E5:.5 D5:2, - | C5:1.5 D5:.5 Eb5 D5:2, - | Bb4:3_ -:2 F4", [.216,.196,.167])
line("cl",55,"-:3 F4:2, - | G4:2, - Bb4:2, - | D4:2, - F4:1.5, -:.5 A4",.147)
line("hp",55,"D3:2 F3 A3:2 - | C3:2 G3 Bb3:2 - | Bb2:2 F3:2 D4:2",.194)
line("vc",55,"D3:4_ -:2 | C3:3, -:3 | Bb2:2, -:2 F3:2",.135)
line("va",56,"Eb4:3_ D4:2, - | F3:2 F4:1.5, -:.5 Eb4:2",.121)
# fmt: on

# fmt: off
# III. The Hollow Waltz. Divide the same six eighths into threes instead
# of twos. Each second beat anticipates the third. The tune starts in
# B flat, then its E natural darkens to E flat before the last reprise.
line("solo",58,"""
 F5:1.5_ Eb5:.5 D5:3_ F4 | A4:1.5 Bb4:.5 C5:2, - F4 |
 G5:1.5_ F5:.5 Eb5:2 D5 C5 | D5:4_ -:2 |
 Bb4:2.5 C5:.5 D5:1.5 Eb5:.5 F5 | G5:2, - D5 C5 Bb4 |
 A4:1.5 Bb4:.5 C5 D5 Eb5:1.5 C5:.5 | Bb4:4_ -:2
""",[.395,.31,.42,.362,.33,.366,.35,.304])
line("cl",58,"D4:3_ -:2 F4 | C4:2, - F4:2, - | Bb3:2 Eb4:2, - G4 | F4:2, - D4:.5 Eb4:.5 F4 D4 | D4:3_ -:3 | Eb4:3_ -:2 G4 | F4:3, - A4! F4! | D4:2, -:2 D4 Eb4",.194)
line("ob",60,"-:4 G4 A4 | Bb4:3_ -:2 A4 | G4:2 D5 Bb4:2, - | C5:3_ -:3 | -:2 F4 A4 C5:2, | Bb4:3_ -:3",.175)
line("vc",58,"Bb2:2, -:3 F3 | A2:2, -:2 C3:1.5 F3:.5 | G2:2, -:2 Bb2 C3 | D3:2, -:2 F3 A3 | G3:2, -:3 D3 | C3:2, -:2 G2:2 | F2:2, -:2 A2 F2 | Bb2:3_ -:3",.253)
line("cb",58,"Bb1:2, -:4 | A1:2, -:4 | G1:2, -:4 | F2:2, -:4 | G2:2, -:4 | C2:2, -:4 | F2:2, -:4 | Bb1:3, -:3",.188)
# Paired inner chords are short, with a skipped beat at the breaths.
for j,ch in enumerate(["F3 D4","F3 C4","G3 Eb4","F3 D4","G3 D4","G3 Eb4","A3 Eb4","F3 D4",
                       "G3 D4","A3 D4","G3 Bb3","G3 C4","F3 D4","Eb3 C4","A3 C#4","A3 D4",
                       "F3 D4","G3 Eb4","Bb3 D4","A3 D4","G3 Eb4","G3 D4","A3 C#4","A3 D4"]):
    for i,part in enumerate(("va","v2")):
        for t in ([2] if j in (3,7,11,15,22) else [] if j==23 else [2,4]):
            pitch=ch.split()[i]
            play(part,58+j,t,1.5,pitch,(.214 if t==2 else .166)*(1+.014*j),"pizz" if j<4 or j in (12,13,14) else "portato")
# Cellos sing through the beat. The first violins arrive two bars late.
line("vc",66,"""
 G3:3_ A3 Bb3 C4 | D4:1.5 Eb4:.5 D4:2, - A3 |
 Bb3:1.5_ A3:.5 G3:3 D3 | Eb3:2 G3 Bb3 C4 Eb4 |
 D4:3_ C4 Bb3 A3 | G3:2 C4 Bb3 A3 G3 |
 F3:1.5_ E3:.5 D3 F3 A3 C#4 | D4:3.5_ -:1.5 A3
""",[.407,.361,.395,.343,.427,.391,.451,.356])
line("cb",66,"G2:2, -:2 D2:2 | F#2:2, -:2 D2:2 | Eb2:3_ -:3 | C2:2, -:2 G2:2 | Bb1:2, -:4 | A1:2, -:2 C2:2 | A1:4_ -:2 | D2:3, -:3",.206)
line("hn",66,"D4:4_ -:2 | A3:2, -:2 C4 D4 | Eb4:4_ D4 C4 | C4:3_ -:3 | Bb3:2, -:2 D4:2 | C4:3_ -:3 | E4:2_ G4:2, -:2 | F4:2, -:4",.251)
line("vn",67,"-:4 A4 D5 | G5:1.5_ F5:.5 Eb5:3 D5 | C5:1.5 D5:.5 Eb5 G5 C6 Bb5 | A5:1.5 G5:.5 F5:2, - D5 | Eb5:1.5 D5:.5 C5:2 G4 C5 | E5:3_ D5 C#5:2 | D5:4_ -:2",[.187,.32,.354,.397,.319,.357,.28])
line("fl",68,"Bb4:2, -:4 | -:3 Eb5 G5 C6 | D6:2, -:4 | -:2 Eb5 G5 Eb5 C5 | A4:2, -:2 E5:2 | F5:2, -:2 A4 D5",.178)
line("bn",66,"G2:3_ -:3 | D3:2, -:4 | Eb3:2, -:2 D3:2 | C3:2, -:4 | Bb2:3_ -:3 | C3:2, -:4 | A2:4_ -:2 | D3:2, -:4",.182)
line("ob",70,"F4:3_ -:3 | G4:2 Eb4 G4 C5:2, | A4:3_ -:3 | -:2 F4:.5 G4:.5 A4 D5 C5",.167)
# A lopsided reprise. Drum and brass start insisting on two against three.
line("vn",74,"""
 F5:1.5_ Eb5:.5 D5:3_ F4 | G4 Bb4 C5 Eb5 G5:2, |
 Bb5:1.5_ A5:.5 G5 D5 Eb5 F5 | A5:2 D6:2, - D5 |
 Eb5:1.5 D5:.5 C5 G5 Bb5 A5 | G5:2, - D5 Bb4 G4 |
 A4 C#5 E5:2_ G5:1.5 E5:.5 | D5:3.5_ -:2.5
""",[.434,.345,.47,.443,.426,.388,.415,.261])
line("vc",74,"D3:3_ F3:2 A3 | C3:2 Eb3 G3:2 C4 | Bb3:2 D4 Bb3 G3:2, | F#3:2 A3 D4:2, - | G3:2 C4 Eb4:2 C4 | Bb3:2 D4 G3:1.5 D3:.5 Bb2 | A2:3_ E3:2 C#3 | D3:3_ -:3",.311)
line("cb",74,"Bb1:2, -:4 | C2:2, -:4 | G1:2, -:4 | F#1:2, -:2 D2:2 | Eb2:2, -:4 | G2:2, -:2 E2:2 | A1:4_ -:2 | D2:3, -:3",.243)
line("hn",74,"Bb3:3_ D4:2, - | Eb4:2, - C4:2, - | D4:3_ Bb3:2, - | A3:2, - D4:2, - | G3:3_ C4:2, - | D4:3_ Bb3:2, - | A3:3_ E4:2, - | D4:3_ -:3",.293)
line("hn2",76,"G3:3_ -:3 | D3:3_ -:3 | Eb3:3_ -:3 | G3:3_ -:3 | E3:3_ -:3 | A3:3, -:3",.171)
line("cl",74,"D5:2, -:2 Bb4 F4 | Eb4:2, - G4 Bb4 C5 | D5:3_ -:3 | -:3 A4! D5! C5! | C5:2, - Eb5:2, - | Bb4:2, - G4:2, - | E4:3_ -:3 | F4:2, -:4",.205)
line("ob",76,"G5:3_ -:3 | F#5:2, -:4 | G5:3_ Eb5:2, - | D5:3, -:3 | C#5:3_ - E5:2 | D5:2, -:4",.188)
line("fl",75,"-:3 G5 C6 Eb6, | D6:2, -:4 | -:3 A5 F#5 D5 | C6:2, -:4 | Bb5:3, -:3 | A5:2, -:2 G5 E5 | F5:3_ -:3",.178)
for b in (76,77,80,81):
    play("ti",b,0,2,"A2" if b==80 else "D3",.189 if b<80 else .254)
# The fairy's harp is still here. This time the bass quietly answers
# her last two notes a semitone low, foreshadowing the creature's turn.
line("hp",82,"D3:2 A3 D4:1.5 F4:.5 A4 | Bb2:2 F3 Bb3:2 D4 | A2:2 E3 -:3",.18)
line("fl",82,"-:2 D5:.5 E5:.5 F5:2_ A5 | Bb5:2 A5 F5:1.5 D5:.5 Bb4 | A4:2.5, -:3.5",[.21,.185,.145])
line("hn",82,"-:3 F4:2, - | -:3 D4:3 | E4:3, -:3",.179)
line("bn",82,"-:6 | -:3 F3:1.5 Eb3:.5 D3 | C#3:2.5, -:2.5 A2!",.201)
line("vc",82,"D3:5_ - | Bb2:3_ -:3 | A2:5_ -",.156,"trem")
line("va",84,"E3:2, - C#4:2, -",.133)
play("roll",84,2,3,49,.132)
# fmt: on

# fmt: off
# IV. The Storm. The subject answers the bassoon in the last interlude.
# Entries climb up through the desks. Keep the high violins out for four bars.
line("vc",85,"""
 F3:1.5_ Eb3:.5 D3= A2 D3 F3 | Eb3:1.5 D3:.5 C3= G2 C3 Eb3 |
 D3:2 G3 Bb3:1.5 A3:.5 G3 | F3 E3 D3 C#3:2, A2= |
 D3^ - A2= D3:2, F3= | G2^ - D3= G3:1.5 F3:.5 Eb3= |
 C3^ - G2= C3 Eb3 G3 | A2:3_ E3:1.5, -:.5 A2=
""",[.409,.365,.389,.328,.352,.381,.362,.34])
line("va",86,"""
 G3:1.5_ F3:.5 Eb3= C3 Eb3 G3 | Bb3:1.5 A3:.5 G3= D3 G3 Bb3 |
 A3:2 G3 E3:1.5, -:1.5 | - A3= D4= - A3= F4= |
 - Bb3= D4= - Bb3= G4= | Eb4:2, - - G3= C4= | E4:3_ -:3
""",[.319,.336,.269,.202,.239,.227,.212])
line("v2",87,"D4:1.5_ C4:.5 Bb3= G3 Bb3 D4 | C#4:1.5 D4:.5 E4= E4 G4 Bb4 | A4:2, - F4:2, - | G4:3_ Bb4:2 A4 | G4:2 F4 Eb4 G4 C5 | C#5:2.5_ -:3.5", [.273,.262,.224,.257,.3,.262])
line("vn",89,"F5:1.5_ Eb5:.5 D5= A4 D5 F5 | G5:1.5 F5:.5 Eb5= Bb4 Eb5 G5 | C6:2_ Bb5 G5:1.5 F5:.5 Eb5 | E5:2.5_ D5:.5 C#5:1.5, -:.5 A4",[.412,.428,.468,.34])
line("cb",85,"D2:5_ - | C2:3, -:3 | Bb1:3, -:3 | A1:3, -:3 | D2:2, -:4 | G1:2, -:4 | C2:2, -:4 | A1:4_ -:2",.233)
line("bn",85,"D3:3_ -:3 | C3:2, -:4 | -:3 D3 G3 Bb3 | A3:2, - A2! C#3! E3! | F3:1.5 Eb3:.5 D3! -:2 A2! | Bb2:2 D3 G3:2, - | C3:3_ -:3 | A2:2, -:4",.239)
line("hn",87,"-:3 G3:2, - | A3:2, -:4 | D4:3_ A3:2, - | Bb3:2 D4 Eb4:2, - | G3:2 C4 Eb4:2, - | E4:3_ -:3",.258)
line("cl",89,"-:3 D4:.5 Eb4:.5 F4! A4! | Bb4:2, -:3 D5 | Eb5:2 D5 C5:2, - | A4:2, - E4! G4! A4!",.214)
# A low, racing line against broad horns. Every other bar is an answer.
line("vn",93,"""
 D5:2, - A5= G5= F5= | E5:1.5 F5:.5 G5 E5 C5 G4 |
 D5:1.5_ E5:.5 F5 Bb5:2_ A5 | G5 F5 Eb5 D5:1.5 C#5:.5 D5 |
 G5:2, - Bb5= A5= G5= | E5:1.5 F5:.5 G5 Bb5 A5 G5 |
 F5:2.5_ E5:.5 D5 C#5 E5 | A5:2.5_ G5:.5 E5:1.5, -:1.5
""",[.375,.393,.456,.404,.454,.431,.486,.395])
line("hn",93,"F4:3_ E4:2 D4 | C4:4_ -:2 | D4:3_ F4:2, - | F#4:3_ D4:2, - | Bb3:3_ D4:2, - | G4:3_ E4:2, - | A4:3_ G4:2 E4 | C#4:3_ -:3",[.334,.288,.376,.347,.361,.373,.388,.291])
line("hn2",93,"D4:3_ -:3 | G3:3_ -:3 | Bb3:3_ -:3 | A3:3_ -:3 | G3:3_ -:3 | Bb3:3_ -:3 | D4:3_ C#4:2, - | A3:3_ -:3",.206)
line("cb",93,"D2:3, -:3 | C2:3, -:3 | Bb1:3, -:3 | F#1:3, -:3 | G1:3, -:3 | E2:3, -:3 | A1:4_ -:2 | A1:2, -:4",.238)
line("vc",93,"D3:2 A2 D3 F3 A3 | C3:2 G2 C3 E3 G3 | Bb2:2 F3 Bb3 D4 F4 | F#3:2 A3 D4 A3 F#3 | G2:2 D3 G3 Bb3 D4 | E3:2 G3 Bb3 D4 G3 | A3:1.5 G3:.5 F3 E3 D3 C#3 | A2:2, -:4",.306)
line("va",93,"- A3= F4= - D4= A3= | - G3= E4= - C4= G3= | - F3= D4= - Bb3= F3= | D4:2, - C4:2, - | - D3= G3= - D4= Bb3= | - G3= Bb3= - D4= G4= | F4:2 D4 E4:2, - | E4:2, -:4",.226)
line("fl",95,"-:3 D6:1.5 C6:.5 Bb5! | A5:2, -:4 | -:3 D6! C6! Bb5! | G5:.5 A5:.5 Bb5 D6:2, -:2 | A5:3_ G5 E5 G5 | A5:2, -:4",.211)
line("bn",93,"D3^ -:2 A2! -:2 | C3^ -:2 G2! -:2 | Bb2:3, -:3 | A2:2 D3 F#3:2, - | G2:2, - D3! -:2 | E3:3, -:3 | A2:3_ E3:2 C#3 | A2:2, -:4",.233)
# Quick bows in ripples, leaving space for the wind echo on the second beat.
patterns = [
   "D4 F4 A4 D5 A4 F4", "C4 E4 G4 C5 G4 E4", "Bb3 D4 F4 Bb4 D5 F5",
   "A4 F#4 D4 A3 D4 F#4", "G3 Bb3 D4 G4 D4 Bb3", "G3 Bb3 D4 E4 G4 Bb4",
   "A3 D4 F4 A4 F4 D4"]
for j, pitches in enumerate(patterns):
    for t,pitch in enumerate(pitches.split()):
        play("v2",93+j,t/2,.5,pitch,[.223,.165,.168,.197,.159,.132][t],"lift" if t==5 else "leg")
    if j in (1,3,5):
        play("v2",93+j,3,2,["G4","A4","E5"][j//2],.18,"lift")
    else:
        for t,pitch in enumerate(["A4 D5 F5","F5 D5 Bb4","Bb4 D5 G5","G4 E4 C#4"][j//2].split()):
            play("v2",93+j,3+t,1,pitch,.19,"portato")
# The eye of the storm. A fragment of the waltz at half voice, interrupted
# by the minor second in the bass. The horns carry it into the stretto.
line("ob",101,"F5:1.5_ Eb5:.5 D5:3 F4 | G4 Bb4 C5 Eb5:2 D5 | Bb4:2.5_ A4:.5 G4:2, - | -:3 A4 C#5 E5", [.253,.212,.228,.188])
line("vc",101,"Bb2:3_ -:3 | C3:2, -:4 | D3:4_ -:2 | Eb3:1.5 D3:.5 C#3 A2:2, -",.194)
line("va",101,"-:2 F3= - Bb3= - | -:2 G3= - C4= - | -:2 G3= - D4= - | E4:2, -:4",.162)
line("v2",101,"-:2 D4= - F4= - | -:2 Eb4= - G4= - | -:2 Bb3= - G4= - | A4:2, -:4",.159)
line("bn",102,"-:3 G3:2 Eb3 | F3:1.5 Eb3:.5 D3:2, -:2 | Eb3:1.5 D3:.5 C#3 -:2 A2!",.219)
line("cb",103,"D2:4_ -:2 | A1:3_ -:3",.195)
line("hn",104,"-:3 A3:2 E4",.247)
# A simultaneous return of the first and fourth subjects. Hold the arrival
# back by a beat before the low brass replies. No victory cadence here.
line("vn",105,"""
 F5:2.5_ E5:.5 D5 A4 D5 | G5:1.5 F5:.5 Eb5 Bb4 Eb5 G5 |
 Bb5:2 A5 F5:1.5 E5:.5 D5 | C#5:1.5 D5:.5 E5 A5:2, A4 |
 D5 F5 A5 C6:2 Bb5 | A5 F5 D5 G5 F5 D5 |
 Eb5 G5 Bb5 D6:2 C6 | Bb5 A5 G5 F#5 D5 A4 |
 G5:2.5_ A5:.5 Bb5 G5 D5 | E5 G5 Bb5 E6:1.5 D6:.5 C#6 |
 D6:1.5_ C6:.5 Bb5 A5:2 G5 | F5:1.5 Eb5:.5 D5:2^ -:2
""",[.415,.43,.444,.381,.46,.415,.478,.424,.531,.52,.579,.435])
line("vc",105,"""
 F3:1.5 Eb3:.5 D3= A2 D3 F3 | Eb3:1.5 D3:.5 C3= G2 C3 Eb3 |
 D3:2 F3 Bb3:2 F3 | A2:1.5 E3:.5 A3 C#4:2 E3 |
 D3^ - A2= F3= A3= D4= | Bb2^ - F3= D4= Bb3= F3= |
 C3^ - G2= Eb3= G3= C4= | D3^ - A2= F#3= A3= D4= |
 G2:1.5 D3:.5 G3 Bb3 D4 Bb3 | E3 G3 Bb3 C#4 E4 G3 |
 A3:1.5 G3:.5 F3 E3:2 A2 | D3:1.5 C3:.5 D3:2^ -:2
""",.356)
line("cb",105,"D2:3, -:3 | C2:3, -:3 | Bb1:3, -:3 | A1:3, -:3 | D2:2^ -:4 | Bb1:2^ -:4 | C2:2^ -:4 | D2:2^ -:4 | G1:3_ D2:2, - | E2:2, - C#2:2, - | A1:4_ -:2 | D2:3^ -:3",.268)
line("hn",105,"D4:3_ A3:2, - | G3:2 C4 Eb4:2, - | F4:2 D4 Bb3:2, - | E4:3_ A3:2, - | F4:1.5 E4:.5 D4! -:3 | -:3 Bb3 D4 F4 | G4:1.5 F4:.5 Eb4! -:3 | -:3 A3 D4 F#4 | G4:3_ D4:2, - | E4:2 G4 Bb4:2, - | A4:3_ G4:2 E4 | F4:1.5 Eb4:.5 D4:2^ -:2",.344)
line("tb",109,"D3:2^ -:4 | Bb2:2^ -:4 | C3:2^ -:4 | D3:2^ -:4 | G2:3_ -:3 | Bb2:2, - G2:2, - | A2:4_ -:2 | D3:2^ -:4", [.226,.234,.26,.268,.29,.294,.337,.363])
line("bn",109,"F3:1.5 E3:.5 D3! -:3 | -:3 F3 Bb3 D4 | Eb3:1.5 D3:.5 C3! -:3 | -:3 F#3 A3 D4 | G3:2 D3 G3:2, - | E3:2 G3 Bb3:2, - | A3:3_ E3:2, - | D3:2^ -:4",.267)
line("cl",105,"-:3 F4:.5 G4:.5 A4! F4! | Eb4:3, -:3 | -:3 Bb4:.5 C5:.5 D5! F5! | E5:3, -:3 | A4:3_ F4:2 D4 | Bb4:3_ G4:2 F4 | G4:3_ Bb4:2 G4 | A4:2 G4 F#4:2, - | Bb4:3_ G4:2 Bb4 | G4:2 Bb4 C#5 E5 G5 | A5:2, -:4 | -:6",.219)
line("fl",109,"-:3 A5:2 G5 | F5:2, - Bb5:2, - | -:3 Bb5:2 A5 | G5:2, - F#5:2, - | D6:2, - Bb5 G5 D5 | G5 Bb5 C#6 E6:2, - | F6:2, D6 C#6:2 A5 | D6:2^ -:4",.205)
for j,cell in enumerate(["A3 D4 F4 A4","G3 C4 Eb4 G4","F3 Bb3 D4 F4","E3 A3 C#4 E4",
                         "A3 D4 F4 A4","F3 Bb3 D4 F4","G3 C4 Eb4 G4","A3 D4 F#4 A4",
                         "G3 Bb3 D4 G4","G3 Bb3 C#4 E4","A3 D4 F4 A4"]):
    a,b,c,d=cell.split()
    if j in (0,2,5,7,10):
        play("va",105+j,0,5.5,b,.191+.005*j,"trem")
    else:
        for t,pitch in [(1,a),(2,b),(4,c),(5,b)]:
            play("va",105+j,t,1,pitch,.215,"portato")
    if j<4:
        line("v2",105+j,f"- {b}= {c}= {d}:2, -",.216)
    else:
        for t,pitch in enumerate([b,c,d,c,b,c,d,c,b,d,c,b]):
            if t>=6 and j in (5,7,10):
                break
            play("v2",105+j,t*.5,.5,pitch,.226*[1.08,.76,.82,.94,.69,.52][t%6],"lift" if t%6==5 else "leg")
for b,pitch,v in [(88,"A2",.202),(89,"D3",.292),(92,"A2",.218),(93,"D3",.301),(97,"G2",.265),
                  (99,"A2",.235),(100,"A2",.357),(105,"D3",.294),(109,"D3",.392),(112,"D3",.326),
                  (113,"G2",.377),(115,"A2",.408),(116,"D3",.523)]:
    play("ti",b,0,2,pitch,v)
play("roll",99,0,6,49,.18)
play("roll",114,0,6,49,.235)
play("bd",116,0,2,36,.402)
# fmt: on


# The lead violin leans back against the bass, then the cello anticipates
# the answering phrase. Levels are shaped across the entire cycle.
# fmt: off
shaping=[(0,-1.5),(3,-1.25),(7,-1.65),(9,-1.35),(14,-1),(16,-.6),(18,.4),(23,-1),(24,.18),(26,-.04),
         (27,-.7),(30,-1.1),(35,-.25),(42,-.9),(47,.3),(50,.63),(53,.95),(55,.3),
         (58,-.85),(61,-.45),(65,-1),(70,.32),(73,.3),(76,.7),(81,-.66),(82,-.21),(84,.14),
         (85,-.9),(88,-.35),(93,.65),(100,-.12),(103,-.7),(106,.46),(111,.89),(115,.94),(117,-.5)]
offsets={('vn',0):.042,('vn',12):.057,('vn',18*6+3):.051,('vc',7*6+3):-.062,
    ('vc',8*6):.025,('vc',10*6):.043,('vn',11*6):.044,('vn',14*6):.043,
    ('vn',22*6+3):.046,('fl',24*6+1):-.049}
# fmt: on


def performance():
    return phrasing.performance(
        notes,
        seconds,
        offsets,
        tight_from=cues["pursuit"],
        gentle_from=len(beats),
        crest=18 * 6 + 3,
        seed=401,
    )


def master(mix):
    return player.shape_mix(mix, seconds, shaping)
