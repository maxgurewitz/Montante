"""Bake the looping stereo field wind with NumPy and ffmpeg."""
from pathlib import Path
import subprocess

import numpy as np


def bake():
    rate, window, hop = 24000, 2048, 512
    frames = 1728
    count = frames * hop
    rng = np.random.default_rng(41603)
    audio = np.zeros((count, 2))
    taper = np.hanning(window)
    frequency = np.maximum(1., np.fft.rfftfreq(window, 1 / rate))
    highpass = 1 / (1 + (53 / frequency) ** 3)
    spread = .18 + .35 * frequency / (frequency + 480)

    # Broad fronts carry a low rush and a hollow resonance that rises with
    # pressure. Small eddies ride their shoulders at different times in stereo.
    for frame in range(frames):
        phase = frame / frames
        angle = 2 * np.pi * phase
        gust = 0.
        for center, width, strength in [(.08, .066, .66), (.34, .084, .94),
                                         (.52, .043, .39), (.74, .070, .81), (.91, .032, .30)]:
            distance = (phase - center + .5) % 1 - .5
            gust += strength * np.exp(-.5 * (distance / width) ** 2)
        core = rng.standard_normal(window)
        for side in range(2):
            eddy = np.sin(5 * angle + .75 * side + .8 * np.sin(3 * angle))
            throat = 285 + 469 * gust + 48 * eddy
            body = .81 / (1 + (frequency / (230 + 90 * gust)) ** 2)
            hollow = .82 * np.exp(-.5 * (np.log(frequency / throat) / .29) ** 2)
            air = (.040 + .043 * gust) * np.exp(-.5 * (np.log(frequency / 1280) / .53) ** 2)
            spectrum = (np.fft.rfft(core) * np.sqrt(1 - spread ** 2)
                        + np.fft.rfft(rng.standard_normal(window)) * spread)
            pressure = (.54 + .44 * gust) * (1 + .06 * eddy)
            block = np.fft.irfft(spectrum * highpass * (body + hollow + air)) * taper * pressure
            # Wrap the overlap itself so there is no join, quiet gap or repeated attack.
            start = frame * hop
            head = min(window, count - start)
            audio[start:start + head, side] += block[:head]
            audio[:window - head, side] += block[head:]
    audio *= .80 / np.max(np.abs(audio))
    target = Path(__file__).resolve().parents[1] / "src" / "field-wind.mp3"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(rate),
                    "-ac", "2", "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", "48k", str(target)],
                   input=audio.astype("<f4").tobytes(), check=True)


if __name__ == "__main__":
    bake()
