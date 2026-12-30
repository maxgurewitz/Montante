"""Draw where each tracked point of a motion study goes, with frame numbers along the way.

    python tools/plot_motion_paths.py tools/studies/composed-rule-1.json docs/motion-studies

Needs numpy and matplotlib. Body panels are drawn around the hips and scaled
by the performer's height in that frame. Ground panels show the path across the floor.
"""
import json, sys
from pathlib import Path
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection
from matplotlib.colors import LinearSegmentedColormap

source, out = Path(sys.argv[1]), Path(sys.argv[2])
study = json.loads(source.read_text())
frames, cuts = study["frames"], study["cuts"]
paper, ink, soft, rule = "#ffffff", "#191919", "#666666", "#e7e7e7"
hues = ["#257de0", "#f47230", "#00b894"]
time = LinearSegmentedColormap.from_list("time", ["#84b9f3", "#257de0", "#0e3d7e"])
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 8, "text.color": ink, "axes.edgecolor": rule,
                     "figure.facecolor": paper, "axes.facecolor": paper, "savefig.facecolor": paper})

names = list(frames[0]["points"])
ground = {n: np.array([f["points"][n][:2] for f in frames]) for n in names}
def unseen(n):
    """Frames that lie further from a sighting than the gap between two marks."""
    seen = np.array([i for i, f in enumerate(frames) if len(f["points"][n]) == 2])
    return np.array([not len(seen) or abs(seen - i).min() > 1 for i in range(len(frames))])
guess = {n: unseen(n) for n in names}
height = np.array([f["height"] for f in frames])
hips = (ground["left_hip"] + ground["right_hip"]) / 2
body = {n: (p - hips) / height[:, None] for n, p in ground.items()}
first = [0] + [c["stop"] for c in cuts[:-1]]
last = [c["stop"] for c in cuts]
fps = study["fps"]
said = ["no", "one", "two", "three", "four", "five", "six"][len(cuts)] + (" cuts" if all(c["side"] for c in cuts) else " parts")
called = lambda c: f"{c['side']} {c['name']}".strip()
title = lambda n: n.replace("_", " ").capitalize()

def path(ax, p, estimated, a, b, color=None, width=2):
    """Solid where the point was seen, faint where it was interpolated or hidden."""
    pieces = np.stack([p[a:b], p[a + 1:b + 1]], 1)
    shade = [color or time(i / (len(p) - 1)) for i in range(a, b)]
    unsure = estimated[a:b] & estimated[a + 1:b + 1]
    lines = LineCollection(pieces, colors=shade, linewidths=np.where(unsure, width * .55, width), capstyle="round")
    lines.set_alpha(np.where(unsure, .6, 1.))
    ax.add_collection(lines)

def number(ax, p, at, centre, color=None, every=None, size=6.5, reach=9, room=None):
    """Mark frames, with each number pushed away from the middle of the path."""
    placed = [] if room is None else room
    span = np.ptp(p, axis=0).max() or 1
    # Two cuts that end in the same place share a label.
    names = {i: str(i) for i in at}
    ends = [i for i in at if i in last]
    for k, i in enumerate(ends):
        twin = next((j for j in ends[:k] if names[j] and np.hypot(*(p[i] - p[j])) < span * .09), None)
        if twin is not None: names[twin] += ", " + str(i); names[i] = ""
    for i in sorted(at, key=lambda i: i not in last):
        stop = i in last
        ax.plot(*p[i], "o", ms=8 if stop else 4, color=color or time(i / (len(p) - 1)), mec=paper, mew=1.2, zorder=4)
        if not names[i] or not stop and any(np.hypot(*(p[i] - q)) < span * .11 for q in placed): continue
        placed.append(p[i])
        d = p[i] - centre
        d = d / (np.hypot(*d) or 1) * reach
        ax.annotate(names[i], p[i], xytext=d, textcoords="offset points", ha="center", va="center", fontsize=size,
                    color=ink, fontweight="bold" if stop else "normal", zorder=5,
                    bbox=dict(boxstyle="round,pad=.08", fc=paper, ec="none", alpha=.75))

def tidy(ax, pts, pad=.12, square=False):
    ax.set_aspect("equal", adjustable="box")
    lo, hi = pts.min(0), pts.max(0)
    grow = max(hi - lo) * pad + .01
    lo, hi = lo - grow, hi + grow
    if square:
        half = max(hi - lo) / 2
        lo, hi = (lo + hi) / 2 - half, (lo + hi) / 2 + half
    ax.set_xlim(lo[0], hi[0]); ax.set_ylim(lo[1], hi[1])
    ax.set_xticks([]); ax.set_yticks([])

def bones(ax, p, i, color="#b9b8b1", width=1.2, alpha=1):
    for a, b in study["links"]:
        if a != "pommel": ax.plot(*np.array([p[a][i], p[b][i]]).T, color=color, lw=width, alpha=alpha, zorder=0, solid_capstyle="round")

def sheet(fig, heading, note):
    fig.text(.02, .988, heading, fontsize=15, fontweight="bold", va="top")
    # A low sheet needs more of its height for the same gap.
    fig.text(.02, min(.962, .988 - .3 / fig.get_figheight()), note, fontsize=9, color=soft, va="top")

def save(fig, name):
    out.mkdir(parents=True, exist_ok=True)
    fig.savefig(out / f"{source.stem}-{name}.png", dpi=150)
    plt.close(fig)

key = f"Pale to dark is early to late. Numbers are frames, {fps} a second. Large dots with bold numbers are the ends of the {said}. Thin, faint line: hidden or out of the picture, so estimated."

# One map for each point.
order = ["tip", "guard", "grip", "pommel", "right_hand", "left_hand", "right_elbow", "left_elbow", "head", "neck", "chest",
         "right_shoulder", "left_shoulder", "right_knee", "left_knee", "right_foot", "left_foot", "right_hip", "left_hip"]
fig, axes = plt.subplots(4, 5, figsize=(17, 14.5))
for ax, n in zip(axes.flat, order):
    p = body[n]
    path(ax, p, guess[n], 0, len(p) - 1)
    number(ax, p, sorted(set(range(0, len(p), 10)) - {i for s in last for i in range(s - 3, s + 4)} | set(last)), p.mean(0))
    tidy(ax, p, square=True)
    ax.set_title(title(n), fontsize=10, loc="left")
    ax.text(.99, .01, f"width {np.ptp(ax.get_xlim()):.2f} heights", transform=ax.transAxes, ha="right", fontsize=6.5, color=soft)
for ax in axes.flat[len(order):]: ax.axis("off")
sheet(fig, "Each point's path around the body", key + "\nEach panel has its own scale, given in its corner. Forwards is to the right.")
fig.tight_layout(rect=(0, 0, 1, .93))
save(fig, "points")

# The sword in each cut.
rows = -(-len(cuts) // 3)
fig, axes = plt.subplots(rows, 3, figsize=(16, 5.3 * rows + (rows == 1) * .6), squeeze=False)
trio = ["tip", "guard", "pommel"]
everything = np.concatenate([body[n] for n in [*trio, "head", "left_foot", "right_foot"]])
for ax, c, a, b in zip(axes.flat, cuts, first, last):
    bones(ax, body, b)
    for i in range(a, b + 1, 3): ax.plot(*np.array([body["pommel"][i], body["tip"][i]]).T, color=rule, lw=1, zorder=1)
    ax.plot(*np.array([body["pommel"][b], body["tip"][b]]).T, color=soft, lw=1.8, zorder=2)
    for n, hue in zip(trio, hues):
        path(ax, body[n], guess[n], a, b, hue)
        number(ax, body[n], range(a, b + 1, 3) if n == "tip" else [a, *range(a + 6, b - 4, 6), b], body["guard"][a:b + 1].mean(0), hue, size=7)
    tidy(ax, everything, .06)
    ax.set_title(f"{'Cut' if c['side'] else 'Part'} {c['cut']}: {called(c)}, frames {a} to {b}", fontsize=11, loc="left")
fig.legend([plt.Line2D([], [], color=h, lw=2, marker="o", mec=paper) for h in hues], [title(n) for n in trio],
           loc="upper right", ncol=3, frameon=False, fontsize=10, bbox_to_anchor=(.985, .985))
sheet(fig, "The sword, " + ("cut by cut" if cuts[0]["side"] else "part by part"), "Drawn around the hips, forwards to the right. Pale lines are the sword at every third frame.\nThe grey figure stands as it does at the end of the cut.")
fig.tight_layout(rect=(0, 0, 1, .925 if rows > 1 else .86))
save(fig, "sword")

# Points that work together.
groups = [("Tip, guard and pommel", ["tip", "guard", "pommel"]), ("Both hands and the head", ["right_hand", "left_hand", "head"]),
          ("Shoulders and hips, right side", ["right_shoulder", "right_hip", "right_knee"]), ("Shoulders and hips, left side", ["left_shoulder", "left_hip", "left_knee"])]
fig, axes = plt.subplots(2, 2, figsize=(15, 13.5))
for ax, (name, members) in zip(axes.flat, groups):
    for n, hue in zip(members, hues):
        path(ax, body[n], guess[n], 0, len(frames) - 1, hue, 1.6)
        number(ax, body[n], last if len(members) < 1 else sorted({0, *last}), body[n].mean(0), hue)
    tidy(ax, np.concatenate([body[n] for n in members]))
    ax.set_title(name, fontsize=11, loc="left")
    ax.legend([plt.Line2D([], [], color=h, lw=2) for h in hues], [title(n) for n in members], frameon=False, loc="best", fontsize=8.5)
sheet(fig, "Paths together, around the body", f"The numbered dots are the first frame and the ends of the {said}, so the same number in one panel is the same moment.")
fig.tight_layout(rect=(0, 0, 1, .935))
save(fig, "together")

# Across the floor, and when things happen.
fig, axes = plt.subplots(3, 1, figsize=(16, 13), gridspec_kw={"height_ratios": [2.3, 1, 1.15]})
ax = axes[0]
trio = ["head", "right_foot", "left_foot"]
for i in [0, *last]: bones(ax, ground, i)
for n, hue in zip(trio, hues):
    path(ax, ground[n], guess[n], 0, len(frames) - 1, hue)
    number(ax, ground[n], sorted({0, *last}), ground[n].mean(0) + [0, -.3 if n == "head" else .4], hue)
tidy(ax, np.concatenate([ground[n] for n in trio]), .05)
ax.set_title("Head and feet across the floor." + (" The fencer walks away from the camera, so the figure shrinks to the right." if np.ptp(height) > .1 else ""), fontsize=11, loc="left")
ax.legend([plt.Line2D([], [], color=h, lw=2) for h in hues], [title(n) for n in trio], frameon=False, loc="center right")
t = np.arange(len(frames))
def bands(ax):
    for c, a, b in zip(cuts, first, last):
        ax.axvline(b, color=rule, lw=1, zorder=0)
        ax.text((a + b) / 2, 1.02, f"{c['cut']} {called(c)}", transform=ax.get_xaxis_transform(), ha="center", fontsize=8, color=soft)
    ax.set_xlim(0, len(frames) - 1); ax.set_xticks(range(0, len(frames), 10)); ax.tick_params(length=0, colors=soft)
    for s in ("top", "right", "left"): ax.spines[s].set_visible(False)
    ax.grid(axis="y", color=rule, lw=.6)
ax = axes[1]
lead = (body["right_foot"][:, 0] - body["left_foot"][:, 0])
ax.plot(t, lead, color=hues[0], lw=2); ax.axhline(0, color=soft, lw=.8)
bands(ax); ax.set_title("Right foot ahead of the left, in heights. A crossing of the line is a step.\n", fontsize=11, loc="left")
ax = axes[2]
angle = np.array([f["bladeAngle"] for f in frames])
ax.plot(t, angle, color=hues[0], lw=2)
for b in last: ax.plot(b, angle[b], "o", ms=8, color=hues[0], mec=paper); ax.annotate(str(b), (b, angle[b]), xytext=(0, 9), textcoords="offset points", ha="center", fontweight="bold")
ax.set_yticks(range(-90, 811, 180) if np.ptp(angle) > 180 else range(0, 181, 30)); bands(ax); ax.set_xlabel("Frame", color=soft)
ax.set_title("Blade angle in degrees. Up is a rising wheel, down a falling one; 360 is a full turn.\n", fontsize=11, loc="left")
sheet(fig, "Steps and timing", f"The camera's pan has been taken out. Dots mark the ends of the {said}.")
fig.tight_layout(rect=(0, 0, 1, .945))
save(fig, "steps")
