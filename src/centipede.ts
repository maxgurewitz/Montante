import * as T from "three";
import { ChimeraEyes } from "./chimeraEyes";
import { armOf, centipedeParts, centipedeSkeleton, findMouth, handScale, hookPoint, ringsOf, sideOf, span, type HeadParts, type RingParts,
  type TailParts } from "./centipedeRig";
import { broodEyes, CentipedeSculpt, elderEyes } from "./centipedeSculpt";
import { CentipedeSetae } from "./centipedeSetae";
import { EnemyWounds } from "./enemyWounds";
import { FurSpring } from "./fur";
import type { HeatHaze } from "./heatHaze";
import { heavyHeat } from "./heavyAttack";
import { lungeTempo, type CentipedeWound } from "./rules/centipede";
import { nth, type Entity } from "./rules/ecs";
import { centipede, Crawler, crawlers, Health, Lunging, Pack, PartOf, Ring, rings } from "./rules/schema";
import type { Blow } from "./sever";
import { layPose } from "./skeleton";
import { groundY } from "./world";

// The centipede in a browser: one mesh for every part of its skeleton. It takes
// its pose from the rules, and adds the wounds, the hairs, the eyes, the beard
// and the arms that were cut off.
const v = () => new T.Vector3();
const smooth = T.MathUtils.smoothstep;
const plateWound = {
  accepts: (p: T.Vector3) => p.y > .36 && Math.abs(p.x) < .47 && p.z < .045 && p.z > -.35,
  size: 1.48,
};

export class Centipede {
  readonly root: T.Group;
  // How much room the camera leaves around it.
  readonly size = 1.52;
  // In the order of the skeleton. Every part stands in the world by itself.
  readonly nodes: readonly T.Mesh[];
  readonly bones: readonly { readonly node: T.Mesh }[];
  readonly wounds = new EnemyWounds(false, "teal");
  private readonly model = new CentipedeSculpt();
  private readonly rings: readonly RingParts<T.Mesh>[];
  private readonly heads: readonly HeadParts<T.Mesh>[];
  private readonly tails: readonly TailParts<T.Mesh>[];
  private readonly faces: readonly { readonly gaze: ChimeraEyes; readonly beard: FurSpring }[];
  private readonly setae: CentipedeSetae;
  private readonly sideburns: CentipedeSetae;
  private readonly fallenArms: FallenArm[] = [];
  private clock = 0;
  private readonly tips = [v(), v()];
  private readonly point = v();

  constructor() {
    const { model } = this;
    this.root = model.root;
    this.nodes = centipedeSkeleton.shapes.map(({ part, side }) => model.part(part, side));
    this.bones = model.bones;
    ({ rings: this.rings, heads: this.heads, tails: this.tails } = centipedeParts(this.nodes));
    this.faces = this.heads.map(({ skull, jaw }, i) => ({ gaze: new ChimeraEyes(skull, skull, i ? broodEyes : elderEyes),
      beard: new FurSpring(jaw, new T.Vector3(0, -.17, .39), 21) }));
    this.setae = new CentipedeSetae(this.rings.map(({ shell, arms }, i) => ({ shell,
      arms: arms.map(([upper], arm) => ({ upper, side: sideOf(arm), attached: () => hasArm(nth(rings, i), arm) })) })), false);
    this.sideburns = new CentipedeSetae(this.heads.map(({ skull }) => ({ shell: skull, arms: [] })), true);
    this.root.add(this.setae.mesh, this.sideburns.mesh);
  }

  // Stand as the rules say.
  show(numbers: ArrayLike<number>) {
    layPose(this.nodes, numbers);
    this.root.updateMatrixWorld(true);
  }
  // Call this once it has taken its pose for a frame. The eyes of the original
  // follow `watch`.
  dress(dt: number, watch?: T.Vector3) {
    this.clock += dt;
    for (const e of bodies()) for (const [i, ring] of ringsOf(e).entries()) {
      const { shell } = this.rings[ring - rings.first];
      // The first ring wears the socket of a neck, and every other one glows.
      this.model.fitCollar(shell, i === 0);
      shell.userData.glowDots = i % 2 ? e - crawlers.first + 1 : 0;
      this.setae.join(ring - rings.first, i < ringsOf(e).length - 1);
    }
    for (let i = this.fallenArms.length - 1; i >= 0; i--) if (!this.fallenArms[i].update(dt)) this.fallenArms.splice(i, 1);
    this.root.updateMatrixWorld(true);
    // The eyes go out with the last breath. The beard swings after the chin.
    for (const e of bodies()) {
      const index = e - crawlers.first, { gaze, beard } = this.faces[index];
      if (Health.has(e)) gaze.wake(); else gaze.stop();
      if (watch && !index) gaze.track(watch, dt);
      beard.update(this.clock + 2.39 * index);
    }
    this.setae.update(dt);
    this.sideburns.update(dt);
  }
  private tailTip(e: Entity, out: T.Vector3) {
    const { barbs } = this.tails[Crawler.tail[e]];
    for (let i = 0; i < 2; i++) hookPoint(barbs[i].matrix, this.tips[i]);
    return out.lerpVectors(this.tips[0], this.tips[1], .5);
  }
  emitHeat(heat: HeatHaze) {
    for (const e of bodies()) {
      if (!Lunging.has(e)) continue;
      const kind = Lunging.kind.of(e), age = Lunging.age[e], seconds = Lunging.windup[e], windup = age / seconds;
      if (kind === "pincers") continue;
      const strength = heavyHeat(windup, (age - seconds) / lungeTempo[kind].thrust), { skull, jaw } = this.heads[e - crawlers.first];
      if (strength <= 0) continue;
      const from = kind === "charge" ? findMouth(skull, jaw, this.point) : this.tailTip(e, this.point);
      heat.pulseAt(from, .89 * Crawler.scale[e], 1.85 * windup, strength);
    }
  }
  cameraLandmarks(center: T.Vector3, points: T.Vector3[]) {
    // BossCamera smooths the turn and frames the fighter alongside the
    // attacker. A closer sibling mustn't pull the view off the windup.
    const active = Pack.hunter[centipede], [front] = ringsOf(active), { point } = this;
    center.copy(this.heads[active - crawlers.first].skull.position);
    for (const p of points) p.copy(this.rings[front - rings.first].shell.position);
    this.tailTip(active, point);
    if (points.length && Math.hypot(point.x - center.x, point.z - center.z) < 7) points[0].copy(point);
  }

  // Leave the mark of a blow, and shake the hairs around it. The hand or arm
  // that caught the blow can come off on this very tick, so carry the same
  // blade plane into the shield at its root.
  mark({ ring, skin, blow, a, b, damage }: CentipedeWound) {
    const { shell } = this.rings[ring - rings.first], mesh = this.nodes[skin], body = PartOf.to[ring];
    this.wounds.slash(shell, blow, a, b, damage, plateWound);
    if (mesh !== shell) this.wounds.slash(mesh, blow, a, b, damage);
    this.setae.strike(shell, blow);
    if (ringsOf(body)[0] === ring) this.sideburns.strike(this.heads[body - crawlers.first].skull, blow);
  }
  // Let a severed arm tumble away from the joints it was cut at.
  drop(ring: Entity, side: number, joints: readonly T.Vector3[], size: number, blow: Blow) {
    const { arms, shell } = this.rings[ring - rings.first], arm = side > 0 ? 0 : 1;
    this.fallenArms.push(new FallenArm(arms[arm], () => hasArm(ring, arm), shell, side, size, joints, blow));
  }

  dispose() {
    this.wounds.dispose();
    this.setae.dispose();
    this.sideburns.dispose();
    this.model.dispose();
  }
}
const hasArm = (ring: Entity, arm: number) => Ring.has(ring) && Ring.arms.present[armOf(ring, arm)] === 1;
// Every crawler that has been born, living and dead.
const bodies = () => Array.from({ length: crawlers.size }, (_, i) => nth(crawlers, i)).filter(e => Crawler.has(e));

// Keep the posed links and constrain shoulder, elbow, wrist and knuckles
// while the severed arm takes the momentum of the blow and tumbles. Only the
// screen follows it down.
class FallenArm {
  private readonly joints: T.Vector3[];
  private readonly speeds: T.Vector3[];
  private readonly lengths: number[];
  private readonly previous: T.Vector3[];
  private readonly change = v();
  private age = 0;
  constructor(private readonly parts: readonly T.Mesh[], private readonly attached: () => boolean, base: T.Mesh, side: number,
      private readonly size: number, joints: readonly T.Vector3[], blow: Blow) {
    this.joints = joints.map(p => p.clone());
    this.previous = this.joints.map(p => p.clone());
    this.lengths = this.joints.slice(1).map((p, i) => p.distanceTo(this.joints[i]));
    const outward = v().set(side, 0, 0).applyQuaternion(base.quaternion), kick = Math.min(5.3, 1.6 + blow.speed * .14);
    this.speeds = this.joints.map((_, i) => blow.travel.clone().multiplyScalar(kick * (1 - .18 * i))
      .addScaledVector(outward, 2.56 + .23 * i).setY(4.8 - 1.07 * i + blow.travel.y));
    this.lay();
  }
  // False once it has sunk into the soil, or if the arm was never lost after all.
  update(dt: number) {
    this.age += dt;
    if (this.age >= 3 || this.attached()) return false;
    // The smaller palm still carries a full-sized elbow after separation.
    const { joints: points, previous, speeds, lengths, change } = this, armScale = this.size, palmScale = this.size * handScale;
    if (dt > 0 && this.age < 1.75) {
      for (let i = 0; i < 4; i++) {
        previous[i].copy(points[i]);
        speeds[i].y -= 21 * dt;
        points[i].addScaledVector(speeds[i], dt);
      }
      for (let pass = 0; pass < 4; pass++) {
        for (let j = 0; j < 3; j++) {
          const d = change.subVectors(points[j + 1], points[j]);
          d.multiplyScalar(.5 * (1 - lengths[j] / Math.max(.001, d.length())));
          points[j].add(d);
          points[j + 1].sub(d);
        }
        for (let i = 0; i < 4; i++) points[i].y = Math.max(groundY + (i < 2 ? .124 * armScale : .067 * palmScale), points[i].y);
      }
      for (let i = 0; i < 4; i++) {
        const speed = speeds[i].subVectors(points[i], previous[i]).multiplyScalar(1 / dt);
        if (points[i].y <= groundY + (i < 2 ? .125 * armScale : .068 * palmScale)) speed.multiplyScalar(Math.exp(-12 * dt));
      }
    }
    this.lay();
    return true;
  }
  private lay() {
    const { parts, joints: points, lengths, size } = this, [upper, forearm, hand] = parts, sink = .48 * smooth(this.age, 2, 3);
    const heading = (i: number) => Math.atan2(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z);
    span(upper, points[0], points[1], size, heading(0));
    span(forearm, points[1], points[2], size, heading(1));
    hand.position.copy(points[2]);
    hand.scale.setScalar(size * handScale);
    hand.rotation.set(-Math.asin(T.MathUtils.clamp((points[3].y - points[2].y) / lengths[2], -1, 1)), heading(2), 0, "YXZ");
    for (const mesh of parts) {
      mesh.position.y -= sink;
      mesh.visible = true;
      mesh.updateMatrixWorld();
    }
  }
}
