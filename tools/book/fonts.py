"""Cuts the book's fonts down to the letters of western Europe.
fonts.py <im-fell-dw-pica roman> <its italic> <EBGaramond[wght].ttf> <SourceSerif4[opsz,wght].ttf> <out folder>"""
import sys
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

latin = [*range(0x20, 0x7f), *range(0xa0, 0x100), 0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2026, 0x2022, 0x2039, 0x203a]


def cut(font, letters, features, path):
    how = subset.Options(layout_features=features, hinting=False, name_IDs=["*"], notdef_outline=True)
    it = subset.Subsetter(how)
    it.populate(unicodes=letters)
    it.subset(font)
    font.flavor = "woff2"
    font.save(path)


roman, italic, garamond, plain, out = sys.argv[1:]
cut(TTFont(roman), latin, ["liga", "kern"], out + "/fell.woff2")
cut(TTFont(italic), latin, ["liga", "kern"], out + "/fell-italic.woff2")
cut(instantiateVariableFont(TTFont(garamond), {"wght": 520}), [*latin, 0x2766, 0x2767, 0x2619], ["liga", "kern", "lnum", "tnum", "onum", "smcp", "c2sc"], out + "/garamond.woff2")
# The same sturdy letters at every size, because they stand over grass and mud.
cut(instantiateVariableFont(TTFont(plain), {"wght": 470, "opsz": 14}), latin, ["liga", "kern", "lnum", "tnum", "smcp", "c2sc"], out + "/plain.woff2")
