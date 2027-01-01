import { MathUtils, Vector3 } from "three";
import type { BeastMemory, BeastMoment, BeastRig } from "./beastPose";
import { apeFolk, folkBuild, hyenaFolk, ramFolk, wolfFolk } from "./beastfolk";
import { bestiary, crocForm } from "./bestiary";
import { trailOf } from "./bodyWeight";
import { solveLimb } from "./limbs";
import { groundY } from "./world";

// How the animals with a person's body carry their weight on two legs.
//
//   advanceFolk   distance -> phase of the walk. In place it runs on only until
//                 both feet stand where they belong
//   swayFolk      the weight goes from foot to foot, and the hips, the ribs and the skull with it
//   standFolk     a foot on the ground keeps its place in the world. One in the air
//                 is on its way to where the body will be when it lands. The hips
//                 come no higher than both legs allow
//
// A foot is in the first part of its step while it stands, `standing` of the
// whole, and in the air for the rest. The other is half a step behind.
const { clamp, damp, lerp, smoothstep: smooth } = MathUtils, { sin, cos, sqrt, PI, max, min, hypot } = Math;
interface Way {
  // How far each foot is from the middle.
  apart: number;
  // How far the hips sink over a loaded leg, or, below zero, rise over a stiff
  // one; how far they go to that side, turn with the stride and tip.
  give: number; shift: number; turn: number; tip: number;
  // How far the arms swing, and how the chest nods.
  arms: number; nod: number;
  // From the ankle to the ball of the foot, and how far the heel comes up.
  toe: readonly [number, number]; heel: number;
}
const ways: Record<number, Way> = {
  [ramFolk]:   { apart: .125, give: -.030, shift: .050, turn: .13, tip: .060, arms: .34, nod: .045, toe: [-.20, -.05], heel: .42 },
  [wolfFolk]:  { apart: .165, give: .040, shift: .045, turn: .20, tip: .060, arms: .58, nod: .055, toe: [-.19, -.15], heel: .55 },
  [hyenaFolk]: { apart: .150, give: .034, shift: .045, turn: .22, tip: .085, arms: .50, nod: .070, toe: [-.19, -.14], heel: .60 },
  [apeFolk]:   { apart: .125, give: .030, shift: .040, turn: .24, tip: .090, arms: .72, nod: .040, toe: [-.19, -.12], heel: .42 },
  [crocForm]:  { apart: .190, give: .012, shift: .050, turn: 0, tip: .050, arms: 0, nod: 0, toe: [-.20, -.14], heel: .50 },
};
const legOf = (look: number) => folkBuild[look].thigh + folkBuild[look].shin;

type Walk = Pick<BeastMemory, "stride" | "e" | "runs">;
// A step is short at a slow walk, and grows once a lunge outruns the usual pace.
function strideOf(look: number, { stride, e }: Walk) {
  const { pace, stride: usual } = bestiary[look], share = stride.speed[e] / pace;
  return usual * (.5 + .5 * min(1, share) + .5 * clamp(share - 1.3, 0, 1.2)) * (1 + .25 * stride.lope[e]);
}
export const folkStep = ({ look }: BeastRig, m: Walk) => strideOf(look, m);
function standing(look: number, { stride, e }: Walk) {
  const quick = stride.speed[e] / sqrt(9.8 * legOf(look) * bestiary[look].size);
  return lerp(lerp(.64, .53, smooth(quick, .55, 1.4)), .42, smooth(quick, 1.5, 2.4));
}
// Whether it is going anywhere.
const going = (look: number, { stride, e }: Walk) => smooth(stride.speed[e] / bestiary[look].pace, .04, .25);
// Whoever lopes on all fours brings the hind feet down almost together.
const partOf = (step: number, i: number, lope: number) => { const t = step + i * (.5 - .26 * lope); return t - Math.floor(t); };

// The hips of the long crocodile come round late, and its feet belong under them.
const hipsOff = (look: number, m: Walk) => look === crocForm ? trailOf(m, 0) : 0;
const spot = new Vector3(), upright = new Vector3(0, 1, 0);
function strayed(rig: BeastRig, m: Walk, i: number) {
  const { stride: { paws }, e } = m, off = hipsOff(rig.look, m);
  if (!paws.on[e * 4 + i]) return 0;
  rig.root.worldToLocal(spot.copy(paws.at.at(e * 4 + i)));
  if (off) spot.applyAxisAngle(upright, -off);
  // Its feet follow it round before they are much twisted.
  return hypot(spot.x - (i ? 1 : -1) * ways[rig.look].apart, spot.z) + (rig.look === crocForm ? .20 * Math.abs(turnOf(paws.yaw[e * 4 + i] - rig.root.rotation.y - off)) : 0);
}
export function advanceFolk(rig: BeastRig, m: Walk, distance: number, dt: number, lateral: number, forward: number, rhythm: number) {
  const { stride, e } = m, { look } = rig, speed = distance / max(.001, dt), still = stride.speed[e] < .12 * bestiary[look].pace;
  if (speed > .05) {
    stride.side[e] = still ? lateral : damp(stride.side[e], lateral, 9, dt);
    stride.forward[e] = still ? forward : damp(stride.forward[e], forward, 9, dt);
  }
  stride.speed[e] = damp(stride.speed[e], speed, 12, dt);
  stride.weight[e] = damp(stride.weight[e], clamp(speed / 2.6, 0, 1), 8, dt);
  // The wolf drops onto its hands once it runs straight ahead. A leap is quicker than that.
  const share = stride.speed[e] / bestiary[look].pace;
  if (look === wolfFolk) stride.lope[e] = damp(stride.lope[e], smooth(share, .78, .94) * (m.runs ? 1 : 1 - smooth(share, 1.3, 1.6)) * smooth(stride.forward[e], .5, .85), 5, dt);
  const travelled = distance / (2 * strideOf(look, m) * rig.size), stands = standing(look, m), phase = stride.step[e] + rhythm / (2 * PI);
  rig.root.updateMatrixWorld();
  const parts = [partOf(phase, 0, stride.lope[e]), partOf(phase, 1, stride.lope[e])], aloft = parts.some(t => t >= stands), far = max(strayed(rig, m, 0), strayed(rig, m, 1));
  // Set off with whichever foot is due next, and not by dragging both.
  if (still && speed > .3 && !aloft) stride.step[e] += min(...parts.map(t => stands - t)) + .001;
  else if (still && speed <= .3 && !aloft && far > .23) stride.step[e] += min(...parts.map(t => stands - t)) + .001;
  // A step it has begun is finished, however little of the way is left.
  else stride.step[e] += max(travelled, aloft ? dt * (1.25 + 2.4 * min(1, far)) * (1 - going(look, m)) : 0);
}

// Laid over the standing pose, before the legs.
export function swayFolk(rig: BeastRig, { stride, e }: BeastMoment, phase: number, calm: number) {
  const { hip, spine, head, look } = rig, way = ways[look], w = stride.weight[e] * calm, stands = standing(look, { stride, e });
  // Nought when the left foot lands, and the body is over it at `over`.
  const p = 2 * PI * phase, over = p - PI * stands, load = cos(2 * over), side = cos(over);
  hip.position.y -= way.give * w * load + .012 * w;
  hip.position.x -= way.shift * w * side;
  const turn = -way.turn * w * cos(p), tip = -way.tip * w * cos(over + .35);
  hip.rotation.y += turn; hip.rotation.z += tip;
  // The ribs turn against the hips a little late, and the skull undoes the rest.
  const ribs = 2.05 * way.turn * w * cos(p - .38), roll = 1.25 * way.tip * w * cos(over + .05), nod = -way.nod * w * cos(2 * over - .85);
  spine.rotation.y += ribs; spine.rotation.z += roll; spine.rotation.x += nod;
  head.rotation.y -= .85 * (ribs + turn); head.rotation.z -= .8 * (roll + tip); head.rotation.x -= nod + .035 * w * cos(2 * over - 1.5);
}
// How far forward an arm hangs: against the leg on its side, late at the elbow.
export function armSwing({ look }: BeastRig, { stride, e }: BeastMoment, phase: number, i: number) {
  const p = 2 * PI * (phase + i * .5), reach = ways[look].arms * stride.weight[e];
  return { upper: -reach * cos(p - .22), fore: -.55 * reach * cos(p - .85) + .30 * stride.weight[e] };
}

export interface Leap { landed: boolean; share: number; arc: number; height: number; side: number }
const aims = [new Vector3(), new Vector3()], land = new Vector3(), pole = new Vector3(), right = new Vector3(1, 0, 0), heels = [0, 0], toes = [0, 0];
const turnOf = (angle: number) => Math.atan2(sin(angle), cos(angle));
// Where a foot goes while the hips turn on the spot: how far round, how high, and
// how far it has left the place where it stood.
export interface Pivot { angle: number; lift: number; share: number }
export function standFolk(rig: BeastRig, m: BeastMoment, phase: number, brace: number, leap?: Leap, pivot?: readonly Pivot[]) {
  const { stride, e } = m, { paws } = stride, { hip, root, look } = rig, way = ways[look], leg = legOf(look), stands = standing(look, m);
  const step = strideOf(look, m), moving = going(look, m), w = stride.weight[e], flat = groundY + .223, off = hipsOff(look, m);
  root.updateMatrixWorld();
  for (const i of [0, 1]) {
    const sign = i ? 1 : -1, k = e * 4 + i, at = paws.at.at(k), air = paws.at.at(k + 2), aim = aims[i], t = partOf(phase, i, stride.lope[e]), q = clamp((t - stands) / (1 - stands), 0, 1);
    const set = (ahead: number, out: Vector3) => {
      const x = sign * (way.apart + .05 * brace) + ahead * stride.side[e] * moving;
      out.set(sign * max(.06, sign * x), flat, -ahead * stride.forward[e] * moving + sign * .05);
      return off ? out.applyAxisAngle(upright, off) : out;
    };
    // What was in the air a moment ago stands where it came down.
    const flies = pivot ? true : leap ? !leap.landed : q > 0;
    if (!flies && paws.on[k + 2]) { at.copy(air); paws.yaw[k] = root.rotation.y + off; paws.on[k + 2] = 0; }
    if (paws.on[k]) {
      root.worldToLocal(aim.copy(at));
      // Whatever carried it off, it is not going to stretch back there.
      if (hypot(aim.x, aim.z) > 1.35 * leg + .3) paws.on[k] = 0;
    }
    if (!paws.on[k]) { set(step * stands * (1 - 2 * min(1, t / stands)), aim); at.copy(root.localToWorld(land.copy(aim))); paws.yaw[k] = root.rotation.y + off; paws.on[k] = 1; }
    // It points the way it did when it came down, as far as the leg can turn.
    toes[i] = leap || pivot ? 0 : off + clamp(turnOf(paws.yaw[k] - root.rotation.y - off), -.9, .9) * (1 - smooth(q, 0, .8));
    aim.y = flat;
    heels[i] = 0;
    if (leap && !leap.landed) {
      const lead = sign === leap.side, off = smooth(leap.share, 0, .32);
      land.set(sign * (way.apart + .05), flat + leap.arc * (leap.height + (lead ? .30 : .16) * leg), sign * .05 + leap.arc * (lead ? -.32 : .46) * leg);
      aim.lerp(land, off);
      heels[i] = -.7 * leap.arc;
      root.localToWorld(air.copy(aim)); paws.on[k + 2] = 1;
      continue;
    }
    if (pivot) {
      const { angle, share, lift } = pivot[i], x = sign * way.apart * 1.35;
      land.set(x * cos(angle), flat, -x * sin(angle));
      aim.lerp(land, share).y += .20 * leg * lift;
      root.localToWorld(air.copy(aim).setY(0)); paws.on[k + 2] = 1;
      continue;
    }
    const rise = way.heel * w;
    if (flies) {
      set(step * (stands + 2 * (1 - q) * (1 - stands)), land);
      aim.lerp(land, smooth(q, 0, 1));
      root.localToWorld(air.copy(aim)); paws.on[k + 2] = 1;
      // A low body has less room to fold the leg in.
      const room = clamp((hip.position.y - flat) / leg * 1.7 - .45, .30, 1);
      aim.y += leg * (.055 + .085 * w) * room * sin(PI * q ** .85) ** 1.3;
      heels[i] = -rise * (1 - smooth(q, .05, .9)) - .42 * w * room * sin(PI * min(1, 1.35 * q)) ** 2 + .14 * w * smooth(q, .4, 1);
    } else heels[i] = -rise * smooth(t, .5 * stands, 1.12 * stands) / smooth(stands, .5 * stands, 1.12 * stands) + .14 * w * (1 - smooth(t, 0, .4 * stands));
    // It rolls over the ball of the foot, which stays where it is.
    const [down, out] = way.toe, c = cos(heels[i]), s = sin(heels[i]);
    aim.y += down - (down * c - out * s); aim.z += out - (down * s + out * c);
  }
  // Neither leg is longer than it is. Ease into that before it is quite straight.
  let top = Infinity;
  for (const [i, aim] of aims.entries()) {
    const sign = i ? 1 : -1, x = aim.x - hip.position.x - sign * folkBuild[look].pelvis, z = aim.z - hip.position.z, reach = .955 * leg;
    const t = partOf(phase, i, stride.lope[e]), lets = !m.mood || leap || pivot ? 0 : t < stands ? smooth(t, .5 * stands, .95 * stands) : 1 - smooth((t - stands) / (1 - stands), .2, .8);
    top = min(top, aim.y + .02 + sqrt(max(.09 * leg * leg, reach * reach - x * x - z * z)) + .6 * leg * lets);
  }
  const over = hip.position.y - top, soft = .09 * leg, sinks = over > soft ? over : over > -soft ? (over + soft) ** 2 / (4 * soft) : 0;
  // Whoever has somewhere to be runs faster than these legs can stride. The foot
  // behind comes off the ground then, and the hips stay up.
  hip.position.y -= m.mood && !leap ? .22 * leg * Math.tanh(sinks / (.22 * leg)) : sinks;
  const inverse = hip.quaternion.clone().invert();
  for (const [i, aim] of aims.entries()) {
    const foot = rig.feet[i], thigh = rig.thighs[i], shin = rig.shins[i];
    aim.sub(hip.position).applyQuaternion(inverse);
    // Its knees point forwards over the ground, however far the pelvis tips.
    pole.set(0, 1, 0).applyQuaternion(inverse).cross(right).normalize();
    pole.x += (i ? 1 : -1) * .16;
    solveLimb(thigh, shin, foot.position, aim, pole);
    foot.quaternion.copy(thigh.quaternion).multiply(shin.quaternion).invert().multiply(inverse);
    foot.rotateY(pivot ? pivot[i].angle : toes[i]);
    foot.rotateX(heels[i]);
  }
}
