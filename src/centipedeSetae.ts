import * as T from "three";
import { trunkPlate } from "./centipedeSculpt";
import { bodyShade, castShadeShader } from "./bodyShade";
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

  follow(shell:T.Mesh,side:number,dt:number,face:boolean) {
    const v=this.velocity, x=this.offset;
    const root=face ? this.motion.set(.4*side,.035,.15) : this.motion.set(.52*side,.35,-.64);
    root.applyMatrix4(shell.matrix);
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

function fringeGeometry(face:boolean) {
  const seamCount=23, socketCount=10, cheekCount=144; // per side
  const roots:number[]=[], shafts:number[]=[], uv:number[]=[], indices:number[]=[];
  function strand(axis:T.Vector3,length:number,exit:T.Vector3,under:T.Vector3[]=[]) {
    const steps=4;
    for(let j=-under.length;j<=steps;j++){
      const point=j<0 ? under[j+under.length] : exit;
      const k=roots.length/3;
      for(const edge of [-1,1]){
        roots.push(point.x,point.y,point.z);
        shafts.push(axis.x,axis.y,axis.z,length);
        uv.push(edge,j<0 ? j : j/steps);
      }
      if(j<steps)indices.push(k,k+1,k+2,k+2,k+1,k+3);
    }
  }
  function seam(side:number,i:number){
    const seed=i+side*17;
    const u=side*(.035+.95*(i+.45+.39*Math.sin(seed*41))/seamCount);
    const lip=trunkPlate(u,1);
    const outward=new T.Vector3(Math.sin(u*1.65),Math.cos(u*1.65),0);
    // Rim splats extend beyond the last row of plate samples. Curve
    // underneath the roll before letting the spring lift the free shaft.
    // The hooked corners project farther back than the crest.
    const rim=.098+.16*Math.abs(u)**5;
    const route=(s:number)=>{
      const p=lip.clone().addScaledVector(outward,-.13+.104*s*s);
      p.z-=rim*s*(2-s)+.038*s;
      return p;
    };
    const axis=new T.Vector3(Math.sin(u*1.58)+.25*Math.sin(seed*13.7),
      Math.cos(u*1.48)+.18*Math.sin(seed*7.5),-.53+.24*Math.cos(seed*19)).normalize();
    const length=.41+.108*Math.sin(seed*31.7)+.078*Math.cos(seed*8.2);
    strand(axis,length,route(1),[route(0),route(.42),route(.73)]);
  }
  // Smaller fans emerge from the soft fold behind each upper arm.
  // These roots stay with the socket even after the arm is severed.
  function socket(side:number,i:number){
    const seed=side*11+i, fan=i/(socketCount-1);
    const root=new T.Vector3(side*(.683+.024*Math.cos(seed*5.7)),
      -.115+.085*fan+.034*Math.sin(seed*7.9),-.135-.143*fan);
    const axis=new T.Vector3(side*(.94-.21*fan),.44*fan-.18+.14*Math.sin(seed*4.3),
      -.39-.52*fan+.12*Math.cos(seed*2.4)).normalize();
    strand(axis,.36+.063*Math.sin(seed*5.3),root);
  }
  function cheek(side:number,i:number){
    // Short cover hairs fill the strip of skin between the long temple
    // bristles and the ear. The patch narrows as it descends to the jaw.
    const short=i%3===0, seed=i+side*157, down=i/(cheekCount-1);
    const y=.196-.315*down+.015*Math.cos(seed*6.97);
    const z=.149+.032*down+.054*Math.sin(2.4*seed)*(1-.45*down)-(short ? .024 : 0);
    const x=.401-.34*Math.abs(y-.035)-.31*(z-.15);
    // Flare past the cheekbone before sweeping toward the nape. Fan
    // slightly above and below the ear without hanging from the jaw.
    const axis=new T.Vector3(side*(.98+.19*Math.cos(seed*4.7)),
      .14-.20*down+.19*Math.cos(seed*3.3),-.54+.16*Math.sin(seed*7.4)).normalize();
    const length=.37-.057*down+.11*Math.sin(Math.PI*down)+.068*Math.cos(seed*1.9);
    strand(axis,short ? length*.56 : length,new T.Vector3(side*x,y,z));
  }
  for(const side of [-1,1]){
    if(face){
      for(let i=0;i<cheekCount;i++)cheek(side,i);
    }else{
      for(let i=0;i<seamCount;i++)seam(side,i);
      for(let i=0;i<socketCount;i++)socket(side,i);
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
${castShadeShader}
#include <fog_pars_vertex>
attribute vec4 shaft, leftLag;
attribute vec3 rightLag;
attribute vec2 armSweep;
attribute vec3 seamGap;
uniform float viewportHeight;
uniform bool facial;
varying vec4 strand;
varying float across;
void main() {
  float t=max(0.,uv.y);
  float seed=fract(leftLag.w+shaft.x*47.+shaft.w*13.);
  bool socket=!facial && position.z>-.45;
  float reach=shaft.w*(.72+.56*seed);
  float space=1.;
  if(!facial && !socket){
    space=mix(seamGap.y,position.x<0. ? seamGap.x : seamGap.z,smoothstep(.04,.37,abs(position.x)));
    reach*=mix(.32,1.,space);
  }
  vec3 lag=mix(leftLag.xyz,rightLag,smoothstep(-.52,.52,position.x));
  // Integrate a tangent which bends from an anchored base toward the
  // spring-driven tip. Longer hairs bend farther than their neighbors.
  vec3 outward=normalize(vec3(shaft.xy,0.));
  vec3 along=vec3(outward.y,-outward.x,0.);
  float rake=fract(4.17*seed+shaft.y*9.)-.5;
  vec3 base=shaft.xyz+(socket || facial ? .35 : .62)*rake*along;
  if(socket){
    float press=position.x<0. ? armSweep.x : armSweep.y;
    base.yz-=press*vec2(.22,.76);
  }
  base=normalize(base);
  vec3 curl=facial ? vec3(0.,.04,-1.28) : vec3(0.,socket ? -.41 : -.16,-.67);
  vec3 tip=normalize(.63*base+.45*rake*along+curl);
  tip=normalize(tip+(lag-tip*dot(tip,lag))*(10.*reach));
  tip=normalize(tip-outward*min(0.,dot(tip,outward)+.12));
  if(facial)tip.y=clamp(tip.y,-.24,.33);
  tip.z=min(tip.z,facial ? -.66 : -.12);
  tip=normalize(tip);
  vec3 point=position+reach*t*mix(base,tip,.5*t);
  mat4 frame=modelMatrix*instanceMatrix;
  if(uv.y<0.)base=mix(vec3(0.,0.,-1.),base,(uv.y+3.)/3.);
  vec3 tangent=normalize(mat3(frame)*mix(base,tip,t));
  vec4 mvPosition=viewMatrix*frame*vec4(point,1.);
  vec3 ray=normalize(mvPosition.xyz);
  vec3 axis=mat3(viewMatrix)*tangent;
  vec3 width=cross(ray,axis);
  float pixel=-2.*mvPosition.z/(projectionMatrix[1][1]*viewportHeight);
  float taper=1.-.96*t*(.55+.45*t);
  float radius=(.009+.004*seed)*length(frame[0].xyz)*taper*(facial ? .76 : 1.);
  // Preserve a readable silhouette at boss-camera distances without
  // widening the hidden roots into the shield or blunting the tips.
  float halfWidth=max(pixel*(.7+.78*taper)*smoothstep(-1.,.25,uv.y),radius);
  mvPosition.xyz+=width*(uv.x*halfWidth/max(length(width),.001));
  gl_Position=projectionMatrix*mvPosition;
  across=uv.x;
  float glint=dot(tangent,daylight.direction)-dot(axis,ray);
  float shine=exp(-12.*glint*glint);
  vec2 shade=castShadeOnHair((frame*vec4(point,1.)).xyz,normalize(mat3(frame)*outward));
  vec3 sunHere=shade.x*daylight.direct, skyHere=shade.y*daylight.ambient;
  vec3 bronze=mix(vec3(.093,.049,.029),vec3(.52,.34,.19),seed);
  vec3 color=bronze*(skyHere+sunHere*(.29+.28*shine))+
    sunHere*shine*vec3(.27,.22,.18);
  if(facial){
    float silver=fract(56.32*shaft.w+23.1*shaft.y+leftLag.w);
    vec3 ash=mix(vec3(.040,.025,.017),vec3(.46,.37,.28),silver*silver);
    color=ash*(skyHere+sunHere*(.31+.28*shine));
    color+=sunHere*shine*silver*.082;
  }
  float coverage=max(.90*taper,min(1.,1.6*radius/halfWidth));
  if(facial)coverage*=smoothstep(0.,.3,t);
  float light=.065+.935*smoothstep(-.14,.45,t);
  strand=vec4(color*light*(socket ? .76 : 1.),coverage*space);
  #include <fog_vertex>
}`;

const fragmentShader=/* glsl */`
#include <fog_pars_fragment>
varying vec4 strand;
varying float across;
void main() {
  float rib=1.-.5*abs(across);
  gl_FragColor=vec4(strand.rgb*rib,strand.a*(1.-smoothstep(.14,1.,abs(across))));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// What the hairs grow on, and the arms that press on them while attached.
export interface Haired {
  readonly shell:T.Mesh;
  readonly arms:readonly {readonly upper:T.Object3D; readonly side:number; attached():boolean}[];
}
export class CentipedeSetae {
  readonly mesh:T.InstancedMesh<T.BufferGeometry,T.ShaderMaterial>;
  private readonly left:T.InstancedBufferAttribute;
  private readonly right:T.InstancedBufferAttribute;
  private readonly armSweep:T.InstancedBufferAttribute;
  private readonly gap:T.InstancedBufferAttribute;
  private readonly neighbor=new T.Matrix4();
  private readonly inverse=new T.Quaternion();
  private readonly local=new T.Vector3();
  private readonly guides;

  // `parts` are the rings in their original order, through all splits and
  // collar changes, or else the skulls.
  constructor(parts:readonly Haired[],private readonly face:boolean) {
    this.guides=parts.map(({shell,arms},i)=>({
      shell,arms,
      next:face ? undefined : parts[i+1]?.shell,
      joined:true,
      left:new FringeSpring(),right:new FringeSpring(),
    }));
    const geometry=fringeGeometry(this.face);
    this.left=new T.InstancedBufferAttribute(new Float32Array(parts.length*4),4).setUsage(T.DynamicDrawUsage);
    this.right=new T.InstancedBufferAttribute(new Float32Array(parts.length*3),3).setUsage(T.DynamicDrawUsage);
    this.armSweep=new T.InstancedBufferAttribute(new Float32Array(parts.length*2),2).setUsage(T.DynamicDrawUsage);
    this.gap=new T.InstancedBufferAttribute(new Float32Array(parts.length*3),3).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute("leftLag",this.left);
    geometry.setAttribute("rightLag",this.right);
    geometry.setAttribute("armSweep",this.armSweep);
    geometry.setAttribute("seamGap",this.gap);
    const viewport=new T.Vector4();
    const material=new T.ShaderMaterial({
      uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog),daylight:dayNight.uniform,bodyShade,viewportHeight:{value:1},facial:{value:this.face}},
      vertexShader,fragmentShader,transparent:true,depthWrite:false,fog:true,side:T.DoubleSide,forceSinglePass:true,
    });
    this.mesh=new T.InstancedMesh(geometry,material,parts.length);
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.name=this.face ? "Centipede cheek hairs" : "Centipede seam hairs";
    this.mesh.frustumCulled=false;
    this.mesh.renderOrder=1;
    this.mesh.onBeforeRender=renderer=>{material.uniforms.viewportHeight.value=renderer.getCurrentViewport(viewport).w;};
  }

  // The hairs behind a ring lie on the next one, until a split parts them.
  join(i:number,joined:boolean) {this.guides[i].joined=joined;}

  // Sample the lip in the following ring's frame. Approximate its bevel
  // with a flattened ellipse so a closing seam only traps the hairs on
  // the compressed side. Three samples per plate cover all the strands.
  private clearance(side:number){
    const p=this.local.set(.37*side,side ? .39 : .43,-.75).applyMatrix4(this.neighbor);
    const width=T.MathUtils.clamp(.68-.52*p.z,.45,.74);
    const x2=(p.x/width)**2;
    const arch=(p.y-.021)/(.424-.23*T.MathUtils.clamp(p.z,0,.33));
    const distance=x2*(.4+.6*x2)+arch*arch;
    return T.MathUtils.smoothstep(distance,.89,1.21);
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
      const {shell,arms,left,right,next,joined}=this.guides[i];
      if(!shell.visible)continue;
      this.mesh.setMatrixAt(n,shell.matrix);
      if(next && joined){
        this.neighbor.copy(next.matrix).invert().multiply(shell.matrix);
        this.gap.setXYZ(n,this.clearance(-1),this.clearance(0),this.clearance(1));
      } else this.gap.setXYZ(n,1,1,1);
      this.inverse.copy(shell.quaternion).invert();
      const d=this.local.copy(left.follow(shell,-1,dt,this.face)).applyQuaternion(this.inverse);
      this.left.setXYZW(n,d.x,d.y,d.z,i*.618034);
      d.copy(right.follow(shell,1,dt,this.face)).applyQuaternion(this.inverse);
      this.right.setXYZ(n,d.x,d.y,d.z);
      // Upper links point down local +Z. Fold the tufts back in proportion
      // to the arm's rearward sweep, using its actual pose on this ring.
      this.armSweep.setXY(n,0,0);
      for(const arm of arms){
        if(!arm.attached())continue;
        d.set(0,0,1).applyQuaternion(arm.upper.quaternion).applyQuaternion(this.inverse);
        this.armSweep.setComponent(n,arm.side<0 ? 0 : 1,Math.max(0,-d.z));
      }
      n++;
    }
    this.mesh.count=n;
    this.mesh.visible=n>0;
    this.mesh.instanceMatrix.needsUpdate=true;
    this.left.needsUpdate=this.right.needsUpdate=true;
    this.armSweep.needsUpdate=this.gap.needsUpdate=true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
