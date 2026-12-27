import * as T from "three";
import type { Figure } from "./figures";
import type { Chimera } from "./chimera";
import type { CentipedeBoss } from "./centipede";
import { BladeVolume } from "./swordHitbox";
import { bestiary } from "./bestiary";
import { beltHook, muzzle, wheellockModel } from "./wheellockModel";
import { PowderShot } from "./powderShot";

export const pistolStats={holdSeconds:2, holdTolerance:15*Math.PI/180, aimSpeed:.25, recoverySeconds:1, range:16, speed:84, damage:2, hitWidthScale:2} as const;
const minHoldDot=Math.cos(pistolStats.holdTolerance);
type Target={fig:{root:T.Object3D; form:number}};
type Block=(from:T.Vector3,to:T.Vector3,radius:number)=>number;
const ease=T.MathUtils.smootherstep;
const seatedAt=.76;
const drawnDepth=1.4;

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
class PistolSweep extends BladeVolume {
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

// The shot passes through each footprint once. Sweep the full step in
// the ground plane so small enemies and dropped frames don't create gaps.
export class PistolRound<E extends Target>{
  private readonly hit=new Set<E>();
  private start=0;
  private sweep?:PistolSweep;
  private hitChimera=false;
  distance=0;
  constructor(readonly origin:T.Vector3,readonly direction:T.Vector3,readonly limit:number,readonly strike:number,private readonly muzzleDistance=0){}
  advance(dt:number,enemies:readonly E[],impact:(e:E,round:PistolRound<E>,point:T.Vector3)=>void){
    const start=this.start=this.distance;
    // Include the span of the outstretched arm on the first step so a
    // point-blank enemy between the shooter and the muzzle can still be hit.
    this.distance=Math.min(this.limit,Math.max(start,this.muzzleDistance)+dt*pistolStats.speed);
    const {x,z}=this.direction;
    for(const enemy of [...enemies]){
      if(this.hit.has(enemy))continue;
      const p=enemy.fig.root.position, dx=p.x-this.origin.x, dz=p.z-this.origin.z;
      const along=dx*x+dz*z;
      if(along<0 || along>this.limit)continue;
      const t=T.MathUtils.clamp(along,start,this.distance);
      // Widen only across the shot so the ball still reaches each target on time.
      const across=dx*z-dz*x;
      if(Math.hypot(across/pistolStats.hitWidthScale,along-t)>.21+.34*bestiary[enemy.fig.form].size)continue;
      this.hit.add(enemy);
      impact(enemy,this,this.origin.clone().addScaledVector(this.direction,t));
    }
    return this.distance<this.limit;
  }
  private bossSweep(){
    return (this.sweep??=new PistolSweep()).sweep(this.origin,this.direction,this.start,this.distance);
  }
  chimeraContact(actor:Chimera){
    if(this.hitChimera || actor.dead || this.distance<=this.start)return;
    const volume=this.bossSweep();
    const [hit]=actor.contacts(volume.bore,volume.bore,false,new Set(),()=>true,volume);
    if(hit)this.hitChimera=true;
    return hit;
  }
  centipedeContacts(actor:CentipedeBoss){
    if(actor.dead || this.distance<=this.start)return [];
    // Each crawler struck by the ball passes its strike ID to both halves.
    return actor.bladeContacts(this.bossSweep(),this.strike,()=>true);
  }
}

export class Wheellock<E extends Target>{
  private readonly gun=wheellockModel();
  private readonly hook=beltHook();
  private readonly thigh:T.Object3D;
  private readonly mount=new T.Group();
  readonly socket=new T.Group();
  readonly effects=new PowderShot(pistolStats.speed);
  readonly sight=sightLine();
  // Tells a partner's game about each shot.
  onShot?:(origin:T.Vector3,direction:T.Vector3,span:number)=>void;
  readonly pose={grip:new T.Vector3(),draw:0,reach:0,kick:0,aim:0,seat:0,sightPitch:0,sightHeight:muzzle.z*drawnDepth+.035};
  private readonly rest=new T.Quaternion().setFromEuler(new T.Euler(0,-1.56,.12));
  private readonly turn=new T.Quaternion();
  private readonly barrelRotation=new T.Quaternion();
  private readonly palm=new T.Vector3();
  private readonly from=new T.Vector3();
  private readonly direction=new T.Vector3();
  private readonly end=new T.Vector3();
  private readonly barrel=new T.Euler();
  // Hold the lock upright so the sights sit directly above the hand.
  private readonly upright=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI);
  private round?:PistolRound<E>;
  private gesture?:{
    drawAt:number;
    anchor:number;
    yaw:number;
    released:boolean;
    fired?:{at:number;yawOffset:number};
  };
  get holding(){return !!this.gesture && !this.gesture.released;}
  drawRemaining(now:number){
    if(this.gesture && !this.gesture.released && this.gesture.drawAt!==Infinity)
      return Math.max(0,this.gesture.drawAt-now);
  }
  get recovering(){return !!this.gesture?.fired;}
  aiming(now:number){return !!this.gesture && !this.recovering && now>=this.gesture.drawAt;}

  constructor(private readonly hero:Figure){
    this.thigh=hero.root.getObjectByName("thigh-left")!;
    hero.bones[0].node.add(this.mount,this.hook);
    this.mount.add(this.socket);
    this.socket.position.set(-.144,.106,-.176);
    this.socket.quaternion.copy(this.rest);
    this.socket.add(this.gun);
    this.reset();
  }
  equip(){this.gun.visible=this.hook.visible=true;}
  reset(){
    this.cancel();
    this.gun.visible=this.hook.visible=false;
    this.effects.root.visible=false;
    this.round=undefined;
    this.mount.quaternion.identity();
  }
  press(){
    if(this.gesture || !this.gun.visible)return false;
    this.gesture={drawAt:Infinity,anchor:0,yaw:0,released:false};
    return true;
  }
  sampleHold(now:number,x:number,y:number){
    const hold=this.gesture;
    if(!hold || hold.released || now>=hold.drawAt)return;
    // Use the stick's engagement and release thresholds for both controls.
    const radius=Math.hypot(x,y);
    if(radius<.25){hold.drawAt=Infinity;return;}
    if(hold.drawAt===Infinity && radius<=.38)return;
    // Compare against the start of the hold in screen space. Checking only
    // the previous sample would let a slow circle count as steady aim.
    const direction=Math.atan2(y,x);
    if(hold.drawAt===Infinity || Math.cos(direction-hold.anchor)<minHoldDot){
      hold.anchor=direction;
      hold.drawAt=now+pistolStats.holdSeconds;
    }
  }
  aim(yaw:number){
    if(this.gesture && !this.gesture.released)this.gesture.yaw=yaw;
  }
  release(now:number){
    if(!this.gesture || this.gesture.released)return;
    if(now<this.gesture.drawAt){this.gesture=undefined;return;}
    // If the hand is still lifting, retain this heading until the bore is level.
    this.gesture.released=true;
    this.sight.visible=false;
  }
  cancel(){
    this.gesture=undefined;
    this.sight.visible=false;
    this.pose.draw=this.pose.reach=this.pose.kick=this.pose.seat=0;
    this.gun.position.setScalar(0);
    this.gun.quaternion.identity();
    this.gun.scale.setScalar(1);
  }
  // The lock hangs from the belt. The thigh can lift it forward but the
  // leg swinging back cannot pull it through the tassets.
  poseAt(now:number){
    if(!this.gun.visible)return;
    const leg=this.thigh;
    this.mount.rotation.x=Math.max(-.035,leg.rotation.x*.91);
    this.mount.rotation.z=Math.min(0,leg.rotation.z)*.8;
    const draw=this.gesture;
    if(!draw || now<draw.drawAt)return;
    const pose=this.pose;
    this.socket.getWorldPosition(pose.grip);
    if(draw.fired){
      const age=now-draw.fired.at;
      if(age>=pistolStats.recoverySeconds){this.cancel();return;}
      // Follow the hips during recovery, even when turning away from the shot.
      // Clear the hook, drop the stock onto it, then let go and regrip the sword.
      pose.aim=this.hero.root.rotation.y;
      pose.kick=ease(age,0,.045)*(1-ease(age,.045,.2));
      pose.reach=1-ease(age,.14,.56);
      pose.seat=ease(age,.21,.53)*(1-ease(age,.57,seatedAt));
      this.socket.localToWorld(pose.grip.set(0,.115*pose.seat,.085*pose.seat));
      pose.draw=1-ease(age,.80,pistolStats.recoverySeconds);
      return pose;
    }
    const t=now-draw.drawAt;
    pose.aim=draw.yaw;
    pose.sightPitch=-.07;
    pose.draw=ease(t,0,.15);
    pose.reach=ease(t,.14,.39);
    return pose;
  }
  afterPose(now:number,block:Block,fire:(point:T.Vector3)=>number){
    const draw=this.gesture;
    if(!draw || now<draw.drawAt)return;
    const {reach,kick}=this.pose;
    this.hero.supportPalm(this.palm);
    const lift=draw.fired ? 1-ease(now-draw.fired.at,.66,seatedAt) : ease(reach,0,.23);
    this.socket.worldToLocal(this.gun.position.copy(this.palm)).multiplyScalar(lift);
    // Scale about the palm, only after the weapon clears the belt. The
    // muzzle transform below also carries the flash and smoke out with it.
    const raised=ease(reach,.06,.85);
    this.gun.scale.set(1+.46*raised,1+.30*raised,1+(drawnDepth-1)*raised);
    const yaw=draw.fired ? this.hero.root.rotation.y+draw.fired.yawOffset : draw.yaw;
    this.barrelRotation.setFromEuler(this.barrel.set(Math.PI/2+this.pose.sightPitch+.39*kick,yaw,0,"YXZ")).multiply(this.upright);
    this.socket.getWorldQuaternion(this.turn).invert().multiply(this.barrelRotation);
    this.gun.quaternion.identity().slerp(this.turn,reach);
    if(this.pose.seat)this.gun.rotateX(-.21*this.pose.seat);
    if(draw.fired || reach<1)return;

    // Share a single ray between the preview, tracer and swept hit test.
    // Check for cover all the way back to the shooter, even inside the barrel.
    const origin=this.gun.localToWorld(this.sight.position.copy(muzzle));
    const direction=this.direction.set(-Math.sin(yaw),Math.tan(this.pose.sightPitch),-Math.cos(yaw));
    const p=this.hero.root.position;
    const offset=Math.max(0,(origin.x-p.x)*direction.x+(origin.z-p.z)*direction.z);
    this.from.copy(origin).addScaledVector(direction,-offset);
    this.end.copy(origin).addScaledVector(direction,pistolStats.range);
    const limit=Math.min(1,block(this.from,this.end,.045))*(pistolStats.range+offset);
    const span=Math.max(0,limit-offset);
    if(!draw.released){
      this.sight.rotation.set(this.pose.sightPitch,yaw,0,"YXZ");
      this.sight.material.uniforms.span.value=span*direction.length();
      this.sight.visible=span>0;
      return;
    }
    draw.fired={at:now,yawOffset:yaw-this.hero.root.rotation.y};
    this.round=new PistolRound(this.from.clone(),direction.clone(),limit,fire(origin),offset);
    this.effects.start(now,origin,direction,span);
    this.onShot?.(origin,direction,span);
  }
  // Where the gun sits while it is off the belt, relative to its hook.
  readHold(now:number){
    const draw=this.gesture, {position:p,quaternion:q,scale:s}=this.gun;
    if(draw && now>=draw.drawAt)return [p.x,p.y,p.z,q.x,q.y,q.z,q.w,s.x,s.y,s.z];
  }
  takeHold(n?:readonly number[]){
    if(!this.gun.visible)return;
    this.mount.rotation.x=Math.max(-.035,this.thigh.rotation.x*.91);
    this.mount.rotation.z=Math.min(0,this.thigh.rotation.z)*.8;
    if(!n){this.gun.position.setScalar(0);this.gun.quaternion.identity();this.gun.scale.setScalar(1);return;}
    this.gun.position.set(n[0],n[1],n[2]);this.gun.quaternion.set(n[3],n[4],n[5],n[6]).normalize();this.gun.scale.set(n[7],n[8],n[9]);
  }
  update(dt:number,now:number,enemies:readonly E[],impact:(e:E,round:PistolRound<E>,point:T.Vector3)=>void,
    bossImpact?:(round:PistolRound<E>)=>void){
    if(this.round){
      const flying=this.round.advance(dt,enemies,impact);
      bossImpact?.(this.round);
      if(!flying)this.round=undefined;
    }
    if(this.effects.root.visible)this.effects.update(now);
  }
}
