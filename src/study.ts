import { MathUtils } from "three";
import { greatbow } from "./bestiary";
import { dayNight, waveHour } from "./dayNight";
import { RidingOutfit } from "./ridingOutfit";
import { putRow } from "./rules/columns";
import { destroy } from "./rules/ecs";
import { fixtureOf, type Fixture, type FixtureId } from "./rules/fixtures";
import type { Plan } from "./rules/run";
import { arena, flying, living, Study, Wave } from "./rules/schema";
import { nextWave } from "./rules/waves";
import { winter } from "./season";
import { gameplayFrame, type Cameraman } from "./view/cameraman";
import type { Show } from "./view/show";
import type { Stage } from "./view/stage";

const el = (id: string) => document.getElementById(id)!, game = el("game");
const button = (id: string) => el(id) as HTMLButtonElement, input = (id: string) => el(id) as HTMLInputElement;
const pressed = (node: HTMLElement) => node.ariaPressed === "true";
const flip = (node: HTMLElement) => { node.ariaPressed = String(!pressed(node)); };
export const devFixtures = import.meta.env.DEV || import.meta.env.MODE === "qa";
export const query = new URLSearchParams(location.search);

const views = ["Detail", "Full", "Wide"];

// The switches and sliders that come with some of the fixtures. What the rules
// have to know about them is written in the game's Study row.
export class StudyTools {
  private scene: Fixture = fixtureOf(undefined);
  private readonly view = button("stance-view");
  private readonly slowly = button("stance-slow");
  private readonly freeze = button("stance-freeze");
  private readonly cloak = button("stance-cloak");
  private readonly riding = button("riding-toggle");
  private readonly turn = button("riding-turn");
  private readonly time = input("winter-time");
  private readonly snowDepth = input("snow-depth");
  private readonly snowFall = input("snow-fall");
  private readonly enemies = input("winter-enemies");
  private readonly turnSeason = button("season-turn");
  private readonly moment = input("season-moment");
  private readonly wheel = input("wheel-enabled");
  private readonly lead = input("jackal-aim-lead");
  private outfit?: RidingOutfit;
  private angle = 0;
  // How far from its usual hour a fixture plays.
  private hours = 0;

  // `change` alters the game between two ticks.
  constructor(private readonly stage: Stage, private readonly show: Show, private readonly cameraman: Cameraman,
    private readonly change: (what: () => void) => void) {
    const { view, slowly, freeze, cloak, riding, turn, wheel, lead } = this;
    const on = (node: HTMLElement, act: () => void) => { node.onclick = () => { node.blur(); act(); }; };
    on(riding, () => { flip(riding); this.wearOutfit(pressed(riding)); });
    on(turn, () => { cameraman.yaw += Math.PI / 2; });
    on(view, () => {
      this.angle = (this.angle + 1) % 3;
      view.textContent = views[this.angle];
    });
    for (const node of [slowly, freeze, cloak]) on(node, () => {
      flip(node);
      this.dress();
      freeze.textContent = pressed(freeze) ? "Play" : "Freeze";
      this.tell();
    });
    this.time.oninput = () => this.applyTime();
    for (const slider of [this.snowDepth, this.snowFall]) slider.oninput = () => this.applySnow();
    // The keys belong to the fighter again as soon as a slider is let go.
    this.enemies.onchange = () => {
      this.enemies.blur();
      this.tell();
      change(() => {
        for (const kind of [living.enemies, flying.shots, flying.drops]) for (const e of kind.list()) destroy(e);
        Wave.queued[arena] = 0;
        if (this.enemies.checked) nextWave();
      });
    };
    // The change runs out from the fighter. The slider holds it at any moment,
    // and the button lets it run on.
    on(this.turnSeason, () => {
      const { season } = stage;
      if (season.held) season.held = false; else stage.turnSeason(show.mine.at);
    });
    this.moment.oninput = () => {
      const { season } = stage, seconds = this.moment.valueAsNumber;
      if (!season.seconds) stage.turnSeason(show.mine.at);
      season.hold(seconds);
    };
    for (const slider of [this.time, this.snowDepth, this.snowFall, this.moment]) slider.onpointerup = () => slider.blur();
    el("winter-tools").onkeydown = e => { if (e.key !== "Escape") e.stopPropagation(); };
    wheel.onchange = () => this.tell();
    lead.value = String(greatbow.aimLead);
    lead.oninput = () => { this.showLead(); this.tell(); };
    this.showLead();
  }
  private get id(): string { return this.scene.id; }
  // The fighter alone, seen from close by.
  get poses() { return this.id === "riding-boots"; }
  private get pistol() { return this.id === "wheellock"; }
  // The comparison switch belongs to fixtures. Everywhere else the guard, the
  // footwork and the swings are those of the published game.
  private get canCompareStyles() { return devFixtures && !this.scene.campaign; }
  private get snowy() { return !!this.scene.winter; }
  get frozen() { return this.poses && pressed(this.freeze); }
  get pace() { return this.poses && pressed(this.slowly) ? .25 : 1; }
  // The light of a wave, moved to the hour that the address asks for.
  // The slider of the winter study keeps it still.
  hour(wave: number, progress?: number) { return (this.snowy ? waveHour(this.scene.wave) : waveHour(wave, progress)) + this.hours; }

  // ---- What the rules should know
  private settings() {
    return { aimLead: this.lead.valueAsNumber, wheel: !this.canCompareStyles || this.wheel.checked, alone: this.snowy && !this.enemies.checked };
  }
  private tell() { this.change(() => putRow(Study, arena, { ...this.settings(), frozen: this.frozen })); }
  plan(fixture: FixtureId | undefined): Partial<Plan> {
    this.scene = fixtureOf(fixture);
    if (this.scene.campaign) return { fixture };
    return { fixture, study: this.settings(), ...(this.pistol && query.get("gloves") === "1" && { gifts: ["gale-gloves"] }) };
  }
  private showLead() { (el("jackal-aim-value") as HTMLOutputElement).value = this.lead.valueAsNumber.toFixed(2); }

  // ---- What the player sees
  // Before a fixture is laid out, everything goes back to how it starts.
  reset(fixture: FixtureId | undefined) {
    this.scene = fixtureOf(fixture);
    const { view, freeze, cloak, scene } = this;
    this.angle = 0;
    view.textContent = views[0];
    if (this.poses) cloak.ariaPressed = "false";
    freeze.ariaPressed = "false";
    freeze.textContent = "Freeze";
    const start = waveHour(scene.wave), asked = devFixtures && scene.id && query.has("hour") ? Number(query.get("hour")) : start;
    this.hours = Number.isFinite(asked) ? asked - start : 0;
    dayNight.setHour(start + this.hours);
    this.time.value = String(Math.round(dayNight.hour * 60) % 1440);
    this.snowDepth.value = "9";
    this.snowFall.value = "50";
    this.showTime();
    this.applySnow();
    this.stage.syncLighting();
    const riding = devFixtures && (this.poses || this.pistol);
    if (riding) {
      this.outfit ??= new RidingOutfit(this.show.mine.figure);
      this.riding.ariaPressed = "true";
    }
    this.wearOutfit(riding);
    this.cameraman.range = devFixtures && this.pistol;
  }
  // The gauntlets make way for Gale Gloves.
  private wearOutfit(on: boolean) { this.outfit?.show(on, !(this.pistol && query.get("gloves") === "1")); }
  // Loose sleeves follow the arms of the pose that was just drawn.
  settle() { this.outfit?.update(this.stage.clock); }
  // The rider is looked at from the side.
  get yaw() { return this.poses ? .48 : 0; }
  dress() { this.show.mine.cloaked = !this.poses || pressed(this.cloak); }
  private showTime() {
    const minutes = this.time.valueAsNumber;
    el("winter-hour").textContent = [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, "0")).join(":");
  }
  private applyTime() {
    const usual = waveHour(this.scene.wave);
    // Within half a day of the usual hour, so that the light takes the short way.
    this.hours = MathUtils.euclideanModulo(this.time.valueAsNumber / 60 - usual + 12, 24) - 12;
    dayNight.setHour(usual + this.hours);
    this.stage.syncLighting();
    this.showTime();
  }
  // The controls follow the change of season as it runs.
  showSeason() {
    if (!this.snowy) return;
    const { season } = this.stage, seconds = season.seconds.toFixed(2), label = season.held ? "Play" : season.running ? "Changing…" : season.wintry ? "End winter" : "Bring winter";
    if (this.moment.value !== String(Number(seconds)) && document.activeElement !== this.moment) this.moment.value = seconds;
    el("season-seconds").textContent = season.seconds.toFixed(1) + " s";
    if (this.turnSeason.textContent !== label) this.turnSeason.textContent = label;
    this.turnSeason.disabled = season.running && !season.held;
  }
  private applySnow() {
    winter.depth.value = this.snowDepth.valueAsNumber / 100;
    winter.fall.value = this.snowFall.valueAsNumber / 100;
    el("snow-depth-value").textContent = this.snowDepth.value + " cm";
  }
  // Each fixture's own controls stand beside the picture while it is played.
  open(playing: boolean) {
    const practice = this.poses && playing;
    el("wheel-setting").hidden = !this.canCompareStyles;
    el("jackal-aim-setting").hidden = !devFixtures || this.id !== "jackal";
    game.toggleAttribute("data-riding", practice);
    el("riding-tools").hidden = !practice;
    game.toggleAttribute("data-winter", this.snowy && playing);
    el("winter-tools").hidden = !(this.snowy && playing);
  }

  // ---- The camera
  // Keep a constant scale and let the player orbit even a frozen pose.
  frame() {
    const { stage: { camera, target }, cameraman, show: { mine: { at } }, angle } = this, wide = angle === 2, portrait = camera.aspect < .85;
    let zoom: number, back: number, height: number, aim: number;
    if (wide) {
      zoom = cameraman.zoom();
      ({ back, height, aim } = gameplayFrame);
    } else {
      const full = angle === 1;
      // Keep the soles clear of the touch sticks in portrait.
      zoom = Math.min(portrait ? .88 : 1, 2.05 * camera.aspect);
      back = full ? 3.22 : 1.96;
      height = full ? 1.89 : 1.52;
      aim = (full ? .87 : .54) - (portrait ? .095 : 0);
    }
    cameraman.setZoom(zoom);
    const sin = Math.sin(cameraman.yaw), cos = Math.cos(cameraman.yaw), lead = wide ? gameplayFrame.lead : 0;
    camera.position.set(at.x + back * sin, at.y + height, at.z + back * cos);
    target.set(at.x - lead * sin, at.y + aim, at.z - lead * cos);
    camera.lookAt(target);
    cameraman.take(cameraman.yaw, at);
  }
}
