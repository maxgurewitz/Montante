import * as THREE from "three";
import { advanceBeastFeet, type BeastMemory, type BeastMoment, BeastRig, openMouth, poseBeast } from "./beastPose";
import { BeastHair, hasHair, locksOn, newCoats } from "./beastHair";
import { crocLip } from "./crocodile";
import { folkIris, folkPupil, gazeOf } from "./beastfolk";
import { bestiary, bullForm, crocForm, isFolk, jackalForm, vultureForm } from "./bestiary";
import type { BloodSpill } from "./blood";
import { acquirePart, layoutOf, releasePart, type V } from "./bodyParts";
import { recallBow } from "./bowPose";
import { CapeCloth, type Drape } from "./cape";
import { ChimeraEyes } from "./chimeraEyes";
import type { ChimeraPart } from "./chimeraSkeleton";
import { CorpseDecay } from "./corpseDecay";
import { CorpseStore } from "./corpseStore";
import { bindSculpt, vultureLip, vultureOrbit } from "./creatureSculpt";
import { enemyAtlas } from "./enemyAtlases";
import { throwStoneModel } from "./enemyProjectiles";
import { wearLoose } from "./claySkin";
import { folkUniforms, studyRow } from "./folkSurface";
import { EnemyWounds } from "./enemyWounds";
import { exposedBone } from "./exposedBone";
import { FighterInjuries } from "./fighterInjuries";
import { FurSpring } from "./fur";
import { BowLook } from "./greatbow";
import { bladeLength } from "./greatsword";
import { wearCoat } from "./coatLayer";
import { HairDynamics } from "./hair";
import { RoarMouth } from "./heatHaze";
import { jackalOrbit, jackalSculpted } from "./jackalSculpt";
import type { RidingCape } from "./ridingCape";
import { garment, RidingOutfit } from "./ridingOutfit";
import { killFlash, unaccented } from "./killFlash";
import { minotaurLip, minotaurOrbit, minotaurSculpted } from "./minotaur";
import { rhythmOf, type RunPose } from "./motion";
import { openedOrgan, OrganSpill } from "./organSpill";
import { RagdollJoints } from "./ragdollJoints";
import { type Link, type Particle, ragdollStep } from "./ragdollPhysics";
import { BoneShape, human, skeletonOf } from "./rig";
import { group, table } from "./rules/columns";
import { archerBow, beastStride } from "./rules/schema";
import { type Blow, plug, section } from "./sever";
import { poseSize, readPose, writePose } from "./skeleton";
import { bakedPoint } from "./giftModels";
import { fitSwordPoint, HeroRig, poseSwordsman } from "./swordsmanPose";
import { vultureAnkle, vultureToeJoint } from "./turkeyVulture";
import { type FallMotion, WeightedRagdoll } from "./weightedRagdoll";

const v = (a: readonly [number, number, number]) => new THREE.Vector3(...a);
const { clamp } = THREE.MathUtils;
type SplatMesh = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

export interface CorpseBone {
  node: THREE.Group;
  parent?: CorpseBone;
  tip: V;
  base?: V;
  kind?: string;
  skeleton?: ChimeraPart;
  radius?: number;
  // A third contact lets a broad rib cage roll onto its flank.
  rib?: V;
}
interface CorpseRig {
  wounds?: EnemyWounds;
  root: THREE.Group;
  bones: CorpseBone[];
  form?: number;
  massScale: number;
  dispose(): void;
}
interface Bone extends CorpseBone { parent?: Bone; readonly key: string }

// What an animal does while only the screen poses it.
type Act = Partial<Pick<BeastMoment, "throwPhase" | "heavy" | "coils" | "claws" | "spitYaw" | "move" | "aim" | "recoil" | "butt">>;

// A body on the screen: the skin, the clothes and the eyes that hang on one
// skeleton. It wears whatever pose is in its rig. The rules know nothing of it,
// and everything here that moves by itself is only there to be seen.
export class Figure {
  readonly wounds = new EnemyWounds();
  readonly root = new THREE.Group();
  readonly beast: boolean;
  readonly form: number;
  // One node for every joint of the skeleton, in the same order.
  readonly nodes: THREE.Object3D[] = [];
  // Those with skin on them.
  readonly bones: Bone[] = [];
  // The pose it is wearing, with rows of its own.
  readonly hero?: HeroRig;
  readonly animal?: BeastRig;
  readonly memory?: BeastMemory;
  // What it is up to, when nobody else says.
  readonly act: Act = {};
  readonly bladeTip: THREE.Object3D;
  readonly bladeHeel: THREE.Object3D;
  readonly weapon?: Bone;
  // The blood that its amethyst has drunk (src/swordAmethyst.ts).
  readonly drunk = { value: new THREE.Vector2() };
  readonly arms: readonly Bone[];
  readonly forearms: readonly Bone[];
  readonly thighs: readonly Bone[];
  readonly shins: readonly Bone[];
  readonly feet: readonly Bone[];
  readonly acidMouth?: THREE.Object3D;
  readonly handStone?: THREE.Object3D;
  readonly gaze?: ChimeraEyes;
  readonly roarMouth?: RoarMouth;
  readonly injuries?: FighterInjuries;
  // How loudly it calls right now, which parts its jaws.
  callGape = 0;
  // Animals of a kind breathe and step out of time with each other.
  private readonly rhythm: number;
  // The Feather cloak that they were made with, and whatever hangs there now.
  cloak?: { surface: THREE.Mesh; cloth: CapeCloth };
  cloth?: Drape;
  cape?: RidingCape;
  readonly outfit?: RidingOutfit;
  // How each hand lies on the grip, for the shaders of all that covers it.
  readonly grips: readonly { gripTurn: THREE.IUniform<THREE.Quaternion>; gripRoll: THREE.IUniform<number>; gripCenter: THREE.IUniform<THREE.Vector3> }[] = [];
  private hair?: HairDynamics;
  private hairMaterial?: THREE.ShaderMaterial;
  private readonly head: Bone;
  private readonly spine: Bone;
  private readonly ownedMaterials: THREE.ShaderMaterial[] = [];
  private readonly fur: FurSpring[] = [];
  private grown?: BeastHair[];
  private readonly numbers: Float64Array;
  private gone = false;
  // Keep the graft in the same local space and material as the original blade.
  // A bloodied material can be installed before or after the point is fitted.
  pointCaster?: { root: THREE.Group; bones: { node: THREE.Mesh }[] };
  private readonly cuttingLength = { value: bladeLength };
  private readonly bow?: BowLook;
  private readonly bladeStretch = { value: 1 };
  private readonly graftRust = { value: 0 };
  private rustyPoint?: THREE.ShaderMaterial;

  constructor(beast: boolean, variant: number) {
    this.beast = beast;
    if (beast) this.root.scale.setScalar(bestiary[Math.abs(Math.floor(variant)) % bestiary.length].size);
    const form = this.form = Math.abs(Math.floor(variant)) % bestiary.length, { shapes } = skeletonOf(beast ? form : human);
    this.rhythm = rhythmOf(variant);
    this.numbers = new Float64Array(shapes.length * poseSize);
    if (beast) {
      this.animal = new BeastRig(form);
      this.memory = { stride: table(group(beastStride), 1), archer: table(group(archerBow), 1), e: 0 };
    } else this.hero = new HeroRig();

    const bow = this.bow = this.animal?.bow && new BowLook();
    for (const shape of shapes) {
      const parent = this.nodes[shape.parent] as THREE.Group | undefined;
      if (!parent) { this.nodes.push(this.root); continue; }
      const node = shape instanceof BoneShape ? new THREE.Group()
        : (shape.name === "hand-stone" ? throwStoneModel() : bow?.make(shape.name)) ?? new THREE.Object3D();
      node.name = shape.name;
      this.nodes.push(node);
      parent.add(node);
      if (!(shape instanceof BoneShape)) continue;
      node.position.copy(shape.at);
      const clothes = beast ? undefined : garment(shape.name);
      if (clothes) this.ownedMaterials.push(clothes.material);
      node.add(clothes ?? acquirePart(shape));
      const bone: Bone = { node: node as THREE.Group, parent: this.bones.find(({ node }) => node === parent), tip: shape.tip.toArray(), key: shape.key };
      this.bones.push(bone);
      if (beast) this.dressBeast(bone, shape);
    }
    this.ownedMaterials.push(...bow?.materials ?? []);
    const one = (name: string) => this.bones.find(({ node }) => node.name === name)!;
    const pair = (kind: string) => [one(kind + "-left"), one(kind + "-right")];
    const joint = (name: string) => this.nodes.find(node => node.name === name);
    this.head = one("head"); this.spine = one("spine");
    this.arms = pair("arm"); this.forearms = pair("forearm");
    this.thighs = pair("thigh"); this.shins = pair("shin"); this.feet = pair("foot");
    this.weapon = one("weapon");
    this.bladeHeel = joint("blade-heel") ?? new THREE.Object3D();
    this.bladeTip = joint("blade-tip") ?? new THREE.Object3D();
    this.acidMouth = joint("acid-mouth");
    this.handStone = joint("hand-stone");
    if (beast) {
      const jaw = one("jaw").node, skull = this.head.node, bird = form === vultureForm, jackal = form === jackalForm;
      if (bird || jackal || form === bullForm || isFolk(form)) {
        // The skull geometry is shared, but the direction of gaze belongs
        // to this animal. Keep its uniform references when wounds are added.
        const face = skull.children[0] as SplatMesh, shared = face.material, skin = shared.clone();
        skin.uniforms = { ...shared.uniforms };
        // Its hair goes with it.
        face.traverse(node => { if ((node as SplatMesh).material === shared) (node as SplatMesh).material = skin; });
        this.ownedMaterials.push(skin);
        this.gaze = new ChimeraEyes(skull, face, isFolk(form) ? gazeOf(form) : jackal ? jackalOrbit : bird ? vultureOrbit : minotaurOrbit);
        const eyes = wearLoose(face);
        if (eyes) this.ownedMaterials.push(eyes);
      }
      const lip = bird ? v(vultureLip) : jackal ? v([0, .034, -.545]) : form === crocForm ? v(crocLip) : form === bullForm ? v(minotaurLip) : undefined;
      if (lip) this.roarMouth = new RoarMouth(skull, lip, jaw);
    } else {
      this.grips = this.forearms.map(({ tip }) => ({ gripTurn: { value: new THREE.Quaternion() }, gripRoll: { value: 0 }, gripCenter: { value: v(tip) } }));
      this.outfit = new RidingOutfit(this);
      for (const { material } of this.outfit.plates) this.ownedMaterials.push(material);
      this.dressFighter(one);
      this.injuries = new FighterInjuries(this);
    }
    this.animate(0, 0, -1, 1, 0);
  }

  // ---- Its skin and clothes
  private dressBeast({ node, tip }: Bone, { kind, side }: BoneShape) {
    const { form } = this, jackal = form === jackalForm, layout = layoutOf({ kind, side, form });
    const surface = node.children[0] as SplatMesh, mat = surface.material;
    mat.uniforms.paintedLocks = locksOn(kind, form);
    if (layout) bindSculpt(mat, layout);
    if (form === bullForm && layout && minotaurSculpted(kind)) {
      mat.defines.MINOTAUR = 1;
      mat.uniforms.humanPlate = enemyAtlas("./creatures/centipede.webp");
      // Project both halves of each joint in the same rest space.
      mat.uniforms.hideOffset = { value: kind === "jaw" || kind === "forearm" ? node.position.clone() : new THREE.Vector3() };
    }
    if (isFolk(form)) {
      mat.defines.BEASTFOLK = 1;
      if (!mat.uniforms.folkPlate) Object.assign(mat.uniforms, folkUniforms(bestiary[form].species, studyRow(kind)));
      mat.uniforms.folkIris ??= { value: new THREE.Color(folkIris[form]) };
      mat.uniforms.folkPupil ??= { value: folkPupil[form] };
    }
    if (jackal && jackalSculpted(kind)) {
      mat.defines.JACKAL_COAT = 1;
      mat.uniforms.furLag ??= { value: new THREE.Vector3() };
    }
    if (form === vultureForm) {
      mat.defines.VULTURE = 1;
      if (surface.geometry.hasAttribute("plumeRoot")) mat.defines.VULTURE_PLUMAGE = 1;
      if (!layout) mat.uniforms.creaturePlate = enemyAtlas("./creatures/vulture.webp");
      if (kind === "foot" || kind === "toes" || kind === "pastern") {
        mat.defines.VULTURE_FOOT = 1;
        mat.uniforms.humanPlate = enemyAtlas("./creatures/centipede.webp");
        mat.uniforms.footOffset ??= { value: kind === "toes" ? v(vultureToeJoint) :
          kind === "pastern" ? v(vultureAnkle).negate() : new THREE.Vector3() };
      }
      if (kind === "neck") mat.defines.VULTURE_THROAT = 1;
      mat.uniforms.furLag ??= { value: new THREE.Vector3() };
    }
    if (surface.geometry.hasAttribute("parentBind")) {
      // Each animal bends independently while sharing the baked samples.
      const joint = mat.clone();
      joint.uniforms = { ...mat.uniforms, garmentTurn: { value: node.quaternion } };
      joint.defines.PARENT_HINGE = 1;
      // Seen from far away it bends the same way.
      surface.traverse(node => { if ((node as SplatMesh).material === mat) (node as SplatMesh).material = joint; });
      this.ownedMaterials.push(joint);
    }
    wearCoat(surface);
    const limbCoat = (form === bullForm && kind === "arm") || jackal &&
      (kind === "arm" || kind === "forearm" || kind === "thigh" || kind === "hip" || kind === "neck");
    if (form === vultureForm && (kind === "arm" || kind === "forearm" || kind === "hand" || kind === "tail"))
      this.fur.push(new FurSpring(node, kind === "tail" ? v([0, 0, .72]) : v([0, -.22, .25]), 26));
    else if (form !== crocForm && (kind === "spine" || kind === "head" || limbCoat)) {
      const probe = kind === "head" ? v([0, .28, jackal ? .15 : -.28]) : kind === "spine" ? v([.13, .63, .21])
        : v(tip).multiplyScalar(.75).add(v([0, 0, .09]));
      this.fur.push(new FurSpring(node, probe, limbCoat ? 23 : kind === "head" ? 16 : 20));
    }
  }
  private dressFighter(one: (name: string) => Bone) {
    const { spine, head, thighs, arms, forearms, shins, bladeHeel, bladeTip } = this;
    // The neck stays in the collar while the head turns.
    const face = head.node.children[0] as SplatMesh, skin = face.material.clone();
    skin.uniforms = { ...face.material.uniforms, garmentTurn: { value: head.node.quaternion } };
    skin.defines.PARENT_HINGE = 1;
    face.traverse(node => { if (node instanceof THREE.Mesh) node.material = skin; });
    this.ownedMaterials.push(skin);
    const hair = one("hair").node, locks = hair.children[0] as SplatMesh, material = locks.material.clone();
    material.defines.FLOWING_HAIR = 1;
    material.uniforms.brazierCenters = locks.material.uniforms.brazierCenters;
    locks.traverse(n => {
      if (n instanceof THREE.Mesh) { n.material = material; n.frustumCulled = false; }
    });
    this.hairMaterial = material;
    const blade = this.weapon!.node.children[0] as SplatMesh;
    blade.material.defines.SWORD_BLADE = 1;
    blade.material.uniforms.killPulse = killFlash.uniform;
    blade.material.uniforms.cuttingLength = this.cuttingLength;
    blade.material.uniforms.bladeStretch = this.bladeStretch;
    blade.material.uniforms.graftRust = { value: 0 };
    blade.material.uniforms.drunk = this.drunk;
    blade.traverse(node => { if (node instanceof THREE.Mesh) node.frustumCulled = false; });
    const cape = one("cape").node, hip = one("hip").node;
    const cloth = this.cloth = new CapeCloth(cape, [
      [hip, head.node, 0.21],
      ...arms.map((arm, i): [THREE.Object3D, THREE.Object3D, number] => [arm.node, forearms[i].node, .104]),
      ...thighs.map((thigh, i): [THREE.Object3D, THREE.Object3D, number] => [thigh.node, shins[i].node, 0.115]),
      [bladeHeel, bladeTip, 0.075],
    ]);
    this.cloak = { surface: cape.children[0] as THREE.Mesh, cloth };
    this.hair = new HairDynamics(hair, locks.geometry, this.root, spine.node, arms.map(arm => arm.node), cape, cloth);
    material.uniforms.hairOffsets = { value: this.hair.offsets };
    material.uniforms.hairMantleDepth = { value: this.hair.mantleDepth };
  }

  // ---- What the rest of the screen asks about it
  get massScale() { return bestiary[this.form].mass; }
  get voiceHead() { return this.head.node; }
  // Whether this is the archer, with a bow that sounds when it is drawn.
  get archer() { return !!this.animal?.bow; }
  strainBow(strain: number, dark: number) { this.bow?.update(strain, dark); }
  get steel() { return this.cuttingLength; }
  get restingBladeLength() { return this.cuttingLength.value; }
  supportPalm(out: THREE.Vector3) { return this.palmAt(0, out); }
  palmAt(i: number, out: THREE.Vector3) { return this.forearms[i].node.localToWorld(out.copy(this.hero!.hold)); }

  setSwordPoint(enabled: boolean) {
    const weapon = this.weapon!.node, base = weapon.children[0] as THREE.Mesh, rig = this.hero!;
    if (enabled && !this.pointCaster) {
      const point = bakedPoint();
      (point.material as THREE.Material).dispose();
      point.material = base.material;
      point.name = "Grafted point";
      point.frustumCulled = false;
      base.add(point);
      this.pointCaster = { root: weapon, bones: [{ node: point }] };
    }
    if (this.pointCaster) {
      const point = this.pointCaster.bones[0].node;
      point.visible = enabled;
      // A new one shines like the rest of the blade.
      point.material = base.material;
      this.rustyPoint?.dispose();
      this.rustyPoint = undefined;
    }
    rig.stance.bladeLength[rig.e] = 1;
    fitSwordPoint(rig, enabled);
    this.fitBlade(rig);
  }
  // Left out overnight, the point rusts and crumbles off the old blade, from 0
  // to 1. The blade itself has seen worse.
  rustPoint(amount: number) {
    const point = this.pointCaster?.bones[0].node;
    if (!point || !this.pointCaster!.bones[0].node.visible) return;
    if (!this.rustyPoint) {
      const sound = point.material as THREE.ShaderMaterial;
      // All that the two look like is shared, blood included, but for the rust.
      this.rustyPoint = sound.clone();
      this.rustyPoint.uniforms = { ...sound.uniforms, graftRust: this.graftRust };
      point.material = this.rustyPoint;
    }
    this.graftRust.value = amount;
    if (amount >= 1) point.visible = false;
  }
  private fitBlade(rig: HeroRig) {
    this.cuttingLength.value = rig.restingBladeLength;
    this.bladeStretch.value = rig.stance.bladeLength[rig.e];
    this.bladeHeel.scale.copy(rig.bladeHeel.scale);
    this.bladeTip.position.copy(rig.bladeTip.position);
  }

  // ---- Its pose
  // Put the models where the joints of its rig are. The root stays wherever
  // the figure stands.
  wear() {
    const { numbers, nodes, hero } = this, { shapes } = (hero ?? this.animal!).bones.skeleton;
    readPose((hero ?? this.animal!).bones, numbers);
    for (let i = 1, k = poseSize; i < nodes.length; i++, k += poseSize) {
      const node = nodes[i];
      node.position.fromArray(numbers, k);
      node.quaternion.fromArray(numbers, k + 3);
      node.scale.fromArray(numbers, k + 7);
      // Breath swells the skin, and not the joints that hang from it. A stone
      // or an arrow is only there while it is held.
      if (shapes[i] instanceof BoneShape) node.children[0].scale.fromArray(numbers, k + 10);
      else node.visible = numbers[k + 13] === 1;
    }
    if (!hero) return;
    for (let i = 0; i < 2; i++) {
      this.grips[i].gripTurn.value.copy(hero.stance.gripTurns.at(hero.e * 2 + i));
      this.grips[i].gripRoll.value = hero.stance.gripRolls[hero.e * 2 + i];
    }
    this.fitBlade(hero);
  }
  // A pose that comes from somewhere else. `m` is what the animal was doing.
  show(numbers: Float64Array, time: number, m?: BeastMoment) {
    const rig = this.animal!;
    writePose(rig.bones, numbers);
    this.root.position.copy(rig.root.position);
    this.root.quaternion.copy(rig.root.quaternion);
    if (this.callGape && m) {
      if (rig.bow) recallBow(rig.bow, m, m.stride.posedAt[m.e]);
      openMouth(rig, this.callGape, m);
    }
    this.wear();
    this.ruffle(time);
  }
  // Fur lags behind the skin.
  private ruffle(time: number) {
    for (const spring of this.fur) spring.update(time);
    if (newCoats.worn && !this.grown && this.animal && hasHair(this.form)) for (const _ of this.growCoat());
    if (this.grown && newCoats.worn) this.root.updateWorldMatrix(true, true);
    for (const hair of this.grown ?? []) {
      hair.visible = newCoats.worn;
      if (hair.visible) hair.update(time);
    }
  }
  // Hair takes a moment to make, so only those who are seen with it have any.
  // Whoever has the time can do one part of the body after the other.
  *growCoat() {
    const kinds = this.bones.map(({ node }) => node.name.split("-")[0]), count = new Map<string, number>(), grown: BeastHair[] = [];
    for (const [i, { node, tip, key }] of this.bones.entries()) {
      const kind = kinds[i], tail = kind === "tail", index = tail ? count.get(kind) ?? 0 : 0;
      count.set(kind, index + 1);
      const hair = BeastHair.on(node.children[0], { key, kind, index, form: this.form, last: tail && kinds.lastIndexOf(kind) === i }, v(tip));
      if (hair) grown.push(hair);
      yield;
    }
    this.grown = grown;
  }

  // Strike a pose without any rules, wherever the figure stands now.
  animate(time: number, speed: number, swing: number, side: number, hurt: number, gait?: RunPose) {
    const { hero, animal } = this, { root } = hero ?? animal!;
    this.root.updateMatrixWorld();
    root.position.copy(this.root.position);
    root.rotation.copy(this.root.rotation);
    if (hero) {
      poseSwordsman(hero, time, speed, swing, side, hurt, gait);
      this.wear();
      this.cloth?.update(time, clamp(speed, 0, 1), gait?.glide);
      this.updateHair(time);
      return;
    }
    const moment: BeastMoment = { throwPhase: -1, heavy: false, spitYaw: 0, ...this.act, ...this.memory!, time, last: NaN, cycle: swing, side,
      rhythm: this.rhythm };
    poseBeast(animal!, moment);
    if (this.callGape) openMouth(animal!, this.callGape, moment);
    this.wear();
    this.ruffle(time);
  }
  advanceFeet(distance: number, dt: number, lateral?: number, forward?: number) {
    this.animal!.root.rotation.copy(this.root.rotation);
    advanceBeastFeet(this.animal!, { ...this.memory!, move: this.act.move }, distance, dt, lateral, forward, this.rhythm);
  }
  // Hang the riding cape from their shoulder, or the Feather cloak from both of them again.
  wearCape(cape?: RidingCape) {
    if (cape === this.cape) return;
    this.cape?.show(false);
    this.cape = cape;
    cape?.show(true);
    const { surface, cloth } = this.cloak!, { node } = this.bones.find(bone => bone.node.name === "cape")!;
    const [worn] = node.children, next = cape?.mesh ?? surface;
    node.children[0] = next;
    worn.parent = null;
    next.parent = node;
    this.cloth = cape?.hang ?? cloth;
    this.hair!.fallOn(node, this.cloth);
    this.hairMaterial!.uniforms.hairMantleDepth.value = this.hair!.mantleDepth;
  }
  updateHair(time: number) {
    this.cape?.update(time);
    this.hair?.update(time);
    this.outfit?.update(time);
  }

  dispose() {
    if (this.gone) return;
    this.gone = true;
    this.injuries?.dispose();
    this.cloak?.cloth.dispose();
    this.hair?.mantleDepth.dispose();
    this.hairMaterial?.dispose();
    for (const material of this.ownedMaterials) material.dispose();
    this.rustyPoint?.dispose();
    for (const hair of this.grown ?? []) hair.dispose();
    this.wounds.dispose();
    this.pointCaster?.bones[0].node.geometry.dispose();
    for (const bone of this.bones) {
      releasePart(bone.key);
      bone.node.removeFromParent();
    }
    this.root.removeFromParent();
  }
}

type Fragment = {
  node: THREE.Group;
  skeleton: number | ChimeraPart;
  boneToCut?: THREE.Matrix4;
  tip: V;
  offset: THREE.Vector3;
  side: number;
  // How much of the part a cut has left here.
  share: number;
  start: Particle;
  end: Particle;
  axis: THREE.Vector3;
  // How far it has come round since death, and how it lay then.
  turn: THREE.Quaternion;
  rotation: THREE.Quaternion;
  rib?: { point: Particle; rest: THREE.Vector3; opposite?: Particle };
};

const segmentMass: Record<string, number> = {
  hip: 13,
  spine: 25,
  head: 6,
  neck: 3,
  belly: 9,
  jaw: 1.5,
  ear: .22,
  arm: 4,
  forearm: 3,
  hand: .68,
  thumb: .07,
  fingers: .15,
  fingertips: .08,
  thigh: 8,
  shin: 4,
  pastern: 1.7,
  foot: 2,
  toes: .30,
  tail: 1.1,
};

const sliver = .3;

// How far the furthest of these spots is from the line.
function aside(start: THREE.Vector3, end: THREE.Vector3, spots: readonly THREE.Vector3[]) {
  const line = new THREE.Line3(start, end), near = new THREE.Vector3();
  let most: THREE.Vector3 | undefined;
  for (const spot of spots) {
    const off = spot.clone().sub(line.closestPointToPoint(spot, false, near));
    if (!most || off.lengthSq() > most.lengthSq()) most = off;
  }
  return most;
}

// How far the joints of a dead one give, next to those of most. A long armoured
// back stays stiff, and a small monkey flops.
const looseness: Partial<Record<(typeof bestiary)[number]["species"], number>> = {
  bull: .85, crocodile: .7, goat: .95, hyena: .95, monkey: 1.2,
};

export class DeathFX {
  private readonly fall: WeightedRagdoll;
  private readonly decay: CorpseDecay;
  readonly boss:boolean;
  private age = 0;
  private accumulator = 0;
  private readonly points: Particle[] = [];
  private readonly links: Link[] = [];
  private readonly fragments: Fragment[] = [];
  // Ordinary bodies hang together at their joints. The bosses fall as they are tuned to.
  private readonly joints?: RagdollJoints;
  // Skin that bends with the joint it grows over.
  private readonly hinges: { turn: THREE.Quaternion; under: THREE.Quaternion; parent: Fragment; child: Fragment }[] = [];
  readonly remains = new THREE.Group();
  caster?: {root: THREE.Group; bones: {node: THREE.Group}[]};
  readonly blood: BloodSpill;
  private readonly floor: number;
  private readonly organs: OrganSpill[] = [];
  private readonly fractures: THREE.Mesh[] = [];
  private readonly cutNodes: THREE.Group[] = [];
  private readonly fur: FurSpring[] = [];
  private readonly caps: ReturnType<CorpseStore["faces"]["take"]>[] = [];
  private readonly skins: THREE.ShaderMaterial[] = [];
  private readonly coats: THREE.Material[] = [];
  private readonly hair: BeastHair[] = [];
  private readonly store: CorpseStore;
  constructor(
    private fig: CorpseRig,
    scene: THREE.Scene,
    blow: Blow,
    incoming = new THREE.Vector3(),
    finalContact?: THREE.Mesh,
    pulse=unaccented,
    motion?: FallMotion,
    // Without one the body brings its own parts and takes them along.
    private readonly shared?: CorpseStore,
  ) {
    const store = this.store = shared ?? new CorpseStore(scene);
    this.decay = new CorpseDecay(store.skeletons);
    fig.root.updateWorldMatrix(true, true);
    this.floor = fig.root.getWorldPosition(new THREE.Vector3()).y;
    fig.wounds?.highlight(pulse);
    this.blood = store.blood.take();
    this.blood.begin(blow, !blow.blunt, pulse);
    const massScale = fig.massScale;
    scene.add(this.remains);
    this.boss=fig.form===undefined;
    if (fig.form !== undefined) this.joints = new RagdollJoints(looseness[bestiary[fig.form].species] ?? 1);
    this.fall=new WeightedRagdoll(fig.form===undefined ? "boss" : bestiary[fig.form].sizeClass,motion,this.joints);
    if (finalContact || motion) this.caster = {root: this.remains, bones: this.fragments};
    const byBone = new Map<CorpseBone, {pieces: Fragment[]; plane?: THREE.Plane}>();
    const connect = (a: Particle, b: Particle) =>
      this.links.push({ a, b, length: a.p.distanceTo(b.p) });
    const particle = (
      p: THREE.Vector3,
      mass: number,
      radius: number,
    ): Particle => {
      const pt = {
        p,
        previous: p.clone(),
        mass,
        radius,
      };
      this.points.push(pt);
      return pt;
    };
    const opened = new Set<string>();
    // The joints that one side of a bone keeps: its own, and those of whatever hangs on it.
    const socketOf = ({ node, base }: CorpseBone) => node.localToWorld(base ? v(base) : new THREE.Vector3());
    const heldAt = (bone: CorpseBone, side: number, plane?: THREE.Plane) => {
      const keeps = (at: THREE.Vector3) => {
        const depth = plane?.distanceToPoint(at) ?? 0;
        return !side || Math.abs(depth) < .08 || (depth < 0 ? -1 : 1) === side;
      };
      return [...bone.parent ? [socketOf(bone)] : [], ...fig.bones.filter(({ parent }) => parent === bone).map(socketOf)].filter(keeps);
    };
    for (const bone of fig.bones) {
      const mesh = bone.node.children[0] as THREE.Mesh;
      const kind = bone.kind ?? bone.node.name.split("-")[0];
      const skeleton=fig.form === undefined ? bone.skeleton : fig.form;
      if(skeleton===undefined)throw new Error("Missing skeletal profile for "+kind);
      let faces: ReturnType<typeof store.faces.take> | undefined;
      const split = section(mesh, blow, mesh === finalContact, () => (faces = store.faces.take()).cap);
      const frame = split ? mesh : bone.node;
      // The jaw pivots about a hinge. Its sliced skin and cut plane are in
      // mesh coordinates, while the unsliced bones are relative to the hinge.
      const boneToCut=split && bone.skeleton ? mesh.matrix.clone().invert() : undefined;
      const rotation = frame.getWorldQuaternion(new THREE.Quaternion());
      const origin = frame.getWorldPosition(new THREE.Vector3());
      const socket = bone.node.localToWorld(bone.base ? v(bone.base) : new THREE.Vector3());
      const tip = bone.node.localToWorld(v(bone.tip));
      const axis = tip.clone().sub(socket).normalize();
      const pieces: Fragment[] = [];
      const plane = split?.plane.clone().applyMatrix4(mesh.matrixWorld);
      byBone.set(bone, {pieces,plane});
      const organ =
        split &&
        openedOrgan(kind, mesh, split.cap, split.plane, fig.form ?? 0);
      if (faces) {
        this.caps.push(faces);
        faces.material.uniforms.killPulse = pulse;
      }
      const whole = split ? undefined : BeastHair.of(mesh);
      if (whole) this.hair.push(whole);
      for (const sign of split ? [-1, 1] : [0]) {
        let node = bone.node,
          startPos = socket.clone(),
          endPos = tip.clone();
        if (split) {
          node = new THREE.Group();
          mesh.getWorldScale(node.scale);
          node.name = (bone.node.name || kind) + (sign < 0 ? "-below-cut" : "-above-cut");
          // Both halves keep the actor's atlases and frozen skin pose.
          const { half, skin: mat, eyes } = store.half(mesh);
          mat.uniforms.cutPlane.value.set(...split.plane.normal.toArray(), split.plane.constant).multiplyScalar(sign);
          mat.uniforms.killPulse.value = pulse.value;
          this.skins.push(mat);
          if (mat.defines.BEAST_SURFACE) wearCoat(half);
          if (eyes) this.coats.push(eyes);
          const hair = BeastHair.of(mesh);
          if (hair) this.hair.push(hair.half(half, mat.uniforms.cutPlane.value));
          node.add(half, faces!.sides[sign < 0 ? 0 : 1]);
          const exposed = exposedBone(
            kind,
            v(bone.tip),
            mesh.geometry.boundingBox!,
            split.plane,
            split.cap,
            sign,
            kind => store.stump(kind),
          );
          if (exposed) {
            (exposed.material as THREE.ShaderMaterial).uniforms.killPulse=pulse;
            node.add(exposed);
            this.fractures.push(exposed);
          }
          if (organ && organ.side === sign && !opened.has(organ.type)) {
            opened.add(organ.type);
            const exit = split.plane.normal
              .clone()
              .multiplyScalar(-sign)
              .transformDirection(mesh.matrixWorld);
            const velocity = incoming
              .clone()
              .addScaledVector(blow.travel, Math.min(4, blow.speed * 0.14));
            const spilled = store.organ(organ.type);
            spilled.spill(scene, node, organ.anchor, mesh.matrixWorld, exit, velocity, fig.root.scale.x, this.floor, pulse);
            this.organs.push(spilled);
          }
          this.cutNodes.push(node);
          this.blood.addWound(node, split.cap);
          const center = mesh.localToWorld(
            split.means[sign < 0 ? 0 : 1].clone(),
          );
          const halfLength = Math.max(0.045, socket.distanceTo(tip) * 0.16);
          startPos = center.clone().addScaledVector(axis, -halfLength);
          endPos = center.clone().addScaledVector(axis, halfLength);
        }
        // A piece hangs on by the joints that are left to it. One may be far to the
        // side of the bone, as at a muzzle that was cut off. So a cut piece reaches
        // from a joint through the middle of its weight.
        const held = this.joints ? heldAt(bone, sign, plane) : [];
        if (split && held.length) {
          const center = startPos.clone().add(endPos).multiplyScalar(.5);
          if (held[0].distanceTo(center) > startPos.distanceTo(endPos) / 2) {
            startPos = held[0].clone();
            endPos = center.multiplyScalar(2).sub(held[0]);
          }
        }
        if (fig.form !== undefined && (kind === "spine" || kind === "head"))
          this.fur.push(
            new FurSpring(
              node,
              kind === "head" ? v([0, 0.28, -0.28]) : v([0.13, 0.63, 0.21]),
              18,
            ),
          );
        const fraction = split ? split.fractions[sign < 0 ? 0 : 1] : 1;
        const mass = 0.5 * segmentMass[kind] * massScale * fraction;
        const girth = bone.radius ? bone.radius * Math.cbrt(fraction) : clamp(0.068 * Math.cbrt(mass), 0.045, 0.19);
        const start = particle(startPos, mass, girth),
          end = particle(endPos, mass, girth * 0.85);
        this.fall.track(start,bone.node,kind,incoming);
        this.fall.track(end,bone.node,kind,incoming);
        const f: Fragment = {
          node, tip: bone.tip, skeleton, boneToCut,
          start,
          end,
          axis: endPos.clone().sub(startPos).normalize(),
          turn: new THREE.Quaternion(),
          rotation,
          side: sign,
          share: fraction,
          offset: origin
            .clone()
            .sub(startPos)
            .applyQuaternion(rotation.clone().invert()),
        };
        pieces.push(f);
        this.fragments.push(f);
        this.joints?.add(f);
        connect(start, end);
        const shoulder = this.joints && kind === "spine" ? fig.bones.find(({ parent, kind, node }) => parent === bone && (kind ?? node.name).startsWith("arm")) : undefined;
        if (shoulder) {
          // Half a trunk to either side. Without it, one that falls on a shoulder
          // stays up on that like a board.
          const at = bone.node.worldToLocal(shoulder.node.localToWorld(shoulder.base ? v(shoulder.base) : new THREE.Vector3())).setY(0).setZ(0);
          const lateral = bone.node.localToWorld(at).sub(bone.node.localToWorld(new THREE.Vector3())).multiplyScalar(.8 * Math.cbrt(fraction));
          const [rib, other] = [1, -1].map(side => particle(startPos.clone().addScaledVector(lateral, side), mass * .4, girth * .45));
          for (const point of [rib, other]) {
            this.fall.track(point, bone.node, kind, incoming);
            connect(start, point);
            connect(end, point);
          }
          connect(rib, other);
          f.rib = { point: rib, rest: lateral, opposite: other };
        } else if (bone.rib) {
          const lateral = bone.node.localToWorld(v(bone.rib)).sub(socket).multiplyScalar(Math.cbrt(fraction));
          const rib = particle(startPos.clone().add(lateral), mass * .65, girth * .8);
          this.fall.track(rib,bone.node,kind,incoming);
          connect(start, rib);
          connect(end, rib);
          f.rib = { point: rib, rest: lateral };
        } else {
          // A line can't tell which way up it lies. If another joint is well off it,
          // the piece needs some width, or nothing could hold the two together and
          // they would throw each other round without end.
          const lateral = aside(startPos, endPos, held);
          if (lateral && lateral.length() > .3 * startPos.distanceTo(endPos)) {
            const [rib, other] = [1, -1].map(side => particle(startPos.clone().add(endPos).multiplyScalar(.5).addScaledVector(lateral, side), mass * .4, girth * .45));
            for (const point of [rib, other]) {
              this.fall.track(point, bone.node, kind, incoming);
              connect(start, point);
              connect(end, point);
            }
            connect(rib, other);
            f.rib = { point: rib, rest: rib.p.clone().sub(startPos), opposite: other };
          }
        }
      }
      const parent = bone.parent && byBone.get(bone.parent);
      if (parent) {
        // Reattach each anatomical socket to the material that surrounds it.
        // Never bridge a wound with a joint from the opposite half.
        const parentDepth = parent.plane?.distanceToPoint(socket) ?? 0;
        const childDepth = plane?.distanceToPoint(socket) ?? 0;
        const crossesBoth = parent.plane && plane && Math.abs(parentDepth) < .08 && Math.abs(childDepth) < .08;
        const sides = crossesBoth ? [-1, 1] : [parentDepth < 0 ? -1 : 1];
        for (const sign of sides) {
          const childSide = crossesBoth ? sign : childDepth < 0 ? -1 : 1;
          const child = pieces.find(f => f.side === childSide) ?? pieces[0];
          const base = parent.pieces.find(f => f.side === sign) ?? parent.pieces[0];
          if (this.joints) this.joints.join(base, child, socket, kind, Math.min(base.share, child.share) < .5);
          else {
            connect(base.end, child.start);
            connect(base.start, child.start);
          }
          this.fall.brace(base.start, child.end);
          if (base.rib && !this.joints) connect(base.rib.point, child.start);
        }
      }
    }
    this.joints?.settle(connect);
    if (this.joints) this.mendJoints(byBone, pulse);
    this.fall.prepare(this.connectedPieces(),this.links,blow,massScale);
    for (const f of this.fragments) this.remains.attach(f.node);
    fig.root.removeFromParent();
    // An uncut parent may already have been reparented into the scene.
    // Remove the original unsliced render nodes wherever they ended up.
    for (const [bone, {pieces}] of byBone)
      if (pieces.length === 2) bone.node.removeFromParent();
    this.update(0);
  }
  // Before anything moves: skin over a joint follows it from here on, and flesh
  // fills the end of a part that the cut has laid open.
  // A thin slice of a part that a cut leaves on its neighbour is a large open face
  // with next to no skin, and would hang over the edge. It goes, and the neighbour
  // is closed instead.
  private slivers() {
    const { pairs } = this.joints!, thin = new Set<Fragment>();
    for (const f of this.fragments)
      if (f.side && f.share < sliver) {
        const held = pairs.filter(({ parent, child }) => parent === f || child === f).length;
        // The loose end of a limb is something to see, but a ring out of the trunk isn't.
        if (held === 1 || (!held && /^(spine|belly|neck|hip)/.test(f.node.name))) thin.add(f);
      }
    return thin;
  }
  private mendJoints(byBone: Map<CorpseBone, {pieces: Fragment[]; plane?: THREE.Plane}>, pulse: typeof unaccented) {
    const thin = this.slivers(), { pairs } = this.joints!;
    for (const f of thin) f.node.visible = false;
    for (const [bone, {pieces, plane}] of byBone) {
      const mesh = bone.node.children[0] as THREE.Mesh, parent = bone.parent && byBone.get(bone.parent);
      const turn = (mesh.material as THREE.ShaderMaterial).uniforms?.garmentTurn as { value: THREE.Quaternion } | undefined;
      // It was the turn of the living bone, which from now on lies in the world.
      if (turn) turn.value = turn.value.clone();
      if (!parent) continue;
      const socket = bone.node.localToWorld(bone.base ? v(bone.base) : new THREE.Vector3());
      const size = mesh.geometry.boundingBox!.getSize(new THREE.Vector3()).multiplyScalar(.35 * mesh.getWorldScale(new THREE.Vector3()).x);
      const cut = plane ?? parent.plane, bared = pairs.some(pair => pieces.includes(pair.child as Fragment) && parent.pieces.includes(pair.parent as Fragment) && (thin.has(pair.child as Fragment) || thin.has(pair.parent as Fragment)));
      const laidOpen = bared || cut && Math.abs(cut.distanceToPoint(socket)) < Math.min(size.x, size.y, size.z);
      if (laidOpen) {
        this.fill(pieces, mesh, socket, bone.node.localToWorld(v(bone.tip)), pulse);
        const { node, base, tip } = bone.parent!;
        this.fill(parent.pieces, node.children[0] as THREE.Mesh, socket, node.localToWorld((base ? v(base) : new THREE.Vector3()).lerp(v(tip), .5)), pulse);
      } else if (turn && !plane) {
        const [child] = pieces, base = this.joints!.pairs.find(pair => pair.child === child)?.parent as Fragment | undefined;
        if (base) this.hinges.push({ turn: turn.value, under: bone.node.parent!.getWorldQuaternion(new THREE.Quaternion()), parent: base, child });
      }
    }
  }
  private fill(pieces: readonly Fragment[], mesh: THREE.Mesh, mouth: THREE.Vector3, middle: THREE.Vector3, pulse: typeof unaccented) {
    const at = mesh.worldToLocal(mouth.clone()), outward = at.clone().sub(mesh.worldToLocal(middle.clone())).normalize();
    for (const { side, node } of pieces) {
      const skin = side ? node.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> : mesh;
      if (!node.visible) continue;
      const left = side ? (skin.material as THREE.ShaderMaterial).uniforms.cutPlane.value as THREE.Vector4 : undefined;
      let faces: ReturnType<CorpseStore["faces"]["take"]> | undefined;
      if (!plug(mesh, at, outward, left, () => (faces = this.store.faces.take()).cap)) continue;
      faces!.material.uniforms.killPulse = pulse;
      this.caps.push(faces!);
      skin.add(faces!.sides[0]);
    }
  }
  private connectedPieces() {
    // Transfer momentum once per connected piece so the joint solver cannot
    // average away a kick at the blade contact across a chain of resting limbs.
    const neighbors = new Map(this.points.map((p) => [p, [] as Particle[]]));
    for (const { a, b } of this.links) {
      neighbors.get(a)!.push(b);
      neighbors.get(b)!.push(a);
    }
    for (const { parent, child } of this.joints?.pairs ?? []) {
      neighbors.get(parent.start)!.push(child.start);
      neighbors.get(child.start)!.push(parent.start);
    }
    const seen = new Set<Particle>();
    const bodies = [];
    for (const root of this.points) {
      if (seen.has(root)) continue;
      const points = [root],
        center = new THREE.Vector3();
      let mass = 0;
      seen.add(root);
      for (const p of points) {
        mass += p.mass;
        center.addScaledVector(p.p, p.mass);
        for (const next of neighbors.get(p)!)
          if (!seen.has(next)) {
            seen.add(next);
            points.push(next);
          }
      }
      center.divideScalar(mass);
      bodies.push({points,center,mass});
    }
    return bodies;
  }
  update(dt: number): boolean {
    this.age += dt;
    if (this.age > 12) return false;
    if (this.age >= 4) {
      // Freeze the final simulation pose. From here the wind only advances
      // a shader clock, and open cuts no longer feed fresh blood.
      this.caster=undefined;
      this.blood.outlets.length=0;
      this.decay.update(this.age,this.remains,this.fragments,this.organs,this.floor);
      this.blood.update(dt);
      return true;
    }
    this.accumulator += Math.min(dt, 0.08);
    while (this.accumulator >= ragdollStep) {
      this.fall.step(this.points,this.links,this.floor);
      this.accumulator -= ragdollStep;
    }
    const axis = new THREE.Vector3();
    this.joints?.turnAll();
    for (const f of this.fragments) {
      axis.subVectors(f.end.p, f.start.p).normalize();
      const turn = this.joints ? f.node.quaternion.copy(f.turn) : f.node.quaternion.setFromUnitVectors(f.axis, axis);
      if (f.rib && !this.joints) {
        const from = f.rib.rest.clone().applyQuaternion(turn).projectOnPlane(axis).normalize();
        const to = f.rib.point.p.clone().sub(f.start.p).projectOnPlane(axis).normalize();
        const roll = Math.atan2(from.clone().cross(to).dot(axis), from.dot(to));
        turn.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, roll));
      }
      turn.multiply(f.rotation);
      f.node.position
        .copy(f.offset)
        .applyQuaternion(f.node.quaternion)
        .add(f.start.p);
    }
    for (const { turn, under, parent, child } of this.hinges)
      turn.copy(parent.turn).multiply(under).invert().multiply(child.turn).multiply(child.rotation);
    for (const spring of this.fur) spring.update(this.age);
    if (this.hair.length) this.remains.updateWorldMatrix(true, true);
    for (const hair of this.hair) hair.update(this.age);
    for (const organ of this.organs) organ.update(dt);
    this.blood.update(dt);
    return true;
  }
  dispose() {
    this.decay.dispose();
    const { store } = this;
    for (const organ of this.organs) store.giveOrgan(organ);
    for (const bone of this.fractures) store.giveStump(bone);
    for (const faces of this.caps) store.faces.give(faces);
    for (const node of this.cutNodes) node.removeFromParent();
    for (const coat of this.coats) coat.dispose();
    for (const hair of this.hair.splice(0)) hair.dispose();
    this.coats.length = 0;
    for (const skin of this.skins) store.giveSkin(skin);
    store.blood.give(this.blood);
    // The same body never comes back.
    for (const list of [this.organs, this.fractures, this.caps, this.skins]) list.length = 0;
    this.remains.removeFromParent();
    this.fig.dispose();
    if (!this.shared) store.dispose();
  }
}
