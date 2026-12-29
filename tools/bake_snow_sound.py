"""Run python3 tools/bake_snow_sound.py with NumPy and ffmpeg.

Snow is heard when the bonds between its grains break. Each sound here is a
crowd of such tiny cracks. How many, how bright and how evenly spaced they are
tells thin crusted snow from packed snow, which creaks, and from a deep drift,
which swallows nearly all of it.
"""
import json
from pathlib import Path
import subprocess

import numpy as np

assets = Path(__file__).resolve().parents[1]/"src"
rate = 32000
rng = np.random.default_rng(1709)
gap = np.zeros(round(.06*rate))
chunks, cues = [gap], {}


def band(noise, low, high, soft=.35):
    spectrum, f = np.fft.rfft(noise), np.fft.rfftfreq(len(noise), 1/rate)
    spectrum *= 1/(1+(low/np.maximum(f, 1))**(2/soft))/(1+(f/high)**(2/soft))
    return np.fft.irfft(spectrum, len(noise))


def cracks(length, count, force, low, high, ring=.0016, creak=0):
    """Breaking bonds, more of them the harder the snow is pressed."""
    n = round(length*rate)
    out, t = np.zeros(n+800), np.arange(700)/rate
    chance = np.maximum(force(np.arange(n)/n), 0)
    chance /= chance.sum()
    times = np.sort(rng.choice(n, count, p=chance))
    if creak:
        # Packed snow slips and sticks, so its cracks fall into step.
        beat = rate/creak*(1+.10*np.sin(np.arange(n)/n*5+rng.uniform(0, 6)))
        phase = np.cumsum(1/beat)
        times = np.array([np.searchsorted(phase, np.round(phase[i])+rng.normal(0, .06)) for i in times])
        times = np.clip(times, 0, n-1)
    for i in times:
        pitch = np.exp(rng.uniform(np.log(low), np.log(high)))
        size = rng.pareto(2.4)+.25
        grain = np.sin(2*np.pi*pitch*t+rng.uniform(0, 6.3))+.8*rng.normal(size=len(t))
        out[i:i+700] += min(size, 5)*grain*np.exp(-t/(ring*rng.uniform(.5, 1.7)))
    return band(out[:n], low*.7, high*1.25)


def hump(at, width):
    return lambda u: np.exp(-((u-at)/width)**2)


def press(*humps):
    return lambda u: sum(gain*hump(at, width)(u) for at, width, gain in humps)


def unit(x): return x/np.sqrt(np.mean(np.square(x))+1e-12)


def hush(length, low, high, force):
    n = round(length*rate)
    return unit(band(rng.normal(size=n), low, high))*force(np.arange(n)/n)


def thud(length, pitch, fall):
    t = np.arange(round(length*rate))/rate
    return np.sin(2*np.pi*(pitch*t+8*(1-np.exp(-t*20))/20*2))*np.exp(-t/fall)*(1-np.exp(-t*260))


def add(group, sound, level, loop=False):
    n = len(sound)
    t = np.arange(n)/rate
    if not loop:
        sound = sound*np.minimum(1, t/.004)*np.minimum(1, (n/rate-t)/(.3*n/rate))**1.5
    sound = np.tanh(sound/np.max(np.abs(sound))*1.35)
    sound *= level/np.sqrt(np.max(np.convolve(sound**2, np.ones(1600)/1600, "same")))
    cues.setdefault(group, []).append([round(sum(map(len, chunks))/rate, 5), round(n/rate, 5)])
    chunks.extend([sound, gap])


for i in range(4):
    # The heel comes down, then the ball of the foot.
    second = rng.uniform(.44, .54)
    length = rng.uniform(.19, .22)
    two = press((.10, .08, 1), (second, .16, .75))
    add("thin", unit(cracks(length, 95, two, 2100, 7600, .0010)) + .22*hush(length, 700, 5200, two), .15)
for i in range(4):
    length = rng.uniform(.30, .35)
    two = press((.10, .09, .9), (rng.uniform(.38, .46), .18, 1))
    add("packed", unit(cracks(length, 420, two, 850, 4300, .0019, rng.uniform(150, 205)))
        + .75*unit(cracks(length, 300, two, 900, 5200)) + .3*hush(length, 300, 2600, two)
        + .5*thud(length, 82, .05), .20)
for i in range(4):
    length = rng.uniform(.42, .48)
    sink = press((.12, .10, 1), (.36, .24, .8))
    add("deep", .8*unit(cracks(length, 620, sink, 340, 1900, .0026, rng.uniform(95, 125)))
        + .9*hush(length, 180, 1300, sink) + 1.5*thud(length, 58, .085), .20)
for i in range(3):
    # A boot or a blade is pushed through it.
    length = rng.uniform(.40, .46)
    through = press((rng.uniform(.34, .44), .24, 1))
    add("drag", hush(length, 420, 3400, through) + .45*unit(cracks(length, 260, through, 700, 4600, .0012)), .20)
# A slide goes on for as long as it takes. Its end runs back into its start.
length, blend = 1.4, .2
n, m = round(length*rate), round(blend*rate)
even = lambda u: 1+.16*np.sin(2*np.pi*3*u)
long = hush(length+blend, 380, 3800, even) + .8*unit(cracks(length+blend, 2600, even, 700, 5200, .0013))
ramp = np.sqrt(np.arange(m)/m)
slide = long[:n].copy()
slide[:m] = slide[:m]*ramp + long[n:n+m]*ramp[::-1]
add("slide", slide, .20, loop=True)

subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(rate),
                "-ac", "1", "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", "80k",
                str(assets/"snow-foley.mp3")], input=np.concatenate(chunks).astype("<f4").tobytes(), check=True)
(assets/"snow-foley.json").write_text(json.dumps(cues, indent=2)+"\n")
