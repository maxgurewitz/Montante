"""The families of ornaments. Every kind of page has one of its own:

  vine   the pause            oak    the questions and the list of scenarios
  knot   the settings         gem    the items of the encyclopedia
  sword  its moves            thorn  its enemies
  sun    the end of a run, and the sheet of a run for two

Each has a band for the head of the page, a tail for its foot, and a block
behind a large first letter. What stands over the fight has small pieces."""
import math
import numpy as np
from ornament import Plate, block, flower, leaf, rule, scroll

TAU = 2 * math.pi


# ---- What they are made of
def turned(points, x, y, angle):
    c, s = math.cos(angle), math.sin(angle)
    return [(x + u * c - v * s, y + u * s + v * c) for u, v in points]


def oakleaf(p, x, y, angle, length, width, vein=True):
    """Round lobes, widest beyond the middle. It sits on a short stalk."""
    n, side = 60, []
    for i in range(n + 1):
        t = i / n
        body = math.sin(math.pi * min(1, .04 + .96 * t) ** 1.25) ** .7
        side.append((length * (.12 + .88 * t), width / 2 * body * (.7 + .3 * math.cos(TAU * (3.5 * t - .5)))))
    p.shape(turned(side + [(u, -v) for u, v in side[::-1]], x, y, angle))
    p.stroke(turned([(0, 0), (length * .2, 0)], x, y, angle), [width * .13] * 2)
    if vein and width > 7:
        p.stroke(turned([(length * .2, 0), (length * .86, 0)], x, y, angle), [width * .09, width * .04], 0)
        for t in (.36, .6):
            for s in (-1, 1):
                p.stroke(turned([(length * t, 0), (length * (t + .1), s * width * .26)], x, y, angle), [width * .06, width * .03], 0)


def acorn(p, x, y, angle, size):
    """It hangs from (x, y) by its cup."""
    nut = [(size * (.36 + .58 * t), size * .25 * math.sqrt(max(0, 1 - t ** 2.6))) for t in np.linspace(0, 1, 20)]
    p.shape(turned(nut + [(size * 1.03, 0)] + [(u, -v) for u, v in nut[::-1]], x, y, angle))
    p.stroke(turned([(0, 0), (size * .2, 0)], x, y, angle), [size * .1] * 2)
    cup = [(size * (.33 - .22 * math.cos(a)), size * .32 * math.sin(a)) for a in np.linspace(0, math.pi * .56, 12)]
    p.shape(turned(cup + [(u, -v) for u, v in cup[::-1]], x, y, angle))
    p.stroke(turned([(size * .4, -size * .3), (size * .4, size * .3)], x, y, angle), [size * .055] * 2, 0)


def sword(p, x, y, angle, length, thick):
    """The great sword of the fighter, from its pommel at (x, y)."""
    at = lambda *points: turned(points, x, y, angle)
    p.disc(*at((thick * .5, 0))[0], thick * .62)
    grip, guard = length * .25, length * .15
    p.stroke(at((0, 0), (grip, 0)), [thick * .5] * 2)
    p.stroke(at((grip - thick * .3, -guard), (grip, 0), (grip - thick * .3, guard)), [thick * .5] * 3)
    for s in (-1, 1):
        p.disc(*at((grip - thick * .3, s * guard))[0], thick * .5)
        # The small hooks above the guard.
        p.shape(at((length * .36, 0), (length * .35, s * thick * 1.05), (length * .42, s * thick * .3)))
    p.shape(at((grip, -thick * .5), (length * .93, -thick * .36), (length, 0), (length * .93, thick * .36), (grip, thick * .5)))
    if thick > 4:
        p.stroke(at((grip + thick, 0), (length * .7, 0)), [thick * .2, thick * .1], 0)


def sun(p, x, y, r, rays=16, face=True, start=0, sweep=TAU):
    """Straight rays and waving ones take turns."""
    for i in range(rays):
        a, wide = start + (i + .5 if sweep < TAU else i) * sweep / rays, TAU / rays * .36 * (TAU / sweep) ** -1
        if i % 2:
            line = [(r * (.55 + .4 * t), r * .035 * math.sin(t * TAU)) for t in np.linspace(0, 1, 10)]
            p.stroke(turned(line, x, y, a), list(np.linspace(r * .12, r * .03, 10)))
        else:
            p.shape([(x + math.cos(a + s * wide) * r * .5, y + math.sin(a + s * wide) * r * .5) for s in (-1, 1)] + [(x + math.cos(a) * r, y + math.sin(a) * r)])
    p.disc(x, y, r * .52, 0)
    p.disc(x, y, r * .45)
    if face and r > 20:
        for s in (-1, 1):
            p.disc(x + s * r * .16, y - r * .08, r * .05, 0)
            p.stroke([(x + s * r * .08, y - r * .17), (x + s * r * .24, y - r * .17)], [r * .035] * 2, 0)
        p.stroke([(x, y - r * .1), (x - r * .03, y + r * .07), (x + r * .03, y + r * .08)], [r * .03] * 3, 0)
        p.stroke([(x + r * .14 * u, y + r * (.2 + .045 * (1 - u * u))) for u in np.linspace(-1, 1, 7)], [r * .04] * 7, 0)


def moon(p, x, y, r, way=1):
    p.disc(x, y, r)
    p.disc(x + way * r * .42, y - r * .08, r * .8, 0)


def star(p, x, y, r, points=6):
    p.shape([(x + math.cos(i * math.pi / points - math.pi / 2) * r * (.36 if i % 2 else 1), y + math.sin(i * math.pi / points - math.pi / 2) * r * (.36 if i % 2 else 1)) for i in range(points * 2)])


def gem(p, x, y, w, h):
    """A stone cut to a table, in a setting."""
    def lozenge(k):
        return [(x - w * k / 2, y), (x - w * k * .22, y - h * k / 2), (x + w * k * .22, y - h * k / 2), (x + w * k / 2, y), (x + w * k * .22, y + h * k / 2), (x - w * k * .22, y + h * k / 2)]
    p.shape(lozenge(1))
    p.shape(lozenge(.84), 0)
    p.shape(lozenge(.7))
    inner, outer = lozenge(.36), lozenge(.72)
    for i in range(6):
        p.stroke([inner[i], outer[i]], [h * .035] * 2, 0)
        p.stroke([inner[i], inner[(i + 1) % 6]], [h * .035] * 2, 0)


def briar(p, points, thick, every=5, size=2.4):
    """A stem with thorns on both sides in turn."""
    p.stroke(points, [thick] * len(points))
    for k, i in enumerate(range(2, len(points) - 2, every)):
        (x0, y0), (x1, y1) = points[i - 1], points[i + 1]
        a, s = math.atan2(y1 - y0, x1 - x0), 1 if k % 2 else -1
        p.shape(turned([(-thick * .9, s * thick * .3), (thick * .9, s * thick * .3), (thick * 1.5, s * thick * size)], *points[i], a))


def thistle(p, x, y, angle, size):
    """A round scaly head under a crown of spikes."""
    for i in range(9):
        a = (i - 4) * .2
        p.shape(turned([(size * .3, math.sin(a) * size * .3 - size * .045), (size * .3, math.sin(a) * size * .3 + size * .045), (size * (1.02 - .05 * abs(i - 4)), math.sin(a) * size * .78)], x, y, angle))
    p.disc(*turned([(size * .12, 0)], x, y, angle)[0], size * .32)
    p.stroke(turned([(size * .34, -size * .28), (size * .4, 0), (size * .34, size * .28)], x, y, angle), [size * .06] * 3, 0)
    if size > 14:
        for u, v in ((.0, -.12), (.0, .12), (.14, 0), (.16, -.17), (.16, .17), (-.1, 0)):
            p.disc(*turned([(size * u, size * v)], x, y, angle)[0], size * .035, 0)


def knot(p, points, others, thick, over):
    """One strand, with a gap of ground on both sides where it passes over."""
    for i in range(0, len(points) - 1):
        if over(i):
            p.stroke(points[max(0, i - 1):i + 2], [thick * 1.9] * len(points[max(0, i - 1):i + 2]), 0)
    for i in range(0, len(points) - 1):
        if over(i):
            p.stroke(points[max(0, i - 2):i + 3], [thick] * len(points[max(0, i - 2):i + 3]))


# ---- The head of a page. Its left half is the right one in a mirror.
def mirrored(half, w, h, middle):
    one = half.mask()
    out = np.concatenate([one[:, ::-1], one], 1)
    top, clear = Plate(w, h), Plate(w, h)
    clear.disc(w / 2, h / 2, h * .43)
    middle(top)
    return rule(np.maximum(out * (1 - clear.mask()), top.mask()), 2.4)


def wave(x0, x1, y, tall, waves, n=160, turn=0):
    return [(x0 + (x1 - x0) * i / n, y + tall * math.sin(turn + waves * TAU * i / n)) for i in range(n + 1)]


def band_oak(w, h):
    half, c = Plate(w / 2, h), h / 2
    stem = wave(0, w / 2, c, h * .17, 2)
    half.stroke(stem, [h * .05] * len(stem))
    for k in range(4):
        x, up = w / 2 * (k + .5) / 4, -1 if k % 2 else 1
        y = c + up * h * .17
        oakleaf(half, x - 4, y, -up * .52, h * .66, h * .34)
        oakleaf(half, x - 8, y, math.pi + up * .62, h * .5, h * .28)
        acorn(half, x + h * .1, y + up * 1, up * .95, h * .3)
        half.stroke([(x + h * .5, c - up * h * .33), (x + h * .51, c - up * h * .33)], [h * .05] * 2)
    def middle(p):
        for s in (-1, 1):
            oakleaf(p, w / 2, c, math.pi / 2 - s * math.pi / 2 - .0, h * .42, h * .26)
        acorn(p, w / 2, c - h * .36, math.pi / 2, h * .68)
    return mirrored(half, w, h, middle)


def strands(w, h, waves, thick, tall, n=480):
    """Two strands that pass over each other in turn, as on the edge of a coin."""
    p, c = Plate(w, h), h / 2
    a, b = wave(0, w, c, tall, waves, n), wave(0, w, c, tall, waves, n, math.pi)
    for line in (a, b):
        p.stroke(line, [thick] * len(line))
    each = n / (2 * waves)
    for line, odd in ((a, 0), (b, 1)):
        for k in range(1, 2 * waves):
            if k % 2 != odd:
                continue
            i, reach = round(k * each), round(each * .3)
            part = line[i - reach:i + reach + 1]
            p.stroke(part, [thick * 1.9] * len(part), 0)
            part = line[i - reach - 2:i + reach + 3]
            p.stroke(part, [thick] * len(part))
    return p


def band_knot(w, h):
    waves, c = 4, h / 2
    half = strands(w / 2, h, waves, h * .085, h * .3)
    for k in range(2 * waves):
        x = w / 2 * (k + .5) / (2 * waves)
        flower(half, x, c, h * .125, 6 if k % 2 else 4, 0 if k % 2 else math.pi / 4)
        if k:
            for s in (-1, 1):
                x0 = w / 2 * k / (2 * waves)
                half.shape([(x0 - h * .1, c + s * h * .38), (x0 + h * .1, c + s * h * .38), (x0, c + s * h * .2)])
    return mirrored(half, w, h, lambda p: (p.disc(w / 2, c, h * .39), p.disc(w / 2, c, h * .33, 0), flower(p, w / 2, c, h * .29, 8)))


def band_gem(w, h):
    half, c = Plate(w / 2, h), h / 2
    for k in range(3):
        x = w / 2 * (k + .62) / 3
        gem(half, x, c, h * .74, h * .5)
        for s in (-1, 1):
            scroll(half, x - h * .74, c + s * h * .2, h * .17, 0, -s, h * .05, 1.1, leaves=False)
            leaf(half, x - h * .08, c + s * h * .28, s * .25, h * .5, h * .15, -s * .7)
            leaf(half, x + h * .08, c + s * h * .28, math.pi - s * .25, h * .5, h * .15, s * .7)
        half.disc(x - h * .74 + h * .28, c, h * .05)
        for i in (-1, 0, 1):
            half.disc(x + h * .74, c + i * h * .16, h * (.055 if i else .07))
    def middle(p):
        gem(p, w / 2, c, h * .78, h * .7)
    return mirrored(half, w, h, middle)


def band_sword(w, h):
    half, c = Plate(w / 2, h), h / 2
    long = w * .215
    for k in range(2):
        x = h * .46 + (k + 1) * (w / 2 - h * .6) / 2
        for s in (-1, 1):
            # A vine winds along the blade.
            scroll(half, x - long * .22, c + s * h * .255, h * .17, math.pi, s, h * .045, 1.2, leaves=False)
            leaf(half, x - long * .36, c + s * h * .2, math.pi - s * .25, long * .24, h * .17, s * .5)
            leaf(half, x - long * .36, c + s * h * .2, s * .2, long * .2, h * .13, -s * .5)
            leaf(half, x - long * .72, c + s * h * .2, math.pi + s * .1, long * .18, h * .14, s * .6)
        sword(half, x, c, math.pi, long, h * .1)
    return mirrored(half, w, h, lambda p: flower(p, w / 2, c, h * .32, 8))


def band_thorn(w, h):
    half, c = Plate(w / 2, h), h / 2
    stem = wave(0, w / 2, c, h * .2, 2)
    briar(half, stem, h * .05, 7, 2.1)
    for k in range(4):
        x, up = w / 2 * (k + .5) / 4, -1 if k % 2 else 1
        y = c - up * h * .02
        branch = [(x - h * .34 + h * .34 * t, c + up * h * (.17 - .22 * t)) for t in np.linspace(0, 1, 8)]
        half.stroke(branch, [h * .04] * 8)
        thistle(half, x, y - up * h * .02, -up * .95, h * .42)
        leaf(half, x + h * .1, c + up * h * .2, -up * .35, h * .5, h * .17, up * .6)
        leaf(half, x - h * .4, c + up * h * .12, math.pi + up * .7, h * .42, h * .16, -up * .5)
    def middle(p):
        for a in (-.75, .75):
            leaf(p, w / 2, c + h * .3, -math.pi / 2 + a * 1.7, h * .4, h * .16, a * .4)
        p.stroke([(w / 2, c + h * .4), (w / 2, c + h * .1)], [h * .05] * 2)
        thistle(p, w / 2, c + h * .06, -math.pi / 2, h * .46)
    return mirrored(half, w, h, middle)


def band_sun(w, h):
    half, c = Plate(w / 2, h), h / 2
    for k in range(3):
        x = (w / 2 - h * .06) * (k + 1) / 3.5
        if k % 2 == 0:
            moon(half, x, c, h * .27, -1)
            star(half, x - h * .14, c - h * .02, h * .095)
        else:
            sun(half, x, c, h * .4)
        between = x - w / 14.4
        star(half, between, c, h * .09, 4)
        for s in (-1, 1):
            star(half, between + s * h * .1, c - s * h * .26, h * .055, 5)
            star(half, between - s * h * .12, c - s * h * .3, h * .03, 4)
    return mirrored(half, w, h, lambda p: sun(p, w / 2, c, h * .43))


# ---- The foot of a page
def both(half):
    m = half.mask()
    return np.concatenate([m[:, ::-1], m], 1)


def tail_oak(w, h):
    half = Plate(w / 2, h)
    twig = [(w * .4 * t, h * (.42 - .14 * math.sin(math.pi * t * 1.15))) for t in np.linspace(0, 1, 30)]
    half.stroke(twig, list(np.linspace(h * .05, h * .025, 30)))
    for t, a, long in ((.97, .1, .34), (.66, .62, .4), (.64, -.62, .32), (.32, .8, .42), (.3, -.6, .32)):
        oakleaf(half, *twig[round(t * 29)], a, h * long, h * long * .52)
    acorn(half, *twig[24], math.pi * .42, h * .24)
    p = Plate(w, h)
    p.stroke([(w / 2, h * .4), (w / 2, h * .55)], [h * .05] * 2)
    acorn(p, w / 2, h * .5, math.pi / 2, h * .46)
    return np.maximum(both(half), p.mask())


def tail_knot(w, h):
    out, y = np.zeros((h, w), np.float32), 0
    for waves, tall in ((4, .36), (2, .3), (1, .24)):
        high, wide = round(h * tall), round(w * .19 * waves * (1 if waves > 1 else 1.1))
        wide -= wide % 2
        p = strands(wide, high, waves, h * .045, high * .33, 480)
        for k in range(2 * waves):
            p.disc(wide * (k + .5) / (2 * waves), high / 2, h * .032)
        m, x = p.mask(), (w - wide) // 2
        out[y:y + high, x:x + wide] = np.maximum(out[y:y + high, x:x + wide], m)
        y += high - 3
    ends = Plate(w, h)
    for s in (-1, 1):
        leaf(ends, w / 2 + s * w * .385, h * .18, 0 if s > 0 else math.pi, w * .09, h * .13, 0)
    leaf(ends, w / 2, h * .86, math.pi / 2, h * .14, h * .08, 0)
    return np.maximum(out, ends.mask())


def tail_gem(w, h):
    half = Plate(w / 2, h)
    for x, y, r, a, t in ((.33, .27, .2, math.pi, 1), (.62, .2, .14, math.pi, -1)):
        scroll(half, x * w / 2, y * h, r * h, a, t, h * .042, 1.25)
    leaf(half, w * .36, h * .2, 0, w * .1, h * .13, .3)
    # A chain of pearls, and the stone that hangs from it.
    for i, t in enumerate(np.linspace(0, 1, 9)):
        half.disc(w * .3 * (1 - t), h * (.5 + .16 * math.sin(t * math.pi / 2)), h * (.032 if i % 2 else .022))
    p = Plate(w, h)
    gem(p, w / 2, h * .3, h * .5, h * .42)
    gem(p, w / 2, h * .79, h * .26, h * .28)
    p.disc(w / 2, h * .965, h * .028)
    clear = Plate(w, h)
    clear.disc(w / 2, h * .3, h * .26)
    return np.maximum(both(half) * (1 - clear.mask()), p.mask())


def tail_sword(w, h):
    half = Plate(w / 2, h)
    for x, y, r, a, t in ((.5, .34, .2, math.pi, 1), (.76, .24, .13, math.pi, -1)):
        scroll(half, x * w / 2, y * h, r * h, a, t, h * .042, 1.25)
    leaf(half, w * .425, h * .24, 0, w * .065, h * .11, 0)
    out = both(half)
    swords, room = Plate(w, h), Plate(w, h)
    for s in (-1, 1):
        sword(room, w / 2 + s * h * .46, h * .05, math.pi / 2 + s * .78, h * 1.24, h * .125)
    for s in (-1, 1):
        at = (w / 2 + s * h * .46, h * .05, math.pi / 2 + s * .78)
        if s > 0:
            swords.stroke(turned([(h * .5, 0), (h * .8, 0)], *at), [h * .13] * 2, 0)
        sword(swords, *at, h * 1.24, h * .075)
    return np.maximum(out * (1 - room.mask()), swords.mask())


def tail_thorn(w, h):
    half = Plate(w / 2, h)
    stem = [(w * .42 * t, h * (.62 - .46 * math.sin(math.pi * t * .8) + .12 * t)) for t in np.linspace(0, 1, 50)]
    briar(half, stem, h * .036, 6, 2.2)
    thistle(half, *stem[-1], .15, h * .2)
    for t, a, long in ((.24, .6, .4), (.5, .75, .36), (.46, -.9, .22), (.74, .9, .26)):
        leaf(half, *stem[round(t * 49)], a, h * long, h * long * .4, -.5)
    p = Plate(w, h)
    p.stroke([(w / 2, h * .98), (w / 2, h * .48)], [h * .045] * 2)
    for s in (-1, 1):
        p.shape([(w / 2, h * .8), (w / 2, h * .88), (w / 2 + s * h * .09, h * .78)])
    thistle(p, w / 2, h * .46, -math.pi / 2, h * .46)
    return np.maximum(both(half), p.mask())


def tail_sun(w, h):
    """It comes up again."""
    p, c = Plate(w, h), w / 2
    sun(p, c, h * .72, h * .68, 13, False, math.pi, math.pi)
    for s in (-1, 1):
        r = h * .68
        p.stroke([(c + s * r * .1, h * .72 - r * .17), (c + s * r * .22, h * .72 - r * .17)], [h * .022] * 2, 0)
    p.box(0, round(h * .72), w, h, 0)
    half = Plate(w / 2, h)
    for y, far in ((.77, .47), (.85, .33), (.93, .16)):
        line = [(w * far * t, h * y + h * .018 * math.sin(t * far * 52)) for t in np.linspace(0, 1, 80)]
        half.stroke(line, list(h * .036 * (1 - np.linspace(0, 1, 80) ** 3) + .4))
    scroll(half, w * .33, h * .55, h * .14, math.pi * .5, 1, h * .035, 1.2)
    leaf(half, w * .385, h * .63, -.25, w * .09, h * .11, .4)
    star(half, w * .245, h * .28, h * .05, 5)
    star(half, w * .3, h * .16, h * .032, 4)
    return np.maximum(p.mask(), both(half))


# ---- The ground of a large first letter. The letter hides most of the middle.
def framed(size, draw):
    p = Plate(size, size)
    draw(p, size)
    return rule(p.mask(), 2.4)


def corners(s):
    return [(s * x, s * y, math.atan2(y - .5, x - .5)) for x, y in ((.2, .2), (.8, .2), (.8, .8), (.2, .8))]


def block_oak(size):
    def draw(p, s):
        for x, y, a in corners(s):
            oakleaf(p, s / 2 + math.cos(a) * s * .1, s / 2 + math.sin(a) * s * .1, a, s * .52, s * .25)
        for a in range(4):
            acorn(p, s / 2 + math.cos(a * math.pi / 2) * s * .2, s / 2 + math.sin(a * math.pi / 2) * s * .2, a * math.pi / 2, s * .24)
    return framed(size, draw)


def block_knot(size):
    def draw(p, s):
        ring = lambda x, y, r: [(x + math.cos(a) * r, y + math.sin(a) * r) for a in np.linspace(0, TAU, 121)]
        rings = [ring(s * x, s * y, s * .245) for x, y in ((.31, .31), (.69, .31), (.69, .69), (.31, .69))]
        thick = s * .045
        for r in rings:
            p.stroke(r, [thick] * 121)
        # Each passes over the next one where they meet on the outside.
        for k, r in enumerate(rings):
            a = (k * 90 - 52) % 360
            i = round(a / 3)
            part = [r[(i + j) % 120] for j in range(-5, 6)]
            p.stroke(part, [thick * 1.9] * 11, 0)
            p.stroke([r[(i + j) % 120] for j in range(-7, 8)], [thick] * 15)
        for x, y in ((.31, .31), (.69, .31), (.69, .69), (.31, .69)):
            flower(p, s * x, s * y, s * .11, 6)
        for a in range(4):
            x, y = s / 2 + math.cos(a * math.pi / 2) * s * .4, s / 2 + math.sin(a * math.pi / 2) * s * .4
            p.disc(x, y, s * .025)
    return framed(size, draw)


def block_gem(size):
    def draw(p, s):
        for x, y, a in corners(s):
            for t in (-1, 1):
                leaf(p, s / 2 + math.cos(a) * s * .2, s / 2 + math.sin(a) * s * .2, a + t * .95, s * .27, s * .1, -t * .8)
            p.disc(x, y, s * .15, 0)
            gem(p, x, y, s * .26, s * .22)
        for a in range(4):
            b = a * math.pi / 2
            flower(p, s / 2 + math.cos(b) * s * .39, s / 2 + math.sin(b) * s * .39, s * .07, 6)
            for d in (.2, .27):
                p.disc(s / 2 + math.cos(b) * s * d, s / 2 + math.sin(b) * s * d, s * .02)
    return framed(size, draw)


def block_sword(size):
    def draw(p, s):
        for a in range(4):
            b = a * math.pi / 2
            x, y = s / 2 + math.cos(b) * s * .36, s / 2 + math.sin(b) * s * .36
            for t in (-1, 1):
                leaf(p, x, y, b + t * 1.9, s * .24, s * .1, -t * .5)
            flower(p, x, y, s * .085, 6)
        for side in (1, -1):
            x, a = s * (.5 - side * .4), math.pi / 2 - side * math.pi / 4
            p.stroke(turned([(0, 0), (s * 1.13, 0)], x, s * .1, a), [s * .1] * 2, 0)
            sword(p, x, s * .1, a, s * 1.13, s * .045)
    return framed(size, draw)


def block_thorn(size):
    def draw(p, s):
        for x, y, a in corners(s):
            thistle(p, s / 2 + math.cos(a) * s * .32, s / 2 + math.sin(a) * s * .32, a, s * .25)
        ring = [(s / 2 + math.cos(a) * s * .29, s / 2 + math.sin(a) * s * .29) for a in np.linspace(0, TAU, 120)]
        briar(p, ring, s * .026, 8, 2.4)
        for a in range(4):
            b = a * math.pi / 2
            leaf(p, s / 2 + math.cos(b) * s * .29, s / 2 + math.sin(b) * s * .29, b, s * .17, s * .11, 0)
    return framed(size, draw)


# ---- Small pieces over the fight. They point to the left.
def sprig(w, h, draw):
    p = Plate(w, h)
    draw(p, w, h, h / 2)
    return p.mask()


def piece_acorn(p, w, h, c):
    for s in (-1, 1):
        oakleaf(p, w * .9, c + s * h * .04, math.pi + s * .62, h * .74, h * .32)
    acorn(p, w * .8, c, math.pi, h * .9)
    p.disc(w * .9, c, h * .09)


def piece_thorn(p, w, h, c):
    for s in (-1, 1):
        leaf(p, w * .86, c + s * h * .04, math.pi + s * .95, h * .56, h * .24, -s * .7, veins=False)
    p.stroke([(w * .98, c), (w * .6, c)], [h * .09] * 2)
    for s in (-1, 1):
        p.shape([(w * .94, c), (w * .84, c), (w * .97, c + s * h * .17)])
    thistle(p, w * .56, c, math.pi, h * .74)


def piece_spring(p, w, h, c):
    twig = [(w * (.97 - .6 * t), c + h * .1 * math.sin(t * 3)) for t in np.linspace(0, 1, 16)]
    p.stroke(twig, [h * .06] * 16)
    for s in (-1, 1):
        leaf(p, w * .8, c + h * .04, math.pi + s * .85, h * .44, h * .2, -s * .4, veins=False)
        p.stroke([(w * .62, c + h * .08), (w * .5, c + s * h * .27)], [h * .05] * 2)
        flower(p, w * .47, c + s * h * .3, h * .17, 5, s * .3)
    flower(p, w * .24, c + h * .02, h * .25, 5)


def piece_summer(p, w, h, c):
    # An ear of wheat.
    p.stroke([(w * .98, c), (w * .2, c)], [h * .05] * 2)
    for i in range(5):
        x = w * (.64 - .105 * i)
        for s in (-1, 1):
            leaf(p, x, c + s * h * .03, math.pi + s * .58, h * .33, h * .17, -s * .5, veins=False)
            p.stroke([(x - h * .22, c + s * h * .2), (x - h * .36, c + s * h * (.33 - .03 * i))], [h * .035, h * .012])
    leaf(p, w * .2, c, math.pi, h * .25, h * .14, 0, veins=False)
    for s in (-1, 1):
        leaf(p, w * .96, c, math.pi + s * .55, h * .5, h * .14, s * .8, veins=False)


def piece_autumn(p, w, h, c):
    oakleaf(p, w * .97, c, math.pi, w * .95, h * .66)
    for s in (-1, 1):
        acorn(p, w * .95, c, math.pi + s * .95, h * .44)


def piece_winter(p, w, h, c):
    # Holly: every lobe ends in a prickle.
    for s in (-1, 1):
        side, n = [], 6
        for i in range(n + 1):
            t = i / n
            side.append((h * .96 * t, h * .19 * math.sin(math.pi * min(1, t + .03)) ** .6))
            if i < n:
                side.append((h * .96 * (t + .5 / n), h * .105 * math.sin(math.pi * (t + .5 / n)) ** .6))
        p.shape(turned(side + [(u, -v) for u, v in side[::-1]], w * .74, c, math.pi + s * .36))
        p.stroke(turned([(h * .1, 0), (h * .8, 0)], w * .74, c, math.pi + s * .36), [h * .04, h * .02], 0)
    for x, y in ((.8, -.14), (.8, .14), (.9, 0)):
        p.disc(w * x, c + h * y, h * .13, 0)
        p.disc(w * x, c + h * y, h * .105)


bands = {"oak": band_oak, "knot": band_knot, "gem": band_gem, "sword": band_sword, "thorn": band_thorn, "sun": band_sun}
tails = {"oak": tail_oak, "knot": tail_knot, "gem": tail_gem, "sword": tail_sword, "thorn": tail_thorn, "sun": tail_sun}
blocks = {"oak": block_oak, "knot": block_knot, "gem": block_gem, "sword": block_sword, "thorn": block_thorn}
pieces = {"acorn": piece_acorn, "thorn": piece_thorn, "spring": piece_spring, "summer": piece_summer, "autumn": piece_autumn, "winter": piece_winter}
