import { MathUtils } from "three";
import { greatbow } from "./bestiary";
import { measureFrame } from "./frameCost";
import { dayNight, waveHour } from "./dayNight";
import { putRow } from "./rules/columns";
import { destroy } from "./rules/ecs";
import { fixtureOf, type Fixture, type FixtureId } from "./rules/fixtures";
import type { Plan } from "./rules/run";
import { arena, flying, living, Study, Wave } from "./rules/schema";
import { nextWave } from "./rules/waves";
import { seasonNames, type SeasonName } from "./season";
import { snowfalls } from "./snow";
import type { SeasonMusic } from "./seasonMusic";
import type { Cameraman } from "./view/cameraman";
import type { Show } from "./view/show";
import type { Stage } from "./view/stage";

const el = (id: string) => document.getElementById(id)!, game = el("game");
const button = (id: string) => el(id) as HTMLButtonElement, input = (id: string) => el(id) as HTMLInputElement;
export const devFixtures = import.meta.env.DEV || import.meta.env.MODE === "qa";
export const query = new URLSearchParams(location.search);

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
  private readonly position = input("theme-position");
  // The themes of the seasons, once their fixture has asked for them.
  private music?: SeasonMusic;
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
  // A row for the seasons, each of which brings its land along, and a row for
  // the four waves of the season that is chosen.
  private async openMusic() {
    if (!devFixtures || this.music) return;
    const { SeasonMusic, themes } = await import("./seasonMusic");
    if (this.music) return;
    const music = this.music = new SeasonMusic(), through = input("theme-through"), { position } = this;
    let wave = 0;
    const listen = (at = 0) => {
      music.play(themes[this.picked ?? "spring"][wave], at).catch(error => { console.warn(error); el("theme-seconds").textContent = "Could not load"; });
    };
    const row = (id: string, labels: readonly string[], act: (i: number) => void) => {
      const buttons = labels.map((label, i) => {
        const node = document.createElement("button"), title = document.createElement("small");
        node.type = "button";
        node.append(label, title);
        node.onclick = () => { node.blur(); act(i); };
        return { node, title };
      });
      el(id).replaceChildren(...buttons.map(({ node }) => node));
      return buttons;
    };
    const seasons = row("theme-seasons", seasonNames.map(name => name[0].toUpperCase() + name.slice(1)), i => {
      if (this.picked !== seasonNames[i]) { this.season.value = seasonNames[i]; this.applySeason(); }
      listen();
    });
    const waves = row("theme-waves", themes.spring.map((_, i) => `Wave ${i + 1}`), i => {
      if (music.playing && wave === i) { music.stop(); return; }
      wave = i;
      listen();
    });
    // Without a tick the theme repeats. With one the season plays on.
    music.after = theme => {
      const season = themes[this.picked ?? "spring"], i = season.indexOf(theme);
      return through.checked && i >= 0 ? season[(i + 1) % season.length] : theme;
    };
    through.onchange = () => through.blur();
    position.oninput = () => { if (music.playing) listen(position.valueAsNumber); };
    position.onpointerup = () => position.blur();
    this.showMusic = () => {
      const { volume } = this.stage.sound, name = this.picked ?? "spring";
      music.update(volume.music / 100 * volume.game / 100);
      const { playing, loading, time } = music;
      if (playing) wave = Math.max(0, themes[name].indexOf(playing));
      seasons.forEach(({ node }, i) => node.setAttribute("aria-pressed", String(seasonNames[i] === name)));
      waves.forEach(({ node, title }, i) => {
        if (title.textContent !== themes[name][i].title) title.textContent = themes[name][i].title;
        node.setAttribute("aria-pressed", String(!!playing && i === wave));
      });
      position.disabled = !playing || loading;
      if (playing) position.max = String(playing.period);
      if (document.activeElement !== position) position.value = String(time);
      el("theme-seconds").textContent = loading ? "Loading…" : `${Math.floor(time)} s`;
    };
  }
  private showMusic() {}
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
    return { aimLead: this.lead.valueAsNumber, wheel: !this.canCompareStyles || this.wheel.checked, alone: this.studied && !this.enemies.checked };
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
    // Nobody disturbs the music until they are asked to.
    if (this.id !== fixtureOf(fixture).id) this.enemies.checked = !fixtureOf(fixture).music;
    this.scene = fixtureOf(fixture);
    if (this.scene.music) void this.openMusic(); else this.music?.stop();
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
    if (this.scene.music) this.showMusic();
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
    game.toggleAttribute("data-music", !!this.scene.music);
    el("season-music").hidden = !this.scene.music;
    this.music?.pause(!playing);
    el("winter-tools").hidden = !(this.studied && playing);
  }
}
