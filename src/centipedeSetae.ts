import * as T from "three";
import { trunkPlate } from "./centipedeSculpt";
import { daylightShader, dayNight } from "./dayNight";
import type { Blow } from "./sever";

// A patch of hairs follows a point on the moving lip. Offset is relative
// to the root, velocity is inertial, so a turn or sudden stop carries the
// tips past the plate. Air drag keeps them swept back at a steady pace.
class FringeSpring {
  private readonly last=new T.Vector3();
  private readonly velocity=new T.Vector3();
  private readonly offset=new T.Vector3();
  private readonly motion=new T.Vector3();

  kick(direction:T.Vector3,strength:number) {
    this.velocity.addScaledVector(direction,strength);
    this.velocity.y+=.36*strength;
  }

  follow(shell:T.Mesh,side:number,dt:number) {
    const v=this.velocity, x=this.offset;
    const root=this.motion.set(.52*side,.35,-.64).applyMatrix4(shell.matrix);
    if(dt>.12 || root.distanceToSquared(this.last)>4) {
      v.setScalar(0);x.setScalar(0);
    } else if(dt>0) {
      const steps=Math.ceil(dt*120), h=dt/steps;
      const speed=this.last.sub(root).multiplyScalar(-1/dt);
      const frequency=25+side*2;
      // Damping relative to the cuticle, plus drag relative to the air.
      for(let i=0;i<steps;i++){
        v.addScaledVector(x,-frequency*frequency*h)
          .addScaledVector(speed,12*h).multiplyScalar(1/(1+21*h));
        x.addScaledVector(v,h).addScaledVector(speed,-h);
      }
      x.clampLength(0,.24);
    }
    this.last.copy(root);
    return x;
  }
}

// One shared fan of tapered ribbons. Pin the roots just under the rolled
// edge, where the collar and ordinary plates have the same profile.
function fringeGeometry() {
  const roots:number[]=[], shafts:number[]=[], uv:number[]=[], indices:number[]=[];
  const perSide=13, steps=4;
  for(const side of [-1,1])for(let i=0;i<perSide;i++){
    const seed=i+side*17;
    const u=side*(.035+.95*(i+.45+.39*Math.sin(seed*41))/perSide);
    const root=trunkPlate(u,1);
    root.y-=.023;
    const axis=new T.Vector3(Math.sin(u*1.58)+.25*Math.sin(seed*13.7),
      Math.cos(u*1.48)+.18*Math.sin(seed*7.5),-.53+.24*Math.cos(seed*19)).normalize();
    const length=.41+.108*Math.sin(seed*31.7)+.078*Math.cos(seed*8.2);
    for(let j=0;j<=steps;j++){
      const k=roots.length/3;
      for(const edge of [-1,1]){
        roots.push(root.x,root.y,root.z);
        shafts.push(axis.x,axis.y,axis.z,length);
        uv.push(edge,j/steps);
      }
      if(j<steps)indices.push(k,k+1,k+2,k+2,k+1,k+3);
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position",new T.Float32BufferAttribute(roots,3));
  geometry.setAttribute("shaft",new T.Float32BufferAttribute(shafts,4));
  geometry.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
  return geometry;
}

const vertexShader=/* glsl */`
${daylightShader}
#include <fog_pars_vertex>
attribute vec4 shaft, leftLag;
attribute vec3 rightLag;
uniform float viewportHeight;
varying vec4 strand;
varying float across;
void main() {
  float t=uv.y;
  float seed=fract(leftLag.w+position.x*47.+shaft.w*13.);
  float reach=shaft.w*(.72+.56*seed);
  vec3 lag=mix(leftLag.xyz,rightLag,smoothstep(-.52,.52,position.x));
  // Integrate a tangent which bends from an anchored base toward the
  // spring-driven tip. Longer hairs bend farther than their neighbors.
  vec3 outward=normalize(vec3(shaft.xy,0.));
  vec3 along=vec3(outward.y,-outward.x,0.);
  float rake=fract(4.17*seed+position.x*9.)-.5;
  vec3 base=normalize(shaft.xyz+.62*rake*along);
  vec3 tip=normalize(.63*base+.45*rake*along+vec3(0.,-.16,-.67));
  tip=normalize(tip+(lag-tip*dot(tip,lag))*(10.*reach));
  tip=normalize(tip-outward*min(0.,dot(tip,outward)+.12));
  vec3 point=position+reach*t*mix(base,tip,.5*t);
  mat4 frame=modelMatrix*instanceMatrix;
  vec3 tangent=normalize(mat3(frame)*mix(base,tip,t));
  vec4 mvPosition=viewMatrix*frame*vec4(point,1.);
  vec3 ray=normalize(mvPosition.xyz);
  vec3 axis=mat3(viewMatrix)*tangent;
  vec3 width=cross(ray,axis);
  float pixel=-2.*mvPosition.z/(projectionMatrix[1][1]*viewportHeight);
  float taper=1.-.96*t;
  float radius=(.004+.002*seed)*length(frame[0].xyz)*taper;
  // Keep subpixel hairs soft at play distance rather than flickering
  // between a sharp white pixel and nothing as the camera moves.
  float halfWidth=max(.92*pixel,radius);
  mvPosition.xyz+=width*(uv.x*halfWidth/max(length(width),.001));
  gl_Position=projectionMatrix*mvPosition;
  across=uv.x;
  float glint=dot(tangent,daylight.direction)-dot(axis,ray);
  float shine=exp(-12.*glint*glint);
  vec3 bronze=mix(vec3(.093,.049,.029),vec3(.52,.34,.19),seed);
  vec3 color=bronze*(daylight.ambient+daylight.direct*(.29+.28*shine))+
    daylight.direct*shine*vec3(.27,.22,.18);
  float coverage=max(.72*taper,min(1.,1.6*radius/halfWidth));
  strand=vec4(color*(.35+.65*smoothstep(0.,.5,t)),coverage);
  #include <fog_vertex>
}`;

const fragmentShader=/* glsl */`
#include <fog_pars_fragment>
varying vec4 strand;
varying float across;
void main() {
  gl_FragColor=vec4(strand.rgb,strand.a*(1.-smoothstep(.14,1.,abs(across))));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export class CentipedeSetae {
  readonly mesh:T.InstancedMesh<T.BufferGeometry,T.ShaderMaterial>;
  private readonly left:T.InstancedBufferAttribute;
  private readonly right:T.InstancedBufferAttribute;
  private readonly inverse=new T.Quaternion();
  private readonly local=new T.Vector3();
  private readonly guides;

  constructor(shells:T.Mesh[]) {
    // Retain the original ring order through all splits and collar changes.
    this.guides=shells.map(shell=>({shell,left:new FringeSpring(),right:new FringeSpring()}));
    const geometry=fringeGeometry();
    this.left=new T.InstancedBufferAttribute(new Float32Array(shells.length*4),4).setUsage(T.DynamicDrawUsage);
    this.right=new T.InstancedBufferAttribute(new Float32Array(shells.length*3),3).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute("leftLag",this.left);
    geometry.setAttribute("rightLag",this.right);
    const viewport=new T.Vector4();
    const material=new T.ShaderMaterial({
      uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog),daylight:dayNight.uniform,viewportHeight:{value:1}},
      vertexShader,fragmentShader,transparent:true,depthWrite:false,fog:true,side:T.DoubleSide,forceSinglePass:true,
    });
    this.mesh=new T.InstancedMesh(geometry,material,shells.length);
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.name="Centipede seam hairs";
    this.mesh.frustumCulled=false;
    this.mesh.renderOrder=1;
    this.mesh.onBeforeRender=renderer=>{material.uniforms.viewportHeight.value=renderer.getCurrentViewport(viewport).w;};
  }

  strike(shell:T.Mesh,blow:Blow) {
    const guide=this.guides.find(g=>g.shell===shell)!;
    const side=this.local.subVectors(blow.point,shell.position).applyQuaternion(this.inverse.copy(shell.quaternion).invert()).x;
    const kick=T.MathUtils.clamp(blow.speed*.52,5,12);
    guide.left.kick(blow.travel,kick*(side>0 ? .45 : 1));
    guide.right.kick(blow.travel,kick*(side<0 ? .45 : 1));
  }

  update(dt:number) {
    let n=0;
    for(let i=0;i<this.guides.length;i++){
      const {shell,left,right}=this.guides[i];
      if(!shell.visible)continue;
      this.mesh.setMatrixAt(n,shell.matrix);
      this.inverse.copy(shell.quaternion).invert();
      const d=this.local.copy(left.follow(shell,-1,dt)).applyQuaternion(this.inverse);
      this.left.setXYZW(n,d.x,d.y,d.z,i*.618034);
      d.copy(right.follow(shell,1,dt)).applyQuaternion(this.inverse);
      this.right.setXYZ(n,d.x,d.y,d.z);
      n++;
    }
    this.mesh.count=n;
    this.mesh.visible=n>0;
    this.mesh.instanceMatrix.needsUpdate=this.left.needsUpdate=this.right.needsUpdate=true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
