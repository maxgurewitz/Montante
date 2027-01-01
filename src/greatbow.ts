import * as T from "three";
import { greatbow } from "./bestiary";
import { hornBowPart } from "./hornBow";
import { arcHeightAfter, type LeapArc } from "./leapArc";
import { cloud, type Splat } from "./splats";

const vec = (x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const up=vec(0,1,0), forward=vec(0,0,-1);
export const greatArrowLength=2.16;

function strut(a:T.Vector3,b:T.Vector3,width:number,depth:number,color:number,metal=0):Splat {
  const axis=b.clone().sub(a);
  return {p:a.clone().lerp(b,.5).toArray(),s:[width,axis.length()*.57,depth],c:color,
    q:new T.Quaternion().setFromUnitVectors(up,axis.normalize()),m:metal,rough:metal ? .38 : .72};
}

let arrowTemplate:T.Mesh | undefined;
export function greatArrowModel(visibility?: T.IUniform<number>) {
  if (!arrowTemplate) {
    // The model origin is the broadhead's point, which also drives collision.
    const pieces:Splat[]=[];
    const segment=(greatArrowLength-.24)/9;
    for (let i=0;i<9;i++)
      pieces.push(strut(vec(0,0,.20+i*segment),vec(0,0,.20+(i+1)*segment),.028,.028,i%3===0?0x836346:0x62452d));
    for (let j=0;j<15;j++) {
      const t=j/14, width=(.012+.092*Math.sin(t*1.7))*(t>.85 ? .62 : 1);
      pieces.push({p:[0,0,.012+.26*t],s:[width,.027,.028],c:j%4===0?0xd6b992:0xa88b69,m:.82});
    }
    for(let i=0;i<8;i++) pieces.push({p:[0,0,.279+i*.012],s:[.038,.038,.012],c:i%2 ? 0x664028:0xa58a59});
    for(let i=0;i<3;i++){
      const a=i*2*Math.PI/3, radial=vec(Math.cos(a),Math.sin(a),0);
      for(let j=0;j<13;j++){
        const t=j/12, spread=.028+.078*Math.sin(t*1.66);
        pieces.push(strut(vec(0,0,greatArrowLength-.45+.31*t),radial.clone().multiplyScalar(spread).add(vec(0,0,greatArrowLength-.38+.32*t)),.015,.011,j%4===0?0x6d4830:0xd9bb88));
      }
    }
    pieces.push({p:[0,0,greatArrowLength-.04],s:[.027,.027,.04],c:0xe1d0b2});
    arrowTemplate=cloud(pieces);
    arrowTemplate.name="Reed greatarrow";
    const material=arrowTemplate.material as T.ShaderMaterial;
    material.defines.GREATARROW=1;
    material.uniforms.arrowVisibility={value:1};
  }
  const arrow=arrowTemplate.clone();
  const material=arrow.material as T.ShaderMaterial;
  arrow.onBeforeRender=()=>{
    material.uniforms.arrowVisibility.value=visibility?.value ?? 1;
    material.uniformsNeedUpdate=true;
  };
  return arrow;
}

function limb(outer:boolean) {
  const pieces:Splat[]=[];
  const at=(t:number)=>outer ? vec(0,t*.65,.27*t-.20*t*t) : vec(0,.77*t,.30*t*t);
  for(let i=0;i<20;i++){
    const t=i/20, end=at((i+1)/20);
    const width=outer ? .052-.031*t : .073-.018*t;
    pieces.push(strut(at(t),end,width,width*.70,0x614027));
    const horn=vec(0,0,-width*.51);
    pieces.push(strut(at(t).add(horn),end.clone().add(horn),width*.75,width*.25,0x292624));
    if(i%7<2 || (outer && i>=17))
      pieces.push(strut(at(t),end,width*1.07,width*.80,0xc2924f,.65));
  }
  return pieces;
}
const woodenGrip=():Splat[]=>Array.from({length:15},(_,i)=>({p:[0,(i-7)*.019,0],s:[.078,.023,.064],c:i%3===0?0xa77c45:0x3e2a24}));
const woodenPart={bow:woodenGrip,"bow-limb":()=>limb(false),"bow-tip":()=>limb(true)};

// Whether the jackals carry their bow of horn, or the old one of wood. Only their
// fixture has the new one for now.
export const hornBow={value:false};
// What both bows are made of. They share a material, so that one can be had for the
// other at any time.
type Part=keyof typeof hornBowPart;
const shapes:Partial<Record<Part,{wood:T.Mesh;horn:T.Mesh}>>={};
const shapeOf=(part:Part)=>shapes[part]??={wood:cloud(woodenPart[part]().map(s=>({...s,horn:[0,0,0,0]}))),horn:cloud(hornBowPart[part]())};
let cordTemplate:T.Mesh|undefined;
// How one jackal's bow looks.
export class BowLook {
  private readonly parts:[Part,T.Mesh][]=[];
  private readonly heat={value:0};
  // What hangs on this joint, if anything does.
  make(joint:string) {
    if(joint==="bow-string")return (cordTemplate??=cloud([{p:[0,0,0],s:[.012,.52,.012],c:0xd5bd8f}])).clone();
    if(joint==="nocked")return greatArrowModel();
    if(!(joint in hornBowPart))return;
    const part=joint as Part, {wood}=shapeOf(part), mesh=wood.clone(), source=wood.material as T.ShaderMaterial, material=source.clone();
    // The tips of each bow grow warm by themselves. The rest is the same for all.
    material.uniforms={...source.uniforms,hornHeat:this.heat};
    mesh.material=material;
    this.parts.push([part,mesh]);
    this.dress();
    return mesh;
  }
  get materials() { return this.parts.map(([,mesh])=>mesh.material as T.ShaderMaterial); }
  private dress() { for(const [part,mesh] of this.parts)mesh.geometry=shapeOf(part)[hornBow.value ? "horn" : "wood"].geometry; }
  // `strain` is how far it is drawn, from 0 to 1, and `dark` how much of a glow shows
  // at this hour. It warms as the string comes back and is out once the arrow leaves.
  update(strain:number,dark:number) {
    this.dress();
    this.heat.value=tipGlow*dark*Math.max(0,strain)**1.6;
  }
}
const tipGlow=9;

// Scale flight time and gravity together so slowing the arrow preserves its arc.
const arrowFlightRate = .8 * .7;
export const arrowGravity = 24 * arrowFlightRate * arrowFlightRate;
export const arrowFlightTime = (distance:number) => Math.max(.25,distance/32) / arrowFlightRate;

export function trackGreatarrow(out:T.Vector3, from:T.Vector3, player:T.Vector3, motion:T.Vector2,
  phase:number, lead:number, arc?:LeapArc, leaper=0) {
  const weight=lead*T.MathUtils.smootherstep(phase,0,greatbow.aimLock);
  out.copy(player);
  let horizon=0;
  // Flight time depends on the distance to the led point, including when
  // the fighter is running towards or away from the archer.
  for(let i=0;i<4;i++){
    horizon=arrowFlightTime(Math.hypot(out.x-from.x,out.z-from.z));
    out.x=player.x+motion.x*weight*horizon;
    out.z=player.z+motion.y*weight*horizon;
  }
  if(arc && arc.height[leaper]>0)out.y+=(arcHeightAfter(arc,leaper,horizon)-arc.height[leaper])*weight;
}
export function pointArrow(turn:T.Quaternion,velocity:T.Vector3,scratch:T.Vector3) {
  turn.setFromUnitVectors(forward,scratch.copy(velocity).normalize());
}
