import * as T from "three";
import { cloud, type Splat } from "./splats";
import { snowLies } from "./season";
import { dressTree } from "./treeSurface";

// Allocate an ID to each actual leaf. Successive groups come from different
// twigs, and each tree instance can shed its own leaves from the shared model.
export function numberLeaves(leaves: Splat[], random: () => number) {
  const twigs: Splat[][] = [];
  for (let i=0; i<leaves.length; i+=3) twigs.push(leaves.slice(i,i+3));
  for (let i=twigs.length-1; i>0; i--) {
    const j = Math.floor(random()*(i+1));
    [twigs[i],twigs[j]] = [twigs[j],twigs[i]];
  }
  return twigs.flat();
}

type Pulse = { time: number; x: number; z: number; leaves: number; dropped: number };
export class CanopyMotion {
  readonly flex = {value:new T.Vector4()};
  readonly released = {value:0};
  // What the wind adds to it, for the oaks that feel it.
  readonly wind = new T.Vector4();
  private pulses: Pulse[] = [];
  get active() { return this.pulses.length>0; }

  hit(time: number, local: T.Vector3, strength: number, leaves: number) {
    this.pulses.push({time,x:local.x*strength,z:local.z*strength,leaves,dropped:0});
  }

  update(time: number, release: (leaf: number) => void) {
    const bend=this.flex.value.copy(this.wind);
    let due=0;
    for(const pulse of this.pulses) {
      const t=time-pulse.time;
      if(t<1.6) {
        const trunk=Math.sin(14*t)*Math.exp(-3.7*t);
        const lag=Math.max(0,t-.065);
        const tips=.65*Math.sin(21*lag)*Math.exp(-3.2*lag);
        bend.x+=pulse.x*trunk; bend.y+=pulse.z*trunk;
        bend.z+=pulse.x*tips; bend.w+=pulse.z*tips;
      }
      // First loose leaves jump on impact; the remainder release as the
      // flexible shoots whip back through the first couple of oscillations.
      const count=Math.floor(pulse.leaves*(.18+.82*T.MathUtils.smoothstep(t,.035,.44))+1e-6);
      due+=count-pulse.dropped; pulse.dropped=count;
    }
    for(let i=0;i<due;i++)release(this.released.value++);
    while(this.pulses.length && time-this.pulses[0].time>=1.6) this.pulses.shift();
  }

  // Same height and branch leverage used by TREE_FLEX in the splat shader.
  deform(p: T.Vector3) {
    const h=Math.max(0,p.y-.35)*.17, reach=Math.min(1.25,Math.hypot(p.x,p.z)*.49);
    const bend=this.flex.value;
    const x=bend.x+bend.z*reach, z=bend.y+bend.w*reach;
    p.y-=(p.x*x+p.z*z)*.34*h;
    p.x+=x*h*h; p.z+=z*h*h;
    return p;
  }
  reset(released: number) {
    this.pulses.length=0; this.released.value=released; this.flex.value.copy(this.wind.set(0,0,0,0));
  }
}

type Leaf = {
  start:T.Vector3; kick:T.Vector3; size:T.Vector3; tint:T.Color; rotation:T.Quaternion;
  phase:number; frequency:number; yaw:number; sink:number; age:number; landed:number; rest:T.Vector3;
};
const capacity=256;
const up=new T.Vector3(0,1,0), pitchAxis=new T.Vector3(1,0,0);
export class FallingLeaves {
  readonly mesh: T.Mesh;
  private leaves: Leaf[]=[];
  private readonly geometry: T.InstancedBufferGeometry;
  private readonly position=new T.Vector3();
  private readonly rotation=new T.Quaternion();
  private readonly turn=new T.Quaternion();
  private readonly powder:T.IUniform<number>;
  // Another picture of the same leaves, for the new oaks.
  fresh?: T.Mesh<T.InstancedBufferGeometry>;

  constructor(private readonly floor:number) {
    const seed:Splat={p:[0,0,0],s:[.04,.08,.005],c:0xb06e30,rough:.94};
    this.mesh=cloud(Array(capacity).fill(seed));
    this.mesh.name="Falling leaves";
    this.mesh.frustumCulled=false;
    this.geometry=this.mesh.geometry as T.InstancedBufferGeometry;
    const surface = new Float32Array(capacity*4);
    for (let i=0;i<capacity;i++) surface[4*i+3]=-1;
    this.geometry.setAttribute("treeSurface",new T.InstancedBufferAttribute(surface,4));
    const material=this.mesh.material as T.ShaderMaterial;
    dressTree(material);
    // Where snow lies these are lumps of it, and none is held back.
    material.uniforms.snowCover={value:0};
    this.powder=material.uniforms.snowPowder={value:0};
    for(const name of ["center","radii","pigment","rotation"])
      (this.geometry.getAttribute(name) as T.InstancedBufferAttribute).setUsage(T.DynamicDrawUsage);
    this.reset();
  }

  detach(source:T.BufferGeometry, index:number, matrix:T.Matrix4, motion:CanopyMotion) {
    const local=new T.Vector3().fromBufferAttribute(source.getAttribute("center"),index);
    const start=motion.deform(local.clone()).applyMatrix4(matrix);
    const size=new T.Vector3().fromBufferAttribute(source.getAttribute("radii"),index).multiplyScalar(matrix.getMaxScaleOnAxis());
    const rgba=source.getAttribute("pigment"), rot=source.getAttribute("rotation");
    const tint=new T.Color().setRGB(rgba.getX(index),rgba.getY(index),rgba.getZ(index));
    const rotation=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().extractRotation(matrix))
      .multiply(new T.Quaternion(rot.getX(index),rot.getY(index),rot.getZ(index),rot.getW(index)));
    const snowy=snowLies(matrix.elements[12],matrix.elements[14]);
    this.powder.value=Number(snowy);
    if(snowy)size.setScalar(.022+.05*Math.random()**2);
    const a=Math.random()*Math.PI*2, flex=motion.flex.value;
    const kick=new T.Vector3(local.x*.8+4*(flex.x+flex.z),.2+Math.random()*.6,local.z*.8+4*(flex.y+flex.w))
      .applyMatrix3(new T.Matrix3().setFromMatrix4(matrix));
    kick.x+=.65*Math.cos(a); kick.z+=.65*Math.sin(a);
    if(this.leaves.length===capacity)this.leaves.shift();
    this.leaves.push({start,kick,size,tint,rotation,phase:a,frequency:3.4+Math.random()*2.7,
      yaw:(Math.random()-.5)*4.6,sink:(1.35+Math.random()*.75)*(snowy ? 2.1 : 1),age:0,landed:-1,rest:new T.Vector3()});
  }

  update(dt:number) {
    if(!this.leaves.length)return;
    const centers=this.geometry.getAttribute("center"), sizes=this.geometry.getAttribute("radii"),
      tints=this.geometry.getAttribute("pigment"), turns=this.geometry.getAttribute("rotation");
    const p=this.position, q=this.rotation;
    let live=0;
    for(const leaf of this.leaves) {
      const age=leaf.age+=dt, phase=leaf.phase, beat=phase+age*leaf.frequency;
      if(leaf.landed<0) {
        const glide=(1-Math.exp(-2.4*age))/2.4, flutter=1-Math.exp(-3*age);
        p.copy(leaf.start).addScaledVector(leaf.kick,glide);
        p.x+=.33*age+flutter*(.26*Math.cos(phase)*Math.sin(beat));
        p.z+=.12*age+flutter*(.24*Math.sin(phase)*Math.cos(beat*.85));
        p.y-=leaf.sink*(age-glide)-.075*flutter*Math.sin(beat*1.4);
        if(p.y<=this.floor+.012) {
          p.y=this.floor+.012; leaf.rest.copy(p); leaf.landed=age;
        }
      } else p.copy(leaf.rest);
      const onGround=leaf.landed<0?0:age-leaf.landed;
      if(onGround>=1.8)continue;
      const spinAge=leaf.landed<0?age:leaf.landed;
      q.setFromAxisAngle(up,leaf.yaw*spinAge).multiply(leaf.rotation);
      q.multiply(this.turn.setFromAxisAngle(pitchAxis,.64*(Math.sin(phase+spinAge*leaf.frequency)-Math.sin(phase))));
      q.multiply(this.turn.setFromAxisAngle(up,spinAge*(leaf.frequency*.8)));
      if(leaf.landed>=0) {
        this.turn.setFromEuler(new T.Euler(-Math.PI/2,0,phase));
        q.slerp(this.turn,T.MathUtils.smoothstep(onGround,0,.23));
      }
      const scale=1-T.MathUtils.smoothstep(onGround,1.0,1.8);
      centers.setXYZ(live,p.x,p.y,p.z);turns.setXYZW(live,q.x,q.y,q.z,q.w);
      sizes.setXYZ(live,leaf.size.x*scale,leaf.size.y*scale,leaf.size.z*scale);
      tints.setXYZ(live,leaf.tint.r,leaf.tint.g,leaf.tint.b);
      this.leaves[live++]=leaf;
    }
    this.leaves.length=this.geometry.instanceCount=live;
    const fresh=!!this.fresh && !this.powder.value;
    this.mesh.visible=live>0 && !fresh;
    if(this.fresh){this.fresh.geometry.instanceCount=live;this.fresh.visible=live>0 && fresh;}
    for(const a of [centers,turns,sizes,tints])a.needsUpdate=true;
  }
  reset() {this.leaves.length=this.geometry.instanceCount=0;this.mesh.visible=false;if(this.fresh)this.fresh.visible=false;}
}
