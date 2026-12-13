import * as T from "three";
import { vultureSpit } from "./bestiary";
import { dayNight, daylightShader } from "./dayNight";

// Both the connected liquid and the shed spray use the scene's moving sky.
// The stain runs with the flow so highlights move across the surface.
export function acidMaterial() {
  return new T.ShaderMaterial({
    uniforms: { daylight:dayNight.uniform },
    transparent: true, side:T.DoubleSide, forceSinglePass:true,
    vertexShader: /* glsl */ `
      varying vec3 world, outward, flow;
      #ifndef USE_INSTANCING
        attribute vec3 vein;
      #endif
      void main(){
        #ifdef USE_INSTANCING
          mat3 m=mat3(instanceMatrix);
          outward=m*(normal/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2])));
          world=(instanceMatrix*vec4(position,1.)).xyz;
          flow=position;
        #else
          world=position;
          outward=normal;
          flow=vein;
        #endif
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: /* glsl */ `
      ${daylightShader}
      varying vec3 world, outward, flow;
      float hash(vec3 p){
        p=fract(p*vec3(.1031,.11369,.13787));
        p+=dot(p,p.yzx+19.19);
        return fract((p.x+p.y)*p.z);
      }
      // Sample in cross-section coordinates. A fleck of foam travels with
      // the emitted liquid even as the surface stretches and falls.
      float churn(vec3 p){
        vec3 a=floor(p),u=fract(p);
        u=u*u*(3.-2.*u);
        vec3 x=vec3(1.,0.,0.),y=x.zxy,z=x.yzx;
        return mix(mix(mix(hash(a),hash(a+x),u.x),mix(hash(a+y),hash(a+x+y),u.x),u.y),
                   mix(mix(hash(a+z),hash(a+x+z),u.x),mix(hash(a+y+z),hash(a+1.),u.x),u.y),u.z);
      }
      void main(){
        vec3 view=normalize(cameraPosition-world);
        vec3 n=normalize(outward);
        float foam=churn(flow*vec3(3.9,3.9,2.7));
        float froth=churn(flow*vec3(9.2,9.2,5.4)+foam);
        float ridge=sin(13.*flow.y+11.*flow.x+flow.z*3.7+5.*foam);
        vec3 k=daylight.direction;
        n=normalize(n+vec3(froth-.5,.35*ridge,foam-.5)*1.24);
        float rim=pow(max(0.,1.-abs(dot(n,view))),2.);
        float sun=skyDiffuse(dot(n,k));
        vec3 tint=mix(vec3(.066,.043,.005),vec3(.308,.244,.027),
          smoothstep(.17,.97,.64*foam+.36*froth+.17*rim));
        vec3 light=daylight.ambient*(.84+.17*n.y)+daylight.direct*(.19+.31*sun);
        float wet=pow(max(0.,dot(n,normalize(k+view))),63.);
        float sky=pow(max(0.,reflect(-view,n).y),9.);
        vec3 lit=tint*light+daylight.direct*(.55*wet+.009*rim)
          +daylight.ambient*(.037*sky+.014*rim);
        gl_FragColor=vec4(lit,.73+.16*foam);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

const sides=10, bands=3;
const ring=Array.from({length:sides},(_,i)=>[Math.cos(2*Math.PI*i/sides),Math.sin(2*Math.PI*i/sides)]);

// One cross-section per live sample, a main sheet and two thinner streamers
// that separate as the stream widens. Shared rings avoid seams at each drop.
export class AcidSurface {
  readonly mesh: T.Mesh<T.BufferGeometry,T.ShaderMaterial>;
  private readonly position:T.BufferAttribute;
  private readonly normal:T.BufferAttribute;
  private readonly vein:T.BufferAttribute;
  private readonly indices:T.BufferAttribute;
  private readonly right=new T.Vector3();
  private readonly up=new T.Vector3();
  private written=0;
  private highest=0;

  constructor(maxSections:number,material:T.ShaderMaterial) {
    const geometry=new T.BufferGeometry();
    const vertices=maxSections*bands*sides;
    const field=()=>new T.BufferAttribute(new Float32Array(vertices*3),3).setUsage(T.DynamicDrawUsage);
    this.position=field();this.normal=field();this.vein=field();
    this.indices=new T.BufferAttribute(new Uint16Array(vertices*6),1).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute("position",this.position);
    geometry.setAttribute("normal",this.normal);
    geometry.setAttribute("vein",this.vein);
    geometry.setIndex(this.indices);
    geometry.setDrawRange(0,0);
    this.mesh=new T.Mesh(geometry,material);
    this.mesh.frustumCulled=false;
    this.mesh.name="Vulture bile";
  }
  section(id:number,center:T.Vector3,velocity:T.Vector3,age:number,index:number) {
    this.highest=Math.max(this.highest,id+1);
    const {sin,cos}=Math;
    const r=this.right.set(-velocity.z,0,velocity.x);
    if(r.lengthSq()<.00001)r.set(1,0,0);
    r.normalize();
    const u=this.up.crossVectors(velocity,r).normalize();
    const spread=T.MathUtils.smoothstep(age,0,.39);
    const taper=T.MathUtils.smoothstep(index,0,2.4)*
      (1-T.MathUtils.smoothstep(index,vultureSpit.count-5,vultureSpit.count-1));
    const pressure=.85+.26*sin(index*1.17)+.26*cos(index*2.24);
    const radius=(.084+.114*spread)*pressure*(.19+.81*taper);
    for(let b=0;b<bands;b++){
      const sign=b===1 ? -1 : 1;
      const curl=index*1.36+b*3.5+age*5.4;
      const peel=spread*(.52+.48*sin(curl*.75));
      const width=b ? radius*(.018+.31*peel) : radius;
      const lateral=b ? sign*spread*taper*(.10+.32*peel) : 0;
      const height=b ? spread*taper*(.23*cos(curl)-.17*age) : 0;
      for(let j=0;j<sides;j++){
        const [x,y]=ring[j];
        const ridge=1+.24*sin(4*x+6*y+curl)+.18*cos(8*y-1.7*index);
        const dx=lateral+x*width*ridge*(1+.33*spread);
        const dy=height+y*width*ridge;
        const at=(id*bands+b)*sides+j;
        this.position.setXYZ(at,center.x+r.x*dx+u.x*dy,center.y+u.y*dy,center.z+r.z*dx+u.z*dy);
        this.normal.setXYZ(at,r.x*x+u.x*y,u.y*y,r.z*x+u.z*y);
        this.vein.setXYZ(at,x,y,index*1.36+b*3);
      }
    }
  }
  join(from:number,to:number){
    const data=this.indices.array;
    for(let b=0;b<bands;b++){
      const a=(from*bands+b)*sides,c=(to*bands+b)*sides;
      for(let i=0;i<sides;i++){
        const j=(i+1)%sides;
        data[this.written++]=a+i;data[this.written++]=c+i;data[this.written++]=a+j;
        data[this.written++]=a+j;data[this.written++]=c+i;data[this.written++]=c+j;
      }
    }
  }
  finish(){
    this.mesh.geometry.setDrawRange(0,this.written);
    if(this.written) {
      for(const attribute of [this.position,this.normal,this.vein]){
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0,this.highest*bands*sides*3);
        attribute.needsUpdate=true;
      }
      this.indices.clearUpdateRanges();
      this.indices.addUpdateRange(0,this.written);
      this.indices.needsUpdate=true;
    }
    this.written=this.highest=0;
  }
}

// Suspended mist at the edges of the jet and where the spray breaks up.
export function acidMist(capacity:number) {
  const mist=new T.InstancedMesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{daylight:dayNight.uniform},
    vertexShader: /* glsl */ `
      varying vec2 uvLocal;
      varying float life;
      void main(){
        vec4 p=viewMatrix*instanceMatrix[3];
        p.xy+=position.xy*instanceMatrix[0].x;
        life=instanceMatrix[2].z;
        uvLocal=position.xy;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: /* glsl */ `
      ${daylightShader}
      varying vec2 uvLocal;
      varying float life;
      void main(){
        vec2 p=uvLocal;
        p.x+=.17*sin(6.*p.y+life*17.)+.084*sin(12.*p.y+5.*life);
        float grain=.80+.18*sin(9.*p.x+14.*p.y+life*16.);
        float opacity=(1.-smoothstep(.05,1.,dot(p,p)))*grain*life*.34;
        gl_FragColor=vec4(vec3(.46,.34,.12)*(.83*daylight.ambient+.29*daylight.direct),opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }),capacity);
  mist.count=0;mist.name="Atomized bile";mist.renderOrder=2;
  mist.frustumCulled=false;
  mist.instanceMatrix.setUsage(T.DynamicDrawUsage);
  return mist;
}
