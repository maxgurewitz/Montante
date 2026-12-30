import * as T from "three";
import { dayNight, daylightShader } from "./dayNight";
import { groundY } from "./world";

const capacity=32, lifetime=10;
type Pool={x:number;z:number;yaw:number;area:number;radius:number;age:number};

// One draw for all wet patches. The noise and foam stay anchored to the
// ground as the liquid spreads, so nearby patches share a surface.
export class AcidPools {
  private readonly patches:Pool[]=[];
  private readonly pose=new T.Object3D();
  private readonly age=new T.InstancedBufferAttribute(new Float32Array(capacity),1).setUsage(T.DynamicDrawUsage);
  readonly mesh=new T.InstancedMesh(new T.PlaneGeometry(2,2).rotateX(-Math.PI/2),
    new T.ShaderMaterial({
      transparent:true,depthWrite:false,
      uniforms:{daylight:dayNight.uniform,time:{value:0}},
      vertexShader:/* glsl */ `
        attribute float age;
        varying float elapsed;
        varying vec2 local;
        varying vec3 world;
        void main(){
          elapsed=age;
          local=position.xz;
          world=(instanceMatrix*vec4(position,1.)).xyz;
          gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
        }`,
      fragmentShader:/* glsl */ `
        ${daylightShader}
        uniform float time;
        varying float elapsed;
        varying vec2 local;
        varying vec3 world;
        float hash(vec2 p){
          vec3 h=fract(p.xyx*vec3(.1031,.11369,.13787));
          h+=dot(h,h.yzx+19.19);
          return fract((h.x+h.y)*h.z);
        }
        float noise2d(vec2 p){
          vec2 a=floor(p),f=fract(p);
          f=f*f*(3.-2.*f);
          return mix(mix(hash(a),hash(a+vec2(1,0)),f.x),
                     mix(hash(a+vec2(0,1)),hash(a+1.),f.x),f.y);
        }
        void main(){
          vec2 p=world.xz;
          float dry=smoothstep(6.,${lifetime.toFixed(1)},elapsed);
          float r=length(local), grain=noise2d(p*14.);
          float eddy=noise2d(p*3.1);
          float depth=.73-r+.31*(eddy-.5)+.19*(grain-.5)-dry*(.12+.31*grain);
          float aa=max(.005,fwidth(depth));
          float cover=smoothstep(-aa,aa,depth);
          if(cover<=0.)discard;
          float lip=exp(-abs(depth-.042)*32.);
          float foam=noise2d(p*6.8+vec2(.17,-.12)*time+eddy);
          float ripple=sin(r*29.-elapsed*16.+2.*eddy)*exp(-elapsed*2.6);
          vec2 slope=local*(.57*lip+.16*ripple)+.22*(vec2(grain,foam)-.5);
          // Short-lived bubbles grow and break at different points in the film.
          vec2 cell=p*4.8, id=floor(cell);
          float seed=hash(id), phase=fract(time*(.56+.48*seed)+seed*11.);
          vec2 q=fract(cell)-.25-.5*vec2(seed,hash(id+13.));
          float bubble=length(q)-(.07+.18*phase)*seed;
          float fizz=smoothstep(.18,.48,phase)*(1.-smoothstep(.81,.99,phase))*(1.-dry);
          float bead=fizz*(1.-smoothstep(-.055,.04,bubble));
          vec3 n=normalize(vec3(slope.x+5.*q.x*bead,1.,slope.y+5.*q.y*bead));
          vec3 eye=normalize(cameraPosition-world);
          vec3 ray=reflect(-eye,n);
          vec3 sky=mix(horizonLight(ray),daylight.zenith,smoothstep(.03,.8,ray.y));
          vec3 sun=daylight.direction;
          float sheen=pow(max(0.,dot(n,normalize(eye+sun))),54.);
          float grit=noise2d(p*41.);
          float scum=smoothstep(.27,.93,.37*foam+.33*eddy+.19*grain+.11*grit+.07*lip);
          vec3 bile=mix(vec3(.039,.035,.001),vec3(.297,.24,.012),scum);
          bile+=vec3(.135,.116,.029)*fizz*exp(-abs(bubble)*29.);
          vec3 light=daylight.ambient+daylight.direct*(.18+.31*skyDiffuse(dot(n,sun)));
          float glint=smoothstep(.73,.99,dot(ray,sun))*(.22+.78*grit);
          vec3 wet=bile*light+sky*(.027+.057*lip+.11*bead)+daylight.direct*(.58*sheen+.24*glint);
          gl_FragColor=vec4(wet,cover*(.35+.48*smoothstep(0.,.18,depth))*(1.-dry));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),capacity);

  // `melt` tells how high the bottom of the hole is that a patch eats itself.
  constructor(private readonly melt:(x:number,z:number,radius:number)=>number=()=>0){
    this.mesh.name="Settled vulture acid";
    this.mesh.geometry.setAttribute("age",this.age);
    this.mesh.frustumCulled=false;
    this.mesh.count=0;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  }
  deposit(p:T.Vector3,v:T.Vector3,amount:number){
    // Feed the nearest patch without pulling an existing stain along with
    // a moving target. A sweeping stream leaves a trail of connected lobes.
    let pool:Pool|undefined, nearest=Infinity;
    for(const other of this.patches){
      const d=(other.x-p.x)**2+(other.z-p.z)**2;
      if(other.age<6 && d<nearest && d<Math.max(.42,.46*other.area)){
        pool=other;nearest=d;
      }
    }
    if(!pool){
      if(this.patches.length===capacity){
        const oldest=this.patches.reduce((a,b)=>a.age>b.age?a:b);
        this.patches.splice(this.patches.indexOf(oldest),1);
      }
      pool={x:p.x,z:p.z,yaw:Math.atan2(v.x,v.z),area:.09,radius:.19,age:0};
      this.patches.push(pool);
    }
    pool.age=0;
    pool.area=Math.min(2.6,pool.area+amount);
  }
  advance(dt:number){
    if(!this.patches.length)return;
    this.mesh.material.uniforms.time.value+=dt;
    let count=0;
    for(const pool of this.patches){
      pool.age+=dt;
      if(pool.age>=lifetime)continue;
      pool.radius=T.MathUtils.damp(pool.radius,Math.sqrt(pool.area),6,dt);
      this.pose.position.set(pool.x,groundY+.006+this.melt(pool.x,pool.z,pool.radius),pool.z);
      this.pose.rotation.y=pool.yaw;
      this.pose.scale.set(.87*pool.radius,1,1.14*pool.radius);
      this.pose.updateMatrix();
      this.mesh.setMatrixAt(count,this.pose.matrix);
      this.age.setX(count,pool.age);
      this.patches[count++]=pool;
    }
    this.mesh.count=this.patches.length=count;
    this.mesh.instanceMatrix.needsUpdate=this.age.needsUpdate=true;
  }
  clear(){
    this.mesh.count=this.patches.length=0;
  }
}
