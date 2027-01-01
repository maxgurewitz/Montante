"""Cut the macaque's screams and the wolf's howls from real recordings.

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
}
# Which recording, where it starts, how long it lasts there and how much faster
# it is played. Then how it comes and goes, and what hiss to take out.
scream = dict(low=70, comes=.012, goes=.10, onset=.3)
howl = dict(low=150, comes=.08, goes=.9, onset=.06)
takes = {
    "monkeyAttack": [
        dict(scream, name="chimpanzee", at=.74, lasts=1.0, pitch=.86, comes=.01), dict(scream, name="gorizia", at=8.04, lasts=.98, pitch=.95),
        dict(scream, name="chimpanzee", at=1.80, lasts=.95, pitch=.92, comes=.008), dict(scream, name="gorizia3", at=7.10, lasts=1.0, pitch=1.0),
        dict(scream, name="baboons", at=6.66, lasts=1.05, pitch=1.0)],
    "wolfHowl": [
        dict(howl, name="cooperCreek", at=1.82, lasts=3.1, pitch=1.0), dict(howl, name="denali", at=.24, lasts=3.4, pitch=.92, comes=.05, goes=.8, hiss=1.3),
        dict(howl, name="cooperCreek", at=11.45, lasts=3.0, pitch=1.1)],
}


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


def cut(name, at, lasts, pitch, low, comes, goes, onset, hiss=0):
    before = min(.1, at)
    sound = recording(name)[round((at - before) * rate):round((at + lasts + .15) * rate)]
    if hiss:
        sound = without_hiss(name, sound, hiss)
    sound = sosfiltfilt(butter(2, [low, 12000], "band", fs=rate, output="sos"), sound)[round(before * rate):]
    places = np.arange(0, min(len(sound) - 1, lasts * rate), pitch)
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
    # One is as loud as another. A few peaks are rounded off rather than make it quieter.
    sound *= 10 ** ((-12.5 - loudness(sound)) / 20)
    size, knee, top = np.abs(sound), .6, .92
    return np.where(size > knee, np.sign(sound) * (knee + (top - knee) * np.tanh((size - knee) / (top - knee))), sound)


if __name__ == "__main__":
    gap, at, cues, chunks = np.zeros(round(.08 * rate)), 0, {}, []
    for family, recipes in takes.items():
        for i, recipe in enumerate(recipes):
            sound = cut(**recipe)
            chunks += [gap, sound]
            at += len(gap)
            cues[f"{family}{i}"] = [round(at / rate, 5), round(len(sound) / rate, 5)]
            at += len(sound)
    chunks.append(gap)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", "96k",
                    str(assets / "creature-voices.mp3")], input=np.concatenate(chunks).astype("<f4").tobytes(), check=True)
    (assets / "creature-voices.json").write_text(json.dumps(cues, indent=2) + "\n")
