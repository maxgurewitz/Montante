import { Vector3 } from "three";
import { BloodSpill, type BloodReceiver, type IchorEvent } from "../blood";
import type { Chimera } from "../chimera";
import type { Grizzly } from "../grizzly";
import type { EnemyWounds } from "../enemyWounds";
import { CorpseStore } from "../corpseStore";
import { DeathFX, type Figure } from "../figures";
import type { GroundDirt } from "../groundDirt";
import type { Entity } from "../rules/ecs";
import { Position, Runner } from "../rules/schema";
import type { Blow } from "../sever";
import { PoseHistory, type FallMotion } from "../weightedRagdoll";
import type { Undo } from "../cueLog";
import type { Stage } from "./stage";

const spills = 8, mostBodies = 14;

// What is left after a blow: the blood in the air and the bodies on the
// ground. The rules forget an enemy when it dies, so all of this belongs to
// the screen, and no two screens need to agree on it.
export class Remains {
  readonly bodies: DeathFX[] = [];
  // How every living bone moved lately, for the body to fall on with.
  readonly history = new PoseHistory();
  readonly store: CorpseStore;
  private readonly flying: { readonly spill: BloodSpill }[] = [];
  private readonly spare: BloodSpill[] = [];
  constructor(private readonly stage: Stage, private readonly dirt: GroundDirt, private readonly calm: () => boolean) {
    this.store = new CorpseStore(stage.scene, stage.shadows.others);
    this.reserve(spills);
  }

  // Have this many spills at hand, for a body that bursts.
  reserve(count: number) {
    while (this.spare.length + this.flying.length < count) this.spare.push(new BloodSpill(this.stage.scene));
  }
  // For the shader compiler.
  get meshes() { return this.spare.flatMap(({ meshes }) => meshes); }
  private spill(begin: (spill: BloodSpill) => void): Undo | undefined {
    const { spare, flying } = this;
    // Keep a severed head's blood in flight even if other hits fill the pool.
    const oldest = spare.length ? -1 : flying.findIndex(({ spill }) => !spill.isReturning);
    const spill = spare.pop() ?? (oldest >= 0 ? flying.splice(oldest, 1)[0].spill : undefined);
    if (!spill) return;
    spill.waterContact = this.stage.bleed;
    const flight = { spill };
    flying.push(flight);
    begin(spill);
    return () => { if (flying.includes(flight)) this.recycle(flying.indexOf(flight)); };
  }
  private recycle(i: number) {
    const [{ spill }] = this.flying.splice(i, 1);
    spill.waterContact = undefined;
    spill.detach();
    this.spare.push(spill);
  }
  spray(blow: Blow, lethal: boolean, wounds: EnemyWounds, receiver?: BloodReceiver) {
    return this.spill(spill => {
      spill.begin(blow, lethal, wounds.blood, wounds.pigment);
      if (receiver) spill.recall(receiver);
    });
  }
  ichor(event: IchorEvent, at: Vector3, yaw: number, wounds?: EnemyWounds, receiver?: BloodReceiver) {
    return this.spill(spill => {
      spill.ichor(event, at, yaw, wounds?.blood);
      if (receiver) spill.recall(receiver);
    });
  }

  // The body falls away from whoever struck it, and lands with its weight.
  fall(actor: Figure | Chimera | Grizzly, by: Entity): FallMotion {
    const { stage, dirt, history } = this, { root } = actor;
    const away = root.position.clone().sub(Runner.has(by) ? Position.at(by) : stage.ears).setY(0).normalize();
    const drive = new Vector3();
    if (Runner.has(by)) drive.set(Runner.observed.x[by], 0, Runner.observed.y[by]).clampLength(0, 10);
    return { history, drive, away, contact: (at, velocity, strength, boss) => {
      const radius = .33 + .62 * strength;
      if (stage.ponds?.impact(at, .45 + strength, radius, velocity.x, velocity.z)) stage.sound.splash(at, .45 + strength);
      else dirt.bodyImpact(at, velocity, strength);
      stage.press(at, velocity.x, velocity.z, radius * 1.25, .65 + strength);
      stage.sound.bodyImpact(at, strength);
      stage.dent(at, radius * .62, Math.min(1, .45 + strength), velocity.x, velocity.z, .16 * Math.hypot(velocity.x, velocity.z));
      if (boss && !this.calm()) stage.shakeBy(.095 * strength);
    } };
  }
  add(body: DeathFX, receiver?: BloodReceiver): Undo {
    const { bodies, stage } = this;
    if (receiver) body.blood.recall(receiver);
    body.blood.waterContact = stage.bleed;
    bodies.push(body);
    if (bodies.length > mostBodies) {
      const oldest = bodies.findIndex(({ boss }) => !boss);
      if (oldest >= 0) bodies.splice(oldest, 1)[0].dispose();
    }
    return () => {
      const i = bodies.indexOf(body);
      if (i < 0) return;
      bodies.splice(i, 1);
      body.dispose();
    };
  }

  age(dt: number) {
    for (let i = this.flying.length - 1; i >= 0; i--) if (!this.flying[i].spill.update(dt)) this.recycle(i);
    for (let i = this.bodies.length - 1; i >= 0; i--) if (!this.bodies[i].update(dt)) this.bodies.splice(i, 1)[0].dispose();
  }
  clear() {
    while (this.flying.length) this.recycle(0);
    for (const body of this.bodies) body.dispose();
    this.bodies.length = 0;
  }
}

// A blade that kills goes on through the body, and the remains come apart
// along the whole way it went. The rules only tell where the cut began, so
// remember what each fighter's blade has crossed since.
type Patch = Blow["sweep"];
export class Sweeps {
  private readonly last = new Map<number, Patch>();
  private readonly open = new Map<number, { by: number; sweep: Patch }>();
  constructor(private readonly patch: (heel: Vector3, tip: Vector3, nextHeel: Vector3, nextTip: Vector3) => Patch) {}
  crossed(by: number, heel: Vector3, tip: Vector3, nextHeel: Vector3, nextTip: Vector3) {
    const patch = this.patch(heel, tip, nextHeel, nextTip);
    this.last.set(by, patch);
    for (const cut of this.open.values()) if (cut.by === by) cut.sweep.push(...patch);
  }
  // The blade has just entered this body.
  begin(victim: number, by: number): Undo {
    this.open.set(victim, { by, sweep: [...this.last.get(by) ?? []] });
    return () => { this.open.delete(victim); };
  }
  finish(victim: number, blow: Blow): Blow {
    const cut = this.open.get(victim);
    this.open.delete(victim);
    return blow.sweep.length || !cut ? blow : { ...blow, sweep: cut.sweep };
  }
  clear() { this.last.clear(); this.open.clear(); }
}
