import * as T from "three";
import { groundY } from "./world";

export class SlamWave {
  readonly mesh: T.Mesh<T.PlaneGeometry,T.ShaderMaterial>;
  readonly center = new T.Vector3();
  radius = 0;
  front = 0;
  private age = 0;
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
  start(at:T.Vector3,radius:number) {
    this.center.copy(at);this.center.y=groundY+.052;
    this.mesh.position.copy(this.center);
    this.mesh.scale.setScalar(radius);
    this.radius=radius;this.age=this.front=0;
    this.mesh.material.uniforms.front.value=0;
    this.mesh.material.uniforms.fade.value=1;
    this.mesh.visible=true;
  }
  advance(dt:number) {
    this.age+=dt;
    const t=Math.min(1,this.age/(.25+this.radius*.049));
    const progress=1-(1-t)**1.6;
    this.front=progress*this.radius;
    this.mesh.material.uniforms.front.value=progress;
    this.mesh.material.uniforms.fade.value=1-T.MathUtils.smoothstep(t,.48,1);
    this.mesh.visible=t<1;
  }
  reset() { this.radius=this.front=0;this.mesh.visible=false; }
}
