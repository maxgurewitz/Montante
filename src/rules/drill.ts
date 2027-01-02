import { bodyRadius, heading } from "./footing";
import { poseEnemy, skullOf } from "./bodies";
import { addEnemy } from "./enemies";
import { destroy, type Entity } from "./ecs";
import { healthOf, isStanding, maxHealth, setYaw, steady, swingOf } from "./fighter";
import { type Foe, formOf } from "./fixtures";
import { cutShort } from "./flow";
import { viewOf } from "./input";
import { land } from "./land";
import { perform } from "./moves";
import { comingAt, slidePast } from "./relics";
import { arena, Drill, Drawing, Enemy, Facing, fighterAt, flying, Health, Knocked, Leaping, living, Position, Reeling, Runner, Study, Sword, Velocity, Wave, Whirling } from "./schema";
import { step } from "./time";
import { wood } from "./wood";

// A demonstration of one strike. Somebody stands where it needs them and waits for
// it, and the ordinary rules do the rest. Whoever lives through it is put back for
// another, and the next one begins from the other guard.
const settles = .45, rests = .8;
// He stands across the picture, so that the arms and the hilt can be seen.
const across = 1;
type Shown = NonNullable<ReturnType<typeof Study.shown.of>>;
interface Setup {
  // Who it can be shown on, the usual one first.
  foes: readonly Foe[];
  // How far away they stand.
  apart: number;
  // That is how far its head is, and not its middle.
  head?: true;
  // How much he has left of his health.
  health?: number;
  // One blow is enough for them.
  falls?: true;
  // He takes a run at them.
  runs?: true;
  // They take one at him.
  comes?: true;
}
const setups: Record<Shown, Setup> = {
  pommel: { foes: ["hyena", "monkey"], apart: .85, head: true },
  drink: { foes: ["hyena", "monkey"], apart: .85, head: true, health: .45, falls: true },
  brace: { foes: ["goat", "wolf", "bull", "hyena", "crocodile"], apart: 9.5, comes: true, falls: true },
  slide: { foes: ["bull", "goat", "jackal", "wolf", "crocodile"], apart: 11.5, runs: true },
};
const setup = () => setups[Study.shown.of(arena)];
export const shownOn = (what: Shown) => setups[what].foes;

export const drilling = () => Drill.has(arena);
const there = () => { const e = Drill.foe[arena]; return e && Enemy.has(e) ? e : 0; };
const toward = (f: Entity, e: Entity) => heading(Position.x[e] - Position.x[f], Position.z[e] - Position.z[f]);
// Any click will do, wherever it points.
export const drillHeading = (f: Entity) => drilling() && there() ? toward(f, there()) : undefined;
// The click that only sets him off.
export function drillSetsOff() {
  if (!drilling() || !setup().runs && !setup().comes || Drill.stage.of(arena) !== "ready") return false;
  next("run");
  return true;
}
// Where he runs without anybody at the controls.
export function drillRun(f: Entity): { x: number; z: number } | undefined {
  if (!drilling() || !setup().runs) return;
  const way = Drill.stage.of(arena) === "run" && there() ? toward(f, there()) : undefined;
  return way === undefined ? { x: 0, z: 0 } : { x: -Math.sin(way), z: -Math.cos(way) };
}
// From the beginning.
export function drillAgain() {
  if (!drilling()) return;
  Drill.remove(arena);
}
const next = (stage: "ready" | "run" | "on" | "after") => { Drill.stage.set(arena, stage); Drill.age[arena] = 0; };

// The nearest place where neither a tree nor tall grass hides him, and the way
// that he faces there. A run needs room from one end to the other, and no treetop
// between it and the camera, which looks down from behind `view`.
const track = 17;
function clearing({ x, z }: { x: number; z: number }, view: number) {
  const yaw = view + across, { runs, comes } = setup(), lane = runs || comes, ways = lane ? [0, .4, -.4, .8, -.8, 1.2, -1.2] : [0];
  const clear = (at: { x: number; z: number }, way: number) => {
    const end = { x: at.x - track * Math.sin(way), z: at.z - track * Math.cos(way) };
    return !wood.firstImpact(Position.at(fighterAt(0)).clone().set(at.x, 0, at.z), end.x - at.x, end.z - at.z, bodyRadius + 1.3) && wood.open(end.x, end.z, 3) &&
      [.3, .6, .85].every(share => land().tallGrass(at.x + share * (end.x - at.x), at.z + share * (end.z - at.z), 1.6) <= .2);
  };
  const seen = (at: { x: number; z: number }, way: number) => [0, .2, .4, .6, .8, 1].every(share =>
    wood.open(at.x - share * track * Math.sin(way) + 3.5 * Math.sin(view), at.z - share * track * Math.cos(way) + 3.5 * Math.cos(view), 5));
  for (const [room, grass] of [[6, .04], [6, .15], [5, 1]]) for (let ring = 0; ring < (lane ? 20 : 12); ring++) for (let i = 0; i < 1 + 6 * ring; i++) {
    const round = 2 * Math.PI * i / (1 + 6 * ring), place = { x: x + 2.5 * ring * Math.cos(round), z: z + 2.5 * ring * Math.sin(round) };
    if (!wood.open(place.x, place.z, lane ? 3 : room) || land().tallGrass(place.x, place.z, lane ? 1.6 : 2.6) > grass) continue;
    for (const turn of ways) if (!lane || clear(place, yaw + turn) && (grass === 1 || seen(place, yaw + turn))) return { ...place, yaw: yaw + turn };
  }
  return { x, z, yaw };
}
// Somebody new, or whoever is still standing there.
function stand(last: Entity, f: Entity, far: number, form: number): Entity {
  const yaw = Drill.yaw[arena], x = Drill.x[arena] - far * Math.sin(yaw), z = Drill.z[arena] - far * Math.cos(yaw), e = last || addEnemy(form, x, z, Position.at(f));
  Position.at(e).set(x, 0, z);
  Facing.yaw[e] = yaw + Math.PI;
  poseEnemy(e);
  return e;
}
function laySceneFor(f: Entity) {
  const { foes, apart, head, health = 1, falls } = setup(), { x, z, yaw } = Drill, last = there();
  for (const kind of [living.enemies, flying.shots, flying.drops]) for (const e of kind.list()) if (e !== last) destroy(e);
  Wave.queued[arena] = 0;
  if (swingOf(f) >= 0) cutShort(f);
  for (const what of [Knocked, Leaping, Whirling, Drawing]) what.remove(f);
  steady(f);
  Position.at(f).set(x[arena], 0, z[arena]);
  Runner.velocity.at(f).set(0, 0);
  setYaw(f, yaw[arena]);
  Sword.side[f] = Drill.side[arena];
  if (healthOf(f) > 0) Health.left[f] = health * maxHealth;
  const asked = Study.foe.of(arena), form = formOf(asked && foes.includes(asked) ? asked : foes[0]), e = Drill.foe[arena] = stand(last, f, apart, form);
  if (falls) Health.left[e] = .5;
  if (head) {
    // So that its head is right in front of his.
    const skull = skullOf(e), near = apart - Math.hypot(skull.x - x[arena], skull.z - z[arena]) * Math.sign(-Math.sin(yaw[arena]) * (skull.x - x[arena]) - Math.cos(yaw[arena]) * (skull.z - z[arena]));
    Position.at(e).x -= near * Math.sin(yaw[arena]);
    Position.at(e).z -= near * Math.cos(yaw[arena]);
    poseEnemy(e);
  }
  Drill.stage.set(arena, "set");
  Drill.age[arena] = 0;
}
// He has come up at the other end, and runs back from there.
function turnRound(f: Entity) {
  const { x, z, yaw } = Drill, far = track - 3, end = { x: x[arena] - far * Math.sin(yaw[arena]), z: z[arena] - far * Math.cos(yaw[arena]) };
  x[arena] = Position.x[f];
  z[arena] = Position.z[f];
  // Back to where he started from, whichever way he has drifted since.
  yaw[arena] = heading(Drill.from.x[arena] - x[arena], Drill.from.y[arena] - z[arena]);
  Drill.from.at(arena).set(end.x, end.z);
}

// Straight at him and past, like a ram with its head down.
const rushSpeed = 7.8;
function rush(f: Entity, e: Entity) {
  const near = Math.hypot(Position.x[e] - Position.x[f], Position.z[e] - Position.z[f]) < 1.5, yaw = Facing.yaw[e] = near ? Facing.yaw[e] : toward(e, f);
  const speed = Enemy.pursuit[e] = Math.min(rushSpeed, Enemy.pursuit[e] + 16 * step);
  Velocity.at(e).set(-Math.sin(yaw) * speed, 0, -Math.cos(yaw) * speed);
}

export function stepDrill() {
  if (!Study.drill[arena]) {
    if (drilling()) { Drill.remove(arena); Wave.ranksHoldUntil[arena] = 0; }
    return;
  }
  const f = fighterAt(0), { runs, comes } = setup();
  if (!drilling()) {
    const place = clearing(Position.at(f), viewOf(0).yaw);
    // A run begins from his left, so that he goes by on this side of them each time.
    Drill.add(arena, { ...place, from: { x: place.x, y: place.z }, side: runs ? -1 : 1 });
    laySceneFor(f);
  }
  Wave.ranksHoldUntil[arena] = Infinity;
  for (const e of living.enemies) Velocity.at(e).set(0, 0, 0);
  const rushes = there();
  if (comes && rushes && (Drill.stage.of(arena) === "run" || Drill.stage.of(arena) === "on") && !Reeling.has(rushes)) rush(f, rushes);
  const age = Drill.age[arena] += step, strikes = () => { perform(f, { k: "strike" }); Sword.owned[f] = 0; };
  if (!isStanding(f)) return;
  switch (Drill.stage.of(arena)) {
    case "set":
      if (age > settles) next("ready");
      return;
    case "ready":
      if (Study.drillAuto[arena]) if (runs || comes) next("run"); else strikes();
      if (swingOf(f) >= 0) next("on");
      return;
    case "run": {
      if (comes) {
        const e = there();
        if (swingOf(f) < 0 && (!e || comingAt(f, toward(f, e)))) strikes();
        if (swingOf(f) >= 0) next("on");
        return;
      }
      const e = there(), far = e ? Math.hypot(Position.x[e] - Position.x[f], Position.z[e] - Position.z[f]) : 0;
      // When he is half a second away from them, or close by without the moccasins.
      const near = far < .48 * Runner.velocity.at(f).length() + .45;
      if (swingOf(f) < 0 && (!e || near && slidePast(f, toward(f, e), Sword.side[f]) || far < 3)) strikes();
      if (swingOf(f) >= 0) next("on");
      return;
    }
    case "on":
      if (swingOf(f) < 0) next("after");
      return;
    case "after":
      if (age < rests || swingOf(f) >= 0) return;
      Drill.side[arena] *= -1;
      if (runs) turnRound(f);
      laySceneFor(f);
  }
}
