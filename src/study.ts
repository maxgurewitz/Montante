import { Speed } from "./speed";
import { acts, heights, type StoryName } from "./vista/drama";
import { MathUtils } from "three";
import { type BossKind, bossOrder, greatbow } from "./bestiary";
import { measureFrame } from "./frameCost";
import { dayNight, waveHour } from "./dayNight";
import { hornShine } from "./hornSurface";
import { putRow } from "./rules/columns";
import { drillAgain, shownOn } from "./rules/drill";
import { destroy } from "./rules/ecs";
import { bossKinds, fixtureOf, type Fixture, type FixtureId, type Foe, foes, hornsHour, hornsYaw, isBoss, mostFoes, outlooksOver, usualFoes } from "./rules/fixtures";
import { wear } from "./rules/gifts";
import type { Plan } from "./rules/run";
import { arena, flying, living, openLifts, Run, Study, Wave } from "./rules/schema";
import { bossFalling, bossNext, call, dismissKeeper, nextWave, pickFight, quietFor, waveSky } from "./rules/waves";
import { centipedeLives } from "./rules/centipede";
import { chimeraLives } from "./rules/chimera";
import { cyclopsLives } from "./rules/cyclops";
import { grizzlyLives } from "./rules/grizzly";
import { seasonNames, type SeasonName } from "./season";
import { snowfalls } from "./snow";
import type { FinerScenes } from "./finerScenes";
import { finer, type Finer } from "./finer";
import type { SeasonMusic } from "./seasonMusic";
import { type Cameraman, type ViewName, viewNames } from "./view/cameraman";
import type { Show } from "./view/show";
import type { Stage } from "./view/stage";

const el = (id: string) => document.getElementById(id)!, game = el("game");
const button = (id: string) => el(id) as HTMLButtonElement, input = (id: string) => el(id) as HTMLInputElement;
export const devFixtures = import.meta.env.DEV || import.meta.env.MODE === "qa";
export const query = new URLSearchParams(location.search);
const foeNames: Record<Foe, string> = {
  bull: "Minotaur", crocodile: "Crocodile", goat: "Ram", wolf: "Wolf", hyena: "Hyena", monkey: "Macaque", jackal: "Jackal archer",
  "turkey-vulture": "Turkey vulture", chimera: "The Motley Chimera", centipede: "The Contankerous Centipede",
  cyclops: "The Mistaken Cyclops", grizzly: "The Hungry Bear",
};

const clockTime = (minutes: number) => [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, "0")).join(":");
// When the far land is first seen.
const vistaHour = 9.5;
// The left end of the slider for the camera's angle, in degrees.
const steepest = 52;
const viewLabels: Record<ViewName, string> = { fight: "Fight", keeper: "Keeper", boss: "Boss", run: "Fast run", lookout: "Lookout" };
// Fetched as the page opens. A version that is published later takes the files of
// this one away, and then nobody could get it any more.
const farLandCode = devFixtures ? import("./vista/vista") : undefined;
farLandCode?.catch(() => {});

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
  private readonly demo = input("pommel-demo");
  private readonly shown = el("leaving-show") as HTMLSelectElement;
  private readonly auto = input("pommel-auto");
  private readonly speed = el("pommel-speed") as HTMLSelectElement;
  private readonly newHorns = input("horns-new");
  private readonly closer = input("horns-close");
  private readonly still = input("horns-still");
  private readonly sun = input("horns-hour");
  // The far land: only the view, or packs with the view between them.
  private waves = false;
  // What the button asked of the camera, and what it would do by itself.
  private asked?: boolean;
  private usual?: boolean;
  private readonly vistaTime = input("vista-time");
  private readonly vistaQuiet = input("vista-quiet");
  private readonly vistaPace = input("vista-pace");
  private readonly vistaEdge = input("vista-edge");
  private readonly vistaAngle = input("vista-angle");
  private readonly vistaHaste = input("vista-haste");
  private readonly vistaAct = el("vista-act") as HTMLSelectElement;
  private readonly vistaSeason = el("vista-season") as HTMLSelectElement;
  private told?: StoryName;
  private readonly vistaBoss = el("vista-boss") as HTMLSelectElement;
  private readonly vistaShoes = input("vista-shoes");
  private readonly rate = new Speed();
  // How far from its usual hour a fixture plays.
  private hours = 0;

  // The finer picture: three parts of it, each with a switch of its own.
  private finer?: FinerScenes;
  private finerBegun = false;
  private readonly finerPace = el("finer-speed") as HTMLSelectElement;
  // Lent by the game: lay out a run in this land, and put somebody at its controls.
  stageAnew?: (land: number, begun: () => void) => void;
  pilot?: (play: FinerScenes["play"] | undefined) => void;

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
    const look = (waves: boolean) => {
      this.waves = waves;
      this.hours = 0;
      this.showVista();
      if (!waves) this.applyVistaTime();
      change(() => {
        putRow(Study, arena, this.settings());
        for (const kind of [living.enemies, flying.shots, flying.drops]) for (const e of kind.list()) destroy(e);
        Wave.number[arena] = this.scene.wave;
        Wave.queued[arena] = Wave.size[arena] = Wave.intermission[arena] = 0;
      });
    };
    on(button("vista-move"), () => { this.asked = !this.overlooks(false); });
    // It turns the view that there is now, and each keeps its own angle.
    this.vistaAngle.oninput = () => { this.cameraman.angles[this.cameraman.showing] = steepest - this.vistaAngle.valueAsNumber; this.showAngle(); };
    // Some browsers refuse an address that changes too often.
    this.vistaAngle.onchange = () => this.keepAngles();
    on(button("vista-usual"), () => { delete this.cameraman.angles[this.cameraman.showing]; this.keepAngles(); });
    for (const slider of [this.vistaPace, this.vistaHaste]) slider.oninput = () => this.showVista();
    // The lookout has its own, and the other views share one.
    this.vistaEdge.oninput = () => { this.cameraman.ends[this.ending] = this.vistaEdge.valueAsNumber; this.showAngle(); };
    input("vista-waves").onchange = () => { const box = input("vista-waves"); box.blur(); look(box.checked); };
    this.vistaTime.oninput = () => this.applyVistaTime();
    for (const { name, label } of acts) this.vistaAct.add(new Option(label, name));
    this.vistaAct.onchange = () => {
      const { farLand, clock } = this.stage, act = acts.find(({ name }) => name === this.vistaAct.value);
      if (farLand && act) farLand.ahead = act.from + 1 - clock;
      this.vistaAct.blur();
    };
    // It spreads over the land from the fighter, and over the far land last.
    this.vistaSeason.onchange = () => {
      const { stage, picked, show: { mine: { at } } } = this, asks = new URL(location.href);
      this.vistaSeason.blur();
      if (stage.season.running) stage.setSeason(picked!); else stage.turnSeason(picked!, at, 9);
      asks.searchParams.set("season", picked!);
      history.replaceState(history.state, "", asks);
    };
    for (const kind of bossKinds) this.vistaBoss.add(new Option(foeNames[kind], kind));
    this.vistaBoss.onchange = () => {
      const kind = bossKinds.find(kind => kind === this.vistaBoss.value);
      this.vistaBoss.value = "";
      this.vistaBoss.blur();
      if (kind) change(() => call(kind));
    };
    on(button("vista-keeper"), () => change(() => { if (openLifts.count) dismissKeeper(); else call(undefined); }));
    this.vistaShoes.onchange = () => { const on = this.vistaShoes.checked; this.vistaShoes.blur(); change(() => wear(living.fighters.first, "feathered-moccasins", on)); };
    this.vistaQuiet.oninput = () => { this.showVista(); this.tell(); };
    for (const slider of [this.vistaAngle, this.vistaTime, this.vistaQuiet, this.vistaPace, this.vistaEdge, this.vistaHaste]) slider.onpointerup = () => slider.blur();
    // On a phone they would cover the view.
    if (innerWidth < 900) el("vista-tools").querySelector("details")!.open = false;
    el("vista-tools").onkeydown = e => { if (e.key !== "Escape") e.stopPropagation(); };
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
    this.count.replaceChildren(...Array.from({ length: mostFoes }, (_, i) => new Option(String(i + 1))));
    const asked = foes.find(foe => foe === query.get("foe")), many = Number(query.get("count"));
    this.foe.value = asked ?? "";
    this.count.value = String(Number.isInteger(many) && many >= 1 && many <= mostFoes ? many : usualFoes);
    const fight = () => { this.showFight(); change(() => { const settings = this.settings(); putRow(Study, arena, settings); drillAgain(); pickFight(settings.foe, settings.foeCount); }); };
    for (const choice of [this.foe, this.count]) choice.onchange = () => { choice.blur(); fight(); };
    on(button("fight-again"), fight);
    this.demo.checked = query.get("demo") !== "0";
    this.demo.onchange = () => { this.demo.blur(); fight(); };
    const first = query.get("show");
    if (first && [...this.shown.options].some(({ value }) => value === first)) this.shown.value = first;
    this.shown.onchange = () => { this.shown.blur(); fight(); };
    this.auto.onchange = () => { this.auto.blur(); this.showFight(); this.tell(); };
    this.speed.onchange = () => this.speed.blur();
    // The fight goes on with the other sword.
    this.point.checked = query.get("point") === "1";
    this.point.onchange = () => { this.point.blur(); this.showFight(); change(() => { const { me } = this.show; if (me !== undefined) wear(me, "grafted-point", this.point.checked); }); };
    el("fight-tools").onkeydown = e => { if (e.key !== "Escape") e.stopPropagation(); };
  }
  // Bosses come alone. The address keeps the choice for a reload.
  private showFight() {
    const { foe, count, point } = this, asks = new URL(location.href);
    for (const node of document.querySelectorAll<HTMLElement>(".for-pommel, .for-leaving")) node.hidden = !(this.scene.pommel && node.matches(".for-pommel") || this.scene.leaving && node.matches(".for-leaving"));
    this.auto.closest("label")!.hidden = !this.shows;
    // Only somebody whom the strike is for is shown.
    const fit = this.shows ? shownOn(this.strike) : foes;
    for (const option of foe.querySelectorAll("option")) option.disabled = option.hidden = !!option.value && !fit.includes(option.value as Foe);
    if (!fit.includes(foe.value as Foe)) foe.value = "";
    el("fight-many").hidden = !!this.scene.horns || this.shows || isBoss(foe.value as Foe);
    for (const node of document.querySelectorAll<HTMLElement>(".for-horns")) node.hidden = !this.scene.horns;
    foe.options[0].textContent = this.shows ? foeNames[fit[0]] : this.scene.horns ? "One of each" : "A mix of enemies";
    for (const [key, value] of [["foe", foe.value], ["count", count.value], ["point", point.checked ? "1" : ""], ["show", this.scene.leaving ? this.shown.value : ""], ["demo", this.scene.pommel && !this.demo.checked ? "0" : ""]]) if (this.picksFoe && value) asks.searchParams.set(key, value); else asks.searchParams.delete(key);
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
  // All of it is kept in the address, for a reload and to send to somebody.
  private async openFiner() {
    if (!devFixtures || this.finerBegun) return;
    this.finerBegun = true;
    const { finerScenes, FinerScenes } = await import("./finerScenes");
    if (!this.finerBegun) return;
    const pick = el("finer-scene") as HTMLSelectElement, alone = input("finer-alone"), parts = ["shadows", "steady", "bounce"] as const, boxes = parts.map(part => input(`finer-${part}`));
    const scenes = this.finer ??= new FinerScenes(this.show, this.cameraman);
    const keep = () => {
      const asks = new URL(location.href);
      asks.searchParams.set("scene", pick.value);
      asks.searchParams.set("with", parts.filter((_, i) => boxes[i].checked).join(",") || "none");
      history.replaceState(history.state, "", asks);
    };
    const turn = () => { this.turnFiner(part => boxes[parts.indexOf(part)].checked); keep(); };
    const begin = () => {
      const scene = scenes.scene = finerScenes.find(({ id }) => id === pick.value) ?? finerScenes[0];
      keep();
      el("finer-note").textContent = scene.note;
      this.hours = scene.hour - waveHour(this.scene.wave);
      dayNight.setHour(scene.hour);
      this.stageAnew!(scenes.seed, () => scenes.begin());
      this.stage.syncLighting();
    };
    if (!pick.options.length) {
      pick.replaceChildren(...finerScenes.map(({ id, label }) => new Option(label, id)));
      const asked = finerScenes.find(({ id }) => id === query.get("scene")), on = query.get("with")?.split(",");
      if (asked) pick.value = asked.id;
      if (on) parts.forEach((part, i) => { boxes[i].checked = on.includes(part); });
      pick.onchange = () => { pick.blur(); begin(); };
      boxes.forEach(box => { box.onchange = () => { box.blur(); turn(); }; });
      alone.onchange = () => { alone.blur(); scenes.alone = alone.checked; };
      this.finerPace.onchange = () => this.finerPace.blur();
      const all = button("finer-all");
      all.onclick = () => { all.blur(); const on = !boxes.some(box => box.checked); for (const box of boxes) box.checked = on; turn(); };
      button("finer-again").onclick = () => { button("finer-again").blur(); begin(); };
      el("finer-tools").onkeydown = e => { if (e.key !== "Escape") e.stopPropagation(); };
      // To compare without taking the eyes off the picture.
      addEventListener("keydown", ({ key, repeat, ctrlKey, metaKey, altKey }) => {
        if (!this.finerBegun || repeat || ctrlKey || metaKey || altKey || el("finer-tools").hidden) return;
        if (key === "0") all.click(); else boxes[Number(key) - 1]?.click();
      });
    }
    scenes.alone = alone.checked;
    this.pilot!(input => scenes.play(input));
    turn();
    begin();
  }
  private turnFiner(on: (part: Finer) => boolean) {
    const { steady } = finer;
    for (const part of Object.keys(finer) as Finer[]) finer[part] = on(part);
    // The sheet has other pixels than the plain picture.
    if (steady !== finer.steady) this.stage.resize();
  }
  private closeFiner() {
    if (!this.finerBegun) return;
    this.finerBegun = false;
    this.pilot!(undefined);
    this.turnFiner(() => false);
    this.finer?.end();
  }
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
  get picked() { return this.scene.finer ? this.finer?.scene.season ?? "summer" : this.scene.vista ? this.vistaSeason.value as SeasonName : this.studied ? this.season.value as SeasonName : undefined; }
  // The light of a wave, moved to the hour that the address asks for.
  // The slider of the winter study keeps it still.
  hour(wave: number, progress?: number) { return (this.studied || this.scene.horns || this.scene.finer || this.scene.vista && !this.waves ? waveHour(this.scene.wave) : waveHour(wave, progress)) + this.hours; }

  // ---- What the rules should know
  private settings() {
    return { aimLead: this.lead.valueAsNumber, wheel: !this.canCompareStyles || this.wheel.checked, alone: this.studied && !this.enemies.checked || this.shows || !!this.scene.finer || !!this.scene.vista && !this.waves, drill: this.shows, drillAuto: this.auto.checked, shown: this.strike,
      ...this.scene.vista && { quiet: this.vistaQuiet.valueAsNumber },
      still: this.scene.finer ? !!this.finer?.scene.still : this.still.checked,
      ...this.scene.music === "bosses" ? { foe: this.boss, foeCount: 1 } : { foe: this.foe.value as Foe || undefined, foeCount: Number(this.count.value) } };
  }
  private tell() { this.change(() => putRow(Study, arena, this.settings())); }
  plan(fixture: FixtureId | undefined): Partial<Plan> {
    this.scene = fixtureOf(fixture);
    if (this.scene.campaign) return { fixture };
    if (this.scene.vista && this.vistaShoes.checked) return { fixture, study: this.settings(), gifts: ["feathered-moccasins"] };
    if (this.scene.finer) return { fixture, study: this.settings(), gifts: [] };
    const gloves = query.get("gloves") === "1" && this.pistol, point = this.picksFoe && this.point.checked;
    return { fixture, study: this.settings(), ...((gloves || point) && { gifts: [...this.scene.gifts ?? [], ...gloves ? ["gale-gloves"] as const : [], ...point ? ["grafted-point"] as const : []] }) };
  }
  // A strike is being shown, which one that is, and how fast the whole game goes there.
  private get shows() { return !!this.scene.pommel && this.demo.checked || !!this.scene.leaving && !!this.shown.value; }
  private get strike() { return this.scene.leaving && this.shown.value ? this.shown.value as "longCut" | "fend" | "running" : "pommel"; }
  get pace() { return devFixtures && this.scene.finer ? Number(this.finerPace.value) : devFixtures && (this.scene.pommel || this.scene.leaving) ? Number(this.speed.value) : 1; }
  private showLead() { (el("jackal-aim-value") as HTMLOutputElement).value = this.lead.valueAsNumber.toFixed(2); }

  // ---- What the player sees
  // Before a fixture is laid out, everything goes back to how it starts.
  reset(fixture: FixtureId | undefined) {
    // Nobody disturbs the music until they are asked to.
    if (this.id !== fixtureOf(fixture).id) this.enemies.checked = !fixtureOf(fixture).music;
    this.scene = fixtureOf(fixture);
    this.waves = devFixtures && !!this.scene.vista && query.get("view") === "waves";
    if (devFixtures && outlooksOver(this.scene)) {
      this.usual = this.asked = undefined;
      Object.assign(this.cameraman.ends, { lookout: 20, others: 30 });
      this.cameraman.climb = 2.4;
      this.arrival = this.fetchFarLand();
    }
    if (this.scene.music) void this.openMusic(); else this.music?.stop();
    // A restart sets the scene out afresh, once it is being played.
    this.closeFiner();
    this.stage.weather?.clear();
    if (this.scene.weather) void this.openWeather();
    const { scene } = this;
    const start = waveHour(scene.wave), asked = devFixtures && scene.id && query.has("hour") ? Number(query.get("hour")) : scene.vista && !this.waves ? vistaHour : scene.horns ? hornsHour : start;
    this.hours = Number.isFinite(asked) ? asked - start : 0;
    dayNight.setHour(start + this.hours);
    this.time.value = String(Math.round(dayNight.hour * 60) % 1440);
    this.snowfall.value = "";
    this.showTime();
    this.vistaSeason.value = seasonNames.find(name => name === query.get("season")) ?? "summer";
    const { angles } = this.cameraman;
    for (const name of viewNames) {
      const asked = Number.parseFloat(new URL(location.href).searchParams.get(`angle-${name}`) ?? "");
      if (scene.vista && asked >= 0 && asked <= steepest) angles[name] = asked; else delete angles[name];
    }
    if (scene.vista) { this.vistaTime.value = this.time.value; this.showVista(); }
    const begins = seasonNames.find(name => name === query.get("season")) ?? (query.get("fixture") === "winter" ? "winter" : "spring");
    this.season.value = begins;
    this.applySnow();
    this.stage.syncLighting();
    this.sun.value = String(dayNight.hour);
    this.lookAtHorns();
    this.cameraman.range = devFixtures && this.pistol;
  }
  // Without the far land the camera can't rise, and no slider shows any of it. So
  // the tools say how it stands.
  // The title waits for it.
  arrival?: Promise<void>;
  private async fetchFarLand() {
    const { stage } = this, state = el("vista-state"), again = button("vista-reload");
    if (stage.overlooks) return;
    state.hidden = false;
    again.hidden = true;
    state.textContent = "The far land is loading…";
    again.onclick = () => location.reload();
    this.showTools();
    try {
      await stage.overlook(await farLandCode!);
      state.hidden = true;
      this.showTools();
    } catch (error) {
      console.error("The far land", error);
      state.textContent = error instanceof Error && error.name === "ShaderError" ? "This device can't draw the far land." : "The far land didn't load. There may be a newer version.";
      again.hidden = false;
    }
  }
  // Once for each picture, while the game goes on.
  clocked(lifted: number, dt: number) {
    const { farLand } = this.stage;
    if (!devFixtures || !farLand || !outlooksOver(this.scene)) return;
    if (this.scene.farLand) {
      // When the wave has weather, the far land has the same. Otherwise it goes on by
      // itself out there, and nothing of it comes near.
      const sky = this.playing ? waveSky() : undefined;
      farLand.fight = { fighting: !!sky && sky.age >= 0 && !sky.won, quiet: quietFor(), story: sky && sky.age >= 0 ? sky.kind : undefined, after: 0, alone: true };
      farLand.haste = 1;
      const ms = this.rate.frame(lifted);
      if (ms && lifted === 1) farLand.timed(ms);
      return;
    }
    farLand.fight = this.waves ? { fighting: !Wave.intermission[arena], quiet: Study.quiet[arena] } : undefined;
    this.showAngle();
    const keeper = button("vista-keeper"), calls = openLifts.count ? "Send the keeper away" : "Call the keeper";
    if (keeper.textContent !== calls) keeper.textContent = calls;
    const ms = this.rate.frame(lifted);
    if (ms && lifted === 1) farLand.timed(ms);
    if (!this.rate.due) return;
    const { act, seconds } = farLand.drama, haste = this.vistaHaste.valueAsNumber;
    farLand.haste = haste;
    // Each season has its own weather, and the autumn morning another one.
    if (farLand.story !== this.told) {
      this.told = farLand.story;
      for (const option of this.vistaAct.options) option.text = option.value === "storm" ? heights[this.told] : acts.find(({ name }) => name === option.value)!.label;
    }
    // What the slider asks, and what becomes of it at this hour and season.
    el("vista-wind").textContent = `${haste.toFixed(1)} (now ${farLand.pace.toFixed(1)})`;
    if (document.activeElement !== this.vistaAct) this.vistaAct.value = act;
    el("vista-now").textContent = `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
    el("vista-speed").textContent = `${this.rate.told} · far land at ${Math.round(100 * farLand.detail)}%`;
  }
  // Whether the camera is up. The button says so, until something else happens that
  // would move it.
  overlooks(title: boolean) {
    this.cameraman.title = false;
    if (!outlooksOver(this.scene) || !this.stage.overlooks) return false;
    if (title && this.scene.farLand) return this.cameraman.title = true;
    const usual = this.quietEnough();
    if (usual !== this.usual) { this.usual = usual; this.asked = undefined; }
    const up = this.asked ?? usual, words = `${up ? "Lower" : "Raise"} the camera`, move = button("vista-move");
    if (move.textContent !== words) move.textContent = words;
    return up;
  }
  // Whether the view may lift: whenever it is quiet, and for a while yet. It is
  // down again before anybody comes.
  private quietEnough() {
    // These have views of their own, and the shoes need the usual one to start from.
    if (openLifts.count || bossFalling() || chimeraLives() || centipedeLives() || cyclopsLives() || grizzlyLives()) return false;
    if (this.scene.vista && !this.waves) return !this.vistaShoes.checked;
    // Somebody who swings on after the last kill, or at the air, still gets to see it.
    if (bossNext()) return false;
    const quiet = Wave.intermission[arena];
    return quiet > (this.cameraman.withKeeper ? 0 : .6) && quiet < Study.quiet[arena] - 1.2 - this.cameraman.descent;
  }
  // They stay in the address, for a reload and to send to somebody.
  private keepAngles() {
    const asks = new URL(location.href), { angles } = this.cameraman;
    for (const name of viewNames) if (angles[name] === undefined) asks.searchParams.delete(`angle-${name}`); else asks.searchParams.set(`angle-${name}`, String(angles[name]));
    history.replaceState(history.state, "", asks);
    this.showAngle();
  }
  private get ending() { return this.cameraman.showing === "lookout" ? "lookout" : "others"; }
  private showAngle() {
    const { cameraman: { showing, angle, angles }, vistaAngle } = this, told = `${viewLabels[showing]}: ${Math.round(angle)}° down`;
    if (document.activeElement !== vistaAngle) vistaAngle.value = String(Math.round(steepest - angle));
    if (el("vista-down").textContent !== told) el("vista-down").textContent = told;
    const ends = this.cameraman.ends[this.ending], far = `${viewLabels[showing]}: ${ends} m`;
    if (document.activeElement !== this.vistaEdge) this.vistaEdge.value = String(ends);
    if (el("vista-far").textContent !== far) el("vista-far").textContent = far;
    button("vista-usual").disabled = angles[showing] === undefined;
  }
  private showVista() {
    const { waves, vistaTime, vistaQuiet } = this, asks = new URL(location.href);
    input("vista-waves").checked = waves;
    this.cameraman.climb = this.vistaPace.valueAsNumber;
    el("vista-takes").textContent = `${this.vistaPace.valueAsNumber.toFixed(1)} s`;
    vistaTime.closest("label")!.hidden = this.vistaAct.closest("label")!.hidden = waves;
    vistaQuiet.closest("label")!.hidden = !waves;
    el("vista-hour").textContent = clockTime(vistaTime.valueAsNumber);
    el("vista-seconds").textContent = `${vistaQuiet.value} s`;
    if (waves) asks.searchParams.set("view", "waves"); else asks.searchParams.delete("view");
    if (asks.href !== location.href) history.replaceState(history.state, "", asks);
  }
  private applyVistaTime() {
    this.time.value = this.vistaTime.value;
    this.applyTime();
    this.showVista();
  }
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
    el("winter-hour").textContent = clockTime(this.time.valueAsNumber);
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
    const finest = devFixtures && !!this.scene.finer && playing;
    el("finer-tools").hidden = !finest;
    game.toggleAttribute("data-finer", finest);
    // After whoever asked for this fight has set it out.
    if (finest) setTimeout(() => void this.openFiner());
    this.playing = playing;
    this.showTools();
  }
  private playing = false;
  // The full game has none of them. It only says when its far land isn't there yet.
  private showTools() {
    const vista = devFixtures && !!this.scene.vista && this.playing, waits = devFixtures && !!this.scene.farLand && this.playing && !el("vista-state").hidden, tools = el("vista-tools");
    tools.hidden = !vista && !waits;
    tools.toggleAttribute("data-waits", waits);
    game.toggleAttribute("data-vista", vista);
  }
}
