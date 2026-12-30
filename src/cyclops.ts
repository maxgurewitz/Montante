import * as T from "three";
import { cyclopsLimbs } from "./cyclopsBody";
import { HeavyTrunk } from "./heavyTrunk";
import { type CyclopsHair, hairPlaces } from "./cyclopsHair";
import { GiantBones } from "./cyclopsBones";
import { FallingSkull } from "./cyclopsSkull";
import { cyclopsParts, cyclopsSkeleton } from "./cyclopsRig";
import { CyclopsSculpt, navelAt, cyclopsHeights, nippleAt } from "./cyclopsSculpt";
import { EnemyWounds } from "./enemyWounds";
import type { Blow } from "./sever";
import { layPose } from "./skeleton";

// The Mistaken Cyclops in a browser: one mesh for every part of his skeleton.
// He takes his pose from the rules, and adds his gaze, his wounds, and the
// weight of everything on him that is soft or hangs loose.
const v = () => new T.Vector3();
const { clamp, damp, smoothstep: smooth } = T.MathUtils;

export class Cyclops {
  readonly root: T.Object3D;
  // How much room the camera leaves around him.
  readonly size = 3.1;
  // In the order of the skeleton.
  readonly nodes: readonly T.Object3D[];
  bones: readonly { readonly node: T.Mesh }[];
  private readonly lasting: readonly { readonly node: T.Mesh }[];
  readonly wounds = new EnemyWounds(false, "red");
  private readonly model = new CyclopsSculpt();
  private readonly parts: ReturnType<typeof cyclopsParts<T.Object3D>>;
  // His fat, and the joints whose skin it moves, each with the sways in its own frame.
  private readonly fat: readonly Heft[];
  private readonly loose: readonly { readonly node: T.Object3D; readonly sways: readonly T.Vector3[] }[];
  private readonly apron: Heft;
  private readonly trunk: HeavyTrunk;
  private readonly skull: FallingSkull;
  // The rest of his bones, once he has begun to come apart.
  private readonly rest = new GiantBones();
  // How hard his skull hit the ground in this frame, if it did, and where.
  thud = 0;
  get skullAt() { return this.skull.at; }
  private strain = 0;
  // His hair, in five places that each swing on their own.
  private readonly hair: readonly { node: T.Object3D; heft: Heft }[];
  private readonly combed: readonly { readonly node: T.Object3D; readonly hair: CyclopsHair }[];
  private readonly tuft: Heft;
  // Lashes, which curl the same way whichever way he looks.
  private readonly lashes: readonly CyclopsHair[];
  private readonly flutter: Heft;
  private clock = 0;
  // How far his mouth is open for what he is saying, from 0 to 1.
  speech = 0;
  private mouth = 0;
  private readonly look = new T.Vector2();
  private readonly point = v();
  private readonly turn = new T.Quaternion();
  private pupil = .38;

  constructor() {
    const { model } = this;
    this.nodes = cyclopsSkeleton.shapes.map(({ part, side, order, name }) => {
      const node = part ? model.part(part, side) : new T.Group();
      node.name = `cyclops ${name}`;
      node.rotation.order = order!;
      return node;
    });
    for (const [i, { parent }] of cyclopsSkeleton.shapes.entries()) if (parent >= 0) this.nodes[parent].add(this.nodes[i]);
    this.root = this.nodes[0];
    this.root.name = "The Mistaken Cyclops";
    this.bones = model.bones;
    const parts = this.parts = cyclopsParts(this.nodes);
    this.lasting = model.bones.filter(({ node }) => node === parts.skull || node === parts.tusks);
    this.skull = new FallingSkull(parts.head, [parts.skull, parts.tusks]);
    const [x, h] = nippleAt, { chest, spine, hips } = cyclopsHeights;
    // The belly swings slowest and furthest, then his breasts, his flanks and
    // his backside. No two keep the same time, so a step runs through him as a
    // ripple. They all reach across the joints. Each gives a place, how far it
    // reaches, the joint that carries it, how fast it swings, and how far.
    const soft = [
      [[0, navelAt - .06, .84], .80, parts.spine, spine, 1.75, .36],
      ...[1, -1].map((k, i) => [[k * x, h - .07, .74], .34, parts.chest, chest, 2.25 + .13 * i, .20] as const),
      ...[1, -1].map((k, i) => [[k * .98, 2.52, .02], .42, parts.spine, spine, 2.55 + .17 * i, .15] as const),
      ...[1, -1].map((k, i) => [[k * .42, 1.72, -.62], .36, parts.hips, hips, 2.7 + .15 * i, .12] as const),
    ] as const;
    this.fat = soft.map(([[x, y, z], , node, height, hertz, most]) => new Heft(node, v().set(x, y - height, z), hertz, .105, most));
    this.apron = new Heft(parts.hips, v().set(0, -.6, .9), 1.05, .13, .55);
    model.soften(soft.map(([[x, y, z], reach]) => new T.Vector4(x, y, z, reach)), this.fat.map(({ swung }) => swung));
    this.loose = ([[parts.hips, "hips", hips], [parts.spine, "spine", spine], [parts.chest, "chest", chest]] as const).map(([node, part, height]) => {
      const sways = soft.map(v);
      model.loosen(part, soft.map(([[x, y, z], reach]) => new T.Vector4(x, y - height, z, reach)), sways);
      return { node, sways };
    });
    this.hair = hairPlaces.map(([x, y, z], i) => {
      const at = v().set(x, y, z), node = y < 2 ? parts.thighs[x > 0 ? 0 : 1] : y > 3 ? parts.chest : parts.spine;
      if (y < 2) at.set(-.2 * Math.sign(x), -.4, 0); else at.y -= y > 3 ? chest : spine;
      return { node, heft: new Heft(node, at, [1.35, 1.15, 1.55, 1.7, 1.75, 1.6, 1.45][i], .16, .20) };
    });
    // It lies against his chest and his belly.
    this.trunk = new HeavyTrunk(parts.trunk, cyclopsLimbs.trunkLink, [
      { node: parts.chest, at: v().set(0, .05, .10), reach: 1.02 }, { node: parts.spine, at: v().set(0, .15, .25), reach: 1.05 }]);
    this.tuft = new Heft(parts.tail.at(-1)!, v().set(0, -.6, 0), 1.3, .14, .24);
    this.lashes = [model.hairOn(parts.upperLid as T.Mesh, "upperLid"), model.hairOn(parts.lowerLid as T.Mesh, "lowerLid")];
    this.flutter = new Heft(parts.upperLid, v().set(0, 0, .55), 3.1, .15, .045);
    this.combed = [["hips", parts.hips], ["spine", parts.spine], ["chest", parts.chest], ["neck", parts.neck], ["jaw", parts.jaw], ["head", parts.head], ["upperArm", parts.upperArms[0]],
      ["upperArm-right", parts.upperArms[1]], ["thigh", parts.thighs[0]], ["thigh-right", parts.thighs[1]], ["tuft", parts.tail.at(-1)!]].map(([name, node]) => ({ node: node as T.Object3D, hair: model.hairOn(node as T.Mesh, name as string) }));
  }
  // Hair is left behind when he moves, swings back, and always hangs down.
  private swing(dt: number) {
    const { combed, turn } = this, now = this.clock += dt, brush = combed.at(-1)!;
    const lags = this.hair.map(({ node, heft }, i) => {
      heft.update(dt);
      const lag = heft.lag.clone().applyQuaternion(node.getWorldQuaternion(turn));
      const gust = .5 + .5 * Math.sin(now * .43 + 1.7 * Math.sin(now * .19));
      lag.x += gust * .020 * Math.sin(now * 1.9 + i * 1.3);
      lag.z += gust * .017 * Math.sin(now * 1.5 + i * 2.1);
      return lag;
    });
    this.tuft.update(dt);
    this.flutter.update(dt);
    for (const { sway } of this.lashes) for (const one of sway) one.copy(this.flutter.lag);
    for (const { node, hair } of combed) {
      node.getWorldQuaternion(turn).invert();
      hair.down.set(0, -1, 0).applyQuaternion(turn);
      if (hair !== brush.hair) hair.sway.forEach((sway, i) => sway.copy(lags[i]).applyQuaternion(turn));
      else for (const sway of hair.sway) sway.copy(this.tuft.lag);
    }
  }

  show(numbers: ArrayLike<number>) {
    layPose(this.nodes, numbers);
    this.root.updateMatrixWorld(true);
  }
  // Call this once he has taken his pose for a frame. `withered` runs from 0
  // to 1 as his flesh goes, and leaves his bones. `dead` is how long ago he fell.
  dress(dt: number, { watch, blind = false, alive = true, withered = 0, dead = 0, strain = 0 }: { watch?: T.Vector3; blind?: boolean; alive?: boolean; withered?: number; dead?: number; strain?: number } = {}) {
    const { model, parts } = this, { eye, head } = parts;
    for (const heft of [...this.fat, this.apron]) heft.update(dt);
    for (const { node, sways } of this.loose) {
      node.getWorldQuaternion(this.turn).invert();
      for (const [i, { swung }] of this.fat.entries()) sways[i].copy(swung).applyQuaternion(this.turn);
    }
    this.swing(dt);
    this.strain = damp(this.strain, strain, 9, dt);
    this.trunk.update(dt, this.strain);
    // What hangs in front stays hanging while he leans.
    parts.hips.getWorldQuaternion(this.turn);
    const upright = v().set(0, 1, 0).applyQuaternion(this.turn.invert()), { lag } = this.apron;
    const hang = Math.atan2(upright.z, upright.y);
    parts.panel.rotation.set(clamp(hang - lag.z * .8, -1.1, .22), 0, clamp(-Math.atan2(upright.x, upright.y) + lag.x * .8, -.5, .5));
    parts.cords.rotation.set(clamp(hang - lag.z * 1.25, -1.3, .16), 0, clamp(-Math.atan2(upright.x, upright.y) + lag.x * 1.3, -.7, .7));
    // His jaw is heavy, and trails a little behind his voice.
    this.mouth = damp(this.mouth, this.speech, 22, dt);
    parts.jaw.rotation.x += .42 * this.mouth;
    // His eye finds whoever he hunts before his head does.
    let across = 0, up = 0;
    if (watch && !blind && alive) {
      head.worldToLocal(this.point.copy(watch)).sub(eye.position);
      across = clamp(Math.atan2(this.point.x, Math.max(.1, this.point.z)), -.42, .42);
      up = clamp(Math.atan2(this.point.y, Math.hypot(this.point.x, this.point.z)), -.22, .30);
    }
    this.look.set(damp(this.look.x, across, 11, dt), damp(this.look.y, up, 11, dt));
    eye.rotation.set(-this.look.y, this.look.x, 0);
    this.pupil = damp(this.pupil, alive ? .38 : .62, 3, dt);
    model.eye.cyclopsGaze.value.w = this.pupil;
    model.eye.cyclopsSight.value.set(alive ? 1 : .25, blind ? 1 : 0);
    model.decay.value = withered;
    // Only bone still has a shadow once most of him is gone.
    const worn = model.boneDecay.value = this.rest.update(dead, withered > 0, head, parts.neck, this.skull.at, this.root.parent);
    this.bones = withered < .6 ? model.bones : worn < .5 ? this.lasting : [];
    parts.skull.visible = withered > 0 && worn < 1;
    parts.tusks.visible = worn < 1;
    this.thud = this.skull.update(dt, withered > .45);
    model.bend();
    this.root.updateMatrixWorld(true);
    model.lay();
  }

  get head() { return this.parts.head; }
  // The front of his eye, in the world.
  eyeAt(out: T.Vector3) { return this.parts.eye.localToWorld(out.set(0, 0, .3)); }

  cameraLandmarks(center: T.Vector3, points: T.Vector3[]) {
    this.parts.chest.getWorldPosition(center);
    for (const p of points) this.parts.head.getWorldPosition(p);
  }
  // The mesh that wears a joint's skin.
  mesh(index: number) { return this.nodes[index] as T.Mesh; }
  // A blow runs through the fat around it.
  ripple({ point, travel, speed }: Blow) {
    for (const heft of this.fat) heft.kick(point, travel, 1.4 + .09 * Math.min(20, speed));
  }
  mark(joint: number, blow: Blow, a: T.Triangle, b: T.Triangle, damage: number) { this.wounds.slash(this.mesh(joint), blow, a, b, damage); }

  dispose() {
    this.wounds.dispose();
    this.rest.dispose();
    this.model.dispose();
  }
}

// A soft weight on a spring. It is left behind when he moves, and swings on
// when he stops. `lag` is how far, in the frame of whatever carries it.
class Heft {
  // How far it has swung, in the frame of its joint and in the world.
  readonly lag = v();
  readonly swung = v();
  private readonly speed = v();
  private readonly at = v();
  private readonly anchor = v();
  private readonly last = v();
  private readonly turn = new T.Quaternion();
  private known = false;
  constructor(private readonly node: T.Object3D, private readonly probe: T.Vector3, private readonly hertz: number,
    private readonly damping: number, private readonly most: number) {}
  // Something struck near it, and leaves it swinging.
  kick(from: T.Vector3, way: T.Vector3, speed: number) {
    if (!this.known || way.lengthSq() < 1e-8) return;
    const share = Math.exp(-.9 * from.distanceTo(this.at));
    this.speed.addScaledVector(v().copy(way).normalize(), speed * share);
  }
  update(dt: number) {
    const { node, anchor, last, at, speed, lag, most } = this;
    node.updateWorldMatrix(true, false);
    anchor.copy(this.probe).applyMatrix4(node.matrixWorld);
    if (!this.known || last.distanceTo(anchor) > 3) {
      this.known = true;
      at.copy(anchor);
      last.copy(anchor);
      speed.set(0, 0, 0);
    }
    const steps = Math.max(1, Math.ceil(dt * 240)), h = dt / steps, w = 2 * Math.PI * this.hertz, target = v(), carry = v();
    if (dt > 0) carry.subVectors(anchor, last).divideScalar(dt);
    for (let i = 1; i <= steps && h > 0; i++) {
      target.lerpVectors(last, anchor, i / steps);
      // A spring that stiffens as it runs out.
      const stretch = target.sub(at), pull = 1 + 2.2 * smooth(stretch.length(), .5 * most, most);
      // It loses its swing against him, not against the air, so it answers to
      // starts and stops, and rides along with him in between.
      speed.addScaledVector(stretch, w * w * pull * h).sub(carry).multiplyScalar(Math.exp(-2 * this.damping * w * h)).add(carry);
      at.addScaledVector(speed, h);
    }
    last.copy(anchor);
    lag.subVectors(at, anchor);
    if (lag.length() > 2 * most) at.copy(anchor).add(lag.setLength(2 * most));
    // It eases into its limit, and never hits one.
    lag.setLength(most * Math.tanh(lag.length() / most));
    this.swung.copy(lag);
    lag.applyQuaternion(node.getWorldQuaternion(this.turn).invert());
  }
}
