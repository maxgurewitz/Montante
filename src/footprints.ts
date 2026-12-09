import * as T from "three";
import { dayNight } from "./dayNight";
import type { GroundMix } from "./groundSurface";
import { groundY } from "./world";

const capacity=96;

// A print multiplies the existing ground color so its grain, cast shadows and
// day/night lighting carry through the impression. One draw serves the trail.
export class Footprints {
  readonly mesh:T.InstancedMesh<T.PlaneGeometry,T.ShaderMaterial>;
  private readonly contact=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage);
  private readonly fade={value:0};
  private readonly pose=new T.Object3D();
  private readonly forward=new T.Vector3();
  private readonly mix:GroundMix={dirt:0,rock:0,grass:0,damp:0};
  private next=0;
  private expires=0;

  constructor(private sample:(x:number,z:number,out:GroundMix)=>GroundMix, hatch:T.Vector4){
    const geometry=new T.PlaneGeometry(.218,.45).rotateX(-Math.PI/2);
    geometry.setAttribute("contact",this.contact);
    const material=new T.ShaderMaterial({
      transparent:true, depthWrite:false, blending:T.CustomBlending,
      blendSrc:T.DstColorFactor, blendDst:T.ZeroFactor,
      blendSrcAlpha:T.ZeroFactor, blendDstAlpha:T.OneFactor,
      uniforms:{now:this.fade,liftOpening:{value:hatch},sunDirection:{value:dayNight.uniform.value.direction}},
      vertexShader:`
        attribute vec4 contact;
        uniform float now; uniform vec4 liftOpening; uniform vec3 sunDirection;
        varying vec2 sole, imprint, soleLight; varying float fade;
        void main(){
          float life=(now-contact.x)/max(.01,contact.y);
          if(life>=1. || life<0.){gl_Position=vec4(2.,2.,2.,1.);return;}
          fade=1.-smoothstep(.36,1.,life);
          imprint=vec2(abs(contact.z),contact.w);
          sole=(uv-.5)*2.;sole.x*=sign(contact.z);
          soleLight=vec2(sign(contact.z)*dot(instanceMatrix[0].xyz,sunDirection),-dot(instanceMatrix[2].xyz,sunDirection));
          vec4 world=instanceMatrix*vec4(position,1.);
          if(distance(world.xz,liftOpening.xy)<liftOpening.z)world.y+=liftOpening.w;
          gl_Position=projectionMatrix*viewMatrix*world;
        }`,
      fragmentShader:`
        varying vec2 sole,imprint,soleLight; varying float fade;
        float outline(vec2 p){
          // Broad forefoot, narrow inner arch, and a rounded separate heel.
          float ball=length((p-vec2(-.045,.29))/vec2(.76,.59))-1.;
          float heel=length((p-vec2(.035,-.56))/vec2(.56,.35))-1.;
          float waist=length((p-vec2(.24,-.095))/vec2(.35,.49))-1.;
          return min(min(ball,heel),waist);
        }
        void main(){
          vec2 p=sole;
          float edge=outline(p);
          float grain=sin(35.*p.x+8.*sin(11.*p.y))*sin(43.*p.y-4.*p.x);
          edge+=.035*grain;
          float aa=clamp(fwidth(edge),.025,.28);
          float inside=1.-smoothstep(-aa,aa,edge);
          float rim=1.-smoothstep(.025,.15+aa,abs(edge-.045));
          if(inside+rim<.015) discard;
          // Leave a shallow instep between the weighted heel and the ball.
          float pressure=.95-.32*exp(-45.*(p.y+.15)*(p.y+.15))+.045*grain;
          // Clods hold almost the whole shape. Stone catches only scattered grit.
          float broken=mix(smoothstep(-.12,.70,grain),1.,imprint.x);
          float depth=fade*imprint.x*inside*pressure*broken;
          float sunward=clamp(4.*(outline(p+.13*soleLight)-outline(p)),0.,1.);
          float lip=fade*rim*sunward*(.18*imprint.x+.39*imprint.y);
          gl_FragColor=vec4(vec3(1.)-depth*vec3(.92,.89,.84)+lip,1.);
        }`,
    });
    this.mesh=new T.InstancedMesh(geometry,material,capacity);
    this.mesh.name="Bootprints";
    this.mesh.frustumCulled=false;
    this.mesh.renderOrder=-1;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.reset();
  }

  plant(foot:T.Object3D,right:boolean,now:number,load:number){
    foot.updateWorldMatrix(true,false);
    const center=this.pose.position.set(0,-.07,-.082).applyMatrix4(foot.matrixWorld);
    this.forward.set(0,0,-1).transformDirection(foot.matrixWorld);
    // A lifted heel can touch at the toe, and vice versa. A foot still in
    // its flight phase leaves no mark.
    if(center.y-.15*Math.abs(this.forward.y)>groundY+.13)return;
    const {dirt,grass,damp}=this.sample(center.x,center.z,this.mix);
    const pressure=T.MathUtils.clamp(load,.15,1);
    const depth=Math.min(1,.13+.60*dirt+.29*grass+.30*damp)*(.88+.12*pressure);
    const life=3+6*dirt+2*grass+5*damp;
    this.contact.setXYZW(this.next,now,life,right ? depth : -depth,damp);
    center.y=groundY+.002;
    this.pose.rotation.y=Math.atan2(-this.forward.x,-this.forward.z);
    this.pose.updateMatrix();
    this.mesh.setMatrixAt(this.next,this.pose.matrix);
    this.contact.needsUpdate=this.mesh.instanceMatrix.needsUpdate=true;
    this.mesh.count=Math.min(capacity,this.mesh.count+1);
    this.next=(this.next+1)%capacity;
    this.expires=Math.max(this.expires,now+life);
    this.update(now);
  }

  update(now:number){
    this.fade.value=now;
    this.mesh.visible=now<this.expires;
  }

  reset(){
    this.mesh.count=0;
    this.mesh.visible=false;
    this.next=this.expires=this.fade.value=0;
  }
}
