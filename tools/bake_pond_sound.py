"""Run python3 tools/bake_pond_sound.py [audio cache] with NumPy and ffmpeg."""
import json
from pathlib import Path
import subprocess
import sys

import numpy as np

cache = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.home()/".cache"/"montante-foley"
cache.mkdir(parents=True, exist_ok=True)
assets = Path(__file__).resolve().parents[1]/"src"
rate = 32000


def field_recording(key, low_cut):
    # CC0 recordings, see references/art-credits.txt. Only the cuts ship in the QA build.
    path = cache/(key.split("_")[0]+".mp3")
    if not path.exists():
        url = f"https://cdn.freesound.org/previews/{key[:3]}/{key}-hq.mp3"
        path.write_bytes(subprocess.check_output(["curl", "-fsSL", "--retry", "2", url]))
    filters = f"highpass=f={low_cut},lowpass=f=11800"
    data = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(path), "-af", filters,
                                    "-ac", "1", "-ar", str(rate), "-f", "f32le", "-"])
    return np.frombuffer(data, "<f4")


boots = field_recording("583756_4614795", 110)
puddle = field_recording("861369_8154783", 145)
river = field_recording("810481_15225881", 100)
rock = field_recording("583348_9395330", 60)
lake = field_recording("280219_2023784", 55)
gap = np.zeros(round(.06*rate))
chunks, cues = [gap], {}


def add(group, *layers):
    # Keep each boot strike's leading edge and taper off before the next stride.
    out = np.zeros(max(round((delay+length)*rate) for _, _, length, delay, _ in layers))
    for source, start, length, delay, gain in layers:
        i, j = round(start*rate), round(delay*rate)
        cut = source[i:i+round(length*rate)]
        t = np.arange(len(cut))/rate
        fade = np.minimum(1, t/.003) * np.minimum(1, (length-t)/min(.17, length*.36))**1.5
        out[j:j+len(cut)] += gain*cut*fade/np.max(np.abs(cut))
    cues.setdefault(group, []).append([round(sum(map(len, chunks))/rate, 5), round(len(out)/rate, 5)])
    # Match short-term loudness between takes even when a single droplet peaks.
    rms = np.sqrt(np.mean(out[:round(.18*rate)]**2))
    chunks.extend([.87*np.tanh(out*.145/rms), gap])


for start, length in [(5.65,.46), (14.31,.49), (7.52,.51), (21.044,.52), (21.52,.48), (20.416,.46)]:
    add("walk", (boots,start,length,0,1))
for start, length, foot in [(1.22,.4,30.36), (2.32,.44,32.02), (2.852,.458,20.405),
                            (5.054,.43,33.63), (6.222,.48,34.32), (6.787,.52,35.54)]:
    add("run", (puddle,start,length,0,1), (boots,foot,.24,0,.45))
for start in [3.40, 22.63, 25.30]:
    add("slide", (river,start,.43,0,.7), (puddle,4.3,.4,.025,.45))
add("impact", (rock,0,.82,0,.92), (lake,.31,.7,.04,.49))
add("impact", (lake,0,.94,0,.86), (rock,.846,.64,.02,.78))
add("impact", (rock,.4,.91,0,.77), (puddle,3.916,.74,0,.92))

subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(rate),
                "-ac", "1", "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", "80k",
                str(assets/"pond-foley.mp3")], input=np.concatenate(chunks).astype("<f4").tobytes(), check=True)
(assets/"pond-foley.json").write_text(json.dumps(cues, indent=2)+"\n")
