"""The cover of the book: brown calf, pressed and gilt, with two brass clasps.
Also the paper, and the small ornaments, which the page colours itself."""
import math
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from engrave import grid, smooth
from ornament import Plate, band, block, corner, flower, leaf, medallion, rule, scroll


def noise(h, w, size, seed, mode="wrap"):
    a = nd.gaussian_filter(np.random.default_rng(seed).standard_normal((h, w)).astype(np.float32), size, mode=mode)
    return a / a.std()


def put(a, mask, x, y):
    h, w = mask.shape
    x, y = round(x), round(y)
    a[y:y + h, x:x + w] = np.maximum(a[y:y + h, x:x + w], mask)


def cover(w, h):
    y, x = grid(h, w)
    edge = np.minimum.reduce([x, y, w - 1 - x, h - 1 - y])
    gold, press = np.zeros((h, w), np.float32), np.zeros((h, w), np.float32)
    left = w * .075  # the joint beside the spine
    mid = (left + w) / 2
    def line(inset, wide, into):
        d = np.minimum.reduce([x - left - inset, w - inset - x, y - inset, h - inset - y])
        into[:] = np.maximum(into, smooth(0, 1.2, d) * smooth(wide + 1.2, wide, d))
    # Two pressed frames with a roll of scrolls between them.
    for inset in (.036, .046):
        line(w * inset, 2, press)
    a, b = w * .135, w * .2
    for inset, wide in ((a - 9, 2), (a - 3, 3), (b, 3), (b + 7, 2)):
        line(inset, wide, press)
    roll = b - a - 6
    for along, turned in ((w - left - 2 * a, False), (h - 2 * a, True)):
        m = band(round(along), round(roll), max(3, round(along / roll / 2.4)), 1) * .8
        if turned:
            put(press, m.T, left + a + 3, a)
            put(press, m.T, w - b + 3, a)
        else:
            put(press, m, left + a, a + 3)
            put(press, m, left + a, h - b + 3)
    # Gold in all the corners, and in the middle.
    for inset, size in ((w * .06, w * .085), (b + w * .03, w * .115)):
        c = corner(round(size))
        n = c.shape[0]
        put(gold, c, left + inset, inset)
        put(gold, c[:, ::-1], w - inset - n, inset)
        put(gold, c[::-1], left + inset, h - inset - n)
        put(gold, c[::-1, ::-1], w - inset - n, h - inset - n)
    mw, mh = round(w * .36), round(w * .47)
    put(gold, medallion(mw, mh), mid - mw / 2, h / 2 - mh / 2)
    oval = np.hypot((x - mid) / (mw * .235), (y - h / 2) / (mh * .25))
    gold = np.where(oval < 1.12, 0, gold)
    middle = Plate(w, h)
    sword_at = lambda u, v: (mid + v * mh, h / 2 + (.2 - u) * mh)
    middle.disc(*sword_at(-.012, 0), mh * .012)
    middle.shape([sword_at(*p) for p in ((0, .006), (.1, .006), (.1, -.006), (0, -.006))])
    middle.stroke([sword_at(.1 + .012 * abs(v) / .07, v) for v in (-.07, -.035, 0, .035, .07)], [mh * .012] * 5)
    middle.shape([sword_at(*p) for p in ((.1, .011), (.16, .01), (.168, .028), (.185, .009), (.38, .006), (.41, 0), (.38, -.006), (.185, -.009), (.168, -.028), (.16, -.01), (.1, -.011))])
    gold = np.maximum(gold, middle.mask())
    gold = np.maximum(gold, smooth(.03, .012, np.abs(oval - 1.04)) + smooth(.016, .006, np.abs(oval - .95)))
    gold = nd.gaussian_filter(np.clip(gold, 0, 1), .6)
    # ---- The leather
    grain = noise(h, w, 1.1, 1) * .5 + noise(h, w, 2.4, 2) * .6 + noise(h, w, 7, 3) * .5
    wear = noise(h, w, 46, 4) * .5 + noise(h, w, 16, 5) * .35
    z = grain * .34 - nd.gaussian_filter(press, 1.1) * 3.4 - nd.gaussian_filter(gold, 1) * 2.2
    z += np.sqrt(np.clip(edge / 16, 0, 1)) * 9
    z -= np.exp(-((x - left * .72) / (w * .011)) ** 2) * 8
    rng = np.random.default_rng(8)
    scars = Plate(w, h)
    for _ in range(26):
        sx, sy, a, n = rng.uniform(0, w), rng.uniform(0, h), rng.uniform(0, math.pi), rng.uniform(20, 120)
        scars.stroke([(sx + math.cos(a + t * .3) * n * t, sy + math.sin(a + t * .3) * n * t) for t in np.linspace(0, 1, 7)], [.3, .7, .9, 1, .8, .6, .3])
    scars = scars.mask()
    gy, gx = np.gradient(z)
    lit = np.clip((-gx * -.5 - gy * -.6 + .75) / np.sqrt(gx * gx + gy * gy + 1) / .75, .2, 1.9)
    base = np.array([.335, .145, .07], np.float32)
    tone = np.clip(1 + wear * .13 - smooth(w * .05, 0, edge) * .42 - press * .38 + scars * .55, .25, 2)
    colour = base * (tone * lit ** 1.15)[..., None]
    colour += np.array([1., .8, .6], np.float32) * (np.clip(lit - 1.12, 0, 1) ** 2 * .22)[..., None]
    rubbed = gold * np.clip(1.06 - .22 * np.clip(noise(h, w, 5, 9) + noise(h, w, 1.4, 10) * .5, 0, 2), 0, 1)
    leaf_ = np.array([.86, .62, .25], np.float32) * (.62 + .38 * lit + .12 * noise(h, w, 30, 11))[..., None]
    colour = colour * (1 - rubbed[..., None]) + leaf_ * rubbed[..., None]
    # ---- Clasps
    for cy in (h * .27, h * .73):
        q = Plate(w, h)
        L, H = w * .125, w * .05
        q.shape([(w, cy - H * .55), (w - L * .55, cy - H * .55), (w - L * .7, cy - H * .3), (w - L * .82, cy - H * .42), (w - L, cy), (w - L * .82, cy + H * .42), (w - L * .7, cy + H * .3), (w - L * .55, cy + H * .55), (w, cy + H * .55)])
        m = q.mask()
        puff = np.minimum(nd.distance_transform_edt(m > .5), 5).astype(np.float32)
        for u in (.3, .78):
            puff += 4 * np.exp(-(((x - w + L * u) / 4) ** 2 + ((y - cy) / 4) ** 2))
        for v in (-.3, .3):
            puff -= 1.6 * np.exp(-((y - cy - v * H) / 1.5) ** 2) * (x > w - L * .5)
        by, bx = np.gradient(nd.gaussian_filter(puff, .9) + grain * .1)
        shine = np.clip((bx * .5 + by * .6 + .75) / np.sqrt(bx * bx + by * by + 1) / .75, .15, 2)
        shade = nd.gaussian_filter(nd.shift(m, (6, 3), order=0), 5)
        colour *= (1 - .6 * shade * (1 - m))[..., None]
        brass = np.array([.47, .36, .16], np.float32) * (shine ** 1.4 * (1 + .08 * noise(h, w, 9, 12)))[..., None]
        colour = colour * (1 - m[..., None]) + brass * m[..., None]
    return np.clip(colour, 0, 1)


def paper(n):
    """Laid paper: the wires of the mould, a few fibres and freckles. It repeats."""
    y, x = grid(n, n)
    a = noise(n, n, 60, 21) * .016 + noise(n, n, 14, 22) * .010 + noise(n, n, 1, 23) * .016
    a += .009 * np.sin(2 * np.pi * y * 128 / n) + .012 * np.exp(-((((x / (n / 4)) % 1) - .5) / .02) ** 2)
    spots = np.clip(noise(n, n, 3, 24) - 3.1, 0, 1) * .09 + np.clip(noise(n, n, 9, 25) - 2.4, 0, 1) * .07
    base = np.array([.925, .872, .752], np.float32)
    return np.clip(base * (1 + a - spots)[..., None] * (1 - spots[..., None] * np.array([0, .4, .9])), 0, 1)


def stamp(mask, path):
    """Only its shape is kept. The page gives it a colour."""
    m = (np.clip(mask, 0, 1) * 15).round() * 17
    im = Image.fromarray(np.dstack([np.zeros_like(m)] * 3 + [m]).astype("uint8"), "RGBA")
    im.save(path, lossless=True, quality=100, method=6)


def finial(w, h):
    """The left end of a bar."""
    p = Plate(w, h)
    c = h / 2
    for s in (-1, 1):
        scroll(p, w * .56, c + s * h * .25, h * .2, 0, s, h * .07, 1.15, leaves=False)
        leaf(p, w * .62, c + s * h * .1, math.pi + s * .55, w * .5, h * .2, -s * .5)
    leaf(p, w * .55, c, math.pi, w * .55, h * .24, 0)
    flower(p, w * .78, c, h * .15, 6)
    return p.mask()


def tail(w, h):
    """The end of a chapter: scrolls that run down to a point."""
    half = Plate(w / 2, h)
    for x, y, r, a, t in ((.24, .3, .26, math.pi, 1), (.58, .24, .19, math.pi, -1), (.83, .18, .12, math.pi, 1), (.15, .66, .15, math.pi, -1)):
        scroll(half, x * w / 2, y * h, r * h, a, t, h * .045, 1.3)
    leaf(half, 0, h * .6, math.pi / 2, h * .4, h * .2, 0)
    leaf(half, w * .46, h * .17, 0, w * .04, h * .1, 0)
    m = half.mask()
    return np.concatenate([m[:, ::-1], m], 1)


if __name__ == "__main__":
    out = sys.argv[1]
    for name, size in (("cover", (900, 1200)), ("cover-tall", (620, 1203))):
        Image.fromarray((cover(*size) * 255).astype("uint8")).save(f"{out}/{name}.webp", quality=62, method=6)
    Image.fromarray((paper(512) * 255).astype("uint8")).save(f"{out}/paper.webp", quality=78, method=6)
    # A woodcut prints its ground, so these are turned round.
    stamp(1 - band(960, 108, 4, 2.4), f"{out}/band.webp")
    stamp(1 - block(216, 2.4), f"{out}/block.webp")
    stamp(finial(72, 56), f"{out}/finial.webp")
    stamp(tail(360, 130), f"{out}/tail.webp")
