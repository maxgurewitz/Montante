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
