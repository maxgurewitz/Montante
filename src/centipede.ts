import * as T from "three";
import { CentipedeSculpt } from "./centipedeSculpt";
import { ElderHead, FallenArm, Segment, StingTail } from "./centipedeRig";
import { CentipedeSetae } from "./centipedeSetae";
import { EnemyWounds } from "./enemyWounds";
import { bossStagger, heavyAttacks, heavyHeat } from "./heavyAttack";
import type { HeatHaze } from "./heatHaze";
import type { BladeVolume } from "./swordHitbox";
import type { Blow } from "./sever";
import type { CentipedeWound } from "./rules/centipede";
import { nth, type Entity } from "./rules/ecs";
import { fx } from "./rules/effects";
import { drawBlood } from "./rules/gifts";
import { centipede, CentipedeEntrance, Crawler as CrawlerBody, crawlers, Facing, Health, Lunging, Pack, PartOf, Position, Ring, rings,
  type CrawlerRow } from "./rules/schema";
import { wood } from "./rules/wood";
import clips from "./combat-foley.json";
import { groundY } from "./world";

const {sin,cos,PI,hypot,atan2} = Math;
const {smoothstep:smooth,clamp,damp}=T.MathUtils;
const delta=(a:number,b:number)=>atan2(sin(b-a),cos(b-a));
const bearing=(from:T.Vector3,to:T.Vector3)=>atan2(to.x-from.x,to.z-from.z);
const flat=(a:T.Vector3,b:T.Vector3)=>hypot(a.x-b.x,a.z-b.z);
const v=()=>new T.Vector3();
const minimumLength=4, maxBodies=crawlers.size, segmentCount=rings.size, jointLimit=.59;
const elderSize=1.14;
const originalHits=8, childHits=2;
// Each remaining fork costs two limbs and adds one child. The original
// head keeps its own health when a new branch is split from its body. Only
// that head is weaker in an early fight: the forks follow from the rings.
function vitality(length:number,original:boolean,strength=1) {
  const forks=length/minimumLength-1;
  return (2+childHits)*forks+(original ? Math.round(originalHits*strength) : childHits);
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
export type CentipedeCue = Attack | "hiss" | "split" | "squeal" | "burst" | "childDeath" | "childBurst" | "dig" | "clack";
// A pistol ball counts like a slam. A blast has no stroke number of its own.
export type CentipedeBlow = "sword" | "slam" | "shot" | "blast";
export interface CentipedeOutcome { severed:boolean; split:boolean; killed:boolean }
export type SegmentHit={body:Crawler;index:number;mesh:T.Mesh;point:T.Vector3};

// One crawler, under the names the rules use. It keeps nothing of its own from
// one tick to the next: the numbers are in its rows, and which rings, arms and
// tail it has is read from them again by fit().
export class Crawler {
  readonly id:Entity;
  readonly row:CrawlerRow;
  readonly segments:Segment[]=[];
  readonly hull:{point:T.Vector3;radius:number}[]=[];
  // Worked out from the start each tick.
  readonly push=v();
  readonly correction=v();
  readonly phase:number;
  constructor(readonly index:number,readonly head:ElderHead,private readonly rings:readonly Segment[],
    private readonly tails:readonly StingTail[]) {
    this.id=nth(crawlers,index);
    this.row=CrawlerBody.of(this.id);
    this.phase=2.39*index;
  }
  get hp() {return Health.get(this.id)?.left ?? 0;}
  set hp(left:number) {Health.of(this.id).left=left;}
  get attack() {return Lunging.get(this.id);}
  get scale() {return this.row.scale;}
  get speed() {return this.row.speed;}
  get tail() {return this.tails[this.row.tail];}
  get ruptureAt() {return this.row.soloDeath ? childBurstTime : burstTime;}
  get front() {return this.segments[0];}
  get back() {return this.segments[this.segments.length-1];}
  get length() {return this.segments.length;}
  get damageScale() {return this.head.original ? 1 : .5;}

  // A split hands over the hind half, so the rings stay in the order of their
  // numbers from head to tail.
  fit() {
    const {segments,head,tail}=this, seen=this.hp>0 || this.row.defeat<this.ruptureAt;
    segments.length=0;
    for(const e of PartOf.from(this.id))segments.push(this.rings[e-rings.first]);
    for(const [i,ring] of segments.entries())ring.fit(i===0,i%2===1 ? this.index+1 : 0,seen);
    for(const mesh of head.parts)mesh.visible=seen;
    for(const mesh of tail.parts)mesh.visible=seen;
    this.fitHull();
  }

  // Track the actual animated ends as well as the whole spine. The
  // radii include the reach of the walking hands and a clear strip of dirt.
  private fitHull() {
    this.hull.length=0;
    for(const r of this.segments)this.hull.push({point:r.pos,radius:2.03});
    this.hull.push({point:this.head.skull.position,radius:1.62},
      {point:this.tail.fork,radius:1.66});
    for(const tip of this.tail.tips)this.hull.push({point:tip,radius:.98});
  }

  separateHull() {
    const d=this.correction;
    if(!d.lengthSq())return;
    // The planted palms stay in world space for the next step.
    for(const ring of this.segments)ring.pos.add(d);
    this.row.shift.add(d);
    this.carry(d);
    d.set(0,0,0);
  }
  // Translate the articulated pose together, preserving joint lengths.
  carry(d:T.Vector3) {
    const {head,tail}=this;
    this.visitSurface(mesh=>mesh.position.add(d));
    head.mouth.add(d);
    for(const tip of head.tips)tip.add(d);
    tail.fork.add(d);
    for(const tip of tail.tips)tip.add(d);
    tail.tip.add(d);
  }

  choose(player:T.Vector3,canCharge=true):Attack|undefined {
    const a=this.front,b=this.back;
    const near=flat(player,a.pos)/this.scale, rear=flat(player,b.pos)/this.scale;
    const angle=Math.abs(delta(a.yaw,bearing(a.pos,player)));
    const behind=Math.abs(delta(b.yaw+PI,bearing(b.pos,player)));
    if(this.row.pincerRest<=1e-8 && near<=3.98 && angle<.78)return "pincers";
    if(this.row.biteRecovery>0)return;
    // Only guard the rump. Someone passing the tail can leave during
    // the windup, but lingering beside either hook invites a short sweep.
    if(rear<=tailRange && behind<=tailArc)return behind<.86 ? "sting" : "lash";
    if(canCharge && this.row.chargeRest<=0 && near>=5 && near*this.scale<=14 && angle<.73)return "charge";
  }

  // Return the actual ring that carries a struck hand, head or tail.
  visitSurface(test:(mesh:T.Mesh,index:number)=>void) {
    for(let i=0;i<this.length;i++)for(const part of this.segments[i].parts)test(part,i);
    for(const mesh of this.head.parts)test(mesh,0);
    for(const mesh of this.tail.parts)test(mesh,this.length-1);
  }
}

// The whole centipede. The rules share one bare copy between all games. It is
// posed from the rows of whichever game was entered: recall() puts it back as
// it stood at the end of the last tick, before anything is measured on it.
//
// The screen has a dressed copy with wounds, hairs, eyes and a beard. Its
// joints are laid out from the bare copy's, and dress() does the rest. A game
// has to exist before either is built.
export class CentipedeBoss {
  static readonly entryDistance=stareDistance+7.5;
  private readonly model:CentipedeSculpt;
  private readonly setae?:CentipedeSetae;
  private readonly sideburns?:CentipedeSetae;
  readonly root:T.Group;
  readonly bones:readonly {node:T.Mesh}[];
  // Every part in the order it was made, which is the same in both copies.
  readonly joints:readonly T.Mesh[];
  readonly wounds=new EnemyWounds(false,"teal");
  private readonly fallenArms:FallenArm[]=[];
  private readonly rings:readonly Segment[];
  private readonly tails:readonly StingTail[];
  private readonly crawlers:readonly Crawler[];
  // Everyone in the fight, living and dead, in order of birth.
  readonly bodies:Crawler[]=[];
  get maximum() {return vitality(segmentCount,true,this.mind.strength);}
  readonly size=1.52;
  private readonly mind=Pack.of(centipede);
  readonly deathPosition=this.mind.deathAt;
  private nearestPalm?:T.Vector3;
  private clackSpeed=0;
  private clackSize=1;
  private clock=0;
  private readonly waypoint=v();
  private readonly scratch=v();
  private readonly here=v();
  private readonly line=new T.Line3();
  private readonly bounds=new T.Box3();
  private readonly touch=v();
  private readonly previousHead=v();
  get hp() {return this.bodies.reduce((sum,b)=>sum+b.hp,0);}
  private get entrance() {return CentipedeEntrance.get(centipede);}
  get walkingIn() {return this.entrance?.stare===0;}
  get dead() {return this.bodies.every(b=>b.hp<=0);}
  get burstPending() {return !this.bodies[0].hp && this.bodies[0].row.defeat<burstTime;}
  get hunter() {return this.crawlers[this.mind.hunter-crawlers.first];}
  private get pack() {return [...this.mind.formation].map(e=>this.crawlers[e-crawlers.first]);}

  constructor(bare=false) {
    const model=this.model=new CentipedeSculpt(bare);
    this.root=model.root;
    this.bones=model.bones;
    this.rings=Array.from({length:segmentCount},(_,i)=>new Segment(model,i));
    const heads:ElderHead[]=[], tails:StingTail[]=[];
    // Keep shadow casters, skin cells and shared GPU buffers fixed on a split.
    for(let i=0;i<maxBodies;i++){
      heads.push(new ElderHead(model,i,bare));
      tails.push(new StingTail(model));
    }
    this.tails=tails;
    this.crawlers=heads.map((head,i)=>new Crawler(i,head,this.rings,tails));
    this.joints=model.bones.map(({node})=>node);
    if(bare)return;
    this.setae=new CentipedeSetae([...this.rings]);
    this.sideburns=new CentipedeSetae(heads);
    this.root.add(this.setae.mesh,this.sideburns.mesh);
  }

  // `seconds` is how long the walk and the stare take together.
  raise(entry:T.Vector3,heading:number,seconds?:number,strength=1) {
    Pack.add(centipede).strength=strength;
    CentipedeEntrance.add(centipede).walkSeconds=seconds && seconds-stareDuration;
    const {id}=this.crawlers[0];
    CrawlerBody.add(id,{scale:elderSize});
    Health.add(id,{left:this.maximum,most:this.maximum});
    PartOf.set(id,centipede);
    this.mind.hunter=id;
    for(const [i,ring] of this.rings.entries()) {
      Position.add(ring.id);
      Facing.add(ring.id);
      Ring.add(ring.id);
      PartOf.set(ring.id,id);
      ring.yaw=heading+.63*sin(i*.51);
      const from=i ? this.rings[i-1].pos : entry;
      const step=i ? -.96*elderSize : 0;
      ring.pos.set(from.x+step*sin(ring.yaw),0,from.z+step*cos(ring.yaw));
      ring.row.prior.copy(ring.pos);
      ring.row.phase=ring.row.dragDistance=(i*.196)%1;
    }
    this.fit();
    const [body]=this.bodies;
    body.row.tailYaw=body.back.yaw+PI;
    this.pose(body,0);
    this.root.updateMatrixWorld(true);
  }

  // Which parts belong to whom in the game that was entered.
  fit() {
    const {bodies}=this;
    bodies.length=0;
    for(const b of this.crawlers) {
      if(CrawlerBody.has(b.id)) {
        bodies.push(b);
        continue;
      }
      // This head has not grown yet, nor the tail that comes with it.
      for(const mesh of b.head.parts)mesh.visible=false;
      for(const mesh of this.tails[b.index].parts)mesh.visible=false;
    }
    for(const b of bodies)b.fit();
  }

  // Put the skeleton back as it stood at the end of the last tick.
  recall() {
    this.fit();
    for(const b of this.bodies)this.pose(b,0,undefined,true);
    this.root.updateMatrixWorld(true);
  }

  // Every division spills as much blood as a kill does.
  private split(body:Crawler,by?:Entity) {
    const seam=body.length/2;
    const tailHp=vitality(seam,false);
    const left=body.segments[seam-1],right=body.segments[seam];
    drawBlood(by);
    fx.centipedeSpill("split",this.here.lerpVectors(left.shell.position,right.shell.position,.5),right.yaw,true);
    const child=this.crawlers[this.bodies.length], ours=body.row, theirs=child.row;
    // The tail leaves with the rings it grew on. Each half grows the end it
    // has lost.
    CrawlerBody.add(child.id,{scale:ours.scale,lastSwing:ours.lastSwing,headAge:0,
      tail:ours.tail,tailAge:ours.tailAge,tailYaw:ours.tailYaw});
    Health.add(child.id,{left:tailHp,most:tailHp});
    PartOf.set(child.id,centipede);
    for(const ring of body.segments.slice(seam))PartOf.set(ring.id,child.id);
    ours.tail=child.index;
    ours.tailAge=0;
    body.hp-=tailHp;
    ours.legLosses=0;
    this.fit();
    const side=child.index%2===1 ? 1 : -1;
    const yaw=child.front.yaw;
    ours.tailYaw=body.back.yaw+PI+.66*side;
    child.front.yaw+=.67*side;
    theirs.impulse.set(cos(yaw)*side*3.8-sin(yaw)*3,0,-sin(yaw)*side*3.8-cos(yaw)*3);
    ours.impulse.addScaledVector(theirs.impulse,-.57);
    ours.flinch=.18;
    theirs.flinch=.24;
    ours.escape=1.16;
    theirs.escape=1.32;
    ours.cooldown=1.53;
    theirs.cooldown=1.74;
    Lunging.remove(body.id);
    if(this.hunter.head.original)this.passHunt();
    this.mind.regroup=true;
    this.pose(body,0);
    this.pose(child,0);
    this.root.updateMatrixWorld(true);
    fx.centipedeSound("split",child.front.pos);
    return child;
  }

  bladeContacts(volume:BladeVolume,strike:number,within:(p:T.Vector3)=>boolean) {
    const hits:SegmentHit[]=[];
    for(const body of this.bodies) {
      if(body.hp<=0 || body.row.lastSwing===strike)continue;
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
      if(best>radius*radius)this.stagger(body,center);
      else hits.push(hit);
    }
    return hits;
  }

  private collapse(body:Crawler,soloDeath=false) {
    Health.remove(body.id);
    Lunging.remove(body.id);
    body.row.soloDeath=soloDeath;
  }

  damage(hit:SegmentHit,amount:number,blow:Blow,strike?:number,source:CentipedeBlow="sword",by?:Entity):CentipedeOutcome|undefined {
    const {mind}=this;
    let body=hit.body;
    if(body.hp<=0 || strike===body.row.lastSwing)return;
    // A player who closes and hits first starts combat immediately.
    CentipedeEntrance.remove(centipede);
    if(strike!==undefined)body.row.lastSwing=strike;
    const ring=body.segments[hit.index];
    ring.row.recoil=1;
    body.row.impulse.addScaledVector(blow.travel,Math.min(6,2+amount)).y=0;
    // Count each slam strike against the limb budget. If a division
    // happens mid-blow, only the half containing the struck ring takes
    // the remaining cuts. Both halves inherit the same swing ID.
    const cuts=source==="slam" || source==="shot" ? amount : 1;
    let severed=false, split=false;
    for(let i=0;i<cuts && body.hp>0;i++){
      const minimal=body.length===minimumLength;
      const blastBonus=source==="blast" && minimal && body.head.original;
      body.hp=Math.max(0,body.hp-(blastBonus ? 2 : 1));
      const limb=ring.arms.length ? ring : body.segments.reduce((best,other)=>
        other.arms.length && (!best.arms.length || other.pos.distanceToSquared(ring.pos)<best.pos.distanceToSquared(ring.pos))
          ? other : best,ring);
      if(limb.arms.length) {
        const arm=limb.severArm(hit.mesh,blow);
        fx.centipedeSevered(limb.id,arm.side,arm.joints(),limb.shell.scale.x,blow);
        body.row.legLosses++;
        severed=true;
      }
      if(!minimal && body.row.legLosses===2){
        if(!split)fx.centipedeSound("squeal",hit.point);
        const child=this.split(body,by);
        if(child.segments.includes(ring))body=child;
        split=true;
      }
    }
    if(body.hp && !split)fx.centipedeSound("squeal",hit.point);
    if(body.hp===0) {
      mind.regroup=true;
      mind.deathAt.copy(ring.pos);
      this.collapse(body,!body.head.original);
      if(body.head.original) {
        // The brood falls with its source, even if it hasn't finished
        // splitting. Only the original awards the victory and reward.
        mind.formation.clear();
        mind.hunter=body.id;
        for(const child of this.bodies)if(child.hp>0)this.collapse(child);
      } else {
        fx.centipedeSound("childDeath",body.head.mouth);
        if(body===this.hunter)this.passHunt();
      }
    } else if(!split) {
      if(source!=="sword")this.stagger(body,hit.point);
      else if(!body.attack)body.row.flinch=.21;
    }
    return {severed,split,killed:body.hp===0};
  }

  private stagger(body:Crawler,from:T.Vector3) {
    const {row}=body;
    Lunging.remove(body.id);
    row.cooldown=.78;
    row.flinch=.53;
    row.impulse.subVectors(body.front.pos,from).setY(0).normalize().multiplyScalar(4);
  }

  shockwave(center:T.Vector3,previous:number,next:number,strike:number) {
    for(const body of this.bodies) {
      if(body.hp<=0 || body.row.lastSwing===strike)continue;
      const d=Math.max(0,Math.min(...body.segments.map(r=>flat(r.pos,center)))-.65*body.scale);
      if(d>=previous && d<next)this.stagger(body,center);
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
    const {pack}=this;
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
        const growth=Math.min(a.row.headAge,a.row.tailAge,b.row.headAge,b.row.tailAge);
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
          x=d>1e-5 ? dx/d : cos(a.row.sector);
          z=d>1e-5 ? dz/d : -sin(a.row.sector);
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
    const {mind}=this, count=this.bodies.length;
    let next=this.bodies[0];
    for(let i=1;i<=count;i++) {
      const b=this.bodies[(this.hunter.index+i)%count];
      if(b.hp>0 && !b.head.original){next=b;break;}
    }
    mind.hunter=next.id;
    mind.huntRemaining=huntDuration+overrun;
    mind.chargeDelay=chargeGrace;
    mind.chargeUsed=false;
  }

  private surround(player:T.Vector3,dt:number) {
    const {mind}=this;
    if(mind.regroup) {
      mind.regroup=false;
      const pack=this.bodies.filter(b=>b.hp>0);
      for(const b of pack)b.row.sector=bearing(player,b.front.pos);
      if(pack.length>1) {
        // Preserve circular order and choose the rotation of the formation
        // that requires the least displacement from the current bearings.
        pack.sort((a,b)=>a.row.sector-b.row.sector);
        const spacing=2*PI/pack.length;
        const phase=pack.reduce((sum,b,i)=>sum+b.row.sector-i*spacing,0)/pack.length;
        for(let i=0;i<pack.length;i++)pack[i].row.sector=phase+i*spacing;
      }
      mind.formation.clear();
      for(const b of pack)mind.formation.add(b.id);
    }
    if(mind.formation.size<2)return;
    for(const b of this.pack)b.row.sector+=dt*.36;
    if(mind.huntRemaining<=1e-8) {
      const outgoing=this.hunter;
      this.passHunt(mind.huntRemaining);
      // Give the next hunter room. Without a retreat, a head already in
      // biting range can keep defending against a stationary player.
      if(outgoing!==this.hunter && flat(outgoing.front.pos,player)<8)outgoing.row.escape=1;
    }
    mind.huntRemaining-=dt;
  }

  private begin(b:Crawler,kind:Attack,player:T.Vector3) {
    const {mind}=this;
    const lashSide=kind==="lash" ? Math.sign(delta(b.back.yaw+PI,bearing(b.back.pos,player))) : 0;
    Lunging.add(b.id,{kind,windup:tempo[kind].windup,target:player,lashSide});
    // Count from the windup so an interrupted bite cannot immediately restart.
    if(kind==="pincers")b.row.pincerRest=tempo.pincers.repeatAfter/mind.strength;
    if(kind==="charge") {
      b.row.chargeRest=7;
      mind.chargeUsed=true;
    }
    fx.centipedeSound("hiss",kind==="pincers" || kind==="charge" ? b.head.mouth : b.tail.tip);
    mind.nextAttack=mind.time+(1.52-.068*Math.max(0,mind.formation.size-1))/mind.strength;
  }

  private steer(b:Crawler,player:T.Vector3,dt:number) {
    const {front,scale,attack,row}=b, {mind,entrance}=this;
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
    if(entrance) {
      // Bound the walk in case the player runs away or a tree blocks
      // the approach. Once planted, track with the neck and eyes.
      if(entrance.stare>0 || distance<=stareDistance || entrance.walk>=(entrance.walkSeconds ?? 4)) {
        row.speed=0;
        entrance.stare+=dt;
        entrance.turn=damp(entrance.turn,clamp(delta(front.yaw,desired),-.94,.94),7,dt);
        return;
      }
      entrance.walk+=dt;
    }
    const free=!attack && row.flinch<=0;
    const fleeing=free && row.escape>0;
    const circling=free && !fleeing && b!==this.hunter;
    const recovering=Math.max(row.cooldown,row.biteRecovery)>.24;
    const retreat=free && !fleeing && !circling && recovering && separation<3.75;
    const stalk=free && !fleeing && !circling && !recovering && separation<4 && mind.nextAttack>mind.time;
    const orbit=(b.index%2 ? 1 : -1);
    const weave=.41*sin(mind.time*3.54+b.phase)*smooth(separation,3,8);
    let yaw=desired+(free ? weave : 0);
    if(stalk)yaw+=orbit*1.46;
    if(retreat)yaw-=orbit*.39;
    let pace=retreat ? -3.85 : stalk ? 3.94 : 5.08+5.57*smooth(separation,4,10);
    if(entrance) {
      yaw=desired+.14*sin(entrance.walk*3.6)*smooth(distance,stareDistance,stareDistance+2.8);
      const stride=entrance.walkSeconds
        ? clamp((distance-stareDistance)/(crawlSpeed*Math.max(.2,entrance.walkSeconds-entrance.walk)),.32,2.75)
        : 2.75*(.24+.76*smooth(distance,stareDistance,stareDistance+1.7));
      pace=stride*smooth(entrance.walk,0,.38);
    } else if(fleeing) {
      const away=desired+PI;
      yaw=away+clamp(delta(away,row.sector),-.94,.94);
      pace=10.78;
    } else if(circling) {
      const azimuth=bearing(player,origin);
      const gap=delta(azimuth,row.sector);
      // Advance along the circumference instead of cutting across the player.
      const step=azimuth+clamp(gap,-.98,.98);
      const radius=9.1+.48*mind.formation.size+.5*sin(mind.time*1.68+b.phase);
      this.waypoint.set(player.x+sin(step)*radius,0,player.z+cos(step)*radius);
      yaw=bearing(origin,this.waypoint);
      pace=clamp(flat(origin,this.waypoint)*3.35,.47,10.46);
      if(separation<3.98 && Math.abs(delta(front.yaw,desired))<1.1) {
        yaw=desired;
        pace=-3.3;
      }
    } else if(free && mind.chargeDelay>0 && separation>=5) {
      // Ease into a stalking distance during the camera lead-in. Rushing
      // straight through this band would turn every opener into a bite.
      const standOff=this.bodies.length===1 ? stareDistance : 7.5;
      pace*=smooth(distance,standOff,standOff+4.5);
    } else if(free && row.pincerRest>0 && !recovering && separation<5) {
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
    row.speed=damp(row.speed,speed,free ? 8.2 : 16,dt);
    let travel=row.speed*dt;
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
    origin.addScaledVector(row.impulse,dt);
    row.impulse.multiplyScalar(Math.exp(-5.6*dt));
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
    CentipedeEntrance.remove(centipede);
    Lunging.remove(b.id);
    b.row.grip=grip;
    if(grip)for(let i=1;i<b.length;i++)b.segments[i].pos.add(movement);
    this.followSpine(b,dt);
  }

  private followSpine(b:Crawler,dt:number) {
    const {front,back,scale,attack,row}=b, origin=front.pos;
    const bracing=attack?.kind==="lash" || attack?.kind==="sting";
    // Keep all spine tangents within one moving half-plane. A joint limit
    // alone permits a complete loop. With a half-turn at most, the whole
    // chain progresses along a common axis, even during a flank lash.
    const spacing=.96*scale;
    wood.slide(origin,.61*scale);
    let low=front.yaw, high=front.yaw;
    for(let i=1;i<b.length;i++) {
      const ring=b.segments[i],lead=b.segments[i-1];
      const bend=delta(lead.yaw,bearing(ring.pos,lead.pos));
      const min=Math.max(lead.yaw-jointLimit,high-PI),max=Math.min(lead.yaw+jointLimit,low+PI);
      ring.yaw=clamp(lead.yaw+bend,min,max);
      ring.pos.set(lead.pos.x-spacing*sin(ring.yaw),0,lead.pos.z-spacing*cos(ring.yaw));
      const {x,z}=ring.pos;
      wood.slide(ring.pos,.56*scale);
      if(x!==ring.pos.x || z!==ring.pos.z) {
        // Project the tree correction back onto the permitted arc.
        ring.yaw=clamp(lead.yaw+delta(lead.yaw,bearing(ring.pos,lead.pos)),min,max);
        ring.pos.set(lead.pos.x-spacing*sin(ring.yaw),0,lead.pos.z-spacing*cos(ring.yaw));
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
      row.stingTarget.set(back.pos.x+sin(tailAim)*reach,groundY+(attack.lashSide ? 1.2 : .956)*scale,back.pos.z+cos(tailAim)*reach);
    }
    row.tailYaw+=clamp(delta(row.tailYaw,tailAim)*(1-Math.exp(-7*dt)),-6.1*dt,6.1*dt);
  }

  // Take a step, or stand still to show what the rows already say.
  private pose(b:Crawler,dt:number,listener?:T.Vector3,still=false) {
    const {attack:a,row}=b, {mind,entrance}=this;
    if(!still)row.shift.set(0,0,0);
    const time=mind.time+b.phase, size=b.scale;
    const stare=entrance?.stare ?? 0;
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
    const fold=smooth(row.defeat,0,.53);
    for(let i=0;i<b.length;i++){
      const ring=b.segments[i];
      const lift=charge ? -.073*load*Math.exp(-i*.55) :
        bite ? load*.21*Math.exp(-i*1.35) : load*.19*Math.exp(-(b.length-1-i));
      const foldAt=smooth(row.defeat-.034*i,0,.53);
      const twist=foldAt*(1-.88*smooth(row.defeat,1,2));
      const ripple=tension ? tension*sin(stare*7.3-i*.88) : 0;
      const palm=ring.pose(dt,size,time,lift+.29*sin(time*17-i)*twist,foldAt,ripple,row.shift,still);
      if(!b.hp || !dt || ring.pace<.35)continue;
      const {direction}=ring.row;
      if(palm){
        fx.centipedeCrawl(palm,direction,ring.pace,size,true);
        // All fragments share the same sound budget. Favor a hand near
        // the player over a whole row of simultaneous distant contacts.
        if(listener && mind.time>=mind.nextClack && (!this.nearestPalm ||
            palm.distanceToSquared(listener)<this.nearestPalm.distanceToSquared(listener))){
          this.nearestPalm=palm;
          this.clackSpeed=ring.pace;
          this.clackSize=size;
        }
      }
      ring.row.dragDistance+=dt*ring.pace;
      const plume=charge && phase>=0 && phase<1.15 && i<3;
      const spacing=plume ? .55 : 1.67*size;
      if(ring.row.dragDistance>spacing) {
        ring.row.dragDistance%=spacing;
        fx.centipedeCrawl(ring.pos,direction,ring.pace,plume ? 1.65*size : size,false);
      }
    }
    row.headAge+=dt;
    row.tailAge+=dt;
    // A quick pair, a held gape, then one last snap. Keep the tips
    // together across the contact frame even at low rendering rates.
    let clench=0;
    if(stare>0)for(const contact of jawContacts) {
      const t=stare-contact;
      clench=Math.max(clench,smooth(t,-.095,0)*(1-smooth(t,.064,.21)));
    }
    b.head.pose(b.front,time,b.head.original ? elderSize : .925,bite?load:0,charge ? .42*thrust : bite ? thrust : 0,
      bite?smooth(phase,.39,.964)*(1-smooth(phase,1.46,2.76)):0,fold,
      row.grip ? {tension:row.grip,turn:0,clench:row.grip} :
        entrance && tension ? {tension,turn:entrance.turn,clench} : undefined);
    if(entrance && listener && entrance.clicks<jawContacts.length && stare>=jawContacts[entrance.clicks]) {
      entrance.clicks++;
      fx.centipedeSound("clack",b.head.mouth);
    }
    b.tail.pose(row.tailAge,row.tailYaw,b.segments,b.head.skull.position,size,time,bite?0:load,bite?0:thrust,row.stingTarget,fold,
      a?.lashSide ?? 0);
    if(still && row.shift.lengthSq())b.carry(row.shift);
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
        damage:31*b.damageScale*this.mind.strength,weight:heavyAttacks.charge};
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
      damage:(sting ? 26 : 19)*b.damageScale*this.mind.strength,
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
    const {defeat,soloDeath}=b.row;
    if(b.head.original)for(const [i,index] of deathJets.entries()) {
      const at=burstTime*(.05+.26*i);
      if(defeat-dt>=at || defeat<at)continue;
      const ring=b.segments[index];
      fx.centipedeSpill("jet",ring.shell.position,ring.yaw+(i%2 ? 1 : -1)*1.23,false);
    }
    if(soloDeath && defeat-dt<.14 && defeat>=.14) {
      const ring=b.segments[2];
      fx.centipedeSpill("jet",ring.shell.position,ring.yaw+1.23,false);
    }
    if(defeat<b.ruptureAt)return;
    // A surviving child may still have a long, curved body. Distribute
    // goo down its spine, but give the whole brood a single blast sound.
    const event=b.head.original ? "burst" : soloDeath ? "death" : "broodBurst";
    for(let i=0;i<b.length;i+=minimumLength) {
      const ring=b.segments[i+1], next=b.segments[i+2];
      const center=this.here.lerpVectors(ring.shell.position,next.shell.position,.5);
      // Direct kills already return blood from the killing blow. A child
      // that falls with the original returns it from just its first burst.
      const returns=event==="broodBurst" && i===0;
      if(returns)drawBlood();
      fx.centipedeSpill(event,center,ring.yaw,returns);
      if(b.head.original)fx.centipedeSound("burst",center);
      else if(soloDeath)fx.centipedeSound("childBurst",center);
    }
    b.visitSurface(part=>part.visible=false);
  }

  // Any strike that misses the hunted fighter can still catch their partner.
  update(dt:number,player:T.Vector3,active:boolean,partner?:T.Vector3) {
    const {mind,bodies}=this;
    mind.time+=dt;
    this.nearestPalm=undefined;
    let hit:ReturnType<CentipedeBoss["contact"]>, struck:0|1=0;
    if(active)this.surround(player,dt);
    // The hunter gets first choice. Everyone else can only defend locally.
    if(active && !this.entrance && mind.time>=mind.nextAttack) {
      for(let i=0;i<bodies.length;i++) {
        const b=bodies[(this.hunter.index+i)%bodies.length], {row}=b;
        if(!b.hp || row.escape>0 || row.cooldown>0 || row.flinch>0 || b.attack)continue;
        const canCharge=b===this.hunter && mind.chargeDelay<=1e-8 &&
          (b.head.original || (!mind.chargeUsed && !this.pack.some(other=>other.attack?.kind==="charge")));
        const kind=b.choose(player,canCharge);
        if(!kind)continue;
        this.begin(b,kind,player);
        break;
      }
    }
    for(const b of bodies) {
      const {row}=b;
      if(!b.hp) {
        if(row.defeat>=b.ruptureAt)continue;
        row.defeat+=dt;
        for(const ring of b.segments)ring.pos.addScaledVector(row.impulse,dt);
        row.impulse.multiplyScalar(Math.exp(-4.5*dt));
        this.pose(b,dt);
        this.rupture(b,dt);
        continue;
      }
      row.scale=damp(row.scale,.62+.52*Math.sqrt(b.length/segmentCount),3.8,dt);
      row.flinch-=dt;
      row.cooldown-=dt;
      row.pincerRest-=dt;
      row.biteRecovery-=dt;
      row.chargeRest-=dt;
      const a=b.attack;
      if(!a)row.escape-=dt;
      b.push.set(0,0,0);
      for(const other of bodies) {
        if(!other.hp || other===b)continue;
        for(const p of other.hull) {
          const away=this.scratch.subVectors(b.front.pos,p.point).setY(0);
          const depth=2.65*b.scale+p.radius*other.scale+1.2-away.length();
          if(depth>0)b.push.addScaledVector(away.normalize(),2.61*depth);
        }
      }
      b.push.clampLength(0,4.2);
      if(a)a.age+=dt;
      if(a?.kind==="charge")this.previousHead.copy(b.head.mouth);
      if(active)this.steer(b,player,dt);
      this.pose(b,dt,active ? player : undefined);
    }
    if(active)this.spacePack();
    for(const b of bodies) {
      const a=b.attack;
      if(!b.hp || !a || !active)continue;
      const {windup}=a, {thrust,recover}=tempo[a.kind];
      if(a.age>=windup && a.age-dt<windup){
        const forward=a.kind==="pincers" || a.kind==="charge";
        const end=forward ? b.front : b.back;
        fx.centipedeSound(a.kind,forward ? b.head.mouth : b.tail.tip);
        fx.centipedeDirt(end.pos,"push",end.yaw,a.kind==="charge" ? 10 : 3.5);
      }
      if(a.kind==="charge" && a.age>=windup+thrust && a.age-dt<windup+thrust) {
        fx.centipedeDirt(b.front.pos,"land",b.front.yaw,9);
        fx.centipedeSound("dig",b.front.pos);
      }
      if(a.kind==="sting" && a.age>=windup+thrust && a.age-dt<windup+thrust) {
        const at=this.here.copy(b.tail.tip).setY(groundY);
        fx.centipedeDirt(at,"land",b.row.tailYaw,4);
        fx.centipedeSound("dig",at);
      }
      if(!hit){
        hit=this.contact(b,player);
        if(!hit && partner && (hit=this.contact(b,partner)))struck=1;
      }
      if(a.age>windup+thrust+recover){
        // Preserve the usual retreat and wait before a different attack.
        // Chained bites use their own clock from the start of the windup.
        if(a.kind==="pincers")b.row.biteRecovery=1.11/mind.strength;
        else b.row.cooldown=1.11/mind.strength;
        Lunging.remove(b.id);
      }
    }
    if(this.nearestPalm) {
      fx.centipedeStep(this.nearestPalm,this.clackSpeed,this.clackSize);
      mind.nextClack=mind.time+.088-.048*smooth(this.clackSpeed,1,10)+.009*sin(mind.time*43);
    }
    const {entrance}=this;
    // Start the opening grace period once the head plants. A longer walk
    // mustn't spend the player's reaction time before the stare even begins.
    const planted=!entrance || entrance.stare>0;
    if(entrance && entrance.stare>=stareDuration)CentipedeEntrance.remove(centipede);
    if(active && planted)mind.chargeDelay=Math.max(0,mind.chargeDelay-dt);
    this.root.updateMatrixWorld(true);
    return hit && {...hit,struck};
  }

  // ---- The dressed copy
  // Call this once the joints have been laid out for a frame, with the game
  // that is being shown entered. The original's eyes follow `watch`.
  dress(dt:number,watch?:T.Vector3) {
    this.fit();
    this.clock+=dt;
    for(let i=this.fallenArms.length-1;i>=0;i--)
      if(!this.fallenArms[i].update(dt))this.fallenArms.splice(i,1);
    this.root.updateMatrixWorld(true);
    for(const b of this.bodies) {
      b.head.dress(dt,this.clock+b.phase,b.hp>0,b.head.original ? watch : undefined);
      b.head.locate();
      b.tail.locate();
      for(const [i,ring] of b.segments.entries())this.setae!.join(ring.id-rings.first,i<b.length-1);
    }
    this.setae!.update(dt);
    this.sideburns!.update(dt);
  }
  // Leave the mark of a blow, and shake the hairs around it. The hand or arm
  // that caught the blow can come off on this very tick, so carry the same
  // blade plane into the shield at its root.
  mark({ring,skin,blow,a,b,damage}:CentipedeWound) {
    const {shell}=this.rings[ring-rings.first], mesh=this.joints[skin];
    this.wounds.slash(shell,blow,a,b,damage,plateWound);
    if(mesh!==shell)this.wounds.slash(mesh,blow,a,b,damage);
    this.setae!.strike(shell,blow);
    const body=this.bodies.find(b=>b.front.shell===shell);
    if(body)this.sideburns!.strike(body.head.skull,blow);
  }
  // Let a severed arm tumble away from the joints it was cut at.
  drop(ring:Entity,side:number,joints:readonly T.Vector3[],size:number,blow:Blow) {
    const from=this.rings[ring-rings.first];
    this.fallenArms.push(new FallenArm(from.armOn(side),from.shell,size,joints,blow));
  }

  dispose() {
    this.wounds.dispose();
    this.setae?.dispose();
    this.sideburns?.dispose();
    this.model.dispose();
  }
}
