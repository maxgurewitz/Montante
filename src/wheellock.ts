import * as T from "three";
import type { Figure } from "./figures";
import { bestiary } from "./bestiary";
import { beltHook, muzzle, wheellockModel } from "./wheellockModel";
import { PowderShot } from "./powderShot";

export const pistolStats={cooldown:6, aimSeconds:1.5, recoverySeconds:1, near:3.8*2/3, range:16, cone:20*Math.PI/180, speed:84, damage:2} as const;
type Target={fig:{root:T.Object3D; form:number}};
type Block=(from:T.Vector3,to:T.Vector3,radius:number)=>number;
const ease=T.MathUtils.smootherstep;
const seatedAt=.76;
const drawnDepth=1.4;

// Choose the nearest opponent BEFORE testing the cone. A foe at the
// player's back in melee range must still leave the sword available.
export function pistolTarget<E extends Target>(from:T.Vector3,yaw:number,enemies:readonly E[]){
  let nearest:E|undefined, distance:number=pistolStats.range;
  for(const e of enemies){
    const p=e.fig.root.position;
    const d=Math.hypot(p.x-from.x,p.z-from.z);
    if(d<pistolStats.near)return;
    if(d<=distance){distance=d;nearest=e;}
  }
  if(!nearest)return;
  const p=nearest.fig.root.position;
  const forward=-(p.x-from.x)*Math.sin(yaw)-(p.z-from.z)*Math.cos(yaw);
  return forward>=distance*Math.cos(pistolStats.cone) ? nearest : undefined;
}

// The shot passes through each footprint once. Sweep the full step in
// the ground plane so small enemies and dropped frames don't create gaps.
export class PistolRound<E extends Target>{
  private readonly hit=new Set<E>();
  distance=0;
  constructor(readonly origin:T.Vector3,readonly direction:T.Vector3,readonly limit:number,readonly strike:number){}
  advance(dt:number,enemies:readonly E[],impact:(e:E,round:PistolRound<E>,point:T.Vector3)=>void){
    const start=this.distance;
    this.distance=Math.min(this.limit,start+dt*pistolStats.speed);
    const {x,z}=this.direction;
    for(const enemy of [...enemies]){
      if(this.hit.has(enemy))continue;
      const p=enemy.fig.root.position, dx=p.x-this.origin.x, dz=p.z-this.origin.z;
      const along=dx*x+dz*z;
      if(along<0 || along>this.limit)continue;
      const t=T.MathUtils.clamp(along,start,this.distance);
      if(Math.hypot(dx-t*x,dz-t*z)>.21+.34*bestiary[enemy.fig.form].size)continue;
      this.hit.add(enemy);
      impact(enemy,this,this.origin.clone().addScaledVector(this.direction,t));
    }
    return this.distance<this.limit;
  }
}

export class Wheellock<E extends Target>{
  private readonly gun=wheellockModel();
  private readonly hook=beltHook();
  private readonly thigh:T.Object3D;
  private readonly mount=new T.Group();
  readonly socket=new T.Group();
  readonly effects=new PowderShot(pistolStats.speed);
  readonly pose={grip:new T.Vector3(),draw:0,reach:0,kick:0,aim:0,seat:0,sightPitch:0,sightHeight:muzzle.z*drawnDepth+.035};
  private readonly rest=new T.Quaternion().setFromEuler(new T.Euler(0,-1.56,.12));
  private readonly turn=new T.Quaternion();
  private readonly aim=new T.Quaternion();
  private readonly palm=new T.Vector3();
  private readonly target=new T.Vector3();
  // Hold the lock upright so the sights sit directly above the hand.
  private readonly upright=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI);
  private round?:PistolRound<E>;
  private drawing?:{
    foe:E;
    start:number;
    fired?:{at:number;yawOffset:number};
    lower?:{start:number;reach:number;draw:number};
  };
  private readyAt=0;
  get active(){return !!this.drawing;}
  get recovering(){return !!this.drawing?.fired;}
  get lifting(){return !!this.drawing && !this.drawing.fired && !this.drawing.lower;}
  remaining(now:number){return Math.max(0,this.readyAt-now);}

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
    this.readyAt=0;
    this.effects.root.visible=false;
    this.round=undefined;
    this.mount.quaternion.identity();
  }
  // Movement releases the facing lock immediately. Bring the hand back
  // from its current pose without committing a shot during the return.
  cancelAim(now:number){
    const draw=this.drawing;
    if(!draw || !this.lifting)return;
    if(!this.pose.draw){this.cancel();return;}
    draw.lower={start:now,reach:this.pose.reach,draw:this.pose.draw};
  }
  cancel(){
    this.drawing=undefined;
    this.pose.draw=this.pose.reach=this.pose.kick=this.pose.seat=0;
    this.gun.position.setScalar(0);
    this.gun.quaternion.identity();
    this.gun.scale.setScalar(1);
  }
  begin(now:number,yaw:number,enemies:readonly E[]){
    if(this.drawing?.lower)this.cancel();
    if(this.active || this.remaining(now)>0 || !this.gun.visible)return false;
    const foe=pistolTarget(this.hero.root.position,yaw,enemies);
    if(!foe)return false;
    this.drawing={start:now,foe};
    return true;
  }
  // The lock hangs from the belt. The thigh can lift it forward but the
  // leg swinging back cannot pull it through the tassets.
  poseAt(now:number){
    if(!this.gun.visible)return;
    const leg=this.thigh;
    this.mount.rotation.x=Math.max(-.035,leg.rotation.x*.91);
    this.mount.rotation.z=Math.min(0,leg.rotation.z)*.8;
    const draw=this.drawing;
    if(!draw)return;
    const pose=this.pose, p=this.hero.root.position;
    this.socket.getWorldPosition(pose.grip);
    if(draw.lower){
      const {start,reach,draw:weight}=draw.lower;
      const age=now-start;
      if(age>=.17){this.cancel();return;}
      pose.reach=reach*(1-ease(age,0,.11));
      pose.draw=weight*(1-ease(age,.09*reach,.17));
      return pose;
    }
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
    const t=now-draw.start;
    this.target.copy(draw.foe.fig.root.position);
    this.target.y+=T.MathUtils.clamp(bestiary[draw.foe.fig.form].hip,.74,1.22);
    const dx=p.x-this.target.x,dz=p.z-this.target.z;
    pose.aim=Math.atan2(dx,dz);
    // Keep a shoulder-level presentation even against short, close targets.
    pose.sightPitch=T.MathUtils.clamp(Math.atan2(this.target.y-p.y-1.76,Math.hypot(dx,dz)),-.18,-.07);
    // Keep the draw brisk, then track the target at full extension until firing.
    pose.draw=ease(t,0,.15);
    pose.reach=ease(t,.14,.39);
    return pose;
  }
  afterPose(now:number,block:Block,fire:(point:T.Vector3)=>number){
    const draw=this.drawing;
    if(!draw)return;
    const {reach,kick}=this.pose;
    this.hero.supportPalm(this.palm);
    const lift=draw.fired ? 1-ease(now-draw.fired.at,.66,seatedAt) : ease(reach,0,.23);
    this.socket.worldToLocal(this.gun.position.copy(this.palm)).multiplyScalar(lift);
    // Scale about the palm, only after the weapon clears the belt. The
    // muzzle transform below also carries the flash and smoke out with it.
    const raised=ease(reach,.06,.85);
    this.gun.scale.set(1+.46*raised,1+.30*raised,1+(drawnDepth-1)*raised);
    const dx=this.palm.x-this.target.x,dz=this.palm.z-this.target.z;
    const yaw=draw.fired ? this.hero.root.rotation.y+draw.fired.yawOffset : Math.atan2(dx,dz);
    this.aim.setFromEuler(new T.Euler(Math.PI/2+this.pose.sightPitch+.39*kick,yaw,0,"YXZ")).multiply(this.upright);
    this.socket.getWorldQuaternion(this.turn).invert().multiply(this.aim);
    this.gun.quaternion.identity().slerp(this.turn,reach);
    if(this.pose.seat)this.gun.rotateX(-.21*this.pose.seat);
    if(!this.lifting || now<draw.start+pistolStats.aimSeconds)return;
    draw.fired={at:now,yawOffset:yaw-this.hero.root.rotation.y};
    this.readyAt=now+pistolStats.cooldown;
    const origin=this.gun.localToWorld(muzzle.clone());
    const direction=this.target.clone().sub(origin);
    direction.divideScalar(Math.max(.001,Math.hypot(direction.x,direction.z)));
    // Level out the wake above the ground for targets of mixed heights.
    direction.y=Math.max(direction.y,-(origin.y-.28)/pistolStats.range);
    const end=origin.clone().addScaledVector(direction,pistolStats.range);
    const limit=Math.min(1,block(origin,end,.045))*pistolStats.range;
    this.round=new PistolRound(origin,direction,limit,fire(origin));
    this.effects.start(now,origin,direction,limit);
  }
  update(dt:number,now:number,enemies:readonly E[],impact:(e:E,round:PistolRound<E>,point:T.Vector3)=>void){
    if(this.round && !this.round.advance(dt,enemies,impact))this.round=undefined;
    if(this.effects.root.visible)this.effects.update(now);
  }
}
