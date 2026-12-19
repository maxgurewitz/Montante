"""Regenerate the periodic noise source for bake_atmosphere.mjs. Requires NumPy."""
from pathlib import Path

import numpy as np

size = 512
rng = np.random.default_rng(1438)
freq = size * np.hypot(np.fft.fftfreq(size)[:, None], np.fft.rfftfreq(size))


def cloud(scale, falloff, cutoff):
    spectrum = np.fft.rfft2(rng.standard_normal((size, size)))
    spectrum *= np.exp(-(freq / cutoff) ** 2) / (scale**2 + freq**2) ** (falloff / 2)
    field = np.fft.irfft2(spectrum)
    return (field - field.mean()) / field.std()


layers = np.stack([cloud(2.6, 1.95, 34), cloud(6, 1.7, 63), cloud(14, 1.6, 94)], axis=2)
# Average 4x4 samples per texel. The source is checked in so a normal bake
# and the CI freshness check only need Node.
rgb = layers.reshape(128, 4, 128, 4, 3).mean(axis=(1, 3))
Path(__file__).with_name("cloud-noise.bin").write_bytes(
    np.clip(128 + 44 * rgb, 0, 255).astype(np.uint8).tobytes()
)
