"""The Ford · the year. Four waves for spring, autumn and winter, beside the four acts of summer.

Each piece takes the tune's falling turn, F–E–D, through another season. Three
interludes join the four waves, and every bar of a wave has a way out. The dances
of the bosses are rendered here too, with the guests and the choirs of either.
"""

import json
import sys
from pathlib import Path

import autumn
import bosses
import dress
import numpy as np
import spring
import sung
import winter
from player import SR

finished = dress.pieces | sung.pieces
waves = {name: finished.get(name, piece) for name, piece in (spring.pieces | autumn.pieces | winter.pieces).items()}
dances = {name: finished.get(name, piece) for name, piece in bosses.pieces.items()}


def write(pieces, folder, names):
    from game_cues import encode, render_links

    output = Path(folder)
    (output / "links").mkdir(parents=True, exist_ok=True)
    for name in [n for n in pieces if n in names or not names]:
        piece = pieces[name]
        mix, track, envelope, trim, voices = piece.perform()
        length = round(piece.grid[-1], 2)
        print(name, length, "s", len(piece.notes), "notes, rms", round(float(np.sqrt(np.mean(mix**2))), 4))
        encode(output / f"{name}.mp3", mix)
        if piece.choir:
            print("", *piece.choir.words(), sep="\n  ")
        if piece.exits:
            kinds = piece.exits.split()
            ways = {name: (1, " ".join(kinds[b % len(kinds)] for b in range(piece.bars - 1)))}
            start = round(0.16 * SR)
            rows = render_links(output, name, start, start + round(length * SR), track, envelope, trim, piece.seconds, ways, voices)[name]
            (output / "links" / f"{name}.json").write_text(json.dumps(rows))
    # Pieces can be rendered one by one, so gather what there is by now.
    lengths = {name: round(piece.grid[-1], 2) for name, piece in pieces.items()}
    (output / "periods.json").write_text(json.dumps(lengths, indent=2) + "\n")
    found = [(name, output / "links" / f"{name}.json") for name in pieces]
    rows = [f'  "{name}": [\n    ' + ",\n    ".join(map(json.dumps, json.loads(path.read_text()))) + "\n  ]" for name, path in found if path.exists()]
    if rows:
        (output / "links.json").write_text("{\n" + ",\n".join(rows) + "\n}\n")


if __name__ == "__main__":
    names = sys.argv[1:]
    for pieces, folder in ((waves, "ford/year"), (dances, "ford/bosses")):
        if not names or any(name in pieces for name in names):
            write(pieces, folder, names)
