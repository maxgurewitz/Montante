import * as T from "three";
import { cloud, type Splat } from "./splats";
import { groundY } from "./world";

const gravity = 13;
const rockRadius = .135;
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
export function fighterContact(from:T.Vector3,to:T.Vector3,before:T.Vector3,after:T.Vector3) {
  const x=from.x-before.x, z=from.z-before.z, y=from.y-before.y;
  const dx=to.x-after.x-x, dz=to.z-after.z-z, dy=to.y-after.y-y;
  const radius=.32+rockRadius, a=dx*dx+dz*dz, c=x*x+z*z-radius*radius;
  let enter=0, leave=1;
  if (a>1e-12) {
    const b=x*dx+z*dz, disc=b*b-a*c;
    if (disc<0) return Infinity;
    const root=Math.sqrt(disc);
    enter=Math.max(enter,(-b-root)/a); leave=Math.min(leave,(-b+root)/a);
  } else if(c>0) return Infinity;
  const low=.09-rockRadius, high=1.79+rockRadius;
  if (Math.abs(dy)>1e-8) {
    const t0=(low-y)/dy, t1=(high-y)/dy;
    enter=Math.max(enter,Math.min(t0,t1)); leave=Math.min(leave,Math.max(t0,t1));
  } else if(y<low || y>high) return Infinity;
  return enter<=leave ? enter : Infinity;
}

type Shot = { stone:T.Mesh; shadow:T.Mesh; velocity:T.Vector3; damage:number };
type Impact = "fighter" | "ground" | "tree";
type Blocker = (from:T.Vector3,to:T.Vector3,radius:number)=>number;
type OnImpact = (kind:Impact,source:T.Mesh,velocity:T.Vector3,damage:number)=>void;

export class EnemyProjectiles {
  readonly root = new T.Group();
  private readonly shots:Shot[] = [];
  private readonly next = new T.Vector3();
  private readonly shadowGeometry = new T.PlaneGeometry(1,1).rotateX(-Math.PI/2);
  private readonly shadowMaterial = new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`varying vec2 p; void main(){p=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 p; void main(){gl_FragColor=vec4(.035,.026,.025,.42*(1.-smoothstep(.15,1.,length(p))));}`,
  });
  get active() {return this.shots.some(shot=>shot.stone.visible);}
  throwRock(from:T.Vector3,target:T.Vector3,damage:number,orientation?:T.Quaternion) {
    let shot = this.shots.find(s=>!s.stone.visible);
    if (!shot) {
      shot = {stone:throwStoneModel(),shadow:new T.Mesh(this.shadowGeometry,this.shadowMaterial),velocity:new T.Vector3(),damage};
      this.shots.push(shot); this.root.add(shot.shadow,shot.stone);
    }
    shot.damage=damage;
    if (orientation) shot.stone.quaternion.copy(orientation);
    else shot.stone.quaternion.identity();
    shot.stone.position.copy(from);
    launchVelocity(from,target,shot.velocity);
    shot.stone.visible=shot.shadow.visible=true;
    this.placeShadow(shot);
  }
  private placeShadow({shadow,stone}:Shot) {
    shadow.position.set(stone.position.x,groundY+.014,stone.position.z);
    shadow.scale.setScalar(.29+.055*Math.min(4,stone.position.y));
  }
  advance(dt:number,before:T.Vector3,after:T.Vector3,block:Blocker,onImpact:OnImpact) {
    for(const shot of this.shots) {
      if (!shot.stone.visible) continue;
      const p=shot.stone.position, v=shot.velocity;
      this.next.copy(p).addScaledVector(v,dt);
      this.next.y-=.5*gravity*dt*dt;
      const playerHit=fighterContact(p,this.next,before,after);
      const treeHit=block(p,this.next,rockRadius);
      const floor=groundY+rockRadius;
      const groundHit=this.next.y<=floor && this.next.y<p.y ? Math.max(0,(floor-p.y)/(this.next.y-p.y)) : Infinity;
      const t=Math.min(groundHit,treeHit,playerHit);
      const fraction=Math.min(1,t);
      p.lerp(this.next,fraction); v.y-=gravity*dt*fraction;
      shot.stone.rotateX(12*dt*fraction).rotateZ(4*dt*fraction);
      this.placeShadow(shot);
      if(t<=1) {
        onImpact(t===treeHit ? "tree" : t===groundHit ? "ground" : "fighter",shot.stone,v,shot.damage);
        shot.stone.visible=shot.shadow.visible=false;
      }
    }
  }
  clear() {for(const {stone,shadow} of this.shots) stone.visible=shadow.visible=false;}
}
