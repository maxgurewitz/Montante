import * as T from "three";
import { fighterContact, type Travel } from "./enemyProjectiles";
import { vultureSpit } from "./bestiary";
import { groundY } from "./world";
import { acidMaterial, acidMist, AcidSurface } from "./acidSurface";
import { AcidPools } from "./acidPools";

export type VultureCast = { nextHit: number; mouth?: T.Object3D; hits?: number; nextSplash?: number };
type Fluid = {
  position: T.Vector3; velocity: T.Vector3; cast?: VultureCast;
  damage: number; life: number; radius: number; slot:number;
  index: number; emittedAt: number; ahead?: Fluid;
};
const gravity = 7.8, speed = 9.4, capacity = 96, sprayCapacity = 320;
// Knockback lengthens the last drops' flight. Keep the damage budget of
// the original stream even when that extra travel spans another interval.
const maxHits=1+Math.floor((vultureSpit.count-1)*vultureSpit.interval/vultureSpit.damageInterval);
const up = new T.Vector3(0,1,0);
type Block = (from:T.Vector3,to:T.Vector3,radius:number)=>number;
type FleckKind = "spray"|"mist"|"runoff"|"stain";

function flightTime(from:T.Vector3,to:T.Vector3) {
  return Math.max(.20,Math.hypot(to.x-from.x,to.z-from.z)/speed);
}

// Move only the aim for upcoming drops. Give a steady walker enough lead
// for the flight time, but don't match a runner's full lateral velocity.
export function trackAcid(aim:T.Vector3, root:T.Vector3, mouth:T.Vector3,
  player:T.Vector3, motion:T.Vector2, dt:number) {
  const {sweepSpeed,turnRate,leadSpeed}=vultureSpit;
  const lead=flightTime(mouth,player)*leadSpeed/Math.max(leadSpeed,motion.length());
  const tx=player.x-root.x+motion.x*lead, tz=player.z-root.z+motion.y*lead;
  const x=aim.x-root.x, z=aim.z-root.z;
  const range=Math.hypot(x,z);
  // Limit both the close-range turn and the arc travelled at long range.
  // A fixed angular speed alone would sweep faster the farther away you run.
  const limit=dt*Math.min(turnRate,sweepSpeed/Math.max(.01,range));
  const error=Math.atan2(z*tx-x*tz,x*tx+z*tz);
  const yaw=Math.atan2(x,z)+T.MathUtils.clamp(error,-limit,limit);
  const radius=range+T.MathUtils.clamp(Math.hypot(tx,tz)-range,-sweepSpeed*dt,sweepSpeed*dt);
  aim.set(root.x+radius*Math.sin(yaw),
    aim.y+T.MathUtils.clamp(player.y+.86-aim.y,-leadSpeed*dt,leadSpeed*dt),
    root.z+radius*Math.cos(yaw));
}

export class VultureAcid {
  readonly mesh: T.InstancedMesh;
  private readonly surface:AcidSurface;
  private readonly mist=acidMist(sprayCapacity);
  private readonly pools=new AcidPools();
  private readonly drops: Fluid[] = [];
  // Secondary spray must never use up the simulation's damaging samples.
  private readonly spray=Array.from({length:sprayCapacity},()=>({
    position:new T.Vector3(),velocity:new T.Vector3(),radius:0,life:0,kind:"spray" as FleckKind,
  }));
  private sprayCursor=0;
  private readonly next = new T.Vector3();
  private readonly direction = new T.Vector3();
  private readonly transform = new T.Object3D();
  private readonly lastDrop = new WeakMap<VultureCast,Fluid>();
  private clock = 0;

  constructor(private readonly onSplash?: (at:T.Vector3, first:boolean)=>void) {
    const material=acidMaterial();
    this.surface=new AcidSurface(capacity*2,material);
    this.mesh=new T.InstancedMesh(new T.SphereGeometry(1,7,5),material,sprayCapacity+capacity);
    this.mesh.add(this.surface.mesh,this.mist,this.pools.mesh);
    this.mesh.name="Vulture acid spray";
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.frustumCulled=false;
    this.mesh.count=0;
  }
  get active() {return this.drops.some(d=>d.life>0);}
  clear() {
    for(const drop of this.drops) {
      drop.life=0;drop.cast=undefined;drop.ahead=undefined;
    }
    for(const drop of this.spray)drop.life=0;
    this.pools.clear();
    this.surface.finish();
    this.mesh.count=this.mist.count=0;
  }
  private fleck(p:T.Vector3,velocity:T.Vector3,radius:number,life:number,kind:FleckKind="spray"){
    const d=this.spray[this.sprayCursor++ % sprayCapacity];
    d.position.copy(p);d.velocity.copy(velocity);
    d.radius=radius;d.life=life;d.kind=kind;
  }
  emit(from:T.Vector3,target:T.Vector3,cast:VultureCast,damage:number,index:number) {
    let d=this.drops.find(d=>d.life<=0);
    if(!d) {
      if(this.drops.length===capacity)return;
      d={position:new T.Vector3(),velocity:new T.Vector3(),life:0,radius:0,damage:0,index:0,emittedAt:0,slot:this.drops.length};
      this.drops.push(d);
    }
    d.position.copy(from);
    d.cast=cast;d.damage=damage;d.life=2.2;d.index=index;d.emittedAt=this.clock;
    d.ahead=index ? this.lastDrop.get(cast) : undefined;
    this.lastDrop.set(cast,d);
    const time=flightTime(from,target);
    d.velocity.subVectors(target,from).multiplyScalar(1/time);
    const angle=index*1.78, wobble=.11*Math.sin(angle);
    d.velocity.x+=wobble*d.velocity.z/speed;
    d.velocity.z-=wobble*(target.x-from.x)/(time*speed);
    d.velocity.y+=.5*gravity*time+.105*Math.cos(angle);
    d.radius=.048+.006*Math.sin(angle);
    this.fleck(from,this.direction.copy(d.velocity).multiplyScalar(.90),.27,.55,"mist");
    for(let i=0;i<10;i++){
      const a=angle+i*2.4;
      const spread=.48+1.77*Math.random();
      this.direction.copy(d.velocity).multiplyScalar(.68+.37*Math.random());
      this.direction.x+=spread*Math.cos(a);
      this.direction.z+=spread*Math.sin(a);
      this.direction.y+=.93*Math.sin(a*3);
      this.fleck(from,this.direction,.005+.014*Math.random(),.18+.54*Math.random());
    }
  }
  private splash(p:T.Vector3,v:T.Vector3,ground:boolean) {
    // Flatten out on soil. A hit against a fighter or trunk throws liquid
    // back towards the source, clear of the surface that caught the stream.
    const drift=ground ? .19 : -.14;
    for(let i=0;i<15;i++){
      const a=i*2.4+this.clock*13, burst=.48+2.25*Math.random();
      this.direction.set(Math.cos(a)*burst+v.x*drift, .51+2.86*Math.random(), Math.sin(a)*burst+v.z*drift);
      this.fleck(p,this.direction,.008+.026*Math.random(),.23+.32*Math.random());
      if(i<2) this.fleck(p,this.direction.multiplyScalar(.49),.76,.71,"mist");
    }
    if(ground)this.pools.deposit(p,v,.09);
    else {
      // A strand runs off a struck body or trunk and lands below the hit.
      this.direction.set(-.062*v.x,-2,-.062*v.z);
      this.fleck(p,this.direction,.036,1.4,"runoff");
    }
  }
  private draw(p:T.Vector3,v:T.Vector3,r:number,length:number) {
    this.transform.position.copy(p);
    this.transform.quaternion.setFromUnitVectors(up,this.direction.copy(v).normalize());
    this.transform.scale.set(r,length,r);
    this.transform.updateMatrix();
    this.mesh.setMatrixAt(this.mesh.count++,this.transform.matrix);
  }
  advance(dt:number,before:T.Vector3,after:T.Vector3,block:Block,
    hurt:(at:T.Object3D,velocity:T.Vector3,damage:number,staggers:boolean,struck:0|1)=>boolean,partner?:Travel) {
    // Settled acid ages independently of the active shots and the wave gate.
    this.pools.advance(dt);
    if(!this.mesh.count && !this.mist.count && !this.active && !this.surface.mesh.geometry.drawRange.count &&
       !this.spray.some(d=>d.life>0))return;
    this.clock+=dt;
    this.mesh.count=this.mist.count=0;
    for(const d of this.spray) {
      if(d.life<=0)continue;
      d.life-=dt;
      if(d.life<=0)continue;
      const p=d.position, v=d.velocity;
      const fade=Math.min(1,d.life*7);
      if(d.kind==="mist") {
        p.addScaledVector(v,dt);
        v.multiplyScalar(Math.exp(-dt*1.23));
        p.y=Math.max(p.y,groundY+.08);
        // The quad expands and thins out independently of the wet flecks.
        const width=d.radius*(1.43-d.life*1.72);
        this.transform.matrix.makeScale(width,width,d.life).setPosition(p);
        this.mist.setMatrixAt(this.mist.count++,this.transform.matrix);
        continue;
      }
      if(d.kind!=="stain"){
        p.addScaledVector(v,dt);v.y-=gravity*dt;
        if(p.y<=groundY+.008){
          p.y=groundY+.008;
          if(d.kind==="runoff")this.pools.deposit(p,v,.041);
          d.kind="stain";
          d.life=Math.min(.31,d.life);
          d.radius*=2.6;
        }
      }
      if(d.kind==="stain") {
        p.y=groundY+.008;
        this.draw(p,up,d.radius*fade,.011*fade);
      } else {
        this.draw(p,v,d.radius*fade,d.radius*fade*(1+v.length()*.36));
      }
    }
    for(const d of this.drops) {
      if(d.life<=0)continue;
      d.life-=dt;
      if(d.life<=0){d.cast=undefined;d.ahead=undefined;continue;}
      const p=d.position, v=d.velocity;
      this.next.copy(p).addScaledVector(v,dt);
      this.next.y-=.5*gravity*dt*dt;
      const floor=this.next.y<=groundY && this.next.y<p.y ? (groundY-p.y)/(this.next.y-p.y) : Infinity;
      const tree=block(p,this.next,d.radius);
      const first=fighterContact(p,this.next,before,after,d.radius);
      const second=partner ? fighterContact(p,this.next,partner.before,partner.after,d.radius) : Infinity;
      const fighter=Math.min(first,second);
      const hit=Math.min(floor,tree,fighter);
      p.lerp(this.next,T.MathUtils.clamp(hit,0,1));
      v.y-=gravity*dt*Math.min(hit,1);
      if(hit<=1){
        const cast=d.cast!, hits=cast.hits ?? 0;
        if(fighter<tree && fighter<floor && this.clock>=cast.nextHit && hits<maxHits){
          cast.nextHit=this.clock+vultureSpit.damageInterval;
          this.transform.position.copy(p);
          // Launch once per spray. Dodging through its leading drops
          // leaves the knockdown available for the first damaging hit.
          if(hurt(this.transform,v,d.damage,hits===0,second<first ? 1 : 0))cast.hits=hits+1;
        }
        this.splash(p,v,hit===floor);
        // Nearby drops share a splash. Keep this clock separate from damage
        // so hits on trees, soil and an invulnerable player still make sound.
        if(cast.nextSplash===undefined || this.clock>=cast.nextSplash){
          this.onSplash?.(p,cast.nextSplash===undefined);
          cast.nextSplash=this.clock+.21;
        }
        d.life=0;d.cast=undefined;d.ahead=undefined;
      }
    }
    for(const d of this.drops) {
      if(d.life<=0)continue;
      const ahead=d.ahead, age=this.clock-d.emittedAt;
      this.surface.section(d.slot,d.position,d.velocity,age,d.index);
      if(ahead && ahead.life>0 && ahead.cast===d.cast && ahead.index===d.index-1)
        this.surface.join(d.slot,ahead.slot);
      else this.draw(d.position,d.velocity,.065+.079*Math.min(1,age*5),.19);
      // Keep the last section attached to the animated gape until the
      // next emission. A released stream continues downrange on its own.
      if(d.cast?.mouth && this.lastDrop.get(d.cast)===d && age<=vultureSpit.interval+.012){
        d.cast.mouth.getWorldPosition(this.next);
        const gap=this.next.distanceTo(d.position);
        if(gap>.003 && gap<.85){
          const source=this.drops.length+d.slot;
          this.surface.section(source,this.next,d.velocity,0,d.index+age/vultureSpit.interval);
          this.surface.join(source,d.slot);
        }
      }
    }
    this.surface.finish();
    if(this.mesh.count)this.mesh.instanceMatrix.needsUpdate=true;
    if(this.mist.count)this.mist.instanceMatrix.needsUpdate=true;
  }
}
