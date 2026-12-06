import * as T from "three";

const up = new T.Vector3(0,1,0);

// Solve the triangle in the plane selected by its bend direction. Both the
// upper elbow and the extra forearm joint use this construction.
function hinge(base:T.Vector3, axis:T.Vector3, span:number, near:number, far:number, pole:T.Vector3, signedTuck:number){
  const along=(near*near-far*far+span*span)/(2*span);
  pole.addScaledVector(axis,-pole.dot(axis));
  if(pole.lengthSq()<1e-7) pole.set(0,1,0).addScaledVector(axis,-axis.y);
  if(signedTuck){
    // A supporting elbow folds up and a carrying elbow folds down. Both
    // bend along the car even when the wrist reaches off to one side.
    const alongDoor=new T.Vector3(0,axis.z,-axis.y).normalize().multiplyScalar(Math.sign(signedTuck));
    pole.normalize().lerp(alongDoor,Math.abs(signedTuck));
  }
  return base.clone().addScaledVector(axis,along)
    .addScaledVector(pole.normalize(),Math.sqrt(Math.max(0,near*near-along*along)));
}

export class KeeperArm {
  readonly links=[new T.Object3D(),new T.Object3D(),new T.Object3D()];
  constructor(root:T.Group, name:string, sleeve:T.Mesh, readonly hand:T.Mesh,
              private readonly lengths:readonly [number,number,number]){
    const mat=sleeve.material as T.ShaderMaterial;
    sleeve.name=name+" sleeve";
    sleeve.frustumCulled=false; // Bind-pose bounds do not enclose a horizontal reach.
    mat.defines.KEEPER_SLEEVE=1;
    mat.uniforms.armLengths={value:new T.Vector3(...lengths)};
    mat.uniforms.armStart={value:this.links.map(link=>link.position)};
    mat.uniforms.armOrient={value:this.links.map(link=>link.quaternion)};
    this.links.forEach((link,i)=>{link.name=name+[" shoulder"," elbow"," second elbow"][i];});
    hand.name=name+" hand";
    const glove=hand.material as T.ShaderMaterial;
    glove.defines.KEEPER_HAND=1;
    glove.uniforms.keeperGrip={value:0};
    root.add(...this.links,sleeve,hand);
  }

  pose(socket:T.Vector3, target:T.Vector3, elbowPole:T.Vector3, wristPole:T.Vector3, fold:number, grip:number, signedTuck:number){
    const [a,b,c]=this.lengths;
    const axis=target.clone().sub(socket);
    const distance=T.MathUtils.clamp(axis.length(),.02,a+b+c-.003);
    axis.normalize();
    this.hand.position.copy(socket).addScaledVector(axis,distance);
    // Choose how much of the reach comes from the second elbow. The two
    // feasible intervals enforce fixed lengths, even at a far roller handle.
    const wanted=Math.sqrt(b*b+c*c+2*b*c*Math.cos(fold));
    const span=T.MathUtils.clamp(wanted,Math.max(Math.abs(b-c),Math.abs(distance-a))+.001,
      Math.min(b+c,distance+a)-.001);
    const elbow=hinge(socket,axis,distance,a,span,elbowPole,signedTuck);
    const distal=this.hand.position.clone().sub(elbow).normalize();
    const second=hinge(elbow,distal,span,b,c,wristPole,signedTuck);
    const points=[socket,elbow,second,this.hand.position];
    let previous=up;
    for(let i=0;i<3;i++){
      const link=this.links[i], dir=points[i+1].clone().sub(points[i]).normalize();
      link.position.copy(points[i]);
      link.quaternion.setFromUnitVectors(previous,dir);
      if(i)link.quaternion.multiply(this.links[i-1].quaternion);
      previous=dir;
    }
    (this.hand.material as T.ShaderMaterial).uniforms.keeperGrip.value=grip;
  }
}
