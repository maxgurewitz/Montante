"""Run python3 tools/bake_snow_sound.py with NumPy and ffmpeg.

Snow is heard when the bonds between its grains break. Each sound here is a
crowd of such tiny cracks. How many, how bright and how evenly spaced they are
tells thin crusted snow from packed snow, which creaks, and from a deep drift,
which swallows nearly all of it.

A blow on ice travels through the sheet as a bending wave, and its high notes
outrun the low ones. Heard from the side, every crack is a falling whistle.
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



def bend(length, reach, low, high, fall):
    """The falling whistle of a crack. The farther it has come, the slower it falls."""
    t = np.arange(round(length*rate))/rate
    pitch = np.clip(reach/np.square(t+np.sqrt(reach/high)), low, high)
    return np.sin(2*np.pi*np.cumsum(pitch)/rate)*np.exp(-t/fall)*np.minimum(1, t/.0008)


def knock(length, notes, fall):
    """A hard thing on a stiff plate. It has no tune, and is over at once."""
    t = np.arange(round(length*rate))/rate
    return sum(np.sin(2*np.pi*note*t+rng.uniform(0, 6))*np.exp(-t/(fall*(notes[0]/note)**.6)) for note in notes)


def mixed(length, *layers):
    out = np.zeros(round(length*rate))
    for sound, start, gain in layers:
        i = round(start*rate)
        part = sound[:len(out)-i]
        out[i:i+len(part)] += gain*part/np.max(np.abs(part))
    return out


for i in range(4):
    base = rng.uniform(410, 520)
    toe = rng.uniform(.055, .075)
    tap = lambda: knock(.16, base*np.array([1, 1.83, 2.94, 4.4, 6.1]), .017)
    grit = cracks(.10, 60, press((.2, .3, 1)), 2600, 8200, .0008)
    add("iceStep", mixed(.30, (tap(), 0, 1), (tap(), toe, .5), (grit, .004, .42), (grit, toe, .30),
        (bend(.22, rng.uniform(.5, .9), 420, 6200, .045), .003, .30)), .15)
for i in range(3):
    # A sword or a body comes down. The sheet splits, and the split runs off.
    hit = knock(.35, rng.uniform(120, 145)*np.array([1, 1.7, 2.9, 5.2, 8.8]), .06)
    shatter = cracks(.55, 420, press((.05, .10, 1), (.35, .3, .25)), 1700, 8000, .0013)
    add("iceHit", mixed(1.1, (hit, 0, 1), (shatter, .002, .62), (bend(.9, rng.uniform(4, 6), 170, 7500, .20), .006, .55),
        (bend(.7, rng.uniform(2, 3), 260, 7000, .13), rng.uniform(.09, .14), .28)), .20)
for i in range(3):
    # Somewhere the whole sheet gives a little.
    groan = mixed(2.4, (bend(2.3, rng.uniform(14, 24), 95, 2600, .55), 0, 1), (bend(1.9, rng.uniform(9, 14), 120, 2200, .42), rng.uniform(.25, .5), .6),
        (band(rng.normal(size=round(1.6*rate)), 70, 240)*np.hanning(round(1.6*rate)), .1, .35))
    echo = np.concatenate([np.zeros(round(.13*rate)), groan])[:len(groan)]
    add("iceGroan", band(groan+.4*echo, 70, 1900), .16)
for i in range(3):
    # Needles shoot across the water, or the sheet falls apart.
    out = [(cracks(1.5, 520, press((.35, .3, 1)), 2300, 8800, .0011), 0, .8)]
    for start in np.sort(rng.uniform(.05, 1.1, 7)):
        out.append((bend(.35, rng.uniform(.6, 2.2), 380, 8200, .07), start, rng.uniform(.25, .7)))
    add("iceCrackle", mixed(1.6, *out), .16)
grind = hush(length+blend, 1500, 7200, even) + .55*unit(cracks(length+blend, 1500, even, 2400, 8600, .0010)) + .35*hush(length+blend, 380, 560, even)
slide = grind[:n].copy()
slide[:m] = slide[:m]*ramp + grind[n:n+m]*ramp[::-1]
add("iceSlide", slide, .17, loop=True)

subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(rate),
                "-ac", "1", "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", "80k",
                str(assets/"snow-foley.mp3")], input=np.concatenate(chunks).astype("<f4").tobytes(), check=True)
(assets/"snow-foley.json").write_text(json.dumps(cues, indent=2)+"\n")
