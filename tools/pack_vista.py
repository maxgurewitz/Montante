"""Turns what bake_vista.cpp wrote into the pictures that the game loads.

    python3 tools/pack_vista.py <folder>
"""
import pathlib
import sys

import numpy as np
from PIL import Image

folder, out = pathlib.Path(sys.argv[1]), pathlib.Path(__file__).parent.parent / "src/vista"
land, clouds = (640, 6144, 3), (384, 4096, 3)
# The slopes and the hours are numbers, not colors, so every channel keeps its
# full size. WebP would halve two of the three.
for name, size, quality in [("tone", land, 62), ("shape", land, 87), ("when", land, 78), ("cloudA", clouds, 72), ("cloudB", clouds, 66)]:
    pixels = np.fromfile(folder / f"{name}.rgb", np.uint8).reshape(size)
    file = out / f"{name}.avif"
    Image.fromarray(pixels).save(file, quality=quality, subsampling="4:4:4", range="full", speed=4)
    off = np.abs(np.asarray(Image.open(file).convert("RGB")).astype(int) - pixels).mean((0, 1))
    print(file.name, file.stat().st_size // 1024, "KB, off by", off.round(2))

# Two small maps for what moves: how far it is to the shore and whether that is
# rock, seen from above, and the skyline with its snow, for each direction. They
# need scipy. At the end it prints where the swell breaks on rock, for `rocks` in
# vista.ts: direction and height in degrees, then how tall and wide the spray is.
from scipy.ndimage import distance_transform_edt, maximum_filter, uniform_filter  # noqa: E402

with open(folder / "land.bin", "rb") as file:
    n = int(np.fromfile(file, np.int32, 1)[0])
    height = np.fromfile(file, np.float32, n * n).reshape(n, n)
span, few, reach = 64000, 4, 26000
cell, m = span / n, n // few
low = height.reshape(m, few, m, few).mean((1, 3))
dry = low > .3
away, nearest = distance_transform_edt(~dry, return_indices=True)
away *= cell * few
steep = maximum_filter(np.where(dry, np.hypot(*np.gradient(low, cell * few)), 0), 5)
rock = uniform_filter(np.clip((steep[nearest[0], nearest[1]] - .35) / .5, 0, 1), 9)
part = slice(m // 2 - int(reach / (cell * few)), m // 2 + int(reach / (cell * few)))
coast = np.stack([255 * np.sqrt(np.clip(away / 4000, 0, 1)), 255 * rock, 0 * rock], -1)[part, part].astype(np.uint8)
Image.fromarray(coast).resize((768, 768), Image.BILINEAR).save(out / "coast.webp", lossless=True, quality=100)

tone, shape, when = (np.fromfile(folder / f"{name}.rgb", np.uint8).reshape(land) for name in ("tone", "shape", "when"))
top, columns = (shape[..., 2] > 128).argmax(0), np.arange(land[1])
rise = 25 - (top + .5) / land[0] * 40
below = np.stack([tone[np.minimum(top + j, land[0] - 1), columns] for j in range(3, 14)]).astype(float).mean(0)
snow = np.clip((below.min(-1) - 120) / 60, 0, 1)
line = np.stack([np.clip((rise + 2) / 27, 0, 1) * 255, snow * 255, when[np.minimum(top + 4, land[0] - 1), columns, 2]], -1).reshape(2048, 3, 3).mean(1)
Image.fromarray(np.repeat(line[None].round().astype(np.uint8), 4, 0)).save(out / "skyline.webp", lossless=True, quality=100)

cliffs = []
for az in np.arange(-180, 180, .5):
    a, r = np.radians(az), np.arange(3300, 27000, 12.)
    x, y = ((r * f(a) + span / 2) / cell for f in (np.sin, np.cos))
    ground = height[np.clip(y, 0, n - 1).astype(int), np.clip(x, 0, n - 1).astype(int)]
    up = np.arctan2(np.maximum(ground, 0) - r * r / 14600000 - 640, r)
    seen = up >= np.maximum.accumulate(up) - 1e-4
    for i in np.where((ground[1:] > .3) & (ground[:-1] <= .3) & seen[:-1])[0]:
        if i + 40 < len(r) and ground[i + 1:i + 20].max() > 70:
            cliffs.append((az, np.degrees(up[i]), r[i], ground[i + 1:i + 40].max()))
rocks = []
for az, el, r, high in sorted(cliffs, key=lambda c: -min(c[3], 700) / c[2]):
    wide = min(2.6, max(.55, 13200 / r))
    if len(rocks) < 16 and all(abs(az - b[0]) > .62 * (wide + b[3]) or abs(el - b[1]) > .6 for b in rocks):
        rocks.append((az, el, min(1.9, 14175 / r), wide))
print("rocks:", [[round(float(v), 4) for v in (az, el, tall * .0175, wide * .0175)] for az, el, tall, wide in rocks])
