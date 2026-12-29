import * as T from "three";
import { enemyAtlas } from "./enemyAtlases";
import type { Splat } from "./splats";

// The barrel and the four upper legs are one pelt, which bends between the
// spine and the hips. Partition the single baked surface only to keep the hit
// zones and corpse bones. Neighbours on either side get the same deformation.
//
// Piece 0 is the barrel, then come the legs in the order of `lionMounts`.
const smooth=T.MathUtils.smoothstep;
export const lionMounts=[false,true].flatMap(rear=>[-1,1].map(side=>
  new T.Vector3(side*(rear?.232:.315),rear?.105:.145,rear?.76:-.76)));
const offsets=[new T.Vector3(),...lionMounts];

const indexAt=(p:T.Vector3)=>(p.z>0?2:0)+(p.x>0?1:0);
function weightAt(p:T.Vector3){
  const separation=Math.abs(Math.abs(p.z)-.76);
  return (1-smooth(p.y,-.40,.24))*(1-smooth(separation,.14,.37))*smooth(Math.abs(p.x),.069,.226);
}
export function partitionPelt(samples:Splat[]){
  const sets:Splat[][]=[[],[],[],[],[]],p=new T.Vector3();
  for(const sample of samples){
    p.fromArray(sample.p);
    const i=weightAt(p)>.49 ? indexAt(p):-1;
    if(i>=0)sample.p=p.sub(lionMounts[i]).toArray();
    sets[i+1].push(sample);
  }
  return sets;
}

// A joint of the rules, or the same one on the screen.
export interface Placed { readonly matrix:T.Matrix4; updateMatrix():void }
export class PeltBend {
  readonly limbs=lionMounts.map(()=>new T.Matrix4());
  // From the body into the space of each piece.
  readonly fromBody=offsets.map(()=>new T.Matrix4());
  private readonly bind=lionMounts.map(p=>new T.Matrix4().makeTranslation(-p.x,-p.y,-p.z));
  private readonly bindBounds=new T.Box3();
  private readonly frameBounds=new T.Box3();
  private readonly worldFrame=new T.Matrix4();
  // `spine` is the shoulders, the ribs and the pelvis, and a hip hangs from
  // the first or the last of them.
  constructor(readonly spine:readonly T.Matrix4[]) {}
  update(hips:readonly Placed[]){
    for(const [i,hip] of hips.entries()){
      hip.updateMatrix();
      const matrix=this.limbs[i].multiplyMatrices(this.spine[i<2?0:2],hip.matrix);
      this.fromBody[i+1].copy(matrix).invert();
      matrix.multiply(this.bind[i]);
    }
  }
  posedBounds(piece:number,box:T.Box3,world:T.Matrix4,out:T.Box3) {
    const bind=this.bindBounds.copy(box).translate(offsets[piece]);
    out.makeEmpty();
    // Each skin sample is a convex blend of a spine and a hip transform.
    for(const frames of [this.spine,this.limbs]) for(const frame of frames) {
      this.worldFrame.multiplyMatrices(world,this.fromBody[piece]).multiply(frame);
      out.union(this.frameBounds.copy(bind).applyMatrix4(this.worldFrame));
    }
    return out;
  }
  // The same longitudinal weights that the shader uses along the spine.
  private spineFrame(z:number,out:T.Matrix4){
    const [shoulders,ribs,pelvis]=this.spine, front=z<0, a=front?shoulders:ribs, b=front?ribs:pelvis;
    const t=front?smooth(z,-.72,0):smooth(z,0,.77);
    for(let i=0;i<16;i++)out.elements[i]=T.MathUtils.lerp(a.elements[i],b.elements[i],t);
    return out;
  }
  // How the bend moves a point of a piece, in the space of its joint.
  deformation(piece:number,p:T.Vector3){
    const offset=offsets[piece],bind=p.clone().add(offset),a=this.spineFrame(bind.z,new T.Matrix4()),b=this.limbs[indexAt(bind)],w=weightAt(bind);
    for(let j=0;j<16;j++)a.elements[j]+=(b.elements[j]-a.elements[j])*w;
    return a.premultiply(this.fromBody[piece]).multiply(new T.Matrix4().makeTranslation(offset.x,offset.y,offset.z));
  }
  // The shader bends every piece with these same frames.
  dress(meshes:readonly T.Mesh[]){
    for(const [i,mesh] of meshes.entries()){
      const mat=mesh.material as T.ShaderMaterial, offset=offsets[i];
      Object.assign(mat.defines,{CHIMERA_SPINE:1,LION_SKIN:1});
      Object.assign(mat.uniforms,{limbFur:enemyAtlas("./chimera-lion-coat.webp"),spineFrames:{value:this.spine},limbFrames:{value:this.limbs},
        bodyToSkin:{value:this.fromBody[i]},bindOffset:{value:offset}});
      mat.uniforms.partToPlate.value.multiply(new T.Matrix4().makeTranslation(offset.x,offset.y,offset.z));
    }
  }
}
