"""Rebuild the dog's sounds from measurements of a video of a miniature dachshund.

Usage: python3 tools/bake_hound_sound.py <video>
Each sound is measured every 2 ms in 513 bands and made again from that alone.
Needs Python, NumPy and ffmpeg. Only the compressed bank and its cue sheet ship.
"""
import json
from multiprocessing import Pool
from pathlib import Path
import subprocess
import sys

import numpy as np

assets = Path(__file__).resolve().parents[1] / "src"
rate, size, hop = 32000, 1024, 64
window = np.hanning(size + 1)[:-1]
# What it is, where it starts and ends in the video, and at what other pitches
# and lengths it is made once more.
# What sounds like a bark at 52.40 is a cough.
sounds = [
    ("bark", 11.00, 11.48, [(.93, 1.0)]), ("bark", 11.69, 12.27, [(.93, .95)]), ("bark", 12.87, 13.25, []),
    ("bark", 18.30, 18.90, [(.90, 1.08)]), ("bark", 20.17, 20.74, []),
    ("yap", 17.42, 17.74, [(1.12, .95)]), ("yap", 23.00, 23.35, [(1.12, .90)]), ("yap", 27.05, 27.46, [(1.14, .92)]),
    ("boof", 14.86, 15.07, [(1.10, .95)]), ("boof", 29.81, 30.03, [(.92, 1.05)]),
    ("growl", 54.88, 55.50, [(.92, 1.15)]), ("growl", 55.78, 56.40, [(1.07, 1.1)]),
    ("grumble", 13.39, 13.93, []), ("grumble", 42.05, 43.32, []), ("grumble", 45.40, 46.12, []), ("grumble", 47.57, 48.72, []), ("grumble", 49.82, 50.40, []),
    ("whine", 4.53, 5.02, [(1.10, 1.1), (.93, .95)]), ("whine", 6.68, 7.82, [(1.08, .9)]),
    ("talk", 2.72, 3.32, []), ("talk", 30.82, 32.02, []), ("talk", 34.86, 35.80, []),
    ("yawn", .40, 1.50, [(1.10, 1.05)]),
    ("groan", 63.22, 64.10, [(.93, 1.1)]), ("snore", 68.48, 69.38, [(.94, 1.08)]),
    ("claw", 38.80, 38.93, []), ("claw", 40.715, 40.84, []), ("claw", 43.63, 43.75, []), ("claw", 43.825, 43.95, []),
    ("claw", 34.425, 34.55, []), ("claw", 34.63, 34.75, []), ("claw", 34.79, 34.89, []),
]
# It boofs and grumbles the most, so those come at a few more pitches.
# They follow the rest, whose places and sounds stay as they are.
more = [
    ("boof", 14.86, 15.07, [(.92, 1.06), (.85, 1.12)]), ("boof", 29.81, 30.03, [(1.08, .96), (.85, 1.12)]),
    ("grumble", 13.39, 13.93, [(.91, 1.08)]), ("grumble", 42.05, 43.32, [(1.09, .94)]), ("grumble", 45.40, 46.12, [(.91, 1.08)]),
    ("grumble", 47.57, 48.72, [(1.09, .94)]), ("grumble", 49.82, 50.40, [(.88, 1.12)]),
    ("groan", 63.22, 64.10, [(1.08, .94), (.87, 1.14), (1.15, .9)]),
]

# These don't sound good, or aren't wanted. They keep their numbers, which the others are made from.
dropped = {("boof", 14.86), ("groan", 63.22)}


def measure(sound, step=hop):
    padded = np.pad(sound, size)
    return np.fft.rfft(np.lib.stride_tricks.sliding_window_view(padded, size)[::step]*window, axis=1)


def sum_up(bands, length):
    out = np.zeros(length + 3*size)
    weight = np.zeros_like(out)
    for i, part in enumerate(np.fft.irfft(bands, axis=1)*window):
        out[i*hop:i*hop + size] += part
        weight[i*hop:i*hop + size] += window*window
    return (out/np.maximum(weight, 1e-3))[size:size + length]


def make(levels, length, seed):
    """Finds the wave that has these levels, starting from random phases."""
    bands = levels*np.exp(2j*np.pi*np.random.default_rng(seed).random(levels.shape))
    before = 0
    for _ in range(220):
        again = measure(sum_up(bands, length))[:len(levels)]
        again = np.pad(again, ((0, len(levels) - len(again)), (0, 0)))
        ahead = again + .99*(again - before)
        before = again
        bands = levels*ahead/(np.abs(ahead) + 1e-12)
    return sum_up(bands, length)


def loudness(sound):
    """The loudest tenth of a second. An ear hears less of what is very low, and more above 1.5 kHz."""
    hz = np.fft.rfftfreq(len(sound), 1/rate)
    heard = np.fft.irfft(np.fft.rfft(sound)*hz/(hz + 60)*(1 + .58*hz**2/(hz**2 + 1500**2)), len(sound))
    count = round(.1*rate)
    return np.sqrt(np.convolve(heard**2, np.ones(count)/count).max())


def stretch(levels, pitch, slow):
    at = np.minimum(np.arange(int(len(levels)*slow))/slow, len(levels) - 1.001)
    log = np.log(levels + 1e-7)
    early = at.astype(int)
    log = log[early] + (at - early)[:, None]*(log[early + 1] - log[early])
    bins = np.arange(log.shape[1])
    return np.exp(np.array([np.interp(bins/pitch, bins, row) for row in log]))


def bake(job):
    heard, near, kind, pitch, slow, seed = job
    levels = np.abs(measure(heard))
    # The hum of the room is whatever is always there.
    room = np.percentile(np.abs(measure(near, 256))**2, 15, axis=0)
    levels = levels*np.sqrt(np.clip(1 - 3*room/(levels**2 + 1e-15), .01, 1))
    length = len(heard)
    if (pitch, slow) != (1, 1):
        levels, length = stretch(levels, pitch, slow), int(length*slow)
    out = make(levels, length, seed)
    if kind == "claw":
        # Only the nail, without the floor and the room that answer it.
        spectrum, hz = np.fft.rfft(out), np.fft.rfftfreq(length, 1/rate)
        out = np.fft.irfft(spectrum*np.clip((hz - 700)/900, 0, 1), length)
        start = np.argmax(np.abs(out) > .25*np.max(np.abs(out)))
        out = out[max(0, start - 48):start + round(.075*rate)]
        out = out*np.exp(-np.maximum(0, np.arange(len(out)) - 48)/rate/.020)
    ease = min(len(out)//4, 480)
    out[:48] *= np.linspace(0, 1, 48)
    out[-ease:] *= np.linspace(1, 0, ease)
    # One is as loud as another. How loud they come out is up to the game.
    return kind, out*min(.16/loudness(out), .85/np.max(np.abs(out)))


if __name__ == "__main__":
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", sys.argv[1], "-ac", "1", "-ar", str(rate), "-f", "f32le", "pipe:1"], stdout=subprocess.PIPE, check=True).stdout
    video = np.frombuffer(raw, "<f4").astype(float)
    jobs, number = [], 0
    for kind, start, end, pitches in [(*sound, [(1, 1), *others]) for *sound, others in sounds] + more:
        heard = video[int(start*rate):int(end*rate)]
        near = video[max(0, int((start - 3)*rate)):int((end + 3)*rate)]
        if (kind, start) not in dropped:
            jobs += [(heard, near, kind, pitch, slow, number + k) for k, (pitch, slow) in enumerate(pitches)]
        number += len(pitches)
    with Pool() as pool:
        made = pool.map(bake, jobs, 1)
    gap, at, cues, chunks = np.zeros(round(.06*rate)), .06, {}, []
    for kind, out in made:
        chunks += [gap, out]
        cues.setdefault(kind, []).append([round(at, 5), round(len(out)/rate, 5)])
        at += (len(out) + len(gap))/rate
    chunks.append(gap)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", "96k",
                    str(assets/"hound-voice.mp3")], input=np.concatenate(chunks).astype("<f4").tobytes(), check=True)
    (assets/"hound-voice.json").write_text(json.dumps(cues, indent=2) + "\n")
