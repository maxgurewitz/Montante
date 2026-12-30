"""Rebuild the dog's footsteps from the game's own recordings.

Usage: python3 tools/bake_hound_steps.py
Bake the other sounds first. A paw is small and soft, so each is a short, dull
part of a boot's step with the thump of a pad under it. On ice it is all nails.
Needs Python, NumPy and ffmpeg. Only the compressed bank and its cue sheet ship.
"""
import json
from pathlib import Path
import subprocess

import numpy as np

assets = Path(__file__).resolve().parents[1] / "src"
rate, takes = 32000, 8
draw = np.random.default_rng(11)
some = draw.uniform


def load(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(rate), "-f", "f32le", "-"], stdout=subprocess.PIPE, check=True).stdout
    return np.frombuffer(raw, "<f4").astype(float)


banks = {name: (load(assets/f"{name}.mp3"), json.loads((assets/f"{name}.json").read_text())) for name in ("combat-foley", "snow-foley", "pond-foley")}


def cut(bank, cue, take=None):
    sound, cues = banks[bank]
    start, length = cues[cue] if take is None else cues[cue][take % len(cues[cue])]
    return sound[int(start*rate):int((start + length)*rate)]


def speed(sound, by):
    return np.interp(np.arange(0, len(sound) - 1, by), np.arange(len(sound)), sound)


def band(sound, low, high, slope=.4):
    sound = np.pad(sound, (0, 400))
    hz = np.fft.rfftfreq(len(sound), 1/rate)
    return np.fft.irfft(np.fft.rfft(sound)/(1 + (low/np.maximum(hz, 1))**(2/slope))/(1 + (hz/high)**(2/slope)), len(sound))


# From just before the sole meets the ground.
def onset(sound, before=.003):
    level = np.convolve(np.abs(sound), np.ones(64)/64, "same")
    return sound[max(0, int(np.argmax(level > .45*level.max()) - before*rate)):]


def shape(sound, length, attack, power):
    count, rise = min(len(sound), int(length*rate)), int(attack*rate)
    sound = sound[:count].copy()
    sound[:rise] *= np.linspace(0, 1, rise)
    return sound*np.linspace(1, 0, count)**power


def to(sound, peak):
    return sound*peak/np.abs(sound).max()


def mix(*parts):
    out = np.zeros(max(len(sound) + int(at*rate) for sound, at in parts))
    for sound, at in parts:
        out[int(at*rate):int(at*rate) + len(sound)] += sound
    return out


# The soft pad of a foot: a dull little thump, with no ring to it.
def pad(level, pitch, decay=.013, soft=700):
    t = np.arange(int(.09*rate))/rate
    hz = pitch*some(.9, 1.12)
    thump = np.sin(2*np.pi*(hz*t + hz*.012*(1 - np.exp(-t/.012))))*np.exp(-t/decay)
    skin = band(draw.normal(size=len(t)), 120, soft)[:len(t)]
    return to(shape(thump + .9*to(skin, 1)*np.exp(-t/(decay*.7)), .09, .0015, 1), level)


# A blunt nail on something hard: very short, several modes, no room around it.
def nail(level, low, high, decay):
    t = np.arange(int(.02*rate))/rate
    modes = np.exp(draw.uniform(np.log(low), np.log(high), 4))
    return to(sum(some(.4, 1)*np.sin(2*np.pi*hz*t + some(0, 6))*np.exp(-t/(decay*some(.6, 1.3))) for hz in modes), level)


def grass(k):
    return mix((to(shape(band(onset(speed(cut("combat-foley", f"grassWalk{k % 4}"), some(1.6, 1.95))), 250, 4200), .085, .004, 1.6), .8), 0), (pad(.45, 130), .001))


def dirt(k):
    return mix((to(shape(band(onset(speed(cut("combat-foley", f"walk{k % 4}"), some(1.6, 1.95))), 90, 2300), .075, .002, 1.8), .8), 0), (pad(.6, 140), 0))


def rock(k):
    return mix((to(shape(band(onset(speed(cut("combat-foley", f"rockWalk{k % 4}"), some(1.6, 1.95))), 160, 4200), .055, .001, 2), .8), 0),
               (pad(.4, 190, .009), 0), (nail(.14, 1700, 4200, .0022), some(.001, .004)))


def snow(k):
    return mix((to(shape(band(speed(cut("snow-foley", "packed", k), 1.75), 250, 5200), .16, .003, 1.2), .8), 0), (pad(.3, 120), .004))


def ice(k):
    return mix((pad(.5, 230, .007, 1300), 0), *[(nail(level, 2300, 5200, .0045), at) for level, at in ((.42, 0), (.24, some(.006, .012)), (.14, some(.014, .022)))])


def water(k):
    return to(shape(band(onset(speed(cut("pond-foley", "walk", k), 1.65), .006), 220, 5200), .17, .003, 1.5), .8)


def loudness(sound):
    return np.sqrt(np.convolve(sound**2, np.ones(960)/960, "full").max())


if __name__ == "__main__":
    gap, at, cues, chunks = np.zeros(round(.06*rate)), .06, {}, []
    for ground in (grass, dirt, rock, snow, ice, water):
        made = [ground(k) for k in range(takes)]
        # One ground is as loud as another. How loud that is, is up to the game.
        level = .115/np.mean([loudness(sound) for sound in made])
        for sound in made:
            sound = np.tanh(sound*level/.9)*.9
            ease = min(len(sound)//4, 160)
            sound[-ease:] *= np.linspace(1, 0, ease)
            chunks += [gap, sound]
            cues.setdefault(ground.__name__, []).append([round(at, 5), round(len(sound)/rate, 5)])
            at += (len(sound) + len(gap))/rate
    chunks.append(gap)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", "96k",
                    str(assets/"hound-steps.mp3")], input=np.concatenate(chunks).astype("<f4").tobytes(), check=True)
    (assets/"hound-steps.json").write_text(json.dumps(cues, indent=2) + "\n")
