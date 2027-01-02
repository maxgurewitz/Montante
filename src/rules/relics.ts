import { MathUtils, Vector2 } from "three";
import { bestiary } from "../bestiary";
import { sprintSpeed } from "../motion";
import { aimBrace, aimSlide, braced, heaveNow, wheelBracing, wheelSliding } from "../wheelingStroke";
import { bossesSeen } from "./companionSenses";
import { Selection, type Entity } from "./ecs";
import { isUnwinding, owns } from "./fighter";
import { bodyRadius, heading, livingBossBody, turnTo } from "./footing";
import { arena, Bracing, Enemy, Exposed, Facing, living, Position, Reeling, Runner, Sliding, Staggered, Study, Swinging, Sword, TripSteps, TurnPlant, Velocity, Wheeling } from "./schema";
import { wood } from "./wood";

// What the keeper's gifts do to a strike. Each has one moment of its own, and the
// rest of the time he strikes as he always does (src/rules/situation.ts).
//
//   feathered moccasins | he runs at somebody taller than he is: a slide past their
//                       | legs, with a cut on the way, and he comes up behind them
//   grafted point       | somebody runs at him: down on one knee with the pommel against
//                       | his back foot, they run onto the blade, and he heaves them
//                       | over his shoulder
//
// The sanguine amethyst changes no strike, only where the blood goes (src/blood.ts).
// The damage is that of any strike, and nothing else changes. Only the fixture that
// shows them has them for now.
const shown = (f: Entity) => Study.relics[arena] === 1 && Study.wheel[arena] === 1;

const from = (f: Entity, e: Entity) => ({ x: Position.x[e] - Position.x[f], z: Position.z[e] - Position.z[f] });
const sizeOf = (e: Entity) => bestiary[Enemy.form[e]].size;
function nearestAhead(f: Entity, toward: number, within: number, cone: number): Entity {
  let best = within, found = 0;
  for (const e of living.enemies) {
    const { x, z } = from(f, e), gap = Math.hypot(x, z);
    if (gap < best && Math.abs(turnTo(toward, heading(x, z))) < cone) { best = gap; found = e; }
  }
  return found;
}
// ---- The moccasins
// He has to be at a sprint, and they have to be as far ahead as he gets while he goes
// down and brings the sword round.
const running = .8 * sprintSpeed, soonest = .24, latest = .58, abreast = .45, squarely = MathUtils.degToRad(30);
const taller = 1.75, runsOut = 2.2, fastest = 13.2, slowest = 8.5;
// How far beside them he goes by.
const clearOf = (e: Entity) => .42 + .36 * sizeOf(e);
type Slide = { past: Entity; yaw: number; speed: number };
export function slidePast(f: Entity, toward: number, side: number): Slide | undefined {
  if (!shown(f) || !owns(f, "feathered-moccasins")) return;
  const velocity = Runner.velocity.at(f), speed = velocity.length();
  if (speed < running || Math.abs(turnTo(toward, heading(velocity.x, velocity.y))) > squarely) return;
  const past = nearestAhead(f, toward, latest * speed + abreast, squarely);
  if (!past || 1.7 * sizeOf(past) < taller) return;
  const { x, z } = from(f, past), gap = Math.hypot(x, z);
  if (gap < soonest * speed + abreast) return;
  // With the sword on his right he goes by on their right, so that it gets them on
  // its way to the left.
  const yaw = heading(x, z) - side * Math.asin(Math.min(.5, clearOf(past) / gap)), length = gap + runsOut;
  // There has to be room for him all the way.
  const dx = -Math.sin(yaw) * length, dz = -Math.cos(yaw) * length, at = Position.at(f);
  if (wood.firstImpact(at, dx, dz, bodyRadius + .15) || livingBossBody()?.firstImpact(at, dx, dz)) return;
  return { past, yaw, speed: MathUtils.clamp(speed, slowest, fastest) };
}
export function beginSlide(f: Entity, toward: number) {
  const slide = slidePast(f, toward, Sword.side[f]);
  Sliding.add(f, slide ?? { past: 0, yaw: Facing.yaw[f], speed: Math.max(slowest, Runner.velocity.at(f).length()) });
  Sliding.side[f] = Sword.side[f];
  TurnPlant.remove(f);
  aimSlide(Wheeling, f, Sliding.yaw[f], Sliding.yaw[f] + Sliding.side[f] * 2.6, 1);
}
// Before he moves. Until he has gone by he keeps his speed, and then the ground
// takes it from him.
export function slideOn(f: Entity, velocity: Vector2, dt: number) {
  const { past, yaw, speed, side } = Sliding, e = past[f];
  const there = e && Enemy.has(e) ? from(f, e) : undefined, fx = -Math.sin(yaw[f]), fz = -Math.cos(yaw[f]);
  const ahead = there ? there.x * fx + there.z * fz : -1;
  if (ahead < .1) Sliding.gone[f] = 1;
  speed[f] *= Math.exp(-dt * (Sliding.gone[f] ? 3.9 : .25));
  velocity.set(fx, fz).multiplyScalar(speed[f]);
  // The edge arrives when he does.
  const left = .5 - Wheeling.clock[f], needed = (ahead - abreast) / speed[f];
  const rate = left > 0 && !Sliding.gone[f] ? MathUtils.clamp(left / Math.max(.02, needed), .7, 3) : 1.12;
  // He comes round to face them.
  const back = there ? heading(there.x, there.z) : yaw[f] + side[f] * 2.6;
  const round = MathUtils.clamp(((turnTo(yaw[f], back) * side[f]) + 2 * Math.PI) % (2 * Math.PI), 1.7, 3.5);
  aimSlide(Wheeling, f, yaw[f], yaw[f] + side[f] * round, rate);
}
const sliders = new Selection(Sliding), kneelers = new Selection(Bracing);
const goesOn = (f: Entity) => Wheeling.has(f) && Swinging.has(f) && !isUnwinding(f) && Wheeling.phase[f] < .9 && !Staggered.has(f) && !TripSteps.has(f);
export function settleRelics() {
  for (const f of sliders) if (!goesOn(f) || !wheelSliding(Wheeling, f)) Sliding.remove(f);
  for (const f of kneelers) if (!goesOn(f) || !wheelBracing(Wheeling, f)) Bracing.remove(f);
}

// ---- The grafted point
// Nobody walks or trots at him this fast. Wolves come in at 4.0 m/s and hyenas at 4.2.
// Those that charge, pounce or spring do 5.5 and more.
const charges = 5;
// How far in front of him they meet the blade, how soon that can be and how late. He
// has to get down first, and doesn't wait on his knee for anybody further off.
const meets = 3.1, hasTo = .14, furthest = 12, waits = .46, longest = .62;
const inTheWay = MathUtils.degToRad(75), atHim = MathUtils.degToRad(50);
type Runs = { id: Entity; x: number; z: number; far: number; vx: number; vz: number; radius: number };
function everybody(f: Entity): Runs[] {
  const at = Position.at(f), all: Runs[] = [], add = (id: Entity, x: number, z: number, radius: number, vx: number, vz: number) =>
    all.push({ id, x: x - at.x, z: z - at.z, far: Math.hypot(x - at.x, z - at.z) - radius, vx, vz, radius });
  for (const e of living.enemies) add(e, Position.x[e], Position.z[e], .25 * sizeOf(e), Velocity.x[e], Velocity.z[e]);
  for (const { id, x, z, radius } of bossesSeen(at)) add(id, x, z, radius, Exposed.has(id) ? Exposed.pace.x[id] : 0, Exposed.has(id) ? Exposed.pace.y[id] : 0);
  return all;
}
// How long until somebody meets the blade who keeps on like this, if they do.
function arrival({ x, z, far, vx, vz, radius }: Runs, slowest: number): number | undefined {
  const gap = Math.hypot(x, z), closing = -(vx * x + vz * z) / gap, by = Math.abs(vx * z - vz * x) / (Math.hypot(vx, vz) || 1);
  return closing > slowest && by < .9 + radius ? (far - meets) / closing : undefined;
}
// Whoever runs straight at him, unless somebody else in front of him is closer.
export function comingAt(f: Entity, toward: number): { foe: Entity; yaw: number; in: number } | undefined {
  if (!shown(f) || !owns(f, "grafted-point")) return;
  const off = ({ x, z }: Runs) => Math.abs(turnTo(toward, heading(x, z)));
  const front = everybody(f).filter(one => off(one) < inTheWay);
  if (!front.length) return;
  const nearest = front.reduce((a, b) => b.far < a.far ? b : a), due = arrival(nearest, charges);
  if (off(nearest) > atHim || due === undefined || due < hasTo || due > waits || nearest.far > furthest) return;
  return { foe: nearest.id, yaw: heading(nearest.x, nearest.z), in: due };
}
export function beginBrace(f: Entity, toward: number) {
  const coming = comingAt(f, toward);
  Bracing.add(f, { foe: coming?.foe ?? 0, until: coming ? Math.min(longest, coming.in + .16) : 0 });
  TurnPlant.remove(f);
  aimBrace(Wheeling, f, coming?.yaw ?? toward, 0, 0, true);
}
// Before the strike goes on. `pace` is how much faster than usual he is.
const getsDown = .125, upAgain = 1.75, comesRound = 1.25;
export function braceOn(f: Entity, dt: number, pace: number) {
  const clock = Wheeling.clock[f], foe = Bracing.foe[f], there = foe ? everybody(f).find(({ id }) => id === foe) : undefined;
  Bracing.age[f] += dt;
  let rate = clock < .76 ? upAgain : comesRound;
  if (clock < braced.from) rate = braced.from / getsDown / pace;
  else if (clock < braced.until) {
    // If they stop or turn aside there is nothing to wait for.
    const due = there && arrival(there, .4 * charges), left = Math.min(due ?? 0, Bracing.until[f] - Bracing.age[f]);
    if (Bracing.met[f] || left < dt) heaveNow(Wheeling, f);
    // The pose is the same all through this. So it only has to last.
    else rate = .2 * (braced.until - clock) / left / pace;
  }
  aimBrace(Wheeling, f, there ? heading(there.x, there.z) : Wheeling.spinBearing[f], rate, dt);
}
export const bracing = (f: Entity) => Bracing.has(f);
// His weight is on that knee. He only walks on once he is up.
export const kneels = (f: Entity) => Bracing.has(f) && Wheeling.phase[f] < .66;
// It has met the blade, and its own run takes it past him, on the side that the sword
// goes to. A large one stays on its feet.
const past = new Vector2();
export function heaves(by: Entity, e: Entity) {
  if (!Bracing.has(by)) return;
  const yaw = Facing.yaw[by], side = -Sword.side[by], large = bestiary[Enemy.form[e]].sizeClass === "large";
  const beyond = large ? 1.2 : 1.9, wide = large ? 1.5 : .5;
  past.set(Position.x[by] + beyond * Math.sin(yaw) + side * wide * Math.cos(yaw) - Position.x[e],
    Position.z[by] + beyond * Math.cos(yaw) - side * wide * Math.sin(yaw) - Position.z[e]);
  return { far: past.length(), past: past.normalize(), large };
}
// Whoever lives through it comes down behind him.
export function throwOver(e: Entity, far: number, large: boolean) {
  if (!Reeling.has(e)) return;
  Reeling.distance[e] = far;
  Reeling.duration[e] = large ? .65 : .64;
  Reeling.toss[e] = large ? 0 : 1.8;
  Enemy.timer[e] = Reeling.duration[e] + .3;
}
