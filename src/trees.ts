import { bakedBytes, treeSeeds } from "./lightingBake";
import { referenceSeed } from "./worldSeed";
import * as T from "three";
import { winter } from "./season";
import type { Blow } from "./sever";
import { CanopyMotion, FallingLeaves, numberLeaves } from "./treeCanopy";
import { breakTrunk, endGrain, poseFallenTree, stumpSection, WoodChips, type Fracture, type Gouge } from "./treeBreak";
import { dressTree } from "./treeSurface";
import { baked } from "./baked";
import { pickSplats, splatGeometry, splatMesh, type Splat } from "./splats";
import { Canopy, foliage, freshFallingLeaves, growCrown, leanInWind, Litter, tellTime, type Foliage, type Sprig } from "./crown";
import { Oak, seeded, slideOffTrunks, treeSpacing, trunkFlight, trunkImpact, trunkRings, trunkStem } from "./trunk";

const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const up=v(0,1,0), tau=Math.PI*2;
const polar=(a:number,r:number,y:number)=>v(Math.cos(a)*r,y,Math.sin(a)*r);

export function growTree(seed:number, viewer:T.Vector3) { return dressed(baked("oak/"+seed,()=>treeShape(seed)),viewer); }
// The same trunk under a new crown, whose leaves are drawn apart from the wood.
function growGrandTree(seed:number, viewer:T.Vector3) {
  const sprigs:Sprig[]=[], tree=dressed(treeShape(seed,sprigs),viewer), leaves=foliage(sprigs,tree.geometry);
  tree.geometry.setAttribute("skyTransfer",leaves.transfer);
  tree.material.defines.TREE_TRANSFER=1;
  return {...tree,leafCount:sprigs.length,foliage:leaves};
}
function dressed(shape:ReturnType<typeof treeShape>, viewer:T.Vector3) {
  const {material}=splatMesh(shape.geometry);
  dressTree(material);
  material.defines.TREE_SIGHTLINE=1;
  material.uniforms.treeViewer={value:viewer};
  return {...shape,material};
}
function treeShape(seed:number, sprigs?:Sprig[]) {
  const rand=seeded(seed), between=(lo:number,hi:number)=>lo+(hi-lo)*rand();
  const wood:Splat[]=[], leaves:Splat[]=[], shadow:Splat[]=[];
  const bark=new T.Color(0x726358), silver=new T.Color(0x8a8071), moss=new T.Color(0x6d7057);
  const leafShade=new T.Color(0x674322), copper=new T.Color(0xb27c38), gold=new T.Color(0xe9bf69);
  const radial=v(),side=v(),normal=v(),basis=new T.Matrix4();
  const barkUV = new Map<Splat, [number,number,number,number]>();
  const splat=(p:T.Vector3,x:number,y:number,z:number,c:T.Color,q:T.Quaternion):Splat=>
    ({p:p.toArray(),s:[x,y,z],c,q,rough:.94});
  function stick(a:T.Vector3,b:T.Vector3,r:number) {
    const d=b.clone().sub(a);
    return splat(a.clone().lerp(b,.5),r,d.length()*.68,r,new T.Color(0x504238),new T.Quaternion().setFromUnitVectors(up,d.normalize()));
  }
  function limb(points:T.Vector3[],base:number,tip:number,fluted=false) {
    const curve=new T.CatmullRomCurve3(points);
    const length=curve.getLength(), rows=Math.max(3,Math.ceil(length/(base>.075?.115:.16)));
    const phase=rand()*tau, twist=between(-.94,.94), offset=rand(), uRepeat=Math.max(1,Math.round(tau*base/1.15));
    const rings=curve.getSpacedPoints(rows), frame=curve.computeFrenetFrames(rows,false);
    const radius=(t:number,a:number)=>{
      const band=a+phase+twist*t+.12*Math.sin(a*2+t*4);
      const taper=tip+(base-tip)*(1-t)**.82;
      const ridge=.079*Math.cos(band*5)+.043*Math.sin(3*band+t*6);
      const buttress=fluted ? Math.exp(-t*14)*(.26+1.92*Math.max(0,Math.cos(5*band+.7*Math.sin(2*band)))**2) : .10*Math.exp(-t*16);
      return taper*(1+ridge+buttress);
    };
    for(let j=0;j<=rows;j++){
      const t=j/rows, p=rings[j], tangent=frame.tangents[j], r=radius(t,0);
      if(j<rows){
        const shaft=stick(p,rings[j+1],r);
        shadow.push(shaft);
        if(r<.031) {wood.push(shaft);continue;}
      }
      if(r<.031)continue;
      const u=frame.normals[j], w=frame.binormals[j];
      const cols=Math.max(8,Math.ceil(tau*r/.069),fluted && t<.14 ? 60 : 0), stepY=length/rows;
      for(let i=0;i<cols;i++){
        const a=tau*(i+.33*(j%2))/cols, here=radius(t,a);
        radial.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(w,Math.sin(a));
        const dr=(radius(t,a+.012)-radius(t,a-.012))/.024;
        side.copy(w).multiplyScalar(Math.cos(a)).addScaledVector(u,-Math.sin(a)).addScaledVector(radial,dr/here);
        const widthScale=side.length();
        side.normalize();
        const lo=Math.max(0,t-.004),hi=Math.min(1,t+.004);
        const along=tangent.clone().addScaledVector(radial,(radius(hi,a)-radius(lo,a))/((hi-lo)*length));
        const heightScale=along.length();
        normal.crossVectors(side,along).normalize();
        along.crossVectors(normal,side);
        const q=new T.Quaternion().setFromRotationMatrix(basis.makeBasis(side,along,normal));
        const relief=.5+.5*Math.sin(a*3+phase+t*3);
        const pigment=bark.clone().lerp(silver,.28+.47*relief);
        if(fluted) pigment.lerp(moss,(1-t)**3*.46*relief);
        pigment.multiplyScalar(.66+.34*T.MathUtils.smoothstep(p.y,.01,.73));
        const patch=splat(p.clone().addScaledVector(radial,here),tau*here/cols*widthScale*.92,stepY*heightScale*.98,.0025,pigment,q);
        barkUV.set(patch,[a/tau*uRepeat+offset,t*length*.78+phase,uRepeat/(tau*here*widthScale),.78/heightScale]);
        wood.push(patch);
      }
    }
    return curve;
  }

  // Grow leaves on alternate sides of real fine shoots. Neighbouring leaves
  // share a colour family, so the outer sunlit sprays read at gameplay scale.
  function spray(a:T.Vector3,angle:number,len:number,rise:number,tone:number,bare:boolean) {
    const d=polar(angle,len,rise), across=polar(angle+Math.PI/2,1,0);
    const b=a.clone().addScaledVector(d,.53);b.y+=len*.12;
    const end=a.clone().add(d);
    wood.push(stick(a,b,.017),stick(b,end,.009));
    if(bare)return;
    const base=copper.clone().lerp(leafShade,Math.max(0,-tone)).lerp(gold,Math.max(0,tone));
    for(let k=0;k<11;k++){
      const t=(k+between(.3,.82))/11, sign=k%2?1:-1;
      const reach=len*(.12+.29*Math.sin(Math.PI*t))*between(.69,1.12);
      const p=a.clone().addScaledVector(d,t);p.y+=len*.10*Math.sin(Math.PI*t);
      const rib=p.clone().addScaledVector(across,reach*sign).addScaledVector(d,.15);
      rib.y-=reach*between(.1,.45);
      if(k%2===0) wood.push(stick(p,rib,.004));
      for(let n=0;n<3;n++){
        const f=(n+.7)/3;
        const at=p.clone().lerp(rib,f).addScaledVector(d,between(-.075,.07));
        at.y+=sign*.065*Math.sin(t*4.1)+between(-.085,.075);
        const long=polar(angle+sign*between(.57,1.28),1,between(-.68,.55)).normalize();
        side.crossVectors(long,up).normalize().applyAxisAngle(long,between(-.9,.9));
        normal.crossVectors(side,long);
        const q=new T.Quaternion().setFromRotationMatrix(basis.makeBasis(side,long,normal));
        const c=base.clone().lerp(gold,Math.max(0,.06+.16*t+.18*f+between(-.19,.22)))
          .multiplyScalar(between(.69,1.18));
        const size=between(.061,.121);
        leaves.push(splat(at,size*between(.37,.53),size,.0018,c,q));
      }
    }
    for(const f of [.30,.68,.93]){
      const at=a.clone().addScaledVector(d,f);at.y+=.065;
      // Marked by its finish as foliage, which winter takes away.
      shadow.push({...splat(at,len*.15,len*.20,.06,bark,new T.Quaternion().setFromUnitVectors(up,d.clone().normalize())),rough:.5});
    }
  }

  // The rules cut and bump into this same stem.
  const {twist,points}=trunkStem(rand);
  const spine=limb(points,.35,.032,true);
  // Buttresses start high on the stem, splay into the soil, then divide.
  // Sink their ends below the ground so the tree appears to bear weight.
  for(let i=0;i<5;i++){
    const a=i*tau/5+twist+between(-.32,.32), len=between(.76,1.41);
    const knee=polar(a+.09,len*.46,.014);
    limb([polar(a,.16,between(.19,.28)),polar(a,.29,.11),knee,polar(a-.13,len*.82,-.044),polar(a-.18,len,-.14)],between(.064,.107),.009);
    limb([knee,polar(a+.32,len*.71,-.034),polar(a+.51,len*.95,-.12)],.037,.006);
  }
  const secondFork=spine.getPointAt(.33);
  const leader=limb([secondFork,secondFork.clone().add(v(.19,.24,-.09)),secondFork.clone().add(v(.53,.83,-.30)),
    secondFork.clone().add(v(1.01,1.24,-.56)),secondFork.clone().add(v(1.53,1.67,-.49)),
    secondFork.clone().add(v(1.86,2.61,-.69))],.218,.029);
  const crotch=spine.getPointAt(.395);
  const bough=limb([crotch,crotch.clone().add(v(-.38,.44,.18)),crotch.clone().add(v(-1.05,.69,.43)),
    crotch.clone().add(v(-1.73,.80,.56)),crotch.clone().add(v(-2.17,1.36,.52))],.171,.026);
  const scaffolds=[spine,leader,bough];
  if(sprigs)sprigs.push(...growCrown({rand,wood,shadow,scaffolds,limb,stick}));
  else for(let i=0;i<15;i++){
    const parent=scaffolds[i%3], tier=Math.floor(i/3)/5;
    const f=(i%3===0?.45:.22)+tier*(i%3===0?.58:.81);
    const start=parent.getPointAt(f);
    const a=i*2.39996+twist+between(-.46,.46);
    const spread=between(.86,1.56)*(1.16-.31*tier), lift=between(.56,1.27);
    const kink=between(-.64,.64);
    const branch=limb([start,start.clone().add(polar(a,spread*.27,lift*.26)),
      start.clone().add(polar(a+kink,spread*.64,lift*.34)),start.clone().add(polar(a+kink*.53,spread,lift*.72)),
      start.clone().add(polar(a+kink*.64,spread*1.10,lift))],.112*(1-.46*tier),.012);
    const bare=i===4 || i===11 || rand()<.05;
    for(let j=0;j<6;j++){
      const at=.18+.80*(j+rand()*.38)/6, base=branch.getPointAt(at), sign=j%2?1:-1;
      const heading=a+kink+sign*between(.48,1.30);
      const run=between(.42,.97), dy=between(.19,.84);
      const twig=limb([base,base.clone().add(polar(heading+.21*sign,run*.56,dy*.27)),
        base.clone().add(polar(heading,run,dy))],between(.025,.044),.006);
      const shade=between(-.56,.17)+.28*tier;
      for(let k=0;k<5;k++){
        const s=.17+.80*(k+rand()*.46)/5, bearing=heading+(k%2?1:-1)*between(.40,1.17);
        spray(twig.getPointAt(s),bearing,between(.43,.76),between(-.19,.23),shade+between(-.09,.16),bare);
      }
    }
  }
  const snag=spine.getPointAt(.22);
  limb([snag,snag.clone().add(v(-.29,.12,.14)),snag.clone().add(v(-.54,.36,.18))],.114,.035);
  // The finest twigs come last, in no order. A full crown hides most of them.
  let twigs=0;
  if(sprigs){
    const fine=wood.filter(part=>part.s[0]<.012 && !barkUV.has(part));
    const kept=new Set(fine);
    for(let i=fine.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[fine[i],fine[j]]=[fine[j],fine[i]];}
    const rest=wood.filter(part=>!kept.has(part));
    wood.splice(0,wood.length,...rest,...fine);
    twigs=fine.length;
  }
  const geometry=splatGeometry([...wood,...numberLeaves(leaves,rand)]);
  const surface=new Float32Array(4*(wood.length+leaves.length));
  wood.forEach((patch,i)=>{ const uv=barkUV.get(patch); if(uv) surface.set(uv,4*i); });
  for(let i=wood.length;i<wood.length+leaves.length;i++) surface[4*i+3]=-1;
  geometry.setAttribute("treeSurface",new T.InstancedBufferAttribute(surface,4));
  const order=new Float32Array(wood.length+leaves.length);
  for(let i=0;i<leaves.length;i++)order[wood.length+i]=i+1;
  geometry.setAttribute("leafOrder",new T.InstancedBufferAttribute(order,1));
  return {geometry,shadow:splatGeometry(shadow), rings:trunkRings(spine), leafStart:wood.length, leafCount:leaves.length, twigs};
}

export const struckTreeDefines = { TREE_FLEX:1, TREE_SHED:1, TREE_GOUGES:1, CUT_SECTION:1 };
export const endGrainDefines = { TREE_SIGHTLINE:1, TREE_FLEX:1 };

type Model = ReturnType<typeof growTree> & { foliage?: Foliage; twigs?: number };
type Timber = { mesh: T.Mesh; shadow: T.BufferGeometry };
export type TreeSlot = Timber & {
  key: string; oak?: Oak; model: Model; top?: Timber; placement: T.Matrix4; canopy: CanopyMotion;
  release?: () => void; cut?: Fracture; settled: boolean;
  // The new crown, and what has come down from it.
  leaves?: Canopy; litter?: Litter;
  // What the mesh shows now, to compare with what the game says.
  scars: number; damage: number; lastCut: T.Vector3; felledAt: number;
};
// What a game remembers of a tree that a blade has met.
export interface Scar {
  readonly column: number; readonly row: number; readonly damage: number;
  readonly marks: Iterable<Gouge> & { readonly length: number };
  readonly felled?: { readonly ring: number; readonly travel: T.Vector3; readonly speed: number; readonly at: number };
}
const keyOf=(column:number,row:number)=>column+","+row;

// Draws the oaks around the camera. Which of them are cut or felled is for the
// game to say: show() takes its rows, and a cut that was only guessed at
// closes again if the row is gone. Splinters, leaves and swaying are its own.
export class TreeField {
  readonly slots:TreeSlot[]=[];
  private readonly viewer=v();
  private models:Model[];
  private readonly plain:Model[];
  private grand?:Model[];
  private readonly oaks = new Map<string, Oak>();
  // Leaves that a tree has lost don't grow back when it comes into view again.
  private readonly shed = new Map<string, number>();
  private readonly chips: WoodChips;
  private readonly leaves: FallingLeaves;
  private time = 0;
  private readonly center = new T.Vector2(Infinity, Infinity);
  private seed = referenceSeed;
  private varied = false;
  drySite?: (position:T.Vector3)=>void;
  constructor(private readonly scene:T.Scene,private readonly floor:number){
    this.models=this.plain=treeSeeds.map(seed=>{
      const model=growTree(seed,this.viewer);
      const exposure=bakedBytes("oak-"+seed,model.geometry.getAttribute("center").count*4);
      model.geometry.setAttribute("skyTransfer",new T.InstancedBufferAttribute(exposure,4,true));
      model.material.defines.TREE_TRANSFER=1;
      return model;
    });
    this.chips=new WoodChips(floor);
    this.leaves=new FallingLeaves(floor);
    scene.add(this.chips.mesh,this.leaves.mesh);
    for(let i=0;i<9;i++){
      const model=this.models[0], mesh=new T.Mesh(model.geometry,model.material);
      mesh.name="Altus broadleaf";
      mesh.matrixAutoUpdate=false;
      scene.add(mesh);
      this.slots.push({mesh,model,shadow:model.shadow,key:"",placement:new T.Matrix4(),canopy:new CanopyMotion(),settled:false,
        scars:0,damage:0,lastCut:v(),felledAt:NaN});
    }
  }

  // Change every oak for one of the new kind, or back again.
  renew(grand:boolean) {
    if(grand===(this.models!==this.plain))return;
    if(grand && !this.grand){
      this.grand=treeSeeds.map(seed=>growGrandTree(seed,this.viewer));
      this.freshLeaves=freshFallingLeaves(this.leaves.mesh.geometry as T.InstancedBufferGeometry);
      this.scene.add(this.freshLeaves);
    }
    this.models=grand ? this.grand! : this.plain;
    winter.leafy.value=Number(grand);
    this.leaves.reset();
    this.leaves.fresh=grand ? this.freshLeaves : undefined;
    this.freshLeaves!.visible=false;
    for(const slot of this.slots){
      if(slot.oak)slot.model=this.models[slot.oak.model];
      this.heal(slot);
      if(grand)continue;
      slot.leaves?.dispose();slot.litter?.dispose();slot.leaves=slot.litter=undefined;
      slot.canopy.reset(slot.canopy.released.value);
    }
  }
  private freshLeaves?:T.Mesh<T.InstancedBufferGeometry>;
  // The wind, the sun in the crowns, and how full they are at this distance.
  breathe(clock:number,camera:T.Vector3) {
    if(this.models===this.plain)return;
    tellTime(clock);
    const full=!winter.cover.value;
    for(const {geometry,leafStart,twigs} of this.models)geometry.instanceCount=leafStart-(full ? Math.round(.62*(twigs ?? 0)) : 0);
    let lit=false;
    for(const slot of this.slots){
      const {oak,canopy,leaves}=slot;
      if(!oak || !leaves)continue;
      if(slot.top)canopy.wind.set(0,0,0,0);
      else leanInWind(canopy.wind,oak.x,oak.z,oak.turn,clock);
      if(!canopy.active)canopy.flex.value.copy(canopy.wind);
      leaves.thin(Math.hypot(oak.x-camera.x,camera.y-4,oak.z-camera.z));
      // One crown at a time is enough. The sun is in no hurry.
      if(!lit)lit=leaves.light();
    }
  }

  get particleMeshes() { return [this.chips.mesh,this.leaves.mesh]; }

  private oak(x:number,z:number) {
    const key=keyOf(x,z);
    let oak=this.oaks.get(key);
    if(!oak)this.oaks.set(key,oak=new Oak(x,z,this.seed,this.varied,this.drySite));
    return oak;
  }

  // The nine nearest oaks are drawn. Crossing a boundary only changes a few.
  update(player:T.Vector3){
    this.viewer.copy(player).y+=1.05;
    if(Math.hypot(player.x-this.center.x,player.z-this.center.y)<2)return;
    this.center.set(player.x,player.z);
    const cx=Math.round(player.x/treeSpacing),cz=Math.round(player.z/treeSpacing);
    const near:{oak:Oak;distance:number}[]=[];
    for(let z=cz-2;z<=cz+2;z++)for(let x=cx-2;x<=cx+2;x++){
      const oak=this.oak(x,z);
      near.push({oak,distance:(oak.position.x-player.x)**2+(oak.position.z-player.z)**2});
    }
    near.sort((a,b)=>a.distance-b.distance);
    const wanted=new Map(near.slice(0,this.slots.length).map(({oak})=>[keyOf(oak.column,oak.row),oak]));
    const spare=this.slots.filter(slot=>!wanted.delete(slot.key));
    for(const [key,oak] of wanted)this.plant(spare.pop()!,key,oak);
  }

  private plant(slot:TreeSlot,key:string,oak:Oak) {
    const {mesh}=slot;
    slot.key=key; slot.oak=oak; slot.model=this.models[oak.model];
    mesh.position.copy(oak.position); mesh.rotation.y=oak.turn; mesh.scale.setScalar(oak.scale);
    slot.placement.copy(oak.matrix);
    slot.canopy.reset(this.shed.get(key) ?? 0);
    this.heal(slot);
  }
  // Back to whole wood, as it was planted.
  private heal(slot:TreeSlot) {
    const {mesh,model}=slot;
    slot.release?.(); slot.release=undefined; slot.cut=undefined; slot.settled=false;
    slot.scars=slot.damage=0; slot.felledAt=NaN;
    mesh.geometry=model.geometry; mesh.material=model.material; slot.shadow=model.shadow;
    mesh.matrix.copy(slot.placement); mesh.matrixWorldNeedsUpdate=true;
    if(model.foliage && slot.oak){
      slot.leaves??=new Canopy(slot.canopy.flex,slot.canopy.released,this.viewer);
      if(!slot.litter)this.scene.add((slot.litter=new Litter(this.floor)).mesh);
      slot.leaves.wear(model.foliage);
      slot.leaves.cutAt();
      mesh.add(slot.leaves.mesh);
      slot.leaves.light();
      slot.litter.mesh.matrix.copy(slot.placement);
      slot.litter.mesh.matrixWorldNeedsUpdate=true;
      slot.litter.mesh.material.uniforms.standing.value=1;
      // The wind is always in it.
      this.flexible(slot);
    }
    if(this.shed.get(slot.key))this.flexible(slot);
  }

  // Bring the trees in view up to date with the game.
  show(scars:Iterable<Scar>) {
    const cut=new Map<string,Scar>();
    for(const scar of scars)cut.set(keyOf(scar.column,scar.row),scar);
    for(const slot of this.slots){
      const scar=cut.get(slot.key), count=scar?.marks.length ?? 0;
      const last=scar && [...scar.marks][count-1];
      if(count===slot.scars && (scar?.damage ?? 0)===slot.damage && Object.is(scar?.felled?.at ?? NaN,slot.felledAt) &&
        (!last || last.point.equals(slot.lastCut)))continue;
      // One more mark goes over the others. Anything else starts from whole wood.
      if(slot.cut || count<=slot.scars)this.heal(slot);
      if(!scar || !last)continue;
      slot.scars=count; slot.damage=scar.damage; slot.lastCut.copy(last.point); slot.felledAt=scar.felled?.at ?? NaN;
      this.showMarks(slot,scar);
      if(scar.felled)this.split(slot,scar.felled,last);
    }
  }

  // A blade just bit in. The row says what is left of the tree; this is the
  // moment itself.
  bite(column:number,row:number,blow:Blow,outward:T.Vector3,push:T.Vector3,strength:number,felled:boolean) {
    this.chips.burst(blow,outward,felled);
    this.shake(column,row,push,strength,felled ? 54 : Math.round(22+6*strength));
  }
  shake(column:number,row:number,push:T.Vector3,strength:number,count=Math.round(3+strength*16)) {
    const key=keyOf(column,row), slot=this.slots.find(slot=>slot.key===key);
    if(!slot)return;
    const before=this.shed.get(key) ?? 0, leaves=Math.min(count,slot.model.leafCount-before);
    this.shed.set(key,before+leaves);
    this.flexible(slot);
    slot.canopy.hit(this.time,push,strength,leaves);
  }

  // The shared bark, with room for this tree's own movement and cuts.
  private flexible(slot:TreeSlot) {
    const {mesh,model}=slot;
    if(mesh.material!==model.material)return mesh.material as T.ShaderMaterial;
    const own=model.material.clone();
    own.uniforms={...model.material.uniforms,treeFlex:slot.canopy.flex,releasedLeaves:slot.canopy.released,
      cutPlane:{value:new T.Vector4(0,0,0,1)},
      woodCuts:{value:Array.from({length:3},()=>new T.Vector4(0,0,0,-1))},
      woodNormals:{value:Array.from({length:3},()=>up.clone())}};
    Object.assign(own.defines,struckTreeDefines);
    mesh.material=own;
    slot.release=()=>own.dispose();
    return own;
  }

  private showMarks(slot:TreeSlot,{marks}:Scar) {
    const {uniforms}=this.flexible(slot);
    let i=0;
    for(const {point,normal,size} of marks){
      uniforms.woodCuts.value[i].set(point.x,point.y,point.z,size);
      uniforms.woodNormals.value[i++].copy(normal);
    }
  }

  private split(slot:TreeSlot,felled:NonNullable<Scar["felled"]>,mark:Gouge) {
    const {mesh,model}=slot, scarred=this.flexible(slot);
    const cut=slot.cut=breakTrunk(model.rings[felled.ring],mark,felled.travel.clone(),felled.at,felled.speed,
      model.rings[model.rings.length-1].center);

    // Complementary local clipping planes keep the actual trunk, branches and foliage.
    // Only low wood is needed for the stump; the crown reuses the standing tree's buffers.
    const upper=scarred.clone();
    dressTree(upper);
    upper.uniforms.treeFlex=slot.canopy.flex;
    upper.uniforms.releasedLeaves=slot.canopy.released;
    upper.uniforms.treeViewer=scarred.uniforms.treeViewer;
    upper.uniforms.brazierCenters=scarred.uniforms.brazierCenters;
    const plane=new T.Vector4(...cut.plane.normal.toArray(),cut.plane.constant);
    upper.uniforms.cutPlane={value:plane};scarred.uniforms.cutPlane={value:plane.clone().negate()};
    const d=(p:T.Vector3)=>cut.plane.distanceToPoint(p);
    // The low trunk loses its overhead canopy. The moving crown retains its local bake.
    delete scarred.defines.TREE_TRANSFER;
    scarred.needsUpdate=true;
    const stump=stumpSection(model.geometry,cut.plane);
    mesh.geometry=stump;
    const lowerShadow=pickSplats(model.shadow,p=>d(p)<0);
    const upperShadow=pickSplats(model.shadow,p=>d(p)>=0);
    slot.shadow=lowerShadow;
    const crown=new T.Mesh(model.geometry,upper);
    crown.name="Fallen crown"; crown.matrixAutoUpdate=false; this.scene.add(crown);
    slot.top={mesh:crown,shadow:upperShadow};
    if(slot.leaves){
      crown.add(slot.leaves.mesh);
      slot.leaves.cutAt(cut.plane);
      slot.litter!.mesh.material.uniforms.standing.value=0;
    }
    const end=endGrain(cut);
    const grain=model.material.clone();
    grain.defines={...endGrainDefines}; grain.uniforms.treeFlex=slot.canopy.flex;
    grain.uniforms.treeViewer=model.material.uniforms.treeViewer;
    grain.uniforms.brazierCenters=model.material.uniforms.brazierCenters;
    const stumpFace=new T.Mesh(end,grain), crownFace=new T.Mesh(end,grain);
    mesh.add(stumpFace); crown.add(crownFace);
    slot.release=()=>{
      mesh.remove(stumpFace);this.scene.remove(crown);slot.top=undefined;
      for(const g of [stump,lowerShadow,upperShadow,end])g.dispose();
      scarred.dispose();upper.dispose();grain.dispose();
    };
    this.poseFall(slot,cut);
  }

  private poseFall(slot:TreeSlot,cut:Fracture){
    const lower=slot.mesh, crown=slot.top!.mesh;
    slot.settled=poseFallenTree(cut,Math.max(0,this.time-cut.time),lower.matrix,crown.matrix);
    for(const piece of [lower,crown]){
      piece.matrix.premultiply(slot.placement);
      piece.matrixWorldNeedsUpdate=true;
    }
  }

  // The game's own time, which may step back a little after a wrong guess.
  tick(now:number,dt:number){
    this.time=now;this.chips.update(dt);
    for(const slot of this.slots){
      const {cut}=slot;
      if(cut && !slot.settled)this.poseFall(slot,cut);
      if(slot.canopy.active)slot.canopy.update(now,leaf=>{
        const grown=slot.model.foliage, index=grown ? leaf : slot.model.leafStart+leaf, geom=grown?.source ?? slot.model.geometry;
        const onCrown=cut && cut.plane.distanceToPoint(v().fromBufferAttribute(geom.getAttribute("center"),index))>=0;
        const piece=onCrown ? slot.top!.mesh : slot.mesh;
        this.leaves.detach(geom,index,piece.matrix,slot.canopy);
      });
    }
    this.leaves.update(dt);
  }

  // Another landscape, or the same one with its trees whole again.
  reset(seed=referenceSeed,varied=true){
    this.seed=seed;this.varied=varied;
    this.time=0;this.oaks.clear();this.shed.clear();this.chips.reset();this.leaves.reset();
    this.center.set(Infinity,Infinity);
    for(const slot of this.slots){slot.key="";slot.oak=undefined;slot.canopy.reset(0);this.heal(slot);}
  }

  // The scene after a death is only drawn, so it asks the trees it can see.
  private *standing() { for(const {oak,top} of this.slots)if(oak && !top)yield oak; }
  projectileContact(from:T.Vector3,to:T.Vector3,radius:number) { return trunkFlight(this.standing(),from,to,radius); }
  firstImpact(position:T.Vector3,dx:number,dz:number,bodyRadius:number) {
    return trunkImpact(this.standing(),position,dx,dz,bodyRadius);
  }
  slide(position:T.Vector3,bodyRadius:number) { slideOffTrunks(this.standing(),position,bodyRadius); }
}
