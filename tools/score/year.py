"""The Ford · the year. Four waves for spring, autumn and winter, beside the four acts of summer.

Each piece takes the tune's falling turn, F–E–D, through another season. Three
interludes join the four waves, and every bar of a wave has a way out.
"""

import json
import sys
from pathlib import Path

import autumn
import numpy as np
import spring
import winter
from player import SR

pieces = spring.pieces | autumn.pieces | winter.pieces


def write(pieces, folder, names=()):
    from game_cues import encode, render_links

    output = Path(folder)
    (output / "links").mkdir(parents=True, exist_ok=True)
    for name in names or pieces:
        piece = pieces[name]
        mix, track, envelope, trim = piece.perform()
        length = round(piece.grid[-1], 2)
        print(name, length, "s", len(piece.notes), "notes, rms", round(float(np.sqrt(np.mean(mix**2))), 4))
        encode(output / f"{name}.mp3", mix)
        if piece.exits:
            kinds = piece.exits.split()
            ways = {name: (1, " ".join(kinds[b % len(kinds)] for b in range(piece.bars - 1)))}
            start = round(0.16 * SR)
            rows = render_links(output, name, start, start + round(length * SR), track, envelope, trim, piece.seconds, ways)[name]
            (output / "links" / f"{name}.json").write_text(json.dumps(rows))
    # Pieces can be rendered one by one, so gather what there is by now.
    lengths = {name: round(piece.grid[-1], 2) for name, piece in pieces.items()}
    (output / "periods.json").write_text(json.dumps(lengths, indent=2) + "\n")
    found = [(name, output / "links" / f"{name}.json") for name in pieces]
    rows = [f'  "{name}": [\n    ' + ",\n    ".join(map(json.dumps, json.loads(path.read_text()))) + "\n  ]" for name, path in found if path.exists()]
    if rows:
        (output / "links.json").write_text("{\n" + ",\n".join(rows) + "\n}\n")


if __name__ == "__main__":
    write(pieces, "ford/year", sys.argv[1:])
