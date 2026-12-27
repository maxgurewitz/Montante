import * as T from "three";
import type { BossKind } from "./bestiary";
import type { RewardId } from "./bossRewards";
import type { Blow } from "./sever";

// What travels between two browsers and the room they share. The room runs
// the wave: spawns, enemy decisions, bosses, gifts and revivals. Each browser
// runs its own fighter, so what a player sees is what hits them. A blow one
// player lands is a "deed" that everyone else repeats.
export const protocol = 1;
export type Place = 0 | 1;
type Nums = number[];
const whole = (n: number, scale: number) => Math.round(n * scale) + 0;
const milli = (n: number) => whole(n, 1000) / 1000;
export const packPoint = (p: T.Vector3) => [milli(p.x), milli(p.y), milli(p.z)];
export const toPoint = (n: Nums, i = 0) => new T.Vector3(n[i], n[i + 1], n[i + 2]);

const packPatches = (list: T.Triangle[]) => list.flatMap(t => [...packPoint(t.a), ...packPoint(t.b), ...packPoint(t.c)]);
function toPatches(n: Nums) {
  const list: T.Triangle[] = [];
  for (let i = 0; i + 8 < n.length; i += 9) list.push(new T.Triangle(toPoint(n, i), toPoint(n, i + 3), toPoint(n, i + 6)));
  return list;
}

// A blow is sent in the space of the skin it struck. The other player's copy
// of that creature stands a few steps along in its motion, and the wound has
// to open in the same place on it.
export type WireBlow = { at: Nums; normal: Nums; travel: Nums; speed: number; edge: [number, number]; sweep: Nums };
const turned = (v: T.Vector3, m: T.Matrix4) => packPoint(v.clone().transformDirection(m));
export function packBlow(blow: Blow, space: T.Matrix4): WireBlow {
  const into = space.clone().invert();
  // The newest patches of a long follow-through decide where the body parts.
  return {
    at: packPoint(blow.point.clone().applyMatrix4(into)), normal: turned(blow.plane.normal, into), travel: turned(blow.travel, into),
    speed: milli(blow.speed), edge: [milli(blow.edgeFraction), blow.edgeSide], sweep: packTriangles(blow.sweep.slice(-14), into),
  };
}
export function toBlow(wire: WireBlow, space: T.Matrix4): Blow {
  const point = toPoint(wire.at).applyMatrix4(space);
  return {
    point, plane: new T.Plane().setFromNormalAndCoplanarPoint(toPoint(wire.normal).transformDirection(space), point),
    travel: toPoint(wire.travel).transformDirection(space), speed: wire.speed, edgeFraction: wire.edge[0], edgeSide: wire.edge[1],
    sweep: toTriangles(wire.sweep, space),
  };
}
const moved = (t: T.Triangle, m: T.Matrix4) => new T.Triangle(t.a.clone().applyMatrix4(m), t.b.clone().applyMatrix4(m), t.c.clone().applyMatrix4(m));
export const packTriangles = (list: T.Triangle[], into: T.Matrix4) => packPatches(list.map(t => moved(t, into)));
export const toTriangles = (n: Nums, space: T.Matrix4) => toPatches(n).map(t => moved(t, space));

export type TreeCut = { tree: string; ring: number; at: Nums; normal: Nums; travel: Nums; speed: number; damage: number };
// Something one fighter did that changes the shared world.
export type Deed =
  // A blow to one of the pack. skin is the struck bone.
  | { k: "hit"; id: number; away: [number, number, number]; damage: number; cut: number; carry: number; skin: number; blow: WireBlow; edge?: Nums;
      strike: number; ranged?: "pistol" | "bomb" }
  // A shove from a slam or the edge of a blast, without a wound.
  | { k: "push"; id: number; to: [number, number]; force: number; lateral: number; drop: number }
  | { k: "claw"; skin: number; head?: number; rest?: Nums; blow: WireBlow; edge: Nums; damage: number; first: boolean;
      strike: number; source: "sword" | "slam" | "blast" }
  | { k: "jolt"; skin: number; at: Nums; travel: Nums; force: number }
  | { k: "quake"; at: Nums; from: number; to: number }
  | { k: "shell"; ring: number; part: number; blow: WireBlow; edge: Nums; damage: number; strike: number;
      source: "sword" | "slam" | "blast"; ranged?: "pistol" | "bomb" }
  | { k: "reel"; ring: number; from: Nums }
  | { k: "wood"; cut: TreeCut }
  | { k: "slam"; at: Nums; radius: number; reach: number; tip: Nums }
  | { k: "bombs"; from: Nums; aims: Nums; times: Nums; strike: number }
  | { k: "shot"; from: Nums; along: Nums; span: number }
  | { k: "lift"; at: Nums; yaw: number; offers: RewardId[]; hold: boolean }
  | { k: "pick"; item: RewardId };

// Flags in a fighter's motion report.
export const Pose = { down: 1, cutting: 2, recovering: 4, spinning: 8, airborne: 16, busy: 32, mending: 64, thrown: 128, armed: 256 } as const;
// time, swing, revivals lived through, flags, health, x, y, z, yaw, speed x and z, gait, stride,
// camera position, target, zoom, aspect, yaw, then the posed joints.
export type Motion = Nums;
export const motionHead = 22;

// id, variant, x, z, yaw, hp, timer, cycle, attack number, move, side, heavy, reach, prey, speed x and z
export type EnemyReport = Nums;
export type Snapshot = {
  k: "world"; heard: [number, number]; wave: number; queued: number; size: number; kills: number;
  help: [number, number]; gifts: number; foes: EnemyReport[]; boss?: Nums[]; prey?: Place;
};
export type LiftSave = { at: Nums; yaw: number; offers: RewardId[]; age: number; item?: RewardId };
export type FighterSave = { at: Nums; yaw: number; health: number; down: boolean; lives: number; owned: RewardId[]; owed?: Nums; lift?: LiftSave };
export type BossSave = { kind: BossKind; at: [number, number, number] };
export type Stage = "gifts" | "fight";
// Everything a browser needs to step into a run that is already under way.
export type Entry = {
  k: "enter"; seat: Place; seed: number; wave: number; opening: boolean; kills: number; defeated: BossKind[]; last?: BossKind;
  fighters: [FighterSave, FighterSave]; boss?: BossSave; wounds: Deed[]; cuts: TreeCut[]; world: Snapshot;
};
export type RoomSave = {
  version: 1; seed: number; wave: number; stage: Stage; kills: number; health: [number, number];
  owned: [RewardId[], RewardId[]]; defeated: BossKind[]; last?: BossKind;
};

// Where the other person is: not here yet, playing, dropped a moment ago, or
// gone long enough that the game no longer waits for them.
export type Presence = "open" | "here" | "away" | "gone";
export type RoomNews =
  | { k: "seat"; protocol: number; code: string; token: string; seat: Place; seed: number }
  | { k: "room"; phase: "gathering" | "running"; seats: [Presence, Presence] }
  // Sent while nothing else is, so both ends can tell a quiet line from a dead one.
  | { k: "tick" }
  | { k: "refused"; why: "full" | "unknown" | "busy" | "version" };
export type WorldNews =
  | Snapshot | Entry
  | { k: "fight" }
  | { k: "wave"; wave: number; boss?: BossSave }
  | { k: "rest" }
  | { k: "withdraw" }
  | { k: "revived"; seat: Place }
  | { k: "fallen" }
  | { k: "frozen"; on: boolean }
  | { k: "enter-later" };
export type FromRoom = RoomNews | WorldNews | { k: "motion"; m: Motion } | { k: "deed"; by: Place; d: Deed };
export type ToRoom =
  | { k: "hello"; protocol: number; want: "invite" | "join" | "find" | "return"; code?: string; token?: string; seed: number }
  | { k: "motion"; m: Motion } | { k: "deed"; d: Deed } | { k: "begin" } | { k: "ready" } | { k: "again" } | { k: "leave" } | { k: "tick" };

// Joint angles rarely need more than a tenth of a degree.
const turnScale = 2048;
export function packPose(points: T.Vector3[], turns: T.Quaternion[], dials: number[], out: Nums) {
  for (const p of points) out.push(whole(p.x, 1000), whole(p.y, 1000), whole(p.z, 1000));
  for (const n of dials) out.push(whole(n, 1000));
  for (const q of turns) out.push(whole(q.x, turnScale), whole(q.y, turnScale), whole(q.z, turnScale), whole(q.w, turnScale));
  return out;
}
export function poseLength(points: number, dials: number, turns: number) { return 3 * points + dials + 4 * turns; }
export function mixPose(a: Nums, b: Nums, start: number, t: number, points: T.Vector3[], turns: T.Quaternion[], dials: number[]) {
  let i = start;
  const blend = (scale: number) => { const n = (a[i] + (b[i] - a[i]) * t) / scale; i++; return n; };
  for (const p of points) p.set(blend(1000), blend(1000), blend(1000));
  for (let d = 0; d < dials.length; d++) dials[d] = blend(1000);
  for (const q of turns) {
    // The same turn can be written with either sign. Take the short way round.
    const sign = a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2] + a[i + 3] * b[i + 3] < 0 ? -1 : 1;
    const part = () => { const n = a[i] + (sign * b[i] - a[i]) * t; i++; return n; };
    q.set(part(), part(), part(), part()).normalize();
  }
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
export const numbers = (list: unknown, least = 0, most = 400): list is Nums =>
  Array.isArray(list) && list.length >= least && list.length <= most && list.every(finite);
export function parse<M extends { k: string }>(text: string): M | undefined {
  try {
    const message = JSON.parse(text);
    return message && typeof message === "object" && typeof message.k === "string" ? message : undefined;
  } catch { return undefined; }
}

const vec = (n: unknown): n is Nums => numbers(n, 3, 3);
const wireBlow = (b: unknown): b is WireBlow => {
  const w = b as WireBlow;
  return !!w && vec(w.at) && vec(w.normal) && vec(w.travel) && finite(w.speed) && numbers(w.edge, 2, 2) && numbers(w.sweep, 0, 9 * 14);
};
const text = (s: unknown, most: number): s is string => typeof s === "string" && s.length <= most;
const small = (n: unknown, most = 12): n is number => finite(n) && n >= 0 && n <= most;
// The room checks every deed before it repeats it. A damaged or hostile
// message is dropped here and never reaches the other player.
export function soundDeed(d: Deed | undefined): d is Deed {
  if (!d) return false;
  switch (d.k) {
    case "hit": return finite(d.id) && numbers(d.away, 3, 3) && small(d.damage) && small(d.cut) && small(d.carry) && small(d.skin, 99) && wireBlow(d.blow)
      && (d.edge === undefined || numbers(d.edge, 18, 18)) && finite(d.strike);
    case "push": return finite(d.id) && numbers(d.to, 2, 2) && small(d.force) && small(d.lateral) && finite(d.drop);
    case "claw": return small(d.skin, 99) && (d.head === undefined || small(d.head, 2)) && (d.rest === undefined || vec(d.rest)) && wireBlow(d.blow)
      && numbers(d.edge, 18, 18) && small(d.damage) && finite(d.strike);
    case "jolt": return small(d.skin, 99) && vec(d.at) && vec(d.travel) && small(d.force);
    case "quake": return vec(d.at) && finite(d.from) && finite(d.to);
    case "shell": return small(d.ring, 99) && small(d.part, 399) && wireBlow(d.blow) && numbers(d.edge, 18, 18) && small(d.damage) && finite(d.strike);
    case "reel": return small(d.ring, 99) && vec(d.from);
    case "wood": return !!d.cut && text(d.cut.tree, 24) && small(d.cut.ring, 99) && vec(d.cut.at) && vec(d.cut.normal) && vec(d.cut.travel)
      && finite(d.cut.speed) && small(d.cut.damage);
    case "slam": return vec(d.at) && vec(d.tip) && small(d.radius, 20) && small(d.reach, 20);
    case "bombs": return vec(d.from) && numbers(d.aims, 3, 30) && numbers(d.times, 1, 10) && d.aims.length === 3 * d.times.length && finite(d.strike);
    case "shot": return vec(d.from) && vec(d.along) && small(d.span, 100);
    case "lift": return vec(d.at) && finite(d.yaw) && Array.isArray(d.offers) && d.offers.length <= 3 && d.offers.every(o => text(o, 40));
    case "pick": return text(d.item, 40);
    default: return false;
  }
}
