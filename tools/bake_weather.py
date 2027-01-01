"""Make the sounds of the weather with NumPy and ffmpeg: rain, a downpour, a gale and thunder."""
from pathlib import Path
import subprocess

import numpy as np

rate = 24000
out = Path(__file__).resolve().parents[1] / "src" / "weather"


def noise(rng, count, low, high, slope=0.):
    """Noise between two pitches. It loops, as it is made in whole circles."""
    f = np.fft.rfftfreq(count, 1 / rate)
    shape = (1 - np.exp(-(f / low) ** 2)) * np.exp(-(f / high) ** 2) * np.maximum(f, 20.) ** slope
    x = np.fft.irfft(np.fft.rfft(rng.standard_normal(count)) * shape, count)
    return x / x.std()


def drops(rng, count, many, low, high, loud):
    """Single drops. Each rings for a moment at a pitch of its own."""
    sides = np.zeros((count, 2))
    for _ in range(many):
        pitch = low * (high / low) ** rng.random()
        n = int(rate * (.006 + .030 * rng.random()))
        t = np.arange(n) / rate
        ring = np.sin(2 * np.pi * pitch * t * (1 + 2.2 * t)) * np.exp(-t * (260 + 420 * rng.random()))
        ring[:24] *= np.linspace(0, 1, 24)
        pan, level, at = rng.random(), loud * rng.random() ** 2.4, rng.integers(count)
        where = (at + np.arange(n)) % count
        sides[where, 0] += ring * level * np.sqrt(1 - pan)
        sides[where, 1] += ring * level * np.sqrt(pan)
    return sides


def rain():
    """Light rain on leaves: mostly single drops over a soft hiss."""
    count, rng = 9 * rate, np.random.default_rng(1201)
    swell = 1 + .16 * noise(rng, count, .12, .5)
    hiss = np.column_stack([noise(rng, count, 1500, 7800, -.25) * .050 * swell + noise(rng, count, 320, 1500, -.4) * .020 for _ in "lr"])
    return hiss + drops(rng, count, 2600, 1300, 6200, .34) + drops(rng, count, 420, 420, 1300, .30)


def downpour():
    """Heavy rain: a broad roar, in which single drops are nearly lost."""
    count, rng = 11 * rate, np.random.default_rng(1202)
    sheet = 1 + .20 * noise(rng, count, .10, .7)
    body = np.column_stack([noise(rng, count, 700, 8200, -.35) * .17 * sheet + noise(rng, count, 130, 900, -.5) * .075 * sheet for _ in "lr"])
    return body + drops(rng, count, 7000, 900, 5200, .30) + drops(rng, count, 900, 260, 900, .34)


def gale():
    """Wind that howls: three hollow throats that rise and fall, over a low rush."""
    count, rng = 16 * rate, np.random.default_rng(1203)
    window, hop = 2048, 512
    frames = count // hop
    audio, taper = np.zeros((count, 2)), np.hanning(window)
    f = np.maximum(1., np.fft.rfftfreq(window, 1 / rate))
    for frame in range(frames):
        a = 2 * np.pi * frame / frames
        push = .55 + .28 * np.sin(2 * a + .6) + .20 * np.sin(5 * a + 1.9) + .12 * np.sin(11 * a)
        core = rng.standard_normal(window)
        for side in range(2):
            shape = .80 / (1 + (f / (190 + 150 * push)) ** 2)
            for base, wide, level, k in [(330, .10, .95, 3), (560, .085, .62, 4), (905, .11, .34, 7)]:
                throat = base * (1 + .34 * push + .06 * np.sin(k * a + side * .8 + k))
                shape = shape + level * push * np.exp(-.5 * (np.log(f / throat) / wide) ** 2)
            shape = shape + .075 * push ** 2 * np.exp(-.5 * (np.log(f / 2600) / .6) ** 2)
            spectrum = np.fft.rfft(core * .85 + rng.standard_normal(window) * .53) * shape / (1 + (60 / f) ** 3)
            block = np.fft.irfft(spectrum) * taper * (.35 + .65 * push)
            where = (frame * hop + np.arange(window)) % count
            audio[where, side] += block
    return audio


def thunder():
    """Three claps of seven seconds, from near to far. One file holds them in turn."""
    rng, claps = np.random.default_rng(1204), []
    for far in (0., .45, 1.):
        count = 7 * rate
        t = np.arange(count) / rate
        sides = np.zeros((count, 2))
        # Sound from along the whole bolt arrives one piece after the other.
        for k in range(int(26 - 8 * far)):
            at = .02 + (.5 + 3.4 * far + 1.7) * rng.random() ** 1.9
            high, hold = (900 + 1900 * rng.random()) * (1 - .88 * far) * np.exp(-.75 * at), .09 + .5 * rng.random() * (1 + far)
            level = np.exp(-.62 * at) * (.35 + .65 * rng.random())
            shape = np.where(t > at, (1 - np.exp(-np.maximum(0, t - at) / (.003 + .09 * far))) * np.exp(-np.maximum(0, t - at) / hold), 0)
            part, pan = noise(rng, count, 34, max(95., high), -.55), .25 + .5 * rng.random()
            sides[:, 0] += part * shape * level * np.sqrt(1 - pan)
            sides[:, 1] += part * shape * level * np.sqrt(pan)
        rumble = (1 - np.exp(-t / (.10 + .5 * far))) * np.exp(-t / 1.9) * (1 + .45 * noise(rng, count, .5, 3.2))
        for side in range(2):
            sides[:, side] += .85 * noise(rng, count, 28, 130 - 40 * far, -.3) * rumble
        if far == 0:
            crack = noise(rng, count, 900, 6500) * np.exp(-t / .045) * np.minimum(1, t / .0015) * .9
            sides += crack[:, None]
        sides *= np.minimum(1, (7 - t) / 1.2)[:, None]
        claps.append(np.tanh(1.5 * sides / np.abs(sides).max()) * (.92, .8, .62)[round(2 * far)])
    return np.concatenate(claps)


def encode(audio, name, bitrate, peak=.86):
    audio = peak * audio / np.abs(audio).max()
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(rate), "-ac", "2", "-i", "pipe:0",
                    "-c:a", "libmp3lame", "-b:a", bitrate, str(out / f"{name}.mp3")], input=audio.astype("<f4").tobytes(), check=True)
    print(name, round(len(audio) / rate, 2), "s, rms", round(float(np.sqrt((audio ** 2).mean())), 3))


if __name__ == "__main__":
    encode(rain(), "rain", "56k")
    encode(downpour(), "downpour", "56k")
    encode(gale(), "gale", "48k")
    encode(thunder(), "thunder", "48k")
