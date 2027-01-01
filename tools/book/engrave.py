"""Turns a relief into a copperplate engraving.

A plate is a height map and a tone map, both the size of the picture. The lines
run where level, slightly tilted planes would cut the relief, so that they bend
round whatever stands out of it. They swell with the darkness, and a second and
third set crosses them where one alone can't get dark enough."""
import numpy as np
from scipy import ndimage as nd


def grid(h, w):
    return np.mgrid[0:h, 0:w].astype(np.float32)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def light(height, ambient=.34, sun=(-.55, -.62, .62), reach=130, soft=3):
    """How bright each place of a relief is, 0 to 1, with the shadows that it throws."""
    sx, sy, sz = np.array(sun) / np.linalg.norm(sun)
    gy, gx = np.gradient(nd.gaussian_filter(height, .8))
    facing = np.clip((-gx * sx - gy * sy + sz) / np.sqrt(gx * gx + gy * gy + 1), 0, 1)
    # Walk towards the sun, and see whether anything stands in its way.
    flat = np.hypot(sx, sy)
    ux, uy, rise = sx / flat, sy / flat, sz / flat
    over = np.full_like(height, -1e9)
    for d in np.unique(np.round(np.geomspace(2, reach, 34))):
        dy, dx = int(round(-uy * d)), int(round(-ux * d))
        over = np.maximum(over, shifted(height, dy, dx) - rise * d)
    lit = 1 - smooth(-soft, soft, over - height)
    # Corners and hollows get less of the sky.
    hollow = np.zeros_like(height)
    for s, k in ((6, .5), (18, .35), (48, .3)):
        hollow += k * np.clip((nd.gaussian_filter(height, s) - height) / (s * 1.1), 0, 1)
    return np.clip(facing / sz * (1 - ambient) * lit + ambient * (1 - hollow * 1.5) * (.75 + .25 * facing), 0, 1)


def shifted(a, dy, dx):
    """a, moved by (dy, dx), with its rim drawn out."""
    h, w = a.shape
    ys, xs = np.clip(np.arange(h) - dy, 0, h - 1), np.clip(np.arange(w) - dx, 0, w - 1)
    return a[ys][:, xs]


def strokes(phase, dark):
    """Ink of one set of lines, each as wide as `dark` asks. Anti-aliased."""
    gy, gx = np.gradient(phase)
    slope = np.maximum(np.hypot(gx, gy), 1e-4)
    off = np.abs(phase - np.round(phase))
    # Where the lines crowd together they would clog, and run out instead.
    crowd = smooth(.42, .3, slope)
    return np.clip((dark / 2 - off) / slope + .5, 0, 1) * (dark > .02) * crowd + dark * (1 - crowd)


def engrave(height, bright, pitch=9., tilt=.62, blank=None, waver=.5, seed=3):
    """Ink, 0 to 1, of stone: ruled lines, crossed in the shade, and never solid black.
    `blank` is where no line goes."""
    h, w = height.shape
    y, x = grid(h, w)
    rng = np.random.default_rng(seed)
    # A hand isn't a ruling machine.
    shake = nd.gaussian_filter(rng.standard_normal((h, w)).astype(np.float32), 30)
    shake *= waver * pitch * .2 / shake.std()
    # Lines bend with large forms. At an edge they stop, rather than climb it.
    z = nd.gaussian_filter(nd.median_filter(height[::4, ::4], 9), 5).repeat(4, 0).repeat(4, 1)[:h, :w]
    z = nd.gaussian_filter(z, 3)
    gy, gx = np.gradient(z)
    z = z * tilt
    # Each line begins and ends by itself, not all at one border.
    ragged = nd.gaussian_filter(rng.standard_normal((h, w)).astype(np.float32), (.8, 9))
    dark = nd.gaussian_filter(1 - bright, 1.2) + ragged / ragged.std() * .035
    first = strokes((y + z + shake) / pitch, np.where(dark > .17, np.clip(.08 + dark * .58, 0, .64), 0))
    # Only a broad shadow is crossed. In a narrow one the crossing would look like rope.
    broad = np.minimum(dark, nd.gaussian_filter(dark, pitch * 1.5) + .1)
    second = strokes((x * .72 + y * .69 + z - shake) / (pitch * 1.06), np.where(broad > .55, np.clip(dark * .46, 0, .42), 0))
    third = strokes((x * .78 - y * .62 + z) / (pitch * 1.1), np.where(broad > .86, .3, 0))
    ink = np.maximum(np.maximum(first, second), third)
    # Where the stone steps down, a line: thin in the light and heavy in the shade.
    step = nd.maximum_filter(height, 5) - nd.gaussian_filter(height, .6)
    line = smooth(3.6, 7.5, step) * np.where(dark > .45, 1, .8)
    ink = np.maximum(ink, line * .95)
    return ink if blank is None else ink * (1 - blank)


def inflate(mask, depth):
    """A puffed-up form with this outline, as deep as `depth` in its middle."""
    inside = nd.distance_transform_edt(mask > .5).astype(np.float32)
    t = np.clip(inside / depth, 0, 1)
    return depth * np.sqrt(1 - (1 - t) ** 2)
