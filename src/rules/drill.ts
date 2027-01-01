import type { AttackKind } from "./schema";
import { advanceAttacks, beginAttack, dropAttack } from "./attacks";
import { threats } from "./counter";
import { putRow } from "./columns";
import { destroy, type Entity } from "./ecs";
import { addEnemy } from "./enemies";
import { healthOf, isStanding, maxHealth, setYaw, steady, swingOf } from "./fighter";
import { type DrillMove, type Foe, formOf } from "./fixtures";
import { cutShort } from "./flow";
import { wheelFlowing } from "../wheelingStroke";
import { heading } from "./footing";
import { viewOf } from "./input";
import { perform } from "./moves";
import { wood } from "./wood";
import { arena, Attacking, Drill, Drawing, Enemy, fighterAt, Flow, flying, Health, Knocked, Leaping, living, Melee, Position, Runner, Study, Sword,
  Velocity, Wave, Wheeling, Whirling } from "./schema";

// One move, set up so that it has to come out. The fighter and everybody around
// him take their places, and wait for the strike. Then the ordinary rules play
// it, just as they would in a fight. Afterwards they all stand there again, with
// the sword on the other side.

// Where somebody stands: how far round from straight ahead, in degrees, towards
// the side that the sword will go to, and how far off.
type Place = readonly [round: number, far: number, foe?: Foe];
interface Scene {
  // Each of these falls to one strike.
  falls: readonly Place[];
  others?: readonly Place[];
  // Or this one attacks.
  attacker?: { far: number; foe: Foe; choice: AttackKind };
  // There is no one left, and nobody else comes.
  last?: true;
}
const scenes: Record<DrillMove, Scene> = {
  carryOn: { falls: [[20, 2.2]], others: [[85, 4.2]] },
  rollOver: { falls: [[20, 2.2]], others: [[-70, 4.2]] },
  rebound: { falls: [[0, 2.3]], others: [[14, 6]] },
  walkThrough: { falls: [[0, 5.2]], others: [[8, 9]] },
  turnOut: { falls: [[20, 2.2]], others: [[170, 4.4]] },
  stride: { falls: [[45, 4.3]], others: [[40, 8.2]] },
  windOut: { falls: [[180, 2.2]], others: [[62, 4.9], [85, 5.2], [40, 5.4], [-75, 4.8]] },
  shoulder: { falls: [[20, 2.2]], others: [[50, 12]] },
  salute: { falls: [[20, 2.2]], last: true },
  chain: { falls: [[20, 2.2], [85, 3.9], [130, 3.3], [-100, 3.4]], others: [[60, 9]] },
  thwart: { falls: [], attacker: { far: 3.6, foe: "wolf", choice: "melee" } },
  wrath: { falls: [], attacker: { far: 2.7, foe: "hyena", choice: "melee" } },
  crooked: { falls: [], attacker: { far: 3.2, foe: "goat", choice: "melee" } },
};
const settles = .55, rests = 1.15, heldAt = .30;
const degrees = Math.PI / 180;
const victim = (foe: Foe = "hyena") => formOf(foe);

export const drilling = () => Drill.has(arena);
const scene = () => scenes[Drill.move.of(arena)];
// Left to right as he sees it. The sword goes to his left from the right guard.
const bearing = (round: number) => Drill.yaw[arena] + Drill.side[arena] * round * degrees;
function put([round, far, foe]: Place, left?: number) {
  const yaw = bearing(round), { x, z } = Drill, at = Position.at(fighterAt(0));
  const e = addEnemy(victim(foe), x[arena] - far * Math.sin(yaw), z[arena] - far * Math.cos(yaw), at);
  if (e && left) Health.left[e] = left;
  return e;
}
const headingFrom = (f: Entity, e: Entity) => heading(Position.x[e] - Position.x[f], Position.z[e] - Position.z[f]);
function nearestEnemy(f: Entity) {
  const far = (e: Entity) => Math.hypot(Position.x[e] - Position.x[f], Position.z[e] - Position.z[f]);
  return living.enemies.list().reduce<Entity | undefined>((best, e) => best === undefined || far(e) < far(best) ? e : best, undefined);
}
const falling = () => scene().falls.slice(Drill.strikes[arena]);

// ---- Setting it up
// The nearest place where no tree hides him.
function clearing({ x, z }: { x: number; z: number }) {
  for (const room of [6, 5]) for (let ring = 0; ring < 12; ring++) for (let i = 0; i < 1 + 6 * ring; i++) {
    const round = 2 * Math.PI * i / (1 + 6 * ring), place = { x: x + 2.5 * ring * Math.cos(round), z: z + 2.5 * ring * Math.sin(round) };
    if (wood.open(place.x, place.z, room)) return place;
  }
  return { x, z };
}
// The study says which. Without one, the field is free.
function chooseDrill() {
  const move = Study.drill.of(arena);
  if (!move) { Drill.remove(arena); return; }
  Drill.ensure(arena);
  Drill.auto[arena] = Study.drillAuto[arena];
  if (Drill.move.of(arena) === move && Drill.laid[arena]) return;
  if (!Drill.laid[arena]) {
    putRow(Drill, arena, { ...clearing(Position.at(fighterAt(0))), yaw: viewOf(0).yaw });
  }
  putRow(Drill, arena, { move, side: 1, laid: 1 });
  layScene();
}
// From the beginning.
export const drillAgain = () => { if (drilling()) Drill.laid[arena] = 0; };
function layScene() {
  const f = fighterAt(0);
  for (const kind of [living.enemies, flying.shots, flying.drops]) for (const e of kind.list()) destroy(e);
  Wave.queued[arena] = 0;
  if (swingOf(f) >= 0) cutShort(f);
  for (const what of [Knocked, Leaping, Whirling, Drawing]) what.remove(f);
  steady(f);
  Position.at(f).set(Drill.x[arena], 0, Drill.z[arena]);
  Runner.velocity.at(f).set(0, 0);
  Runner.hurt[f] = 0;
  setYaw(f, Drill.yaw[arena]);
  Sword.side[f] = Drill.side[arena];
  if (healthOf(f) > 0) Health.left[f] = maxHealth;
  if (Flow.has(f)) Flow.chain[f] = Flow.owed[f] = Flow.foe[f] = 0;
  Drill.stage.set(arena, "set");
  Drill.age[arena] = Drill.strikes[arena] = 0;
  const { falls, others = [], attacker } = scene();
  falls.forEach(place => put(place, 1));
  others.forEach(place => put(place));
  if (attacker) put([0, attacker.far, attacker.foe]);
}

// ---- Playing it
const target = (): Entity | undefined => living.enemies.list()[0];
// The player strikes. This is where it has to go, whatever he points at, or
// nothing while they still take their places.
export function drillStrike(f: Entity, toward: number | undefined): { heading?: number } | undefined {
  if (!drilling() || Drill.stage.of(arena) === "after") return { heading: toward };
  if (Drill.stage.of(arena) === "set") return;
  const [next] = falling(), foe = target();
  // After the first of several, whoever is nearest by now.
  const closest = Drill.strikes[arena] ? nearestEnemy(f) : undefined;
  if (next) { Drill.strikes[arena]++; Drill.age[arena] = 0; return { heading: closest ? headingFrom(f, closest) : bearing(next[0]) }; }
  return { heading: Drill.stage.of(arena) === "ready" && foe ? headingFrom(f, foe) : toward };
}
// He stays where he was put until then.
export const drillHolds = () => drilling() && (Drill.stage.of(arena) === "set" || Drill.stage.of(arena) === "ready");
// The attack hangs where a strike will meet it.
const hangs = () => { for (const { landsIn } of threats(fighterAt(0))) if (landsIn <= heldAt) return true; return false; };

export function stepDrill(dt: number) {
  chooseDrill();
  if (!drilling()) return;
  const f = fighterAt(0), { attacker } = scene(), age = Drill.age[arena] += dt, auto = Drill.auto[arena] === 1;
  if (!isStanding(f)) return;
  const begun = () => swingOf(f) >= 0;
  switch (Drill.stage.of(arena)) {
    case "set":
      if (age < settles) return;
      if (attacker) {
        const foe = target();
        if (!foe) return;
        if (!Attacking.has(foe)) {
          // The plain one, without a roar.
          Enemy.ordinaryBeforeHeavy[foe] = 9;
          Enemy.prey[foe] = f;
          beginAttack(foe, attacker.choice, attacker.far, f);
          Melee.claws[foe] = 0;
        }
        if (!hangs()) return;
      }
      Drill.stage.set(arena, "ready");
      Drill.age[arena] = 0;
      if (!auto) return;
      break;
    case "ready":
      if (!begun()) { if (!auto) return; } else { Drill.stage.set(arena, "on"); Drill.age[arena] = 0; }
      break;
    case "on": {
      // Several in a row: the next as soon as the last one has run on a little.
      const more = falling().length > 0;
      if (auto && more && (begun() ? Wheeling.has(f) && wheelFlowing(Wheeling, f) && Wheeling.phase[f] > .55 : age > .5)) break;
      if (begun() || age < .5 || !auto && more && age < 4) return;
      Drill.stage.set(arena, "after");
      Drill.age[arena] = 0;
      return;
    }
    case "after":
      if (age < rests) return;
      Drill.side[arena] *= -1;
      layScene();
      return;
  }
  if (!auto) return;
  perform(f, { k: "strike" });
  Sword.owned[f] = 0;
  Drill.stage.set(arena, "on");
  Drill.age[arena] = 0;
}
// The others only stand there. Whoever attacks does so until it has to wait.
export function stepDrilled(dt: number) {
  for (const e of living.enemies) Velocity.at(e).set(0, 0, 0);
  if (Drill.stage.of(arena) !== "ready") { advanceAttacks(dt); return; }
  for (const e of living.enemies) if (Attacking.has(e)) Attacking.before[e] = Attacking.cycle[e];
}
