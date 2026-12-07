import * as T from "three";
import { bombModel, bombModelScale, wickTip } from "./cinderBombModel";
import { groundY } from "./world";
import type { Blow } from "./sever";
import { BombBelt } from "./bombBelt";
import { CinderBurst } from "./cinderBurst";

export const bombCooldown = 7.5;
export const bombDamage = 2;
export const blastRadius = 1.50;
export const blastStaggerRadius = blastRadius * 2;
const lanes = [-.69, -.23, .23, .69];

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

function emberFlare() {
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    uniforms:{age:{value:-1}},
    vertexShader:`varying vec2 coord; uniform float age;
      void main(){
        coord=position.xy*2.;
        vec4 eye=modelViewMatrix*vec4(0.,0.,0.,1.);
        eye.xy+=coord*(age<0. ? .034 : .20+1.72*(1.-pow(1.-age,3.)));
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

export class CinderBombs {
  readonly root=new T.Group();
  readonly belt:BombBelt;
  readonly hand=bombModel();
  readonly burst=new CinderBurst(lanes.length);
  private readyAt=-Infinity;
  private volley=0;
  private thrown=0;
  private time=0;
  private readonly previousPalm=new T.Vector3();
  private readonly releasePoint=new T.Vector3();
  private readonly projectiles=lanes.map((_,slot)=>{
    const shell=this.hand.clone(), flare=emberFlare();
    this.root.add(shell,flare);
    return {slot,shell,flare,origin:new T.Vector3(),target:new T.Vector3(),releasedAt:0,duration:0,jitter:0,live:false};
  });

  constructor(thigh?:T.Object3D, private readonly onThrow?:(origin:T.Vector3)=>void) {
    this.belt=new BombBelt(this.hand,thigh);
    this.root.add(this.hand,this.burst.smoke,this.burst.shards,this.burst.nails);
    this.reset();
  }
  reset() {
    this.readyAt=-Infinity;
    this.belt.reset();
    this.burst.reset();
    this.endCast();
    for(const p of this.projectiles)p.live=p.shell.visible=p.flare.visible=false;
  }
  remaining(now:number) { return Math.max(0,this.readyAt-now); }
  endCast() {
    this.thrown=0;
    this.hand.visible=false;
  }
  throwPose(now:number, windupPhase:number, attackRate=1) {
    const ease=T.MathUtils.smootherstep;
    if (!this.thrown) {
      const reach=ease(windupPhase,.49,1);
      return {draw:ease(windupPhase,0,.48)*(1-reach),reach,holding:windupPhase>=.30,angle:lanes[0]};
    }
    const last=this.projectiles[this.thrown-1], age=now-last.releasedAt;
    if (this.thrown===lanes.length) {
      if (age*attackRate>=.25) return;
      return {draw:0,reach:1-ease(age*attackRate,.045,.25),holding:false,angle:lanes[this.thrown-1]};
    }
    const phase=age/(last.duration*.5);
    // Recover faster and hold the next pot drawn until its release beat.
    const recover=phase*attackRate, cast=1-(1-phase)*attackRate;
    const draw=ease(recover,.06,.48)*(1-ease(cast,.55,.95));
    const reach=1-ease(recover,.04,.39)+ease(cast,.55,1);
    const angle=T.MathUtils.lerp(lanes[this.thrown-1],lanes[this.thrown],ease(phase,.15,.83));
    return {draw,reach,holding:recover>=.43 && phase<1,angle};
  }
  release(origin:T.Vector3, heading:number, now:number, strike:number, random=Math.random) {
    if(this.remaining(now)>0)return false;
    this.readyAt=now+bombCooldown;
    this.volley=strike;
    this.time=now;
    this.thrown=0;
    this.previousPalm.copy(origin);
    this.hand.position.copy(origin);
    this.projectiles.forEach((p,i)=>{
      // Keep the spread aimed where the player selected, even as the throwing hand moves.
      p.target.copy(bombLanding(origin,heading,i,random));
      p.jitter=(random()-.5)*.12;
    });
    this.throwNext(origin,now);
    return true;
  }
  private throwNext(origin:T.Vector3, at:number) {
    const index=this.thrown++, p=this.projectiles[index];
    p.origin.copy(origin);
    p.releasedAt=at;
    p.duration=.46+.055*origin.distanceTo(p.target)+p.jitter;
    p.shell.position.copy(origin);
    p.shell.rotation.set(0,index*2.4,0);
    positionEmber(p.shell,p.flare);
    p.flare.material.uniforms.age.value=-1;
    p.live=p.shell.visible=p.flare.visible=true;
    this.hand.visible=false;
    this.onThrow?.(p.origin);
  }
  update(dt:number, impact:(point:T.Vector3, strike:number)=>void, now=this.time+dt) {
    this.belt.update(dt);
    while(this.thrown>0 && this.thrown<lanes.length) {
      const last=this.projectiles[this.thrown-1], at=last.releasedAt+last.duration*.5;
      if(at>now || now<=this.time) break;
      // A long frame can cross several midpoints. Sample the palm at each crossing.
      this.releasePoint.lerpVectors(this.previousPalm,this.hand.position,(at-this.time)/(now-this.time));
      this.throwNext(this.releasePoint,at);
    }
    this.previousPalm.copy(this.hand.position);
    this.time=now;
    for(const p of this.projectiles){
      if(!p.live)continue;
      const age=now-p.releasedAt;
      if(age<p.duration){
        const t=age/p.duration;
        p.shell.position.lerpVectors(p.origin,p.target,t);
        p.shell.position.y+=.5*13*p.duration*p.duration*t*(1-t);
        p.shell.rotation.z=age*9;
        positionEmber(p.shell,p.flare);
        continue;
      }
      if(p.shell.visible){
        p.shell.visible=false;
        p.flare.position.copy(p.target);
        p.flare.position.y+=.16;
        this.burst.burst(p.slot,p.target,p.releasedAt+p.duration);
        impact(p.target,this.volley);
      }
      const fade=Math.min(1,(age-p.duration)/.37);
      p.flare.material.uniforms.age.value=fade;
      if(fade===1)p.flare.visible=p.live=false;
    }
    this.burst.update(now);
  }
}

// Check the posed surface, so blasts can graze a paw or the end of the serpent.
export function blastContact(bones:readonly {node:T.Group}[], center:T.Vector3) {
  const sphere=new T.Sphere(), sample=new T.Vector3();
  let nearest=blastStaggerRadius**2, hit:{mesh:T.Mesh;point:T.Vector3}|undefined;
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
  return {...hit, damaging:distance<=blastRadius,
    pressure:1.15-.55*T.MathUtils.smoothstep(distance,blastRadius,blastStaggerRadius)};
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
