import { MathUtils, Vector2, Vector3 } from "three";
import { humanFit } from "./humanFit";
import { sprintSpeed } from "./motion";
import { type Columns, fixed, list, num, push, tiny, vec2, vec3 } from "./rules/columns";
import { Joint } from "./skeleton";

export const stumbleSteps = {
  footprints: list({ foot: tiny(), from: vec3(), to: vec3(), start: num(), end: num() }, 5), ankles: fixed(vec3(), 2),
};
export type StumbleSteps = Columns<typeof stumbleSteps>;

// Where an ankle comes down, some way along a line.
type Footing = (distance: number, lateral: number) => Vector3;
export const alongLine = (root: Joint, direction: Vector2): Footing => (distance, lateral) => {
  const yaw = root.rotation.y;
  return new Vector3(root.position.x + direction.x*distance + Math.cos(yaw)*lateral,
    humanFit.ankleY, root.position.z + direction.y*distance - Math.sin(yaw)*lateral);
};

// Lay out every footprint of a stumble as it begins. Each contact is the time
// at which one more boot has caught the weight.
export function plantSteps(steps: StumbleSteps, e: number, ankles: readonly Joint[], first: number, contacts: readonly number[],
    distance: (t: number) => number, footing: Footing) {
  const previous = ankles.map(ankle => ankle.getWorldPosition(new Vector3()));
  for (const [i, end] of contacts.entries()) {
    const foot = (first + i) % 2;
    const midStance = (end + (contacts[i + 1] ?? 1)) / 2;
    const to = footing(distance(midStance), foot ? .17 : -.17);
    push(steps.footprints, e, { foot, from: previous[foot], to, start: contacts[i - 1] ?? 0, end });
    previous[foot] = to;
  }
}

export const stepsPlanted = ({ footprints }: StumbleSteps, e: number) => footprints.count[e] > 0;

// The foot that comes down between two moments, or -1.
export function stepsTouchdown({ footprints }: StumbleSteps, e: number, previous: number, now: number) {
  for (let i = e * footprints.room, end = i + footprints.count[e]; i < end; i++)
    if (previous < footprints.end[i] && footprints.end[i] <= now) return footprints.foot[i];
  return -1;
}

// Each ankle stays at its world contact until the opposite boot catches
// the weight. The final short step gathers the trailing foot under the hips.
export function stumbleFeet({ footprints, ankles }: StumbleSteps, e: number, t: number, height: number, root: Joint) {
  const first = e * footprints.room, count = footprints.count[e];
  let index = 0;
  while (index < count - 1 && t >= footprints.end[first + index]) index++;
  const step = first + index, foot = footprints.foot[step], other = 1 - foot;
  const u = MathUtils.clamp((t - footprints.start[step]) / (footprints.end[step] - footprints.start[step]), 0, 1);
  const lift = Math.sin(Math.PI * u);
  ankles.at(e * 2 + other).copy(index ? footprints.to.at(step - 1) : footprints.from.at(first + 1));
  ankles.at(e * 2 + foot).lerpVectors(footprints.from.at(step), footprints.to.at(step), MathUtils.smoothstep(u, 0, 1));
  ankles.y[e * 2 + foot] += height * (1 - .32 * index / (count - 1)) * lift;
  for (let k = 0; k < 2; k++) root.worldToLocal(ankles.at(e * 2 + k));
  return { ankles: ankles.each(e, 2), foot, lift, weight: 1 - MathUtils.smootherstep(t, .82, 1) };
}

// A shallow hit skips off the bark. On a square hit the runner first steps
// sideways along the rounded trunk, then leaves it on a forward diagonal.
const delta = new Vector2(), tripContacts = [.38, .82];
export const obstacleStumble = { ...stumbleSteps,
  duration: num(), strength: num(), entrySpeed: num(), heading: vec2(), offset: vec2(), traveled: num(), catchSpeed: num(),
  exitFraction: num(), arcAngle: num(), releaseAngle: num(), normal: vec2(), tangent: vec2(), radius: num(), lift: num(),
};
export type ObstacleStumble = Columns<typeof obstacleStumble>;

export function beginTrip(trip: ObstacleStumble, e: number, normal: Vector2, tangent: Vector2, radius: number, speed: number, incidence: number, surfaceVelocity?: Vector2) {
  trip.normal.at(e).copy(normal);
  trip.tangent.at(e).copy(tangent);
  trip.radius[e] = radius;
  const strength = MathUtils.clamp(speed * incidence / sprintSpeed, 0, 1);
  trip.lift[e] = .065 + .115 * strength;
  trip.strength[e] = .18 + .78 * strength;
  trip.duration[e] = .28 + .16 * incidence;
  trip.entrySpeed[e] = speed * (.96 - .34 * incidence);
  trip.exitFraction[e] = .82 - .42 * incidence;

  const approachAngle = Math.asin(incidence);
  // Nearly tangential hits mirror their small incident angle. Steeper ones
  // round the surface until they can depart within 43 degrees of the run.
  const maxDeflection = .75;
  const deflection = maxDeflection * Math.tanh(2*approachAngle/maxDeflection);
  trip.arcAngle[e] = Math.max(0, approachAngle - deflection);
  trip.releaseAngle[e] = deflection - approachAngle;
  tripSample(trip, e, 0, trip.offset.at(e), trip.heading.at(e));
  if (surfaceVelocity && surfaceVelocity.dot(normal) > 0) {
    // The catch leaves a moving shoulder with its surface velocity plus
    // the runner's tangential rebound, both expressed in world space.
    trip.heading.at(e).multiplyScalar(trip.entrySpeed[e]).add(surfaceVelocity);
    trip.entrySpeed[e] = trip.heading.at(e).length();
    trip.arcAngle[e] = 0;
    trip.releaseAngle[e] = Math.atan2(trip.heading.at(e).dot(normal), trip.heading.at(e).dot(tangent));
    tripSample(trip, e, 0, trip.offset.at(e), trip.heading.at(e));
  }
  trip.catchSpeed[e] = trip.entrySpeed[e];
}

// Whether a runner trips over what they ran into. Starts them off if so.
export function tripFromImpact(add: () => { trip: ObstacleStumble; e: number }, incoming: Vector2, normal: Vector2, radius: number, steering?: Vector2, surfaceVelocity?: Vector2) {
  const inward = -incoming.dot(normal);
  if (inward < .55) return false;
  const speed = incoming.length();
  const tangent = new Vector2(normal.y, -normal.x);
  const along = incoming.dot(tangent)/speed;
  // Off-centre contact picks the struck side. An exactly centred approach
  // follows lateral stick intent, or the runner's right if there is none.
  const left = Math.abs(along) > 1e-6 ? along < 0 : (steering?.dot(tangent) ?? 0) < -.05;
  if (left) tangent.negate();
  const { trip, e } = add();
  beginTrip(trip, e, normal, tangent, radius, speed, Math.min(1,inward/speed), surfaceVelocity);
  return true;
}

function tripSample(trip: ObstacleStumble, e: number, distance: number, offset: Vector2, heading: Vector2) {
  const arcLength = trip.radius[e] * trip.arcAngle[e];
  const turn = Math.min(distance, arcLength) / trip.radius[e];
  offset.copy(trip.normal.at(e)).multiplyScalar(trip.radius[e]*(Math.cos(turn)-1))
    .addScaledVector(trip.tangent.at(e),trip.radius[e]*Math.sin(turn));
  // Negative angles curl toward the original line of travel. Positive
  // release angles give a grazing hit a small outward impulse.
  const angle = distance < arcLength ? -turn : trip.releaseAngle[e];
  heading.copy(trip.tangent.at(e)).multiplyScalar(Math.cos(angle)).addScaledVector(trip.normal.at(e),Math.sin(angle));
  if (distance > arcLength) offset.addScaledVector(heading, distance-arcLength);
}

export function advanceTripPath(trip: ObstacleStumble, e: number, distance: number) {
  delta.copy(trip.offset.at(e)).negate();
  trip.traveled[e] += distance;
  tripSample(trip, e, trip.traveled[e], trip.offset.at(e), trip.heading.at(e));
  return delta.add(trip.offset.at(e));
}

// Around the trunk, and then away from it.
const alongTrip = (trip: ObstacleStumble, e: number, root: Joint): Footing => (distance, lateral) => {
  const offset = new Vector2(), heading = new Vector2();
  tripSample(trip, e, trip.traveled[e]+distance, offset, heading);
  offset.sub(trip.offset.at(e));
  return new Vector3(root.position.x + offset.x - heading.y*lateral, humanFit.ankleY,
    root.position.z + offset.y + heading.x*lateral);
};

export function startTripCatch(trip: ObstacleStumble, e: number, root: Joint, ankles: readonly Joint[], first: number, speed = trip.entrySpeed[e]) {
  // An airborne rebound has already slowed by the time the first boot plants.
  trip.catchSpeed[e] = Math.min(speed, trip.entrySpeed[e]);
  plantSteps(trip, e, ankles, first, tripContacts, t => tripDistance(trip, e, t), alongTrip(trip, e, root));
}

export function tripSpeedAt(trip: ObstacleStumble, e: number, t: number) {
  const left = 1 - MathUtils.clamp(t, 0, 1);
  return trip.catchSpeed[e] * (trip.exitFraction[e] + (1 - trip.exitFraction[e]) * left * left);
}

export function tripDistance(trip: ObstacleStumble, e: number, t: number) {
  const u = MathUtils.clamp(t, 0, 1);
  return trip.catchSpeed[e] * trip.duration[e] * (trip.exitFraction[e] * u + (1 - trip.exitFraction[e]) * (1 - (1-u)**3) / 3);
}

