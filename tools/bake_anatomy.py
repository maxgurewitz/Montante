"""Bake arm topology and garment-fitting sections of MakeHuman's CC0 hm08 adult male.

Usage: python3 tools/bake_anatomy.py base.obj male.target skeleton.json weights.json src/bodyFit.json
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


def bake(obj, target, rig, skinning, output):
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
    weights = json.loads(Path(skinning).read_text())["weights"]

    def joint(bone, end="head"):
        return vertices[skeleton["joints"][skeleton["bones"][bone][end]]].mean(axis=0)

    shoulder, elbow, wrist = [joint(name+".L") for name in ["upperarm01","lowerarm01","wrist"]]
    hip, knee, ankle = [joint(name+".L") for name in ["upperleg01","lowerleg01","foot"]]
    pelvis = np.array([0,hip[1],hip[2]])
    spine = np.array([0,1.1158,.0275])
    head = np.array([0,1.6515,-.055])
    sole = vertices[faces].min(axis=(0,1))[1]
    # Use the foot's own forward axis, independent of the upstream A-pose splay.
    foot_dir = joint("foot.L","tail")-ankle
    foot_dir[1]=0
    foot_dir=unit(foot_dir)
    foot_frame=np.column_stack((unit(np.cross([0,1,0],-foot_dir)), [0,1,0], -foot_dir))
    frames = {
        "arm":(shoulder,down_frame(shoulder,elbow)),
        "forearm":(elbow,down_frame(elbow,wrist)),
        "thigh":(hip,down_frame(hip,knee)),
        "shin":(knee,down_frame(knee,ankle)),
        "hip":(pelvis,np.eye(3)), "spine":(spine,np.eye(3)),
        "foot":(ankle,foot_frame), "neck":(head,np.eye(3))
    }
    def weighted(bones):
        w=np.zeros(len(vertices))
        for b in bones:
            data=np.asarray(weights.get(b,[]))
            if len(data): w[data[:,0].astype(int)]+=data[:,1]
        return w

    result={"meshes":{},"profiles":{}}
    lengths={"arm":np.linalg.norm(elbow-shoulder),"forearm":np.linalg.norm(wrist-elbow),
             "thigh":np.linalg.norm(knee-hip),"shin":np.linalg.norm(ankle-knee)}
    for key,bones in {
        "arm":["upperarm01.L","upperarm02.L","lowerarm01.L","clavicle.L"],
        "forearm":["upperarm02.L","lowerarm01.L","lowerarm02.L","wrist.L"],
        "neck":["neck01","neck02","neck03","head"]
    }.items():
        origin,frame=frames[key]
        local=(vertices-origin)@frame
        centers=local[faces].mean(axis=1)
        end=lengths.get(key,0)
        lo,hi=(-end-.014,.052) if key!="neck" else (-.11,.015)
        if key=="forearm": hi=.107  # Skin reaches the humerus across the bent elbow.
        w=weighted(bones)
        valid=(w[faces].max(axis=1)>.052)&(centers[:,1]>lo)&(centers[:,1]<hi)
        if key=="arm":
            valid &= (centers[:,0]>-.092)&(np.linalg.norm(centers[:,[0,2]],axis=1)<.115)
        if key=="neck":
            valid &= np.linalg.norm(centers[:,[0,2]],axis=1)<.095
        ff=faces[valid]
        ii,indices=np.unique(ff,return_inverse=True)
        result["meshes"][key]={"p":encode(np.round(local[ii]*32767),"<i2"),"f":encode(indices,"<u2")}

    limits={"hip":(-.15,.15),"spine":(-.04,.48),"arm":(-lengths["arm"]+.01,-.002),
            "forearm":(-lengths["forearm"]+.01,-.006),"thigh":(-lengths["thigh"]+.004,-.007),
            "shin":(-lengths["shin"]+.008,-.006)}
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
            bound={"hip":.205,"spine":.245,"arm":.105,"forearm":.085,"thigh":.125,"shin":.09}[key]
            rows.append(np.clip(row,.018,bound))
        rows=np.asarray(rows)
        result["profiles"][key]={"lo":round(lo,5),"hi":round(hi,5),"r":encode(np.round(rows*1000),"u1")}
        center=rows[len(rows)//2]
        print(key,"halfway width/depth",np.round([center[8]+center[24],center[0]+center[16]],4))
    origin,frame=frames["foot"]; local=(vertices-origin)@frame
    w=weighted([name for name in weights if (name.startswith("foot") or name.startswith("toe")) and name.endswith(".L")])
    pts=local[w>.16]
    result["foot"]={"heel":round(float(pts[:,2].max()),5),"toe":round(float(pts[:,2].min()),5),
                    "halfWidth":round(float(np.ptp(pts[:,0])/2),5),"floor":round(float(sole-ankle[1]),5)}
    print("foot",result["foot"],"bone lengths",lengths)
    Path(output).write_text(json.dumps(result,separators=(",",":"))+"\n")


if __name__=="__main__":
    bake(*sys.argv[1:])
