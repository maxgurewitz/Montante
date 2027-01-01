import * as T from "three";
import type { GroundMix } from "./groundSurface";
import { snowLies } from "./season";
import type { Snow } from "./snow";
import { groundY } from "./world";

const capacity=192;
// Leave room for the displaced soil beyond the edges of the sole.
const solePadding=1.35, soleWidth=.218, soleLength=.45;

// Footfalls, dragged soles and sword-tip divots share the terrain lighting and one draw.
export class Footprints {
  readonly mesh:T.InstancedMesh<T.PlaneGeometry,T.MeshBasicMaterial>;
  readonly contact=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage);
  // Each end of a skid strip shares its edge with the adjoining strip.
  // Store the edge yaw relative to the strip and its signed half-width (negative at a free end).
  readonly skidJoin=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage);
  readonly pose=new T.Object3D();
  private readonly forward=new T.Vector3();
  readonly mix:GroundMix={dirt:0,rock:0,grass:0,damp:0};
  private readonly slides:Slide[]=[];
  // While snow lies it takes the marks too, and keeps them. Those in the soil
  // below show through its gaps.
  snow?:Snow;
  // Told of every foot that comes down, whatever lies there.
  trod?:(boot:T.Object3D,x:number,z:number,yaw:number,right:boolean,load:number,soil:GroundMix)=>void;
  private readonly time={value:0};
  next=0;
  private expires=0;

  constructor(readonly sample:(x:number,z:number,out:GroundMix)=>GroundMix, hatch:T.Vector4, terrain:T.MeshBasicMaterial){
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
      shader.uniforms.imprintTime=this.time;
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

  // `raised` is how high a stone lifts whoever this foot belongs to.
  plant(foot:T.Object3D,right:boolean,now:number,load:number,raised=0){
    foot.updateWorldMatrix(true,false);
    const center=this.pose.position.set(0,-.07,-.082).applyMatrix4(foot.matrixWorld);
    this.forward.set(0,0,-1).transformDirection(foot.matrixWorld);
    // A lifted heel can touch at the toe, and vice versa. A foot still in
    // its flight phase leaves no mark.
    if(center.y-.15*Math.abs(this.forward.y)>groundY+.13+raised)return;
    const yaw=Math.atan2(-this.forward.x,-this.forward.z);
    if(this.snow && snowLies(center.x,center.z))this.snow.boot(center.x,center.z,yaw,right,load);
    const {dirt,grass,damp}=this.sample(center.x,center.z,this.mix);
    this.trod?.(foot,center.x,center.z,yaw,right,load,this.mix);
    const pressure=T.MathUtils.clamp(load,.15,1);
    const depth=Math.min(1,.13+.60*dirt+.29*grass+.30*damp)*(.88+.12*pressure);
    const life=3+6*dirt+2*grass+5*damp;
    this.pose.rotation.y=yaw;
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
    if(this.snow && snowLies(point.x,point.z))this.snow.round(point.x,point.z,radius,1);
    this.pose.position.copy(point);
    const {dirt,grass,damp}=this.sample(point.x,point.z,this.mix);
    this.pose.rotation.y=0;
    this.pose.scale.set(2*radius/soleWidth,1,2*radius/soleLength);
    this.stamp(now,18+8*dirt+5*damp,.63+.45*dirt+.33*grass+.09*damp,radius);
  }

  // Everyone who slides needs a trail of their own.
  slide(){
    const slide=new Slide(this);
    this.slides.push(slide);
    return slide;
  }

  stamp(now:number,life:number,strength:number,markSize:number,slot=-1){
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
    this.expires=Math.max(this.expires,now+life);
    this.update(now);
    return slot;
  }

  update(now:number){
    this.time.value=now;
    this.mesh.visible=now<this.expires;
  }

  reset(){
    for(const slide of this.slides)slide.end();
    this.mesh.count=0;
    this.mesh.visible=false;
    this.next=this.expires=this.time.value=0;
  }
}

// The furrow behind one dragged boot. It grows in strips that meet at the bends.
export class Slide {
  private boot?:T.Object3D;
  private readonly from=new T.Vector3();
  private readonly to=new T.Vector3();
  private slot=-1;
  private previousStrip=-1;
  private previousYaw=0;
  private yaw=0;
  private startWidth=0;
  private endWidth=0;
  // How far it has pushed the snow along.
  private pushed=0;
  constructor(private readonly prints:Footprints){}

  private begin(boot:T.Object3D){
    boot.localToWorld(this.from.set(0,-.07,-.082));
    this.to.copy(this.from);
    this.slot=this.previousStrip=-1;
    this.boot=boot;
    this.pushed=0;
  }

  end(){ this.boot=undefined; }

  drag(boot:T.Object3D,now:number,load:number,raised=0){
    if(this.boot!==boot)this.begin(boot);
    const {prints}=this, {pose,skidJoin,snow}=prints, point=boot.localToWorld(pose.position.set(0,-.07,-.082));
    if(point.y>groundY+.18+raised){this.end();return;}
    let dx=point.x-this.from.x, dz=point.z-this.from.z;
    const lastX=this.to.x-this.from.x, lastZ=this.to.z-this.from.z;
    const stepX=point.x-this.to.x, stepZ=point.z-this.to.z;
    const step=Math.hypot(stepX,stepZ), lastLength=Math.hypot(lastX,lastZ);
    // Extend the live strip all the way to the boot. Start a new strip at
    // bends, or after a short run, so the trail can follow a curved slide.
    if(step<.004)return;
    if(snow && snowLies(point.x,point.z)){
      this.pushed+=step;
      snow.push(this.to,point,.11+.07*T.MathUtils.clamp(load,0,1),.9,this.pushed);
      this.to.copy(point);
      return;
    }
    if(this.slot>=0 && (lastLength>=.48 ||
        (lastLength>.06 && (stepX*lastX+stepZ*lastZ)<.94*step*lastLength))){
      this.previousStrip=this.slot;
      this.previousYaw=this.yaw;
      this.startWidth=this.endWidth;
      this.from.copy(this.to);
      this.slot=-1;
      dx=stepX;dz=stepZ;
    }
    this.to.copy(point);
    const length=Math.hypot(dx,dz);
    if(length<.015)return;
    point.lerp(this.from,.5);
    const {dirt,grass,damp}=prints.sample(point.x,point.z,prints.mix);
    const pressure=T.MathUtils.clamp(load,0,1);
    const strength=(.44+.48*dirt+.32*grass+.16*damp)*(.62+.38*pressure);
    this.endWidth=.105+.06*pressure;
    pose.rotation.y=this.yaw=Math.atan2(-dx,-dz);
    pose.scale.set(2*this.endWidth/soleWidth,1,length/soleLength);
    let startAngle=0;
    if(this.previousStrip>=0){
      const turn=this.yaw-this.previousYaw;
      startAngle=-.5*Math.atan2(Math.sin(turn),Math.cos(turn));
      skidJoin.setZ(this.previousStrip,-startAngle);
      skidJoin.setW(this.previousStrip,this.startWidth);
    }else this.startWidth=this.endWidth;
    const slot=this.slot<0 ? prints.next : this.slot;
    skidJoin.setXYZW(slot,startAngle,this.previousStrip>=0 ? this.startWidth : -this.startWidth,0,-this.endWidth);
    skidJoin.needsUpdate=true;
    this.slot=prints.stamp(now,7+8*dirt+4*grass+6*damp,strength,-length*.5,this.slot);
  }
}
