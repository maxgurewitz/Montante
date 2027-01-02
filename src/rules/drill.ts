import { poseEnemy, skullOf } from "./bodies";
import { addEnemy } from "./enemies";
import { destroy, type Entity } from "./ecs";
import { healthOf, isStanding, maxHealth, setYaw, steady, swingOf } from "./fighter";
import { type Foe, formOf } from "./fixtures";
import { cutShort } from "./flow";
import { bodyRadius, heading } from "./footing";
import { viewOf } from "./input";
import { land } from "./land";
import { perform } from "./moves";
import { arena, Drill, Drawing, Enemy, Facing, fighterAt, flying, Health, Knocked, Leaping, living, Position, Reeling, Runner, Study, Sword, Velocity, Wave, Whirling } from "./schema";
import { step } from "./time";
import { wood } from "./wood";

// A demonstration of one strike. Somebody stands where it needs them, and the
// ordinary rules do the rest. Whoever lives through it is put back for another, and
// the next one begins from the other guard.
const settles = .45, rests = .8;
// He stands across the picture, so that the arms and the hilt can be seen.
const across = 1;
type Shown = NonNullable<ReturnType<typeof Study.shown.of>>;
interface Setup {
  // Who it can be shown on, the usual one first.
  foes: readonly Foe[];
  // How far away they stand. For the pommel that is how far its head is.
  apart: number;
  // How he goes: with his back to where he is heading, or the way he looks, how far
  // he pushes the stick, and for how long before he strikes.
  goes?: { back: boolean; stick: number; for: number };
  // How fast they come after him.
  chase?: number;
}
const walkers: readonly Foe[] = ["wolf", "hyena", "goat", "jackal", "bull", "crocodile", "monkey"];
const setups: Record<Shown, Setup> = {
  pommel: { foes: ["hyena", "monkey"], apart: .85 },
  longCut: { foes: walkers, apart: 1.5, goes: { back: true, stick: 1, for: .2 } },
  fend: { foes: walkers, apart: 3.4, goes: { back: true, stick: .6, for: .2 }, chase: 4.2 },
  parting: { foes: walkers, apart: 2.6, goes: { back: false, stick: 1, for: 1.1 }, chase: 7 },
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
  if (!drilling() || !setup().goes || Drill.stage.of(arena) !== "ready") return false;
  Drill.stage.set(arena, "run");
  Drill.age[arena] = 0;
  return true;
}
// Which way he goes meanwhile, without anybody at the controls.
export function drillRun(): { x: number; z: number } | undefined {
  if (!drilling()) return;
  const { goes } = setup(), stage = Drill.stage.of(arena);
  if (!goes) return;
  const way = Drill.yaw[arena] + (goes.back ? Math.PI : 0), stick = stage === "run" || stage === "on" ? goes.stick : 0;
  return { x: -stick * Math.sin(way), z: -stick * Math.cos(way) };
}
// From the beginning.
export function drillAgain() {
  if (!drilling()) return;
  Drill.remove(arena);
}

// The nearest place where neither a tree nor tall grass hides him, all along the way
// that he goes.
const track = 11;
function clearing({ x, z }: { x: number; z: number }, yaw: number) {
  const { goes } = setup(), way = yaw + (goes?.back ? Math.PI : 0);
  const clear = (from: { x: number; z: number }) => !goes || [.25, .5, .75, 1].every(share => {
    const at = { x: from.x - share * track * Math.sin(way), z: from.z - share * track * Math.cos(way) };
    return wood.open(at.x, at.z, bodyRadius + 2.5) && land().tallGrass(at.x, at.z, 1.6) <= .2;
  });
  for (const [room, grass] of [[6, .04], [6, .15], [5, 1]]) for (let ring = 0; ring < 12; ring++) for (let i = 0; i < 1 + 6 * ring; i++) {
    const round = 2 * Math.PI * i / (1 + 6 * ring), place = { x: x + 2.5 * ring * Math.cos(round), z: z + 2.5 * ring * Math.sin(round) };
    if (wood.open(place.x, place.z, room) && land().tallGrass(place.x, place.z, 2.6) <= grass && clear(place)) return place;
  }
  return { x, z };
}
function laySceneFor(f: Entity) {
  for (const kind of [living.enemies, flying.shots, flying.drops]) for (const e of kind.list()) if (e !== there()) destroy(e);
  Wave.queued[arena] = 0;
  if (swingOf(f) >= 0) cutShort(f);
  for (const what of [Knocked, Leaping, Whirling, Drawing]) what.remove(f);
  steady(f);
  const { x, z, yaw } = Drill, { foes, apart, goes } = setup();
  Position.at(f).set(x[arena], 0, z[arena]);
  Runner.velocity.at(f).set(0, 0);
  setYaw(f, yaw[arena]);
  Sword.side[f] = Drill.side[arena];
  if (healthOf(f) > 0) Health.left[f] = maxHealth;
  // In front of him, or behind him if he runs from them.
  const from = goes && !goes.back ? yaw[arena] + Math.PI : yaw[arena];
  const at = [x[arena] - apart * Math.sin(from), z[arena] - apart * Math.cos(from)] as const;
  const asked = Study.foe.of(arena), e = there() || addEnemy(formOf(asked && foes.includes(asked) ? asked : foes[0]), ...at, Position.at(f));
  Position.at(e).set(at[0], 0, at[1]);
  Facing.yaw[e] = from + Math.PI;
  poseEnemy(e);
  Drill.foe[arena] = e;
  Drill.stage.set(arena, "set");
  Drill.age[arena] = 0;
  if (Study.shown.of(arena) !== "pommel") return;
  // So that its head is right in front of his.
  const skull = skullOf(e), near = apart - Math.hypot(skull.x - x[arena], skull.z - z[arena]) * Math.sign(-Math.sin(yaw[arena]) * (skull.x - x[arena]) - Math.cos(yaw[arena]) * (skull.z - z[arena]));
  Position.at(e).x -= near * Math.sin(yaw[arena]);
  Position.at(e).z -= near * Math.cos(yaw[arena]);
  poseEnemy(e);
}
// Straight after him.
function chase(f: Entity, e: Entity, pace: number) {
  const yaw = Facing.yaw[e] = toward(e, f), near = Math.hypot(Position.x[e] - Position.x[f], Position.z[e] - Position.z[f]) < 1.3;
  const speed = Enemy.pursuit[e] = near ? 0 : Math.min(pace, Enemy.pursuit[e] + 9 * step);
  Velocity.at(e).set(-Math.sin(yaw) * speed, 0, -Math.cos(yaw) * speed);
}

export function stepDrill() {
  if (!Study.drill[arena]) {
    if (drilling()) { Drill.remove(arena); Wave.ranksHoldUntil[arena] = 0; }
    return;
  }
  const f = fighterAt(0);
  if (!drilling()) {
    const yaw = viewOf(0).yaw + across;
    Drill.add(arena, { ...clearing(Position.at(f), yaw), yaw, side: 1 });
    laySceneFor(f);
  }
  Wave.ranksHoldUntil[arena] = Infinity;
  for (const e of living.enemies) Velocity.at(e).set(0, 0, 0);
  const { goes, chase: pace } = setup(), foe = there(), strikes = () => { perform(f, { k: "strike" }); Sword.owned[f] = 0; };
  if (pace && foe && !Reeling.has(foe) && (Drill.stage.of(arena) === "run" || Drill.stage.of(arena) === "on")) chase(f, foe, pace);
  const age = Drill.age[arena] += step, next = (stage: "ready" | "run" | "on" | "after") => { Drill.stage.set(arena, stage); Drill.age[arena] = 0; };
  if (!isStanding(f)) return;
  switch (Drill.stage.of(arena)) {
    case "set":
      if (age > settles) next("ready");
      return;
    case "ready":
      if (Study.drillAuto[arena]) if (goes) next("run"); else strikes();
      if (swingOf(f) >= 0) next("on");
      return;
    case "run":
      if (swingOf(f) < 0 && age >= goes!.for) strikes();
      if (swingOf(f) >= 0) next("on");
      return;
    case "on":
      if (swingOf(f) < 0) next("after");
      return;
    case "after":
      if (age < rests || swingOf(f) >= 0) return;
      Drill.side[arena] *= -1;
      laySceneFor(f);
  }
}
