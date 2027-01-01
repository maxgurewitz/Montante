import { MathUtils } from "three";
import { type BossKind, bossOrder, greatbow } from "./bestiary";
import { measureFrame, measureSwitches } from "./frameCost";
import { bodyShade, castOnBodies, type ShadeBake, unpackShade, wearShade } from "./bodyShade";
import type { Figure } from "./figures";
import { dayNight, waveHour } from "./dayNight";
import { hornShine } from "./hornSurface";
import { putRow } from "./rules/columns";
import { destroy } from "./rules/ecs";
import { folkSkins } from "./folkSplats";
import { drillAgain } from "./rules/drill";
import { type DrillMove, drillMoves, fixtureOf, type Fixture, type FixtureId, type Foe, foes, hornsHour, hornsYaw, isBoss, mostFoes, usualFoes } from "./rules/fixtures";
import { graftPoint } from "./rules/gifts";
import type { Plan } from "./rules/run";
import { arena, Facing, flying, living, Study, Wave } from "./rules/schema";
import { nextWave, pickFight } from "./rules/waves";
import { seasonNames, type SeasonName } from "./season";
import { snowfalls } from "./snow";
import { flows, masterCuts } from "./wheelingStroke";
import type { SeasonMusic } from "./seasonMusic";
import type { Cameraman, outlooks } from "./view/cameraman";
import type { Show } from "./view/show";
import type { Stage } from "./view/stage";

const el = (id: string) => document.getElementById(id)!, game = el("game");
const button = (id: string) => el(id) as HTMLButtonElement, input = (id: string) => el(id) as HTMLInputElement;
export const devFixtures = import.meta.env.DEV || import.meta.env.MODE === "qa";
export const query = new URLSearchParams(location.search);
const openedForShades = !!fixtureOf(query.get("fixture") as FixtureId).shades;
const foeNames: Record<Foe, string> = {
  bull: "Minotaur", crocodile: "Crocodile", goat: "Ram", wolf: "Wolf", hyena: "Hyena", monkey: "Macaque", jackal: "Jackal archer",
  "turkey-vulture": "Turkey vulture", chimera: "The Hollow Chimera", centipede: "The Contankerous Centipede",
  cyclops: "The Mistaken Cyclops", grizzly: "The Hungry Bear",
};

const moveNames: Record<DrillMove, string> = {
  carryOn: "Carry on round", rollOver: "Roll over the head", rebound: "Rebound from overhead", walkThrough: "Walk through a thrust",
  turnOut: "Turn about", stride: "Keep striding", windOut: "Wind out of a spin", shoulder: "Rest on the shoulder", salute: "Last of the wave",
  chain: "Four kills in a row", thwart: "From above: a wolf's pounce", wrath: "From the side: a hyena's claws", crooked: "Low and ahead: a ram's horns",
};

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
  // The fixture that the rows of buttons were made for, and the boss picked there.
  private musicFor?: string;
  private boss: BossKind = "chimera";
  private readonly wheel = input("wheel-enabled");
  private readonly lead = input("jackal-aim-lead");
  private readonly foe = el("fight-foe") as HTMLSelectElement;
  private readonly count = el("fight-count") as HTMLSelectElement;
  private readonly point = el("fight-point") as HTMLInputElement;
  private readonly tempers = input("tempers-new");
  private readonly move = el("flow-move") as HTMLSelectElement;
  private readonly auto = input("flow-auto");
  private readonly speed = el("flow-speed") as HTMLSelectElement;
  private readonly kills = input("flow-kills");
  private readonly cuts = input("flow-cuts");
  private readonly window = input("flow-window");
  private readonly ring = input("flow-ring");
  private readonly skin = el("fight-skin") as HTMLSelectElement;
  private readonly newHorns = input("horns-new");
  private readonly closer = input("horns-close");
  private readonly still = input("horns-still");
  private readonly sun = input("horns-hour");
  private readonly liveShade = input("shade-live");
  private readonly bakedShade = input("shade-baked");
  private readonly depth = input("shade-depth");
  private readonly shadeStill = input("shade-still");
  private readonly shadeView = el("shade-view") as HTMLSelectElement;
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
        // It also sends a boss away.
        if (this.enemies.checked || this.scene.music === "bosses") nextWave();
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
      setTimeout(() => { costs.textContent = this.scene.shades ? this.measureShades() : measureFrame(stage); }, 60);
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
    // Another choice starts another fight, and so does the button.
    const option = (foe: Foe) => new Option(foeNames[foe], foe), group = (label: string, boss: boolean) => {
      const node = document.createElement("optgroup");
      node.label = label;
      node.append(...foes.filter(foe => isBoss(foe) === boss).map(option));
      return node;
    };
    this.foe.replaceChildren(new Option("A mix of enemies", ""), group("Enemies", false), group("Bosses", true));
    for (const box of [this.newHorns, this.closer]) box.onchange = () => { box.blur(); this.lookAtHorns(); };
    this.still.onchange = () => { this.still.blur(); this.tell(); };
    this.sun.oninput = () => { this.time.value = String(Math.round(this.sun.valueAsNumber * 60)); this.applyTime(); };
    this.sun.onpointerup = () => this.sun.blur();
    this.tempers.onchange = () => { this.tempers.blur(); this.tell(); };
    for (const node of [this.liveShade, this.bakedShade]) node.onchange = () => { node.blur(); this.shadeBodies(); };
    this.depth.oninput = () => this.shadeBodies();
    this.depth.onpointerup = () => this.depth.blur();
    this.shadeStill.onchange = () => { this.shadeStill.blur(); this.tell(); };
    this.shadeView.onchange = () => { this.shadeView.blur(); this.lookOn();
      // Come round to the front. From there the view can be turned as usual.
      const { me } = this.show;
      if (this.shadeView.value && me !== undefined) this.cameraman.yaw = Facing.yaw[me] + Math.PI + .6;
    };
    this.count.replaceChildren(...Array.from({ length: mostFoes }, (_, i) => new Option(String(i + 1))));
    const asked = foes.find(foe => foe === query.get("foe")), many = Number(query.get("count"));
    this.foe.value = asked ?? "";
    this.count.value = String(Number.isInteger(many) && many >= 1 && many <= mostFoes ? many : usualFoes);
    const fight = () => { this.showFight(); change(() => { const settings = this.settings(); putRow(Study, arena, settings); drillAgain(); pickFight(settings.foe, settings.foeCount); }); };
    for (const choice of [this.foe, this.count]) choice.onchange = () => { choice.blur(); fight(); };
    on(button("fight-again"), fight);
    const moves = (label: string, ...list: DrillMove[]) => {
      const node = document.createElement("optgroup");
      node.label = label;
      node.append(...list.map(move => new Option(moveNames[move], move)));
      return node;
    };
    this.move.replaceChildren(new Option("Free play", ""), moves("After a kill", ...flows, "chain"), moves("Cuts into an attack", ...masterCuts));
    this.move.value = drillMoves.find(move => move === query.get("show")) ?? "";
    this.move.onchange = () => { this.move.blur(); fight(); };
    this.speed.onchange = () => this.speed.blur();
    for (const box of [this.auto, this.kills, this.cuts, this.ring]) box.onchange = () => { box.blur(); this.tell(); };
    this.window.oninput = () => { this.showWindow(); this.tell(); };
    this.window.onpointerup = () => this.window.blur();
    this.showWindow();
    // Whoever comes from now on wears the other skin.
    folkSkins.offered = devFixtures && !!fixtureOf(query.get("fixture") as FixtureId).wits;
    this.skin.value = query.get("skin") === "splats" ? "splats" : "";
    this.skin.onchange = () => { this.skin.blur(); this.chooseSkin(); fight(); };
    // The fight goes on with the other sword.
    this.point.checked = query.get("point") === "1";
    this.point.onchange = () => { this.point.blur(); this.showFight(); change(() => { const { me } = this.show; if (me !== undefined) graftPoint(me, this.point.checked); }); };
    el("fight-tools").onkeydown = e => { if (e.key !== "Escape") e.stopPropagation(); };
  }
  // Bosses come alone. The address keeps the choice for a reload.
  private showFight() {
    const { foe, count, point } = this, asks = new URL(location.href);
    const shown = this.shows;
    foe.closest("label")!.hidden = !!shown;
    el("flow-tools").hidden = !this.scene.flows;
    el("flow-plays").hidden = !shown;
    el("fight-many").hidden = !!this.scene.horns || !!shown || isBoss(foe.value as Foe);
    for (const node of document.querySelectorAll<HTMLElement>(".for-horns")) node.hidden = !this.scene.horns;
    el("fight-tempers").hidden = !this.scene.wits;
    // These five can be seen in either skin, and only here.
    el("fight-skins").hidden = !this.scene.wits || !["", "crocodile", "goat", "wolf", "hyena", "monkey"].includes(foe.value);
    foe.options[0].textContent = this.scene.horns ? "One of each" : this.scene.wits ? "All six with a temper" : "A mix of enemies";
    for (const [key, value] of [["foe", foe.value], ["count", count.value], ["point", point.checked ? "1" : ""], ["skin", this.scene.wits ? this.skin.value : ""], ["show", shown ?? ""]]) if (this.picksFoe && value) asks.searchParams.set(key, value); else asks.searchParams.delete(key);
    if (asks.href !== location.href) history.replaceState(history.state, "", asks);
  }
  // A row for the seasons, each of which brings its land along, and a row for
  // the four waves of the season that is chosen. The bosses need one row.
  private async openMusic() {
    if (!devFixtures || this.musicFor === this.id) return;
    const { SeasonMusic, themes, bossThemes } = await import("./seasonMusic");
    if (!this.scene.music || this.musicFor === this.id) return;
    this.musicFor = this.id;
    this.music?.stop();
    const music = this.music ??= new SeasonMusic(), through = input("theme-through"), { position } = this;
    const bosses = this.scene.music === "bosses", four = bossOrder.map(kind => bossThemes[kind]);
    const themesNow = () => bosses ? four : themes[this.picked ?? "spring"];
    let wave = 0;
    const listen = (at = 0) => { void music.play(themesNow()[wave], at); };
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
    el("theme-seasons").hidden = bosses;
    const seasons = row("theme-seasons", bosses ? [] : seasonNames.map(name => name[0].toUpperCase() + name.slice(1)), i => {
      if (this.picked !== seasonNames[i]) { this.season.value = seasonNames[i]; this.applySeason(); }
      listen();
    });
    const waves = row("theme-waves", bosses ? ["Chimera", "Centipede", "Cyclops", "Bear"] : themes.spring.map((_, i) => `Wave ${i + 1}`), i => {
      if (music.playing && wave === i) { music.stop(); return; }
      wave = i;
      listen();
      if (!bosses || this.boss === bossOrder[i]) return;
      this.boss = bossOrder[i];
      this.tell();
      if (this.enemies.checked) this.change(() => pickFight(this.boss, 1));
    });
    // Without a tick the theme repeats. With one the season plays on.
    music.after = theme => {
      const season = themesNow(), i = season.indexOf(theme);
      return through.checked && i >= 0 ? season[(i + 1) % season.length] : theme;
    };
    through.onchange = () => through.blur();
    position.oninput = () => { if (music.playing) listen(position.valueAsNumber); };
    position.onpointerup = () => position.blur();
    this.showMusic = () => {
      const { volume } = this.stage.sound, name = this.picked ?? "spring", now = themesNow();
      music.update(volume.music / 100 * volume.game / 100);
      const { playing, loading, time } = music;
      if (playing) wave = Math.max(0, now.indexOf(playing));
      seasons.forEach(({ node }, i) => node.setAttribute("aria-pressed", String(seasonNames[i] === name)));
      waves.forEach(({ node, title }, i) => {
        const text = now[i].title;
        if (title.textContent !== text) title.textContent = text;
        node.setAttribute("aria-pressed", String(!!playing && i === wave));
      });
      position.disabled = !playing || loading;
      if (playing) position.max = String(playing.period);
      if (document.activeElement !== position) position.value = String(time);
      el("theme-seconds").textContent = music.trouble || (loading ? "Loading…" : `${Math.floor(time)} s`);
    };
  }
  private showMusic() {}
  // One button for each kind of weather starts and stops it. It brings its own
  // season, and the hour at which its light is best.
  private async openWeather() {
    const { stage } = this;
    if (!devFixtures || this.weatherReady) return;
    this.weatherReady = true;
    const [{ Weather }, { kinds, kindNames }] = await Promise.all([import("./weather/weather"), import("./weather/course")]);
    const weather = stage.weather ??= new Weather(stage), moment = input("weather-moment"), hold = button("weather-hold");
    const begin = (name: (typeof kindNames)[number]) => {
      const { season, hour } = kinds[name];
      if (this.picked !== season) { this.season.value = season; this.applySeason(); }
      this.time.value = String(Math.round(hour * 60));
      this.applyTime();
      weather.led = false;
      weather.start(name);
    };
    const buttons = kindNames.map(name => {
      const node = document.createElement("button");
      node.type = "button";
      node.textContent = kinds[name].label;
      node.onclick = () => { node.blur(); if (weather.kind === name) weather.stop(); else begin(name); };
      return { name, node };
    });
    el("weather-kinds").replaceChildren(...buttons.map(({ node }) => node));
    hold.onclick = () => { hold.blur(); weather.held = !weather.held && weather.running; };
    moment.oninput = () => weather.hold(moment.valueAsNumber);
    moment.onpointerup = () => moment.blur();
    this.showWeather = () => {
      if (!this.scene.weather) return;
      const { kind, age, held, seconds } = weather;
      for (const { name, node } of buttons) {
        const on = String(name === kind);
        if (node.getAttribute("aria-pressed") !== on) node.setAttribute("aria-pressed", on);
      }
      const label = held ? "Go on" : "Hold", told = kind ? `${Math.floor(age)} s` : "Clear";
      if (hold.textContent !== label) hold.textContent = label;
      hold.disabled = moment.disabled = !kind;
      if (kind) moment.max = String(seconds);
      if (document.activeElement !== moment) moment.value = String(age);
      if (el("weather-seconds").textContent !== told) el("weather-seconds").textContent = told;
    };
    // The address can ask for one, and for a moment of it that is held.
    const asked = kindNames.find(name => name === query.get("weather")), at = Number(query.get("moment") ?? NaN);
    if (asked && this.scene.weather) { begin(asked); if (at >= 0) weather.hold(at); }
  }
  private weatherReady = false;
  showWeather() {}
  private get id(): string { return this.scene.id; }
  private get pistol() { return this.id === "wheellock"; }
  // The comparison switch belongs to fixtures. Everywhere else the guard, the
  // footwork and the swings are those of the published game.
  private get canCompareStyles() { return devFixtures && !this.scene.campaign; }
  // The fixture of the bosses' music picks them with its own buttons.
  private get picksFoe() { return !!this.scene.picks && !this.scene.music; }
  private get studied() { return !!this.scene.seasons; }
  // The season that is picked. The address can ask for one.
  get picked() { return this.studied ? this.season.value as SeasonName : undefined; }
  // The light of a wave, moved to the hour that the address asks for.
  // The slider of the winter study keeps it still.
  hour(wave: number, progress?: number) { return (this.studied || this.scene.horns ? waveHour(this.scene.wave) : waveHour(wave, progress)) + this.hours; }

  // ---- What the rules should know
  private settings() {
    return { aimLead: this.lead.valueAsNumber, wheel: !this.canCompareStyles || this.wheel.checked, alone: this.studied && !this.enemies.checked || !!this.shows,
      flow: !!this.scene.flows && this.kills.checked, counter: !!this.scene.flows && this.cuts.checked, window: this.window.valueAsNumber,
      drill: this.shows, drillAuto: this.auto.checked,
      wits: !!this.scene.wits && this.tempers.checked, still: (this.scene.shades ? this.shadeStill : this.still).checked,
      ...this.scene.music === "bosses" ? { foe: this.boss, foeCount: 1 } : { foe: this.foe.value as Foe || undefined, foeCount: Number(this.count.value) } };
  }
  private tell() { this.change(() => putRow(Study, arena, this.settings())); }
  plan(fixture: FixtureId | undefined): Partial<Plan> {
    this.scene = fixtureOf(fixture);
    if (this.scene.campaign) return { fixture };
    const gloves = query.get("gloves") === "1" && this.pistol, point = this.picksFoe && this.point.checked;
    return { fixture, study: this.settings(), ...((gloves || point) && { gifts: [...this.scene.gifts ?? [], ...gloves ? ["gale-gloves"] as const : [], ...point ? ["grafted-point"] as const : []] }) };
  }
  // The move that is played by itself, and how fast the whole game goes.
  private get shows() { return this.scene.flows && this.move.value ? this.move.value as DrillMove : undefined; }
  get pace() { return devFixtures && this.scene.flows ? Number(this.speed.value) : 1; }
  get showsRing() { return devFixtures && !!this.scene.flows && this.cuts.checked && this.ring.checked; }
  private showWindow() { (el("flow-seconds") as HTMLOutputElement).value = this.window.valueAsNumber.toFixed(2) + " s"; }
  private showLead() { (el("jackal-aim-value") as HTMLOutputElement).value = this.lead.valueAsNumber.toFixed(2); }

  // ---- What the player sees
  // Before a fixture is laid out, everything goes back to how it starts.
  reset(fixture: FixtureId | undefined) {
    // Nobody disturbs the music until they are asked to.
    if (this.id !== fixtureOf(fixture).id) this.enemies.checked = !fixtureOf(fixture).music;
    this.scene = fixtureOf(fixture);
    if (this.scene.music) void this.openMusic(); else this.music?.stop();
    this.stage.weather?.clear();
    if (this.scene.weather) void this.openWeather();
    const { scene } = this;
    const start = waveHour(scene.wave), asked = devFixtures && scene.id && query.has("hour") ? Number(query.get("hour")) : scene.horns ? hornsHour : start;
    this.hours = Number.isFinite(asked) ? asked - start : 0;
    dayNight.setHour(start + this.hours);
    this.time.value = String(Math.round(dayNight.hour * 60) % 1440);
    this.snowfall.value = "";
    this.showTime();
    const begins = seasonNames.find(name => name === query.get("season")) ?? (query.get("fixture") === "winter" ? "winter" : "spring");
    this.season.value = begins;
    this.applySnow();
    this.stage.syncLighting();
    this.sun.value = String(dayNight.hour);
    this.lookAtHorns();
    this.chooseSkin();
    this.cameraman.range = devFixtures && this.pistol;
    this.lookOn();
    this.shadeBodies();
    if (scene.shades) this.openShades();
  }
  private lookOn() {
    const from = this.scene.shades ? this.shadeView.value : "";
    this.cameraman.outlook = from ? from as keyof typeof outlooks : undefined;
  }

  // ---- Shadows on bodies
  private shade?: ShadeBake;
  private shadeBodies(on = !!this.scene.shades) {
    const look = bodyShade.value;
    look.live = Number(on && this.liveShade.checked);
    look.baked = Number(on && this.bakedShade.checked);
    look.depth = this.depth.valueAsNumber;
  }
  // Both are on while they are measured, whatever the switches say.
  private measureShades() {
    const look = bodyShade.value, full = () => { look.live = look.baked = 1; };
    const off = (...parts: ("live" | "baked")[]) => () => { for (const part of parts) look[part] = 0; return full; };
    full();
    try {
      return measureSwitches(this.stage, { "both kinds of shadow": off("live", "baked"), "shadows from others": off("live"), "own shade": off("baked") });
    } finally { this.shadeBodies(); }
  }
  // A body needs other shaders to take shadows, and more of them for each wound.
  // All of those are built with the rest while the page loads, so that no blow
  // has to wait. That takes a page which was opened for this.
  async loadShades() {
    if (!devFixtures || !openedForShades) return;
    castOnBodies({ ...this.stage.shadows.refine(this.stage.renderer), sun: dayNight.uniform.value.direction });
    try {
      const { url } = await import("virtual:body-shade");
      if (!url) throw Error("The shade of the bodies has not been baked.");
      const { body } = await fetch(url);
      this.shade = unpackShade(new Uint8Array(await new Response(body!.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()));
    } catch (error) { console.error(error); }
  }
  readonly shadeFigure = (fig: Figure) => { if (devFixtures && this.shade) wearShade(fig, this.shade); };
  private openShades() {
    this.shadeBodies();
    if (!openedForShades) location.search = "?fixture=body-shadows";
  }
  // Whoever is there by now. Only a page that was opened for it has any shade.
  shadeCast() {
    if (!devFixtures || !this.shade) return;
    bodyShade.value.diffusion = dayNight.uniform.value.diffusion;
    for (const { figure } of this.show.views) this.shadeFigure(figure);
    for (const { fig } of this.show.field.figures) this.shadeFigure(fig);
  }
  private chooseSkin() { folkSkins.splats = devFixtures && !!this.scene.wits && this.skin.value === "splats"; }
  private lookAtHorns() {
    const { horns } = this.scene;
    hornShine.value = !horns || this.newHorns.checked ? 1 : 0;
    this.cameraman.close = horns && this.closer.checked ? hornsYaw : undefined;
  }
  private applySeason() {
    // Each kind of weather belongs to one season.
    this.stage.weather?.clear();
    this.stage.setSeason(this.picked!);
  }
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
    const picks = devFixtures && this.picksFoe;
    el("fight-tools").hidden = !(picks && playing);
    game.toggleAttribute("data-fight", picks && playing);
    if (playing) this.showFight();
    el("wheel-setting").hidden = !this.canCompareStyles;
    el("jackal-aim-setting").hidden = !devFixtures || this.id !== "jackal";
    game.toggleAttribute("data-winter", this.studied && playing);
    game.toggleAttribute("data-music", !!this.scene.music);
    el("season-music").hidden = !this.scene.music;
    el("weather-tools").hidden = !this.scene.weather;
    // There is room for one of the two.
    this.turnSeason.hidden = this.moment.closest("label")!.hidden = !!this.scene.weather;
    el("enemies-label").textContent = this.scene.music === "bosses" ? "Fight the boss" : "Enemies";
    this.music?.pause(!playing);
    el("winter-tools").hidden = !(this.studied && playing);
    for (const node of document.querySelectorAll<HTMLElement>(".for-shades")) node.hidden = !this.scene.shades;
    game.toggleAttribute("data-shades", !!this.scene.shades);
  }
}
