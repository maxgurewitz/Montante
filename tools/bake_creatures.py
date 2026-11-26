"""Bake original orthographic creature studies into articulated Gaussian surfaces.

Pass a directory containing bull.png, crocodile.png, goat.png, wolf.png and
hyena.png to prepare the plates. Without arguments rebake from the game atlases.
Requires Pillow and numpy. Alpha is the silhouette, RGB is the projected albedo.
"""
from pathlib import Path
import sys
import json
import base64
import numpy as np
from PIL import Image, ImageFilter

OUT = Path(__file__).resolve().parents[1] / "src" / "creatures"
SPECIES = ["bull", "crocodile", "goat", "wolf", "hyena"]
# Separations between head, thorax, brachium and hind limb in the source studies.
ROWS = [[0,267,536,814,1086], [0,214,516,816,1086], [0,233,539,811,1086],
        [0,270,540,817,1086], [0,250,526,815,1086]]
TILE = 288
# Approximate model-space width, height, depth for choosing sampling density.
SIZE = [
    [(1.43,.91,1.04),(1.47,1.3,1.01),(.51,1.45,.55),(.51,1.55,.65)],
    [(.84,.57,1.46),(1.10,1.32,.78),(.36,1.5,.52),(.39,1.57,.72)],
    [(1.21,.92,1.15),(.88,1.47,.52),(.32,1.66,.43),(.32,1.8,.54)],
    [(.81,.84,1.04),(1.09,1.52,.78),(.39,1.82,.51),(.39,1.7,.65)],
    [(.78,.71,.92),(1.03,1.35,.81),(.34,1.49,.44),(.33,1.35,.58)]
]


def make_plate(src, edges):
    sheet = Image.open(src).convert("RGBA")
    atlas = Image.new("RGBA", (TILE*3,TILE*4))
    for r in range(4):
        for c in range(3):
            cell = sheet.crop((c*sheet.width//3,edges[r],(c+1)*sheet.width//3,edges[r+1]))
            box = cell.getchannel("A").point(lambda a: 255 if a>145 else 0).getbbox()
            tile = cell.crop(box).resize((TILE-4,TILE-4),Image.Resampling.LANCZOS)
            # Remove matte spill confined to the semitransparent cutout edge.
            rgba=np.array(tile)
            rgb=rgba[:,:,:3].astype(float)
            spill=(rgb[:,:,0]>2.4*(rgb[:,:,1]+5))&(rgb[:,:,0]>2.6*(rgb[:,:,2]+5))
            if np.any(spill):
                clean=np.array(tile.filter(ImageFilter.MedianFilter(5)))
                rgba[spill,:3]=clean[spill,:3]
                rgba[:,:,0][spill]=np.minimum(rgba[:,:,0][spill],rgba[:,:,1][spill]*1.55+9)
                tile=Image.fromarray(rgba)
            atlas.paste(tile,(c*TILE+2,r*TILE+2))
    return atlas


def axis_distance(scan, coords):
    # Signed normalized distance from the middle of each occupied interval.
    # Keeping separate intervals preserves gaps between horns, ears and claws.
    starts, ends = np.flatnonzero(np.diff(np.r_[False,scan,False])).reshape(-1,2).T
    field = np.full(coords.shape, 9.)
    for start,end in zip(starts,ends):
        mid=(start+end)/(2*len(scan))
        radius=max(1,end-start)/(2*len(scan))
        field=np.minimum(field,abs(coords-mid)/radius)
    return field


def surface(atlas, species, row):
    size=np.array(SIZE[species][row])
    counts=np.maximum(9,np.ceil(size/(.025 if row==0 else .043)).astype(int))
    coords=[np.linspace(-1/n,1+1/n,n+3) for n in counts]
    x,y,z=coords
    # Individual flyaway hairs belong to the strand layer. A one-pixel gap
    # between hairs in a projection must not carve a tunnel through the head.
    alpha=atlas.getchannel("A").crop((0,row*TILE,3*TILE,(row+1)*TILE))
    alpha=alpha.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(7))
    masks=np.asarray(alpha.filter(ImageFilter.GaussianBlur(1.6)))>120
    masks=np.stack([masks[:,:TILE],masks[:,TILE:2*TILE]])
    field=np.full(tuple(map(len,coords)), -3.)
    for j,v in enumerate(y):
        if not 0<=v<=1: continue
        iy=min(TILE-1,int(v*TILE))
        ax=axis_distance(masks[0,iy],x)[:,None]
        az=axis_distance(masks[1,iy],z)[None,:]
        # Rounded visual hull. A shallow crown follows the brow; jaws taper in
        # front and widen into the cheekbones. Shoulder breadth follows the scans.
        f=1-ax**2-az**2
        if row==0:
            narrow=np.clip((.47-z)/.47,0,1)
            f-=ax**2*narrow[None,:]*(1.45 if species==1 else 1.9)
            if species in (0,2):
                # Multiple front and side intervals do not by themselves identify
                # which branch is the horn. Constrain its depth along the curve.
                outer=np.clip((abs(x-.5)-.225)/.09,0,1)[:,None]
                horn_z=(.47-.24*(1-v)) if species==0 else (.59+.33*v)
                f-=outer*((z[None,:]-horn_z)/(.17 if species==0 else .16))**2
        # Register the prominent horn ridges across the two views. At a horn
        # root the front silhouette merges with the forehead, while in profile
        # it merges with the mane; silhouette intersection alone loses that arc.
        if row==0 and species in (0,2):
            path = ([(.28,.33,.44,.113),(.17,.37,.405,.102),(.087,.32,.365,.085),
                     (.057,.23,.333,.057),(.069,.15,.307,.043),(.111,.08,.275,.034),(.194,.016,.21,.012)]
                    if species==0 else
                    [(.415,.209,.37,.092),(.341,.137,.47,.097),(.282,.088,.56,.083),
                     (.205,.13,.67,.076),(.146,.23,.77,.080),(.092,.34,.858,.068),
                     (.062,.46,.91,.055),(.048,.57,.938,.039),(.043,.68,.935,.029),
                     (.062,.77,.903,.024),(.106,.835,.854,.017),(.15,.855,.812,.005)])
            xx=np.minimum(x,1-x)[:,None]
            for a,b in zip(path,path[1:]):
                a,b=np.array(a),np.array(b)
                axis=(b[:3]-a[:3])*size
                t=np.clip(((xx-a[0])*size[0]*axis[0]+(v-a[1])*size[1]*axis[1]+
                           (z-a[2])*size[2]*axis[2])/np.dot(axis,axis),0,1)
                radius=(a[3]+t*(b[3]-a[3]))*size[0]
                dist2=((xx-a[0]-t*(b[0]-a[0]))*size[0])**2+((v-a[1]-t*(b[1]-a[1]))*size[1])**2+((z-a[2]-t*(b[2]-a[2]))*size[2])**2
                f=np.maximum(f,1-dist2/radius**2)
        field[:,j,:]=np.maximum(-3,f)
    # Surface nets: one oriented sample at the mean edge crossing of each
    # boundary voxel, including the underside and overhanging surfaces.
    corners=np.array([[i,j,k] for i in (0,1) for j in (0,1) for k in (0,1)])
    shape=np.array(field.shape)-1
    views=np.array([field[i:i+shape[0],j:j+shape[1],k:k+shape[2]] for i,j,k in corners])
    active=np.nonzero((views.min(0)<0)&(views.max(0)>=0))
    indices=np.stack(active,axis=1)
    vals=views[(slice(None),*active)]
    accum=np.zeros((len(indices),3)); hits=np.zeros(len(indices))
    for i,u in enumerate(corners):
        for k in range(3):
            if u[k]: continue
            j=i+(4,2,1)[k]
            mask=(vals[i]>=0)!=(vals[j]>=0)
            t=vals[i,mask]/(vals[i,mask]-vals[j,mask])
            accum[mask]+=u
            accum[mask,k]+=t
            hits[mask]+=1
    pos=(indices+accum/hits[:,None]-1)/counts
    gradients=np.stack([vals[corners[:,k]==1].mean(0)-vals[corners[:,k]==0].mean(0) for k in range(3)],axis=1)
    normal=-gradients*counts
    normal/=np.maximum(1e-8,np.linalg.norm(normal,axis=1,keepdims=True))
    packed=np.concatenate([np.clip(pos,0,1)*255,(normal*.5+.5)*255],axis=1).round().astype('uint8')
    # Landmark center lines locate the actual elbow, carpus, knee and hock
    # in both projections, including the backward sweep of the hind legs.
    centers=[]
    for k in range(33):
        iy=min(TILE-3,max(2,round(k/32*(TILE-1))))
        centers.append([round(float(np.median(v))/TILE,4) if len(v) else .5
                        for v in (np.flatnonzero(mask[iy]) for mask in masks)])
    return dict(size=size.tolist(),grid=counts.tolist(),centers=centers,data=base64.b64encode(packed.tobytes()).decode())


OUT.mkdir(exist_ok=True)
for i,name in enumerate(SPECIES):
    path=OUT/(name+".webp")
    if len(sys.argv)>1:
        atlas=make_plate(Path(sys.argv[1])/(name+".png"),ROWS[i])
        atlas.save(path,quality=92,method=6,exact=True)
    atlas=Image.open(path).convert("RGBA")
    parts=[surface(atlas,i,r) for r in range(4)]
    (OUT/(name+".json")).write_text(json.dumps(parts,separators=(',',':'))+'\n')
    print(name,[len(p['data'])//8 for p in parts],flush=True)
