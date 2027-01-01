import { MathUtils, Vector3 } from "three";
import type { BeastMoment, BeastRig } from "./beastPose";
import { bestiary, buttDrive, isFolk } from "./bestiary";
import { flingArms, settleBody } from "./bodyWeight";
import { solveLimb } from "./limbs";
import { groundY } from "./world";

// The ram's headbutt. One hoof scrapes back, the horns come down, and a few low
// steps carry them into the blow. The hips stop on the front hoof and the neck
// finishes the motion.
const { clamp, lerp, smoothstep } = MathUtils, { min } = Math;

// A miss leaves nothing to stop it, so it stumbles on for one more step. This
// begins after the last moment that could still have hit.
const stumble = { from: .74, to: .88, distance: .5 } as const;
export const stumbleTravel = (cycle: number) => stumble.distance * smoothstep(cycle, stumble.from, stumble.to);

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
  const a = keys[i - 1], b = keys[i], span = b.at - a.at, t = clamp((cycle - a.at) / span, 0, 1), u = 1 - t;
  // It goes through them without a stop, except where it turns back.
  return (name: Key) => t * t * (3 - 2 * t) * b[name] + u * u * (3 - 2 * u) * a[name] + span * t * u * (u * slope(i - 1, name) - t * slope(i, name));
}
function slope(i: number, name: Key) {
  if (i <= 0 || i >= keys.length - 1) return 0;
  const [a, b, c] = [keys[i - 1], keys[i], keys[i + 1]], before = (b[name] - a[name]) / (b.at - a.at), after = (c[name] - b[name]) / (c.at - b.at);
  return before * after <= 0 ? 0 : 2 * before * after / (before + after);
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
export function poseButt(rig: BeastRig, m: BeastMoment, cycle: number, side: number, butt: Butt) {
  const { hip, spine, head, root } = rig, at = keyed(cycle), size = root.scale.x;
  const weight = smoothstep(cycle, 0, .16) * (1 - smoothstep(cycle, .88, 1));
  const rear = side > 0 ? 1 : 0, travel = (butt.distance * buttDrive(cycle) + (butt.missed ? stumbleTravel(cycle) : 0)) / size;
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
  // The one with a person's body winds its ribs up against its hips, over one
  // haunch, and lets go from the hoof upwards. The blow comes back down its spine.
  const own = isFolk(rig.look), wound = own ? load : 0, freed = own ? smoothstep(cycle, .53, .61) * (1 - smoothstep(cycle, .70, .84)) : 0, follow = own ? smoothstep(cycle, .57, .64) * (1 - smoothstep(cycle, .74, .90)) : 0;
  const jar = own ? smoothstep(cycle, .625, .64) * (1 - smoothstep(cycle, .64, .72)) * (butt.missed ? .3 : 1) : 0;
  const mix = (from: number, to: number) => lerp(from, to, weight), stood = hip.position.y;
  hip.position.set(mix(hip.position.x, side * (.05 * load + .07 * wound - .08 * freed)), mix(hip.position.y, bestiary[rig.look].hip - at("drop") - .3 * lean - .05 * jar),
    mix(hip.position.z, at("back") + .10 * jar));
  hip.rotation.set(0, mix(hip.rotation.y, side * (-.16 * load - .20 * wound + .30 * freed)), mix(hip.rotation.z, side * (.12 * wound - .12 * freed)));
  spine.rotation.set(mix(spine.rotation.x, at("spine") - lean + .20 * jar), mix(spine.rotation.y, side * (-.12 * load + .42 * wound - .52 * follow) - .14 * shake * Number(own)), mix(spine.rotation.z, .05 * shake + side * (.20 * wound - .24 * follow)));
  head.rotation.set(mix(head.rotation.x, at("head") + .5 * lean), mix(head.rotation.y, side * (.26 * load - .24 * wound + .20 * follow) + .26 * shake), mix(head.rotation.z, .16 * shake + side * (.18 * follow - .14 * wound)));
  if (own) settleBody(rig, m, 24 + 26 * Math.max(freed, jar), 1 - weight);
  // It may have come to a halt with its legs far apart, and gets up from there.
  if (m.mood) hip.position.y = min(hip.position.y, lerp(stood, hip.position.y, weight));
  rig.jaw.rotation.x = mix(rig.jaw.rotation.x, -.06 - .22 * smoothstep(cycle, .66, .74));

  const pump = .34 * Math.sin(Math.PI * 3 * buttDrive(cycle)) * (1 - smoothstep(cycle, .56, .60));
  for (let i = 0; i < 2; i++) {
    const sign = i ? 1 : -1, arm = rig.arms[i].rotation, fore = rig.forearms[i].rotation, swing = (i === rear ? 1 : -1) * pump;
    arm.set(mix(arm.x, at("arm") + swing), mix(arm.y, 0), mix(arm.z, sign * at("splay")));
    fore.set(mix(fore.x, at("elbow")), 0, mix(fore.z, -sign * .12));
    if (own && i) flingArms(rig, m, .7);
    const inverse = hip.quaternion.clone().invert(), foot = rig.feet[i], thigh = rig.thighs[i], shin = rig.shins[i];
    solveLimb(thigh, shin, foot.position, aims[i].sub(hip.position).applyQuaternion(inverse), new Vector3(sign * .2, 0, -1));
    foot.quaternion.copy(thigh.quaternion).multiply(shin.quaternion).invert().multiply(inverse);
  }
}
