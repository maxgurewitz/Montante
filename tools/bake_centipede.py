"""Bake the elder's skull in the same coordinates as the projected skin.

python3 tools/bake_centipede.py [head.png shell-and-limbs.png]
Without the source studies, rebuild geometry from the committed atlas.
"""
import json
import sys

import numpy as np
from PIL import Image

from bake_creatures import OUT, TILE, surface


def pack(paths):
    head, body = [Image.open(path).convert('RGBA') for path in paths]
    # Front, profile and nape. The loose ends of the beard are animated.
    views = [(118, 6, 610, 627), (770, 6, 1406, 627), (1555, 6, 2080, 564),
             # Dorsal, lateral and transverse sections of the carapace.
             (24, 5, 486, 505), (518, 144, 1016, 391), (1041, 98, 1523, 400),
             (49, 512, 460, 1022), (669, 512, 843, 1019), (1030, 518, 1524, 1012),
             # Continuous material for the flanks, digits and joint membranes.
             (1070, 598, 1430, 766), (140, 90, 354, 412), (714, 599, 787, 900)]
    atlas = Image.new('RGBA', (3*TILE, 4*TILE))
    for i, box in enumerate(views):
        src = (head if i < 3 else body).crop(box)
        atlas.paste(src.resize((TILE, TILE), Image.Resampling.LANCZOS), (i%3*TILE, i//3*TILE))
    atlas.save(OUT/'centipede.webp', quality=92, method=6, exact=True)


def face_field(x, y, z):
    # Half-width in the frontal plate and two depths in the profile. The
    # wrinkled cheek falls inward behind the malar bone and pincer socket.
    sections = np.array([
        (.001,.024,.52,.58), (.027,.172,.35,.713), (.08,.259,.265,.812),
        (.16,.33,.193,.885), (.26,.372,.152,.943), (.34,.383,.133,.962),
        (.412,.392,.121,.965), (.482,.395,.19,.955), (.552,.389,.163,.924),
        (.62,.366,.156,.871), (.69,.324,.157,.782), (.751,.302,.127,.680),
        (.805,.278,.121,.554), (.85,.253,.132,.466), (.91,.219,.12,.367),
        (.966,.144,.147,.305), (.995,.035,.188,.24)])
    width, front, back = [np.interp(y, sections[:,0], col) for col in sections.T[1:]]
    u = abs(x-.5)

    def fold(cx, cy, rx, ry):
        return np.exp(-((u-cx)/rx)**2-((y-cy)/ry)**2)

    # A hooked nose confined to the midline and the paired alae, deep-set
    # eyes, an overhanging brow and the folded tissue beside the mouth.
    relief = .058*fold(.17,.482,.10,.048) - .060*fold(.154,.463-.26*u,.118,.048)
    relief -= .079*fold(.023,.551,.049,.124) + .151*fold(.006,.658,.062,.062)
    relief -= .066*fold(.073,.652,.036,.039) + .057*fold(.232,.57,.095,.063)
    relief += .043*fold(.233,.682,.065,.066) + .043*fold(.137,.547+1.44*u,.040,.057)
    r = .5*(back-front)
    mid = .5*(back+front)
    field = .14*(1-(u/width)**2-((z-mid-relief*np.clip((mid-z)/r,0,1))/r)**2)
    field = np.where((y>.001)&(y<.995),field,-1.)
    # Folded ears and stacked chitin fins along the temples follow the
    # skull silhouette without widening the whole face to ear width.
    def union(other):
        return np.maximum(field,other)+.012*np.maximum(0,1-abs(field-other)/.048)**2
    ear = .056*(1-((u-.389+.135*(y-.52))/.075)**2-((y-.562)/.155)**2-((z-.592)/.127)**2)
    field = union(ear)
    for i in range(4):
        height = .313+.084*i+.18*(z-.56)
        fin = .066*(1-((u-.36+.027*i+.8*(z-.58)**2)/.12)**2
                    -((y-height)/.086)**2-((z-.638)/.295)**2)
        field = union(fin)
    return field


if __name__ == '__main__':
    if len(sys.argv)>1:
        pack(sys.argv[1:])
    atlas = Image.open(OUT/'centipede.webp').convert('RGBA')
    head = surface(atlas, 'centipede', 0, (1.145, 1.41, 1.11), field_fn=face_field)
    (OUT/'centipede.json').write_text(json.dumps(head,separators=(',',':'))+'\n')
    print(len(head['data'])//8, 'skull samples')
