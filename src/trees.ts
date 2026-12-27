import { bakedBytes, treeSeeds } from "./lightingBake";
import { openingLayout, referenceSeed } from "./worldSeed";
import * as T from "three";
import type { Blow } from "./sever";
import { BladeVolume } from "./swordHitbox";
import { CanopyMotion, FallingLeaves, numberLeaves } from "./treeCanopy";
import { breakTrunk, endGrain, poseFallenTree, stumpSection, trunkContact, WoodChips, type Fracture, type Gouge, type TrunkRing } from "./treeBreak";
import { dressTree } from "./treeSurface";
import { cloud, splatGeometry, type Splat } from "./splats";
import { packPoint, type TreeCut } from "./wire";

const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const up=v(0,1,0), tau=Math.PI*2;
const polar=(a:number,r:number,y:number)=>v(Math.cos(a)*r,y,Math.sin(a)*r);
function seeded(seed:number) {
  return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
}

export function growTree(seed:number, viewer:T.Vector3) {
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
      shadow.push(splat(at,len*.15,len*.20,.06,bark,new T.Quaternion().setFromUnitVectors(up,d.clone().normalize())));
    }
  }

  const lean=between(.52,.95), twist=between(-.7,.7), bend=between(-.38,.38);
  const spine=limb([v(0,-.10,0),v(-.025,.48,.02),v(.04,1.27,-.03),v(-.16,2.14,.10),
    v(-.42,2.89,.19),v(-.34,3.59,bend),v(.06,4.19,bend-.12),v(lean,4.94,.09),v(lean+.22,5.91,.17)],.35,.032,true);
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
  for(let i=0;i<15;i++){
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
  const mesh=cloud([...wood,...numberLeaves(leaves,rand)]);
  const surface=new Float32Array(4*(wood.length+leaves.length));
  wood.forEach((patch,i)=>{ const uv=barkUV.get(patch); if(uv) surface.set(uv,4*i); });
  for(let i=wood.length;i<wood.length+leaves.length;i++) surface[4*i+3]=-1;
  mesh.geometry.setAttribute("treeSurface",new T.InstancedBufferAttribute(surface,4));
  const order=new Float32Array(wood.length+leaves.length);
  for(let i=0;i<leaves.length;i++)order[wood.length+i]=i+1;
  mesh.geometry.setAttribute("leafOrder",new T.InstancedBufferAttribute(order,1));
  const mat=mesh.material as T.ShaderMaterial;
  dressTree(mat);
  mat.defines.TREE_SIGHTLINE=1;
  mat.uniforms.treeViewer={value:viewer};
  const rings: TrunkRing[] = [];
  for (let i=0; i<=80; i++) {
    const t=i/80, center=spine.getPointAt(t);
    if (center.y < .26) continue;
    rings.push({center, radius:(.035+.315*(1-t)**.76)*(1+.45*Math.exp(-t*15))*1.04});
  }
  return {geometry:mesh.geometry,material:mat,shadow:splatGeometry(shadow), shadowSamples:shadow, rings, leafStart:wood.length, leafCount:leaves.length};
}

export const struckTreeDefines = { TREE_FLEX:1, TREE_SHED:1, TREE_GOUGES:1, CUT_SECTION:1 };
export const endGrainDefines = { TREE_SIGHTLINE:1, TREE_FLEX:1 };

type Model = ReturnType<typeof growTree>;
type TreeDamage = { damage: number; marks: Gouge[]; shed: number; cut?: Fracture };
type Timber = { mesh: T.Mesh; shadow: T.BufferGeometry };
export type TreeSlot = Timber & {
  key: string; model: Model; top?: Timber; placement: T.Matrix4; canopy: CanopyMotion;
  release?: () => void; settled: boolean;
};
const spacing=24;
export class TreeField {
  readonly slots:TreeSlot[]=[];
  private readonly viewer=v();
  private readonly models;
  private readonly damage = new Map<string, TreeDamage>();
  private readonly struck = new Set<string>();
  // Cuts by a partner to trees outside this player's window.
  private readonly distant: TreeCut[] = [];
  onScar?: (cut:TreeCut)=>void;
  private readonly chips: WoodChips;
  private readonly leaves: FallingLeaves;
  private time = 0;
  private cellX=Infinity;
  private cellZ=Infinity;
  private openingOak=openingLayout(referenceSeed).oak;
  private placementSeed=0x97ab343;
  drySite?: (position:T.Vector3)=>void;
  constructor(private readonly scene:T.Scene,private readonly floor:number){
    this.models=treeSeeds.map(seed=>{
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
      this.slots.push({mesh,model,shadow:model.shadow,key:"",placement:new T.Matrix4(),canopy:new CanopyMotion(),settled:false});
    }
  }

  get particleMeshes() { return [this.chips.mesh,this.leaves.mesh]; }

  update(player:T.Vector3){
    this.viewer.copy(player).y+=1.05;
    const cx=Math.round(player.x/spacing),cz=Math.round(player.z/spacing);
    if(cx===this.cellX && cz===this.cellZ)return;
    this.cellX=cx;this.cellZ=cz;
    for(let z=cz-1;z<=cz+1;z++)for(let x=cx-1;x<=cx+1;x++){
      // Congruent cells reuse a slot; crossing one edge only changes three trees.
      const wrap=(n:number)=>((n+1)%3+3)%3;
      const slot=this.slots[wrap(x)+3*wrap(z)], mesh=slot.mesh, key=x+","+z;
      if(slot.key===key)continue;
      slot.release?.(); slot.release=undefined; slot.key=key; slot.settled=false;
      const rand=seeded(Math.imul(x,73856093)^Math.imul(z,19349663)^this.placementSeed);
      rand(); const model=this.models[Math.floor(rand()*this.models.length)];
      slot.model=model; mesh.geometry=model.geometry;mesh.material=model.material;slot.shadow=model.shadow;
      const start=x===0 && z===0;
      const offX=(rand()-.5)*spacing*.55,offZ=(rand()-.5)*spacing*.55;
      mesh.position.set(start?this.openingOak.x:x*spacing+offX,this.floor,start?this.openingOak.z:z*spacing+offZ);
      this.drySite?.(mesh.position);
      mesh.rotation.y=rand()*tau;
      mesh.scale.setScalar(start?this.openingOak.scale:.76+.39*rand());
      mesh.updateMatrix();
      slot.placement.copy(mesh.matrix);
      const saved=this.damage.get(key);
      slot.canopy.reset(saved?.shed ?? 0);
      if(saved)this.showDamage(slot,saved);
      for(let i=0;i<this.distant.length;i++)if(this.distant[i].tree===key)this.scar(this.distant.splice(i--,1)[0],true);
    }
  }

  // Repeat a cut that someone else made. An old one has already come to rest.
  scar(cut:TreeCut,settled=false) {
    const slot=this.slots.find(slot=>slot.key===cut.tree);
    if(!slot){this.distant.push(cut);return;}
    const ring=slot.model.rings[cut.ring];
    if(slot.top || !ring)return;
    const point=v().fromArray(cut.at), travel=v().fromArray(cut.travel);
    const world=point.clone().applyMatrix4(slot.mesh.matrix);
    const blow:Blow={point:world,travel,speed:cut.speed,edgeFraction:.5,edgeSide:1,sweep:[],
      plane:new T.Plane().setFromNormalAndCoplanarPoint(v().fromArray(cut.normal).transformDirection(slot.mesh.matrix),world)};
    return {point:world,felled:this.bite(slot,{point,ring},v().fromArray(cut.normal),cut.damage,blow,settled)};
  }

  beginCut() { this.struck.clear(); }

  private readonly localBlade = new BladeVolume();
  strike(a:T.Triangle, b:T.Triangle, damage:number, makeBlow:(point:T.Vector3)=>Blow,
    withinReach:(p:T.Vector3)=>boolean, onCut?:(point:T.Vector3, felled:boolean)=>void, volume?:BladeVolume) {
    let result: "cut" | "felled" | undefined;
    const bounds=(volume?.bounds.clone() ?? new T.Box3().setFromPoints([a.a,a.b,a.c,b.c])).expandByScalar(.8);
    for(const slot of this.slots){
      const {mesh, key, model}=slot;
      if(slot.top || this.struck.has(key))continue;
      const p=mesh.position;
      if(p.x<bounds.min.x || p.x>bounds.max.x || p.z<bounds.min.z || p.z>bounds.max.z)continue;
      const inverse=mesh.matrix.clone().invert();
      const local=(tri:T.Triangle)=>new T.Triangle(tri.a.clone().applyMatrix4(inverse),
        tri.b.clone().applyMatrix4(inverse),tri.c.clone().applyMatrix4(inverse));
      const scratch=v();
      const localVolume=volume && this.localBlade.mapFrom(volume,p=>scratch.copy(p).applyMatrix4(inverse));
      const hit=trunkContact(model.rings,local(a),local(b),localVolume);
      if(!hit)continue;
      const point=hit.point.clone().applyMatrix4(mesh.matrix);
      if(!withinReach(point))continue;
      const blow=makeBlow(point);
      const normal=blow.plane.normal.clone().transformDirection(inverse);
      if(normal.lengthSq()<.01)normal.copy(up);
      this.struck.add(key);
      this.onScar?.({tree:key,ring:model.rings.indexOf(hit.ring),at:packPoint(hit.point),normal:packPoint(normal),
        travel:packPoint(blow.travel),speed:blow.speed,damage});
      const felled=this.bite(slot,hit,normal,damage,blow);
      onCut?.(point, felled);
      if(felled)result="felled"; else result??="cut";
    }
    return result;
  }

  private bite(slot:TreeSlot,hit:{point:T.Vector3;ring:TrunkRing},normal:T.Vector3,damage:number,blow:Blow,settled=false) {
    const {mesh,key,model}=slot, inverse=mesh.matrix.clone().invert();
    const mark={point:hit.point,normal,size:.32+.10*Math.min(2,damage)};
    const state:TreeDamage=this.damage.get(key) ?? {damage:0,marks:[],shed:0};
    state.damage+=T.MathUtils.clamp(damage,1,1.65);
    state.marks.push(mark);
    this.damage.set(key,state);
    if(state.damage>=3){
      state.cut=breakTrunk(hit.ring,mark,blow.travel.clone().transformDirection(inverse),this.time-(settled ? 60 : 0),blow.speed,
        model.rings[model.rings.length-1].center);
    }
    const outward=hit.point.clone().sub(hit.ring.center);outward.y=0;
    if(!settled)this.chips.burst(blow,outward.transformDirection(mesh.matrix),!!state.cut);
    this.showDamage(slot,state);
    const push=blow.travel.clone().transformDirection(inverse);
    push.y=0;
    if(push.lengthSq()<.04) {push.subVectors(hit.ring.center,hit.point); push.y=0;}
    const strength=.50+.24*Math.min(damage,2)+.20*Math.min(1,blow.speed/15)+(state.cut ? .30 : 0);
    if(!settled)this.shake(slot,state,push.normalize(),strength,state.cut?54:Math.round(22+6*strength));
    return !!state.cut;
  }

  private shake(slot:TreeSlot,state:TreeDamage,local:T.Vector3,strength:number,count:number) {
    const leaves=Math.min(count,slot.model.leafCount-state.shed);
    state.shed+=leaves;
    slot.canopy.hit(this.time,local,strength,leaves);
  }

  bump(slot:TreeSlot,normal:T.Vector2,inwardSpeed:number) {
    if(inwardSpeed<1.2 || slot.top)return;
    let state=this.damage.get(slot.key);
    if(!state){
      state={damage:0,marks:[],shed:0};
      this.damage.set(slot.key,state);this.showDamage(slot,state);
    }
    const local=v(-normal.x,0,-normal.y).transformDirection(slot.placement.clone().invert());
    const strength=.10+.31*T.MathUtils.clamp(inwardSpeed/7.5,0,1);
    this.shake(slot,state,local,strength,Math.round(3+strength*16));
  }

  private showDamage(slot:TreeSlot,state:TreeDamage){
    const {mesh,model}=slot;
    let scarred=mesh.material as T.ShaderMaterial;
    if(scarred===model.material){
      scarred=model.material.clone();
      scarred.uniforms={...model.material.uniforms,treeFlex:slot.canopy.flex,releasedLeaves:slot.canopy.released,
        cutPlane:{value:new T.Vector4(0,0,0,1)},
        woodCuts:{value:Array.from({length:3},()=>new T.Vector4(0,0,0,-1))},
        woodNormals:{value:Array.from({length:3},()=>up.clone())}};
      Object.assign(scarred.defines,struckTreeDefines);
      mesh.material=scarred;
      slot.release=()=>scarred.dispose();
    }
    state.marks.forEach((mark,i)=>{
      scarred.uniforms.woodCuts.value[i].set(mark.point.x,mark.point.y,mark.point.z,mark.size);
      scarred.uniforms.woodNormals.value[i].copy(mark.normal);
    });
    const cut=state.cut;
    if(!cut)return;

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
    const d=(p:Splat)=>cut.plane.normal.x*p.p[0]+cut.plane.normal.y*p.p[1]+cut.plane.normal.z*p.p[2]+cut.plane.constant;
    // The low trunk loses its overhead canopy. The moving crown retains its local bake.
    delete scarred.defines.TREE_TRANSFER;
    scarred.needsUpdate=true;
    const stump=stumpSection(model.geometry,cut.plane);
    mesh.geometry=stump;
    const lowerShadow=splatGeometry(model.shadowSamples.filter(p=>d(p)<0));
    const upperShadow=splatGeometry(model.shadowSamples.filter(p=>d(p)>=0));
    slot.shadow=lowerShadow;
    const crown=new T.Mesh(model.geometry,upper);
    crown.name="Fallen crown"; crown.matrixAutoUpdate=false; this.scene.add(crown);
    slot.top={mesh:crown,shadow:upperShadow};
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
    slot.settled=poseFallenTree(cut,this.time-cut.time,lower.matrix,crown.matrix);
    for(const piece of [lower,crown]){
      piece.matrix.premultiply(slot.placement);
      piece.matrixWorldNeedsUpdate=true;
    }
  }

  tick(dt:number){
    this.time+=dt;this.chips.update(dt);
    for(const slot of this.slots){
      if(!slot.top && !slot.canopy.active)continue;
      const cut=this.damage.get(slot.key)?.cut;
      if(cut && !slot.settled)this.poseFall(slot,cut);
      if(slot.canopy.active)slot.canopy.update(this.time,leaf=>{
        const index=slot.model.leafStart+leaf, geom=slot.model.geometry;
        const onCrown=cut && cut.plane.distanceToPoint(v().fromBufferAttribute(geom.getAttribute("center"),index))>=0;
        const piece=onCrown ? slot.top!.mesh : slot.mesh;
        this.leaves.detach(geom,index,piece.matrix,slot.canopy);
      });
    }
    this.leaves.update(dt);
  }

  reset(seed=referenceSeed,varyOpening=true){
    this.openingOak=openingLayout(varyOpening ? seed : referenceSeed).oak;
    // Vary placement and choice among the baked oak models, never their geometry.
    this.placementSeed=0x97ab343 ^ referenceSeed ^ seed;
    this.time=0;this.damage.clear();this.distant.length=0;this.beginCut();this.chips.reset();this.leaves.reset();
    this.cellX=Infinity;
    for(const slot of this.slots){slot.key="";slot.canopy.reset(0);slot.release?.();slot.release=undefined;}
  }

  private readonly shotRay = new T.Ray();
  private readonly shotSphere = new T.Sphere();
  private readonly shotLocal = new T.Matrix4();
  private readonly shotEnd = v();
  private readonly shotContact = v();

  projectileContact(from:T.Vector3,to:T.Vector3,radius:number) {
    let earliest=Infinity;
    const ray=this.shotRay, sphere=this.shotSphere;
    for (const {key,top,mesh,model,placement} of this.slots) {
      if (!key || top) continue;
      const margin=2*mesh.scale.x+radius;
      if (mesh.position.x<Math.min(from.x,to.x)-margin || mesh.position.x>Math.max(from.x,to.x)+margin ||
          mesh.position.z<Math.min(from.z,to.z)-margin || mesh.position.z>Math.max(from.z,to.z)+margin) continue;
      this.shotLocal.copy(placement).invert();
      ray.origin.copy(from).applyMatrix4(this.shotLocal);
      this.shotEnd.copy(to).applyMatrix4(this.shotLocal);
      ray.direction.subVectors(this.shotEnd,ray.origin);
      const length=ray.direction.length();
      if (!length) continue;
      ray.direction.multiplyScalar(1/length);
      for (const ring of model.rings) {
        sphere.center.copy(ring.center);
        sphere.radius=ring.radius+radius/mesh.scale.x;
        if (sphere.containsPoint(ray.origin)) return 0;
        if (ray.intersectSphere(sphere,this.shotContact)) {
          const t=ray.origin.distanceTo(this.shotContact)/length;
          if (t<=1 && t<earliest) earliest=t;
        }
      }
    }
    return earliest;
  }

  firstImpact(position:T.Vector3,dx:number,dz:number,bodyRadius:number){
    const span=dx*dx+dz*dz;
    if(span<1e-14)return;
    let earliest=Infinity,nx=0,nz=0,contactRadius=0;
    let struck:TreeSlot|undefined;
    for(const slot of this.slots){
      const {key,mesh,top}=slot;
      if(!key || top)continue;
      const x=position.x-mesh.position.x,z=position.z-mesh.position.z;
      const inward=-(x*dx+z*dz),radius=bodyRadius+.34*mesh.scale.x;
      if(inward<=0)continue;
      const gap=x*x+z*z-radius*radius,disc=inward*inward-span*gap;
      if(disc<=0)continue;
      const t=Math.max(0,gap/(inward+Math.sqrt(disc)));
      if(t>1 || t>=earliest)continue;
      earliest=t; nx=x+t*dx; nz=z+t*dz; contactRadius=radius; struck=slot;
    }
    if(struck)return {fraction:earliest,normal:new T.Vector2(nx,nz).normalize(),radius:contactRadius,slot:struck};
  }
  slide(position:T.Vector3,bodyRadius:number){
    for(const {key,mesh,top} of this.slots){
      if(!key || top)continue;
      const dx=position.x-mesh.position.x,dz=position.z-mesh.position.z;
      const limit=bodyRadius+.34*mesh.scale.x,dist=Math.hypot(dx,dz);
      if(dist<limit){
        position.x=mesh.position.x+(dist>1e-6?dx/dist:1)*limit;
        position.z=mesh.position.z+(dist>1e-6?dz/dist:0)*limit;
      }
    }
  }
}
