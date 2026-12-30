import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { HoundModel, houndSize } from "../houndModel";
import type { Entity } from "../rules/ecs";
import { houndStats } from "../rules/hounds";
import { liftSelectable } from "../keeperVisit";
import { chimeraLives } from "../rules/chimera";
import { cyclopsLives } from "../rules/cyclops";
import { grizzlyLives } from "../rules/grizzly";
import { healthOf, liftOf, owns } from "../rules/fighter";
import { arena, chimera, cyclops, Downed, GiftWalk, grizzly, Hound, Lift, living, PartOf, Position, Run, Runner, Wave } from "../rules/schema";
import { groundY } from "../world";
import { behind, type Moment } from "./fighterView";
import { HoundMood, type HoundScene } from "./houndMood";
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
    state: Hound.state.of(f), speed, wet, apart: Math.hypot(master.x - at.x, master.z - at.z), pace: Runner.velocity.at(f).length(),
    health: healthOf(f), downed: Downed.has(f), over: stage === "falling", danger: near && stage === "playing",
    won: !foes && !Wave.queued[arena], collaring: GiftWalk.has(f) && GiftWalk.gift.of(f) === "dog-collar", gifts: Lift.has(lift) && liftSelectable(Lift, lift),
  };
}

// The hound on the screen. The rules say where it runs and when it leaps. How
// it carries its legs, ears and tail is only there to be seen.
export class HoundView {
  readonly model = new HoundModel();
  private phase = 0;
  private reach = 0;
  private readonly friend = new Vector3();
  private effort = 0;
  private sit = 0;
  private crouch = 0;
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
    this.effort = damp(this.effort, leaping ? 0 : Math.min(1, speed / houndStats.speed), 12, dt);
    // Quicker steps up to a run, and longer ones until its short legs reach no
    // further. A foot goes back over the ground as fast as the dog goes on.
    const steps = speed > .05 ? Math.min(5.2, 1.7 + .62 * speed) : 0;
    this.phase += dt * steps * 2 * Math.PI;
    this.reach = steps ? Math.min(.215, speed * .5 / steps / houndSize) : 0;
    const { mood } = this, wet = !leaping && !!this.stage.ponds?.wet(root.position.x, root.position.z);
    const scene = sceneOf(f, speed, wet);
    if (dt) mood.update(dt, scene);
    if (!mood.rest) mood.roused();
    this.sit = damp(this.sit, mood.rest > (scene.collaring ? .05 : 1.1) ? 1 : 0, mood.rest ? 5 : 14, dt);
    this.crouch = damp(this.crouch, state === "hunt" && speed < 1.2 ? 1 : 0, 14, dt);
    const leap = leaping ? Math.min(1, Math.max(0, Hound.age[f] + behind(moment)) / houndStats.leapSeconds) : -1;
    this.model.pose({ phase: this.phase, effort: this.effort, reach: this.reach, leap, sit: this.sit, crouch: this.crouch, time, mood: mood.pose });
    this.model.watch(this.friend.copy(Position.at(f)).setY(Position.y[f] + groundY), dt);
    // Quick little feet, each heard as it comes down.
    const pace = Math.max(speed, mood.pose.act === "chase" ? 3 : 0), feet = this.model.footfalls;
    // Out of a leap it lands on its front feet and then the hind ones.
    if (this.aloft && !leaping) feet.push(0, 1);
    if (this.aloft || leaping) this.hind = .09;
    else if (this.hind > 0 && (this.hind -= dt) <= 0) feet.push(2, 3);
    this.aloft = leaping;
    if (!wet) for (const foot of feet) this.stage.sound.paw(root.position, foot < 2, pace);
    else if (feet.length && (this.wade = (this.wade + 1) % 2)) this.stage.sound.splash(root.position, .10 + .05 * Math.random());
    if (!leaping && speed > .5) {
      const { x, y } = Hound.velocity.at(f), { ponds } = this.stage, at = root.position;
      this.stage.press(at, x, y, .55, .9);
      if (ponds?.wet(at.x, at.z)) ponds.field.disturb(at.x, at.z, .18, Math.min(.2, dt * speed * .5));
    }
  }
}
