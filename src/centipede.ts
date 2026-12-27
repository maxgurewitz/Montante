import * as T from "three";
import { CentipedeSculpt } from "./centipedeSculpt";
import { ElderHead, type FallenArm, Segment, StingTail } from "./centipedeRig";
import { CentipedeSetae } from "./centipedeSetae";
import { EnemyWounds } from "./enemyWounds";
import { bossStagger, heavyAttacks, heavyHeat } from "./heavyAttack";
import type { HeatHaze } from "./heatHaze";
import type { BladeVolume } from "./swordHitbox";
import type { Blow } from "./sever";
import type { PawContact } from "./groundDirt";
import type { IchorEvent } from "./blood";
import clips from "./combat-foley.json";
import { groundY } from "./world";

const {sin,cos,PI,hypot,atan2} = Math;
const {smoothstep:smooth,clamp,damp}=T.MathUtils;
const delta=(a:number,b:number)=>atan2(sin(b-a),cos(b-a));
const bearing=(from:T.Vector3,to:T.Vector3)=>atan2(to.x-from.x,to.z-from.z);
const flat=(a:T.Vector3,b:T.Vector3)=>hypot(a.x-b.x,a.z-b.z);
const v=()=>new T.Vector3();
const minimumLength=4, maxBodies=8, segmentCount=minimumLength*maxBodies, jointLimit=.59;
const elderSize=1.14;
const originalHits=8, childHits=2;
// Each remaining fork costs two limbs and adds one child. The original
// head keeps its own health when a new branch is split from its body.
function vitality(length:number,original:boolean) {
  const forks=length/minimumLength-1;
  return (2+childHits)*forks+(original ? originalHits : childHits);
}
// The death cry plays at its baked rate. Keep the same timeline when
// audio is muted, loading or unavailable, without waiting on a callback.
const deathJets=[3,1,2,0], burstTime=clips.centipedeDeath[1];
const childBurstTime=clips.centipedeChildDeath[1];
// Anchor cuts on the exposed arch, clear of the belly, the overlapping
// front lip and the socket that is reshaped when a ring becomes a collar.
const plateWound={
  accepts:(p:T.Vector3)=>p.y>.36 && Math.abs(p.x)<.47 && p.z<.045 && p.z>-.35,
  size:1.48,
};
const crawlSpeed=1.2;
const headHitboxScale=1.5;
const tailRange=3, tailReach=2.75, tailArc=1.82;
const chargeDistance=16.4, chargePeakSpeed=20, chargeRamp=.7;
const chargeSteerRate=.38; // radians per second while the legs are gathering speed
const huntDuration=10, chargeGrace=3;
const stareDistance=12.5, stareDuration=2.12, jawContacts=[.53,.83,1.57];
const tempo={
  // The eased acceleration and braking each average half the peak speed.
  charge:{windup:1.22, thrust:2*chargeDistance/chargePeakSpeed, recover:1.03},
  pincers:{windup:.78, thrust:.27, recover:.81, repeatAfter:2.25},
  sting:{windup:.97, thrust:.24, recover:.97},
  lash:{windup:1.15, thrust:.42, recover:.88},
};

// Integrate smoothstep velocity on each side of the peak. The legs build
// speed for most of the rush, then dig in over a shorter braking distance.
function chargeProgress(phase:number) {
  if(phase<=0)return 0;
  if(phase>=1)return 1;
  const braking=phase>chargeRamp;
  const span=braking ? 1-chargeRamp : chargeRamp;
  const t=(braking ? 1-phase : phase)/span;
  const travel=span*t*t*t*(2-t);
  return braking ? 1-travel : travel;
}
type Attack=keyof typeof tempo;
const attacks=Object.keys(tempo) as Attack[];
export type CentipedeCue = Attack | "hiss" | "split" | "squeal" | "burst" | "childDeath" | "childBurst" | "dig" | "clack";
type Effects = {
  sound?(cue:CentipedeCue,position:T.Vector3):void;
  dirt?(point:T.Vector3,kind:PawContact,yaw:number,pace:number):void;
  crawl?(point:T.Vector3,direction:T.Vector3,pace:number,scale:number,hand:boolean):void;
  clack?(point:T.Vector3,pace:number,scale:number):void;
  ichor?(event:IchorEvent,at:T.Vector3,yaw:number,recall?:boolean):void;
  slide?(point:T.Vector3,radius:number):void;
};
interface Strike {
  kind:Attack;
  windup:number;
  age:number;
  target:T.Vector3;
  spent:boolean;
  lashSide:number;
}
export type SegmentHit={body:Crawler;index:number;mesh:T.Mesh;point:T.Vector3};

export class Crawler {
  readonly impulse=v();
  readonly stingTarget=v();
  readonly push=v();
  readonly correction=v();
  readonly hull:{point:T.Vector3;radius:number}[]=[];
  scale=1;
  speed=0;
  grip=0;
  lastSwing=-1;
  legLosses=0;
  cooldown=.62;
  pincerRest=0;
  biteRecovery=0;
  chargeRest=0;
  escape=0;
  sector=0;
  flinch=0;
  defeat=0;
  soloDeath=false;
  // Attacks begun so far, and where another machine last saw each ring.
  strikes=0;
  readonly posts:number[]=[];
  get ruptureAt() {return this.soloDeath ? childBurstTime : burstTime;}
  attack?:Strike;
  readonly phase:number;
  constructor(readonly segments:Segment[],readonly head:ElderHead,public tail:StingTail,
    public hp:number,readonly index:number) {
    this.phase=2.39*index;
    segments.forEach((segment,i)=>{
      segment.shell.userData.glowDots=i%2===1 ? index+1 : 0;
    });
    this.fitHull();
  }
  get front() {return this.segments[0];}
  get back() {return this.segments[this.segments.length-1];}
  get length() {return this.segments.length;}
  get damageScale() {return this.head.original ? 1 : .5;}

  // Track the actual animated ends as well as the whole spine. The
  // radii include the reach of the walking hands and a clear strip of dirt.
  fitHull() {
    this.hull.length=0;
    for(const r of this.segments)this.hull.push({point:r.pos,radius:2.03});
    this.hull.push({point:this.head.skull.position,radius:1.62},
      {point:this.tail.fork,radius:1.66});
    for(const tip of this.tail.tips)this.hull.push({point:tip,radius:.98});
  }

  separateHull() {
    const d=this.correction;
    if(!d.lengthSq())return;
    // Translate the articulated pose together, preserving joint lengths.
    // Prior contact points stay in world space for the next swept hit.
    for(const ring of this.segments)ring.pos.add(d);
    this.visitSurface(mesh=>mesh.position.add(d));
    this.head.mouth.add(d);
    for(const tip of this.head.tips)tip.add(d);
    this.tail.fork.add(d);
    for(const tip of this.tail.tips)tip.add(d);
    this.tail.tip.add(d);
    d.set(0,0,0);
  }

  choose(player:T.Vector3,canCharge=true):Attack|undefined {
    const a=this.front,b=this.back;
    const near=flat(player,a.pos)/this.scale, rear=flat(player,b.pos)/this.scale;
    const angle=Math.abs(delta(a.yaw,bearing(a.pos,player)));
    const behind=Math.abs(delta(b.yaw+PI,bearing(b.pos,player)));
    if(this.pincerRest<=1e-8 && near<=3.98 && angle<.78)return "pincers";
    if(this.biteRecovery>0)return;
    // Only guard the rump. Someone passing the tail can leave during
    // the windup, but lingering beside either hook invites a short sweep.
    if(rear<=tailRange && behind<=tailArc)return behind<.86 ? "sting" : "lash";
    if(canCharge && this.chargeRest<=0 && near>=5 && near*this.scale<=14 && angle<.73)return "charge";
  }

  // Return the actual ring that carries a struck hand, head or tail.
  visitSurface(test:(mesh:T.Mesh,index:number)=>void) {
    for(let i=0;i<this.length;i++)for(const part of this.segments[i].parts)test(part,i);
    for(const mesh of this.head.parts)test(mesh,0);
    for(const mesh of this.tail.parts)test(mesh,this.length-1);
  }
}

export class CentipedeBoss {
  static readonly entryDistance=stareDistance+7.5;
  private readonly model=new CentipedeSculpt();
  private readonly setae:CentipedeSetae;
  private readonly sideburns:CentipedeSetae;
  readonly root=this.model.root;
  readonly bones=this.model.bones;
  readonly wounds=new EnemyWounds(false,"teal");
  private readonly fallenArms:FallenArm[]=[];
  readonly bodies:Crawler[]=[];
  readonly maximum=vitality(segmentCount,true);
  readonly size=1.52;
  readonly solid=this;
  private time=0;
  private entrance?:{walk:number;stare:number;turn:number;clicks:number}={walk:0,stare:0,turn:0,clicks:0};
  private nextClack=0;
  private nearestPalm?:T.Vector3;
  private clackSpeed=0;
  private clackSize=1;
  private nextAttack=0;
  private regroup=false;
  private readonly pack:Crawler[]=[];
  private hunter:Crawler;
  private huntRemaining=0;
  private chargeDelay=chargeGrace;
  private chargeUsed=false;
  private readonly waypoint=v();
  private readonly scratch=v();
  private readonly here=v();
  private readonly line=new T.Line3();
  private readonly bounds=new T.Box3();
  private readonly touch=v();
  private readonly previousHead=v();
  private readonly endKits:{head:ElderHead;tail:StingTail}[]=[];
  readonly deathPosition=v();
  get hp() {return this.bodies.reduce((sum,b)=>sum+b.hp,0);}
  get walkingIn() {return this.entrance?.stare===0;}
  get dead() {return this.bodies.every(b=>b.hp<=0);}
  get burstPending() {return !this.bodies[0].hp && this.bodies[0].defeat<burstTime;}

  // ---- Shared fights
  // One machine decides every attack and whose turn it is to hunt. The others
  // follow, and draw each ring toward the place it holds there.
  follows=false;
  onReel?:(ring:number,from:T.Vector3)=>void;
  private readonly rings:Segment[]=[];
  report():number[][] {
    const round=(n:number)=>Math.round(n*1000)/1000, near=(n:number)=>Math.round(n*100)/100;
    return [[this.entrance ? this.entrance.stare : -1,this.hunter.index,this.huntRemaining,this.chargeDelay,+this.chargeUsed].map(round),
      ...this.bodies.map(b=>{
        const a=b.attack;
        return [b.hp,b.legLosses,b.strikes,a ? attacks.indexOf(a.kind) : -1,a ? round(a.age) : 0,a ? near(a.target.x) : 0,a ? near(a.target.z) : 0,
          a?.lashSide ?? 0,...[b.cooldown,b.flinch,b.escape,b.sector,b.biteRecovery,b.pincerRest,b.chargeRest,b.speed,b.front.yaw].map(round),
          ...b.segments.flatMap(ring=>[near(ring.pos.x),near(ring.pos.z)])];
      })];
  }
  adopt([whole,...bodies]:number[][],settle=false) {
    if(whole[0]<0)this.entrance=undefined;
    else if(settle && this.entrance)this.entrance.stare=whole[0];
    this.hunter=this.bodies[whole[1]] ?? this.hunter;
    [,,this.huntRemaining,this.chargeDelay]=whole;
    this.chargeUsed=!!whole[4];
    for(const [i,r] of bodies.entries()) {
      const b=this.bodies[i];
      // A split or a death reaches everyone with the blow that caused it.
      if(!b || !b.hp || r.length!==17+2*b.length)continue;
      [b.cooldown,b.flinch,b.escape,b.sector,b.biteRecovery,b.pincerRest,b.chargeRest]=r.slice(8,15);
      b.posts.length=0;
      b.posts.push(...r.slice(16));
      if(r[2]>b.strikes || (settle && r[3]>=0)) {
        b.strikes=r[2];
        const kind=attacks[r[3]];
        if(kind) {
          const target=v().set(r[5],0,r[6]);
          this.begin(b,kind,target);
          b.strikes=r[2];
          Object.assign(b.attack!,{age:Math.min(r[4],tempo[kind].windup*.8),lashSide:r[7]});
        }
      }
      if(settle) {
        b.front.yaw=r[16];b.speed=r[15];
        b.segments.forEach((ring,n)=>{
          ring.pos.set(r[17+2*n],0,r[18+2*n]);
          if(n)ring.yaw=bearing(ring.pos,b.segments[n-1].pos);
        });
      }
    }
  }
  private keepPosts(b:Crawler,dt:number) {
    const {posts}=b;
    if(posts.length!==1+2*b.length)return;
    const far=Math.hypot(b.front.pos.x-posts[1],b.front.pos.z-posts[2])>6;
    const k=far ? 1 : -Math.expm1(-(b.attack ? 1 : 3)*dt);
    b.segments.forEach((ring,n)=>{
      ring.pos.x+=(posts[1+2*n]-ring.pos.x)*k;
      ring.pos.z+=(posts[2+2*n]-ring.pos.z)*k;
    });
    if(!b.attack)b.front.yaw+=delta(b.front.yaw,posts[0])*k;
  }
  // The skin a blow struck, as numbers the other machines understand. Rings
  // keep their number when the body divides.
  skinOf({body,index,mesh}:SegmentHit):[number,number] {
    const ring=body.segments[index];
    const places:[readonly T.Mesh[],number][]=[[ring.parts,0],[body.head.parts,100],[body.tail.parts,200]];
    for(const [parts,base] of places)if(parts.includes(mesh))return [this.rings.indexOf(ring),base+parts.indexOf(mesh)];
    return [this.rings.indexOf(ring),0];
  }
  skin(ringNumber:number,part:number):SegmentHit|undefined {
    const ring=this.rings[ringNumber], body=this.bodies.find(b=>b.segments.includes(ring));
    if(!ring || !body?.hp)return;
    const mesh=(part>=200 ? body.tail.parts : part>=100 ? body.head.parts : ring.parts)[part%100] ?? ring.shell;
    return {body,index:body.segments.indexOf(ring),mesh,point:mesh.position.clone()};
  }
  reel(ringNumber:number,from:T.Vector3) {
    const body=this.skin(ringNumber,0)?.body;
    if(body)this.stagger(body,from);
  }
  private reelFrom(body:Crawler,from:T.Vector3) {
    this.stagger(body,from);
    this.onReel?.(this.rings.indexOf(body.front),from);
  }

  private readonly walkSeconds?:number;
  constructor(entry:T.Vector3,heading:number,private readonly fx:Effects={},duration?:number) {
    this.walkSeconds=duration && duration-stareDuration;
    const rings=Array.from({length:segmentCount},(_,i)=>new Segment(this.model,i));
    this.rings.push(...rings);
    this.setae=new CentipedeSetae(rings);
    // Keep shadow casters, skin cells and shared GPU buffers fixed on a split.
    for(let i=0;i<maxBodies;i++){
      const head=new ElderHead(this.model,i===0), tail=new StingTail(this.model);
      for(const mesh of [...head.parts,...tail.parts])mesh.visible=false;
      this.endKits.push({head,tail});
    }
    this.sideburns=new CentipedeSetae(this.endKits.map(kit=>kit.head));
    this.root.add(this.setae.mesh,this.sideburns.mesh);
    const {head,tail}=this.kit();
    const parent=new Crawler(rings,head,tail,this.maximum,0);
    this.model.fitCollar(parent.front.shell);
    parent.scale=elderSize;
    this.bodies.push(parent);
    this.hunter=parent;
    for(let i=0;i<rings.length;i++) {
      const ring=rings[i];
      ring.yaw=heading+.63*sin(i*.51);
      const from=i ? rings[i-1].pos : entry;
      const step=i ? -.96*parent.scale : 0;
      ring.pos.set(from.x+step*sin(ring.yaw),0,from.z+step*cos(ring.yaw));
      ring.prior.copy(ring.pos);
    }
    tail.yaw=parent.back.yaw+PI;
    this.pose(parent,0);
    this.updateFringe(0);
  }
  private updateFringe(dt:number){
    this.root.updateMatrixWorld(true);
    this.setae.update(dt);
    this.sideburns.update(dt);
  }
  private kit() {
    const pair=this.endKits.shift()!;
    for(const mesh of [...pair.head.parts,...pair.tail.parts])mesh.visible=true;
    return pair;
  }

  private split(body:Crawler) {
    const seam=body.length/2;
    const tailHp=vitality(seam,false);
    const left=body.segments[seam-1],right=body.segments[seam];
    this.setae.separateAfter(left.shell);
    this.fx.ichor?.("split",this.here.lerpVectors(left.shell.position,right.shell.position,.5),right.yaw,true);
    const fresh=this.kit();
    const child=new Crawler(body.segments.splice(seam),fresh.head,body.tail,tailHp,this.bodies.length);
    this.model.fitCollar(child.front.shell);
    child.lastSwing=body.lastSwing;
    body.tail=fresh.tail;
    body.fitHull();
    body.hp-=tailHp;
    body.legLosses=0;
    child.scale=body.scale;
    child.head.age=body.tail.age=0;
    const side=child.index%2===1 ? 1 : -1;
    const yaw=child.front.yaw;
    body.tail.yaw=body.back.yaw+PI+.66*side;
    child.front.yaw+=.67*side;
    child.impulse.set(cos(yaw)*side*3.8-sin(yaw)*3,0,-sin(yaw)*side*3.8-cos(yaw)*3);
    body.impulse.addScaledVector(child.impulse,-.57);
    body.flinch=.18;
    child.flinch=.24;
    body.escape=1.16;
    child.escape=1.32;
    body.cooldown=1.53;
    child.cooldown=1.74;
    body.attack=undefined;
    this.bodies.push(child);
    if(this.hunter.head.original)this.passHunt();
    this.regroup=true;
    this.pose(body,0);
    this.pose(child,0);
    this.updateFringe(0);
    this.fx.sound?.("split",child.front.pos);
    return child;
  }

  bladeContacts(volume:BladeVolume,strike:number,within:(p:T.Vector3)=>boolean) {
    const hits:SegmentHit[]=[];
    for(const body of this.bodies) {
      if(body.hp<=0 || body.lastSwing===strike)continue;
      // Overlapping shields can both touch a sweeping edge. Prefer the
      // shell centered under the blade, not the one nearest the head.
      volume.bounds.getCenter(this.here);
      let hit:SegmentHit|undefined, best=Infinity;
      body.visitSurface((mesh,index)=>{
        const shell=mesh===body.segments[index].shell;
        const score=(shell ? 0 : 100)+mesh.position.distanceToSquared(this.here);
        if(score>=best)return;
        const contact=volume.skinContact(mesh);
        if(contact && within(contact.point)){
          best=score;
          hit={body,index,mesh,point:contact.point};
        }
      });
      if(hit)hits.push(hit);
    }
    return hits;
  }

  blastContacts(center:T.Vector3,radius:number,staggerRadius:number) {
    const hits:SegmentHit[]=[];
    for(const body of this.bodies) {
      if(body.hp<=0)continue;
      let best=staggerRadius*staggerRadius, hit:SegmentHit|undefined;
      const nearest=v();
      body.visitSurface((mesh,index)=>{
        this.bounds.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
        if(this.bounds.distanceToPoint(center)>staggerRadius)return;
        const skin=mesh.geometry.getAttribute("center");
        for(let i=0;i<skin.count;i+=3){
          const p=this.scratch.fromBufferAttribute(skin,i).applyMatrix4(mesh.matrixWorld);
          const d=p.distanceToSquared(center);
          if(d<best){best=d;hit={body,index,mesh,point:nearest.copy(p)};}
        }
      });
      if(!hit)continue;
      if(best>radius*radius)this.reelFrom(body,center);
      else hits.push(hit);
    }
    return hits;
  }

  private collapse(body:Crawler,soloDeath=false) {
    body.hp=0;
    body.attack=undefined;
    body.soloDeath=soloDeath;
  }

  damage(hit:SegmentHit,amount:number,blow:Blow,a:T.Triangle,b:T.Triangle,strike?:number,source:"sword"|"slam"|"blast"="sword") {
    let body=hit.body;
    if(body.hp<=0 || strike===body.lastSwing)return;
    // A player who closes and hits first starts combat immediately.
    this.entrance=undefined;
    if(strike!==undefined)body.lastSwing=strike;
    const ring=body.segments[hit.index];
    // The hand or arm that caught the blow can come off on this very
    // frame. Carry the same blade plane into the shield at its root.
    this.wounds.slash(ring.shell,blow,a,b,amount,plateWound);
    if(hit.mesh!==ring.shell)this.wounds.slash(hit.mesh,blow,a,b,amount);
    ring.recoil=1;
    this.setae.strike(ring.shell,blow);
    if(ring===body.front)this.sideburns.strike(body.head.skull,blow);
    body.impulse.addScaledVector(blow.travel,Math.min(6,2+amount));
    body.impulse.y=0;
    // Count each slam strike against the limb budget. If a division
    // happens mid-blow, only the half containing the struck ring takes
    // the remaining cuts. Both halves inherit the same swing ID.
    const cuts=source==="slam" ? amount : 1;
    let severed=false, split=false;
    for(let i=0;i<cuts && body.hp>0;i++){
      const minimal=body.length===minimumLength;
      const blastBonus=source==="blast" && minimal && body.head.original;
      body.hp=Math.max(0,body.hp-(blastBonus ? 2 : 1));
      const limb=ring.arms.length ? ring : body.segments.reduce((best,other)=>
        other.arms.length && (!best.arms.length || other.pos.distanceToSquared(ring.pos)<best.pos.distanceToSquared(ring.pos))
          ? other : best,ring);
      if(limb.arms.length) {
        this.fallenArms.push(limb.severArm(hit.mesh,blow));
        body.legLosses++;
        severed=true;
      }
      if(!minimal && body.legLosses===2){
        if(!split)this.fx.sound?.("squeal",hit.point);
        const child=this.split(body);
        if(child.segments.includes(ring))body=child;
        split=true;
      }
    }
    if(body.hp && !split)this.fx.sound?.("squeal",hit.point);
    if(body.hp===0) {
      this.regroup=true;
      this.deathPosition.copy(ring.pos);
      this.collapse(body,!body.head.original);
      if(body.head.original) {
        // The brood falls with its source, even if it hasn't finished
        // splitting. Only the original awards the victory and reward.
        this.pack.length=0;
        this.hunter=body;
        for(const child of this.bodies)if(child.hp>0)this.collapse(child);
      } else {
        this.fx.sound?.("childDeath",body.head.mouth);
        if(body===this.hunter)this.passHunt();
      }
    } else if(!split) {
      if(source!=="sword")this.stagger(body,hit.point);
      else if(!body.attack)body.flinch=.21;
    }
    return {severed,split,killed:body.hp===0};
  }

  private stagger(body:Crawler,from:T.Vector3) {
    body.attack=undefined;
    body.cooldown=.78;
    body.flinch=.53;
    body.impulse.subVectors(body.front.pos,from).setY(0).normalize().multiplyScalar(4);
  }
  shockwave(center:T.Vector3,previous:number,next:number,strike:number) {
    for(const body of this.bodies) {
      if(body.hp<=0 || body.lastSwing===strike)continue;
      const d=Math.max(0,Math.min(...body.segments.map(r=>flat(r.pos,center)))-.65*body.scale);
      if(d>=previous && d<next)this.reelFrom(body,center);
    }
  }
  aimPoint(from:T.Vector3,reach:number,inArc:(point:T.Vector3)=>boolean) {
    let nearest=reach, result:T.Vector3|undefined;
    for(const body of this.bodies) {
      if(!body.hp)continue;
      for(const part of [body.head.skull, ...body.segments.map(s=>s.shell),...body.tail.barbs]) {
        const d=part.position.distanceTo(from);
        if(d<nearest && inArc(part.position)){nearest=d;result=part.position;}
      }
    }
    return result;
  }

  cameraLandmarks(center:T.Vector3,points:T.Vector3[]) {
    // BossCamera smooths the turn and frames the fighter alongside the
    // attacker. A closer sibling mustn't pull the view off the windup.
    const active=this.hunter;
    center.copy(active.head.skull.position);
    for(const p of points)p.copy(active.front.shell.position);
    if(points.length && flat(active.tail.tip,center)<7)points[0].copy(active.tail.tip);
  }

  firstImpact(pos:T.Vector3,dx:number,dz:number) {
    const l2=dx*dx+dz*dz;
    if(l2<1e-12)return;
    let best:{normal:T.Vector2;fraction:number;radius:number}|undefined;
    for(const b of this.bodies)if(b.hp>0)for(const r of b.segments){
      if(pos.y>r.shell.position.y+.4*b.scale)continue;
      const radius=.24+.624*b.scale;
      const x=pos.x-r.pos.x,z=pos.z-r.pos.z, dot=dx*x+dz*z;
      const d=dot*dot-l2*(x*x+z*z-radius*radius);
      if(dot>=0 || d<0)continue;
      const fraction=Math.max(0,(-dot-Math.sqrt(d))/l2);
      if(fraction>1 || fraction>=(best?.fraction??Infinity))continue;
      best={normal:new T.Vector2(x+fraction*dx,z+fraction*dz).normalize(),fraction,radius};
    }
    return best;
  }
  separate(pos:T.Vector3) {
    let moved=false;
    for(const b of this.bodies)if(b.hp>0)for(const r of b.segments){
      if(pos.y>r.shell.position.y+.4*b.scale)continue;
      const min=.24+.624*b.scale,d=flat(pos,r.pos);
      if(d>=min)continue;
      const yaw=d<.0001 ? r.yaw+PI/2 : bearing(r.pos,pos);
      pos.x=r.pos.x+min*sin(yaw);
      pos.z=r.pos.z+min*cos(yaw);
      moved=true;
    }
    return moved;
  }


  private spacePack() {
    const pack=this.pack;
    if(pack.length<2)return;
    const mobility=(c:Crawler)=>(c.attack ? .14 : c===this.hunter ? .45 : 1)/Math.sqrt(c.length);
    // Find the deepest conflict per pair. Move a whole crawler only
    // once per pass so a long parallel flank doesn't multiply the shove.
    for(let pass=0;pass<8;pass++){
      let clear=true;
      for(let i=0;i<pack.length;i++)for(let j=i+1;j<pack.length;j++){
        const a=pack[i],b=pack[j];
        const ax=a.correction.x-b.correction.x,az=a.correction.z-b.correction.z;
        // Open the gap with the growing ends over the first few frames
        // instead of teleporting both halves when a cut lands.
        const growth=Math.min(a.head.age,a.tail.age,b.head.age,b.tail.age);
        const margin=.42+.58*smooth(growth,0,.32);
        let depth=.001,x=0,z=0;
        for(const p of a.hull)for(const q of b.hull){
          const dx=p.point.x-q.point.x+ax,dz=p.point.z-q.point.z+az;
          const gap=(p.radius*a.scale+q.radius*b.scale)*margin;
          const d2=dx*dx+dz*dz;
          if(d2>=gap*gap)continue;
          const d=Math.sqrt(d2);
          if(gap-d<=depth)continue;
          depth=gap-d;
          x=d>1e-5 ? dx/d : cos(a.sector);
          z=d>1e-5 ? dz/d : -sin(a.sector);
        }
        if(depth<=.001)continue;
        clear=false;
        const weightA=mobility(a);
        const moveA=depth*weightA/(weightA+mobility(b));
        a.correction.x+=x*moveA;
        a.correction.z+=z*moveA;
        b.correction.x-=x*(depth-moveA);
        b.correction.z-=z*(depth-moveA);
      }
      if(clear)break;
    }
    for(const b of pack)b.separateHull();
  }

  private passHunt(overrun=0) {
    // Birth order is stable even when the formation is re-sorted. Wrap
    // through the children, including the current one if it's the last.
    const count=this.bodies.length;
    let next=this.bodies[0];
    for(let i=1;i<=count;i++) {
      const b=this.bodies[(this.hunter.index+i)%count];
      if(b.hp>0 && !b.head.original){next=b;break;}
    }
    this.hunter=next;
    this.huntRemaining=huntDuration+overrun;
    this.chargeDelay=chargeGrace;
    this.chargeUsed=false;
  }

  private surround(player:T.Vector3,dt:number) {
    const pack=this.pack;
    if(this.regroup) {
      this.regroup=false;
      pack.length=0;
      for(const b of this.bodies)if(b.hp>0) {
        b.sector=bearing(player,b.front.pos);
        pack.push(b);
      }
      if(pack.length<2)return;
      // Preserve circular order and choose the rotation of the formation
      // that requires the least displacement from the current bearings.
      pack.sort((a,b)=>a.sector-b.sector);
      const spacing=2*PI/pack.length;
      const phase=pack.reduce((sum,b,i)=>sum+b.sector-i*spacing,0)/pack.length;
      for(let i=0;i<pack.length;i++)pack[i].sector=phase+i*spacing;
    }
    if(pack.length<2)return;
    for(const b of pack)b.sector+=dt*.36;
    if(this.huntRemaining<=1e-8 && !this.follows) {
      const outgoing=this.hunter;
      this.passHunt(this.huntRemaining);
      // Give the next hunter room. Without a retreat, a head already in
      // biting range can keep defending against a stationary player.
      if(outgoing!==this.hunter && flat(outgoing.front.pos,player)<8)outgoing.escape=1;
    }
    this.huntRemaining-=dt;
  }

  private begin(b:Crawler,kind:Attack,player:T.Vector3) {
    b.strikes++;
    const lashSide=kind==="lash" ? Math.sign(delta(b.back.yaw+PI,bearing(b.back.pos,player))) : 0;
    b.attack={kind,windup:tempo[kind].windup,age:0,target:player.clone(),spent:false,lashSide};
    // Count from the windup so an interrupted bite cannot immediately restart.
    if(kind==="pincers")b.pincerRest=tempo.pincers.repeatAfter;
    if(kind==="charge") {
      b.chargeRest=7;
      this.chargeUsed=true;
    }
    this.fx.sound?.("hiss",kind==="pincers" || kind==="charge" ? b.head.mouth : b.tail.tip);
    this.nextAttack=this.time+1.52-.068*Math.max(0,this.pack.length-1);
  }

  private steer(b:Crawler,player:T.Vector3,dt:number) {
    const {front,back,scale,attack}=b;
    const origin=front.pos;
    const before=attack ? attack.age/attack.windup : 0;
    const aim=attack?.target ?? player;
    // Bites commit before release. A charge can still bend a little as
    // the head accelerates, then the spine commits to the final bearing.
    const bracing=attack?.kind==="lash" || attack?.kind==="sting";
    if(attack && !bracing && before<.68)attack.target.copy(player);
    const steering=attack?.kind==="charge" && !attack.spent && before>=.68 &&
      attack.age<attack.windup+chargeRamp*tempo.charge.thrust;
    if(steering)aim.lerp(player,-Math.expm1(-dt*8));
    const distance=flat(origin,aim), separation=distance/scale;
    const desired=bearing(origin,aim);
    const entrance=this.entrance;
    if(entrance) {
      // Bound the walk in case the player runs away or a tree blocks
      // the approach. Once planted, track with the neck and eyes.
      if(entrance.stare>0 || distance<=stareDistance || entrance.walk>=(this.walkSeconds ?? 4)) {
        b.speed=0;
        entrance.stare+=dt;
        entrance.turn=damp(entrance.turn,clamp(delta(front.yaw,desired),-.94,.94),7,dt);
        return;
      }
      entrance.walk+=dt;
    }
    const free=!attack && b.flinch<=0;
    const fleeing=free && b.escape>0;
    const circling=free && !fleeing && b!==this.hunter;
    const recovering=Math.max(b.cooldown,b.biteRecovery)>.24;
    const retreat=free && !fleeing && !circling && recovering && separation<3.75;
    const stalk=free && !fleeing && !circling && !recovering && separation<4 && this.nextAttack>this.time;
    const orbit=(b.index%2 ? 1 : -1);
    const weave=.41*sin(this.time*3.54+b.phase)*smooth(separation,3,8);
    let yaw=desired+(free ? weave : 0);
    if(stalk)yaw+=orbit*1.46;
    if(retreat)yaw-=orbit*.39;
    let pace=retreat ? -3.85 : stalk ? 3.94 : 5.08+5.57*smooth(separation,4,10);
    if(entrance) {
      yaw=desired+.14*sin(entrance.walk*3.6)*smooth(distance,stareDistance,stareDistance+2.8);
      const stride=this.walkSeconds
        ? clamp((distance-stareDistance)/(crawlSpeed*Math.max(.2,this.walkSeconds-entrance.walk)),.32,2.75)
        : 2.75*(.24+.76*smooth(distance,stareDistance,stareDistance+1.7));
      pace=stride*smooth(entrance.walk,0,.38);
    } else if(fleeing) {
      const away=desired+PI;
      yaw=away+clamp(delta(away,b.sector),-.94,.94);
      pace=10.78;
    } else if(circling) {
      const azimuth=bearing(player,origin);
      const gap=delta(azimuth,b.sector);
      // Advance along the circumference instead of cutting across the player.
      const step=azimuth+clamp(gap,-.98,.98);
      const radius=9.1+.48*this.pack.length+.5*sin(this.time*1.68+b.phase);
      this.waypoint.set(player.x+sin(step)*radius,0,player.z+cos(step)*radius);
      yaw=bearing(origin,this.waypoint);
      pace=clamp(flat(origin,this.waypoint)*3.35,.47,10.46);
      if(separation<3.98 && Math.abs(delta(front.yaw,desired))<1.1) {
        yaw=desired;
        pace=-3.3;
      }
    } else if(free && this.chargeDelay>0 && separation>=5) {
      // Ease into a stalking distance during the camera lead-in. Rushing
      // straight through this band would turn every opener into a bite.
      const standOff=this.bodies.length===1 ? stareDistance : 7.5;
      pace*=smooth(distance,standOff,standOff+4.5);
    } else if(free && b.pincerRest>0 && !recovering && separation<5) {
      // Ease back into biting range without running over the player or
      // winding the long spine into a tight orbit during the extra wait.
      yaw=desired;
      pace=clamp((separation-3.2)*2.4,-3.85,5.08);
    }
    let rate=free ? (fleeing ? 8.1 : circling ? 6.35 : 4.58) : (attack && !bracing && before<.76 ? 2.2 : 0);
    const turn=delta(front.yaw,yaw);
    if(steering) {
      const progress=(attack.age-attack.windup)/tempo.charge.thrust;
      rate=chargeSteerRate*(1-smooth(progress,.36,chargeRamp))*(1-smooth(Math.abs(turn),.55,.94));
    }
    // Let the far end finish the turn before winding any tighter. Otherwise
    // a pivot of the head drags the entire extended tail sideways at once.
    if(rate>0 && b.length>5) {
      let winding=0;
      for(const ring of b.segments)winding=Math.max(winding,(front.yaw-ring.yaw)*Math.sign(turn));
      rate*=1-.84*smooth(winding,2.05,PI);
      // After overshooting a charge, let the head turn into biting range
      // instead of orbiting faster than the long spine can turn.
      if(!fleeing && !circling && separation<5 && Math.abs(turn)>.7)
        pace=Math.min(pace,.65*rate*separation*scale);
    }
    front.yaw+=clamp(turn,-rate*dt,rate*dt);
    const reverse=fleeing && Math.abs(turn)>1.82;
    const speed=!free ? 0 : crawlSpeed*(reverse ? -4.8 : pace*(1-.86*smooth(Math.abs(turn),.4,2.27)));
    b.speed=damp(b.speed,speed,free ? 8.2 : 16,dt);
    let travel=b.speed*dt;
    if(attack?.kind==="charge") {
      // Brace, then launch along the current bearing. Integrate displacement
      // across frame boundaries so the rush has the same reach at low FPS.
      const {windup,thrust}=tempo.charge;
      const surge=(t:number)=>chargeDistance*chargeProgress((t-windup)/thrust)-.83*smooth(t,.04,windup*.9);
      travel+=surge(attack.age)-surge(attack.age-dt);
    }
    if(attack?.kind==="pincers") {
      const {windup,thrust}=tempo.pincers;
      const lunge=(t:number)=>smooth(t,windup,windup+thrust);
      const pull=(t:number)=>smooth(t,0,windup*.85);
      travel+=scale*(1.55*(lunge(attack.age)-lunge(attack.age-dt))-.32*(pull(attack.age)-pull(attack.age-dt)));
    }
    origin.x+=sin(front.yaw)*travel;
    origin.z+=cos(front.yaw)*travel;
    origin.addScaledVector(b.impulse,dt);
    b.impulse.multiplyScalar(Math.exp(-5.6*dt));
    if(free)origin.addScaledVector(b.push,dt);
    if(fleeing) {
      // The newborn can be facing straight into the player. Scuttle
      // sideways while its long spine catches up with the turn.
      const crab=dt*crawlSpeed*3.7*smooth(Math.abs(turn),.88,1.85);
      origin.x-=sin(desired)*crab;
      origin.z-=cos(desired)*crab;
    }

    this.followSpine(b,dt);
  }

  // Draw the long body back with the pincers. Carry the rings along
  // before applying the joint limits so they cannot buckle on reversal.
  haul(b:Crawler,dt:number,movement:T.Vector3,grip:number) {
    this.entrance=undefined;
    b.attack=undefined;
    b.grip=grip;
    if(grip)for(let i=1;i<b.length;i++)b.segments[i].pos.add(movement);
    this.followSpine(b,dt);
  }

  private followSpine(b:Crawler,dt:number) {
    const {front,back,scale,attack}=b, origin=front.pos;
    const bracing=attack?.kind==="lash" || attack?.kind==="sting";
    // Keep all spine tangents within one moving half-plane. A joint limit
    // alone permits a complete loop. With a half-turn at most, the whole
    // chain progresses along a common axis, even during a flank lash.
    const spacing=.96*scale;
    this.fx.slide?.(origin,.61*scale);
    let low=front.yaw, high=front.yaw;
    for(let i=1;i<b.length;i++) {
      const ring=b.segments[i],lead=b.segments[i-1];
      const bend=delta(lead.yaw,bearing(ring.pos,lead.pos));
      const min=Math.max(lead.yaw-jointLimit,high-PI),max=Math.min(lead.yaw+jointLimit,low+PI);
      ring.yaw=clamp(lead.yaw+bend,min,max);
      ring.pos.set(lead.pos.x-spacing*sin(ring.yaw),0,lead.pos.z-spacing*cos(ring.yaw));
      if(this.fx.slide) {
        const {x,z}=ring.pos;
        this.fx.slide(ring.pos,.56*scale);
        if(x!==ring.pos.x || z!==ring.pos.z) {
          // Project the tree correction back onto the permitted arc.
          ring.yaw=clamp(lead.yaw+delta(lead.yaw,bearing(ring.pos,lead.pos)),min,max);
          ring.pos.set(lead.pos.x-spacing*sin(ring.yaw),0,lead.pos.z-spacing*cos(ring.yaw));
        }
      }
      low=Math.min(low,ring.yaw);
      high=Math.max(high,ring.yaw);
    }
    // The abdomen stays planted. Pivot the fork through a short arc
    // around the original target, never reaching up along the torso.
    const rest=back.yaw+PI;
    let tailAim=rest;
    if(bracing) {
      const t=(attack.age-attack.windup)/tempo[attack.kind].thrust;
      const sweep=attack.lashSide*(.94*smooth(t,.08,1.1)-.54);
      const offset=clamp(delta(rest,bearing(back.pos,attack.target))+sweep,-tailArc,tailArc);
      const reach=clamp(flat(back.pos,attack.target)/scale,1.05,tailReach)*scale;
      tailAim+=offset;
      b.stingTarget.set(back.pos.x+sin(tailAim)*reach,groundY+(attack.lashSide ? 1.2 : .956)*scale,back.pos.z+cos(tailAim)*reach);
    }
    b.tail.yaw+=clamp(delta(b.tail.yaw,tailAim)*(1-Math.exp(-7*dt)),-6.1*dt,6.1*dt);
  }

  private pose(b:Crawler,dt:number,listener?:T.Vector3) {
    const a=b.attack;
    const time=this.time+b.phase, size=b.scale;
    const entrance=this.entrance, stare=entrance?.stare ?? 0;
    const tension=smooth(stare,0,.36)*(1-smooth(stare,1.79,stareDuration));
    let phase=a ? (a.age-a.windup)/tempo[a.kind].thrust : -10;
    // Fit the brace and release to their own windows, so a longer rush
    // still starts and ends in the crawling pose.
    if(a?.kind==="charge") {
      if(phase<0)phase=3.6*(a.age/a.windup-1);
      if(phase>1)phase=1+2.61*(a.age-a.windup-tempo.charge.thrust)/tempo.charge.recover;
    }
    const load=smooth(phase,-3.6,-.07)*(1-smooth(phase,0,.88));
    const lash=a?.kind==="lash";
    const charge=a?.kind==="charge", bite=a?.kind==="pincers" || charge;
    const extension=charge ? chargeProgress(phase) : smooth(phase,0,lash ? .55 : 1);
    const thrust=extension*(1-smooth(phase,1.29,lash ? 2.78 : 3.61));
    const fold=smooth(b.defeat,0,.53);
    for(let i=0;i<b.length;i++){
      const ring=b.segments[i];
      const lift=charge ? -.073*load*Math.exp(-i*.55) :
        bite ? load*.21*Math.exp(-i*1.35) : load*.19*Math.exp(-(b.length-1-i));
      const foldAt=smooth(b.defeat-.034*i,0,.53);
      const twist=foldAt*(1-.88*smooth(b.defeat,1,2));
      const ripple=tension ? tension*sin(stare*7.3-i*.88) : 0;
      const palm=ring.pose(dt,size,time,lift+.29*sin(time*17-i)*twist,foldAt,ripple);
      if(!b.hp || !dt || ring.pace<.35)continue;
      if(palm){
        this.fx.crawl?.(palm,ring.direction,ring.pace,size,true);
        // All fragments share the same sound budget. Favor a hand near
        // the player over a whole row of simultaneous distant contacts.
        if(listener && this.time>=this.nextClack && (!this.nearestPalm ||
            palm.distanceToSquared(listener)<this.nearestPalm.distanceToSquared(listener))){
          this.nearestPalm=palm;
          this.clackSpeed=ring.pace;
          this.clackSize=size;
        }
      }
      ring.dragDistance+=dt*ring.pace;
      const plume=charge && phase>=0 && phase<1.15 && i<3;
      const spacing=plume ? .55 : 1.67*size;
      if(ring.dragDistance>spacing) {
        ring.dragDistance%=spacing;
        this.fx.crawl?.(ring.pos,ring.direction,ring.pace,plume ? 1.65*size : size,false);
      }
    }
    b.head.age+=dt;
    b.tail.age+=dt;
    // A quick pair, a held gape, then one last snap. Keep the tips
    // together across the contact frame even at low rendering rates.
    let clench=0;
    if(stare>0)for(const contact of jawContacts) {
      const t=stare-contact;
      clench=Math.max(clench,smooth(t,-.095,0)*(1-smooth(t,.064,.21)));
    }
    b.head.pose(b.front,time,b.head.original ? elderSize : .925,bite?load:0,charge ? .42*thrust : bite ? thrust : 0,
      bite?smooth(phase,.39,.964)*(1-smooth(phase,1.46,2.76)):0,fold,
      b.grip ? {tension:b.grip,turn:0,clench:b.grip} :
        entrance && tension ? {tension,turn:entrance.turn,clench} : undefined);
    if(entrance && listener && entrance.clicks<jawContacts.length && stare>=jawContacts[entrance.clicks]) {
      entrance.clicks++;
      this.fx.sound?.("clack",b.head.mouth);
    }
    b.tail.pose(b.segments,b.head.skull.position,size,time,bite?0:load,bite?0:thrust,b.stingTarget,fold,a?.lashSide ?? 0);
  }

  private closestContact(start:T.Vector3,end:T.Vector3,player:T.Vector3) {
    // A stopped head has no sweep. Projecting onto a zero-length line
    // would return NaN and let even a distant player pass the radius test.
    if(start.distanceToSquared(end)<1e-12)return this.touch.copy(end);
    return this.line.set(start,end).closestPointToPoint(this.scratch.copy(player).setY(end.y),true,this.touch);
  }

  private contact(b:Crawler,player:T.Vector3) {
    const a=b.attack!;
    const phase=(a.age-a.windup)/tempo[a.kind].thrust;
    const lash=a.kind==="lash";
    if(a.kind==="charge") {
      if(a.spent || phase<0 || phase>1.03 || player.y>1.23*b.scale)return;
      // A frame can span the entire player. Sweep the head, not the
      // following thirty rings, so a single rush can only launch once.
      const touch=this.closestContact(this.previousHead,b.head.mouth,player);
      const chargeHalfWidth=headHitboxScale*(.83*b.scale+.24);
      if(flat(touch,player)>chargeHalfWidth)return;
      a.spent=true;
      return {source:b.head.skull,direction:new T.Vector2(sin(b.front.yaw),cos(b.front.yaw)),
        damage:31*b.damageScale,weight:heavyAttacks.charge};
    }
    if(a.spent || phase<(lash ? .35 : .48) || phase>1.25)return;
    const sting=a.kind!=="pincers";
    const r=b.scale;
    // Each hook can sweep across the player between frames. The pair
    // shares a single hit, but the empty space between them cannot hit.
    let source=b.head.skull, hook=-1;
    if(sting) {
      if(flat(b.back.pos,player)>tailRange*r+.24)return;
      for(let i=0;i<2;i++){
        const p=b.tail.tips[i];
        const touch=this.closestContact(b.tail.previousTips[i],p,player);
        if(flat(touch,player)>.56*r+.24 || touch.y<player.y-.07 || touch.y>player.y+2.02)continue;
        source=b.tail.barbs[i];
        hook=i;
        break;
      }
      if(hook<0)return;
    } else {
      this.here.lerpVectors(b.head.tips[0],b.head.tips[1],.5);
      const mouth=b.head.mouth;
      const touch=this.closestContact(mouth,this.here,player);
      const biteRadius=headHitboxScale*(.69*r+.24);
      if(flat(touch,player)>biteRadius || touch.y<player.y-.07 || touch.y>player.y+2.02)return;
    }
    a.spent=true;
    const from=sting ? b.back.pos : b.front.pos;
    const direction=new T.Vector2(player.x-from.x,player.z-from.z).normalize();
    if(lash){
      const p=b.tail.tips[hook],prev=b.tail.previousTips[hook];
      direction.set(p.x-prev.x,p.z-prev.z).normalize();
    }
    return {source,direction,
      damage:(sting ? 26 : 19)*b.damageScale,
      weight:sting ? heavyAttacks.acid : bossStagger};
  }

  emitHeat(heat:HeatHaze) {
    for(const b of this.bodies) {
      const a=b.attack;
      if(!a || a.kind==="pincers")continue;
      const windup=a.age/a.windup, release=(a.age-a.windup)/tempo[a.kind].thrust;
      const strength=heavyHeat(windup,release);
      if(strength>0)heat.pulseAt(a.kind==="charge" ? b.head.mouth : b.tail.tip,.89*b.scale,1.85*windup,strength);
    }
  }

  private rupture(b:Crawler,dt:number) {
    if(b.head.original)for(const [i,index] of deathJets.entries()) {
      const at=burstTime*(.05+.26*i);
      if(b.defeat-dt>=at || b.defeat<at)continue;
      const ring=b.segments[index];
      this.fx.ichor?.("jet",ring.shell.position,ring.yaw+(i%2 ? 1 : -1)*1.23);
    }
    if(b.soloDeath && b.defeat-dt<.14 && b.defeat>=.14) {
      const ring=b.segments[2];
      this.fx.ichor?.("jet",ring.shell.position,ring.yaw+1.23);
    }
    if(b.defeat<b.ruptureAt)return;
    // A surviving child may still have a long, curved body. Distribute
    // goo down its spine, but give the whole brood a single blast sound.
    const event=b.head.original ? "burst" : b.soloDeath ? "death" : "broodBurst";
    for(let i=0;i<b.length;i+=minimumLength) {
      const ring=b.segments[i+1], next=b.segments[i+2];
      const center=this.here.lerpVectors(ring.shell.position,next.shell.position,.5);
      // Direct kills already return blood from the killing blow. A child
      // that falls with the original returns it from just its first burst.
      this.fx.ichor?.(event,center,ring.yaw,event==="broodBurst" && i===0);
      if(b.head.original)this.fx.sound?.("burst",center);
      else if(b.soloDeath)this.fx.sound?.("childBurst",center);
    }
    b.visitSurface(part=>part.visible=false);
  }

  // Any strike that misses the hunted fighter can still catch their partner.
  update(dt:number,player:T.Vector3,active:boolean,partner?:T.Vector3) {
    this.time+=dt;
    this.nearestPalm=undefined;
    for(let i=this.fallenArms.length-1;i>=0;i--)
      if(!this.fallenArms[i].update(dt))this.fallenArms.splice(i,1);
    let hit:ReturnType<CentipedeBoss["contact"]>, struck:0|1=0;
    if(active)this.surround(player,dt);
    // The hunter gets first choice. Everyone else can only defend locally.
    if(active && !this.follows && !this.entrance && this.time>=this.nextAttack) {
      for(let i=0;i<this.bodies.length;i++) {
        const b=this.bodies[(this.hunter.index+i)%this.bodies.length];
        if(!b.hp || b.escape>0 || b.cooldown>0 || b.flinch>0 || b.attack)continue;
        const canCharge=b===this.hunter && this.chargeDelay<=1e-8 &&
          (b.head.original || (!this.chargeUsed && !this.pack.some(other=>other.attack?.kind==="charge")));
        const kind=b.choose(player,canCharge);
        if(!kind)continue;
        this.begin(b,kind,player);
        break;
      }
    }
    for(const b of this.bodies) {
      if(!b.hp) {
        if(b.defeat>=b.ruptureAt)continue;
        b.head.gaze.stop();
        b.defeat+=dt;
        for(const ring of b.segments)ring.pos.addScaledVector(b.impulse,dt);
        b.impulse.multiplyScalar(Math.exp(-4.5*dt));
        this.pose(b,dt);
        this.rupture(b,dt);
        continue;
      }
      b.scale=damp(b.scale,.62+.52*Math.sqrt(b.length/segmentCount),3.8,dt);
      b.flinch-=dt;
      b.cooldown-=dt;
      b.pincerRest-=dt;
      b.biteRecovery-=dt;
      b.chargeRest-=dt;
      if(!b.attack)b.escape-=dt;
      b.push.set(0,0,0);
      for(const other of this.bodies) {
        if(!other.hp || other===b)continue;
        for(const p of other.hull) {
          const away=this.scratch.subVectors(b.front.pos,p.point).setY(0);
          const depth=2.65*b.scale+p.radius*other.scale+1.2-away.length();
          if(depth>0)b.push.addScaledVector(away.normalize(),2.61*depth);
        }
      }
      b.push.clampLength(0,4.2);
      const a=b.attack;
      if(a)a.age+=dt;
      if(a?.kind==="charge")this.previousHead.copy(b.head.mouth);
      if(this.follows)this.keepPosts(b,dt);
      if(active)this.steer(b,player,dt);
      this.pose(b,dt,active ? player : undefined);
    }
    if(active)this.spacePack();
    for(const b of this.bodies) {
      if(!b.hp)continue;
      const a=b.attack;
      if(b.head.original)b.head.gaze.track(player,dt);
      if(a && active) {
        const {windup}=a, {thrust,recover}=tempo[a.kind];
        if(a.age>=windup && a.age-dt<windup){
          const forward=a.kind==="pincers" || a.kind==="charge";
          const end=forward ? b.front : b.back;
          this.fx.sound?.(a.kind,forward ? b.head.mouth : b.tail.tip);
          this.fx.dirt?.(end.pos,"push",end.yaw,a.kind==="charge" ? 10 : 3.5);
        }
        if(a.kind==="charge" && a.age>=windup+thrust && a.age-dt<windup+thrust) {
          this.fx.dirt?.(b.front.pos,"land",b.front.yaw,9);
          this.fx.sound?.("dig",b.front.pos);
        }
        if(a.kind==="sting" && a.age>=windup+thrust && a.age-dt<windup+thrust) {
          const at=this.here.copy(b.tail.tip).setY(groundY);
          this.fx.dirt?.(at,"land",b.tail.yaw,4);
          this.fx.sound?.("dig",at);
        }
        if(!hit){
          hit=this.contact(b,player);
          if(!hit && partner && (hit=this.contact(b,partner)))struck=1;
        }
        if(a.age>windup+thrust+recover){
          b.attack=undefined;
          // Preserve the usual retreat and wait before a different attack.
          // Chained bites use their own clock from the start of the windup.
          if(a.kind==="pincers")b.biteRecovery=1.11;
          else b.cooldown=1.11;
        }
      }
    }
    if(this.nearestPalm) {
      this.fx.clack?.(this.nearestPalm,this.clackSpeed,this.clackSize);
      this.nextClack=this.time+.088-.048*smooth(this.clackSpeed,1,10)+.009*sin(this.time*43);
    }
    if(this.entrance && this.entrance.stare>=stareDuration)this.entrance=undefined;
    // Start the opening grace period once the head plants. A longer walk
    // mustn't spend the player's reaction time before the stare even begins.
    if(active && (!this.entrance || this.entrance.stare>0))this.chargeDelay=Math.max(0,this.chargeDelay-dt);
    this.updateFringe(dt);
    return hit && {...hit,struck};
  }

  dispose() {
    this.wounds.dispose();
    this.setae.dispose();
    this.sideburns.dispose();
    this.model.dispose();
  }
}
