"""Render independent phrases with the performance and dynamics of the listening take."""

import json
import subprocess
from bisect import bisect_right
from pathlib import Path

import numpy as np

from player import SR, hall, master, performance
from score import grid, seconds

# Each cue includes the players' lead-in and the natural decay of its last
# notes. Schedule the next lead-in a phrase later, while that decay still rings.
cues = {
    "title": 0,
    "merchant": 8,
    "wave": 16,
    "healing": 32,
    "hunt": 36,
    "approach": 52,
    "battle": 60,
    "victory": 84,
    "reprise": 92,
    "fall": 100,
    "drag": 101,
    "return": 108,
}


def render():
    output = Path("ford")
    output.mkdir(exist_ok=True)
    bars = [*cues.values(), 112]
    starts = [round((seconds(bar * 6) + 0.16) * SR) for bar in bars]
    mixes = [np.zeros((b - a + 5 * SR // 2, 2), dtype="f") for a, b in zip(starts, starts[1:])]
    full = np.zeros((int((grid[-1] + 3.2) * SR), 2), dtype="f")
    for at, frame, left, right in performance():
        # Split by the written note, before reverb. A cut in the continuous
        # master would pick up the next section's attacks on every repeat.
        k = bisect_right(bars, at / 6) - 1
        i = frame - starts[k]
        assert i >= 0
        mixes[k][i : i + len(left), 0] += left
        mixes[k][i : i + len(right), 1] += right
        full[frame : frame + len(left), 0] += left
        full[frame : frame + len(right), 1] += right

    # Share gain automation across all phrases so quiet moments stay quiet.
    _, envelope, trim = master(hall(full))
    periods = {}
    for name, a, b, dry in zip(cues, starts, starts[1:], mixes):
        samples = np.tanh(hall(dry) * envelope[a : a + len(dry), None]) * trim
        samples[-SR // 4 :] *= np.linspace(1, 0, SR // 4)[:, None]
        periods[name] = round((b - a) / SR, 6)
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-",
             "-ar", "32000", "-b:a", "160k", str(output / f"{name}.mp3")],
            input=samples.astype("<f4").tobytes(), check=True,
        )
    (output / "periods.json").write_text(json.dumps(periods, indent=2) + "\n")


if __name__ == "__main__":
    render()
