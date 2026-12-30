import * as T from "three";
import { vultureSpit } from "./bestiary";
import { groundY } from "./world";
import { acidMaterial, acidMist, AcidSurface } from "./acidSurface";
import { AcidPools } from "./acidPools";
import { acidGravity as gravity } from "./shotMotion";

export { trackAcid } from "./shotMotion";

// One drop of a stream as it should appear now.
export interface AcidView {
  // Its own number, below the capacity, and that of the stream it is part of.
  readonly slot: number;
  readonly stream: number;
  readonly index: number;
  readonly at: T.Vector3;
  readonly velocity: T.Vector3;
  readonly age: number;
  // The bill it left, while that is still open.
  readonly mouth?: T.Object3D;
}
export const acidCapacity = 120;
const sprayCapacity = 320;
const up = new T.Vector3(0,1,0);
type FleckKind = "spray"|"mist"|"runoff"|"stain";

// Draws the acid. The rules decide where it flies and whom it burns.
export class VultureAcid {
  readonly mesh: T.InstancedMesh;
  private readonly surface:AcidSurface;
  private readonly mist=acidMist(sprayCapacity);
  private readonly pools:AcidPools;
  private readonly drops = new Map<number,AcidView>();
  private readonly spray=Array.from({length:sprayCapacity},()=>({
    position:new T.Vector3(),velocity:new T.Vector3(),radius:0,life:0,kind:"spray" as FleckKind,
  }));
  private sprayCursor=0;
  private readonly next = new T.Vector3();
  private readonly direction = new T.Vector3();
  private readonly transform = new T.Object3D();
  // When each stream may be heard to splash again.
  private readonly nextSplash = new Map<number,number>();
  private clock = 0;

  constructor(private readonly onSplash?: (at:T.Vector3, first:boolean)=>void, melt?:(x:number,z:number,radius:number)=>number) {
    this.pools=new AcidPools(melt);
    const material=acidMaterial();
    this.surface=new AcidSurface(acidCapacity*2,material);
    this.mesh=new T.InstancedMesh(new T.SphereGeometry(1,7,5),material,sprayCapacity+acidCapacity);
    this.mesh.add(this.surface.mesh,this.mist,this.pools.mesh);
    this.mesh.name="Vulture acid spray";
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.frustumCulled=false;
    this.mesh.count=0;
  }
  clear() {
    this.nextSplash.clear();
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
  // A drop left the bill, and a fine spray goes with it.
  emitted(from:T.Vector3,velocity:T.Vector3,index:number) {
    const angle=index*1.78;
    this.fleck(from,this.direction.copy(velocity).multiplyScalar(.90),.27,.55,"mist");
    for(let i=0;i<10;i++){
      const a=angle+i*2.4;
      const spread=.48+1.77*Math.random();
      this.direction.copy(velocity).multiplyScalar(.68+.37*Math.random());
      this.direction.x+=spread*Math.cos(a);
      this.direction.z+=spread*Math.sin(a);
      this.direction.y+=.93*Math.sin(a*3);
      this.fleck(from,this.direction,.005+.014*Math.random(),.18+.54*Math.random());
    }
  }
  // A drop met soil, bark or a fighter.
  splashed(stream:number,p:T.Vector3,v:T.Vector3,ground:boolean) {
    // Nearby drops share a sound, whatever they landed on.
    const next=this.nextSplash.get(stream);
    if(next===undefined || this.clock>=next){
      this.onSplash?.(p,next===undefined);
      this.nextSplash.set(stream,this.clock+.21);
    }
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
  private place(p:T.Vector3,v:T.Vector3,r:number,length:number) {
    this.transform.position.copy(p);
    this.transform.quaternion.setFromUnitVectors(up,this.direction.copy(v).normalize());
    this.transform.scale.set(r,length,r);
    this.transform.updateMatrix();
    this.mesh.setMatrixAt(this.mesh.count++,this.transform.matrix);
  }
  // Show these drops and no others. dt is the time since the last frame.
  draw(dt:number,drops:Iterable<AcidView>) {
    // Settled acid ages independently of what is still in the air.
    this.pools.advance(dt);
    // Every stream has its own number, and its drops are counted from zero.
    this.drops.clear();
    for(const drop of drops)this.drops.set(drop.stream*256+drop.index,drop);
    if(!this.mesh.count && !this.mist.count && !this.drops.size && !this.surface.mesh.geometry.drawRange.count &&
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
        this.place(p,up,d.radius*fade,.011*fade);
      } else {
        this.place(p,v,d.radius*fade,d.radius*fade*(1+v.length()*.36));
      }
    }
    for(const d of this.drops.values()) {
      const {slot,index,at,velocity,age,mouth}=d;
      const ahead=this.drops.get(d.stream*256+index-1);
      this.surface.section(slot,at,velocity,age,index);
      if(index && ahead)this.surface.join(slot,ahead.slot);
      else this.place(at,velocity,.065+.079*Math.min(1,age*5),.19);
      // Keep the last section attached to the animated gape until the
      // next emission. A released stream continues downrange on its own.
      if(mouth && !this.drops.has(d.stream*256+index+1) && age<=vultureSpit.interval+.012){
        mouth.getWorldPosition(this.next);
        const gap=this.next.distanceTo(at);
        if(gap>.003 && gap<.85){
          const source=acidCapacity+slot;
          this.surface.section(source,this.next,velocity,0,index+age/vultureSpit.interval);
          this.surface.join(source,slot);
        }
      }
    }
    this.surface.finish();
    if(this.mesh.count)this.mesh.instanceMatrix.needsUpdate=true;
    if(this.mist.count)this.mist.instanceMatrix.needsUpdate=true;
  }
}
