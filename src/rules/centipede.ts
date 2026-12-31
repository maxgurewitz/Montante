import { Line3, MathUtils, type Triangle, Vector2, Vector3 } from "three";
import type { IchorEvent } from "../blood";
import { armOf, armPoints, CentipedeRig, centipedeSkeleton, hookPoint, pincerPoint, poseHead, poseRing, poseStump, poseTail, ringsOf, sideOf } from "../centipedeRig";
import { collarSkin } from "../centipedeSculpt";
import { blastContact, type Blast } from "../cinderBombs";
import clips from "../combat-foley.json";
import type { PawContact } from "../groundDirt";
import { bossStagger, heavyAttacks } from "../heavyAttack";
import type { Blow } from "../sever";
import type { Surface } from "../skin";
import { claimRows, Joints, placeJoints, type Joint } from "../skeleton";
import type { BladeVolume } from "../swordHitbox";
import { groundY } from "../world";
import { fixed, flag, group, missing, table, vec3 } from "./columns";
import { destroy, nth, Selection, without, type Entity } from "./ecs";
import { fx } from "./effects";
import { everyFighter, healthOf, isStanding, mateOf } from "./fighter";
import { bodyRadius } from "./footing";
import { drawBlood } from "./gifts";
import { blowIn, Hits, shove, Shoves, strikeHero, trianglesOf, type Wounder } from "./hits";
import { bossPrey } from "./hunt";
import { posed } from "./posing";
import { arena, BossStory, centipede, CentipedeEntrance, Crawler, crawlers, Facing, Health, Knocked, living, Lunging, Pack, PartOf,
  Position, Ring, rings, Run, type centipedeAttacks } from "./schema";
import { finishBossEncounter } from "./waves";
import { wood } from "./wood";

// The Contankerous Centipede: a pack of crawlers, each a run of rings.
//
//   formPack, chooseLunge     who hunts, who circles, who strikes
//   ageCrawlers, keepClear    timers, and room between the bodies
//   steerCrawlers             heads -> rings follow
//   driftDead                 the dead slide on
//   poseCrawlers, spacePack   columns -> Joints
//   landLunges                Joints -> HeroHits
//   woundCentipede            Hits, Shoves -> Health, arms, splits

const { sin, cos, PI, hypot, atan2 } = Math;
const { smoothstep: smooth, clamp, damp } = MathUtils;
const delta = (a: number, b: number) => atan2(sin(b - a), cos(b - a));
const bearing = (from: Vector3, to: Vector3) => atan2(to.x - from.x, to.z - from.z);
const flat = (a: Vector3, b: Vector3) => hypot(a.x - b.x, a.z - b.z);

export type CentipedeCue = Attack | "hiss" | "split" | "squeal" | "burst" | "childDeath" | "childBurst" | "dig" | "clack";
// What a blow met: a piece of skin, by its place in the skeleton, and the ring
// that carries it.
export interface CentipedeWound { ring: Entity; skin: number; blow: Blow; a: Triangle; b: Triangle; damage: number; strike?: number; source: Wounder }
// `bodies` counts the crawlers after the blow, and `over` ends the fight.
export interface CentipedeOutcome { severed: boolean; split: boolean; killed: boolean; bodies: number; over: boolean }
export interface CentipedeCues {
  centipedeSound(cue: CentipedeCue, at: Vector3): void;
  // The death cry goes on for as long as this is heard.
  centipedeCry(mouth: Vector3, elapsed: number): void;
  centipedeDirt(at: Vector3, kind: PawContact, yaw: number, pace: number): void;
  // A hand comes down, or a belly scrapes along.
  centipedeCrawl(at: Vector3, direction: Vector3, pace: number, scale: number, hand: boolean): void;
  // Of all the hands that came down, the one worth hearing.
  centipedeStep(at: Vector3, pace: number, scale: number): void;
  // `returns` says that a sanguine amethyst drinks from this spill.
  centipedeSpill(event: IchorEvent, at: Vector3, yaw: number, returns: boolean): void;
  // Shoulder, elbow, wrist and knuckles, where the arm was cut off.
  centipedeSevered(ring: Entity, side: number, joints: readonly Vector3[], size: number, blow: Blow): void;
  centipedeStruck(by: Entity, wound: CentipedeWound, outcome: CentipedeOutcome): void;
}

// ---- Fixed numbers
type Attack = typeof centipedeAttacks[number];
const minimumLength = 4, jointLimit = .59, elderSize = 1.14, originalHits = 8, childHits = 2;
// Each remaining fork costs two limbs and adds one child. The original
// head keeps its own health when a new branch is split from its body. Only
// that head is weaker in an early fight: the forks follow from the rings.
function vitality(length: number, original: boolean, strength = 1) {
  const forks = length / minimumLength - 1;
  return (2 + childHits) * forks + (original ? Math.round(originalHits * strength) : childHits);
}
// The death cry plays at its baked rate. Keep the same timeline when
// audio is muted, loading or unavailable, without waiting on a callback.
const deathJets = [3, 1, 2, 0], burstTime = clips.centipedeDeath[1], childBurstTime = clips.centipedeChildDeath[1];
const crawlSpeed = 1.2, headHitboxScale = 1.5, tailRange = 3, tailReach = 2.75, tailArc = 1.82;
const chargeDistance = 16.4, chargePeakSpeed = 20, chargeRamp = .7;
const chargeSteerRate = .38; // radians per second while the legs are gathering speed
const huntDuration = 10, chargeGrace = 3, stareDistance = 12.5, stareDuration = 2.12, jawContacts = [.53, .83, 1.57];
export const centipedeEntryDistance = stareDistance + 7.5;
export const lungeTempo = {
  // The eased acceleration and braking each average half the peak speed.
  charge: { windup: 1.22, thrust: 2 * chargeDistance / chargePeakSpeed, recover: 1.03 },
  pincers: { windup: .78, thrust: .27, recover: .81, repeatAfter: 2.25 },
  sting: { windup: .97, thrust: .24, recover: .97 },
  lash: { windup: 1.15, thrust: .42, recover: .88 },
};
// Integrate smoothstep velocity on each side of the peak. The legs build
// speed for most of the rush, then dig in over a shorter braking distance.
function chargeProgress(phase: number) {
  if (phase <= 0) return 0;
  if (phase >= 1) return 1;
  const braking = phase > chargeRamp, span = braking ? 1 - chargeRamp : chargeRamp;
  const t = (braking ? 1 - phase : phase) / span, travel = span * t * t * t * (2 - t);
  return braking ? 1 - travel : travel;
}

// ---- Who is there
// The head and the brood it leaves are told apart by their numbers.
const original = nth(crawlers, 0);
const everyCrawler = new Selection(Crawler), dead = new Selection(Crawler, without(Health));
const isOriginal = (e: Entity) => e === original;
const indexOf = (e: Entity) => e - crawlers.first;
const phaseOf = (e: Entity) => 2.39 * indexOf(e);
const damageScale = (e: Entity) => isOriginal(e) ? 1 : .5;
const ruptureAt = (e: Entity) => Crawler.soloDeath[e] ? childBurstTime : burstTime;
const frontOf = (e: Entity) => ringsOf(e)[0];
const backOf = (e: Entity) => ringsOf(e)[ringsOf(e).length - 1];
const lunges = (e: Entity, ...kinds: Attack[]) => Lunging.has(e) && (!kinds.length || kinds.includes(Lunging.kind.of(e)));
// While a blow can still reach it. The brood falls with the original.
export const centipedeLives = () => Pack.has(centipede) && Health.has(original);
export const centipedeIn = () => Pack.has(centipede);
// Dead, whether or not it has burst.
export const centipedeFallen = () => Pack.has(centipede) && !living.crawlers.count;
const burstPending = () => !Health.has(original) && Crawler.defeat[original] < burstTime;
export const centipedeMaximum = () => vitality(rings.size, true, Pack.strength[centipede]);
export const centipedeHealth = () => living.crawlers.list().reduce((sum, e) => sum + Health.left[e], 0);
export const walkingIn = () => CentipedeEntrance.has(centipede) && CentipedeEntrance.stare[centipede] === 0;

// ---- The skeleton
const rig = new CentipedeRig(Joints, claimRows(centipedeSkeleton.length)), { bones } = rig;
export const centipedeRig = rig;
// Everything on a crawler that can be struck, and the ring that carries it.
interface Part { surface: Surface; joint: Joint; ring: Entity; shell: boolean }
export function partsOf(e: Entity) {
  const found: Part[] = [], body = ringsOf(e), front = body[0], back = body[body.length - 1];
  const add = (joint: Joint, ring: Entity) => found.push({ surface: joint, joint, ring, shell: false });
  for (const ring of body) {
    const { shell, arms, stumps } = rig.ring(ring);
    // The first ring wears the socket of the neck.
    found.push({ surface: ring === front ? { skin: collarSkin(), matrixWorld: shell.matrixWorld } : shell, joint: shell, ring, shell: true });
    for (let arm = 0; arm < 2; arm++) {
      if (Ring.arms.present[armOf(ring, arm)]) for (const part of arms[arm]) add(part, ring);
      else add(stumps[arm], ring);
    }
  }
  for (const part of rig.head(e).all) add(part, front);
  for (const part of rig.tail(e).all) add(part, back);
  return found;
}

// What only this tick needs.
export const Crawling = table(group({
  // Away from the others, and out of their way.
  push: vec3(), correction: vec3(),
  // The mouth and both hooks before anything moved.
  mouth: vec3(), tips: fixed(vec3(), 2),
  // Dead, and still to burst when the tick began.
  falling: flag(),
}), crawlers.size, crawlers.first);

// ---- Coming in
// It looks along +Z, so `heading` points from it to its prey. `seconds` is how
// long the walk and the stare should take together. `strength` is the share of
// its full power that it has.
export function raiseCentipede(at: Vector3, heading: number, seconds?: number, strength = 1) {
  BossStory.burstAge[arena] = 0;
  Pack.add(centipede, { hunter: original, strength });
  CentipedeEntrance.add(centipede, { walkSeconds: seconds && seconds - stareDuration });
  Crawler.add(original, { scale: elderSize });
  Health.add(original, { left: centipedeMaximum(), most: centipedeMaximum() });
  PartOf.set(original, centipede);
  for (let i = 0; i < rings.size; i++) {
    const e = nth(rings, i), yaw = heading + .63 * sin(i * .51), from = i ? Position.at(e - 1) : at, step = i ? -.96 * elderSize : 0;
    Position.add(e, { x: from.x + step * sin(yaw), y: 0, z: from.z + step * cos(yaw) });
    Facing.add(e, { yaw });
    Ring.add(e, { prior: Position.at(e), phase: (i * .196) % 1, dragDistance: (i * .196) % 1 });
    PartOf.set(e, original);
  }
  Crawler.tailYaw[original] = Facing.yaw[backOf(original)] + PI;
  hideParts();
  poseCrawler(original, 0);
  showCentipede();
}
export function dismissCentipede() { if (Pack.has(centipede)) destroy(centipede); }
// Tell the screen how it stands now.
export function showCentipede() {
  if (!Pack.has(centipede)) return;
  placeJoints(bones);
  posed(centipede, bones);
}
// Put the skeleton back as the last tick left it, for whoever wants to look at
// it before the next one.
export function recallCentipede() {
  if (!Pack.has(centipede)) return;
  hideParts();
  for (const e of everyCrawler) poseCrawler(e, 0, undefined, true);
  showCentipede();
}
// Whoever is posed shows itself. A head that has not grown yet stays hidden,
// and so does a body that has burst.
const hideParts = () => { Joints.shown.fill(0, bones.first, bones.first + centipedeSkeleton.length); };

// ---- A tick
export const elderVictoryDelay = .5;
const burstSeconds = 1.4;
export function stepCentipede(dt: number) {
  if (!Pack.has(centipede)) return;
  if (burstPending()) fx.centipedeCry(Crawler.mouth.at(original), Crawler.defeat[original]);
  // Its brood hunts one fighter at a time. Either can be caught by a strike.
  const prey = bossPrey(living.crawlers.list().some(e => Lunging.has(e)), Position.at(frontOf(original)));
  const hunts = isStanding(prey) && living.crawlers.count > 0;
  Pack.time[centipede] += dt;
  palm.heard = false;
  for (const e of living.crawlers) {
    Crawling.mouth.at(e).copy(Crawler.mouth.at(e));
    for (let i = 0; i < 2; i++) Crawling.tips.at(e * 2 + i).copy(Crawler.tips.at(e * 2 + i));
  }
  if (hunts) {
    formPack(Position.at(prey), dt);
    chooseLunge(Position.at(prey));
  }
  ageCrawlers(dt);
  keepClear();
  if (hunts) steerCrawlers(Position.at(prey), dt);
  driftDead(dt);
  poseCrawlers(dt, hunts ? Position.at(prey) : undefined);
  if (hunts) spacePack();
  placeJoints(bones);
  rupture(dt);
  if (hunts) landLunges(prey, dt);
  clack();
  settleIn(hunts, dt);
  for (const f of everyFighter()) if (healthOf(f) > 0 && !Knocked.has(f) && centipedeBody.separate(Position.at(f))) wood.slide(Position.at(f), bodyRadius);
}
// It is all over once the last goo has flown.
export function buryCentipede(dt: number) {
  if (!centipedeFallen() || burstPending()) return;
  // Let the spray open up before the camera and fairy move to the reward.
  const waiting = BossStory.burstAge[arena] < elderVictoryDelay;
  BossStory.burstAge[arena] += dt;
  if (living.standing.count && waiting && BossStory.burstAge[arena] >= elderVictoryDelay) finishBossEncounter("centipede", Pack.deathAt.at(centipede));
  if (BossStory.burstAge[arena] > burstSeconds) dismissCentipede();
}
function settleIn(hunts: boolean, dt: number) {
  // Start the opening grace period once the head plants. A longer walk
  // mustn't spend the player's reaction time before the stare even begins.
  const planted = !walkingIn();
  if (CentipedeEntrance.has(centipede) && CentipedeEntrance.stare[centipede] >= stareDuration) CentipedeEntrance.remove(centipede);
  if (hunts && planted) Pack.chargeDelay[centipede] = Math.max(0, Pack.chargeDelay[centipede] - dt);
}

// ---- Deciding
function passHunt(overrun = 0) {
  // Birth order is stable even when the formation is re-sorted. Wrap
  // through the children, including the current one if it's the last.
  const all = everyCrawler.list(), from = indexOf(Pack.hunter[centipede]);
  let next = original;
  for (let i = 1; i <= all.length; i++) {
    const e = all[(from + i) % all.length];
    if (Health.has(e) && !isOriginal(e)) { next = e; break; }
  }
  Pack.hunter[centipede] = next;
  Pack.huntRemaining[centipede] = huntDuration + overrun;
  Pack.chargeDelay[centipede] = chargeGrace;
  Pack.chargeUsed[centipede] = 0;
}
// The living ones stand around their prey, and take turns at hunting it.
function formPack(prey: Vector3, dt: number) {
  const { formation } = Pack;
  if (Pack.regroup[centipede]) {
    Pack.regroup[centipede] = 0;
    const pack = [...living.crawlers.list()];
    for (const e of pack) Crawler.sector[e] = bearing(prey, Position.at(frontOf(e)));
    if (pack.length > 1) {
      // Preserve circular order and choose the rotation of the formation
      // that requires the least displacement from the current bearings.
      pack.sort((a, b) => Crawler.sector[a] - Crawler.sector[b]);
      const spacing = 2 * PI / pack.length, phase = pack.reduce((sum, e, i) => sum + Crawler.sector[e] - i * spacing, 0) / pack.length;
      for (const [i, e] of pack.entries()) Crawler.sector[e] = phase + i * spacing;
    }
    formation.clear(centipede);
    for (const e of pack) formation.add(centipede, e);
  }
  const pack = formation.list(centipede);
  if (pack.length < 2) return;
  for (const e of pack) Crawler.sector[e] += dt * .36;
  if (Pack.huntRemaining[centipede] <= 1e-8) {
    const outgoing = Pack.hunter[centipede];
    passHunt(Pack.huntRemaining[centipede]);
    // Give the next hunter room. Without a retreat, a head already in
    // biting range can keep defending against a stationary player.
    if (outgoing !== Pack.hunter[centipede] && flat(Position.at(frontOf(outgoing)), prey) < 8) Crawler.escape[outgoing] = 1;
  }
  Pack.huntRemaining[centipede] -= dt;
}
// The hunter gets first choice. Everyone else can only defend locally.
function chooseLunge(prey: Vector3) {
  if (CentipedeEntrance.has(centipede) || Pack.time[centipede] < Pack.nextAttack[centipede]) return;
  const all = everyCrawler.list(), hunter = Pack.hunter[centipede];
  for (let i = 0; i < all.length; i++) {
    const e = all[(indexOf(hunter) + i) % all.length];
    if (!Health.has(e) || Crawler.escape[e] > 0 || Crawler.cooldown[e] > 0 || Crawler.flinch[e] > 0 || Lunging.has(e)) continue;
    const canCharge = e === hunter && Pack.chargeDelay[centipede] <= 1e-8 &&
      (isOriginal(e) || (!Pack.chargeUsed[centipede] && !Pack.formation.list(centipede).some(other => lunges(other, "charge"))));
    const kind = suitableLunge(e, prey, canCharge);
    if (!kind) continue;
    beginLunge(e, kind, prey);
    break;
  }
}
export function suitableLunge(e: Entity, prey: Vector3, canCharge: boolean): Attack | undefined {
  const front = frontOf(e), back = backOf(e), scale = Crawler.scale[e], near = flat(prey, Position.at(front)) / scale, rear = flat(prey, Position.at(back)) / scale;
  const angle = Math.abs(delta(Facing.yaw[front], bearing(Position.at(front), prey)));
  const behind = Math.abs(delta(Facing.yaw[back] + PI, bearing(Position.at(back), prey)));
  if (Crawler.pincerRest[e] <= 1e-8 && near <= 3.98 && angle < .78) return "pincers";
  if (Crawler.biteRecovery[e] > 0) return;
  // Only guard the rump. Someone passing the tail can leave during
  // the windup, but lingering beside either hook invites a short sweep.
  if (rear <= tailRange && behind <= tailArc) return behind < .86 ? "sting" : "lash";
  if (canCharge && Crawler.chargeRest[e] <= 0 && near >= 5 && near * scale <= 14 && angle < .73) return "charge";
}
export function beginLunge(e: Entity, kind: Attack, prey: Vector3) {
  const back = backOf(e), forward = kind === "pincers" || kind === "charge";
  const lashSide = kind === "lash" ? Math.sign(delta(Facing.yaw[back] + PI, bearing(Position.at(back), prey))) : 0;
  Lunging.add(e, { kind, windup: lungeTempo[kind].windup, target: prey, lashSide });
  // Count from the windup so an interrupted bite cannot immediately restart.
  if (kind === "pincers") Crawler.pincerRest[e] = lungeTempo.pincers.repeatAfter / Pack.strength[centipede];
  if (kind === "charge") {
    Crawler.chargeRest[e] = 7;
    Pack.chargeUsed[centipede] = 1;
  }
  fx.centipedeSound("hiss", forward ? Crawler.mouth.at(e) : stingerOf(e));
  Pack.nextAttack[centipede] = Pack.time[centipede] +
    (1.52 - .068 * Math.max(0, Pack.formation.list(centipede).length - 1)) / Pack.strength[centipede];
}
// Halfway between both hooks.
const stinger = new Vector3();
const stingerOf = (e: Entity) => stinger.lerpVectors(Crawler.tips.at(e * 2), Crawler.tips.at(e * 2 + 1), .5);

function ageCrawlers(dt: number) {
  for (const e of living.crawlers) {
    Crawler.scale[e] = damp(Crawler.scale[e], .62 + .52 * Math.sqrt(ringsOf(e).length / rings.size), 3.8, dt);
    for (const clock of [Crawler.flinch, Crawler.cooldown, Crawler.pincerRest, Crawler.biteRecovery, Crawler.chargeRest]) clock[e] -= dt;
    if (Lunging.has(e)) Lunging.age[e] += dt;
    else Crawler.escape[e] -= dt;
  }
}

// ---- Room between the bodies
// Track the actual animated ends as well as the whole spine. The
// radii include the reach of the walking hands and a clear strip of dirt.
export function hullOf(e: Entity) {
  const hull = ringsOf(e).map(ring => ({ point: Position.at(ring), radius: 2.03 }));
  hull.push({ point: Crawler.skull.at(e), radius: 1.62 }, { point: Crawler.fork.at(e), radius: 1.66 });
  for (let i = 0; i < 2; i++) hull.push({ point: Crawler.tips.at(e * 2 + i), radius: .98 });
  return hull;
}
const away = new Vector3();
function keepClear() {
  const pack = living.crawlers.list(), hulls = pack.length > 1 ? pack.map(hullOf) : [];
  for (const e of pack) {
    const push = Crawling.push.at(e).set(0, 0, 0), front = Position.at(frontOf(e));
    for (const [i, hull] of hulls.entries()) if (pack[i] !== e) for (const { point, radius } of hull) {
      away.subVectors(front, point).setY(0);
      const depth = 2.65 * Crawler.scale[e] + radius * Crawler.scale[pack[i]] + 1.2 - away.length();
      if (depth > 0) push.addScaledVector(away.normalize(), 2.61 * depth);
    }
    push.clampLength(0, 4.2);
  }
}
function spacePack() {
  const pack = Pack.formation.list(centipede);
  if (pack.length < 2) return;
  const mobility = (e: Entity) => (Lunging.has(e) ? .14 : e === Pack.hunter[centipede] ? .45 : 1) / Math.sqrt(ringsOf(e).length);
  const hulls = pack.map(hullOf), { correction } = Crawling, grown = (e: Entity) => Math.min(Crawler.headAge[e], Crawler.tailAge[e]);
  for (const e of pack) correction.at(e).set(0, 0, 0);
  // Find the deepest conflict per pair. Move a whole crawler only
  // once per pass so a long parallel flank doesn't multiply the shove.
  for (let pass = 0; pass < 8; pass++) {
    let clear = true;
    for (let i = 0; i < pack.length; i++) for (let j = i + 1; j < pack.length; j++) {
      const a = pack[i], b = pack[j], ax = correction.x[a] - correction.x[b], az = correction.z[a] - correction.z[b];
      // Open the gap with the growing ends over the first few frames
      // instead of teleporting both halves when a cut lands.
      const margin = .42 + .58 * smooth(Math.min(grown(a), grown(b)), 0, .32);
      let depth = .001, x = 0, z = 0;
      for (const p of hulls[i]) for (const q of hulls[j]) {
        const dx = p.point.x - q.point.x + ax, dz = p.point.z - q.point.z + az;
        const gap = (p.radius * Crawler.scale[a] + q.radius * Crawler.scale[b]) * margin, d2 = dx * dx + dz * dz;
        if (d2 >= gap * gap) continue;
        const d = Math.sqrt(d2);
        if (gap - d <= depth) continue;
        depth = gap - d;
        x = d > 1e-5 ? dx / d : cos(Crawler.sector[a]);
        z = d > 1e-5 ? dz / d : -sin(Crawler.sector[a]);
      }
      if (depth <= .001) continue;
      clear = false;
      const weight = mobility(a), share = depth * weight / (weight + mobility(b));
      correction.x[a] += x * share;
      correction.z[a] += z * share;
      correction.x[b] -= x * (depth - share);
      correction.z[b] -= z * (depth - share);
    }
    if (clear) break;
  }
  for (const e of pack) {
    const moved = correction.at(e);
    if (!moved.lengthSq()) continue;
    // The planted palms stay in world space for the next step.
    for (const ring of ringsOf(e)) Position.at(ring).add(moved);
    Crawler.shift.at(e).add(moved);
    carry(e, moved);
  }
}
// Translate the articulated pose together, preserving joint lengths.
function carry(e: Entity, by: Vector3) {
  for (const { joint } of partsOf(e)) joint.position.add(by);
  for (const place of [Crawler.skull, Crawler.mouth, Crawler.fork]) place.at(e).add(by);
  for (let i = 0; i < 2; i++) Crawler.tips.at(e * 2 + i).add(by);
}

// ---- Moving
const waypoint = new Vector3(), aim = new Vector3();
function steerCrawlers(prey: Vector3, dt: number) { for (const e of living.crawlers) if (steer(e, prey, dt)) followSpine(e, dt); }
// Turn and move the front ring. False while the head has come to a stop and
// only its neck follows the prey.
function steer(e: Entity, prey: Vector3, dt: number) {
  const front = frontOf(e), origin = Position.at(front), scale = Crawler.scale[e], { time } = Pack, entering = CentipedeEntrance.has(centipede);
  const attack = Lunging.has(e) ? Lunging.kind.of(e) : undefined, age = Lunging.age[e], before = attack ? age / Lunging.windup[e] : 0;
  // Bites commit before release. A charge can still bend a little as
  // the head accelerates, then the spine commits to the final bearing.
  const bracing = attack === "lash" || attack === "sting", target = Lunging.target.at(e);
  if (attack && !bracing && before < .68) target.copy(prey);
  const steering = attack === "charge" && !Lunging.spent[e] && before >= .68 && age < Lunging.windup[e] + chargeRamp * lungeTempo.charge.thrust;
  if (steering) target.lerp(prey, -Math.expm1(-dt * 8));
  aim.copy(attack ? target : prey);
  const distance = flat(origin, aim), separation = distance / scale, desired = bearing(origin, aim), { walk, stare, turn: neck, walkSeconds } = CentipedeEntrance;
  if (entering) {
    // Bound the walk in case the player runs away or a tree blocks
    // the approach. Once planted, track with the neck and eyes.
    const limit = missing(walkSeconds[centipede]) ? 4 : walkSeconds[centipede];
    if (stare[centipede] > 0 || distance <= stareDistance || walk[centipede] >= limit) {
      Crawler.speed[e] = 0;
      stare[centipede] += dt;
      neck[centipede] = damp(neck[centipede], clamp(delta(Facing.yaw[front], desired), -.94, .94), 7, dt);
      return false;
    }
    walk[centipede] += dt;
  }
  const free = !attack && Crawler.flinch[e] <= 0, fleeing = free && Crawler.escape[e] > 0, circling = free && !fleeing && e !== Pack.hunter[centipede];
  const recovering = Math.max(Crawler.cooldown[e], Crawler.biteRecovery[e]) > .24;
  const retreat = free && !fleeing && !circling && recovering && separation < 3.75;
  const stalk = free && !fleeing && !circling && !recovering && separation < 4 && Pack.nextAttack[centipede] > time[centipede];
  const orbit = indexOf(e) % 2 ? 1 : -1, weave = .41 * sin(time[centipede] * 3.54 + phaseOf(e)) * smooth(separation, 3, 8);
  let yaw = desired + (free ? weave : 0);
  if (stalk) yaw += orbit * 1.46;
  if (retreat) yaw -= orbit * .39;
  let pace = retreat ? -3.85 : stalk ? 3.94 : 5.08 + 5.57 * smooth(separation, 4, 10);
  if (entering) {
    yaw = desired + .14 * sin(walk[centipede] * 3.6) * smooth(distance, stareDistance, stareDistance + 2.8);
    const stride = walkSeconds[centipede] > 0
      ? clamp((distance - stareDistance) / (crawlSpeed * Math.max(.2, walkSeconds[centipede] - walk[centipede])), .32, 2.75)
      : 2.75 * (.24 + .76 * smooth(distance, stareDistance, stareDistance + 1.7));
    pace = stride * smooth(walk[centipede], 0, .38);
  } else if (fleeing) {
    const back = desired + PI;
    yaw = back + clamp(delta(back, Crawler.sector[e]), -.94, .94);
    pace = 10.78;
  } else if (circling) {
    const azimuth = bearing(prey, origin), gap = delta(azimuth, Crawler.sector[e]);
    // Advance along the circumference instead of cutting across the player.
    const step = azimuth + clamp(gap, -.98, .98);
    const radius = 9.1 + .48 * Pack.formation.list(centipede).length + .5 * sin(time[centipede] * 1.68 + phaseOf(e));
    waypoint.set(prey.x + sin(step) * radius, 0, prey.z + cos(step) * radius);
    yaw = bearing(origin, waypoint);
    pace = clamp(flat(origin, waypoint) * 3.35, .47, 10.46);
    if (separation < 3.98 && Math.abs(delta(Facing.yaw[front], desired)) < 1.1) {
      yaw = desired;
      pace = -3.3;
    }
  } else if (free && Pack.chargeDelay[centipede] > 0 && separation >= 5) {
    // Ease into a stalking distance during the camera lead-in. Rushing
    // straight through this band would turn every opener into a bite.
    const standOff = everyCrawler.count === 1 ? stareDistance : 7.5;
    pace *= smooth(distance, standOff, standOff + 4.5);
  } else if (free && Crawler.pincerRest[e] > 0 && !recovering && separation < 5) {
    // Ease back into biting range without running over the player or
    // winding the long spine into a tight orbit during the extra wait.
    yaw = desired;
    pace = clamp((separation - 3.2) * 2.4, -3.85, 5.08);
  }
  let rate = free ? (fleeing ? 8.1 : circling ? 6.35 : 4.58) : (attack && !bracing && before < .76 ? 2.2 : 0);
  const turn = delta(Facing.yaw[front], yaw), body = ringsOf(e);
  if (steering) {
    const progress = (age - Lunging.windup[e]) / lungeTempo.charge.thrust;
    rate = chargeSteerRate * (1 - smooth(progress, .36, chargeRamp)) * (1 - smooth(Math.abs(turn), .55, .94));
  }
  // Let the far end finish the turn before winding any tighter. Otherwise
  // a pivot of the head drags the entire extended tail sideways at once.
  if (rate > 0 && body.length > 5) {
    let winding = 0;
    for (const ring of body) winding = Math.max(winding, (Facing.yaw[front] - Facing.yaw[ring]) * Math.sign(turn));
    rate *= 1 - .84 * smooth(winding, 2.05, PI);
    // After overshooting a charge, let the head turn into biting range
    // instead of orbiting faster than the long spine can turn.
    if (!fleeing && !circling && separation < 5 && Math.abs(turn) > .7) pace = Math.min(pace, .65 * rate * separation * scale);
  }
  const facing = Facing.yaw[front] += clamp(turn, -rate * dt, rate * dt), reverse = fleeing && Math.abs(turn) > 1.82;
  const speed = !free ? 0 : crawlSpeed * (reverse ? -4.8 : pace * (1 - .86 * smooth(Math.abs(turn), .4, 2.27)));
  Crawler.speed[e] = damp(Crawler.speed[e], speed, free ? 8.2 : 16, dt);
  let travel = Crawler.speed[e] * dt;
  if (attack === "charge") {
    // Brace, then launch along the current bearing. Integrate displacement
    // across frame boundaries so the rush has the same reach at low FPS.
    const { windup, thrust } = lungeTempo.charge;
    const surge = (t: number) => chargeDistance * chargeProgress((t - windup) / thrust) - .83 * smooth(t, .04, windup * .9);
    travel += surge(age) - surge(age - dt);
  }
  if (attack === "pincers") {
    const { windup, thrust } = lungeTempo.pincers;
    const lunge = (t: number) => smooth(t, windup, windup + thrust), pull = (t: number) => smooth(t, 0, windup * .85);
    travel += scale * (1.55 * (lunge(age) - lunge(age - dt)) - .32 * (pull(age) - pull(age - dt)));
  }
  const impulse = Crawler.impulse.at(e);
  origin.x += sin(facing) * travel;
  origin.z += cos(facing) * travel;
  origin.addScaledVector(impulse, dt);
  impulse.multiplyScalar(Math.exp(-5.6 * dt));
  if (free) origin.addScaledVector(Crawling.push.at(e), dt);
  if (fleeing) {
    // The newborn can be facing straight into the player. Scuttle
    // sideways while its long spine catches up with the turn.
    const crab = dt * crawlSpeed * 3.7 * smooth(Math.abs(turn), .88, 1.85);
    origin.x -= sin(desired) * crab;
    origin.z -= cos(desired) * crab;
  }
  return true;
}
// Draw the long body back with the pincers. Carry the rings along
// before applying the joint limits so they cannot buckle on reversal.
export function haulCrawler(e: Entity, dt: number, movement: Vector3, grip: number) {
  CentipedeEntrance.remove(centipede);
  Lunging.remove(e);
  Crawler.grip[e] = grip;
  if (grip) for (const ring of ringsOf(e)) if (ring !== frontOf(e)) Position.at(ring).add(movement);
  followSpine(e, dt);
}
function followSpine(e: Entity, dt: number) {
  const body = ringsOf(e), front = body[0], back = body[body.length - 1], scale = Crawler.scale[e], spacing = .96 * scale, { yaw } = Facing;
  // Keep all spine tangents within one moving half-plane. A joint limit
  // alone permits a complete loop. With a half-turn at most, the whole
  // chain progresses along a common axis, even during a flank lash.
  wood.slide(Position.at(front), .61 * scale);
  let low = yaw[front], high = yaw[front];
  for (let i = 1; i < body.length; i++) {
    const ring = body[i], lead = body[i - 1], pos = Position.at(ring), ahead = Position.at(lead);
    const min = Math.max(yaw[lead] - jointLimit, high - PI), max = Math.min(yaw[lead] + jointLimit, low + PI);
    const follow = () => {
      yaw[ring] = clamp(yaw[lead] + delta(yaw[lead], bearing(pos, ahead)), min, max);
      pos.set(ahead.x - spacing * sin(yaw[ring]), 0, ahead.z - spacing * cos(yaw[ring]));
    };
    follow();
    const { x, z } = pos;
    wood.slide(pos, .56 * scale);
    // Project the tree correction back onto the permitted arc.
    if (x !== pos.x || z !== pos.z) follow();
    low = Math.min(low, yaw[ring]);
    high = Math.max(high, yaw[ring]);
  }
  // The abdomen stays planted. Pivot the fork through a short arc
  // around the original target, never reaching up along the torso.
  const rest = yaw[back] + PI;
  let tailAim = rest;
  if (lunges(e, "lash", "sting")) {
    const from = Position.at(back), target = Lunging.target.at(e), side = Lunging.lashSide[e];
    const t = (Lunging.age[e] - Lunging.windup[e]) / lungeTempo[Lunging.kind.of(e)].thrust;
    const sweep = side * (.94 * smooth(t, .08, 1.1) - .54), offset = clamp(delta(rest, bearing(from, target)) + sweep, -tailArc, tailArc);
    const reach = clamp(flat(from, target) / scale, 1.05, tailReach) * scale;
    tailAim += offset;
    Crawler.stingTarget.at(e).set(from.x + sin(tailAim) * reach, groundY + (side ? 1.2 : .956) * scale, from.z + cos(tailAim) * reach);
  }
  Crawler.tailYaw[e] += clamp(delta(Crawler.tailYaw[e], tailAim) * (1 - Math.exp(-7 * dt)), -6.1 * dt, 6.1 * dt);
}
function driftDead(dt: number) {
  for (const e of dead) {
    const falling = Crawler.defeat[e] < ruptureAt(e);
    Crawling.falling[e] = Number(falling);
    if (!falling) continue;
    const impulse = Crawler.impulse.at(e);
    Crawler.defeat[e] += dt;
    for (const ring of ringsOf(e)) Position.at(ring).addScaledVector(impulse, dt);
    impulse.multiplyScalar(Math.exp(-4.5 * dt));
  }
}

// ---- The pose
// Of all the hands that come down in a tick, the one nearest the prey.
const palm = { at: new Vector3(), speed: 0, size: 1, heard: false }, prints = new Vector3(), still0 = new Vector3();
function poseCrawlers(dt: number, listener?: Vector3) {
  hideParts();
  for (const e of everyCrawler) if (Health.has(e) || Crawling.falling[e]) poseCrawler(e, dt, listener);
}
// Take a step, or stand still to show what the columns already say.
function poseCrawler(e: Entity, dt: number, listener?: Vector3, still = false) {
  const body = ringsOf(e), front = body[0], back = body[body.length - 1], shift = Crawler.shift.at(e), alive = Health.has(e);
  if (!still) shift.set(0, 0, 0);
  const time = Pack.time[centipede] + phaseOf(e), size = Crawler.scale[e], defeat = Crawler.defeat[e], entering = CentipedeEntrance.has(centipede);
  const stare = entering ? CentipedeEntrance.stare[centipede] : 0, tension = smooth(stare, 0, .36) * (1 - smooth(stare, 1.79, stareDuration));
  const attack = Lunging.has(e) ? Lunging.kind.of(e) : undefined, age = Lunging.age[e], windup = Lunging.windup[e];
  let phase = attack ? (age - windup) / lungeTempo[attack].thrust : -10;
  // Fit the brace and release to their own windows, so a longer rush
  // still starts and ends in the crawling pose.
  const lash = attack === "lash", charge = attack === "charge", bite = attack === "pincers" || charge;
  if (charge) {
    if (phase < 0) phase = 3.6 * (age / windup - 1);
    if (phase > 1) phase = 1 + 2.61 * (age - windup - lungeTempo.charge.thrust) / lungeTempo.charge.recover;
  }
  const load = smooth(phase, -3.6, -.07) * (1 - smooth(phase, 0, .88));
  const extension = charge ? chargeProgress(phase) : smooth(phase, 0, lash ? .55 : 1);
  const thrust = extension * (1 - smooth(phase, 1.29, lash ? 2.78 : 3.61)), fold = smooth(defeat, 0, .53);
  const seen = alive || defeat < ruptureAt(e);
  for (const [i, ring] of body.entries()) {
    const lift = charge ? -.073 * load * Math.exp(-i * .55) : bite ? load * .21 * Math.exp(-i * 1.35) : load * .19 * Math.exp(-(body.length - 1 - i));
    const foldAt = smooth(defeat - .034 * i, 0, .53), twist = foldAt * (1 - .88 * smooth(defeat, 1, 2));
    const ripple = tension ? tension * sin(stare * 7.3 - i * .88) : 0;
    const landed = poseRing(rig.ring(ring), ring, shift, { dt, size, time, lift: lift + .29 * sin(time * 17 - i) * twist, fold: foldAt, ripple, still, seen });
    const pace = Ring.pace[ring];
    if (still || !alive || !dt || pace < .35) continue;
    const direction = Ring.direction.at(ring);
    if (landed >= 0) {
      const { position } = rig.ring(ring).arms[landed][2];
      fx.centipedeCrawl(position, direction, pace, size, true);
      // All fragments share the same sound budget. Favor a hand near
      // the player over a whole row of simultaneous distant contacts.
      if (listener && Pack.time[centipede] >= Pack.nextClack[centipede] &&
          (!palm.heard || position.distanceToSquared(listener) < palm.at.distanceToSquared(listener))) {
        palm.at.copy(position);
        palm.heard = true;
        palm.speed = pace;
        palm.size = size;
      }
    }
    Ring.dragDistance[ring] += dt * pace;
    const plume = charge && phase >= 0 && phase < 1.15 && i < 3, spacing = plume ? .55 : 1.67 * size;
    if (Ring.dragDistance[ring] > spacing) {
      Ring.dragDistance[ring] %= spacing;
      fx.centipedeCrawl(prints.copy(Position.at(ring)), direction, pace, plume ? 1.65 * size : size, false);
    }
  }
  if (!still) {
    Crawler.headAge[e] += dt;
    Crawler.tailAge[e] += dt;
  }
  // A quick pair, a held gape, then one last snap. Keep the tips
  // together across the contact frame even at low rendering rates.
  let clench = 0;
  if (stare > 0) for (const contact of jawContacts) {
    const t = stare - contact;
    clench = Math.max(clench, smooth(t, -.095, 0) * (1 - smooth(t, .064, .21)));
  }
  const head = rig.head(e), tail = rig.tail(e), grip = Crawler.grip[e];
  for (const part of head.all) part.visible = seen;
  for (const part of tail.all) part.visible = seen;
  poseHead(head, e, front, rig.ring(front).shell, { time, size: isOriginal(e) ? elderSize : .925, load: bite ? load : 0, snap: charge ? .42 * thrust : bite ? thrust : 0,
    close: bite ? smooth(phase, .39, .964) * (1 - smooth(phase, 1.46, 2.76)) : 0, fold,
    display: grip ? { tension: grip, turn: 0, clench: grip } : tension ? { tension, turn: CentipedeEntrance.turn[centipede], clench } : undefined });
  if (listener && entering) {
    const { clicks } = CentipedeEntrance;
    if (clicks[centipede] < jawContacts.length && stare >= jawContacts[clicks[centipede]]) {
      clicks[centipede]++;
      fx.centipedeSound("clack", Crawler.mouth.at(e));
    }
  }
  poseTail(tail, e, body, still ? shift : still0, rig.ring(back).shell, { time, size, load: bite ? 0 : load, thrust: bite ? 0 : thrust, fold, lash: Lunging.has(e) ? Lunging.lashSide[e] : 0 });
  if (still && shift.lengthSq()) carry(e, shift);
}
function clack() {
  if (!palm.heard) return;
  fx.centipedeStep(palm.at, palm.speed, palm.size);
  Pack.nextClack[centipede] = Pack.time[centipede] + .088 - .048 * smooth(palm.speed, 1, 10) + .009 * sin(Pack.time[centipede] * 43);
}

// ---- What its lunges hit
const line = new Line3(), touch = new Vector3(), level = new Vector3(), bite = new Vector3(), point = new Vector3(), ground = new Vector3();
function closestContact(start: Vector3, end: Vector3, player: Vector3) {
  // A stopped head has no sweep. Projecting onto a zero-length line
  // would return NaN and let even a distant player pass the radius test.
  if (start.distanceToSquared(end) < 1e-12) return touch.copy(end);
  return line.set(start, end).closestPointToPoint(level.copy(player).setY(end.y), true, touch);
}
const hit = { joint: undefined as unknown as Joint, direction: new Vector2() };
// Has this lunge caught someone who stands here? Then `hit` says with what.
function catches(e: Entity, kind: Attack, player: Vector3) {
  const scale = Crawler.scale[e], phase = (Lunging.age[e] - Lunging.windup[e]) / lungeTempo[kind].thrust, front = frontOf(e), back = backOf(e);
  if (Lunging.spent[e]) return false;
  const head = rig.head(e), tail = rig.tail(e), outside = (at: Vector3) => at.y < player.y - .07 || at.y > player.y + 2.02;
  if (kind === "charge") {
    if (phase < 0 || phase > 1.03 || player.y > 1.23 * scale) return false;
    // A frame can span the entire player. Sweep the head, not the
    // following thirty rings, so a single rush can only launch once.
    if (flat(closestContact(Crawling.mouth.at(e), Crawler.mouth.at(e), player), player) > headHitboxScale * (.83 * scale + .24)) return false;
    hit.joint = head.skull;
    hit.direction.set(sin(Facing.yaw[front]), cos(Facing.yaw[front]));
    return true;
  }
  if (phase < (kind === "lash" ? .35 : .48) || phase > 1.25) return false;
  if (kind === "pincers") {
    pincerPoint(head.pincers[0].matrixWorld, 0, bite).lerp(pincerPoint(head.pincers[1].matrixWorld, 1, point), .5);
    const at = closestContact(Crawler.mouth.at(e), bite, player);
    if (flat(at, player) > headHitboxScale * (.69 * scale + .24) || outside(at)) return false;
    hit.joint = head.skull;
    hit.direction.set(player.x - Position.x[front], player.z - Position.z[front]).normalize();
    return true;
  }
  if (flat(Position.at(back), player) > tailRange * scale + .24) return false;
  // Each hook can sweep across the player between frames. The pair
  // shares a single hit, but the empty space between them cannot hit.
  for (let i = 0; i < 2; i++) {
    const before = Crawling.tips.at(e * 2 + i), now = hookPoint(tail.barbs[i].matrixWorld, point), at = closestContact(before, now, player);
    if (flat(at, player) > .56 * scale + .24 || outside(at)) continue;
    hit.joint = tail.barbs[i];
    if (kind === "lash") hit.direction.set(now.x - before.x, now.z - before.z).normalize();
    else hit.direction.set(player.x - Position.x[back], player.z - Position.z[back]).normalize();
    return true;
  }
  return false;
}
// Only one of the pack lands a blow in a tick. A strike that misses the hunted
// fighter can still catch their partner.
export function landLunges(prey: Entity, dt: number) {
  const mate = mateOf(prey), able = mate && isStanding(mate) ? [prey, mate] : [prey];
  let landed = false;
  for (const e of living.crawlers) {
    if (!Lunging.has(e)) continue;
    const kind = Lunging.kind.of(e), age = Lunging.age[e], windup = Lunging.windup[e], { thrust, recover } = lungeTempo[kind], front = frontOf(e);
    const passes = (moment: number) => age >= moment && age - dt < moment, forward = kind === "pincers" || kind === "charge", end = forward ? front : backOf(e);
    if (passes(windup)) {
      fx.centipedeSound(kind, forward ? Crawler.mouth.at(e) : stingerOf(e));
      fx.centipedeDirt(prints.copy(Position.at(end)), "push", Facing.yaw[end], kind === "charge" ? 10 : 3.5);
    }
    if (passes(windup + thrust)) {
      if (kind === "charge") {
        fx.centipedeDirt(prints.copy(Position.at(front)), "land", Facing.yaw[front], 9);
        fx.centipedeSound("dig", prints);
      } else if (kind === "sting") {
        ground.copy(stingerOf(e)).setY(groundY);
        fx.centipedeDirt(ground, "land", Crawler.tailYaw[e], 4);
        fx.centipedeSound("dig", ground);
      }
    }
    const caught = landed ? undefined : able.find(f => catches(e, kind, Position.at(f)));
    if (caught) {
      landed = true;
      Lunging.spent[e] = 1;
      const { position, rotation } = hit.joint, base = kind === "charge" ? 31 : kind === "pincers" ? 19 : 26;
      strikeHero(caught, e, base * damageScale(e) * Pack.strength[centipede], position, rotation.y, { strength: 1.12, direction: hit.direction,
        weight: kind === "charge" ? heavyAttacks.charge : kind === "pincers" ? bossStagger : heavyAttacks.acid });
    }
    if (age <= windup + thrust + recover) continue;
    // Preserve the usual retreat and wait before a different attack.
    // Chained bites use their own clock from the start of the windup.
    if (kind === "pincers") Crawler.biteRecovery[e] = 1.11 / Pack.strength[centipede];
    else Crawler.cooldown[e] = 1.11 / Pack.strength[centipede];
    Lunging.remove(e);
  }
}

// ---- What the fighters hit
export interface PartHit { who: Entity; joint: number; point: Vector3 }
const middle = new Vector3();
// Each crawler is struck once in a stroke, wherever the blade met it first. The
// mark is made here, so a sweep that is cut into steps counts as one.
export function cutCentipede(volume: BladeVolume, number: number, within: (p: Vector3) => boolean): PartHit[] {
  const hits: PartHit[] = [];
  if (!centipedeLives()) return hits;
  volume.bounds.getCenter(middle);
  for (const e of living.crawlers) {
    if (Crawler.lastSwing[e] === number) continue;
    // Overlapping shields can both touch a sweeping edge. Prefer the
    // shell centered under the blade, not the one nearest the head.
    let found: PartHit | undefined, best = Infinity;
    for (const { surface, joint, ring, shell } of partsOf(e)) {
      const score = (shell ? 0 : 100) + joint.position.distanceToSquared(middle);
      if (score >= best) continue;
      const contact = volume.skinContact(surface);
      if (!contact || !within(contact.point)) continue;
      best = score;
      found = { who: ring, joint: joint.index, point: contact.point };
    }
    if (!found) continue;
    Crawler.lastSwing[e] = number;
    hits.push(found);
  }
  return hits;
}
// Wounds the crawlers that a blast reached, and shakes those it only grazed.
export function blastCentipede(center: Vector3, size: Blast): PartHit[] {
  const hits: PartHit[] = [];
  if (centipedeLives()) for (const e of living.crawlers) {
    const parts = partsOf(e), found = blastContact(parts.map(part => part.surface), center, size);
    if (!found) continue;
    const { joint, ring } = parts[found.index];
    if (found.damaging) hits.push({ who: ring, joint: joint.index, point: found.point });
    else shove(e, "blast", { from: center });
  }
  return hits;
}
export function shakeCentipede(center: Vector3, previous: number, front: number, number: number) {
  if (centipedeLives()) for (const e of living.crawlers) {
    if (Crawler.lastSwing[e] === number) continue;
    const nearest = Math.min(...ringsOf(e).map(ring => flat(Position.at(ring), center))), d = Math.max(0, nearest - .65 * Crawler.scale[e]);
    if (d >= previous && d < front) shove(e, "wave", { from: center });
  }
}
// The closest part that a fighter could be meant to swing at.
export function centipedeAimPoint(from: Vector3, reach: number, inArc: (point: Vector3) => boolean) {
  let nearest = reach, found: Vector3 | undefined;
  const consider = (part: Vector3) => {
    const d = part.distanceTo(from);
    if (d < nearest && inArc(part)) { nearest = d; found = part; }
  };
  if (centipedeLives()) for (const e of living.crawlers) {
    consider(Crawler.skull.at(e));
    for (const ring of ringsOf(e)) consider(new Vector3(Position.x[ring], Ring.height[ring], Position.z[ring]));
    for (let i = 0; i < 2; i++) consider(Crawler.tips.at(e * 2 + i));
  }
  return found;
}
// The shells stand in the way of anyone who isn't above them.
const inTheWay = (pos: Vector3) => living.crawlers.list().flatMap(e => {
  const scale = Crawler.scale[e], radius = .24 + .624 * scale;
  return ringsOf(e).filter(ring => pos.y <= Ring.height[ring] + .4 * scale).map(ring => ({ ring, radius }));
});
export const centipedeBody = {
  firstImpact(pos: Vector3, dx: number, dz: number) {
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-12) return;
    let best: { normal: Vector2; fraction: number; radius: number } | undefined;
    for (const { ring, radius } of inTheWay(pos)) {
      const x = pos.x - Position.x[ring], z = pos.z - Position.z[ring], dot = dx * x + dz * z, d = dot * dot - l2 * (x * x + z * z - radius * radius);
      if (dot >= 0 || d < 0) continue;
      const fraction = Math.max(0, (-dot - Math.sqrt(d)) / l2);
      if (fraction > 1 || fraction >= (best?.fraction ?? Infinity)) continue;
      best = { normal: new Vector2(x + fraction * dx, z + fraction * dz).normalize(), fraction, radius };
    }
    return best;
  },
  separate(pos: Vector3) {
    let moved = false;
    for (const { ring, radius } of inTheWay(pos)) {
      const at = Position.at(ring), d = flat(pos, at);
      if (d >= radius) continue;
      const yaw = d < .0001 ? Facing.yaw[ring] + PI / 2 : bearing(at, pos);
      pos.x = at.x + radius * sin(yaw);
      pos.z = at.z + radius * cos(yaw);
      moved = true;
    }
    return moved;
  },
};

// ---- What that did to it
export function woundCentipede() {
  if (!Pack.has(centipede)) return;
  const { count, who } = Hits;
  for (let i = 0; i < count[0]; i++) if (Ring.has(who[i])) wound(who[i], i);
  for (let i = 0; i < Shoves.count[0]; i++) {
    const e = Shoves.who[i];
    if (Crawler.has(e) && Health.has(e)) stagger(e, Shoves.from.at(i));
  }
}
function wound(ring: Entity, i: number) {
  let body = PartOf.to[ring];
  if (!Health.has(body)) return;
  const by = Hits.by[i], source = Hits.source.of(i), damage = Hits.damage[i], blow = blowIn(Hits, i), skin = Hits.joint[i], [a, b] = trianglesOf(i);
  // A player who closes and hits first starts combat immediately.
  CentipedeEntrance.remove(centipede);
  Ring.recoil[ring] = 1;
  // It creeps on under the teeth of a hound.
  if (source !== "bite") Crawler.impulse.at(body).addScaledVector(blow.travel, Math.min(6, 2 + damage)).y = 0;
  // Count each slam strike against the limb budget. If a division
  // happens mid-blow, only the half containing the struck ring takes
  // the remaining cuts. Both halves inherit the same swing ID.
  const cuts = source === "slam" || source === "shot" ? damage : 1;
  let severed = false, split = false;
  for (let k = 0; k < cuts && Health.left[body] > 0; k++) {
    const minimal = ringsOf(body).length === minimumLength;
    Health.left[body] = Math.max(0, Health.left[body] - (source === "blast" && minimal && isOriginal(body) ? 2 : 1));
    if (sever(body, ring, skin, blow)) {
      Crawler.legLosses[body]++;
      severed = true;
    }
    if (!minimal && Crawler.legLosses[body] === 2) {
      if (!split) fx.centipedeSound("squeal", blow.point);
      const child = divide(body, by);
      if (PartOf.to[ring] === child) body = child;
      split = true;
    }
  }
  const killed = Health.left[body] === 0;
  if (killed) fall(body, ring);
  else if (!split) {
    fx.centipedeSound("squeal", blow.point);
    if (source === "sword") { if (!Lunging.has(body)) Crawler.flinch[body] = .21; }
    else if (source !== "bite") stagger(body, blow.point);
  }
  const over = !living.crawlers.count;
  if (killed) drawBlood(by);
  if (over) Run.kills[arena]++;
  // A blast has no stroke number to shield a body from the next one.
  fx.centipedeStruck(by, { ring, skin, blow, a, b, damage, strike: Hits.strike[i], source }, { severed, split, killed, bodies: everyCrawler.count, over });
  if (source !== "bite") fx.shake(by, split || killed ? .16 : .069);
}
// Take the arm that was struck, or the nearest one that is left.
function sever(body: Entity, ring: Entity, skin: number, blow: Blow) {
  const { present } = Ring.arms, armed = (e: Entity) => present[armOf(e, 0)] || present[armOf(e, 1)], from = Position.at(ring);
  let limb = armed(ring) ? ring : 0;
  if (!limb) for (const other of ringsOf(body))
    if (armed(other) && (!limb || Position.at(other).distanceToSquared(from) < Position.at(limb).distanceToSquared(from))) limb = other;
  if (!limb) return false;
  const { shell, arms, stumps } = rig.ring(limb), yaw = Facing.yaw[limb], struck = bones.joints[skin];
  const side = (blow.point.x - Position.x[limb]) * cos(yaw) - (blow.point.z - Position.z[limb]) * sin(yaw), nearer = side >= 0 ? 0 : 1;
  const hitArm = arms.findIndex((parts, k) => present[armOf(limb, k)] && parts.includes(struck));
  const arm = hitArm >= 0 ? hitArm : present[armOf(limb, nearer)] ? nearer : 1 - nearer;
  present[armOf(limb, arm)] = 0;
  for (const part of arms[arm]) part.visible = false;
  stumps[arm].visible = true;
  poseStump(stumps[arm], shell, sideOf(arm));
  fx.centipedeSevered(limb, sideOf(arm), armPoints(arms[arm]), shell.scale.x, blow);
  return true;
}
// Every division spills as much blood as a kill does.
function divide(body: Entity, by: Entity) {
  const all = ringsOf(body), seam = all.length / 2, left = rig.ring(all[seam - 1]).shell, right = rig.ring(all[seam]).shell, hits = vitality(seam, false);
  drawBlood(by);
  fx.centipedeSpill("split", point.lerpVectors(left.position, right.position, .5), Facing.yaw[all[seam]], true);
  const child = nth(crawlers, everyCrawler.count);
  // The tail leaves with the rings it grew on. Each half grows the end it
  // has lost.
  Crawler.add(child, { scale: Crawler.scale[body], lastSwing: Crawler.lastSwing[body], headAge: 0, tail: Crawler.tail[body],
    tailAge: Crawler.tailAge[body], tailYaw: Crawler.tailYaw[body] });
  Health.add(child, { left: hits, most: hits });
  PartOf.set(child, centipede);
  for (const ring of all.slice(seam)) PartOf.set(ring, child);
  Crawler.tail[body] = indexOf(child);
  Crawler.tailAge[body] = 0;
  Health.left[body] -= hits;
  Crawler.legLosses[body] = 0;
  const side = indexOf(child) % 2 === 1 ? 1 : -1, front = frontOf(child), yaw = Facing.yaw[front], thrown = Crawler.impulse.at(child);
  Crawler.tailYaw[body] = Facing.yaw[backOf(body)] + PI + .66 * side;
  Facing.yaw[front] += .67 * side;
  thrown.set(cos(yaw) * side * 3.8 - sin(yaw) * 3, 0, -sin(yaw) * side * 3.8 - cos(yaw) * 3);
  Crawler.impulse.at(body).addScaledVector(thrown, -.57);
  Crawler.flinch[body] = .18;
  Crawler.flinch[child] = .24;
  Crawler.escape[body] = 1.16;
  Crawler.escape[child] = 1.32;
  Crawler.cooldown[body] = 1.53;
  Crawler.cooldown[child] = 1.74;
  Lunging.remove(body);
  if (isOriginal(Pack.hunter[centipede])) passHunt();
  Pack.regroup[centipede] = 1;
  poseCrawler(body, 0);
  poseCrawler(child, 0);
  fx.centipedeSound("split", prints.copy(Position.at(front)));
  return child;
}
function stagger(e: Entity, from: Vector3) {
  Lunging.remove(e);
  Crawler.cooldown[e] = .78;
  Crawler.flinch[e] = .53;
  Crawler.impulse.at(e).subVectors(Position.at(frontOf(e)), from).setY(0).normalize().multiplyScalar(4);
}
function fall(body: Entity, ring: Entity) {
  Pack.regroup[centipede] = 1;
  Pack.deathAt.at(centipede).copy(Position.at(ring));
  collapse(body, !isOriginal(body));
  if (isOriginal(body)) {
    // The brood falls with its source, even if it hasn't finished
    // splitting. Only the original awards the victory and reward.
    Pack.formation.clear(centipede);
    Pack.hunter[centipede] = body;
    for (const child of living.crawlers) collapse(child, false);
    return;
  }
  fx.centipedeSound("childDeath", Crawler.mouth.at(body));
  if (body === Pack.hunter[centipede]) passHunt();
}
function collapse(e: Entity, alone: boolean) {
  Health.remove(e);
  Lunging.remove(e);
  Crawler.soloDeath[e] = Number(alone);
}

// ---- Bursting
function rupture(dt: number) {
  for (const e of dead) {
    const defeat = Crawler.defeat[e], alone = Crawler.soloDeath[e] === 1, body = ringsOf(e), passes = (moment: number) => defeat - dt < moment && defeat >= moment;
    if (!Crawling.falling[e]) continue;
    const jet = (ring: Entity, turn: number) => fx.centipedeSpill("jet", rig.ring(ring).shell.position, Facing.yaw[ring] + turn, false);
    if (isOriginal(e)) for (const [i, index] of deathJets.entries())
      if (passes(burstTime * (.05 + .26 * i))) jet(body[index], (i % 2 ? 1 : -1) * 1.23);
    if (alone && passes(.14)) jet(body[2], 1.23);
    if (defeat < ruptureAt(e)) continue;
    // A surviving child may still have a long, curved body. Distribute
    // goo down its spine, but give the whole brood a single blast sound.
    const event = isOriginal(e) ? "burst" : alone ? "death" : "broodBurst";
    for (let i = 0; i < body.length; i += minimumLength) {
      const center = point.lerpVectors(rig.ring(body[i + 1]).shell.position, rig.ring(body[i + 2]).shell.position, .5);
      // Direct kills already return blood from the killing blow. A child
      // that falls with the original returns it from just its first burst.
      const returns = event === "broodBurst" && i === 0;
      if (returns) drawBlood();
      fx.centipedeSpill(event, center, Facing.yaw[body[i + 1]], returns);
      if (isOriginal(e)) fx.centipedeSound("burst", center);
      else if (alone) fx.centipedeSound("childBurst", center);
    }
  }
}
