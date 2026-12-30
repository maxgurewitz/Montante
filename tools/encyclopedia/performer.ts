import { bestiary } from "../../src/bestiary";
import { type HandRow, keysFor } from "../../src/encyclopedia/track";
import type { Scheme } from "../../src/encyclopedia/entries";
import { addEnemy } from "../../src/rules/enemies";
import { healthOf, maxHealth } from "../../src/rules/fighter";
import type { Entity } from "../../src/rules/ecs";
import { arena, Attacking, Enemy, flying, Gait, type GiftId, living, Position, Run, Swinging, Whirling } from "../../src/rules/schema";
import { scenes, type Scene } from "./scenes";

type Pair = readonly [x: number, y: number];
// What the player wants at this moment, in directions on the screen.
export interface Hand { move?: Pair; aim?: Pair; attack?: boolean; leap?: boolean;
  // Nothing worth showing yet. Only for the beginning of a scene.
  unfilmed?: boolean }
export interface Foe { id: Entity; species: string; distance: number; attacking: boolean }
export interface Sight {
  readonly foes: readonly Foe[];
  readonly arrows: number;
  // The way to someone, as it looks on the screen. The last one if they are gone.
  toward(foe: Foe | undefined): Pair;
}
export interface Seen { whirled: boolean; slammed: boolean; arrows: number; kills: number; hurt: boolean }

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
  readonly seen: Seen = { whirled: false, slammed: false, arrows: 0, kills: 0, hurt: false };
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
  private unfilmed = false;

  constructor(private readonly theater: Theater, readonly id: string, scheme: Scheme) {
    const scene = this.scene = scenes[id];
    if (!scene) throw Error("No scene is written for " + id);
    theater.lay({ seed: scene.seed, lens: scene.lens, gifts: scene.gifts ?? [] }, () => {
      const { x, z } = Position.at(theater.me());
      for (const [species, right, ahead] of scene.foes) {
        const form = bestiary.findIndex(b => b.species === species);
        if (form < 0 || !addEnemy(form, x + right, z - ahead)) throw Error("Nobody came for " + species);
      }
    });
    this.player = scheme === "touch" ? new Thumbs() : new MouseAndKeys(theater.canvas);
    this.mouse = [theater.canvas.clientWidth * .5, theater.canvas.clientHeight * .25];
    this.look();
    const performance = this;
    this.hands = scene.play({
      get foes() { return performance.foes; },
      get arrows() { return flying.shots.count; },
      toward: foe => this.directions.get(foe?.id) ?? this.directions.get(undefined) ?? [0, -1],
    });
  }

  private look() {
    const { theater, directions, seen } = this;
    theater.enter();
    const me = theater.me(), at = Position.at(me), [x, y] = theater.project(at.x, at.z);
    this.foes = living.enemies.list().map(id => {
      const foe = Position.at(id), [fx, fy] = theater.project(foe.x, foe.z), l = Math.hypot(fx - x, fy - y) || 1;
      directions.set(id, [(fx - x) / l, (fy - y) / l]);
      return { id, species: bestiary[Enemy.form[id]].species, distance: Math.hypot(foe.x - at.x, foe.z - at.z), attacking: Attacking.has(id) };
    }).sort((a, b) => a.distance - b.distance);
    if (this.foes[0]) directions.set(undefined, directions.get(this.foes[0].id)!);
    seen.whirled ||= Whirling.has(me);
    seen.slammed ||= Swinging.has(me) && Gait.special.of(me) === "slam";
    seen.arrows = Math.max(seen.arrows, flying.shots.count);
    seen.kills = Run.kills[arena];
    seen.hurt ||= healthOf(me) < maxHealth;
  }

  // One tick of the game.
  step(draw: boolean) {
    const { theater } = this, next = this.hands.next();
    if (next.done || ++this.ticks > 15 * 60) { this.over = true; return; }
    const { move = [0, 0], aim = this.aim, attack = false, leap = false } = next.value;
    this.aim = aim;
    this.unfilmed = !!next.value.unfilmed;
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
  verdict() { return this.scene.missing(this.seen); }
}
