import * as T from "three";
import { ChimeraEyes } from "./chimeraEyes";
import { addCoatLayer, matchCoat } from "./coatLayer";
import type { ChimeraPart } from "./chimeraSkeleton";
import type { CorpseStore } from "./corpseStore";
import { EnemyWounds } from "./enemyWounds";
import { DeathFX, type CorpseBone } from "./figures";
import { FurSpring } from "./fur";
import { GrizzlyBack } from "./grizzlyBack";
import { GrizzlyDrool } from "./grizzlyDrool";
import { GrizzlyFlesh, mostPads } from "./grizzlyFlesh";
import { grizzlyEye, headLayout } from "./grizzlyModel";
import { bindSculpt } from "./creatureSculpt";
import { enemyAtlas } from "./enemyAtlases";
import { grizzlyParts, grizzlySize, grizzlySkeleton, type GrizzlyParts } from "./grizzlyRig";
import { GrizzlyTongue } from "./grizzlyTongue";
import { RoarMouth, type HeatHaze } from "./heatHaze";
import { unaccented } from "./killFlash";
import type { SkinCut } from "./rules/chimeraWounds";
import { grizzly, GrizzlyMind } from "./rules/schema";
import type { Blow } from "./sever";
import { layPose } from "./skeleton";
import { prepareSkinCells } from "./skinCells";
import { splatMesh } from "./splats";
import type { FallMotion } from "./weightedRagdoll";

// The Hungry Bear in a browser: one node for every joint of its skeleton.
// It takes its pose from the rules and moves only what no rule looks at: hair,
// eyes, tongue, spit and wounds.
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);

export class Grizzly {
  readonly root: T.Object3D;
  // How much room the camera leaves. Less than all of it, so that it looms.
  readonly size = .72 * grizzlySize;
  // In the order of the skeleton. The first child of a node is its skin.
  readonly nodes: readonly T.Object3D[];
  readonly bones: readonly { readonly node: T.Object3D }[];
  readonly wounds = new EnemyWounds(true);
  readonly parts: GrizzlyParts<T.Object3D>;
  private readonly eyes: ChimeraEyes;
  private readonly flesh: GrizzlyFlesh;
  private readonly furSprings: readonly FurSpring[];
  private readonly mouth: RoarMouth;
  private readonly tongue: GrizzlyTongue;
  private readonly drool: GrizzlyDrool;
  private readonly back = new GrizzlyBack();
  // The hair on each skin.
  private readonly coats = new Map<T.Mesh, T.Mesh>();
  private clock = 0;

  constructor() {
    const nodes: T.Object3D[] = [], rest: T.Vector3[] = [], hides: [T.Object3D, T.Mesh][] = [];
    for (const { at, parent } of grizzlySkeleton.shapes) rest.push(parent < 0 ? at.clone() : rest[parent].clone().add(at));
    for (const { name, at, size, order, parent, skin } of grizzlySkeleton.shapes) {
      const node = new T.Group();
      node.name = name;
      node.position.copy(at);
      if (size) node.scale.copy(size);
      if (order) node.rotation.order = order;
      if (skin) {
        const mesh = splatMesh(skin.geometry, true), { material } = mesh, { defines, uniforms } = material, plate = enemyAtlas("./grizzly-study.webp");
        defines.GRIZZLY_COAT = 1;
        if (name === "head" || name === "jaw") {
          bindSculpt(material, headLayout(), plate);
          Object.assign(defines, { CHIMERA_STUDY: 1, LION_MOUTH: 1, CHIMERA_COAT: 1 });
          uniforms.lionLowerJaw = { value: name === "jaw" ? 1 : 0 };
          uniforms.bossHide = enemyAtlas("./chimera-hide.webp");
        } else {
          hides.push([node, mesh]);
          defines.LIVING_FAT = mostPads;
          defines.FLAT_DEPTH = 1;
          if (name === "pelvis" || name === "chest" || name === "neck") {
            defines.BENDING_BACK = 1;
            Object.assign(uniforms, this.back.bind(name));
          }
          Object.assign(uniforms, { creaturePlate: plate, furLag: { value: v() }, coatOffset: { value: rest[nodes.length].clone() },
          coatGroom: { value: /upper|lower|paw|fingers/.test(name) ? new T.Vector2(.2, .98) : new T.Vector2(.80, .60) } });
        }
        mesh.position.copy(skin.offset);
        prepareSkinCells(skin.geometry);
        node.add(mesh);
      }
      nodes[parent]?.add(node);
      nodes.push(node);
    }
    this.nodes = nodes;
    this.root = nodes[0];
    this.bones = nodes.filter(node => (node.children[0] as T.Mesh | undefined)?.isMesh).map(node => ({ node }));
    this.flesh = new GrizzlyFlesh(nodes, new Map(nodes.map((node, i) => [node, rest[i]])));
    for (const [node, { geometry, material }] of hides) Object.assign((material as T.ShaderMaterial).uniforms, this.flesh.bind(node, geometry.boundingSphere!));
    const { head, jaw } = this.parts = grizzlyParts(nodes);
    this.eyes = new ChimeraEyes(head, meshOf(head), grizzlyEye);
    this.mouth = new RoarMouth(head, v(0, -.13, -.49), jaw);
    this.tongue = new GrizzlyTongue(jaw);
    const { defines, uniforms } = meshOf(jaw).material as T.ShaderMaterial;
    defines.GRIZZLY_TONGUE = 1;
    Object.assign(uniforms, { tongueReach: { value: this.tongue.reach }, tongueCurl: this.tongue.curl });
    this.furSprings = [new FurSpring(head, v(0, .3, 0), 22, grizzlySize)];
    for (const { node } of this.bones) this.coats.set(meshOf(node), addCoatLayer(meshOf(node)));
    this.drool = new GrizzlyDrool(meshOf(head), meshOf(jaw));
    this.root.add(this.drool.mesh);
  }

  show(numbers: ArrayLike<number>) {
    layPose(this.nodes, numbers);
    this.back.update(this.parts);
    this.root.updateMatrixWorld(true);
  }
  // Its eyes stay on whoever it hunts, wherever the head is turned, in the
  // small quick jumps that people's eyes make.
  dress(dt: number, prey?: T.Vector3) {
    this.root.updateMatrixWorld(true);
    this.clock += dt;
    for (const spring of this.furSprings) spring.update(this.clock);
    this.flesh.update(dt);
    this.tongue.update(dt);
    this.drool.update(dt);
    const jump = Math.floor(this.clock * 2.7);
    if (prey) this.eyes.track(prey, dt, { x: .035 * Math.sin(jump * 12.9), y: .025 * Math.sin(jump * 78.2) });
  }
  emitHeat(haze: HeatHaze) {
    const state = GrizzlyMind.state.of(grizzly), attack = GrizzlyMind.attack.of(grizzly), winding = state === "wind";
    if ((attack !== "keen" && attack !== "charge") || (!winding && state !== "strike")) return;
    haze.add(this.mouth, 1.9, winding ? Math.min(1, GrizzlyMind.timer[grizzly] / 2.1) : 1, winding ? 0 : Math.min(1, GrizzlyMind.timer[grizzly] / 1.4));
  }
  cameraLandmarks(torso: T.Vector3, heads: T.Vector3[]) {
    this.parts.chest.getWorldPosition(torso);
    this.parts.head.getWorldPosition(heads[0]);
    this.parts.chest.getWorldPosition(heads[1]);
    this.parts.pelvis.getWorldPosition(heads[2]);
  }

  // ---- What the rules found
  // A paw has come down with this speed.
  footfall(at: T.Vector3, speed: number) { this.flesh.push(at, v(0, -speed, 0), 3.6); }
  meshAt(skin: number) { return this.nodes[skin]?.children[0] as T.Mesh | undefined; }
  slash(skin: number, cut: SkinCut, blow: Blow, damage: number) {
    const node = this.nodes[skin], mesh = this.meshAt(skin);
    if (!mesh) return;
    node.updateWorldMatrix(true, true);
    const world = node.matrixWorld, at = (p: T.Vector3) => p.clone().applyMatrix4(world);
    const triangle = ({ a, b, c }: T.Triangle) => new T.Triangle(at(a), at(b), at(c));
    this.flesh.push(at(cut.point), blow.travel.clone().multiplyScalar(1.4 + .5 * damage), 2.8);
    this.wounds.slash(mesh, { ...blow, point: at(cut.point), plane: cut.plane.clone().applyMatrix4(world),
      travel: cut.travel.clone().transformDirection(world) }, triangle(cut.a), triangle(cut.b), damage);
    matchCoat(mesh, this.coats.get(mesh)!);
  }

  // ---- After it has fallen
  createCorpse(scene: T.Scene, blow: Blow, velocity: T.Vector3, contact = this.meshAt(1)!, pulse = unaccented, motion?: FallMotion, store?: CorpseStore) {
    const bones: CorpseBone[] = [], { root, pelvis, chest, neck, head, jaw, legs } = this.parts;
    const limb = (node: T.Object3D, kind: string, skeleton: ChimeraPart, tip: T.Vector3, radius: number, parent?: CorpseBone) => {
      const bone: CorpseBone = { node: node as T.Group, kind, skeleton, tip: tip.toArray(), radius: radius * grizzlySize, parent };
      bones.push(bone);
      return bone;
    };
    const hips = limb(pelvis, "spine", "barrel", chest.position, .32);
    hips.base = [0, 0, .30];
    hips.rib = [.30, .10, .05];
    const ribs = limb(chest, "spine", "barrel", neck.position, .34, hips);
    ribs.rib = [.32, .10, -.35];
    for (const { upper, lower, paw, rear } of legs) {
      const long = limb(upper, rear ? "thigh" : "arm", "upper", lower.position, .15, rear ? hips : ribs);
      limb(paw, "foot", "paw", v(0, -.03, -.20), .08, limb(lower, rear ? "shin" : "forearm", "lower", paw.position, .10, long));
    }
    const skull = limb(head, "head", "lion", v(0, -.09, -.48), .28, limb(neck, "neck", "lionNeck", head.position, .22, ribs));
    limb(jaw, "jaw", "lionJaw", v(0, -.04, -.31), .07, skull);
    this.eyes.stop();
    this.drool.dispose();
    this.flesh.still();
    this.back.still();
    return new DeathFX({ root: root as T.Group, bones, wounds: this.wounds, massScale: 4.8, dispose: () => this.dispose() },
      scene, blow, velocity.clone(), contact, pulse, motion, store);
  }

  dispose() {
    this.wounds.dispose();
    this.drool.dispose();
    for (const { node } of this.bones) (meshOf(node).material as T.Material).dispose();
    for (const hair of this.coats.values()) (hair.material as T.Material).dispose();
    this.root.removeFromParent();
  }
}
const meshOf = (node: T.Object3D) => node.children[0] as T.Mesh;
