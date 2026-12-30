import { MathUtils } from "three";
import { houndBones } from "./houndSculpt";

// Where the dog sets its feet. A foot that is down stays where it is on the
// ground, however the body goes on or turns above it. Then it lifts, and comes
// down where the body will want it next. So it walks round to turn about.

const { lerp, clamp, smoothstep, damp } = MathUtils, { sin, cos, PI, abs, hypot, min, max } = Math, tau = 2 * PI;
const wrap = (angle: number) => Math.atan2(sin(angle), cos(angle));
// Rather bigger than life, so that it can be told from the grass it runs in.
export const houndSize = 1.45;

const across = (name: "pawR" | "hockR") => Math.abs(houndBones.find(bone => bone.name === name)!.at[0]);
// The front left and right foot, and the hind left and right one. It faces -Z.
export const footings = [[0, -1], [0, 1], [1, -1], [1, 1]].map(([rear, side]) => ({
  rear: !!rear, side, x: side * across(rear ? "hockR" : "pawR"), z: rear ? .262 : -.222,
}));

// Where a foot is in its stride: it comes down at 0. At a walk one follows the
// other: a hind foot, then the front one on its side. At a trot they go in
// diagonal pairs, the hind foot a touch later, and at a run first the front feet,
// one just after the other, and then the back ones.
function tread(phase: number, walk: number, run: number, rear: boolean, side: number) {
  const trot = (rear === side > 0 ? 0 : .5) + (rear ? -.045 * (1 - walk) : .25 * walk), bound = (rear ? .52 : 0) + (side > 0 ? .11 : 0);
  return (((phase + lerp(trot, bound, run)) % 1) + 1) % 1;
}

export interface Foot {
  // Under its body, in the dog's own measure, and how far it points aside.
  x: number; z: number; yaw: number;
  // How high it is, and how far it is tipped onto its toes.
  lift: number; tip: number;
  down: boolean;
}
interface Step extends Foot {
  u: number;
  // On the ground: where it stands, where it left from, and when in its stride.
  atX: number; atZ: number; atYaw: number;
  fromX: number; fromZ: number; fromYaw: number; since: number;
}
// How far a foot may trail or lead the place under its joint.
const reach = .17, stretch = .235, farthest = .30;

// Which footfalls are heard. Two feet that land together make one beat, as one
// sees it: two to a stride at a trot and at a run, four at a walk.
export class Patter {
  private quiet = 1;
  // The foot that is heard now, if any.
  beat(dt: number, footfalls: readonly number[]): number | undefined {
    this.quiet += dt;
    if (!footfalls.length || this.quiet < .055) return;
    this.quiet = 0;
    return Math.min(...footfalls);
  }
}

export class HoundFeet {
  readonly feet: Step[] = footings.map(({ x, z }) => ({ x, z, yaw: 0, lift: 0, tip: 0, down: true, u: 0, atX: 0, atZ: 0, atYaw: 0, fromX: 0, fromZ: 0, fromYaw: 0, since: 0 }));
  // The feet that came down just now.
  readonly footfalls: number[] = [];
  // How far they have run, in radians, how much of it is a run, how fast it
  // goes and turns, and how far its front turns ahead of its hips.
  phase = 0;
  run = 0;
  go = 0;
  speed = 0;
  turn = 0;
  bend = 0;
  private vx = 0;
  private vz = 0;
  private x = 0;
  private z = 0;
  private yaw = 0;
  private known = false;
  private busy = false;

  forget() { this.known = false; }

  // `aloft` while it leaps.
  update(dt: number, x: number, z: number, yaw: number, aloft = false) {
    this.footfalls.length = 0;
    const moved = hypot(x - this.x, z - this.z);
    if (!this.known || moved > 1.5) {
      this.known = true; this.busy = false;
      this.vx = this.vz = this.turn = this.speed = this.bend = this.go = this.run = 0;
      Object.assign(this, { x, z, yaw });
      this.settle();
      return;
    }
    if (dt > 0) {
      this.vx = damp(this.vx, (x - this.x) / dt, 26, dt);
      this.vz = damp(this.vz, (z - this.z) / dt, 26, dt);
      this.turn = damp(this.turn, clamp(wrap(yaw - this.yaw) / dt, -14, 14), 26, dt);
    }
    Object.assign(this, { x, z, yaw });
    const { vx, vz, turn } = this, speed = this.speed = hypot(vx, vz), pace = speed + .42 * abs(turn);
    this.bend = damp(this.bend, clamp(.085 * turn, -.36, .36), 11, dt);
    this.run = damp(this.run, smoothstep(speed, 3.1, 5.7), 12, dt);
    this.go = damp(this.go, smoothstep(pace, .1, .9), 14, dt);
    if (aloft) { this.settle(); this.busy = false; return; }

    const { feet, run } = this, walk = 1 - smoothstep(speed, 1.1, 2.4), stand = lerp(lerp(.52, .64, walk), .34, run), moving = pace > .14;
    const lost = feet.map((foot, i) => {
      const home = this.home(i, 0);
      return hypot(foot.atX - home.x, foot.atZ - home.z) > .055 || abs(wrap(foot.atYaw - yaw)) > .22;
    });
    if (!moving && !lost.includes(true) && feet.every(foot => foot.down)) { this.busy = false; for (const foot of feet) this.show(foot); return; }
    if (!this.busy) {
      // It sets off with the front foot on the side it turns to.
      this.busy = true;
      const first = turn > 0 ? 0 : 1, { rear, side } = footings[first];
      this.phase = tau * (stand - .01 - tread(0, walk, run, rear, side));
      feet.forEach((foot, i) => { foot.u = tread(this.phase / tau, walk, run, footings[i].rear, footings[i].side); });
    }
    const cadence = moving ? min(5.8, 1.6 + 1.05 * speed + .62 * abs(turn)) : 2.6;
    this.phase += tau * dt * cadence;
    // Its short legs reach only so far. Faster than that, the ground slips by.
    const half = .5 * stand / cadence, share = min(1, lerp(reach, stretch, run) / max(1e-6, speed * half));
    feet.forEach((foot, i) => {
      const { rear, side } = footings[i], before = foot.u, u = foot.u = tread(this.phase / tau, walk, run, rear, side), wraps = before - u > .5;
      if (!foot.down && (wraps || u < stand)) {
        foot.down = true;
        foot.lift = foot.tip = 0;
        this.footfalls.push(i);
      }
      if (foot.down && u >= stand && u < .82 && (moving || lost[i])) {
        foot.down = false;
        foot.since = u;
        foot.fromX = foot.atX; foot.fromZ = foot.atZ; foot.fromYaw = foot.atYaw;
      }
      if (foot.down) {
        foot.atX += vx * (1 - share) * dt; foot.atZ += vz * (1 - share) * dt;
        foot.tip = (rear ? .55 : .40) * smoothstep(u / stand, .62, 1) * smoothstep(speed, .3, 1.6);
        this.hold(foot, i);
      } else {
        const s = (u - foot.since) / (1 - foot.since), over = s * s * (3 - 2 * s), left = (1 - u) / cadence;
        // Where it will be wanted in the middle of its next stand.
        const ahead = clamp(turn * (left + half), -.8, .8), home = this.home(i, ahead);
        const toX = home.x + vx * (left + half * share), toZ = home.z + vz * (left + half * share);
        foot.atX = lerp(foot.fromX, toX, over); foot.atZ = lerp(foot.fromZ, toZ, over);
        foot.atYaw = foot.fromYaw + wrap(yaw + ahead - foot.fromYaw) * over;
        const lively = smoothstep(speed, .2, 1.8), high = lerp(.036, rear ? .052 : .058, lively), limp = lerp(.45, 1, lively);
        foot.lift = sin(PI * s) * high;
        foot.tip = lerp((rear ? .55 : .40) * smoothstep(speed, .3, 1.6), 0, s) + sin(PI * s) * (rear ? .5 : 1.05) * limp;
      }
      this.show(foot);
    });
  }

  // Where a foot belongs under the body, on the ground, once it has turned by
  // `ahead`. The front feet go with the breast, the hind ones with the hips.
  private home(i: number, ahead: number) {
    const { x, z, rear } = footings[i], a = this.yaw + ahead + (rear ? -this.bend : this.bend), c = cos(a), s = sin(a);
    return { x: this.x + houndSize * (x * c + z * s), z: this.z + houndSize * (z * c - x * s) };
  }
  // A leg that can't reach any further takes its foot along.
  private hold(foot: Step, i: number) {
    const home = this.home(i, 0), dx = foot.atX - home.x, dz = foot.atZ - home.z, far = hypot(dx, dz);
    if (far > farthest) { foot.atX = home.x + dx / far * farthest; foot.atZ = home.z + dz / far * farthest; }
    foot.atYaw = this.yaw + clamp(wrap(foot.atYaw - this.yaw), -.8, .8);
  }
  private settle() {
    this.feet.forEach((foot, i) => {
      const home = this.home(i, 0);
      Object.assign(foot, { atX: home.x, atZ: home.z, atYaw: this.yaw, lift: 0, tip: 0, down: true });
      this.show(foot);
    });
  }
  // From the ground to the dog's own measure.
  private show(foot: Step) {
    const dx = (foot.atX - this.x) / houndSize, dz = (foot.atZ - this.z) / houndSize, c = cos(this.yaw), s = sin(this.yaw);
    foot.x = dx * c - dz * s; foot.z = dx * s + dz * c;
    foot.yaw = wrap(foot.atYaw - this.yaw);
  }
}
