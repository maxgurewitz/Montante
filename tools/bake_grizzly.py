"""Compose the Keening Grizzly's study plate from the plates of the other beasts,
and carve its skull with the same sculptor as the Chimera's lion.

Row 0 holds the head from the front, the side and the back. The six tiles below
it are hides: shaggy coat, bare ribs, short coat; paw, leather, scabbed skin.
The bottom row is spare. Requires Pillow and numpy.
"""
import base64
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

import bake_creatures as bake

SRC = Path(__file__).resolve().parents[1] / "src"
T = bake.TILE
rng = np.random.default_rng(1847)
yy, xx = np.mgrid[0:T, 0:T].astype(float)


def tile(name, row, col, size=T):
    return np.asarray(Image.open(SRC / name).convert("RGBA").crop((col*size, row*size, (col+1)*size, (row+1)*size))).astype(float) / 255


def smooth(x, a, b):
    t = np.clip((x-a)/(b-a), 0, 1)
    return t*t*(3-2*t)


def blur(a, r):
    return np.asarray(Image.fromarray((np.clip(a, 0, 1)*255).astype("uint8")).filter(ImageFilter.GaussianBlur(r))).astype(float)/255


def luma(rgb):
    return rgb @ np.array([.3, .59, .11])


def ramp(value, stops):
    at = [s[0] for s in stops]
    return np.stack([np.interp(value, at, [s[1][k]/255 for s in stops]) for k in range(3)], axis=-1)


# A grizzled coat: umber at the roots, ginger along the hair, pale at the tips.
COAT = [(0, (15, 9, 7)), (.18, (45, 27, 18)), (.40, (86, 53, 33)), (.62, (126, 85, 55)), (.82, (174, 137, 100)), (1, (212, 188, 156))]


def spread(value, lo=3, hi=97):
    a, b = np.percentile(value, [lo, hi])
    return np.clip((value-a)/(b-a), 0, 1)


def noise(cells, seed):
    g = np.random.default_rng(seed).random((cells, cells))
    return np.asarray(Image.fromarray((g*255).astype("uint8")).resize((T, T), Image.Resampling.BICUBIC)).astype(float)/255


def blob(cx, cy, rx, ry, power=2):
    return np.abs((xx-cx)/rx)**power + np.abs((yy-cy)/ry)**power


def over(base, top, alpha):
    return base*(1-alpha[..., None]) + top*alpha[..., None]


def warp(img, fx, fy):
    x, y = np.clip(fx, 0, T-1.001), np.clip(fy, 0, T-1.001)
    i, j = x.astype(int), y.astype(int)
    u, w = (x-i)[..., None], (y-j)[..., None]
    return (img[j, i]*(1-u)+img[j, i+1]*u)*(1-w) + (img[j+1, i]*(1-u)+img[j+1, i+1]*u)*w


def stamp(base, src, cx, cy, sx, sy, scale, rx, ry, tone, flip=False, power=2.4, soft=.35):
    """Lay an oval piece of another study over this one."""
    k = -1 if flip else 1
    piece = warp(src, sx+k*(xx-cx)/scale, sy+(yy-cy)/scale)
    alpha = 1-smooth(blob(cx, cy, rx, ry, power), 1-soft, 1)
    return over(base, tone(piece[..., :3]), alpha*piece[..., 3])


def fur(view):
    """The lion's mane grows away from the face, which suits any beast."""
    v = view[..., :3]
    # Bleed the hair outward so that no hole is left behind the outline.
    solid = v.copy(); a = (view[..., 3] > .9).astype(float)
    acc, w = solid*a[..., None], a.copy()
    for r in (2, 5, 11, 23):
        sa = np.stack([blur(solid[..., k]*a, r) for k in range(3)], -1); sw = blur(a, r)
        fill = sa/np.maximum(sw, .004)[..., None]
        acc = np.where((w > .5)[..., None], acc, fill); w = np.maximum(w, (sw > .02)*1.)
    value = luma(acc)
    fine = value-blur(value, 7)
    value = spread(blur(value, 7), 5, 95)*.36 + .17 + fine*3.0 + .13*(noise(9, 4)-.5)
    return ramp(np.clip(value, 0, 1), COAT)


def skin(rgb, warm=1.0):
    """Paler and pinker than the lion, as if somebody lived under it."""
    value = luma(rgb)
    contrast = value-blur(value, 9)
    value = np.clip(blur(value, 9)*.92+.13+contrast*1.35, 0, 1)
    return ramp(value, [(0, (22, 10, 9)), (.2, (72, 41, 31)), (.42, (134, 86, 64)), (.62, (180, 130, 102)), (.85, (216, 176, 146)), (1, (236, 210, 186))])*np.array([1, warm, warm])


def ragged(outline, hair, seed):
    """Break an outline into the ends of locks."""
    fringe = (luma(hair)-blur(luma(hair), 5))*1.3 + .10*(noise(46, seed)-.5) + .10*(noise(17, seed+1)-.5)
    return smooth(1-outline+fringe*.9, -.035, .035)


def stroke(points, width, softness=1.2):
    im = Image.new("L", (T*4, T*4), 0)
    ImageDraw.Draw(im).line([(x*4, y*4) for x, y in points], fill=255, width=int(width*4), joint="curve")
    return np.asarray(im.resize((T, T), Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(softness))).astype(float)/255


def nose_tone(rgb):
    value = luma(rgb)
    return ramp(np.clip(value*1.25, 0, 1), [(0, (4, 3, 3)), (.25, (24, 17, 17)), (.6, (72, 56, 54)), (1, (178, 164, 160))])


def ear_tone(piece, hair):
    """Short fur on the ear, and the coat wherever the other ear was smaller."""
    value = luma(piece[..., :3])
    solid = ramp(np.clip(smooth(value, .02, .62)*.66+.05, 0, 1), COAT)
    return over(SHORT*.92, solid, smooth(blur(piece[..., 3], 3), .80, .97))


def head():
    lion = [tile("chimera-study.webp", 0, k) for k in range(3)]
    hyena = [tile("creatures/hyena.webp", 0, k) for k in range(3)]
    plates = []

    # ---- From the front
    face, hair = lion[0], fur(lion[0])
    rgb = hair.copy()
    mask = 1-smooth(blob(145, 124, 73, 76, 2.4)+1.1*(luma(hair)-.25)+.35*(noise(29, 3)-.5), .66, 1.10)
    muzzle = 1-smooth(blob(146, 190, 56, 58, 2.6)+.25*(luma(hair)-.3), .78, 1.08)
    flesh = skin(face[..., :3])
    # Fur creeps down the temples and up the jaw.
    rgb = over(rgb, flesh, np.maximum(mask, muzzle)*face[..., 3])
    rgb = stamp(rgb, hyena[0], 146, 141, 144, 146, .86, 32, 23, nose_tone, power=2.6)
    rgb = tears(rgb, [(112, 116), (180, 116)], 74)
    for shift in (0, 13):
        cut = stroke([(98+shift, 46), (103+shift, 78), (109+shift, 104), (112+shift, 128), (110+shift, 158)], 1.7, .8)
        rgb = over(rgb, np.array([.36, .055, .045])*np.ones_like(rgb), np.clip(cut*1.1, 0, .92))
        rgb = over(rgb, np.array([.78, .50, .43])*np.ones_like(rgb), np.roll(cut, 2, 1)*.34)
    outline = np.minimum(blob(144, 158, 124, 122, 2.5), blob(144, 212, 104, 74, 2.4))
    alpha = ragged(outline, hair, 11)
    for s, cx in ((1, 56), (-1, 232)):
        ear = 1-smooth(blob(cx, 40, 35, 38, 2.2), .86, 1.02)
        piece = warp(hyena[0], 44+(xx-cx)*s*1.03, 47+(yy-40)*1.05)
        front = ear_tone(piece, hair)
        inside = 1-smooth(blob(cx+3*s, 45, 20, 25, 2.2), .55, 1.05)
        front = over(front, ramp(luma(piece[..., :3]), [(0, (12, 7, 6)), (.4, (58, 34, 27)), (1, (138, 96, 76))]), inside*.92)
        # The roots of the ear disappear into the crown.
        ear = ear*(1-smooth(yy, 60, 80)*smooth(np.abs(xx-144), 100, 80))
        rgb = over(rgb, front, ear)
        alpha = np.maximum(alpha, ear)
    alpha = np.where(blob(144, 150, 80, 90) < 1, 1, alpha)
    plates.append((rgb, alpha))

    # ---- From the side, facing left
    face, hair = lion[1], fur(lion[1])
    rgb = hair.copy()
    limit = 98+.10*(yy-100)-22*smooth(yy, 120, 185)+14*(noise(23, 7)-.5)
    mask = (1-smooth(xx+60*(luma(hair)-.25), limit-22, limit+12))*smooth(yy+40*(luma(hair)-.25), 50, 84)*(1-smooth(yy, 232, 250))
    rgb = over(rgb, skin(face[..., :3]), mask*face[..., 3])
    rgb = stamp(rgb, hyena[1], 19, 137, 19, 141, .92, 24, 20, nose_tone, power=2.6)
    rgb = tears(rgb, [(64, 116)], 66)
    crown = np.minimum(blob(150, 150, 122, 113, 2.4), blob(170, 205, 88, 82, 2.4))
    profile = smooth(face[..., 3], .4, .7)
    front = np.where(xx < 118, 1., 0)
    alpha = np.maximum(ragged(crown, hair, 23)*smooth(xx, 60, 92), profile*front*smooth(yy, 40, 52))
    alpha = np.where((blob(40, 141, 30, 24) < 1) & (profile > .1), 1, alpha)
    # The mouth of the study hangs open. The modelled jaw fills it.
    ear = 1-smooth(blob(150, 40, 24, 38, 2.2), .86, 1.02)
    piece = warp(hyena[1], 152+(xx-150)*1.35, 40+(yy-40)*1.05)
    tone = ear_tone(piece, hair)
    tone = over(tone, tone*.42, (1-smooth(blob(144, 45, 13, 24, 2.2), .5, 1.05))*.9)
    ear = ear*(1-smooth(yy, 60, 80))
    rgb = over(rgb, tone, ear); alpha = np.maximum(alpha, ear)
    plates.append((rgb, alpha))

    # ---- From behind
    hair = fur(lion[2])
    rgb = hair.copy()
    alpha = ragged(np.minimum(blob(144, 158, 124, 122, 2.5), blob(144, 212, 104, 74, 2.4)), hair, 31)
    for cx in (56, 232):
        ear = (1-smooth(blob(cx, 40, 35, 38, 2.2), .86, 1.02))*(1-smooth(yy, 60, 80)*smooth(np.abs(xx-144), 100, 80))
        rgb = over(rgb, ear_tone(warp(hyena[2], 45+(xx-56 if cx == 56 else 232-xx)*1.03, 46+(yy-40)*1.05), hair), ear)
        alpha = np.maximum(alpha, ear)
    plates.append((rgb, alpha))
    return plates


SHORT = None


def tears(rgb, eyes, length):
    """Salt and wet skin where it has wept for a long time."""
    for x, y in eyes:
        for lane, w, s in ((-9, 3.0, .0), (4, 3.8, .9), (13, 2.2, 1.7)):
            path = [(x+lane+2.2*np.sin(k/4+s), y+k) for k in range(0, int(length*(1-.03*abs(lane))), 4)]
            wet = stroke(path, w, 1.5)
            rgb = over(rgb, rgb*np.array([.44, .34, .33]), np.clip(wet*1.05, 0, .92))
            rgb = over(rgb, np.ones_like(rgb)*np.array([.86, .78, .70]), np.roll(wet, 2, 1)**2*.34)
    return rgb


def hides():
    half = 256
    big = lambda name, row, col, size: np.asarray(Image.open(SRC/name).convert("RGB").crop((col*size, row*size, (col+1)*size, (row+1)*size)).resize((T, T), Image.Resampling.LANCZOS)).astype(float)/255
    shaggy, ribs = big("chimera-hide.webp", 0, 0, half), big("chimera-hide.webp", 0, 1, half)
    short, paws, leather = big("chimera-lion-coat.webp", 0, 0, 384), big("chimera-lion-coat.webp", 1, 0, 384), big("chimera-lion-coat.webp", 1, 1, 384)
    coat = ramp(np.clip(spread(luma(shaggy))*.86+.02, 0, 1), COAT)
    # Starved skin over the ribs: grey pink, with bruises in the hollows.
    value = spread(luma(ribs), 1, 99)
    bare = ramp(value, [(0, (48, 24, 24)), (.3, (112, 66, 60)), (.6, (164, 114, 100)), (1, (212, 170, 150))])
    bare = over(bare, bare*np.array([.70, .60, .72]), .55*smooth(noise(5, 71), .45, .75))
    brushed = ramp(np.clip(spread(luma(short))*.56+.06, 0, 1), COAT)
    toes = ramp(np.clip(spread(luma(paws))*.46+.03, 0, 1), COAT)
    pads = leather*np.array([.62, .58, .60])
    scab = over(bare, ramp(value, [(0, (24, 8, 7)), (.6, (96, 30, 25)), (1, (158, 72, 58))]), smooth(noise(9, 91)+.9*(value-.5), .55, .95)*.8)
    return [[coat, bare, brushed], [toes, pads, scab]]


def bleed(rgb, alpha):
    """Carry the colours past the outline, where another view may still look."""
    out, w = rgb*alpha[..., None], alpha.copy()
    for r in (1, 3, 8, 20):
        sw = blur(alpha, r); sa = np.stack([blur(rgb[..., k]*alpha, r) for k in range(3)], -1)/np.maximum(sw, .004)[..., None]
        out = np.where((w > .5)[..., None], out, sa); w = np.maximum(w, (sw > .02)*1.)
    return np.where((alpha > .95)[..., None], rgb, out)


def compose():
    global SHORT
    SHORT = hides()[0][2]
    sheet = np.zeros((T*4, T*3, 4))
    for col, (rgb, alpha) in enumerate(head()):
        sheet[:T, col*T:(col+1)*T, :3] = bleed(rgb, alpha)
        sheet[:T, col*T:(col+1)*T, 3] = alpha
    for r, row in enumerate(hides()):
        for c, rgb in enumerate(row):
            sheet[(r+1)*T:(r+2)*T, c*T:(c+1)*T, :3] = rgb
            sheet[(r+1)*T:(r+2)*T, c*T:(c+1)*T, 3] = 1
    return Image.fromarray((np.clip(sheet, 0, 1)*255).round().astype("uint8"), "RGBA")


if __name__ == "__main__":
    atlas = compose()
    atlas.save(SRC / "grizzly-study.webp", quality=92, method=6, exact=True)
    atlas = Image.open(SRC / "grizzly-study.webp").convert("RGBA")
    part = bake.surface(atlas, -1, 0, (1.15, 1.13, 1.12))
    (SRC / "grizzly-study.json").write_text(json.dumps(part, separators=(",", ":"))+"\n")
    print(len(base64.b64decode(part["data"]))//6, "samples")
