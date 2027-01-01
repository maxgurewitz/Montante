import { poseEnemy, skullOf } from "./bodies";
import { addEnemy } from "./enemies";
import { destroy, type Entity } from "./ecs";
import { healthOf, isStanding, maxHealth, setYaw, steady, swingOf } from "./fighter";
import { type Foe, formOf } from "./fixtures";
import { cutShort } from "./flow";
import { heading } from "./footing";
import { viewOf } from "./input";
import { land } from "./land";
import { perform } from "./moves";
import { arena, Drill, Drawing, Enemy, Facing, fighterAt, flying, Health, Knocked, Leaping, living, Position, Runner, Study, Sword, Velocity, Wave, Whirling } from "./schema";
import { step } from "./time";
import { wood } from "./wood";

// A demonstration of the pommel. Somebody stands right up against the fighter and
// waits for it, and the ordinary rules do the rest. Whoever lives through it is
// put back for another, and the next one begins from the other guard.
const apart = .85, settles = .45, rests = .8;
// He stands across the picture, so that the arms and the hilt can be seen.
const across = 1;
const usual: Foe = "hyena";
// Who has a head low enough for it.
export const inReach = (foe: Foe | undefined) => !!foe && lowHeads.includes(foe);
const lowHeads: readonly Foe[] = ["hyena", "monkey"];

export const drilling = () => Drill.has(arena);
const there = () => { const e = Drill.foe[arena]; return e && Enemy.has(e) ? e : 0; };
const toward = (f: Entity, e: Entity) => heading(Position.x[e] - Position.x[f], Position.z[e] - Position.z[f]);
// Any click will do, wherever it points.
export const drillHeading = (f: Entity) => drilling() && there() ? toward(f, there()) : undefined;
// From the beginning.
export function drillAgain() {
  if (!drilling()) return;
  Drill.remove(arena);
}

// The nearest place where neither a tree nor tall grass hides him.
function clearing({ x, z }: { x: number; z: number }) {
  for (const [room, grass] of [[6, .04], [6, .15], [5, 1]]) for (let ring = 0; ring < 12; ring++) for (let i = 0; i < 1 + 6 * ring; i++) {
    const round = 2 * Math.PI * i / (1 + 6 * ring), place = { x: x + 2.5 * ring * Math.cos(round), z: z + 2.5 * ring * Math.sin(round) };
    if (wood.open(place.x, place.z, room) && land().tallGrass(place.x, place.z, 2.6) <= grass) return place;
  }
  return { x, z };
}
function laySceneFor(f: Entity) {
  for (const kind of [living.enemies, flying.shots, flying.drops]) for (const e of kind.list()) if (e !== there()) destroy(e);
  Wave.queued[arena] = 0;
  if (swingOf(f) >= 0) cutShort(f);
  for (const what of [Knocked, Leaping, Whirling, Drawing]) what.remove(f);
  steady(f);
  const { x, z, yaw } = Drill;
  Position.at(f).set(x[arena], 0, z[arena]);
  Runner.velocity.at(f).set(0, 0);
  setYaw(f, yaw[arena]);
  Sword.side[f] = Drill.side[arena];
  if (healthOf(f) > 0) Health.left[f] = maxHealth;
  const at = [x[arena] - apart * Math.sin(yaw[arena]), z[arena] - apart * Math.cos(yaw[arena])] as const;
  const asked = Study.foe.of(arena), e = there() || addEnemy(formOf(inReach(asked) ? asked! : usual), ...at, Position.at(f));
  // So that its head is right in front of his.
  Position.at(e).set(at[0], 0, at[1]);
  Facing.yaw[e] = yaw[arena] + Math.PI;
  poseEnemy(e);
  const skull = skullOf(e), near = apart - Math.hypot(skull.x - x[arena], skull.z - z[arena]) * Math.sign(-Math.sin(yaw[arena]) * (skull.x - x[arena]) - Math.cos(yaw[arena]) * (skull.z - z[arena]));
  Position.at(e).x -= near * Math.sin(yaw[arena]);
  Position.at(e).z -= near * Math.cos(yaw[arena]);
  poseEnemy(e);
  Drill.foe[arena] = e;
  Drill.stage.set(arena, "set");
  Drill.age[arena] = 0;
}

export function stepDrill() {
  if (!Study.drill[arena]) {
    if (drilling()) { Drill.remove(arena); Wave.ranksHoldUntil[arena] = 0; }
    return;
  }
  const f = fighterAt(0);
  if (!drilling()) {
    Drill.add(arena, { ...clearing(Position.at(f)), yaw: viewOf(0).yaw + across, side: 1 });
    laySceneFor(f);
  }
  Wave.ranksHoldUntil[arena] = Infinity;
  for (const e of living.enemies) Velocity.at(e).set(0, 0, 0);
  const age = Drill.age[arena] += step, next = (stage: "ready" | "on" | "after") => { Drill.stage.set(arena, stage); Drill.age[arena] = 0; };
  if (!isStanding(f)) return;
  switch (Drill.stage.of(arena)) {
    case "set":
      if (age > settles) next("ready");
      return;
    case "ready":
      if (Study.drillAuto[arena]) { perform(f, { k: "strike" }); Sword.owned[f] = 0; }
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
