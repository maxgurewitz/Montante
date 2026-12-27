import * as T from "three";
import { cloud, type Splat } from "./splats";
import { arrowFlightTime, arrowGravity, greatArrowLength, greatArrowModel, pointArrow } from "./greatbow";
import { groundY } from "./world";
import { greatbow } from "./bestiary";
import { AirWake } from "./airWake";
import type { GroundDirt } from "./groundDirt";

const gravity = 13;
const rockRadius = .135;
const greatarrowRadius = .184;
const soilArrowHold = 6, soilArrowFade = 3;
let stone: T.Mesh | undefined;
export function throwStoneModel() {
  if (!stone) {
    const samples: Splat[] = [];
    // A chipped river stone with a pale quartz seam that turns over in flight.
    const facets = [
      new T.Vector3(.2,.93,-.29).normalize(), new T.Vector3(-.75,.18,.63).normalize(),
      new T.Vector3(.65,-.6,.46).normalize(), new T.Vector3(-.1,-.93,-.35).normalize(),
    ];
    const axes = new T.Vector3(.144,.108,.122), up = new T.Vector3(0,0,1);
    const shale = new T.Color(0x968a77), quartz = new T.Color(0xe1d3b3);
    for (let i = 0; i < 384; i++) {
      const y = 1 - 2*(i+.5)/384, a = i*2.39996, r = Math.sqrt(1-y*y);
      const dir = new T.Vector3(r*Math.cos(a),y,r*Math.sin(a));
      let radius = 1, normal = dir;
      for (const plane of facets) {
        const cut = plane.dot(dir);
        if (cut > 0 && .78/cut < radius) {radius=.78/cut; normal=plane;}
      }
      const p = dir.clone().multiplyScalar(radius);
      const vein = 1 - T.MathUtils.smoothstep(Math.abs(p.y+.34*p.x-.13*Math.sin(4*p.z)),.04,.19);
      const pigment = shale.clone().lerp(quartz,vein).multiplyScalar(.93+.07*Math.sin(8*p.z+3*p.y));
      samples.push({p:p.multiply(axes).toArray(),s:[.022,.022,.0028],c:pigment,rough:.89,
        q:new T.Quaternion().setFromUnitVectors(up,normal.clone().divide(axes).normalize())});
    }
    stone = cloud(samples);
    stone.name = "Quartz-veined stone";
  }
  return stone.clone();
}

// Fix the entire trajectory at release. Even the nearest throw spends almost
// half a second in flight so a player starting a sidestep can clear its path.
export function launchVelocity(from:T.Vector3, target:T.Vector3, out:T.Vector3) {
  out.subVectors(target,from);
  const time = Math.max(.46, Math.hypot(out.x,out.z)/10);
  out.multiplyScalar(1/time);
  out.y += .5*gravity*time;
  return out;
}

// Time of first overlap on a segment, in the moving fighter's frame. Clip
// both horizontal and vertical intervals so a vault can pass above a stone.
export function fighterContact(from:T.Vector3,to:T.Vector3,before:T.Vector3,after:T.Vector3,projectileRadius=rockRadius) {
  const x=from.x-before.x, z=from.z-before.z, y=from.y-before.y;
  const dx=to.x-after.x-x, dz=to.z-after.z-z, dy=to.y-after.y-y;
  const radius=.32+projectileRadius, a=dx*dx+dz*dz, c=x*x+z*z-radius*radius;
  let enter=0, leave=1;
  if (a>1e-12) {
    const b=x*dx+z*dz, disc=b*b-a*c;
    if (disc<0) return Infinity;
    const root=Math.sqrt(disc);
    enter=Math.max(enter,(-b-root)/a); leave=Math.min(leave,(-b+root)/a);
  } else if(c>0) return Infinity;
  const low=.09-projectileRadius, high=1.79+projectileRadius;
  if (Math.abs(dy)>1e-8) {
    const t0=(low-y)/dy, t1=(high-y)/dy;
    enter=Math.max(enter,Math.min(t0,t1)); leave=Math.min(leave,Math.max(t0,t1));
  } else if(y<low || y>high) return Infinity;
  return enter<=leave ? enter : Infinity;
}

export type ProjectileKind = "rock" | "greatarrow";
type Shot = { kind:ProjectileKind; mesh:T.Mesh; shadow:T.Mesh; velocity:T.Vector3; damage:number; embeddedFor:number;
  inSoil:boolean; visibility?:T.IUniform<number>; wake?:AirWake; distance:number };
type Impact = "fighter" | "ground" | "tree";
type Blocker = (from:T.Vector3,to:T.Vector3,radius:number)=>number;
// Where a fighter stood at both ends of a physics step.
export type Travel = {before:T.Vector3; after:T.Vector3};
// struck is 0 for the fighter passed directly and 1 for their partner.
type OnImpact = (kind:Impact,source:T.Mesh,velocity:T.Vector3,damage:number,projectile:ProjectileKind,splashDamage:number,
  struck:0|1,partnerSplash:number)=>void;

export class EnemyProjectiles {
  readonly root = new T.Group();
  readonly arrowWakes:AirWake[] = [];
  private readonly shots:Shot[] = [];
  private readonly previous = new T.Vector3();
  private readonly next = new T.Vector3();
  private readonly axis = new T.Vector3();
  private readonly feetAtImpact = new T.Vector3();
  private readonly left = new T.Vector3();
  private readonly right = new T.Vector3();
  private readonly shadowGeometry = new T.PlaneGeometry(1,1).rotateX(-Math.PI/2);
  private readonly shadowMaterial = new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`varying vec2 p; void main(){p=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 p; void main(){gl_FragColor=vec4(.035,.026,.025,.42*(1.-smoothstep(.15,1.,length(p))));}`,
  });
  constructor(private readonly dirt?:GroundDirt) {
    // Include both shots and their shadows in the initial scene compile.
    this.acquire("rock",this.root.position,0);
    this.acquire("greatarrow",this.root.position,0);
    this.clear();
  }
  // Finds a shot that will pass within reach soon, and the way it is flying.
  approaching(at:T.Vector3,within:number,direction:T.Vector2) {
    for(const {mesh,velocity:v,embeddedFor} of this.shots) {
      if(!mesh.visible || embeddedFor>0)continue;
      const x=mesh.position.x-at.x, z=mesh.position.z-at.z, speed=v.x*v.x+v.z*v.z;
      if(speed<1)continue;
      const time=-(x*v.x+z*v.z)/speed;
      if(time<=0 || time>within || Math.hypot(x+v.x*time,z+v.z*time)>1.1)continue;
      direction.set(v.x,v.z).normalize();
      return true;
    }
    return false;
  }
  get active() {return this.shots.some(shot=>shot.mesh.visible && shot.embeddedFor===0);}
  private acquire(kind:ProjectileKind,from:T.Vector3,damage:number) {
    let shot=this.shots.find(s=>s.kind===kind && !s.mesh.visible && !s.wake?.visible);
    if (!shot) {
      const visibility=kind==="greatarrow" ? {value:1} : undefined;
      shot={kind,mesh:visibility ? greatArrowModel(visibility) : throwStoneModel(),shadow:new T.Mesh(this.shadowGeometry,this.shadowMaterial),
        velocity:new T.Vector3(),damage,embeddedFor:0,inSoil:false,visibility,distance:0};
      if(kind==="greatarrow"){
        shot.wake=new AirWake([0,1],10,.31,.8);
        this.arrowWakes.push(shot.wake);
      }
      this.shots.push(shot); this.root.add(shot.shadow,shot.mesh);
    }
    shot.damage=damage; shot.embeddedFor=0; shot.inSoil=false; shot.distance=0;
    if(shot.visibility)shot.visibility.value=1;
    shot.wake?.reset();
    shot.mesh.position.copy(from);shot.mesh.visible=shot.shadow.visible=true;
    return shot;
  }
  throwRock(from:T.Vector3,target:T.Vector3,damage:number,orientation?:T.Quaternion) {
    const shot=this.acquire("rock",from,damage);
    if (orientation) shot.mesh.quaternion.copy(orientation);
    else shot.mesh.quaternion.identity();
    launchVelocity(from,target,shot.velocity);
    this.placeShadow(shot);
  }
  shootArrow(from:T.Vector3,target:T.Vector3,damage:number) {
    const shot=this.acquire("greatarrow",from,damage);
    const v=shot.velocity.subVectors(target,from);
    const time=arrowFlightTime(Math.hypot(v.x,v.z));
    v.multiplyScalar(1/time);v.y+=.5*arrowGravity*time;
    pointArrow(shot.mesh,v,this.axis);
    this.traceArrow(shot,0);
    this.placeShadow(shot);
  }
  private traceArrow(shot:Shot, dt:number) {
    // Two strands peel away from opposite sides of the shaft behind the broadhead.
    const angle=2.1*shot.distance, x=.26*Math.cos(angle), y=.26*Math.sin(angle);
    this.left.set(x,y,.68).applyQuaternion(shot.mesh.quaternion).add(shot.mesh.position);
    this.right.set(-x,-y,.82).applyQuaternion(shot.mesh.quaternion).add(shot.mesh.position);
    shot.wake!.updatePoints(dt,true,this.left,this.right,1.35);
  }
  private placeShadow({shadow,mesh,kind,velocity}:Shot) {
    shadow.position.set(mesh.position.x,groundY+.014,mesh.position.z);
    if (kind==="greatarrow") {
      const axis=this.axis.copy(velocity).normalize();
      shadow.position.x-=greatArrowLength*.5*axis.x; shadow.position.z-=greatArrowLength*.5*axis.z;
      shadow.rotation.y=Math.atan2(axis.x,axis.z);shadow.scale.set(.17,1,greatArrowLength);
    } else shadow.scale.setScalar(.29+.055*Math.min(4,mesh.position.y));
  }
  advance(dt:number,before:T.Vector3,after:T.Vector3,block:Blocker,onImpact:OnImpact,partner?:Travel) {
    for(const shot of this.shots) {
      if (!shot.mesh.visible || shot.embeddedFor>0) {
        if(shot.wake?.visible)shot.wake.updatePoints(dt,false,this.left,this.right);
        shot.embeddedFor=Math.max(0,shot.embeddedFor-dt);
        if(shot.inSoil && shot.visibility)shot.visibility.value=T.MathUtils.smoothstep(shot.embeddedFor,0,soilArrowFade);
        if (!shot.embeddedFor) shot.mesh.visible=false;
        continue;
      }
      const arrow=shot.kind==="greatarrow", radius=arrow ? greatarrowRadius : rockRadius, g=arrow ? arrowGravity : gravity;
      const p=shot.mesh.position, v=shot.velocity;
      this.next.copy(p).addScaledVector(v,dt);this.next.y-=.5*g*dt*dt;
      const firstHit=fighterContact(p,this.next,before,after,radius);
      const partnerHit=partner ? fighterContact(p,this.next,partner.before,partner.after,radius) : Infinity;
      const playerHit=Math.min(firstHit,partnerHit);
      const treeHit=block(p,this.next,radius), floor=groundY+(arrow?0:radius);
      const groundHit=this.next.y<=floor && this.next.y<p.y ? Math.max(0,(floor-p.y)/(this.next.y-p.y)) : Infinity;
      const t=Math.min(groundHit,treeHit,playerHit), fraction=Math.min(1,t);
      if(arrow)this.previous.copy(p);
      p.lerp(this.next,fraction); v.y-=g*dt*fraction;
      if (arrow) {
        pointArrow(shot.mesh,v,this.axis);
        const start=shot.distance;
        shot.distance+=Math.hypot(p.x-this.previous.x,p.z-this.previous.z);
        this.dirt?.arrowPass(this.previous,p,start,shot.distance);
        this.traceArrow(shot,dt*fraction);
        if(fraction<1)shot.wake!.updatePoints(dt*(1-fraction),false,this.left,this.right);
      } else shot.mesh.rotateX(12*dt*fraction).rotateZ(4*dt*fraction);
      this.placeShadow(shot);
      if(t<=1) {
        const impact=t===treeHit ? "tree" : t===groundHit ? "ground" : "fighter";
        let splashDamage = 0, partnerSplash = 0;
        if (arrow && impact === "ground") {
          // Resolve the burst at contact, before the shaft embeds and before
          // the fighter finishes this physics step. A high jump clears it.
          const splash = (feet:Travel) => {
            const distance = this.feetAtImpact.lerpVectors(feet.before,feet.after,t).distanceTo(p);
            if (distance >= greatbow.blastRadius) return 0;
            const edge = T.MathUtils.smoothstep(distance,0,greatbow.blastRadius);
            return Math.round(shot.damage*T.MathUtils.lerp(.6,.25,edge));
          };
          splashDamage = splash({before,after});
          if (partner) partnerSplash = splash(partner);
        }
        onImpact(impact,shot.mesh,v,shot.damage,shot.kind,splashDamage,partnerHit<firstHit ? 1 : 0,partnerSplash);
        shot.shadow.visible=false;
        if (arrow && impact!=="fighter") {
          p.addScaledVector(this.axis.copy(v).normalize(),.13);
          shot.inSoil=impact==="ground";
          shot.embeddedFor=shot.inSoil ? soilArrowHold+soilArrowFade : 2.2;
        } else shot.mesh.visible=false;
      }
    }
  }
  clear() {for(const shot of this.shots) {shot.mesh.visible=shot.shadow.visible=false;shot.embeddedFor=0;shot.wake?.reset();}}
}
