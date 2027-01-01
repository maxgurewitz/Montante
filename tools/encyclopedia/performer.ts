import { Vector3 } from "three";
import { bestiary, jackalMelee, strikeBeat } from "../../src/bestiary";
import { type HandRow, keysFor } from "../../src/encyclopedia/track";
import type { Scheme } from "../../src/encyclopedia/entries";
import { feedRage } from "../../src/motion";
import { centipedeLives, raiseCentipede } from "../../src/rules/centipede";
import { chimeraLives, raiseChimera } from "../../src/rules/chimera";
import { cyclopsLives, cyclopsWaking, raiseCyclops } from "../../src/rules/cyclops";
import type { Entity } from "../../src/rules/ecs";
import { addEnemy } from "../../src/rules/enemies";
import { healthOf, isOffBalance, maxHealth } from "../../src/rules/fighter";
import { Acting, arena, Attacking, attacks, BombCast, centipede, CentipedeEntrance, chimera, ChimeraEntrance, Cyclops, cyclops, Drawing, Enemy, Facing, flying, Gait, type GiftId, grizzly, GrizzlyEntrance, GrizzlyMind, headAt, Health,
  Hound, Knocked, Leaping, living, Melee, Mind, PartOf, Position, Rage, Run, Runner, Swinging, Temper, Whirling } from "../../src/rules/schema";
import { grizzlyHealth, grizzlyLives, raiseGrizzly } from "../../src/rules/grizzly";
import { heading, turnTo } from "../../src/rules/footing";
import { actOf, distanceTo } from "../../src/rules/temper";
import { chargeSpeed } from "../../src/rules/ways";
import { now } from "../../src/rules/time";
import { scenes, type Scene } from "./scenes";

type Pair = readonly [x: number, y: number];
// What the player wants at this moment, in directions on the screen.
export interface Hand { move?: Pair; aim?: Pair; attack?: boolean; leap?: boolean;
  // Nothing worth showing yet. Only for the beginning of a scene.
  unfilmed?: boolean }
export interface Foe { id: Entity; species: string; distance: number; attacking: boolean;
  // Seconds until its next blow lands, while it is attacking up close.
  due: number }
export interface Sight {
  // The nearest first. Of a centipede, each crawler is here by its nearest ring.
  readonly foes: readonly Foe[];
  // Arrows and stones in the air, and streams of acid.
  readonly shots: number;
  readonly acid: number;
  // What the fighter is in the middle of.
  readonly leaping: boolean;
  readonly falling: boolean;
  readonly swinging: boolean;
  readonly helpless: boolean;
  // Thrown off their feet, and how high they still are.
  readonly thrown: number | undefined;
  // A boss that is still walking in.
  readonly entering: boolean;
  readonly hound: number;
  readonly seconds: number;
  // The way to someone, as it looks on the screen. The last one if they are gone.
  toward(foe: Foe | undefined): Pair;
}
// Everything that has happened in a take so far, once the film was running.
export type Feat = "whirl" | "slam" | "back slam" | "second leap" | "glide" | "bombs" | "shot" | "roll" | "bite" | "rage" | "healed" | "missile" | "acid"
  | "attacked" | "split" | "thrown" | "cut" | "turn";
export interface Seen { feats: Partial<Record<Feat, true>>; kills: number; hurt: boolean; speed: number; reach: number; wounded: number }

// What the page lends to a recording (see record.mjs).
export interface Theater {
  canvas: HTMLCanvasElement;
  lay(plan: { seed: number; lens: number; gifts: readonly GiftId[] }, place: () => void): void;
  enter(): void;
  me(): Entity;
  // Where a point on the ground is in the picture, in its own pixels.
  project(x: number, z: number): Pair;
  // The next picture, or only the next moment.
  step(draw: boolean): void;
}

function send(target: EventTarget, type: string, id: number, pointerType: string, [clientX, clientY]: Pair, held: boolean) {
  const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType, isPrimary: id === 1, clientX, clientY,
    button: type === "pointermove" ? -1 : 0, buttons: held ? 1 : 0 });
  // Gestures are timed by their events, and here time is the recorder's.
  Object.defineProperty(event, "timeStamp", { value: performance.now() });
  target.dispatchEvent(event);
}

// The game changes its controls at the first touch or click, and lets go of
// everything as it does. That belongs before the scene.
function choose(pointerType: string) {
  const game = document.getElementById("game")!;
  send(game, "pointerdown", 9, pointerType, [0, 0], true);
  send(game, "pointerup", 9, pointerType, [0, 0], false);
}

// A ram that paws the ground is about to charge. Once it is past, it is no danger.
const charging = (e: Entity) => { const act = actOf(e); return act === "paw" || act === "charge"; };
function untilRammed(e: Entity, me: Entity) {
  const off = heading(Position.x[me] - Position.x[e], Position.z[me] - Position.z[e]), runs = Math.max(0, distanceTo(e, me) - 1.2) / chargeSpeed;
  if (actOf(e) === "paw") return Acting.length[e] - Acting.age[e] + runs;
  return Math.abs(turnTo(Temper.aim[e], off)) < 1 ? runs : Infinity;
}
// About how long until this attack connects, or connects again.
function untilBlow(e: Entity, me: Entity) {
  if (charging(e)) return untilRammed(e, me);
  const cycle = Attacking.cycle[e], form = Enemy.form[e];
  for (const move of ["stomp", "backhand"] as const) if (attacks[move].has(e)) {
    const { contact, duration } = jackalMelee[move];
    return cycle < contact ? (contact - cycle) * duration : Infinity;
  }
  if (!Melee.has(e)) return Infinity;
  // A rush plays at two thirds of its speed.
  const { beat, count, phase, span } = strikeBeat(form, cycle), { contactAt, attackTime } = bestiary[form], pace = 1.5 * attackTime * span;
  return phase < contactAt ? (contactAt - phase) * pace : beat < count - 1 ? (1 + contactAt - phase) * pace : Infinity;
}

// ---- Two pairs of hands that both do what the scene asks
type Grip = Required<Omit<Hand, "unfilmed">>;
interface Player { act(hand: Grip, mouse: Pair, thumb: Pair): void }
class MouseAndKeys implements Player {
  private readonly held = new Set<string>();
  private attack = false;
  constructor(private readonly canvas: HTMLCanvasElement) {
    canvas.setPointerCapture = () => {};
    choose("mouse");
  }
  act({ move, attack, leap }: Grip, mouse: Pair) {
    for (const [code, down] of Object.entries({ ...keysFor(...move), Space: leap })) if (down !== this.held.has(code)) {
      this.held[down ? "add" : "delete"](code);
      window.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code, key: code === "Space" ? " " : code.slice(3).toLowerCase(), bubbles: true, cancelable: true }));
    }
    send(this.canvas, "pointermove", 1, "mouse", mouse, this.attack);
    if (attack !== this.attack) send(this.canvas, attack ? "pointerdown" : "pointerup", 1, "mouse", mouse, attack);
    this.attack = attack;
  }
}
class Thumbs implements Player {
  private readonly down = new Set<string>();
  constructor() { choose("touch"); }
  act({ move, attack, leap }: Grip, _: Pair, thumb: Pair) {
    this.touch("move", 1, !!Math.hypot(...move), move);
    this.touch("blade", 2, attack, thumb);
    this.touch("leap", 3, leap, [0, 0]);
  }
  private touch(id: string, pointer: number, held: boolean, [x, y]: Pair) {
    const pad = document.getElementById(id)!, { left, top, width, height } = pad.getBoundingClientRect(), was = this.down.has(id);
    if (!held && !was) return;
    if (!width) throw Error("The touch controls are not on the screen");
    const at: Pair = [left + width / 2 + x * width * .37, top + height / 2 + y * width * .37];
    send(pad, !was ? "pointerdown" : held ? "pointermove" : "pointerup", pointer, "touch", at, held);
    this.down[held ? "add" : "delete"](id);
  }
}

const round = (n: number) => Math.round(n * 1000) / 1000;

export class Performance {
  readonly seen: Seen = { feats: {}, kills: 0, hurt: false, speed: 0, reach: 0, wounded: 0 };
  over = false;
  private readonly scene: Scene;
  private readonly hands: Generator<Hand, void>;
  private readonly player: Player;
  private foes: Foe[] = [];
  private readonly directions = new Map<Entity | undefined, Pair>();
  private aim: Pair = [0, -1];
  private thumb: Pair = [0, 0];
  private mouse: Pair;
  private attack = 0;
  private row!: HandRow;
  private ticks = 0;
  filmed = 0;
  private unfinished = false;
  private unfilmed = false;
  private health = 0;
  private strongest = 0;
  private killsBefore = 0;
  // Which way they last faced, and how far the current swing has turned them.
  private yaw = 0;
  private turned = 0;

  constructor(private readonly theater: Theater, readonly id: string, scheme: Scheme, seed = scenes[id].seed) {
    const scene = this.scene = scenes[id];
    if (!scene) throw Error("No scene is written for " + id);
    theater.lay({ seed, lens: scene.lens, gifts: scene.gifts ?? [] }, () => {
      const me = theater.me(), { x, z } = Position.at(me), { vitality = maxHealth } = scene;
      Health.left[me] = vitality;
      if (Rage.has(me)) feedRage(Rage, me, now, maxHealth - vitality);
      for (const [species, right, ahead] of scene.foes) {
        const at = new Vector3(x + right, 0, z - ahead);
        if (species === "chimera") { raiseChimera(at, Math.PI); continue; }
        if (species === "centipede") { raiseCentipede(at, 0); continue; }
        if (species === "cyclops") { raiseCyclops(at, 0); continue; }
        if (species === "grizzly") { raiseGrizzly(at, Math.PI); continue; }
        const form = bestiary.findIndex(b => b.species === species);
        if (form < 0 || !addEnemy(form, x + right, z - ahead)) throw Error("Nobody came for " + species);
      }
    });
    this.player = scheme === "touch" ? new Thumbs() : new MouseAndKeys(theater.canvas);
    this.mouse = [theater.canvas.clientWidth * .5, theater.canvas.clientHeight * .25];
    theater.enter();
    this.health = healthOf(theater.me());
    this.look();
    const performance = this;
    this.hands = scene.play({
      get foes() { return performance.foes; },
      get shots() { return flying.shots.count; },
      get acid() { return flying.streams.count; },
      get leaping() { return Leaping.has(theater.me()); },
      get falling() { const f = theater.me(); return Leaping.has(f) && Leaping.arc.vy[f] <= 0 && Leaping.arc.height[f] > 0; },
      get swinging() { return Swinging.has(theater.me()); },
      get helpless() { return isOffBalance(theater.me()); },
      get thrown() { const f = theater.me(); return Knocked.has(f) && !Knocked.landed[f] ? Knocked.elapsed[f] : undefined; },
      get entering() { return ChimeraEntrance.has(chimera) || CentipedeEntrance.has(centipede) || GrizzlyEntrance.has(grizzly) || cyclopsWaking(); },
      get hound() { const f = theater.me(); return Hound.has(f) ? Hound.at.at(f).distanceTo(Position.at(f)) : Infinity; },
      get seconds() { return performance.ticks / 60; },
      toward: foe => this.directions.get(foe?.id) ?? this.directions.get(undefined) ?? [0, -1],
    });
  }

  private look() {
    const { theater, directions, seen } = this, { feats } = seen;
    theater.enter();
    const me = theater.me(), at = Position.at(me).clone(), [x, y] = theater.project(at.x, at.z), before = this.foes;
    const foe = (id: Entity, species: string, place: Vector3, attacking: boolean, due = Infinity): Foe => {
      const [fx, fy] = theater.project(place.x, place.z), l = Math.hypot(fx - x, fy - y) || 1;
      directions.set(id, [(fx - x) / l, (fy - y) / l]);
      return { id, species, distance: Math.hypot(place.x - at.x, place.z - at.z), attacking, due };
    };
    const foes = living.enemies.list().map(id => foe(id, bestiary[Enemy.form[id]].species, Position.at(id).clone(), Attacking.has(id) || charging(id), untilBlow(id, me)));
    if (chimeraLives()) foes.push(foe(chimera, "chimera", Position.at(chimera).clone(), ["wind", "rush"].includes(Mind.state.of(chimera)!)));
    if (centipedeLives()) for (const e of living.crawlers.list()) {
      const rings = PartOf.from(e).map(ring => Position.at(ring).clone()).sort((a, b) => a.distanceTo(at) - b.distanceTo(at));
      if (rings.length) foes.push(foe(e, "centipede", rings[0], !CentipedeEntrance.has(centipede) && rings[0].distanceTo(at) < 3));
    }
    if (cyclopsLives()) foes.push(foe(cyclops, "cyclops", Position.at(cyclops).clone(), Cyclops.state.of(cyclops) === "attack"));
    if (grizzlyLives()) foes.push(foe(grizzly, "grizzly", Position.at(grizzly).clone(), ["wind", "strike"].includes(GrizzlyMind.state.of(grizzly)!)));
    this.foes = foes.sort((a, b) => a.distance - b.distance);
    if (foes[0]) directions.set(undefined, directions.get(foes[0].id)!);

    const note = (feat: Feat, happened: boolean) => { if (happened && !this.unfilmed) feats[feat] = true; };
    const special = Swinging.has(me) ? Gait.special.of(me) : undefined, health = healthOf(me);
    // Whoever died before the film began isn't in it.
    if (this.unfilmed) this.killsBefore = Run.kills[arena];
    const kills = Run.kills[arena] - this.killsBefore;
    this.turned = Swinging.has(me) && !special && !Whirling.has(me) ? this.turned + turnTo(this.yaw, Facing.yaw[me]) : 0;
    this.yaw = Facing.yaw[me];
    note("cut", Swinging.has(me) && !special && !Whirling.has(me));
    note("turn", Math.abs(this.turned) > 2);
    note("whirl", Whirling.has(me));
    note("slam", special === "slam");
    note("back slam", special === "backSlam");
    note("second leap", Leaping.has(me) && !!Leaping.arc.doubled[me]);
    note("glide", Leaping.has(me) && Leaping.arc.glide[me] > .8);
    note("bombs", BombCast.has(me) && !!BombCast.released[me]);
    note("shot", Drawing.has(me) && !!Drawing.fired.on[me]);
    note("roll", Knocked.has(me) && !!Knocked.roll.on[me]);
    note("thrown", Knocked.has(me));
    note("bite", Hound.has(me) && !!Hound.bitten[me]);
    note("rage", Rage.has(me) && Rage.tier[me] > 0);
    note("healed", health > this.health + .01);
    note("missile", flying.shots.count > 0);
    note("acid", flying.streams.count > 0);
    note("attacked", foes.some(f => f.attacking));
    note("split", living.crawlers.count > 1);
    seen.hurt ||= health < this.health - .01;
    seen.speed = Math.max(seen.speed, Runner.velocity.at(me).length());
    // How far off somebody was when they died.
    if (kills > seen.kills) seen.reach = Math.max(seen.reach, before.find(f => !foes.some(g => g.id === f.id))?.distance ?? 0);
    seen.kills = kills;
    const strength = (chimeraLives() ? [0, 1, 2].reduce((sum, i) => sum + (Health.has(headAt(i)) ? Health.left[headAt(i)] : 0), 0) : 0) +
      (centipedeLives() ? living.crawlers.list().reduce((sum, e) => sum + (Health.has(e) ? Health.left[e] : 0), 0) : 0) +
      (cyclopsLives() ? Cyclops.left[cyclops] : 0) + grizzlyHealth();
    this.strongest = Math.max(this.strongest, strength);
    seen.wounded = this.strongest - strength;
    this.health = health;
  }

  // One tick of the game.
  step(draw: boolean) {
    const { theater } = this, next = this.hands.next();
    if (next.done || ++this.ticks > 60 * 60 || this.filmed > 14 * 60) { this.over = true; this.unfinished = !next.done; return; }
    const { move = [0, 0], aim = this.aim, attack = false, leap = false } = next.value;
    this.aim = aim;
    this.unfilmed = !!next.value.unfilmed;
    if (!this.unfilmed) this.filmed++;
    // A flick takes the thumb three ticks to the rim.
    this.attack = attack ? this.attack + 1 : 0;
    const flick = Math.min(1, Math.max(0, this.attack - 1) / 3);
    this.thumb = [aim[0] * flick, aim[1] * flick];
    // The mouse glides to its place, and is there before the button goes down.
    const { clientWidth: w, clientHeight: h } = theater.canvas, at = Position.at(theater.me()), [x, y] = theater.project(at.x, at.z);
    const goal: Pair = [x + aim[0] * h * .27, y + aim[1] * h * .27], ease = attack ? 1 : .3;
    this.mouse = [this.mouse[0] + (goal[0] - this.mouse[0]) * ease, this.mouse[1] + (goal[1] - this.mouse[1]) * ease];
    this.player.act({ move, aim, attack, leap }, this.mouse, this.thumb);
    this.row = [...move, this.mouse[0] / w, this.mouse[1] / h, Number(attack), ...this.thumb, Number(leap)].map(round) as unknown as HandRow;
    theater.step(draw);
    this.look();
  }
  // Thirty pictures for sixty ticks.
  picture() {
    do this.step(false); while (!this.over && this.unfilmed);
    if (!this.over) this.step(true);
    return this.over ? undefined : { row: this.row, image: this.theater.canvas.toDataURL("image/jpeg", .95) };
  }
  verdict() { return this.scene.missing(this.seen) ?? (this.unfinished ? "it went on for too long" : undefined); }
}
