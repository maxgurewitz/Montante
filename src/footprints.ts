import * as T from "three";
import type { GroundMix } from "./groundSurface";
import { groundY, type GrassContacts } from "./world";

const capacity=96;
// Leave room for the displaced soil beyond the edges of the sole.
const solePadding=1.35, soleWidth=.218, soleLength=.45;

// Footfalls and sword-tip divots share a single instanced terrain draw.
export class Footprints {
  readonly mesh:T.InstancedMesh<T.PlaneGeometry,T.MeshBasicMaterial>;
  private readonly contact=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage);
  private readonly pose=new T.Object3D();
  private readonly forward=new T.Vector3();
  private readonly mix:GroundMix={dirt:0,rock:0,grass:0,damp:0};
  private grassVersion=-1;
  private next=0;
  private expires=0;

  constructor(private sample:(x:number,z:number,out:GroundMix)=>GroundMix, hatch:T.Vector4, terrain:T.MeshBasicMaterial,
      private turf:GrassContacts){
    const geometry=new T.PlaneGeometry(soleWidth*solePadding,soleLength*solePadding).rotateX(-Math.PI/2);
    geometry.setAttribute("contact",this.contact);
    const material=terrain.clone();
    material.transparent=true;
    material.depthWrite=false;
    material.customProgramCacheKey=()=>terrain.customProgramCacheKey()+"|boot-relief";
    material.onBeforeCompile=(shader,renderer)=>{
      // The ground's compile hook also installs the moving figure/tree shadow mask.
      terrain.onBeforeCompile(shader,renderer);
      shader.fragmentShader="#define BOOT_IMPRINT\n"+shader.fragmentShader;
      shader.uniforms.imprintTime=turf.time;
      shader.uniforms.bootHatch={value:hatch};
      shader.uniforms.liftOpening={value:new T.Vector4()};
      shader.vertexShader=`
        attribute vec4 contact;
        uniform float imprintTime;
        uniform vec4 bootHatch;
        varying vec2 imprintUV;
        varying float imprintStrength,divotRadius;
      `+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        float life=(imprintTime-contact.x)/max(.01,contact.y);
        if(life>=1. || life<0.){gl_Position=vec4(2.,2.,2.,1.);return;}
        imprintUV=(uv-.5)*${2*solePadding};
        imprintUV.x*=sign(contact.z);
        divotRadius=contact.w;
        imprintStrength=abs(contact.z)*(1.-smoothstep(.36,1.,life));
        if(distance(instanceMatrix[3].xz,bootHatch.xy)<bootHatch.z)transformed.y+=bootHatch.w;
      `);
    };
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
    this.pose.rotation.y=Math.atan2(-this.forward.x,-this.forward.z);
    this.pose.scale.set(1,1,1);
    this.stamp(now,life,right ? depth : -depth,0);
  }

  slam(previousTip:T.Vector3,tip:T.Vector3,now:number,shockRadius:number){
    const center=this.pose.position.copy(tip);
    if(previousTip.y>groundY && tip.y<groundY){
      center.lerp(previousTip,(groundY-tip.y)/(previousTip.y-tip.y));
    }
    const {dirt,grass,damp}=this.sample(center.x,center.z,this.mix);
    const radius=.50+Math.min(.30,.055*shockRadius);
    this.pose.rotation.y=0;
    this.pose.scale.set(2*radius/soleWidth,1,2*radius/soleLength);
    this.stamp(now,13+8*dirt+5*damp,.25+.68*dirt+.47*grass+.07*damp,radius);
  }

  private stamp(now:number,life:number,strength:number,divotRadius:number){
    this.pose.position.y=groundY+.002;
    this.contact.setXYZW(this.next,now,life,strength,divotRadius);
    this.pose.updateMatrix();
    this.mesh.setMatrixAt(this.next,this.pose.matrix);
    this.contact.needsUpdate=this.mesh.instanceMatrix.needsUpdate=true;
    this.mesh.count=Math.min(capacity,this.mesh.count+1);
    this.bendGrass(this.next);
    this.next=(this.next+1)%capacity;
    this.expires=Math.max(this.expires,now+life);
    this.update(now);
  }

  private bendGrass(index:number){
    const soles=this.mesh.instanceMatrix.array, tufts=this.turf.mesh.instanceMatrix.array;
    const base=16*index, forwardX=-soles[base+8], forwardZ=-soles[base+10];
    const depth=Math.abs(this.contact.getZ(index));
    const radius=this.contact.getW(index);
    let changed=false;
    for(let i=0;i<this.turf.mesh.count;i++){
      const dx=tufts[16*i+12]-soles[base+12], dz=tufts[16*i+14]-soles[base+14];
      const distanceSq=dx*dx+dz*dz;
      let pushX=forwardX,pushZ=forwardZ,extent:number;
      if(radius>0){
        extent=distanceSq/(radius*radius);
        if(extent>=1)continue;
        const distance=Math.sqrt(distanceSq);
        pushX=distance>0 ? dx/distance : 0;
        pushZ=distance>0 ? dz/distance : 1;
      }else{
        if(distanceSq>.10)continue;
        const along=(dx*forwardX+dz*forwardZ)/.27, across=(dx*forwardZ-dz*forwardX)/.16;
        extent=along*along+across*across;
      }
      const bend=(1.-T.MathUtils.smoothstep(extent,.24,1.))*Math.min(1,depth*2.3);
      if(bend<=0)continue;
      this.turf.contact.setXYZW(i,pushX*bend,pushZ*bend,this.contact.getX(index),this.contact.getY(index));
      changed=true;
    }
    if(changed)this.turf.contact.needsUpdate=true;
  }

  update(now:number){
    this.turf.time.value=now;
    this.mesh.visible=now<this.expires;
    if(this.grassVersion===this.turf.mesh.instanceMatrix.version)return;
    // Streaming reuses tuft slots. Restore only live tracks, oldest first.
    this.grassVersion=this.turf.mesh.instanceMatrix.version;
    this.turf.contact.array.fill(0);
    for(let i=0;i<this.mesh.count;i++){
      const index=(this.next+capacity-this.mesh.count+i)%capacity;
      if(now<this.contact.getX(index)+this.contact.getY(index))this.bendGrass(index);
    }
    this.turf.contact.needsUpdate=true;
  }

  reset(){
    this.turf.contact.array.fill(0);
    this.turf.contact.needsUpdate=true;
    this.mesh.count=0;
    this.mesh.visible=false;
    this.next=this.expires=this.turf.time.value=0;
  }
}
