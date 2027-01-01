"""Engraves a figure as a hand would: one stroke after the other.

A figure comes as its picture and its distance from the camera. The strokes of
the first set go round its limbs, across the way they bend most. Fur gets short
ones along its growth instead. Where it is darker a second and a third set cross
them. Each stroke swells in the shade and runs out towards the light, which is
bare paper."""
import numpy as np
from numba import njit
from PIL import Image
from scipy import ndimage as nd
from engrave import light, smooth


def read(path, dusty):
    """Grey, distance in metres and outline of a figure that qaSolo and qaFar have drawn."""
    far = np.asarray(Image.open(path + "-z.webp").convert("RGB"), np.float32)
    shown = np.asarray(Image.open(path + "-c.webp").convert("RGB"), np.float32)
    grey = shown @ np.array([.35, .45, .2], np.float32) / 255
    grey = np.maximum(grey, 0) ** .5
    # Dust and smoke are as good as white.
    solid = far[..., 2] < 20
    if dusty:
        solid &= shown.min(2) < 190
    solid = nd.binary_closing(nd.binary_opening(solid, iterations=1), iterations=3)
    parts, n = nd.label(solid)
    solid = parts == np.bincount(parts.ravel())[1:].argmax() + 1
    z = (far[..., 0] + far[..., 1] / 255) * 16 / 255
    sure = solid & (far[..., 2] < 1)
    near = nd.distance_transform_edt(~sure, return_distances=False, return_indices=True)
    # Single splats that stick out or glitter would be specks.
    return nd.median_filter(grey[tuple(near)], 5), nd.median_filter(z[tuple(near)], 5), solid


def spread(a, mask, size):
    return nd.gaussian_filter(a * mask, size) / (nd.gaussian_filter(mask, size) + 1e-4)


def flow(height, mask, size, bow=.75):
    """The way the first strokes go, as an angle: across each limb, arched as it is round."""
    z = spread(height, mask, size)
    gy, gx = np.gradient(z)
    yy, yx = np.gradient(gy)
    _, xx = np.gradient(gx)
    # Twice the angle, so that both ways along a stroke are the same way.
    strong = np.hypot(xx - yy, 2 * yx)
    c, s = xx - yy, 2 * yx
    bend = -np.sign(xx + yy)
    c, s = c * bend * -1, s * bend * -1
    for k in (size * .7, size * 2, size * 5):
        c = c + .5 * spread(c, mask, k)
        s = s + .5 * spread(s, mask, k)
    a = .5 * np.arctan2(s, c)
    # The direction of the sharpest bend is where the second derivative is most negative.
    a += np.pi / 2
    length = np.sqrt(gx * gx + gy * gy + 1)
    along = (gx * np.cos(a) + gy * np.sin(a)) / length
    return a + bow * along * np.sign(np.cos(a) + 1e-6), strong


def growth(grey, mask, fine=1.2, wide=7.):
    """The way fur lies in the picture, and how surely."""
    g = nd.gaussian_filter(grey, fine)
    gy, gx = np.gradient(g)
    xx, yy, xy = (spread(v, mask, wide) for v in (gx * gx, gy * gy, gx * gy))
    sure = np.hypot(xx - yy, 2 * xy) / (xx + yy + 1e-7)
    return .5 * np.arctan2(2 * xy, xx - yy) + np.pi / 2, sure


@njit(cache=True)
def trace(angle, dark, part, taken, gap, least, longest, seeds, jitter, near):
    """Strokes along `angle`, `gap` apart. Each is a run of (y, x); `ends` cuts them up."""
    h, w = angle.shape
    points, ends = [(0., 0.)][:0], [0]
    r = gap * near
    R = int(r) + 1
    for k in range(len(seeds)):
        sy, sx = seeds[k, 0], seeds[k, 1]
        iy, ix = int(sy), int(sx)
        if taken[iy, ix] or dark[iy, ix] < least or part[iy, ix] == 0:
            continue
        reach = longest * (.45 + jitter[k] * .55) / 2
        run = [(0., 0.)][:0]
        for way in (1., -1.):
            y, x, px, py = sy, sx, 0., 0.
            half = [(0., 0.)][:0]
            for i in range(int(reach)):
                iy, ix = int(y), int(x)
                if iy < 1 or ix < 1 or iy >= h - 1 or ix >= w - 1 or part[iy, ix] != part[int(sy), int(sx)] or taken[iy, ix] or dark[iy, ix] < least * .8:
                    break
                a = angle[iy, ix]
                dx, dy = np.cos(a) * way, np.sin(a) * way
                if i and dx * px + dy * py < 0:
                    dx, dy = -dx, -dy
                if i:
                    # A hand doesn't turn on the spot.
                    dx, dy = dx * .35 + px * .65, dy * .35 + py * .65
                    n = np.sqrt(dx * dx + dy * dy) + 1e-9
                    dx, dy = dx / n, dy / n
                px, py = dx, dy
                half.append((y, x))
                y += dy
                x += dx
            if way > 0:
                run = half[::-1]
            else:
                run = run + half[1:]
        if len(run) < gap * 1.6:
            continue
        for y, x in run:
            points.append((y, x))
            iy, ix = int(y), int(x)
            for dy in range(-R, R + 1):
                for dx in range(-R, R + 1):
                    if dy * dy + dx * dx <= r * r and 0 <= iy + dy < h and 0 <= ix + dx < w:
                        taken[iy + dy, ix + dx] = True
        ends.append(len(points))
    return points, ends


@njit(cache=True)
def cut(ink, points, ends, dark, thin, thick, taper):
    h, w = ink.shape
    for k in range(len(ends) - 1):
        a, b = ends[k], ends[k + 1]
        for i in range(a, b):
            y, x = points[i]
            d = dark[int(y), int(x)]
            end = min(1., (min(i - a, b - 1 - i) + .6) / taper)
            r = (thin + (thick - thin) * d) * end / 2
            R = int(r + 1.5)
            for iy in range(max(0, int(y) - R), min(h, int(y) + R + 1)):
                for ix in range(max(0, int(x) - R), min(w, int(x) + R + 1)):
                    c = r - np.sqrt((iy - y) ** 2 + (ix - x) ** 2) + .5
                    c = min(1., max(0., c)) * min(1., r * 2)
                    if c > ink[iy, ix]:
                        ink[iy, ix] = c


def strokes(ink, angle, dark, part, gap, least, longest, thin, thick, taper, seed, taken=None, near=.9):
    rng = np.random.default_rng(seed)
    ys, xs = np.where((dark > least) & (part > 0))
    pick = rng.permutation(len(ys))[:int(len(ys) * 1.0)]
    seeds = np.stack([ys[pick], xs[pick]], 1).astype(np.float64)
    taken = np.zeros(ink.shape, np.bool_) if taken is None else taken
    points, ends = trace(angle.astype(np.float64), dark.astype(np.float64), part.astype(np.int32), taken, float(gap), float(least), float(longest), seeds, rng.random(len(seeds)), float(near))
    if len(points):
        cut(ink, np.array(points), np.array(ends), np.clip((dark - least) / (1 - least), 0, 1).astype(np.float64), float(thin), float(thick), float(taper))
    return taken


def figure(grey, far, solid, high, flip=False, pad=8):
    """It alone, `high` pixels high: its outline, its picture and its distance."""
    ys, xs = np.where(solid)
    at = np.s_[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    size = high / (ys.max() + 1 - ys.min())
    fit = lambda a, o=1: np.pad(nd.zoom(nd.gaussian_filter(a[at].astype(np.float32), .35 / size if size < 1 else 0), size, order=o), pad)
    mask = (fit(solid) > .5).astype(np.float32)
    tone = fit(grey)
    depth = nd.zoom(far[at], size, order=1)
    depth = np.pad(depth, pad, mode="edge")
    if flip:
        mask, tone, depth = mask[:, ::-1], tone[:, ::-1], depth[:, ::-1]
    return mask, tone, depth, size


def engrave_figure(path, high, scale, fur=0., unit=1., seed=1, flip=False, crop=None, faces=(), finer=.68):
    """`scale`: pixels of the capture to a metre. Faces are cut finer than bodies:
    each is its middle and its size, as parts of the figure's width and height."""
    ink, mask, form = plate(path, high, scale, fur, unit, seed, flip, 1., crop)
    if faces:
        fine, *_ = plate(path, high, scale, fur * .6, unit * finer, seed + 9, flip, 2.4, crop, pad=round(8 * unit))
        h, w = ink.shape
        y, x = np.mgrid[0:h, 0:w].astype(np.float32)
        near = np.zeros_like(ink)
        for fx, fy, size in faces:
            fx = 1 - fx if flip else fx
            # They were measured on the whole figure.
            fy, size = (v / (crop or 1) for v in (fy, size))
            near = np.maximum(near, smooth(1.08, .92, np.hypot(x / w - fx, (y / h - fy) * h / w) * w / (size * h)))
        ink = ink * (1 - near) + fine * near
    return ink, mask, form


def plate(path, high, scale, fur, unit, seed, flip, detail, crop, gain=1., pad=None):
    grey, far, solid = read(path, not path.endswith("hero"))
    if crop is not None:
        solid = solid.copy()
        solid[round(crop * solid.shape[0]):] = False
    mask, tone, depth, size = figure(grey, far, solid, high, flip, round(8 * unit) if pad is None else pad)
    height = -depth * scale * size
    height -= height[mask > 0].min()
    on = mask > 0
    edge = nd.distance_transform_edt(on)
    # Where one limb passes in front of another there is a step.
    # The line belongs to the one in front, and lies on what is behind it.
    gentle = spread(height, mask, .6 * unit)
    drop = nd.maximum_filter(gentle, round(2.2 * unit) | 1) - gentle
    ridge = smooth(9., 17., drop / unit) * on
    form = spread(height, mask, 3.2 * unit)
    fine = spread(height, mask, 1.5 * unit)
    lit = lambda z: light(np.where(on, z, form.min() - 60 * unit), ambient=.30, sun=(-.6, -.55, .58), reach=90 * unit, soft=5 * unit)
    bright = .55 * lit(form) + .45 * lit(fine)
    # The colours count a little, and in a face a lot: dark eyes, open mouths.
    middle = spread(tone, mask, high * .03)
    wide = np.sqrt(spread((tone - middle) ** 2, mask, high * .05)) + .012
    local = np.clip((nd.gaussian_filter(tone, .9 * unit) - middle) / wide, -2.5, 2.5)
    bright = np.clip(.04 + bright * .96 / (1 + .35 * (detail - 1)) + (.25 * (detail > 1)) + local * .13 * detail, 0, 1)
    dark = np.clip((1 - bright) * gain, 0, 1)
    dark = np.where(on, dark, 0)
    dark = nd.gaussian_filter(dark, .9 * unit)
    # ---- The sets of strokes
    part = np.where(on & (ridge < .5), 1, 0)
    round_, _ = flow(form, mask, high * .016)
    lies, sure = growth(tone, mask, 1.1 * unit, high * .012)
    hairy = np.clip(smooth(.42, .62, spread(sure, mask, high * .02)) * fur, 0, 1)
    c = np.cos(2 * round_) * (1 - hairy) + np.cos(2 * lies) * hairy * 1.3
    s = np.sin(2 * round_) * (1 - hairy) + np.sin(2 * lies) * hairy * 1.3
    first = .5 * np.arctan2(s, c)
    ink = np.zeros_like(dark)
    u = unit
    bare = np.where(hairy > .5, 0, dark)
    strokes(ink, first, bare, part, 2.4 * u, .12, 90 * u, .4 * u, 1.75 * u, 9 * u, seed)
    strokes(ink, first + .95, bare, part, 2.7 * u, .5, 60 * u, .5 * u, 1.5 * u, 7 * u, seed + 1)
    strokes(ink, first - .75, bare, part, 2.9 * u, .8, 40 * u, .5 * u, 1.5 * u, 6 * u, seed + 2)
    wool = np.where(hairy > .5, dark + .1, 0)
    strokes(ink, first, wool, part, 2.2 * u, .16, 26 * u, .45 * u, 1.9 * u, 9 * u, seed + 3)
    strokes(ink, first + .22, wool, part, 2.6 * u, .6, 22 * u, .5 * u, 1.9 * u, 8 * u, seed + 4)
    # ---- What is drawn rather than shaded: the outline, the steps, the features
    shade = nd.gaussian_filter(dark, 3 * u)
    rim = smooth((1.5 + .9 * smooth(.2, .55, shade)) * u, 1. * u, edge) * on
    ink = np.maximum(ink, rim)
    ink = np.maximum(ink, smooth(.35, .8, ridge) * (.55 + .45 * smooth(.25, .6, shade)))
    lines = np.zeros_like(ink)
    for a in (.8, 1.5):
        d = nd.gaussian_filter(tone, a * 1.7 * u) - nd.gaussian_filter(tone, a * u)
        lines = np.maximum(lines, smooth(.16, .5, d / wide * detail))
    # A line is long. What isn't is a speck.
    marks, n = nd.label(lines > .3, np.ones((3, 3)))
    boxes = nd.find_objects(marks)
    long = np.array([False] + [np.hypot(b[0].stop - b[0].start, b[1].stop - b[1].start) > 11 * u for b in boxes])
    lines = nd.gaussian_filter(lines * nd.maximum_filter(long[marks], 3), .5) * on * (1 - .85 * hairy)
    ink = np.maximum(ink, lines)
    return ink, mask, form


# Each one: pixels to a metre, how furry, and where the faces are.
CAST = dict(chimera=(361, .8, ((.2, .42, .19), (.56, .2, .16))), cyclops=(395, .15, ((.53, .17, .17),)), hero=(1184, .35, ((.61, .46, .08), (.55, .6, .1))),
            bear=(235, 1., ((.21, .2, .25),)), centipede=(654, .3, ((.5, .6, .5),)))


if __name__ == "__main__":
    import sys
    folder, name, out, high = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
    scale, fur, faces = CAST[name]
    ink, *_ = engrave_figure(f"{folder}/{name}", high, scale, fur, 2., faces=faces, finer=.5 if name == "hero" else .68)
    h, w = (v // 2 * 2 for v in ink.shape)
    Image.fromarray(((1 - ink[:h, :w].reshape(h // 2, 2, w // 2, 2).mean((1, 3))) * 255).astype("uint8")).save(out)
