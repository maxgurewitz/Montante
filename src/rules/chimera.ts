import { Line3, MathUtils, Vector2, Vector3 } from "three";
import { blowDuration, impactPulse } from "../chimeraImpact";
import { chimeraSize } from "../chimeraRig";
import { advanceClaw, type LionMove, resetClaw } from "../chimeraSweep";
import { boundDirection, boundDistance, boundFacing, boundFinish, boundTouchdown, chargeReady, chooseBound, type LeapKind,
  noteCharge, noteFinish, noteRelease, observePrey, planBound, predictPrey, pursuitYaw, seeksClaws } from "../chimeraTactics";
import type { PawContact } from "../groundDirt";
import { bossStagger, heavyAttacks } from "../heavyAttack";
import { cutEnd, slashArc } from "../motion";
import type { Blow } from "../sever";
import { chimeraAge, chimeraRig, hasHead, headProfiles, keepPose, observeHeads, placeRoot, placeSkin, poseChimera, profileOf, restSeconds, roarEnd,
  roarStart, settleHeads, takePose } from "./chimeraPose";
import { drop, missing, putRow } from "./columns";
import { destroy, type Entity } from "./ecs";
import { fx } from "./effects";
import { everyFighter, isStanding, isUnwinding, postureOf, swingOf } from "./fighter";
import { drawBlood } from "./gifts";
import { resolveMovingBoss, separateKnocked } from "./harm";
import { blowIn, strikeHero } from "./hits";
import { bossPrey } from "./hunt";
import { posed } from "./posing";
import { Bounding, chimera, ChimeraBlow, ChimeraEntrance, ChimeraPose, Claw, Dying, Facing, Flinching, Gait, headAt, heads,
  Health, Legs, Lion, Mind, PartOf, Position, Ram, RamNeck, Serpent, Spine, Tactics, Whirling } from "./schema";
import { now } from "./time";
import { finishBossEncounter } from "./waves";
import type { ChimeraWound } from "./chimeraWounds";

// The Chimera: a lion, a ram and a serpent on one body. Each head has its own
// Health, and they share what is left of the body.
//
//   settleBlows      the last blows fade
//   watch            how its prey moves, and whether to spring
//   act              one of: bound, reel, walkIn, stalk, wind, rush, rest
//   poseChimera      columns -> Joints
//   flinch           a kick on top of the pose, wherever it was struck
//   settleHeads      heads that hang from a cut neck
//   landAttack       jaws, claws, horns and fangs -> HeroHits
//
// What the fighters do to it is in chimeraWounds.ts.

export type ChimeraAttack = LionMove | "charge" | "fang";
export interface ChimeraCues {
  chimeraPaw(at: Vector3, kind: PawContact, yaw: number, pace: number): void;
  chimeraAttack(move: ChimeraAttack, stage: "windup" | "release", at: Vector3, skin: number): void;
  chimeraRoar(at: Vector3, skin: number): void;
  chimeraWound(by: Entity, wound: ChimeraWound): void;
  // Time for the remains to come apart, along the cut that killed it. The
  // skeleton still stands in its last pose while this is heard. The air that
  // the blade crossed since the wound was in the `blade` cues, so the sweep of
  // this blow is empty.
  chimeraFell(by: Entity, blow: Blow, skin: number, velocity: Vector3, strike: number): void;
}

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const { sin, cos, atan2, abs, hypot } = Math;
const { smootherstep: ease, clamp, damp } = MathUtils, up = v(0, 1, 0);
const signedAngle = (a: number) => atan2(sin(a), cos(a));
const stareDistance = 10.8, headIds = [Lion, Ram, Serpent] as const;
export const chimeraEntryDistance = stareDistance + 5;
export const chimeraVitality = headProfiles.reduce((sum, { hp }) => sum + hp, 0);

// ---- Who is there
// While a blow can still reach it.
export const chimeraLives = () => Mind.has(chimera) && headIds.some(hasHead);
export const chimeraMaximum = () => Mind.strength[chimera] * chimeraVitality;
export const chimeraHealth = () => chimeraLives() ? Mind.left[chimera] : 0;
export const chimeraWalksIn = () => ChimeraEntrance.has(chimera) && ChimeraEntrance.still[chimera] === 0;
const isState = (...states: ReturnType<typeof Mind.state.of>[]) => states.includes(Mind.state.of(chimera));
export const attacksWith = (head: number, move?: LionMove) => Mind.attackHead[chimera] === head && (!move || Mind.move.of(chimera) === move);
export const heavyAttack = () => attacksWith(Ram) ? heavyAttacks.charge : attacksWith(Lion, "bite") ? heavyAttacks.pounce : undefined;
export const inPounce = () => attacksWith(Lion, "bite") && isState("rush");
// True from the first sign of an attack until it has been spent. The beast
// finishes what it started before it looks for someone else.
const committed = () => ChimeraEntrance.has(chimera) || Bounding.has(chimera) || isState("wind", "rush");
// Seconds until the current attack connects.
export const chimeraLandsIn = () => isState("wind") ? Math.max(0, profileOf().wind - Mind.timer[chimera]) : isState("rush") ? 0 : undefined;

// And until the paw of a plain swipe gets there. Only those can be turned aside.
export const pawLandsIn = () => attacksWith(Lion, "swipe") || attacksWith(Lion, "sweep")
  ? isState("wind") ? profileOf().wind - Mind.timer[chimera] + .42 * profileOf().rush : isState("rush") && !Mind.hit[chimera] ? Math.max(0, .42 * profileOf().rush - Mind.timer[chimera]) : undefined : undefined;

const parts = () => chimeraRig().parts;
const leadingPaw = () => parts().legs.find(leg => !leg.rear && leg.side === Mind.lead[chimera])!.paw;
const worldOf = (joint: { getWorldPosition(out: Vector3): Vector3 }) => joint.getWorldPosition(v());
function turnBy(angle: number) { Facing.yaw[chimera] += angle; }
function advanceBy(distance: number) {
  Position.x[chimera] -= sin(Facing.yaw[chimera]) * distance;
  Position.z[chimera] -= cos(Facing.yaw[chimera]) * distance;
}

// ---- Coming and going
// `entranceSeconds` is how long the walk, the stare and the roar should take
// together. Left out, it walks until it is near enough. `strength` is the share
// of its full health and damage that it has.
export function raiseChimera(at: Vector3, yaw: number, entranceSeconds?: number, strength = 1) {
  dismissChimera();
  const { bones, solid } = chimeraRig();
  Position.add(chimera, at);
  Facing.add(chimera, { yaw });
  Mind.add(chimera, { left: strength * chimeraVitality, since: now, strength });
  for (const table of [Tactics, Legs, RamNeck, Spine, Flinching, Claw, ChimeraPose]) table.add(chimera);
  for (const i of headIds) {
    const hp = strength * headProfiles[i].hp;
    Health.add(headAt(i), { left: hp, most: hp });
    PartOf.set(headAt(i), chimera);
  }
  bones.rest();
  poseChimera(0, 0, 0, 0);
  placeSkin();
  observeHeads(0);
  solid.capturePose();
  keepPose();
  ChimeraEntrance.add(chimera, { walkSeconds: entranceSeconds && entranceSeconds - roarEnd });
  showChimera();
}
export function dismissChimera() {
  if (!Mind.has(chimera)) return;
  for (let i = 0; i < heads.size; i++) destroy(headAt(i));
  destroy(chimera);
}
// Before anything else in a tick is measured on it.
export function recallChimera() { if (Mind.has(chimera)) takePose(); }
// Tell the screen how it stands now.
export function showChimera() { if (Mind.has(chimera)) posed(chimera, chimeraRig().bones); }

// ---- A tick
export function stepChimera(dt: number) {
  if (!Mind.has(chimera)) return;
  if (Dying.has(chimera)) {
    Dying.age[chimera] += dt;
    if (Dying.age[chimera] >= .085 || spent(Dying.by[chimera])) fall();
    return;
  }
  const prey = bossPrey(committed(), Position.at(chimera)), hunts = isStanding(prey), entering = ChimeraEntrance.has(chimera);
  const stoodStill = entering ? ChimeraEntrance.still[chimera] : 0;
  Mind.timer[chimera] += dt;
  settleBlows(dt);
  watch(prey, hunts, dt);
  const pace = act(Position.at(prey), postureOf(prey) === "recovery", hunts, dt), { wind, rush } = profileOf(), timer = Mind.timer[chimera];
  const progress = isState("rush") ? Math.min(1, timer / rush) : 0;
  Mind.movingSpeed[chimera] = pace;
  poseChimera(dt, pace, isState("wind") ? ease(timer, 0, wind) : isState("rush") ? 1 - ease(progress, 0, .35) : 0, progress, Position.at(prey));
  flinch();
  settleHeads(dt);
  if (hunts) {
    if (ChimeraEntrance.has(chimera)) roar(stoodStill);
    else if (!entering) landAttack(prey, progress);
  }
  keepPose();
  for (const f of everyFighter()) if (f !== prey) catchPartner(f);
  const { solid } = chimeraRig();
  for (const f of everyFighter()) {
    if (isStanding(f)) resolveMovingBoss(f, solid, dt);
    else separateKnocked(f, solid);
  }
}
// The stroke that killed it has gone all the way through.
const spent = (f: Entity) => !Whirling.has(f) && (swingOf(f) < 0 || isUnwinding(f) || swingOf(f) >= (Gait.special.of(f) ? cutEnd : slashArc.end));
function fall() {
  const at = Position.at(chimera).clone(), by = Dying.by[chimera];
  drawBlood(by);
  fx.chimeraFell(by, blowIn(Dying, chimera), Dying.skin[chimera], ChimeraPose.velocity.at(chimera).clone(), Dying.strike[chimera]);
  dismissChimera();
  finishBossEncounter("chimera", at);
}

// ---- The last blows
const flinchSeconds = .46;
function settleBlows(dt: number) {
  if (ChimeraBlow.has(chimera)) {
    const { age, footworkAge } = ChimeraBlow, walks = !missing(footworkAge[chimera]);
    age[chimera] += dt;
    if (walks) footworkAge[chimera] += dt;
    if (Mind.landingStagger[chimera] === 0 && Math.min(age[chimera], walks ? footworkAge[chimera] : Infinity) >= blowDuration(ChimeraBlow, chimera)) {
      ChimeraBlow.remove(chimera);
      dropBraces();
    }
  }
  // Take the kicks off again before this tick's own pose is solved.
  const { joints } = chimeraRig().bones, { count, room, joint, offset, rotation, age } = Flinching;
  for (let k = count[chimera] - 1; k >= 0; k--) {
    const at = chimera * room + k, node = joints[joint[at]];
    node.position.sub(offset.at(at));
    node.quaternion.multiply(rotation.at(at).invert());
    offset.at(at).set(0, 0, 0);
    rotation.at(at).identity();
    age[at] += dt;
    if (age[at] >= flinchSeconds) drop(Flinching, chimera, k);
  }
}
export function dropBraces() { for (let i = 0; i < 4; i++) Legs.brace.on[chimera * 4 + i] = 0; }
function flinch() {
  const { joints } = chimeraRig().bones, { count, room, joint, offset, rotation, age, axis, strength, direction, residualOffset, residualRotation } = Flinching;
  for (let k = 0; k < count[chimera]; k++) {
    const at = chimera * room + k, node = joints[joint[at]], impulse = impactPulse(age[at], 0, flinchSeconds), release = ease(age[at], 0, .17);
    const residual = residualRotation.at(at).clone().slerp(rotation.at(at).identity(), release);
    rotation.at(at).setFromAxisAngle(axis.at(at), impulse * strength[at]).premultiply(residual);
    offset.at(at).copy(direction.at(at)).multiplyScalar(.095 * impulse * strength[at]).addScaledVector(residualOffset.at(at), 1 - release);
    node.quaternion.multiply(rotation.at(at));
    node.position.add(offset.at(at));
  }
}

// ---- Deciding
function watch(prey: Entity, hunts: boolean, dt: number) {
  const at = Position.at(chimera), player = Position.at(prey), dx = player.x - at.x, dz = player.z - at.z, distance = hypot(dx, dz);
  const facing = cos(atan2(-dx, -dz) - Facing.yaw[chimera]);
  observePrey(Tactics, chimera, dt, player, at, postureOf(prey), !hasHead(Serpent) && distance < 7.4 && facing < -.18, Facing.yaw[prey]);
  const recovering = isState("rest") && Mind.timer[chimera] >= restSeconds() * .78;
  if (!hunts || ChimeraEntrance.has(chimera) || Mind.stagger[chimera] !== 0 || !(isState("stalk") || recovering)) return;
  const kind = chooseBound(Tactics, chimera, distance, facing, recovering, hasHead(Lion), hasHead(Serpent));
  if (kind) beginLeap(kind, player);
}
function beginLeap(kind: LeapKind, player: Vector3) {
  // After a committed claw, spring across to a pouncing angle. After a
  // missed bite, cut the corner into claw range. The player can change
  // the opening while the chimera is airborne.
  const nextReach = isState("rest") && attacksWith(Lion) ? (attacksWith(Lion, "bite") ? 4.25 : 5.6) : undefined;
  Bounding.add(chimera);
  planBound(Tactics, Bounding, chimera, kind, Position.at(chimera), Facing.yaw[chimera], player, hasHead(Ram), hasHead(Lion), nextReach);
  Mind.state.set(chimera, kind === "sidestep" ? "sidestep" : "disengage");
  Mind.timer[chimera] = Mind.turnRate[chimera] = Mind.approachSpeed[chimera] = Mind.hit[chimera] = 0;
  const landingYaw = boundFacing(Bounding, chimera, boundTouchdown(Bounding, chimera));
  for (const { i, hip, paw, rear, side } of parts().legs) {
    const k = chimera * 4 + i;
    paw.getWorldPosition(Legs.from.at(k));
    Legs.stepping[k] = Legs.landed[k] = Legs.brace.on[k] = 0;
    Legs.to.at(k).set(hip.position.x + side * (rear ? .018 : .048), .044, hip.position.z + (rear ? .115 : .025))
      .multiplyScalar(chimeraSize).applyAxisAngle(up, landingYaw).add(Bounding.end.at(chimera));
  }
}
function chooseAttack(distance: number, facing: number): number | undefined {
  const lion = hasHead(Lion), ram = hasHead(Ram), serpent = hasHead(Serpent);
  if (serpent && distance < 5.2 && (facing < .64 || (!lion && (!ram || distance < 4.6)))) return Serpent;
  const closingForClaws = seeksClaws(Tactics, chimera) && distance >= 4.6 && Mind.timer[chimera] < 1.85;
  if (lion && !closingForClaws && ((distance < 7.05 && facing > .77) || (distance < 4.35 && facing > .06))) return Lion;
  // With live forequarters, close the gap to bite distance between charges.
  // A lone ram can still use its horns at close range.
  if (ram && distance < 12.4 && facing > .89 && (!lion || (distance >= 8.1 && chargeReady(Tactics, chimera)))) return Ram;
  if (serpent && !lion && distance < 5.2) return Serpent;
}

// ---- Acting
// Whatever it is doing, for one tick. Returns how fast that carries it.
function act(player: Vector3, open: boolean, hunts: boolean, dt: number) {
  if (Bounding.has(chimera)) return bound();
  if (Mind.stagger[chimera] > 0) return reel(dt);
  if (isState("stalk") && !hunts) return Mind.approachSpeed[chimera] = 0;
  if (ChimeraEntrance.has(chimera)) return walkIn(player, dt);
  if (isState("stalk")) return stalk(player, open, dt);
  if (isState("wind")) return wind(player, dt);
  if (isState("rush")) return rush(dt);
  if (Mind.timer[chimera] >= restSeconds()) begin("stalk");
  return 0;
}
function begin(state: "stalk" | "wind" | "rush" | "rest", timer = 0) {
  Mind.state.set(chimera, state);
  Mind.timer[chimera] = timer;
}
function bound() {
  const t = Mind.timer[chimera];
  Position.at(chimera).copy(Bounding.start.at(chimera)).addScaledVector(boundDirection(Bounding, chimera), boundDistance(Bounding, chimera, t));
  Facing.yaw[chimera] = boundFacing(Bounding, chimera, t);
  if (t >= boundFinish(Bounding, chimera)) {
    Bounding.remove(chimera);
    begin("stalk", .46);
    catchLanding();
  }
  return 0;
}
// A blow that met it in the air tells when it comes down.
function catchLanding() {
  if (Mind.landingStagger[chimera] > 0 && ChimeraBlow.has(chimera)) planBrace();
  Mind.stagger[chimera] = Mind.landingStagger[chimera];
  Mind.landingStagger[chimera] = 0;
}
function reel(dt: number) {
  Mind.stagger[chimera] = Math.max(0, Mind.stagger[chimera] - dt);
  Position.at(chimera).addScaledVector(Mind.staggerSpeed.at(chimera), -Math.expm1(-8 * dt) / 8);
  Mind.staggerSpeed.at(chimera).multiplyScalar(Math.exp(-8 * dt));
  // Regaining its footing already gives the player a recovery window.
  // Reassess the next attack promptly after that stagger has played.
  Mind.timer[chimera] = Mind.stagger[chimera] === 0 && isState("stalk") ? .64 : 0;
  return 0;
}
function walkIn(player: Vector3, dt: number) {
  const { still, look, walkSeconds } = ChimeraEntrance, seconds = walkSeconds[chimera], timer = Mind.timer[chimera];
  const dx = player.x - Position.x[chimera], dz = player.z - Position.z[chimera], distance = hypot(dx, dz);
  const turn = signedAngle(atan2(-dx, -dz) - Facing.yaw[chimera]);
  // Limit the walk even if the fighter sprints away during the reveal.
  if (still[chimera] > 0 || distance <= stareDistance || timer >= (missing(seconds) ? 4.8 : seconds)) {
    if (!still[chimera]) for (let k = chimera * 4; k < chimera * 4 + 4; k++) if (Legs.stepping[k]) Legs.from.at(k).copy(Legs.planted.at(k));
    still[chimera] += dt;
    look[chimera] = damp(look[chimera], clamp(turn, -.72, .72), 7, dt);
    Mind.turnRate[chimera] = 0;
    return Mind.approachSpeed[chimera] = 0;
  }
  Mind.turnRate[chimera] = damp(Mind.turnRate[chimera], clamp(turn * 2, -1.3, 1.3), 6, dt);
  turnBy(Mind.turnRate[chimera] * dt);
  const brake = ease(distance, stareDistance, stareDistance + 1.5) * (1 - ease(timer, 4.15, 4.8));
  // Meet the end of the phrase with planted feet. Leave the stare and
  // roar at their performed speeds, and let a rushing player cut in.
  const stride = seconds ? clamp((distance - stareDistance) / Math.max(.2, seconds - timer), .28, 2.13) : .48 + 1.65 * brake;
  const pace = stride * ease(timer, 0, .48) * Math.max(0, cos(turn));
  advanceBy(pace * dt);
  return Mind.approachSpeed[chimera] = pace;
}
function stalk(player: Vector3, open: boolean, dt: number) {
  const dx = player.x - Position.x[chimera], dz = player.z - Position.z[chimera], distance = hypot(dx, dz), toward = atan2(-dx, -dz);
  const facing = toward - Facing.yaw[chimera], choice = chooseAttack(distance, cos(facing));
  // A watching tail covers the blind side while the body holds its bearing.
  const pursuit = pursuitYaw(Tactics, chimera, dx, dz, distance) - Facing.yaw[chimera];
  const turn = choice === Serpent ? 0 : clamp(signedAngle(pursuit) * 2.2, -1.4, 1.4);
  Mind.turnRate[chimera] = damp(Mind.turnRate[chimera], turn, 6, dt);
  turnBy(Mind.turnRate[chimera] * dt);
  let pace = distance < 3.5 || choice === Serpent ? .3 : hasHead(Lion) ? 2.25 + 2.85 * ease(distance, 6.7, 11) : 2.5;
  if (choice === Lion && distance >= 4.7) pace = .58;
  if (choice === Ram) pace = .72;
  if (distance > 1e-4) {
    pace = Mind.approachSpeed[chimera] = damp(Mind.approachSpeed[chimera], pace * Math.max(0, cos(toward - Facing.yaw[chimera])), 3, dt);
    advanceBy(pace * dt);
  }
  if (Mind.timer[chimera] > (open ? .53 : .75) / Mind.strength[chimera] && choice !== undefined) commit(choice, player, distance, facing);
  return pace;
}
function commit(head: number, player: Vector3, distance: number, facing: number) {
  const at = Position.at(chimera), root = placeRoot();
  Mind.attackHead[chimera] = head;
  if (head === Serpent) {
    const aim = Mind.serpentAim.at(chimera).copy(root.worldToLocal(predictPrey(Tactics, chimera, player, .18, .63))).setY(0).clampLength(.45, 2.85);
    Mind.serpentSide[chimera] = aim.x < -.12 ? -1 : 1;
  } else if (head === Ram) {
    noteCharge(Tactics, chimera);
    // Line the offset horns up with the committed lane during the tell.
    const aim = predictPrey(Tactics, chimera, player, .28, 1.55).sub(at), range = hypot(aim.x, aim.z), offset = Math.min(.90, range * .32);
    Mind.chargeYaw[chimera] = atan2(-aim.x, -aim.z) - Math.asin(offset / Math.max(range, .01));
    Mind.chargePace[chimera] = clamp((range - 2) / 6.2, .28, 1.65);
  }
  Mind.turnRate[chimera] = 0;
  if (head !== Lion) Mind.approachSpeed[chimera] = 0;
  Mind.lead[chimera] *= -1;
  if (head === Lion) {
    Mind.lionStartYaw[chimera] = Facing.yaw[chimera];
    const projected = predictPrey(Tactics, chimera, player, .70, 1.4);
    const reach = distance + clamp(hypot(projected.x - at.x, projected.z - at.z) - distance, -.9, .9);
    const flankSweep = distance < 4.35 && abs(sin(facing)) > .41;
    const sweep = reach > 2.85 && reach < 4.85 && (flankSweep || (reach < 4.55 && (attacksWith(Lion, "swipe") || Tactics.circlingSpeed[chimera] > 2.6)));
    Mind.move.set(chimera, sweep ? "sweep" : reach < 4.7 ? "swipe" : "bite");
    resetClaw(Claw, chimera);
    if (!attacksWith(Lion, "bite")) {
      const local = root.worldToLocal(player.clone());
      if (abs(local.x) > .20) Mind.lead[chimera] = Math.sign(local.x);
    }
    trackLion(0, player, 0);
    for (let k = chimera * 4; k < chimera * 4 + 4; k++) Legs.from.at(k).copy(Legs.planted.at(k));
  }
  Mind.bracedClaw[chimera] = Number(head === Lion && !attacksWith(Lion, "bite") && chimeraAge() < Mind.counterUntil[chimera]);
  if (Mind.bracedClaw[chimera]) Mind.counterUntil[chimera] = -Infinity;
  Mind.hit[chimera] = 0;
  begin("wind");
}
// Pivot over the supporting paws while gathering. The final plant fixes the
// attack lane even if the player reverses or dodges during release.
function trackLion(dt: number, player: Vector3, load: number) {
  const bite = attacksWith(Lion, "bite"), sweep = attacksWith(Lion, "sweep"), aim = Mind.lionAim.at(chimera);
  const profile = profileOf(), ground = Position.y[chimera], lead = Mind.lead[chimera], start = Mind.lionStartYaw[chimera];
  if (load < .80) {
    const timeToContact = (1 - load) * profile.wind + (bite ? .69 : .48) * profile.rush;
    aim.copy(predictPrey(Tactics, chimera, player, Math.min(.95, timeToContact), bite ? 2.3 : 1.65));
    aim.y = ground + 1.22 + clamp(player.y - ground, 0, .36);
  }
  const yaw = atan2(Position.x[chimera] - aim.x, Position.z[chimera] - aim.z) + (sweep ? .24 * lead : 0);
  const pivot = clamp(signedAngle(yaw - start), -1.08, 1.08), turn = clamp(10 * (start + pivot - Facing.yaw[chimera]), -2.65, 2.65);
  turnBy(turn * (1 - ease(load, .80, .94)) * dt);
  const local = placeRoot().worldToLocal(aim.clone()), forward = -local.z * chimeraSize;
  if (bite) {
    // At the descending bite the muzzle leads the root by about three
    // world units. Scale the push from the hind legs to cover the balance.
    Mind.lionTravel[chimera] = clamp((forward - 3.05) / 6.15, .06, 1.16);
    return;
  }
  const step = Mind.clawStep[chimera] = clamp((forward - 3.45) * 1.05 + .49, .04, 1.85);
  const remaining = forward / chimeraSize - step * ease(.48, 0, .72) / chimeraSize;
  // Place the wrist short of the target so the moving toes cross it.
  Mind.swipeReach[chimera] = clamp(remaining - .27, .46, 2.09);
  Mind.sweepReach[chimera] = clamp(hypot(local.x - .08 * lead, remaining - .73) - .22, .47, 1.49);
}
function wind(player: Vector3, dt: number) {
  const { wind: seconds, speed } = profileOf(), timer = Mind.timer[chimera], yaw = Facing.yaw[chimera], { legs } = parts();
  if (attacksWith(Ram) && timer < seconds * .68) {
    turnBy(signedAngle(Mind.chargeYaw[chimera] - yaw) * -Math.expm1(-7 * dt));
    return 0;
  }
  if (attacksWith(Lion) && timer < seconds) {
    const brake = Math.exp(-dt * 6.4);
    advanceBy(Mind.approachSpeed[chimera] * (1 - brake) / 6.4);
    const pace = Mind.approachSpeed[chimera] *= brake;
    trackLion(dt, player, timer / seconds);
    return pace;
  }
  if (timer < seconds) return 0;
  if (attacksWith(Lion, "sweep")) fx.chimeraPaw(worldOf(legs.find(leg => leg.rear && leg.side === Mind.lead[chimera])!.paw), "step", yaw, 5);
  if (attacksWith(Lion, "bite")) for (const { i, rear } of legs) {
    const k = chimera * 4 + i;
    Legs.from.at(k).copy(Legs.planted.at(k));
    Legs.landed[k] = 0;
    if (rear) fx.chimeraPaw(Legs.from.at(k), "push", yaw, speed * Mind.lionTravel[chimera]);
  }
  noteRelease(Tactics, chimera, attacksWith(Lion, "bite"));
  begin("rush");
  return 0;
}
function rush(dt: number) {
  const { rush: seconds, speed } = profileOf(), timer = Mind.timer[chimera], progress = Math.min(1, timer / seconds), bites = attacksWith(Lion, "bite");
  // Push off, carry through contact, then brake before the recovery pose.
  let pace = 0;
  if (attacksWith(Ram)) pace = speed * Mind.chargePace[chimera] * (.12 + 1.26 * ease(progress, 0, .32)) * (1 - .89 * ease(progress, .76, 1));
  else if (bites) pace = speed * (.36 + 1.32 * ease(progress, 0, .17)) * (1 - .86 * ease(progress, .63, 1)) * Mind.lionTravel[chimera];
  else if (attacksWith(Lion) && dt > 0)
    pace = Mind.clawStep[chimera] * (ease(progress, 0, .72) - ease(Math.max(0, (timer - dt) / seconds), 0, .72)) / dt;
  advanceBy(pace * dt);
  if (timer < seconds) return pace;
  if (hasHead(Mind.attackHead[chimera])) noteFinish(Tactics, chimera, Mind.hit[chimera] === 1);
  if (attacksWith(Lion, "sweep")) fx.chimeraPaw(worldOf(leadingPaw()), "step", Facing.yaw[chimera], 4);
  if (bites) for (const { i, paw, rear } of parts().legs)
    if (!rear && !Legs.landed[chimera * 4 + i]) fx.chimeraPaw(worldOf(paw), "land", Facing.yaw[chimera], speed * Mind.lionTravel[chimera]);
  catchLanding();
  begin("rest");
  return pace;
}
// Anchor the supporting feet at their real contact positions. One foot
// steps to widen the base; an injured foot unloads and returns later.
export function planBrace() {
  const { root, legs } = parts(), { direction: { x, z }, point, force: forces, injuredLeg, footworkAge } = ChimeraBlow, force = forces[chimera];
  const towardX = x[chimera], towardZ = z[chimera], struckX = point.x[chimera], duration = blowDuration(ChimeraBlow, chimera);
  footworkAge[chimera] = 0;
  const injured = legs[injuredLeg[chimera]], signX = Math.sign(towardX || -struckX), signZ = Math.sign(towardZ);
  const score = ({ rear, side, hip }: typeof injured) =>
    (rear === point.z[chimera] > 0 ? .7 : 0) + signX * side * abs(towardX) + signZ * Math.sign(hip.position.z) * abs(towardZ);
  const catching = legs.filter(leg => leg !== injured).reduce((a, b) => score(a) > score(b) ? a : b);
  for (const leg of legs) {
    const k = chimera * 4 + leg.i, { brace } = Legs, hurt = leg === injured, catches = leg === catching;
    // A recovering leg already has an IK target beneath its local flinch.
    // Capturing the kicked toe again would apply that displacement twice.
    const start = brace.on[k] && Mind.stagger[chimera] > 0 ? Legs.planted.at(k).clone() : worldOf(leg.paw), end = start.clone();
    end.y = .044 * chimeraSize;
    if (hurt || catches) {
      end.lerp(root.localToWorld(v(leg.hip.position.x, .044, leg.hip.position.z)), hurt ? .55 : .38);
      const offset = v(towardX, 0, towardZ).multiplyScalar((catches ? .37 : .16) * force);
      offset.x += leg.side * (catches ? .18 : .07);
      end.add(offset.applyQuaternion(root.quaternion));
    }
    putRow(brace, k, { start, end, begin: catches ? .075 : 0, finish: duration * (hurt ? .85 : catches ? .57 : .32),
      lift: hurt ? .38 * force : catches ? .21 * force : 0 });
    Legs.stepping[k] = 0;
  }
}

// ---- What its attacks hit
function roar(stoodStill: number) {
  const still = ChimeraEntrance.still[chimera], lion = parts().heads[Lion];
  if (still >= roarStart && stoodStill < roarStart) fx.chimeraRoar(worldOf(lion), lion.index);
  if (still < roarEnd) return;
  ChimeraEntrance.remove(chimera);
  Mind.timer[chimera] = .46;
}
const base = v(), tip = v(), chest = v(), near = v(), line = new Line3();
function landAttack(prey: Entity, progress: number) {
  const head = Mind.attackHead[chimera], player = Position.at(prey), { heads, jaws } = parts();
  if (Bounding.has(chimera) || !hasHead(head) || !isState("wind", "rush")) return;
  // The tick on which it begins to gather, or lets go.
  if (Mind.timer[chimera] === 0) fx.chimeraAttack(head === Ram ? "charge" : head === Serpent ? "fang" : Mind.move.of(chimera),
    isState("wind") ? "windup" : "release", worldOf(heads[head]), heads[head].index);
  if (Mind.hit[chimera]) return;
  if (head === Lion) {
    if (attacksWith(Lion, "bite")) {
      heads[Lion].localToWorld(base.set(0, -.13, -.43));
      jaws[Lion]!.localToWorld(tip.set(0, -.0892, -.3552));
    } else {
      leadingPaw().localToWorld(base.set(0, .035, -.085));
      leadingPaw().localToWorld(tip.set(0, -.01, -.31));
    }
    if (!advanceClaw(Claw, chimera, Mind.move.of(chimera), base, tip, player, progress)) return;
  } else {
    const at = heads[head].getWorldPosition(near), serpent = head === Serpent;
    if (serpent ? progress <= .35 || progress >= .80 : progress <= .20 || progress >= .89) return;
    if (hypot(player.x - at.x, player.z - at.z) >= (serpent ? .9 : 1.15) + .35 * (chimeraSize - 1) || abs(at.y - player.y - .9) >= 1.3) return;
  }
  Mind.hit[chimera] = 1;
  strikeWith(prey);
}
function strikeWith(f: Entity) {
  const yaw = Facing.yaw[chimera], from = attacksWith(Serpent) ? Mind.gazeYaw[chimera] : yaw;
  const direction = attacksWith(Lion) && !attacksWith(Lion, "bite") ? Claw.direction.at(chimera) : new Vector2(-sin(from), -cos(from));
  strikeHero(f, chimera, profileOf().damage * Mind.strength[chimera], Position.at(chimera), yaw, { strength: 1.15, direction, weight: heavyAttack() ?? bossStagger });
}
// The beast attacks one fighter at a time. The same jaws, horns and claws
// also catch a partner who stands in the way, once for each attack.
function catchPartner(f: Entity) {
  const trace = attackTrace();
  if (!trace) { Mind.partnerHit[chimera] = 0; return; }
  if (Mind.partnerHit[chimera]) return;
  const joint = chimeraRig().bones.joints[trace.joint];
  line.set(joint.localToWorld(trace.from), joint.localToWorld(trace.to));
  const at = Position.at(f);
  chest.copy(at).y += .9;
  line.closestPointToPoint(chest, true, near);
  if (hypot(near.x - at.x, near.z - at.z) > (attacksWith(Ram) ? .72 : .52) + .35 * (chimeraSize - 1) || abs(near.y - chest.y) > 1.25) return;
  Mind.partnerHit[chimera] = 1;
  strikeWith(f);
}
// The joint that it strikes with while that can hurt, and both ends of what
// strikes, in the space of that joint.
export interface Trace { kind: "charge" | "fang" | "bite" | "claw"; progress: number; joint: number; from: Vector3; to: Vector3 }
export function attackTrace(): Trace | undefined {
  const head = Mind.attackHead[chimera];
  if (!chimeraLives() || !isState("rush") || Bounding.has(chimera) || !hasHead(head)) return;
  const progress = Mind.timer[chimera] / profileOf().rush, { heads } = parts(), lead = Mind.lead[chimera];
  const trace = (kind: Trace["kind"], open: number, close: number, { index: joint }: typeof heads[number], from: Vector3, to: Vector3) =>
    progress >= open && progress <= close ? { kind, progress, joint, from, to } : undefined;
  if (head === Ram) return trace("charge", .075, .92, heads[Ram], v(-.45, .11, -.15), v(.45, .11, -.15));
  if (head === Serpent) return trace("fang", .14, .78, heads[Serpent], v(0, 0, -.05), v(0, -.025, -.32));
  if (attacksWith(Lion, "bite")) return trace("bite", .20, .82, heads[Lion], v(-.17, -.11, -.36), v(.17, -.14, -.47));
  return trace("claw", .12, .79, leadingPaw(), v(-lead * .09, .09, .015), v(lead * .10, -.01, -.33));
}

// ---- After the run
export const dragReach = () => hasHead(Lion) ? 2.52 : 2.18;
// Back away with the boot in the lion's jaws. If that head is already
// dead, hook the boot under the right forepaw and walk on three legs.
// This is a scene that plays after the run, on a game set aside for it.
export function haulChimera(dt: number, pace: number, reach: number, lift: number) {
  Mind.since[chimera] -= dt;
  Mind.state.set(chimera, "stalk");
  Mind.stagger[chimera] = Mind.turnRate[chimera] = 0;
  ChimeraEntrance.remove(chimera);
  ChimeraBlow.remove(chimera);
  poseChimera(dt, pace, 0, 0, undefined, reach, lift);
  settleHeads(dt);
  keepPose();
  const { heads, legs } = parts();
  return hasHead(Lion) ? heads[Lion].localToWorld(v(0, -.17, -.44)) : legs[1].paw.localToWorld(v(0, .015, -.14));
}
