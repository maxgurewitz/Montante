import { MathUtils, Quaternion, Vector3 } from "three";
import { type Columns, fixed, flag, group, num, quat, vec3 } from "./rules/columns";

const blendTime = .30;
const carryTime = .14;

const pointTrack = { last: vec3(), velocity: vec3() };
type PointTrack = Columns<typeof pointTrack>;


const turnTrack = { last: quat(), axis: vec3(), speed: num() };
type TurnTrack = Columns<typeof turnTrack>;


const relative = new Quaternion(), carried = new Quaternion();

// Track the authored targets before limb IK. Blending the wrists and sword in
// their working spaces lets both hands stay on the hilt throughout the pivot.
export const whirlwindEntry = {
  pelvis: group(pointTrack), ankles: fixed(group(pointTrack), 2), kneePoles: fixed(group(pointTrack), 2),
  grip: group(pointTrack), elbow: group(pointTrack), supportElbow: group(pointTrack),
  hips: group(turnTrack), chest: group(turnTrack), head: group(turnTrack), soles: fixed(group(turnTrack), 2), sword: group(turnTrack),
  yawSpeed: num(), lastYaw: num(), lastTime: num(NaN), sampling: flag(), dt: num(), weight: num(), travel: num(),
};
export type WhirlwindEntry = Columns<typeof whirlwindEntry>;

export function resetEntry(entry: WhirlwindEntry, e: number) { entry.lastTime[e] = NaN; entry.yawSpeed[e] = 0; }

export function frameEntry(entry: WhirlwindEntry, e: number, time: number, yaw: number, age?: number) {
  entry.sampling[e] = Number(age === undefined);
  if (age !== undefined) {
    entry.weight[e] = Number.isFinite(entry.lastTime[e]) ? 1 - MathUtils.smootherstep(age, 0, blendTime) : 0;
    entry.travel[e] = carryEntry(age);
    return;
  }
  const dt = time - entry.lastTime[e];
  entry.dt[e] = dt > 0 && dt < .1 ? dt : 0;
  const turn = yaw - entry.lastYaw[e];
  entry.yawSpeed[e] = entry.dt[e] ? Math.atan2(Math.sin(turn), Math.cos(turn)) / entry.dt[e] : 0;
  entry.lastTime[e] = time;
  entry.lastYaw[e] = yaw;
}

// Distance travelled with unit initial speed and a smooth stop.
export function carryEntry(age: number) {
  const t = Math.min(1, age / carryTime);
  return carryTime * (1 - (1-t)**3) / 3;
}

export function trackPoint(entry: WhirlwindEntry, e: number, track: PointTrack, trackRow: number, value: Vector3) {
  if (entry.sampling[e]) {
    track.velocity.at(trackRow).subVectors(value, track.last.at(trackRow)).multiplyScalar(entry.dt[e] ? 1 / entry.dt[e] : 0).clampLength(0, 8);
    track.last.at(trackRow).copy(value);
  } else if (entry.weight[e]) {
    value.lerp(track.last.at(trackRow), entry.weight[e]).addScaledVector(track.velocity.at(trackRow), entry.weight[e] * entry.travel[e]);
  }
}

export function trackRotation(entry: WhirlwindEntry, e: number, track: TurnTrack, trackRow: number, value: Quaternion) {
  if (entry.sampling[e]) {
    const delta = relative.copy(track.last.at(trackRow)).invert().multiply(value);
    const sign = delta.w < 0 ? -1 : 1;
    track.axis.at(trackRow).set(delta.x * sign, delta.y * sign, delta.z * sign);
    const sine = track.axis.at(trackRow).length();
    track.speed[trackRow] = entry.dt[e] ? Math.min(22, 2 * Math.atan2(sine, Math.abs(delta.w)) / entry.dt[e]) : 0;
    if (sine > 0) track.axis.at(trackRow).multiplyScalar(1 / sine);
    track.last.at(trackRow).copy(value);
  } else if (entry.weight[e]) {
    carried.copy(track.last.at(trackRow)).multiply(relative.setFromAxisAngle(track.axis.at(trackRow), track.speed[trackRow] * entry.travel[e]));
    value.slerp(carried, entry.weight[e]);
  }
}

