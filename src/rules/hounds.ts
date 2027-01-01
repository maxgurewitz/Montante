import { Plane, Triangle, Vector2, Vector3 } from "three";
import { bestiary, kin, greatbow, jackalForm, monkeyForm, vultureForm } from "../bestiary";
import { chimeraSize } from "../chimeraRig";
import { blastContact } from "../cinderBombs";
import { liftOpening, liftRadius, liftSelectable } from "../keeperVisit";
import type { Blow } from "../sever";
import { bodyOf, isPosed, poseEnemy } from "./bodies";
import { blastCentipede } from "./centipede";
import { chimeraLives } from "./chimera";
import { blastChimera } from "./chimeraWounds";
import { blastCyclops, cyclopsLives, cyclopsWaking } from "./cyclops";
import type { Entity } from "./ecs";
import { fx } from "./effects";
import { grizzlyLives } from "./grizzly";
import { blastGrizzly } from "./grizzlyWounds";
import { everyFighter, isOffBalance, isStanding, liftOf, nextStrike } from "./fighter";
import { face as turnFighter, heading, livingBossBody, turnTo } from "./footing";
import { sharingGifts } from "./gifts";
import { strike } from "./hits";
import { inView } from "./hunting";
import { viewOf } from "./input";
import { arena, BombCast, CentipedeEntrance, centipede, chimera, ChimeraEntrance, Crawler, cyclops, Downed, Drawing, Enemy, Facing, Gait, GiftWalk, grizzly, GrizzlyEntrance, Health, Held, Hound, Leaping, Lift, living, openLifts, PartOf,
  Position, Run, Runner, seatOf, Staggered, Swinging, Whirling, Wounded } from "./schema";
import { now } from "./time";
import { wood } from "./wood";

// The hound that comes with the dog collar. It keeps to its fighter's heel,
// and every so often it leaps at whatever is close to them.
//
// It has no Health and isn't among the living, so nothing hunts it and no blow
// can find it. Its bites count as its fighter's own.

export interface HoundCues {
  // It has picked somebody to go for.
  houndBarks(who: Entity, at: Vector3): void;
  // Its jaws shut on something.
  houndBites(who: Entity, at: Vector3): void;
  houndLands(who: Entity, at: Vector3, speed: number): void;
}

export const houndStats = {
  damage: 1,
  // From one bite to the next, and until it tries again after a miss.
  biteSeconds: 5, missSeconds: .8,
  // How close to the fighter somebody has to be, and how far off it leaps.
  // Whoever strikes from afar it goes to meet, as far off as a greatbow shoots.
  guard: 9, outpost: greatbow.range, leapFrom: 2.2,
  leapSeconds: .62, jawsAt: .34, leapHeight: .60,
  speed: 9.2,
} as const;
const { damage, biteSeconds, missSeconds, guard, outpost, leapFrom, leapSeconds, jawsAt, leapHeight } = houndStats;
const girth = .22, nose = .74, jawHeight = .60;
// It sets off this long before it can bite again.
const eager = .9;
// Called from out of sight, it runs in. Farther than this, it finds its own way round.
const calledFrom = 9.5, lost = 24;

export function callHound(f: Entity) {
  if (Hound.has(f)) { Hound.state.set(f, "heel"); return; }
  Hound.add(f, { yaw: viewOf(seatOf(f)).yaw });
  comeFromBehind(f);
}
// Somebody holds up its collar. It trots in, sits down in front of them and
// lets them put it on.
export function fetchHound(f: Entity) {
  if (!Hound.has(f)) {
    callHound(f);
    fx.houndBarks(f, Hound.at.at(f));
  }
  Hound.state.set(f, "come");
  Hound.age[f] = Hound.waited[f] = 0;
}
const sits = .45, tooLong = 7;
export const houndWaits = (f: Entity) => Hound.has(f) && Hound.waited[f] >= sits;
// Beside the cloth, to the left of whoever stands there.
export function collarSpot(f: Entity, out: Vector3) {
  const yaw = Lift.yaw[liftOf(f)], c = Math.cos(yaw), s = Math.sin(yaw), x = -1.12, z = .26;
  return out.copy(GiftWalk.stand.at(f)).setY(0).add(aside.set(x * c + z * s, 0, z * c - x * s));
}
const aside = new Vector3(), seat = new Vector3();
function come(f: Entity, dt: number) {
  if (!GiftWalk.has(f) || !Lift.has(liftOf(f))) { Hound.state.set(f, "leave"); Hound.age[f] = 0; return; }
  const at = Hound.at.at(f), master = Position.at(f), distance = Math.hypot(collarSpot(f, seat).x - at.x, seat.z - at.z);
  Hound.age[f] += dt;
  // Something keeps it from getting there. Nobody waits forever.
  if (distance > .1 && Hound.age[f] > tooLong) at.copy(seat);
  if (distance > .1 && !Hound.waited[f]) { run(f, seat.x, seat.z, distance > 5 ? 6.2 : 3.4, dt); return; }
  Hound.velocity.at(f).multiplyScalar(Math.exp(-dt * 12));
  const toward = heading(master.x - at.x, master.z - at.z);
  steer(f, toward, dt);
  if (Math.abs(turnTo(Hound.yaw[f], toward)) < .12) Hound.waited[f] += dt;
}
// They turned away with the collar still in their hand.
function leave(f: Entity, dt: number) {
  const at = Hound.at.at(f), master = Position.at(f), dx = at.x - master.x, dz = at.z - master.z, distance = Math.hypot(dx, dz) || 1;
  if (distance > calledFrom + 2 || (Hound.age[f] += dt) > tooLong) { Hound.remove(f); return; }
  run(f, at.x + dx / distance * 4, at.z + dz / distance * 4, 5, dt);
}

// From behind the camera, wherever that is.
function comeFromBehind(f: Entity) {
  const { yaw } = viewOf(seatOf(f)), at = Hound.at.at(f).copy(Position.at(f)).setY(0);
  at.x += calledFrom * Math.sin(yaw);
  at.z += calledFrom * Math.cos(yaw);
  wood.slide(at, girth);
  Hound.velocity.at(f).set(0, 0);
  Hound.state.set(f, "heel");
}

export function stepHounds(dt: number) {
  for (const f of everyFighter()) {
    if (!Hound.has(f)) continue;
    const at = Hound.at.at(f), master = Position.at(f);
    switch (Hound.state.of(f)) {
      case "leap": leap(f, dt); continue;
      case "come": come(f, dt); continue;
      case "leave": leave(f, dt); continue;
    }
    if (Math.hypot(at.x - master.x, at.z - master.z) > lost) comeFromBehind(f);
    const prey = mayBite(f) && now >= Hound.readyAt[f] - eager ? choosePrey(f) : 0;
    Hound.idle[f] = !prey && isIdle(f) && isPeaceful(f) ? Hound.idle[f] + dt : 0;
    if (Hound.idle[f] > (offered(f) ? petting.choosing : petting.after)) pet(f, dt);
    else if (!prey) { Hound.state.set(f, "heel"); heel(f, dt); }
    else hunt(f, prey, dt);
  }
}
// The run is over. One stays with a fighter who is left where they fell. Where
// a pack drags them off, `along` which way, it goes after them, close behind
// their head, and when they are `gone` out of the picture so is it.
const behindThem = 1.75, besideThem = .28;
export function mournHounds(dt: number, taken?: Entity, along?: Vector3, gone = false) {
  for (const f of everyFighter()) {
    if (!Hound.has(f)) continue;
    if (Hound.state.of(f) === "leap") { leap(f, dt); continue; }
    Hound.state.set(f, "heel");
    if (f === taken && along) trail(f, along, gone, dt); else heel(f, dt);
  }
}
function trail(f: Entity, { x, z }: Vector3, gone: boolean, dt: number) {
  const at = Hound.at.at(f), master = Position.at(f), dx = at.x - master.x, dz = at.z - master.z;
  if (gone) { run(f, at.x + x * 4, at.z + z * 4, 6.4, dt); return; }
  const ahead = dx * x + dz * z, side = dx * z - dz * x < 0 ? -1 : 1;
  // Whoever has them by the boot is at the other end. It goes round, not over them.
  const round = ahead > -.9, back = round ? 1.25 : behindThem, out = side * (round ? 1.35 : besideThem);
  const toX = master.x - x * back + z * out, toZ = master.z - z * back - x * out, distance = Math.hypot(toX - at.x, toZ - at.z);
  if (round || distance > (Hound.velocity.at(f).length() > .4 ? .2 : .55)) { run(f, toX, toZ, Math.min(houndStats.speed, 1.5 + 3.4 * distance), dt); return; }
  Hound.velocity.at(f).multiplyScalar(Math.exp(-dt * 9));
  coast(f, dt);
  steer(f, heading(-dx, -dz), dt);
}
// It stands guard over a fallen fighter, but starts nothing for one who is away,
// and leaves a pack in peace that only waits for the keeper to go.
const mayBite = (f: Entity) => Run.stage.of(arena) === "playing" && !sharingGifts() && (isStanding(f) || Downed.has(f));

// ---- Whom it goes for
const spot = new Vector3();
// Where somebody stands and how wide they are. False for those it leaves alone.
let width = 0;
function find(e: Entity, from: Vector3) {
  if (Enemy.has(e)) {
    // A blade that is already through them will finish it.
    if (!Health.has(e) || Wounded.has(e)) return false;
    spot.copy(Position.at(e));
    width = .42 * bestiary[Enemy.form[e]].size;
    return true;
  }
  // Nobody disturbs a boss that is still making its entrance.
  if (e === chimera) {
    if (!chimeraLives() || ChimeraEntrance.has(chimera)) return false;
    spot.copy(Position.at(chimera));
    width = 1.15 * chimeraSize;
    return true;
  }
  if (e === cyclops) {
    // It can't reach him in the air.
    if (!cyclopsLives() || cyclopsWaking() || Position.y[cyclops] > 0) return false;
    spot.copy(Position.at(cyclops));
    width = 1.35;
    return true;
  }
  if (e === grizzly) {
    if (!grizzlyLives() || GrizzlyEntrance.has(grizzly)) return false;
    spot.copy(Position.at(grizzly));
    width = 2.4;
    return true;
  }
  if (!Crawler.has(e) || !Health.has(e) || CentipedeEntrance.has(centipede)) return false;
  let least = Infinity;
  for (const ring of PartOf.from(e)) {
    const distance = Position.at(ring).distanceToSquared(from);
    if (distance < least) { least = distance; spot.copy(Position.at(ring)); }
  }
  width = .5 * Crawler.scale[e];
  return least < Infinity;
}
// Those who strike from afar, the most pressing first. Of the rest, it goes for
// whoever is hurt already.
const pests = [vultureForm, jackalForm, monkeyForm];
const isHurt = (e: Entity) => Health.has(e) && Health.left[e] < Health.most[e];
const rankOf = (e: Entity) => {
  const rank = Enemy.has(e) ? pests.indexOf(kin[Enemy.form[e]]) : -1;
  return rank >= 0 ? rank : pests.length + (isHurt(e) ? 0 : 1);
};
// The most pressing of those near its fighter, and of those the closest to it.
function choosePrey(f: Entity): Entity {
  const at = Hound.at.at(f), master = Position.at(f);
  let chosen = 0, least = Infinity, first = Infinity;
  const consider = (e: Entity) => {
    const rank = rankOf(e);
    if (rank > first || !find(e, at) || Math.hypot(spot.x - master.x, spot.z - master.z) - width > (rank < pests.length ? outpost : guard)) return;
    const distance = Math.hypot(spot.x - at.x, spot.z - at.z) - width;
    if (rank < first || distance < least) { first = rank; least = distance; chosen = e; }
  };
  for (const e of living.enemies) consider(e);
  consider(chimera);
  consider(cyclops);
  consider(grizzly);
  for (const e of living.crawlers) consider(e);
  return chosen;
}

// ---- How it moves
const wish = new Vector2();
// Run toward a point, round whatever trunk is in the way.
function run(f: Entity, x: number, z: number, pace: number, dt: number) {
  const at = Hound.at.at(f), velocity = Hound.velocity.at(f);
  wish.set(x - at.x, z - at.z);
  const distance = wish.length();
  if (distance > .001) wish.divideScalar(distance);
  const trunk = distance > .3 && wood.firstImpact(at, wish.x * Math.min(1.6, distance), wish.y * Math.min(1.6, distance), girth + .08);
  if (trunk) {
    const { normal } = trunk, side = -wish.x * normal.y + wish.y * normal.x < 0 ? -1 : 1;
    wish.set(-normal.y * side, normal.x * side).addScaledVector(normal, .25).normalize();
  }
  // It goes where its nose points, so first it has to come about.
  const yaw = heading(wish.x, wish.y), along = Math.max(0, Math.cos(turnTo(Hound.yaw[f], yaw))) ** 1.5;
  steer(f, yaw, dt);
  wish.set(-Math.sin(Hound.yaw[f]), -Math.cos(Hound.yaw[f])).multiplyScalar(Math.min(pace, distance * 5) * along);
  velocity.lerp(wish, -Math.expm1(-dt * 7));
  coast(f, dt);
}
const opening = new Vector3();
function coast(f: Entity, dt: number) {
  const at = Hound.at.at(f), velocity = Hound.velocity.at(f);
  at.x += velocity.x * dt;
  at.z += velocity.y * dt;
  wood.slide(at, girth);
  livingBossBody()?.separate(at);
  // The keeper's shaft is open.
  for (const e of openLifts) {
    liftOpening(Lift, e, opening);
    const dx = at.x - opening.x, dz = at.z - opening.z, distance = Math.hypot(dx, dz), clear = liftRadius + .5;
    if (distance >= clear || distance < .001) continue;
    at.x = opening.x + dx / distance * clear;
    at.z = opening.z + dz / distance * clear;
  }
}
// It takes a few steps to turn about, and fewer to bear off at a run.
function steer(f: Entity, yaw: number, dt: number) {
  const most = Math.min(8, 4.6 + .7 * Hound.velocity.at(f).length()), wanted = Math.max(-most, Math.min(most, 8 * turnTo(Hound.yaw[f], yaw)));
  Hound.turn[f] += Math.max(-70 * dt, Math.min(70 * dt, wanted - Hound.turn[f]));
  Hound.yaw[f] += Hound.turn[f] * dt;
}
// In the air it only has to bring its jaws round.
const face = (f: Entity, yaw: number, quickness: number, dt: number) => { Hound.yaw[f] += turnTo(Hound.yaw[f], yaw) * -Math.expm1(-dt * quickness); };

const tooClose = .8;
function makeRoom(f: Entity, x: number, z: number, dt: number) {
  Hound.velocity.at(f).lerp(wish.set(x, z).multiplyScalar(1.7), -Math.expm1(-dt * 9));
  Hound.turn[f] = 0;
  coast(f, dt);
}

// Close by, but out from under their feet. It sits until they walk off.
function heel(f: Entity, dt: number) {
  const at = Hound.at.at(f), master = Position.at(f), dx = at.x - master.x, dz = at.z - master.z, distance = Math.hypot(dx, dz) || 1;
  const moving = Hound.velocity.at(f).length() > .4, near = 1.5;
  // Somebody backs into it. It gets out of the way as it stands.
  if (distance < tooClose) { makeRoom(f, dx / distance, dz / distance, dt); return; }
  if (distance > (moving ? near + .15 : 2.5)) {
    const pace = Math.max(houndStats.speed, 1.2 * Runner.velocity.at(f).length());
    run(f, master.x + dx / distance * near, master.z + dz / distance * near, distance > 5 ? pace : Math.min(pace, 2.2 + 1.9 * (distance - near)), dt);
    return;
  }
  Hound.velocity.at(f).multiplyScalar(Math.exp(-dt * 9));
  coast(f, dt);
  // It turns its head after them, and gets up and comes round when that won't do.
  const toward = heading(-dx, -dz), off = Math.abs(turnTo(Hound.yaw[f], toward));
  if (off > (Hound.turn[f] ? .1 : 1.25)) steer(f, toward, dt); else Hound.turn[f] = 0;
}

// ---- A quiet moment
// With the field empty, a fighter who stands about near their dog goes down to
// pet it. `waited` counts how long they have been at it, for the screen to pose.
// Whatever they do next, they are free to do it at once.
// Before a cloth full of gifts they get a moment longer to look.
export const petting = { after: .35, choosing: 1, from: 2.9, reach: 1.32 };
const isIdle = (f: Entity) => isStanding(f) && Runner.motion.at(f).lengthSq() === 0 && Runner.velocity.at(f).length() < .15 && !isOffBalance(f) &&
  !Leaping.has(f) && !Swinging.has(f) && !Staggered.has(f) && !Whirling.has(f) && !Drawing.has(f) && !BombCast.has(f) && !Held.has(f) && !GiftWalk.has(f) && !Gait.special.of(f);
const offered = (f: Entity) => Lift.has(liftOf(f)) && liftSelectable(Lift, liftOf(f));
function isPeaceful(f: Entity) {
  if (Run.stage.of(arena) !== "playing" || everyFighter().some(each => Downed.has(each))) return false;
  if (chimeraLives() || cyclopsLives() || grizzlyLives() || living.crawlers.count) return false;
  if (Math.hypot(Hound.at.x[f] - Position.x[f], Hound.at.z[f] - Position.z[f]) > petting.from) return false;
  // It starts between waves, and lasts until the next one comes into the picture.
  // While the keeper is here the next one only waits its turn.
  if (Hound.state.of(f) !== "pet" && living.enemies.count && !sharingGifts()) return false;
  for (const e of living.enemies) if (inView(seatOf(f), Position.at(e), 1)) return false;
  return true;
}
function pet(f: Entity, dt: number) {
  const at = Hound.at.at(f), master = Position.at(f), dx = at.x - master.x, dz = at.z - master.z, distance = Math.hypot(dx, dz) || 1;
  if (Hound.state.of(f) !== "pet") {
    Hound.state.set(f, "pet");
    Hound.waited[f] = 0;
  }
  if (!Hound.waited[f]) {
    if (distance < petting.reach - .1) { makeRoom(f, dx / distance, dz / distance, dt); return; }
    if (distance > petting.reach + .12) {
      run(f, master.x + dx / distance * petting.reach, master.z + dz / distance * petting.reach, 2.8, dt);
      return;
    }
  }
  Hound.velocity.at(f).multiplyScalar(Math.exp(-dt * 12));
  coast(f, dt);
  const toward = heading(-dx, -dz);
  steer(f, toward, dt);
  if (Hound.waited[f] || Math.abs(turnTo(Hound.yaw[f], toward)) < .2 && Math.abs(turnTo(Facing.yaw[f], heading(dx, dz))) < .25) Hound.waited[f] += dt;
}
// They come round to face it before they go down.
export function turnToHound(f: Entity, dt: number) {
  if (!Hound.has(f) || Hound.state.of(f) !== "pet" || !isIdle(f)) return;
  turnFighter(f, heading(Hound.at.x[f] - Position.x[f], Hound.at.z[f] - Position.z[f]), -Math.expm1(-dt * 7));
}

function hunt(f: Entity, prey: Entity, dt: number) {
  const at = Hound.at.at(f);
  if (Hound.state.of(f) !== "hunt") {
    Hound.state.set(f, "hunt");
    fx.houndBarks(f, at);
  }
  Hound.prey[f] = prey;
  find(prey, at);
  const dx = spot.x - at.x, dz = spot.z - at.z, distance = Math.hypot(dx, dz) || 1, toward = heading(dx, dz);
  if (distance - width > leapFrom) { run(f, spot.x, spot.z, houndStats.speed, dt); return; }
  // Crouch at the edge of its reach until it can bite again.
  Hound.velocity.at(f).multiplyScalar(Math.exp(-dt * 10));
  coast(f, dt);
  steer(f, toward, dt);
  if (now + jawsAt < Hound.readyAt[f] || Math.abs(turnTo(Hound.yaw[f], toward)) > .5) return;
  Hound.state.set(f, "leap");
  Hound.age[f] = 0;
  Hound.bitten[f] = 0;
}

// ---- The leap, and the bite in the middle of it
function leap(f: Entity, dt: number) {
  const at = Hound.at.at(f), velocity = Hound.velocity.at(f), age = Hound.age[f] += dt;
  if (!Hound.bitten[f]) {
    if (find(Hound.prey[f], at)) {
      // Follow whoever it is, so as to be there when the jaws shut.
      const dx = spot.x - at.x, dz = spot.z - at.z, distance = Math.hypot(dx, dz) || 1, gap = Math.max(0, distance - .5 * width - nose);
      velocity.set(dx, dz).multiplyScalar(Math.min(11, gap / Math.max(dt, jawsAt - age + dt)) / distance);
      face(f, heading(dx, dz), 18, dt);
    }
    if (age >= jawsAt) {
      Hound.bitten[f] = 1;
      Hound.readyAt[f] = now + (bite(f) ? biteSeconds : missSeconds);
      // It pushes itself off again.
      velocity.set(Math.sin(Hound.yaw[f]), Math.cos(Hound.yaw[f])).multiplyScalar(2.6);
    }
  }
  at.x += velocity.x * dt;
  at.z += velocity.y * dt;
  wood.slide(at, girth);
  const t = Math.min(1, age / leapSeconds);
  at.y = leapHeight * Math.sin(Math.PI * t);
  if (t < 1) return;
  at.y = 0;
  Hound.state.set(f, "heel");
  fx.houndLands(f, at, velocity.length());
}

// It has just had somebody between its teeth. After a miss it is ready again much sooner.
export const biteLanded = (f: Entity) => !!Hound.bitten[f] && Hound.readyAt[f] - now > (biteSeconds + missSeconds) / 2;

const jaws = new Vector3(), reach = { scale: 1, radius: .95, staggerRadius: .95 };
function bite(f: Entity) {
  const prey = Hound.prey[f], at = Hound.at.at(f), yaw = Hound.yaw[f];
  if (!mayBite(f) || !find(prey, at)) return false;
  jaws.set(at.x - nose * Math.sin(yaw), at.y + jawHeight, at.z - nose * Math.cos(yaw));
  if (Enemy.has(prey)) {
    if (!isPosed(prey)) poseEnemy(prey);
    const hit = blastContact(bodyOf(prey).bones.joints, jaws, reach);
    if (!hit) return false;
    sink(f, prey, hit.index, hit.point);
    return true;
  }
  // One bite, on the piece that is closest.
  let part: { who: Entity; joint: number; point: Vector3 } | undefined;
  for (const each of prey === chimera ? blastChimera(jaws, reach) : prey === cyclops ? blastCyclops(jaws, reach)
    : prey === grizzly ? blastGrizzly(jaws, reach) : blastCentipede(jaws, reach))
    if (!part || each.point.distanceToSquared(jaws) < part.point.distanceToSquared(jaws)) part = each;
  if (!part) return false;
  sink(f, part.who, part.joint, part.point);
  return true;
}
function sink(f: Entity, who: Entity, joint: number, point: Vector3) {
  const yaw = Hound.yaw[f], travel = new Vector3(-Math.sin(yaw), -.25, -Math.cos(yaw)).normalize();
  const across = new Vector3(-travel.z, 0, travel.x).normalize().multiplyScalar(.11);
  const patch = new Triangle(point.clone().sub(across), point.clone().add(across), point.clone().addScaledVector(travel, .16));
  const plane = new Plane().setFromNormalAndCoplanarPoint(across.clone().cross(travel).normalize(), point);
  const blow: Blow = { point, travel, sweep: [patch], plane, speed: 9, edgeFraction: .5, edgeSide: 1 };
  strike(who, f, damage, blow, { source: "bite", strike: nextStrike(), joint, patch: [patch, patch], depth: damage, push: { x: travel.x, y: travel.z } });
  fx.houndBites(f, point);
}
