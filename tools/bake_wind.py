"""Bake stereo field wind and the feather cloak's glide with NumPy and ffmpeg."""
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
    encode(audio, rate, "field-wind.mp3", "48k")


def glide():
    # A broad pocket of air under the cloak, with irregular little shivers
    # along the trailing feathers. All components wrap at the same sample.
    rate = 24000
    count = 4 * rate
    rng = np.random.default_rng(58113)
    freq = np.fft.rfftfreq(count, 1 / rate)

    def band(low, high):
        noise = np.fft.rfft(rng.standard_normal(count))
        response = (1 - np.exp(-(freq / low)**2)) * np.exp(-(freq / high)**2)
        x = np.fft.irfft(noise * response)
        return x / x.std()

    pressure = .85 + .13 * band(.3, 1.8)
    billow = band(95, 480)
    flutter = band(5, 13)
    sides = []
    for side in range(2):
        lift = np.roll(pressure, side * 1300)
        flicks = np.maximum(0, .6 * flutter + .7 * band(7, 21))
        breath = .49 * billow + .33 * band(125, 620) + .32 * band(630, 1950)
        rustle = .12 * band(1800, 5650) * (.8 + flicks) * (1 + .22 * band(30, 90))
        air = (breath + rustle) * lift * (1 + .073 * flutter)

        # Play the spread once before entering the loop at half a second.
        attack = air[-rate // 2:].copy()
        t = np.arange(len(attack)) / rate
        swell = np.exp(-((t - .134 - side * .015) / .094)**2)
        attack *= 1 + .9 * swell
        attack += (.57 * band(100, 335)[:len(t)] + .21 * band(800, 4000)[:len(t)]) * swell
        attack *= 1 - np.exp(-t / .036)
        sides.append(np.concatenate((attack, air)))
    audio = np.column_stack(sides)
    encode(.87 * audio / np.max(np.abs(audio)), rate, "feather-glide.mp3", "80k")


def encode(audio, rate, filename, bitrate):
    target = Path(__file__).resolve().parents[1] / "src" / filename
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(rate),
                    "-ac", "2", "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", bitrate, str(target)],
                   input=audio.astype("<f4").tobytes(), check=True)


if __name__ == "__main__":
    bake()
    glide()
