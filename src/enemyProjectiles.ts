import * as T from "three";
import { cloud, type Splat } from "./splats";
import { greatArrowLength, greatArrowModel } from "./greatbow";
import { snowTop } from "./season";
import { groundY } from "./world";
import { AirWake } from "./airWake";
import type { GroundDirt } from "./groundDirt";

export { fighterContact, launchVelocity } from "./shotMotion";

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

export type ProjectileKind = "rock" | "greatarrow";
// How an arrow in the soil thins out over its last seconds.
const fadeSeconds = 3;

// One stone or arrow as it should appear now.
export interface ShotView {
  // Tells a new shot from the last one that had its place.
  readonly serial: number;
  readonly kind: ProjectileKind;
  readonly at: T.Vector3;
  readonly velocity: T.Vector3;
  readonly turn: T.Quaternion;
  readonly distance: number;
  // An arrow that has come down, and how much longer it is seen.
  readonly stuck?: { readonly left: number; readonly inSoil: boolean };
}
interface Model {
  kind:ProjectileKind; mesh:T.Mesh; shadow:T.Mesh; serial:number; used:boolean; distance:number; last:T.Vector3;
  visibility?:T.IUniform<number>; wake?:AirWake;
}

// Draws what is in the air. The rules decide where it flies and what it hits.
export class EnemyProjectiles {
  readonly root = new T.Group();
  readonly arrowWakes:AirWake[] = [];
  private readonly models:Model[] = [];
  private readonly axis = new T.Vector3();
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
    this.acquire("rock",0);
    this.acquire("greatarrow",0);
    this.clear();
  }
  private acquire(kind:ProjectileKind,serial:number) {
    let model=this.models.find(m=>m.kind===kind && !m.mesh.visible && !m.wake?.visible);
    if (!model) {
      const visibility=kind==="greatarrow" ? {value:1} : undefined;
      model={kind,mesh:visibility ? greatArrowModel(visibility) : throwStoneModel(),shadow:new T.Mesh(this.shadowGeometry,this.shadowMaterial),
        serial,used:true,distance:0,last:new T.Vector3(),visibility};
      if(kind==="greatarrow"){
        model.wake=new AirWake([0,1],10,.31,.8);
        this.arrowWakes.push(model.wake);
      }
      this.models.push(model); this.root.add(model.shadow,model.mesh);
    }
    model.serial=serial;model.distance=0;
    model.wake?.reset();
    model.mesh.visible=true;
    return model;
  }
  private traceArrow(model:Model, distance:number, dt:number) {
    // Two strands peel away from opposite sides of the shaft behind the broadhead.
    const {position,quaternion}=model.mesh;
    const angle=2.1*distance, x=.26*Math.cos(angle), y=.26*Math.sin(angle);
    this.left.set(x,y,.68).applyQuaternion(quaternion).add(position);
    this.right.set(-x,-y,.82).applyQuaternion(quaternion).add(position);
    model.wake!.updatePoints(dt,true,this.left,this.right,1.35);
  }
  private placeShadow({shadow,mesh,kind}:Model,velocity:T.Vector3) {
    shadow.position.set(mesh.position.x,groundY+.014+snowTop(mesh.position.x,mesh.position.z),mesh.position.z);
    if (kind==="greatarrow") {
      const axis=this.axis.copy(velocity).normalize();
      shadow.position.x-=greatArrowLength*.5*axis.x; shadow.position.z-=greatArrowLength*.5*axis.z;
      shadow.rotation.y=Math.atan2(axis.x,axis.z);shadow.scale.set(.17,1,greatArrowLength);
    } else shadow.scale.setScalar(.29+.055*Math.min(4,mesh.position.y));
  }
  // Show these shots and no others. dt is the time since the last frame.
  draw(dt:number,shots:Iterable<ShotView>) {
    for(const model of this.models)model.used=false;
    for(const {serial,kind,at,velocity,turn,distance,stuck} of shots) {
      let model=this.models.find(m=>m.serial===serial && m.kind===kind && m.mesh.visible);
      if(!model){
        model=this.acquire(kind,serial);
        model.last.copy(at);
        model.distance=distance;
      }
      model.used=true;
      model.mesh.position.copy(at);
      model.mesh.quaternion.copy(turn);
      model.shadow.visible=!stuck;
      if(model.visibility)model.visibility.value=stuck?.inSoil ? T.MathUtils.smoothstep(stuck.left,0,fadeSeconds) : 1;
      if(stuck){
        if(model.wake?.visible)model.wake.updatePoints(dt,false,this.left,this.right);
        continue;
      }
      if(kind==="greatarrow"){
        if(distance>model.distance)this.dirt?.arrowPass(model.last,at,model.distance,distance);
        this.traceArrow(model,distance,dt);
      }
      model.last.copy(at);
      model.distance=distance;
      this.placeShadow(model,velocity);
    }
    for(const model of this.models){
      if(model.used)continue;
      model.mesh.visible=model.shadow.visible=false;
      if(model.wake?.visible)model.wake.updatePoints(dt,false,this.left,this.right);
    }
  }
  clear() {for(const model of this.models) {model.mesh.visible=model.shadow.visible=false;model.wake?.reset();}}
}
