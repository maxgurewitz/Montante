import { MathUtils, Quaternion, Vector3 } from "three";
import { grizzlySize } from "../grizzlyRig";
import { fx } from "./effects";
import { Facing, grizzly, GrizzlyGait, GrizzlyLegs, GrizzlyPose, Position } from "./schema";

// Where the grizzly sets its paws, and when.
//
// A paw that is down stays where it is, however the body goes on or turns above
// it. Then it swings, and comes down where the body will want it next. A bear
// walks with the two legs of one side close together, ambles when it hurries,
// and gallops with its hind paws landing in front of where its hands were.
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const { lerp, clamp, smoothstep, damp } = MathUtils, { sin, cos, atan2, abs, hypot, min, max, floor, PI } = Math;
const wrap = (a: number) => atan2(sin(a), cos(a));
export const ankle = .09;
const up = v(0, 1, 0), turned = new Quaternion();
// Front left, front right, rear left, rear right.
export const homes = [v(-.25, ankle, -.45), v(.25, ankle, -.45), v(-.21, ankle, .56), v(.21, ankle, .56)];
export const fromRoot = (p: Vector3) => p.multiplyScalar(grizzlySize).applyQuaternion(turned.setFromAxisAngle(up, Facing.yaw[grizzly])).add(Position.at(grizzly));
export const toRoot = (p: Vector3) => p.clone().sub(Position.at(grizzly)).applyQuaternion(turned.setFromAxisAngle(up, -Facing.yaw[grizzly])).divideScalar(grizzlySize);

const g = grizzly, G = GrizzlyGait, first = grizzly * 4;
// Where a paw belongs once the body has turned by `ahead`. The hands go with the
// shoulders and the hind paws with the hips.
export function homeOf(i: number, ahead = 0) {
  const { x, z } = homes[i], yaw = Facing.yaw[g] + ahead + (i > 1 ? -.5 : .5) * G.bend[g], c = cos(yaw), s = sin(yaw), at = Position.at(g);
  return v(at.x + grizzlySize * (x * c + z * s), grizzlySize * ankle, at.z + grizzlySize * (z * c - x * s));
}
// A paw's place in its stride. It comes down at 0.
function tread(phase: number, walk: number, run: number, i: number) {
  const right = i % 2, hind = right ? .5 : 0, land = i > 1 ? lerp(hind, .13 * right, run) : lerp(hind + lerp(.13, .23, walk), .45 + .14 * right, run), u = phase - land;
  return u - floor(u);
}
export const standShare = () => G.stand[g];

function settle(i: number) {
  const k = first + i, { planted, yaw, lift, tip, raised } = GrizzlyLegs;
  planted.at(k).copy(homeOf(i));
  yaw[k] = Facing.yaw[g];
  lift[k] = tip[k] = raised[k] = 0;
}
export function standGrizzly() {
  G.bend[g] = G.speed[g] = G.go[g] = G.run[g] = G.turn[g] = G.busy[g] = 0;
  G.yaw[g] = Facing.yaw[g];
  for (let i = 0; i < 4; i++) settle(i);
}
export const plantAgain = (i: number) => settle(i);

// How far a paw may be from under its joint before it is dragged along.
const farthest = 1.32;
// `velocity` is that of the root, in metres a second.
export function walkGrizzly(velocity: Vector3, dt: number, reared: number) {
  const { planted, from, yaw, fromYaw, since, u, lift, tip, raised } = GrizzlyLegs, facing = Facing.yaw[g];
  G.speed[g] = damp(G.speed[g], velocity.length(), 14, dt);
  G.turn[g] = damp(G.turn[g], clamp(wrap(facing - G.yaw[g]) / dt, -6, 6), 12, dt);
  G.yaw[g] = facing;
  const speed = G.speed[g], turn = G.turn[g], pace = speed + 2 * abs(turn);
  G.bend[g] = damp(G.bend[g], clamp(.17 * turn, -.38, .38), 5, dt);
  const run = G.run[g] = damp(G.run[g], smoothstep(speed, 8, 12), 9, dt), walk = 1 - smoothstep(speed, 3, 7), moving = pace > .35 && reared < .5;
  G.go[g] = damp(G.go[g], smoothstep(pace, .2, 2.4), 6, dt);
  const stand = G.stand[g] = lerp(lerp(.52, .64, walk), .34, run);
  const lost = homes.map((_, i) => hypot(planted.x[first + i] - homeOf(i).x, planted.z[first + i] - homeOf(i).z) > .30 || abs(wrap(yaw[first + i] - facing)) > .3);
  const held = (i: number) => i < 2 && GrizzlyPose.reach[first + i] > .4;
  if (!moving && !lost.some((is, i) => is && !held(i)) && !raised.subarray(first, first + 4).some(Boolean)) { G.busy[g] = 0; return; }
  if (!G.busy[g]) {
    // It sets off with a hind paw, on the side it turns to.
    G.busy[g] = 1;
    G.phase[g] = (turn < 0 ? .5 : 0) + stand - .01;
    for (let i = 0; i < 4; i++) u[first + i] = tread(G.phase[g], walk, run, i);
  }
  const reach = lerp(1.05, 1.36, max(run, .5 * (1 - walk))), cadence = moving ? clamp(pace * stand / (2 * reach), .62, 2.2) : .95, half = .5 * stand / cadence;
  G.phase[g] += cadence * dt;
  G.phase[g] -= floor(G.phase[g]);
  for (let i = 0; i < 4; i++) {
    const k = first + i, was = u[k], now = u[k] = tread(G.phase[g], walk, run, i), at = planted.at(k), rear = i > 1;
    if (raised[k] && (was - now > .5 || now < stand)) {
      raised[k] = lift[k] = tip[k] = 0;
      at.y = grizzlySize * ankle;
      if (!held(i) && reared < .5) fx.grizzlyPaw(at, run > .5 ? "push" : "step", facing, speed);
    }
    if (!raised[k] && !held(i) && now >= stand && now < .85 && (moving || lost[i])) {
      raised[k] = 1;
      since[k] = now;
      from.at(k).copy(at);
      fromYaw[k] = yaw[k];
    }
    const hurry = smoothstep(speed, .5, 4);
    if (raised[k]) {
      const s = clamp((now - since[k]) / (1 - since[k]), 0, 1), over = s * s * (3 - 2 * s), left = (1 - now) / cadence, ahead = clamp(turn * (left + half), -.8, .8);
      // Where it will be wanted in the middle of its next stand.
      const to = homeOf(i, ahead).addScaledVector(velocity, left + half);
      at.lerpVectors(from.at(k), to, over);
      yaw[k] = fromYaw[k] + wrap(facing + ahead - fromYaw[k]) * over;
      // The wrist folds as a hand comes through, and opens to land.
      lift[k] = sin(PI * min(1, s * (1.12 - .12 * s))) * lerp(.075, rear ? .13 : .17, hurry);
      tip[k] = lerp(.55 * hurry, -.10, s) + sin(PI * s) * (rear ? .55 : 1.05) * lerp(.5, 1, hurry);
    } else {
      const home = homeOf(i), dx = at.x - home.x, dz = at.z - home.z, far = hypot(dx, dz);
      if (far > farthest) { at.x = home.x + dx / far * farthest; at.z = home.z + dz / far * farthest; }
      // The heel comes up first.
      tip[k] = moving ? .55 * hurry * smoothstep(now / stand, .62, 1) : damp(tip[k], 0, 10, dt);
    }
  }
}

// All four paws come along through the air, the hind ones trailing.
export function leapGrizzly() {
  for (let i = 0; i < 4; i++) {
    const k = first + i, home = homes[i].clone();
    if (i > 1) home.z += .30;
    GrizzlyLegs.planted.at(k).copy(fromRoot(home));
    GrizzlyLegs.yaw[k] = Facing.yaw[g];
    GrizzlyLegs.lift[k] = GrizzlyLegs.raised[k] = 0;
    GrizzlyLegs.tip[k] = i > 1 ? 1 : .3;
  }
  G.yaw[g] = Facing.yaw[g];
  G.busy[g] = 0;
}
