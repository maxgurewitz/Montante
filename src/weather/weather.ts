import * as T from "three";
import { dayNight } from "../dayNight";
import type { Stage } from "../view/stage";
import { channels, clear, flashAt, kinds, skyAt, thunderOf, type KindName } from "./course";
import { Fall } from "./fall";
import { FlyingLeaves } from "./leaves";
import { WeatherSound } from "./sound";
import { Veil, type Walker } from "./veil";

// The weather of the seasons. It changes what is seen and heard, and never the
// rules. What it does to the land travels in the daylight, which every material
// reads already, so that a clear day costs next to nothing.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
// While a storm is held, its lightning goes round and round between these.
const thick = { from: 16, to: 52 } as const;

export class Weather {
  kind?: KindName;
  age = 0;
  held = false;
  private readonly sky = clear();
  private readonly goal = clear();
  private readonly fall: Fall;
  private readonly leaves = new FlyingLeaves();
  private readonly veil: Veil;
  private readonly sound: WeatherSound;
  // The clock of the lightning, which runs on while the rest is held.
  private bolts = 0;
  constructor(private readonly stage: Stage) {
    const { scene, shadows, renderer, atmosphere, sound } = stage;
    this.fall = new Fall(shadows);
    scene.add(this.fall.root, this.leaves.mesh);
    this.veil = atmosphere.veil = new Veil(renderer, (x, z) => stage.ponds?.layout.depth(x, z) ?? -99, atmosphere.composite);
    this.sound = new WeatherSound(sound);
  }
  get running() { return !!this.kind; }
  get seconds() { return this.kind ? kinds[this.kind].seconds : 0; }
  start(kind: KindName, at = 0) {
    this.sound.load();
    this.kind = kind;
    this.age = this.bolts = at;
    this.held = false;
  }
  // It passes within a few seconds. The land dries more slowly.
  stop() { this.kind = undefined; this.held = false; }
  // Keep it at this moment, as if it had come that far by itself.
  hold(at: number) {
    this.age = this.bolts = at;
    this.held = true;
    if (this.kind) Object.assign(this.sky, skyAt(this.kind, at, this.goal));
  }
  // Away with it at once.
  clear() {
    this.stop();
    Object.assign(this.sky, clear());
    this.light(0);
  }

  update(dt: number, clock: number, camera: T.PerspectiveCamera, at: Walker, walkers: readonly Walker[], height: number) {
    const { sky, goal, kind } = this, light = dayNight.uniform.value;
    light.seconds = clock;
    let flash = 0;
    if (kind) {
      const before = this.bolts;
      if (!this.held) this.age += dt;
      this.bolts += dt;
      if (this.held && this.bolts > thick.to && this.age >= thick.from && this.age <= thick.to) this.bolts = thick.from;
      const stormy = !this.held || this.age >= thick.from && this.age <= thick.to;
      if (stormy) {
        flash = flashAt(kind, this.bolts, calm.matches);
        for (const { at: second, far } of thunderOf(kind)) if (before < second && this.bolts >= second) this.sound.thunder(far);
      }
      skyAt(kind, this.age, goal);
      if (this.age >= kinds[kind].seconds) this.stop();
    }
    if (!this.kind) for (const name of channels) goal[name] = 0;
    for (const name of channels) {
      const pace = this.kind ? 5 : name === "wet" ? .11 : .8;
      sky[name] += (goal[name] - sky[name]) * -Math.expm1(-pace * dt);
      if (!goal[name] && Math.abs(sky[name]) < .003) sky[name] = 0;
    }
    this.light(flash);
    this.fall.update(dt, sky, at, height);
    this.leaves.update(dt, sky.leaves, sky.gale, at);
    this.veil.update(dt, sky, camera, at, walkers);
    this.sound.update(sky);
  }
  private light(flash: number) {
    const { sky, stage } = this, { mood, uniform: { value: light } } = dayNight;
    stage.snow.hush = Math.min(1, 1.15 * sky.glitter);
    light.wet = sky.wet; light.rain = sky.rain; light.gale = sky.gale;
    if (mood.gloom === sky.gloom && mood.green === sky.green && mood.haze === sky.haze && mood.flash === flash) return;
    mood.gloom = sky.gloom; mood.green = sky.green; mood.haze = sky.haze; mood.flash = flash;
    mood.stamp++;
    dayNight.setHour(dayNight.hour);
    stage.syncLighting();
  }
}
