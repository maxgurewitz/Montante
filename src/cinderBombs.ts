import * as T from "three";
import { bombModel, bombModelScale, wickTip } from "./cinderBombModel";
import { groundY } from "./world";
import type { Blow } from "./sever";
import { BombBelt } from "./bombBelt";
import { CinderBurst } from "./cinderBurst";

export const bombCooldown = 6.5;
export const bombDamage = 2;
// The original effects and fixture hitboxes use a 1.5 m damage radius.
export type Blast = ReturnType<typeof blastSize>;
function blastSize(scale: number) {
  const radius = 1.5 * scale;
  return { scale, radius, staggerRadius: radius * 2 } as const;
}
export const mainBlast = blastSize(1.5);
export const fixtureBlast = blastSize(1);
export const lanes = [-.69, -.23, .23, .69];
const halfLane = (lanes[1]-lanes[0])*.5;
const minRange = .8, maxRange = 7.5;
export type BombTarget = {position:T.Vector3; velocity?:T.Vector3};
export const flightTime = (distance:number,jitter:number) => .46+.055*distance+jitter;

// The hands reach for the belt and up behind the shoulder, then follow the
// throw. Undefined when the arms are free again.
export function throwPose(now:number, windupPhase:number, belt:{readonly readyAt:number;readonly thrownAt:number}, attackRate=1) {
  const ease=T.MathUtils.smootherstep;
  if(now>=belt.readyAt) {
    const reach=ease(windupPhase,.49,1);
    return {draw:ease(windupPhase,0,.48)*(1-reach),reach,holding:windupPhase>=.30};
  }
  const age=(now-belt.thrownAt)*attackRate;
  if(age<.25)return {draw:0,reach:1-ease(age,.045,.25),holding:false};
}
export function bombAt(from:T.Vector3, target:T.Vector3, duration:number, age:number, out:T.Vector3) {
  const t=age/duration;
  out.lerpVectors(from,target,t);
  out.y+=.5*13*duration*duration*t*(1-t);
  return out;
}

export function displayCinderBombs() {
  const bundle=new T.Group(), first=bombModel();
  for (const [x,z,tilt] of [[-.11,-.08,-.21],[.092,-.09,.25],[-.095,.115,.32],[.117,.096,-.43]]) {
    const bomb=bundle.children.length ? first.clone() : first;
    // The rolling canvas clips each pot in its own frame.
    if (bomb!==first) bomb.material=(first.material as T.ShaderMaterial).clone();
    // Scale the cluster around its contact with the canvas.
    bomb.position.set(x*bombModelScale,-.075+.12*bombModelScale,z*bombModelScale);
    bomb.rotation.z=tilt;
    bomb.rotation.y=bundle.children.length*2.4;
    bundle.add(bomb);
  }
  return bundle;
}

// Each vial has its own lane. The jitter stays inside that lane even at its extremes.
export function bombLanding(origin:T.Vector3, heading:number, lane:number, random:()=>number) {
  const angle=heading+lanes[lane]+(random()-.5)*.13;
  const range=3.35-.60*Math.abs(lanes[lane])+(random()-.5)*.72;
  return new T.Vector3(origin.x-Math.sin(angle)*range,groundY,origin.z-Math.cos(angle)*range);
}

// Intersect each predicted blast circle with the original throw ray. Each
// interval is a set of distances that can damage that target without steering.
export function assistLanding(target:T.Vector3, palm:T.Vector3, laneYaw:number,
  jitter:number, player:T.Vector3, targets:BombTarget[], blastRadius:number) {
  const dx=target.x-palm.x, dz=target.z-palm.z;
  const fallback=Math.hypot(dx,dz), ux=dx/fallback, uz=dz/fallback;
  const fx=-Math.sin(laneYaw), fz=-Math.cos(laneYaw);
  const hits:{depth:number; near:number; far:number}[]=[];
  for(const {position,velocity} of targets) {
    let x=position.x-player.x, z=position.z-player.z;
    // Use the unscattered slice for eligibility, even at the yaw wrap.
    const angle=Math.atan2(x*fz-z*fx,x*fx+z*fz);
    if(Math.abs(angle)>halfLane+1e-8)continue;
    if(velocity) {
      // Give closing enemies a short lead. Cap it so a lunge, recoil or
      // sudden change of direction cannot drag the throw across the arena.
      const distance=Math.hypot(position.x-palm.x,palm.y-groundY,position.z-palm.z);
      // At melee range the attacker will stop before crossing the player.
      const maxLead=Math.min(1.65,.6*Math.hypot(x,z));
      const lead=Math.min(.75*flightTime(distance,jitter),maxLead/Math.max(.001,Math.hypot(velocity.x,velocity.z)));
      x+=velocity.x*lead;
      z+=velocity.z*lead;
    }
    const depth=x*ux+z*uz, across=x*uz-z*ux;
    if(depth<=0 || Math.abs(across)>blastRadius)continue;
    const reach=Math.sqrt(blastRadius**2-across**2);
    const near=Math.max(minRange,depth-reach), far=Math.min(maxRange,depth+reach);
    if(near<=far)hits.push({depth,near,far});
  }
  hits.sort((a,b)=>a.depth-b.depth || a.near-b.near);
  let range=fallback;
  for(const [i,first] of hits.entries()){
    let {near,far}=first, sum=first.depth, count=1;
    if(i===0)range=T.MathUtils.clamp(sum,near,far);
    // Start with the closest pack, adding members only while one blast
    // still covers everyone. An isolated target is the fallback.
    for(let j=i+1;j<hits.length;j++){
      const next=hits[j];
      if(next.depth>far+blastRadius)break;
      if(next.near>far || next.far<near)continue;
      near=Math.max(near,next.near);
      far=Math.min(far,next.far);
      sum+=next.depth;
      count++;
    }
    if(count>1){
      range=T.MathUtils.clamp(sum/count,near,far);
      break;
    }
  }
  target.set(player.x+ux*range,groundY,player.z+uz*range);
}

function emberFlare(blastScale:T.IUniform<number>) {
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    uniforms:{age:{value:-1},blastScale},
    vertexShader:`varying vec2 coord; uniform float age, blastScale;
      void main(){
        coord=position.xy*2.;
        vec4 eye=modelViewMatrix*vec4(0.,0.,0.,1.);
        eye.xy+=coord*(age<0. ? .034 : blastScale*(.20+1.72*(1.-pow(1.-age,3.))));
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`varying vec2 coord; uniform float age;
      void main(){
        float r=length(coord), a=atan(coord.y,coord.x+.00001);
        float rim=.62+.07*sin(a*8.)+.055*sin(a*13.);
        float light=exp(-5.*r*r)*(1.-smoothstep(.7,1.,r));
        if(age>=0.)light=(exp(-5.*r)+.46*exp(-32.*abs(r-rim))+.24*pow(max(0.,cos(9.*a+r*5.)),12.)*(1.-smoothstep(.2,1.,r)))*pow(1.-age,1.6);
        gl_FragColor=vec4(mix(vec3(1.,.24,.055),vec3(1.,.84,.44),exp(-6.*r)),light);
      }`
  });
  const mesh=new T.Mesh(new T.PlaneGeometry(),material);
  mesh.frustumCulled=false;
  return mesh;
}

function positionEmber(shell:T.Mesh, flare:T.Mesh) {
  shell.updateMatrix();
  flare.position.copy(wickTip).applyMatrix4(shell.matrix);
}

// A vial in the air, as the rules keep it.
export interface FlyingBomb {
  readonly slot:number; readonly from:T.Vector3; readonly target:T.Vector3; readonly thrownAt:number; readonly duration:number;
}
const flareLife=.37;

// One fighter's bombs: the bundle on the belt, the vial in the hand, the
// volley in the air and the smoke it leaves.
export class CinderBombs {
  readonly root=new T.Group();
  readonly belt:BombBelt;
  readonly hand=bombModel();
  private readonly blastScale={value:mainBlast.scale as number};
  readonly burst=new CinderBurst(lanes.length,this.blastScale);
  private readonly projectiles=lanes.map(()=>{
    const shell=this.hand.clone(), flare=emberFlare(this.blastScale);
    this.root.add(shell,flare);
    return {shell,flare,burstAt:-Infinity};
  });

  constructor(thigh?:T.Object3D) {
    this.belt=new BombBelt(this.hand,thigh);
    this.root.add(this.hand,this.burst.smoke,this.burst.shards,this.burst.nails);
    this.reset();
  }
  reset(size:Blast=mainBlast) {
    this.blastScale.value=size.scale;
    this.belt.reset();
    this.burst.reset();
    this.hand.visible=false;
    for(const p of this.projectiles) {
      p.shell.visible=p.flare.visible=false;
      p.burstAt=-Infinity;
    }
  }
  // The vial leaves the belt with the fist, once the hero has their pose.
  hold(hero:{supportPalm(out:T.Vector3):T.Vector3}, holding:boolean) {
    this.hand.visible=holding;
    if(holding)hero.supportPalm(this.hand.position);
  }
  explode(slot:number, point:T.Vector3, time:number) {
    const {flare}=this.projectiles[slot];
    flare.position.copy(point);
    flare.position.y+=.16*this.blastScale.value;
    this.projectiles[slot].burstAt=time;
    this.burst.burst(slot,point,time);
  }
  update(dt:number, now:number, flying:Iterable<FlyingBomb>) {
    this.belt.update(dt);
    for(const {shell,flare,burstAt} of this.projectiles) {
      const fade=(now-burstAt)/flareLife;
      shell.visible=false;
      flare.visible=fade>=0 && fade<1;
      flare.material.uniforms.age.value=fade;
    }
    for(const bomb of flying) {
      const {shell,flare}=this.projectiles[bomb.slot], age=Math.min(bomb.duration,Math.max(0,now-bomb.thrownAt));
      bombAt(bomb.from,bomb.target,bomb.duration,age,shell.position);
      shell.rotation.set(0,bomb.slot*2.4,age*9);
      positionEmber(shell,flare);
      flare.material.uniforms.age.value=-1;
      shell.visible=flare.visible=true;
    }
    this.burst.update(now);
  }
}

// Check the posed surface, so blasts can graze a paw or the end of the serpent.
export function blastContact(bones:readonly {node:T.Group}[], center:T.Vector3, {radius,staggerRadius}:Pick<Blast,"radius"|"staggerRadius">) {
  const sphere=new T.Sphere(), sample=new T.Vector3();
  let nearest=staggerRadius**2, hit:{mesh:T.Mesh;point:T.Vector3}|undefined;
  for(const {node} of bones){
    const mesh=node.children[0] as T.Mesh;
    const geom=mesh.geometry;
    mesh.updateWorldMatrix(true,false);
    sphere.copy(geom.boundingSphere!).applyMatrix4(mesh.matrixWorld);
    if(sphere.distanceToPoint(center)>Math.sqrt(nearest))continue;
    const samples=geom.getAttribute("center");
    for(let i=0;i<samples.count;i+=3){
      sample.fromBufferAttribute(samples,i).applyMatrix4(mesh.matrixWorld);
      const distance=sample.distanceToSquared(center);
      if(distance>nearest)continue;
      nearest=distance;
      hit??={mesh,point:new T.Vector3()};
      hit.mesh=mesh;
      hit.point.copy(sample);
    }
  }
  if(!hit)return;
  const distance=Math.sqrt(nearest);
  return {...hit, damaging:distance<=radius,
    pressure:1.15-.55*T.MathUtils.smoothstep(distance,radius,staggerRadius)};
}

export function blastBlow(center:T.Vector3, point:T.Vector3) {
  const travel=point.clone().sub(center);
  travel.y=Math.max(.35,travel.y);
  travel.normalize();
  const across=new T.Vector3(travel.z,0,-travel.x);
  if(across.lengthSq()<.001)across.set(1,0,0);
  across.normalize();
  const plane=new T.Plane().setFromNormalAndCoplanarPoint(across.clone().cross(travel).normalize(),point);
  const patch=new T.Triangle(point.clone().addScaledVector(across,-.23),point.clone().addScaledVector(across,.23),point.clone().addScaledVector(travel,.30));
  const blow:Blow={point,plane,travel,sweep:[patch],speed:22,edgeFraction:.5,edgeSide:1};
  return {blow,patch};
}
