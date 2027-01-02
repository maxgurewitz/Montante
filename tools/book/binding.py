"""The paper of the book, and the small ornaments, which the page colours itself."""
import math
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from engrave import grid
from ornament import Plate, band, block, flower, leaf, scroll
import bosses
import sets


def noise(h, w, size, seed, mode="wrap"):
    a = nd.gaussian_filter(np.random.default_rng(seed).standard_normal((h, w)).astype(np.float32), size, mode=mode)
    return a / a.std()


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
    Image.fromarray((paper(512) * 255).astype("uint8")).save(f"{out}/paper.webp", quality=78, method=6)
    # A woodcut prints its ground, so these are turned round.
    stamp(1 - band(960, 108, 4, 2.4), f"{out}/ornaments/vine-band.webp")
    stamp(1 - block(216, 2.4), f"{out}/ornaments/vine-block.webp")
    stamp(tail(360, 130), f"{out}/ornaments/vine-tail.webp")
    stamp(finial(72, 56), f"{out}/ornaments/finial.webp")
    for family in (sets, bosses):
        for name, draw in family.bands.items():
            stamp(1 - draw(960, 108), f"{out}/ornaments/{name}-band.webp")
        for name, draw in family.tails.items():
            stamp(draw(360, 130), f"{out}/ornaments/{name}-tail.webp")
        for name, draw in family.blocks.items():
            stamp(1 - draw(216), f"{out}/ornaments/{name}-block.webp")
        for name, draw in family.pieces.items():
            stamp(sets.sprig(72, 56, draw), f"{out}/ornaments/over-{name}.webp")
