"""Bake original orthographic creature studies into articulated Gaussian surfaces.

Pass a directory containing bull.png, crocodile.png, goat.png, wolf.png, hyena.png,
monkey.png and jackal.png to prepare the plates. Without arguments rebake from the game atlases.
Use bake_vulture.py for the vulture's separate head and limb sheets.
Requires Pillow and numpy. Alpha is the silhouette, RGB is the projected albedo.
"""
from pathlib import Path
import sys
import json
import base64
import numpy as np
from PIL import Image, ImageFilter

OUT = Path(__file__).resolve().parents[1] / "src" / "creatures"
SPECIES = ["bull", "crocodile", "goat", "wolf", "hyena", "monkey", "jackal"]
# Separations between head, thorax, brachium and hind limb in the source studies.
ROWS = [[0,267,536,814,1086], [0,214,516,816,1086], [0,233,539,811,1086],
        [0,270,540,817,1086], [0,250,526,815,1086], [0,302,658,1078,1448], [0,292,652,1033,1448]]
TILE = 288
# These five have a body of their own (src/beastfolk.ts). It only takes the
# outlines of a torso, an arm and a leg from here, and no head.
BEASTFOLK = {"crocodile", "goat", "wolf", "hyena", "monkey"}
# Approximate model-space width, height, depth for choosing sampling density.
SIZE = [
    [(1.43,.91,1.04),(1.47,1.3,1.01),(.51,1.45,.55),(.51,1.55,.65)],
    [(.84,.57,1.46),(1.10,1.32,.78),(.36,1.5,.52),(.39,1.57,.72)],
    [(1.21,.92,1.15),(.88,1.47,.52),(.32,1.66,.43),(.32,1.8,.54)],
    [(.81,.84,1.04),(1.09,1.52,.78),(.39,1.82,.51),(.39,1.7,.65)],
    [(.78,.71,.92),(1.03,1.35,.81),(.34,1.49,.44),(.33,1.35,.58)],
    [(.78,.63,.68),(.66,1.02,.53),(.26,1.21,.34),(.28,1.04,.42)],
    [(.66,1.00,.95),(.95,1.36,.59),(.33,1.57,.37),(.38,1.62,.59)]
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


def lion_torso_field(x, y, z):
    # Sections run from brisket to tail socket. Width and depth are in
    # normalized atlas space; y increases from withers toward the ground.
    stations = np.array([
        # z, half-width, dorsal edge, ventral edge
        [0.00, 0.00, .49, .49], [.07, .32, .14, .82],
        [.18, .45, .06, .94], [.32, .46, .11, .97],
        [.46, .398, .17, .85], [.60, .295, .20, .71],
        [.68, .263, .20, .63], [.78, .278, .20, .64],
        [.86, .267, .22, .66], [.94, .184, .30, .59],
        [1.0, 0.00, .44, .44],
    ])
    depth = (stations[:, 3]-stations[:, 2])/2
    center = (stations[:, 3]+stations[:, 2])/2

    def profile(values):
        # Cubic sections join with a shared tangent. Interpolating squared
        # radii gives the closed chest and rump rounded endcaps.
        axis = stations[:, 0]
        slopes = np.gradient(values, axis)
        i = np.clip(np.searchsorted(axis, z)-1, 0, len(axis)-2)
        span = axis[i+1]-axis[i]
        t = np.clip((z-axis[i])/span, 0, 1)
        return ((1+2*t)*(1-t)**2*values[i] + t*(1-t)**2*span*slopes[i]
                + t*t*(3-2*t)*values[i+1] + t*t*(t-1)*span*slopes[i+1])

    mid = profile(center)
    radius_y = np.sqrt(np.maximum(.00001, profile(depth**2)))
    height = (y-mid)/radius_y
    radius_x = np.sqrt(np.maximum(.00001, profile(stations[:, 1]**2)))
    # Oblique ribs wrap the lateral wall, underneath the scapula and short
    # of the tucked flank. The sternum is narrower than the upper barrel.
    ribs = np.zeros_like(height)
    for rib_z in (.27, .323, .378, .434, .491, .55):
        arc = rib_z - .055*height - .023*height**2
        ribs += np.exp(-((z-arc)/.014)**2)
    flank = np.exp(-((height-.04)/.69)**4)
    width = radius_x*(1-.16*np.maximum(height, 0).clip(0, 1)) + .022*ribs*flank
    shoulder = np.exp(-((z-.21-.055*height)/.055)**2 - ((height+.30)/.48)**2)
    hip = np.exp(-((z-.825)/.077)**2 - ((height+.35)/.45)**2)
    width += .018*shoulder + .009*hip
    field = 1-((x-.5)/width)**2-height**2
    # One signed surface includes the breast, scapula, haunch and upper
    # limbs. A smooth union removes the facing surfaces inside each joint.
    field = np.where((z>0)&(z<1), field*.22, -3.0)
    px, py, pz = abs(x-.5)*1.24, (.5-y)*1.30, (z-.5)*2.55
    for rear in (False, True):
        origin_x, origin_z = (.232,.76) if rear else (.315,-.76)
        # Elbow points caudally; stifle carries the quadriceps cranially.
        # The narrow proximal tip is buried inside the existing rib cage.
        sections = np.array([
            # height in torso space, center x offset, z offset, width, depth
            [-.596,-.005,-.020,.015,.020],[-.548,.006,-.035,.084,.100],
            [-.464,.023,-.04,.106,.141],[-.30,.026,-.022,.131,.168],
            [-.12,.020,.011,.144,.199],[.065,.006,.038,.134,.214],
            [.230,-.029,.040,.101,.171],[.365,-.060,.037,.023,.060]
        ] if rear else [
            [-.513,-.004,.014,.018,.025],[-.468,.003,.032,.081,.101],
            [-.392,.010,.055,.105,.123],[-.245,.020,.035,.125,.158],
            [-.092,.025,-.020,.143,.188],[.060,.024,-.043,.145,.197],
            [.225,-.008,.007,.122,.180],[.395,-.058,.115,.077,.117],
            [.454,-.093,.146,.017,.025]
        ])
        cx, cz, w, d = [np.interp(py,sections[:,0],sections[:,j]) for j in range(1,5)]
        limb = (1.-np.sqrt(((px-origin_x-cx)/w)**2+((pz-origin_z-cz)/d)**2))*np.minimum(w,d)
        limb = np.minimum(limb,np.minimum(py-sections[0,0],sections[-1,0]-py))
        blend = .096 if rear else .109
        h = np.maximum(blend-abs(field-limb),0.)/blend
        field = np.maximum(field,limb) + .25*blend*h*h
    return field


def surface(atlas, species, row, dimensions=None, field_fn=None):
    size=np.array(SIZE[species][row] if dimensions is None else dimensions)
    lion_torso = species == -1 and row == 3
    spacing = .025 if row == 0 or lion_torso or (species == -1 and row == 2) else .043
    if species == "vulture":
        spacing = .012 if row == 0 else .026
    if species == "centipede":
        spacing = .030
    if species == SPECIES.index("jackal"):
        spacing = .018 if row == 0 else .031
    counts=np.maximum(9,np.ceil(size/spacing).astype(int))
    coords=[np.linspace(-1/n,1+1/n,n+3) for n in counts]
    x,y,z=coords
    # Individual flyaway hairs belong to the strand layer. A one-pixel gap
    # between hairs in a projection must not carve a tunnel through the head.
    alpha=atlas.getchannel("A").crop((0,row*TILE,3*TILE,(row+1)*TILE))
    alpha=alpha.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(7))
    masks=np.asarray(alpha.filter(ImageFilter.GaussianBlur(1.6)))>120
    masks=np.stack([masks[:,:TILE],masks[:,TILE:2*TILE]])
    field=np.full(tuple(map(len,coords)), -3.)
    if lion_torso:
        field_fn = lion_torso_field
    if field_fn:
        field = np.maximum(-3, field_fn(x[:,None,None], y[None,:,None], z[None,None,:]))
    for j,v in enumerate([] if field_fn else y):
        if not 0<=v<=1: continue
        iy=min(TILE-1,int(v*TILE))
        if species == "vulture":
            # The interleaved tips of the plumage sit on a solid underlying
            # form. Fill those gaps before fitting joint centers and normals.
            for mask in masks:
                occupied = np.flatnonzero(mask[iy])
                if occupied.size:
                    mask[iy,occupied[0]:occupied[-1]+1] = True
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
        if species == SPECIES.index("jackal") and row == 0 and v < .49:
            # The profile contains two overlapping ears. Intersecting *both*
            # silhouettes with each front ear produced four tips and a shelf
            # at the crown. Give each leaf a curved rim and a recessed concha.
            lateral = abs(x[:,None]-.497)
            half_width = np.interp(v,[0,.06,.19,.31,.40,.49],[.008,.039,.107,.161,.190,.177])
            center = np.interp(v,[0,.17,.35,.49],[.257,.275,.255,.217])
            across = (lateral-center)/half_width
            ear_z = .555+.062*v+.052*np.minimum(1.,across**2)+.036*across
            thickness = np.interp(v,[0,.12,.27,.39,.49],[.013,.033,.046,.070,.112])
            ear = 1.-across**2-((z[None,:]-ear_z)/thickness)**2
            # Skull dome rises between the ears and blends into their roots.
            cap = 1.-((x[:,None]-.497)/.455)**2-((z[None,:]-.615)/.219)**2-((v-.55)/.197)**2
            rooted = np.maximum(ear,cap)
            join = np.clip((v-.415)/.075,0.,1.)
            f = rooted*(1.-join)+f*join
        if species == SPECIES.index("jackal") and row == 0 and v > .74:
            # The atlas ends in a flat neck crop. Tuck its last rings inside
            # the moving thorax so a turned head retains a furred throat.
            tuck = np.clip((v-.74)/.26,0.,1.)
            tuck = tuck*tuck*(3.-2.*tuck)
            nx = .5+(x-.5)/(1.-.69*tuck)
            nz = .74+(z-.74)/(1.-.52*tuck)
            neck = 1.-axis_distance(masks[0,iy],nx)[:,None]**2-axis_distance(masks[1,iy],nz)[None,:]**2
            blend = np.clip((z-.45)/.075,0.,1.)
            f = f*(1.-blend)+neck*blend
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
        if species == -1 and row in (0, 2):
            # Model the shelf over the orbit, its hollow, the zygoma and the
            # nasal bridge in the same space as the two photographic studies.
            eye_x, eye_y = (.119, .359) if row == 0 else (.222, .287)
            lateral = abs(x[:, None] - .5)
            def relief(cx, cy, rx, ry):
                return np.exp(-((lateral-cx)/rx)**2 - ((v-cy)/ry)**2)
            brow = relief(eye_x, eye_y-.083+.13*lateral, .098, .043)
            orbit = relief(eye_x, eye_y, .068, .035)
            cheek = relief(eye_x+.042, eye_y+.113, .087, .052)
            bridge = relief(0, eye_y+.058, .036, .153)
            hollow = relief(eye_x+.024, eye_y+.188, .068, .058)
            front = np.clip((.56-z[None,:])/.34, 0, 1)
            f += front**2 * (.57*brow - .35*orbit + .32*cheek + .37*bridge - .21*hollow)
        field[:,j,:]=np.maximum(-3,f)
    if species in ("vulture", "centipede") or (species == -1 and row in (0, 2)) or (species == SPECIES.index("jackal") and row == 0):
        # Smooth the visual hull across neighbouring scanlines; whiskers and
        # stray mane hairs in a silhouette must not cut shelves into the face.
        for axis in range(3):
            pad = [(0,0)]*3
            pad[axis] = (2,2)
            padded = np.pad(field, pad, mode="edge")
            taps = np.moveaxis(padded, axis, 0)
            blended = (taps[:-4]+4*taps[1:-3]+6*taps[2:-2]+4*taps[3:-1]+taps[4:])/16
            field = np.moveaxis(blended, 0, axis)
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


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    if sys.argv[1:] == ['chimera']:
        atlas = Image.open(OUT.parent/'chimera-study.webp').convert('RGBA')
        # The ram uses its own anatomical lofts and helical horns. Row 1
        # supplies their albedo only.
        dimensions = {"lion":(0,(1.15,1.13,1.12)), "serpent":(2,(.60,.35,.69)),
                      "torso":(3,(1.24,1.30,2.55))}
        parts = {name:surface(atlas,-1,row,size) for name,(row,size) in dimensions.items()}
        (OUT.parent/'chimera-study.json').write_text(json.dumps(parts,separators=(',',':'))+'\n')
        sys.exit(0)
    for i,name in enumerate(SPECIES):
        path=OUT/(name+".webp")
        if len(sys.argv)>1:
            atlas=make_plate(Path(sys.argv[1])/(name+".png"),ROWS[i])
            atlas.save(path,quality=92,method=6,exact=True)
        atlas=Image.open(path).convert("RGBA")
        parts=[surface(atlas,i,r) for r in range(1 if name in BEASTFOLK else 0,4)]
        (OUT/(name+".json")).write_text(json.dumps(parts,separators=(',',':'))+'\n')
        print(name,[len(p['data'])//8 for p in parts],flush=True)
