import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { HoundFeet, Patter } from "../houndFeet";
import { HoundModel } from "../houndModel";
import type { Bliss } from "../petting";
import { dressHound, type Livery } from "../livery";
import type { Entity } from "../rules/ecs";
import { biteLanded, houndStats } from "../rules/hounds";
import { liftSelectable } from "../keeperVisit";
import { chimeraLives } from "../rules/chimera";
import { cyclopsLives } from "../rules/cyclops";
import { grizzlyLives } from "../rules/grizzly";
import { healthOf, liftOf, owns } from "../rules/fighter";
import { arena, chimera, cyclops, Downed, GiftWalk, grizzly, Hound, Lift, living, PartOf, Position, Run, Runner, Wave } from "../rules/schema";
import { heading, turnTo } from "../rules/footing";
import { groundY } from "../world";
import { behind, type Moment } from "./fighterView";
import { houndActs, HoundMood, type HoundScene } from "./houndMood";
import { JointTrack, upright } from "./poses";
import type { Stage } from "./stage";

const { damp } = MathUtils, up = new Vector3(0, 1, 0), turn = new Quaternion();

// Where the hound was in the last two ticks.
export class HoundTrack extends JointTrack {
  constructor() { super(1); }
  protected swap() {}
  protected start() {}
  take(f: Entity) {
    this.write(0, Hound.at.at(f), turn.setFromAxisAngle(up, Hound.yaw[f]));
    this.taken();
  }
  place(root: Object3D, between: number) {
    this.read(0, between, root.position, root.quaternion);
    root.position.y += groundY;
    upright(root);
  }
}

export const isPetted = (f: Entity) => Hound.has(f) && Hound.state.of(f) === "pet" && Hound.waited[f] > 0;

// What there is for it to feel something about.
const danger = 11;
function sceneOf(f: Entity, speed: number, wet: boolean): HoundScene {
  const at = Hound.at.at(f), master = Position.at(f), lift = liftOf(f);
  let near = false, foes = 0;
  const consider = (e: Entity) => {
    foes++;
    near ||= Math.hypot(Position.x[e] - at.x, Position.z[e] - at.z) < danger;
  };
  for (const e of living.enemies) consider(e);
  for (const e of living.crawlers) for (const ring of PartOf.from(e)) consider(ring);
  if (chimeraLives()) consider(chimera);
  if (cyclopsLives()) consider(cyclops);
  if (grizzlyLives()) consider(grizzly);
  const stage = Run.stage.of(arena);
  return {
    state: Hound.state.of(f), petted: isPetted(f), speed, wet, apart: Math.hypot(master.x - at.x, master.z - at.z), pace: Runner.velocity.at(f).length(),
    health: healthOf(f), downed: Downed.has(f), bitten: biteLanded(f), over: stage === "falling", danger: near && stage === "playing",
    won: !foes && !Wave.queued[arena], collaring: GiftWalk.has(f) && GiftWalk.gift.of(f) === "dog-collar", gifts: Lift.has(lift) && liftSelectable(Lift, lift),
  };
}

// It sets off gently and comes gently to rest, with an even turn between.
const circling = (t: number) => { const u = MathUtils.clamp(t * 1.04, 0, 1), e = .14, whole = 1 - e; return u < e ? u * u / (2 * e * whole) : u > whole ? 1 - (1 - u) ** 2 / (2 * e * whole) : (u - e / 2) / whole; };

// The hound on the screen. The rules say where it runs and when it leaps. How
// it carries its legs, ears and tail is only there to be seen.
export class HoundView {
  readonly model = new HoundModel();
  private readonly gait = new HoundFeet();
  private readonly patter = new Patter();
  private spin = 0;
  private gaze = 0;
  private readonly friend = new Vector3();
  private readonly spot = new Vector3();
  private sit = 0;
  private crouch = 0;
  // How far it leans into the hand on its head.
  private petted = 0;
  // What the hand is doing to it, and how much of that has reached it.
  bliss: Bliss = { nod: 0, tip: 0, thump: 0 };
  private readonly felt: Bliss = { nod: 0, tip: 0, thump: 0 };
  private aloft = false;
  private hind = 0;
  private lap = 0;
  private readonly mood = new HoundMood((noise, level) => this.stage.sound.hound(noise, this.root.position, level, 1, this.master));
  private master = 0;
  constructor(private readonly stage: Stage, livery: Livery) {
    this.model.root.visible = false;
    dressHound(this.model, livery);
  }
  get root() { return this.model.root; }

  draw(f: Entity, track: HoundTrack, moment: Moment, time: number) {
    const { root } = this, { dt } = moment, state = Hound.state.of(f);
    this.master = f;
    this.stage.sound.houndMouths.set(f, this.model.nose);
    if (!track.posed) track.take(f);
    this.model.collar.visible = owns(f, "dog-collar");
    track.place(root, moment.between);
    const speed = Hound.velocity.at(f).length(), leaping = state === "leap";
    const { mood } = this, wet = !leaping && !!this.stage.ponds?.wet(root.position.x, root.position.z);
    const scene = sceneOf(f, Math.max(speed, .4 * Math.abs(Hound.turn[f])), wet);
    if (dt) mood.update(dt, scene);
    if (!mood.rest) mood.roused();
    this.sit = damp(this.sit, mood.rest > (scene.collaring || scene.petted ? .05 : wet ? Infinity : 1.1) ? 1 : 0, mood.rest ? 5 : 14, dt);
    this.crouch = damp(this.crouch, state === "hunt" && speed < 1.2 ? 1 : 0, 14, dt);
    this.petted = damp(this.petted, scene.petted ? 1 : 0, 6, dt);
    for (const key of ["nod", "tip", "thump"] as const) this.felt[key] = damp(this.felt[key], scene.petted ? this.bliss[key] : 0, 6, dt);
    const leap = leaping ? Math.min(1, Math.max(0, Hound.age[f] + behind(moment)) / houndStats.leapSeconds) : -1;
    // After its own tail it goes twice round. Called away, it finishes the turn.
    const { gait } = this, round = 2 * Math.PI, chasing = mood.pose.act === "chase";
    if (chasing) this.spin = 2 * round * circling(mood.pose.age / houndActs.chase);
    else this.spin += Math.max(-7 * dt, Math.min(7 * dt, Math.round(this.spin / round) * round - this.spin));
    root.updateMatrix();
    const { x: atX, z: atZ } = root.position, yaw = Math.atan2(root.matrix.elements[8], root.matrix.elements[0]), master = Position.at(f);
    gait.update(dt, atX, atZ, yaw + this.spin, leaping);
    this.gaze = damp(this.gaze, Math.max(-1.15, Math.min(1.15, turnTo(yaw, heading(master.x - atX, master.z - atZ)))), 5, dt);
    this.model.pose({ gait, leap, sit: this.sit, crouch: this.crouch, time, mood: mood.pose, spin: this.spin, gaze: this.gaze, petted: this.petted, bliss: this.felt });
    this.model.watch(this.friend.copy(Position.at(f)).setY(Position.y[f] + groundY), dt);
    // Quick little feet, each beat heard as it comes down.
    const pace = Math.max(speed, .5 * Math.abs(gait.turn)), feet = gait.footfalls;
    // Out of a leap it lands on its front feet and then the hind ones.
    const landed = this.aloft && !leaping;
    if (landed) feet.push(0, 1);
    if (this.aloft || leaping) this.hind = .09;
    else if (this.hind > 0 && (this.hind -= dt) <= 0) feet.push(2, 3);
    this.aloft = leaping;
    for (const foot of feet) {
      const sole = gait.feet[foot], { atX, atZ, atYaw } = sole;
      if (wet) { this.stage.wilds?.soak(sole); continue; }
      this.stage.paw(atX, atZ, atYaw, landed ? 1 : (foot < 2 ? .5 : .3) + .3 * Math.min(1, pace / 6), sole);
    }
    const beat = this.patter.beat(dt, feet);
    if (wet) this.splash(feet, beat, pace, landed);
    else if (beat !== undefined) this.stage.sound.paw(root.position, beat < 2, pace);
    if (dt && mood.pose.act) this.dabble(dt);
    if (!leaping && speed > .5) {
      const { x, y } = Hound.velocity.at(f), { ponds } = this.stage, at = root.position;
      this.stage.press(at, x, y, .55, .9);
      if (ponds?.wet(at.x, at.z)) ponds.field.disturb(at.x, at.z, .18, Math.min(.2, dt * speed * .5));
    }
  }
  // Each foot throws up some water where it comes down, and all of it does
  // when it jumps in.
  private splash(feet: readonly number[], beat: number | undefined, pace: number, landed: boolean) {
    const { stage: { ponds, sound }, spot, gait, root } = this, effort = Math.min(1, pace / 6), ahead = -.6 * pace;
    if (landed && ponds!.impact(root.position, .85, .5)) { sound.splash(root.position, .62); return; }
    const c = Math.cos(root.rotation.y), s = Math.sin(root.rotation.y);
    for (const foot of feet) {
      const { atX, atZ } = gait.feet[foot];
      ponds!.impact(spot.set(atX, root.position.y, atZ), .13 + .27 * effort, .12 + .08 * effort, -s * ahead, -c * ahead);
    }
    if (beat !== undefined) sound.paw(root.position, beat < 2, pace, true);
  }
  // Rings run out from its tongue, and drops fly when it shakes itself.
  private dabble(dt: number) {
    const { stage: { ponds }, spot, model, mood: { pose, drips } } = this;
    if (!ponds || (this.lap += dt) < (drips ? .11 : .29)) return;
    this.lap = 0;
    if (pose.act === "drink" && pose.age > .45 && pose.age < houndActs.drink - .3) {
      model.nose.getWorldPosition(spot);
      if (ponds.wet(spot.x, spot.z)) ponds.field.disturb(spot.x, spot.z, .11, .13);
    } else if (drips && pose.age < .75) {
      const way = 2 * Math.PI * Math.random();
      ponds.fling(this.root.position, .24, Math.sin(way), Math.cos(way));
    }
  }
}
