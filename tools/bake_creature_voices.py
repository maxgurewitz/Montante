"""Cut the voices of the macaque, the wolf, the minotaur and the jackal archer from real recordings.
Also make the prowling cries in combat-foley.mp3 as loud as one another. Run it again after bake_sound.py.

All of them are CC0 or public domain, see references/art-credits.txt. Needs NumPy, SciPy and ffmpeg."""
import json
from functools import lru_cache
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from scipy.signal import butter, istft, resample_poly, sosfiltfilt, stft

rate = 32000
assets = Path(__file__).resolve().parents[1] / "src"
cache = Path(tempfile.gettempdir()) / "montante-creatures"
cache.mkdir(parents=True, exist_ok=True)
freesound = "https://cdn.freesound.org/previews/"
sources = {
    "chimpanzee": freesound + "675/675430_2524442-hq.ogg",
    "gorizia": freesound + "400/400084_7681954-hq.ogg",
    "gorizia3": freesound + "400/400086_7681954-hq.ogg",
    "baboons": freesound + "675/675433_2524442-hq.ogg",
    "cooperCreek": freesound + "500/500646_339183-hq.ogg",
    "denali": "https://www.nps.gov/nps-audiovideo/legacy/mp3/nri/avElement/nri-WolfDENA.mp3",
    "horses": freesound + "437/437111_2524442-hq.ogg",
    "bull": freesound + "610/610801_4037248-hq.ogg",
    "hereford": freesound + "827/827111_15895934-hq.ogg",
    "jackals": freesound + "539/539810_2396346-hq.ogg",
    "foxes": freesound + "634/634005_13454867-hq.ogg",
    "yellowstone": "https://www.nps.gov/nps-audiovideo/legacy/mp3/nri/avElement/nri-BisonYELL.mp3",
}
# Which recording, where it starts, how long it lasts there and how much faster
# it is played. Then how it comes and goes, and what hiss to take out.
scream = dict(low=70, comes=.012, goes=.10, onset=.3)
snort = dict(name="horses", lasts=.5, low=90, comes=.006, goes=.12, onset=.2, hiss=1.3)
gore = dict(low=50, comes=.006, goes=.10, onset=.3)
rush = dict(low=50, comes=.03, goes=.25, onset=.15)
jackal = dict(name="jackals", low=350, high=2750, goes=.10, hiss=1.7)
fox = dict(name="foxes", low=200, comes=.005, goes=.10, onset=.3, hiss=1.2)
howl = dict(low=150, comes=.08, goes=.9, onset=.06)
takes = {
    "monkeyAttack": [
        dict(scream, name="chimpanzee", at=.74, lasts=1.0, pitch=.86, comes=.01), dict(scream, name="gorizia", at=8.04, lasts=.98, pitch=.95),
        dict(scream, name="chimpanzee", at=1.80, lasts=.95, pitch=.92, comes=.008), dict(scream, name="gorizia3", at=7.10, lasts=1.0, pitch=1.0),
        dict(scream, name="baboons", at=6.66, lasts=1.05, pitch=1.0)],
    "wolfHowl": [
        dict(howl, name="cooperCreek", at=1.82, lasts=3.1, pitch=1.0), dict(howl, name="denali", at=.24, lasts=3.4, pitch=.92, comes=.05, goes=.8, hiss=1.3),
        dict(howl, name="cooperCreek", at=11.45, lasts=3.0, pitch=1.1)],
    # The minotaur prowls, strikes and charges.
    "bullSnort": [dict(snort, at=2.0, pitch=.72), dict(snort, at=4.35, pitch=.68), dict(snort, at=6.15, pitch=.74), dict(snort, at=8.5, pitch=.70)],
    "bullGore": [
        dict(gore, name="yellowstone", at=3.30, lasts=.72, pitch=.85, high=6000), dict(gore, name="yellowstone", at=5.34, lasts=.55, pitch=.85),
        dict(gore, name="bull", at=.28, lasts=.75, pitch=.80, comes=.01)],
    "bullRush": [
        dict(rush, name="bull", at=.05, lasts=1.2, pitch=.78), dict(rush, name="hereford", at=.66, lasts=1.7, pitch=.80, low=60, goes=.3, hiss=1.3),
        dict(rush, name="yellowstone", at=.92, lasts=1.3, pitch=.80, high=6000, comes=.01)],
    # The jackal archer prowls, strikes, stamps, draws its bow, is hit and dies.
    "jackalStalk": [
        dict(jackal, at=17.75, lasts=1.7, pitch=.95, comes=.05, onset=.06), dict(jackal, at=21.9, lasts=1.3, pitch=.95, comes=.02, onset=.06),
        dict(jackal, at=4.0, lasts=1.5, pitch=.95, comes=.05, onset=.06), dict(jackal, at=24.3, lasts=1.05, pitch=.95, comes=.03, onset=.06)],
    "jackalAttack": [
        dict(fox, at=1.06, lasts=.45, pitch=.84), dict(fox, at=7.8, lasts=.52, pitch=.80), dict(fox, at=14.32, lasts=.55, pitch=.86), dict(fox, at=25.02, lasts=.5, pitch=.82)],
    "jackalStomp": [
        dict(fox, at=5.55, lasts=.75, pitch=.66), dict(fox, at=21.28, lasts=.72, pitch=.64), dict(fox, at=7.8, lasts=.52, pitch=.60), dict(fox, at=14.32, lasts=.55, pitch=.62)],
    "jackalStrain": [
        dict(jackal, at=24.3, lasts=1.05, pitch=.80, comes=.15, onset=.06), dict(jackal, at=21.9, lasts=1.2, pitch=.84, comes=.15, onset=.06),
        dict(jackal, at=4.0, lasts=1.3, pitch=.86, comes=.15, onset=.06)],
    "jackalHurt": [dict(fox, at=24.28, lasts=.3, pitch=.95), dict(fox, at=18.25, lasts=.3, pitch=.98), dict(fox, at=30.25, lasts=.42, pitch=1.02, bend=(1.1, .85))],
    "jackalDeath": [
        dict(fox, at=21.28, lasts=.72, pitch=.74, onset=.2, bend=(1.15, 1, .7)), dict(fox, at=5.55, lasts=.75, pitch=.72, onset=.2, bend=(1.1, 1, .65))],
}
# What is in combat-foley.mp3 already, how fast it is played and where its bass
# starts. The crocodile is nearly all bass: take
# out what no speaker plays, or there is no room to make it any louder.
evened = {"wolfProwl": ("wolfStalk", 1, 0), "hyenaProwl": ("hyenaStalk", 1, 0), "monkeyProwl": ("monkeyStalk", 1, 0), "goatProwl": ("goatStalk", 1, 0),
          "crocodileProwl": ("crocodileStalk", .80, 90), "crocodileSnap": ("crocodileAttack", .80, 90),
          "crocodileWarning": ("lionHeadWarning", .56, 90), "crocodileLunge": ("lionHeadAttack", .52, 90)}


@lru_cache(None)
def recording(name):
    path = cache / (name + sources[name][-4:])
    if not path.exists():
        path.write_bytes(subprocess.check_output(["curl", "-fsSL", "--retry", "2", sources[name]]))
    data = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", "44100", "-f", "f32le", "-"])
    return resample_poly(np.frombuffer(data, "<f4").astype(float), 320, 441)


def without_hiss(name, sound, strength):
    """What is always there in a band of the recording is not the animal."""
    hiss = np.percentile(np.abs(stft(recording(name), rate, nperseg=1024)[2]), 20, axis=1)[:, None]
    bands = stft(sound, rate, nperseg=1024)[2]
    keep = np.sqrt(np.clip(1 - (strength * hiss / (np.abs(bands) + 1e-9)) ** 2, .06, 1))
    keep = (np.roll(keep, 1, 1) + 2 * keep + np.roll(keep, -1, 1)) / 4
    return istft(bands * keep, rate, nperseg=1024)[1][:len(sound)]


def loudness(sound):
    """The loudest fifth of a second as an ear hears it, in decibels: the A curve."""
    padded = np.pad(sound, (0, rate // 4))
    f = (np.fft.rfftfreq(len(padded), 1 / rate) + 1e-3) ** 2
    curve = 1.2589 * 12194 ** 2 * f * f / ((f + 20.6 ** 2) * np.sqrt((f + 107.7 ** 2) * (f + 737.9 ** 2)) * (f + 12194 ** 2))
    heard, n = np.fft.irfft(np.fft.rfft(padded) * curve), rate // 5
    return 10 * np.log10(np.convolve(heard ** 2, np.ones(n) / n, "valid").max() + 1e-12)


def cut(name, at, lasts, pitch, low, comes, goes, onset, hiss=0, high=12000, bend=(1,)):
    before = min(.1, at)
    sound = recording(name)[round((at - before) * rate):round((at + lasts + .15) * rate)]
    if hiss:
        sound = without_hiss(name, sound, hiss)
    sound = sosfiltfilt(butter(2, [low, high], "band", fs=rate, output="sos"), sound)[round(before * rate):]
    # The pitch may bend on the way.
    count = int(lasts * rate / (pitch * np.mean(bend)))
    speed = pitch * np.interp(np.linspace(0, 1, count), np.linspace(0, 1, len(bend)), bend)
    places = np.cumsum(speed) - speed[0]
    places = places[places < min(len(sound) - 1, lasts * rate)]
    sound = np.interp(places, np.arange(len(sound)), sound)
    t, total = np.arange(len(sound)) / rate, len(sound) / rate
    sound = sound * np.minimum(1, t / comes) * np.clip((total - t) / min(goes, total * .6), 0, 1) ** 1.3
    # Start on the cry itself, so that it falls on the blow.
    n = rate // 100
    level = np.sqrt(np.convolve(sound ** 2, np.ones(n) / n, "same"))
    first = max(0, int(np.argmax(level > onset * level.max())) - round((.03 if onset > .1 else .05) * rate))
    last = len(sound) - int(np.argmax(level[::-1] > .015 * level.max()))
    sound = sound[first:last].copy()
    ease, out = round(.008 * rate), round(.05 * rate)
    sound[:ease] *= np.linspace(0, 1, ease)
    sound[-out:] *= np.linspace(1, 0, out) ** 1.3
    return even(sound)


def even(sound, level=-12.5):
    """One is as loud as another. A few peaks are rounded off rather than make it quieter."""
    sound = sound * 10 ** ((level - loudness(sound)) / 20)
    size, knee, top = np.abs(sound), .6, .92
    return np.where(size > knee, np.sign(sound) * (knee + (top - knee) * np.tanh((size - knee) / (top - knee))), sound)


def shipped():
    """The prowling cries as they are, only louder. The crocodile's peaks allow it a little less."""
    data = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(assets / "combat-foley.mp3"), "-ac", "1", "-ar", str(rate), "-f", "f32le", "-"])
    bank, cues = np.frombuffer(data, "<f4").astype(float), json.loads((assets / "combat-foley.json").read_text())
    for family, (source, pitch, low) in evened.items():
        for i in range(5):
            at, lasts = cues[f"{source}{i}"]
            sound = bank[round(at * rate):round((at + lasts) * rate)]
            sound = np.interp(np.arange(0, len(sound) - 1, pitch), np.arange(len(sound)), sound)
            if low:
                sound = sosfiltfilt(butter(1, low, "high", fs=rate, output="sos"), sound)
            yield f"{family}{i}", even(sound, -15 if low else -12.5)


if __name__ == "__main__":
    gap, at, cues, chunks = np.zeros(round(.08 * rate)), 0, {}, []
    recorded = ((f"{family}{i}", cut(**recipe)) for family, recipes in takes.items() for i, recipe in enumerate(recipes))
    for name, sound in (*recorded, *shipped()):
        chunks += [gap, sound]
        at += len(gap)
        cues[name] = [round(at / rate, 5), round(len(sound) / rate, 5)]
        at += len(sound)
    chunks.append(gap)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", "96k",
                    str(assets / "creature-voices.mp3")], input=np.concatenate(chunks).astype("<f4").tobytes(), check=True)
    (assets / "creature-voices.json").write_text(json.dumps(cues, indent=2) + "\n")
