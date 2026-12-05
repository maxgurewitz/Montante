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

  constructor(node:T.Object3D,mesh:T.Mesh,map:Float32Array,scale:number) {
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
    mesh.geometry.setAttribute("maneGuide",new T.InstancedBufferAttribute(map,3));
    const material=mesh.material as T.ShaderMaterial;
    material.defines.LION_MANE=1;
    material.uniforms.maneOffsets={value:this.offsets};
    mesh.geometry.boundingSphere!.radius+=.26;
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
