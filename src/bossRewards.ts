import { chance } from "./chance";
import { rewardWords } from "./fairyScript";
import * as T from "three";
import { keeperCabinZ, keeperTravel, LiftKeeper, moccasin } from "./rewardModels";
import { berserkerArmband, buildSwordPoint, galeGlove } from "./heroSurface";
import { graftSections, pointCenter, swordPoint } from "./greatsword";
import { cloud } from "./splats";
import { displayAmethyst } from "./swordAmethyst";
import { pistolOnCloth } from "./wheellockModel";
import { displayCinderBombs } from "./cinderBombs";
import { foldedFeatherCloak } from "./featherCloak";
import { KeeperLift, liftRadius, liftRoof } from "./keeperLift";
import { RewardLamp, rewardLampUniforms } from "./rewardLamp";
import { groundY } from "./world";
import { clothWidth, clothLength, clothZ, clothCenterZ } from "./rewardCanvas";

function displayBoots(){
  const pair=new T.Group();
  for(const side of [-1,1]){
    const shoe=moccasin(side);shoe.position.set(-side*.086,0,side*.026);shoe.rotation.y=Math.PI+side*.12;
    pair.add(shoe);
  }
  return pair;
}
function displaySwordPoint(){
  const group=new T.Group(), point=cloud(buildSwordPoint());
  (point.material as T.ShaderMaterial).defines.GRAFTED_POINT=1;
  point.rotation.x=-Math.PI/2;
  point.position.z=pointCenter;
  group.add(point);
  return group;
}
function displayGaleGloves(){
  const pair=new T.Group();
  for(const side of [-1,1]){
    const glove=cloud(galeGlove(side));
    glove.rotation.order="YXZ";
    glove.rotation.set(Math.PI/2,side*.22,0);
    glove.position.set(side*.105,.022,.23);
    pair.add(glove);
  }
  return pair;
}
function displayBerserkerArmbands(){
  const pair=new T.Group();
  for(const side of [-1,1]){
    const band=cloud(berserkerArmband(side));
    band.rotation.y=side*.38;
    band.position.set(side*.115,.134,side*.024);
    pair.add(band);
  }
  return pair;
}
// The fairy uses this copy for both inspection and pickup. Describe the effect in words, without stats or counts.
export const rewards=[
  {id:"feathered-moccasins", ...rewardWords["feathered-moccasins"], model:displayBoots, footprint:[.52,.44]},
  {id:"feather-cloak", ...rewardWords["feather-cloak"], model:foldedFeatherCloak, footprint:[.84,.88]},
  {id:"sanguine-amethyst", ...rewardWords["sanguine-amethyst"], model:displayAmethyst, footprint:[.25,.28]},
  {id:"gale-gloves", ...rewardWords["gale-gloves"], model:displayGaleGloves, footprint:[.53,.48]},
  {id:"wheellock", ...rewardWords.wheellock, model:pistolOnCloth, footprint:[.68,.21]},
  {id:"cinder-bombs", ...rewardWords["cinder-bombs"], model:displayCinderBombs, footprint:[.35,.33]},
  {id:"berserker-armbands", ...rewardWords["berserker-armbands"], model:displayBerserkerArmbands, footprint:[.49,.28]},
  {id:"grafted-point", ...rewardWords["grafted-point"], model:displaySwordPoint,
    footprint:[2*graftSections[0][1]+.06,swordPoint.tip-swordPoint.socket]},
] as const;
export type RewardId=typeof rewards[number]["id"];
const pausedOffers:ReadonlySet<RewardId>=new Set(["berserker-armbands"]);
export type RewardSlot={id:RewardId;mark:T.Vector3;offset:number;model:T.Group;shadow:T.Mesh;inHand:boolean;reveal:(edge:number,offset:number)=>void};
export function drawRewards(owned:ReadonlySet<RewardId>, guaranteed?:RewardId){
  const remaining=rewards.filter(item=>!owned.has(item.id) && !pausedOffers.has(item.id));
  for(let i=remaining.length-1;i>0;i--){
    const j=Math.floor(chance()*(i+1));[remaining[i],remaining[j]]=[remaining[j],remaining[i]];
  }
  const offer=remaining.slice(0,3);
  const requested=guaranteed && remaining.find(item=>item.id===guaranteed);
  if(requested && !offer.includes(requested))offer[Math.floor(chance()*offer.length)]=requested;
  return offer;
}
const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const ease=(t:number,a:number,b:number)=>T.MathUtils.smootherstep(t,a,b);
const tau=2*Math.PI;
const hatchZ=-1.53;
const nearEdgeZ=clothZ+clothLength;
const openingCanvasGap=1.75;
export const openingDistance=nearEdgeZ+openingCanvasGap;
export const openingLiftDistance=openingDistance-hatchZ;
const liftStartsAt=.32, liftRattle=.018;
// Allow a beat to find the undisturbed ground. A late music download must
// never leave the lift waiting underground.
const victoryHold=1.8, maxVictoryHold=3.5;
// Reach into the coat as the last crawl settles, draw the roll through the
// opening, then swing it down to the ground and push it open.
const unpacking={reach:4.80,grip:5.36,drawn:6.10,placed:7.00,open:8.31,present:8.16,presented:8.71};
const packing={grip:.55,rolled:1.83,tuck:2.82,stowed:3.48,back:3.57,
  inside:5.50,close:5.58,shut:6.34,descend:6.40,buried:8.40};
const offerReadyAt=8.53, emptyRetreatAt=9.82, reminderDelay=30;
export type RewardCue="winch"|"latch"|"canvas"|"canvasPlace"|"canvasStow"|"bell"|"door";
type Noise=(cue:RewardCue,at:T.Vector3,down:boolean)=>void;

function rewardSpill(contact:T.Texture, glow:T.IUniform<number>, contactScale:T.Vector2){
  // Add light over the cloth and darken the smaller contact shadow in one draw.
  return new T.ShaderMaterial({
    transparent:true,depthWrite:false,premultipliedAlpha:true,
    uniforms:{contact:{value:contact},contactScale:{value:contactScale},offerGlow:glow},
    vertexShader:`varying vec2 clothUV;
      void main(){clothUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform sampler2D contact;
      uniform vec2 contactScale;
      uniform float offerGlow;
      varying vec2 clothUV;
      void main(){
        vec2 p=clothUV-.5;
        vec4 shade=texture2D(contact,.5+p*contactScale);
        float r2=4.*dot(p,p);
        float halo=exp(-2.4*r2)*(1.-smoothstep(.55,1.,r2));
        gl_FragColor=vec4(shade.rgb*shade.a+vec3(.14*offerGlow*halo),shade.a);
      }`,
  });
}

function canvasReveal(model:T.Group, shadow:T.Mesh<T.PlaneGeometry>, lamp:RewardLamp, glow:T.IUniform<number>) {
  // Before parenting to the encounter, these matrices map each shoe to canvas
  // coordinates. Keep the splats on the exposed side of the roller's axle.
  model.updateMatrixWorld(true);
  const cuts:{plane:T.Vector4;originX:number}[]=[];
  model.traverse(part=>{
    if (!(part instanceof T.Mesh) || !(part.material instanceof T.ShaderMaterial)) return;
    const m=part.matrixWorld.elements;
    const plane=new T.Vector4(-m[0],-m[4],-m[8],0);
    part.material.defines.CUT_SECTION=1;
    part.material.defines.REWARD_LAMP=1;
    part.material.defines.OFFER_GLOW=1;
    part.material.uniforms.offerGlow=glow;
    Object.assign(part.material.uniforms,lamp.uniforms);
    part.material.uniforms.cutPlane={value:plane};
    cuts.push({plane,originX:m[12]});
  });
  const width=shadow.geometry.parameters.width, left=shadow.position.x-width/2;
  const uv=shadow.geometry.getAttribute("uv");
  return (roller:number,offset:number)=>{
    const edge=roller-offset;
    for (const {plane,originX} of cuts) plane.w=edge-originX;
    // Crop the contact shadow along the same edge, preserving its footprint.
    const exposed=T.MathUtils.clamp((edge-left)/width,0,1);
    if (shadow.scale.x===exposed) return;
    shadow.scale.x=exposed;
    shadow.position.x=offset+left+width*exposed/2;
    uv.setX(1,exposed);uv.setX(3,exposed);uv.needsUpdate=true;
  };
}

function clothTexture(){
  const canvas=document.createElement("canvas");canvas.width=384;canvas.height=320;
  const c=canvas.getContext("2d")!,w=canvas.width,h=canvas.height;
  c.fillStyle="#696253";c.fillRect(0,0,w,h);
  let seed=10711;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  for(let i=0;i<13000;i++){
    c.fillStyle=rand()>.47?"rgba(215,200,158,.20)":"rgba(31,33,30,.26)";
    c.fillRect(rand()*w,rand()*h,rand()*3+.4,rand()*1.3+.4);
  }
  for(let i=0;i<w;i+=3){c.fillStyle=i%2?"#473f322b":"#d4c6a72b";c.fillRect(i,0,1,h);}
  for(let i=0;i<h;i+=3){c.fillStyle="#29262330";c.fillRect(0,i,w,1);}
  for(const [n,col,line] of [[9,"#534c3e",5],[14,"#bda979",2],[22,"#a48c60",2]] as const){
    c.strokeStyle=col;c.lineWidth=line;c.strokeRect(n,n,w-2*n,h-2*n);
  }
  c.setLineDash([5,3]);c.strokeStyle="#c1b693";c.lineWidth=1;c.strokeRect(6,6,w-12,h-12);c.setLineDash([]);
  for(const [x,y] of [[30,30],[w-30,30],[30,h-30],[w-30,h-30]]){
    c.save();c.translate(x,y);c.rotate(Math.PI/4);c.strokeStyle="#ab925e";c.strokeRect(-5,-5,10,10);c.restore();
  }
  const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;return tex;
}

function earthTexture(){
  const canvas=document.createElement("canvas");canvas.width=canvas.height=192;
  const c=canvas.getContext("2d")!,im=c.createImageData(192,192);let seed=14;
  for(let i=0;i<192*192;i++){
    seed=Math.imul(seed,1664525)+1013904223|0;
    const x=i%192,y=Math.floor(i/192),grain=((seed>>>0)/4294967296-.5)*30+5*Math.sin(x*.11+Math.sin(y*.07)*3)+6*Math.cos(y*.13+x*.03);
    im.data.set([75+grain,53+grain*.80,40+grain*.65,255],i*4);
  }
  c.putImageData(im,0,0);
  const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;
  tex.wrapS=tex.wrapT=T.RepeatWrapping;return tex;
}

export class BossRewards {
  readonly root=new T.Group();
  readonly fairyMark=v();
  readonly itemMark=v();
  readonly opening=v();
  choices:ReturnType<typeof drawRewards>=[];
  private readonly inventory=new Map<RewardId,{slot:RewardSlot;rotation:T.Quaternion}>();
  readonly keeper=new LiftKeeper();
  private readonly lift:KeeperLift;
  readonly slots:RewardSlot[]=[];
  private readonly roll=new T.Group();
  private readonly clothSoundAt=v();
  private readonly cloth:T.Mesh<T.PlaneGeometry,T.MeshStandardMaterial>;
  private readonly clods:T.InstancedMesh;
  private readonly seeds:{angle:number;speed:number;size:number;delay:number}[]=[];
  private readonly dummy=new T.Object3D();
  private age=0;
  private victoryElapsed?:number;
  private holdingOpeningShot=false;
  private retreat=-1;
  private offered=false;
  private reminderDue=offerReadyAt+reminderDelay;
  private reminderUntil=0;
  private claimed?:RewardId;
  private lastWinch=-1;
  private readonly textures:T.Texture[]=[];
  private readonly lamp:RewardLamp;
  private readonly glow={value:0};
  private glowFade=0;
  get soilRise(){return this.lift.soilRise;}
  get groundFocus(){return this.victoryElapsed===undefined ? 0 : 1-ease(this.age,0,1.9);}
  get waitingForOpeningLift(){return this.holdingOpeningShot;}
  get canvasCoverage(){return this.cloth.visible ? this.roll.position.x/clothWidth+.5 : 0;}
  get selectable(){return this.offered && this.retreat<0 && this.choices.length>0;}
  get claimedItem(){return this.claimed;}
  get fairySpeaking(){return this.selectable && this.age<this.reminderUntil;}
  get guiding(){return this.retreat<0 && this.age>unpacking.placed-.31;}
  get descending(){return this.retreat>=packing.descend;}
  get finished(){return this.retreat>=packing.buried+.18;}
  get empty(){return this.choices.length===0;}

  cameraLandmarks(keeper:T.Vector3, landmarks:T.Vector3[]){
    this.keeper.root.getWorldPosition(keeper);
    keeper.y=Math.max(this.opening.y+.4,keeper.y+.75);
    keeper.lerp(this.opening,this.groundFocus);
    landmarks[0].copy(this.opening).y+=this.soilRise;
    // Include both outer corners even before the cloth has unfurled.
    for(let i=0;i<2;i++)this.root.localToWorld(landmarks[i+1].set((i-.5)*clothWidth,.15,nearEdgeZ));
  }

  constructor(owned:ReadonlySet<RewardId>,position:T.Vector3,yaw:number,terrain:T.Material,private readonly noise:Noise,preview?:RewardId,lampUniforms=rewardLampUniforms()){
    this.root.name="The lift keeper";
    const bronze=new T.MeshStandardMaterial({color:0xa58251,roughness:.50,metalness:.42});
    const iron=new T.MeshStandardMaterial({color:0x393838,roughness:.81,metalness:.22});
    const dark=new T.MeshBasicMaterial({color:0x171314});
    const earthMap=earthTexture(), fabric=clothTexture();this.textures.push(earthMap,fabric);
    const soil=new T.MeshStandardMaterial({map:earthMap,color:0xddc7b4,roughness:1});
    const clothMat=new T.MeshStandardMaterial({map:fabric,color:0xf3e9d6,side:T.DoubleSide,roughness:1});
    const add=<G extends T.BufferGeometry>(parent:T.Object3D,g:G,m:T.Material|T.Material[],x:number,y:number,z:number)=>{
      const mesh=new T.Mesh(g,m);mesh.position.set(x,y,z);parent.add(mesh);return mesh;
    };
    const ring=(parent:T.Object3D,r:number,tube:number,x:number,y:number,z:number,m:T.Material)=>{
      const mesh=add(parent,new T.TorusGeometry(r,tube,8,56),m,x,y,z);mesh.rotation.x=-Math.PI/2;return mesh;
    };
    const cyl=(parent:T.Object3D,r:number,h:number,x:number,y:number,z:number,m:T.Material|T.Material[])=>add(parent,new T.CylinderGeometry(r,r,h,48),m,x,y,z);
    const well=new T.Group();well.position.z=hatchZ;this.root.add(well);
    const wall=new T.MeshStandardMaterial({color:0x3b3430,side:T.BackSide,roughness:.89});
    add(well,new T.CylinderGeometry(liftRadius,liftRadius,2.8,64,1,true),wall,0,-1.405,0);
    cyl(well,liftRadius,.07,0,-2.74,0,dark);
    ring(well,liftRadius-.043,.041,0,-.055,0,iron);ring(well,liftRadius-.065,.018,0,-.12,0,bronze);
    this.lift=new KeeperLift(terrain,earthMap);well.add(this.lift.root);
    this.lamp=new RewardLamp(v(0,.10,clothCenterZ-hatchZ),lampUniforms);
    this.lift.root.add(this.lamp.root);
    for(const {node} of this.keeper.bones){
      const material=node.material as T.ShaderMaterial;
      material.defines.LIFT_OCCUPANT=1;
      material.defines.REWARD_LAMP=1;
      Object.assign(material.uniforms,this.lift.lightUniforms,lampUniforms);
    }
    this.root.add(this.keeper.root);
    const clothGeo=new T.PlaneGeometry(clothWidth,clothLength,42,24);
    clothGeo.rotateX(-Math.PI/2);
    this.cloth=new T.Mesh(clothGeo,clothMat);this.cloth.frustumCulled=false;
    this.cloth.position.set(0,.060,clothZ);this.root.add(this.cloth,this.roll);
    const roller=add(this.roll,new T.CylinderGeometry(1,1,1.21,24),clothMat,0,0,0);roller.rotation.x=Math.PI/2;
    for(const side of [-1,1]){
      const pin=add(this.roll,new T.CylinderGeometry(.61,.61,.095,18),bronze,0,0,side*.62);pin.rotation.x=Math.PI/2;
    }
    const shadeCanvas=document.createElement("canvas");shadeCanvas.width=shadeCanvas.height=64;
    const pen=shadeCanvas.getContext("2d")!, gradient=pen.createRadialGradient(32,32,2,32,32,32);
    gradient.addColorStop(0,"rgba(21,15,12,.59)");gradient.addColorStop(.55,"rgba(21,15,12,.33)");gradient.addColorStop(1,"rgba(21,15,12,0)");
    pen.fillStyle=gradient;pen.fillRect(0,0,64,64);
    const shadowTex=new T.CanvasTexture(shadeCanvas);this.textures.push(shadowTex);
    const shade=new T.MeshBasicMaterial({map:shadowTex,transparent:true,depthWrite:false});
    for(const choice of rewards){
      const centerZ=choice.id==="grafted-point" ? .98 : 1.08;
      const [width,length]=choice.footprint;
      // A fixed fringe of light keeps small offerings visible at the gameplay camera distance.
      const haloWidth=width+.22, haloLength=length+.22;
      const spill=rewardSpill(shadowTex,this.glow,new T.Vector2(haloWidth/width,haloLength/length));
      const shadow=add(this.root,new T.PlaneGeometry(haloWidth,haloLength),spill,0,.084,centerZ+.03);
      shadow.rotation.x=-Math.PI/2;
      const model=choice.model();
      model.position.set(0,.142,centerZ);
      const reveal=canvasReveal(model,shadow,this.lamp,this.glow);
      this.root.add(model);
      const slot={id:choice.id,mark:v(),offset:0,model,shadow,inHand:false,reveal};
      this.inventory.set(choice.id,{slot,rotation:model.children[0].quaternion.clone()});
    }
    const underKeeper=add(this.keeper.root,new T.PlaneGeometry(2.7,1.85),shade,0,.017,.05);
    underKeeper.rotation.x=-Math.PI/2;
    this.clods=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),soil,110);this.clods.frustumCulled=false;
    for(let i=0;i<this.clods.count;i++){
      const fract=(n:number)=>n-Math.floor(n);
      this.seeds.push({angle:i*2.39996,speed:.36+fract(i*.427)*1.15,size:.019+.052*fract(i*.619+.23),delay:fract(i*.753+.161)});
    }
    this.root.add(this.clods);
    this.open(owned,position,yaw,preview);
  }
  openAtGameStart(owned:ReadonlySet<RewardId>,player:T.Vector3,facing:number,only?:RewardId) {
    // The cloth extends back toward the fighter. Leave room to walk up
    // to its nearest edge even if the player stays still through the reveal.
    const forward=v(-Math.sin(facing),0,-Math.cos(facing));
    const site=player.clone().addScaledVector(forward,openingDistance);
    this.open(owned,site,facing,"sanguine-amethyst",only);
    this.holdingOpeningShot=true;
  }
  openAfterBoss(owned:ReadonlySet<RewardId>,position:T.Vector3,yaw:number,guaranteed?:RewardId,offers?:readonly RewardId[]) {
    this.open(owned,position,yaw,guaranteed,undefined,offers);
    this.victoryElapsed=0;
  }
  open(owned:ReadonlySet<RewardId>,position:T.Vector3,yaw:number,guaranteed?:RewardId,only?:RewardId,offers?:readonly RewardId[]) {
    this.victoryElapsed=undefined;
    this.holdingOpeningShot=false;
    this.age=this.reminderUntil=this.glowFade=this.glow.value=0;
    this.retreat=this.lastWinch=-1;
    this.offered=false;
    this.claimed=undefined;
    this.reminderDue=offerReadyAt+reminderDelay;
    this.root.position.set(position.x,groundY,position.z);
    this.root.rotation.y=yaw;
    // A partner's lift carries what their own game drew for them.
    this.choices=offers ? offers.flatMap(id=>rewards.find(item=>item.id===id && this.inventory.has(id)) ?? []) : only ? rewards.filter(item=>item.id===only && !owned.has(only) && this.inventory.has(only))
      : drawRewards(owned,guaranteed);
    this.slots.length=0;
    for(const {slot} of this.inventory.values()) slot.model.visible=slot.shadow.visible=false;
    for(const [i,choice] of this.choices.entries()) {
      const {slot,rotation}=this.inventory.get(choice.id)!;
      slot.offset=(i+.5-this.choices.length/2)*2.24/this.choices.length;
      slot.inHand=false;
      slot.model.position.set(slot.offset,.142,choice.id==="grafted-point" ? .98 : 1.08);
      slot.model.children[0].quaternion.copy(rotation);
      slot.shadow.scale.x=-1; // Recompute the cropped quad at its new canvas position.
      this.root.localToWorld(slot.mark.copy(slot.model.position));
      this.slots.push(slot);
    }
    this.root.updateMatrixWorld(true);
    this.root.localToWorld(this.opening.set(0,0,hatchZ));
    this.root.localToWorld(this.itemMark.set(0,.15,1.08));
    this.root.localToWorld(this.fairyMark.set(.68,1.09,1.12));
    this.pose();
  }
  carry(slot:RewardSlot,hand:T.Vector3){
    slot.inHand=true;
    this.root.worldToLocal(slot.model.position.copy(hand));
    slot.shadow.visible=false;
  }
  // How far this visit has come, for a player who joins in the middle of it.
  get elapsed(){return this.age;}
  get waiting(){return this.victoryElapsed!==undefined && this.age===0;}
  // The partner has waited long enough. The keeper packs up without a choice.
  withdraw(){if(this.selectable)this.retreat=0;}
  select(id:RewardId,owned:Set<RewardId>){
    if(!this.selectable || owned.has(id) || !this.choices.some(c=>c.id===id))return false;
    owned.add(id);this.claimed=id;this.retreat=0;return true;
  }
  update(dt:number,collecting=false,waitingForVictory=false){
    if(this.victoryElapsed!==undefined && this.age===0){
      this.victoryElapsed+=dt;
      const hold=waitingForVictory ? maxVictoryHold : victoryHold;
      if(this.victoryElapsed<=hold)return;
      dt=Math.min(dt,this.victoryElapsed-hold);
    }
    const before=this.age,back=this.retreat;
    this.age+=dt;
    if(this.retreat>=0)this.retreat+=dt;
    else if(this.age>=offerReadyAt){
      this.offered=true;
      if(this.empty && this.age>emptyRetreatAt){this.retreat=0;}
    }
    if (collecting) {
      this.reminderUntil=0;
      if(Number.isFinite(this.reminderDue))this.reminderDue=this.age+reminderDelay;
    } else if (this.selectable && this.age>=this.reminderDue) {
      this.reminderDue=Infinity;
      this.reminderUntil=this.age+4.5;
    }
    // The roller clips both the luminous surface and its spill onto the cloth.
    // Fade the invitation during the walk to collect an item, or back in if interrupted.
    const showing=this.age>=unpacking.placed && this.retreat<0 && !collecting && !this.slots.some(slot=>slot.inHand);
    this.glowFade=T.MathUtils.damp(this.glowFade,showing ? 1 : 0,12,dt);
    const pulse=.39+.045*Math.sin((this.age-unpacking.placed)*2.9);
    this.glow.value=this.glowFade>.001 ? this.glowFade*pulse : 0;
    const moving=this.retreat>=0 ? this.retreat>packing.descend && this.retreat<packing.buried-.15 : this.age>.13 && this.age<2.49;
    const beat=Math.floor((this.retreat>=0?this.retreat+8:this.age)/.48);
    if(moving && beat!==this.lastWinch){this.lastWinch=beat;this.noise("winch",this.opening,this.retreat>=0);}
    if((before<2.50 && this.age>=2.50)||(back<packing.buried && this.retreat>=packing.buried))this.noise("latch",this.opening,this.retreat>=0);
    if(before<2.66 && this.age>=2.66)this.noise("bell",this.opening,false);
    if((before<2.72 && this.age>=2.72)||(back<packing.close && this.retreat>=packing.close))this.noise("door",this.opening,this.retreat>=0);
    if(before<unpacking.grip && this.age>=unpacking.grip)
      this.noise("canvasStow",this.keeper.coatPocket(this.clothSoundAt),false);
    if(before<unpacking.placed && this.age>=unpacking.placed)
      this.noise("canvasPlace",this.root.localToWorld(this.clothSoundAt.set(-.5*clothWidth,.06,clothCenterZ)),false);
    if(back<packing.grip && this.retreat>=packing.grip)this.noise("canvas",this.itemMark,true);
    this.pose();
    if(back<packing.tuck && this.retreat>=packing.tuck)
      this.noise("canvasStow",this.keeper.coatPocket(this.clothSoundAt),true);
  }
  private readonly keeperFloor=(x:number,z:number)=>{
    const footZ=this.keeper.root.position.z+z;
    const radius=Math.hypot(x,footZ-hatchZ);
    const deck=this.lift.root.position.y+.136*(1-ease(radius,.97,1.14));
    const onCloth=this.cloth.visible && x>=-.5*clothWidth && x<=this.roll.position.x
      && footZ>=clothZ && footZ<=nearEdgeZ;
    return Math.max(0,deck,onCloth ? .061 : 0)-this.keeper.root.position.y;
  };
  private pose(){
    const a=this.age,b=this.retreat;
    const lift=ease(a,liftStartsAt,2.51)*(1-ease(b,packing.descend,packing.buried));
    const open=ease(a,2.72,3.60)*(1-ease(b,packing.close,packing.shut));
    const traverse=ease(a,3.24,5.54)*(1-ease(b,packing.back,packing.inside));
    // Two long pulls: the carriage slows for each weight transfer, then the
    // planted limbs propel the body through. Contacts share this displacement.
    const walk=traverse-.018*Math.sin(traverse*tau*2);
    const sheet=ease(a,unpacking.placed,unpacking.open)*(1-ease(b,packing.grip,packing.rolled));
    // The roll leaves the coat along the path that later puts it away.
    const stowing=b>packing.rolled && b<packing.back+.23;
    const drawing=b<0 && a>unpacking.reach && a<unpacking.placed;
    const liftRoll=b<0 ? 1-ease(a,unpacking.drawn,unpacking.placed) : ease(b,packing.rolled,packing.tuck);
    const working=1-liftRoll;
    const trembling=ease(a,0,.15)*(1-ease(a,.45,.75))+Math.sin(lift*Math.PI)*.40;
    this.lift.pose(lift,open,trembling*liftRattle*Math.sin(a*47),a>=2.62 && b<packing.shut);
    // Release on the first visible upward travel past the initial ground shake.
    if(lift>0 && this.lift.soilRise>liftRattle)this.holdingOpeningShot=false;
    this.lamp.setLit(lift===1);
    this.keeper.root.position.set(0,this.lift.root.position.y+.132*(1-walk)+.030*walk,
      hatchZ+keeperCabinZ+walk*keeperTravel);
    this.keeper.root.visible=lift>.94;
    // Columns settle behind the roller without stretching the weave.
    const geo=this.cloth.geometry,attr=geo.getAttribute("position");
    for(let j=0;j<=24;j++)for(let i=0;i<=42;i++){
      const u=Math.min(i/42,sheet),t=j/24;
      const wrinkle=.008*Math.sin(u*39+t*6)+.010*Math.sin(t*12+u*8)**2;
      attr.setXYZ(j*43+i,(u-.5)*clothWidth,wrinkle,t*clothLength);
    }
    attr.needsUpdate=true;
    this.cloth.visible=sheet>.008;
    this.roll.visible=a>unpacking.grip && b<packing.stowed;
    const r=.050+.082*Math.sqrt(1-sheet);
    this.roll.position.set((sheet-.5)*clothWidth,.06+r,clothCenterZ);
    this.roll.scale.set(r,r,1);this.roll.rotation.set(0,0,-sheet*21);
    this.keeper.pose(a,walk*keeperTravel,working,sheet,ease(a,unpacking.present,unpacking.presented)*(1-ease(b,0,packing.grip)),
      this.keeperFloor,b>=0,stowing || drawing ? {
        roll:this.roll,lift:liftRoll,
        feed:drawing ? 1-ease(a,unpacking.grip,unpacking.drawn) : ease(b,packing.tuck,packing.stowed),
        release:drawing ? 1-ease(a,unpacking.reach,unpacking.grip) : ease(b,packing.stowed,packing.back+.23),
      }:undefined);
    for(const {id,model,shadow,inHand,reveal,offset} of this.slots){
      model.visible=id!==this.claimed && this.cloth.visible;
      shadow.visible=model.visible && !inHand;
      if(model.visible && !inHand)reveal(this.roll.position.x,offset);
    }
    let count=0;
    const dustTime=b>=0?b-(packing.descend+.80):a-.10;
    for(const seed of this.seeds){
      const t=dustTime-seed.delay*(b>=0?.72:2.16);
      if(t<=0 || t>1.23)continue;
      const radiusNow=liftRadius*(.77+.23*seed.delay)+t*seed.speed;
      const releaseHeight=b<0?liftRoof*ease(.10+seed.delay*2.16,liftStartsAt,2.51):0;
      const y=.08+releaseHeight+(1.0+seed.speed*.78)*t-5.3*t*t;
      if(y<0)continue;
      this.dummy.position.set(Math.sin(seed.angle)*radiusNow,y,hatchZ+Math.cos(seed.angle)*radiusNow);
      this.dummy.rotation.set(t*seed.speed*6,seed.angle+t*7,seed.angle*.6);
      this.dummy.scale.set(seed.size,seed.size*.62,seed.size*.84);
      this.dummy.updateMatrix();this.clods.setMatrixAt(count++,this.dummy.matrix);
    }
    this.clods.count=count;this.clods.instanceMatrix.needsUpdate=true;
  }
  close(){
    this.lamp.setLit(false);
    this.root.removeFromParent();
  }
  dispose(){
    this.close();
    this.lamp.light.dispose();
    const geometries=new Set<T.BufferGeometry>(),materials=new Set<T.Material>();
    this.root.traverse(o=>{if(o instanceof T.Mesh){
      geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);
    }});
    for(const geo of geometries)geo.dispose();
    for(const mat of materials)mat.dispose();
    for(const tex of this.textures)tex.dispose();
    this.clods.dispose();
  }
}
