import { downwind, galeAt } from "./gale";
import * as T from "three";
import { HairContact, CapeHairContact } from "./hairContact";
import type { Drape } from "./cape";

// Four guides on each lock carry the free length below the scalp.
export class HairDynamics {
  readonly offsets:T.Vector3[]=[];
  private readonly rest:T.Vector3[]=[];
  private readonly lengths:number[]=[];
  private readonly direction:T.Vector3[]=[];
  private readonly shoulders:HairContact[];
  private contacts:HairContact[]=[];
  private cape!:CapeHairContact;
  private readonly previous=new T.Matrix4();
  private readonly inverse=new T.Matrix4();
  private readonly previousRoot=new T.Vector3();
  private readonly root=new T.Vector3();
  private readonly air=new T.Vector3();
  private readonly wind=new T.Vector3();
  // The air of his own running, and the gale.
  private readonly felt=new T.Vector3();
  private readonly gravity=new T.Vector3();
  private readonly delta=new T.Vector3();
  private readonly goal=new T.Vector3();
  private readonly point=new T.Vector3();
  private readonly parent=new T.Vector3();
  private readonly orientation=new T.Quaternion();
  private time=NaN;

  constructor(private node:T.Object3D, geometry:T.BufferGeometry, private actor:T.Object3D,
    private chest:T.Object3D, shoulders:T.Object3D[], cape:T.Group, cloth:Drape) {
    const guides=geometry.getAttribute("hairGuide"), centers=geometry.getAttribute("center");
    const weights:number[]=[];
    for(let i=0;i<guides.count;i++) {
      const along=guides.getY(i);
      if(along<0) continue;
      const link=Math.round(along*3), k=guides.getX(i)*4+link;
      const weight=Math.max(0,1-9*Math.abs(along-link/3));
      (this.rest[k]??=new T.Vector3()).addScaledVector(this.delta.fromBufferAttribute(centers,i),weight);
      weights[k]=(weights[k]??0)+weight;
    }
    this.rest.forEach((p,i)=>{
      p.divideScalar(weights[i]);
      const d=i%4 ? p.clone().sub(this.rest[i-1]) : new T.Vector3();
      this.lengths.push(d.length());this.direction.push(d.normalize());this.offsets.push(new T.Vector3());
    });
    if(!geometry.hasAttribute("hairRestLink")) {
      const links=new Float32Array(guides.count*3);
      for(let i=0;i<guides.count;i++){
        const k=4*guides.getX(i)+Math.min(2,Math.floor(Math.max(0,guides.getY(i))*3));
        this.delta.subVectors(this.rest[k+1],this.rest[k]).toArray(links,i*3);
      }
      geometry.setAttribute("hairRestLink",new T.InstancedBufferAttribute(links,3));
    }
    this.shoulders=shoulders.map(arm=>new HairContact(arm,-.09));
    this.fallOn(cape,cloth);
  }
  // Lie on whatever hangs there now.
  fallOn(cape:T.Group,cloth:Drape) {
    this.cape?.texture.dispose();
    this.cape=new CapeHairContact(cape,cloth);
    this.contacts=[new HairContact(this.chest,.30,{node:cape,cloth}),...this.shoulders];
  }

  get mantleDepth() { return this.cape.texture; }

  private contact(p:T.Vector3, rear:boolean) {
    const d=this.delta.set(p.x/.105,(p.y-.119)/.129,p.z/.115);
    let touched=d.lengthSq()<1;
    if(touched) {
      d.normalize();
      p.set(d.x*.105,.119+d.y*.129,d.z*.115);
    }
    for(const surface of this.contacts) if (surface.project(p)) touched=true;
    if(rear && this.cape.project(p)) touched=true;
    return touched;
  }

  update(time:number) {
    this.node.updateWorldMatrix(true,false);
    const matrix=this.node.matrixWorld;
    this.inverse.copy(matrix).invert();
    this.orientation.setFromRotationMatrix(matrix).invert();
    this.root.setFromMatrixPosition(this.actor.matrixWorld);
    const dt=time-this.time;
    const reset=!Number.isFinite(dt)||dt<0||dt>.24||this.root.distanceToSquared(this.previousRoot)>4;
    this.time=time;
    if(dt===0 && !reset) return;
    const seconds=reset?0:dt;
    if(reset) this.air.set(0,0,0);
    else {
      this.delta.subVectors(this.previousRoot,this.root).multiplyScalar(1/dt);
      this.delta.y=0;
      this.air.lerp(this.delta.clampLength(0,11),-Math.expm1(-9*dt));
    }
    this.previousRoot.copy(this.root);
    const blow=galeAt(this.root.x,this.root.z);
    this.felt.set(downwind.x*blow*5,0,downwind.z*blow*5).add(this.air);
    const speed=this.felt.length();
    this.wind.copy(this.felt).applyQuaternion(this.orientation).multiplyScalar(Math.min(speed,9)*.063);
    this.gravity.set(0,-1,0).applyQuaternion(this.orientation);
    for(const surface of this.contacts) surface.pose(matrix,this.inverse);
    this.cape.pose(this.inverse);
    for(let i=0;i<this.rest.length;i++) {
      const j=i%4, rest=this.rest[i], offset=this.offsets[i];
      if(!j) {offset.set(0,0,0);continue;}
      const prev=this.rest[i-1], dir=this.direction[i];
      this.goal.subVectors(rest,prev).normalize();
      this.goal.addScaledVector(this.gravity,.48+.17*j);
      this.goal.y+=.48+.17*j;
      const back=T.MathUtils.smoothstep(rest.z,-.025,.109);
      const drape=T.MathUtils.smoothstep(-rest.y,-.09,.08);
      this.goal.z+=.93*back*drape;
      this.goal.x+=Math.sign(rest.x)*.34*(1-.64*back)*drape;
      this.goal.addScaledVector(this.wind,.22+.24*j);
      if(!reset) {
        // Local head turns pull the hair separately from sustained running wind.
        this.delta.copy(rest).applyMatrix4(this.previous).applyMatrix4(this.inverse).sub(rest)
          .multiplyScalar(1/dt).clampLength(0,9);
        this.goal.addScaledVector(this.delta,.016+.004*j);
      }
      this.goal.x+=.037*Math.min(1,speed/7)*Math.sin(time*9.5+i*.07);
      this.goal.normalize();
      if(reset) dir.copy(this.goal);
      else dir.lerp(this.goal,-Math.expm1(-(21-3*j)*seconds)).normalize();
      this.parent.copy(prev).add(this.offsets[i-1]);
      this.point.copy(this.parent).addScaledVector(dir,this.lengths[i]);
      // Slide along the garment before enforcing length. Always finish with
      // contact so smoothing or an abruptly raised shoulder cannot bury a tip.
      for(let pass=0;pass<3;pass++) {
        if(!this.contact(this.point,back>.27)) break;
        this.delta.subVectors(this.point,this.parent);
        if(this.delta.lengthSq()<1e-8) break;
        this.point.copy(this.parent).addScaledVector(this.delta.normalize(),this.lengths[i]);
      }
      this.contact(this.point,back>.27);
      offset.copy(this.point).sub(rest);
    }
    this.previous.copy(matrix);
  }
}
