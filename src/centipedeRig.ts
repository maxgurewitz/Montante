import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import { centipedeSkin, elderHinge, feelerRoot, pincerTip, stingPoint, type CentipedePart } from "./centipedeSculpt";
import type { Entity } from "./rules/ecs";
import { Crawler, crawlers, Facing, PartOf, Position, Ring, rings } from "./rules/schema";
import { Bones, Skeleton, type Joint, type JointShape, type JointTable } from "./skeleton";
import { groundY } from "./world";

// The skeleton of the centipede, and how its parts are posed.
//
// Nothing hangs from anything here. Every part stands in the world by itself,
// first those of the 32 rings, then a head and a tail for each of the eight
// crawlers that there can be:
//
//   ring     shell | stump right, left | upper arm, forearm, hand right | … left
//   crawler  neck | crown | nape | skull | jaw | feelers | pincers
//            tail shield | links | shanks | barbs
//
// Whatever has to last from one tick to the next is in the columns of the rings
// and crawlers. A pose either takes a step, which moves those columns on, or
// stands still and only shows what they already say.
const { sin, cos, PI } = Math;
const smooth = MathUtils.smoothstep;
const up = new Vector3(0, 1, 0);

// ---- The parts
const perRing = 9, perCrawler = 16, bodyParts = rings.size * perRing;
const sideNames = ["right", "left"];
class PartShape implements JointShape {
  readonly parent = -1;
  readonly at = new Vector3();
  readonly order = "YXZ";
  readonly name: string;
  constructor(readonly part: CentipedePart, readonly side = 1) { this.name = `${part}-${sideNames[side < 0 ? 1 : 0]}`; }
  // Carving one takes a while. The rules measure it, and the screen draws it.
  get skin() { return centipedeSkin(this.part, this.side); }
}
const shapes: PartShape[] = [];
for (let i = 0; i < rings.size; i++) {
  shapes.push(new PartShape("trunk"), new PartShape("stump"), new PartShape("stump", 1));
  for (const side of [1, -1]) shapes.push(new PartShape("upper"), new PartShape("forearm"), new PartShape("hand", side));
}
for (let i = 0; i < crawlers.size; i++) {
  for (const part of ["neck", "crown", "napePlate", i ? "broodSkull" : "skull", "jaw"] as const) shapes.push(new PartShape(part));
  for (const part of ["feeler", "pincer"] as const) shapes.push(new PartShape(part, -1), new PartShape(part));
  shapes.push(new PartShape("tailShield"));
  for (const part of ["tailLink", "tailShank", "barb"] as const) shapes.push(new PartShape(part), new PartShape(part));
}
export const centipedeSkeleton = new Skeleton<PartShape>(shapes);

// The same parts by name, on the joints of the rules or the meshes of the screen.
export function centipedeParts<P>(parts: readonly P[]) {
  return {
    rings: Array.from({ length: rings.size }, (_, i) => {
      const [shell, right, left, ...arms] = parts.slice(i * perRing, (i + 1) * perRing);
      return { shell, stumps: [right, left], arms: [arms.slice(0, 3), arms.slice(3)] };
    }),
    heads: Array.from({ length: crawlers.size }, (_, i) => {
      const first = bodyParts + i * perCrawler, all = parts.slice(first, first + 9), [neck, crown, nape, skull, jaw] = all;
      return { all, neck, crown, nape, skull, jaw, feelers: all.slice(5, 7), pincers: all.slice(7) };
    }),
    tails: Array.from({ length: crawlers.size }, (_, i) => {
      const first = bodyParts + i * perCrawler + 9, all = parts.slice(first, first + 7);
      return { all, shield: all[0], links: all.slice(1, 3), shanks: all.slice(3, 5), barbs: all.slice(5) };
    }),
  };
}
type Parts<P> = ReturnType<typeof centipedeParts<P>>;
export type RingParts<P = Joint> = Parts<P>["rings"][number];
export type HeadParts<P = Joint> = Parts<P>["heads"][number];
export type TailParts<P = Joint> = Parts<P>["tails"][number];
export class CentipedeRig {
  readonly bones: Bones;
  readonly rings: readonly RingParts[];
  readonly heads: readonly HeadParts[];
  readonly tails: readonly TailParts[];
  constructor(table?: JointTable, first?: number) {
    this.bones = new Bones(centipedeSkeleton, table, first);
    ({ rings: this.rings, heads: this.heads, tails: this.tails } = centipedeParts(this.bones.joints));
  }
  ring(e: Entity) { return this.rings[e - rings.first]; }
  head(crawler: Entity) { return this.heads[crawler - crawlers.first]; }
  tail(crawler: Entity) { return this.tails[Crawler.tail[crawler]]; }
}
export const ringsOf = (crawler: Entity) => PartOf.from(crawler);
// Arm 0 is on the right and arm 1 on the left.
export const armOf = (ring: Entity, arm: number) => ring * 2 + arm;
export const sideOf = (arm: number) => arm ? -1 : 1;

// ---- Laying a part between two points
interface Placed { readonly position: Vector3; readonly quaternion: Quaternion; readonly scale: Vector3 }
const along = new Vector3(), across = new Vector3(), vertical = new Vector3(), basis = new Matrix4();
// Keep the dorsal surface on the outside of the bend. A fixed up-vector
// flips a link when the raised tail passes through vertical.
export function span({ position, quaternion, scale }: Placed, start: Vector3, end: Vector3, width: number, heading: number) {
  along.subVectors(end, start);
  const length = along.length();
  position.copy(start);
  if (length < .00001) {
    quaternion.identity();
    scale.setScalar(.0001);
    return;
  }
  along.divideScalar(length);
  across.set(cos(heading), 0, -sin(heading));
  vertical.crossVectors(along, across).normalize();
  across.crossVectors(vertical, along);
  scale.set(width, width, length);
  quaternion.setFromRotationMatrix(basis.makeBasis(across, vertical, along));
}

// ---- An arm
export const handScale = .5;
const contact = .62;
const reachCenter = new Vector3(), target = new Vector3(), shoulder = new Vector3(), elbow = new Vector3();
// Carry the palm on through its step. True when it has just come down.
function stepPalm(a: number, t: number, swing: number, lift: number, scale: number, fold: number, direction: Vector3) {
  const { arms } = Ring, palm = arms.palm.at(a), start = arms.start.at(a);
  // Reach ahead of this ring's travel, including sideways during a
  // lash. The palm stays on that patch as the shoulder pulls past it.
  target.copy(reachCenter).addScaledVector(direction, .56 * scale);
  if (!arms.initialized[a]) {
    palm.copy(target);
    start.copy(palm);
    arms.initialized[a] = 1;
  }
  const landed = !arms.planted[a] && t < contact;
  if (t < contact) {
    if (landed) palm.copy(target);
    start.copy(palm);
  } else {
    palm.lerpVectors(start, target, smooth(swing, 0, 1));
    palm.y += lift * .207 * scale;
  }
  arms.planted[a] = Number(t < contact);
  // A sudden turn, a split or a pounce can carry a shoulder beyond
  // its reach. Let only that hand slip until the next planted step.
  palm.sub(reachCenter).clampLength(0, .79 * scale).add(reachCenter);
  palm.lerp(reachCenter, fold);
  return landed;
}
function poseArm([upper, forearm, hand]: readonly Joint[], shell: Joint, e: Entity, arm: number, yaw: number, scale: number, fold: number,
    ripple: number, still: boolean) {
  const k = sideOf(arm), direction = Ring.direction.at(e), palm = Ring.arms.palm.at(armOf(e, arm));
  const t = (Ring.phase[e] + (k === 1 ? .5 : 0)) % 1, swing = Math.max(0, (t - contact) / (1 - contact));
  const lift = sin(PI * swing) * direction.length(), spread = 1.33 - .49 * fold, outward = yaw + k * 1.21;
  shoulder.set(.526 * k, -.074, .08).multiplyScalar(scale).applyQuaternion(shell.quaternion).add(shell.position);
  reachCenter.set(k * spread * scale, 0, (.12 - .38 * fold) * scale).applyAxisAngle(up, yaw).add(shell.position);
  reachCenter.y = groundY + .068 * handScale * scale;
  const landed = !still && stepPalm(armOf(e, arm), t, swing, lift, scale, fold, direction);
  elbow.lerpVectors(shoulder, palm, .54);
  const reach = Math.hypot(palm.x - shoulder.x, palm.z - shoulder.z) / scale, pull = Math.min(t / contact, 1);
  elbow.y += scale * (.165 + .33 * Math.sqrt(Math.max(.01, 1 - (reach / 1.64) ** 2)) + .105 * lift - .4 * fold);
  elbow.x += scale * (.36 * sin(outward) - .41 * sin(yaw));
  elbow.z += scale * (.36 * cos(outward) - .41 * cos(yaw));
  elbow.addScaledVector(direction, -.24 * scale * sin(PI * pull));
  hand.position.copy(palm);
  // Pass weight from one side to the other without moving the planted
  // contacts used by the walking gait. The unloaded hand curls up.
  const flex = k * ripple, curl = Math.max(0, flex) ** 2;
  if (ripple) {
    elbow.y += scale * .16 * flex;
    elbow.x += scale * (.12 * ripple * cos(yaw) + .24 * flex * sin(yaw));
    elbow.z += scale * (.24 * flex * cos(yaw) - .12 * ripple * sin(yaw));
    hand.position.y += scale * .17 * curl;
    hand.position.x -= scale * .18 * curl * sin(outward);
    hand.position.z -= scale * .18 * curl * cos(outward);
  }
  span(upper, shoulder, elbow, scale, outward);
  span(forearm, elbow, hand.position, scale, outward);
  hand.scale.setScalar(scale * handScale);
  hand.rotation.set(.24 * lift - .12 * lift * cos(PI * swing) - .86 * fold + .38 * curl, yaw + k * (.6 + .3 * lift + .21 * curl), -.22 * k * lift);
  return landed;
}
// Shoulder, elbow, wrist and knuckles.
export function armPoints([upper, forearm, hand]: readonly Joint[]) {
  const knuckles = new Vector3(0, 0, .44 * hand.scale.x).applyQuaternion(hand.quaternion).add(hand.position);
  return [upper.position.clone(), forearm.position.clone(), hand.position.clone(), knuckles];
}
export function poseStump(stump: Joint, shell: Joint, side: number) {
  stump.position.set(.686 * side, -.033, .084).multiplyScalar(shell.scale.x).applyQuaternion(shell.quaternion).add(shell.position);
  stump.quaternion.copy(shell.quaternion);
  stump.rotateY(side * PI / 2);
  stump.scale.copy(shell.scale);
}

// ---- A ring
function stepRing(e: Entity, dt: number, size: number) {
  const pos = Position.at(e), prior = Ring.prior.at(e), direction = Ring.direction.at(e), travel = direction.subVectors(pos, prior).length();
  Ring.pace[e] = dt > 0 ? travel / dt : 0;
  direction.divideScalar(Math.max(travel, dt * .65, .00001));
  prior.copy(pos);
  Ring.phase[e] = (Ring.phase[e] + Math.min(.30, travel / (1.83 * size))) % 1;
  Ring.recoil[e] = Math.max(0, Ring.recoil[e] - dt * 2.6);
}
export interface RingPose { dt: number; size: number; time: number; lift: number; fold: number; ripple: number; still: boolean; seen: boolean }
// Which hand has just come down at a walk, or -1. `shift` is how far the body
// was pushed after its hands had been placed.
export function poseRing({ shell, stumps, arms }: RingParts, e: Entity, shift: Vector3, { dt, size, time, lift, fold, ripple, still, seen }: RingPose) {
  if (!still) stepRing(e, dt, size);
  const yaw = Facing.yaw[e], beat = 2 * PI * Ring.phase[e], hit = sin(PI * Ring.recoil[e]), { present } = Ring.arms;
  // Without one arm, the ring rolls toward that side.
  let missing = 0;
  for (let arm = 0; arm < 2; arm++) if (!present[armOf(e, arm)]) missing += sideOf(arm);
  shell.position.copy(Position.at(e)).sub(shift);
  // The underside of the abdominal loft reaches about .47 below its
  // center. Keep it grazing the soil even at the top of a pull.
  Ring.height[e] = shell.position.y = groundY + size * (.442 + lift + .009 * cos(beat * 2) + .007 * sin(3 * time + beat) - .055 * hit - .22 * fold);
  if (ripple) {
    shell.position.x += .165 * size * ripple * cos(yaw);
    shell.position.z -= .165 * size * ripple * sin(yaw);
  }
  shell.rotation.set(-lift * .22, yaw, .103 * sin(beat) + .14 * ripple - missing * (.105 + .36 * hit) + fold * 1.91);
  shell.scale.setScalar(size);
  shell.visible = seen;
  let plant = -1;
  for (let arm = 0; arm < 2; arm++) {
    const whole = present[armOf(e, arm)] === 1;
    stumps[arm].visible = seen && !whole;
    for (const part of arms[arm]) part.visible = seen && whole;
    if (!whole) poseStump(stumps[arm], shell, sideOf(arm));
    else if (poseArm(arms[arm], shell, e, arm, yaw, size, fold, ripple, still) && Ring.pace[e] > .35 && !fold) plant = arm;
  }
  return plant;
}

// ---- A head
const nape = new Vector3(), crest = new Vector3();
export interface HeadPose {
  time: number; size: number; load: number; snap: number; close: number; fold: number;
  // How it holds itself while it shows off, or drags somebody away.
  display?: { tension: number; turn: number; clench: number };
}
// The mouth below the skull. `gape` is how far the jaw has dropped.
const mouthAt = (skull: Matrix4, gape: number, out: Vector3) => out.set(0, -.262 - .145 * gape, .45).applyMatrix4(skull);
export const pincerPoint = (pincer: Matrix4, i: number, out: Vector3) =>
  out.set((i ? 1 : -1) * pincerTip[0], pincerTip[1], pincerTip[2]).applyMatrix4(pincer);
const hinge = new Quaternion();
// Find the mouth on parts that were laid out from a snapshot.
export function findMouth(skull: Placed & { matrix: Matrix4 }, jaw: Placed, out: Vector3) {
  const { x, w } = hinge.copy(skull.quaternion).invert().multiply(jaw.quaternion);
  return mouthAt(skull.matrix, 2 * Math.atan(x / w), out);
}
export function poseHead({ neck, crown, nape: plate, skull, jaw, feelers, pincers }: HeadParts, e: Entity, front: Entity, shell: Joint,
    { time, size, load, snap, close, fold, display }: HeadPose) {
  const growth = smooth(Crawler.headAge[e], .04, .51), r = size * (.015 + .985 * growth);
  const tense = display?.tension ?? 0, clench = display?.clench ?? 0, facing = Facing.yaw[front];
  const turn = tense * (display?.turn ?? 0), yaw = facing + turn, bend = 1 - cos(turn), recoil = sin(PI * Ring.recoil[front]);
  // Pivot at the collar instead of swinging the whole head around the
  // center of the first ring. Keep the socket offset as a new head grows.
  const socket = .23 * shell.scale.x, reach = MathUtils.lerp(socket + (.69 - .095 * load) * r, 1.55 * r, snap);
  // Extend the outside of the bend so the ear clears the arm socket.
  skull.position.set(r * (.037 * sin(time * 4) * (1 - tense) + .54 * sin(turn)), 0,
    reach + r * (.09 * clench + .35 * bend + .082 * recoil * load)).applyAxisAngle(up, facing).add(shell.position);
  skull.rotation.set(-.11 - .29 * load + .225 * snap - .20 * recoil + .64 * fold - .18 * tense + .09 * clench, yaw + .048 * sin(2 * time) * (1 - tense),
    .103 * cos(time * 1.88) * (1 - tense) + .19 * recoil + 1.45 * fold);
  skull.scale.set(1.34 * r, 1.07 * r, 1.19 * r);
  skull.updateMatrix();
  jaw.position.set(...elderHinge).applyMatrix4(skull.matrix);
  jaw.scale.copy(skull.scale);
  jaw.quaternion.copy(skull.quaternion);
  const gape = MathUtils.lerp(.164 + .056 * sin(time * 5) + .55 * load + .20 * (snap - close) + .21 * recoil, .62 - .55 * clench, tense);
  jaw.rotateX(gape);
  // Use the two low corners of the moving chin as ground contacts.
  // Opening the jaw rocks the head up just enough to clear the soil.
  jaw.updateMatrix();
  const m = jaw.matrix.elements, chin = m[13] - .183 * m[5] - .061 * Math.abs(m[1]) + Math.min(.25 * m[9], .296 * m[9]);
  const clearance = r * (.082 + .014 * sin(3 * time) + .064 * load), lift = (groundY + clearance - chin) * growth * (1 - fold);
  skull.position.y += lift;
  jaw.position.y += lift;
  skull.updateMatrix();
  const collar = Math.min(shell.scale.x, r);
  crest.set(0, -.1, -.308).applyMatrix4(skull.matrix);
  span(neck, shell.position, crest, collar, yaw);
  // Fold the soft neck down as the chin draws back. The nape plate
  // pivots downward here, even while the shoulders are rising.
  const tuck = load * (1 - snap);
  neck.scale.x *= 1 - .92 * bend;
  neck.scale.y *= .83 - .48 * tuck;
  neck.position.y -= r * (.108 * tuck + .05 * recoil + .092 * bend);
  // Keep the entire lip in skull space through roll, jaw lift and growth.
  crown.position.copy(skull.position);
  crown.quaternion.copy(skull.quaternion);
  crown.scale.copy(skull.scale);
  crest.set(0, .205 + .032 * snap - .038 * tuck - .034 * recoil, -.434 - .078 * tuck).applyMatrix4(skull.matrix);
  // The collar can roll hard to one side after losing an arm. Slide
  // inside the socket on the spine axis so its lip can't lever the
  // nape plate sideways through the lower edge behind either ear.
  nape.set(0, .192 - .044 * tuck, .082 + .04 * tuck).multiplyScalar(shell.scale.x).applyAxisAngle(up, facing).add(shell.position);
  span(plate, nape, crest, collar, yaw);
  plate.scale.x *= .92 - 1.06 * bend;
  Crawler.skull.at(e).copy(skull.position);
  mouthAt(skull.matrix, gape, Crawler.mouth.at(e));
  for (let i = 0; i < 2; i++) {
    const p = pincers[i], f = feelers[i], k = i === 0 ? -1 : 1;
    // A quick lift, smaller counter-flick, then a pause. Offset both
    // clocks so the two brows rarely probe at the same time.
    const beat = time * (1.47 + i * .34) + .117 * sin(4 * time + i) + i * .54, t = beat - Math.floor(beat);
    const flick = (smooth(t, 0, .102) - smooth(t, .102, .33) - .42 * (smooth(t, .21, .33) - smooth(t, .33, .48))) * (.76 + .24 * sin(beat * 2.64));
    const twitch = (.067 * sin(time * 4.7 + i * 2.3) + .23 * flick) * (1 - fold);
    f.position.set(k * feelerRoot[0], feelerRoot[1], feelerRoot[2]).applyMatrix4(skull.matrix);
    f.scale.copy(skull.scale);
    f.quaternion.copy(skull.quaternion);
    f.rotateY(k * (twitch + .25 * load - .18 * snap + .19 * tense - .12 * clench));
    f.rotateZ(k * (twitch * .95 + .064 * sin(time * 2.1 + i) * (1 - fold) + .14 * recoil - .35 * fold));
    // Hinge behind the teeth. Follow the gap between the jaws as they
    // open, then bring the little hooks together in front of the lips.
    p.position.set(k * .092, -.259 - .11 * gape, .362 + .039 * snap).applyMatrix4(skull.matrix);
    p.scale.setScalar(r * 1.19);
    p.quaternion.copy(skull.quaternion);
    p.rotateX(.14 + .41 * gape + .025 * sin(time * 4 + i) - .105 * close);
    const spread = .127 + .038 * sin(time * 5) + .49 * load + .24 * snap - .36 * close;
    p.rotateY(k * MathUtils.lerp(spread, .004 + .72 * (1 - clench), tense));
  }
}

// ---- A tail
const base = new Vector3(), knee = new Vector3(), ankle = new Vector3(), end = new Vector3(), ahead = new Vector3(), sideways = new Vector3();
const fork = new Vector3();
// Clip a sweep at the first shield on its path. Allow each branch to
// fold independently so the outside hook can still finish its swing.
function clearSpine(body: readonly Entity[], shift: Vector3, skull: Vector3, size: number) {
  const dx = end.x - base.x, dz = end.z - base.z, length2 = dx * dx + dz * dz;
  let t = 1;
  for (let j = -1; j < body.length; j++) {
    const x = base.x - (j < 0 ? skull.x : Position.x[body[j]] - shift.x), z = base.z - (j < 0 ? skull.z : Position.z[body[j]] - shift.z);
    const along = -(dx * x + dz * z);
    if (along <= 0) continue;
    const radius = (j === body.length - 1 ? .78 : 1.04) * size, gap = x * x + z * z - radius * radius, disc = along * along - length2 * gap;
    if (disc > 0) t = Math.min(t, Math.max(0, gap / (along + Math.sqrt(disc))));
  }
  end.x = base.x + t * dx;
  end.z = base.z + t * dz;
}
// The points of the hooks, on parts that were laid out from a snapshot.
export const hookPoint = (barb: Matrix4, out: Vector3) => out.set(...stingPoint).applyMatrix4(barb);
export interface TailPose { time: number; size: number; load: number; thrust: number; fold: number; lash: number }
export function poseTail({ shield, links, shanks, barbs }: TailParts, e: Entity, body: readonly Entity[], shift: Vector3, shell: Joint,
    { time, size, load, thrust, fold, lash }: TailPose) {
  const growth = .015 + .985 * smooth(Crawler.tailAge[e], .015, .47), r = size * growth, rest = (1 - load) * (1 - thrust) * (1 - fold);
  const yaw = Crawler.tailYaw[e] + .105 * sin(3.27 * time) * rest, aim = Crawler.stingTarget.at(e);
  ahead.set(0, 0, 1).applyAxisAngle(up, yaw);
  sideways.set(cos(yaw), 0, -sin(yaw));
  // The black terminal plate stays in line with the abdomen while the
  // two red sockets pivot and the amber joints spread apart above it.
  const spine = Facing.yaw[body[body.length - 1]] + PI;
  fork.set(0, -.088, .965).multiplyScalar(r).applyAxisAngle(up, spine).add(shell.position);
  span(shield, shell.position, fork, r, spine);
  for (let i = 0; i < 2; i++) {
    const k = i * 2 - 1, tremor = sin(time * 6.3 + k * 1.52) + .39 * sin(time * 13.4 + k * .5);
    base.set(k * .204, -.016, -.102).multiplyScalar(r).applyAxisAngle(up, spine).add(fork);
    end.copy(fork).addScaledVector(ahead, r * (1.96 - .85 * load + .096 * rest * tremor));
    end.y = groundY + r * (.187 + .092 * rest * tremor + 1.46 * load) + (fork.y - groundY) * (1 - growth);
    end.lerp(aim, thrust).addScaledVector(sideways, k * r * ((1.01 + .09 * rest * tremor + .28 * load) * (1 - thrust) + .208 * thrust) * (1 - .65 * fold));
    clearSpine(body, shift, Crawler.skull.at(e), r);
    // Lead the sweep with the knee and snap the distal hook after it.
    knee.lerpVectors(base, end, .42);
    knee.addScaledVector(sideways, r * (k * (.13 + .29 * load) - lash * .52 * (load + thrust)));
    knee.y += r * (1 - fold) * (.80 + .058 * rest * tremor + .23 * load - .54 * thrust);
    ankle.lerpVectors(knee, end, .55);
    ankle.addScaledVector(sideways, r * (.103 * k - lash * .14 * thrust));
    ankle.y += r * (1 - fold) * (.188 + .09 * load - .133 * thrust);
    span(links[i], base, knee, r, yaw);
    span(shanks[i], knee, ankle, r, yaw);
    span(barbs[i], ankle, end, r, yaw);
    barbs[i].updateMatrix();
    hookPoint(barbs[i].matrix, Crawler.tips.at(e * 2 + i));
  }
  Crawler.fork.at(e).copy(fork);
}
