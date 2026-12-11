import * as T from "three";
import type { GroundMix } from "./groundSurface";
import { groundY, type GrassContacts } from "./world";

const capacity=192;
// Leave room for the displaced soil beyond the edges of the sole.
const solePadding=1.35, soleWidth=.218, soleLength=.45;

// Footfalls, dragged soles and sword-tip divots share the terrain lighting and one draw.
export class Footprints {
  readonly mesh:T.InstancedMesh<T.PlaneGeometry,T.MeshBasicMaterial>;
  private readonly contact=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage);
  // Each end of a skid strip shares its edge with the adjoining strip.
  // Store the edge yaw relative to the strip and its signed half-width (negative at a free end).
  private readonly skidJoin=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage);
  private readonly pose=new T.Object3D();
  private readonly forward=new T.Vector3();
  private readonly mix:GroundMix={dirt:0,rock:0,grass:0,damp:0};
  private readonly dragStart=new T.Vector3();
  private readonly dragEnd=new T.Vector3();
  private dragSlot=-1;
  private dragging=false;
  private previousStrip=-1;
  private previousYaw=0;
  private dragYaw=0;
  private startWidth=0;
  private endWidth=0;
  private grassVersion=-1;
  private next=0;
  private expires=0;

  constructor(private sample:(x:number,z:number,out:GroundMix)=>GroundMix, hatch:T.Vector4, terrain:T.MeshBasicMaterial,
      private turf:GrassContacts){
    const geometry=new T.PlaneGeometry(soleWidth*solePadding,soleLength*solePadding).rotateX(-Math.PI/2);
    geometry.setAttribute("contact",this.contact);
    geometry.setAttribute("skidJoin",this.skidJoin);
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
        attribute vec4 contact,skidJoin;
        varying vec2 skidCaps;
        uniform float imprintTime;
        uniform vec4 bootHatch;
        varying vec2 imprintUV;
        varying float imprintStrength,markSize;
      `+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        float life=(imprintTime-contact.x)/max(.01,contact.y);
        if(life>=1. || life<0.){gl_Position=vec4(2.,2.,2.,1.);return;}
        imprintUV=(uv-.5)*${2*solePadding};
        imprintUV.x*=sign(contact.z);
        markSize=contact.w;
        skidCaps=vec2(0.);
        if(markSize<0.){
          vec2 edge=mix(skidJoin.xy,skidJoin.zw,uv.y);
          float offset=imprintUV.x*abs(edge.y);
          transformed.x=cos(edge.x)*offset/length(instanceMatrix[0].xz);
          transformed.z=transformed.z/${solePadding}-sin(edge.x)*offset/length(instanceMatrix[2].xz);
          imprintUV.y=uv.y;
          skidCaps=1.-step(vec2(0.),skidJoin.yw);
        }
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
    this.divot(center,now,.66+Math.min(.38,.075*shockRadius));
  }

  divot(point:T.Vector3,now:number,radius:number){
    this.pose.position.copy(point);
    const {dirt,grass,damp}=this.sample(point.x,point.z,this.mix);
    this.pose.rotation.y=0;
    this.pose.scale.set(2*radius/soleWidth,1,2*radius/soleLength);
    this.stamp(now,18+8*dirt+5*damp,.63+.45*dirt+.33*grass+.09*damp,radius);
  }

  beginSkid(boot:T.Object3D){
    boot.localToWorld(this.dragStart.set(0,-.07,-.082));
    this.dragEnd.copy(this.dragStart);
    this.dragSlot=this.previousStrip=-1;
    this.dragging=true;
  }

  endSkid(){ this.dragging=false; this.dragSlot=-1; }

  skid(boot:T.Object3D,now:number,load:number){
    if(!this.dragging)this.beginSkid(boot);
    const point=boot.localToWorld(this.pose.position.set(0,-.07,-.082));
    if(point.y>groundY+.18){this.endSkid();return;}
    let dx=point.x-this.dragStart.x, dz=point.z-this.dragStart.z;
    const lastX=this.dragEnd.x-this.dragStart.x, lastZ=this.dragEnd.z-this.dragStart.z;
    const stepX=point.x-this.dragEnd.x, stepZ=point.z-this.dragEnd.z;
    const step=Math.hypot(stepX,stepZ), lastLength=Math.hypot(lastX,lastZ);
    // Extend the live strip all the way to the boot. Start a new strip at
    // bends, or after a short run, so the trail can follow a curved slide.
    if(step<.004)return;
    if(this.dragSlot>=0 && (lastLength>=.48 ||
        (lastLength>.06 && (stepX*lastX+stepZ*lastZ)<.94*step*lastLength))){
      this.previousStrip=this.dragSlot;
      this.previousYaw=this.dragYaw;
      this.startWidth=this.endWidth;
      this.dragStart.copy(this.dragEnd);
      this.dragSlot=-1;
      dx=stepX;dz=stepZ;
    }
    this.dragEnd.copy(point);
    const length=Math.hypot(dx,dz);
    if(length<.015)return;
    point.lerp(this.dragStart,.5);
    const {dirt,grass,damp}=this.sample(point.x,point.z,this.mix);
    const pressure=T.MathUtils.clamp(load,0,1);
    const strength=(.44+.48*dirt+.32*grass+.16*damp)*(.62+.38*pressure);
    this.endWidth=.105+.06*pressure;
    this.pose.rotation.y=this.dragYaw=Math.atan2(-dx,-dz);
    this.pose.scale.set(2*this.endWidth/soleWidth,1,length/soleLength);
    let startAngle=0;
    if(this.previousStrip>=0){
      const turn=this.dragYaw-this.previousYaw;
      startAngle=-.5*Math.atan2(Math.sin(turn),Math.cos(turn));
      this.skidJoin.setZ(this.previousStrip,-startAngle);
      this.skidJoin.setW(this.previousStrip,this.startWidth);
    }else this.startWidth=this.endWidth;
    const slot=this.dragSlot<0 ? this.next : this.dragSlot;
    this.skidJoin.setXYZW(slot,startAngle,this.previousStrip>=0 ? this.startWidth : -this.startWidth,0,-this.endWidth);
    this.skidJoin.needsUpdate=true;
    this.dragSlot=this.stamp(now,7+8*dirt+4*grass+6*damp,strength,-length*.5,this.dragSlot);
  }

  private stamp(now:number,life:number,strength:number,markSize:number,slot=-1){
    if(slot<0){
      slot=this.next;
      this.next=(this.next+1)%capacity;
      this.mesh.count=Math.min(capacity,this.mesh.count+1);
    }
    this.pose.position.y=groundY+.002;
    this.contact.setXYZW(slot,now,life,strength,markSize);
    this.pose.updateMatrix();
    this.mesh.setMatrixAt(slot,this.pose.matrix);
    this.contact.needsUpdate=this.mesh.instanceMatrix.needsUpdate=true;
    this.bendGrass(slot);
    this.expires=Math.max(this.expires,now+life);
    this.update(now);
    return slot;
  }

  private bendGrass(index:number){
    const soles=this.mesh.instanceMatrix.array, tufts=this.turf.mesh.instanceMatrix.array;
    const base=16*index, lengthScale=Math.hypot(soles[base+8],soles[base+10]);
    const forwardX=-soles[base+8]/lengthScale, forwardZ=-soles[base+10]/lengthScale;
    const depth=Math.abs(this.contact.getZ(index));
    const radius=this.contact.getW(index);
    const halfWidth=soleWidth*.5*Math.hypot(soles[base],soles[base+2]);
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
      }else if(radius<0){
        if(distanceSq>(radius*radius+halfWidth*halfWidth))continue;
        const across=(dx*forwardZ-dz*forwardX)/halfWidth;
        if(Math.abs(dx*forwardX+dz*forwardZ)>-radius)continue;
        extent=across*across;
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
    this.endSkid();
    this.turf.contact.array.fill(0);
    this.turf.contact.needsUpdate=true;
    this.mesh.count=0;
    this.mesh.visible=false;
    this.next=this.expires=this.turf.time.value=0;
  }
}
