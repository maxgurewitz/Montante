import * as T from "three";
import { enemyAtlas } from "./enemyAtlases";
import type { Figure } from "./figures";
import { trouserSurface } from "./fittedAnatomy";
import { cuirassierCut, fixedLames, lamePivot, pauldron, seatLame, seatSkirt, shadeUnderPauldrons, skirt, slidingLame, slidingLames, swingPauldron } from "./cuirassierCut";
import { coarser, lineAt, Surface, torso } from "./heroSurface";
import { FurSpring } from "./fur";
import { humanFit } from "./humanFit";
import { gauntlet, panedSleeve } from "./panedSleeve";
import { bakedPair, type Splat } from "./splats";

const { lerp, smoothstep } = T.MathUtils;
const tau = Math.PI * 2;
// Matte black wool. The shader tells cloths and leathers apart by roughness.
const cloth = { m: 0, rough: .94, continuous: true };
const wool = 0x26201b, woolShade = 0x1c1814;
const calfskin = { m: 0, rough: .65, continuous: true };
const piping = { m: 0, rough: .72 };
const sole = { m: 0, rough: .86, continuous: true };
const brass = { m: .56, rough: .42 };
const welt = 0x472a1c;

// Keep the seat on the pelvis. Let the fullness below the fauld taper
// into the backs of the independently moving thighs.
function seat(s: Surface) {
  const panel = (u: number, v: number) => {
    const a = tau*u, rear = Math.max(0, -Math.cos(a));
    const tuck = rear*(.005*Math.sin(5*a+v*12)*v + .0018*Math.cos(11*a+v*5));
    // The top tucks up inside the steel skirt.
    const inside = .030*(1-smoothstep(v,.10,.42));
    const width = .186 + .011*Math.sin(v*3.9) - .064*v**4 - inside;
    const depth = .112 + .018*Math.sin(v*4.1) - .061*v**5 + tuck - 1.3*inside;
    return new T.Vector3(width*Math.sin(a), .060-.171*v, .012-depth*Math.cos(a));
  };
  s.sheet(panel, 54, 20, (u,v) => v>.84 ? woolShade : wool, cloth);
  s.seam(lineAt(v=>panel(.5,v),22),.0022,0x121115,piping);
  for (let i=0;i<18;i++) s.seam(lineAt(t=>panel(.504,(i+.6*t)/19),1),.001,0x34323a,piping);
}

function breeches(s: Surface, side: number) {
  const leg = (u: number, v: number) => {
    const a = tau*u, y = lerp(.020,-humanFit.thigh-.034,v);
    const rear = Math.max(0,-Math.cos(a));
    // Diagonal folds gather between the two existing leather keepers.
    // Leave the straps proud of the fabric at their anchor points.
    const pressure = Math.min(1,
      smoothstep(y,-.265,-.242)*(1-smoothstep(y,-.195,-.174)) +
      smoothstep(y,-.388,-.365)*(1-smoothstep(y,-.328,-.306)));
    const crease = Math.sin(30*v+3.6*Math.sin(a)+side*.45+1.6*Math.cos(4*a+v*7));
    const gather = lerp(.0015+.004*crease+.002*Math.sin(57*v+4*a),-.0012,pressure);
    // Loose behind the thigh, and drawn in at the top to turn under the skirt.
    const fullness=.007*rear*smoothstep(-y,.10,.22)*(1-pressure)-.022*smoothstep(y,-.15,-.01)
      -.009*smoothstep(-y,.33,.41);
    return trouserSurface(side,y,a,fullness+rear*gather*(.8+.2*Math.sin(5*a)));
  };
  s.sheet(leg,48,46,(u,v)=> v>.82 && Math.cos(u*tau)>.2 ? woolShade : wool,cloth);
  s.seam(lineAt(t=>leg(.365,t),38),.0014,0x121115,piping);
  fixedLames(s,side);
}

// Measurements are in the shin frame, down from the knee. The shaft
// follows the calf, collapses around the ankle and overlaps the heel cup.
function bootLeg(s: Surface, side: number) {
  const calf = new T.CatmullRomCurve3([
    new T.Vector3(.066,.070,.006), new T.Vector3(.069,.075,.011),
    new T.Vector3(.067,.074,.013), new T.Vector3(.061,.066,.010),
    new T.Vector3(.056,.061,.005), new T.Vector3(.054,.059,.001),
    new T.Vector3(.057,.066,-.003),
  ]);
  const shaft = (u: number, v: number, extra=0) => {
    const a=tau*u, c=Math.cos(a), sn=Math.sin(a);
    const shape=calf.getPoint(v);
    const rumple=smoothstep(v,.27,.67)*(1-smoothstep(v,.79,.96));
    const angle=34*v+2.1*sn+Math.sin(a*2+v*13)+side*.7;
    const fold=rumple*(.0021*Math.sin(angle)-.0009*Math.cos(2*angle)+.0014*Math.cos(17*v-3*a));
    const r=extra+fold;
    return new T.Vector3(side*(shape.x+r)*sn,-lerp(.096,humanFit.shin+.012,v),shape.z-(shape.y+r)*c);
  };
  // Cloth exposed between the bottom lame and the rolled boot top.
  s.sheet((u,v)=>{
    const a=tau*u, r=.060+.002*Math.cos(a*2+13*v)+.003*Math.sin(v*8);
    return new T.Vector3(side*r*Math.sin(a),.012-.158*v,-(r+.004)*Math.cos(a));
  },36,16,wool,cloth);
  s.sheet(shaft,44,50,(_u,v)=>v>.89 ? 0x5a3320 : 0x74452a,calfskin);
  // Lapped back seam and burnished edges.
  s.sheet((u,v)=>shaft(.49+u*.02,v,.0016),4,37,0x643a24,calfskin);
  for(const u of [.49,.51]) s.seam(lineAt(v=>shaft(u,v,.002),46),.0013,0x97684a,piping);

  // Fold-over cuff with a split and a pair of ties on the outer calf.
  const cuff=(u:number,v:number,extra=0)=>{
    const a=tau*(.264+.979*u);
    const notch=Math.pow(Math.abs(2*u-1),18);
    const y=.080-.010*Math.cos(a)+.004*Math.sin(a)+.012*notch+.020*Math.exp(-(((a-Math.PI)/.22)**2))*(1-v)
      +v*(.103-.024*notch+.007*Math.sin(2*a+.6));
    const r=.0795+.0015*Math.sin(3*a+side)+.003*(1-v)+extra;
    return new T.Vector3(side*Math.sin(a)*r,-y,.004-Math.cos(a)*(r+.005));
  };
  s.sheet(cuff,52,12,0x965327,calfskin);
  // A return lip fills the gap at the top when looking down into the boot.
  s.sheet((u,v)=>cuff(u,.16*v,-.033*v),52,5,0x5a331d,calfskin);
  for(const v of [0,1]){
    s.seam(lineAt(u=>cuff(u,v),64),.0028,0x4d291c,piping);
    s.seam(lineAt(u=>cuff(u,v,.0018),64),.0016,0xc48a55,piping);
  }
  for(const end of [0,1]){
    s.seam(lineAt(v=>cuff(end,v),10),.0026,welt,piping);
    s.stud(cuff(lerp(end,.5,.025),.25,.002),.004,0x96704d,brass);
    s.sheet((u,v)=>{
      const p=cuff(end,.27,.002);
      p.x+=side*(.008*Math.sin(4*v)+.006*v);
      p.y-=v*(end ? .087 : .069);
      p.z+=(u-.5)*.009+(end ? -1 : 1)*v*.011;
      return p;
    },3,10,0x7a4524,calfskin);
  }
  // Ankle strap follows the last fold and closes on the outside.
  const strap=(u:number,v:number)=>shaft(u,.872+.05*v+.018*Math.cos(tau*u),.004);
  s.sheet(strap,38,4,0x7d4a2b,calfskin);
  for(const v of [0,1]) s.seam(lineAt(u=>strap(u,v),42),.0016,welt,piping);
  for(const u of [.187,.252]) s.seam(lineAt(v=>strap(u,v),4),.002,0xa7895d,brass);
  for(const v of [0,1]) s.seam(lineAt(u=>strap(.187+.065*u,v),5),.002,0xa7895d,brass);
}

function ridingFoot(s:Surface,side:number) {
  // Width, instep height above the welt, and fore-aft position on the
  // measured last. The tapered toe turns up slightly clear of the soil.
  const last=new T.CatmullRomCurve3([
    new T.Vector3(0,.059,.077),new T.Vector3(.044,.119,.060),
    new T.Vector3(.056,.138,.025),new T.Vector3(.056,.147,-.015),
    new T.Vector3(.051,.122,-.058),new T.Vector3(.054,.085,-.096),
    new T.Vector3(.062,.061,-.135),new T.Vector3(.061,.051,-.172),
    new T.Vector3(.050,.046,-.207),new T.Vector3(.029,.036,-.231),
    new T.Vector3(0,.022,-.239),
  ]);
  const floor=-humanFit.ankleY;
  const bottom=(z:number)=>floor+.022*smoothstep(z,-.137,-.027)+.010*smoothstep(-z,.186,.239);
  const upper=(u:number,v:number)=>{
    const a=Math.PI*u, p=last.getPoint(v), raised=Math.max(0,Math.sin(a));
    const flex=Math.exp(-(((v-.54)/.12)**2));
    const crease=flex*.003*Math.sin(95*v+2.9*Math.cos(a)+side);
    return new T.Vector3(side*(p.x*Math.cos(a)*(1-.13*raised**3)-.006*v),
      bottom(p.z)+.013+(p.y+crease)*raised**.70,p.z);
  };
  s.sheet(upper,30,48,(_u,v)=>v>.78?0x70412a:0x673b27,calfskin);
  // Close the very ends of the last. The continuous upper and welt meet
  // along the toe and heel centre lines instead of leaving a slit.
  for(const t of [0,1]){
    s.seam(lineAt(v=>upper(.5*v,t),6),.0023,t ? 0x67412c : 0x563420,piping);
  }
  const edge=(u:number,sign:number)=>{
    const p=last.getPoint(u);
    return new T.Vector3(side*(sign*p.x*1.04-.006*u),bottom(p.z),p.z);
  };
  for(const u of [0,1]){
    const p=edge(u,1);
    s.seam([p.toArray(),p.add(new T.Vector3(0,.017,0)).toArray()],.0023,0x30211a,piping);
  }
  for(const sign of [-1,1]){
    s.sheet((u,v)=>{const p=edge(u,sign);p.y+=.016*v;return p;},42,4,0x30211a,sole);
    s.seam(lineAt(u=>{const p=edge(u,sign);p.y+=.015;return p;},45),.003,0x8c5e40,piping);
    s.seam(lineAt(u=>upper(sign>0?.052:.948,u*.28+.18),19),.0015,welt,piping);
  }
  s.sheet((u,v)=>edge(u,-1).lerp(edge(u,1),v),40,10,0x261b16,sole);
  // The heel sits flush with the forefoot, leaving the arch recessed.
  s.loft([[floor,.047,.046,0,.019],[floor+.006,.049,.049,0,.019],
    [floor+.026,.051,.051,0,.019]],0x35231c,piping,30,6,.54);
  s.sheet((u,v)=>new T.Vector3(.094*(u-.5),floor,.019+.089*(v-.5)),8,8,0x261b16,sole);
  s.seam(lineAt(u=>upper(u,.30+.09*Math.sin(Math.PI*u)),23),.002,0x86533a,piping);
}

// A plain belt over the lower edge of the cuirass, buckled beside the keel.
function waistBelt(s:Surface) {
  const leather=0x8a5029, edge=0x5b3219;
  const belt=(side:number,back:boolean,u:number,v:number,lift=0)=>{
    const p=cuirassierCut.half(side,back,u,.002+.074*v), grow=.0075+.002*Math.sin(Math.PI*v)+lift;
    const a=Math.PI*.5*u;
    p.x+=side*grow*Math.sin(a);p.z+=(back ? 1 : -1)*grow*Math.cos(a);
    return p;
  };
  for(const side of [-1,1]) for(const back of [false,true]){
    s.sheet((u,v)=>belt(side,back,u,v),28,5,leather,calfskin,.0012);
    for(const v of [0,1]){
      s.sheet((u,t)=>belt(side,back,u,v,-.008*t),28,2,edge,calfskin,.001);
      s.seam(lineAt(u=>belt(side,back,u,v),28),.0018,edge,piping);
    }
  }
  const front=(u:number,v:number,lift:number)=>belt(1,false,u,v,lift);
  // The free end passes through the buckle and a keeper beyond it.
  s.sheet((u,v)=>front(.12+.34*u,.08+.84*v,.0035),16,4,0x95592f,calfskin,.0012);
  s.sheet((u,v)=>front(.375+.03*u,1.16*v-.08,.0065),3,5,edge,calfskin,.0012);
  for(const u of [.16,.27]) s.seam(lineAt(v=>front(u,1.24*v-.12,.007),2),.0026,0xa7895d,brass);
  for(const v of [-.12,1.12]) s.seam(lineAt(u=>front(.16+.11*u,v,.007),2),.0026,0xa7895d,brass);
  s.seam(lineAt(u=>front(.16+.12*u,.5,.009),2),.0018,0xc2a572,brass);
  for(const u of [.31,.345]) s.stud(front(u,.5,.0045),.0016,0x2a1a10,piping);
}

const fittings=new Set([0x9c825b,0x85715a,0xa7895d,0xc2a572,0x96704d]);
function ridingPart(kind:string,side:number) {
  const s=new Surface();
  switch (kind) {
    case "hip": seat(s); break;
    case "thigh": breeches(s,side); break;
    case "shin": bootLeg(s,side); break;
    case "foot": ridingFoot(s,side); break;
    case "spine": torso(s,cuirassierCut); waistBelt(s); return shadeUnderPauldrons(blackened(s.items));
    case "arm": return panedSleeve(side);
    case "forearm": return gauntlet(side);
    default: return;
  }
  return blackened(s.items);
}
// Oil-blackened plate. The rivets and buckles keep their brass.
// Brown-black, to hold its own against the blue of the sky.
const oiled=new T.Color(.60,.47,.33);
function blackened(items:Splat[]) {
  const steel=new T.Color();
  return items.map(item => item.m && item.p && !fittings.has(Number(item.c))
    ? {...item,m:.62*item.m,c:steel.set(item.c).multiply(oiled).getHex()} : item);
}

// A surface and the reduced one that stands in for it from farther away.
function each(mesh:T.Mesh,change:(part:T.Mesh)=>void) {
  mesh.traverse(part=>{if(part instanceof T.Mesh)change(part);});
}
// Both fighters share the shapes, and each has materials of their own.
const shapes=new Map<string,T.Mesh>(), distantShare=.58;
function cut(name:string,samples:()=>Splat[]|undefined) {
  let shape=shapes.get(name);
  if(!shape){
    shape=bakedPair("outfit/"+name,samples,()=>coarser(distantShare,()=>samples()!));
    if(!shape)return;
    shapes.set(name,shape);
  }
  const mesh=shape.clone(), source=shape.material as T.ShaderMaterial, material=source.clone();
  Object.assign(material.defines,{RIDING_OUTFIT:1,BAKED_FIGHTER:1});
  material.uniforms={...source.uniforms,ridingAtlas:enemyAtlas("./tailor-materials.webp")};
  each(mesh,part=>{part.material=material;});
  return mesh;
}

// What a fighter wears. The rig, the bone sockets and the foot IK stay as they
// are. Each surface takes the place of the plain one on its bone, so whatever
// stains, wounds or covers that bone finds it there.
export class RidingOutfit {
  // Loose sleeves trail a little behind the elbows.
  private readonly drift:FurSpring[]=[];
  // The left and the right armband, and how far each draws its sleeve in.
  private readonly cinches:{amount:T.IUniform<number>;band?:T.Object3D}[]=[{amount:{value:0}},{amount:{value:0}}];
  // Steel with a motion of its own hangs beside the part that it belongs to.
  readonly plates:T.Mesh[]=[];
  // Sets the skirt, then the lames that slide between it and the legs.
  private readonly hips:(()=>void)[]=[];
  // Each shoulder plate stays by the collar and lifts along with its arm.
  private readonly caps:{plate:T.Mesh;swing:T.Vector3;arm:T.Quaternion}[]=[];
  constructor(hero:Figure) {
    for(const {node} of hero.bones) {
      const [kind,side]=node.name.split("-");
      const riding=cut(node.name,()=>ridingPart(kind,side==="left" ? -1 : 1));
      if(!riding)continue;
      const material=riding.material as T.ShaderMaterial;
      if(riding.geometry.hasAttribute("parentBind")){
        material.defines.PARENT_HINGE=1;
        material.uniforms.garmentTurn={value:node.quaternion};
      }
      if(kind==="spine")for(const at of [-1,1]){
        const plate=this.plate(node,"pauldron"+at,()=>pauldron(at));
        const steel=plate.material as T.ShaderMaterial,swing=new T.Vector3();
        steel.defines.PAULDRON=1;
        steel.uniforms.shoulderSwing={value:swing};
        // A raised plate leaves the bounds of the resting one.
        each(plate,part=>{part.frustumCulled=false;});
        this.caps.push({plate,swing,arm:hero.arms[at<0 ? 0 : 1].node.quaternion});
      }
      if(kind==="hip"){
        const named=(name:string)=>hero.bones.find(b=>b.node.name===name)!.node;
        const spine=named("spine"),ring=this.plate(node,"skirt",skirt);
        this.hips.push(()=>seatSkirt(spine,ring));
        for(const at of [-1,1])for(const index of slidingLames.keys()){
          const thigh=named(at<0 ? "thigh-left" : "thigh-right"),lame=this.plate(node,`lame${at}/${index}`,()=>slidingLame(at,index)),pivot=lamePivot(at,index);
          this.hips.push(()=>seatLame(index,pivot,ring,thigh,lame));
        }
      }
      if(kind==="arm" || kind==="forearm")this.sleeve(hero,node,riding);
      this.put(node,riding);
      hero.injuries?.cover(node);
    }
  }
  // Share the live grip with the hand that these replace.
  private sleeve(hero:Figure,node:T.Object3D,riding:T.Mesh) {
    const [kind,side]=node.name.split("-"), material=riding.material as T.ShaderMaterial;
    const lower=hero.forearms[side==="left" ? 0 : 1];
    const grip=(lower.node.children[0] as T.Mesh<T.BufferGeometry,T.ShaderMaterial>).material.uniforms;
    for(const name of ["gripTurn","gripRoll","gripCenter"])material.uniforms[name]=grip[name];
    if(kind==="forearm"){
      material.defines.FOREARM_SKIN=1;
      for(const name of ["garmentTurn","elbowRest"])material.uniforms[name]=grip[name];
    }else{
      material.defines.PANED_SLEEVE=1;
      material.uniforms.garmentTurn={value:node.quaternion};
      material.uniforms.elbowTurn={value:lower.node.quaternion};
      material.uniforms.furLag={value:new T.Vector3()};
      material.uniforms.cinch=this.cinches[side==="left" ? 0 : 1].amount;
      // The bent sleeve leaves the bounds of the straight one.
      each(riding,part=>{part.frustumCulled=false;});
      this.drift.push(new FurSpring(riding,new T.Vector3(0,-humanFit.upperArm,0),19));
    }
  }
  private put(node:T.Object3D,mesh:T.Mesh) {
    const [plain]=node.children;
    node.add(mesh);
    node.children.splice(node.children.indexOf(mesh),1);
    node.children[0]=mesh;
    plain.parent=null;
  }
  private plate(node:T.Object3D,name:string,samples:()=>Splat[]) {
    const mesh=cut(name,()=>blackened(samples()))!;
    node.add(mesh);
    this.plates.push(mesh);
    return mesh;
  }
  gird(bands:readonly T.Object3D[]) { bands.forEach((band,i)=>{this.cinches[i].band=band;}); }
  update(time:number) {
    // The puff gives way as the band slides home.
    for(const {amount,band} of this.cinches)amount.value=band?.visible ? 1-smoothstep(band.position.length(),0,.13) : 0;
    for(const {swing,arm} of this.caps)swingPauldron(arm,swing);
    for(const seat of this.hips)seat();
    for(const spring of this.drift)spring.update(time);
  }
}
