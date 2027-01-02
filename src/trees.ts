import { treeSeeds } from "./lightingBake";
import { referenceSeed } from "./worldSeed";
import * as T from "three";
import { winter } from "./season";
import type { Blow } from "./sever";
import { CanopyMotion, FallingLeaves } from "./treeCanopy";
import { breakTrunk, endGrain, poseFallenTree, stumpSection, WoodChips, type Fracture, type Gouge } from "./treeBreak";
import { dressTree } from "./treeSurface";
import { baked } from "./baked";
import { fallAway } from "./brow";
import { pickSplats, splatGeometry, splatMesh, type Splat } from "./splats";
import { Canopy, foliage, growCrown, leafage, leanInWind, Litter, tellTime, type Viewers } from "./crown";
import { Oak, seeded, slideOffTrunks, treeSpacing, trunkFlight, trunkImpact, trunkRings, trunkStem } from "./trunk";

const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const up=v(0,1,0), tau=Math.PI*2;
const polar=(a:number,r:number,y:number)=>v(Math.cos(a)*r,y,Math.sin(a)*r);

export function growTree(seed:number, viewers:Viewers) {
  const {leaves,transfer,...shape}=baked("oak/"+seed,()=>treeShape(seed)), {geometry}=shape, {material}=splatMesh(geometry);
  transfer.normalized=true;
  geometry.setAttribute("skyTransfer",transfer);
  dressTree(material);
  Object.assign(material.defines,{TREE_SIGHTLINE:1,TREE_TRANSFER:1});
  material.uniforms.treeViewers={value:viewers};
  return {...shape,material,foliage:foliage({...leaves,transfer},geometry)};
}
function treeShape(seed:number) {
  const rand=seeded(seed), between=(lo:number,hi:number)=>lo+(hi-lo)*rand();
  const wood:Splat[]=[], shadow:Splat[]=[];
  const bark=new T.Color(0x726358), silver=new T.Color(0x8a8071), moss=new T.Color(0x6d7057);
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
  const sprigs=growCrown({rand,wood,shadow,scaffolds:[spine,leader,bough],limb,stick});
  const snag=spine.getPointAt(.22);
  limb([snag,snag.clone().add(v(-.29,.12,.14)),snag.clone().add(v(-.54,.36,.18))],.114,.035);
  // The finest twigs come last, in no order. A full crown hides most of them.
  const fine=wood.filter(part=>part.s[0]<.012 && !barkUV.has(part)), kept=new Set(fine);
  for(let i=fine.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[fine[i],fine[j]]=[fine[j],fine[i]];}
  const parts=[...wood.filter(part=>!kept.has(part)),...fine];
  const geometry=splatGeometry(parts);
  const surface=new Float32Array(4*parts.length);
  parts.forEach((patch,i)=>{ const uv=barkUV.get(patch); if(uv) surface.set(uv,4*i); });
  geometry.setAttribute("treeSurface",new T.InstancedBufferAttribute(surface,4));
  const {transfer,...leaves}=leafage(sprigs,geometry);
  return {geometry,shadow:splatGeometry(shadow), rings:trunkRings(spine), twigs:fine.length, leaves, transfer};
}

export const struckTreeDefines = { TREE_FLEX:1, TREE_SHED:1, TREE_GOUGES:1, CUT_SECTION:1 };
export const endGrainDefines = { TREE_SIGHTLINE:1, TREE_FLEX:1 };

type Model = ReturnType<typeof growTree>;
type Timber = { mesh: T.Mesh; shadow: T.BufferGeometry };
export type TreeSlot = Timber & {
  key: string; oak?: Oak; model: Model; top?: Timber; placement: T.Matrix4; canopy: CanopyMotion;
  release?: () => void; cut?: Fracture; settled: boolean;
  // The crown, and what has come down from it.
  leaves: Canopy; litter: Litter;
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
  private readonly viewers:Viewers=[v(),v()];
  private readonly models:Model[];
  private readonly oaks = new Map<string, Oak>();
  // Leaves that a tree has lost don't grow back when it comes into view again.
  private readonly shed = new Map<string, number>();
  private readonly chips: WoodChips;
  private readonly leaves: FallingLeaves;
  private time = 0;
  private readonly center = new T.Vector2(Infinity, Infinity);
  private seed = referenceSeed;
  private varied = false;
  private sight = 0;
  drySite?: (position:T.Vector3)=>void;
  constructor(private readonly scene:T.Scene,private readonly floor:number){
    this.models=treeSeeds.map(seed=>growTree(seed,this.viewers));
    this.chips=new WoodChips(floor);
    this.leaves=new FallingLeaves(floor);
    scene.add(this.chips.mesh,this.leaves.mesh,this.leaves.powder);
    this.add(9);
  }
  private add(many:number) {
    const {scene,floor}=this;
    for(let i=0;i<many;i++){
      const model=this.models[0], mesh=new T.Mesh(model.geometry,model.material);
      mesh.name="Altus broadleaf";
      mesh.matrixAutoUpdate=false;
      const canopy=new CanopyMotion(), leaves=new Canopy(canopy.flex,canopy.released,this.viewers), litter=new Litter(floor);
      scene.add(mesh,litter.mesh);
      const slot:TreeSlot={mesh,model,shadow:model.shadow,key:"",placement:new T.Matrix4(),canopy,leaves,litter,settled:false,
        scars:0,damage:0,lastCut:v(),felledAt:NaN};
      leaves.wear(model.foliage);
      this.slots.push(slot);
      this.heal(slot);
    }
  }

  // Where one looks out over the land, more oaks are drawn: all up to this
  // distance, so that a new one always stands behind the horizon. Returns those
  // that were not there before.
  spread(sight:number) {
    if(sight<=this.sight)return [];
    this.sight=sight;
    const before=this.slots.length, many=Math.ceil(1.25*Math.PI*(sight/treeSpacing)**2)+2;
    this.add(Math.max(0,many-before));
    this.center.set(Infinity,Infinity);
    return this.slots.slice(before);
  }

  // The wind, the sun in the crowns, and how full they are at this distance.
  breathe(clock:number,camera:T.Vector3) {
    tellTime(clock);
    const full=!winter.cover.value;
    for(const {geometry,twigs} of this.models)geometry.instanceCount=geometry.getAttribute("center").count-(full ? Math.round(.62*twigs) : 0);
    let lit=false;
    for(const slot of this.slots){
      const {oak,canopy,leaves}=slot;
      if(!oak)continue;
      const lower=slot.placement.elements[13]-fallAway(oak.x,oak.z);
      if(slot.mesh.matrix.elements[13]!==lower && !slot.top){
        slot.mesh.matrix.elements[13]=slot.litter.mesh.matrix.elements[13]=lower;
        slot.mesh.matrixWorldNeedsUpdate=slot.litter.mesh.matrixWorldNeedsUpdate=true;
      }
      if(slot.top)canopy.wind.set(0,0,0,0);
      else leanInWind(canopy.wind,oak.x,oak.z,oak.turn,clock);
      if(!canopy.active)canopy.flex.value.copy(canopy.wind);
      leaves.thin(Math.hypot(oak.x-camera.x,camera.y-4,oak.z-camera.z));
      // One crown at a time is enough. The sun is in no hurry.
      if(!lit)lit=leaves.light();
    }
  }

  oakAt(x:number,z:number) {
    const key=keyOf(x,z);
    let oak=this.oaks.get(key);
    if(!oak)this.oaks.set(key,oak=new Oak(x,z,this.seed,this.varied,this.drySite));
    return oak;
  }

  // The nearest oaks are drawn. Crossing a boundary only changes a few.
  // Whatever of them hides the player or their ally from the camera opens.
  update(player:T.Vector3,ally=player){
    const [mine,theirs]=this.viewers;
    mine.copy(player).y+=1.05;
    theirs.copy(ally).y+=1.05;
    if(Math.hypot(player.x-this.center.x,player.z-this.center.y)<2)return;
    // In a new place all of them are in sight at once.
    const arrived=!Number.isFinite(this.center.x);
    this.center.set(player.x,player.z);
    const cx=Math.round(player.x/treeSpacing),cz=Math.round(player.z/treeSpacing);
    const near:{oak:Oak;distance:number}[]=[];
    const ring=Math.max(2,Math.ceil((this.sight+8)/treeSpacing));
    for(let z=cz-ring;z<=cz+ring;z++)for(let x=cx-ring;x<=cx+ring;x++){
      const oak=this.oakAt(x,z);
      near.push({oak,distance:(oak.position.x-player.x)**2+(oak.position.z-player.z)**2});
    }
    near.sort((a,b)=>a.distance-b.distance);
    const wanted=new Map(near.slice(0,this.slots.length).map(({oak})=>[keyOf(oak.column,oak.row),oak]));
    const spare=this.slots.filter(slot=>!wanted.delete(slot.key));
    for(const [key,oak] of wanted){
      const slot=spare.pop()!;
      this.plant(slot,key,oak);
      if(arrived)slot.leaves.light(true);
    }
  }

  private plant(slot:TreeSlot,key:string,oak:Oak) {
    const {mesh}=slot;
    slot.key=key; slot.oak=oak; slot.model=this.models[oak.model];
    mesh.position.copy(oak.position); mesh.rotation.y=oak.turn; mesh.scale.setScalar(oak.scale);
    slot.placement.copy(oak.matrix);
    slot.canopy.reset(this.shed.get(key) ?? 0);
    slot.leaves.wear(slot.model.foliage);
    this.heal(slot);
  }
  // Back to whole wood, as it was planted.
  private heal(slot:TreeSlot) {
    const {mesh,model}=slot;
    slot.release?.(); slot.release=undefined; slot.cut=undefined; slot.settled=false;
    slot.scars=slot.damage=0; slot.felledAt=NaN;
    mesh.geometry=model.geometry; mesh.material=model.material; slot.shadow=model.shadow;
    mesh.matrix.copy(slot.placement); mesh.matrixWorldNeedsUpdate=true;
    slot.leaves.cutAt();
    mesh.add(slot.leaves.mesh);
    const {mesh:litter}=slot.litter;
    litter.matrix.copy(slot.placement); litter.matrixWorldNeedsUpdate=true;
    litter.material.uniforms.standing.value=1;
    // The wind is always in it.
    this.flexible(slot);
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
    const before=this.shed.get(key) ?? 0, leaves=Math.min(count,slot.model.foliage.source.getAttribute("center").count-before);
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
    upper.uniforms.treeViewers=scarred.uniforms.treeViewers;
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
    crown.add(slot.leaves.mesh);
    slot.leaves.cutAt(cut.plane);
    slot.litter.mesh.material.uniforms.standing.value=0;
    const end=endGrain(cut);
    const grain=model.material.clone();
    grain.defines={...endGrainDefines}; grain.uniforms.treeFlex=slot.canopy.flex;
    grain.uniforms.treeViewers=model.material.uniforms.treeViewers;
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
        const {source}=slot.model.foliage;
        const onCrown=cut && cut.plane.distanceToPoint(v().fromBufferAttribute(source.getAttribute("center"),leaf))>=0;
        const piece=onCrown ? slot.top!.mesh : slot.mesh;
        this.leaves.detach(source,leaf,piece.matrix,slot.canopy);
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
