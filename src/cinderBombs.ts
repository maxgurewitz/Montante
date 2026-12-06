import * as T from "three";
import { cloud, type Splat } from "./splats";
import { groundY } from "./world";
import type { Blow } from "./sever";
import { BombBelt } from "./bombBelt";

export const bombCooldown = 15;
export const bombDamage = 2;
export const blastRadius = 1.50;
const bombModelScale = 2 / 3;
const lanes = [-.69, -.23, .23, .69];

function bombModel() {
  const pieces:Splat[] = [{p:[0,0,0], s:[.094,.104,.094], c:0xcc652b, m:.38, rough:.21}];
  // Dark iron ribs leave the glowing amber visible in narrow windows.
  for (let rib=0; rib<6; rib++) {
    for (let j=0; j<13; j++) {
      const t=j*Math.PI/12, yaw=rib*Math.PI/3+.34*Math.cos(t);
      const x=Math.sin(t)*Math.cos(yaw), z=Math.sin(t)*Math.sin(yaw);
      pieces.push({p:[.092*x,.103*Math.cos(t),.092*z],s:[.013,.021,.013],c:j%4===0?0xa99a76:0x56473a,m:.78});
    }
  }
  pieces.push({p:[0,.105,0],s:[.043,.019,.043],c:0x99744b,m:.78},
    {p:[0,.127,0],s:[.019,.026,.019],c:0xffcb80,rough:.20});
  const mesh=cloud(pieces);
  mesh.name="Cinder bomb";
  mesh.scale.setScalar(bombModelScale);
  return mesh;
}

export function displayCinderBombs() {
  const bundle=new T.Group();
  for (const [x,z,tilt] of [[-.11,-.08,-.21],[.092,-.09,.25],[-.095,.115,.32],[.117,.096,-.43]]) {
    const bomb=bombModel();
    // Scale the cluster around its contact with the canvas.
    bomb.position.set(x*bombModelScale,-.075+.12*bombModelScale,z*bombModelScale);
    bomb.rotation.z=tilt;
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
        eye.xy+=coord*(age<0. ? .23 : .20+1.72*(1.-pow(1.-age,3.)));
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

export class CinderBombs {
  readonly root=new T.Group();
  readonly belt:BombBelt;
  readonly hand=bombModel();
  private readyAt=-Infinity;
  private volley=0;
  private readonly projectiles=lanes.map(()=>{
    const shell=this.hand.clone(), flare=emberFlare();
    this.root.add(shell,flare);
    return {shell,flare,origin:new T.Vector3(),target:new T.Vector3(),age:0,duration:0,live:false};
  });

  constructor(thigh?:T.Object3D) {
    this.belt=new BombBelt(this.hand,thigh);
    this.root.add(this.hand);
    this.reset();
  }
  reset() {
    this.readyAt=-Infinity;
    this.belt.reset();
    this.hand.visible=false;
    for(const p of this.projectiles)p.live=p.shell.visible=p.flare.visible=false;
  }
  remaining(now:number) { return Math.max(0,this.readyAt-now); }
  release(origin:T.Vector3, heading:number, now:number, strike:number, random=Math.random) {
    if(this.remaining(now)>0)return false;
    this.readyAt=now+bombCooldown;
    this.volley=strike;
    this.hand.visible=false;
    this.projectiles.forEach((p,i)=>{
      p.origin.copy(origin);
      p.target.copy(bombLanding(origin,heading,i,random));
      p.age=0;
      p.duration=.46+.055*origin.distanceTo(p.target)+(random()-.5)*.12;
      p.shell.position.copy(origin);
      p.flare.position.copy(origin);
      p.flare.material.uniforms.age.value=-1;
      p.live=p.shell.visible=p.flare.visible=true;
    });
    return true;
  }
  update(dt:number, impact:(point:T.Vector3, strike:number)=>void) {
    this.belt.update(dt);
    for(const p of this.projectiles){
      if(!p.live)continue;
      p.age+=dt;
      if(p.age<p.duration){
        const t=p.age/p.duration;
        p.shell.position.lerpVectors(p.origin,p.target,t);
        p.shell.position.y+=.5*13*p.duration*p.duration*t*(1-t);
        p.shell.rotation.z+=dt*9;
        p.flare.position.copy(p.shell.position);
        continue;
      }
      if(p.shell.visible){
        p.shell.visible=false;
        p.flare.position.copy(p.target);
        p.flare.position.y+=.16;
        impact(p.target,this.volley);
      }
      const fade=Math.min(1,(p.age-p.duration)/.37);
      p.flare.material.uniforms.age.value=fade;
      if(fade===1)p.flare.visible=p.live=false;
    }
  }
}

// Check the posed surface, so blasts can graze a paw or the end of the serpent.
export function blastContact(bones:readonly {node:T.Group}[], center:T.Vector3) {
  const sphere=new T.Sphere(), sample=new T.Vector3();
  let nearest=blastRadius*blastRadius, hit:{mesh:T.Mesh;point:T.Vector3}|undefined;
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
  return hit;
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
