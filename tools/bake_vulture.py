"""Register the vulture studies and fit the visual hull to facial landmarks.

python3 tools/bake_vulture.py [head.png torso.png limbs.png]
With no arguments the committed WebP is the source of truth for the bake.
"""
import json
import sys

import numpy as np
from PIL import Image

from bake_creatures import OUT, TILE, surface


def pack(paths):
    # Fixed rather than tight crops keep the projected eyes, bill seam and
    # articulation landmarks registered even where the down is translucent.
    head, trunk, wings = [Image.open(p).convert("RGBA") for p in paths]
    plates = [
        (head, (0, 724), [(8, 632), (640, 1552), (1560, 2172)]),
        (trunk, (465, 1024), [(26, 494), (606, 948), (1030, 1510)]),
        (wings, (6, 505), [(188, 383), (678, 865), (1146, 1350)]),
        (wings, (519, 1022), [(178, 394), (667, 893), (1142, 1362)]),
    ]
    atlas = Image.new("RGBA", (3*TILE, 4*TILE))
    for row, (image, (top, bottom), views) in enumerate(plates):
        for col, (left, right) in enumerate(views):
            tile = image.crop((left, top, right, bottom))
            if image is wings:
                # This sheet has a partially transparent matte outside the
                # limbs. Only accept the solid part as geometry.
                tile.putalpha(tile.getchannel("A").point(lambda a: max(0, min(255, (a-225)*12))))
            atlas.paste(tile.resize((TILE, TILE), Image.Resampling.LANCZOS), (col*TILE, row*TILE))
    atlas.save(OUT/"vulture.webp", quality=92, method=6, exact=True)


def face_field(x, y, z):
    # Measure perpendicular widths and profile depths independently. A plain
    # silhouette intersection would carry the hook across the entire face
    # and join the two wattles to the tip of the bill.
    def section(lines, axis):
        a = np.array(lines)
        return [np.interp(axis, a[:, 0], col) for col in a.T[1:]]

    u = abs(x-.5)
    w, front, back = section([
        (.004,.01,.62,.63),(.04,.153,.49,.76),(.104,.241,.408,.844),
        (.188,.288,.348,.882),(.29,.317,.315,.917),(.368,.316,.344,.933),
        (.448,.348,.331,.91),(.517,.301,.345,.85),(.605,.256,.366,.805),
        (.68,.233,.41,.765),(.741,.207,.43,.707),(.82,.128,.48,.65),
        (.874,.013,.54,.57)
    ], y)
    def relief(cx, cy, rx, ry):
        return np.exp(-((u-cx)/rx)**2-((y-cy)/ry)**2)

    # Forward projection is strongest along the interior of the brow.
    # Plane at the temple falls back behind the orbital rims.
    depth = .048*relief(.176,.368,.078,.048) - .095*relief(.164,.339-.31*u,.13,.060)
    depth -= .054*relief(.227,.472-.10*u,.10,.061)
    depth += .049*relief(.211,.552,.069,.067)
    depth -= .05*relief(.021,.38,.049,.112)
    radius = (back-front)*.5
    mid = (back+front)*.5
    cheek = 1-(u/w)**2-((z-mid - depth*np.clip((mid-z)/radius,0,1))/radius)**2
    skull = np.where((y>.004)&(y<.876), cheek*.12, -1.)
    # Longitudinal sections of the upper bill follow the profile down to
    # the recurved tip. The underside traces the movable lower mandible.
    top, base, width = section([
        (.005,.735,.76,.004),(.014,.664,.86,.028),(.03,.605,.912,.037),
        (.055,.558,.8,.052),(.105,.49,.718,.078),(.173,.428,.672,.116),
        (.222,.391,.662,.133),(.31,.34,.637,.151),(.36,.338,.638,.194),
        (.45,.35,.707,.188),(.52,.43,.735,.089)
    ],z)
    h = (y-top)/(base-top)
    bill = (1-((h-.56)/.56)**2-(u/width)**2)*width*1.5
    bill = np.minimum(bill, (base-y)*1.6)
    bill = np.minimum(bill, np.minimum(z-.002,.52-z)*3)
    # Crease in each nostril, fading into the cere.
    bill -= .05*np.exp(-((u-.104)/.026)**2-((y-.499)/.043)**2-((z-.215)/.025)**2)
    def union(a,b,k):
        return np.maximum(a,b)+.25*k*np.maximum(0,1-abs(a-b)/k)**2
    skull = union(skull,bill,.041)
    for i in range(2):
        end = .925-.101*i
        f = np.clip((y-.43)/(end-.43),0,1)
        center = .273+.046*i-.055*f+.017*np.sin(7*f+i)
        length = .543+.068*i-.042*f
        a = .046-.021*f
        b = .135-.073*f
        flap = (1-((u-center)/a)**2-((z-length)/b)**2-((y-.635)/(end-.635))**4)
        skull = union(skull,flap*.045,.033)
    return skull


if __name__ == "__main__":
    if len(sys.argv)>1:
        pack(sys.argv[1:])
    atlas = Image.open(OUT/"vulture.webp").convert("RGBA")
    sizes = [(.546,.515,.702),(.834,.919,.676),(.359,.916,.397),(.394,.931,.407)]
    parts = [surface(atlas,"vulture",i,size, field_fn=face_field if i==0 else None)
             for i,size in enumerate(sizes)]
    (OUT/"vulture.json").write_text(json.dumps(parts,separators=(',',':'))+'\n')
    print([len(p['data'])//8 for p in parts])
