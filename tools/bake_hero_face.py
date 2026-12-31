"""Sculpt the fighter's face from the attributed Infinite-Realities scan.

Usage: python3 tools/bake_hero_face.py LeePerrySmith.glb Map-COL.jpg src/heroFace.bin
Requires numpy and Pillow. See references/README.md for the source and license.

The scan gives the anatomy. It is reshaped into a leaner, darker man with a
strong brow and jaw, the lids are cut open over two eyes, and the brows, lashes
and a short beard are laid on hair by hair. Lengths are in centimetres of the
head's own frame, with the face toward -z, until they are packed. The game then
fits the head to the body, which narrows it: see `fitted`.
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image

rng = np.random.default_rng(1605)


def read(path):
    source = Path(path).read_bytes()
    header = struct.unpack_from("<I", source, 12)[0]
    model, buffer = json.loads(source[20 : 20 + header]), source[28 + header :]

    def attribute(index):
        attr = model["accessors"][index]
        view = model["bufferViews"][attr["bufferView"]]
        size = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}[attr["type"]]
        dtype = {5123: "<u2", 5126: "<f4"}[attr["componentType"]]
        return np.frombuffer(buffer, dtype, attr["count"] * size, view.get("byteOffset", 0) + attr.get("byteOffset", 0)).reshape(-1, size)

    primitive = model["meshes"][0]["primitives"][0]
    names = primitive["attributes"]
    return attribute(primitive["indices"]).reshape(-1, 3), *(attribute(names[k]).astype(float) for k in ("POSITION", "NORMAL", "TEXCOORD_0"))


# What the fit does to a length across, up and forward (fittedAnatomy.ts).
fitted = np.array([0.745, 0.91, 0.80]) / 0.82


def step(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bump(*parts):
    return np.exp(-sum(((d) / w) ** 2 for d, w in parts))


def unit(v):
    return v / np.maximum(1e-9, np.linalg.norm(v, axis=-1, keepdims=True))


def lerp(a, b, t):
    return a + (b - a) * t


# ---- The shape
def scanned(p):
    x = -(p[:, 0] + 0.086) * (6.9 + 0.7 * np.exp(-(((p[:, 1] - 0.2) / 0.92) ** 2)))
    y = (p[:, 1] + 0.62) * 6.5 - 1.3 * np.maximum(p[:, 1] - 2.1, 0)
    return np.stack((x, y, -6.4 * p[:, 2]), 1)


def sculpt(p):
    x, y, z = p.T
    a, s = np.abs(x), np.sign(x)
    front = step(-z, 2, 9)
    dx, dy, dz = np.zeros_like(x), np.zeros_like(x), np.zeros_like(x)
    # The outer corners of the eyes come up level with the inner ones.
    dy += front * 0.14 * np.clip(a - 2.35, 0, 4.2) * bump((y - 14.9, 1.5)) * (1 - step(a, 6.6, 8.6))
    # Deeper sockets under a stronger, straighter brow.
    dz -= front * 0.42 * bump((a - 3.9, 2.7), (y - 17.1, 0.75))
    dz += front * 0.18 * bump((a - 4.4, 2.2), (y - 16.2, 0.55))
    dy -= front * 0.30 * bump((a - 3.6, 3.0), (y - 17.4, 1.1))
    # A strong Mediterranean nose: a high bridge with a slight arch, a full tip
    # that points level, and nostrils to match.
    nose = step(-z, 11.8, 13.4) * step(y, 9.3, 10.3) * (1 - step(y, 15.4, 17.4)) * (1 - step(a, 2.2, 3.6))
    dx -= x * 0.10 * nose * step(y, 11.2, 13.2)
    dx += x * 0.10 * nose * (1 - step(y, 10.8, 12.4))
    dz -= 0.62 * bump((x, 1.05), (y - 13.6, 1.75)) * front
    dz -= 0.50 * bump((x, 1.5), (y - 10.9, 1.35)) * step(-z, 12.6, 15)
    dy -= 0.24 * bump((x, 1.5), (y - 10.7, 1.1)) * step(-z, 13.4, 15.5)
    # High cheekbones, and hollows below them.
    cheek = bump((a - 7.5, 1.7), (y - 12.9, 1.2)) * step(-z, 4, 8)
    dx += s * 0.30 * cheek
    dz -= 0.28 * cheek
    hollow = bump((a - 6.9, 1.9), (y - 8.4, 2.1)) * step(-z, 4, 8)
    dx -= s * 0.74 * hollow
    dz += 0.42 * hollow
    # A square jaw with a clean edge, and a chin that comes forward.
    dx += s * 0.26 * bump((a - 8.2, 1.7), (y - 4.6, 1.7), (z + 4.6, 3.2))
    chin = bump((a - 1.1, 1.7), (y - 2.4, 1.35)) * step(-z, 9.5, 13)
    dz -= 0.62 * chin
    dy -= 0.42 * chin
    dx += s * 0.32 * bump((a - 2.4, 1.1), (y - 2.3, 1.2)) * step(-z, 9.5, 13)
    throat = bump((y + 0.6, 1.5), (z + 9.2, 3.4)) * (1 - step(a, 6.5, 9))
    dy += 1.15 * throat
    # The corners of the mouth rest level, and the lips are a little fuller.
    dy += 0.34 * bump((a - 3.2, 1.0), (y - 7.0, 0.8)) * front
    dz -= 0.16 * bump((a - 0.6, 1.5), (y - 6.35, 0.5)) * front + 0.10 * bump((a - 0.5, 1.4), (y - 7.6, 0.45)) * front
    # A long lower face.
    dy -= 0.50 * front * (1 - step(y, 1.5, 5.2))
    # The ears lie close, under the hair.
    dx -= s * 0.75 * np.maximum(a - 9.9, 0) * step(z, -5.5, -3.5)
    x, y, z = x + dx, y + dy, z + dz
    # Leaner from the temples down.
    lean = lerp(0.985, 0.90, 1 - step(y, 4, 14))
    x = x * lerp(1, lean, step(-z, -2, 5) * (1 - step(y, 19, 23)))
    return np.stack((x, y, z), 1)


def bend(p, n):
    """Moves places, and turns their normals as the shape does."""
    e = 0.02
    side = unit(np.cross(n, np.where(np.abs(n[:, 1:2]) < 0.9, [[0, 1.0, 0]], [[1.0, 0, 0]])))
    up = np.cross(n, side)
    a, b = (sculpt(p + e * t) - sculpt(p - e * t) for t in (side, up))
    turned = unit(np.cross(a, b))
    turned *= np.sign(np.sum(np.cross(side, up) * n, 1))[:, None]
    return sculpt(p), turned


triangles, position, normal, chart = read(sys.argv[1])
image = np.asarray(Image.open(sys.argv[2]).convert("RGB")).astype(float)
body = scanned(position)
corners = body[triangles]
area = np.linalg.norm(np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0]), axis=1)
middle = corners.mean(1)
total = area.sum() / 2
closer = np.where((middle[:, 2] < -4) & (middle[:, 1] > -1) & (middle[:, 1] < 21), 1, 0.2)
area *= closer
pick = rng.choice(len(triangles), 1500000, p=area / area.sum())
share = rng.random((len(pick), 2))
over = share.sum(1) > 1
share[over] = 1 - share[over]
share = np.column_stack((1 - share.sum(1), share))
blend = lambda data: np.einsum("ijk,ij->ik", data[triangles[pick]], share)
p, n = bend(blend(body), unit(blend(normal * [-1, 1, -1])))
uv = blend(chart)
rgb = image[((1 - uv[:, 1]) * 1023).astype(int).clip(0, 1023), (uv[:, 0] * 1023).astype(int).clip(0, 1023)]
weight = closer[pick]
# The gorget hides the rest of the neck, and the hair the crown.
keep = (p[:, 1] > -2.6) & (p[:, 1] < 22.6)
p, n, rgb, weight = p[keep], n[keep], rgb[keep], weight[keep]
total *= np.sum(1 / weight) / np.sum(1 / closer[pick])

# The nearest skin at a place seen from the front.
grid, low = 0.10, np.array([-13, -5])
depth = np.full((262, 330), np.inf)
np.minimum.at(depth, tuple(((p[:, :2] - low) / grid).astype(int).clip(0, [261, 329]).T), p[:, 2])


def skin_at(x, y):
    i, j = ((np.asarray(x) - low[0]) / grid).astype(int), ((np.asarray(y) - low[1]) / grid).astype(int)
    return np.min([depth[i + a, j + b] for a in (0, 1) for b in (0, 1)], axis=0)


# ---- The skin
x, y, z = p.T
a = np.abs(x)
olive = np.array([134, 95, 67.0])
rgb = lerp(rgb * [0.66, 0.60, 0.48], olive, 0.55)
front = step(-z, 6, 9.5)
paint = lambda color, how: rgb.__iadd__((np.array(color, float) - rgb) * np.clip(how, 0, 1)[:, None])
# Warm where the blood is near, and shaded where little light gets in.
paint([146, 88, 68], 0.22 * front * (bump((a - 5.6, 2.2), (y - 11.4, 1.5)) + bump((x, 1.5), (y - 11.2, 1.0))))
paint([58, 34, 25], 0.42 * front * bump((a - 3.7, 2.2), (y - 16.25, 0.42)))
paint([70, 42, 32], 0.22 * front * bump((a - 4.1, 1.9), (y - 13.75, 0.35)))
paint([26, 13, 10], 0.90 * front * step(-n[:, 1], 0.35, 0.8) * bump((a - 0.72, 0.34), (y - 10.55, 0.36)) * step(-z, 12, 13))
mouth = 7.03 + 0.10 * bump((a - 0.9, 0.9)) - 0.028 * a**2 + 0.30 * bump((a - 3.2, 1.0))
half = np.sqrt(np.clip(1 - (a / 3.0) ** 2, 0, 1))
upper = 0.98 * half * (1 - 0.18 * bump((x, 0.42)))
lower = 1.05 * half
lips = front * np.where(y > mouth, 1 - step(y - mouth, upper - 0.16, upper + 0.10), 1 - step(mouth - y, lower - 0.2, lower + 0.12)) * (half > 0)
paint([132, 78, 66], 0.62 * lips)
paint([104, 58, 50], 0.35 * lips * (y > mouth))
paint([40, 17, 15], 0.85 * front * bump((y - mouth, 0.085)) * (1 - step(a, 2.7, 3.1)))
paint([66, 38, 29], 0.40 * front * bump((y - 5.65, 0.26), (x, 1.5)))

# ---- The beard: short, dense along the jaw, and clean on the cheek
cheek_line = np.interp(a, [0, 3.3, 4.4, 5.6, 6.6, 7.3, 7.9, 8.6], [7.9, 8.7, 8.0, 7.0, 7.3, 9.2, 12.4, 14.0])
jaw = (1 - step(y, cheek_line - 1.7, cheek_line + 0.2)) * step(y, 0.1, 1.5) * step(-z, 0.6, 3.2)
moustache = step(y, mouth + upper + 0.02, mouth + upper + 0.32) * (1 - step(y, 8.85 - 0.16 * a, 9.55 - 0.22 * a)) * (1 - step(a, 3.6, 4.5)) * front
moustache *= 1 - 0.25 * bump((x, 0.22))
bare = 1 - step(np.hypot(a / 3.15, (y - 6.85) / 1.65), 0.90, 1.12)
patch = bump((x, 0.75), (y - 5.3, 0.55))
beard = np.clip(np.maximum(jaw * (1 - bare * (1 - patch)), moustache), 0, 1) * (1 - lips)
# The sideburns narrow as they rise.
beard *= np.where(y > 7.5, step(z, lerp(-10.5, -5.6, np.clip((y - 7.5) / 5, 0, 1)), lerp(-8.2, -3.8, np.clip((y - 7.5) / 5, 0, 1))), 1) * (1 - moustache) + moustache
beard = np.where(y > 13.2, beard * (1 - step(y, 13.2, 14.6)), beard)
paint([40, 29, 23], 0.80 * beard + 0.10 * moustache)
# The skin darkens into the roots of the hair.
paint([44, 34, 29], 0.85 * front * step(y, 20.2 - 0.05 * a**2, 21.7 - 0.05 * a**2))

# ---- The eyes
eye_x, eye_half = 4.36, 1.96
inner, outer = eye_x - eye_half, eye_x + eye_half
span = lambda ax: np.clip((ax - inner) / (outer - inner), 0, 1)
floor = lambda ax: 15.10 + 0.08 * span(ax) - 0.35 * np.sin(np.pi * span(ax) ** 1.12) ** 0.85
roof = lambda ax: 15.10 + 0.08 * span(ax) + 0.43 * np.sin(np.pi * span(ax) ** 0.86) ** 0.78
opened = (a > inner) & (a < outer) & (y > floor(a)) & (y < roof(a)) & (z < -9)
# The fold over the lid, and the soft edges around the opening.
near = (a > inner - 0.4) & (a < outer + 0.5) & (z < -9)
fold = near * bump((y - roof(a) - 0.40 + 0.10 * np.abs(span(a) - 0.4), 0.075))
paint([52, 30, 23], 0.62 * fold)
paint([60, 36, 29], 0.45 * near * bump((y - floor(a) + 0.42, 0.13)) * step(span(a), 0.02, 0.3) * (1 - step(span(a), 0.75, 1)))
paint([122, 72, 58], 0.55 * near * bump((y - floor(a), 0.13)))
paint([34, 22, 18], 0.70 * near * bump((y - roof(a), 0.075)))


# ---- Gathering the samples
def spread(where, apart):
    """Picks samples that all lie about as far from each other."""
    some = rng.permutation(np.flatnonzero(where))
    # Enough of them to leave no hole.
    some = some[: int(26 * where_area(where) / apart**2)]
    q, taken, chosen = p[some], {}, []
    for index, place, (i, j, k) in zip(some.tolist(), q.tolist(), np.floor(q / apart).astype(int).tolist()):
        for cell in ((i + a, j + b, k + c) for a in (0, -1, 1) for b in (0, -1, 1) for c in (0, -1, 1)):
            if any((place[0] - o[0]) ** 2 + (place[1] - o[1]) ** 2 + (place[2] - o[2]) ** 2 < apart**2 for o in taken.get(cell, ())):
                break
        else:
            taken.setdefault((i, j, k), []).append(place)
            chosen.append(index)
    return np.array(chosen)


def where_area(where):
    return total * np.mean(np.where(where, 1 / weight, 0)) / np.mean(1 / weight)


def turned(m, along=None):
    """The rotation that takes z to the normal, and y along a hair."""
    if along is None:
        along = np.where(np.abs(m[:, 1:2]) < 0.9, [[0, 1.0, 0]], [[0, 0, 1.0]])
    along = unit(along - m * np.sum(along * m, 1, keepdims=True))
    r = np.stack((np.cross(along, m), along, m), 2)
    q = np.empty((len(m), 4))
    w = 1 + r[:, 0, 0] + r[:, 1, 1] + r[:, 2, 2]
    # Shepperd's method, by whichever part is largest.
    kinds = np.stack((1 + r[:, 0, 0] - r[:, 1, 1] - r[:, 2, 2], 1 - r[:, 0, 0] + r[:, 1, 1] - r[:, 2, 2], 1 - r[:, 0, 0] - r[:, 1, 1] + r[:, 2, 2], w), 1)
    k = kinds.argmax(1)
    d21, d02, d10 = r[:, 2, 1] - r[:, 1, 2], r[:, 0, 2] - r[:, 2, 0], r[:, 1, 0] - r[:, 0, 1]
    s10, s20, s21 = r[:, 1, 0] + r[:, 0, 1], r[:, 2, 0] + r[:, 0, 2], r[:, 2, 1] + r[:, 1, 2]
    rows = [np.stack(t, 1) for t in ((kinds[:, 0], s10, s20, d21), (s10, kinds[:, 1], s21, d02), (s20, s21, kinds[:, 2], d10), (d21, d02, d10, w))]
    for i in range(4):
        q[k == i] = rows[i][k == i]
    return unit(q)


out = []


def put(q, m, c, wide, long, finish, along=None):
    size = np.ones(len(q))
    out.append(np.column_stack((q, turned(m, along), c, size * wide, size * long, size * finish)))


whole = ~opened
fine = (z < -9.5) & (a < 7) & (y > 5.2) & (y < 17.6)
facing = (z < -3) & (y > -0.5) & (y < 21)
skin, hair, eye = 0, 1, 2
for region, apart in ((whole & fine, 0.165), (whole & facing & ~fine, 0.24), (whole & ~facing, 0.52)):
    chosen = spread(region, apart)
    put(p[chosen], n[chosen], rgb[chosen], 1.08 * apart, 1.08 * apart, skin)

for side in (-1, 1):
    # The rims of the lids run back to the eye.
    for edge, color in ((roof, [46, 27, 21]), (floor, [140, 84, 70])):
        ax = np.repeat(np.linspace(inner, outer, 34), 4)
        back = np.tile(np.linspace(0.02, 0.42, 4), 34)
        q = np.stack((side * ax, edge(ax), np.minimum(skin_at(side * ax, edge(ax) + (0.12 if edge is roof else -0.12)), -10.2) + back), 1)
        m = np.tile([0, -0.55 if edge is roof else 0.75, -0.75], (len(q), 1))
        put(q, unit(m), np.tile(color, (len(q), 1)), 0.13, 0.11, skin)
    # The ball sits a little behind them, turned the least bit outward.
    centre, ball = np.array([side * (eye_x + 0.02), 15.18, 0]), np.array([2.35, 2.0, 2.0])
    centre[2] = skin_at(side * eye_x, 15.95) + 0.20 + ball[2]
    u, v = np.meshgrid(np.linspace(-2.2, 2.2, 88), np.linspace(-0.9, 1.05, 48))
    u[1::2] += 0.025
    u, v = u.ravel(), v.ravel()
    ex, ey = side * eye_x + u, 15.12 + v
    inside = (np.abs(ex) > inner - 0.12) & (np.abs(ex) < outer + 0.12) & (ey > floor(np.abs(ex)) - 0.16) & (ey < roof(np.abs(ex)) + 0.16)
    ex, ey = ex[inside], ey[inside]
    flat = np.stack(((ex - centre[0]) / ball[0], (ey - centre[1]) / ball[1]), 1)
    ez = -np.sqrt(np.clip(1 - (flat**2).sum(1), 0.02, 1))
    m = unit(np.column_stack((flat, ez)) / ball)
    q = centre + np.column_stack((flat, ez)) * ball
    # Brown, with a dark ring, under the shadow of the lid.
    r = np.hypot((ex - side * (eye_x - 0.02)) * fitted[0], (ey - 15.17) * fitted[1])
    white = np.array([168, 154, 140.0]) * (1 - 0.30 * step(np.abs(ex - side * eye_x), 0.9, 1.9))[:, None]
    white = lerp(white, np.array([150, 92, 78.0]), step(inner + 0.42 - np.abs(ex), 0, 0.35)[:, None])
    brown = lerp(np.array([92, 57, 32.0]), np.array([48, 27, 15.0]), (0.55 * step(ey, 15.0, 15.6) + 0.35 * np.sin(23 * np.arctan2(ey - 15.17, ex - side * eye_x)) ** 2)[:, None])
    c = np.where((r < 0.84)[:, None], brown, white)
    c = lerp(c, np.array([17, 11, 9.0]), (bump((r - 0.83, 0.09)) * 0.85)[:, None])
    c = np.where((r < 0.34)[:, None], [7, 6, 6], c)
    c = c * (1 - 0.62 * step(ey - roof(np.abs(ex)), -0.42, 0.02))[:, None]
    # The light in it, on the side the sun is on in the morning.
    glint = np.hypot((ex - side * eye_x - 0.27) * fitted[0], (ey - 15.42) * fitted[1]) < 0.115
    c[glint] = [236, 232, 224]
    q[:, 2] -= 0.07 * (r < 0.8)
    put(q, m, c, 0.058, 0.052, eye)

# ---- Hair by hair
def grow(density, count, way, length, width, colors, lift, rise=0.05):
    root = rng.choice(len(p), count, p=density / density.sum(), replace=False)
    q, m = p[root], n[root]
    along = unit(way(q, m) + 0.16 * rng.normal(size=q.shape))
    along = unit(along - m * np.sum(along * m, 1, keepdims=True))
    tilt = lift * rng.uniform(0.5, 1.4, count)[:, None]
    along = unit(along + tilt * m)
    long = length * rng.uniform(0.7, 1.25, count)
    c = lerp(np.array(colors[0], float), np.array(colors[1], float), rng.random(count)[:, None] ** 1.6)
    put(q + along * long[:, None] * 0.8 + m * rise, unit(m - 0.6 * tilt * along), c, width, long, hair, along)


def beard_way(q, m):
    x, y, z = q.T
    s, a = np.sign(x), np.abs(x)
    lip = (y > 7.2) & (z < -11) & (a < 3.9)
    down = np.column_stack((-s * 0.18 * step(a, 3, 7), -np.ones(len(q)), -0.45 * step(-z + 0 * a, 2, 9) * step(a, 4, 7)))
    combed = np.column_stack((s * lerp(0.35, 1.0, step(a, 0.2, 2.2)), -0.75 * np.ones(len(q)), 0.35 * step(a, 1.5, 3.5)))
    return np.where(lip[:, None], combed, down)


beard_dark = ([27, 20, 16], [58, 43, 34])
grow(np.where(z < -0.5, beard, 0) ** 1.5 * (1 + 1.1 * moustache) / weight, 12500, beard_way, 0.125, 0.015, beard_dark, 0.16, 0.012)


def brow_middle(ax):
    return 16.55 + 0.55 * np.sin(np.pi * np.clip((ax - 1.2) / 8.2, 0, 1)) - 0.05 * np.clip(ax - 5, 0, 9) ** 2

thick = np.interp(a, [1.0, 1.6, 3.0, 5.0, 7.0, 7.7], [0.16, 0.34, 0.35, 0.28, 0.11, 0.05])
brows = np.where((a > 1.15) & (a < 7.5) & (z < -8), step(1 - np.abs(y - brow_middle(a)) / thick, 0, 0.5), 0)
grow(brows, 1300, lambda q, m: np.column_stack((np.sign(q[:, 0]) * np.ones(len(q)), lerp(0.75, -0.30, step(np.abs(q[:, 0]), 1.3, 5.5)), 0 * q[:, 0])), 0.30, 0.026, ([27, 20, 17], [62, 46, 37]), 0.14, 0.04)

for side in (-1, 1):
    for edge, count, long, up in ((roof, 46, 0.19, 0.55), (floor, 24, 0.09, -0.6)):
        ax = np.linspace(inner + 0.35, outer - 0.02, count) + rng.normal(0, 0.02, count)
        t = span(ax)
        q = np.stack((side * ax, edge(ax), np.minimum(skin_at(side * ax, edge(ax) + (0.12 if up > 0 else -0.12)), -10.2) - 0.02), 1)
        way = unit(np.stack((side * (t - 0.35) * 1.1, np.full(count, up), np.full(count, -0.8)), 1))
        put(q + way * long * 0.8, unit(np.cross(way, np.tile([side * 1.0, 0, 0], (count, 1))) + [0, 0, -0.4]), np.tile([22, 16, 13], (count, 1)), 0.022, long * rng.uniform(0.8, 1.2, count), hair, way)

# ---- Sixteen bytes for each: place, turn, color, two radii and the finish
table = np.concatenate(out)
low3, high3 = np.array([-15, -5, -19.0]), np.array([15, 28, 15.0])
record = np.zeros(len(table), dtype=[("p", "<u2", 3), ("q", "i1", 4), ("c", "u1", 3), ("s", "u1", 2), ("k", "u1")])
record["p"] = np.round(np.clip((table[:, :3] - low3) / (high3 - low3), 0, 1) * 65535)
record["q"] = np.round(table[:, 3:7] * 127)
record["c"] = np.round(np.clip(table[:, 7:10], 0, 255))
record["s"] = np.round(np.clip(table[:, 10:12] / 0.004, 1, 255))
record["k"] = table[:, 12]
Path(sys.argv[3]).write_bytes(record.tobytes())
print(f"{len(record)} samples ({', '.join(f'{(record['k'] == k).sum()} {name}' for k, name in enumerate(('skin', 'hair', 'eye')))}), {record.nbytes} bytes")
