import * as T from "three";
import { dayNight, daylightShader } from "./dayNight";
import type { HeatHaze } from "./heatHaze";

const capacity=96, life=1.12, interval=1/46;

// Each wisp is born in world space, carrying a little of the skull's momentum.
// Air drag arrests its horizontal motion while buoyancy lifts it out of the wake.
export class RageSteam {
  private readonly births=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage);
  private readonly impulses=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage);
  private readonly time={value:0};
  readonly mesh:T.Mesh;
  private readonly previous=new T.Vector3();
  private readonly crown=new T.Vector3();
  private readonly origin=new T.Vector3();
  private readonly velocity=new T.Vector3();
  private readonly at=new T.Vector3();
  private start=-Infinity;
  private until=-Infinity;
  private next=0;
  private tier=0;
  private count=0;

  constructor(private readonly skull:T.Object3D) {
    const quad=new T.PlaneGeometry(2,2), geo=new T.InstancedBufferGeometry();
    geo.index=quad.index;
    geo.setAttribute("position",quad.getAttribute("position"));
    geo.setAttribute("birth",this.births);
    geo.setAttribute("impulse",this.impulses);
    geo.instanceCount=capacity;
    this.mesh=new T.Mesh(geo,new T.ShaderMaterial({
      transparent:true,depthWrite:false,uniforms:{now:this.time, daylight:dayNight.uniform},
      vertexShader:`
        attribute vec4 birth,impulse;
        uniform float now;
        varying vec2 local; varying float seed, age, alpha;
        void main(){
          age=now-birth.w; seed=impulse.w;
          float lifetime=.74+.38*fract(seed*19.73);
          if(age<0. || age>=lifetime){gl_Position=vec4(2.,2.,2.,1.);return;}
          float t=age/lifetime, phase=seed*6.283;
          vec3 pos=birth.xyz+impulse.xyz*(1.-exp(-3.7*age))/3.7;
          pos.y+=.72*age+.43*age*age;
          pos.xz+=age*vec2(.15+.21*sin(phase+age*6.),-.09+.17*cos(phase-age*5.));
          vec4 eye=viewMatrix*vec4(pos,1.);
          float width=(.044+.19*t)*(.8+.48*fract(seed*8.6));
          float angle=.38*sin(phase+age*4.);
          local=position.xy;
          eye.xy+=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*(local*width*vec2(1.,1.55));
          alpha=.56*(1.-smoothstep(.18,1.,t))*smoothstep(0.,.035,age);
          gl_Position=projectionMatrix*eye;
        }`,
      fragmentShader:daylightShader+`
        varying vec2 local; varying float seed, age, alpha;
        void main(){
          vec2 p=local;
          p.x+=.22*sin(p.y*4.+seed*23.+age*7.)+.09*sin(p.y*8.-age*3.);
          float wisps=.65+.35*cos(p.x*7.+p.y*2.+seed*11.);
          float density=exp(-2.9*dot(p,p))*wisps*(1.-smoothstep(.70,1.,length(p)));
          float a=alpha*density; if(a<.006)discard;
          vec3 vapor=vec3(.66,.73,.79)*(.56+daylight.ambient*.40)+.30*daylight.direct;
          gl_FragColor=vec4(vapor,a);
        }`
    }));
    this.mesh.name="Berserker steam";this.mesh.renderOrder=2;this.mesh.frustumCulled=false;
    this.reset();
  }

  private sampleCrown(out:T.Vector3){return this.skull.localToWorld(out.set(0,.205,-.018));}

  reset(){
    for(let i=0;i<capacity;i++)this.births.setW(i,-1e6);
    this.births.needsUpdate=true;this.start=this.until=-Infinity;this.mesh.visible=false;
  }

  burst(tier:number,now:number,movement:T.Vector2){
    this.tier=tier;this.start=now;this.next=now+interval;this.until=now+.33+.11*tier;
    this.sampleCrown(this.origin);this.previous.copy(this.origin);
    this.velocity.set(movement.x,0,movement.y);this.at.copy(this.origin);
    for(let i=0;i<5+2*tier;i++)this.emit(now);
    this.mesh.visible=true;
  }

  private emit(birth:number){
    const i=this.count++ % capacity, angle=this.count*2.399963, seed=(this.count*.618034)%1;
    const power=(1.6+.46*this.tier)*Math.exp(-3.2*(birth-this.start))+.28;
    const x=Math.cos(angle), z=Math.sin(angle);
    this.births.setXYZW(i,this.at.x+.067*x,this.at.y-.028*seed,this.at.z+.067*z,birth);
    this.impulses.setXYZW(i,.36*this.velocity.x+power*x,.28*this.velocity.y+power*(.9+.65*seed),
      .36*this.velocity.z+power*z,seed);
    this.births.needsUpdate=this.impulses.needsUpdate=true;
  }

  update(dt:number,now:number){
    if(!this.mesh.visible)return;
    this.time.value=now;
    if(now>this.until+life){this.mesh.visible=false;return;}
    if(this.next>this.until || dt<=0)return;
    this.sampleCrown(this.crown);
    this.velocity.subVectors(this.crown,this.previous).multiplyScalar(1/dt).clampLength(0,15);
    while(this.next<=Math.min(now,this.until)+1e-7){
      this.at.lerpVectors(this.previous,this.crown,T.MathUtils.clamp(1-(now-this.next)/dt,0,1));
      this.emit(this.next);
      this.next+=interval;
    }
    this.previous.copy(this.crown);
  }

  heat(haze:HeatHaze,now:number){
    const t=(now-this.start)/.34;
    if(t>=0 && t<1)haze.pulseAt(this.origin,.36+.14*this.tier,t,.60*(1-t));
  }
  effort(now:number){
    const age=now-this.start, duration=.35+.19*this.tier;
    return T.MathUtils.smoothstep(age,0,.075)*(1-T.MathUtils.smootherstep(age,duration*.40,duration));
  }
}
