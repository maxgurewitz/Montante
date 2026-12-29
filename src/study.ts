import { MathUtils } from "three";
import { greatbow } from "./bestiary";
import { dayNight, waveHour } from "./dayNight";
import { rewards } from "./bossRewards";
import { RidingOutfit } from "./ridingOutfit";
import { putRow } from "./rules/columns";
import { destroy } from "./rules/ecs";
import { fixtureOf, type Fixture, type FixtureId } from "./rules/fixtures";
import type { Plan } from "./rules/run";
import { arena, flying, living, Study, Wave } from "./rules/schema";
import { nextWave } from "./rules/waves";
import { gameplayFrame, type Cameraman } from "./view/cameraman";
import type { Show } from "./view/show";
import type { Stage } from "./view/stage";

const el = (id: string) => document.getElementById(id)!, game = el("game");
const button = (id: string) => el(id) as HTMLButtonElement, input = (id: string) => el(id) as HTMLInputElement;
const pressed = (node: HTMLElement) => node.ariaPressed === "true";
const flip = (node: HTMLElement) => { node.ariaPressed = String(!pressed(node)); };
export const devFixtures = import.meta.env.DEV || import.meta.env.MODE === "qa";
export const query = new URLSearchParams(location.search);

const stanceViews = ["Low view", "High view", "Wide view"], ridingViews = ["Detail", "Full", "Wide"];

interface Host {
  // Start the same fixture over.
  restart(): void;
  // Change the game between two ticks.
  change(what: () => void): void;
}
// The switches and sliders that come with some of the fixtures. What the rules
// have to know about them is written in the game's Study row.
export class StudyTools {
  private scene: Fixture = fixtureOf(undefined);
  private readonly heightAim = button("height-aim");
  private readonly combat = button("aim-combat");
  private readonly view = button("stance-view");
  private readonly slowly = button("stance-slow");
  private readonly freeze = button("stance-freeze");
  private readonly cloak = button("stance-cloak");
  private readonly riding = button("riding-toggle");
  private readonly turn = button("riding-turn");
  private readonly time = input("study-time");
  private readonly baked = input("study-bake");
  private readonly blades = input("lawn-blades");
  private readonly pondEnemies = input("pond-enemies");
  private readonly wheel = input("wheel-enabled");
  private readonly lead = input("jackal-aim-lead");
  private outfit?: RidingOutfit;
  private angle = 0;
  // How far from its usual hour a fixture plays.
  private hours = 0;

  constructor(private readonly stage: Stage, private readonly show: Show, private readonly cameraman: Cameraman, private readonly host: Host) {
    const { heightAim, combat, view, slowly, freeze, cloak, riding, turn, time, baked, blades, pondEnemies, wheel, lead } = this;
    const on = (node: HTMLElement, act: () => void) => { node.onclick = () => { node.blur(); act(); }; };
    on(riding, () => { flip(riding); this.outfit?.show(pressed(riding)); });
    on(turn, () => { cameraman.yaw += Math.PI / 2; });
    on(heightAim, () => {
      flip(heightAim);
      heightAim.textContent = pressed(heightAim) ? "Height aim on" : "Height aim off";
      this.tell();
    });
    on(combat, () => { flip(combat); host.restart(); });
    on(button("aim-reset"), () => host.restart());
    on(view, () => {
      this.angle = (this.angle + 1) % 3;
      view.textContent = this.views[this.angle];
    });
    for (const node of [slowly, freeze, cloak]) on(node, () => {
      flip(node);
      this.dress();
      freeze.textContent = pressed(freeze) ? "Play" : "Freeze";
      this.tell();
    });
    time.oninput = () => this.applyTime();
    time.onpointerup = () => { if (this.water || this.lawn) time.blur(); };
    baked.onchange = () => { if (this.bake || this.lawn) dayNight.uniform.value.surfaceBake = baked.checked ? 1 : 0; };
    el("lighting-study").onkeydown = e => { if (e.key !== "Escape") e.stopPropagation(); };
    blades.onchange = () => { blades.blur(); stage.lawn?.show(blades.checked); };
    pondEnemies.onchange = () => {
      if (!this.scene.optionalEnemies) return;
      pondEnemies.blur();
      host.change(() => {
        Study.still[arena] = Number(!pondEnemies.checked);
        for (const kind of [living.enemies, flying.shots, flying.drops]) for (const e of kind.list()) destroy(e);
        Wave.queued[arena] = 0;
        if (pondEnemies.checked) nextWave();
      });
    };
    wheel.onchange = () => this.tell();
    lead.value = String(greatbow.aimLead);
    lead.oninput = () => { this.showLead(); this.tell(); };
    this.showLead();
  }
  private get id(): string { return this.scene.id; }
  get water() { return this.id === "water"; }
  // The new short grass, before it reaches the published game.
  get lawn() { return devFixtures && this.id === "short-grass"; }
  // The land alone.
  get bake() { return this.id === "lighting-study"; }
  // The fighter alone, seen from close by.
  get poses() { return this.id === "footwork" || this.id === "riding-boots"; }
  private get aiming() { return this.id === "vertical-aim"; }
  private get rides() { return this.id === "riding-boots"; }
  private get pistol() { return this.id === "wheellock"; }
  private get views() { return this.rides ? ridingViews : stanceViews; }
  // The comparison switch belongs to fixtures. Everywhere else the guard, the
  // footwork and the swings are those of the published game.
  private get canCompareStyles() { return devFixtures && !this.scene.campaign && !this.aiming; }
  get frozen() { return this.poses && pressed(this.freeze); }
  get pace() { return this.poses && pressed(this.slowly) ? .25 : 1; }
  // These keep the hour that their slider or their seed gives them.
  get ownHour() { return this.bake || this.poses || this.water || this.lawn || this.aiming; }
  // The light of a wave, moved to the hour that the address asks for.
  hour(wave: number, progress?: number) { return waveHour(wave, progress) + this.hours; }

  // ---- What the rules should know
  private settings() {
    return { aimLead: this.lead.valueAsNumber, aimHeight: pressed(this.heightAim), wheel: !this.canCompareStyles || this.wheel.checked,
      still: this.scene.optionalEnemies ? !this.pondEnemies.checked : this.aiming && !pressed(this.combat) };
  }
  private tell() { this.host.change(() => putRow(Study, arena, { ...this.settings(), frozen: this.frozen })); }
  plan(fixture: FixtureId | undefined): Partial<Plan> {
    this.scene = fixtureOf(fixture);
    if (this.scene.campaign) return { fixture };
    const gift = this.id === "boss-reward" ? rewards.find(({ id }) => id === query.get("reward"))?.id : undefined;
    return { fixture, study: { ...this.settings(), gift }, ...(this.pistol && query.get("gloves") === "1" && { gifts: ["gale-gloves"] }) };
  }
  private showLead() { (el("jackal-aim-value") as HTMLOutputElement).value = this.lead.valueAsNumber.toFixed(2); }

  // ---- What the player sees
  // Before a fixture is laid out, everything goes back to how it starts.
  reset(fixture: FixtureId | undefined) {
    this.scene = fixtureOf(fixture);
    const { view, freeze, cloak, baked, time, scene } = this;
    this.angle = 0;
    view.textContent = this.views[0];
    if (this.rides) cloak.ariaPressed = "false";
    freeze.ariaPressed = "false";
    freeze.textContent = "Freeze";
    this.pondEnemies.checked = this.blades.checked = true;
    this.stage.lawn?.show(true);
    const start = waveHour(scene.wave), asked = devFixtures && scene.id && query.has("hour") ? Number(query.get("hour")) : start;
    this.hours = Number.isFinite(asked) ? asked - start : 0;
    dayNight.uniform.value.surfaceBake = 1;
    baked.checked = true;
    if (this.bake || this.water || this.lawn) {
      time.value = String(Math.round(MathUtils.euclideanModulo(start + this.hours, 24) * 60) % 1440);
      this.applyTime();
    } else {
      dayNight.setHour(start + this.hours);
      this.stage.syncLighting();
    }
    const riding = devFixtures && (this.rides || this.pistol);
    if (riding) {
      this.outfit ??= new RidingOutfit(this.show.mine.figure);
      this.riding.ariaPressed = "true";
    }
    this.outfit?.show(riding);
    this.cameraman.range = devFixtures && this.pistol;
  }
  // The rider is looked at from the side.
  get yaw() { return this.rides ? .48 : 0; }
  dress() { this.show.mine.cloaked = !this.poses || pressed(this.cloak); }
  private applyTime() {
    const { time } = this, minutes = time.valueAsNumber;
    const text = [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, "0")).join(":");
    el("study-hour").textContent = text;
    time.setAttribute("aria-valuetext", text);
    dayNight.setHour(minutes / 60);
    this.stage.syncLighting();
  }
  // Each fixture's own controls stand beside the picture while it is played.
  open(playing: boolean) {
    const lighting = this.bake && playing, practice = this.poses && playing, ponds = this.water && playing, lawn = this.lawn && playing;
    el("wheel-setting").hidden = !this.canCompareStyles;
    el("jackal-aim-setting").hidden = !devFixtures || this.id !== "jackal";
    game.toggleAttribute("data-study", lighting);
    game.toggleAttribute("data-footwork", practice);
    game.toggleAttribute("data-riding", practice && this.rides);
    game.toggleAttribute("data-ponds", ponds);
    game.toggleAttribute("data-lawn", lawn);
    el("footwork-tools").hidden = !practice;
    this.riding.hidden = this.turn.hidden = !this.rides;
    el("aim-tools").hidden = !(this.aiming && playing);
    el("lighting-study").hidden = !lighting && !ponds && !lawn;
  }

  // ---- The camera
  // From above the seeded shale field, for looking at the land alone.
  overlook() {
    const { camera, target } = this.stage, { height, back, aim, lead } = gameplayFrame;
    target.set(26.4, 1.5, 29.2);
    camera.position.set(0, (height - aim) * 1.22, (back + lead) * 1.22).add(target);
    camera.lookAt(target);
  }
  // Keep a constant scale and let the player orbit even a frozen pose.
  frame() {
    const { stage: { camera, target }, cameraman, show: { mine: { at } }, angle } = this, wide = angle === 2, portrait = camera.aspect < .85;
    let zoom = Math.min(1, 1.35 * camera.aspect), back = 4.4, height = 3.1, aim = 1.04;
    if (wide) {
      zoom = cameraman.zoom();
      ({ back, height, aim } = gameplayFrame);
    } else if (this.rides) {
      const full = angle === 1;
      // Keep the soles clear of the touch sticks in portrait.
      zoom = Math.min(portrait ? .88 : 1, 2.05 * camera.aspect);
      back = full ? 3.22 : 1.96;
      height = full ? 1.89 : 1.52;
      aim = (full ? .87 : .54) - (portrait ? .095 : 0);
    } else if (angle === 1) {
      back = 1.8;
      height = 6.7;
    }
    cameraman.setZoom(zoom);
    const sin = Math.sin(cameraman.yaw), cos = Math.cos(cameraman.yaw), lead = wide ? gameplayFrame.lead : 0;
    camera.position.set(at.x + back * sin, at.y + height, at.z + back * cos);
    target.set(at.x - lead * sin, at.y + aim, at.z - lead * cos);
    camera.lookAt(target);
    cameraman.take(cameraman.yaw, at);
  }
}
