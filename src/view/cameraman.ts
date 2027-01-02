import * as T from "three";
import { edges, landEnds, lookout } from "../brow";
import { bossZoom, BossCamera } from "../bossCamera";
import type { Eyes } from "../hands";
import { sprintCameraEffort, sprintSpeed } from "../motion";
import { holdingOpeningShot } from "../keeperVisit";
import { cyclopsFalling, cyclopsLives } from "../rules/cyclops";
import { centipedeIn, centipedeLives } from "../rules/centipede";
import { chimeraLives } from "../rules/chimera";
import { grizzlyLives } from "../rules/grizzly";
import { partnersPlace } from "../rules/gathering";
import type { Entity } from "../rules/ecs";
import { liftOf, mateOf, owns } from "../rules/fighter";
import type { View } from "../rules/input";
import { chimera, Downed, Dying, Entering, GiftWalk, grizzly, GrizzlyDying, Knocked, Leaping, Lift, Runner, Staggered } from "../rules/schema";
import { bossFalling } from "../rules/waves";
import { Glance } from "../titleLook";
import type { FieldView } from "./fieldView";
import type { LiftView } from "./liftView";
import type { Stage } from "./stage";

const { clamp, damp, degToRad, lerp, smoothstep } = T.MathUtils;
export const gameplayFrame = { height: 12.5, back: 8.4, aim: .5, lead: 1.1 };
// From here one looks out over the land. The way down takes a
// little less time than the way up.
const outlookFrame = { ...lookout, pitch: 1.4, down: .8 };
// Low behind the fighter, with the keeper and the land behind him in front of them.
// His cloth lies to the left of the lift, so one looks past that side of the fighter.
const visitFrame = { height: 5.2, back: 7, aside: -3.4, pitch: 13.5 };
// The title shows the fighter before the far land, who stands above the lettering and
// beside the highest peak. It is as low as the grass allows, and level.
const titleFrame = { height: 1.7, back: 6.2, aside: -1.9 };
// How steeply each view looks down by itself. The frames above say where the camera
// stands at the angle they were made for, and `turnedTo` takes it to these.
const ownAngles = { keeper: 30, run: 30, lookout: 0 };
// How far from the fighter the land ends, in metres: on the title and in the quiet
// between the waves, and in every other view.
const ownEnds = { lookout: 20, others: 30 };
const waist = 1;
// Turns the view round the fighter until it looks down like this. He stays where he is
// in the picture, and as large. It never turns to look down more steeply.
export function turnRound(camera: T.PerspectiveCamera, at: { x: number; z: number }, pitch: number, much = 1) {
  const now = -Math.asin(clamp(camera.getWorldDirection(away).y, -1, 1)), turn = Math.max(0, now - degToRad(pitch)) * much;
  round.setFromAxisAngle(away.set(1, 0, 0).applyQuaternion(camera.quaternion), turn);
  camera.position.sub(away.set(at.x, waist, at.z)).applyQuaternion(round).add(away);
  camera.quaternion.premultiply(round);
}
const away = new T.Vector3(), round = new T.Quaternion();
// How steeply the two of them look down, in degrees.
export const pitches = { usual: T.MathUtils.radToDeg(Math.atan2(gameplayFrame.height - gameplayFrame.aim, gameplayFrame.back + gameplayFrame.lead)), level: outlookFrame.pitch };
// Every view between them, for somebody who wants to fight with more of the land
// in sight. The camera comes down sooner than it looks up, so the fighter stays in
// the picture.
export function frameAt(pitch: number) {
  const level = clamp((pitches.usual - pitch) / (pitches.usual - pitches.level), 0, 1), { lead } = gameplayFrame;
  const height = lerp(gameplayFrame.height, outlookFrame.height, 1 - (1 - level) ** 1.6), back = lerp(gameplayFrame.back, outlookFrame.back, level);
  return { height, back, lead, aim: height - Math.tan(degToRad(pitch)) * (back + lead), level };
}
// The view of one of these frames, when it has to look down more or less steeply. It
// goes round the fighter, who stays at the same height in the picture, and backs away
// as it rises towards the usual view.
export function turnedTo(frame: { height: number; back: number; pitch: number }, pitch: number) {
  const seen = ({ height, back, pitch }: typeof frame) => ({ range: Math.hypot(height - waist, back), under: Math.atan2(height - waist, back) - degToRad(pitch) });
  const own = seen(frame), usual = seen({ ...gameplayFrame, pitch: pitches.usual }), steep = clamp((pitch - frame.pitch) / (pitches.usual - frame.pitch), 0, 1);
  const range = lerp(own.range, usual.range, steep), angle = degToRad(pitch) + lerp(own.under, usual.under, steep);
  return { height: waist + range * Math.sin(angle), back: range * Math.cos(angle), pitch };
}
// The views that there are, and how steeply each looks down by itself. Against a boss
// that goes by the distance.
export const viewNames = ["fight", "keeper", "boss", "run", "lookout"] as const;
export type ViewName = typeof viewNames[number];
const closeFrame = { height: 2.5, back: 3.4, aim: 1.55, lead: 3 };
const keeperRange = Math.hypot(gameplayFrame.height - gameplayFrame.aim, gameplayFrame.back + gameplayFrame.lead);
// Past the farthest useful view the camera returns to its own fighter, and an
// arrow at the edge of the picture shows the way to the partner.
const pairReach = 18, widestPair = 1.66;
// How far somebody can stroll from the middle of the clearing before the view
// comes along, while they wait for a partner.
const strollReach = 4;

const primaryTouch = matchMedia("(pointer: coarse)"), reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

export interface Subject {
  me: Entity;
  // Where they stand on the screen, which lags the rules by part of a tick.
  at: T.Vector3;
  partner?: { at: T.Vector3 };
  lift: LiftView;
  field: FieldView;
  // The clearing is the waiting room, and its choices cover this much of the
  // picture, from the bottom or from the right.
  covered?: { below: number; beside: number };
}

// One player's view of the game. The rules only hear where it looks.
export class Cameraman implements Eyes {
  yaw = 0;
  // Over the shoulder and one way only, to study what somebody is made of.
  close?: number;
  // The pistol is checked against a row of targets that has to fit the picture.
  range = false;
  // How much nearer than in the game a fixture is seen.
  nearer = 1;
  private sprint = 0;
  // How steeply a fixture wants each view to look down, in degrees.
  readonly angles: Partial<Record<ViewName, number>> = {};
  // The view that there is now.
  showing: ViewName = "fight";
  // How steeply that one looks down.
  get angle() {
    const { showing, angles, stage: { camera } } = this, own = { fight: pitches.usual, ...ownAngles };
    if (showing !== "boss") return angles[showing] ?? own[showing];
    return angles.boss ?? T.MathUtils.radToDeg(Math.asin(clamp(-camera.getWorldDirection(this.regarding).y, -1, 1)));
  }
  private readonly regarding = new T.Vector3();
  private get stand() { return frameAt(this.angles.fight ?? pitches.usual); }
  // 1 while a boss or the keeper is in the frame as well.
  private duel = 0;
  // 1 while the view opens up to keep the partner in it.
  private pair = 0;
  private returning = 0;
  // The view may lift from the fight to the far land, while this is set.
  outlook = false;
  // The seconds that it takes to get up there.
  climb = 2.4;
  // The title is on, and shows the far land. The game begins with the way down from it.
  title = false;
  private titled = false;
  // Where somebody looks on it. Back in the game that is undone.
  readonly glance = new Glance();
  get withKeeper() { return this.visiting > .5; }
  get descent() { return outlookFrame.down * this.climb; }
  // How far it has come up, from 0 to 1, and how fast it moves.
  private raised = 0;
  private raising = 0;
  // Where there is a far land, these show it too: a boss some way off, the keeper, and
  // the fastest run. This is how far the view has gone down for the last two.
  outward = false;
  private visiting = 0;
  private chasing = 0;
  // How far away the land ends, and where it does now.
  readonly ends = { ...ownEnds };
  get edge() { return lerp(this.ends.others, this.ends.lookout, T.MathUtils.smootherstep(this.raised, 0, 1)); }
  private readonly regard = new T.Vector3();
  // Where it would be without all that. Whoever steers or hides goes by this one.
  private readonly usual = new T.PerspectiveCamera();
  private readonly turned = new T.Quaternion();
  private readonly tilt = new T.Euler(0, 0, 0, "YXZ");
  private readonly bossCamera = new BossCamera();
  private readonly desired = new T.Vector3();
  private readonly frame = { x: 0, z: 0, range: 1 };
  private readonly origin = new T.Vector3();
  private readonly screen = new T.Vector2();
  private readonly ray = new T.Raycaster();
  private readonly plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
  private readonly hit = new T.Vector3();
  // The point on the ground that a heading is measured from.
  private readonly feet = new T.Vector3();
  constructor(private readonly stage: Stage) {}

  // The shot has not caught up with the fighter again after the keeper left.
  get easingBack() { return this.returning > 0; }

  // ---- What the hands ask
  view(): View {
    const { stage: { target }, yaw } = this, camera = this.steering, { position: p } = camera;
    return { eye: [p.x, p.y, p.z], look: [target.x, target.y, target.z], fov: camera.getEffectiveFOV(), aspect: camera.aspect, yaw };
  }
  private get steering() { return this.moved ? this.usual : this.stage.camera; }
  private get moved() { return this.raised || this.visiting || this.chasing; }
  // How much of the far land is in the picture, from 0 to 1.
  get lifted() { return smoothstep(this.raised, 0, 1); }
  // Where something is in the picture, from -1 to 1 each way.
  project(at: T.Vector3) { return at.project(this.stage.camera); }
  // Unproject a screen direction at the player's feet using the camera that
  // drew the last frame, including follow lag and ground foreshortening.
  heading(x: number, y: number) {
    const { steering: camera, origin, screen, ray, plane, hit, feet } = this, length = Math.hypot(x, y);
    origin.copy(feet).project(camera);
    screen.set(origin.x + .04 * x / (length * camera.aspect), origin.y - .04 * y / length);
    ray.setFromCamera(screen, camera);
    plane.constant = -feet.y;
    if (ray.ray.intersectPlane(plane, hit)) return Math.atan2(-(hit.x - feet.x), -(hit.z - feet.z));
    return Math.atan2(-x * Math.cos(this.yaw) - y * Math.sin(this.yaw), x * Math.sin(this.yaw) - y * Math.cos(this.yaw));
  }

  // ---- The lens
  zoom(sprint = this.sprint, duel = this.duel) {
    const longEdge = Math.max(1, this.stage.camera.aspect);
    const base = this.nearer * (primaryTouch.matches ? longEdge : Math.min(1.28, .74 * longEdge));
    const usual = (this.range ? Math.min(1, base) : base) * (1 - .085 * sprint), zoom = lerp(usual, this.outlookZoom, this.stand.level);
    // Open the lens as well as pulling back. A narrow landscape phone lens
    // would otherwise push a distant opponent deep into the scene fog.
    // Apply the extra widening after lock-on framing so it also reads during a duel.
    return lerp(zoom, bossZoom(usual), duel) * (reducedMotion.matches ? 1 : 1 - .03 * sprint);
  }
  private get outlookZoom() { return lerp(.74, .88, smoothstep(this.stage.camera.aspect, .6, 1.3)); }
  setZoom(zoom: number) {
    const { camera } = this.stage;
    if (Math.abs(camera.zoom - zoom) <= .0001) return;
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
  }
  // Cut to the ordinary view of somebody standing here.
  place(at: T.Vector3, yaw = 0) {
    const { stage: { camera, target } } = this, { height, back, aim, lead } = this.stand, s = Math.sin(yaw), c = Math.cos(yaw);
    this.yaw = yaw;
    this.sprint = this.duel = this.pair = this.returning = this.raised = this.raising = this.visiting = this.chasing = 0;
    this.feet.copy(at);
    camera.position.set(at.x + back * s, height, at.z + back * c);
    target.set(at.x - lead * s, aim, at.z - lead * c);
    this.setZoom(this.zoom());
    camera.lookAt(target);
  }
  // Look again as when the game was left, though perhaps through a window of
  // another shape. Whatever has to be in the picture is there at once.
  resume(view: View, subject: Subject) {
    const { stage: { camera, target } } = this;
    this.place(subject.at, view.yaw);
    camera.position.set(...view.eye);
    target.set(...view.look);
    camera.lookAt(target);
    for (let second = 0; second < 4; second++) this.follow(subject, 1);
  }
  // Another cinematic is over, and the view should go on from where it is.
  take(yaw: number, at: T.Vector3) { this.yaw = yaw; this.feet.copy(at); this.sprint = this.duel = this.pair = this.returning = 0; }

  // ---- Who is in the picture besides the player
  private opponent(field: FieldView) {
    // Its last cry is part of the fight.
    if (chimeraLives() || centipedeLives() || cyclopsLives() || cyclopsFalling() || grizzlyLives() || (centipedeIn() && bossFalling())) return field.boss;
  }
  // While somebody lies on the ground, getting to them matters more than gifts.
  private visitor({ me, lift }: Subject) {
    const visit = liftOf(me);
    return Lift.has(visit) && !Downed.has(me) && !Downed.has(mateOf(me)) && !GiftWalk.has(me) && !Lift.claimed.of(visit) ? lift.keeper : undefined;
  }
  // The player can't turn a view that something else is holding.
  locked(subject: Subject) { return !!subject.field.boss || !!this.visitor(subject); }

  follow(subject: Subject, dt: number) {
    const { stage: { camera }, usual } = this;
    if (this.moved) { camera.position.copy(usual.position); camera.quaternion.copy(usual.quaternion); }
    this.bossCamera.outward = this.outward;
    this.bossCamera.steady = this.angles.boss;
    this.track(subject, dt);
    if (!this.outward) this.lookDown();
    // From him the view goes straight up to the lookout, and not by way of the fight.
    if (!this.outlook || !this.visiting) this.visiting = this.sink(this.visiting, this.seesKeeper(subject), 2.2, dt);
    else if (this.raised === 1) this.visiting = 0;
    this.chasing = this.sink(this.chasing, this.runsFastest(subject), 3, dt);
    this.showing = this.opponent(subject.field) ? "boss" : Lift.has(liftOf(subject.me)) ? "keeper" : this.outlook ? "lookout" : this.chasing > .3 ? "run" : "fight";
    if (this.outlook || this.moved) {
      camera.updateMatrixWorld();
      usual.copy(camera, false);
      this.lower(subject);
      this.raise(dt);
      camera.updateMatrixWorld();
    }
  }
  // A wide view would reach over the edge of the land at a fast run. Then it looks down
  // a little, and if that isn't enough it opens less.
  private lookDown() {
    const { stage: { camera } } = this, much = (1 - this.duel) * (this.close === undefined ? 1 : 0);
    if (much < .01) return;
    camera.updateMatrixWorld();
    const foot = landEnds(camera, edges.farthest);
    if (foot > 1.04) return;
    const tall = Math.tan(degToRad(camera.fov / 2)) / camera.zoom, over = Math.atan(1.04 * tall) - Math.atan(foot * tall), turn = Math.min(over, degToRad(7));
    camera.rotateX(-turn * much);
    if (over > turn) this.setZoom(lerp(camera.zoom, 1.04 * Math.tan(degToRad(camera.fov / 2)) / Math.tan(Math.max(.05, Math.atan(foot * tall) + turn)), much));
  }
  private sink(now: number, wanted: number, rate: number, dt: number) {
    const next = damp(now, wanted, rate, dt);
    return Math.abs(next - wanted) < .002 ? wanted : next;
  }
  // He has come up, and nobody fights him. It stays like this until he is gone.
  private seesKeeper({ me, lift: { keeper } }: Subject) {
    const visit = liftOf(me);
    if (!this.outward || !keeper || keeper.groundFocus > 0 || !Lift.has(visit) || holdingOpeningShot(Lift, visit) || Downed.has(me) || Downed.has(mateOf(me))) return 0;
    this.regard.copy(Lift.at.at(visit));
    return 1;
  }
  // Only the moccasins make anybody so fast.
  private runsFastest({ me, field }: Subject) {
    return !this.outward || this.opponent(field) || Lift.has(liftOf(me)) ? 0 : smoothstep(this.sprint, 1.15, 1.75);
  }
  private lower({ at }: Subject) {
    const { stage: { camera }, yaw, visiting, regard, desired } = this, s = Math.sin(yaw), c = Math.cos(yaw), wide = smoothstep(camera.aspect, .6, 1.3);
    if (this.chasing) turnRound(camera, at, this.angles.run ?? ownAngles.run, smoothstep(this.chasing, 0, 1));
    if (visiting) {
      const { height, back, pitch } = turnedTo(visitFrame, this.angles.keeper ?? ownAngles.keeper), aside = visitFrame.aside * lerp(.45, 1, wide);
      desired.set(at.x + back * s + aside * c, height, at.z + back * c - aside * s);
      const look = Math.atan2(desired.x - .5 * (at.x + regard.x), desired.z - .5 * (at.z + regard.z));
      this.pose(smoothstep(visiting, 0, 1), desired, pitch, look, lerp(.74, .92, wide));
    }
  }
  private pose(much: number, at: T.Vector3, pitch: number, yaw: number, zoom: number) {
    const { stage: { camera }, turned, tilt } = this;
    camera.position.lerp(at, much);
    camera.quaternion.slerp(turned.setFromEuler(tilt.set(-degToRad(pitch), yaw, 0)), much);
    this.setZoom(lerp(camera.zoom, zoom, much));
  }
  // Up and back from the fighter's shoulder, until the horizon stands a little
  // above the middle. The ordinary view goes on underneath.
  private raise(dt: number) {
    const { outlook, stage: { camera, target }, yaw } = this;
    if (this.title) { this.titled = true; this.raised = 1; this.raising = 0; } else this.glance.settle(dt);
    if (!outlook && !this.raised) { this.titled = false; this.glance.rest(); return; }
    this.raising = damp(this.raising, outlook ? 1 / this.climb : -1 / this.descent, 7, dt);
    this.raised = clamp(this.raised + this.raising * dt, 0, 1);
    if (this.raised === (outlook ? 1 : 0)) this.raising = 0;
    if (!this.raised) return;
    const much = T.MathUtils.smootherstep(this.raised, 0, 1);
    if (this.titled) {
      // One looks up from where one stands. To look down the camera rises round him.
      const { feet, glance } = this, up = T.MathUtils.radToDeg(glance.pitch), way = yaw + glance.yaw, s = Math.sin(way), c = Math.cos(way);
      const { aside } = titleFrame, { height, back } = turnedTo({ ...titleFrame, pitch: 0 }, Math.max(0, -up)), over = aside * lerp(.12, 1, smoothstep(camera.aspect, .6, 1.5));
      this.pose(much, this.desired.set(feet.x + back * s + over * c, height, feet.z + back * c - over * s), -up, way, this.outlookZoom);
      return;
    }
    const { height, back, pitch } = turnedTo(outlookFrame, this.angles.lookout ?? ownAngles.lookout);
    const away = back + gameplayFrame.lead, x = target.x + away * Math.sin(yaw), z = target.z + away * Math.cos(yaw);
    this.pose(much, this.desired.set(x, height + .5 * (target.y - this.stand.aim), z), pitch, yaw, this.outlookZoom);
  }

  private track(subject: Subject, dt: number) {
    const { me, at, field } = subject, velocity = Runner.velocity.at(me), visit = liftOf(me), leaping = Leaping.has(me), { stage, desired } = this, { camera, target, shake, clock } = stage;
    this.feet.copy(at);
    // Hold the fatal blow's framing until the lift has a place in the world.
    if (Dying.has(chimera) || GrizzlyDying.has(grizzly) || Lift.has(visit) && holdingOpeningShot(Lift, visit)) return;
    const keeper = this.visitor(subject), opponent = this.opponent(field), speed = velocity.length();
    const effort = Knocked.has(me) || Staggered.has(me) ? 0 : leaping ? this.sprint : sprintCameraEffort(speed, owns(me, "feathered-moccasins"));
    this.sprint = damp(this.sprint, effort, effort > this.sprint ? 2.6 : 1.8, dt);
    const { sprint } = this;
    const visiting = keeper ? smoothstep(Math.hypot(at.x - keeper.opening.x, at.z - keeper.opening.z), 5, 16) : 0;
    this.duel = damp(this.duel, opponent ? 1 : visiting, 4, dt);
    this.setZoom(this.zoom());
    if (keeper) {
      this.returning = 1;
      this.yaw = this.bossCamera.followKeeper(camera, target, at, keeper, keeperRange + 1.5 * sprint, dt, this.angles.keeper ?? (this.outward ? ownAngles.keeper : undefined));
      return;
    }
    const shakeX = Math.sin(clock * 43) * shake, shakeY = Math.cos(clock * 56) * shake;
    if (this.close !== undefined) this.yaw = this.close;
    else if (opponent) {
      this.yaw = this.bossCamera.follow(camera, target, at, opponent, sprint, shakeX, shakeY, dt);
      this.tremble();
      return;
    }
    const { yaw } = this, cos = Math.cos(yaw), sin = Math.sin(yaw), { height, back, aim, lead } = this.close === undefined ? this.stand : closeFrame;
    const pair = this.framePair(subject, sin, cos, dt), away = (back + 1.35 * sprint) * pair.range;
    // Move the pair to the middle of what the choices leave of the picture.
    if (subject.covered) {
      const { below, beside } = subject.covered, half = keeperRange * pair.range * Math.tan(degToRad(camera.fov / 2)) / camera.zoom;
      const down = below * half * keeperRange / (height - aim), right = beside * half * camera.aspect;
      pair.x += down * sin + right * cos;
      pair.z += down * cos - right * sin;
    }
    const lift = leaping && Leaping.arc.feathered[me] ? .94 * Math.max(0, at.y - .95) : 0;
    desired.set(at.x + pair.x + away * sin, (height - .35 * sprint) * pair.range + .85 * lift, at.z + pair.z + away * cos);
    let followRate = 7, aimRate = 10;
    if (this.returning > 0) {
      // Ease the eye and its target back together as the fighter approaches the gift.
      this.returning = Math.max(0, this.returning - dt);
      followRate = aimRate = 7 * smoothstep(1 - this.returning, 0, .45);
    }
    camera.position.lerp(desired, -Math.expm1(-dt * followRate));
    // Keep the user's orbit and lead the runner in the direction of travel.
    const running = 1.05 * sprint / Math.max(sprintSpeed, speed);
    // Frame the back of the firing lane above the controls, even on phones.
    const ahead = lead * pair.range + .75 * sprint + (this.range && owns(me, "wheellock") ? 2.2 : 0);
    desired.set(at.x + pair.x - ahead * sin + running * velocity.x + shakeX, aim + lift + shakeY,
      at.z + pair.z - ahead * cos + running * velocity.y);
    target.lerp(desired, -Math.expm1(-dt * aimRate));
    camera.lookAt(target);
  }
  // The camera glides over anything as quick as a tremor, so a heavy one turns
  // it by hand. It is aimed afresh every frame, so nothing adds up.
  private tremble() {
    const { camera, quake, clock } = this.stage;
    if (!quake) return;
    const much = .025 * quake * quake * (reducedMotion.matches ? .2 : 1);
    camera.rotateX(much * (Math.sin(clock * 71) + .5 * Math.sin(clock * 113 + 1)));
    camera.rotateY(.6 * much * (Math.sin(clock * 83 + 2) + .5 * Math.sin(clock * 127)));
    camera.rotateZ(.5 * much * Math.sin(clock * 59 + 4));
  }
  // Favor the local fighter and back away until the partner fits as well.
  private framePair({ me, at, partner, covered }: Subject, sin: number, cos: number, dt: number) {
    const { frame, stage: { camera } } = this, tangent = Math.tan(degToRad(camera.fov / 2)) / camera.zoom;
    const open = (across: number, into: number) => Math.max(across / (.80 * tangent * camera.aspect), .79 * into / (.72 * tangent)) / keeperRange;
    if (covered) {
      // The clearing holds still while the partner walks in, unless whoever
      // looks at it walks out of the picture.
      frame.x = partnersPlace.x - .8 - at.x;
      frame.z = partnersPlace.z - at.z;
      const far = Math.hypot(frame.x, frame.z), much = Entering.has(me) || far < strollReach ? 1 : strollReach / far;
      frame.x *= much;
      frame.z *= much;
      frame.range = clamp(open(2.75, 2.75) / (1 - Math.max(covered.below, covered.beside) * .35), 1, widestPair);
      this.pair = 1;
      return frame;
    }
    const dx = partner ? partner.at.x - at.x : 0, dz = partner ? partner.at.z - at.z : 0;
    const together = !!partner && Math.hypot(dx, dz) < (this.pair > .5 ? pairReach + 2.5 : pairReach);
    this.pair = partner ? damp(this.pair, together ? 1 : 0, 2.1, dt) : 0;
    const lean = .43 * this.pair;
    frame.x = lean * dx;
    frame.z = lean * dz;
    // Partner's offset from the new center, across the screen and into it.
    const across = Math.abs((1 - lean) * (dx * cos - dz * sin)) + 1.1, into = Math.abs((1 - lean) * (dx * sin + dz * cos)) + 1.1;
    frame.range = 1 + this.pair * (clamp(open(across, into), 1, widestPair) - 1);
    return frame;
  }
}
