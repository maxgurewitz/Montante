import * as T from "three";
import { dayNight } from "../dayNight";
import type { Stage } from "../view/stage";
import type { WaveSky } from "../rules/waves";
import { afterwards, channels, clear, flashAt, kinds, skyAt, thunderOf, whileFought, type KindName, type Sky } from "./course";
import { Dust, soilOf } from "./dust";
import { Fall } from "./fall";
import { FlyingLeaves } from "./leaves";
import { WeatherSound } from "./sound";
import { Veil, type Walker } from "./veil";

// The weather of the seasons. It changes what is seen and heard, and never the
// rules. What it does to the land travels in the daylight, which every material
// reads already, so that a clear day costs next to nothing.
// While a storm is held, its lightning goes round and round between these.
const thick = { from: 16, to: 52 } as const;

export class Weather {
  kind?: KindName;
  age = 0;
  held = false;
  private readonly sky = clear();
  private readonly goal = clear();
  private readonly fall: Fall;
  private readonly dust: Dust;
  private readonly leaves: FlyingLeaves;
  private readonly ahead = new T.Vector3();
  private readonly veil: Veil;
  private readonly sound: WeatherSound;
  // The clock of the lightning, which runs on while the rest is held.
  private bolts = 0;
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)");
  // How far the thunder has been told. None is lost when the clock is set right.
  private told = 0;
  // Something else may say what the sky does: how it is now, how bright the
  // lightning is, and which thunder is heard, by how far away it was.
  guide?: (sky: Sky) => { flash: number; thunder: readonly number[] };
  constructor(private readonly stage: Stage) {
    const { scene, shadows, renderer, atmosphere, sound } = stage;
    this.fall = new Fall(shadows);
    this.dust = new Dust(shadows, stage.ground.cover.texture, soilOf(stage.ground, (x, z) => (stage.ponds?.layout.depth(x, z) ?? -99) > -1));
    this.leaves = new FlyingLeaves(this.dust.whirl);
    scene.add(this.fall.root, this.dust.root, this.leaves.mesh);
    this.veil = atmosphere.veil = new Veil(renderer, (x, z) => stage.ponds?.layout.depth(x, z) ?? -99, atmosphere.composite);
    this.sound = new WeatherSound(sound);
  }
  get running() { return !!this.kind; }
  get seconds() { return this.kind ? kinds[this.kind].seconds : 0; }
  start(kind: KindName, at = 0) {
    this.sound.load();
    this.kind = kind;
    this.age = this.bolts = this.told = at;
    this.held = false;
  }
  // It passes within a few seconds. The land dries more slowly.
  stop() { this.kind = this.course = undefined; this.held = false; }
  // Keep it at this moment, as if it had come that far by itself.
  hold(at: number) {
    this.age = this.bolts = this.told = at;
    this.held = true;
    if (this.kind) Object.assign(this.sky, skyAt(this.kind, at, this.goal));
  }
  // A run says what there is, and how many seconds ago it began. Less than none
  // means that it is still on its way.
  led = false;
  // How far into its own course the wave has it.
  private course?: { at: number; bolts: number };
  follow(now: WaveSky | undefined) {
    this.led = true;
    this.course = undefined;
    if (now) this.sound.load();
    const passed = now?.won && afterwards(now.kind, now.age - now.won.since, now.won.since, now.won.lasts);
    if (!now || now.age < 0 || now.won && passed === undefined) { if (this.kind) this.stop(); return; }
    const { kind, age } = now, course = this.course = passed === undefined ? whileFought(kind, age) : { at: passed, bolts: Infinity };
    if (this.kind === kind) return;
    this.start(kind, course.at);
    this.told = course.bolts;
    // Whoever comes into the middle of it finds it there.
    if (age > 1) Object.assign(this.sky, skyAt(kind, course.at, this.goal));
  }
  // How much of the picture the far land fills. Nothing may hide it then, and the
  // veil knows no sky.
  seen = 0;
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
      if (this.course) {
        this.age = this.course.at;
        this.bolts = this.course.bolts;
        // The lightning starts over. Nothing is heard again.
        if (this.bolts < this.told) this.told = this.bolts;
      } else {
        if (!this.held) this.age += dt;
        this.bolts += dt;
      }
      if (this.held && this.bolts > thick.to && this.age >= thick.from && this.age <= thick.to) this.bolts = thick.from;
      const stormy = !this.held || this.age >= thick.from && this.age <= thick.to;
      if (stormy) {
        flash = flashAt(kind, this.bolts, this.calm.matches);
        for (const { at: second, far } of thunderOf(kind)) if (this.told < second && this.bolts >= second) this.sound.thunder(far);
      }
      this.told = this.held ? this.bolts : Math.max(this.told, this.bolts);
      skyAt(kind, this.age, goal);
      if (this.age >= kinds[kind].seconds) this.stop();
      const near = 1 - T.MathUtils.smoothstep(this.seen, 0, .3);
      goal.mist *= T.MathUtils.lerp(.13, 1, near);
      goal.haze *= T.MathUtils.lerp(.2, 1, near);
      goal.snow *= T.MathUtils.lerp(.7, 1, near);
      goal.steam *= near;
    }
    if (!this.kind) for (const name of channels) goal[name] = 0;
    if (this.guide) {
      this.sound.load();
      const { flash: light, thunder } = this.guide(goal);
      flash = light;
      for (const far of thunder) this.sound.thunder(far);
    }
    for (const name of channels) {
      const pace = this.kind || this.guide ? 5 : name === "wet" ? .11 : .8;
      sky[name] += (goal[name] - sky[name]) * -Math.expm1(-pace * dt);
      if (!goal[name] && Math.abs(sky[name]) < .003) sky[name] = 0;
    }
    this.light(flash);
    this.fall.update(dt, sky, at, height);
    this.dust.update(dt, sky, at, camera.getWorldDirection(this.ahead), height);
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
