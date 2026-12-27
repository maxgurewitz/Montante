import * as T from "three";
import { greatbow, type JackalMove } from "./bestiary";
import { gestureNames, jackalGesture } from "./jackalMotion";
import { jackalWrist } from "./jackalAnatomy";
import type { LeapArc } from "./leapArc";
import { ArcherBow } from "./rules/schema";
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
export function greatArrowModel(visibility?: T.IUniform<number>) {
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
    const material=arrowTemplate.material as T.ShaderMaterial;
    material.defines.GREATARROW=1;
    material.uniforms.arrowVisibility={value:1};
  }
  const arrow=arrowTemplate.clone();
  const material=arrow.material as T.ShaderMaterial;
  arrow.onBeforeRender=()=>{
    material.uniforms.arrowVisibility.value=visibility?.value ?? 1;
    material.uniformsNeedUpdate=true;
  };
  return arrow;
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
const cordLengthSq=restTip.y*restTip.y+(.37-restTip.z)*(.37-restTip.z);
const stringDepth=(tip:T.Vector3)=>tip.z+Math.sqrt(Math.max(0,cordLengthSq-tip.y*tip.y));
const fullDraw=stringDepth(staveTip(1,vec()));

const bowTemplates:{inner?:T.Mesh;outer?:T.Mesh;cord?:T.Mesh;grip?:T.Mesh}={};
const inverse=new T.Matrix4();
const strained=gestureNames.indexOf("set");
// During the draw the hands belong to the head, and otherwise to the chest.
const followsHead=(move:JackalMove|undefined,phase:number)=>move==="bow" && phase>=.25 && phase<greatbow.release+.08;

export class JackalArcher {
  // What this archer remembers from one pose to the next. The rules put a row
  // of the game here, so one skeleton can stand in for any jackal.
  held=new ArcherBow();
  readonly bow=new T.Group();
  readonly hand=vec();
  readonly drawHand=vec();
  readonly drawElbow=vec();
  readonly nocked:T.Object3D;
  readonly releaseTip=new T.Object3D();
  readonly fist=new T.Object3D();
  readonly gripContact=new T.Object3D();
  readonly wristAngles=new T.Euler();
  readonly wristFrame=new T.Quaternion();
  readonly parentFrame=new T.Quaternion();
  readonly wristOffset=vec();
  readonly palmAxis=vec();
  readonly foreAxis=vec();
  readonly wristCorrection=new T.Quaternion();
  readonly stampingFoot=new T.Object3D();
  move?:JackalMove;
  aim?:T.Vector3;
  gesture=jackalGesture(undefined,0);
  private readonly headFrame=new T.Matrix4();
  private readonly chestFrame=new T.Matrix4();
  private readonly poseDelta=new T.Matrix4();
  private readonly poseRotation=new T.Quaternion();
  private exitWeight=0;
  private readonly shoulder=vec();
  private readonly gripToWrist=vec(...jackalWrist(-1));
  private readonly cheek=vec();
  private readonly axis=vec();
  private readonly limbs:T.Group[]=[];
  private readonly tips:T.Group[]=[];
  private readonly strings:T.Object3D[]=[];
  private readonly scratch=vec();
  private readonly tip=vec();
  private readonly carryOffset=vec();
  constructor(private readonly root:T.Group,private readonly armReach:number,bare=false) {
    this.nocked=bare ? new T.Object3D() : greatArrowModel();
    if(!bare){
      bowTemplates.inner??=limb(false); bowTemplates.outer??=limb(true);
      bowTemplates.cord??=cloud([{p:[0,0,0],s:[.012,.52,.012],c:0xd5bd8f}]);
      bowTemplates.grip??=cloud(Array.from({length:15},(_,i)=>({p:[0,(i-7)*.019,0],s:[.078,.023,.064],c:i%3===0?0xa77c45:0x3e2a24})));
      this.bow.add(bowTemplates.grip.clone());
    }
    this.bow.add(this.nocked,this.releaseTip);
    this.nocked.scale.setScalar(1/root.scale.x);
    for (const sign of [-1,1]) {
      const mount=new T.Group(),inner=new T.Group(),outer=new T.Group();
      mount.rotation.z=sign<0 ? Math.PI : 0;
      outer.position.set(0,.77,.30);
      inner.add(outer);
      const cord=bare ? new T.Object3D() : bowTemplates.cord!.clone();
      if(!bare){inner.add(bowTemplates.inner!.clone());outer.add(bowTemplates.outer!.clone());}
      mount.add(inner);this.bow.add(mount,cord);
      this.limbs.push(inner);this.tips.push(outer);this.strings.push(cord);
    }
    root.add(this.bow);
  }

  // Everything of the bow that a pose can move.
  get joints() { return [this.bow,this.nocked,...this.limbs,...this.tips,...this.strings]; }

  // How far into a move the body is, while it still eases out of the last one.
  private strain(move:JackalMove|undefined,phase:number,time:number) {
    const gesture=jackalGesture(move,phase), {interrupted}=this.held;
    this.exitWeight=interrupted ? 1-ease(time-interrupted.at,0,.18) : 0;
    // Carry the cancelled pose into recoil or a new windup before solving
    // hands and feet, so a hit can interrupt without teleporting the stave.
    if(interrupted && this.exitWeight>0)for(let i=0;i<gestureNames.length;i++){
      const name=gestureNames[i];
      gesture[name]=T.MathUtils.lerp(gesture[name],interrupted.gesture[i],this.exitWeight);
    }
    return gesture;
  }
  // The gesture behind a pose that was struck elsewhere, from its row.
  recall(held:ArcherBow,at:number) {
    const own=this.held;
    this.held=held;
    this.gesture=this.strain(held.lastMove,held.phase,at);
    this.held=own;
  }
  // `last` is when the pose before this one was struck.
  beginPose(time:number,phase:number,last:number) {
    const held=this.held, {lastMove}=held;
    if(lastMove && lastMove!==this.move && held.phase>0 && held.phase<.975){
      const given=this.strain(lastMove,held.phase,last);
      held.interrupted={at:time,gesture:gestureNames.map(name=>given[name]),grip:held.hand,draw:held.drawHand,
        rotation:held.turn,head:followsHead(lastMove,held.phase)} as NonNullable<ArcherBow["interrupted"]>;
      held.interrupted!.from.copy(held.frame.get(inverse).invert());
    }
    held.lastMove=this.move;
    held.phase=phase;
    this.gesture=this.strain(this.move,phase,time);
    if(this.exitWeight===0)held.interrupted=undefined;
  }

  pose(spine:T.Group,head:T.Group,leftShoulder:T.Group,time:number,stride:number,gait:number,last:number) {
    const held=this.held, {interrupted}=held;
    const t=held.phase, g=this.gesture, shooting=this.move==="bow";
    const ready=shooting ? ease(t,.045,.36)*(1-ease(t,.85,1)) : 0;
    const breath=Math.sin(time*2.05), carried=1-ready;
    this.root.worldToLocal(leftShoulder.getWorldPosition(this.shoulder));
    const rootInverse=this.poseDelta.copy(this.root.matrixWorld).invert();
    head.updateWorldMatrix(true,false);
    this.headFrame.multiplyMatrices(rootInverse,head.matrixWorld);
    this.chestFrame.multiplyMatrices(rootInverse,spine.matrixWorld);
    this.hand.copy(this.shoulder).add(this.scratch.set(-.28-.18*g.weight-.24*g.coil,
      -.637+.273*gait+.122*stride-.094*g.drawLoad+.29*g.knee+.34*g.plant-.09*g.absorb+.30*g.sweep,
      -.44+.365*stride+.10*g.sweep+.12*g.stompTravel));
    this.hand.x=Math.min(this.hand.x,-.88-.29*gait-.14*g.sweep-.25*g.plant);
    // Let the hanging stave lag the shoulder in world space. A planted bow
    // hand takes over from this spring as the string comes under tension.
    const target=this.root.localToWorld(this.scratch.copy(this.hand));
    const dt=time-last, {carriedGrip,carryVelocity}=held;
    if(!(dt>=0 && dt<.25) || target.distanceToSquared(carriedGrip)>4){
      carriedGrip.copy(target);carryVelocity.set(0,0,0);
    }else{
      const rate=15, decay=Math.exp(-rate*dt);
      this.carryOffset.subVectors(carriedGrip,target);
      carryVelocity.addScaledVector(this.carryOffset,rate);
      carriedGrip.copy(target).addScaledVector(this.carryOffset,decay).addScaledVector(carryVelocity,dt*decay);
      carryVelocity.multiplyScalar((1-rate*dt)*decay).addScaledVector(this.carryOffset,-rate*decay);
    }
    this.carryOffset.copy(carriedGrip);
    this.root.worldToLocal(this.carryOffset).sub(this.hand).clampLength(0,.19);
    this.hand.add(this.carryOffset);
    // Carry the stave outside the left shoulder and cant the lower limb
    // away from the leading knee while the gripping elbow swings.
    const carryYaw=1.05+.08*stride+.35*this.carryOffset.x-.07*g.coil+.08*g.sweep;
    this.bow.rotation.set(-.12+.08*stride+.48*this.carryOffset.z,carryYaw,
      -.68-.125*gait+.112*stride+this.carryOffset.y+.08*g.weight-.09*g.plant+.07*g.coil,"YXZ");
    if (shooting && this.aim) {
      // Fix the rear anchor at the cheek. The bow hand drives *away* from it
      // as the string hand draws back, so both shoulders work against the stave.
      this.cheek.set(.46,.045,-.24);
      this.root.worldToLocal(head.localToWorld(this.cheek));
      this.axis.copy(this.aim);
      this.root.worldToLocal(this.axis).sub(this.cheek);
      const distance=Math.hypot(this.axis.x,this.axis.z);
      const flightTime=arrowFlightTime(distance*this.root.scale.x);
      this.axis.y+=.5*arrowGravity*flightTime*flightTime/this.root.scale.x;
      this.axis.normalize();
      const yaw=Math.atan2(-this.axis.x,-this.axis.z), pitch=Math.asin(this.axis.y);
      const roll=-.14-.26*g.drawLoad+.16*g.heave+.06*g.press+.03*g.tremor+.18*g.follow-.18*g.slump;
      this.bow.rotation.set(T.MathUtils.lerp(this.bow.rotation.x,pitch,ready),
        T.MathUtils.lerp(carryYaw,yaw,ready),T.MathUtils.lerp(this.bow.rotation.z,roll,ready),"YXZ");
      const fromShoulder=this.scratch.subVectors(this.cheek,this.shoulder);
      const along=fromShoulder.dot(this.axis), crossSq=Math.max(0,fromShoulder.lengthSq()-along*along);
      const reach=Math.sqrt(Math.max(0,this.armReach*this.armReach-crossSq))-along;
      this.scratch.copy(this.cheek).addScaledVector(this.axis,Math.min(reach,.74+(fullDraw-.74)*g.pull+.055*g.follow));
      this.scratch.x+=.013*g.tremor;
      this.hand.lerp(this.scratch,ready);
      const liftArc=Math.sin(Math.PI*ready);
      this.hand.z-=(t>greatbow.release ? 1.13 : .99)*liftArc;
      this.hand.x-=.39*liftArc;
    }
    if(interrupted){
      // A hit moves the head and shoulders while the bow is being lowered.
      // Keep the outgoing contact in its moving frame through that recoil.
      const saved=interrupted;
      this.poseDelta.multiplyMatrices(saved.head ? this.headFrame : this.chestFrame,saved.from.get(inverse));
      this.hand.lerp(this.scratch.copy(saved.grip).applyMatrix4(this.poseDelta),this.exitWeight);
      const arc=Math.sqrt(saved.gesture[strained])*Math.sin(Math.PI*this.exitWeight);
      this.hand.z-=.93*arc;
      this.hand.x-=.43*arc;
      this.hand.y+=.12*arc;
      this.poseRotation.copy(saved.rotation);
      if(saved.head)this.poseRotation.premultiply(this.parentFrame.setFromRotationMatrix(this.poseDelta));
      this.bow.quaternion.slerp(this.poseRotation,this.exitWeight);
    }
    // If the torso buckles during a low recovery, lift the carrying
    // wrist just enough to clear the lower limb before fitting both arms.
    if(!shooting){
      const toe=staveTip(g.tension,this.scratch);
      toe.y=-toe.y;
      this.hand.y=Math.max(this.hand.y,.057-toe.applyQuaternion(this.bow.quaternion).y);
    }
    // Fit the entire bow to the reachable wrist before deriving either string
    // endpoint, the arrow or the drawing hand from the grip transform.
    const offset=this.scratch.copy(this.gripToWrist).applyQuaternion(this.bow.quaternion);
    this.hand.add(offset).sub(this.shoulder).clampLength(0,this.armReach-.001).add(this.shoulder).sub(offset);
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
    const loose=shooting && t>=greatbow.release;
    this.drawHand.set(.016+.29*g.follow,-.04*g.follow,loose ? fullDraw+.32*g.follow : nock);
    this.root.worldToLocal(this.bow.localToWorld(this.drawHand));
    if(loose){
      // Once the string is loose the hand follows the jaw, independently of
      // the lowering bow. Lead out past the cheek before opening the fingers.
      this.scratch.copy(this.cheek).addScaledVector(this.axis,-.27*g.follow);
      this.scratch.x+=.045+.25*g.follow+.30*g.bowSettle;
      this.scratch.y-=.07*g.follow+.33*g.bowSettle;
      this.drawHand.lerp(this.scratch,ease(t,greatbow.release+.045,.875));
    }
    if (!shooting || ready<1) {
      const idle=this.scratch.set(.68+.065*gait+.16*g.knee,-.163+.059*breath-.21*stride+.65*g.knee+.28*g.rear-.24*g.absorb+.057*gait,
        -.44-.64*stride-.21*g.knee+.39*g.absorb);
      this.root.worldToLocal(spine.localToWorld(idle));
      idle.x=Math.max(idle.x,.76+.075*gait);
      this.drawHand.lerp(idle,carried);
      if(shooting){
        const arc=Math.sin(Math.PI*ready);
        this.drawHand.x+=.25*arc;
        if(t<greatbow.release)this.drawHand.z-=.40*arc;
      }
    }
    if(this.move==="backhand"){
      const angle=-1.24+2.72*g.sweepThrough, radius=.81+.48*g.sweep;
      this.drawHand.lerp(this.scratch.set(radius*Math.sin(angle),1.03+.51*g.coil+.14*Math.cos(angle)+.12*g.sweepThrough-.13*g.trail,
        -.48-radius*Math.cos(angle)),g.slapWeight);
      this.drawHand.z-=.14*Math.sin(Math.PI*g.slapWeight);
    }
    if(interrupted){
      this.drawHand.lerp(this.scratch.copy(interrupted.draw).applyMatrix4(this.poseDelta),this.exitWeight);
      const swingOut=Math.sin(Math.PI*this.exitWeight);
      this.drawHand.x+=.51*interrupted.gesture[strained]*swingOut;
      this.drawHand.y+=.19*swingOut;
    }
    this.drawElbow.copy(this.drawHand).addScaledVector(this.axis,-.73);
    this.drawElbow.x+=.11;
    this.drawElbow.y+=.025;
    held.hand.copy(this.hand);
    held.drawHand.copy(this.drawHand);
    held.turn.copy(this.bow.quaternion);
    held.frame.copy(followsHead(this.move,t) ? this.headFrame : this.chestFrame);
  }
}

// Scale flight time and gravity together so slowing the arrow preserves its arc.
const arrowFlightRate = .8 * .7;
export const arrowGravity = 24 * arrowFlightRate * arrowFlightRate;
export const arrowFlightTime = (distance:number) => Math.max(.25,distance/32) / arrowFlightRate;

export function trackGreatarrow(out:T.Vector3, from:T.Vector3, player:T.Vector3, motion:T.Vector2,
  phase:number, lead:number, arc?:LeapArc) {
  const weight=lead*T.MathUtils.smootherstep(phase,0,greatbow.aimLock);
  out.copy(player);
  let horizon=0;
  // Flight time depends on the distance to the led point, including when
  // the fighter is running towards or away from the archer.
  for(let i=0;i<4;i++){
    horizon=arrowFlightTime(Math.hypot(out.x-from.x,out.z-from.z));
    out.x=player.x+motion.x*weight*horizon;
    out.z=player.z+motion.y*weight*horizon;
  }
  if(arc && arc.height>0)out.y+=(arc.heightAfter(horizon)-arc.height)*weight;
}
export function pointArrow(turn:T.Quaternion,velocity:T.Vector3,scratch:T.Vector3) {
  turn.setFromUnitVectors(forward,scratch.copy(velocity).normalize());
}
