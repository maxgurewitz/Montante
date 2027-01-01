"""The engraved title page: an arch with the fighter and the Cyclops in its
niches, and the other bosses on top. `tall` is for a phone held upright."""
import math
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from burin import CAST, engrave_figure
from engrave import engrave, grid, inflate, light, smooth
from ornament import FINE, Plate, flower, leaf, scroll

S = 2  # engraved this much larger than it is kept


class Relief:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.z = np.zeros((h * S, w * S), np.float32)
        self.bright = None
        self.blank = np.zeros_like(self.z)
        self.y, self.x = grid(h * S, w * S)
        self.x /= S
        self.y /= S
        self.figures = []

    def cut(self, x0, y0, x1, y1):
        a = [max(0, round(v * S)) for v in (y0, y1, x0, x1)]
        return np.s_[a[0]:a[1], a[2]:a[3]]

    # A flat block with chamfered edges, standing at height z.
    def box(self, x0, y0, x1, y1, z, chamfer=3, over=True):
        at = self.cut(x0, y0, x1, y1)
        x, y = self.x[at], self.y[at]
        edge = np.minimum.reduce([x - x0, x1 - x, y - y0, y1 - y])
        new = z * S + np.minimum(edge - chamfer, 0) * S * 1.1
        self.z[at] = new if over else np.maximum(self.z[at], new)

    def frame(self, x0, y0, x1, y1, z, width, deep=5):
        """A moulded frame with a sunken panel."""
        at = self.cut(x0, y0, x1, y1)
        x, y = self.x[at], self.y[at]
        edge = np.minimum.reduce([x - x0, x1 - x, y - y0, y1 - y])
        t = np.clip(edge / width, 0, 1)
        self.z[at] = (z + np.where(edge < width, np.sin(np.pi * t) * width * .55, -deep)) * S

    def moulding(self, x0, x1, y0, steps, z):
        """Courses from the top down: (height, how far out, form)."""
        for high, out, form in steps:
            at = self.cut(x0 - out, y0, x1 + out, y0 + high)
            t = (self.y[at] - y0) / high
            bulge = {"flat": 0 * t, "round": np.sqrt(np.clip(1 - (2 * t - 1) ** 2, 0, 1)) * high * .5,
                     "ogee": (.5 - t) * high * .9 + np.sin(2 * np.pi * t) * high * .16, "cove": -np.sin(np.pi * t) * high * .42}[form]
            self.z[at] = (z + out * .9 + bulge) * S
            y0 += high
        return y0

    def mask(self, draw):
        """draw(plate) in page units, as a mask of the relief's size."""
        plate = Plate(self.w, self.h)
        draw(plate)
        im = plate.image.resize((self.w * S, self.h * S), Image.BOX)
        return np.asarray(im, np.float32) / 255

    def raise_(self, mask, depth, base=None):
        puff = inflate(mask, depth * S)
        on = mask > .5
        under = self.z if base is None else base * S
        self.z = np.where(on, np.maximum(self.z, under + puff), self.z)

    def figure(self, cast, name, x, foot, tall, z, depth=16, flip=False, crop=None):
        """A boss or a man out of the game, `tall` high, with his feet at (x, foot)."""
        scale, fur, faces = CAST[name]
        ink, form, _ = engrave_figure(f"{cast}/{name}", tall * S, scale, fur, .92 * S, flip=flip, crop=crop, faces=faces, finer=.5 if name == "hero" else .68)
        h, w = form.shape
        top, left = round(foot * S) - h + 8 * S, round(x * S - w / 2)
        a, b = max(0, -top), max(0, -left)
        c, d = min(h, self.z.shape[0] - top), min(w, self.z.shape[1] - left)
        ink, form = ink[a:c, b:d], form[a:c, b:d]
        where = np.s_[top + a:top + c, left + b:left + d]
        self.z[where] = np.where(form > .5, z * S + inflate(form, depth * S), self.z[where])
        self.figures.append((where, form, ink))

    def ink(self, **how):
        bright = light(self.z)
        bright = np.clip((bright - .12) * 1.22, 0, 1) ** .8
        ink = engrave(self.z, bright, blank=self.blank, **how)
        for where, form, own in self.figures:
            # The stone's lines stop a little short of a figure.
            halo = smooth(3.2 * S, 1.6 * S, nd.distance_transform_edt(form < .5))
            ink[where] = np.maximum(ink[where] * (1 - halo), own)
        return ink


def sword(plate, x, y, length, angle):
    """A montante, pommel at (x, y)."""
    c, s = math.cos(angle), math.sin(angle)
    at = lambda u, v: (x + c * u * length - s * v * length, y + s * u * length + c * v * length)
    plate.disc(*at(.012, 0), length * .022)
    plate.shape([at(.02, .009), at(.22, .011), at(.22, -.011), at(.02, -.009)])
    plate.stroke([at(.225 + .02 * abs(v) / .13, v) for v in (-.13, -.07, 0, .07, .13)], [length * .02] * 5)
    for v in (-.13, .13):
        plate.disc(*at(.245, v), length * .017)
    plate.shape([at(.23, .019), at(.36, .018), at(.375, .05), at(.41, .016), at(.93, .011), at(1, 0), at(.93, -.011), at(.41, -.016), at(.375, -.05), at(.36, -.018), at(.23, -.019)])


def sun(plate, x, y, r):
    for i in range(24):
        a = i * math.pi / 12
        if i % 2:
            pts = [(x + math.cos(a + .1 * math.sin(t * 7)) * r * (.5 + .4 * t), y + math.sin(a + .1 * math.sin(t * 7)) * r * (.5 + .4 * t)) for t in np.linspace(0, 1, 9)]
            plate.stroke(pts, [r * .1 * (1 - .8 * t) for t in np.linspace(0, 1, 9)])
        else:
            plate.shape([(x + math.cos(a - .14) * r * .5, y + math.sin(a - .14) * r * .5), (x + math.cos(a) * r, y + math.sin(a) * r), (x + math.cos(a + .14) * r * .5, y + math.sin(a + .14) * r * .5)])
    plate.disc(x, y, r * .47)


def features(plate, x, y, r):
    for s in (-1, 1):
        plate.stroke([(x + s * r * .1, y - r * .1), (x + s * r * .2, y - r * .14), (x + s * r * .3, y - r * .08)], [r * .035] * 3)
        plate.disc(x + s * r * .19, y - r * .02, r * .045)
    plate.stroke([(x, y - r * .08), (x - r * .03, y + r * .1), (x + r * .03, y + r * .12)], [r * .03] * 3)
    plate.stroke([(x - r * .13, y + r * .21), (x, y + r * .25), (x + r * .13, y + r * .21)], [r * .035] * 3)


def moon(plate, x, y, r):
    plate.disc(x, y, r * .86)
    plate.disc(x + r * .42, y - r * .12, r * .72, 0)
    for i in range(7):
        a = -1.1 + i * .36
        flower(plate, x + r * .38 + math.cos(a) * r * .36 * (i % 2 * .5 + .5), y - r * .1 + math.sin(a) * r * .5, r * .09, 5)


def page(w, h, cast, pier, base, above, rise):
    """`pier` wide at each side, `base` and `above` high, and an arch `rise` high."""
    r = Relief(w, h)
    m = 34
    left, right = m + pier, w - m - pier
    ground, top = h - m - base, m + above
    # The wall behind it all, in courses of stone.
    r.z[:] = 0
    # ---- Piers
    for side, x0 in ((-1, m), (1, right)):
        x1 = x0 + pier
        r.box(x0, top, x1, ground, 26)
        cap = r.moulding(x0 + 4, x1 - 4, top, [(9, 9, "flat"), (15, 7, "ogee"), (6, 2, "flat"), (12, 2, "round"), (22, 0, "cove"), (8, 2, "round")], 26)
        foot = r.moulding(x0 + 4, x1 - 4, ground - 46, [(8, 2, "round"), (14, 3, "cove"), (14, 7, "round"), (10, 9, "flat")], 26)
        cx = (x0 + x1) / 2
        # A shield: the sun of the first fighter, the moon of the second.
        sy, sr = cap + 24 + pier * .36, pier * .33
        r.frame(x0 + 16, cap + 14, x1 - 16, sy + pier * .46, 26, 8, 6)
        ring = r.mask(lambda p: p.pen.ellipse([(cx - sr * 1.02) * FINE, (sy - sr * 1.16) * FINE, (cx + sr * 1.02) * FINE, (sy + sr * 1.16) * FINE], fill=255))
        r.raise_(ring, 12, 22)
        plain = r.mask(lambda p: p.pen.ellipse([(cx - sr * .86) * FINE, (sy - sr) * FINE, (cx + sr * .86) * FINE, (sy + sr) * FINE], fill=255))
        r.z = np.where(plain > .5, 25 * S, r.z)
        r.raise_(r.mask(lambda p: (sun if side < 0 else moon)(p, cx, sy, sr * .8)), 9, 25)
        if side < 0:
            r.z -= r.mask(lambda p: features(p, cx, sy, sr * .8)) * 7 * S
        # ---- A niche
        n0, n1 = x0 + 24, x1 - 24
        half, crown = (n1 - n0) / 2, sy + pier * .46 + 26
        sill = min(ground - 58, crown + pier * 2.95)
        spring = crown + half
        at = r.cut(x0, crown - 14, x1, sill + 1)
        x, y = r.x[at] - cx, r.y[at]
        across = np.where(y < spring, np.hypot(x, y - spring), np.abs(x))
        into = np.sqrt(np.clip(1 - (across / half) ** 2, 0, 1))
        rib = np.where(y < spring, np.abs(np.sin(np.arctan2(y - spring, x) * 6.5)) * 9 * np.clip(across / half, 0, 1) * smooth(0, 40, spring - y), 0)
        lip = np.exp(-((across - half - 5) / 4) ** 2) * 7
        r.z[at] = np.where(across < half, 24 - 62 * into + rib, r.z[at] / S + lip) * S
        r.box(n0 - 14, sill - 2, n1 + 14, sill + 15, 44, 4)
        # Where the pier goes on below it, a panel with a hanging flower.
        if ground - 58 - sill > 90:
            r.frame(x0 + 16, sill + 32, x1 - 16, ground - 60, 26, 8, 6)
            py0, py1 = sill + 32, ground - 60
            r.raise_(r.mask(lambda p: [flower(p, cx, py0 + 44, pier * .15, 8)] + [leaf(p, cx, y, math.pi / 2, 62, 46 * k, 0) for y, k in ((py0 + 70, 1), (py0 + 122, .8), (py0 + 168, .6)) if y + 70 < py1]), 7, 22)
    # ---- The base: a pedestal under each pier, and a tablet between them
    r.box(m, ground, w - m, h - m, 18)
    r.moulding(m + 2, w - m - 2, ground, [(10, 9, "flat"), (12, 5, "ogee"), (6, 1, "flat")], 24)
    for x0 in (m, right):
        r.box(x0, ground + 28, x0 + pier, h - m - 26, 34)
        r.frame(x0 + 18, ground + 44, x0 + pier - 18, h - m - 42, 34, 8, 7)
        cx, cy = x0 + pier / 2, (ground + h - m) / 2 + 1
        mk = r.mask(lambda p: [flower(p, cx, cy, base * .17, 8)] + [leaf(p, cx + s * base * .19, cy, 0 if s > 0 else math.pi, pier * .2, base * .2, 0) for s in (-1, 1)])
        r.raise_(mk, 7, 29)
    r.moulding(m + 2, w - m - 2, h - m - 26, [(12, 6, "ogee"), (14, 10, "flat")], 24)
    tx0, tx1, ty0, ty1 = left + 22, right - 22, ground + 40, h - m - 38
    r.frame(tx0, ty0, tx1, ty1, 20, 10, 2)
    ears = r.mask(lambda p: [scroll(p, x, (ty0 + ty1) / 2, base * .13, a, t, base * .05, 1.1, leaves=False) for x, a, t in ((tx0 - 4, 0, 1), (tx1 + 4, math.pi, -1))])
    r.raise_(ears, 7, 24)
    # ---- The arch
    cx, half = w / 2, (right - left) / 2 - 4
    crown, spring = top + 40, top + 40 + rise
    at = r.cut(left, top, right, ground)
    x, y = r.x[at] - cx, r.y[at]
    d = np.where(y < spring, np.sqrt((x / half) ** 2 + ((y - spring) / rise) ** 2), np.abs(x) / half)
    px = (d - 1) * np.where(y < spring, (half * (x / half) ** 2 + rise * ((y - spring) / rise) ** 2) / np.maximum(d * d, .1), half)
    wall = np.full_like(x, 12.)
    band = (px > -26) & (px <= 0) & (d > .8)
    t = np.clip(-px / 26, 0, 1)
    turn = np.arctan2(y - spring, x / half * rise)
    stones = np.where(y < spring, np.exp(-((((turn / math.pi * 19) % 1) - .5) / .06) ** 2), np.exp(-((((y / 52) % 1) - .5) / .035) ** 2)) * 5
    face = 20 + 7 * np.sin(np.pi * np.clip(t * 3.2, 0, 1)) - 4 * (t > .3) - stones * (t > .32) * (t < .95)
    r.z[at] = np.where((px > 0) & (d > .8), wall, np.where(band, face, -30)) * S
    hole = np.zeros_like(r.z)
    hole[at] = (px < -26) | (d < .8)
    # Leaves in the two corners over the arch, and a key stone.
    for s in (-1, 1):
        mk = r.mask(lambda p: [scroll(p, cx + s * (half - 48), top + 52, 34, math.pi * (.25 if s > 0 else .75), s, 8, 1.2), leaf(p, cx + s * (half - 96), top + 26, math.pi if s > 0 else 0, half * .3, 24, s * .2), leaf(p, cx + s * (half - 20), top + 96, math.pi / 2, rise * .34, 22, s * .15)])
        r.raise_(mk, 7, 12)
    key = r.mask(lambda p: p.shape([(cx - 33, top + 2), (cx + 33, top + 2), (cx + 23, crown + 40), (cx - 23, crown + 40)]))
    r.z = np.where(key > .5, 36 * S, r.z)
    r.raise_(r.mask(lambda p: leaf(p, cx, crown + 36, -math.pi / 2, 68, 40, 0)), 11, 35)
    hole = np.where(key > .5, 0, hole)
    # ---- The entablature
    e = top - 92
    low = r.moulding(m, w - m, e, [(10, 15, "flat"), (16, 12, "ogee"), (6, 6, "flat"), (11, 5, "round"), (30, 0, "flat"), (9, 2, "round"), (10, 1, "flat")], 30)
    teeth = r.cut(m + 4, e + 33, w - m - 4, e + 43)
    r.z[teeth] -= ((r.x[teeth] / 15) % 1 > .62) * 9 * S
    swags = np.linspace(m + 24, w - m - 24, 9)
    def garlands(p):
        for a, b in zip(swags[:-1], swags[1:]):
            pts = [(a + (b - a) * t, e + 50 + 20 * math.sin(math.pi * t)) for t in np.linspace(0, 1, 13)]
            p.stroke(pts, [4 + 7 * math.sin(math.pi * t) for t in np.linspace(0, 1, 13)])
        for a in swags:
            flower(p, a, e + 51, 8, 5)
    r.raise_(r.mask(garlands), 6, 30)
    # ---- The broken pediment, and who sits on it
    tip = m + 46
    reach = w * .29
    for s in (-1, 1):
        ox = cx + s * (w / 2 - m + 4)
        at = r.cut(0, m, w, e)
        # A quarter of an ellipse that rises inwards and breaks off.
        u = (r.x[at] - ox) * -s
        rad = np.sqrt(np.clip(1 - (1 - u / (reach * 1.5)) ** 2, 0, 1))
        line = e - rad * (e - tip) * .8
        v = r.y[at] - line
        on = (u > 0) & (u < reach) & (v > 0)
        prof = np.where(v < 9, 46, np.where(v < 24, 44 - (v - 9) * .9, np.where(v < 33, 30 + np.sin(np.pi * (v - 24) / 9) * 5, 16)))
        r.z[at] = np.where(on, prof * S, r.z[at])
        ex = ox - s * reach
        curl_y = e - math.sqrt(1 - (1 - 1 / 1.5) ** 2) * (e - tip) * .8 + 24
        r.raise_(r.mask(lambda p: scroll(p, ex, curl_y, 30, -math.pi / 2, s, 13, 1.3, leaves=False)), 9, 30)
    beast = (e - m) * .9
    r.figure(cast, "bear", cx - w * .27, e - 4, beast * 1.02, 34, 20, crop=.62)
    r.figure(cast, "chimera", cx + w * .27, e - 4, beast * 1.02, 34, 20, flip=True, crop=.66)
    # Crossed montantes behind the worst of them all.
    oy, oh = (m + e) / 2 - 4, (e - m) * .43
    ow = oh * .8
    long = w * .27
    for s in (-1, 1):
        r.raise_(r.mask(lambda p: sword(p, cx + s * long * .4, oy + oh * 1.0, long, math.pi * (1.26 if s > 0 else 1.74))), 6, 40)
    r.figure(cast, "centipede", cx, e - 6, (e - m) * .74, 50, 20)
    # ---- Those in the niches, who are larger than their niches
    niche = top + 72 + 24 + pier * .82 + 26
    room = min(ground - 58 - niche, pier * 2.95)
    sill = niche + room - 2
    r.figure(cast, "hero", m + pier * .56, sill, room * 1.1, 10, 15)
    r.figure(cast, "cyclops", w - m - pier * .5, sill, room * .74, 6, 22)
    # ---- The page itself is bare in the arch and on the tablet
    r.blank = np.maximum(nd.gaussian_filter(hole, 1), 0)
    sky = np.zeros_like(r.z)
    sky[r.cut(0, 0, w, e - 1)] = (r.z <= .5)[r.cut(0, 0, w, e - 1)]
    r.blank = np.maximum(r.blank, nd.binary_erosion(sky, iterations=4))
    tab = r.cut(tx0 + 12, ty0 + 12, tx1 - 12, ty1 - 12)
    r.blank[tab] = 1
    for where, form, *_ in r.figures:
        r.blank[where] = np.where(form > .5, 0, r.blank[where])
    ink = r.ink(pitch=3.5 * S)
    # The rim of the plate.
    edge = np.minimum.reduce([r.x, r.y, w - r.x, h - r.y])
    ink[edge < m - 14] = 0
    for a, b in ((m - 20, m - 17), (m - 13, m - 11.6)):
        ink[(edge >= a) & (edge < b)] = .92
    return ink, dict(hole=[left + 30, crown, right - 30, ground], tablet=[tx0, ty0, tx1, ty1])


def keep(ink, path, quality):
    h, w = ink.shape
    small = ink.reshape(h // S, S, w // S, S).mean((1, 3))
    Image.fromarray(((1 - small * .96) * 255).astype("uint8")).save(path, quality=quality, method=6)


if __name__ == "__main__":
    import sys
    cast, out, which = sys.argv[1:4]
    shape = dict(wide=(1200, 1600, cast, 226, 190, 330, 210), tall=(1000, 1940, cast, 168, 170, 290, 220))[which]
    ink, boxes = page(*shape)
    keep(ink, out, int(sys.argv[4]) if len(sys.argv) > 4 else 60)
    w, h = shape[:2]
    print(which, {k: [round(v / (w if i % 2 == 0 else h) * 100, 2) for i, v in enumerate(b)] for k, b in boxes.items()})
