import * as T from "three";
import type { CentipedeSculpt } from "./centipedeSculpt";
import { groundY } from "./world";

const {sin,cos,PI} = Math;
const smooth=T.MathUtils.smoothstep;
const v=()=>new T.Vector3();
const up=new T.Vector3(0,1,0), forward=new T.Vector3(0,0,1);
const along=v(), across=v(), vertical=v(), matrix=new T.Matrix4();

// Keep the dorsal surface on the outside of the bend. A fixed up-vector
// flips a link when the raised tail passes through vertical.
function span(mesh:T.Mesh, start:T.Vector3, end:T.Vector3, width:number, heading:number) {
  along.subVectors(end,start);
  const length=along.length();
  if(length<.00001) {mesh.scale.setScalar(.0001);return;}
  along.divideScalar(length);
  across.set(cos(heading),0,-sin(heading));
  vertical.crossVectors(along,across).normalize();
  across.crossVectors(vertical,along);
  mesh.position.copy(start);
  mesh.scale.set(width,width,length);
  mesh.quaternion.setFromRotationMatrix(matrix.makeBasis(across,vertical,along));
}

class Arm {
  readonly upper:T.Mesh;
  readonly forearm:T.Mesh;
  readonly hand:T.Mesh;
  private planted=false;
  private initialized=false;
  private readonly palm=v();
  private readonly start=v();
  private readonly target=v();
  private readonly shoulder=v();
  private readonly elbow=v();

  constructor(model:CentipedeSculpt, readonly side:number) {
    this.upper=model.part("upper");
    this.forearm=model.part("forearm");
    this.hand=model.part("hand",side);
  }

  pose(base:T.Mesh, phase:number, fold:number) {
    const k=this.side, scale=base.scale.x, yaw=base.rotation.y;
    const contact=.59;
    const t=(phase+(k===1 ? .5 : 0))%1;
    const swing=Math.max(0,(t-contact)/(1-contact));
    const lift=sin(PI*swing);
    const spread=1.44-.59*fold;
    const direction=yaw+k*1.21;
    this.shoulder.set(.526*k,-.074,.08).multiplyScalar(scale).applyQuaternion(base.quaternion).add(base.position);
    this.target.set(k*spread*scale,0,(.29-.5*fold)*scale)
      .applyAxisAngle(up,yaw).add(base.position);
    this.target.y=groundY+.074*scale;
    if(!this.initialized) {
      this.palm.copy(this.target);
      this.start.copy(this.palm);
      this.initialized=true;
    }
    const landed=!this.planted && t<contact;
    if(t<contact) {
      this.start.copy(this.palm);
    } else {
      this.palm.lerpVectors(this.start,this.target,smooth(swing,0,1));
      this.palm.y+=lift*.32*scale;
    }
    this.planted=t<contact;
    // A sudden turn, a split or a pounce can carry a shoulder beyond
    // its reach. Let only that hand slip until the next planted step.
    this.palm.sub(this.target).clampLength(0,.88*scale).add(this.target);
    this.palm.lerp(this.target,fold);
    this.elbow.lerpVectors(this.shoulder,this.palm,.54);
    const dx=this.palm.x-this.shoulder.x, dz=this.palm.z-this.shoulder.z;
    const reach=Math.hypot(dx,dz)/scale;
    this.elbow.y+=scale*(.32+.48*Math.sqrt(Math.max(.01,1-(reach/1.92)**2))+.17*lift-.7*fold);
    this.elbow.x+=scale*(.34*sin(direction)-.44*sin(yaw));
    this.elbow.z+=scale*(.34*cos(direction)-.44*cos(yaw));
    span(this.upper,this.shoulder,this.elbow,scale,direction);
    span(this.forearm,this.elbow,this.palm,scale,direction);
    this.hand.position.copy(this.palm);
    this.hand.scale.setScalar(scale);
    this.hand.rotation.set(.39*lift-.17*lift*cos(PI*swing)-.86*fold,yaw+k*(.82+.21*lift),-.22*k*lift,"YXZ");
    return landed;
  }
}

export class Segment {
  readonly shell:T.Mesh;
  readonly arms:Arm[];
  readonly parts:T.Mesh[];
  readonly pos=v();
  readonly prior=v();
  yaw=0;
  phase=0;
  recoil=0;

  constructor(model:CentipedeSculpt,index:number) {
    this.shell=model.part("trunk");
    this.arms=[new Arm(model,1),new Arm(model,-1)];
    this.parts=[this.shell,...this.arms.flatMap(a=>[a.upper,a.forearm,a.hand])];
    this.phase=(index*.196)%1;
  }

  pose(dt:number,size:number,time:number,lift:number,fold:number,step?:(p:T.Vector3,yaw:number)=>void) {
    const travel=this.pos.distanceTo(this.prior);
    this.prior.copy(this.pos);
    this.phase=(this.phase+Math.min(.12,travel/(1.83*size))+.075*dt)%1;
    this.recoil=Math.max(0,this.recoil-dt*2.6);
    const beat=2*PI*this.phase;
    const hit=sin(PI*this.recoil);
    this.shell.position.copy(this.pos);
    this.shell.position.y=groundY+size*(.837+lift+.045*cos(beat*2)+.032*sin(3*time+beat)-.19*hit-.48*fold);
    this.shell.rotation.set(-lift*.22,this.yaw,.103*sin(beat)+.32*hit+fold*1.91,"YXZ");
    this.shell.scale.setScalar(size);
    for(const arm of this.arms) {
      const landed=arm.pose(this.shell,this.phase,fold);
      if(landed && travel>.018 && !fold)step?.(arm.hand.position,this.yaw);
    }
  }
}

export class ElderHead {
  readonly neck:T.Mesh;
  readonly skull:T.Mesh;
  readonly jaw:T.Mesh;
  readonly pincers:T.Mesh[];
  readonly parts:T.Mesh[];
  readonly mouth=v();
  readonly tips=[v(),v()];
  age=2;
  constructor(model:CentipedeSculpt) {
    this.neck=model.part("neck");
    this.skull=model.part("skull");
    this.jaw=model.part("jaw");
    this.pincers=[model.part("pincer",-1),model.part("pincer")];
    this.parts=[this.neck,this.skull,this.jaw,...this.pincers];
  }
  pose(link:Segment,time:number,size:number,load:number,snap:number,close:number,fold:number) {
    const growth=smooth(this.age,.04,.51);
    const r=size*(.015+.985*growth);
    const yaw=link.yaw;
    const recoil=sin(PI*link.recoil);
    const reach=.758-.21*load+.485*snap;
    const rise=.433+.11*sin(3*time)+.41*load-.505*snap-.16*recoil;
    this.skull.position.set(.037*sin(time*4),rise,reach).multiplyScalar(r).applyAxisAngle(up,yaw).add(link.shell.position);
    this.skull.rotation.set(-.14-.44*load+.41*snap-.32*recoil+.64*fold,yaw+.048*sin(2*time),
      .103*cos(time*1.88)+.19*recoil+1.45*fold,"YXZ");
    this.skull.scale.setScalar(1.19*r);
    span(this.neck,link.shell.position,this.skull.position,r,yaw);
    this.skull.updateMatrix();
    this.jaw.position.set(0,-.306,.081).applyMatrix4(this.skull.matrix);
    this.jaw.scale.copy(this.skull.scale);
    this.jaw.quaternion.copy(this.skull.quaternion);
    this.jaw.rotateX(.087+.056*sin(time*5)+.48*load+.13*snap+.21*recoil);
    this.mouth.set(0,-.26,.48).applyMatrix4(this.skull.matrix);
    for(let i=0;i<2;i++) {
      const p=this.pincers[i], k=i===0 ? -1 : 1;
      p.position.set(k*.343,-.114,.17).applyMatrix4(this.skull.matrix);
      p.scale.setScalar(r*1.21);
      p.quaternion.copy(this.skull.quaternion);
      p.rotateY(k*(.27+.075*sin(time*5)+.55*load-.59*close));
      p.rotateX(.38-.13*load-.17*close+.064*sin(time*3+i));
      p.updateMatrix();
      this.tips[i].set(-.18*k,.215,1.095).applyMatrix4(p.matrix);
    }
  }
}

export class StingTail {
  readonly parts:T.Mesh[];
  readonly barb:T.Mesh;
  readonly tip=v();
  private readonly p=v();
  private readonly q=v();
  private readonly start=v();
  private readonly end=v();
  private readonly forward=v();
  private readonly sideways=v();
  age=2;
  yaw=0;
  constructor(model:CentipedeSculpt) {
    this.barb=model.part("barb");
    this.parts=[...Array.from({length:5},()=>model.part("tailLink")),this.barb];
  }

  pose(last:Segment,size:number,time:number,load:number,thrust:number,target:T.Vector3,fold:number) {
    const r=size*(.015+.985*smooth(this.age,.015,.47));
    const sway=.35*sin(2.17*time)*(1-load)*(1-thrust);
    const yaw=this.yaw+sway;
    const lift=1-fold;
    this.forward.copy(forward).applyAxisAngle(up,yaw);
    this.sideways.set(cos(yaw),0,-sin(yaw));
    this.start.copy(last.shell.position);
    this.end.copy(this.start).addScaledVector(this.forward,r*(1.36+.15*cos(time*2.8)-.71*load));
    this.end.y+=r*lift*(1.15+.22*sin(time*3.1)+.84*load);
    this.end.lerp(target,thrust);
    this.p.copy(this.start);
    for(let i=0;i<5;i++){
      const u=(i+1)/5, bow=sin(PI*u);
      this.q.lerpVectors(this.start,this.end,u);
      // Arch backward and then fold over the venom sac. The curl unrolls
      // progressively towards the tip as the committed point is stabbed.
      this.q.addScaledVector(this.forward,r*bow*(.72+.35*load)*(1-thrust));
      this.q.addScaledVector(this.sideways,r*bow*.163*sin(time*3-u*4)*(1-thrust));
      this.q.y+=bow*r*lift*(.369+.61*u+.33*load-.35*thrust);
      span(this.parts[i],this.p,this.q,r*(1.13-.098*i),yaw);
      this.p.copy(this.q);
    }
    this.barb.position.copy(this.end);
    this.barb.scale.setScalar(r);
    this.barb.rotation.set((.35-.61*load+.206*thrust)*lift,yaw,.12*sin(time*4.1),"YXZ");
    this.barb.updateMatrix();
    this.tip.set(0,-.50,.958).applyMatrix4(this.barb.matrix);
  }
}
