import * as T from "three";
import { ChimeraEyes } from "./chimeraEyes";
import { chimeraModel, studyLayout, type ChimeraStudy } from "./chimeraModel";
import { ramJoint, ramLip, ramMesh, ramShoulder } from "./chimeraRam";
import { ChimeraBend, chimeraParts, chimeraSize, chimeraSkeleton, type ChimeraParts } from "./chimeraRig";
import type { ChimeraPart } from "./chimeraSkeleton";
import type { CorpseStore } from "./corpseStore";
import { bindSculpt } from "./creatureSculpt";
import { enemyAtlas } from "./enemyAtlases";
import { EnemyWounds } from "./enemyWounds";
import { DeathFX, type CorpseBone } from "./figures";
import { FurSpring } from "./fur";
import { RoarMouth, type HeatHaze } from "./heatHaze";
import { unaccented } from "./killFlash";
import { lionLimb } from "./lionLimbs";
import { LionMane } from "./lionMane";
import { heavyAttack } from "./rules/chimera";
import { hasHead, profileOf } from "./rules/chimeraPose";
import type { SkinCut } from "./rules/chimeraWounds";
import { chimera, ChimeraEntrance, ChimeraPose, Lion, Mind, Ram, Serpent } from "./rules/schema";
import type { Blow } from "./sever";
import { layPose } from "./skeleton";
import { prepareSkinCells } from "./skinCells";
import { splatMesh } from "./splats";
import type { FallMotion } from "./weightedRagdoll";

// The Chimera in a browser: one node for every joint of its skeleton, dressed
// in hide, wool and scales. It takes its pose from the rules and moves only
// what no rule looks at: hair, eyes, breath and wounds.
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const headIds = [Lion, Ram, Serpent] as const;
export type ChimeraHead = typeof headIds[number];
type Dressing = { kind: "lower" | "ankle" | "paw" } | { hide: number } | { study: ChimeraStudy; jaw?: boolean } | "wool";

export class Chimera {
  readonly root: T.Object3D;
  // How much room the camera leaves around it.
  readonly size = chimeraSize;
  // In the order of the skeleton. The first child of a node is its skin.
  readonly nodes: readonly T.Object3D[];
  readonly bones: readonly { readonly node: T.Object3D }[];
  readonly wounds = new EnemyWounds(true);
  private readonly parts: ChimeraParts<T.Object3D>;
  private readonly bend: ChimeraBend;
  // How far the pads and the toes spread under the weight, for the shader.
  private readonly splays: readonly T.Vector2[];
  private readonly mane: LionMane;
  private readonly eyes: readonly ChimeraEyes[];
  private readonly furSprings: readonly FurSpring[];
  private readonly lionMouth: RoarMouth;
  private readonly ramMouth: RoarMouth;
  private readonly breath = { wait: 1.7, head: 0, state: "stalk", clock: 0 };
  private readonly mouth = v();

  constructor() {
    const dressings = dressingOf(), nodes: T.Object3D[] = [];
    for (const [i, shape] of chimeraSkeleton.shapes.entries()) {
      const node = new T.Group(), dressing = dressings[i];
      node.name = shape.name;
      node.position.copy(shape.at);
      if (shape.size) node.scale.copy(shape.size);
      if (shape.order) node.rotation.order = shape.order;
      if (dressing) node.add(skinned(shape.skin!.geometry, shape.skin!.offset, dressing));
      nodes[shape.parent]?.add(node);
      nodes.push(node);
    }
    this.nodes = nodes;
    this.root = nodes[0];
    this.bones = nodes.filter(node => (node.children[0] as T.Mesh | undefined)?.isMesh).map(node => ({ node }));
    const { body, legs, necks, heads, jaws, tail } = this.parts = chimeraParts(nodes);
    this.bend = new ChimeraBend(this.parts);
    this.bend.pelt.dress([body, ...legs.map(({ hip }) => hip)].map(meshOf));
    this.splays = legs.map(({ paw }) => shaderOf(paw).uniforms.pawLoad.value);
    const collar = shaderOf(necks[Ram]);
    collar.defines.CHIMERA_RAM_NECK = 1;
    Object.assign(collar.uniforms, { collarFrames: { value: this.bend.collar }, ramMount: { value: ramShoulder },
      limbFur: enemyAtlas("./chimera-lion-coat.webp") });
    for (const link of tail) {
      const shader = shaderOf(link);
      shader.defines.CHIMERA_SERPENT = 1;
      Object.assign(shader.uniforms, { tangentA: { value: v(0, 0, -1) }, tangentB: { value: v(0, 0, -1) } });
    }
    this.mane = new LionMane(heads[Lion], meshOf(heads[Lion]), chimeraSize);
    this.lionMouth = new RoarMouth(heads[Lion], v(0, -.13, -.49), jaws[Lion]);
    this.ramMouth = new RoarMouth(heads[Ram], ramLip);
    this.furSprings = [
      new FurSpring(body, v(.04, .49, .20), 30),
      new FurSpring(necks[Ram], ramJoint, 28),
      new FurSpring(heads[Ram], v(0, -.24, -.31), 24),
    ];
    this.eyes = heads.map((head, i) => new ChimeraEyes(head, meshOf(head), i));
  }

  // Stand as the rules say.
  show(numbers: ArrayLike<number>) {
    layPose(this.nodes, numbers);
    this.root.updateMatrixWorld(true);
  }
  // Call this after it has taken its pose. The eyes follow whoever it hunts,
  // and rest when that is nobody.
  dress(dt: number, quarry?: T.Vector3, onBreath?: (head: ChimeraHead, at: T.Vector3, skin: number) => void) {
    const { parts: { legs, tail }, breath } = this, lives = headIds.some(hasHead);
    this.root.updateMatrixWorld(true);
    this.bend.update();
    for (const { i, knee, ankle, paw } of legs) {
      this.splays[i].copy(ChimeraPose.pawLoads.at(chimera * 4 + i));
      for (const joint of [knee, ankle, paw]) {
        const back = shaderOf(joint).uniforms.jointReturn.value as T.Quaternion;
        back.copy(joint.quaternion).invert();
        if (back.w < 0) back.set(-back.x, -back.y, -back.z, -back.w);
      }
    }
    joinScales(tail);
    this.mane.update(dt);
    breath.clock += dt;
    for (const spring of this.furSprings) spring.update(breath.clock);
    for (const [i, eyes] of this.eyes.entries()) {
      if (hasHead(i)) eyes.wake(); else eyes.stop();
      if (quarry && lives) eyes.track(quarry, dt);
    }
    if (quarry && onBreath && lives && !ChimeraEntrance.has(chimera)) this.breathe(dt, onBreath);
  }
  // Its heads take turns to breathe while it stalks and rests.
  private breathe(dt: number, onBreath: (head: ChimeraHead, at: T.Vector3, skin: number) => void) {
    const { breath, parts: { heads } } = this, state = Mind.state.of(chimera);
    breath.wait -= dt;
    if (state !== breath.state && (state === "wind" || state === "rush")) breath.wait = Math.max(breath.wait, 1.1);
    breath.state = state;
    if (breath.wait > 0 || (state !== "stalk" && state !== "rest")) return;
    for (const offset of headIds) {
      const id = headIds[(breath.head + offset) % 3];
      if (!hasHead(id)) continue;
      onBreath(id, heads[id].getWorldPosition(this.mouth), this.nodes.indexOf(heads[id]));
      breath.head = (id + 1) % 3;
      break;
    }
    breath.wait = 3.5 + Math.random() * 2.5;
  }
  emitHeat(haze: HeatHaze) {
    const state = Mind.state.of(chimera), head = Mind.attackHead[chimera], timer = Mind.timer[chimera], { wind, rush } = profileOf();
    if (!heavyAttack() || !hasHead(head) || (state !== "wind" && state !== "rush")) return;
    const winding = state === "wind";
    haze.add(head === Lion ? this.lionMouth : this.ramMouth, 1.7, winding ? timer / wind : 1, winding ? 0 : timer / rush);
  }
  cameraLandmarks(torso: T.Vector3, heads: T.Vector3[]) {
    this.parts.body.getWorldPosition(torso);
    for (const i of headIds) this.parts.heads[i].getWorldPosition(heads[i]);
  }

  // ---- What the rules found
  // A piece of skin has the number of the joint that wears it.
  meshAt(skin: number) { return this.nodes[skin]?.children[0] as T.Mesh | undefined; }
  slash(skin: number, cut: SkinCut, blow: Blow, damage: number) {
    const node = this.nodes[skin], mesh = this.meshAt(skin);
    if (!mesh) return;
    node.updateWorldMatrix(true, true);
    const world = node.matrixWorld, at = (p: T.Vector3) => p.clone().applyMatrix4(world);
    const triangle = ({ a, b, c }: T.Triangle) => new T.Triangle(at(a), at(b), at(c));
    this.wounds.slash(mesh, { ...blow, point: at(cut.point), plane: cut.plane.clone().applyMatrix4(world),
      travel: cut.travel.clone().transformDirection(world) }, triangle(cut.a), triangle(cut.b), damage);
  }

  // ---- After it has fallen
  // The remains carry on at the speed the living body had.
  createCorpse(scene: T.Scene, blow: Blow, velocity: T.Vector3, contact = this.meshAt(1)!, pulse = unaccented, motion?: FallMotion, store?: CorpseStore) {
    const bones: CorpseBone[] = [], { root, body, legs, necks, heads, jaws, tail } = this.parts;
    const limb = (node: T.Object3D, kind: string, skeleton: ChimeraPart, tip: T.Vector3, radius: number, parent?: CorpseBone) => {
      const bone: CorpseBone = { node: node as T.Group, kind, skeleton, tip: tip.toArray(), radius: radius * chimeraSize, parent };
      bones.push(bone);
      return bone;
    };
    const barrel = limb(body, "spine", "barrel", v(0, .04, -.80), .46);
    barrel.base = [0, .02, .76];
    barrel.rib = [.49, .24, .30];
    for (const { hip, knee, ankle, paw, rear } of legs) {
      const upper = limb(hip, rear ? "thigh" : "arm", "upper", knee.position, .18, barrel);
      const lower = limb(knee, rear ? "shin" : "forearm", "lower", ankle.position, .105, upper);
      limb(paw, "foot", "paw", v(0, .015, -.23), .085, limb(ankle, "shin", "ankle", paw.position, .07, lower));
    }
    const withHead = (i: ChimeraHead, parent: CorpseBone) => {
      const skull = limb(heads[i], "head", i === Lion ? "lion" : i === Ram ? "ram" : "serpent",
        i === Ram ? ramLip : v(0, -.09, i === Lion ? -.48 : -.36), i === Lion ? .265 : i === Ram ? .225 : .14, parent);
      const jaw = jaws[i];
      if (jaw) limb(jaw, "jaw", i === Lion ? "lionJaw" : "serpentJaw", v(0, -.04, -.31), .07, skull);
    };
    for (const i of [Lion, Ram] as const)
      withHead(i, limb(necks[i], "neck", i === Lion ? "lionNeck" : "ramNeck", heads[i].position, i === Lion ? .24 : .14, barrel));
    // The nodes of the serpent are siblings positioned on a world-space chain.
    // Restore their anatomical parentage for the corpse's joint constraints.
    let previous = barrel;
    for (const [i, part] of tail.entries()) {
      const link = limb(part, "tail", "tail", v(0, 0, -.16), .15 - .005 * i, previous);
      link.base = [0, 0, .16];
      previous = link;
    }
    withHead(Serpent, previous);
    return new DeathFX({ root: root as T.Group, bones, wounds: this.wounds, massScale: 4.8, dispose: () => this.dispose() },
      scene, blow, velocity.clone(), contact, pulse, motion, store);
  }

  dispose() {
    this.wounds.dispose();
    for (const { node } of this.bones) (meshOf(node).material as T.Material).dispose();
    this.root.removeFromParent();
  }
}

const meshOf = (node: T.Object3D) => node.children[0] as T.Mesh;
const shaderOf = (node: T.Object3D) => meshOf(node).material as T.ShaderMaterial;

// ---- What each joint wears
function dressingOf() {
  const model = chimeraModel(), of: (Dressing | undefined)[] = chimeraSkeleton.shapes.map(() => undefined);
  const { body, legs, necks, heads, jaws, tail } = chimeraParts(of.map((_, i) => i));
  for (const i of [body, ...legs.map(({ hip }) => hip)]) of[i] = { study: model.torso };
  for (const { knee, ankle, paw } of legs) { of[knee] = { kind: "lower" }; of[ankle] = { kind: "ankle" }; of[paw] = { kind: "paw" }; }
  for (const i of tail) of[i] = { hide: 3 };
  // The lion's nape also carries textured guard hairs.
  of[necks[Lion]] = { hide: 0 };
  of[necks[Ram]] = of[heads[Ram]] = "wool";
  of[heads[Lion]] = { study: model.lion };
  of[jaws[Lion]!] = { study: model.lion, jaw: true };
  of[heads[Serpent]] = { study: model.serpent };
  of[jaws[Serpent]!] = { study: model.serpent, jaw: true };
  return of;
}
function skinned(geometry: T.BufferGeometry, offset: T.Vector3, dressing: Dressing): T.Mesh {
  const mesh = dressing === "wool" ? ramMesh(geometry, enemyAtlas("./chimera-study.webp"))
    : "kind" in dressing ? lionLimb(geometry, dressing.kind)
    : "hide" in dressing ? hide(geometry, dressing.hide) : study(geometry, dressing.study, !!dressing.jaw);
  prepareSkinCells(geometry);
  mesh.position.copy(offset);
  return mesh;
}
function hide(geometry: T.BufferGeometry, tile: number) {
  const mesh = splatMesh(geometry, tile === 0), { defines, uniforms } = mesh.material;
  defines.CHIMERA_HIDE = 1;
  uniforms.bossHide = enemyAtlas("./chimera-hide.webp");
  uniforms.hideTile = { value: tile };
  return mesh;
}
function study(geometry: T.BufferGeometry, { row }: ChimeraStudy, jaw: boolean) {
  const mesh = splatMesh(geometry, true), { material } = mesh, layout = studyLayout(row);
  bindSculpt(material, layout, enemyAtlas("./chimera-study.webp"));
  material.defines.CHIMERA_STUDY = 1;
  if (row === 0) {
    material.defines.LION_MOUTH = 1;
    material.uniforms.lionLowerJaw = { value: jaw ? 1 : 0 };
  }
  if (row === 0 || row === 3) {
    material.defines.CHIMERA_COAT = 1;
    material.uniforms.bossHide = enemyAtlas("./chimera-hide.webp");
  }
  return mesh;
}
// The scales of two links of the tail meet along the bend between them.
function joinScales(tail: readonly T.Object3D[]) {
  const directions = tail.map(({ quaternion }) => v(0, 0, -1).applyQuaternion(quaternion));
  const joint = (i: number) => i === 0 ? directions[0].clone() : i === tail.length ? directions[i - 1].clone()
    : directions[i - 1].clone().add(directions[i]).normalize();
  for (const [i, link] of tail.entries()) {
    const back = link.quaternion.clone().invert(), { tangentA, tangentB } = shaderOf(link).uniforms;
    tangentA.value.copy(joint(i)).applyQuaternion(back);
    tangentB.value.copy(joint(i + 1)).applyQuaternion(back);
  }
}
