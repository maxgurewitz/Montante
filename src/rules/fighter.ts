import type { Object3D, Vector2, Vector3 } from "three";
import { Figure } from "../figures";
import type { StaggerImpact } from "../heavyAttack";
import type { RunPose } from "../motion";
import { cutEnd, cutStart } from "../motion";
import type { Blow } from "../sever";
import type { SwordPosture } from "../chimeraTactics";
import type { Entity } from "./ecs";
import { nth, within } from "./ecs";
import { arena, Away, Belongings, BombBelt, BombCast, DizzyWalk, Downed, Drawing, Facing, Fallen, fighterAt, fighters, Footwork, Gait,
  GiftWalk, Gloves, Gone, Ground, Health, HeavySteps, Knocked, LeapMemory, Leaping, Lift, lifts, living, partnerOf, place, Rage, Redirecting, Refill, Run,
  Runner, seatOf, SlamWave, Staggered, Stance, Swinging, Sword, TripSteps, TurnPlant, Wheeling, Whirling, type GiftId, type Seat } from "./schema";

export const maxHealth = 100;
// A full bar absorbs 133⅓ points of incoming damage.
export const incomingDamageScale = 3 / 4;

export interface FighterCues {
  // A boot takes weight. `kind` tells a step from a catch or a landing.
  step(who: Entity, foot: number, load: number, at: Vector3): void;
  catchStep(who: Entity, foot: number, heading: Vector2, strength: number): void;
  takeoff(who: Entity, foot: number, forward: boolean, travel: Vector2): void;
  landed(who: Entity, travel: Vector2): void;
  featherBeat(who: Entity): void;
  windup(who: Entity): void;
  swing(who: Entity, slam: boolean, carry: number, side: number): void;
  // The blade crossed this much air in `dt`: its heel and tip before and after.
  blade(who: Entity, heel: Vector3, tip: Vector3, nextHeel: Vector3, nextTip: Vector3, spin: number, dt: number): void;
  slam(who: Entity, at: Vector3, tip: Vector3, radius: number, reach: number): void;
  bump(who: Entity, tree: boolean, strength: number): void;
  hurt(who: Entity, lost: number, heavy: boolean, launched: boolean, from: Vector3, travel: Vector3): void;
  thrown(who: Entity, at: Vector3, direction: Vector2): void;
  rollPlant(who: Entity, foot: number, at: Vector3): void;
  down(who: Entity): void;
  revived(who: Entity): void;
  rage(who: Entity, tier: 1 | 2 | 3, velocity: Vector2): void;
  // The blade met something: flesh, shell or bark.
  cut(who: Entity, blow: Blow, lethal: boolean, first: boolean): void;
  // The player began a stroke. The fairy need not explain how any more.
  attacked(who: Entity): void;
  shake(who: Entity, strength: number): void;
}

export interface HeroHit { strength: number; direction?: Vector2; weight?: StaggerImpact; staggers?: boolean }

// Everything about one fighter, under the names the rules use. A handle only
// points at rows, so it is made once and serves every game.
export class Fighter {
  readonly seat: Seat;
  readonly at: Vector3;
  readonly run; readonly sword; readonly memory; readonly footwork; readonly belongings; readonly ground;
  readonly velocity: Vector2;
  // Where the player is pushing.
  readonly motion: Vector2;
  readonly gait: RunPose;
  // A bare skeleton, posed each tick for whichever game is being played.
  readonly rig: Figure;
  readonly boots: readonly Object3D[];
  private readonly facing;

  constructor(readonly id: Entity) {
    this.seat = seatOf(id);
    this.at = place(id);
    this.facing = Facing.of(id);
    this.run = Runner.of(id);
    this.sword = Sword.of(id);
    this.memory = LeapMemory.of(id);
    this.footwork = Footwork.of(id);
    this.belongings = Belongings.of(id);
    this.ground = Ground.of(id);
    this.velocity = this.run.velocity;
    this.motion = this.run.motion;
    this.rig = new Figure(false, 0, true);
    this.boots = ["foot-left", "foot-right"].map(name => this.rig.root.getObjectByName(name)!);
    // The skeleton stands wherever the columns say.
    Object.defineProperty(this.rig.root, "position", { value: this.at, enumerable: true });
    Knocked.of(id).hero = this.rig;
    this.gait = Object.create(Gait.of(id), {
      slash: { get: () => this.footwork.active ? this.footwork.steps : undefined },
      bladeTurn: { get: () => this.limited ? this.sword.turn : undefined },
      redirect: { get: () => Redirecting.get(id) },
      wheel: { get: () => Wheeling.get(id) },
      whirl: { get: () => Whirling.get(id) },
      galeEntry: { get: () => Gloves.get(id)?.entry },
      // Worked out again each tick, just before the pose.
      impact: { value: undefined, writable: true }, pistol: { value: undefined, writable: true },
      bombCast: { value: undefined, writable: true }, pickup: { value: undefined, writable: true },
    });
  }

  get yaw() { return this.facing.yaw; }
  set yaw(yaw: number) { this.facing.yaw = this.rig.root.rotation.y = yaw; }
  get health() { return Health.get(this.id)?.left ?? 0; }
  set health(left: number) { Health.of(this.id).left = left; }
  // Playing at all: not gone, and not waiting for the next wave.
  get here() { return Runner.has(this.id) && !Gone.has(this.id); }
  // The player's line dropped a moment ago. Nothing can hurt them meanwhile.
  get away() { return Away.has(this.id); }
  // Can fight, be hunted and be hurt.
  get standing() {
    return Health.has(this.id) && !Downed.has(this.id) && !Away.has(this.id) && !Gone.has(this.id) && !Fallen.has(this.id);
  }
  get partner(): Fighter | undefined { const mate = partnerOf(this.id); return Runner.has(mate) ? fighterOf(mate) : undefined; }

  // The stroke's progress from 0 to 1, or -1 while the blade is at rest.
  get swing() { return Swinging.get(this.id)?.phase ?? -1; }
  set swing(phase: number) {
    if (phase >= 0) { Swinging.ensure(this.id).phase = phase; return; }
    // A slam from the ground hops. Cutting it short puts the boots back down.
    if (Swinging.get(this.id)?.rebound && !this.leap) this.at.y = 0;
    Swinging.remove(this.id);
  }
  get stroke() { return Swinging.get(this.id); }
  get unwinding() { return Swinging.get(this.id)?.unwinding ?? false; }
  get special() { return this.gait.special; }
  get limited() { return (this.gait as unknown as { limited: boolean }).limited; }
  set limited(limited: boolean) { (this.gait as unknown as { limited: boolean }).limited = limited; }
  get whirl() { return Whirling.get(this.id); }
  get redirect() { return Redirecting.get(this.id); }
  get wheel() { return Wheeling.get(this.id); }
  get posture(): SwordPosture {
    const swing = this.swing;
    return this.whirl ? "cut" : swing < 0 ? "idle" : this.unwinding || swing >= cutEnd ? "recovery" : swing < cutStart ? "windup" : "cut";
  }

  get leap() { return Leaping.get(this.id); }
  get turnPlant() { return TurnPlant.get(this.id); }
  get stagger() { return Staggered.get(this.id); }
  get heavy() { return HeavySteps.get(this.id); }
  get trip() { return TripSteps.get(this.id); }
  get dizzy() { return DizzyWalk.get(this.id); }
  get knocked() { return Knocked.get(this.id); }
  get downed() { return Downed.get(this.id); }
  steady() {
    Staggered.remove(this.id); HeavySteps.remove(this.id); TripSteps.remove(this.id); DizzyWalk.remove(this.id);
  }
  get offBalance() {
    if (Knocked.has(this.id)) return true;
    const { stagger } = this;
    if (!stagger) return false;
    if (this.dizzy) return stagger.age < stagger.duration * .70;
    if (this.heavy) return stagger.age < stagger.duration * .86;
    return !!this.trip?.planted && stagger.age < stagger.duration * .38;
  }

  has(gift: GiftId) { return this.belongings.gifts.has(gift); }
  get rage() { return Rage.get(this.id); }
  get gloves() { return Gloves.get(this.id); }
  get belt() { return BombBelt.get(this.id); }
  get bombCast() { return BombCast.get(this.id); }
  get pistol() { return Drawing.get(this.id); }
  get giftWalk() { return GiftWalk.get(this.id); }
  // The keeper's lift that came up for this fighter.
  get lift() { return Lift.get(nth(lifts, this.seat)); }
  get refill() { return Refill.get(this.id); }
  get slamWave() { return SlamWave.get(this.id); }

  // Put the skeleton back as it stood at the end of the last tick.
  recall() {
    const { rig } = this;
    rig.root.rotation.set(0, this.facing.yaw, 0);
    rig.setSwordPoint(this.has("grafted-point"));
    rig.takeStance(Stance.of(this.id));
    rig.root.updateMatrixWorld(true);
  }
  keep() { this.rig.keepStance(Stance.of(this.id)); }
}

const handles: (Fighter | undefined)[] = [];
export const fighterOf = (e: Entity): Fighter => handles[seatOf(e)] ??= new Fighter(e);
export const fighterIn = (seat: Seat) => fighterOf(fighterAt(seat));
export const isFighter = (e: Entity) => within(fighters, e);
// Everyone in the game, the first seat first.
const seats = [0, 1] as const;
export const everyFighter = () => seats.map(fighterIn).filter(f => f.here);
export const anyoneStanding = () => living.standing.count > 0;
// Each stroke, shot and volley has its own number, so none counts twice.
export const nextStrike = () => ++Run.of(arena).strikes;
