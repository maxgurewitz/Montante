import { Vector2, Vector3 } from "three";
import { flowering } from "./blossoms";
import { dayNight } from "./dayNight";
import { fireAt, lookCues, pictureLooks, worldLooks } from "./looks";
import { pistolAiming, pistolBusy } from "./rules/arsenal";
import { destroy, type Entity } from "./rules/ecs";
import { addEnemy } from "./rules/enemies";
import { maxHealth, swingOf } from "./rules/fighter";
import { type Foe, formOf } from "./rules/fixtures";
import { heading } from "./rules/footing";
import { idle, type Act, type Input } from "./rules/input";
import { land } from "./rules/land";
import { arena, BombBelt, BombCast, Drawing, Enemy, Facing, flying, type GiftId, Health, Leaping, LeapMemory, living, Position, Run, Wave } from "./rules/schema";
import { now, step } from "./rules/time";
import { wood } from "./rules/wood";
import type { SeasonName } from "./season";
import { brazierCenters } from "./splats";
import type { Cameraman } from "./view/cameraman";
import type { Show } from "./view/show";

// Nine scenes that play by themselves, one for each trick of looks.ts. While one
// runs, its trick comes and goes, so that one can see what it does.
type Much = Partial<{ rim: number; through: number; dew: number; calm: number; shoulder: number; split: number; dither: number; bloom: number; mist: number;
  // These answer to what happens: a fire that lights bodies and ground, and a blow that lands.
  fire: number; blow: number }>;
type Spot = readonly [x: number, z: number];
export interface LookScene {
  id: string;
  label: string;
  // What to look at.
  note: string;
  season: SeasonName;
  hour: number;
  much: Much;
  // Who is there, and where they stand from the fighter: to the right, and ahead.
  foes: readonly (readonly [foe: Foe, right: number, ahead: number])[];
  plays: "fight" | "shoot" | "stroll" | "stand";
  gifts?: readonly GiftId[];
  // They stand and are looked at.
  still?: true;
  // No blow is their last.
  tough?: true;
  // The trick changes after each shot and not with the clock.
  byShot?: true;
  // Among flowers, or on bare earth.
  ground?: "flowers" | "bare";
  // How much nearer than in the game, and from behind the shoulder, looking this way.
  lens?: number;
  close?: number;
}
const pack = [["wolf", -2.6, 3.4], ["hyena", 2.4, 3.8], ["bull", .2, 5.4], ["goat", -4.4, 5.2]] as const;
export const lookScenes: readonly LookScene[] = [
  { id: "rim", label: "1 · Edge of sky light", season: "summer", hour: 22, plays: "fight", foes: pack, lens: 1.35, much: { rim: 3.6 },
    note: "A pale edge along heads and shoulders lifts everybody off the dark ground." },
  { id: "fire", label: "2 · Shots and bombs light the scene", season: "summer", hour: 22.5, plays: "shoot", still: true, tough: true, byShot: true, lens: 1.2,
    gifts: ["wheellock", "cinder-bombs"], foes: [["wolf", -1.5, 2.3], ["hyena", 1.5, 2.5], ["goat", 0, 3.3], ["wolf", -3.2, 3.1]], much: { fire: 1 },
    note: "With each shot and each bomb, bodies and ground flash orange for a moment." },
  { id: "mist", label: "3 · Low drifting mist", season: "autumn", hour: 6.1, plays: "fight", foes: pack, much: { mist: .075 },
    note: "Thin banks drift over the ground at dawn. Legs stand in them, and heads stay clear." },
  { id: "calm", label: "4 · Calmer flowers around the fight", season: "spring", hour: 10, plays: "fight", foes: pack, ground: "flowers", much: { calm: 1 },
    note: "Flowers near the fighter are duller, so that everybody stands out. Farther off they stay bright." },
  { id: "blow", label: "5 · Flash and push of a blow", season: "summer", hour: 14, plays: "fight", tough: true, lens: 1.35, foes: [["crocodile", -.5, 2.6], ["bull", 1.6, 3.4]], much: { blow: 1 },
    note: "Whoever is hit flashes along the edge for 80 ms, and the camera pushes in a little. Half speed shows it best." },
  { id: "through", label: "6 · Sun through ears, wings and petals", season: "spring", hour: 17.1, plays: "stand", still: true, ground: "flowers", lens: 1.15, close: 1.12, much: { through: 1 },
    foes: [["wolf", -1.5, 3.1], ["hyena", 1.3, 3], ["turkey-vulture", 2.9, 4.2], ["wolf", -3.6, 4.8]],
    note: "The sun is behind them. Ears glow red, feathers gold, and flowers light up." },
  { id: "tone", label: "7 · Softer highlights, cooler shadows", season: "summer", hour: 17.5, plays: "fight", foes: pack, much: { shoulder: 1, split: .6, dither: 1 },
    note: "Bright spots keep their colour, shadows turn a little blue and light a little gold. It is subtle." },
  { id: "dew", label: "8 · Glints of dew", season: "spring", hour: 7, plays: "stroll", foes: [], lens: 1.35, much: { dew: 1 },
    note: "Tips of grass and wet soil sparkle as the view moves." },
  { id: "glow", label: "9 · Glow around bright things", season: "summer", hour: 23, plays: "shoot", still: true, tough: true, lens: 1.2, gifts: ["wheellock", "cinder-bombs", "sanguine-amethyst"],
    foes: [["wolf", -1.5, 2.3], ["hyena", 1.5, 2.5], ["goat", 0, 3.3]], much: { bloom: .4 },
    note: "Whatever is brighter than white spreads a soft halo, above all the fire of the muzzle." },
];
export type Compare = "both" | "with" | "without";
const seed = 7, turnSeconds = 4, flameSeconds = { shot: .16, blast: .30 } as const, blowSeconds = .08;
const spot = new Vector3(), way = new Vector2();

export class LookScenes {
  scene: LookScene = lookScenes[0];
  compare: Compare = "both";
  // Whether the trick is to be seen right now.
  on = true;
  readonly seed = seed;
  private age = 0;
  // Until the trick changes, where a shot decides.
  private after = 0;
  private home = new Vector3();
  private rest = 0;
  private shots = 0;
  private bracing = 0;
  private aim = 0;
  private blow = 0;
  private readonly flames = Array.from({ length: 4 }, () => ({ at: new Vector3(), left: 0, seconds: 1, power: 0 }));

  constructor(private readonly show: Show, private readonly cameraman: Cameraman) {
    lookCues.flare = (at, kind, slot) => {
      const flame = this.flames[slot];
      flame.at.copy(at);
      flame.at.y = Math.max(.7, at.y);
      flame.left = flame.seconds = flameSeconds[kind];
      flame.power = kind === "shot" ? 1 : .8;
      if (this.scene.byShot) this.after = 1.5;
    };
    lookCues.hit = at => {
      this.blow = blowSeconds;
      worldLooks.struck.set(at.x, at.z, 1.4, 0);
    };
  }

  // ---- Setting it out. The run has just been laid and begun.
  begin() {
    const me = this.show.me!, { scene, cameraman } = this;
    this.age = this.after = this.rest = this.shots = this.bracing = this.blow = 0;
    this.on = this.compare !== "without";
    for (const flame of this.flames) flame.left = 0;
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
    this.apply({});
    this.cameraman.nearer = 1;
    this.cameraman.close = undefined;
  }
  // The nearest spot with room, without tall grass, and with the ground that it asks for.
  private place() {
    const { ground } = this.scene;
    let best = -Infinity, found = { x: 0, z: 3 };
    for (let x = -14; x <= 14; x += 2) for (let z = -14; z <= 14; z += 2) {
      if (!wood.open(x, z, 6) || [[0, 0], [5, 0], [-5, 0], [0, -6], [0, 5], [4, -4], [-4, -4]].some(([u, v]) => land().depth(x + u, z + v) > -1)) continue;
      let blooms = 0;
      for (const [u, v] of [[0, 0], [2, -2], [-2, -2], [0, -4], [0, 2]]) blooms += flowering(seed, x + u, z + v) / 5;
      const worth = (ground === "flowers" ? 2 * blooms : 0) - 1.2 * land().tallGrass(x, z, 4) - .8 * land().tallGrass(x, z - 3, 3) - .012 * Math.hypot(x, z - 3);
      if (worth > best) { best = worth; found = { x, z }; }
    }
    return spot.set(found.x, 0, found.z);
  }
  private spotOf([, right, ahead]: LookScene["foes"][number]): Spot {
    const yaw = this.scene.close ?? 0, s = Math.sin(yaw), c = Math.cos(yaw);
    return [this.home.x + right * c - ahead * s, this.home.z - right * s - ahead * c];
  }
  private readonly cast: Entity[] = [];
  private bring(i: number, late: boolean) {
    const { scene } = this, foe = scene.foes[i], [x, z] = this.spotOf(foe), far = late && !scene.still ? 2.1 : 1, { home } = this;
    const e = this.cast[i] = addEnemy(formOf(foe[0]), home.x + far * (x - home.x), home.z + far * (z - home.z), home);
    // One sees more of an ear and a wing from the side.
    if (e && scene.plays === "stand") Facing.yaw[e] += .5 * Math.sign(foe[1]);
  }

  // ---- Who plays. What the player does is left out.
  play({ view }: Input): Input {
    const { me } = this.show, { scene } = this, input = { ...idle(), view };
    if (!me || Run.stage.of(arena) !== "playing") return input;
    Health.left[me] = maxHealth;
    for (const i of scene.foes.keys()) {
      const e = this.cast[i];
      if (!e || !Enemy.has(e)) this.bring(i, true);
      else if (scene.tough) Health.left[e] = Health.most[e];
    }
    const acts: Act[] = [];
    way.set(0, 0);
    this.rest = Math.max(0, this.rest - step);
    if (scene.plays === "fight") this.fight(me, acts);
    else if (scene.plays === "shoot") this.shoot(me, acts);
    else if (scene.plays === "stroll") {
      const t = this.age * .38, at = Position.at(me);
      way.set(this.home.x + 3.2 * Math.sin(t) - at.x, this.home.z + 1.8 * Math.sin(2 * t) - at.z).clampLength(0, .42);
    }
    return { ...input, x: way.x, z: way.y, acts };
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
  // A shot, then a fan of bombs out of a leap backward, and so on.
  private shoot(me: Entity, acts: Act[]) {
    const at = Position.at(me), { home } = this, { foe, dx, dz } = this.nearest(me), astray = Math.hypot(home.x - at.x, home.z - at.z);
    if (!foe) return;
    if (this.shots % 2 === 0) {
      if (!Drawing.has(me)) {
        if (this.rest || Leaping.has(me)) return;
        if (astray > .5) { way.set(home.x - at.x, home.z - at.z).setLength(Math.min(.8, .2 + .4 * astray)); return; }
        this.aim = heading(dx, dz);
        acts.push({ k: "press" });
      }
      if (Drawing.released[me]) { if (!pistolBusy(me)) { this.shots++; this.rest = 1.6; } return; }
      acts.push({ k: "hold", x: -Math.sin(this.aim), y: -Math.cos(this.aim), heading: this.aim });
      if (pistolAiming(me) && now - Drawing.drawAt[me] > .25) acts.push({ k: "lift", fired: true });
      return;
    }
    if (Leaping.has(me)) {
      if (Leaping.kind.of(me) === "back" && !BombCast.has(me) && now >= BombBelt.readyAt[me]) acts.push({ k: "strike", heading: this.aim });
      return;
    }
    // They have been thrown.
    if (this.bracing && now < BombBelt.readyAt[me]) { this.bracing = 0; this.shots++; this.rest = 2; return; }
    if (this.rest || now < BombBelt.readyAt[me] || now < LeapMemory.next[me]) return;
    // A step toward them, so slow that the leap goes back.
    this.aim = heading(dx, dz);
    way.set(dx, dz).setLength(.1);
    if ((this.bracing += step) < .5) return;
    acts.push({ k: "leap" });
    this.bracing = .3;
  }

  // ---- Once for each picture
  frame(dt: number) {
    const { scene, compare, cameraman, show } = this;
    this.age += dt;
    if (scene.byShot) {
      if (this.after && (this.after = Math.max(0, this.after - dt)) === 0) this.on = !this.on;
    } else this.on = Math.floor(this.age / turnSeconds) % 2 === 0;
    if (compare !== "both") this.on = compare === "with";
    const much = this.on ? scene.much : {};
    this.apply(much);

    const { calm, struck } = worldLooks, { at } = show.mine;
    calm.set(at.x, at.z, 7.5, much.calm ?? 0);
    this.flames.forEach((flame, i) => {
      flame.left = Math.max(0, flame.left - dt);
      const left = flame.left / flame.seconds, power = (much.fire ?? 0) * flame.power * left * left;
      fireAt(brazierCenters[i], flame.at, 2.2 * power);
      pictureLooks.flares.value[i].set(flame.at.x, flame.at.y, flame.at.z, 9 * power);
    });
    // The blow is at its height at once, and gone within five pictures.
    const hit = (much.blow ?? 0) * this.blow / blowSeconds;
    struck.w = hit;
    cameraman.nearer = (scene.lens ?? 1) * (1 + .016 * (much.blow ?? 0) * this.push(dt));
    this.blow = Math.max(0, this.blow - dt);
  }
  // The camera is quick to come in, and takes its time to go back.
  private pushed = 0;
  private push(dt: number) { return this.pushed = this.blow ? Math.min(1, this.pushed + dt / .03) : this.pushed * Math.exp(-9 * dt); }
  private apply({ rim = 0, through = 0, dew = 0, shoulder = 0, split = 0, dither = 0, bloom = 0, mist = 0 }: Much) {
    Object.assign(dayNight.uniform.value, { rim, through, dew });
    worldLooks.calm.w = worldLooks.struck.w = 0;
    for (const [key, value] of Object.entries({ shoulder, split, dither, bloom, mist })) pictureLooks[key as "mist"].value = value;
    for (const flare of pictureLooks.flares.value) flare.w = 0;
    for (const center of brazierCenters) center.set(0, -1000, 0);
  }
}
