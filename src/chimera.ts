import type { CorpseStore } from "./corpseStore";
import { unaccented } from "./killFlash";
import * as T from "three";
import { splatMesh } from "./splats";
import type { PawContact } from "./groundDirt";
import { ChimeraImpact, impactPulse, type HitRegion, type NumberedJoint } from "./chimeraImpact";
import { EnemyWounds } from "./enemyWounds";
import { DeathFX, type CorpseBone } from "./figures";
import type { ChimeraPart } from "./chimeraSkeleton";
import type { FallMotion } from "./weightedRagdoll";
import { bladeBlow, bladeContact, type Blow } from "./sever";
import { prepareSkinCells } from "./skinCells";
import { BladeVolume } from "./swordHitbox";

import { HangingHead, SerpentSpine, TrunkContact, skullGroundSamples } from "./chimeraDynamics";
import { ChimeraEyes } from "./chimeraEyes";
import { ChimeraBody } from "./chimeraBody";
import { sampleSweep, type LionMove, wideSweep } from "./chimeraSweep";
import type { LeapKind, SwordPosture } from "./chimeraTactics";
import { bossStagger, heavyAttacks } from "./heavyAttack";
import { RoarMouth, type HeatHaze } from "./heatHaze";
import { LionSkin, lionMounts } from "./lionSkin";
import { lionLimb } from "./lionLimbs";
import { chimeraModel, lionShoulder, serpentSections, type ChimeraStudy } from "./chimeraModel";
import { LionMane } from "./lionMane";
import { FurSpring } from "./fur";
import { RamNeckMotion, ramCollarFrame, ramContact, ramHeadCenter, ramMesh, ramLip, ramJoint, ramShoulder } from "./chimeraRam";
import { bindSculpt } from "./creatureSculpt";
import { enemyAtlas } from "./enemyAtlases";
import { fx } from "./rules/effects";
import { Bounding, chimera, ChimeraBlow, ChimeraEntrance, chimeraJoints, ChimeraPose, Claw, Facing, Flinching, Hanging, headAt, Health,
  Legs, Mind, PartOf, place, Position, RamNeck, Spine, Tactics, type ChimeraLeg } from "./rules/schema";
import { now } from "./rules/time";

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const identityRotation = new T.Quaternion();
const up = v(0, 1, 0),
  tau = Math.PI * 2,
  ease = T.MathUtils.smootherstep;
type Part = { node: T.Group; mesh: T.Mesh };
export enum ChimeraHead { Lion, Ram, Serpent }
export type ChimeraAttack = LionMove | "charge" | "fang";
const { Lion, Ram, Serpent } = ChimeraHead;
const headIds = [Lion,Ram,Serpent] as const;
export type BossContact = {point:T.Vector3; head?:ChimeraHead; mesh:T.Mesh; rest?:T.Vector3};
export type HitSource = "sword" | "slam" | "blast";
// A cut in the space of the skin it opened, before the animal bends it. Every
// copy of the beast can show the same wound, whatever pose it is in.
export interface SkinCut { point:T.Vector3; plane:T.Plane; travel:T.Vector3; a:T.Triangle; b:T.Triangle }
// Something with a list of heads: those one swing has already touched.
interface Touched { has(head:number):boolean; add(head:number):unknown }
const headProfiles = [
  {
    hp: 15.4,
    wind: 1.08,
    rush: 0.72,
    rest: 1.2,
    speed: 8.4,
    damage: 21,
  },
  {
    hp: 18.2,
    wind: 1.22,
    rush: 0.96,
    rest: 1.45,
    speed: 9.8,
    damage: 28,
  },
  {
    hp: 11.2,
    wind: 0.95,
    rush: 0.34,
    rest: 1.6,
    speed: 0,
    damage: 25,
  },
];

const lionBite = { ...headProfiles[Lion], wind: headProfiles[Lion].wind + heavyAttacks.pounce.windupExtra };
const ramCharge = { ...headProfiles[Ram], wind: headProfiles[Ram].wind + heavyAttacks.charge.windupExtra };

const stareDistance=10.8, roarStart=1.25, roarEnd=roarStart+1.65;
const massCenters = [v(0,-.16,-.30),v(0,-.025,-.16)];
// The rules look at the shape of a skin and never at its surface.
const plain = new T.MeshBasicMaterial();

// The parts of a leg. Where its paw stands, and where it goes next, is a row.
interface LegBones {
  readonly hip:T.Group; readonly knee:T.Group; readonly ankle:T.Group; readonly paw:T.Group;
  readonly rear:boolean; readonly side:number; readonly offset:number;
  // How far the pads and the toes spread under the weight, for the shader.
  readonly splay?:T.Vector2;
}
type Leg = LegBones & ChimeraLeg;

// The beast is a skeleton in a skin, and all it remembers is in the columns.
// Its rows are permanent, so one Chimera serves every game.
//
// The rules pose a bare one for whichever game is being played. A browser
// draws a second one in full dress, which takes over the pose of the first and
// moves only what no rule looks at: hair, eyes, breath and wounds.
//
// Make a game before making a Chimera. The rows are laid out with the first.
export class Chimera {
  static readonly entryDistance=stareDistance+5;
  readonly size = 1.8;
  get maximum() { return this.mind.strength*headProfiles.reduce((sum,{hp})=>sum+hp,0); }
  readonly root = new T.Group();
  readonly bones: { node: T.Group }[] = [];
  // The root, then every joint in the order it was built. The bare and the
  // dressed skeleton have the same list.
  readonly joints: readonly T.Object3D[];
  private readonly numbers: ReadonlyMap<T.Object3D,NumberedJoint>;
  private readonly restPose: readonly { at:T.Vector3; turn:T.Quaternion }[];

  private readonly mind = Mind.of(chimera);
  private readonly tactics = Tactics.of(chimera);
  private readonly stance = ChimeraPose.of(chimera);
  private readonly lionContact = Claw.of(chimera);
  private readonly flinches = Flinching.of(chimera).of;
  private get entrance() { return ChimeraEntrance.get(chimera); }
  private get leap() { return Bounding.get(chimera); }
  private get impact() { return ChimeraBlow.get(chimera); }
  // Seconds since it came into the game.
  private get time() { return now-this.mind.since; }

  hasHead(head:number) { return Health.has(headAt(head)); }
  get dead() { return !headIds.some(i=>this.hasHead(i)); }
  get hp() { return this.dead ? 0 : this.mind.left; }
  get walkingIn() { return this.entrance?.still===0; }

  private get attackProfile() {
    const {attackHead,move}=this.mind;
    if (attackHead===Ram) return ramCharge;
    if (attackHead===Lion && move==="bite") return lionBite;
    return attackHead===Lion && move==="sweep" ? wideSweep : headProfiles[attackHead];
  }
  // A weaker beast leaves longer openings. Its tells keep their timing.
  private get restSeconds() { return this.attackProfile.rest/this.mind.strength; }
  private get heavyAttack() {
    const {attackHead,move}=this.mind;
    if (attackHead===Ram) return heavyAttacks.charge;
    if (attackHead===Lion && move==="bite") return heavyAttacks.pounce;
  }
  private get inPounce() {
    const {attackHead,move,state}=this.mind;
    return attackHead===Lion && move==="bite" && state==="rush";
  }

  private readonly bindVolume = new BladeVolume();
  private readonly strikeBounds = new T.Box3();
  private readonly peltBounds = new T.Box3();
  private readonly headParts=new Map<T.Mesh,ChimeraHead>();
  private readonly body: T.Group;
  private readonly shoulders = new T.Group();
  private readonly ribs = new T.Group();
  private readonly pelvis = new T.Group();
  private readonly torso: T.Mesh;
  private readonly pelt=new LionSkin();
  private readonly legs: Leg[] = [];
  private readonly heads: Part[] = [];
  private readonly jaws = new Map<number,Part>();
  private readonly necks: Part[] = [];
  private readonly ramMotion: RamNeckMotion;
  private readonly ramCollar = [new T.Matrix4(),new T.Matrix4(),new T.Matrix4()];
  private readonly torsoToNeck = new T.Matrix4();
  private readonly collarRest = new T.Matrix4().makeTranslation(ramShoulder.x,ramShoulder.y,ramShoulder.z);
  private readonly tail: Part[] = [];
  private readonly snake = new SerpentSpine(serpentSections, .334*this.size, Spine.of(chimera));
  private readonly trunkContact = new TrunkContact();
  readonly solid: ChimeraBody;
  // The lion and the ram, for when their necks are cut.
  private readonly hanging: readonly HangingHead[];
  private readonly sampleMass = v();
  private readonly contactTip = v();
  private readonly contactBase = v();
  private readonly traceLine=new T.Line3();
  private readonly tracePoint=new T.Vector3();

  // Only a dressed one has these.
  readonly wounds = new EnemyWounds(true);
  private mane?:LionMane;
  private readonly eyes: readonly ChimeraEyes[] = [];
  private readonly furSprings: readonly FurSpring[] = [];
  private readonly lionMouth?:RoarMouth;
  private readonly ramMouth?:RoarMouth;
  private readonly breath = { wait:1.7, head:0, state:"stalk", clock:0 };

  private hide(parent:T.Object3D, p:T.Vector3, geometry:T.BufferGeometry, tile:number):Part {
    if(this.bare) return this.attach(parent,p,new T.Mesh(geometry,plain));
    const mesh = splatMesh(geometry, tile === 0); // The lion nape also carries textured guard hairs.
    mesh.material.defines.CHIMERA_HIDE = 1;
    mesh.material.uniforms.bossHide = enemyAtlas("./chimera-hide.webp");
    mesh.material.uniforms.hideTile = {value:tile};
    return this.attach(parent,p,mesh);
  }
  private study(parent:T.Object3D, p:T.Vector3, surface:ChimeraStudy):Part {
    const {layout,pieces,jaw} = surface, {row} = layout;
    const makeMesh = (geometry:T.BufferGeometry) => {
      if(this.bare) return new T.Mesh(geometry,plain);
      const mesh = splatMesh(geometry,true), material = mesh.material;
      bindSculpt(material, layout, enemyAtlas("./chimera-study.webp"));
      material.defines.CHIMERA_STUDY = 1;
      if(row===0){
        material.defines.LION_MOUTH=1;
        material.uniforms.lionLowerJaw={value:geometry===jaw?1:0};
      }
      if (row === 0 || row === 3) {
        material.defines.CHIMERA_COAT = 1;
        material.uniforms.bossHide = enemyAtlas("./chimera-hide.webp");
      }
      return mesh;
    };
    const meshes = pieces.map(makeMesh);
    const result = this.attach(parent,p,row===3
      ? this.pelt.attach(meshes,[this.shoulders.matrix,this.ribs.matrix,this.pelvis.matrix],this.bare)
      : meshes[0]);
    if(row===0 && !this.bare) this.mane=new LionMane(result.node,result.mesh,this.size);
    if (jaw) {
      const [,h,d] = layout.study.size;
      const hinge = v(0,-h*.16,-d*.04);
      const part = this.attach(result.node,hinge,makeMesh(jaw));
      part.mesh.position.copy(hinge).negate();
      this.jaws.set(row,part);
    }
    return result;
  }
  private attach(parent: T.Object3D, p: T.Vector3, mesh: T.Mesh): Part {
    prepareSkinCells(mesh.geometry);
    const node = new T.Group();
    node.position.copy(p);
    node.add(mesh);
    parent.add(node);
    this.bones.push({ node });
    return { node, mesh };
  }

  constructor(readonly bare = false) {
    const {root,bones}=this;
    root.scale.setScalar(this.size);
    root.rotation.order="YXZ";
    const model=chimeraModel();
    const trunk = this.study(root, v(0,1.2,0), model.torso);
    this.body = trunk.node;
    this.torso = trunk.mesh;
    this.body.add(this.shoulders,this.ribs,this.pelvis);
    const steps=Legs.of(chimera).of;
    const limb=(geometry:T.BufferGeometry,kind:"lower"|"ankle"|"paw")=>bare ? new T.Mesh(geometry,plain) : lionLimb(geometry,kind);
    for (const rear of [false, true])
      for (const side of [-1, 1]) {
        const i=this.legs.length;
        const hip=this.attach(rear?this.pelvis:this.shoulders,lionMounts[i],this.pelt.upper[i]).node;
        const shin=rear?.62:.65, pastern=rear?.34:.22;
        const knee=this.attach(hip,v(0,-(rear?.64:.565),0),limb(model.legs[i].lower,"lower")).node;
        const ankle=this.attach(knee,v(0,-shin,0),limb(model.legs[i].ankle,"ankle")).node;
        const foot=limb(model.legs[i].paw,"paw");
        const paw=this.attach(ankle,v(0,-pastern,0),foot).node;
        const splay=bare ? undefined : (foot.material as T.ShaderMaterial).uniforms.pawLoad.value as T.Vector2;
        hip.rotation.order="ZXY";
        const parts:LegBones={hip,knee,ankle,paw,rear,side,splay,offset:(side>0 ? 0.5 : 0)+(rear ? 0.19 : 0)};
        this.legs.push(Object.assign(Object.create(steps[i]) as ChimeraLeg,parts));
      }
    const lionNeck=this.hide(this.shoulders,lionShoulder,model.lionNeck,0);
    const wool=(geometry:T.BufferGeometry)=>bare ? new T.Mesh(geometry,plain) : ramMesh(geometry,enemyAtlas("./chimera-study.webp"));
    const ramNeck=this.attach(this.shoulders,ramShoulder,wool(model.ramNeck));
    if(!bare) {
      const collarMaterial=ramNeck.mesh.material as T.ShaderMaterial;
      collarMaterial.defines.CHIMERA_RAM_NECK=1;
      collarMaterial.uniforms.collarFrames={value:this.ramCollar};
      collarMaterial.uniforms.ramMount={value:ramShoulder};
      collarMaterial.uniforms.limbFur=enemyAtlas("./chimera-lion-coat.webp");
    }
    this.necks.push(lionNeck,ramNeck);
    this.heads.push(this.study(lionNeck.node,v(0,0.18,-0.49),model.lion),
      this.attach(ramNeck.node,ramHeadCenter,wool(model.ramHead)));
    ramNeck.node.rotation.order=this.heads[Ram].node.rotation.order="YXZ";
    this.ramMotion=new RamNeckMotion(ramNeck.node,this.heads[Ram].node,RamNeck.of(chimera));
    this.hanging=[Lion,Ram].map(i=>new HangingHead(Hanging.of(headAt(i)),this.necks[i].node,this.heads[i].node,
      i===Ram ? ramJoint : v(0,.18,-.38),massCenters[i],i===Ram,this.size,this.trunkContact,this.jaws.get(i)?.node,
      skullGroundSamples(this.heads[i].mesh.geometry)));
    this.snake.minBendDot=.57;
    // Each section spans the full distance between two points on the animated spine.
    for (let i=0; i<this.snake.lengths.length; i++) {
      this.tail.push(this.hide(root,v(),model.tail[i],3));
      this.headParts.set(this.tail[i].mesh,Serpent);
      if(bare) continue;
      const shader=this.tail[i].mesh.material as T.ShaderMaterial;
      shader.defines.CHIMERA_SERPENT=1;
      shader.uniforms.tangentA={value:v(0,0,-1)};
      shader.uniforms.tangentB={value:v(0,0,-1)};
    }
    this.heads.push(this.study(root,v(),model.serpent));
    this.solid = new ChimeraBody(this.shoulders, this.pelvis, this.heads[Lion].node, this.heads[Ram].node);
    for(const i of headIds) {
      this.headParts.set(this.heads[i].mesh,i);
      const jaw=this.jaws.get(i);
      if(jaw) this.headParts.set(jaw.mesh,i);
      if(i!==Serpent) this.headParts.set(this.necks[i].mesh,i);
    }
    this.joints=[root,this.body,this.shoulders,this.ribs,this.pelvis,...bones.slice(1).map(bone=>bone.node)];
    if(this.joints.length!==chimeraJoints+1) throw new Error(`The Chimera has ${this.joints.length-1} joints, and columns for ${chimeraJoints}`);
    this.numbers=new Map(this.joints.map((node,i)=>[node,[i,node] as const] as const));
    this.restPose=this.joints.map(({position,quaternion})=>({at:position.clone(),turn:quaternion.clone()}));
    if(bare) return;
    this.lionMouth=new RoarMouth(this.heads[Lion].node,v(0,-.13,-.49),this.jaws.get(Lion)!.node);
    this.ramMouth=new RoarMouth(this.heads[Ram].node,ramLip);
    this.furSprings = [
      new FurSpring(this.body, v(.04,.49,.20), 30),
      new FurSpring(ramNeck.node, ramJoint, 28),
      new FurSpring(this.heads[Ram].node, v(0,-.24,-.31), 24),
    ];
    this.eyes = this.heads.map(({node,mesh},i)=>new ChimeraEyes(node,mesh,i));
  }

  // ---- Coming into the game, and from one tick to the next
  // A performed entrance ends with the roar, so many seconds from now.
  raise(at:T.Vector3,yaw:number,entranceSeconds?:number,strength=1) {
    for(const table of [Position,Facing,Mind,Tactics,Legs,RamNeck,Spine,Flinching,Claw,ChimeraPose]) table.add(chimera);
    for(const table of [ChimeraEntrance,Bounding,ChimeraBlow]) table.remove(chimera);
    for(const i of headIds) {
      const hp=strength*headProfiles[i].hp;
      Hanging.remove(headAt(i));
      Health.add(headAt(i),{left:hp,most:hp});
      PartOf.set(headAt(i),chimera);
    }
    this.mind.strength=strength;
    this.mind.left=this.maximum;
    this.mind.since=now;
    this.joints.forEach((node,i)=>{
      node.position.copy(this.restPose[i].at);
      node.quaternion.copy(this.restPose[i].turn);
    });
    this.root.position.copy(at);
    this.root.rotation.set(0,yaw,0);
    this.pose(0, 0, 0, 0);
    this.bendSkin();
    this.observeHeads(0);
    this.solid.capturePose();
    this.keep();
    ChimeraEntrance.add(chimera,{walkSeconds:entranceSeconds && entranceSeconds-roarEnd});
  }

  // Leave the pose in the columns for the next tick.
  keep() {
    const {root,joints,stance}=this;
    place(chimera).copy(root.position);
    Facing.of(chimera).yaw=root.rotation.y;
    for(let i=1;i<joints.length;i++) {
      const {position,quaternion,scale}=joints[i], joint=stance.joints[i-1];
      joint.at.copy(position); joint.turn.copy(quaternion); joint.stretch=scale.z;
    }
  }
  // Stand as this game's Chimera stood at the end of the last tick.
  recall() {
    const {root,joints,stance}=this;
    root.position.copy(place(chimera));
    root.rotation.set(0,Facing.of(chimera).yaw,0);
    for(let i=1;i<joints.length;i++) {
      const {position,quaternion,scale}=joints[i], joint=stance.joints[i-1];
      position.copy(joint.at); quaternion.copy(joint.turn); scale.z=joint.stretch;
    }
    this.bendSkin();
    this.solid.capturePose();
  }
  // Every joint has moved. Bend the skin between them to match.
  private bendSkin() {
    this.root.updateMatrixWorld(true);
    this.pelt.update(this.legs);
    this.updateCollar();
  }

  // ---- What a browser adds
  // Call this for a dressed one after its joints have taken the pose of the
  // bare one. The eyes follow whoever it hunts, and rest when that is nobody.
  dress(dt:number,quarry?:T.Vector3,onBreath?:(head:ChimeraHead,at:T.Vector3,skin:number)=>void) {
    if(this.bare) return;
    this.bendSkin();
    for(const [i,leg] of this.legs.entries()) {
      leg.splay!.copy(this.stance.pawLoads[i]);
      for(const joint of [leg.knee,leg.ankle,leg.paw]){
        const m=(joint.children[0] as T.Mesh).material as T.ShaderMaterial;
        const q=m.uniforms.jointReturn.value as T.Quaternion;
        q.copy(joint.quaternion).invert();
        if(q.w<0)q.set(-q.x,-q.y,-q.z,-q.w);
      }
    }
    this.joinScales();
    this.mane!.update(dt);
    this.breath.clock+=dt;
    for(const spring of this.furSprings) spring.update(this.breath.clock);
    for(const [i,eyes] of this.eyes.entries()) {
      if(this.hasHead(i)) eyes.wake(); else eyes.stop();
      if(quarry && !this.dead) eyes.track(quarry,dt);
    }
    if(quarry && onBreath && !this.dead && !this.entrance) this.breathe(dt,onBreath);
  }
  // The scales of two links of the tail meet along the bend between them.
  private joinScales() {
    const {tail}=this;
    const directions=tail.map(({node})=>v(0,0,-1).applyQuaternion(node.quaternion));
    const joint=(i:number)=>i===0?directions[0].clone():i===tail.length?
      directions[i-1].clone():directions[i-1].clone().add(directions[i]).normalize();
    for(const [i,{node,mesh}] of tail.entries()) {
      const rotation=node.quaternion.clone().invert();
      const material=mesh.material as T.ShaderMaterial;
      material.uniforms.tangentA.value.copy(joint(i)).applyQuaternion(rotation);
      material.uniforms.tangentB.value.copy(joint(i+1)).applyQuaternion(rotation);
    }
  }
  // Its heads take turns to breathe while it stalks and rests.
  private breathe(dt:number,onBreath:(head:ChimeraHead,at:T.Vector3,skin:number)=>void) {
    const {breath}=this, {state}=this.mind;
    breath.wait-=dt;
    if(state!==breath.state && (state==="wind" || state==="rush")) breath.wait=Math.max(breath.wait,1.1);
    breath.state=state;
    if(breath.wait>0 || (state!=="stalk" && state!=="rest")) return;
    for(const offset of headIds) {
      const id=headIds[(breath.head+offset)%3];
      if(!this.hasHead(id)) continue;
      const {node,mesh}=this.heads[id];
      onBreath(id,node.getWorldPosition(this.contactBase),this.skinOf(mesh));
      breath.head=(id+1)%3;
      break;
    }
    breath.wait=3.5+Math.random()*2.5;
  }
  emitHeat(haze:HeatHaze) {
    const {state,attackHead,timer}=this.mind;
    if (this.dead || !this.heavyAttack || !this.hasHead(attackHead) || (state!=="wind" && state!=="rush")) return;
    const profile=this.attackProfile;
    const winding=state==="wind";
    haze.add((attackHead===Lion ? this.lionMouth : this.ramMouth)!, 1.7, winding ? timer/profile.wind : 1,
      winding ? 0 : timer/profile.rush);
  }
  cameraLandmarks(torso:T.Vector3, heads:T.Vector3[]) {
    this.body.getWorldPosition(torso);
    for (const i of headIds) this.heads[i].node.getWorldPosition(heads[i]);
  }
  // Show a cut that the rules described with cutAt().
  slash(skin:number,cut:SkinCut,blow:Blow,damage:number) {
    const mesh=this.meshAt(skin);
    if(!mesh) return;
    mesh.updateWorldMatrix(true,false);
    const world=mesh.matrixWorld;
    const triangle=({a,b,c}:T.Triangle)=>new T.Triangle(a.clone().applyMatrix4(world),b.clone().applyMatrix4(world),c.clone().applyMatrix4(world));
    this.wounds.slash(mesh,{...blow,point:cut.point.clone().applyMatrix4(world),plane:cut.plane.clone().applyMatrix4(world),
      travel:cut.travel.clone().transformDirection(world)},triangle(cut.a),triangle(cut.b),damage);
  }

  // A piece of skin has the same number on every copy of the beast.
  skinOf(mesh:T.Object3D) { return this.bones.findIndex(bone=>bone.node.children[0]===mesh); }
  meshAt(skin:number) { return this.bones[skin]?.node.children[0] as T.Mesh | undefined; }

  aimPoint(from:T.Vector3,reach:number,inArc:(point:T.Vector3)=>boolean) {
    if(this.dead) return;
    let best=reach*reach, target:T.Vector3|undefined;
    for(const i of headIds) {
      if(!this.hasHead(i)) continue;
      const point=this.heads[i].node.getWorldPosition(v()), distance=point.distanceToSquared(from);
      if(distance<best && inArc(point)){target=point;best=distance;}
    }
    if(target) return target;
    const center=this.body.getWorldPosition(v());
    if(center.distanceToSquared(from)<best && inArc(center)) return center;
  }
  private playerHit(fullDamage: number) {
    const damage=fullDamage*this.mind.strength;
    const {mind}=this;
    mind.hit = true;
    const yaw = mind.attackHead === Serpent ? mind.gazeYaw : this.root.rotation.y;
    const direction = mind.attackHead === Lion && mind.move !== "bite"
      ? this.lionContact.direction.clone()
      : new T.Vector2(-Math.sin(yaw), -Math.cos(yaw));
    return { damage, direction, impact: this.heavyAttack ?? bossStagger };
  }
  private paw(point:T.Vector3,kind:PawContact,yaw:number,pace:number) { fx.chimeraPaw(point,kind,yaw,pace); }
  private numbered(node:T.Object3D) { return this.numbers.get(node)!; }

  get dragReach(){return this.hasHead(Lion) ? 2.52 : 2.18;}

  // Back away with the boot in the lion's jaws. If that head is already
  // dead, hook the boot under the right forepaw and walk on three legs.
  // This is a scene that plays after the run, on a game set aside for it.
  haul(dt:number,pace:number,reach:number,lift:number) {
    const {mind}=this;
    mind.since-=dt;
    mind.state="stalk";
    ChimeraEntrance.remove(chimera);
    mind.stagger=mind.turnRate=0;
    ChimeraBlow.remove(chimera);
    this.pose(dt,pace,0,0,undefined,reach,lift);
    this.settleHeads(dt);
    this.keep();
    return this.hasHead(Lion) ? this.heads[Lion].node.localToWorld(v(0,-.17,-.44))
      : this.legs[1].paw.localToWorld(v(0,.015,-.14));
  }

  private pose(dt: number, pace: number, wind: number, rush: number, player?: T.Vector3, grip=0, liftBoot=0) {
    const {mind,impact,leap,stance}=this, bound=leap?.pose(mind.timer);
    const driver=(mind.state==="stalk" || leap)
      ? (this.hasHead(Lion) ? Lion : this.hasHead(Ram) ? Ram : Serpent)
      : mind.attackHead;
    const serpentStrike = driver===Serpent && mind.state!=="stalk" && !leap;
    const ramRun = driver===Ram && mind.state === "rush";
    const stalk = mind.state === "stalk";
    const {entrance}=this, still=entrance?.still ?? 0;
    const approaching = (stalk && mind.stagger<=0 && !still) || (mind.attackHead===Lion && mind.state==="wind" && wind<0.30 && pace>0.18);
    // Lower the muzzle to watch the player, draw a breath, then throw the
    // head up from the shoulders. The jaw trails the first heave of the ribs.
    const stare=ease(still,0,.33)*(1-ease(still,roarStart-.19,roarStart+.12));
    const inhale=ease(still,roarStart-.47,roarStart)*(1-ease(still,roarStart,roarStart+.32));
    const roar=ease(still,roarStart,roarStart+.28)*(1-ease(still,roarEnd-.75,roarEnd));
    const bellow=roar*(.91+.065*Math.sin(18*still)+.025*Math.sin(58*still));
    const desiredLope = this.hasHead(Lion) && approaching && !grip ? ease(pace,2.3,4.25) : 0;
    mind.lope = T.MathUtils.damp(mind.lope,desiredLope,7,dt);
    const stride = ramRun ? 1.50 : 0.65+0.39*mind.lope;
    const duty = ramRun ? 0.49 : 0.71-0.28*mind.lope;
    const cadence = approaching || ramRun ? pace / this.size + Math.abs(mind.turnRate)*0.85 : 0;
    const lastGait = mind.gaits;
    mind.gaits = (mind.gaits + dt*cadence*duty/stride) % 1;
    const beat = tau*mind.gaits;
    const effort = Math.min(1,cadence/0.95);
    const running = mind.lope*effort;
    // A canter carries the hips over the hind contacts, then the chest
    // over the staggered fore contacts, with one suspension per stride.
    const suspension = Math.sin(beat-0.85)*running;
    const rock = Math.cos(beat-0.85)*running;
    const rest = mind.state === "rest";
    const settle = rest ? 1-ease(mind.timer,0.09,this.restSeconds*0.85) : 0;
    const breath = Math.sin(this.time*2.3);
    const lion = driver===Lion;
    const swipe = lion && mind.move==="swipe";
    const sweeping = lion && mind.move==="sweep";
    const sweep = sweeping && (mind.state==="wind" || mind.state==="rush")
      ? sampleSweep(mind.state==="wind" ? wind : 1,rush,mind.sweepReach) : undefined;
    const pouncing = lion && mind.move==="bite";
    const rake = swipe ? ease(rush,0.24,0.71) : 0;
    const sweepArc = Math.PI*rake;
    const release = 1-ease(rush,0.72,1);
    const raisedPaw = sweep?.raised ?? (swipe ? wind + (1-wind)*ease(rush,0,0.20)*(1-ease(rush,0.67,1)) : 0);
    const flight = T.MathUtils.clamp((rush-0.055)/0.84,0,1);
    const airborne = pouncing ? 4*flight*(1-flight)*T.MathUtils.lerp(.64,1,ease(mind.lionTravel,.05,.45)) : 0;
    const gather = lion ? wind : 0;
    const gallop = ramRun ? Math.sin(Math.PI*rush)**0.5 : 0;
    // The forequarters catch the landing first. The hips follow through, then the
    // animal pushes its chest back up while its planted paws remain on the soil.
    const catchWeight = lion ? (sweeping ? .42 : swipe ? 0.6 : 1)*(ease(rush,0.65,1)+settle) : 0;
    const punch = serpentStrike ? (mind.state==="rush" ? ease(rush,0.16,0.62) : settle) : 0;
    const twist = sweep ? mind.lead*sweep.twist : serpentStrike ? 0.37*wind-0.30*punch :
      mind.lead*(swipe ? -0.41*raisedPaw+0.56*rake*(1-ease(rush,0.72,1)) : lion ? 0.16*gather-0.18*airborne-0.12*catchWeight : 0.12*wind-0.14*gallop);
    mind.sink = T.MathUtils.damp(mind.sink,serpentStrike ? 0.60 : driver===Ram ? 0.10 : 0,4,dt);
    mind.standingHeight=T.MathUtils.damp(mind.standingHeight,stalk?.155:0,7,dt);
    this.body.position.set(
      0.049*Math.cos(beat)*effort+mind.lead*((sweep ? -.22*sweep.raised : (swipe ? -0.20 : 0.06)*gather)-0.10*catchWeight),
      1.14+mind.standingHeight-mind.sink+0.017*breath+0.034*Math.cos(2*beat)*effort*(1-mind.lope)+0.12*suspension-0.065*running +
        0.98*airborne+.13*(sweep?.raised ?? 0)-(pouncing ? 0.37 : 0.30)*wind-0.26*catchWeight-0.13*gallop,
      0.20*wind-0.31*airborne-0.15*catchWeight-0.12*punch);
    this.body.rotation.set(
      0.043*Math.sin(2*beat)*effort*(1-mind.lope)+0.115*rock + (lion ? -0.44*gather+0.58*airborne*(1-2*rush)-0.25*catchWeight : -0.25*wind-0.19*gallop),
      twist+0.073*Math.sin(beat)*effort,
      0.083*Math.cos(beat)*effort-0.12*mind.turnRate+mind.lead*(0.10*catchWeight+0.17*raisedPaw));
    if(grip && this.hasHead(Lion)) {
      this.body.position.y-=grip*(.36-.12*liftBoot);
      this.body.rotation.x-=grip*(.31-.08*liftBoot);
    }
    if(still) {
      this.body.position.y+=.055*inhale-.055*stare-.062*roar;
      this.body.position.z+=.10*inhale-.085*roar;
      this.body.rotation.x+=.105*roar-.085*stare;
    }
    if (bound && leap) {
      // Load into the direction of the push, fold over the hips in flight,
      // then let the chest follow the first paws into the landing.
      const {arc, u, height, gather, catchWeight} = bound;
      const travel=leap.localTravel;
      this.body.position.y += height/this.size - .34*gather - .27*catchWeight;
      this.body.position.addScaledVector(travel,-.12*gather).addScaledVector(leap.landingTravel,.12*catchWeight);
      if (leap.kind==="turnaround") this.body.rotation.y+=Math.sign(leap.yawChange)*(.20*arc-.17*gather);
      const pitch=.19*gather + .30*arc*(1-2*u) - .23*catchWeight;
      this.body.rotation.x += travel.z*pitch;
      this.body.rotation.z -= travel.x*pitch;
      if (leap.kind==="sidestep") {
        // Dip over the pushing pair, then bank the rib cage over the catching pair.
        this.body.position.x+=travel.x*(-.16*gather+.13*catchWeight);
        this.body.rotation.z+=travel.x*(.16*gather-.21*arc+.10*catchWeight);
      }
    }
    if (mind.bracedClaw && (mind.state==="wind" || mind.state==="rush")) {
      // Set the far shoulder behind the paw driving the counter.
      this.body.position.y-=.14*wind;
      this.body.position.x-=mind.lead*.12*wind;
      this.body.rotation.z+=mind.lead*.12*wind;
    }
    if (impact) {
      impact.carryPose(this.numbered(this.body));
      const give=impact.force*impactPulse(impact.age,0.042,impact.duration);
      const legHit=impact.region==="foreleg" || impact.region==="hindleg";
      this.body.position.x += give*(0.14*impact.direction.x-(legHit ? 0.10*Math.sign(impact.point.x) : 0));
      this.body.position.y += give*(0.08*impact.direction.y-(legHit ? 0.22 : 0.08));
      this.body.position.z += give*0.13*impact.direction.z;
    }
    // Fore and hind girdles counter-rotate under alternating paw loads.
    // In flight the lumbar arch lengthens as the hind legs finish extending.
    const strideBend = Math.sin(beat)*effort*(1-0.66*mind.lope);
    const bank = Math.cos(beat)*effort*(1-0.55*mind.lope);
    const flex = 0.19*wind - 0.26*airborne + 0.20*catchWeight + 0.10*gallop + 0.16*suspension - .10*inhale - .09*bellow
      + (bound ? .20*bound.gather-.22*bound.arc+.17*bound.catchWeight : 0);
    const turn = T.MathUtils.clamp(mind.turnRate,-1,1);
    this.shoulders.rotation.set(-flex+0.05*bank,0.14*strideBend+0.16*turn+0.43*twist,
      0.10*bank+0.10*mind.lead*raisedPaw);
    this.ribs.rotation.set(0.04*breath+0.30*flex,0.055*strideBend+0.09*turn,0.03*bank);
    this.pelvis.rotation.set(0.74*flex-0.05*bank,-0.14*strideBend-0.18*turn-0.36*twist,-0.09*bank);
    // Rotate around each anatomical center while retaining body-space bind coordinates.
    for (const [frame,z] of [[this.shoulders,-0.72],[this.ribs,0],[this.pelvis,0.77]] as const) {
      impact?.bend(this.numbered(frame),z);
      frame.position.set(0,0,-z).applyQuaternion(frame.quaternion);
      frame.position.z+=z;
      frame.updateMatrix();
    }
    // A deep serpent crouch can put the shoulder so low that even a fully
    // folded neck cannot clear the lion's jaw. Carry the weight on the
    // forelegs here, before solving planted paws and skinning the rib cage.
    if(this.hangs(Lion)) {
      const rise=this.hanging[Lion].minimumMountHeight-this.shoulders.localToWorld(lionShoulder.clone()).y;
      if(rise>0) {
        const lift=v(0,rise*ease(rise,0,.15)/this.size,0)
          .applyQuaternion(this.body.getWorldQuaternion(new T.Quaternion()).invert());
        this.shoulders.position.add(lift);
        this.ribs.position.addScaledVector(lift,.48);
        this.shoulders.updateMatrix();
        this.ribs.updateMatrix();
      }
    }
    const unpitch = this.body.quaternion.clone().invert();
    this.root.updateWorldMatrix(true,false);
    // Where this bound goes is the same for all four paws.
    const travel=leap?.localTravel, landing=leap?.landingTravel;
    for (const [i,leg] of this.legs.entries()) {
      const {hip,knee,paw,rear,side} = leg;
      // The hind pair initiates the bound; the leading forepaw lands last.
      const canterOffset = rear ? (side<0 ? -0.03 : 0.81) : (side<0 ? -0.46 : 0.65);
      const cycle = (1+mind.gaits+T.MathUtils.lerp(leg.offset,canterOffset,mind.lope))%1;
      const mount=lionMounts[i];
      hip.position.copy(mount);
      const home = v(mount.x+side*(rear?.018:.048),.044,mount.z+(rear?.115:.025));
      const anchor = this.root.localToWorld(home.clone());
      if (!leg.initialized || leg.planted.distanceToSquared(anchor)>36) {
        leg.planted.copy(anchor);
        leg.stepping=false;
        leg.initialized=dt>0;
      }
      if (approaching && !(raisedPaw>0 && !rear && side===mind.lead) && !leg.stepping && cycle>=duty && (leg.previousCycle<duty || leg.planted.distanceTo(anchor)>0.26)) {
        leg.from.copy(leg.planted);
        const swingTime = (1-cycle)*stride/(duty*Math.max(0.25,cadence));
        const ahead = home.clone().applyAxisAngle(up,T.MathUtils.clamp(mind.turnRate*swingTime,-0.42,0.42));
        const advance = pace*swingTime/this.size;
        ahead.z -= (grip ? -1 : 1)*(advance + 0.5*stride*Math.min(1,pace/1.5));
        leg.to.copy(this.root.localToWorld(ahead));
        leg.stepping=true;
      }
      let plantedStep = false;
      let lift = 0;
      if (leg.stepping && still) {
        // Finish the last suspended step even though travel has ceased.
        leg.planted.lerpVectors(leg.from,leg.to,ease(still,0,.22));
        if(still>=.22) { leg.stepping=false; plantedStep=true; }
      } else if (leg.stepping) {
        if (cycle<duty || !approaching) {
          if (approaching) {
            leg.planted.copy(leg.to);
            plantedStep = true;
          }
          leg.stepping=false;
        } else {
          const t = (cycle-duty)/(1-duty);
          lift = Math.sin(Math.PI*t);
          leg.planted.lerpVectors(leg.from,leg.to,ease(t,0,1));
          leg.planted.y+=(0.17+0.14*mind.lope)*this.size*lift*(1.28-0.56*t);
        }
      }
      leg.previousCycle=cycle;
      const target = this.root.worldToLocal(leg.planted.clone());
      if (!stalk && !leg.stepping) {
        target.y=T.MathUtils.damp(target.y,home.y,18,dt);
      }
      if (leap && bound && travel && landing) {
        const leading=T.MathUtils.clamp(.5+.5*(travel.x*side+travel.z*(rear ? 1 : -1)),0,1);
        const releaseAt=leap.takeoff-.045-.17*leading;
        const landingLead=T.MathUtils.clamp(.5+.5*(landing.x*side+landing.z*(rear ? 1 : -1)),0,1);
        const contactAt=leap.touchdown+.080*(1-landingLead);
        const open=ease(mind.timer,releaseAt,releaseAt+.13);
        const reach=ease(mind.timer,contactAt-.16,contactAt);
        const tuck=Math.sin(Math.PI*bound.u)*(rear ? .54 : .37);
        const extension=.22*bound.arc*(2*bound.u-1);
        const folded=home.clone().addScaledVector(travel, extension);
        folded.y+=bound.height/this.size+tuck+.10*(1-leading)*Math.sin(Math.PI*open);
        folded.z+=tuck*(rear ? -.51 : .47);
        if(leap.kind==="sidestep")
          folded.x+=travel.x*(.28*leading*bound.arc-.13*(1-leading)*tuck);
        target.copy(this.root.worldToLocal(leg.from.clone())).lerp(folded,open);
        target.lerp(this.root.worldToLocal(leg.to.clone()),reach);
        const pushing=Math.abs(travel.x)>Math.abs(travel.z) ? travel.x*side<0 : (rear ? travel.z<0 : travel.z>0);
        const catching=Math.abs(landing.x)>Math.abs(landing.z) ? landing.x*side>0 : (rear ? landing.z>0 : landing.z<0);
        if (mind.timer>=leap.takeoff && mind.timer-dt<leap.takeoff && pushing)
          this.paw(leg.from,"push",leap.travelYaw,leap.speed);
        if (mind.timer>=contactAt && !leg.landed) {
          leg.landed=true;
          if (catching) this.paw(leg.to,"land",leap.travelYaw,leap.speed);
        }
        lift=tuck;
      } else if (sweep && !rear && side===mind.lead) {
        // Keep the supporting paws planted while the free paw opens, extends
        // around the shoulder, then catches the animal's weight out in front.
        const plant=this.root.worldToLocal(leg.from.clone());
        const catchStep=ease(rush,.72,1);
        plant.lerp(home.clone().add(v(-side*.20,0,-.34)),catchStep);
        target.copy(plant).lerp(v(side*sweep.x,sweep.y,sweep.z),sweep.raised);
      } else if (swipe && !rear && side===mind.lead && (mind.state==="wind" || mind.state==="rush")) {
        // Lift the attacking shoulder, open the paw outside the chest, then
        // rake across the midline. The opposite forepaw carries the chest.
        const follow = rake*release;
        const goal = home.clone().add(v(side*(0.76*Math.cos(sweepArc)*raisedPaw-0.19*follow),
          raisedPaw*(0.93-0.47*rake)+0.10*Math.sin(sweepArc),
          -.18*raisedPaw-.14*follow));
        goal.z=T.MathUtils.lerp(goal.z,-mind.swipeReach,Math.sin(sweepArc));
        target.copy(this.root.worldToLocal(leg.from.clone())).lerp(goal,Math.max(wind,ease(rush,0,0.13)));
      } else if (pouncing && mind.state==="rush" && !leg.landed) {
        // Trail the toes after push-off, fold the hock under the belly,
        // then catch on one forepaw while the hindquarters are still moving.
        const contact = rear ? (side===mind.lead ? 0.995 : 0.96) : (side===mind.lead ? 0.85 : 0.91);
        const swing = Math.min(1,rush/contact);
        const tuck = Math.sin(Math.PI*swing);
        const reach = ease(swing,rear ? 0.24 : 0.16,rear ? 0.85 : 0.64);
        const takeoff = ease(swing,rear ? 0.075 : 0,rear ? 0.35 : 0.16);
        const pawZ = rear ? 0.85-1.20*reach : 0.22-(side===mind.lead ? 1.03 : 0.83)*reach;
        target.copy(this.root.worldToLocal(leg.from.clone()));
        target.lerp(home.clone().add(v(side*0.075,tuck*(rear ? 1.40 : 1.07),pawZ)),takeoff);
        if(rush>=contact) {
          leg.landed=true;
          if(!rear) this.paw(this.root.localToWorld(target.clone()),"land",this.root.rotation.y,headProfiles[Lion].speed*mind.lionTravel);
        }
      } else if (ramRun) {
        // Paired hind push, then staggered fore contacts in a transverse gallop.
        const offset = (rear ? 0.04 : 0.55)+(side===mind.lead ? 0.09 : 0);
        const phase = (mind.gaits+offset)%1;
        const previous=(lastGait+offset)%1;
        plantedStep = phase < previous;
        if(rear && previous<duty && phase>=duty && pace>1.5)
          this.paw(paw.getWorldPosition(v()),"push",this.root.rotation.y,pace);
        const flight = Math.max(0,(phase-duty)/(1-duty));
        lift=Math.sin(Math.PI*flight);
        const reach = phase<duty ? phase/duty-0.5 : 0.5-ease(flight,0,1);
        target.lerp(home.clone().add(v(0,0.43*lift,stride*reach)),ease(rush,0,0.12));
      }
      // Replant a supporting paw when turning during the tell would pull
      // the shoulder too far from its foothold. Diagonal pairs step in turn.
      if (lion && mind.state==="wind" && (rear || pouncing || side!==mind.lead)) {
        const phase=mind.timer/this.attackProfile.wind;
        const first=rear ? side===mind.lead : side!==mind.lead;
        const start=first ? .13 : .45;
        if(!leg.pivotStep && phase>=start && phase<start+.18 &&
            Math.abs(this.root.rotation.y-mind.lionStartYaw)>.13 && leg.planted.distanceTo(anchor)>.34) {
          leg.pivotStep={from:leg.planted.clone(),to:anchor,start:mind.timer};
          leg.stepping=false;
        }
        if(leg.pivotStep) {
          const foot=leg.pivotStep, u=T.MathUtils.clamp((mind.timer-foot.start)/.19,0,1);
          const plant=foot.from.clone().lerp(foot.to,ease(u,0,1));
          plant.y+=.16*Math.sin(Math.PI*u);
          target.copy(this.root.worldToLocal(plant));
        }
      } else leg.pivotStep=undefined;
      const step=leg.brace;
      if (step && impact?.footworkAge!==undefined) {
        const progress=ease(impact.footworkAge,step.begin,step.finish);
        leg.planted.lerpVectors(step.start,step.end,progress);
        leg.planted.y+=step.lift*Math.sin(Math.PI*progress);
        target.copy(this.root.worldToLocal(leg.planted.clone()));
        if (progress>=1 && !step.landed) {
          step.landed=true;
          if(step.lift>0.08) this.paw(leg.planted,"step",this.root.rotation.y,1.6*impact.force);
        }
      }
      if (!stalk) leg.planted.copy(this.root.localToWorld(target.clone()));
      if (plantedStep) this.paw(leg.planted,"step",this.root.rotation.y,pace);
      if(grip && !this.hasHead(Lion) && !rear && side>0)
        target.lerp(v(.22,.06+.09*liftBoot,-1.08),grip);
      const padPressure=1-ease(target.y,.07,.25);
      // The feline scapula glides across the ribs as the paw reaches out.
      // The thorax hangs between the two loaded forelimbs during support.
      if(!rear){
        hip.position.z+=T.MathUtils.clamp(.19*(target.z-home.z),-.085,.08);
        hip.position.y+=(.025*lift-.018*padPressure)*effort;
      }
      const girdle = rear ? this.pelvis : this.shoulders;
      target.sub(this.body.position).applyQuaternion(unpitch).sub(girdle.position)
        .applyQuaternion(girdle.quaternion.clone().invert()).sub(hip.position);
      // Solve lateral placement too, so the planted foot remains fixed on a turn.
      const roll = Math.atan2(target.x,-target.y);
      const down=Math.hypot(target.x,target.y);
      const shin=rear ? 0.62 : 0.65, pastern=rear ? 0.34 : 0.22;
      const toeOff = approaching ? Math.sin(Math.PI*T.MathUtils.clamp((cycle-duty*0.67)/(duty*0.33),0,1)) : 0;
      const basePitch=this.body.rotation.x+girdle.rotation.x;
      const anklePitch=(rear ? 0.54 : 0.12) - basePitch + 0.28*toeOff -
        (rear ? 0.87 : 0.72)*lift + airborne*(rear ? -0.94 : 0.35);
      // Solve the elbow/stifle to the ankle; the final link sets the toe angle.
      const ankleDown=down-pastern*Math.cos(anklePitch);
      const ankleZ=target.z+pastern*Math.sin(anklePitch);
      const upper=-knee.position.y;
      const dist=T.MathUtils.clamp(Math.hypot(ankleDown,ankleZ),0.19,upper+shin-0.001);
      const bend=Math.acos(T.MathUtils.clamp((dist*dist-upper**2-shin**2)/(2*upper*shin),-1,1))*(rear ? -1 : 1);
      const swing=Math.atan2(-ankleZ,ankleDown)-Math.atan2(shin*Math.sin(bend),upper+shin*Math.cos(bend));
      hip.rotation.set(swing,0,roll);
      knee.rotation.set(bend,0,0);
      leg.ankle.rotation.set(anklePitch-swing-bend,0,0);
      const wrist = swipe && !rear && side===mind.lead ? raisedPaw*(0.90-1.70*rake) : 0;
      paw.rotation.set(-anklePitch-basePitch+lift*0.58+airborne*(rear ? -0.57 : 0.28)+wrist,
        -side*0.43*wrist,-roll-this.body.rotation.z-girdle.rotation.z);
      const rakeLoad=!rear && side===mind.lead ? raisedPaw : 0;
      stance.pawLoads[i].set(padPressure*(1-lift),Math.max(rakeLoad,swipe?0:toeOff*.32));
      if(sweep && !rear && side===mind.lead) {
        const spread=new T.Quaternion().setFromEuler(new T.Euler(
          .16-.51*sweep.arc,-side*sweep.angle,-side*(.23+.20*sweep.arc),"YXZ"));
        const parent=leg.ankle.getWorldQuaternion(new T.Quaternion());
        spread.premultiply(this.root.quaternion).premultiply(parent.invert());
        paw.quaternion.slerp(spread,sweep.raised);
      }
    }
    const bite = pouncing ? ease(rush,0.43,0.62)*(1-ease(rush,0.81,1)) : 0;
    const low = Math.max(wind,airborne,catchWeight,settle,gallop);
    if(!this.hangs(Lion)) {
      const neck=this.necks[Lion].node;
      neck.position.set(lionShoulder.x,lionShoulder.y-.32*low,lionShoulder.z-.27*bite);
      neck.rotation.set(.055*breath-.10*rock+.18*gather-1.04*bite-.82*catchWeight,
        -.12-.7*twist+mind.lead*(.26*gather-.12*bite),0);
      if(grip){
        neck.rotation.y*=1-grip;
        neck.rotation.x-=grip*(.72-.27*liftBoot);
        neck.position.y-=grip*.07;
      }
      if(entrance) {
        neck.rotation.y+=(.12+entrance.look)*ease(still,0,.32)*(1-ease(still,roarEnd-.5,roarEnd));
        neck.rotation.x+=.43*bellow-.02*stare+.08*inhale;
        neck.position.z-=.085*stare+.12*roar;
      }
      if(bite>0) {
        // Drive the muzzle from the shoulder into the committed chest-height
        // target as the forequarters descend. Keep the neck inside its range.
        const muzzle=this.heads[Lion].node.localToWorld(v(0,-.17,-.44));
        const axis=this.shoulders.worldToLocal(muzzle).sub(neck.position).normalize();
        const desired=this.shoulders.worldToLocal(mind.lionAim.clone()).sub(neck.position).normalize();
        const angle=axis.angleTo(desired);
        const rotation=new T.Quaternion().setFromUnitVectors(axis,desired);
        rotation.slerp(identityRotation,1-bite*Math.min(1,.75/Math.max(.001,angle)));
        neck.quaternion.premultiply(rotation);
      }
    }
    if(this.hasHead(Ram)) {
      const loading=driver===Ram && mind.state==="wind";
      const brace=loading ? ease(wind,.08,.88) : ramRun ? 1-.5*ease(rush,.66,1) : driver===Ram ? .5*settle : 0;
      const lift=loading ? .24*Math.sin(Math.PI*ease(wind,0,.52)) : 0;
      const nod=effort*(.12*Math.sin(2*beat-.6)*(1-mind.lope)-.18*rock);
      this.ramMotion.pose(dt,player,this.time,{nod,bank:-.14*bank,brace,lift,
        watchFlank:stalk && !leap && mind.stagger===0 && this.hasHead(Lion)});
      const skull=this.heads[Ram].node;
      impact?.carryPose(this.numbered(skull));
      // Rotate about the atlas joint, keeping the poll seated in the neck.
      skull.position.copy(ramHeadCenter).sub(ramJoint).applyQuaternion(skull.quaternion).add(ramJoint);
    }
    if (this.hasHead(Lion)) {
      const gape=Math.max(gather,airborne)*(1-bite);
      this.jaws.get(Lion)!.node.rotation.set(.145+.035*bite-(sweeping?.73:swipe?.54:1.03)*gape-.023*breath-.14*inhale-1.05*bellow
        -.58*grip*(1-.84*liftBoot),0,0);
    }
    if (this.hasHead(Serpent)) this.jaws.get(Serpent)!.node.rotation.set(-0.04-(serpentStrike ? 0.60*wind+0.32*punch : 0.03*breath),0,0);
    if (impact) {
      const headWave=impact.force*impactPulse(impact.age,impact.region==="muzzle" ? 0 : 0.082,impact.duration);
      for(const [i,neck] of this.necks.entries()) {
        if(this.hangs(i)) continue;
        impact.carryPose(this.numbered(neck.node));
        const localHit=impact.face===i;
        neck.node.rotateY(-impact.direction.x*headWave*(localHit ? 0.50 : 0.13));
        neck.node.rotateX(impact.direction.y*headWave*(localHit ? 0.43 : 0.09));
      }
      if(this.hasHead(Lion)) {
        const jaw=this.jaws.get(Lion)!.node;
        impact.carryPose(this.numbered(jaw));
        jaw.rotation.x-=headWave*(impact.face===0 ? 0.39 : 0.11);
      }
    }
    this.trunkContact.update(this.body);
    if (this.hasHead(Serpent)) this.poseSerpent(dt, pace, wind, rush, player);
    else this.slackSerpent(dt);
  }

  private poseSerpent(dt: number, pace: number, wind: number, rush: number, player?: T.Vector3) {
    const {mind} = this;
    const striking = mind.attackHead===Serpent && mind.state!=="stalk" && !this.leap;
    const coil = striking ? wind : 0;
    const extension = !striking ? 0 : mind.state === "rush" ? ease(rush,0.16,0.61)
      : mind.state === "rest" ? 1-ease(mind.timer,0.12,0.85) : 0;
    mind.snakeBeat += dt*(2.15 + 0.18*pace);
    const wave = mind.snakeBeat;
    const free = 1-Math.max(coil,extension);
    const rootYaw = this.root.rotation.y;
    const muzzle = v(1.20 + 0.42*Math.sin(wave)*free + 0.24*coil,
      1.60 + 0.23*Math.sin(wave*0.72)*free + 0.32*coil,
      -0.30 + 0.39*Math.cos(wave*0.86)*free + 0.40*coil);
    // Route the coil around the target's side of the haunches before release.
    // The bite then follows the aim captured at windup, including behind the hips.
    const prepare=striking ? (mind.state==="wind" ? coil : mind.state==="rush" ? 1 : 1-ease(mind.timer,.12,.85)) : 0;
    const side=mind.serpentSide;
    const aimDir=v(mind.serpentAim.x,0,mind.serpentAim.z-1.16).normalize();
    const cocked=v(side*1.30,1.88,1.08+.55*aimDir.z);
    muzzle.lerp(cocked,prepare).lerp(v(mind.serpentAim.x,.47,mind.serpentAim.z),extension);
    const worldHead = this.root.localToWorld(muzzle.clone());
    const focus = striking
      ? this.root.localToWorld(v(mind.serpentAim.x,0.47,mind.serpentAim.z))
      : player?.clone().add(v(0,1.0,0));
    const sight = focus ? focus.sub(worldHead) : v(0,0,-1);
    // At full extension the nose has arrived at the target. Keep looking
    // down the line of the bite through contact instead of looking backwards.
    if (extension>0.70) sight.copy(v(mind.serpentAim.x-cocked.x,-.9,mind.serpentAim.z-cocked.z).applyAxisAngle(up,rootYaw));
    const desiredYaw = Math.atan2(-sight.x,-sight.z) + free*(0.35*Math.sin(wave*0.91)+0.14*Math.sin(wave*1.69));
    if (!Number.isFinite(mind.gazeYaw) || dt===0) mind.gazeYaw=desiredYaw;
    const yawError = desiredYaw-mind.gazeYaw;
    mind.gazeYaw += Math.atan2(Math.sin(yawError),Math.cos(yawError))*(-Math.expm1(-dt*(striking ? 14 : 4.1)));
    const pitch = T.MathUtils.clamp(Math.atan2(sight.y,Math.hypot(sight.x,sight.z)),-0.87,0.56);
    mind.gazePitch=T.MathUtils.damp(mind.gazePitch,pitch+0.12*Math.sin(wave)*free,6,dt);
    const heading = new T.Euler(mind.gazePitch,mind.gazeYaw-rootYaw,0.08*Math.sin(wave-0.5)*free,"YXZ");
    const gaze = v(0,0,-1).applyEuler(heading);
    const base = v(0,1.32,1.16);
    // Successive bends crest at different times. A turn drags the middle
    // loop behind the hips while the last neck segment leads into the gaze.
    const curl = (phase: number) => Math.sin(wave-phase)*free;
    const bend = T.MathUtils.clamp(mind.turnRate,-1,1)*0.36;
    const curve = new T.CatmullRomCurve3([
      base,
      v(0.40+0.21*curl(3.2)-bend,base.y+0.10,1.91+0.17*curl(2.8)).lerp(v(side*.38,1.44,1.86),prepare),
      v(1.11+0.42*curl(2.2)-bend,1.18+0.20*curl(2.4),1.28)
        .lerp(v(side*(1.13+.26*coil),1.46,1.40+.45*aimDir.z*extension),prepare),
      v(1.16+0.35*curl(1.12)+0.30*coil,1.52+0.26*curl(1.6)-0.67*extension,
        0.51+0.30*curl(1.4)).lerp(v(side*1.46,1.54,1.12+.5*aimDir.z)
          .lerp(v(mind.serpentAim.x,.80,mind.serpentAim.z),.64*extension),prepare),
      muzzle.clone().addScaledVector(gaze,-0.35),
      muzzle,
    ]);
    curve.arcLengthDivisions=36;
    // The curve is the posture the muscles are trying to hold. Transport it
    // with the pelvis, then let inertia and gravity determine the visible skin.
    this.pelvis.updateWorldMatrix(true,false);
    const welded=v(), neutral=v(), carried=v();
    const baseTravel=this.pelvis.localToWorld(v(0,.18,1.16)).sub(this.root.localToWorld(base.clone()));
    const count=this.tail.length;
    for(let i=0;i<=count;i++) {
      const t=i/count, sample=curve.getPointAt(t,neutral);
      welded.copy(sample); welded.y-=1.14; welded.applyMatrix4(this.pelvis.matrixWorld);
      neutral.applyMatrix4(this.root.matrixWorld);
      carried.copy(neutral).add(baseTravel).lerp(welded,1-.73*t);
      this.snake.goals[i].copy(carried).lerp(neutral,extension*t*t);
      this.snake.drive[i]=1+.8*(1-t)**2+extension*8*t**3;
    }
    this.snake.advance(dt,48+170*extension,5.4+9*extension,8.2,this.snakeContact);
    this.drawSnake(heading,extension);
  }

  private slackSerpent(dt:number) {
    // With no muscle left, only the root of the tail still has somewhere to be.
    const {goals,lastGoals}=this.snake;
    this.pelvis.localToWorld(goals[0].set(0,.18,1.16));
    for(let i=1;i<goals.length;i++) goals[i].copy(lastGoals[i]);
    this.snake.advance(dt,0,3.4,16,this.snakeContact);
    this.drawSnake();
  }

  private snakeContact=(p:T.Vector3,i:number)=>{
    if(i>2) this.trunkContact.outside(p,.075);
    const floor=this.size*(i===this.tail.length ? .16 : .105);
    p.y=Math.max(floor,p.y);
  };

  private drawSnake(heading?:T.Euler,extension=0) {
    const inverse=this.root.matrixWorld.clone().invert();
    const points=this.snake.points, forward=v(0,0,-1);
    const previous=points[0].clone().applyMatrix4(inverse),next=v(), link=v();
    const side=v(1,0,0).applyQuaternion(this.pelvis.quaternion).applyQuaternion(this.body.quaternion);
    const basis=new T.Matrix4(), back=v(), vertical=v();
    for(let i=0;i<this.tail.length;i++) {
      next.copy(points[i+1]).applyMatrix4(inverse);
      link.subVectors(next,previous);
      const node=this.tail[i].node;
      node.position.lerpVectors(previous,next,.5);
      node.scale.z=link.length()/.32;
      link.normalize(); back.copy(link).negate();
      side.addScaledVector(back,-side.dot(back));
      if(side.lengthSq()<.001) side.crossVectors(up,back);
      side.normalize();
      node.quaternion.setFromRotationMatrix(basis.makeBasis(side,vertical.crossVectors(back,side),back));
      previous.copy(next);
    }
    const head=this.heads[Serpent].node;
    head.position.copy(next);
    if(heading) {
      head.quaternion.setFromEuler(heading);
      const gaze=forward.clone().applyQuaternion(head.quaternion);
      const swing=new T.Quaternion().setFromUnitVectors(gaze,link);
      head.quaternion.premultiply(new T.Quaternion().slerp(swing,.40*(1-extension)));
    }else{
      head.quaternion.setFromUnitVectors(forward,link);
    }
  }

  private observeHeads(dt:number) {
    const {lastMass,massVelocity,lastCenter,velocity:carried}=this.stance;
    const center=this.body.getWorldPosition(this.sampleMass);
    if(dt>0 && dt<=.20 && center.distanceToSquared(lastCenter)<9) {
      const velocity=v().subVectors(center,lastCenter).multiplyScalar(1/dt).clampLength(0,16);
      carried.lerp(velocity,1-Math.exp(-30*dt));
    } else carried.set(0,0,0);
    lastCenter.copy(center);
    for(let i=0;i<2;i++) {
      const point=this.heads[i].node.localToWorld(this.sampleMass.copy(massCenters[i]));
      if(dt>0 && dt<=.20 && point.distanceToSquared(lastMass[i])<16) {
        massVelocity[i].lerp(v().subVectors(point,lastMass[i]).multiplyScalar(1/dt),1-Math.exp(-25*dt));
      } else massVelocity[i].set(0,0,0);
      lastMass[i].copy(point);
    }
  }

  private hangs(i:number) { return Hanging.has(headAt(i)); }
  private settleHeads(dt:number) {
    for(const [i,head] of this.hanging.entries()) if(this.hangs(i)) head.update(dt);
    this.bendSkin();
    this.observeHeads(dt);
  }

  private trackLion(dt:number, player:T.Vector3, wind:number) {
    const {mind}=this;
    const bite=mind.move==="bite", sweep=mind.move==="sweep";
    const profile=this.attackProfile;
    if(wind<.80) {
      const timeToContact=(1-wind)*profile.wind+(bite ? .69 : .48)*profile.rush;
      mind.lionAim.copy(this.tactics.predict(player,Math.min(.95,timeToContact),bite ? 2.3 : 1.65));
      mind.lionAim.y=this.root.position.y+1.22+T.MathUtils.clamp(player.y-this.root.position.y,0,.36);
    }
    // Pivot over the supporting paws while gathering. The final plant fixes
    // the attack lane even if the player reverses or dodges during release.
    const offset=mind.lionAim.clone().sub(this.root.position);
    const yaw=Math.atan2(-offset.x,-offset.z)+(sweep ? .24*mind.lead : 0);
    const bearing=yaw-mind.lionStartYaw;
    const pivot=T.MathUtils.clamp(Math.atan2(Math.sin(bearing),Math.cos(bearing)),-1.08,1.08);
    const turn=T.MathUtils.clamp(10*(mind.lionStartYaw+pivot-this.root.rotation.y),-2.65,2.65);
    this.root.rotation.y+=turn*(1-ease(wind,.80,.94))*dt;

    const local=this.root.worldToLocal(mind.lionAim.clone());
    const forward=-local.z*this.size;
    if(bite) {
      // At the descending bite the muzzle leads the root by about three
      // world units. Scale the push from the hind legs to cover the balance.
      mind.lionTravel=T.MathUtils.clamp((forward-3.05)/6.15,.06,1.16);
      return;
    }
    mind.clawStep=T.MathUtils.clamp((forward-3.45)*1.05+.49,.04,1.85);
    const remaining=forward/this.size-mind.clawStep*ease(.48,0,.72)/this.size;
    // Place the wrist short of the target so the moving toes cross it.
    mind.swipeReach=T.MathUtils.clamp(remaining-.27,.46,2.09);
    mind.sweepReach=T.MathUtils.clamp(Math.hypot(local.x-.08*mind.lead,remaining-.73)-.22,.47,1.49);
  }

  private chooseAttack(distance:number,facing:number):ChimeraHead|undefined {
    const {mind}=this;
    const lion=this.hasHead(Lion), ram=this.hasHead(Ram), serpent=this.hasHead(Serpent);
    if(serpent && distance<5.2 && (facing<.64 || (!lion && (!ram || distance<4.6)))) return Serpent;
    const closingForClaws=this.tactics.seekClaws && distance>=4.6 && mind.timer<1.85;
    if(lion && !closingForClaws && ((distance<7.05 && facing>.77) || (distance<4.35 && facing>.06))) return Lion;
    // With live forequarters, close the gap to bite distance between charges.
    // A lone ram can still use its horns at close range.
    if(ram && distance<12.4 && facing>.89 && (!lion || (distance>=8.1 && this.tactics.chargeReady))) return Ram;
    if(serpent && !lion && distance<5.2) return Serpent;
  }

  private beginLeap(kind:LeapKind,player:T.Vector3) {
    const {mind,legs,root}=this;
    // After a committed claw, spring across to a pouncing angle. After a
    // missed bite, cut the corner into claw range. The player can change
    // the opening while the chimera is airborne.
    const nextReach=mind.state==="rest" && mind.attackHead===Lion
      ? (mind.move==="bite" ? 4.25 : 5.6) : undefined;
    const leap=Bounding.add(chimera,this.tactics.planLeap(kind,root.position,root.rotation.y,player,
      this.hasHead(Ram),this.hasHead(Lion),nextReach));
    mind.state=kind==="sidestep" ? "sidestep" : "disengage";
    mind.timer=mind.turnRate=mind.approachSpeed=0;
    mind.hit=false;
    const landingYaw=leap.facing(leap.touchdown);
    for(const leg of legs) {
      const {hip,paw,rear,side}=leg;
      paw.getWorldPosition(leg.from);
      leg.stepping=leg.landed=false;
      leg.brace=undefined;
      leg.to.set(hip.position.x+side*(rear?.018:.048),.044,hip.position.z+(rear?.115:.025))
        .multiplyScalar(this.size).applyAxisAngle(up,landingYaw).add(leap.end);
    }
  }

  private walkIn(entry:NonNullable<Chimera["entrance"]>,dt:number,dist:number,diff:number) {
    const {mind}=this;
    const turn=Math.atan2(Math.sin(diff),Math.cos(diff));
    // Limit the walk even if the fighter sprints away during the reveal.
    if(entry.still>0 || dist<=stareDistance || mind.timer>=(entry.walkSeconds ?? 4.8)) {
      if(!entry.still) for(const leg of this.legs) {
        if(leg.stepping) leg.from.copy(leg.planted);
      }
      entry.still+=dt;
      entry.look=T.MathUtils.damp(entry.look,T.MathUtils.clamp(turn,-.72,.72),7,dt);
      mind.approachSpeed=mind.turnRate=0;
      return 0;
    }
    mind.turnRate=T.MathUtils.damp(mind.turnRate,T.MathUtils.clamp(turn*2,-1.3,1.3),6,dt);
    this.root.rotation.y+=mind.turnRate*dt;
    const yaw=this.root.rotation.y;
    const brake=ease(dist,stareDistance,stareDistance+1.5)*(1-ease(mind.timer,4.15,4.8));
    // Meet the end of the phrase with planted feet. Leave the stare and
    // roar at their performed speeds, and let a rushing player cut in.
    const stride=entry.walkSeconds
      ? T.MathUtils.clamp((dist-stareDistance)/Math.max(.2,entry.walkSeconds-mind.timer),.28,2.13)
      : .48+1.65*brake;
    const pace=stride*ease(mind.timer,0,.48)*Math.max(0,Math.cos(turn));
    this.root.position.x-=Math.sin(yaw)*pace*dt;
    this.root.position.z-=Math.cos(yaw)*pace*dt;
    mind.approachSpeed=pace;
    return pace;
  }

  // ---- One tick of the fight
  // Returns the hit when an attack reaches whoever it hunts.
  update(dt: number, player: T.Vector3, posture:SwordPosture="idle", playerYaw?:number, targetAlive=true) {
    const {mind,tactics,flinches}=this;
    let attackCue: "windup" | "release" | undefined;
    const previousStill=this.entrance?.still ?? 0;
    mind.timer += dt;
    if (this.impact) {
      const hit=this.impact;
      hit.age+=dt;
      if (hit.footworkAge!==undefined) hit.footworkAge+=dt;
      if (mind.landingStagger===0 && Math.min(hit.age,hit.footworkAge ?? hit.age)>=hit.duration) {
        ChimeraBlow.remove(chimera);
        for (const leg of this.legs) leg.brace=undefined;
      }
    }
    // Remove additive flinches before solving this frame's normal articulated pose.
    flinches.keep(f=>{
      const node=this.joints[f.joint];
      node.position.sub(f.offset);
      node.quaternion.multiply(f.rotation.invert());
      f.offset.set(0,0,0);
      f.rotation.identity();
      f.age += dt;
      return f.age < 0.46;
    });
    const driver=mind.attackHead;
    const def=this.attackProfile,
      p = this.root.position;
    const dx = player.x - p.x,
      dz = player.z - p.z,
      dist = Math.hypot(dx, dz);
    let pace = 0;
    const target = Math.atan2(-dx,-dz);
    const diff = target-this.root.rotation.y, facing=Math.cos(diff);
    const exposedRear = !this.hasHead(Serpent) && dist<7.4 && facing<-.18;
    tactics.observe(dt,player,p,posture,exposedRear,playerYaw);
    const recovering=mind.state==="rest" && mind.timer>=this.restSeconds*.78;
    if (targetAlive && !this.entrance && mind.stagger===0 && (mind.state==="stalk" || recovering)) {
      const kind=tactics.chooseLeap(dist,facing,recovering,this.hasHead(Lion),this.hasHead(Serpent));
      if(kind) this.beginLeap(kind,player);
    }
    if (this.leap) {
      const leap=this.leap;
      p.copy(leap.start).addScaledVector(leap.direction,leap.distance(mind.timer));
      this.root.rotation.y=leap.facing(mind.timer);
      if (mind.timer>=leap.finish) {
        Bounding.remove(chimera);
        mind.state="stalk";
        mind.timer=.46;
        if(mind.landingStagger>0 && this.impact) this.planBrace(this.impact);
        mind.stagger=mind.landingStagger;
        mind.landingStagger=0;
      }
    } else if (mind.stagger > 0) {
      mind.stagger = Math.max(0,mind.stagger-dt);
      p.addScaledVector(mind.staggerSpeed,-Math.expm1(-8*dt)/8);
      mind.staggerSpeed.multiplyScalar(Math.exp(-8*dt));
      // Regaining its footing already gives the player a recovery window.
      // Reassess the next attack promptly after that stagger has played.
      mind.timer = mind.stagger===0 && mind.state==="stalk" ? .64 : 0;
    } else if (mind.state === "stalk" && !targetAlive) {
      mind.approachSpeed = 0;
    } else if (this.entrance) {
      pace=this.walkIn(this.entrance,dt,dist,diff);
    } else if (mind.state === "stalk") {
      const choice=this.chooseAttack(dist,facing);
      // A watching tail covers the blind side while the body holds its bearing.
      const pursuit=tactics.pursuitYaw(dx,dz,dist)-this.root.rotation.y;
      const turn = choice===Serpent ? 0 : T.MathUtils.clamp(Math.atan2(Math.sin(pursuit),Math.cos(pursuit))*2.2,-1.4,1.4);
      mind.turnRate=T.MathUtils.damp(mind.turnRate,turn,6,dt);
      this.root.rotation.y+=mind.turnRate*dt;
      pace=dist<3.5 || choice===Serpent ? .3 : this.hasHead(Lion) ? 2.25+2.85*ease(dist,6.7,11) : 2.5;
      if(choice===Lion && dist>=4.7) pace=.58;
      if(choice===Ram) pace=.72;
      if (dist > 1e-4) {
        const facing = this.root.rotation.y;
        mind.approachSpeed=T.MathUtils.damp(mind.approachSpeed,pace*Math.max(0,Math.cos(target-facing)),3,dt);
        pace=mind.approachSpeed;
        p.x -= Math.sin(facing)*pace*dt;
        p.z -= Math.cos(facing)*pace*dt;
      }
      if (mind.timer>(posture==="recovery" ? .53 : .75)/mind.strength && choice!==undefined) {
        mind.attackHead=choice;
        if(choice===Serpent) {
          mind.serpentAim.copy(this.root.worldToLocal(tactics.predict(player,.18,.63))).setY(0).clampLength(.45,2.85);
          mind.serpentSide=mind.serpentAim.x<-.12 ? -1 : 1;
        } else if(choice===Ram) {
          tactics.chargeCommitted();
          // Line the offset horns up with the committed lane during the tell.
          const aim=tactics.predict(player,.28,1.55).sub(p);
          const hornRange=Math.hypot(aim.x,aim.z);
          const offset=Math.min(.90,hornRange*.32);
          mind.chargeYaw=Math.atan2(-aim.x,-aim.z)-Math.asin(offset/Math.max(hornRange,.01));
          mind.chargePace=T.MathUtils.clamp((hornRange-2.0)/6.2,.28,1.65);
        }
        mind.turnRate=0;
        if(choice!==Lion)mind.approachSpeed=0;
        mind.lead *= -1;
        if (choice===Lion) {
          mind.lionStartYaw=this.root.rotation.y;
          const projected=tactics.predict(player,.70,1.4);
          const reach=dist+T.MathUtils.clamp(Math.hypot(projected.x-p.x,projected.z-p.z)-dist,-.9,.9);
          const flankSweep=dist<4.35 && Math.abs(Math.sin(diff))>.41;
          const sweep = reach>2.85 && reach<4.85 && (flankSweep || (reach<4.55 && (mind.move==="swipe" || tactics.circlingSpeed>2.6)));
          mind.move = sweep ? "sweep" : reach<4.7 ? "swipe" : "bite";
          this.lionContact.reset();
          if (mind.move!=="bite") {
            const local=this.root.worldToLocal(player.clone());
            if(Math.abs(local.x)>.20) mind.lead=Math.sign(local.x);
          }
          this.trackLion(0,player,0);
          for (const leg of this.legs) leg.from.copy(leg.planted);
        }
        mind.bracedClaw=choice===Lion && mind.move!=="bite" && this.time<mind.counterUntil;
        if(mind.bracedClaw) mind.counterUntil=-Infinity;
        mind.state = "wind";
        attackCue = "windup";
        mind.timer = 0;
        mind.hit = false;
      }
    } else if(mind.state==="wind" && driver===Ram && mind.timer<def.wind*.68) {
      const error=mind.chargeYaw-this.root.rotation.y;
      this.root.rotation.y+=Math.atan2(Math.sin(error),Math.cos(error))*(-Math.expm1(-7*dt));
    } else if (mind.state === "wind" && mind.attackHead===Lion && mind.timer<def.wind) {
      const brake = Math.exp(-dt*6.4);
      const distance = mind.approachSpeed*(1-brake)/6.4;
      p.x-=Math.sin(this.root.rotation.y)*distance;
      p.z-=Math.cos(this.root.rotation.y)*distance;
      mind.approachSpeed*=brake;
      pace=mind.approachSpeed;
      this.trackLion(dt,player,mind.timer/def.wind);
    } else if (mind.state === "wind" && mind.timer >= def.wind) {
      if(mind.attackHead===Lion && mind.move==="sweep") {
        const pushing=this.legs.find(l=>l.rear && l.side===mind.lead)!;
        this.paw(pushing.paw.getWorldPosition(v()),"step",this.root.rotation.y,5);
      }
      if (mind.attackHead===Lion && mind.move==="bite") {
        for (const leg of this.legs) {
          leg.from.copy(leg.planted);
          leg.landed=false;
          if (leg.rear) this.paw(leg.from,"push",this.root.rotation.y,def.speed*mind.lionTravel);
        }
      }
      tactics.attackReleased(driver===Lion && mind.move==="bite");
      mind.state = "rush";
      attackCue = "release";
      mind.timer = 0;
    } else if (mind.state === "rush") {
      const progress = Math.min(1,mind.timer/def.rush);
      // Push off, carry through contact, then brake before the recovery pose.
      if (driver===Serpent) {
        pace=0;
      } else if(driver===Ram) {
        pace=def.speed*mind.chargePace*(.12+1.26*ease(progress,0,.32))*(1-.89*ease(progress,.76,1));
      } else if (mind.move!=="bite") {
        const previous=Math.max(0,(mind.timer-dt)/def.rush);
        pace=dt>0 ? mind.clawStep*(ease(progress,0,.72)-ease(previous,0,.72))/dt : 0;
      } else {
        const drive=(.36+1.32*ease(progress,0,.17))*(1-.86*ease(progress,.63,1));
        pace=def.speed*drive*mind.lionTravel;
      }
      p.x -= Math.sin(this.root.rotation.y) * pace * dt;
      p.z -= Math.cos(this.root.rotation.y) * pace * dt;
      if (mind.timer >= def.rush) {
        if (this.hasHead(driver)) tactics.attackFinished(mind.hit);
        if(driver===Lion && mind.move==="sweep") {
          const catching=this.legs.find(l=>!l.rear && l.side===mind.lead)!;
          this.paw(catching.paw.getWorldPosition(v()),"step",this.root.rotation.y,4);
        }
        if (driver===Lion && mind.move==="bite") {
          for (const leg of this.legs) {
            if (!leg.rear && !leg.landed) this.paw(leg.paw.getWorldPosition(v()),"land",this.root.rotation.y,def.speed*mind.lionTravel);
          }
        }
        if(mind.landingStagger>0 && this.impact) {
          this.planBrace(this.impact);
        }
        mind.stagger = mind.landingStagger;
        mind.landingStagger = 0;
        mind.state = "rest";
        mind.timer = 0;
      }
    } else if (mind.state === "rest" && mind.timer >= this.restSeconds) {
      mind.state = "stalk";
      mind.timer = 0;
    }
    const rush = mind.state === "rush" ? Math.min(1, mind.timer / def.rush) : 0;
    const load =
      mind.state === "wind"
        ? ease(mind.timer, 0, def.wind)
        : mind.state === "rush"
          ? 1 - ease(rush, 0, 0.35)
          : 0;
    mind.movingSpeed=pace;
    this.pose(dt, pace, load, rush, player);
    for (const f of flinches) {
      const node = this.joints[f.joint];
      const impulse = impactPulse(f.age,0,0.46);
      const release=ease(f.age,0,0.17);
      const residual=f.residualRotation.clone().slerp(identityRotation,release);
      f.rotation.setFromAxisAngle(f.axis,impulse*f.strength).premultiply(residual);
      f.offset.copy(f.direction).multiplyScalar(0.095*impulse*f.strength).addScaledVector(f.residualOffset,1-release);
      node.quaternion.multiply(f.rotation);
      node.position.add(f.offset);
    }
    this.settleHeads(dt);
    if(!targetAlive)return;
    if(this.entrance) {
      const {still}=this.entrance;
      if(still>=roarStart && previousStill<roarStart) {
        const {node,mesh}=this.heads[Lion];
        fx.chimeraRoar(node.getWorldPosition(this.contactBase),this.skinOf(mesh));
      }
      if(still>=roarEnd) {
        ChimeraEntrance.remove(chimera);
        mind.timer=.46;
      }
      return;
    }
    if(this.leap || !this.hasHead(mind.attackHead)) return;
    if (attackCue) {
      const move = mind.attackHead===Ram ? "charge" : mind.attackHead===Serpent ? "fang" : mind.move;
      const {node,mesh}=this.heads[mind.attackHead];
      fx.chimeraAttack(move,attackCue,node.getWorldPosition(this.contactBase),this.skinOf(mesh));
    }
    if (mind.attackHead===Lion) {
      if (mind.hit || (mind.state!=="wind" && mind.state!=="rush")) return;
      if (mind.move==="bite") {
        this.heads[Lion].node.localToWorld(this.contactBase.set(0,-.13,-.43));
        this.jaws.get(Lion)!.mesh.localToWorld(this.contactTip.set(0,-.27,-.40));
      } else {
        const leg=this.legs.find(l=>!l.rear && l.side===mind.lead)!;
        leg.paw.localToWorld(this.contactBase.set(0,.035,-.085));
        leg.paw.localToWorld(this.contactTip.set(0,-.01,-.31));
      }
      if(this.lionContact.advance(mind.move,this.contactBase,this.contactTip,player,rush)) {
        return this.playerHit(def.damage);
      }
      return;
    }
    const active = mind.attackHead===Ram ? rush>.20 && rush<.89 : rush>.35 && rush<.80;
    if (active && !mind.hit) {
      const pos = this.heads[mind.attackHead].node.getWorldPosition(v());
      if (
        Math.hypot(player.x - pos.x, player.z - pos.z) <
          (mind.attackHead===Serpent ? 0.9 : 1.15) + 0.35*(this.size-1) &&
        Math.abs(pos.y - player.y - 0.9) < 1.3
      ) {
        return this.playerHit(def.damage);
      }
    }
  }

  // True from the first sign of an attack until it has been spent. The beast
  // finishes what it started before it looks for someone else.
  get committed() {
    const {mind}=this;
    return !!this.entrance || !!this.leap || mind.state==="wind" || mind.state==="rush";
  }
  // Seconds until the current attack connects.
  get landsIn() {
    const {mind}=this;
    return mind.state==="wind" ? Math.max(0,this.attackProfile.wind-mind.timer) : mind.state==="rush" ? 0 : undefined;
  }
  // The beast attacks one fighter at a time. The same jaws, horns and claws
  // also catch a partner who stands in the way, once for each attack.
  catchPartner(at:T.Vector3) {
    const {mind}=this;
    if(!this.attackTrace(this.traceLine.start,this.traceLine.end)){mind.partnerHit=false;return;}
    if(mind.partnerHit)return;
    this.tracePoint.copy(at).y+=.9;
    const near=this.traceLine.closestPointToPoint(this.tracePoint,true,this.contactBase);
    const reach=mind.attackHead===Ram ? .72 : .52;
    if(Math.hypot(near.x-at.x,near.z-at.z)>reach+.35*(this.size-1) || Math.abs(near.y-this.tracePoint.y)>1.25)return;
    mind.partnerHit=true;
    const spent=mind.hit, hit=this.playerHit(this.attackProfile.damage);
    mind.hit=spent;
    return hit;
  }

  attackTrace(base:T.Vector3,tip:T.Vector3) {
    const {mind}=this;
    if(this.dead || mind.state!=="rush" || this.leap || !this.hasHead(mind.attackHead))return;
    const progress=mind.timer/this.attackProfile.rush;
    if(mind.attackHead===Ram){
      if(progress<.075 || progress>.92)return;
      const ram=this.heads[Ram].node;
      ram.localToWorld(base.set(-.45,.11,-.15));
      ram.localToWorld(tip.set(.45,.11,-.15));
      return {kind:"charge",progress};
    }
    if(mind.attackHead===Serpent){
      if(progress<.14 || progress>.78)return;
      const skull=this.heads[Serpent].node;
      skull.localToWorld(base.set(0,0,-.05));
      skull.localToWorld(tip.set(0,-.025,-.32));
      return {kind:"fang",progress};
    }
    if(mind.move==="bite"){
      if(progress<.20 || progress>.82)return;
      this.heads[Lion].node.localToWorld(base.set(-.17,-.11,-.36));
      this.heads[Lion].node.localToWorld(tip.set(.17,-.14,-.47));
      return {kind:"bite",progress};
    }
    if(progress<.12 || progress>.79)return;
    const lead=this.legs.find(leg=>!leg.rear && leg.side===mind.lead)!;
    lead.paw.localToWorld(base.set(-mind.lead*.09,.09,.015));
    lead.paw.localToWorld(tip.set(mind.lead*.10,-.01,-.33));
    return {kind:"claw",progress};
  }
  // Invert the same longitudinal weights used to deform the torso skin.
  private spineFrame(z: number) {
    const front = z < 0;
    const a = front ? this.shoulders.matrix : this.ribs.matrix;
    const b = front ? this.ribs.matrix : this.pelvis.matrix;
    const t = front ? T.MathUtils.smoothstep(z,-0.72,0) : T.MathUtils.smoothstep(z,0,0.77);
    const result = a.clone();
    for (let i=0;i<16;i++) result.elements[i]=T.MathUtils.lerp(a.elements[i],b.elements[i],t);
    return result;
  }
  private updateCollar() {
    const joint=this.necks[1].node;
    joint.updateMatrix();
    this.torsoToNeck.multiplyMatrices(this.shoulders.matrix,joint.matrix).invert();
    // The root spans shoulder, ribs and back. All three references stay in
    // neck-local space so wounds, shadow and coat agree when the joint rolls.
    for(const [i,bone] of [this.shoulders,this.ribs,this.pelvis].entries()){
      this.ramCollar[i].multiplyMatrices(this.torsoToNeck,bone.matrix).multiply(this.collarRest);
    }
  }
  // Where a point on the bent skin lies while the animal is at rest.
  private unbend(mesh:T.Mesh,world:T.Vector3) {
    const local=mesh.worldToLocal(world.clone());
    const rest=local.clone();
    for(let i=0;i<3;i++) {
      const inverse=this.pelt.deformation(mesh,rest,z=>this.spineFrame(z)).invert();
      rest.copy(local).applyMatrix4(inverse);
    }
    return rest;
  }
  private bindPoint(mesh:T.Mesh,world:T.Vector3) { return mesh.localToWorld(this.unbend(mesh,world)); }
  private bindTriangle(mesh:T.Mesh,tri:T.Triangle) {
    return new T.Triangle(this.bindPoint(mesh,tri.a),this.bindPoint(mesh,tri.b),this.bindPoint(mesh,tri.c));
  }

  livingHeadAt(mesh:T.Mesh) {
    const part=this.headParts.get(mesh);
    return part!==undefined && this.hasHead(part) ? part : undefined;
  }
  contacts(a:T.Triangle,b:T.Triangle,bodyHit:boolean,headsHit:Pick<Touched,"has">,
    inReach:(point:T.Vector3)=>boolean,volume?:BladeVolume) {
    if(this.dead) return [];
    this.root.updateWorldMatrix(true,true);
    this.strikeBounds.setFromPoints([a.a,a.b,a.c,b.a,b.b,b.c]);
    if(volume)this.strikeBounds.union(volume.bounds);
    const edge=new T.Line3(a.a,a.b), nearest=v();
    // The skull, jaw and all neck links share their animal’s damage pool.
    // A broad cut can reach several heads but only enters each damage pool once.
    const best=new Map<ChimeraHead|undefined,{distance:number; contact:BossContact}>();
    for(const bone of this.bones) {
      const mesh=bone.node.children[0] as T.Mesh;
      const head=this.livingHeadAt(mesh);
      if(head===undefined ? bodyHit : headsHit.has(head)) continue;
      const trunk=this.pelt.has(mesh), collar=mesh===this.necks[Ram].mesh;
      let hit: Pick<BossContact,"point"|"rest"> | undefined;
      if(collar || mesh===this.heads[Ram].mesh) {
        hit=ramContact(mesh,a,b,collar ? this.ramCollar : undefined,volume);
      } else if(trunk) {
        const posed=this.pelt.posedBounds(mesh,[this.shoulders.matrix,this.ribs.matrix,this.pelvis.matrix],this.peltBounds);
        if(!posed.intersectsBox(this.strikeBounds)) continue;
        hit=bladeContact(mesh,this.bindTriangle(mesh,a),this.bindTriangle(mesh,b));
        if(!hit && volume) hit=this.bindVolume.mapFrom(volume,p=>this.bindPoint(mesh,p)).skinContact(mesh);
      } else {
        hit=bladeContact(mesh,a,b,volume);
      }
      if(!hit) continue;
      if(trunk) {
        mesh.worldToLocal(hit.point);
        mesh.localToWorld(hit.point.applyMatrix4(this.pelt.deformation(mesh,hit.point,z=>this.spineFrame(z))));
      }
      if(!inReach(hit.point)) continue;
      const distance=edge.closestPointToPoint(hit.point,true,nearest).distanceToSquared(hit.point);
      if(distance<(best.get(head)?.distance ?? Infinity))
        best.set(head,{distance,contact:{mesh,point:hit.point,head,rest:hit.rest}});
    }
    if(best.size>1) best.delete(undefined);
    return [...best.values()].sort((a,b)=>a.distance-b.distance).map(entry=>entry.contact);
  }

  jostleHeads(a:T.Triangle,b:T.Triangle,dt:number,touched:Touched,inReach:(p:T.Vector3)=>boolean,volume?:BladeVolume) {
    for(const [i,head] of this.hanging.entries()) {
      if(!this.hangs(i) || touched.has(i)) continue;
      const mesh=this.heads[i].mesh;
      mesh.updateWorldMatrix(true,false);
      const hit=i===Ram ? ramContact(mesh,a,b,undefined,volume) : bladeContact(mesh,a,b,volume);
      if(!hit || !inReach(hit.point)) continue;
      touched.add(i);
      const blow=bladeBlow(a,b,hit.point,dt);
      const impulse=Math.min(5,blow.speed*.22)*(i===1?.74:1);
      head.impulse(blow.travel,impulse);
    }
  }

  catchGroundWave(center:T.Vector3, previous:number, front:number) {
    for(const leg of this.legs) {
      const point=leg.paw.getWorldPosition(v());
      const distance=Math.hypot(point.x-center.x,point.z-center.z);
      if(point.y>.55 || distance>front+.20 || distance<previous-.36)continue;
      const travel=v(point.x-center.x,.24,point.z-center.z).normalize();
      this.flinch(leg.hip,{point,travel},.54);
      this.flinch(leg.rear ? this.pelvis : this.shoulders,{point,travel},.26);
      return true;
    }
    return false;
  }

  private flinch(node: T.Object3D, blow: Pick<Blow,"point"|"travel">, strength: number) {
    const {flinches}=this, [joint] = this.numbered(node);
    const inverse = node.matrixWorld.clone().invert();
    const direction = blow.travel.clone().transformDirection(inverse);
    const lever = node.worldToLocal(blow.point.clone());
    const axis = lever.cross(direction);
    if (axis.lengthSq()<0.002) axis.crossVectors(up,direction);
    if (axis.lengthSq()<0.002) axis.set(1,0,0);
    // The old delta is still applied to the rig. Remove it on the next
    // update and let its residual settle beneath the new impulse.
    const f = flinches.find(prior=>prior.joint===joint) ?? flinches.push();
    f.joint = joint;
    f.axis.copy(axis).normalize();
    f.direction.copy(blow.travel).transformDirection(node.parent!.matrixWorld.clone().invert());
    f.strength = strength;
    f.age = 0;
    f.residualRotation.copy(f.rotation);
    f.residualOffset.copy(f.offset);
  }

  private planBrace(hit:ChimeraImpact) {
    hit.footworkAge=0;
    const {mind,legs}=this;
    const injured=hit.injuredLeg===undefined ? undefined : legs[hit.injuredLeg];
    // Anchor the supporting feet at their real contact positions. One foot
    // steps to widen the base; an injured foot unloads and returns later.
    const signX=Math.sign(hit.direction.x || -hit.point.x);
    const signZ=Math.sign(hit.direction.z);
    const preferredRear=hit.point.z>0;
    const candidates=legs.filter(l=>l!==injured);
    const score=(l:typeof candidates[number]) =>
      (l.rear===preferredRear ? 0.7 : 0)+signX*l.side*Math.abs(hit.direction.x)
      +signZ*Math.sign(l.hip.position.z)*Math.abs(hit.direction.z);
    const catchLeg=candidates.reduce((a,b)=>score(a)>score(b)?a:b);
    for(const leg of legs) {
      // A recovering leg already has an IK target beneath its local flinch.
      // Capturing the kicked toe again would apply that displacement twice.
      const start=leg.brace && mind.stagger>0 ? leg.planted.clone() : leg.paw.getWorldPosition(v());
      const end=start.clone();
      end.y=.044*this.size;
      const hurt=leg===injured;
      const catches=leg===catchLeg;
      if (hurt || catches) {
        const home=this.root.localToWorld(v(leg.hip.position.x,.044,leg.hip.position.z));
        end.lerp(home,hurt ? 0.55 : 0.38);
        const offset=v(hit.direction.x,0,hit.direction.z).multiplyScalar((catches ? 0.37 : 0.16)*hit.force);
        offset.x+=leg.side*(catches ? 0.18 : 0.07);
        end.add(offset.applyQuaternion(this.root.quaternion));
      }
      const begins=catches ? 0.075 : 0;
      const finishes=hit.duration*(hurt ? 0.85 : catches ? 0.57 : 0.32);
      leg.brace={start,end,begin:begins,finish:finishes,lift:hurt ? 0.38*hit.force : catches ? 0.21*hit.force : 0,landed:false};
      leg.stepping=false;
    }
  }

  reactToImpact(hit:BossContact, travel:T.Vector3, force:number, source:HitSource, disablingHead=false) {
    ChimeraEntrance.remove(chimera);
    const {mind,leap,legs}=this, {mesh}=hit;
    const struck = mesh.parent!;
    const injured=legs.findIndex(l=>l.hip===struck || l.knee===struck || l.ankle===struck || l.paw===struck);
    const leg=legs[injured] as Leg | undefined;
    const point=this.root.worldToLocal(hit.point.clone());
    const direction=travel.clone().transformDirection(this.root.matrixWorld.clone().invert());
    if(direction.lengthSq()<0.01) direction.set(-Math.sign(point.x)||1,-0.2,0).normalize();
    const part=this.headParts.get(mesh), onSnake=part===Serpent;
    const face=this.heads.findIndex((h,i)=>h.node===struck || this.necks[i]?.node===struck || this.jaws.get(i)?.node===struck);
    const region:HitRegion=leg ? (leg.rear ? "hindleg" : "foreleg") :
      onSnake ? "serpent" : face>=0 ? "muzzle" : "barrel";
    const attacking=mind.state==="wind" || mind.state==="rush";
    const escaping=leap?.kind==="turnaround" || (mind.state==="stalk" && this.tactics.needsTurnaround);
    const recoilOnly=source==="sword" && (attacking || escaping) && !disablingHead;
    const airborne=this.inPounce || (!!leap && mind.timer>=leap.takeoff && mind.timer<leap.touchdown);
    // Blend a stagger out of the captured pose. During a continuing attack
    // layer the local deflection directly onto the moving skeleton.
    const frames=airborne || recoilOnly ? [] : [this.body,this.shoulders,this.ribs,this.pelvis,...this.necks.map(n=>n.node),this.heads[1].node,this.jaws.get(Lion)!.node,
      ...legs.map(l=>l.paw)].map(node=>this.numbered(node));
    const loaded=leg ? 1-ease(leg.paw.getWorldPosition(v()).y,0.16,0.68) : 1;
    const impact=new ChimeraImpact(region,point,direction,force*(0.65+0.35*loaded),frames,
      face<0 ? undefined : face,leg && injured);
    // The barrel already flexes on its three spine frames. A second rigid
    // kick to its parent would drag all four planted paws sideways.
    if(onSnake) {
      const link=this.tail.findIndex(part=>part.mesh===mesh);
      this.snake.strike(link,hit.point,travel,force);
    } else if(mesh!==this.torso && (part===undefined || this.hasHead(part))) this.flinch(struck,{point:hit.point,travel},(leg ? 0.82-0.21*loaded : 0.78)*force);
    // Keep the landing brace from a previous slam if a cut follows it in flight.
    if (!recoilOnly || mind.landingStagger===0) ChimeraBlow.add(chimera,impact);
    if (recoilOnly) return;
    const duration=impact.duration;
    mind.staggerSpeed.multiplyScalar(mind.stagger>0 ? 0.55 : 0)
      .addScaledVector(travel,1.9*impact.force).setY(0).clampLength(0,4.5);
    mind.staggerSpeed.addScaledVector(v(0,0,-1).applyQuaternion(this.root.quaternion),
      Math.min(mind.movingSpeed,6)*0.60);
    if(airborne) {
      if (this.inPounce && source==="slam") mind.hit=true;
      mind.landingStagger=duration;
      for(const foot of legs) foot.brace=undefined;
    } else {
      if(attacking) mind.counterUntil=this.time+5.8;
      mind.bracedClaw=false;
      Bounding.remove(chimera);
      mind.landingStagger=0;
      this.planBrace(this.impact!);
      mind.stagger=duration;
      mind.state="stalk";
      mind.timer=0;
      mind.hit=true;
      mind.approachSpeed=mind.turnRate=0;
    }
  }

  // Where a cut lies on the skin it opened, whichever way the animal is bent.
  cutAt({mesh,rest}:BossContact,blow:Blow,a:T.Triangle,b:T.Triangle):SkinCut {
    const toSkin=mesh.matrixWorld.clone().invert();
    const triangle=(t:T.Triangle,at:(p:T.Vector3)=>T.Vector3)=>new T.Triangle(at(t.a),at(t.b),at(t.c));
    const onSkin=(matrix:T.Matrix4,point:T.Vector3,at:(p:T.Vector3)=>T.Vector3)=>({point,plane:blow.plane.clone().applyMatrix4(matrix),
      travel:blow.travel.clone().transformDirection(matrix),a:triangle(a,at),b:triangle(b,at)});
    if (this.pelt.has(mesh)) {
      const point=this.unbend(mesh,blow.point);
      const deformation=this.pelt.deformation(mesh,point,z=>this.spineFrame(z));
      return onSkin(deformation.invert().multiply(toSkin),point,p=>this.unbend(mesh,p));
    }
    if(mesh===this.necks[Ram].mesh && rest) toSkin.premultiply(ramCollarFrame(rest,this.ramCollar,new T.Matrix4()).invert());
    else rest=undefined;
    const at=(p:T.Vector3)=>p.clone().applyMatrix4(toSkin);
    return onSkin(toSkin,rest?.clone() ?? at(blow.point),at);
  }

  // Returns the head that fell, if this blow took one. A first contact also
  // drains the body that the three heads share.
  wound(hit:BossContact, damage:number, blow:Blow, sharedDamage:boolean, source:HitSource="sword") {
    if(this.dead) return;
    const {mind,tactics}=this, {head}=hit;
    const force=T.MathUtils.clamp(0.20+damage*0.16+blow.speed*0.012,0.34,1.35);
    const struck=head===undefined ? undefined : Health.get(headAt(head));
    this.reactToImpact(hit,blow.travel,force,source,!!struck && struck.left<=damage && head===mind.attackHead);
    if(sharedDamage) {
      mind.left=Math.max(0,mind.left-damage);
      tactics.wounded();
    }
    let fallen:ChimeraHead|undefined;
    if(struck) {
      struck.left=Math.max(0,struck.left-damage);
      if(struck.left===0) this.dropHead(fallen=head!,blow,force);
    }
    if(mind.left===0) for(const i of headIds) if(this.hasHead(i)) this.dropHead(i,blow,force);
    // An airborne body still lands after its attacking head dies.
    if(this.dead || fallen===mind.attackHead) mind.hit=true;
    return fallen;
  }

  private dropHead(index:ChimeraHead,blow:Blow,force:number) {
    Health.remove(headAt(index));
    if(index===Serpent) {
      this.jaws.get(Serpent)!.node.rotation.set(-.33,0,0);
      this.keep();
      return;
    }
    const neck=this.necks[index].node;
    this.flinches.keep(f=>{
      let limp=false;
      this.joints[f.joint].traverseAncestors(parent=>{limp||=parent===neck;});
      return !limp && this.joints[f.joint]!==neck;
    });
    Hanging.add(headAt(index));
    this.hanging[index].begin(this.stance.massVelocity[index],blow.travel.clone().multiplyScalar(2.4*force),
      index===Lion ? lionShoulder : neck.position);
  }

  // ---- After it has fallen
  // The remains carry on at the speed the living body had.
  createCorpse(scene:T.Scene, blow:Blow, velocity:T.Vector3, contact:T.Mesh=this.torso,pulse=unaccented,motion?:FallMotion,store?:CorpseStore) {
    const bones:CorpseBone[]=[];
    const limb=(node:T.Group, kind:string, skeleton:ChimeraPart, tip:T.Vector3, radius:number, parent?:CorpseBone) => {
      const bone:CorpseBone={node,kind,skeleton,tip:tip.toArray(),radius:radius*this.size,parent};
      bones.push(bone);
      return bone;
    };
    const barrel=limb(this.body,"spine","barrel",v(0,.04,-.80),.46);
    barrel.base=[0,.02,.76];
    barrel.rib=[.49,.24,.30];
    for(const leg of this.legs) {
      const upper=limb(leg.hip,leg.rear?"thigh":"arm","upper",leg.knee.position,.18,barrel);
      const lower=limb(leg.knee,leg.rear?"shin":"forearm","lower",leg.ankle.position,.105,upper);
      const ankle=limb(leg.ankle,"shin","ankle",leg.paw.position,.07,lower);
      limb(leg.paw,"foot","paw",v(0,.015,-.23),.085,ankle);
    }
    const withHead=(i:ChimeraHead,parent:CorpseBone) => {
      const skull=limb(this.heads[i].node,"head",i===Lion?"lion":i===Ram?"ram":"serpent",i===Ram?ramLip:v(0,-.09,i===Lion?-.48:-.36),
        i===Lion?.265:i===Ram?.225:.14,parent);
      const jaw=this.jaws.get(i);
      if(jaw) limb(jaw.node,"jaw",i===Lion?"lionJaw":"serpentJaw",v(0,-.04,-.31),.07,skull);
    };
    for(const i of [Lion,Ram]) {
      const neck=limb(this.necks[i].node,"neck",i===Lion?"lionNeck":"ramNeck",this.heads[i].node.position,i===Lion?.24:.14,barrel);
      withHead(i,neck);
    }
    // Serpent render nodes are siblings positioned on a world-space chain.
    // Restore their anatomical parentage for the corpse's joint constraints.
    let previous=barrel;
    for(const [i,part] of this.tail.entries()) {
      const link=limb(part.node,"tail","tail",v(0,0,-.16),.15-.005*i,previous);
      link.base=[0,0,.16];
      previous=link;
    }
    withHead(Serpent,previous);
    return new DeathFX({root:this.root,bones,wounds:this.wounds,massScale:4.8,dispose:()=>this.dispose()},
      scene,blow,velocity.clone(),contact,pulse,motion,store);
  }

  dispose() {
    this.wounds.dispose();
    if(!this.bare) for (const { node } of this.bones) {
      const m = node.children[0] as T.Mesh;
      (m.material as T.Material).dispose();
    }
    this.root.removeFromParent();
  }
}
