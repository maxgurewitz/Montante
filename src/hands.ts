import { Vector2 } from "three";
import type { Controls } from "./input";
import { pistolAiming } from "./rules/arsenal";
import type { Entity } from "./rules/ecs";
import { isOffBalance, owns } from "./rules/fighter";
import { viewFrom, type Act, type Input, type Score, type View } from "./rules/input";
import { BombCast, Drawing, Gait, GiftWalk, Gloves, Leaping, Position, Whirling } from "./rules/schema";
import { now } from "./rules/time";
import { AttackCircle, glovesRemaining } from "./whirlwind";

// What the hands need to know about the screen they are playing on.
export interface Eyes {
  readonly yaw: number;
  view(): View;
  // The bearing in the world of a direction on the screen.
  heading(x: number, y: number): number;
}

const sampled = ({ k }: Act) => k === "aim" || k === "hold" || k === "sustain";
// The room takes no more than this in one tick (MOST_ACTS in its wire.rs).
const mostActs = 12;

// Turns presses and drags into what the rules understand. Everything a player
// does goes through here, and nothing else about the page reaches the game.
export class Hands {
  private acts: Act[] = [];
  private readonly circle = new AttackCircle();
  // Whether the button or the thumb that attacks is down.
  private down = false;
  private readonly way = new Vector2();
  // A mouse aims from the fighter, wherever the pointer is.
  pointing?: () => Vector2 | undefined;
  // What the music would like the rules to wait for.
  score?: () => Score | undefined;
  // Somebody else plays, in a fixture whose scenes are only to be watched.
  pilot?: (input: Input) => Input;
  constructor(private readonly eyes: Eyes, private readonly me: () => Entity | undefined) {}

  push(act: Act) {
    const { acts } = this;
    // Only the last sample of a drag matters to a tick. One movement of the
    // thumb can be several kinds of sample, so look past the others.
    if (sampled(act)) {
      for (let i = acts.length - 1; i >= 0 && sampled(acts[i]); i--) {
        if (acts[i].k === act.k) { acts.splice(i, 1); break; }
      }
    }
    acts.push(act);
  }
  private readonly toward = (x: number, y: number) => x * x + y * y > 0 ? this.eyes.heading(x, y) : undefined;

  readonly strike = (x: number, y: number) => { this.push({ k: "strike", heading: this.toward(x, y) }); return true; };
  readonly refineAim = (x: number, y: number) => {
    const heading = this.toward(x, y);
    if (heading !== undefined) this.push({ k: "aim", heading });
  };
  readonly leap = () => this.push({ k: "leap" });
  // A contact can start at center. Only directional input starts the draw.
  readonly press = () => { this.down = true; const f = this.me(); if (f && owns(f, "wheellock")) this.push({ k: "press" }); };
  // x and y are how the hand has moved. `aim` is where that points, if his own
  // steps have turned it since.
  readonly trace = (x: number, y: number, time: number, aim = { x, y }) => {
    const f = this.me();
    if (!f) return;
    // Once a spin starts, the rest of that hold belongs to the gloves.
    if (Whirling.has(f)) { this.circle.reset(); return; }
    if (owns(f, "wheellock")) this.push({ k: "hold", x, y, heading: x * x + y * y > .04 ? this.eyes.heading(aim.x, aim.y) : undefined });
    if (!owns(f, "gale-gloves") || pistolAiming(f)) return;
    if (glovesRemaining(Gloves, f, now) > 0 || Leaping.has(f) || Gait.special.of(f) || BombCast.has(f) || isOffBalance(f) || GiftWalk.has(f)) {
      this.circle.reset();
      return;
    }
    const direction = this.circle.sample(x, y, time);
    if (direction) this.push({ k: "whirl", way: -direction });
  };
  readonly lift = (released: boolean) => {
    this.down = false;
    this.circle.reset();
    this.push({ k: "lift", fired: released });
  };
  startCircle() { this.circle.reset(); }
  forget() { this.acts = []; this.down = false; this.circle.reset(); }

  // Everything since the last tick.
  read(controls: Controls): Input {
    const { yaw } = this.eyes, { x, y } = controls.movement(this.way), c = Math.cos(yaw), s = Math.sin(yaw), f = this.me();
    // One circle starts the spin. Holding on is enough to keep it going.
    if (this.down && f && Whirling.has(f)) this.push({ k: "sustain" });
    // The rest waits for the next tick. A lost lift would leave the thumb down.
    const acts = this.acts.splice(0, mostActs), score = this.score?.();
    let sight: number | undefined;
    // The bearing changes with every step, and only a drawn pistol follows it.
    if (f && Drawing.has(f)) {
      const mouse = this.pointing?.(), at = mouse ?? controls.blade;
      if (at.lengthSq() > (mouse ? 64 : .04)) sight = this.eyes.heading(at.x, at.y);
    }
    const input: Input = { x: x * c + y * s, z: y * c - x * s, jump: controls.jumpHeld, ...(sight !== undefined && { sight }),
      ...(f && { view: viewFrom(this.eyes.view(), Position.at(f)) }), acts, ...(score && { score }) };
    return this.pilot ? this.pilot(input) : input;
  }
}
