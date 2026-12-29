import { MathUtils, Vector3 } from "three";
import type { BeastRig } from "./beastPose";
import { bestiary, meleeTiming, ramForm } from "./bestiary";
import { solveLimb } from "./limbs";
import { groundY } from "./world";

// The ram's grounded headbutt, on trial in a fixture of its own. It keeps the
// clock and the damage of the leap that it would replace: one hoof scrapes
// back, the horns come down, and a few low steps carry them into the blow. The
// hips stop on the front hoof and the neck finishes the motion.
const { clamp, lerp, smoothstep } = MathUtils;
const { contactAt } = bestiary[ramForm], { push } = meleeTiming[ramForm];

export const ramButt = {
  range: 4.2, reach: 1.64, longest: 3.1,
  // The horns are only dangerous once the neck begins to whip.
  open: .60,
  // A narrow blow from the brow alone. The rush arrives sooner than the leap,
  // so this leaves as much time to step aside.
  radius: .18,
  // A miss leaves nothing to stop it, so it stumbles on for one more step.
  // This begins after the last moment that could still have hit.
  stumble: { from: .74, to: .88, distance: .5 },
} as const;

// How far through the rush: a quick push, an even run and an abrupt stop.
export function buttDrive(cycle: number) {
  const t = clamp((cycle - push) / (contactAt - push), 0, 1), ramp = .34, brake = .16;
  const start = Math.min(t, ramp), stop = Math.max(0, t - 1 + brake);
  return (start * start / (2 * ramp) + Math.max(0, t - ramp) - stop * stop / (2 * brake)) / (1 - (ramp + brake) / 2);
}
const { stumble } = ramButt;
export const buttTravel = (cycle: number, distance: number, missed: boolean) =>
  distance * buttDrive(cycle) + (missed ? stumble.distance * smoothstep(cycle, stumble.from, stumble.to) : 0);

export interface Butt { distance: number; missed: boolean }

// The body, at moments of the attack. The spine leans forward below zero, and
// the skull turns against it: chin tucked, cocked back on the run, then whipped
// through. The arms stay low and fly back as the head goes forward.
const keys = [
  { at: 0,    drop: 0,   back: 0,    spine: -.17, head: .25,  arm: .12,  splay: .34, elbow: .63 },
  { at: .26,  drop: .34, back: .24,  spine: -.42, head: -.30, arm: -.62, splay: .42, elbow: 1.45 },
  { at: .365, drop: .42, back: .30,  spine: -.52, head: -.32, arm: -.80, splay: .46, elbow: 1.60 },
  { at: .47,  drop: .34, back: .02,  spine: -.76, head: .30,  arm: -.55, splay: .44, elbow: 1.50 },
  { at: .582, drop: .36, back: .06,  spine: -.66, head: .62,  arm: -.10, splay: .50, elbow: 1.35 },
  { at: .63,  drop: .52, back: -.16, spine: -1.12, head: -.06, arm: -.62, splay: .74, elbow: .72 },
  { at: .67,  drop: .54, back: -.14, spine: -1.06, head: .04, arm: -.70, splay: .78, elbow: .62 },
  { at: .73,  drop: .42, back: .04,  spine: -.72, head: .44,  arm: -.42, splay: .60, elbow: .90 },
  { at: .86,  drop: .22, back: .04,  spine: -.42, head: .20,  arm: -.10, splay: .44, elbow: .80 },
  { at: 1,    drop: 0,   back: 0,    spine: -.17, head: .25,  arm: .12,  splay: .34, elbow: .63 },
] as const;
type Key = Exclude<keyof typeof keys[number], "at">;
function keyed(cycle: number) {
  let i = 1;
  while (i < keys.length - 1 && cycle > keys[i].at) i++;
  const a = keys[i - 1], b = keys[i], t = smoothstep(cycle, a.at, b.at);
  return (name: Key) => lerp(a[name], b[name], t);
}

// Where a hoof is along the line of the attack, from where the body stood, and
// how high. Each lands ahead of the hips and stays until the other is down.
const braced = -.52, ahead = .5;
function hoof(rear: boolean, cycle: number, { distance, missed }: Butt, rest: number) {
  const steps = distance < 1.5 ? 2 : 3, progress = buttDrive(cycle), first = .12;
  const scrape = smoothstep(cycle, .07, .21);
  let along = rear ? lerp(rest, braced, scrape) : lerp(rest, first, scrape), lift = rear ? .05 * Math.sin(Math.PI * scrape) : 0;
  const place = (i: number) => lerp(first, distance + ahead, i / steps);
  const landing = (i: number) => i <= 0 ? 0 : i >= steps ? 1 : clamp((place(i) - ahead) / distance, .6 * i / steps, 1);
  for (let i = 1; i <= steps; i++) {
    // The last to land is always the front hoof.
    if (((steps - i) % 2 === 1) !== rear) continue;
    const t = clamp((progress - landing(i - 1)) / (landing(i) - landing(i - 1)), 0, 1);
    if (t <= 0) break;
    along = lerp(along, place(i), smoothstep(t, 0, 1));
    lift = (i === steps ? .34 : .20) * Math.sin(Math.PI * t);
  }
  if (rear && missed) {
    const t = smoothstep(cycle, stumble.from, stumble.to - .02);
    along = lerp(along, distance + stumble.distance + .38, t);
    lift += .20 * Math.sin(Math.PI * t);
  }
  return { along, lift };
}

// Laid over the standing pose.
const aims = [new Vector3(), new Vector3()];
export function poseButt(rig: BeastRig, cycle: number, side: number, butt: Butt) {
  const { hip, spine, head, root } = rig, at = keyed(cycle), size = root.scale.x;
  const weight = smoothstep(cycle, 0, .16) * (1 - smoothstep(cycle, .88, 1));
  const rear = side > 0 ? 1 : 0, travel = buttTravel(cycle, butt.distance, butt.missed) / size;
  root.updateMatrixWorld();
  for (const [i, aim] of aims.entries()) {
    root.worldToLocal(rig.feet[i].getWorldPosition(aim));
    const { along, lift } = hoof(i === rear, cycle, butt, -aim.z), sign = i ? 1 : -1;
    // Afterwards the hooves come back under the body one after the other.
    const gone = i === rear ? smoothstep(cycle, .93, 1) : smoothstep(cycle, .86, .94);
    const held = smoothstep(cycle, 0, .1) * (1 - gone);
    aim.x = lerp(aim.x, sign * .22, held);
    aim.y = lerp(aim.y, groundY + .223 + lift, held) + .1 * Math.sin(Math.PI * gone);
    aim.z = lerp(aim.z, travel - along, held);
  }
  const load = smoothstep(cycle, .1, .3) * (1 - smoothstep(cycle, .36, .5));
  const shake = smoothstep(cycle, .70, .76) * (1 - smoothstep(cycle, .86, .97)) * Math.sin((cycle - .70) * 62);
  const lean = butt.missed ? .30 * smoothstep(cycle, .70, .76) * (1 - smoothstep(cycle, .84, .94)) : 0;
  const mix = (from: number, to: number) => lerp(from, to, weight);
  hip.position.set(mix(hip.position.x, side * .05 * load), mix(hip.position.y, bestiary[ramForm].hip - at("drop") - .3 * lean),
    mix(hip.position.z, at("back")));
  hip.rotation.set(0, mix(hip.rotation.y, side * -.16 * load), mix(hip.rotation.z, 0));
  spine.rotation.set(mix(spine.rotation.x, at("spine") - lean), mix(spine.rotation.y, side * -.12 * load), mix(spine.rotation.z, .05 * shake));
  head.rotation.set(mix(head.rotation.x, at("head") + .5 * lean), mix(head.rotation.y, side * .26 * load + .26 * shake), mix(head.rotation.z, .16 * shake));
  rig.jaw.rotation.x = mix(rig.jaw.rotation.x, -.06 - .22 * smoothstep(cycle, .66, .74));

  const pump = .34 * Math.sin(Math.PI * 3 * buttDrive(cycle)) * (1 - smoothstep(cycle, .56, .60));
  for (let i = 0; i < 2; i++) {
    const sign = i ? 1 : -1, arm = rig.arms[i].rotation, fore = rig.forearms[i].rotation, swing = (i === rear ? 1 : -1) * pump;
    arm.set(mix(arm.x, at("arm") + swing), mix(arm.y, 0), mix(arm.z, sign * at("splay")));
    fore.set(mix(fore.x, at("elbow")), 0, mix(fore.z, -sign * .12));
    const inverse = hip.quaternion.clone().invert(), foot = rig.feet[i], thigh = rig.thighs[i], shin = rig.shins[i];
    solveLimb(thigh, shin, foot.position, aims[i].sub(hip.position).applyQuaternion(inverse), new Vector3(sign * .2, 0, -1));
    foot.quaternion.copy(thigh.quaternion).multiply(shin.quaternion).invert().multiply(inverse);
  }
}
