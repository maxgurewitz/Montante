import * as T from "three";
import { fighterContact } from "./enemyProjectiles";
import { vultureSpit } from "./bestiary";
import { groundY } from "./world";

export type VultureCast = { nextHit: number; mouth?: T.Object3D };
type Fluid = {
  position: T.Vector3; velocity: T.Vector3; cast?: VultureCast;
  damage: number; life: number; radius: number; splash: boolean;
  index: number; emittedAt: number; ahead?: Fluid;
};
const gravity = 7.8, speed = 9.4, capacity = 192;
const up = new T.Vector3(0,1,0);
type Block = (from:T.Vector3,to:T.Vector3,radius:number)=>number;

export class VultureAcid {
  readonly mesh: T.InstancedMesh;
  private readonly drops: Fluid[] = [];
  private readonly next = new T.Vector3();
  private readonly direction = new T.Vector3();
  private readonly transform = new T.Object3D();
  private readonly lastDrop = new WeakMap<VultureCast,Fluid>();
  private clock = 0;

  constructor() {
    // A pale wet highlight runs along one face of the olive, translucent jet.
    const g = new T.SphereGeometry(1,10,10), normals=g.attributes.normal, positions=g.attributes.position;
    // Rounded ends, almost cylindrical through the middle. Adjacent releases
    // join into one narrow ligament instead of a string of elliptical beads.
    for(let i=0;i<positions.count;i++){
      const y=positions.getY(i);
      const width=Math.abs(y)>.999 ? 1 : Math.min(2.4,1/Math.sqrt(1-y*y));
      positions.setXYZ(i,positions.getX(i)*width,y,positions.getZ(i)*width);
    }
    const colors:number[] = [], shadow=new T.Color(0x73772c), lit=new T.Color(0xe5ee88), tint=new T.Color();
    for(let i=0;i<normals.count;i++) {
      const shine=Math.max(0,normals.getX(i)*.7+normals.getZ(i)*.7);
      tint.copy(shadow).lerp(lit,.16+.84*shine**3);
      colors.push(tint.r,tint.g,tint.b);
    }
    g.setAttribute("color",new T.Float32BufferAttribute(colors,3));
    this.mesh=new T.InstancedMesh(g,new T.MeshBasicMaterial({vertexColors:true,transparent:true,opacity:.86,depthWrite:false}),capacity*2);
    this.mesh.name="Vulture acid stream";
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.frustumCulled=false;
    this.mesh.count=0;
  }
  get active() {return this.drops.some(d=>d.life>0 && !d.splash);}
  clear() {
    for(const drop of this.drops) {
      drop.life=0;drop.cast=undefined;drop.ahead=undefined;
    }
    this.mesh.count=0;
  }
  private acquire(position:T.Vector3, splash:boolean) {
    let drop=this.drops.find(d=>d.life<=0);
    if(!drop) {
      if(this.drops.length===capacity) return;
      drop={position:new T.Vector3(),velocity:new T.Vector3(),life:0,radius:0,damage:0,splash,index:0,emittedAt:0,cast:undefined};
      this.drops.push(drop);
    }
    drop.position.copy(position);
    drop.splash=splash;
    drop.cast=undefined;drop.ahead=undefined;
    return drop;
  }
  emit(from:T.Vector3,target:T.Vector3,cast:VultureCast,damage:number,index:number) {
    const d=this.acquire(from,false);
    if(!d)return;
    d.cast=cast;d.damage=damage;d.life=2.2;d.index=index;d.emittedAt=this.clock;
    d.ahead=this.lastDrop.get(cast);
    this.lastDrop.set(cast,d);
    const distance=Math.hypot(target.x-from.x,target.z-from.z);
    const time=Math.max(.20,distance/speed);
    d.velocity.subVectors(target,from).multiplyScalar(1/time);
    const angle=index*1.78, wobble=.11*Math.sin(angle);
    d.velocity.x+=wobble*d.velocity.z/speed;
    d.velocity.z-=wobble*(target.x-from.x)/(time*speed);
    d.velocity.y+=.5*gravity*time+.105*Math.cos(angle);
    d.radius=.048+.006*Math.sin(angle);
    if(index%3===0){
      const bead=this.acquire(from,true);
      if(bead){
        bead.velocity.copy(d.velocity).addScaledVector(this.direction.set(Math.cos(angle),.6,Math.sin(angle)),.46);
        bead.radius=.025;bead.life=.34+.10*Math.sin(angle);
      }
    }
  }
  advance(dt:number,before:T.Vector3,after:T.Vector3,block:Block,
    hurt:(at:T.Object3D,velocity:T.Vector3,damage:number)=>void) {
    if(!this.mesh.count && !this.active)return;
    this.clock+=dt;
    // Update existing fluid first so a spray particle born on contact starts
    // at the surface regardless of the order of free slots in the pool.
    let splashes: T.Vector3[] | undefined;
    for(const d of this.drops) {
      if(d.life<=0)continue;
      d.life-=dt;
      if(d.life<=0){d.cast=undefined;d.ahead=undefined;continue;}
      const p=d.position, v=d.velocity;
      this.next.copy(p).addScaledVector(v,dt);
      this.next.y-=.5*gravity*dt*dt;
      if(d.splash) {
        p.copy(this.next);v.y-=gravity*dt;
        if(p.y<groundY+.01)d.life=0;
        continue;
      }
      const floor=this.next.y<=groundY && this.next.y<p.y ? (groundY-p.y)/(this.next.y-p.y) : Infinity;
      const tree=block(p,this.next,d.radius);
      const fighter=fighterContact(p,this.next,before,after,d.radius);
      const hit=Math.min(floor,tree,fighter);
      p.lerp(this.next,T.MathUtils.clamp(hit,0,1));
      v.y-=gravity*dt*Math.min(hit,1);
      if(hit<=1){
        if(fighter<tree && fighter<floor && this.clock>=d.cast!.nextHit){
          d.cast!.nextHit=this.clock+vultureSpit.damageInterval;
          this.transform.position.copy(p);
          hurt(this.transform,v,d.damage);
        }
        (splashes ??= []).push(p.clone());
        d.life=0;d.cast=undefined;d.ahead=undefined;
      }
    }
    if(splashes) for(const at of splashes) for(let i=0;i<4;i++){
      const spray=this.acquire(at,true);
      if(!spray)break;
      const a=i*Math.PI*.5+this.clock*11, drift=.7+Math.random()*.9;
      spray.velocity.set(Math.cos(a)*drift,1+Math.random()*1.3,Math.sin(a)*drift);
      spray.radius=.034+Math.random()*.026;
      spray.life=.18+Math.random()*.15;
    }
    let count=0;
    for(const d of this.drops) {
      if(d.life<=0)continue;
      const ahead=d.ahead;
      const joined=ahead && ahead.life>0 && ahead.cast===d.cast && ahead.index===d.index-1;
      this.transform.position.copy(d.position);
      let length=d.radius*1.6;
      if(joined){
        this.direction.subVectors(ahead.position,d.position);
        length=this.direction.length()*.53;
        this.transform.position.lerp(ahead.position,.5);
      } else this.direction.copy(d.velocity);
      this.transform.quaternion.setFromUnitVectors(up,this.direction.normalize());
      const width=d.radius*(d.splash ? Math.min(1,d.life*8) : 1);
      this.transform.scale.set(width,length,width);
      this.transform.updateMatrix();
      this.mesh.setMatrixAt(count++,this.transform.matrix);
      // Bridge the newest sample to the moving bill between emissions. Let
      // this last short section break free when the attack stops.
      if(d.cast?.mouth && this.lastDrop.get(d.cast)===d && this.clock-d.emittedAt<=vultureSpit.interval+.012){
        d.cast.mouth.getWorldPosition(this.next);
        this.direction.subVectors(d.position,this.next);
        const gap=this.direction.length();
        if(gap>.003 && gap<.85){
          this.transform.position.lerpVectors(this.next,d.position,.5);
          this.transform.quaternion.setFromUnitVectors(up,this.direction.normalize());
          this.transform.scale.set(width*.78,gap*.54,width*.78);
          this.transform.updateMatrix();
          this.mesh.setMatrixAt(count++,this.transform.matrix);
        }
      }
    }
    this.mesh.count=count;
    if(count)this.mesh.instanceMatrix.needsUpdate=true;
  }
}
