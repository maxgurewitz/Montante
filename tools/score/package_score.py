"""Package the recording, chapter markers and overview waveform for the listening page."""

import json
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf

from score import SECTIONS, seconds, tempo

source = Path("The Ford.wav")
audio, rate = sf.read(source, dtype="float32")
# Include the lead-in used for early bow attacks. Start a hair before the beat.
bars = [0] + [round(seconds(b * 6) + 0.18, 2) for b in range(1, len(tempo) + 1)]
chapters = [[bars[b], label] for b, label in SECTIONS.items()]
levels = np.array([np.sqrt(np.mean(block**2)) for block in np.array_split(audio, 144)])
overview = np.round(100 * (levels / levels.max()) ** 0.72).astype(int).tolist()
data = {"bars": bars, "chapters": chapters, "wave": overview, "duration": round(len(audio) / rate, 3)}
Path("recording.js").write_text("const recording = " + json.dumps(data, ensure_ascii=False) + ";\n")
tags = [";FFMETADATA1", "title=The Ford", "album=Montante", "genre=Classical"]
for i, (t, label) in enumerate(chapters):
    end = chapters[i + 1][0] if i + 1 < len(chapters) else data["duration"]
    tags += [
        "[CHAPTER]",
        "TIMEBASE=1/1000",
        f"START={round(t * 1000)}",
        f"END={round(end * 1000)}",
        f"title={label}",
    ]
subprocess.run(
    [
        "ffmpeg",
        "-v",
        "error",
        "-y",
        "-i",
        str(source),
        "-f",
        "ffmetadata",
        "-i",
        "pipe:0",
        "-map_metadata",
        "1",
        "-map_chapters",
        "1",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "256k",
        "the-ford.mp3",
    ],
    input="\n".join(tags).encode(),
    check=True,
)
