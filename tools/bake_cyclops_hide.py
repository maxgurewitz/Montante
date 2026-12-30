"""Bake the relief of the Mistaken Cyclops's hide, as one tile that repeats.

Usage: python3 tools/bake_cyclops_hide.py [src/cyclops-hide.webp]

An elephant's skin is a net of cracks: long folds that run around a limb, plates
between them, and a fine net of pores on every plate. No photograph is used.
Red and green hold the slope of the surface, and blue how deep a crack is.
"""
import sys

import numpy as np
from PIL import Image

size = 512
rng = np.random.default_rng(71)
axis = (np.arange(size) + .5) / size
U, V = np.meshgrid(axis, axis)


def waves(seed, octaves=5, start=2, fade=.55):
    """Soft noise that repeats, built in the frequency domain."""
    local = np.random.default_rng(seed)
    f = np.fft.fftfreq(size) * size
    fx, fy = np.meshgrid(f, f)
    r = np.hypot(fx, fy)
    spectrum = np.zeros((size, size), complex)
    for k in range(octaves):
        band = np.exp(-((r - start * 2**k) / (start * 2**k * .45 + .5))**2)
        spectrum += fade**k * band * np.exp(2j * np.pi * local.random((size, size))) / np.sqrt(band.sum() + 1e-9)
    field = np.fft.ifft2(spectrum).real
    return (field - field.mean()) / field.std()


def cells(across, down, seed, jitter=.92):
    """Distance to the nearest border between cells, and a number for each cell."""
    local = np.random.default_rng(seed)
    ox, oy, tone = (local.random((down, across)) for _ in range(3))
    wx = U + .016 * waves(seed + 1, 3) + .0022 * waves(seed + 2, 2, 12)
    wy = V + .012 * waves(seed + 3, 3) + .0020 * waves(seed + 4, 2, 12)
    gx, gy = wx * across, wy * down
    cx, cy = np.floor(gx).astype(int), np.floor(gy).astype(int)
    first, second, name = np.full(U.shape, 9.), np.full(U.shape, 9.), np.zeros(U.shape)
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            i, j = cx + dx, cy + dy
            m, n = i % across, j % down
            d = np.hypot(i + .5 + jitter * (ox[n, m] - .5) - gx, j + .5 + jitter * (oy[n, m] - .5) - gy)
            nearer = d < first
            second = np.where(nearer, first, np.minimum(second, d))
            name = np.where(nearer, tone[n, m], name)
            first = np.where(nearer, d, first)
    return second - first, name


def step(x, low, high):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


# Cells are wider than they are tall, because the folds run around him.
fold, a = cells(4, 9, 11)
plate, b = cells(11, 19, 23)
pore, c = cells(34, 52, 37)
strength = step(waves(5, 3, 1), -1.1, 1.0)
deep = np.exp(-(fold / (.040 + .025 * strength))**1.2) * (.30 + .45 * strength)
crack = np.exp(-(plate / .085)**1.15) * (.50 + .50 * step(waves(6, 3, 2), -1.2, .8))
fine = np.exp(-(pore / .16)**1.3)
height = -1.0 * deep - .52 * crack - .17 * fine
height += .40 * step(fold, 0, .8) + .34 * step(plate, 0, .8) + .10 * step(pore, 0, .8)
height += .10 * a + .07 * b + .05 * c + .02 * waves(8, 3, 16)
# Scratches and old scars, a few of them.
for k in range(9):
    x0, y0, turn, length = rng.random(), rng.random(), rng.random() * np.pi, .05 + .10 * rng.random()
    dx, dy = (U - x0 + .5) % 1 - .5, (V - y0 + .5) % 1 - .5
    s, t = dx * np.cos(turn) + dy * np.sin(turn), -dx * np.sin(turn) + dy * np.cos(turn)
    t = t - 1.8 * s * s
    height += .28 * np.exp(-(t / .0035)**2) * np.exp(-(s / length)**4)

down, right = [(np.roll(height, -1, k) - np.roll(height, 1, k)) / 2 for k in (0, 1)]
# A soft limit, so that the deepest crack doesn't use up the whole range.
slope = [np.tanh(g * 2.4) * .5 + .5 for g in (right, -down)]
cavity = np.clip(.90 * deep + .62 * crack + .26 * fine, 0, 1)
image = np.dstack([*slope, 1 - cavity])
out = sys.argv[1] if len(sys.argv) > 1 else "src/cyclops-hide.webp"
Image.fromarray((np.clip(image, 0, 1) * 255).astype(np.uint8)).save(out, quality=88, method=6)
