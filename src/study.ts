import { MathUtils } from "three";
import { greatbow } from "./bestiary";
import { measureFrame } from "./frameCost";
import { dayNight, waveHour } from "./dayNight";
import { putRow } from "./rules/columns";
import { destroy } from "./rules/ecs";
import { attend, welcomeBack } from "./rules/presence";
import { fixtureOf, type Fixture, type FixtureId } from "./rules/fixtures";
import { enlist, type Plan } from "./rules/run";
import { arena, fighterAt, flying, living, Run, Study, Wave } from "./rules/schema";
import { nextWave } from "./rules/waves";
import { seasonNames, type SeasonName } from "./season";
import { snowfalls } from "./snow";
import type { Cameraman } from "./view/cameraman";
import type { Show } from "./view/show";
import type { Stage } from "./view/stage";

const el = (id: string) => document.getElementById(id)!, game = el("game");
const button = (id: string) => el(id) as HTMLButtonElement, input = (id: string) => el(id) as HTMLInputElement;
const pressed = (node: HTMLButtonElement) => node.ariaPressed === "true";
const flip = (node: HTMLButtonElement) => { node.ariaPressed = String(!pressed(node)); };
export const devFixtures = import.meta.env.DEV || import.meta.env.MODE === "qa";
export const query = new URLSearchParams(location.search);

const capeViews = ["Whole figure", "Close", "In play"];

// The switches and sliders that come with some of the fixtures. What the rules
// have to know about them is written in the game's Study row.
export class StudyTools {
  private scene: Fixture = fixtureOf(undefined);
  private readonly time = input("winter-time");
  private readonly season = el("season") as HTMLSelectElement;
  private readonly snowfall = el("snowfall") as HTMLSelectElement;
  private readonly region = el("snow-region");
  private readonly enemies = input("winter-enemies");
  private readonly turnSeason = button("season-turn");
  private readonly moment = input("season-moment");
  private readonly cape = button("cape-worn");
  private readonly angle = button("cape-view");
  private readonly partner = button("cape-partner");
  private readonly foes = button("cape-enemies");
  private readonly wheel = input("wheel-enabled");
  private readonly lead = input("jackal-aim-lead");
  // How far from its usual hour a fixture plays.
  private hours = 0;

  // `change` alters the game between two ticks.
  constructor(private readonly stage: Stage, private readonly show: Show, private readonly cameraman: Cameraman,
    private readonly change: (what: () => void) => void) {
    const { wheel, lead } = this;
    const on = (node: HTMLElement, act: () => void) => { node.onclick = () => { node.blur(); act(); }; };
    this.time.oninput = () => this.applyTime();
    this.season.replaceChildren(...seasonNames.map(name => new Option(name[0].toUpperCase() + name.slice(1), name)));
    this.season.onchange = () => { this.season.blur(); this.applySeason(); };
    this.snowfall.replaceChildren(new Option("By region", ""), ...snowfalls.map(({ label }, i) => new Option(label, String(i))));
    this.snowfall.onchange = () => { this.snowfall.blur(); this.applySnow(); };
    // The keys belong to the fighter again as soon as a slider is let go.
    this.enemies.onchange = () => {
      this.enemies.blur();
      this.summon(this.enemies.checked);
    };
    on(this.cape, () => {
      flip(this.cape);
      show.ride(pressed(this.cape));
    });
    on(this.angle, () => { this.angle.textContent = capeViews[(capeViews.indexOf(this.angle.textContent!) + 1) % capeViews.length]; });
    on(button("cape-turn"), () => { cameraman.yaw += Math.PI / 2; });
    on(this.partner, () => {
      flip(this.partner);
      const come = pressed(this.partner), partner = fighterAt(1);
      change(() => {
        if (Run.players[arena] < 2) enlist(true);
        else attend(partner, come ? { k: "back" } : { k: "away", leaving: true });
        // There may be no next wave to come back with.
        if (come) welcomeBack();
      });
    });
    on(this.foes, () => {
      flip(this.foes);
      this.summon(pressed(this.foes));
    });
    // The change runs out from the fighter. The slider holds it at any moment,
    // and the button lets it run on.
    on(this.turnSeason, () => {
      const { season } = stage;
      if (season.held) season.held = false; else this.next();
    });
    const cost = button("frame-cost"), costs = el("frame-costs");
    on(cost, () => {
      costs.textContent = "Measuring…";
      // Let the words appear first.
      setTimeout(() => { costs.textContent = measureFrame(stage); }, 60);
    });
    this.moment.oninput = () => {
      const { season } = stage, seconds = this.moment.valueAsNumber;
      if (!season.seconds) this.next();
      season.hold(seconds);
    };
    for (const slider of [this.time, this.moment]) slider.onpointerup = () => slider.blur();
    el("winter-tools").onkeydown = e => { if (e.key !== "Escape") e.stopPropagation(); };
    wheel.onchange = () => this.tell();
    lead.value = String(greatbow.aimLead);
    lead.oninput = () => { this.showLead(); this.tell(); };
    this.showLead();
  }
  private summon(enemies: boolean) {
    this.tell();
    this.change(() => {
      for (const kind of [living.enemies, flying.shots, flying.drops]) for (const e of kind.list()) destroy(e);
      Wave.queued[arena] = 0;
      if (enemies) nextWave();
    });
  }
  private get id(): string { return this.scene.id; }
  private get pistol() { return this.id === "wheellock"; }
  // The comparison switch belongs to fixtures. Everywhere else the guard, the
  // footwork and the swings are those of the published game.
  private get canCompareStyles() { return devFixtures && !this.scene.campaign; }
  private get studied() { return !!this.scene.seasons; }
  // The season that is picked. The address can ask for one.
  get picked() { return this.studied ? this.season.value as SeasonName : undefined; }
  // The light of a wave, moved to the hour that the address asks for.
  // The slider of the winter study keeps it still.
  hour(wave: number, progress?: number) { return (this.studied ? waveHour(this.scene.wave) : waveHour(wave, progress)) + this.hours; }

  // ---- What the rules should know
  private settings() {
    return { aimLead: this.lead.valueAsNumber, wheel: !this.canCompareStyles || this.wheel.checked, alone: this.studied && !this.enemies.checked || !!this.scene.cape && !pressed(this.foes) };
  }
  private tell() { this.change(() => putRow(Study, arena, this.settings())); }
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
    const { scene } = this;
    const start = waveHour(scene.wave), asked = devFixtures && scene.id && query.has("hour") ? Number(query.get("hour")) : start;
    this.hours = Number.isFinite(asked) ? asked - start : 0;
    dayNight.setHour(start + this.hours);
    this.time.value = String(Math.round(dayNight.hour * 60) % 1440);
    this.snowfall.value = "";
    this.showTime();
    const begins = seasonNames.find(name => name === query.get("season")) ?? (query.get("fixture") === "winter" ? "winter" : "spring");
    this.season.value = begins;
    this.applySnow();
    this.stage.syncLighting();
    this.cameraman.range = devFixtures && this.pistol;
    this.cape.ariaPressed = "true";
    this.partner.ariaPressed = this.foes.ariaPressed = "false";
    this.angle.textContent = capeViews[0];
    this.show.ride(!!scene.cape);
  }
  // The cape is looked at from near by, at the height of the eyes.
  get near() { return !!this.scene.cape && this.angle.textContent !== capeViews[2]; }
  frame() {
    const { stage: { camera, target }, cameraman, show: { mine: { at }, mate } } = this, close = this.angle.textContent === capeViews[1];
    // Keep the boots clear of the touch sticks in portrait.
    const portrait = camera.aspect < .85, beside = !close && mate?.view.visible && mate.view.at.distanceTo(at) < 3.2 ? mate.view.at : undefined;
    cameraman.setZoom(Math.min(portrait ? .88 : 1, 2.05 * camera.aspect));
    // Both fighters share the picture while they stand together.
    const slope = Math.tan(MathUtils.degToRad(camera.fov / 2)) / camera.zoom * camera.aspect;
    const back = close ? 2.15 : beside ? Math.max(4, (beside.distanceTo(at) / 2 + .75) / slope) : 3.4, height = close ? 1.62 : 1.75, aim = (close ? 1.18 : .90) - (portrait ? .10 : 0);
    const sin = Math.sin(cameraman.yaw), cos = Math.cos(cameraman.yaw);
    const x = beside ? (at.x + beside.x) / 2 : at.x, z = beside ? (at.z + beside.z) / 2 : at.z;
    camera.position.set(x + back * sin, at.y + height, z + back * cos);
    target.set(x, at.y + aim, z);
    camera.lookAt(target);
    cameraman.take(cameraman.yaw, at);
  }
  private applySeason() { this.stage.setSeason(this.picked!); }
  // The year goes round in its order, out from where the fighter stands.
  private next() {
    const { stage, season, show: { mine: { at } } } = this;
    season.value = seasonNames[(seasonNames.findIndex(name => name === season.value) + 1) % seasonNames.length];
    stage.turnSeason(this.picked!, at);
  }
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
    if (!this.studied) return;
    el("snow-choice").hidden = this.picked !== "winter";
    const { season, snow } = this.stage, { x, z } = this.show.mine.at, here = snow?.kindAt(x, z).label ?? "";
    if (this.region.textContent !== here) this.region.textContent = here;
    const seconds = season.seconds.toFixed(2), label = season.held ? "Play" : season.running ? "Changing…" : "Next season";
    if (this.moment.value !== String(Number(seconds)) && document.activeElement !== this.moment) this.moment.value = seconds;
    el("season-seconds").textContent = season.seconds.toFixed(1) + " s";
    if (this.turnSeason.textContent !== label) this.turnSeason.textContent = label;
    this.turnSeason.disabled = season.running && !season.held;
  }
  private applySnow() { this.stage.setSnowfall(this.snowfall.value ? Number(this.snowfall.value) : undefined); }
  // Each fixture's own controls stand beside the picture while it is played.
  open(playing: boolean) {
    el("wheel-setting").hidden = !this.canCompareStyles;
    el("jackal-aim-setting").hidden = !devFixtures || this.id !== "jackal";
    game.toggleAttribute("data-winter", this.studied && playing);
    el("winter-tools").hidden = !(this.studied && playing);
    game.toggleAttribute("data-cape", !!this.scene.cape && playing);
    el("cape-tools").hidden = !(this.scene.cape && playing);
  }
}
