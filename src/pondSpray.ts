import * as T from "three";
import { dayNight, daylightShader } from "./dayNight";
import { pondMaps } from "./pondField";

const capacity=24;
const sectors=92, rows=6;

// One reusable crown plus a fringe of stretched droplets in the same draw.
// A row is a fraction of the launch speed, not a fixed height. Slower water
// falls back into the pond before the fingers of spray at the rim.
function sprayGeometry(){
  const geometry=new T.InstancedBufferGeometry();
  const positions:number[]=[],corners:number[]=[],indices:number[]=[];
  for(let j=0;j<=rows;j++)for(let i=0;i<=sectors;i++){
    const k=positions.length/3;
    positions.push(i/sectors,j/rows,0);
    corners.push(0,0);
    if(j && i)indices.push(k-sectors-2,k-sectors-1,k, k-sectors-2,k,k-1);
  }
  // Keep the same offsets throughout a flight. Each instance rotates the
  // pattern and stretches it along the local direction of displacement.
  for(let i=0;i<96;i++){
    const k=positions.length/3;
    const u=Math.random(), v=Math.random(), size=1+Math.random();
    for(let j=0;j<4;j++){
      positions.push(u,v,size);
      corners.push(j&1?1:-1,j&2?1:-1);
    }
    indices.push(k,k+1,k+2, k+2,k+1,k+3);
  }
  geometry.setIndex(indices);
  geometry.setAttribute("position",new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute("uv",new T.Float32BufferAttribute(corners,2));
  return geometry;
}

const sprayVertex=/* glsl */`
attribute vec4 origin;
attribute vec4 plume;
uniform float now, surface;
varying vec2 coord;
varying vec4 spray;
void main(){
  float force=origin.w;
  float t=(now-origin.z)/(.25+.24*force);
  if(t<0.||t>=1.){gl_Position=vec4(2.,2.,2.,1.);return;}
  bool drop=position.z>0.;
  // What is shaken off a coat has no crown, and falls from the height of a back.
  bool shaken=plume.z<0.;
  if(shaken&&!drop){gl_Position=vec4(2.,2.,2.,1.);return;}
  float u=position.x;
  float angle=6.283185*(u+plume.w);
  vec2 outwards=vec2(cos(angle),sin(angle));
  float bias=dot(plume.xy,outwards);
  float lobes=.15*sin(31.416*u+plume.w*6.)+.115*sin(69.115*u)+.10*cos(119.38*u+plume.w*7.);
  float speed=drop ? .54+.51*position.y : .18+.89*sqrt(position.y);
  float energy=clamp(1.+bias+lobes,.2,1.65);
  float high=.12+.70*force;
  float lift=speed*sqrt(drop ? energy : 1.+bias+.41*lobes*position.y);
  float y=4.*high*t*(lift-t)+(shaken ? .42*(1.-t*t) : 0.);
  float variance=fract(position.z);
  // Slow inner spray falls almost vertically while faster beads fan outward.
  float trail=fract(variance*23.1);
  float fan=drop ? .48+1.08*trail : .29+.78*position.y;
  float expansion=drop ? energy : 1.+.47*bias+.13*lobes;
  float reach=(.41+force)*expansion*fan;
  float radius=abs(plume.z)*.28+reach*t*(2.08-.85*t);
  vec3 world=vec3(origin.x,surface+max(0.,y),origin.y);
  world.xz+=outwards*radius;
  vec4 view=viewMatrix*vec4(world,1.);
  if(drop){
    vec2 velocity=(mat3(viewMatrix)*vec3(outwards.x*reach*(2.08-1.7*t),
      4.*high*(lift-2.*t),outwards.y*reach*(2.08-1.7*t))).xy;
    vec2 axis=normalize(velocity+vec2(.0001,0.));
    float size=(.011+.009*force)*(.45+variance);
    view.xy+=size*(axis*uv.y*(1.08+.59*length(velocity)*(.44+trail))+vec2(axis.y,-axis.x)*uv.x);
    coord=uv;
  } else {
    coord=vec2(u+plume.w+.014*position.y*cos(angle*5.),position.y);
  }
  float detail=drop ? trail : .45+.42*cos(50.265*u+plume.w*11.)+.24*sin(94.248*u);
  spray=vec4(t,drop ? 1. : 0.,(drop ? smoothstep(0.,.05,y) : 1.)*min(1.,energy*1.45),detail);
  gl_Position=projectionMatrix*view;
}`;

const sprayFragment=/* glsl */`
${daylightShader}
uniform sampler2D film;
varying vec2 coord;
varying vec4 spray;
void main(){
  float t=spray.x;
  float opacity, glint;
  if(spray.y>.5){
    float d=dot(coord,coord);
    opacity=(.47+.39*spray.w)*(1.-smoothstep(.05,1.,d));
    glint=.35+.42*spray.w+.28*coord.y;
  }else{
    vec2 sampleUV=vec2(coord.x,clamp(coord.y+.12*t,.01,.99));
    vec2 mask=texture2D(film,sampleUV).rg;
    vec2 lace=texture2D(film,vec2(2.71*coord.x+t*.037,sampleUV.y*.42)).rg;
    mask.r*=.56+.48*lace.r;
    mask.g+=.22*lace.g;
    float tear=.05+1.04*t+.14*spray.w;
    float coverage=smoothstep(tear-.13,tear+.11,mask.r);
    glint=mask.g*.8+.35*(1.-smoothstep(.03,.17,abs(mask.r-tear)))+.18*spray.w;
    opacity=coverage*(.28+.45*glint)*smoothstep(0.,.24,coord.y);
  }
  opacity*=spray.z*(1.-smoothstep(.53,.98,t));
  if(opacity<.018)discard;
  vec3 light=daylight.ambient+daylight.direct*(.24+.56*daylight.direction.y);
  vec3 tint=mix(vec3(.021,.055,.048),vec3(.52,.70,.80),glint);
  gl_FragColor=vec4(light*tint,opacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class PondSpray {
  readonly mesh:T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>;
  private readonly origins=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4);
  private readonly plumes=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4);
  private readonly film=new T.DataTexture(pondMaps.film,256,128,T.RGFormat);
  private time=0;
  constructor(surface:number){
    const geometry=sprayGeometry();
    geometry.instanceCount=0;
    geometry.setAttribute("origin",this.origins.setUsage(T.DynamicDrawUsage));
    geometry.setAttribute("plume",this.plumes.setUsage(T.DynamicDrawUsage));
    this.film.wrapS=T.RepeatWrapping;
    this.film.magFilter=this.film.minFilter=T.LinearFilter;
    this.film.needsUpdate=true;
    const material=new T.ShaderMaterial({
      uniforms:{now:{value:0},film:{value:this.film},surface:{value:surface},daylight:dayNight.uniform},
      transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
      vertexShader:sprayVertex,fragmentShader:sprayFragment,
    });
    this.mesh=new T.Mesh(geometry,material);
    this.mesh.name="Pond spray";
    this.mesh.visible=false;
    this.mesh.frustumCulled=false;
    this.mesh.renderOrder=-3;
  }
  emit(x:number,z:number,force:number,radius:number,dx:number,dz:number){
    const g=this.mesh.geometry;
    let i=g.instanceCount;
    if(i<capacity)g.instanceCount++;
    else {
      i=0;
      for(let j=1;j<capacity;j++)if(this.origins.getZ(j)<this.origins.getZ(i))i=j;
    }
    const scale=.59/Math.max(.001,Math.hypot(dx,dz));
    this.origins.setXYZW(i,x,z,this.time,Math.min(2,force));
    this.plumes.setXYZW(i,dx*scale,dz*scale,radius,Math.random());
    this.origins.needsUpdate=this.plumes.needsUpdate=true;
    this.mesh.visible=true;
  }
  update(dt:number){
    this.time+=dt;
    this.mesh.material.uniforms.now.value=this.time;
    const g=this.mesh.geometry;
    for(let i=g.instanceCount-1;i>=0;i--){
      if(this.time-this.origins.getZ(i)<.25+.24*this.origins.getW(i))continue;
      const last=--g.instanceCount;
      if(i!==last){
        this.origins.copyAt(i,this.origins,last);
        this.plumes.copyAt(i,this.plumes,last);
        this.origins.needsUpdate=this.plumes.needsUpdate=true;
      }
    }
    this.mesh.visible=g.instanceCount>0;
  }
  dispose(){
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();this.mesh.material.dispose();this.film.dispose();
  }
}
