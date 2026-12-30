import * as T from "three";
import type { Drape } from "./cape";

const shell = .013;
const directions:T.Vector3[]=[new T.Vector3(0,1,0),new T.Vector3(0,-1,0)];
for (const pitch of [-.58,0,.41,.79,1.16]) {
  for(let i=0;i<12;i++) {
    const a=(i+.35*pitch)*Math.PI/6;
    directions.push(new T.Vector3(Math.cos(a)*Math.cos(pitch),Math.sin(pitch),Math.sin(a)*Math.cos(pitch)));
  }
}

// Where a sample is sewn to the cloth, if the cloth goes by that.
const chartOf=(geometry:T.BufferGeometry,i:number)=>{
  const charts=geometry.getAttribute("rewardChart");
  return charts && new T.Vector2(charts.getX(i),charts.getY(i));
};

// Support planes measured from the fitted garment splats. The torso and
// mantle share an envelope so a lock cannot settle between the two layers.
export class HairContact {
  private readonly rigid = new Float32Array(directions.length).fill(-Infinity);
  private readonly distance = new Float32Array(directions.length);
  private readonly clothPoints:{p:T.Vector3;chart?:T.Vector2}[]=[];
  private readonly clothOffset=new T.Vector3();
  private readonly toShell=new T.Matrix4();
  private readonly fromShell=new T.Matrix4();
  private readonly local=new T.Vector3();
  private readonly min=new T.Vector3(Infinity,Infinity,Infinity);
  private readonly max=new T.Vector3(-Infinity,-Infinity,-Infinity);

  constructor(private joint:T.Object3D, minHeight:number,
    private mantle?: {node:T.Group;cloth:Drape}) {
    const centers=((joint.children[0] as T.Mesh).geometry).getAttribute("center");
    for(let i=0;i<centers.count;i++) {
      const p=this.local.fromBufferAttribute(centers,i);
      if (p.y<minHeight) continue;
      this.min.min(p);this.max.max(p);
      for(let j=0;j<directions.length;j++) this.rigid[j]=Math.max(this.rigid[j],p.dot(directions[j]));
    }
    if(mantle) {
      this.clothOffset.copy(mantle.node.position);
      const values=new Float32Array(directions.length).fill(-Infinity);
      const {geometry}=mantle.node.children[0] as T.Mesh, sheet=geometry.getAttribute("center");
      // What lies out over one shoulder is no part of what the hair falls on.
      const reaches=geometry.hasAttribute("rewardChart") ? .17 : Infinity;
      for(let i=0;i<sheet.count;i++) {
        const p=this.local.fromBufferAttribute(sheet,i);
        if(p.y<-.17 || Math.abs(p.x)>reaches) continue;
        for(let j=0;j<directions.length;j++) {
          const reach=p.dot(directions[j]);
          if(reach<=values[j]) continue;
          values[j]=reach;
          this.clothPoints[j]={p:p.clone(),chart:chartOf(geometry,i)};
        }
      }
    }
    this.min.addScalar(-shell);this.max.addScalar(shell);
  }

  pose(head:T.Matrix4,inverseHead:T.Matrix4) {
    this.joint.updateWorldMatrix(true,false);
    this.toShell.copy(this.joint.matrixWorld).invert().multiply(head);
    this.fromShell.multiplyMatrices(inverseHead,this.joint.matrixWorld);
    this.distance.set(this.rigid);
    if(this.mantle) {
      for(let j=0;j<directions.length;j++) {
        const p=this.mantle.cloth.sample(this.local.copy(this.clothPoints[j].p),this.clothPoints[j].chart).add(this.clothOffset);
        this.distance[j]=Math.max(this.rigid[j],p.dot(directions[j]));
      }
    }
  }

  project(point:T.Vector3) {
    const p=this.local.copy(point).applyMatrix4(this.toShell);
    if(!this.mantle && (p.x<this.min.x || p.x>this.max.x || p.y<this.min.y || p.y>this.max.y || p.z<this.min.z || p.z>this.max.z)) return false;
    let closest=-Infinity, plane=0;
    for(let i=0;i<directions.length;i++) {
      const gap=p.dot(directions[i])-this.distance[i];
      if(gap>=shell) return false;
      if(gap>closest){ closest=gap;plane=i; }
    }
    point.copy(p.addScaledVector(directions[plane],shell-closest)).applyMatrix4(this.fromShell);
    return true;
  }
}

// Depth of the posed cape along an upward/backward ray from the nape. This
// catches folds arriving from below, even when both ends of a lock are outside
// the collar's convex volume. Only the area reachable by the hair is sampled.
export class CapeHairContact {
  private readonly width=37;
  private readonly depth=new Float32Array(this.width*this.width);
  private readonly pixels=new Uint8Array(this.width*this.width*4);
  readonly texture=new T.DataTexture(this.pixels,this.width,this.width);
  private readonly points:{rest:T.Vector3;chart?:T.Vector2}[]=[];
  private readonly p=new T.Vector3();
  private readonly transform=new T.Matrix4();

  constructor(private node:T.Group, private cloth:Drape) {
    this.texture.magFilter=this.texture.minFilter=T.LinearFilter;
    const {geometry}=node.children[0] as T.Mesh, positions=geometry.getAttribute("center");
    // Some capes are cut much finer than the hair can tell.
    const every=Math.max(3,Math.round(positions.count/900));
    for(let i=0;i<positions.count;i+=every) {
      const p=new T.Vector3().fromBufferAttribute(positions,i);
      if(p.y>-.66) this.points.push({rest:p,chart:chartOf(geometry,i)});
    }
  }

  pose(inverseHead:T.Matrix4) {
    this.transform.multiplyMatrices(inverseHead,this.node.matrixWorld);
    this.depth.fill(-Infinity);
    for(const {rest,chart} of this.points) {
      const p=this.cloth.sample(this.p.copy(rest),chart).applyMatrix4(this.transform);
      const u=p.x/.023+18, v=(.8*p.y-.6*p.z)/.023+18;
      const d=.6*p.y+.8*p.z;
      const x=Math.round(u), y=Math.round(v);
      if(x<1 || x>=this.width-1 || y<1 || y>=this.width-1) continue;
      for(let j=-1;j<=1;j++) for(let i=-1;i<=1;i++) {
        const k=(y+j)*this.width+x+i;
        this.depth[k]=Math.max(this.depth[k],d-.009*((x+i-u)**2+(y+j-v)**2));
      }
    }
    for(let i=0;i<this.depth.length;i++) {
      const d=this.depth[i];
      this.pixels[4*i]=Number.isFinite(d)?Math.round(T.MathUtils.clamp(d+.5,0,1)*255):0;
      this.pixels[4*i+3]=Number.isFinite(d)?255:0;
    }
    this.texture.needsUpdate=true;
  }

  project(p:T.Vector3) {
    const u=p.x/.023+18, v=(.8*p.y-.6*p.z)/.023+18;
    const x=Math.floor(u), y=Math.floor(v);
    if(x<0 || x>=this.width-1 || y<0 || y>=this.width-1) return false;
    let depth=0,weight=0;
    for(let j=0;j<2;j++) for(let i=0;i<2;i++) {
      const d=this.depth[(y+j)*this.width+x+i];
      if(!Number.isFinite(d)) continue;
      const w=(i?u-x:1-u+x)*(j?v-y:1-v+y);
      depth+=d*w;weight+=w;
    }
    if(weight<.1) return false;
    const gap=depth/weight+.015-(.6*p.y+.8*p.z);
    if(gap<=0) return false;
    p.y+=.6*gap;p.z+=.8*gap;
    return true;
  }
}
