import * as T from "three";
import type { Figure } from "./figures";
import { BladeVolume } from "./swordHitbox";
import { beltHook, muzzle, wheellockModel } from "./wheellockModel";
import { PowderShot } from "./powderShot";

export const pistolStats={holdSeconds:2, holdTolerance:15*Math.PI/180,
  // Turning slower than this keeps the draw going, however far it goes. Gale
  // gloves need about three times the speed. The slack covers uneven samples.
  turnRate:Math.PI, turnSlack:9*Math.PI/180, aimSpeed:.25, recoverySeconds:1,
  // A swing waits out the recoil. From then on the sword hand is free, and the
  // other one hurries the pistol home.
  recoilSeconds:.2,
  // The hand finds the grip once the charge has gone on for this long, and the
  // lock is made ready this long before the draw.
  graspAfter:.2, graspSeconds:.26, releaseSeconds:.2, cockBefore:.22, coilSeconds:.3, hurry:1.8, handover:.28, range:16, speed:84, damage:2, hitWidthScale:2} as const;
type Block=(from:T.Vector3,to:T.Vector3,radius:number)=>number;
const ease=T.MathUtils.smootherstep;
const seatedAt=.76;
const drawnDepth=1.4;
// How far the wound up arm has pulled it off its hook, seen from there.
const coiled=new T.Vector3(0,.12,.10);
// The hand that takes hold tips it off his hip, so that the arm has room beside him.
const tipped=new T.Vector3(-.04,0,.08);
const offHook=(out:T.Vector3,{coil,tip}:{coil:number;tip:number})=>out.addScaledVector(coiled,coil).addScaledVector(tipped,tip);
const {cockBefore,coilSeconds}=pistolStats;

// A single camera-facing ribbon, brightest along the bore. Its soft edges
// spread slightly and fade before the end of the unobstructed shot.
function sightLine(){
  const sight=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:{span:{value:0}},transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`
      uniform float span;
      varying vec2 p;
      void main(){
        vec3 axis=(modelViewMatrix*vec4(0.,0.,-1.,0.)).xyz;
        vec4 eye=modelViewMatrix*vec4(0.,0.,0.,1.);
        float d=span*uv.x;
        eye.xyz+=axis*d;
        eye.xy+=normalize(vec2(-axis.y,axis.x)+vec2(.00001))*position.y*(.11+.012*d);
        p=vec2(uv.x,position.y);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying vec2 p;
      void main(){
        float x=abs(p.y);
        float shine=.08*(1.-smoothstep(0.,1.,x))+.09*(1.-smoothstep(0.,.21,x));
        float fade=smoothstep(0.,.025,p.x)*(1.-smoothstep(.62,1.,p.x));
        gl_FragColor=vec4(1.,.86,.59,shine*fade);
      }`
  }));
  sight.visible=false;
  sight.frustumCulled=false;
  return sight;
}

// Bosses have articulated hit regions instead of a single footprint.
// Sweep the bore down to the ground so the same shot can strike a low
// shell at close range. Keep the ends clipped to this step and tree cover.
export class PistolSweep extends BladeVolume {
  readonly bore=new T.Triangle();
  sweep(origin:T.Vector3,direction:T.Vector3,start:number,end:number){
    const {a,b,c}=this.bore;
    a.copy(origin).addScaledVector(direction,start);
    b.copy(origin).addScaledVector(direction,end);
    c.copy(b).y+=.01;
    this.sizeCorners(8);
    let i=0;
    const width=.21*pistolStats.hitWidthScale;
    for(const p of [a,b])for(const side of [-width,width]){
      const x=p.x+side*direction.z, z=p.z-side*direction.x;
      this.corners[i++].set(x,0,z);
      this.corners[i++].set(x,Math.max(1,p.y+width),z);
    }
    this.build();
    return this;
  }
}

// How far the pistol's draw has come. The rules keep these numbers.
export interface PistolDraw {
  readonly drawAt:number; readonly yaw:number; readonly released:boolean;
  readonly fired?:{readonly at:number;readonly yawOffset:number;readonly hurriedAt:number};
}
// How far the pistol is on its way back to the belt, in seconds of the unhurried motion.
export const stowAge=(now:number,at:number,hurriedAt:number)=>
  now-at+Math.max(0,now-hurriedAt)*(pistolStats.hurry-1);

// Whoever wears it: the skeleton of the rules, or the figure on the screen.
interface Frame { readonly matrixWorld:T.Matrix4; updateWorldMatrix(above:boolean,below:boolean):void }
export interface Wearer {
  readonly root:{readonly position:T.Vector3;readonly rotation:{readonly y:number}};
  readonly hip:Frame;
  readonly thigh:{readonly rotation:{readonly x:number;readonly z:number}};
  palm(out:T.Vector3):void;
}
// The hook on the belt, and the way of the lock from there into the hand and
// back. The rules fire along this bore, and the screen hangs the gun on it.
export class Holster{
  readonly mount=new T.Group();
  readonly socket=new T.Group();
  readonly pose={grip:new T.Vector3(),draw:0,reach:0,kick:0,free:0,lead:0,lower:0,cock:0,coil:0,tip:0,bold:0,sweep:0,knock:0,knockWay:1,slip:0,aim:0,seat:0,sightPitch:-.07,sightHeight:muzzle.z*drawnDepth+.035};
  private readonly turn=new T.Quaternion();
  private readonly barrelRotation=new T.Quaternion();
  private readonly palm=new T.Vector3();
  private readonly barrel=new T.Euler();
  // Hold the lock upright so the sights sit directly above the hand.
  private readonly upright=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI);
  private readonly ray={muzzle:new T.Vector3(),from:new T.Vector3(),end:new T.Vector3(),direction:new T.Vector3(),
    // Distances run from the shooter's body, not from the end of the barrel.
    limit:0,offset:0,span:0};

  constructor(private readonly body:Wearer,readonly gun:T.Object3D=new T.Group()){
    // It follows the hips without becoming part of the skeleton, and three.js
    // asks no more of a parent than this.
    this.mount.parent=body.hip as T.Object3D;
    this.mount.add(this.socket);
    this.socket.position.set(-.144,.106,-.176);
    this.socket.quaternion.setFromEuler(new T.Euler(0,-1.56,.12));
    this.socket.add(gun);
  }
  // The lock hangs from the belt. The thigh can lift it forward but the
  // leg swinging back cannot pull it through the tassets.
  private hang(){
    const {x,z}=this.body.thigh.rotation;
    this.mount.rotation.x=Math.max(-.035,x*.91);
    this.mount.rotation.z=Math.min(0,z)*.8;
  }
  rest(){
    this.hang();
    this.gun.position.setScalar(0);
    this.gun.quaternion.identity();
    this.gun.scale.setScalar(1);
  }
  // `grasp` is how far the hand has come to the grip before the draw begins.
  poseAt(now:number,draw:PistolDraw|undefined,grasp=0){
    this.hang();
    const held=ease(grasp,0,1);
    // In the larger way of drawing it, the hand has to be there first. It pulls
    // the gun partly out, and the arm is wound up for the draw.
    const {bold,sweep}=this.pose, there=bold ? ease(sweep,.9,1) : 1;
    this.pose.lower=this.pose.cock=this.pose.coil=this.pose.tip=0;
    if(!draw || !draw.fired && now<draw.drawAt){
      const {pose}=this, left=draw ? draw.drawAt-now : Infinity;
      pose.aim=this.body.root.rotation.y;
      pose.kick=pose.seat=pose.free=pose.reach=pose.lead=0;
      pose.draw=held;
      pose.lower=held;
      // The thumb pulls the lock down onto the wheel, and the gun gives a little.
      pose.cock=there*held*ease(cockBefore+.05-left,0,.05)*ease(left,.02,cockBefore);
      pose.coil=bold*there*held*ease(coilSeconds-left,0,.28);
      pose.tip=bold*held*ease(sweep,.92,1);
      this.socket.localToWorld(offHook(pose.grip.set(0,.030*pose.cock,-.012*pose.cock),pose));
      return pose;
    }
    const {pose}=this;
    this.socket.getWorldPosition(pose.grip);
    if(draw.fired){
      const {at,hurriedAt}=draw.fired, age=stowAge(now,at,hurriedAt);
      // Follow the hips during recovery, even when turning away from the shot.
      // Clear the hook, drop the stock onto it, then let go and regrip the sword.
      pose.aim=this.body.root.rotation.y;
      pose.free=ease(now-hurriedAt,0,pistolStats.handover);
      pose.kick=ease(age,0,.045)*(1-ease(age,.045,.2));
      pose.reach=1-ease(age,.14,.56);
      // The rest of the body lets go at its own pace, from wherever it was.
      pose.lead=(1-ease(stowAge(Math.min(now,hurriedAt),at,hurriedAt),.14,.56))*(1-pose.free);
      pose.seat=ease(age,.21,.53)*(1-ease(age,.57,seatedAt));
      this.socket.localToWorld(pose.grip.set(0,.115*pose.seat,.085*pose.seat));
      pose.draw=Math.max(held,1-ease(age,.80,pistolStats.recoverySeconds));
      return pose;
    }
    const t=now-draw.drawAt;
    pose.aim=draw.yaw;
    pose.kick=pose.seat=pose.free=0;
    pose.draw=Math.max(held,ease(t,0,.15));
    pose.lower=held;
    pose.reach=pose.lead=ease(t,.14,.39);
    if(bold){
      pose.coil=there*held*(1-pose.reach);
      pose.tip=pose.coil;
      this.socket.localToWorld(offHook(pose.grip.set(0,0,0),pose));
    }
    return pose;
  }
  private readonly from=new T.Vector3();
  // Put the gun in the posed hand. True once the bore is level.
  carry(now:number,draw:PistolDraw){
    const {reach,kick,seat,sightPitch}=this.pose, {gun,socket}=this;
    this.body.palm(this.palm);
    const lift=draw.fired ? 1-ease(stowAge(now,draw.fired.at,draw.fired.hurriedAt),.66,seatedAt) : ease(reach,0,.23);
    socket.worldToLocal(gun.position.copy(this.palm)).lerp(offHook(this.from.set(0,0,0),this.pose),1-lift);
    // Scale about the palm, only after the weapon clears the belt. The
    // muzzle transform below also carries the flash and smoke out with it.
    const raised=ease(reach,.06,.85);
    gun.scale.set(1+.46*raised,1+.30*raised,1+(drawnDepth-1)*raised);
    const yaw=draw.fired ? this.body.root.rotation.y+draw.fired.yawOffset : draw.yaw;
    this.barrelRotation.setFromEuler(this.barrel.set(Math.PI/2+sightPitch+.39*kick,yaw,0,"YXZ")).multiply(this.upright);
    socket.getWorldQuaternion(this.turn).invert().multiply(this.barrelRotation);
    gun.quaternion.identity().slerp(this.turn,reach);
    if(seat)gun.rotateX(-.21*seat);
    return !draw.fired && reach>=1;
  }
  // Share a single ray between the preview, tracer and swept hit test.
  // Check for cover all the way back to the shooter, even inside the barrel.
  bore(yaw:number,block:Block){
    const {ray}=this, {direction,from,end}=ray, p=this.body.root.position;
    this.gun.localToWorld(ray.muzzle.copy(muzzle));
    direction.set(-Math.sin(yaw),Math.tan(this.pose.sightPitch),-Math.cos(yaw));
    ray.offset=Math.max(0,(ray.muzzle.x-p.x)*direction.x+(ray.muzzle.z-p.z)*direction.z);
    from.copy(ray.muzzle).addScaledVector(direction,-ray.offset);
    end.copy(ray.muzzle).addScaledVector(direction,pistolStats.range);
    ray.limit=Math.min(1,block(from,end,.045))*(pistolStats.range+ray.offset);
    ray.span=Math.max(0,ray.limit-ray.offset);
    return ray;
  }
}

// The gun on the belt or in the hand, its sight, and the smoke of a shot.
export class Wheellock{
  private readonly gun=wheellockModel();
  private readonly hook=beltHook();
  private readonly holster:Holster;
  readonly effects=new PowderShot(pistolStats.speed,pistolStats.range);
  readonly sight=sightLine();
  // Where it last was in the hand.
  private readonly held=new T.Object3D();
  // Where a new pistol is hung when it is taken from the cloth.
  get socket(){return this.holster.socket;}

  constructor(hero:Figure){
    this.holster=new Holster({root:hero.root,hip:hero.bones[0].node,thigh:hero.root.getObjectByName("thigh-left")!,
      palm:out=>hero.supportPalm(out)},this.gun);
    hero.bones[0].node.add(this.holster.mount,this.hook);
    this.reset();
  }
  equip(){this.gun.visible=this.hook.visible=true;}
  reset(){
    this.holster.rest();
    this.gun.visible=this.hook.visible=this.sight.visible=this.effects.root.visible=false;
  }
  // Called once the hero has the pose of this moment.
  // `jolt` is what a blow or a slip of the hand did to it.
  show(now:number,draw:PistolDraw|undefined,block:Block,grasp=0,jolt?:{knockedAt:number;knockOut:number;slip:number;sweep:number}){
    this.holster.pose.bold=Number(!!jolt);
    this.holster.pose.sweep=jolt?.sweep ?? 0;
    this.sight.visible=false;
    if(!this.gun.visible)return;
    if(!draw || now<draw.drawAt){
      this.holster.rest();
      const pose=this.holster.poseAt(now,draw,grasp), {cock}=pose;
      offHook(this.gun.position.set(0,.030*cock,-.012*cock),pose);
      this.gun.rotation.x=-.10*cock;
      if(jolt)this.dangle(now,jolt);
    }else{
      const {sightPitch}=this.holster.poseAt(now,draw,grasp);
      const level=this.holster.carry(now,draw);
      this.held.position.copy(this.gun.position);
      this.held.quaternion.copy(this.gun.quaternion);
      this.held.scale.copy(this.gun.scale);
      if(level && !draw.released){
        const {muzzle:from,direction,span}=this.holster.bore(draw.yaw,block);
        this.sight.position.copy(from);
        this.sight.rotation.set(sightPitch,draw.yaw,0,"YXZ");
        this.sight.material.uniforms.span.value=span*direction.length();
        this.sight.visible=span>0;
      }
    }
  }
  // Out of the hand it falls back to its hook, and swings there until it hangs still.
  private dangle(now:number,{knockedAt,knockOut,slip}:{knockedAt:number;knockOut:number;slip:number}){
    const {gun,held}=this, age=now-knockedAt;
    if(age>=0 && age<1.4){
      const swing=Math.exp(-3.2*age)*ease(age,0,.06);
      gun.rotation.x+=1.15*swing*Math.sin(15*age);
      gun.rotation.z+=.75*swing*Math.sin(11*age);
      const left=knockOut*(1-ease(age,0,.24));
      if(left){
        gun.position.lerp(held.position,left);
        gun.quaternion.slerp(held.quaternion,left);
        gun.scale.lerp(held.scale,left);
      }
    }
    gun.rotation.z+=.22*slip*Math.sin(34*now);
  }
  fire(at:number,from:T.Vector3,direction:T.Vector3,span:number){this.effects.start(at,from,direction,span);}
  update(now:number){if(this.effects.root.visible)this.effects.update(now);}
}
