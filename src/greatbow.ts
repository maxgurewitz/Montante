import * as T from "three";
import { greatbow, type JackalMove } from "./bestiary";
import { cloud, type Splat } from "./splats";

const vec = (x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const up=vec(0,1,0), forward=vec(0,0,-1);
const ease=T.MathUtils.smootherstep;
export const greatArrowLength=2.16;

function strut(a:T.Vector3,b:T.Vector3,width:number,depth:number,color:number,metal=0):Splat {
  const axis=b.clone().sub(a);
  return {p:a.clone().lerp(b,.5).toArray(),s:[width,axis.length()*.57,depth],c:color,
    q:new T.Quaternion().setFromUnitVectors(up,axis.normalize()),m:metal,rough:metal ? .38 : .72};
}

let arrowTemplate:T.Mesh | undefined;
export function greatArrowModel() {
  if (!arrowTemplate) {
    // The model origin is the broadhead's point, which also drives collision.
    const pieces:Splat[]=[];
    const segment=(greatArrowLength-.24)/9;
    for (let i=0;i<9;i++)
      pieces.push(strut(vec(0,0,.20+i*segment),vec(0,0,.20+(i+1)*segment),.028,.028,i%3===0?0x836346:0x62452d));
    for (let j=0;j<15;j++) {
      const t=j/14, width=(.012+.092*Math.sin(t*1.7))*(t>.85 ? .62 : 1);
      pieces.push({p:[0,0,.012+.26*t],s:[width,.027,.028],c:j%4===0?0xd6b992:0xa88b69,m:.82});
    }
    for(let i=0;i<8;i++) pieces.push({p:[0,0,.279+i*.012],s:[.038,.038,.012],c:i%2 ? 0x664028:0xa58a59});
    for(let i=0;i<3;i++){
      const a=i*2*Math.PI/3, radial=vec(Math.cos(a),Math.sin(a),0);
      for(let j=0;j<13;j++){
        const t=j/12, spread=.028+.078*Math.sin(t*1.66);
        pieces.push(strut(vec(0,0,greatArrowLength-.45+.31*t),radial.clone().multiplyScalar(spread).add(vec(0,0,greatArrowLength-.38+.32*t)),.015,.011,j%4===0?0x6d4830:0xd9bb88));
      }
    }
    pieces.push({p:[0,0,greatArrowLength-.04],s:[.027,.027,.04],c:0xe1d0b2});
    arrowTemplate=cloud(pieces);
    arrowTemplate.name="Reed greatarrow";
  }
  return arrowTemplate.clone();
}

function limb(outer:boolean) {
  const pieces:Splat[]=[];
  const at=(t:number)=>outer ? vec(0,t*.65,.27*t-.20*t*t) : vec(0,.77*t,.30*t*t);
  for(let i=0;i<20;i++){
    const t=i/20, end=at((i+1)/20);
    const width=outer ? .052-.031*t : .073-.018*t;
    pieces.push(strut(at(t),end,width,width*.70,0x614027));
    const horn=vec(0,0,-width*.51);
    pieces.push(strut(at(t).add(horn),end.clone().add(horn),width*.75,width*.25,0x292624));
    if(i%7<2 || (outer && i>=17))
      pieces.push(strut(at(t),end,width*1.07,width*.80,0xc2924f,.65));
  }
  return cloud(pieces);
}

const bowTemplates:{inner?:T.Mesh;outer?:T.Mesh;cord?:T.Mesh;grip?:T.Mesh}={};
export class JackalArcher {
  readonly bow=new T.Group();
  readonly hand=vec();
  readonly drawHand=vec();
  readonly nocked=greatArrowModel();
  readonly releaseTip=new T.Object3D();
  readonly fist=new T.Object3D();
  readonly stampingFoot=new T.Object3D();
  move?:JackalMove;
  aim?:T.Vector3;
  phase=0;
  private readonly limbs:T.Group[]=[];
  private readonly tips:T.Group[]=[];
  private readonly strings:T.Mesh[]=[];
  private readonly scratch=vec();
  private readonly tip=vec();
  constructor(private readonly root:T.Group) {
    bowTemplates.inner??=limb(false); bowTemplates.outer??=limb(true);
    bowTemplates.cord??=cloud([{p:[0,0,0],s:[.012,.52,.012],c:0xd5bd8f}]);
    bowTemplates.grip??=cloud(Array.from({length:15},(_,i)=>({p:[0,(i-7)*.019,0],s:[.078,.023,.064],c:i%3===0?0xa77c45:0x3e2a24})));
    this.bow.add(bowTemplates.grip.clone(),this.nocked,this.releaseTip);
    this.nocked.scale.setScalar(1/root.scale.x);
    for (const sign of [-1,1]) {
      const mount=new T.Group(),inner=new T.Group(),outer=new T.Group();
      mount.rotation.z=sign<0 ? Math.PI : 0;
      outer.position.set(0,.77,.30);
      inner.add(bowTemplates.inner.clone(),outer);
      outer.add(bowTemplates.outer.clone());
      mount.add(inner);this.bow.add(mount);
      const cord=bowTemplates.cord.clone();this.bow.add(cord);
      this.limbs.push(inner);this.tips.push(outer);this.strings.push(cord);
    }
    root.add(this.bow);
  }

  pose(spine:T.Group,leftShoulder:T.Group, time:number) {
    const t=this.phase, shooting=this.move==="bow";
    const ready=shooting ? ease(t,0,.26)*(1-ease(t,.84,1)) : 0;
    const draw=shooting ? ease(t,.19,.68)*(1-ease(t,greatbow.release,greatbow.release+.032)) : 0;
    const after=shooting ? ease(t,greatbow.release,.82)*(1-ease(t,.85,1)) : 0;
    const brace=this.move==="backhand" || this.move==="stomp" ? Math.sin(Math.PI*t) : 0;
    // Position the grip within reach of the socket as the rib cage turns.
    this.root.worldToLocal(leftShoulder.getWorldPosition(this.hand));
    this.hand.add(this.scratch.set(-.13-.18*brace,-.76+.77*ready,-.29-.75*ready+.15*brace));
    this.bow.position.copy(this.hand);
    this.bow.rotation.set(.16*(1-ready),-.30*(1-ready),-.77+.63*ready-.23*brace,"YXZ");
    if (shooting && this.aim) {
      const target=this.root.worldToLocal(this.scratch.copy(this.aim)).sub(this.hand);
      const distance=Math.hypot(target.x,target.z);
      const flightTime=arrowFlightTime(distance*this.root.scale.x);
      const rise=target.y+.5*arrowGravity*flightTime*flightTime/this.root.scale.x;
      this.bow.rotation.y=T.MathUtils.lerp(-.30,Math.atan2(-target.x,-target.z),ready);
      this.bow.rotation.x=T.MathUtils.lerp(.16,Math.atan2(rise,distance),ready);
    }
    const nock=.37+.79*draw;
    for(let i=0;i<2;i++){
      this.limbs[i].rotation.x=.06+.18*draw;
      this.tips[i].rotation.x=-.26+.51*draw;
      const tip=this.bow.worldToLocal(this.tips[i].localToWorld(this.tip.set(0,.65,.07)));
      const delta=this.scratch.set(0,0,nock).sub(tip);
      const string=this.strings[i];
      string.position.copy(tip).addScaledVector(delta,.5);
      string.scale.y=delta.length();
      string.quaternion.setFromUnitVectors(up,delta.normalize());
    }
    const localLength=greatArrowLength/this.root.scale.x;
    this.nocked.position.set(.016,0,nock-localLength);
    this.nocked.visible=shooting && t>=.07 && t<greatbow.release;
    this.releaseTip.position.set(.016,0,1.16-localLength);
    this.drawHand.set(.016,0,nock+.19*after);
    this.root.worldToLocal(this.bow.localToWorld(this.drawHand));
    if (!shooting || ready<1) {
      const idle=this.scratch.set(.41,.18+.07*Math.sin(time*3),-.20);
      this.root.worldToLocal(spine.localToWorld(idle));
      this.drawHand.lerp(idle,1-ready);
    }
  }
}

export const arrowGravity=6;
export const arrowFlightTime=(distance:number)=>Math.max(.50,distance/16);
export function pointArrow(mesh:T.Mesh,velocity:T.Vector3,scratch:T.Vector3) {
  mesh.quaternion.setFromUnitVectors(forward,scratch.copy(velocity).normalize());
}
