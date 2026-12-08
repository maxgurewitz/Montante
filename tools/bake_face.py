"""Bake an attributed Infinite-Realities scan into tangent Gaussian samples.

Usage: python3 tools/bake_face.py LeePerrySmith.glb Map-COL.jpg src/face.b64
Requires numpy and Pillow. See references/README.md for the source and license.
"""
import base64
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image

source = Path(sys.argv[1]).read_bytes()
header_size = struct.unpack_from("<I", source, 12)[0]
model = json.loads(source[20 : 20 + header_size])
buffer = source[28 + header_size :]


def attribute(index):
    attr = model["accessors"][index]
    view = model["bufferViews"][attr["bufferView"]]
    size = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}[attr["type"]]
    dtype = {5123: "<u2", 5126: "<f4"}[attr["componentType"]]
    offset = view.get("byteOffset", 0) + attr.get("byteOffset", 0)
    return np.frombuffer(buffer, dtype, attr["count"] * size, offset).reshape(-1, size)


primitive = model["meshes"][0]["primitives"][0]
attrs = primitive["attributes"]
triangles = attribute(primitive["indices"]).reshape(-1, 3)
vertices = attribute(attrs["POSITION"])
normals = attribute(attrs["NORMAL"])
uv = attribute(attrs["TEXCOORD_0"])
image = np.asarray(Image.open(sys.argv[2]).convert("RGB"))
rng = np.random.default_rng(735)

# Stratify samples by area before reducing them onto a 3-D spatial grid. This
# keeps ears, the nose, and the underside of the jaw independent in profile.
a, b, c = vertices[triangles].transpose(1, 0, 2)
area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
choice = rng.choice(len(triangles), size=420000, p=area/area.sum())
tris = triangles[choice]
weights = rng.random((len(tris), 2))
reflected = weights.sum(axis=1) > 1
weights[reflected] = 1 - weights[reflected]
weights = np.column_stack((1 - weights.sum(axis=1), weights))


def blend(data):
    return np.einsum("ijk,ij->ik", data[tris], weights)


p = blend(vertices)
n = blend(normals)
tex = blend(uv)
rgb = image[((1-tex[:,1])*(image.shape[0]-1)).astype(int), (tex[:,0]*(image.shape[1]-1)).astype(int)].astype(float)
# Shorten the scalp under the hair and square the lower jaw. Crop the shoulders
# at the collar. The lower part of this scan seats inside the moving gorget.
x = -(p[:,0] + .086) * (.069 + .007*np.exp(-((p[:,1]-.2)/.92)**2))
y = (p[:,1]+.62)*.065 - .013*np.maximum(p[:,1]-2.1,0)
z = -p[:,2]*.064
keep = (y>-.045)&(y<.271)&(np.abs(x)<.139)
p = np.stack((x[keep],y[keep],z[keep]),axis=1)
n = n[keep]*[-1,1,-1]
rgb = rgb[keep]
# Preserve the scan's pores and beard shadow while shifting pink highlights
# toward a deeper, olive-brown complexion. The eye is colored separately.
rgb = rgb * [.69, .69, .585]
x,y,z = p.T
front = z < -.08
scar_y = .094 + x*.21
scar = np.exp(-((y-scar_y)/.0022)**2)*np.exp(-((x+.01)/.065)**6)*front
rgb += scar[:,None]*[20,8,3]
# The intact eye has a narrow, angular opening. The opposite lid remains shut.
t = (x+.049)/.026
eye_y = .145-.0028*t
opening = np.maximum(0,1-t*t)*.0042
eye = (np.abs(t)<1)&(np.abs(y-eye_y)<opening)&front
rgb[eye] = [141,125,102]
iris = eye & ((x+.049)**2+((y-eye_y)*.84)**2<.0062**2)
rgb[iris]=[45,39,31]

cell = .0061
keys = np.floor(p/cell).astype(int)
_, group = np.unique(keys,axis=0,return_inverse=True)
count = np.bincount(group)


def average(values):
    return np.stack([np.bincount(group,weights=values[:,i])/count for i in range(values.shape[1])],axis=1)


p,n,rgb = average(p),average(n),average(rgb)
n /= np.maximum(1e-7,np.linalg.norm(n,axis=1,keepdims=True))
# Octahedral normals and an eight-byte record keep the runtime asset compact.
octa = n[:,:2]/np.abs(n).sum(axis=1,keepdims=True)
lower = n[:,2]<0
octa[lower]=(1-np.abs(octa[lower,::-1]))*np.sign(octa[lower])
unit = np.clip((p-[-.15,-.05,-.19])/[.3,.33,.34],0,1)
packed = np.round(np.column_stack((unit*255,(octa*.5+.5)*255,np.clip(rgb,0,255)))).astype(np.uint8)
Path(sys.argv[3]).write_text(base64.b64encode(packed.tobytes()).decode()+"\n")
print(f"{len(packed)} face samples, {packed.nbytes} packed bytes")
