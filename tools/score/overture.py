"""Before the Crossing, the extended 6/8 title performance for Montante.

The five cues are one performance, conducted and mastered together. Keep
its clock and notes separate from the fixed concert arrangement in score.py.
"""

import numpy as np
import player
import score
from player import SR
from scipy.ndimage import gaussian_filter1d, maximum_filter1d

cues = {"title": 0, "cello": 8, "strings": 16, "horns": 26, "oboe": 34}
notes = []


def line(part, bar, melody, power, art="leg"):
    notes.extend(score.phrase(part, bar, melody, power, art))


# fmt: off
# The two beats are in hundredths of a second. Conduct complete gestures,
# from a held note through its pickup, regardless of the written bar lines.
beats=[
    (115,153),(106,78),(134,68),(137,124), (105,83),(117,78),(82,72),(170,107),
    (111,143),(113,68),(133,71),(154,77), (158,85),(80,65),(81,71),(154,93),
    (130,67),(76,61),(117,79),(76,114), (78,101),(66,58),(62,58),(62,64),(151,87),(84,111),
    (115,168),(82,67),(129,68),(85,82), (94,194),(118,77),(130,88),(111,171),
    (187,74),(93,69),(149,83),(118,65),(74,66),(105,138),
    (154,81),(126,81),(92,69),(159,136)]
# Place each fermata on the sustained note within its beat.
weights={
  0:[1,1,.62,1.8,.86,.8],1:[1.3,1.2,.72,1.14,.84,.75],
  2:[1.12,1.23,.8,1.2,.93,.86],3:[1,1.16,.72,1.32,1.18,.61],
  4:[1.6,.75,.88,1,.88,.79],5:[1,1.2,.9,.78,.75,1.28],
  6:[1.45,1.12,.82,.67,.72,1.43],7:[.8,1.05,1.15,1.18,1.26,.6],
  8:[1.45,.76,.91,1.29,1.18,.57],9:[1.14,1.1,.82,1.22,.8,.78],
  10:[1,1.22,.82,.73,.84,1.15],11:[1.2,1.3,.57,1.25,.82,.95],
  12:[1.2,1.15,.59,1.2,1,.77],13:[1.23,.76,.83,.76,1.11,.8],
  14:[.93,.74,1.12,.81,.73,1.34],15:[1.3,1.27,.79,1.22,1.01,.7],
  16:[1.1,1.44,.72,1.28,.84,.78],17:[1.1,1.14,.8,1,.88,1.03],
  18:[1.02,1.2,1.12,1.43,.78,.81],19:[1.25,.96,.72,1.15,1.43,.61],
  20:[1.36,.81,.69,1.26,1.2,.58],21:[1.31,.81,.82,.82,1.09,.7],
  23:[.78,.82,1.07,.96,1,1.28],24:[1.03,1.12,1.23,1.5,.65,.7],
  25:[1.18,1,.85,.81,1.5,.73],26:[1.45,.74,.64,1.06,1.32,.82],
  27:[1.2,.78,.82,.76,.76,1.27],28:[1.3,1.18,.68,1.31,.72,.74],
  29:[1.34,1.02,.72,.82,1.0,1.25],30:[1.19,.73,.97,1,1.18,1.11],
  31:[1.55,.72,.78,1.28,.81,.78],32:[1.15,1.28,.65,1.28,.91,.79],
  33:[1.17,.99,.61,1.16,1.19,.69],34:[1.18,1.23,.67,1.43,.74,.88],
  35:[1.31,.9,.82,.91,.8,1.24],36:[1.29,.87,.77,1.16,.8,1.09],
  38:[1.23,.9,.88,1.31,.78,.89],39:[1.18,.91,.89,1.24,1.27,.64],
  40:[1.18,1.1,.8,1.18,.91,.73],41:[1.33,1,.79,1.33,.76,1.01],
  42:[1.23,1.02,.77,1.43,.77,.69],43:[1.3,1.24,.65,.97,1.29,.92]}
# fmt: on


def conduct():
    durations = []
    for b, pair in enumerate(beats):
        w = np.repeat(weights.get(b, [1] * 6), 2).astype(float)
        # Quickly release the little semiquaver leading off a long note.
        for k in {
            0: [4],
            3: [2],
            10: [2],
            11: [2],
            12: [2],
            18: [3],
            26: [1, 5],
            28: [2],
            34: [2],
            36: [2],
            43: [2],
        }.get(b, []):
            w[2 * k : 2 * k + 2] *= [1.42, 0.58]
        for j, d in enumerate(pair):
            half = w[j * 6 : j * 6 + 6]
            durations.extend(half * d / (100 * sum(half)))
    return np.r_[0.0, np.cumsum(durations)].tolist()


grid = conduct()


def seconds(t):
    return score.seconds(t, grid)


# fmt: off
# Sing over a quiet harp. The second flute slips in before the first breath ends.
line("fl",0,"""
 -:2 A4! D5:1.5_ E5:.5 F5 | E5:2 D5, C5:1.5 A4:.5 G4! |
 A4:1.5, -:2.5 D5:.5 E5:.5 F5:.5 G5:.5 | F5:2.5_ G5:.5 A5:2_ G5, |
 F5:1.5 E5:.5 D5:1.5, -:2.5 | -:3 A4! Bb4! D5 |
 F5:1.5_ E5:.5 D5 E5:.5 D5:.5 C#5:.5 Bb4:.5 A4 | D5:3.5_~ -:2.5
""",[.229,.217,.177,.313,.207,.204,.274,.166])
line("fl2",1,"""
 -:2 A4! D5 F5:.5 G5:.5 E5, | D5:1.5 A4:.5 F4 G4:2 A4, |
 Bb4:2_ A4 F4:2, - | - D5:1.5 C5:.5 Bb4 A4:.5 G4:.5 F4! |
 G4:3 D5:2_ C5 | Bb4:2 A4 G4:2 E4 | F4:2, -:4
""",[.143,.202,.194,.218,.21,.18,.124])
line("cl",2,"Bb3:3_ -:2 C4 | D4:3 C4:2, - | -:3 F4:1.5 E4:.5 D4 | Bb3:3_ B3:2, - | -:2 E4:.5 F4:.5 G4:.5 E4:.5 C#4:2, | D4:3~ -:3",.139)
line("hp",0,"D3:2 A3 D4:2 - | -:3 A3 E4 A4 | Bb2:3 F3:2 D4 | -:6 | G2:3 D3:1.5 G3:.5 Bb3 | -:6 | A2:2 E3 C#4 E4 G4 | D3:2 -:4",.17)
line("vc",2,"Bb2:5 - | A2:5, - | G2:6 | G2:2.5 A2:.5 Bb2:2 G#2 | A2:4, -:2 | D3:2, -:3 A3", [.139,.139,.141,.154,.149,.146])
line("va",4,"-:3 D4:3 | F4:2 E4 D4:3 | E4:3 C#4:2, - | D4:3_~ -:3",.119)

# One long bow. Fast woodwind interjections in the space it leaves.
line("vc",8,"""
 D4:1.5_ E4:.5 F4:4_ | E4:.5 D4:.5 A3:2, -:2.5 C4:.5 |
 D4:2.5_ C4:.5 Bb3:.5 D4:.5 F4:2 | A4:2.5_ G4:.5 F4:1.5 E4:.5 C4 |
 Bb3:2.5_ A3:.5 G3:1.5, - D4:.5 | F4:1.5 E4:.5 D4 A3:2, C4 |
 Bb3:.5 A3:.5 G3:1.5 E4:2.5 D4:.5 C4:.5 | A3:3_ -:3
""",[.267,.201,.245,.322,.267,.228,.26,.176])
line("cl",8,"""
 -:5 A4:.5! G4:.5! | E4:1.5, -:1.5 C4:.5! E4:.5 F4:.5 G4:.5 A4:.5 E4:.5, |
 F4:2, -:3.5 Bb4:.5! | C5:1.5, -:2.5 A4! - |
 -:3 D4:.5! G4:.5 A4:.5 Bb4 A4:.5 | A4:2, -:2 D4 E4:.5 F4:.5 |
 G4:2, -:2 E4:.5 F4:.5 G4 | F4:1.5, -:4.5
""",[.154,.186,.163,.172,.192,.149,.176,.18])
line("va",8,"F3:5, - | E3:2, -:4 | -:3 D3:3_ | C3:3, -:3 | G3:3_ -:3 | D3:4, -:2 | D3:2.5 C3:3.5 | C3:2, -:4",.101)
line("bn",10,"Bb2:4_ -:2 | A2:3, -:3 | G2:4_ -:2 | F2:3, -:3 | G2:2.5 C3:3.5 | F2:2, -:4",[.099,.109,.123,.115,.146,.124])
line("hp",8,"D2:2 A2 D3:2 - | C3:2 -:4 | Bb2:3 -:3 | A2:2 C3 F3:2 - | G2:2 Bb2 D3:2 - | -:4 F3 A3 | G2:2 -:.5 C3:2.5 Bb3 | F2:1.5 C3:1.5 -:3",.137)
line("v2",12,"-:3 D4:3_ | C4:2 A3 -:3 | -:2.5 Bb3:3.5 | A3:2, -:4",.119)
line("fl",15,"-:3.5 C5:.5! F5:1.5 G5:.5",.189)

# The violin floats past the first bass change. After a half-cadence, the
# next ascent is a single accelerating arc. Break the rocking accompaniment.
notes.append(score.Note("vn",16*6,6.5,score.key("A5"),.263,"ten"))
line("vn",17,"""
 -:.5 G5:.5 F5:.5 E5:1.5, -:2 G5 |
 F5:3.5_ E5:.5 F5:.5 G5:.5 A5, | E5:1.5 C5:.5 A4:1.5, -:2 C5:.5 |
 D5:1.5_ E5:.5 F5 Bb5:2.5_ A5:.5 | G5:.5 A5:.5 F5:1.5 C5:1.5, - A4 |
 Bb4:2 D5:.5 F5:.5 G5:1.5 F5:.5 D5 | E5:.5 F5:.5 G5:.5 A5:.5 Bb5:2.5_ A5:.5 G5 |
 C6:4_ Bb5:.5 A5 G5:.5 | F5:2 Eb5:.5 C5:1.5, -:2
""",[.223,.281,.192,.307,.241,.264,.338,.398,.274])
line("v2",16,"""
 -:2 C4:.5 F4:.5 A4:1.5 C5:.5 A4, | - C4! G4! -:3 |
 A4:3_ - F4:.5 A4:.5 D5, | E4:2, -:4 |
 -:2 F4 Bb4:3_ | - C4:.5 F4:.5 A4 C5! - F4! |
 G4:1.5 Bb4:.5 D5 G4:2, - | -:.5 E4:.5 G4:.5 Bb4:.5 C5:2 G4 E4 |
 A4:4_ F5:1.5 C5:.5 | A4:2, -:2 F4:1.5 A4:.5
""",[.125,.135,.155,.114,.146,.141,.158,.185,.201,.173])
line("va",16,"A3:4_ -:2 | - G3! -:4 | F3:4, -:2 | E3:2, -:4 | F3:3_ D4:2, - | C4:2, -:4 | D3:2 G3 Bb3:2, - | C4:2 D4 E4:3 | C4:4_ A3:2 | A3:2 C4:.5 Eb4:3.5_",[.116,.125,.147,.114,.152,.155,.159,.182,.184,.199])
line("vc",16,"F2:3 -:3 | E2:2 - G2 -:2 | D2:3 -:3 | C3:1.5 -:4.5 | Bb2:3 F3:2 - | A2:3 - C3 -",.174,art="pizz")
line("vc",22,"G2:2 D3:3 Bb2 | C3:3 E3:2 G3 | A3:4_ G3:.5 F3:.5 E3:.5 F3:.5 | F2:3_ -:1.5 C3 Eb3:.5", [.185,.218,.249,.228])
line("fl",16,"A5:1.5, -:4.5 | -:3 C5:.5 D5:.5 E5:.5 F5:.5 G5, | A5:2, -:4 | -:2.5 C5:.5! A4:.5! C5:.5! -:2 | F5:2, -:4 | -:6 | -:4 Bb4:.5 D5:.5 F5 | G5:1.5, -:.5 E5:2, -:2 | F5:3.5_ G5:.5 A5:2, | -:6", [.155,.158,.156,.152,.17,.14,.156,.181,.215,.178])
line("cl",17,"G4:2, -:4 | -:2 A4 F4:2 D4 | E4:1.5, -:4.5 | -:3 F4:3_ | E4:.5 F4:.5 G4 A4 F4:1.5, -:1.5 | D4:4, -:2 | -:2 E4 G4:1.5 A4:.5 Bb4 | A4:3, -:3 | -:2 C5:.5 Bb4:.5 A4:2, -",.154)
line("bn",20,"Bb2:3, -:3 | A2:1.5, -:4.5 | G2:2, - F3:3 | E3:2, - C3:2, - | F3:4 C3:2 | F2:3, -:3",.138)
line("hp",16,"F2:3 -:3 | -:6 | D3:2 A3 -:3 | -:6 | Bb2:3 -:3 | -:6 | G2:2 D3 -:3 | C3:2 -:4 | F2:2 C3 F3:2 - | -:6",.135)

# The horn picks up the ascending fourth alone. Give it time to bloom.
line("hn",25,"-:5 F3 | Bb3:2.5_ C4:.5 D4:3_ | C4:.5 Bb3:.5 A3:2, -:2 F3 | G3:1.5_ A3:.5 Bb3 D4:2.5_ C4:.5 | A3:3_ -:2 D4 | G4:4.5_ F4 Eb4:.5 | D4:2 Bb3 C4:2_ Bb3 | A3:3_ C4:.5 Eb4:1.5, C4 | Bb3:2.5, -:3.5", [.182,.32,.233,.285,.21,.352,.302,.244,.187])
line("hn2",26,"F3:5_ - | F3:2, -:4 | D3:3 G3:2, - | F#3:3_ -:2 D3 | G3:3_ Bb3:2, - | F3:2, - G3:3 | F3:4, -:2 | D3:2, -:4", [.17,.124,.193,.167,.239,.223,.207,.149])
line("vn",26,"""
 -:3 F5:2.5_ A5:.5 | G5:.5 A5:.5 F5:1.5 C5:1.5, - F5 |
 Bb5:2.5_ A5:.5 G5:1.5 F5:.5 Eb5 | D5:2 C5 A4:.5 D5:.5 F#5:1.5 A5:.5 |
 G5:1.5_ A5:.5 Bb5 -:3 | - C6:.5 Bb5:.5 F5 G5:1.5 A5:.5 Bb5 |
 A5:3.5_ G5:.5 F5:.5 Eb5:1.5 | D5:2.5_ C5:.5 C#5:1.5, -:1.5
""",[.245,.264,.365,.308,.384,.373,.344,.238])
notes.append(score.Note("vn",30*6+3,4,score.key("D6"),.497,"ten"))
line("v2",26,"""
 -:2 Bb4 D5:3_ | A4:2 C5:.5 A4:.5 F4:2, - |
 D4:2, -:1.5 Bb4:.5 D5 C5:.5 Bb4:.5 | A4:2 F#4 D4 F#4 A4 |
 Bb4:1.5 C5:.5 D5 G5:3_ | F5:1.5 D5:.5 Bb4 C5:2 E5 |
 F5:3_ C5:2, - | Bb4:3_ A4:1.5, -:1.5
""",[.167,.19,.226,.208,.291,.26,.211,.163])
line("va",26,"D4:3_ Bb4:2, - | C4:2, -:2 A3! C4! | Bb3:3_ D4:2, - | D4:2 C4 A3 D4 C4 | Bb3:2 D4 G4:3_ | D4 F4 Bb4 G4:2, C4 | C4:1.5 A3:.5 F3 C4:3 | F4:3 E4:1.5, -:1.5",[.168,.16,.195,.202,.251,.232,.195,.14])
line("vc",26,"D3:3_ F3:2 D3 | C3:2 A3 C4:2, F3 | Bb2:2 D3 G3:2 A3 | F#3:2_ D3 A2:2 D3 | G2 D3 G3 Bb3:3_ | F3:1.5 G3:.5 F3 E3:2 C3 | F3:3_ C4:1.5 Bb3:.5 A3 | F3:2 D3 E3:1.5, -:1.5",[.181,.172,.214,.219,.27,.237,.217,.164])
line("cb",26,"Bb1:5_ - | A1:3, -:3 | G1:5_ - | F#1:3 D2:3 | G1:6_ | F2:3 E2:3 | F2:4, -:2 | Bb1:3 A1:1.5, -:1.5",[.156,.127,.161,.182,.215,.178,.173,.14])
line("bn",26,"Bb2:4, -:2 | A2:3, -:3 | G2:3_ Bb2:2, - | D3:2 C3 A2:2 F#2 | G2:3_ D3:3_ | F3:3 G3:2, - | F3:2, - Eb3:2, - | D3:3, C#3:1.5, -:1.5",.159)
line("cl",26,"-:3 Bb4:2, - | -:3 C5:.5 D5:.5 C5 A4:.5 F4:.5 | G4:3_ -:3 | -:2 D4 F#4 A4 C5 | Bb4:2 D5 G5:3_ | F5:2 D5 E5:2 C5 | C5:2, - A4:2, - | F4:3 E4:1.5, -:1.5",[.136,.176,.161,.201,.223,.192,.164,.132])
line("fl",27,"-:3 C5:.5 D5:.5 F5 A5 | G5:3_ -:3 | -:3.5 D5:.5 F#5 A5 | Bb5:2.5_ A5:.5 G5:3_ | F5:2 D5 E5:2, - | C6:2.5 Bb5:.5 A5:2, G5 | F5:2, -:4",[.159,.187,.191,.23,.213,.217,.144])
line("hp",26,"Bb2:2 F3 Bb3:2 - | -:6 | G2:2 D3 G3:2 - | -:3 D3 F#3 A3 | G2 D3 G3 Bb3:3 | -:6 | F2:3 -:3 | Bb2:3 A2:1, -:2",.175)

# The oboe is exposed after the cutoff. First let the F hang in the air.
line("ob",33,"-:5.5 A4:.5 | F5:2.5_ E5:.5 D5:1.5, - A4:.5 | E5:1.5 D5:.5 C5 A4:1.5, -:1.5 | D5:2.5_ C5:.5 Bb4 F4:1.5 G4:.5 | A4:2.5_ -:3 C5:.5 | Bb4:2 A4 G4:1.5 F4:.5 E4 | A4:2_ Bb4 C#5:2.5_ A4:.5 | D5:3.5_ -:2.5",[.124,.245,.177,.228,.16,.201,.212,.147])
line("vc",34,"-:1.5 D3:3.5_ - | C3:3 E3:1.5 D3:.5 C3 | Bb2:4_ F3:2 | A2:3_ -:3 | G2:3_ Bb2:2 G2 | A2:4.5, -:1.5 | Bb2:4, -:2 | G2:3, -:3", [.152,.17,.175,.134,.168,.142,.127,.1])
line("va",34,"-:1.5 F3:3_ -:1.5 | E3:2, - A3:3 | F3:3 D4:2, - | F4:1.5 E4:.5 C4:2 Bb3 A3 | D4:3_ Bb3:3 | E4:2 D4 C#4:2, - | D4:3_ -:3", [.112,.142,.157,.137,.142,.122,.102])
line("v2",34,"-:2 A4:2 F4:1.5 D4:.5 | E4:3, -:3 | F4:3, -:3 | -:6 | -:3 D4:2, - | -:3 E4:3_ | F4:4, -:2", [.122,.125,.122,.12,.115,.116,.098])
line("vn",35,"-:3 E5:1.5 D5:.5 C5 | Bb4:3_ A4:2 G4 | F4:3, -:3", [.15,.126,.113])
line("cl",35,"-:3.5 E4:.5 F4 A4 | Bb4:2, -:4 | -:2 F4 G4:1.5 F4:.5 E4 | D4:2, - G4:2, - | E4:3_ -:3 | -:2 D4 F4:2, - | Bb3:3_ -:3", [.124,.129,.141,.116,.125,.111,.104])
line("hp",34,"D3:2 -:4 | -:6 | Bb2:3 -:3 | -:6 | G2:2 D3 -:3 | A2:2 E3 -:3",.122)
line("hp",40,"Bb2:2 F3 Bb3:1.5 D4:.5 F4 | G2:2 D3 -:2 G3 | A2:2 F3 A3:2 D4 | A2:2 E3 -:3",[.145,.128,.149,.133])
line("fl2",40,"-:4.5 F4:.5, A4! | G4:3_ Bb4:2 A4 | F4:2, -:4 | -:2.5 G4:1.5 E4:.5 -:1.5", [.109,.128,.124,.098])
line("fl",41,"-:3 D5:1.5_ C5:.5 Bb4 | A4:2, -:2 F5:.5 E5:.5 D5 | E5:2.5_ D5:.5 C#5:1.5, -:1.5", [.154,.136,.147])
line("va",41,"D4:3, -:3 | A3:5_ - | E3:3_ A3:3_",.086)
line("vc",42,"A2:4, -:2 | A2:6_",.075)

# Shaping within the solo line. Advance pickups, delay arrivals against the
# bass, and carry the end of the bow through the start of its successor.
offsets={
  "fl": [(0,2,-.026),(0,3,.058),(1,0,.022),(2,4,-.052),(3,0,.059),(3,3,.044),
    (4,0,.052),(5,3,-.041),(6,0,.039),(6,3,-.034),(7,0,.039),(15,3.5,-.046),
    (17,3,-.033),(23,0,.035),(24,0,.046),(41,3,-.04),(42,4,-.07),(43,0,.041)],
  "vc":[(7,5,-.054),(8,0,.045),(8,2,.079),(9,0,.037),(10,0,.05),(10,3,-.066),
    (11,0,.067),(11,3,.008),(12,0,.042),(12,5.5,-.056),(13,0,.017),(14,0,-.032),(14,2.5,.04),(15,0,.053)],
  "vn":[(16,0,.063),(17,.5,.004),(18,0,.052),(18,3.5,-.03),(19,0,.011),(19,5.5,-.07),
     (20,0,.022),(20,3,.051),(21,0,.003),(22,0,.048),(22,2,-.037),(23,0,-.049),(23,2,.033),
     (24,0,.067),(25,0,-.024),(26,3,.081),(27,0,-.03),(28,0,.049),(29,3,-.04),
     (30,0,.033),(30,3,.082),(31,1,.018),(32,0,.048),(33,0,.012),(33,3,.03)],
  "cl":[(8,5,-.036),(9,3,-.062),(10,0,-.02),(12,3,-.06),(13,4,-.044)],
  "hn":[(25,5,-.062),(26,0,.04),(26,3,.035),(28,0,.053),(29,5,-.065),(30,0,.025)],
  "ob":[(33,5.5,-.02),(34,0,.088),(34,3,.04),(35,0,.012),(36,0,.058),(37,0,.01),(37,5.5,-.043),
     (38,0,.042),(39,0,.009),(39,3,.084),(40,0,.031)]}
# fmt: on
lead = {(k, b * 6 + t): v for k, pts in offsets.items() for b, t, v in pts}


def performance():
    rng = np.random.default_rng(109)
    previous = {}
    strings = {"vn", "v2", "vc", "va", "cb"}
    for n in sorted(notes, key=lambda x: x.at):
        voice = n.part
        start, end = n.at, n.at + n.length
        previous_end, slurred = previous.get(voice, (0, False))
        assert start >= previous_end, (n, previous_end)
        tied = slurred and previous_end == start
        previous[voice] = end, n.art in ("leg", "ten")

        def clock(t, note=n):
            overlap = 0.022 if t > note.at and note.art == "leg" and note.part in strings else 0
            return seconds(t) + lead.get((note.part, t), 0) + overlap

        # The string replies under the last oboe solo come in closer together.
        tight_bows = start >= 36 * 6
        at, x, pan = player.play(n, rng, tied, clock, tight_bows=tight_bows)
        if not tight_bows and voice in strings and n.art in ("leg", "ten", "lift"):
            err = at + player.bow_onset(x) - clock(start)
            at -= err - np.clip(err, -0.021, 0.008)
        length = len(x) / SR
        # Tuck passing notes into a slur. Allow the line to land with weight.
        if n.art in ("leg", "lift") and n.length <= 1 and voice not in ("hp", "cb"):
            x *= np.interp(length, [0.068, 0.136, 0.22, 0.36], [0.69, 0.80, 0.93, 1.0])
        if n.art == "ten" and length > 1.15:
            # Shape the long tones toward the next harmony.
            u = np.linspace(0, 1, len(x))
            swell = [0.72, 0.91, 1.05, 1.18, 1.05, 0.74]
            if voice == "vn" and start == 30 * 6 + 3:
                swell = [0.7, 0.89, 1.06, 1.28, 1.04, 0.78]
            if voice == "ob" or start >= cues["oboe"] * 6:
                swell = [0.92, 1.1, 1.09, 0.94, 0.76, 0.57]
            x = (
                x
                * np.interp(u, [0, 0.13, 0.37, 0.66, 0.85, 1], swell)
                / np.interp(u, [0, 0.14, 0.42, 0.72, 1], [0.53, 0.77, 1.18, 0.95, 0.54])
            )
        if voice in strings and length > 0.29 and n.art in ("ten", "leg"):
            # A gentle overlap, particularly under the woodwind solo.
            u = np.linspace(0, 1, len(x))
            x *= np.interp(u, [0, 0.07, 0.72, 1], [0.88, 0.99, 1, 0.87])
        a = np.pi / 4 * (1 + pan)
        yield start, round((at + 0.34) * SR), x * np.cos(a), x * np.sin(a)


def master(mix):
    # Set the dynamics from a continuous pass with the hall tail folded over
    # the opening. The game plays the actual tail over the next phrase.
    mix = mix.astype("f")
    N = round(grid[-1] * SR)
    loop = mix[:N].copy()
    loop[: len(mix) - N] += mix[N:]
    # A mild riding of the fader, then a stereo-linked peak safety.
    hop = 441
    idx = np.arange(N) / hop
    rms = np.sqrt((loop[: N // hop * hop].reshape(-1, hop * 2) ** 2).mean(axis=1))
    power = gaussian_filter1d(maximum_filter1d(rms, 24, mode="wrap"), 38, mode="wrap")
    gain = 0.124 / np.median(power)
    gain = gain * np.maximum(1, power * gain / 0.082) ** (-0.40)
    # fmt: off
    shape=[(0,-.6),(3.55,.58),(4.5,-.36),(6,.35),(7.35,-1.6),
           (8,-.7),(10,-.25),(11,.8),(12.5,-1.1),(14.5,.28),(15.4,-2.4),
           (16,.15),(17.6,-.9),(18,.25),(19.65,-2.3),(20.45,-.25),
           (21.5,-1.6),(23,-.22),(24,.86),(25.75,-1.5),(26.3,-.65),
           (28,.1),(29.48,-.65),(30.78,1.04),(32,0),(33.6,-2.5),
           (34,-.8),(36,.25),(37.45,-1.1),(39,.23),(41,-1.62),(43,-.24),(44,-.6)]
    # fmt: on
    gain *= 10 ** (
        np.interp(
            np.arange(len(gain)) * hop / SR,
            [seconds(b * 6) + 0.34 for b, _ in shape],
            [v for _, v in shape],
        )
        / 20
    )
    fader = np.interp(idx, np.arange(len(gain)), gain, period=N / hop)[:, None]
    loop *= fader
    peaks = abs(loop[: N // hop * hop].reshape(-1, hop * 2)).max(axis=1)
    pad = np.maximum(
        1, gaussian_filter1d(maximum_filter1d(peaks, 17, mode="wrap"), 3, mode="wrap") / 0.85
    )
    limiter = np.interp(idx, np.arange(len(pad)), pad, period=N / hop)[:, None]
    loop /= limiter
    loop = np.tanh(loop * 1.35)
    level = 0.68 / np.max(abs(loop))
    loop *= level
    envelope = (fader / limiter).ravel() * 1.35
    return loop, np.concatenate([envelope, envelope[: len(mix) - N]]), level
