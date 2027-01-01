"""Bake the garment-fitting sections of MakeHuman's CC0 hm08 adult male.

Usage: python3 tools/bake_anatomy.py base.obj male.target skeleton.json src/bodyFit.json
Only the morphed body mesh is sampled. Helpers, joint geometry, hair and proxies are excluded.
"""
import base64
import json
import sys
from pathlib import Path

import numpy as np


def encode(array, dtype):
    return base64.b64encode(np.asarray(array, dtype=dtype).tobytes()).decode("ascii")


def load_mesh(path):
    vertices, faces = [], []
    body = False
    for row in Path(path).read_text().splitlines():
        if row.startswith("v "):
            vertices.append([float(x) for x in row.split()[1:4]])
        elif row.startswith("g "):
            body = row.split()[1] == "body"
        elif row.startswith("f ") and body:
            polygon = [int(p.split("/")[0]) - 1 for p in row.split()[1:]]
            faces.extend((polygon[0], polygon[i], polygon[i+1]) for i in range(1, len(polygon)-1))
    return np.asarray(vertices), np.asarray(faces)


def unit(v):
    return v / np.linalg.norm(v)


def down_frame(origin, tip):
    y = unit(origin - tip)
    x = unit(np.cross(y, [0,0,1]))
    return np.column_stack((x, y, np.cross(x,y)))


def bake(obj, target, rig, output):
    vertices, faces = load_mesh(obj)
    morph = np.loadtxt(target)
    vertices[morph[:,0].astype(int)] += morph[:,1:4]
    bottom, top = np.percentile(vertices[np.unique(faces),1], [0,100])
    scale = 1.90 / (top-bottom)
    vertices[:,1] -= bottom
    vertices *= [scale,scale,-scale]
    # The Z reflection reverses OBJ winding.
    faces = faces[:, ::-1]
    skeleton = json.loads(Path(rig).read_text())

    def joint(bone, end="head"):
        return vertices[skeleton["joints"][skeleton["bones"][bone][end]]].mean(axis=0)

    shoulder, elbow, wrist = [joint(name+".L") for name in ["upperarm01","lowerarm01","wrist"]]
    hip, knee = [joint(name+".L") for name in ["upperleg01","lowerleg01"]]
    frames = {
        "arm":(shoulder,down_frame(shoulder,elbow)),
        "forearm":(elbow,down_frame(elbow,wrist)),
        "thigh":(hip,down_frame(hip,knee)),
    }
    result={"profiles":{}}
    lengths={"arm":np.linalg.norm(elbow-shoulder),"forearm":np.linalg.norm(wrist-elbow),
             "thigh":np.linalg.norm(knee-hip)}
    limits={"arm":(-lengths["arm"]+.01,-.002),"forearm":(-lengths["forearm"]+.01,-.006),
            "thigh":(-lengths["thigh"]+.004,-.007)}
    for key,(lo,hi) in limits.items():
        origin,frame=frames[key]
        local=(vertices-origin)@frame
        tri=local[faces]
        heights=np.linspace(lo,hi,20)
        # Actual triangle/plane intersections define each horizontal section.
        # From the joint center, the first outward intersection is the skin.
        rows=[]
        for y in heights:
            hits=[]
            cross=tri[(tri[:,:,1].min(axis=1)<y)&(tri[:,:,1].max(axis=1)>=y)]
            for a in cross:
                intersections=[]
                for i in range(3):
                    b,c=a[i],a[(i+1)%3]
                    if (b[1]<y)!=(c[1]<y):
                        p=b+(c-b)*(y-b[1])/(c[1]-b[1])
                        intersections.append(p[[0,2]])
                if len(intersections)==2: hits.append(intersections)
            lines=np.asarray(hits)
            begin=lines[:,0]; delta=lines[:,1]-begin
            row=[]
            for k in range(32):
                angle=k*2*np.pi/32
                x,z=np.sin(angle),-np.cos(angle)
                den=delta[:,0]*z-delta[:,1]*x
                den[np.abs(den)<1e-10]=np.nan
                t=(-begin[:,0]*z+begin[:,1]*x)/den
                radius=(begin[:,0]+delta[:,0]*t)*x+(begin[:,1]+delta[:,1]*t)*z
                ok=(t>=0)&(t<=1)&(radius>.012)
                row.append(np.min(radius[ok]) if np.any(ok) else np.nan)
            row=np.asarray(row)
            bad=~np.isfinite(row)
            if bad.any():
                good=np.flatnonzero(~bad)
                row[bad]=np.interp(np.flatnonzero(bad),good,row[good],period=32)
            # A ray through an axilla can reach the far arm. Limit it using
            # the adjoining shell's envelope, never a remote body part.
            bound={"arm":.105,"forearm":.085,"thigh":.125}[key]
            rows.append(np.clip(row,.018,bound))
        rows=np.asarray(rows)
        result["profiles"][key]={"lo":round(lo,5),"hi":round(hi,5),"r":encode(np.round(rows*1000),"u1")}
        center=rows[len(rows)//2]
        print(key,"halfway width/depth",np.round([center[8]+center[24],center[0]+center[16]],4))
    Path(output).write_text(json.dumps(result,separators=(",",":"))+"\n")


if __name__=="__main__":
    bake(*sys.argv[1:])
