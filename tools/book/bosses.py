"""The ornaments of the four bosses, made of the same wood as sets.py.

  chimera    a ram's horn, the lion and the serpent
  centipede  the animal itself, and the hands that it walks on
  cyclops    his one eye, and his tusks
  grizzly    its paws, and the bones of its meals

Each has a whole family for its page in the encyclopedia, and a small piece for
the ends of its bar."""
import math
import numpy as np
from ornament import Plate, flower, leaf, scroll

from sets import TAU, both, corners, framed, mirrored, star, turned, wave


def horn(p, x, y, r, start, way, thick, turns=1.25, ridges=15):
    """It winds inwards from its thick root, with rings across it."""
    n, points, widths = 90, [], []
    for i in range(n + 1):
        t = i / n
        a, rr = start + way * t * turns * TAU, r * (1 - t * .82)
        points.append((x + math.cos(a) * rr, y + math.sin(a) * rr))
        widths.append(thick * (1 - .86 * t))
    p.stroke(points, [w + thick * .36 for w in widths], 0)
    p.stroke(points, widths)
    for k in range(1, ridges):
        i = round(n * (k / ridges) ** 1.15 * .8)
        (x0, y0), (x1, y1) = points[i], points[i + 1]
        a, half = math.atan2(y1 - y0, x1 - x0) + math.pi / 2 + way * .35, widths[i] * .5
        p.stroke([(x0 - math.cos(a) * half * .55, y0 - math.sin(a) * half * .55), (x0 + math.cos(a) * half, y0 + math.sin(a) * half)], [thick * .09] * 2, 0)


def lion(p, x, y, r):
    for ring, (far, long, wide, n) in enumerate(((.5, .52, .3, 16), (.38, .42, .24, 14))):
        if ring:
            p.disc(x, y, r * .74, 0)
        for i in range(n):
            a = (i + .5 * ring) * TAU / n
            leaf(p, x + math.cos(a) * r * far, y + math.sin(a) * r * far, a, r * long, r * wide, .5 if math.cos(a) > 0 else -.5, veins=False)
    p.disc(x, y, r * .5, 0)
    for s in (-1, 1):
        p.disc(x + s * r * .34, y - r * .32, r * .12)
    face = [(0, -.42), (.26, -.38), (.38, -.12), (.27, .12), (.2, .36), (0, .44)]
    p.shape([(x + u * r, y + v * r) for u, v in face + [(-u, v) for u, v in face[::-1]]])
    for s in (-1, 1):
        p.stroke([(x + s * r * .1, y - r * .1), (x + s * r * .25, y - r * .17)], [r * .07] * 2, 0)
        p.stroke([(x, y + r * .2), (x + s * r * .07, y + r * .29), (x + s * r * .16, y + r * .25)], [r * .04] * 3, 0)
    p.shape([(x - r * .11, y + r * .06), (x + r * .11, y + r * .06), (x, y + r * .2)], 0)


def serpent(p, points, thick, tongue=True):
    """It ends in its head."""
    n = len(points)
    widths = [thick * (.22 + .78 * min(1, 1.7 * i / n)) for i in range(n)]
    p.stroke(points, [w + thick * .5 for w in widths], 0)
    p.stroke(points, widths)
    for i in range(round(n * .25), n - 5, 4):
        p.disc(*points[i], widths[i] * .17, 0)
    (x0, y0), (x, y) = points[-4], points[-1]
    a = math.atan2(y - y0, x - x0)
    head = [(-.5, .4), (.1, .78), (.8, .6), (1.5, .26), (1.55, 0)]
    p.shape(turned([(u * thick, v * thick) for u, v in head + [(u, -v) for u, v in head[::-1]]], x, y, a))
    for s in (-1, 1):
        p.disc(*turned([(thick * .55, s * thick * .34)], x, y, a)[0], thick * .14, 0)
        if tongue:
            p.stroke(turned([(thick * 1.5, 0), (thick * 2.1, 0), (thick * 2.6, s * thick * .32)], x, y, a), [thick * .15, thick * .15, thick * .08])


def centipede(p, points, thick, legs=1.5, head=True):
    """Rings of armour with a pair of legs to each. It ends in its head, and
    begins with a fork."""
    along = np.array(points)
    far = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(along, axis=0).T))])
    count = max(3, round(far[-1] / (thick * .78)))
    at = lambda d: (float(np.interp(d, far, along[:, 0])), float(np.interp(d, far, along[:, 1])))
    for k in range(count + 1):
        d = far[-1] * k / count
        x, y = at(d)
        x1, y1 = at(min(far[-1], d + 1))
        x0, y0 = at(max(0, d - 1))
        a, wide = math.atan2(y1 - y0, x1 - x0), thick * (.72 + .28 * min(1, 4 * k / count))
        if k < count:
            for s in (-1, 1):
                knee, foot = (thick * .22, s * thick * (.5 + legs * .42)), (-thick * .22, s * thick * (.5 + legs * .8))
                p.stroke(turned([(0, s * wide * .3), knee, foot], x, y, a), [thick * .2, thick * .15, thick * .06])
        ring = [(thick * .36, 0), (thick * .3, wide * .4), (thick * .02, wide * .54), (-thick * .36, wide * .42), (-thick * .24, 0)]
        p.shape(turned([(u * 1.22, v * 1.1) for u, v in ring + [(u, -v) for u, v in ring[::-1]]], x, y, a), 0)
        p.shape(turned(ring + [(u, -v) for u, v in ring[::-1]], x, y, a))
        if k == 0:
            for s in (-1, 1):
                p.stroke(turned([(-thick * .2, s * thick * .2), (-thick * .9, s * thick * .5), (-thick * 1.6, s * thick * .36)], x, y, a), [thick * .22, thick * .16, thick * .05])
    if head:
        x, y = at(far[-1])
        p.disc(*turned([(thick * .62, 0)], x, y, a)[0], thick * .5)
        for s in (-1, 1):
            p.disc(*turned([(thick * .72, s * thick * .22)], x, y, a)[0], thick * .09, 0)
            jaw = [(thick * (.8 + .95 * math.sin(t)), s * thick * (.12 + .62 * math.sin(t) * (1 - t / 2.2) + .42 * math.sin(t * 2) * .6)) for t in np.linspace(0, math.pi * .5, 9)]
            p.stroke(turned(jaw, x, y, a), list(np.linspace(thick * .26, thick * .07, 9)))


def hand(p, x, y, angle, size, thumb=1):
    """From the wrist, with its fingers spread."""
    at = lambda *points: turned([(u * size, v * size * thumb) for u, v in points], x, y, angle)
    p.stroke(at((0, 0), (.2, 0)), [size * .2, size * .22])
    p.shape(at((.14, -.1), (.3, -.2), (.55, -.2), (.57, .15), (.4, .2), (.14, .1)))
    for v, a, long, wide in ((-.16, -.3, .33, .085), (-.055, -.1, .42, .095), (.045, .06, .41, .095), (.13, .24, .34, .09)):
        bend = [(.52 + math.cos(a) * t * long, v + math.sin(a) * t * long) for t in (0, .5, 1)]
        p.stroke(at(*bend), [size * wide] * 2 + [size * wide * .7])
    p.stroke(at((.3, .1), (.42, .3), (.6, .38)), [size * .14, size * .11, size * .07])


def eye(p, x, y, w, h, lashes=9):
    lid = lambda k: [(x + w / 2 * k * u, y - s * h / 2 * k * (1 - u * u)) for s, us in ((1, np.linspace(-1, 1, 24)), (-1, np.linspace(1, -1, 24))) for u in us]
    for i in range(lashes):
        u = (i + .5) / lashes * 1.7 - .85
        for s in (-1, 1):
            x0, y0 = x + w / 2 * u, y - s * h / 2 * (1 - u * u) - s * h * .1
            a = math.atan2(-s * h * .62, u * w * .42)
            p.stroke([(x0, y0), (x0 + math.cos(a) * h * .3, y0 + math.sin(a) * h * .3)], [h * .09, h * .03])
    p.shape(lid(1))
    p.shape(lid(.8), 0)
    p.disc(x, y, h * .32)
    p.disc(x, y, h * .16, 0)
    p.disc(x + h * .08, y - h * .09, h * .055)


def tusk(p, x, y, angle, length, thick, bend):
    a, points = angle, []
    for i in range(25):
        points.append((x, y))
        x, y, a = x + math.cos(a) * length / 24, y + math.sin(a) * length / 24, a + bend / 24
    p.stroke(points, [thick * (1 - .93 * (i / 24) ** 1.3) for i in range(25)])
    for i in (2, 4):
        b = angle + bend * i / 24 + math.pi / 2
        p.stroke([(points[i][0] + s * math.cos(b) * thick * .6, points[i][1] + s * math.sin(b) * thick * .6) for s in (-1, 1)], [thick * .11] * 2, 0)


def paw(p, x, y, angle, size):
    at = lambda u, v: turned([(u * size, v * size)], x, y, angle)[0]
    pad = [(-.3, 0), (-.34, .2), (-.2, .36), (.02, .32), (.12, .16), (.16, 0)]
    p.shape([at(*q) for q in pad + [(u, -v) for u, v in pad[::-1]]])
    for u, v in ((-.2, .21), (-.2, -.21), (-.08, .17), (-.08, -.17), (-.14, 0)):
        p.disc(*at(u, v), size * .15)
    for i, (u, v) in enumerate(((.1, -.41), (.27, -.22), (.33, 0), (.27, .22), (.1, .41))):
        p.disc(*at(u, v), size * .095)
        a = (i - 2) * .2
        base, tip = (u + .12 * math.cos(a), v + .12 * math.sin(a)), (u + .36 * math.cos(a), v + .36 * math.sin(a) * .8)
        side = (math.sin(a) * .05, math.cos(a) * .05)
        p.shape([at(base[0] - side[0], base[1] + side[1]), at(*tip), at(base[0] + side[0], base[1] - side[1])])


def bone(p, x, y, angle, length, thick):
    ends = turned([(-length / 2, 0), (length / 2, 0)], x, y, angle)
    p.stroke(ends, [thick * 2.0] * 2, 0)
    p.stroke(ends, [thick] * 2)
    for u in (-1, 1):
        for v in (-1, 1):
            p.disc(*turned([(u * length / 2 * 1.02, v * thick * .5)], x, y, angle)[0], thick * .66)


def slashes(p, x, y, angle, length, thick, apart):
    for k in (-1, 0, 1):
        line = [(t * length * (1 - .18 * abs(k)), k * apart + length * .08 * t * t) for t in np.linspace(-.5, .5, 13)]
        p.stroke(turned(line, x, y, angle), [thick * math.sin(math.pi * (.06 + .88 * i / 12)) for i in range(13)])


def coil(x, y, r, turns, start, way, out=1.0, n=110):
    return [(x + math.cos(start + way * t * turns * TAU) * r * (1 - .78 * t) * out, y + math.sin(start + way * t * turns * TAU) * r * (1 - .78 * t)) for t in np.linspace(1, 0, n)]


# ---- The Motley Chimera
def chimera_band(w, h):
    half, c = Plate(w / 2, h), h / 2
    serpent(half, wave(h * 1.05, w / 2 - h * 1.62, c, h * .24, 1.5, 90)[::-1], h * .13)
    horn(half, w / 2 - h * .5, c + h * .04, h * .34, -math.pi * .8, 1, h * .2)
    return mirrored(half, w, h, lambda p: lion(p, w / 2, c, h * .43))


def chimera_tail(w, h):
    half = Plate(w / 2, h)
    horn(half, w * .17, h * .36, h * .29, math.pi * 1.05, 1, h * .2)
    serpent(half, [(w * (.1 + .33 * t), h * (.78 - .1 * math.sin(t * 7.2) - .22 * t)) for t in np.linspace(0, 1, 90)], h * .09)
    clear, p = Plate(w, h), Plate(w, h)
    clear.disc(w / 2, h * .44, h * .44)
    lion(p, w / 2, h * .44, h * .42)
    leaf(p, w / 2, h * .88, math.pi / 2, h * .12, h * .1, 0)
    return np.maximum(both(half) * (1 - clear.mask()), p.mask())


def chimera_block(size):
    def draw(p, s):
        for x, y, a in corners(s):
            left, top = x < s / 2, y < s / 2
            horn(p, s * (.25 if left else .75), s * (.25 if top else .75), s * .165, a + math.pi * .75 * (1 if left == top else -1), 1 if left == top else -1, s * .1, 1.15, 12)
        for a in range(4):
            leaf(p, s / 2, s / 2, a * math.pi / 2, s * .44, s * .11, 0)
    return framed(size, draw)


def chimera_piece(p, w, h, c):
    horn(p, w * .42, c + h * .02, h * .38, -.5, -1, h * .26, 1.1, 11)
    p.stroke([(w * .99, c), (w * .74, c - h * .12)], [h * .16, h * .24])


# ---- The Contankerous Centipede
def centipede_band(w, h):
    half, c = Plate(w / 2, h), h / 2
    centipede(half, wave(w / 2 - h * .7, h * 1.0, c, h * .11, 1.5, 160), h * .25, 1.15)
    def middle(p):
        for a in range(6):
            hand(p, w / 2 + math.cos(a * TAU / 6 + .52) * h * .07, c + math.sin(a * TAU / 6 + .52) * h * .07, a * TAU / 6 + .52, h * .36)
    return mirrored(half, w, h, middle)


def centipede_tail(w, h):
    half = Plate(w / 2, h)
    line = [(w * (.13 + .285 * t), h * (.66 - .5 * math.sin(math.pi * min(1, t * .95)) ** .8 + .16 * t)) for t in np.linspace(0, 1, 120)]
    centipede(half, line, h * .125, 1.35)
    p = Plate(w, h)
    hand(p, w / 2, h * .36, math.pi / 2, h * .62)
    for s in (-1, 1):
        leaf(p, w / 2, h * .36, -math.pi / 2 + s * .7, h * .3, h * .13, s * .6)
    p.disc(w / 2, h * .36, h * .07)
    return np.maximum(both(half), p.mask())


def centipede_block(size):
    def draw(p, s):
        ring = [(s / 2 + math.cos(a) * s * .31, s / 2 + math.sin(a) * s * .31) for a in np.linspace(-1.1, TAU - 2.0, 160)]
        centipede(p, ring, s * .1, 1.1)
        for x, y, a in corners(s):
            hand(p, s / 2 + math.cos(a) * s * .44, s / 2 + math.sin(a) * s * .44, a, s * .2)
    return framed(size, draw)


def centipede_piece(p, w, h, c):
    centipede(p, [(w * 1.02, c), (w * .5, c)], h * .3, 1.1)


# ---- The Mistaken Cyclops
def cyclops_band(w, h):
    half, c = Plate(w / 2, h), h / 2
    for k in range(3):
        x = h * .95 + (w / 2 - h * .9) * (k + .5) / 3
        for s in (-1, 1):
            tusk(half, x + s * h * .1, c + h * .3, -math.pi / 2 + s * 1.3, h * .74, h * .17, -s * 1.9)
        if k % 2:
            flower(half, x, c - h * .02, h * .15, 6)
        else:
            eye(half, x, c - h * .04, h * .62, h * .36, 7)
    return mirrored(half, w, h, lambda p: eye(p, w / 2, c, h * .98, h * .56, 9))


def cyclops_tail(w, h):
    half = Plate(w / 2, h)
    for x, y, r, a, t in ((.66, .3, .16, math.pi, 1), (.87, .22, .1, math.pi, -1)):
        scroll(half, x * w / 2, y * h, r * h, a, t, h * .042, 1.25)
    tusk(half, w * .05, h * .84, .05, h * .86, h * .12, -1.5)
    p = Plate(w, h)
    eye(p, w / 2, h * .34, h * .8, h * .36, 9)
    # It weeps.
    for y, r in ((.8, .045), (.95, .032)):
        p.disc(w / 2, h * y, h * r)
        p.shape([(w / 2 - h * r * .9, h * y - h * r * .3), (w / 2, h * y - h * r * 2.4), (w / 2 + h * r * .9, h * y - h * r * .3)])
    return np.maximum(both(half), p.mask())


def cyclops_block(size):
    def draw(p, s):
        for x, y, a in corners(s):
            eye(p, s / 2 + (x - s / 2) * .98, s / 2 + (y - s / 2) * 1.02, s * .29, s * .17, 7)
        for side in (-1, 1):
            star(p, s / 2 + side * s * .36, s / 2, s * .07, 4)
            for up in (-1, 1):
                tusk(p, s / 2 + side * s * .02, s / 2 + up * s * .2, up * math.pi / 2, s * .25, s * .05, -side * up * .9)
    return framed(size, draw)


def cyclops_piece(p, w, h, c):
    eye(p, w * .5, c, w * .8, h * .52, 7)
    p.stroke([(w * .99, c), (w * .88, c)], [h * .1] * 2)


# ---- The Hungry Bear
def grizzly_band(w, h):
    half, c = Plate(w / 2, h), h / 2
    # It walks outwards from the middle.
    for k in range(4):
        x = h * .88 + (w / 2 - h * .8) * (k + .5) / 4
        paw(half, x - h * .1, c + (-1 if k % 2 else 1) * h * .14, .1 * (-1 if k % 2 else 1), h * .56)
        bone(half, x + h * .02, c + (1 if k % 2 else -1) * h * .33, .12 if k % 2 else -.12, h * .44, h * .075)
    return mirrored(half, w, h, lambda p: paw(p, w / 2, c + h * .09, -math.pi / 2, h * .76))


def grizzly_tail(w, h):
    half = Plate(w / 2, h)
    slashes(half, w * .215, h * .46, math.pi * .5 - .42, h * .56, h * .06, h * .1)
    scroll(half, w * .36, h * .3, h * .15, math.pi, 1, h * .04, 1.25)
    leaf(half, w * .415, h * .24, 0, w * .08, h * .12, .2)
    p = Plate(w, h)
    for s in (-1, 1):
        bone(p, w / 2, h * .83, s * .26, h * .72, h * .06)
    clear = Plate(w, h)
    clear.disc(w / 2, h * .4, h * .31)
    top = Plate(w, h)
    paw(top, w / 2, h * .46, -math.pi / 2, h * .62)
    return np.maximum(np.maximum(both(half), p.mask()) * (1 - clear.mask()), top.mask())


def grizzly_block(size):
    def draw(p, s):
        for x, y, a in corners(s):
            paw(p, s / 2 + math.cos(a) * s * .33, s / 2 + math.sin(a) * s * .33, a, s * .28)
        for a in range(4):
            b = a * math.pi / 2
            bone(p, s / 2 + math.cos(b) * s * .38, s / 2 + math.sin(b) * s * .38, b, s * .14, s * .035)
    return framed(size, draw)


def grizzly_piece(p, w, h, c):
    paw(p, w * .55, c, math.pi, h * .9)
    p.stroke([(w * .99, c), (w * .8, c)], [h * .1] * 2)


names = ("chimera", "centipede", "cyclops", "grizzly")
made = globals()
bands, tails, blocks, pieces = ({name: made[f"{name}_{part}"] for name in names} for part in ("band", "tail", "block", "piece"))
