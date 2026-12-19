"""Bake tileable layers of cloud cover, wisps and turbulence. Requires numpy and ffmpeg."""
from pathlib import Path
import subprocess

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
rgb = np.clip(128 + 44 * layers, 0, 255).astype(np.uint8)
out = Path(__file__).resolve().parents[1] / "src" / "clouds.jpg"
subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24",
                "-s", f"{size}x{size}", "-i", "-", "-frames:v", "1", "-q:v", "2", "-pix_fmt", "yuvj444p", str(out)],
               input=rgb.tobytes(), check=True)
