import * as T from "three";
import { enemyAtlas } from "./enemyAtlases";
import type { Splat } from "./splats";

const smooth=T.MathUtils.smoothstep;
export const lionMounts=[false,true].flatMap(rear=>[-1,1].map(side=>
  new T.Vector3(side*(rear?.232:.315),rear?.105:.145,rear?.76:-.76)));

const indexAt=(p:T.Vector3)=>(p.z>0?2:0)+(p.x>0?1:0);
function weightAt(p:T.Vector3){
  const separation=Math.abs(Math.abs(p.z)-.76);
  return (1-smooth(p.y,-.40,.24))*(1-smooth(separation,.14,.37))*smooth(Math.abs(p.x),.069,.226);
}

export class LionSkin {
  private readonly frames=lionMounts.map(()=>new T.Matrix4());
  private readonly bind=lionMounts.map(p=>new T.Matrix4().makeTranslation(-p.x,-p.y,-p.z));
  private readonly inverse=lionMounts.map(()=>new T.Matrix4());
  private readonly attachments=new Map<T.Mesh,{offset:T.Vector3,fromBody:T.Matrix4}>();
  private readonly bindBounds = new T.Box3();
  private readonly frameBounds = new T.Box3();
  private readonly worldFrame = new T.Matrix4();
  readonly upper:T.Mesh[]=[];

  // Partition the single baked surface only to keep the original hit zones
  // and corpse bones. Neighbours on either side get the same deformation.
  static partition(samples:Splat[]){
    const sets:Splat[][]=[[],[],[],[],[]],p=new T.Vector3();
    for(const sample of samples){
      p.fromArray(sample.p);
      const i=weightAt(p)>.49 ? indexAt(p):-1;
      if(i>=0)sample.p=p.sub(lionMounts[i]).toArray();
      sets[i+1].push(sample);
    }
    return sets;
  }
  // A bare skin bends the same way for a blade to meet, but has no shader.
  attach(pieces:T.Mesh[],spine:T.Matrix4[],bare=false){
    pieces.forEach((mesh,i)=>{
      const offset=i?lionMounts[i-1]:new T.Vector3(),fromBody=i?this.inverse[i-1]:new T.Matrix4();
      this.attachments.set(mesh,{offset,fromBody});
      if(bare)return;
      const mat=mesh.material as T.ShaderMaterial;
      Object.assign(mat.defines,{CHIMERA_SPINE:1,LION_SKIN:1});
      Object.assign(mat.uniforms,{limbFur:enemyAtlas("./chimera-lion-coat.webp"),spineFrames:{value:spine},limbFrames:{value:this.frames},
        bodyToSkin:{value:fromBody},bindOffset:{value:offset}});
      mat.uniforms.partToPlate.value.multiply(new T.Matrix4().makeTranslation(offset.x,offset.y,offset.z));
    });
    this.upper.push(...pieces.slice(1));return pieces[0];
  }
  update(legs:{hip:T.Group}[]){
    for(let i=0;i<legs.length;i++){
      const joint=legs[i].hip;
      joint.updateMatrix();
      const matrix=this.frames[i].multiplyMatrices(joint.parent!.matrix,joint.matrix);
      this.inverse[i].copy(matrix).invert();
      matrix.multiply(this.bind[i]);
    }
  }
  has(mesh:T.Mesh){return this.attachments.has(mesh);}
  posedBounds(mesh:T.Mesh,spine:readonly T.Matrix4[],out:T.Box3) {
    const {offset,fromBody}=this.attachments.get(mesh)!;
    const bind=this.bindBounds.copy(mesh.geometry.boundingBox!).translate(offset);
    out.makeEmpty();
    // Each skin sample is a convex blend of a spine and a hip transform.
    for(const frames of [spine,this.frames]) for(const frame of frames) {
      this.worldFrame.multiplyMatrices(mesh.matrixWorld,fromBody).multiply(frame);
      out.union(this.frameBounds.copy(bind).applyMatrix4(this.worldFrame));
    }
    return out;
  }
  deformation(mesh:T.Mesh,p:T.Vector3,spine:(z:number)=>T.Matrix4){
    const {offset,fromBody}=this.attachments.get(mesh)!;
    const bind=p.clone().add(offset),a=spine(bind.z),b=this.frames[indexAt(bind)],w=weightAt(bind);
    for(let j=0;j<16;j++)a.elements[j]+=(b.elements[j]-a.elements[j])*w;
    return a.premultiply(fromBody).multiply(new T.Matrix4().makeTranslation(offset.x,offset.y,offset.z));
  }
}
