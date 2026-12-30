import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { HoundFeet, Patter } from "../houndFeet";
import { HoundModel } from "../houndModel";
import type { Bliss } from "../petting";
import type { Entity } from "../rules/ecs";
import { houndStats } from "../rules/hounds";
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
    health: healthOf(f), downed: Downed.has(f), over: stage === "falling", danger: near && stage === "playing",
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
  private sit = 0;
  private crouch = 0;
  // How far it leans into the hand on its head.
  private petted = 0;
  // What the hand is doing to it, and how much of that has reached it.
  bliss: Bliss = { nod: 0, tip: 0, thump: 0 };
  private readonly felt: Bliss = { nod: 0, tip: 0, thump: 0 };
  private aloft = false;
  private hind = 0;
  private wade = 0;
  private readonly mood = new HoundMood((noise, level) => this.stage.sound.hound(noise, this.root.position, level));
  constructor(private readonly stage: Stage) { this.model.root.visible = false; }
  get root() { return this.model.root; }

  draw(f: Entity, track: HoundTrack, moment: Moment, time: number) {
    const { root } = this, { dt } = moment, state = Hound.state.of(f);
    if (!track.posed) track.take(f);
    this.model.collar.visible = owns(f, "dog-collar");
    track.place(root, moment.between);
    const speed = Hound.velocity.at(f).length(), leaping = state === "leap";
    const { mood } = this, wet = !leaping && !!this.stage.ponds?.wet(root.position.x, root.position.z);
    const scene = sceneOf(f, Math.max(speed, .4 * Math.abs(Hound.turn[f])), wet);
    if (dt) mood.update(dt, scene);
    if (!mood.rest) mood.roused();
    this.sit = damp(this.sit, mood.rest > (scene.collaring || scene.petted ? .05 : 1.1) ? 1 : 0, mood.rest ? 5 : 14, dt);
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
    if (this.aloft && !leaping) feet.push(0, 1);
    if (this.aloft || leaping) this.hind = .09;
    else if (this.hind > 0 && (this.hind -= dt) <= 0) feet.push(2, 3);
    this.aloft = leaping;
    const beat = this.patter.beat(dt, feet);
    if (!wet) { if (beat !== undefined) this.stage.sound.paw(root.position, beat < 2, pace); }
    else if (beat !== undefined && (this.wade = (this.wade + 1) % 2)) this.stage.sound.splash(root.position, .10 + .05 * Math.random());
    if (!leaping && speed > .5) {
      const { x, y } = Hound.velocity.at(f), { ponds } = this.stage, at = root.position;
      this.stage.press(at, x, y, .55, .9);
      if (ponds?.wet(at.x, at.z)) ponds.field.disturb(at.x, at.z, .18, Math.min(.2, dt * speed * .5));
    }
  }
}
