import { finer, trying } from "../finer";
import { hiddenEdge, landEnds, edges, setBrow, sightOf } from "../brow";
import { treeWind } from "../crown";
import * as T from "three";
import { AirWake } from "../airWake";
import { Atmosphere } from "../atmosphere";
import type { BloodSpill } from "../blood";
import { Petals, type Flower } from "../blossoms";
import { gameplayFar } from "../bossCamera";
import { addWorldLighting, dayNight } from "../dayNight";
import { fairyLight } from "../fairyLight";
import { Footprints } from "../footprints";
import { GameSound } from "../gameSound";
import type { GroundDirt, PawContact } from "../groundDirt";
import { ImpactPrograms } from "../impactPrograms";
import { Lawn } from "../lawn";
import { Meadow } from "../meadow";
import { SplatResolve } from "../resolve";
import { FigureShadows } from "../shadows";
import type { BloodPigment } from "../enemyWounds";
import { SeasonTurn, snowLies, snowTop, year, type SeasonName } from "../season";
import { Snow } from "../snow";
import { TreeField } from "../trees";
import { createGround, groundY } from "../world";
import type { ReturnSite } from "../worldSeed";
import type { Wilds } from "../wild/wilds";
import { Sharpness } from "./sharpness";

// The ponds bring large textures, so they load beside everything else.
const pondAssets = import("../ponds");
type PondModule = Awaited<typeof pondAssets>;
const wildAssets = import("../wild/wilds"), weatherAssets = import("../weather/weather");
type WildModule = Awaited<typeof wildAssets>;

type Weather = import("../weather/weather").Weather;

export interface Country {
  seed: number;
  // There are ponds, and the first oak stands where the seed puts it, not where
  // an old capture had it.
  varied: boolean;
  // Tall stands of silver grass. Short grass grows on every turf.
  grass: boolean;
  // The season it is in at first. Open ground without a year has none.
  season?: SeasonName;
}

// The title comes into focus from a picture of the season, and the ornaments
// beside the name of a wave go with it.
function tellPage(season: SeasonName | undefined) {
  const { dataset } = document.documentElement;
  if (season) dataset.season = season; else delete dataset.season;
}

// The land, the light and the sound, and everything that a boot, a paw or a
// blade can leave a mark on. It belongs to the screen alone: the rules work
// out for themselves where the trees and the water are.
export class Stage {
  readonly renderer: T.WebGLRenderer;
  readonly scene = new T.Scene();
  readonly camera = new T.PerspectiveCamera(46, 1, .12, gameplayFar);
  readonly target = new T.Vector3();
  // World XZ, cut radius and vertical displacement of the turf over the lift.
  readonly liftOpening = new T.Vector4(0, 0, 0, 0);
  readonly clothClearing = new T.Vector3();
  readonly partnerCloth = new T.Vector4();
  readonly ground: ReturnType<typeof createGround>;
  readonly trees: TreeField;
  readonly shadows: FigureShadows;
  readonly atmosphere: Atmosphere;
  readonly resolve: SplatResolve;
  readonly impacts: ImpactPrograms;
  readonly footprints: Footprints;
  // Where the player hears from.
  readonly ears = new T.Vector3();
  readonly sound: GameSound;
  ponds?: InstanceType<PondModule["Ponds"]>;
  meadow?: Meadow;
  lawn?: Lawn;
  // The small things of the land and its animals, on trial in a fixture.
  wilds?: Wilds;
  // The weather, on trial in a fixture.
  weather?: Weather;
  // The far land, in the fixture that looks out over it.
  private vista?: import("../vista/vista").Vista;
  get overlooks() { return !!this.vista; }
  // How far away the near land ends there, in metres.
  edge: number = edges.usual;
  get farLand() { return this.vista; }
  readonly snow: Snow;
  readonly season = new SeasonTurn();
  // Seconds of drawing. Dust, grass and ripples go by this clock. It never
  // steps back, as the game's own can after a wrong guess.
  clock = 0;
  shake = 0;
  // A blow to the ground that the camera itself feels, from 0 to 1.
  quake = 0;
  flash = 0;
  private pondModule?: PondModule;
  private wildModule?: WildModule;
  private weatherModule?: Awaited<typeof weatherAssets>;
  private country?: Country & { cleared: boolean };
  private readonly syncLights: () => void;
  private readonly vignette = document.querySelector<HTMLElement>("#game .vignette")!;
  private lastVignette = -1;

  constructor(readonly canvas: HTMLCanvasElement, seed: number) {
    try { this.renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" }); }
    catch (error) {
      const failure = new Error("Could not create the WebGL 2 renderer", { cause: error });
      failure.name = "WebGLStartupError";
      throw failure;
    }
    // Asking after errors makes the page wait for each shader in turn.
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    const { scene, camera } = this;
    this.syncLights = addWorldLighting(scene);
    this.ground = createGround(scene, seed, fairyLight.value.position, this.liftOpening, this.clothClearing, this.partnerCloth);
    const { sampleSurface, material } = this.ground;
    this.trees = new TreeField(scene, groundY);
    this.ground.update(0, 0);
    this.footprints = new Footprints(sampleSurface, this.liftOpening, material);
    scene.add(this.footprints.mesh);
    // As far as the edge of the land can be, so that none of them comes too late.
    this.trees.spread(edges.farthest + 18);
    this.shadows = new FigureShadows(scene, this.trees.slots);
    this.atmosphere = new Atmosphere(scene, this.shadows);
    this.footprints.snow = this.snow = new Snow(this.ground, this.shadows);
    scene.add(this.snow.root, this.snow.shed.mesh);
    this.resolve = new SplatResolve(this.renderer, new T.Object3D(), this.atmosphere);
    if (this.resolve.steady) this.resolve.steady.shapes = () => this.shadows.shapes();
    this.impacts = new ImpactPrograms(this.resolve, scene, camera);
    // Read the camera's horizontal right axis during orbit and lock-on transitions.
    this.sound = new GameSound(this.ears, () => Math.atan2(-camera.matrixWorld.elements[2], camera.matrixWorld.elements[0]), sampleSurface);
  }
  get seed() { return this.country?.seed ?? 0; }
  async load() { [this.pondModule, this.wildModule, this.weatherModule] = await Promise.all([pondAssets, wildAssets, weatherAssets]); }

  // Lay out a country, or the one that is there with its trees whole again.
  // A dawn return keeps the patch around the fallen sword as it was.
  plant(next: Country, clearing?: ReturnSite) {
    const { scene, ground, trees, shadows } = this, { seed, varied, grass, season } = next, now = this.country;
    tellPage(season);
    const same = !!now && !now.cleared && !clearing && now.seed === seed && now.varied === varied && now.grass === grass && !now.season === !season;
    this.country = { ...next, cleared: !!clearing };
    if (!same) {
      document.getElementById("game")!.dataset.seed = String(seed);
      ground.setSeed(seed, clearing?.area);
      if (this.ponds) { this.ponds.mesh.removeFromParent(); this.ponds.dispose(); }
      this.ponds = varied ? new this.pondModule!.Ponds(seed, shadows, clearing) : undefined;
      this.sound.setPond(this.ponds ? this.pondModule!.pondFoley : undefined);
      if (this.ponds) {
        scene.add(this.ponds.mesh);
        this.ponds.turned = (at, freezes) => this.sound.iceTurns(at, freezes);
      }
      this.atmosphere.reset(seed);
      ground.setPonds(this.ponds?.layout.depth.bind(this.ponds.layout));
      trees.drySite = this.ponds?.layout.dryTree.bind(this.ponds.layout);
      if (clearing) {
        this.meadow?.grid.reseed(seed, clearing.area);
        this.lawn?.grid.reseed(seed, clearing.area);
      } else {
        this.lawn?.dispose();
        this.lawn = new Lawn(ground, seed, shadows, grass);
        scene.add(this.lawn.root);
        this.meadow?.dispose();
        this.meadow = grass ? new Meadow(ground, seed, shadows) : undefined;
        if (this.meadow) scene.add(this.meadow.root);
      }
      if (this.meadow) this.meadow.heads.wet = this.ponds?.wet;
      this.dressGrass();
      this.sound.setMeadow(!!this.meadow);
      this.snow.settle(seed, this.ponds?.layout, this.snowfall);
      this.ponds?.ice(this.snow.map);
      this.bury();
      this.sound.setSnow(this.snow.depthAt.bind(this.snow), this.ponds?.frozen);
    }
    trees.reset(seed, varied);
    // The small things grow around the ponds and the oaks that are there now.
    if (varied && !this.wilds) this.wilds = new this.wildModule!.Wilds(this);
    else if (!same) this.wilds?.settle(clearing);
    this.wilds?.show(varied);
    if (varied && !this.weather) this.weather = new this.weatherModule!.Weather(this);
    // A new land has a sky of its own. A fixture has put its own there.
    if (this.weather?.led) this.weather.clear();
    if (clearing) { this.season.settle(season); return; }
    this.footprints.reset();
    this.snow.clear();
    this.season.reset(season);
  }

  private petals?: Petals;
  // The grass is laid out with all that the four seasons bring, where there is a year.
  private dressGrass() {
    const allYear = !!this.country?.season;
    this.lawn?.grid.wear(allYear);
    this.meadow?.grid.wear(allYear);
    if (allYear && !this.petals) this.scene.add((this.petals = new Petals()).mesh);
  }
  // It has been this season all along.
  setSeason(name: SeasonName) {
    if (this.season.wintry !== (name === "winter")) this.snow.clear();
    if (name === "spring") this.lawn?.grid.renew();
    this.season.reset(name);
    this.vista?.settle(name);
  }
  // How far most of the land in the picture reaches from here.
  private sightFrom(at: { x: number; z: number }) {
    const { camera } = this, ray = new T.Vector3(), far: number[] = [];
    camera.updateMatrixWorld();
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
      ray.set(i / 4 - 1, j / 4 - 1, .5).unproject(camera).sub(camera.position);
      // Rays into the sky, or nearly, meet the strip under the horizon.
      const reach = ray.y < 0 ? (groundY - camera.position.y) / ray.y : Infinity;
      far.push(Math.hypot(camera.position.x + ray.x * reach - at.x, camera.position.z + ray.z * reach - at.z) || Infinity);
    }
    return T.MathUtils.clamp(far.sort((a, b) => a - b)[Math.floor(.85 * far.length)], 8, 30);
  }
  // The light follows the look while it changes.
  private readonly lit = new T.Vector2();
  follow() {
    if (!this.lit.equals(year.look.value)) {
      this.lit.copy(year.look.value);
      dayNight.setHour(dayNight.hour);
      this.syncLighting();
    }
    this.petals?.update(this.clock);
  }
  // Something heavy comes down on flowers and throws their petals up.
  shed(at: T.Vector3, radius: number, force: number) {
    if (!this.petals) return;
    const flowers: Flower[] = [];
    this.lawn?.grid.strip(at, radius, flowers);
    if (this.meadow?.root.visible) this.meadow.grid.strip(at, radius, flowers);
    this.petals.burst(at, flowers, force, this.clock);
  }

  // One of `snowfalls` for all of the land, or none to give each its regions.
  private snowfall?: number;
  setSnowfall(amount?: number) {
    if (amount === this.snowfall) return;
    this.snowfall = amount;
    this.snow.lay(amount);
    this.bury();
  }

  private bury() { this.lawn?.grid.bury(this.snow.laidAt.bind(this.snow)); }

  // Send this season out over the land from here, in so many seconds.
  turnSeason(name: SeasonName, at: { x: number; z: number }, seconds?: number) {
    if (this.season.running) return;
    const { wintry } = this.season;
    tellPage(name);
    this.season.begin(name, at.x, at.z, seconds, this.sightFrom(at));
    if (this.season.wintry) this.snow.clear();
    else if (wintry) this.snow.shed.load(this.trees.slots);
    if (name === "spring") this.lawn?.grid.renew();
  }

  // Draw all that comes with winter once, while loading. Any run can come to it.
  rehearseWinter() {
    const { season, snow, renderer } = this, { name } = season, height = this.canvas.height;
    season.settle("winter");
    snow.update(renderer, this.target, 0, height);
    return () => season.settle(name);
  }

  // A sword lies on the ground, in whatever grows or lies there.
  bedBlade(grip: T.Vector3, tip: T.Vector3, weight: number) {
    this.meadow?.grid.bedBlade(grip, tip, weight, this.clock);
    this.lawn?.grid.bedBlade(grip, tip, weight, this.clock);
    this.wilds?.bedBlade(grip, tip, weight, this.clock);
    this.snow.bedBlade(grip, tip);
  }

  // The ground splits. Grass falls to either side, and snow drops into the crack.
  cleave(from: T.Vector3, to: T.Vector3, width: number) {
    if (width > .03) {
      this.meadow?.grid.bedBlade(from, to, .8, this.clock);
      this.lawn?.grid.bedBlade(from, to, Math.min(1, 6 * width), this.clock);
    }
    if (snowLies(from.x, from.z)) this.snow.split(from, to, Math.max(.02, width));
  }

  // Bring the land around this spot into view. The trees hide neither whoever
  // stands there nor their ally.
  center(at: T.Vector3, ally?: T.Vector3) {
    this.ground.update(at.x, at.z);
    this.trees.update(at, ally);
  }
  // Put the far land behind this one, which then falls away towards it.
  async overlook({ Vista }: typeof import("../vista/vista")) {
    if (this.vista) return;
    const vista = await Vista.load(), { scene, camera } = this;
    const both = new T.Object3D();
    both.add(vista.mesh);
    await this.resolve.prepare(both, scene, camera);
    await vista.ready(this.renderer, camera);
    vista.mesh.visible = false;
    scene.add(vista.mesh);
    this.vista = vista;
    vista.settle(this.season.name ?? "summer");
  }
  // How much of the picture the far land fills. Without any it isn't painted.
  seen = 0;
  // Keep the edge of the land out of this view, and nothing appears within it.
  private rim?: number;
  round(at: T.Vector3, dt: number) {
    const { camera } = this;
    camera.updateMatrixWorld();
    setBrow(at.x, at.z, undefined, 0);
    this.rim = hiddenEdge(camera, this.rim, dt);
    setBrow(at.x, at.z, this.rim, 0);
    this.shadows.reach = 40;
  }
  // `lifted` is how far the view has come up to it, from 0 to 1. Other views may
  // show it as well, whenever they reach over the edge of the land.
  beyond(at: T.Vector3, lifted: number, on: boolean, guides = on) {
    const { vista, camera } = this;
    if (!vista) return;
    if (on) setBrow(at.x, at.z, this.edge, 0);
    camera.updateMatrixWorld();
    const foot = on ? landEnds(camera) : Infinity, seen = this.seen = T.MathUtils.clamp((1.04 - foot) / 2, 0, 1);
    const open = seen ? Math.max(.001, lifted, T.MathUtils.smoothstep(seen, 0, .22)) : 0;
    if (on) {
      setBrow(at.x, at.z, this.edge, open);
      // Nobody sees the shadows of the trees out there from above.
      this.shadows.reach = seen ? 49 : 30;
    }
    // On the test page the same storm goes over the meadow, and its gusts come here a
    // little later. In a game the meadow only has the weather of its wave.
    treeWind.gale = on;
    vista.season = this.season.name ?? "summer";
    if (on) vista.follow(this.clock);
    if (this.weather) this.weather.seen = seen;
    if (this.weather && !guides !== !this.weather.guide) {
      this.weather.guide = guides ? sky => vista.reach(this.clock, sky, this.seen) : undefined;
      if (!guides) this.weather.clear();
    }
    vista.mesh.visible = seen > 0;
    this.scene.getObjectByName("Sky")!.visible = !seen;
    this.resolve.openView = open;
    this.atmosphere.farthest = seen ? 14 : 1e4;
    document.getElementById("game")!.toggleAttribute("data-outlook", lifted > .1);
    if (!seen) { vista.rest(); return; }
    vista.update(this.clock);
    vista.paint(this.renderer, camera, foot);
  }
  shakeBy(strength: number) { this.shake = Math.max(this.shake, strength); }
  quakeBy(strength: number) { this.quake = Math.max(this.quake, strength); }

  syncLighting() {
    this.syncLights();
    if (this.lastVignette === dayNight.vignetteOpacity) return;
    this.lastVignette = dayNight.vignetteOpacity;
    this.vignette.style.opacity = String(this.lastVignette);
  }

  // Returns how much standing grass was in the way. A landing has a `shock` of 1.
  press(at: T.Vector3, vx: number, vz: number, radius: number, weight: number, shock = 0) {
    this.lawn?.grid.press(at, vx, vz, radius, weight, this.clock, shock);
    this.wilds?.press(at, vx, vz, radius, weight, this.clock);
    return this.meadow?.root.visible ? this.meadow.grid.press(at, vx, vz, radius, weight, this.clock, shock) : 0;
  }
  // Blood reaches the ground. True when that is under water or a stone.
  readonly bleed: NonNullable<BloodSpill["waterContact"]> = (p, radius, deposit, pigment, speed) => {
    if (this.wilds?.bleed(p, radius, deposit, pigment, speed) || this.ponds?.bleed(p, radius, deposit, pigment)) return true;
    this.lawn?.grid.bleed(p, radius, deposit, this.clock, pigment);
    // It also falls on the soil below, which shows where the snow has gaps.
    if (snowLies(p.x, p.z)) this.snow.bleed(p, radius, deposit, pigment, speed);
    return false;
  };
  // The spray that a cut throws over whatever stands or lies behind it.
  spatter(p: T.Vector3, travel: T.Vector3, lethal: boolean, pigment?: BloodPigment) {
    this.wilds?.spatter(p, travel, lethal, pigment);
    if (this.meadow?.root.visible) this.meadow.grid.stain(p, travel, this.clock, lethal, pigment);
    if (snowLies(p.x, p.z)) this.snow.spatter(p, travel, lethal, pigment);
  }
  // A dog sets down a foot.
  paw(x: number, z: number, yaw: number, load: number, foot: object) {
    if (snowLies(x, z)) this.snow.paw(x, z, yaw, load);
    this.wilds?.tread(foot, x, z, yaw, 2, load, this.ground.sampleSurface(x, z, this.footprints.mix));
  }
  // Something heavy comes down.
  // `run` is how far it pushes the snow along (dx, dz).
  dent(at: T.Vector3, radius: number, load: number, dx = 0, dz = 0, run = 0) {
    if (!snowLies(at.x, at.z)) return;
    this.snow.round(at.x, at.z, radius, load);
    this.snow.pile(at, dx, dz, radius, run);
  }
  // Something hot or biting eats into the snow. Returns how high its bottom is.
  melt(x: number, z: number, radius: number) {
    if (!snowLies(x, z)) return 0;
    this.snow.round(x, z, 1.35 * radius, 1);
    return .3 * snowTop(x, z);
  }
  // A boss puts its weight on the ground. True when that is under water.
  bossFootfall(dirt: GroundDirt, point: T.Vector3, kind: PawContact, yaw: number, pace: number) {
    dirt.pawContact(point, kind, yaw, pace);
    this.dent(point, kind === "land" ? .5 : .26, 1);
    const force = kind === "land" ? 1.55 : kind === "push" ? 1.1 : .56 + .25 * Math.min(1, pace / 6);
    const wet = !!this.ponds?.impact(point, force, kind === "land" ? .88 : .5, Math.sin(yaw), Math.cos(yaw));
    if (wet) this.sound.splash(point, force);
    if (kind === "land") this.shed(point, 2.4, 1.35);
    this.press(point, -Math.sin(yaw) * pace, -Math.cos(yaw) * pace, kind === "land" ? 1.5 : .85, 1.18, kind === "land" ? 1.6 : 0);
    return wet;
  }

  // ---- The size of the picture
  private readonly sharpness = new Sharpness();
  // Trade sharpness for speed when the frames come late, and take it back.
  adapt(elapsed: number) { if (this.sharpness.frame(elapsed)) this.resize(); }
  // How many pixels high the picture is drawn.
  tall = 1;
  // True when the shape of the picture has changed, and not only its size.
  resize() {
    const { canvas, camera, renderer } = this, w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    const ratio = this.sharpness.scale * Math.min(devicePixelRatio, 1.4, Math.sqrt(1100000 / (w * h)));
    // Where many pictures make one, that has the pixels of the screen, and each of them no more than before.
    const sheet = trying && finer.steady ? Math.max(ratio, Math.min(devicePixelRatio, 2, Math.sqrt(3700000 / (w * h)))) : ratio;
    this.resolve.grain = ratio / sheet;
    this.tall = Math.floor(h * ratio);
    renderer.setPixelRatio(sheet);
    renderer.setSize(w, h, false);
    const changed = camera.aspect !== w / h;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    return changed;
  }

  render(...wakes: Pick<AirWake, "visible" | "scene" | "material">[]) { this.resolve.render(this.scene, this.camera, ...wakes); }
}
