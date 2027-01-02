import { Vector2, Vector3 } from "three";
import { flowering } from "./blossoms";
import { destroy, type Entity } from "./rules/ecs";
import { addEnemy } from "./rules/enemies";
import { maxHealth, swingOf } from "./rules/fighter";
import { type Foe, formOf } from "./rules/fixtures";
import { heading } from "./rules/footing";
import { idle, type Act, type Input } from "./rules/input";
import { land } from "./rules/land";
import { arena, Enemy, Facing, flying, Health, living, Position, Run, Wave } from "./rules/schema";
import { step } from "./rules/time";
import { wood } from "./rules/wood";
import type { SeasonName } from "./season";
import type { Cameraman } from "./view/cameraman";
import type { Show } from "./view/show";

// Places and hours to look at the finer picture in (finer.ts). They play by
// themselves, unless somebody takes the sword.
type Spot = readonly [x: number, z: number];
export interface FinerScene {
  id: string;
  label: string;
  // What to look at.
  note: string;
  season: SeasonName;
  hour: number;
  // Who is there, and where they stand from the fighter: to the right, and ahead.
  foes: readonly (readonly [foe: Foe, right: number, ahead: number])[];
  // They stand and are looked at.
  still?: true;
  // Among flowers, or near a tree.
  ground?: "flowers" | "trees";
  // How much nearer than in the game, and from behind the shoulder, looking this way.
  lens?: number;
  close?: number;
}
const pack = [["wolf", -2.6, 3.4], ["hyena", 2.4, 3.8], ["bull", .2, 5.4], ["goat", -4.4, 5.2]] as const;
export const finerScenes: readonly FinerScene[] = [
  { id: "noon", label: "Fight by day", season: "summer", hour: 13, foes: pack,
    note: "Shadows are sharp at the feet and soft at the head. Green light from the grass under arms and chins." },
  { id: "evening", label: "Low sun under trees", season: "autumn", hour: 17.2, foes: pack, ground: "trees",
    note: "Long shadows, softer the farther they reach. Warm light from the leaves on the ground." },
  { id: "snow", label: "Fight in the snow", season: "winter", hour: 12, foes: pack,
    note: "Snow throws the most light back: bellies and chins are pale instead of blue." },
  { id: "spring", label: "Flowers in spring", season: "spring", hour: 10, foes: pack, ground: "flowers",
    note: "Thin stalks and petals show best what the sharper picture does." },
  { id: "night", label: "Fight by night", season: "summer", hour: 22.5, foes: pack,
    note: "The moon throws soft shadows. There is little light for the ground to give back." },
  { id: "close", label: "Close up, standing", season: "summer", hour: 15, still: true, lens: 1.1, close: .5,
    foes: [["wolf", -1.3, 2.7], ["bull", 1.3, 3], ["hyena", -2.9, 4], ["crocodile", 3, 4.3]],
    note: "Nobody moves much. Look at hair, claws, chins and the edge of each shadow." },
  { id: "close-snow", label: "Close up in the snow", season: "winter", hour: 14, still: true, lens: 1.1, close: .5,
    foes: [["wolf", -1.3, 2.7], ["bull", 1.3, 3], ["hyena", -2.9, 4], ["crocodile", 3, 4.3]],
    note: "Look at the undersides: jaws, arms, thighs." },
];
const seed = 7;
const spot = new Vector3(), way = new Vector2();

export class FinerScenes {
  scene: FinerScene = finerScenes[0];
  // Whether it plays by itself.
  alone = true;
  readonly seed = seed;
  private age = 0;
  private home = new Vector3();
  private rest = 0;
  constructor(private readonly show: Show, private readonly cameraman: Cameraman) {}

  // ---- Setting it out. The run has just been laid and begun.
  begin() {
    const me = this.show.me!, { scene, cameraman } = this;
    this.age = this.rest = 0;
    this.home.copy(this.place());
    Position.at(me).copy(this.home);
    cameraman.close = scene.close;
    cameraman.nearer = scene.lens ?? 1;
    for (const kind of [living.enemies, flying.shots, flying.drops]) for (const e of kind.list()) destroy(e);
    Wave.queued[arena] = 0;
    for (const i of scene.foes.keys()) this.bring(i, false);
    cameraman.place(this.home, scene.close ?? 0);
  }
  end() {
    this.cameraman.nearer = 1;
    this.cameraman.close = undefined;
  }
  // The nearest spot with room, without tall grass, and with what it asks for.
  private place() {
    const { ground } = this.scene;
    let best = -Infinity, found = { x: 0, z: 3 };
    for (let x = -14; x <= 14; x += 2) for (let z = -14; z <= 14; z += 2) {
      if (!wood.open(x, z, 5) || [[0, 0], [5, 0], [-5, 0], [0, -6], [0, 5], [4, -4], [-4, -4]].some(([u, v]) => land().depth(x + u, z + v) > -1)) continue;
      let blooms = 0;
      for (const [u, v] of [[0, 0], [2, -2], [-2, -2], [0, -4], [0, 2]]) blooms += flowering(seed, x + u, z + v) / 5;
      const worth = (ground === "flowers" ? 2 * blooms : ground === "trees" ? +!wood.open(x - 8, z - 1, 2.5) + +!wood.open(x + 8, z - 1, 2.5) - 2 * +!wood.open(x, z + 6, 5) : 0) - 1.2 * land().tallGrass(x, z, 4) - .8 * land().tallGrass(x, z - 3, 3) - .012 * Math.hypot(x, z - 3);
      if (worth > best) { best = worth; found = { x, z }; }
    }
    return spot.set(found.x, 0, found.z);
  }
  private spotOf([, right, ahead]: FinerScene["foes"][number]): Spot {
    const yaw = this.scene.close ?? 0, s = Math.sin(yaw), c = Math.cos(yaw);
    return [this.home.x + right * c - ahead * s, this.home.z - right * s - ahead * c];
  }
  private readonly cast: Entity[] = [];
  private bring(i: number, late: boolean) {
    const { scene } = this, foe = scene.foes[i], [x, z] = this.spotOf(foe), far = late && !scene.still ? 2.1 : 1, { home } = this;
    const e = this.cast[i] = addEnemy(formOf(foe[0]), home.x + far * (x - home.x), home.z + far * (z - home.z), home);
    // One sees more of an ear and a wing from the side.
    if (e && scene.still) Facing.yaw[e] += .5 * Math.sign(foe[1]);
  }

  // ---- Who plays. Nobody dies for good, and there are always enemies.
  play(input: Input): Input {
    const { me } = this.show, { scene } = this, { view } = input;
    if (!me || Run.stage.of(arena) !== "playing") return input;
    this.age += step;
    Health.left[me] = maxHealth;
    for (const i of scene.foes.keys()) { const e = this.cast[i]; if (!e || !Enemy.has(e)) this.bring(i, true); }
    if (!this.alone) return input;
    const acts: Act[] = [];
    way.set(0, 0);
    this.rest = Math.max(0, this.rest - step);
    if (!scene.still) this.fight(me, acts);
    return { ...idle(), view, x: way.x, z: way.y, acts };
  }
  private nearest(me: Entity) {
    const at = Position.at(me);
    let found: Entity = 0, least = Infinity;
    for (const e of living.enemies) {
      const far = Math.hypot(Position.x[e] - at.x, Position.z[e] - at.z);
      if (far < least) { least = far; found = e; }
    }
    return { foe: found, far: least, dx: found ? Position.x[found] - at.x : 0, dz: found ? Position.z[found] - at.z : 0 };
  }
  private fight(me: Entity, acts: Act[]) {
    const { foe, far, dx, dz } = this.nearest(me), at = Position.at(me), { home } = this, astray = Math.hypot(home.x - at.x, home.z - at.z);
    if (!foe) return;
    const swinging = swingOf(me) >= 0, side = Math.sin(this.age * .9) < 0 ? -1 : 1;
    if (far < 2.4 && !swinging && !this.rest) {
      acts.push({ k: "strike", heading: heading(dx, dz) });
      this.rest = .55;
    } else if (far > 2) way.set(dx / far, dz / far).multiplyScalar(far > 4 ? .8 : .5);
    else way.set(-dz / far, dx / far).multiplyScalar(.45 * side);
    // Do not wander off from where the ground is as it should be.
    if (astray > 4) way.set(home.x - at.x, home.z - at.z).setLength(.9);
  }
}
