import * as T from "three";
import { greatbow, type JackalMove } from "./bestiary";
import { jackalGesture } from "./jackalMotion";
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

// Two flexible stave sections and a constant-length half-string form each
// side. Shortening the tip-to-tip span produces the string's rearward travel.
const innerBend=(load:number)=>.045+.195*load;
const outerBend=(load:number)=>-.25+.45*load;
function staveTip(load:number,out:T.Vector3) {
  const a=innerBend(load), b=a+outerBend(load);
  return out.set(0,.77*Math.cos(a)-.30*Math.sin(a)+.65*Math.cos(b)-.07*Math.sin(b),
    .77*Math.sin(a)+.30*Math.cos(a)+.65*Math.sin(b)+.07*Math.cos(b));
}
const restTip=staveTip(0,vec());
const cordLengthSq=restTip.y**2+(.37-restTip.z)**2;
const stringDepth=(tip:T.Vector3)=>tip.z+Math.sqrt(Math.max(0,cordLengthSq-tip.y**2));
const fullDraw=stringDepth(staveTip(1,vec()));

const bowTemplates:{inner?:T.Mesh;outer?:T.Mesh;cord?:T.Mesh;grip?:T.Mesh}={};
export class JackalArcher {
  readonly bow=new T.Group();
  readonly hand=vec();
  readonly drawHand=vec();
  readonly drawElbow=vec();
  readonly nocked=greatArrowModel();
  readonly releaseTip=new T.Object3D();
  readonly fist=new T.Object3D();
  readonly stampingFoot=new T.Object3D();
  move?:JackalMove;
  aim?:T.Vector3;
  phase=0;
  gesture=jackalGesture(undefined,0);
  private readonly shoulder=vec();
  private readonly cheek=vec();
  private readonly axis=vec();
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

  pose(spine:T.Group,head:T.Group,leftShoulder:T.Group,time:number,stride:number,gait:number) {
    const t=this.phase, g=this.gesture, shooting=this.move==="bow";
    const ready=shooting ? ease(t,.045,.36)*(1-ease(t,.85,1)) : 0;
    const breath=Math.sin(time*2.05), carried=1-ready;
    this.root.worldToLocal(leftShoulder.getWorldPosition(this.shoulder));
    this.hand.copy(this.shoulder).add(this.scratch.set(-.16-.27*g.weight-.27*g.coil,
      -.69+.09*stride+.15*g.knee+.28*g.sweep,-.36+.31*stride+.32*g.sweep));
    const carryYaw=-.39+.095*stride-.21*g.coil+.35*g.sweep;
    this.bow.rotation.set(.16+.14*stride,carryYaw,-.84+.16*stride-.42*g.weight+.33*g.plant-.28*g.coil,"YXZ");
    if (shooting && this.aim) {
      // Fix the rear anchor at the cheek. The bow hand drives *away* from it
      // as the string hand draws back, so both shoulders work against the stave.
      this.cheek.set(.145,.11,-.18);
      this.root.worldToLocal(head.localToWorld(this.cheek));
      this.axis.copy(this.aim);
      this.root.worldToLocal(this.axis).sub(this.cheek);
      const distance=Math.hypot(this.axis.x,this.axis.z);
      const flightTime=arrowFlightTime(distance*this.root.scale.x);
      this.axis.y+=.5*arrowGravity*flightTime*flightTime/this.root.scale.x;
      this.axis.normalize();
      const yaw=Math.atan2(-this.axis.x,-this.axis.z), pitch=Math.asin(this.axis.y);
      const roll=-.12+.022*g.tremor+.115*g.follow;
      this.bow.rotation.set(T.MathUtils.lerp(this.bow.rotation.x,pitch,ready),
        T.MathUtils.lerp(carryYaw,yaw,ready),T.MathUtils.lerp(this.bow.rotation.z,roll,ready),"YXZ");
      this.scratch.copy(this.cheek).addScaledVector(this.axis,.74+(fullDraw-.74)*g.pull+.055*g.follow);
      this.scratch.x+=.013*g.tremor;
      this.scratch.sub(this.shoulder).clampLength(0,1.27).add(this.shoulder);
      this.hand.lerp(this.scratch,ready);
    }
    this.bow.position.copy(this.hand);
    const sinceRelease=(t-greatbow.release)*greatbow.duration;
    const vibration=shooting && sinceRelease>0 ? .10*Math.exp(-13*sinceRelease)*Math.sin(58*sinceRelease) : 0;
    const load=g.tension+vibration*.57;
    staveTip(load,this.tip);
    const nock=stringDepth(this.tip);
    for(let i=0;i<2;i++){
      this.limbs[i].rotation.x=innerBend(load);
      this.tips[i].rotation.x=outerBend(load);
      const tip=this.tip;
      tip.y=(i===0 ? -1 : 1)*Math.abs(tip.y);
      const delta=this.scratch.set(0,0,nock).sub(tip);
      const string=this.strings[i];
      string.position.copy(tip).addScaledVector(delta,.5);
      string.scale.y=delta.length();
      string.quaternion.setFromUnitVectors(up,delta.normalize());
    }
    const localLength=greatArrowLength/this.root.scale.x;
    this.nocked.position.set(.016,0,nock-localLength);
    this.nocked.visible=shooting && t>=.07 && t<greatbow.release;
    this.releaseTip.position.set(.016,0,fullDraw-localLength);
    // The fingers open at release; their momentum carries the hand past the
    // jaw while the string is already on its way back to the brace height.
    this.drawHand.set(.016+.17*g.follow,-.055*g.follow,(t<greatbow.release ? nock : fullDraw)+.24*g.follow);
    this.root.worldToLocal(this.bow.localToWorld(this.drawHand));
    if (!shooting || ready<1) {
      const idle=this.scratch.set(.48+.08*gait+.16*g.knee,-.09+.06*breath-.13*stride+.73*g.knee-.21*g.absorb,
        -.22-.44*stride-.22*g.knee+.32*g.absorb);
      this.root.worldToLocal(spine.localToWorld(idle));
      this.drawHand.lerp(idle,carried);
    }
    this.drawElbow.copy(this.drawHand).addScaledVector(this.axis,-.73);
    this.drawElbow.x+=.11;
    this.drawElbow.y+=.025;
  }
}

export const arrowGravity=6;
export const arrowFlightTime=(distance:number)=>Math.max(.50,distance/16);
export function pointArrow(mesh:T.Mesh,velocity:T.Vector3,scratch:T.Vector3) {
  mesh.quaternion.setFromUnitVectors(forward,scratch.copy(velocity).normalize());
}
