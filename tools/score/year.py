"""The Ford · the year. Four waves for spring, autumn and winter, beside the four acts of summer.

Each piece takes the tune's falling turn, F–E–D, through another season. Each
repeats from its last bar, but has no interlude or alternative endings yet.
"""

import json
import sys
from pathlib import Path

import autumn
import numpy as np
import spring
import winter

pieces = spring.pieces | autumn.pieces | winter.pieces

if __name__ == "__main__":
    from game_cues import encode

    output = Path("ford/year")
    output.mkdir(parents=True, exist_ok=True)
    lengths = {name: round(piece.grid[-1], 2) for name, piece in pieces.items()}
    (output / "periods.json").write_text(json.dumps(lengths, indent=2) + "\n")
    for name in sys.argv[1:] or pieces:
        mix = pieces[name].render()
        print(name, round(pieces[name].grid[-1], 2), "s", len(pieces[name].notes), "notes, rms", round(float(np.sqrt(np.mean(mix**2))), 4))
        encode(output / f"{name}.mp3", mix)
