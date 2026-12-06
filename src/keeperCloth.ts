import * as T from "three";
import { ClothGrid } from "./clothGrid";

type Surface = (u:number,t:number)=>T.Vector3;
type Floor = (x:number,z:number)=>number;
type Capsule = {
  from:T.Object3D; to:T.Object3D; radius:number;
  lastStart:T.Vector3; lastAxis:T.Vector3; goalStart:T.Vector3; goalAxis:T.Vector3;
  start:T.Vector3; axis:T.Vector3; lengthSq:number;
};
const step = 1/120;

export class CoatPanel {
  readonly grid: ClothGrid;
  private readonly outside: T.Vector3[];
  private readonly previousGoals: T.Vector3[];
  private readonly goals: T.Vector3[];
  private readonly target = new T.Vector3();
  private readonly delta = new T.Vector3();
  private readonly normals: T.Vector3[];
  private readonly damping: number;
  private remainder = 0;

  constructor(readonly mesh:T.Mesh, surface:Surface, private readonly mantle:boolean) {
    this.grid = new ClothGrid(8,5,surface);
    this.damping = Math.exp(-(mantle ? 8.5 : 5.6)*step);
    this.normals = this.grid.rest.map(()=>new T.Vector3());
    this.previousGoals = this.grid.rest.map(p=>p.clone());
    this.goals = this.grid.rest.map(p=>p.clone());
    this.outside = this.grid.rest.map(p=>{
      const h=T.MathUtils.clamp((p.y+.04)/.625,0,1);
      return new T.Vector3(p.x,0,p.z+.042-.185*h**3).normalize();
    });
    const material = mesh.material as T.ShaderMaterial;
    material.defines.KEEPER_CLOTH = 1;
    material.uniforms.capeBones = {value:this.grid.bones};
    mesh.frustumCulled = false;
  }

  update(dt:number, matrix:T.Matrix4, inverse:T.Matrix4, poseContacts:(t:number)=>void, contact:(p:T.Vector3)=>void) {
    const {rest,pos,prev,columns} = this.grid;
    for(let i=0;i<rest.length;i++) {
      this.goals[i].copy(rest[i]).applyMatrix4(matrix);
      this.normals[i].copy(this.outside[i]).transformDirection(matrix);
    }
    if (!Number.isFinite(dt) || dt<0 || dt>.2 || this.goals[0].distanceToSquared(this.previousGoals[0])>1) {
      this.grid.reset(matrix);
      this.remainder=0;
    } else if(dt>0) {
      this.remainder+=dt;
      while(this.remainder+1e-9>=step) {
        this.remainder=Math.max(0,this.remainder-step);
        const t=1-this.remainder/dt;
        poseContacts(t);
        for(let i=0;i<pos.length;i++) {
          const p=pos[i], goal=this.target.lerpVectors(this.previousGoals[i],this.goals[i],t);
          if(i<columns){p.copy(goal);prev[i].copy(goal);continue;}
          const velocity=this.delta.subVectors(p,prev[i]).multiplyScalar(this.damping);
          prev[i].copy(p);
          p.add(velocity).addScaledVector(goal.sub(p),(this.mantle ? 88 : 45)*step*step);
          p.y-=7.5*step*step;
        }
        for(let pass=0;pass<4;pass++) {
          this.grid.constrain();
          for(let i=columns;i<pos.length;i++) {
            const p=pos[i], free=Math.floor(i/columns)/(this.grid.rows-1);
            const goal=this.target.lerpVectors(this.previousGoals[i],this.goals[i],t);
            this.delta.subVectors(p,goal).clampLength(0,(this.mantle ? .085 : .17)*free);
            p.copy(goal).add(this.delta);
            // Let the folds slide along the lining while the body turns inside them.
            const outward=this.normals[i];
            const depth=this.delta.dot(outward);
            if(depth<-.009) p.addScaledVector(outward,-.009-depth);
            contact(p);
          }
        }
      }
    }
    for(let i=0;i<rest.length;i++) this.previousGoals[i].copy(this.goals[i]);
    this.grid.updateBones(inverse);
  }
}

export class KeeperCloth {
  private lastTime=NaN;
  private readonly inverse=new T.Matrix4();
  private readonly rootInverse=new T.Matrix4();
  private readonly delta=new T.Vector3();
  private readonly capsules:Capsule[]=[];
  private rootHeight=0;
  private floor:Floor=()=>0;
  constructor(private readonly panels:CoatPanel[]) {}

  addLimb(from:T.Object3D,to:T.Object3D,radius:number) {
    this.capsules.push({from,to,radius,lastStart:new T.Vector3(),lastAxis:new T.Vector3(),
      goalStart:new T.Vector3(),goalAxis:new T.Vector3(),start:new T.Vector3(),axis:new T.Vector3(),lengthSq:0});
  }
  private poseContacts=(t:number)=>{
    for(const c of this.capsules){
      c.start.lerpVectors(c.lastStart,c.goalStart,t);
      c.axis.lerpVectors(c.lastAxis,c.goalAxis,t);
      c.lengthSq=Math.max(1e-8,c.axis.lengthSq());
    }
  };
  private contact=(p:T.Vector3)=>{
    for(const c of this.capsules) {
      const gap=this.delta.subVectors(p,c.start);
      gap.addScaledVector(c.axis,-T.MathUtils.clamp(gap.dot(c.axis)/c.lengthSq,0,1));
      const d2=gap.lengthSq();
      if(d2<c.radius*c.radius && d2>1e-10) p.addScaledVector(gap,c.radius/Math.sqrt(d2)-1);
    }
    if(p.y<this.rootHeight+.19){
      const foot=this.delta.copy(p).applyMatrix4(this.rootInverse);
      p.y=Math.max(p.y,this.rootHeight+this.floor(foot.x,foot.z)+.012);
    }
  };

  update(time:number,root:T.Group,trunk:T.Mesh,floor:Floor) {
    if(!root.visible){this.lastTime=NaN;return;}
    root.updateWorldMatrix(true,true);
    this.floor=floor;
    this.rootHeight=root.matrixWorld.elements[13];
    this.rootInverse.copy(root.matrixWorld).invert();
    this.inverse.copy(trunk.matrixWorld).invert();
    for(const c of this.capsules) {
      c.lastStart.copy(c.goalStart);c.lastAxis.copy(c.goalAxis);
      c.goalStart.setFromMatrixPosition(c.from.matrixWorld);
      c.goalAxis.setFromMatrixPosition(c.to.matrixWorld).sub(c.goalStart);
    }
    for(const panel of this.panels) panel.update(time-this.lastTime,trunk.matrixWorld,this.inverse,this.poseContacts,this.contact);
    this.lastTime=time;
  }
}
