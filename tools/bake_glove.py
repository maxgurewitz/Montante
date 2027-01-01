"""Bake the CC0 MakeHuman hand onto the Montante grip.

Usage: python3 tools/bake_glove.py base.obj male.target skeleton.json weights.json src/gloveFit.json
Coordinates in the output are relative to the centre of the hilt.
"""
import json
import sys
from pathlib import Path

import numpy as np

from bake_anatomy import encode, load_mesh, unit


def align(a, b):
    a, b = unit(a), unit(b)
    x, y, z = np.cross(a, b)
    cross = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + cross + cross @ cross / (1 + a @ b)


def bake(obj, target, rig, skinning, output):
    vertices, faces = load_mesh(obj)
    morph = np.loadtxt(target)
    vertices[morph[:, 0].astype(int)] += morph[:, 1:4]
    vertices *= 1.9 / np.ptp(vertices[np.unique(faces), 1])
    skeleton = json.loads(Path(rig).read_text())
    weights = json.loads(Path(skinning).read_text())["weights"]

    def joint(bone, end="head"):
        name = skeleton["bones"][bone + ".L"][end]
        return vertices[skeleton["joints"][name]].mean(axis=0)

    wrist = joint("wrist")
    knuckles = np.array([joint(f"finger{i}-1") for i in range(2, 6)])
    y = unit(wrist - knuckles.mean(axis=0))
    x = unit(knuckles[0] - knuckles[-1])
    x = unit(x - np.dot(x, y) * y)
    frame = np.column_stack([x, y, np.cross(x, y)])

    def local(p):
        return (p - wrist) @ frame * .84

    rest = local(vertices)
    posed = rest.copy()
    grip = np.array([0., -.070, .029])
    belonging = np.zeros(len(vertices))
    for bone, influences in weights.items():
        if bone.endswith(".L") and bone.startswith(("metacarpal", "finger", "wrist", "lowerarm02")):
            indices, weight = np.asarray(influences).T
            belonging[indices.astype(int)] += weight

    # Flex each phalanx about its own joint. Preserve the length of each
    # segment as its centre travels around the grip. The thumb opposes them.
    for finger in range(1, 6):
        head = local(joint(f"finger{finger}-1"))
        parent = np.eye(3)
        for segment in range(1, 4):
            bone = f"finger{finger}-{segment}"
            a, b = local(joint(bone)), local(joint(bone, "tail"))
            length = np.linalg.norm(b - a)
            if finger == 1:
                goal = np.array([[.047, -.043, .031], [.041, -.063, .055],
                                 [.015, -.083, .058]])[segment - 1]
                tail = head + unit(goal - head) * length
            else:
                dy, dz = (head - grip)[1:]
                radius = np.hypot(dy, dz)
                target_radius = [.033, .030, .027][segment - 1]
                dx = .24 * (b[0] - a[0])
                chord2 = length**2 - dx**2
                cosine = (radius**2 + target_radius**2 - chord2) / (2 * radius * target_radius)
                angle = np.arctan2(dz, dy) - np.arccos(np.clip(cosine, -1, 1))
                tail = grip + [head[0] + dx, target_radius * np.cos(angle),
                               target_radius * np.sin(angle)]
            rotation = align(parent @ (b - a), tail - head) @ parent
            indices, weight = np.asarray(weights[bone + ".L"]).T
            ii = indices.astype(int)
            moved = (rest[ii] - a) @ rotation.T + head
            posed[ii] += (moved - rest[ii]) * weight[:, None]
            head, parent = tail, rotation

    region = (belonging[faces].min(axis=1) > .80) & (rest[faces, 1].mean(axis=1) < .025)
    # The source is the left hand. The runtime uses an unmirrored right
    # hand and reflects X for the left. Reflect the palm through the X/Y
    # plane of the handle, retaining thumb-to-guard order and wrist height.
    faces = faces[region, ::-1]
    used, ids = np.unique(faces, return_inverse=True)
    # Bring the wrist back onto the forearm centreline with X along the handle.
    upright = align(-grip, np.array([0., 1., 0.]))
    points = (posed[used] - grip) @ upright.T
    points[:, 2] *= -1

    # Height of narrow stitched darts on the back of the glove. Locate
    # them in the flat pattern so they follow the skin when the hand closes.
    px, py, pz = rest[used].T
    dorsal = np.clip((-pz + .002) / .015, 0, 1)
    along = np.clip((-py - .017) / .072, 0, 1)
    lanes = np.array([-.014, 0, .014])[:, None] * (1 + .85 * along)
    distance = np.min(abs(px - lanes), axis=0)
    seam = np.exp(-(distance/.0038)**2) * np.sin(np.pi*along)**.6 * dorsal
    mesh = ids.reshape(-1, 3)
    triangles = rest[used][mesh]

    # Intersect the open hand with transverse planes before deforming it.
    # This lets each side seam turn the knuckle and follow the fingertip.
    def section(tri, mapped, normal, center):
        cuts = []
        for i in range(3):
            j = (i+1) % 3
            u, v = tri[:, i], tri[:, j]
            du, dv = (u-center) @ normal, (v-center) @ normal
            hit = (du > 0) != (dv > 0)
            t = (du[hit]/(du[hit]-dv[hit]))[:, None]
            a, b = mapped[hit, i], mapped[hit, j]
            cuts.extend(zip(u[hit]+(v[hit]-u[hit])*t, a+(b-a)*t))
        return cuts

    paths = []
    for finger in range(1, 6):
        name = lambda segment: f"finger{finger}-{segment}"
        joints = [local(joint(name(i))) for i in range(1, 4)]
        joints.append(local(joint(name(3), "tail")))
        influence = np.zeros(len(vertices))
        for i in range(1, 4):
            indices, weight = np.asarray(weights[name(i)+".L"]).T
            influence[indices.astype(int)] += weight
        on_digit = influence[faces].max(axis=1) > .25
        for wall in [-1, 1]:
            path = []
            for j in range(3):
                axis = unit(joints[j+1] - joints[j])
                direction = np.array([wall*.73, 0., -.68])
                direction = unit(direction-axis*(axis @ direction))
                for t in np.linspace(.10, .95, 6):
                    center = joints[j]*(1-t) + joints[j+1]*t
                    cut = section(triangles[on_digit], points[mesh[on_digit]], axis, center)
                    if cut:
                        _, pos = max(cut, key=lambda pair: (pair[0]-center) @ direction)
                        path.append(pos)
            if len(path) > 3:
                paths.append(np.rint(np.array(path)*10000).astype(int).tolist())

    # The cuff rolls onto this actual cross section of the back of the hand.
    # Measure it from the grip centre so the mirrored cuffs meet both wrists.
    cuff = []
    for y in [.067, .059]:
        cut = section(points[mesh], points[mesh], np.array([0, 1, 0]), np.array([0, y, 0]))
        ring = np.array([pt for pt, _ in cut])
        angles = np.arctan2(ring[:, 0], -ring[:, 2])
        order = np.argsort(angles)
        cuff.append(np.rint(10000*np.interp(np.arange(32)*np.pi/16, angles[order],
                          np.hypot(ring[:, 0],ring[:, 2])[order],period=2*np.pi)).astype(int).tolist())

    # Bake short-range occlusion into the closed pose. Facing surface patches
    # in the finger webs and between the curled fingers darken the leather.
    tri = points[mesh]
    area_vec = np.cross(tri[:, 1]-tri[:, 0], tri[:, 2]-tri[:, 0])*.5
    area = np.linalg.norm(area_vec,axis=1)
    face_normals = area_vec/np.maximum(area[:,None],1e-12)
    centers = tri.mean(axis=1)
    normals = np.zeros_like(points)
    for i in range(3):
        np.add.at(normals, mesh[:,i], area_vec)
    normals /= np.maximum(np.linalg.norm(normals,axis=1)[:,None],1e-12)
    ambient = []
    for pt, normal in zip(points,normals):
        delta = centers - pt
        d2 = (delta*delta).sum(axis=1)
        direction = delta/np.sqrt(np.maximum(d2,1e-12))[:, None]
        projected = np.maximum(direction @ normal, 0) * np.maximum(-(direction*face_normals).sum(axis=1),0)
        fraction = projected * area / (np.pi*d2+area+1e-10)
        ambient.append(np.clip(1 - (fraction*np.exp(-d2/.022**2)).sum(), .38, 1))
    result = {"ambient": encode(np.rint(np.array(ambient)*255), "u1"), "seams": paths, "cuff": cuff, "p": encode(np.rint(points*32767), "<i2"), "f": encode(ids, "<u2"),
              "welt": encode(np.rint(255*seam), "u1")}
    Path(output).write_text(json.dumps(result, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    bake(*sys.argv[1:])
