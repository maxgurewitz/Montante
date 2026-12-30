"""Render independent phrases with the performance and dynamics of the listening take."""

import json
import subprocess
from bisect import bisect_right
from itertools import pairwise
from pathlib import Path

import acts
import numpy as np
import overture
from cadences import close, exits
from player import SR, hall, master, performance, play
from score import grid, seconds

# Each cue includes the players' lead-in and the natural decay of its last
# notes. Schedule the next lead-in a phrase later, while that decay still rings.
cues = {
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


def encode(path, samples):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-",
         "-ar", "32000", "-b:a", "160k", str(path)],
        input=samples.astype("<f4").tobytes(), check=True,
    )


def render_links(output, name, start, end, track, envelope, trim, clock_at, exits=exits, voices=None):
    # Start with precisely the orchestra that was already playing. Rebuild
    # its last seconds without the next bar, so hall and note releases carry
    # on even if a new part would normally have entered early.
    entries, bank = {}, []
    for key, (first, choices) in exits.items():
        if key.split("-")[0] != name:
            continue
        entries[key] = []
        for bar, kind in enumerate(choices.split(), first):
            if kind == ".":
                continue
            cut = round((clock_at(6 * bar) + .16) * SR)
            assert start < cut < end
            parts, clock, beats = close(kind, bar, clock_at)
            duration = clock(beats)
            length = round((duration + 1.45) * SR)
            history = min(cut - start, 4 * SR)
            dry = np.zeros((history + length, 2), dtype="f")
            for at, frame, left, right in track:
                if at >= 6 * bar:
                    break
                i = history + frame - cut
                lo, hi = max(i, 0), min(len(dry), i + len(left))
                if lo < hi:
                    dry[lo:hi, 0] += left[lo-i:hi-i]
                    dry[lo:hi, 1] += right[lo-i:hi-i]

            sung = 0
            if voices is not None:
                # The singers stop at the bar line, and only the hall goes on.
                sung = np.zeros_like(dry)
                heard = voices[cut - history : cut + round(.18 * SR)]
                sung[:len(heard)] = heard
                sung[:len(heard)] *= np.interp(np.arange(len(heard)), [history + .07 * SR, history + .18 * SR], [1, 0])[:, None]
                dry += .45 * sung
                sung = .55 * sung[history:]

            rng = np.random.default_rng(1100 + bar)
            previous = {}
            for n in sorted(parts, key=lambda note: note.at):
                delay, y, pan = play(n, rng, previous.get(n.part) == n.at, clock)
                previous[n.part] = n.at + n.length if n.art in ("leg", "ten") else None
                i = history + round((delay + .18) * SR)
                angle = np.pi / 4 * (1 + pan)
                dest = dry[i:i+len(y)]
                dest[:, 0] += y[:len(dest)] * np.cos(angle)
                dest[:, 1] += y[:len(dest)] * np.sin(angle)

            gain = envelope[cut:cut + length].copy()
            # Keep the starting gain identical across the splice. Ease away
            # from the original crescendo as fewer players finish the cadence.
            gain[:] = np.interp(np.arange(length), [0, .12 * SR, .7 * SR],
                                [gain[0], gain[int(.12 * SR)], np.median(envelope[cut-SR:cut])])
            link = np.tanh((hall(dry)[history:] + sung) * gain[:, None]) * trim
            link[:128] *= np.linspace(0, 1, 128)[:, None]
            link[-SR // 3:] *= np.linspace(1, 0, SR // 3)[:, None]
            # One file per outgoing cue. Each entry is the splice time in the
            # cue, the position in this file and the time to the new pickup.
            offset = sum(map(len, bank))
            entries[key].append([round((cut - start) / SR, 6), round(offset / SR, 6), round(duration, 6)])
            bank.append(link)
    encode(output / f"{name}-links.mp3", np.concatenate(bank))
    return entries


def render_phrases(output, cues, grid, seconds, performance, master):
    bars = [*cues.values(), (len(grid) - 1) // 12]
    starts = [round((seconds(bar * 6) + 0.16) * SR) for bar in bars]
    mixes = [np.zeros((b - a + 5 * SR // 2, 2), dtype="f") for a, b in pairwise(starts)]
    full = np.zeros((int((grid[-1] + 3.2) * SR), 2), dtype="f")
    names = list(cues)
    tracks = {name: [] for name in names}
    for at, frame, left, right in performance():
        # Split by the written note, before reverb. A cut in the continuous
        # master would pick up the next section's attacks on every repeat.
        full[frame : frame + len(left), 0] += left
        full[frame : frame + len(right), 1] += right
        k = bisect_right(bars, at / 6) - 1
        # The concert introduction still contributes to the original master.
        # Its place in the game is taken by the separate title performance.
        if k < 0:
            continue
        tracks[names[k]].append((at, frame, left, right))
        i = frame - starts[k]
        assert i >= 0
        mixes[k][i : i + len(left), 0] += left
        mixes[k][i : i + len(right), 1] += right

    # Share gain automation across all phrases so quiet moments stay quiet.
    _, envelope, trim = master(hall(full))
    periods, links = {}, {}
    for name, a, b, dry in zip(cues, starts, starts[1:], mixes):
        samples = np.tanh(hall(dry) * envelope[a : a + len(dry), None]) * trim
        samples[-SR // 4 :] *= np.linspace(1, 0, SR // 4)[:, None]
        periods[name] = round((b - a) / SR, 6)
        encode(output / f"{name}.mp3", samples)
        if name in exits:
            links.update(render_links(output, name, a, b, tracks[name], envelope, trim, seconds))
    return periods, links


def render():
    output = Path("ford")
    output.mkdir(exist_ok=True)
    periods, links = render_phrases(
        output, overture.cues, overture.grid, overture.seconds, overture.performance, overture.master
    )
    game_periods, game_links = render_phrases(output, cues, grid, seconds, performance, master)
    periods.update(game_periods)
    links.update(game_links)
    act_periods, act_links = render_phrases(
        output, acts.cues, acts.grid, acts.seconds, acts.performance, acts.master
    )
    periods.update(act_periods)
    links.update(act_links)
    rows = [f'  "{key}": [\n    ' + ",\n    ".join(map(json.dumps, values)) + "\n  ]" for key, values in links.items()]
    (output / "links.json").write_text("{\n" + ",\n".join(rows) + "\n}\n")
    (output / "periods.json").write_text(json.dumps(periods, indent=2) + "\n")


if __name__ == "__main__":
    render()
