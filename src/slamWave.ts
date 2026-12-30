import * as T from "three";
import { snowTop } from "./season";
import { groundY } from "./world";

// How much of its way the front has covered, and how much of its life is gone.
export function wavePace(age:number,radius:number) {
  const t=Math.min(1,age/(.25+radius*.049));
  return {t,progress:1-(1-t)**1.6};
}
export const waveHeight=groundY+.052;
const crestSpacing=.37;

// The pressure front of one fighter's slams, drawn from the wave they started.
export class SlamWave {
  readonly mesh: T.Mesh<T.PlaneGeometry,T.ShaderMaterial>;
  // Which wave this is, and how many crests of dust it has thrown up.
  private strike=-1;
  private crests=0;
  constructor() {
    const material = new T.ShaderMaterial({
      transparent:true,depthWrite:false,uniforms:{front:{value:0},fade:{value:0}},
      vertexShader:`varying vec2 ground;
        void main(){ground=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 ground;uniform float front,fade;
        void main(){
          float r=length(ground);vec2 d=ground/max(r,.001);
          float ripples=sin(dot(d,vec2(9.7,13.6)))+.5*sin(dot(d,vec2(-21.4,11.8)));
          float gust=.67+.22*sin(dot(d,vec2(15.,-19.)))+.10*sin(dot(d,vec2(39.,22.)));
          float crest=r-front*(1.+.012*ripples);
          float band=crest/.016, trail=(crest+.038)/.037;
          float lip=exp(-band*band),wake=exp(-trail*trail);
          float a=(.36*lip+.20*wake)*gust*fade;
          if(a<.008)discard;
          gl_FragColor=vec4(mix(vec3(.22,.145,.087),vec3(.72,.69,.60),lip),a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    });
    this.mesh=new T.Mesh(new T.PlaneGeometry(2.12,2.12),material);
    this.mesh.rotation.x=-Math.PI/2;
    this.mesh.name="Slam pressure front";
    this.mesh.visible=false;
  }
  // `ahead` is the time since the last tick. Dust rises at fixed intervals of
  // travel, so it follows the front at any frame rate.
  show(wave:{readonly center:T.Vector3;readonly radius:number;readonly age:number;readonly strike:number}|undefined,ahead=0,
    crest?:(center:T.Vector3,distance:number,radius:number)=>void) {
    this.mesh.visible=!!wave;
    if(!wave)return;
    const {center,radius}=wave, {t,progress}=wavePace(wave.age+ahead,radius), {front,fade}=this.mesh.material.uniforms;
    this.mesh.position.copy(center).y+=snowTop(center.x,center.z);
    this.mesh.scale.setScalar(radius);
    front.value=progress;
    fade.value=1-T.MathUtils.smoothstep(t,.48,1);
    if(wave.strike!==this.strike){this.strike=wave.strike;this.crests=0;}
    for(const reached=Math.floor(progress*radius/crestSpacing);this.crests<reached;)crest?.(center,++this.crests*crestSpacing,radius);
  }
  reset() { this.strike=-1;this.crests=0;this.mesh.visible=false; }
}
