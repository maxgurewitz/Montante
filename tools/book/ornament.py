"""Printers' ornaments: scrolling vines, bands, letter blocks and corners.

Every shape is a mask (1 = the vine, 0 = the ground). A woodcut prints the
ground and leaves the vine white. The cover presses the same vines into leather."""
import math
import numpy as np
from PIL import Image, ImageDraw

FINE = 4  # drawn this much larger, then averaged


class Plate:
    """Coordinates are in the units of the finished picture, y down."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.image = Image.new("L", (round(w * FINE), round(h * FINE)), 0)
        self.pen = ImageDraw.Draw(self.image)

    def shape(self, points, ink=255):
        self.pen.polygon([(x * FINE, y * FINE) for x, y in points], fill=ink)

    def disc(self, x, y, r, ink=255):
        self.pen.ellipse([(x - r) * FINE, (y - r) * FINE, (x + r) * FINE, (y + r) * FINE], fill=ink)

    def box(self, x0, y0, x1, y1, ink=255):
        self.pen.rectangle([x0 * FINE, y0 * FINE, x1 * FINE - 1, y1 * FINE - 1], fill=ink)

    def stroke(self, points, widths, ink=255):
        for (x, y), w in zip(points, widths):
            self.disc(x, y, w / 2, ink)
        for i in range(len(points) - 1):
            (x0, y0), (x1, y1) = points[i], points[i + 1]
            d = math.hypot(x1 - x0, y1 - y0) or 1
            nx, ny = (y0 - y1) / d / 2, (x1 - x0) / d / 2
            a, b = widths[i], widths[i + 1]
            self.shape([(x0 + nx * a, y0 + ny * a), (x1 + nx * b, y1 + ny * b), (x1 - nx * b, y1 - ny * b), (x0 - nx * a, y0 - ny * a)], ink)

    def mask(self):
        small = self.image.resize((round(self.w), round(self.h)), Image.BOX)
        return np.asarray(small, np.float32) / 255


def leaf(plate, x, y, angle, length, width, curl=.5, veins=True):
    """An acanthus leaf: lobes along a bent spine, and a vein cut out of it."""
    spine, a = [], angle
    for i in range(21):
        spine.append((x, y, a))
        x += math.cos(a) * length / 20
        y += math.sin(a) * length / 20
        a += curl / 20 * (1 + i / 12)
    sides = ([], [])
    for i, (px, py, pa) in enumerate(spine):
        t = i / 20
        body = math.sin(math.pi * min(1, t * .93 + .07)) ** .75 * (1 - .35 * t)
        lobe = .74 + .26 * abs(math.sin(t * math.pi * 3.5))
        half = width / 2 * body * lobe
        for side, s in ((sides[0], 1), (sides[1], -1)):
            side.append((px - math.sin(pa) * half * s, py + math.cos(pa) * half * s))
    plate.shape(sides[0] + sides[1][::-1])
    if veins and width > 5:
        plate.stroke([(px, py) for px, py, _ in spine[2:16]], [max(.5, width * .09 * (1 - i / 15)) for i in range(14)], 0)


def flower(plate, x, y, r, petals=6, turn=0):
    for i in range(petals):
        a = turn + i * 2 * math.pi / petals
        plate.disc(x + math.cos(a) * r * .58, y + math.sin(a) * r * .58, r * .42)
    for i in range(petals):
        a = turn + (i + .5) * 2 * math.pi / petals
        plate.stroke([(x + math.cos(a) * r * .3, y + math.sin(a) * r * .3), (x + math.cos(a) * r, y + math.sin(a) * r)], [r * .09] * 2, 0)
    plate.disc(x, y, r * .3, 0)
    plate.disc(x, y, r * .2)


def scroll(plate, x, y, r, start, turn, thick, turns=1.35, leaves=True, bloom=True):
    """A vine that winds in to (x, y) from `start`, an angle on its rim."""
    n, points, widths = 90, [], []
    for i in range(n + 1):
        t = i / n
        a = start + turn * t * turns * 2 * math.pi
        rr = r * (1 - t) ** .8 * .84 + r * .16
        points.append((x + math.cos(a) * rr, y + math.sin(a) * rr))
        widths.append(thick * (1 - .55 * t))
    plate.stroke(points, widths)
    if leaves:
        for k, (t, out, size) in enumerate([(.05, 1, .6), (.14, -1, .5), (.22, 1, .55), (.34, -1, .4), (.4, 1, .45), (.55, 1, .32)]):
            i = round(t * n)
            (px, py), (qx, qy) = points[i], points[min(n, i + 2)]
            along = math.atan2(qy - py, qx - px)
            side = -turn * out
            leaf(plate, px, py, along + side * 1.05, r * size * 1.05, r * size * .6, curl=-side * .9, veins=r > 16)
    if bloom:
        flower(plate, *points[-1], r * .25)
    return points


def band(w, h, scrolls, edge=3):
    """The head of a page: a row of scrolls that mirror each other, in a rule."""
    plate = Plate(w, h)
    step = w / 2 / scrolls
    half = Plate(w / 2, h)
    r, middle = min(h * .36, step * .56), h / 2
    for i in range(scrolls):
        x, up = step * (i + .5), 1 if i % 2 else -1
        scroll(half, x, middle, r * 1.02, math.pi if i % 2 else math.pi, up, h * .062)
        # The stem runs on to the next one.
        wave = [(x - step * .5 + step * t / 12, middle + up * h * .36 * math.sin(math.pi * t / 12)) for t in range(13)]
        half.stroke(wave, [h * .05] * 13)
        leaf(half, x + step * .36, middle + up * h * .3, -up * .2, step * .34, h * .17, curl=-up * 1.4)
        for s in (-1, 1):
            half.disc(x + s * step * .46, middle - up * h * .36, h * .035)
            half.disc(x + s * step * .36, middle - up * h * .4, h * .022)
    one = half.mask()
    both = np.concatenate([one[:, ::-1], one], 1)
    out = np.zeros((round(h), round(w)), np.float32)
    out[:, :both.shape[1]] = both
    middle_piece = Plate(w, h)
    flower(middle_piece, w / 2, h / 2, h * .3, 8)
    ring = Plate(w, h)
    ring.disc(w / 2, h / 2, h * .37)
    out = np.maximum(out * (1 - ring.mask()), middle_piece.mask())
    return rule(out, edge)


def rule(mask, edge):
    """A white line just inside the rim of a block, and the rim printed black."""
    e = round(edge)
    for a, b, v in ((0, e, 0), (e, 2 * e, 1), (2 * e, 3 * e, 0)):
        for cut in (np.s_[a:b, a:-a or None], np.s_[-b:-a or None, a:-a or None], np.s_[a:-a or None, a:b], np.s_[a:-a or None, -b:-a or None]):
            mask[cut] = v
    return mask


def block(size, edge=2):
    """The ground of a large first letter. The letter itself is set over it."""
    plate = Plate(size, size)
    s = size
    for i, (x, y) in enumerate([(.28, .28), (.72, .28), (.72, .72), (.28, .72)]):
        scroll(plate, x * s, y * s, s * .215, math.pi / 4 + i * math.pi / 2, 1 if i % 2 else -1, s * .036, 1.3)
    leaf(plate, s * .5, s * .5, -math.pi / 2, s * .4, s * .15, 0)
    leaf(plate, s * .5, s * .5, math.pi / 2, s * .4, s * .15, 0)
    leaf(plate, s * .5, s * .5, 0, s * .4, s * .15, 0)
    leaf(plate, s * .5, s * .5, math.pi, s * .4, s * .15, 0)
    return rule(plate.mask(), edge)


def corner(size):
    """Fills the top left of a square."""
    plate = Plate(size, size)
    s = size
    scroll(plate, s * .36, s * .36, s * .25, math.pi * 1.25, 1, s * .05, 1.3)
    for a, turn in ((0, 1), (math.pi / 2, -1)):
        x, y = (s * .6, s * .17) if a == 0 else (s * .17, s * .6)
        scroll(plate, x, y, s * .12, math.pi + a, turn, s * .035, 1.1, leaves=False)
        leaf(plate, x + math.cos(a) * s * .1, y + math.sin(a) * s * .1, a, s * .28, s * .13, curl=turn * .5)
    leaf(plate, s * .5, s * .5, math.pi / 4, s * .32, s * .17, 0)
    leaf(plate, s * .05, s * .05, math.pi / 4, s * .16, s * .1, 0)
    return plate.mask()


def medallion(w, h):
    """An oval of leafy scrolls with a clear middle, the same on all sides."""
    quarter = Plate(w / 2, h / 2)
    a, b = w / 2, h / 2
    # Measured from the middle of the oval, which is the top left here.
    for x, y, r, start, turn in ((.5, .2, .17, math.pi, 1), (.62, .46, .13, -math.pi / 2, -1), (.3, .62, .17, 0, -1), (.16, .8, .09, math.pi, 1), (.78, .17, .09, math.pi, -1)):
        scroll(quarter, x * a, y * b, r * min(a, b) * 1.25, start, turn, a * .03, 1.25)
    leaf(quarter, 0, b * .68, math.pi / 2, b * .32, a * .24, 0)
    leaf(quarter, a * .68, 0, 0, a * .32, a * .22, 0)
    leaf(quarter, a * .42, b * .42, math.pi * .28, a * .3, a * .15, .4)
    one = quarter.mask()
    half = np.concatenate([one[:, ::-1], one], 1)
    return np.concatenate([half[::-1], half], 0)


def laid(mask, w, h, x, y):
    out = np.zeros((h, w), np.float32)
    mh, mw = mask.shape
    x, y = round(x), round(y)
    out[y:y + mh, x:x + mw] = mask[:h - y, :w - x]
    return out


if __name__ == "__main__":
    import sys
    rows = [band(1000, 120, 4), block(240), corner(240), medallion(360, 460)]
    sheet = np.ones((480 + 140, 1020), np.float32)
    sheet[10:130, 10:1010] = rows[0]
    x = 10
    for m, sense in ((rows[1], 1), (rows[2], 0), (rows[3], 0)):
        sheet[150:150 + m.shape[0], x:x + m.shape[1]] = m if sense else 1 - m
        x += m.shape[1] + 20
    Image.fromarray((sheet * 255).astype("uint8")).save(sys.argv[1])
