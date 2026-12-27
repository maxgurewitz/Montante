import { MathUtils, Vector2, Vector3 } from "three";
import { vultureSpit } from "./bestiary";

// How stones, arrows and acid fly, and when they meet a fighter.
export const rockGravity = 13, rockRadius = .135, greatarrowRadius = .184;

// Fix the entire trajectory at release. Even the nearest throw spends almost
// half a second in flight so a player starting a sidestep can clear its path.
export function launchVelocity(from: Vector3, target: Vector3, out: Vector3) {
  out.subVectors(target, from);
  const time = Math.max(.46, Math.hypot(out.x, out.z) / 10);
  out.multiplyScalar(1 / time);
  out.y += .5 * rockGravity * time;
  return out;
}

// Time of first overlap on a segment, in the moving fighter's frame. Clip
// both horizontal and vertical intervals so a vault can pass above a stone.
export function fighterContact(from: Vector3, to: Vector3, before: Vector3, after: Vector3, projectileRadius = rockRadius) {
  const x = from.x - before.x, z = from.z - before.z, y = from.y - before.y;
  const dx = to.x - after.x - x, dz = to.z - after.z - z, dy = to.y - after.y - y;
  const radius = .32 + projectileRadius, a = dx * dx + dz * dz, c = x * x + z * z - radius * radius;
  let enter = 0, leave = 1;
  if (a > 1e-12) {
    const b = x * dx + z * dz, disc = b * b - a * c;
    if (disc < 0) return Infinity;
    const root = Math.sqrt(disc);
    enter = Math.max(enter, (-b - root) / a);
    leave = Math.min(leave, (-b + root) / a);
  } else if (c > 0) return Infinity;
  const low = .09 - projectileRadius, high = 1.79 + projectileRadius;
  if (Math.abs(dy) > 1e-8) {
    const t0 = (low - y) / dy, t1 = (high - y) / dy;
    enter = Math.max(enter, Math.min(t0, t1));
    leave = Math.min(leave, Math.max(t0, t1));
  } else if (y < low || y > high) return Infinity;
  return enter <= leave ? enter : Infinity;
}

// ---- The vulture's acid
export const acidGravity = 7.8, acidLife = 2.2;
const acidSpeed = 9.4;
function flightTime(from: Vector3, to: Vector3) {
  return Math.max(.20, Math.hypot(to.x - from.x, to.z - from.z) / acidSpeed);
}
export const acidRadius = (index: number) => .048 + .006 * Math.sin(index * 1.78);

// Each drop wavers a little around the line of the stream.
export function sprayVelocity(from: Vector3, target: Vector3, index: number, out: Vector3) {
  const time = flightTime(from, target);
  out.subVectors(target, from).multiplyScalar(1 / time);
  const angle = index * 1.78, wobble = .11 * Math.sin(angle);
  out.x += wobble * out.z / acidSpeed;
  out.z -= wobble * (target.x - from.x) / (time * acidSpeed);
  out.y += .5 * acidGravity * time + .105 * Math.cos(angle);
  return out;
}

// Move only the aim for upcoming drops. Give a steady walker enough lead
// for the flight time, but don't match a runner's full lateral velocity.
export function trackAcid(aim: Vector3, root: Vector3, mouth: Vector3, player: Vector3, motion: Vector2, dt: number) {
  const { sweepSpeed, turnRate, leadSpeed } = vultureSpit;
  const lead = flightTime(mouth, player) * leadSpeed / Math.max(leadSpeed, motion.length());
  const tx = player.x - root.x + motion.x * lead, tz = player.z - root.z + motion.y * lead;
  const x = aim.x - root.x, z = aim.z - root.z;
  const range = Math.hypot(x, z);
  // Limit both the close-range turn and the arc travelled at long range.
  // A fixed angular speed alone would sweep faster the farther away you run.
  const limit = dt * Math.min(turnRate, sweepSpeed / Math.max(.01, range));
  const error = Math.atan2(z * tx - x * tz, x * tx + z * tz);
  const yaw = Math.atan2(x, z) + MathUtils.clamp(error, -limit, limit);
  const radius = range + MathUtils.clamp(Math.hypot(tx, tz) - range, -sweepSpeed * dt, sweepSpeed * dt);
  aim.set(root.x + radius * Math.sin(yaw),
    aim.y + MathUtils.clamp(player.y + .86 - aim.y, -leadSpeed * dt, leadSpeed * dt),
    root.z + radius * Math.cos(yaw));
}
