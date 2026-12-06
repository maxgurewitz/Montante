import * as T from "three";
import type { Splat } from "./splats";
import { SecondaryChain } from "./chimeraDynamics";

const sectors=12, tau=2*Math.PI;
const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const smooth=T.MathUtils.smoothstep;

// Two rings of guides separate the cheek ruff from the longer nape. Adjacent
// locks share motion across the coat. The face, ears and jaw have fixed roots.
function strand(angle:number, layer:number, t:number) {
  const co=Math.cos(angle), si=Math.sin(angle), upper=Math.max(0,si);
  return v(co*(.225+.040*layer+(.23-.065*layer)*Math.sin(t*Math.PI*.55)),
    .024+si*(.22+.13*t)-(.19-.07*upper)*t*t,
    -.23+.26*layer+(.37+.12*upper)*t+.12*t*t);
}

function binding(p:T.Vector3) {
  const angle=(Math.atan2(p.y-.024,p.x)+tau)%tau;
  const radial=Math.hypot(p.x,p.y-.024);
  const layer=smooth(p.z,-.12,.39);
  const mask=smooth(p.z+Math.max(0,radial-.25)*1.36,-.24,.02);
  // Behind the cheek the mane grows around the ear. Leave its pinna anchored.
  const ear=smooth(p.y,.21,.29)*(1-smooth(p.z,-.06,.14))*
    (1-smooth(Math.abs(p.x)-.26,.035,.13));
  const length=T.MathUtils.clamp((radial-.20)*2.25+.90*(p.z+.13),0,1)*mask*(1-ear);
  return [angle*sectors/tau,layer,length];
}

// Strand placement uses the actual coat on each moving part. The same track in
// torso bind space carries the ruff over the neck seam, around the ram's
// shoulder and back onto the midline above the hindquarters.
export function dorsalLocks(skin: readonly Splat[], mount: T.Vector3): Splat[] {
  const locks: Splat[] = [];
  let seed = 84463;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const colors = [0x302823, 0x3d312b, 0x49382f, 0x584539, 0x6a5445];
  const roots = [0x292222, 0x302625, 0x392e29, 0x40322c];
  const point = v(), normal = v(), flow = v(), across = v(), root = v(), direction = v();
  const basis = new T.Matrix4(), u = v(), face = v(), centerPoint = v();
  function addStrand(width: number, thickness: number, color: number, guardHair: boolean) {
    const halfLength = direction.length() * .5;
    centerPoint.copy(root).addScaledVector(direction, .5);
    direction.normalize();
    u.crossVectors(direction, normal).normalize();
    const q = new T.Quaternion().setFromRotationMatrix(basis.makeBasis(u, direction, face.crossVectors(u, direction)));
    locks.push({ p: centerPoint.toArray(), q, c: color, s: [width, halfLength, thickness],
      ...(guardHair ? { fiber: true } : { skin: "undercoat" }) });
  }
  for (const sample of skin) {
    if (sample.fiber || !sample.q) continue;
    point.fromArray(sample.p).add(mount);
    if (point.z < -1.36 || point.z > 1.09 || point.y < .19) continue;
    const along = smooth(point.z, -1.10, 1.09);
    const shoulder = Math.exp(-((point.z + .20) ** 2) / .24);
    const center = .12 * (1 - along) + .096 * shoulder;
    const width = (.19 - .082 * along) * (1 - .85 * smooth(point.z, .68, 1.12));
    const acrossTrack = (point.x - center) / width;
    if (Math.abs(acrossTrack) > 1.08) continue;
    normal.set(0, 0, 1).applyQuaternion(sample.q);
    if (normal.y < .38) continue;
    const edge = 1 - smooth(Math.abs(acrossTrack), .58, 1.08);
    const crest = (1 - .64 * along) * edge;
    // Count follicles by covered area so the densely sampled collar and the
    // more widely spaced torso plates grow hair at the same density.
    const density = 1120 * sample.s[0] * sample.s[1] * (.24 + .76 * edge);
    const count = Math.floor(density + random());
    flow.set(.25 * acrossTrack - .11 * along, 0, 1);
    flow.addScaledVector(normal, -flow.dot(normal)).normalize();
    across.crossVectors(flow, normal).normalize();
    for (let j = 0; j < count; j++) {
      root.fromArray(sample.p)
        .addScaledVector(across, (random() - .5) * sample.s[0])
        .addScaledVector(flow, (random() - .5) * sample.s[1])
        .addScaledVector(normal, -.008);
      const sweep = .10 + .12 * crest + .045 * random();
      const lift = (.024 + .096 * crest) * (.75 + .44 * random());
      const splay = (random() - .5) * .043 + .028 * acrossTrack;
      const shade = Math.floor(random() * 4);
      // A coat of short overlapping locks gives the long, translucent guard
      // hairs a dark bed. Break it into smaller, lower locks at the margins.
      direction.copy(flow).multiplyScalar(sweep * .75)
        .addScaledVector(across, splay * .6).addScaledVector(normal, lift * .38);
      addStrand(.012 + .013 * crest, .006 + .008 * crest, roots[shade], false);
      for (let hair = 0; hair < 3; hair++) {
        const fan = hair - 1, length = .78 + .32 * random();
        direction.copy(flow).multiplyScalar(sweep * length)
          .addScaledVector(normal, lift * length)
          .addScaledVector(across, splay + fan * (.010 + .022 * random()));
        const color = colors[shade + (fan && random() < .32 ? 1 : 0)];
        addStrand((.011 + .007 * crest) * (fan ? .65 : 1), .004, color, true);
      }
    }
  }
  return locks;
}

export class LionMane {
  private readonly rest:T.Vector3[][]=[];
  readonly guides:SecondaryChain[]=[];
  readonly offsets:T.Vector3[]=[];
  private readonly inverse=new T.Matrix4();
  private readonly local=v();
  private readonly delta=v();
  private readonly matrix=new T.Matrix4();
  private readonly node:T.Object3D;

  static dress(samples:Splat[]) {
    const maps:number[]=[], add:Splat[]=[];
    let seed=97213;
    const rand=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
    for(const sample of samples) {
      const p=v(...sample.p);
      const map=sample.skin==="mouth" ? [0,0,0] : binding(p);
      maps.push(...map);
      if(map[2]<.34 || rand()>.17) continue;
      const n=v(0,0,1).applyQuaternion(sample.q!);
      const angle=map[0]*tau/sectors;
      const along=strand(angle,map[1],.90).sub(strand(angle,map[1],.33)).normalize();
      along.addScaledVector(n,.28+.25*rand()).normalize();
      const across=along.clone().cross(n);
      if(across.lengthSq()<.01) continue;
      across.normalize();
      const orientation=new T.Quaternion().setFromRotationMatrix(
        new T.Matrix4().makeBasis(across,along,across.clone().cross(along)));
      const length=.065+.12*map[2]*rand();
      const colors=[0x3b302b,0x453832,0x54453c,0x655044,0x4f4036];
      const color=colors[Math.floor(rand()*colors.length)];
      const width=.008+.011*rand();
      for(let j=0;j<3;j++) {
        const t=(j+.5)/3;
        const center=p.clone().addScaledVector(n,-.010+.012*Math.sin(Math.PI*t))
          .addScaledVector(along,length*t);
        add.push({p:center.toArray(),q:orientation,s:[width*(1-.7*t),length*.216,.004],
          fiber:true,c:color});
      }
    }
    for(const sample of add) {
      const map=binding(v(...sample.p));
      maps.push(...map);
      samples.push(sample);
    }
    return new Float32Array(maps);
  }

  constructor(node:T.Object3D,mesh:T.Mesh,scale:number) {
    this.node=node;
    for(let layer=0;layer<2;layer++) for(let i=0;i<sectors;i++) {
      const path=Array.from({length:4},(_,j)=>strand(tau*i/sectors,layer,j/3));
      const lengths=path.slice(1).map((p,j)=>p.distanceTo(path[j])*scale);
      const chain=new SecondaryChain(lengths);
      chain.drive.splice(0,4,0,2.1,1.3,.78);
      // Bound lateral travel by the amount of free hair beyond the follicle.
      // The dense undercoat resists folding back over the face at touchdown.
      chain.travel.splice(0,4,0,.029*scale,.115*scale,.224*scale);
      chain.minBendDot=.65;
      this.guides.push(chain); this.rest.push(path);
      this.offsets.push(v(),v(),v(),v());
    }
    const material=mesh.material as T.ShaderMaterial;
    material.defines.LION_MANE=1;
    material.uniforms.maneOffsets={value:this.offsets};
  }

  private contact=(p:T.Vector3,i:number)=>{
    // Stops the loose lengths passing through the cheeks as the muzzle pitches.
    const q=this.local.copy(p).applyMatrix4(this.inverse);
    const n=this.delta.set(q.x/.255,(q.y-.02)/.25,(q.z+.11)/.32);
    if(n.lengthSq()<1){
      n.normalize();
      q.set(n.x*.255,.02+n.y*.25,-.11+n.z*.32);
      p.copy(q).applyMatrix4(this.matrix);
    }
    if(i>0) p.y=Math.max(.028,p.y);
  };

  update(dt:number) {
    this.node.updateWorldMatrix(true,false);
    this.matrix.copy(this.node.matrixWorld);
    this.inverse.copy(this.matrix).invert();
    for(let id=0;id<this.guides.length;id++) {
      const chain=this.guides[id], path=this.rest[id];
      for(let i=0;i<4;i++) chain.goals[i].copy(path[i]).applyMatrix4(this.matrix);
      chain.advance(dt,175,8.4,8.6,this.contact);
      for(let i=0;i<4;i++) this.offsets[id*4+i].copy(chain.points[i]).applyMatrix4(this.inverse).sub(path[i]);
    }
  }
}
