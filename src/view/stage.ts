import * as T from "three";
import { AirWake } from "../airWake";
import { Atmosphere } from "../atmosphere";
import type { BloodSpill } from "../blood";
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
import { TreeField } from "../trees";
import { createGround, groundY } from "../world";
import type { ReturnSite } from "../worldSeed";

// The ponds bring large textures, so they load beside everything else.
const pondAssets = import("../ponds");
type PondModule = Awaited<typeof pondAssets>;

export interface Country {
  seed: number;
  // The first oak and the ponds stand where the seed puts them, not where an
  // old capture had them.
  varied: boolean;
  watered: boolean;
  grass: boolean;
  // Short grass of standing blades, still under review.
  lawn: boolean;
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
  // Seconds of drawing. Dust, grass and ripples go by this clock. It never
  // steps back, as the game's own can after a wrong guess.
  clock = 0;
  shake = 0;
  flash = 0;
  private pondModule?: PondModule;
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
    const { scene, camera } = this;
    this.syncLights = addWorldLighting(scene);
    this.ground = createGround(scene, seed, fairyLight.value.position, this.liftOpening, this.clothClearing);
    const { sampleSurface, material, turf } = this.ground;
    this.trees = new TreeField(scene, groundY);
    this.ground.update(0, 0);
    this.footprints = new Footprints(sampleSurface, this.liftOpening, material, turf);
    scene.add(this.footprints.mesh);
    this.shadows = new FigureShadows(scene, this.trees.slots);
    this.atmosphere = new Atmosphere(scene, this.shadows);
    this.resolve = new SplatResolve(this.renderer, new T.Object3D(), this.atmosphere);
    this.impacts = new ImpactPrograms(this.resolve, scene, camera);
    // Read the camera's horizontal right axis during orbit and lock-on transitions.
    this.sound = new GameSound(this.ears, () => Math.atan2(-camera.matrixWorld.elements[2], camera.matrixWorld.elements[0]), sampleSurface);
  }
  async load() { this.pondModule = await pondAssets; }

  // Lay out a country, or the one that is there with its trees whole again.
  // A dawn return keeps the patch around the fallen sword as it was.
  plant(next: Country, clearing?: ReturnSite) {
    const { scene, ground, trees, shadows } = this, { seed, varied, watered, grass, lawn } = next, now = this.country;
    const same = !!now && !now.cleared && !clearing && now.seed === seed && now.varied === varied && now.watered === watered && now.grass === grass && now.lawn === lawn;
    this.country = { ...next, cleared: !!clearing };
    if (!same) {
      document.getElementById("game")!.dataset.seed = String(seed);
      ground.setSeed(seed, clearing?.area);
      if (this.ponds) { this.ponds.mesh.removeFromParent(); this.ponds.dispose(); }
      this.ponds = watered ? new this.pondModule!.Ponds(seed, shadows, !varied, clearing) : undefined;
      this.sound.setPond(this.ponds ? this.pondModule!.pondFoley : undefined);
      if (this.ponds) scene.add(this.ponds.mesh);
      this.atmosphere.reset(seed);
      ground.setPonds(this.ponds?.layout.depth.bind(this.ponds.layout));
      trees.drySite = this.ponds?.layout.dryTree.bind(this.ponds.layout);
      if (clearing) this.meadow?.grid.reseed(seed, clearing.area);
      else {
        this.meadow?.dispose();
        this.meadow = grass ? new Meadow(ground, seed, shadows) : undefined;
        if (this.meadow) scene.add(this.meadow.root);
      }
      this.lawn?.dispose();
      this.lawn = lawn ? new Lawn(ground, seed, shadows) : undefined;
      if (this.lawn) scene.add(this.lawn.root);
      this.sound.setMeadow(!!this.meadow);
    }
    trees.reset(seed, varied);
    if (!clearing) this.footprints.reset();
  }

  // Bring the land around this spot into view.
  center(at: T.Vector3) {
    this.ground.update(at.x, at.z);
    this.trees.update(at);
  }
  shakeBy(strength: number) { this.shake = Math.max(this.shake, strength); }

  syncLighting() {
    this.syncLights();
    if (this.lastVignette === dayNight.vignetteOpacity) return;
    this.lastVignette = dayNight.vignetteOpacity;
    this.vignette.style.opacity = String(this.lastVignette);
  }

  // Returns how much standing grass was in the way.
  press(at: T.Vector3, vx: number, vz: number, radius: number, weight: number) {
    if (this.lawn?.root.visible) this.lawn.grid.press(at, vx, vz, radius, weight, this.clock);
    return this.meadow?.root.visible ? this.meadow.grid.press(at, vx, vz, radius, weight, this.clock) : 0;
  }
  // Blood reaches the ground. True when that is under water. Undefined where
  // the land takes no notice.
  get bleed(): BloodSpill["waterContact"] {
    const { ponds, lawn } = this;
    if (!lawn) return ponds?.bleed;
    return (p, radius, deposit, pigment) => {
      if (ponds?.bleed(p, radius, deposit, pigment)) return true;
      if (lawn.root.visible) lawn.grid.bleed(p, radius, deposit, this.clock, pigment);
      return false;
    };
  }
  // A boss puts its weight on the ground. True when that is under water.
  bossFootfall(dirt: GroundDirt, point: T.Vector3, kind: PawContact, yaw: number, pace: number) {
    dirt.pawContact(point, kind, yaw, pace);
    const force = kind === "land" ? 1.55 : kind === "push" ? 1.1 : .56 + .25 * Math.min(1, pace / 6);
    const wet = !!this.ponds?.impact(point, force, kind === "land" ? .88 : .5, Math.sin(yaw), Math.cos(yaw));
    if (wet) this.sound.splash(point, force);
    this.press(point, -Math.sin(yaw) * pace, -Math.cos(yaw) * pace, kind === "land" ? 1.5 : .85, 1.18);
    return wet;
  }

  // ---- The size of the picture
  private renderScale = 1;
  private sampled = 0;
  private samples = 0;
  // Trade sharpness for speed when the frames come late, and take it back.
  adapt(elapsed: number) {
    if (elapsed >= 2) return;
    this.sampled += elapsed;
    this.samples++;
    if (this.sampled < 2) return;
    const average = this.sampled / this.samples;
    const next = average > .032 ? Math.max(.58, this.renderScale - .1) : average < .019 ? Math.min(1, this.renderScale + .05) : this.renderScale;
    this.sampled = this.samples = 0;
    if (next === this.renderScale) return;
    this.renderScale = next;
    this.resize();
  }
  // True when the shape of the picture has changed, and not only its size.
  resize() {
    const { canvas, camera, renderer } = this, w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(this.renderScale * Math.min(devicePixelRatio, 1.4, Math.sqrt(1100000 / (w * h))));
    renderer.setSize(w, h, false);
    const changed = camera.aspect !== w / h;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    return changed;
  }

  render(...wakes: Pick<AirWake, "visible" | "scene" | "material">[]) { this.resolve.render(this.scene, this.camera, ...wakes); }
}
