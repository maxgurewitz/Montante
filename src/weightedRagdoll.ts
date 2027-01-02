import { MathUtils, Matrix4, Vector3, type Object3D } from "three";
import { ragdollStep as h, stepRagdoll, type Link, type Particle } from "./ragdollPhysics";
import type { RagdollJoints } from "./ragdollJoints";
import type { Blow } from "./sever";

type Body = {points:Particle[]; center:Vector3; mass:number};
export interface FallMotion {
  history: Pick<PoseHistory, "velocity">;
  drive: Vector3;
  away: Vector3;
  contact: (point:Vector3, velocity:Vector3, strength:number, boss:boolean)=>void;
}
type Joint = { kind:string; carry:Vector3 };
const clamp=MathUtils.clamp;
const releaseTime={small:.055,medium:.112,large:.205,boss:.28};

// Keep two poses per live bone. Weak keys release despawned enemies. Mapping
// a point back through the bone also captures rotation and airborne motion.
export class PoseHistory {
  private frames=new WeakMap<Object3D,{now:Matrix4; before:Matrix4; dt:number}>();
  sample(actor:{readonly root:Object3D; readonly bones:readonly {readonly node:Object3D}[]},dt:number){
    if(dt<.0001)return;
    actor.root.updateMatrixWorld(true);
    for(const {node} of actor.bones){
      const frame=this.frames.get(node);
      if(frame){
        frame.before.copy(frame.now);
        frame.now.copy(node.matrixWorld);
        frame.dt=dt;
      }else{
        this.frames.set(node,{now:node.matrixWorld.clone(),before:node.matrixWorld.clone(),dt:0});
      }
    }
  }
  velocity(node:Object3D, point:Vector3, fallback:Vector3){
    const frame=this.frames.get(node);
    if(!frame?.dt)return fallback.clone();
    const previous=point.clone().applyMatrix4(frame.now.clone().invert()).applyMatrix4(frame.before);
    // Only limit abrupt changes relative to the actor, e.g. a newly tucked paw.
    return previous.sub(point).multiplyScalar(-1/frame.dt).sub(fallback).clampLength(0,6).add(fallback);
  }
}

const motionOf=(piece:readonly Particle[])=>piece.reduce((sum,{p,previous,mass})=>sum+mass*p.distanceToSquared(previous),0);
// What its height is worth, in the same measure.
const heightOf=(piece:readonly Particle[])=>piece.reduce((sum,{p,mass})=>sum+mass*p.y,0)*2*15*h*h;
const energyOf=(piece:readonly Particle[])=>motionOf(piece)+heightOf(piece);

// Every connected piece gets its own kick and angular momentum. Only the
// largest piece can resist at planted feet before its joints go limp.
export class WeightedRagdoll {
  private joints=new Map<Particle,Joint>();
  private braces:{link:Link;rest:number}[]=[];
  private supported:Link[]=[];
  private landed=new Set<string>();
  private elapsed=0;
  private lastSound=-1;
  private speedY=new Float32Array();
  private pieces:readonly (readonly Particle[])[]=[];

  constructor(private size:keyof typeof releaseTime, private motion?:FallMotion, private sockets?:RagdollJoints) {}

  track(point:Particle, node:Object3D, kind:string, incoming:Vector3){
    const carry=this.motion?.history.velocity(node,point.p,incoming) ?? incoming;
    this.joints.set(point,{kind,carry});
  }

  // Only brace joints the cut actually left connected. As resistance fades
  // their permitted angular range opens up, then the extra links go away.
  brace(a:Particle,b:Particle){
    const rest=a.p.distanceTo(b.p);
    this.braces.push({link:{a,b,length:rest,minimum:rest},rest});
  }

  prepare(bodies:Body[],links:Link[],blow:Blow,massScale:number){
    this.supported=links.concat(this.braces.map(b=>b.link));
    this.speedY=new Float32Array(this.joints.size);
    this.pieces=bodies.map(({points})=>points);
    const biggest=bodies.reduce((a,b)=>a.mass>b.mass?a:b);
    const total=bodies.reduce((sum,b)=>sum+b.mass,0);
    const speed=clamp(blow.speed/32,0,1.2);
    const direction=blow.travel.clone();
    const drop=Math.max(0,-direction.y);
    // A steep cut drives the shoulders down and slightly away. Preserve the
    // sign of a rising cut, even when the target is running into the sword.
    if(this.motion)direction.addScaledVector(this.motion.away,.12+.43*drop*drop).normalize();
    const force=(2.35+3.15*speed)/Math.pow(massScale,.56);
    const close=new Vector3(), arm=new Vector3();
    for(const body of bodies){
      const {center,points,mass}=body;
      const share=mass/total;
      let distance=Infinity;
      for(const pt of points)distance=Math.min(distance,pt.p.distanceTo(blow.point));
      const separation=Math.sign(blow.plane.distanceToPoint(center));
      const kick=direction.clone().multiplyScalar(Math.min(10,force*(1+.78*(1-share))/(1+.32*distance)));
      if(this.motion)kick.addScaledVector(this.motion.drive,.14/Math.sqrt(massScale));
      if(bodies.length>1)kick.addScaledVector(blow.plane.normal,separation*(1-share)*Math.min(2,force*.43));
      const spin=arm.subVectors(blow.point,center).cross(kick).clone();
      const axis=spin.clone().normalize();
      let inertia=.075*mass;
      for(const pt of points)inertia+=pt.mass*arm.subVectors(pt.p,center).cross(axis).lengthSq();
      spin.multiplyScalar(mass/inertia).clampLength(0,7.5);
      for(const pt of points){
        const {kind,carry}=this.joints.get(pt)!;
        const near=1/(1+3.4*close.subVectors(pt.p,blow.point).lengthSq());
        const v=arm.subVectors(pt.p,center).cross(spin).negate().addScaledVector(kick,.79+.83*near);
        // A grounded foot can pivot before it slides. Never anchor a severed
        // limb or pin a leg which was already in the air.
        if(body===biggest && (kind==="foot" || kind==="toes") && pt.p.y<pt.radius+.13 && carry.y<.8)
          v.multiplyScalar(.18);
        v.add(carry).clampLength(0,16);
        // The ordinary rig has narrow joint-sized contacts. Let the chest,
        // pelvis and skull meet the ground before their centers sink into it.
        // The Chimera already supplies its own anatomical radii.
        const girth=this.size==="boss" ? 1 : kind==="spine" ? 2.05 : kind==="hip" || kind==="head" ? 1.65
          // A head lies on its skull, and doesn't lever its jaw open.
          : kind==="jaw" && this.sockets ? .3 : 1;
        pt.previous.copy(pt.p).addScaledVector(v,-h);
        pt.radius*=girth;
      }
    }
  }

  step(points:Particle[],links:Link[],floor:number){
    const release=releaseTime[this.size], resisting=this.elapsed<release;
    if(resisting){
      const slack=(this.elapsed/release)**3;
      for(const {link,rest} of this.braces){
        link.minimum=Math.max(0,rest-slack*1.7);
        link.length=rest+slack*1.7;
      }
    }
    for(let i=0;i<points.length;i++){
      const {p,previous}=points[i];
      this.speedY[i]=(previous.y-p.y)/h;
    }
    const {sockets}=this;
    let before:number[]|undefined;
    if(sockets){
      // Once it is down, a body of flesh comes to rest. Nothing may go on
      // sliding because two joints pull against the ground.
      const calm=MathUtils.smoothstep(this.elapsed,.7,2.4)*.14;
      if(calm)for(const {p,previous} of points)previous.lerp(p,calm);
      before=this.pieces.map(energyOf);
      sockets.slow();
      sockets.remember();
    }
    stepRagdoll(points,resisting ? this.supported : links,floor,7,undefined,sockets && (()=>sockets.solve()));
    // Joints pass motion on and never make any. Where they can't all be met at once,
    // they would throw the pieces about for as long as they are let. So a piece has
    // no more motion than it had, and what it gained by falling.
    if(before)this.pieces.forEach((piece,i)=>{
      const motion=motionOf(piece), most=Math.max(0,before[i]-heightOf(piece));
      if(motion<=most)return;
      // One that lies still isn't lifted by its joints either.
      if(!most && this.elapsed>1.5){for(const {p,previous} of piece)p.copy(previous);return;}
      const share=Math.sqrt(most/motion);
      for(const {p,previous} of piece)previous.lerp(p,1-share);
    });
    this.elapsed+=h;
    // A body may land in stages. Coalesce nearby contacts and use the most
    // energetic impact, not a separate shake and sound for every joint.
    let best=0, hit:Particle|undefined, region="", fall=0;
    for(let i=0;i<points.length;i++){
      const pt=points[i], speed=this.speedY[i];
      if(speed<1.35 || pt.p.y>floor+pt.radius+.001 || pt.previous.y<floor+pt.radius+.004)continue;
      const {kind}=this.joints.get(pt)!;
      const part=kind==="hip" || kind==="spine" ? kind : kind==="head" ? "head" : "limbs";
      // Restore a little of the incident normal speed after the floor clamp.
      pt.previous.y=pt.p.y-h*Math.min(1.15,speed*.13);
      if(this.landed.has(part) || this.elapsed-this.lastSound<.12)continue;
      const strength=speed*Math.sqrt(pt.mass)/23;
      if(strength>best){best=strength;hit=pt;region=part;fall=speed;}
    }
    if(hit && best>.13){
      this.landed.add(region);
      this.lastSound=this.elapsed;
      const v=hit.p.clone().sub(hit.previous).divideScalar(h);
      v.y=-fall;
      this.motion?.contact(hit.p.clone().setY(floor),v,Math.min(1.35,best),this.size==="boss");
    }
  }
}
