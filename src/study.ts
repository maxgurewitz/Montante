import { MathUtils } from "three";
import { type BossKind, bossOrder, greatbow } from "./bestiary";
import { wearNewCoats } from "./beastHair";
import { measureFrame } from "./frameCost";
import { dayNight, waveHour } from "./dayNight";
import { putRow } from "./rules/columns";
import { destroy } from "./rules/ecs";
import { fixtureOf, type Fixture, type FixtureId, type Foe, foes, furred, isBoss, mostFoes, redrawn, usualFoes } from "./rules/fixtures";
import { graftPoint } from "./rules/gifts";
import type { Plan } from "./rules/run";
import { arena, flying, living, Study, Wave } from "./rules/schema";
import { nextWave, pickFight } from "./rules/waves";
import { seasonNames, type SeasonName } from "./season";
import { snowfalls } from "./snow";
import type { SeasonMusic } from "./seasonMusic";
import type { Cameraman, outlooks } from "./view/cameraman";
import type { Show } from "./view/show";
import type { Stage } from "./view/stage";

const el = (id: string) => document.getElementById(id)!, game = el("game");
const button = (id: string) => el(id) as HTMLButtonElement, input = (id: string) => el(id) as HTMLInputElement;
const pressed = (node: HTMLButtonElement) => node.ariaPressed === "true";
const flip = (node: HTMLButtonElement) => { node.ariaPressed = String(!pressed(node)); };
export const devFixtures = import.meta.env.DEV || import.meta.env.MODE === "qa";
export const query = new URLSearchParams(location.search);
const foeNames: Record<Foe, string> = {
  bull: "Minotaur", crocodile: "Crocodile", goat: "Ram", wolf: "Wolf", hyena: "Hyena", monkey: "Macaque", jackal: "Jackal archer",
  "turkey-vulture": "Turkey vulture", chimera: "The Hollow Chimera", centipede: "The Contankerous Centipede",
  cyclops: "The Mistaken Cyclops", grizzly: "The Hungry Bear",
};
const faceViews = ["Face", "Bust", "In play"];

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
  private readonly face = button("face-new");
  private readonly angle = button("face-view");
  private readonly intruders = button("face-enemies");
  private readonly wheel = input("wheel-enabled");
  private readonly lead = input("jackal-aim-lead");
  private readonly foe = el("fight-foe") as HTMLSelectElement;
  private readonly count = el("fight-count") as HTMLSelectElement;
  private readonly point = el("fight-point") as HTMLInputElement;
  private readonly handling = input("handling-new");
  private readonly newHair = input("hair-new");
  private readonly folk = input("folk-new");
  private readonly closer = input("hair-close");
  private readonly still = input("hair-still");
  private readonly oaks = input("oaks-new");
  private readonly outlook = el("oaks-view") as HTMLSelectElement;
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
      // It also sends a boss away.
      this.summon(this.enemies.checked || this.scene.music === "bosses");
    };
    on(this.face, () => { flip(this.face); void this.showFace(); });
    on(this.angle, () => { this.angle.textContent = faceViews[(faceViews.indexOf(this.angle.textContent!) + 1) % faceViews.length]; });
    on(button("face-turn"), () => { cameraman.yaw += Math.PI / 4; });
    on(this.intruders, () => { flip(this.intruders); this.summon(pressed(this.intruders)); });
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
    this.listFoes = () => {
      const { value } = this.foe;
      if (this.scene.hair) this.foe.replaceChildren(new Option("All of them", ""), ...[...new Set<Foe>([...redrawn, ...furred])].map(option));
      else this.foe.replaceChildren(new Option("A mix of enemies", ""), group("Enemies", false), group("Bosses", true));
      this.foe.value = value;
      if (this.foe.selectedIndex < 0) this.foe.value = "";
    };
    this.listFoes();
    this.handling.onchange = () => { this.handling.blur(); this.tell(); };
    this.newHair.onchange = () => { this.newHair.blur(); wearNewCoats(this.newHair.checked); };
    this.closer.onchange = () => { this.closer.blur(); cameraman.close = this.closer.checked; };
    this.still.onchange = () => { this.still.blur(); this.tell(); };
    this.oaks.onchange = () => { this.oaks.blur(); this.growOaks(); };
    this.outlook.onchange = () => { this.outlook.blur(); this.growOaks(); };
    this.count.replaceChildren(...Array.from({ length: mostFoes }, (_, i) => new Option(String(i + 1))));
    const asked = foes.find(foe => foe === query.get("foe")), many = Number(query.get("count"));
    this.foe.value = asked ?? "";
    this.count.value = String(Number.isInteger(many) && many >= 1 && many <= mostFoes ? many : usualFoes);
    const fight = () => { this.showFight(); change(() => { const settings = this.settings(); putRow(Study, arena, settings); pickFight(settings.foe, settings.foeCount); }); };
    for (const choice of [this.foe, this.count, this.folk]) choice.onchange = () => { choice.blur(); fight(); };
    on(button("fight-again"), fight);
    // The fight goes on with the other sword.
    this.point.checked = query.get("point") === "1";
    this.point.onchange = () => { this.point.blur(); this.showFight(); change(() => { const { me } = this.show; if (me !== undefined) graftPoint(me, this.point.checked); }); };
    el("fight-tools").onkeydown = e => { if (e.key !== "Escape") e.stopPropagation(); };
  }
  private summon(enemies: boolean) {
    this.tell();
    this.change(() => {
      for (const kind of [living.enemies, flying.shots, flying.drops]) for (const e of kind.list()) destroy(e);
      Wave.queued[arena] = 0;
      if (enemies) nextWave();
    });
  }
  private showFace() {
    return this.show.wearFaces(!!this.scene.face && pressed(this.face)).catch(error => {
      console.error(error);
      this.face.ariaPressed = "false";
    });
  }
  // Only some of them have a coat to study.
  private readonly listFoes: () => void;
  // Bosses come alone. The address keeps the choice for a reload.
  private showFight() {
    const { foe, count, point } = this, asks = new URL(location.href);
    el("fight-many").hidden = !!this.scene.hair || isBoss(foe.value as Foe);
    for (const node of document.querySelectorAll<HTMLElement>(".for-hair")) node.hidden = !this.scene.hair;
    el("fight-point").parentElement!.hidden = !!this.scene.hair;
    el("fight-handling").hidden = !this.scene.handling;
    for (const [key, value] of [["foe", foe.value], ["count", count.value], ["point", point.checked ? "1" : ""]]) if (this.picksFoe && value) asks.searchParams.set(key, value); else asks.searchParams.delete(key);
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
  hour(wave: number, progress?: number) { return (this.studied ? waveHour(this.scene.wave) : waveHour(wave, progress)) + this.hours; }

  // ---- What the rules should know
  private settings() {
    return { aimLead: this.lead.valueAsNumber, wheel: !this.canCompareStyles || this.wheel.checked, alone: this.studied && !this.enemies.checked || !!this.scene.face && !pressed(this.intruders),
      handling: !!this.scene.handling && this.handling.checked,
      still: this.still.checked, folk: this.folk.checked, ...this.scene.music === "bosses" ? { foe: this.boss, foeCount: 1 } : { foe: this.foe.value as Foe || undefined, foeCount: Number(this.count.value) } };
  }
  private tell() { this.change(() => putRow(Study, arena, this.settings())); }
  plan(fixture: FixtureId | undefined): Partial<Plan> {
    this.scene = fixtureOf(fixture);
    this.listFoes();
    if (this.scene.campaign) return { fixture };
    const gloves = query.get("gloves") === "1" && (this.pistol || !!this.scene.handling), point = this.picksFoe && this.point.checked;
    return { fixture, study: this.settings(), ...((gloves || point) && { gifts: [...this.scene.gifts ?? [], ...gloves ? ["gale-gloves"] as const : [], ...point ? ["grafted-point"] as const : []] }) };
  }
  private showLead() { (el("jackal-aim-value") as HTMLOutputElement).value = this.lead.valueAsNumber.toFixed(2); }

  // ---- What the player sees
  // Before a fixture is laid out, everything goes back to how it starts.
  reset(fixture: FixtureId | undefined) {
    // Nobody disturbs the music until they are asked to.
    if (this.id !== fixtureOf(fixture).id) this.enemies.checked = !fixtureOf(fixture).music && !fixtureOf(fixture).oaks;
    this.scene = fixtureOf(fixture);
    if (this.scene.music) void this.openMusic(); else this.music?.stop();
    const { scene } = this;
    wearNewCoats(!!scene.hair && this.newHair.checked);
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
    this.cameraman.close = !!scene.hair && this.closer.checked;
    this.cameraman.range = devFixtures && this.pistol;
    this.growOaks();
    this.face.ariaPressed = "true";
    this.intruders.ariaPressed = "false";
    this.angle.textContent = faceViews[0];
    this.faced = false;
    void this.showFace();
  }
  // The face is looked at from the front, at the height of the eyes.
  private faced = false;
  get near() {
    const near = !!this.scene.face && this.angle.textContent !== faceViews[2];
    if (!near && this.swordAway) this.sword(true);
    return near;
  }
  private swordAway = false;
  private sword(shown: boolean) {
    this.swordAway = !shown;
    this.show.mine.figure.root.getObjectByName("weapon")!.visible = shown;
  }
  frame() {
    const { stage: { camera, target }, cameraman, show: { mine: { at, figure } } } = this, bust = this.angle.textContent === faceViews[1];
    if (!this.faced) { this.faced = true; cameraman.yaw = figure.root.rotation.y + Math.PI + .22; }
    cameraman.setZoom(Math.min(1, 1.5 * camera.aspect));
    figure.voiceHead.getWorldPosition(target);
    // The sword would hide half of it.
    this.sword(bust || pressed(this.intruders));
    target.y += bust ? -.12 : .10;
    const back = bust ? 1.9 : .95, { yaw } = cameraman;
    camera.position.set(target.x + back * Math.sin(yaw), target.y + .06 * back, target.z + back * Math.cos(yaw));
    camera.lookAt(target);
    cameraman.take(yaw, at);
  }
  // The oaks on trial stand only in their own fixture.
  private growOaks() {
    if (!devFixtures) return;
    this.stage.trees.renew(!!this.scene.oaks && this.oaks.checked);
    this.cameraman.outlook = this.scene.oaks && this.outlook.value ? this.outlook.value as keyof typeof outlooks : undefined;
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
    const picks = devFixtures && this.picksFoe;
    el("fight-tools").hidden = !(picks && playing);
    game.toggleAttribute("data-fight", picks && playing);
    if (playing) this.showFight();
    game.toggleAttribute("data-face", !!this.scene.face && playing);
    el("face-tools").hidden = !(this.scene.face && playing);
    el("wheel-setting").hidden = !this.canCompareStyles;
    el("jackal-aim-setting").hidden = !devFixtures || this.id !== "jackal";
    game.toggleAttribute("data-winter", this.studied && playing);
    game.toggleAttribute("data-music", !!this.scene.music);
    el("season-music").hidden = !this.scene.music;
    el("enemies-label").textContent = this.scene.music === "bosses" ? "Fight the boss" : "Enemies";
    this.music?.pause(!playing);
    el("winter-tools").hidden = !(this.studied && playing);
    for (const node of document.querySelectorAll<HTMLElement>(".for-oaks")) node.hidden = !this.scene.oaks;
  }
}
