"""Cut the sounds of the weather from real recordings: rain, a downpour, a gale and thunder.

All of the recordings are CC0, see references/art-credits.txt. Needs NumPy and ffmpeg."""
from pathlib import Path
import re
import subprocess
import tempfile

import numpy as np

rate = 32000
# A loop comes with a little of itself before and after, so that the padding of
# an MP3 never falls into it. src/weather/sound.ts knows both lengths.
lead = .1
out = Path(__file__).resolve().parents[1] / "src" / "weather"
cache = Path(tempfile.gettempdir()) / "montante-weather"
cache.mkdir(parents=True, exist_ok=True)
field = "https://raw.githubusercontent.com/karolpiczak/ESC-50/33c8ce9eb2cf0b1c2f8bcf322eb349b6be34dbb6/audio/"
blanket = "https://raw.githubusercontent.com/rafaelmardojai/blanket/88127f234de8471d5593dc482e2f2fddf1981045/data/resources/sounds/"


def take(name, low, high=15800, place=field):
    """A recording in one channel, without the rumble of its microphone."""
    path = cache / name
    if not path.exists():
        path.write_bytes(subprocess.check_output(["curl", "-fsSL", "--retry", "2", place + name]))
    data = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(path), "-af", f"highpass=f={low},highpass=f={low},lowpass=f={high}",
                                    "-ac", "1", "-ar", str(rate), "-f", "f32le", "-"])
    return np.frombuffer(data, "<f4").astype(float)


def weave(rng, source, seconds, piece, overlap=.35):
    """A loop of any length out of one recording. Pieces from here and there melt into each other."""
    source = source[round(.03 * rate):-round(.03 * rate)]
    source = source / source.std()
    count, total = round(seconds / (piece * (1 - overlap))), round(seconds * rate)
    hop = total / count
    n = round(piece * rate)
    fade = round(n - hop)
    shape = np.ones(n)
    shape[:fade] = np.sin(np.linspace(0, np.pi / 2, fade))
    shape[-fade:] = shape[:fade][::-1]
    loop, last = np.zeros(total), -n
    for i in range(count):
        # Never the same moment twice in a row.
        start = max((int(rng.integers(len(source) - n)) for _ in range(12)), key=lambda at: min(abs(at - last), .35 * len(source)))
        last = start
        loop[(round(i * hop) + np.arange(n)) % total] += source[start:start + n] * shape
    return loop


def wide(rng, source, seconds, piece, middle=.45):
    """The same rain on both sides, but never the same drops."""
    left, right, both = (weave(rng, source, seconds, piece) for _ in range(3))
    return np.column_stack([left + middle * both, right + middle * both]) / np.sqrt(1 + middle ** 2)


def swell(seconds, *waves):
    """Comes and goes, in whole circles, so that it loops."""
    t = np.arange(round(seconds * rate)) / rate / seconds
    return sum(level * np.sin(2 * np.pi * (times * t + phase)) for times, level, phase in waves)[:, None]


def rain():
    """A shower: the patter of medium rain, a sprinkle over grass, and drops near by."""
    rng, seconds = np.random.default_rng(1301), 18
    bed = wide(rng, take("5-188655-A-10.wav", 200), seconds, 2.6, .25) + .34 * wide(rng, take("4-181286-A-10.wav", 400), seconds, 3.1, .25)
    near = .30 * wide(rng, take("5-203739-A-10.wav", 420), seconds, 2.3, .2) + .30 * wide(rng, take("2-81731-A-10.wav", 500), seconds, 2.4, .2)
    return bed * (1 + swell(seconds, (2, .07, .1), (5, .05, .6))) + near * (1 + swell(seconds, (3, .22, .4), (7, .12, .9)))


def downpour():
    """Heavy rain: three storms at once."""
    rng, seconds = np.random.default_rng(1302), 16
    return wide(rng, take("4-177250-A-10.wav", 90), seconds, 2.9) + .8 * wide(rng, take("4-164206-A-10.wav", 90), seconds, 2.4) + \
        .55 * wide(rng, take("4-161127-A-10.wav", 70), seconds, 3.1) * (1 + swell(seconds, (2, .16, .2), (3, .12, .7)))


def rustle(rng, seconds, push):
    """Dry leaves and grass. The balance and the flutter are those measured in recordings of wind in a small
    wood and of a strong wind (TheSoundcatcher 136608, dobroide 51037), of which nothing is used here."""
    n, sides = round(seconds * rate), []
    f = np.fft.rfftfreq(n, 1 / rate)
    bands = [(500, -4), (1000, -5), (2100, -9), (4200, -13), (7700, -17), (12500, -22)]
    gust = np.repeat(push, 2, axis=1)
    for side in range(2):
        total = np.zeros(n)
        for i, (middle, level) in enumerate(bands):
            shape = np.exp(-.5 * (np.log2(np.maximum(f, 1) / middle) / .5) ** 2)
            part = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * shape, n)
            # Each twig moves by itself, and the small ones faster.
            flutter = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * (f < 2.5 + 1.6 * i) * (f > 0), n)
            late = np.roll(gust[:, side], round((.05 * i + .12 * side) * rate))
            total += part / part.std() * 10 ** (level / 20) * np.exp(.30 * flutter / flutter.std()) * late ** (1.2 + .25 * i)
        sides.append(total)
    return np.column_stack(sides) / np.std(sides)


def gale():
    """Gusts over open land, with the leaves and the grass that they shake."""
    rng, seconds = np.random.default_rng(1303), 22
    rush, far = take("wind.ogg", 90, 7000, blanket), np.concatenate([take(f"3-117504-{part}-16.wav", 130)[1000:-1000] for part in "AB"])
    push = 1 + swell(seconds, (2, .32, .1), (5, .22, .45), (9, .12, .8))
    return .8 * wide(rng, rush, seconds, 5.2, .35) * push + .45 * wide(rng, far, seconds, 3.4, .5) * push ** 1.6 + .75 * rustle(rng, seconds, push)


def howl():
    """The wind of a snow squall, which whistles up and down over a low rush."""
    rng, seconds = np.random.default_rng(1305), 20
    push = 1 + swell(seconds, (2, .24, .6), (3, .16, .2), (7, .08, .5))
    far = np.concatenate([take(f"3-117504-{part}-16.wav", 110)[1000:-1000] for part in "AB"])
    # Played slowly, the shrill whistles of the recording become a hollow howl.
    shrill = take("1-29532-A-16.wav", 300, 9000)
    slow = np.interp(np.arange(0, len(shrill) - 1, .40), np.arange(len(shrill)), shrill)
    return .50 * wide(rng, slow, seconds, 5.6, .25) * push ** 1.5 + .85 * wide(rng, far, seconds, 3.4, .4) * push + \
        .5 * wide(rng, take("wind.ogg", 90, 7000, blanket), seconds, 5.2, .35)


# Two near ones, two from further off and two from beyond the hills.
strokes = [("4-156993-A-19.wav", 34, .92), ("5-156999-E-19.wav", 34, .92), ("5-156999-A-19.wav", 32, .78),
           ("3-144891-B-19.wav", 32, .78), ("3-144891-A-19.wav", 30, .60), ("4-161519-A-19.wav", 30, .60)]


def thunder():
    """Claps of seven seconds, from near to far. One file holds them in turn."""
    rng, claps = np.random.default_rng(1304), []
    for i, (name, low, level) in enumerate(strokes):
        # Nothing bright is left of the thunder that comes a long way.
        x = take(name, low, 15800 if i < 4 else 1400)
        # From just before the blow.
        slow = np.sqrt(np.convolve(x ** 2, np.ones(800) / 800, "same"))
        begin = max(0, int(np.argmax(slow > .25 * slow.max())) - round(.05 * rate))
        x = x[begin:-round(.03 * rate)]
        x = x / np.abs(x).max()
        # The recordings end before the sky is quiet. Their own last rumble rolls away.
        rest = x[-round(1.5 * rate):]
        sides = []
        for delay in (0, .011):
            tail = weave(rng, rest, 6, 1.1, .5)
            seam, full = round(.9 * rate), np.zeros(7 * rate)
            at = len(x) - seam
            full[:len(x)] = x * np.minimum(1, np.arange(len(x), 0, -1) / seam) ** .5
            n = min(len(tail), len(full) - at)
            t = np.arange(n) / rate
            full[at:at + n] += tail[:n] * rest.std() * np.minimum(1, t / .9) ** .5 * np.exp(-np.maximum(0, t - .5) / .9)
            sides.append(np.roll(full, round(delay * rate)))
        pair = np.column_stack(sides) * np.minimum(1, (np.arange(7 * rate) / rate) / .004)[:, None]
        pair *= np.minimum(1, (7 - np.arange(7 * rate) / rate) / 1.)[:, None]
        claps.append(level * pair / np.abs(pair).max())
    return np.concatenate(claps)


def encode(audio, name, bitrate, loud, loops=True):
    """ is in LUFS. The few highest peaks are rounded off."""
    if loops:
        n = round(lead * rate)
        audio = np.concatenate([audio[-n:], audio, audio[:n]])
    wave = lambda x, *rest: subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-y", "-f", "f32le", "-ar", str(rate), "-ac", "2", "-i", "pipe:0", *rest],
                                           input=x.astype("<f4").tobytes(), check=True, capture_output=True).stderr.decode()
    heard = lambda x: float(re.findall(r"I:\s+(-?[\d.]+) LUFS", wave(x, "-af", "ebur128", "-f", "null", "-"))[-1])
    audio = .5 * audio / np.abs(audio).max()
    for _ in range(3):
        audio = audio * 10 ** ((loud - heard(audio)) / 20)
        audio = np.where(np.abs(audio) > .6, np.sign(audio) * (.6 + .34 * np.tanh((np.abs(audio) - .6) / .34)), audio)
    wave(audio, "-c:a", "libmp3lame", "-b:a", bitrate, str(out / f"{name}.mp3"))
    print(name, round(len(audio) / rate, 2), "s, peak", round(float(np.abs(audio).max()), 2), "LUFS", heard(audio))


if __name__ == "__main__":
    encode(rain(), "rain", "80k", -14.5)
    encode(downpour(), "downpour", "80k", -15)
    encode(gale(), "gale", "72k", -17)
    encode(howl(), "howl", "72k", -17)
    encode(thunder(), "thunder", "64k", -15, loops=False)
