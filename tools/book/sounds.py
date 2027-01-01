"""Run python3 tools/book/sounds.py FOLDER with NumPy, SciPy and ffmpeg.

FOLDER holds these recordings from Freesound, each named by its number. All of
them are in the public domain (CC0).
  164806.mp3  pages that turn, and a book that is closed and opened
  433862.mp3  a book in leather, slammed shut
  484906.mp3  a book that falls
  726518.mp3  a page of a big book

A page is heard twice: it sweeps through the air and then slaps down. `lands`
says when that is, so that the book can turn its leaf in time with it.
"""
import json
from pathlib import Path
import subprocess
import sys

import numpy as np
from scipy.ndimage import uniform_filter1d
from scipy.signal import butter, istft, sosfiltfilt, stft

rate, folder = 44100, Path(sys.argv[1])
target = Path(__file__).resolve().parents[2]/"src/book"


def read(number):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", folder/f"{number}.mp3", "-ac", "2", "-ar", str(rate), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.nan_to_num(np.frombuffer(raw, np.float32).reshape(-1, 2).T.astype(float))


def calm(sound, still):
    """Take away what is also there while nothing happens."""
    f, t, all_ = stft(sound, rate, nperseg=1024)
    _, _, room = stft(sound[:, int(still[0]*rate):int(still[1]*rate)], rate, nperseg=1024)
    level = np.sqrt((abs(room)**2).mean(-1, keepdims=True))
    power = uniform_filter1d(abs(all_)**2, 3, axis=-1)
    keep = np.clip(1-2.2*level**2/(power+1e-15), .04, 1)**.7
    return istft(all_*keep, rate, nperseg=1024)[1]


def band(sound, low=None, high=None):
    if low: sound = sosfiltfilt(butter(2, low, "high", fs=rate, output="sos"), sound)
    if high: sound = sosfiltfilt(butter(2, high, "low", fs=rate, output="sos"), sound)
    return sound


def loudness(sound, over=.01):
    return np.sqrt(uniform_filter1d((sound**2).mean(0), int(over*rate)))


def cut(sound, start, end, rise=.02, fall=.09):
    """From where it can first be heard to where it no longer can."""
    part = sound[:, int(start*rate):int(end*rate)]
    level = loudness(part)
    heard = np.flatnonzero(level > level.max()*.03)
    part = part[:, max(0, heard[0]-int(.01*rate)):heard[-1]+int(.05*rate)].copy()
    up, down = int(rise*rate), min(int(fall*rate), part.shape[1]//3)
    part[:, :up] *= np.sin(np.linspace(0, np.pi/2, up))**2
    part[:, -down:] *= np.cos(np.linspace(0, np.pi/2, down))**2
    return part


def put(sound, other, at, gain):
    """Lay another sound under this one, its loudest moment at `at` seconds."""
    start = int(at*rate)-loudness(other).argmax()
    if start < 0: other, start = other[:, -start:], 0
    out = np.zeros((2, max(sound.shape[1], start+other.shape[1])))
    out[:, :sound.shape[1]] += sound
    out[:, start:start+other.shape[1]] += gain*other
    return out


even = lambda sound, to: sound*to/loudness(sound, .03).max()
peak = lambda sound: float(loudness(sound).argmax()/rate)

pages, leather, fall, big = calm(read(164806), (13.3, 14.4)), read(433862), read(484906), read(726518)
pages = band(pages, 110)
# The weight of a whole book, without the clap on top.
weight = even(cut(band(fall, 45, 420), .24, .8, .004), 1)
slam = even(cut(band(leather, 60, 5200), 36.6, 37.5, .003, .3), 1)
sheet = even(cut(band(big, 90, 3800), 0, .72, .05, .2), 1)

clips = []
for start in (.5, 2.1, 3.75, 5.45, 7.25, 8.95, 10.65, 12.15):
    page = even(cut(pages, start, start+.95), .17)
    lands = peak(page)
    page = put(page, sheet, lands, .05)
    clips.append(("turn", put(page, weight, lands+.012, .028), lands))
opened = even(cut(pages, 24.9, 26.6, fall=.3), .17)
clips.append(("open", put(opened, weight, peak(opened), .07), peak(opened)))
shut = even(cut(pages, 21.2, 22.6, fall=.3), .15)
lands = peak(shut)
clips.append(("shut", put(put(shut, slam, lands, .07), weight, lands, .15), lands))

gap = np.zeros((2, int(.08*rate)))
parts, cues, at = [gap], {}, .08
for name, sound, lands in clips:
    parts += [sound, gap]
    long = sound.shape[1]/rate
    cues.setdefault(name, []).append([round(at, 4), round(long, 4), round(lands, 4)])
    at += long+.08
whole = np.concatenate(parts, 1)
print(cues, "peak", abs(whole).max())
whole *= .72/abs(whole).max()
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(rate), "-ac", "2", "-i", "-", "-b:a", "112k", target/"pages.mp3"], input=whole.T.astype(np.float32).tobytes(), check=True)
(target/"pages.json").write_text(json.dumps(cues)+"\n")
