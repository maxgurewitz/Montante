import { sightOf } from "../brow";
import * as T from "three";
import { dayNight } from "../dayNight";
import { turfCover } from "../soil";
import { groundY } from "../world";
import { snowLies, snowTop, springAt, year } from "../season";
import { treeSpacing } from "../trunk";
import type { BloodPigment } from "../enemyWounds";
import type { Stage } from "../view/stage";
import type { ReturnSite } from "../worldSeed";
import { Animals, type Spot, type Walker } from "./animals";
import { Batch } from "./batch";
import { Creatures } from "./creatures";
import { Gore } from "./gore";
import { cutLasts, makeLooks, paintRock, rimMaterial, sharedUniforms } from "./looks";
import { acornModel, bladesModel, capModel, fernModel, padModel, rootsModel, stoneModel } from "./models";
import { cellSpan, inStone, placesIn, sorts, stoneTop, tuft, width, type Land, type Places, type Sort } from "./places";
import { type Load, Treads } from "./treads";
import { rimModel } from "./rim";
import { stoneSunk } from "./room";
import { heightOver } from "./sweep";

// The small things of the land, and the animals among them: reeds, lilies and
// stones by the ponds, roots and ferns under the oaks, and what lives there.
// All of it is for the eye. The rules know nothing of it.
const { hypot, floor } = Math;
// How far away anything small is drawn. The reeds are the tallest of it, and come up
// from behind the edge of the land.
const reach = () => Math.max(27, sightOf(1.7, 27));
// These bend under a boot, and a sword goes through them.
const living = { blades: true, ferns: true, pads: true } as const;
const isLiving = (sort: Sort): sort is keyof typeof living => sort in living;
const still = ["spot", "kind"] as const, moving = [...still, "track", "cut"] as const, step = 4 * moving.length;
type Cell = { i: number; j: number; seen: boolean; parts: Record<Sort, Float32Array> };
// How far from its root a plant has to stay clear of a stone.
const roomOf = (sort: Sort, size: number, kind: number) => sort === "pads" ? .9 * size : sort === "blades" ? kind < tuft ? .12 : .04 : sort === "ferns" ? .08 : 0;
export type Foot = Readonly<Spot>;

export class Wilds {
  readonly root = new T.Group();
  readonly animals: Animals;
  private readonly gore = new Gore();
  private readonly treads;
  private readonly soles = new WeakMap<object, Load>();
  private readonly uniforms;
  private readonly looks;
  private readonly batches: Record<Sort, Batch>;
  private readonly creatures: Creatures;
  private readonly casts = new T.Group();
  private readonly mirror: T.Mesh;
  private readonly cells = new Map<string, Cell>();
  private readonly stale = new Set<Sort>(sorts);
  private readonly land: Land;
  private readonly rims;
  private readonly view = new T.Frustum();
  private readonly projection = new T.Matrix4();
  private readonly box = new T.Box3();
  private readonly last = new WeakMap<Foot, { x: number; z: number; pace: number }>();
  private readonly lifts = new WeakMap<Foot, { given: number; base: number; high: number }>();

  constructor(private readonly stage: Stage) {
    const { ground, shadows, scene, renderer } = stage;
    this.treads = new Treads(stage.snow.map);
    this.uniforms = sharedUniforms(shadows, ground, this.gore, this.treads);
    stage.footprints.trod = (boot, x, z, yaw, right, load, soil) => this.tread(boot, x, z, yaw, right ? 1 : -1, .55 + .45 * load, soil);
    const { uniforms } = this, made = this.looks = makeLooks(uniforms);
    paintRock(renderer);
    this.batches = {
      blades: new Batch(bladesModel(), moving, 400), ferns: new Batch(fernModel(), moving), pads: new Batch(padModel(), moving, 128),
      stones: new Batch(stoneModel(3), still), pebbles: new Batch(stoneModel(1), still, 256), roots: new Batch(rootsModel(), still, 8), caps: new Batch(capModel(), still), acorns: new Batch(acornModel(), still, 128),
    };
    this.root.name = "Small things of the land";
    for (const sort of sorts) {
      const mesh = new T.Mesh(this.batches[sort].geometry, isLiving(sort) ? made[sort] : made.solids);
      mesh.name = sort;
      mesh.frustumCulled = false;
      this.root.add(mesh);
    }
    // Only what is large enough to be seen throws a shadow.
    for (const [sort, look] of [["blades", made.bladesShadow], ["stones", made.solidsShadow]] as const) {
      const mesh = new T.Mesh(this.batches[sort].geometry, look);
      mesh.frustumCulled = false;
      this.casts.add(mesh);
    }
    shadows.others.add(this.casts);
    this.mirror = new T.Mesh(this.batches.blades.geometry, made.bladesMirror);
    this.mirror.frustumCulled = false;
    // One mesh for each of the four shores that a pond can have.
    const look = rimMaterial(uniforms);
    this.rims = { look, models: new Map<number, T.BufferGeometry>(), meshes: Array.from({ length: 25 }, () => {
      const mesh = new T.Mesh(undefined, look);
      mesh.renderOrder = -5; mesh.matrixAutoUpdate = false; mesh.visible = false; mesh.name = "Wet rim";
      this.root.add(mesh);
      return mesh;
    }) };
    this.creatures = new Creatures(uniforms);
    this.root.add(this.creatures.root);
    const deep = (x: number, z: number) => stage.ponds?.layout.depth(x, z) ?? -99;
    const soil = new T.Vector4(), stand = new T.Vector3();
    const turf = (x: number, z: number) => { ground.cover.sample(x, z, soil); ground.samplePatches(x, z, soil, stand); return turfCover(soil, stand); };
    stage.sound.onStone = this.stone;
    this.land = { get seed() { return stage.seed; }, depth: deep, turf, oaks: (x, z, span) => this.oaksIn(x, z, span) };
    this.animals = new Animals({
      depth: deep, iced: (x, z) => !!stage.ponds?.frozen(x, z),
      ground: (x, z) => Math.max(0, snowTop(x, z), this.height(x, z)),
      flower: (x, z, far) => this.flower(x, z, far), thicket: (x, z, far) => this.thicket(x, z, far),
      splash: (x, z, force) => { const at = this.mark.set(x, 0, z); if (stage.ponds?.impact(at, force, .13)) stage.sound.splash(at, force); },
      wings: (x, z, many) => stage.sound.wings({ x, z }, many),
    });
    scene.add(this.root);
    this.settle();
  }
  private readonly mark = new T.Vector3();
  private *oaksIn(x: number, z: number, span: number) {
    const { trees } = this.stage, near = (n: number, by: number) => Math.round(n / treeSpacing) + by;
    // An oak can stand most of a cell of its own grid away from the middle of it.
    for (let row = near(z, -1); row <= near(z + span, 1); row++) for (let column = near(x, -1); column <= near(x + span, 1); column++) {
      const oak = trees.oakAt(column, row);
      if (oak.x >= x && oak.x < x + span && oak.z >= z && oak.z < z + span) yield oak;
    }
  }

  // Another land lies here now. What grew around a fallen sword stays as it is,
  // but no stone may hide the sword or stand in the way to it.
  settle(clearing?: ReturnSite) {
    this.kept = clearing && { ...clearing, parts: this.keep(clearing) };
    this.gore.clear();
    this.treads.clear();
    this.cells.clear();
    this.laid.clear();
    for (const sort of sorts) this.stale.add(sort);
    this.animals.leave();
    const { ponds } = this.stage;
    if (ponds) ponds.mirrors.also.add(this.mirror);
    for (const mesh of this.rims.meshes) mesh.visible = false;
  }
  private kept?: ReturnSite & { parts: Map<string, Partial<Cell["parts"]>> };
  private keep({ area }: ReturnSite) {
    const kept = new Map<string, Partial<Cell["parts"]>>();
    for (const { i, j, parts } of this.near(area.x, area.z, area.radius)) {
      const some: Partial<Cell["parts"]> = {};
      for (const sort of sorts) {
        // The oaks and the ponds are others now.
        if (sort === "roots" || sort === "pads") continue;
        const all = parts[sort], size = isLiving(sort) ? step : width;
        some[sort] = all.filter((_, n) => {
          const k = n - n % size, x = all[k], z = all[k + 1];
          return area.contains(x, z) && !(sort === "stones" && hypot(x - area.x, z - area.z) < all[k + 2] + 1.1) && !(sort === "blades" && all[k + 4] < tuft);
        });
      }
      kept.set(i + "," + j, some);
    }
    return kept;
  }
  show(on: boolean) {
    this.root.visible = this.casts.visible = this.mirror.visible = on;
    if (!on) this.animals.leave();
    const { ground: { cover }, lawn, meadow } = this.stage, stone = on ? this.stoneAt : undefined;
    if (cover.stone === stone) return;
    cover.stone = stone;
    lawn?.grid.relay();
    meadow?.grid.relay();
  }

  // What stands where follows from the seed, but takes a moment to work out.
  private readonly laid = new Map<string, Places>();
  private lay(i: number, j: number) {
    const key = i + "," + j;
    let places = this.laid.get(key);
    if (!places) {
      if (this.laid.size > 900) this.laid.clear();
      this.laid.set(key, places = placesIn(this.land, i, j));
      const { kept } = this;
      if (kept) for (const sort of sorts) {
        const all = places[sort], old = isLiving(sort) ? undefined : kept.parts.get(key)?.[sort], solid = sort === "stones";
        places[sort] = all.filter((_, n) => {
          const k = n - n % width, x = all[k], z = all[k + 1];
          return hypot(x - kept.area.x, z - kept.area.z) > kept.area.radius + (solid ? all[k + 2] : 0) && !(solid && kept.blocks(x, z));
        }).concat(old ? Array.from(old) : []);
      }
    }
    return places;
  }
  // Also asked by both grasses, which leave the stones free.
  private readonly stoneAt = (x: number, z: number, margin = .09) => {
    const far = 1.2;
    for (let j = floor((z - far) / cellSpan); j <= floor((z + far) / cellSpan); j++) for (let i = floor((x - far) / cellSpan); i <= floor((x + far) / cellSpan); i++)
      if (inStone(this.lay(i, j).stones, x, z, margin)) return true;
    return false;
  };
  private grow(i: number, j: number) {
    const places = this.lay(i, j), parts = {} as Cell["parts"];
    for (const sort of sorts) {
      // Nothing grows out of a stone.
      const all = places[sort], list = sort === "stones" || sort === "roots" ? all : all.filter((_, n) => { const k = n - n % width; return !this.stoneAt(all[k], all[k + 1], roomOf(sort, all[k + 2], all[k + 4])); });
      if (!isLiving(sort)) { parts[sort] = Float32Array.from(list); continue; }
      const old = this.kept?.parts.get(i + "," + j)?.[sort], many = list.length / width * step;
      const filled = parts[sort] = new Float32Array(many + (old?.length ?? 0));
      if (old) filled.set(old, many);
      for (let k = 0; k < list.length / width; k++) filled.set(list.slice(k * width, (k + 1) * width), k * step);
    }
    const cell: Cell = { i, j, seen: false, parts };
    this.cells.set(i + "," + j, cell);
    return cell;
  }
  private stream(x: number, z: number, camera: T.PerspectiveCamera) {
    const cx = floor(x / cellSpan), cz = floor(z / cellSpan), sight = reach(), ring = Math.ceil(sight / cellSpan);
    camera.updateMatrixWorld();
    this.view.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const [key, { i, j }] of this.cells) if (Math.max(Math.abs(i - cx), Math.abs(j - cz)) > ring + 1) { this.cells.delete(key); for (const sort of sorts) this.stale.add(sort); }
    // A few cells in each picture, but at once whatever is close or in the first one.
    let left = this.cells.size ? 2 : Infinity;
    for (let far = 0; far <= ring; far++) for (let j = cz - far; j <= cz + far; j++) for (let i = cx - far; i <= cx + far; i++) {
      if (Math.max(Math.abs(i - cx), Math.abs(j - cz)) !== far) continue;
      let cell = this.cells.get(i + "," + j);
      if (!cell) {
        if (far > 1 && left <= 0) continue;
        cell = this.grow(i, j);
        left--;
      }
      const dx = Math.max(0, Math.abs((i + .5) * cellSpan - x) - cellSpan / 2), dz = Math.max(0, Math.abs((j + .5) * cellSpan - z) - cellSpan / 2);
      this.box.min.set(i * cellSpan - 2, groundY, j * cellSpan - 2);
      this.box.max.set((i + 1) * cellSpan + 2, 1.5, (j + 1) * cellSpan + 2);
      const seen = hypot(dx, dz) < sight && this.view.intersectsBox(this.box);
      if (seen === cell.seen) continue;
      cell.seen = seen;
      for (const sort of sorts) if (cell.parts[sort].length) this.stale.add(sort);
    }
    for (const sort of this.stale) {
      const parts: Float32Array[] = [];
      for (const cell of this.cells.values()) if (cell.seen && cell.parts[sort].length) parts.push(cell.parts[sort]);
      this.batches[sort].fill(parts);
    }
    this.stale.clear();
  }
  private layRims(x: number, z: number) {
    const { ponds } = this.stage, { meshes, models } = this.rims;
    let k = 0;
    if (ponds) {
      const { layout } = ponds, cx = layout.column(x), cz = layout.row(z);
      for (let i = cx - 2; i <= cx + 2; i++) for (let j = cz - 2; j <= cz + 2; j++) {
        const site = layout.site(i, j);
        if (hypot(site.x - x, site.z - z) > reach() + site.rx) continue;
        const mesh = meshes[k++];
        let model = models.get(site.chart);
        if (!model) models.set(site.chart, model = rimModel(layout, site));
        mesh.geometry = model;
        mesh.matrix.makeRotationY(site.yaw).scale(this.mark.set(site.rx, 1, site.rz)).setPosition(site.x, 0, site.z);
        mesh.matrixWorldNeedsUpdate = true;
        mesh.visible = true;
      }
    }
    for (; k < meshes.length; k++) meshes[k].visible = false;
  }

  private *near(x: number, z: number, far: number) {
    for (let j = floor((z - far) / cellSpan); j <= floor((z + far) / cellSpan); j++) for (let i = floor((x - far) / cellSpan); i <= floor((x + far) / cellSpan); i++) {
      const cell = this.cells.get(i + "," + j);
      if (cell) yield cell;
    }
  }
  private touch(cell: Cell, sort: Sort) { if (cell.seen) this.stale.add(sort); }

  // Bend what stands under a foot, away from it and along with its movement.
  press(at: { x: number; z: number }, vx: number, vz: number, radius: number, weight: number, now: number) {
    if (!this.root.visible) return;
    const speed = hypot(vx, vz), drift = Math.min(.7, .19 * speed) / Math.max(.01, speed);
    for (const cell of this.near(at.x, at.z, radius)) for (const sort of ["blades", "ferns", "pads"] as const) {
      const all = cell.parts[sort];
      for (let k = 0; k < all.length; k += step) {
        const dx = all[k] - at.x, dz = all[k + 1] - at.z, d = hypot(dx, dz);
        if (d >= radius) continue;
        const amount = Math.min(.95, weight * (1 - T.MathUtils.smoothstep(d / radius, .15, 1))), since = now - all[k + 10], was = hypot(all[k + 8], all[k + 9]);
        const stands = was * (1 - T.MathUtils.smoothstep(since, .5, 2.4 + 4.5 * was));
        // A lighter touch does not pull anything up again.
        if (amount <= stands + .01) continue;
        const x = dx / Math.max(.005, d) + vx * drift, z = dz / Math.max(.005, d) + vz * drift, scale = amount / Math.max(.001, hypot(x, z));
        all[k + 8] = x * scale; all[k + 9] = z * scale; all[k + 10] = now; all[k + 11] = Math.min(1, stands / amount);
        this.touch(cell, sort);
      }
    }
  }
  // Part them along a sword that lies or stands there.
  bedBlade(grip: T.Vector3, tip: T.Vector3, weight: number, now: number) {
    for (let i = 0; i <= 6; i++) this.press(this.mark.lerpVectors(grip, tip, i / 6), 0, 0, .42, .9 * weight, now);
  }
  // A blade sweeps from one line to the next. Returns how many plants it went through.
  cut(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, now: number) {
    if (!this.root.visible || Math.min(a.y, b.y, c.y, d.y) > 1.5) return 0;
    const x0 = Math.min(a.x, b.x, c.x, d.x) - .1, x1 = Math.max(a.x, b.x, c.x, d.x) + .1, z0 = Math.min(a.z, b.z, c.z, d.z) - .1, z1 = Math.max(a.z, b.z, c.z, d.z) + .1;
    const tx = d.x - b.x, tz = d.z - b.z, run = Math.max(.01, hypot(tx, tz));
    let many = 0;
    for (const cell of this.near((x0 + x1) / 2, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0) / 2)) for (const sort of ["blades", "pads"] as const) {
      const all = cell.parts[sort];
      for (let k = 0; k < all.length; k += step) {
        const x = all[k], z = all[k + 1];
        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        const high = heightOver(a, b, c, d, x, z);
        if (high === undefined) continue;
        const size = all[k + 2], at = Math.max(.10, (high - groundY) / size), before = all[k + 12] || 9;
        if (sort === "pads" ? high > .22 || before < 9 : at > .98 || at > before - .04) continue;
        // One cut has to end before the next takes more, or what flies would vanish.
        if (before < 9 && now - all[k + 13] < cutLasts / 2) continue;
        all[k + 12] = sort === "pads" ? .5 : at; all[k + 13] = now; all[k + 14] = 2.6 * tx / run; all[k + 15] = 2.6 * tz / run;
        this.touch(cell, sort);
        many++;
      }
    }
    if (many) this.animals.startle((x0 + x1) / 2, (z0 + z1) / 2, 2.6);
    return many;
  }
  // Blood comes down here. True when a stone has caught it, so that none of it
  // reaches the ground. `speed` is that of a flying drop.
  bleed(p: T.Vector3, radius: number, deposit: number, pigment?: BloodPigment, speed?: T.Vector3) {
    if (!this.root.visible) return false;
    const { clock } = this.stage;
    let { x, z } = p, caught = this.height(x, z) > .02;
    // A drop on its way here may have met the side of a stone before.
    if (speed && speed.y < -.2) for (const high of [.32, .24, .16, .08]) {
      const back = high / -speed.y, bx = p.x - speed.x * back, bz = p.z - speed.z * back;
      if (this.height(bx, bz) < high) continue;
      x = bx; z = bz; caught = true;
      break;
    }
    const pace = speed ? hypot(speed.x, speed.z) : 0, pool = deposit > 0;
    if (pool) this.gore.add(x, z, .05 + .50 * Math.sqrt(deposit), .62, pigment, clock);
    else {
      // It bursts where it hits, and throws small specks ahead.
      const yaw = speed ? Math.atan2(speed.x, speed.z) : 6.28 * Math.random();
      this.gore.add(x, z, .014 + 1.5 * radius, .92, pigment, clock, 1 + .18 * pace, yaw);
      for (let k = 0; k < 4; k++) {
        const a = yaw + 2.6 * (Math.random() - .5), far = (.03 + .17 * Math.random() ** 1.6) * (1 + .15 * pace);
        this.gore.add(x + far * Math.sin(a), z + far * Math.cos(a), .009 + .016 * Math.random(), .95, pigment, clock, 1 + Math.random(), a);
      }
    }
    return caught;
  }
  // The fan of fine drops that a cut throws over all that stands in its way.
  spatter(p: T.Vector3, travel: T.Vector3, lethal: boolean, pigment?: BloodPigment) {
    if (!this.root.visible) return;
    const reach = lethal ? 2.15 : 1.38, yaw = Math.atan2(travel.x, travel.z);
    for (let k = lethal ? 60 : 32; k > 0; k--) {
      const far = reach * Math.random() ** .8, a = yaw + 1.1 * (Math.random() - .5) * (Math.random() + .3), size = .012 + .045 * Math.random() ** 3;
      this.gore.add(p.x + far * Math.sin(a), p.z + far * Math.cos(a), size, .65 + .35 * Math.random(), pigment, this.stage.clock, 1 + 1.3 * Math.random(), a);
    }
  }
  fadeBlood(amount: number) { this.gore.fade(amount); }
  startle(at: { x: number; z: number }, far: number) { if (this.root.visible) this.animals.startle(at.x, at.z, far); }

  private readonly sunk = (x: number, z: number, radius: number) => stoneSunk(this.stage.ground, x, z, radius);
  // What a foot or the dust finds here.
  readonly stone = (x: number, z: number) => ({ high: this.root.visible ? this.height(x, z) : 0, snowy: snowLies(x, z) });
  private height(x: number, z: number) {
    let top = 0;
    for (const { parts } of this.near(x, z, 1)) top = Math.max(top, stoneTop(parts.stones, x, z, this.sunk));
    return top;
  }
  // A foot comes down. It picks up what the soil gives, and leaves some of that
  // on the next stone or root. Something always stays there, if only dust.
  tread(sole: object, x: number, z: number, yaw: number, foot: 1 | -1 | 2, weight: number, soil: Readonly<{ dirt: number; rock: number; grass: number; damp: number }>) {
    if (!this.root.visible) return;
    const load = this.soles.get(sole) ?? { wet: 0, soil: .5 }, { dirt, grass, damp } = soil, { wet } = dayNight.uniform.value, cold = snowLies(x, z);
    this.soles.set(sole, load);
    if (this.hard(x, z)) {
      if (!cold) this.treads.add(x, z, yaw, foot, { wet: Math.max(load.wet, wet), soil: Math.max(.55, load.soil) }, weight, this.stage.clock);
      load.wet *= .80; load.soil *= .86;
      return;
    }
    if (cold) { load.wet = .6; load.soil = 0; return; }
    // Bare earth sticks, damp earth the most. Grass wipes it off again, and
    // wets the soles with the dew of spring.
    load.soil = T.MathUtils.lerp(load.soil, Math.min(1, .8 * dirt + .5 * damp), .25 + .5 * Math.max(dirt, damp, .5 * grass));
    load.wet = Math.max(.82 * load.wet, wet, .6 * damp, .5 * grass * springAt(x, z));
  }
  // It was in the water, which also washes it.
  soak(sole: object) { this.soles.set(sole, { wet: 1, soil: .1 }); }
  // Is there a stone here, or the root of an oak?
  private hard(x: number, z: number) {
    for (const { parts: { stones, pebbles, roots } } of this.near(x, z, 4)) {
      if (inStone(stones, x, z, .16) || inStone(pebbles, x, z, .16)) return true;
      for (let k = 0; k < roots.length; k += width) if (hypot(roots[k] - x, roots[k + 1] - z) < 3.4 * roots[k + 2]) return true;
    }
    return false;
  }
  // How high a stone lifts this one at the moment.
  liftOf(foot: Foot) { return this.lifts.get(foot)?.high ?? 0; }
  // Whoever stands on a stone is drawn on top of it.
  private raise(foot: Foot & { y: number }, dt: number) {
    let lift = this.lifts.get(foot);
    if (!lift) this.lifts.set(foot, lift = { given: NaN, base: 0, high: 0 });
    // A stopped game does not set them down again before each picture.
    const base = foot.y === lift.given ? lift.base : foot.y;
    lift.high = T.MathUtils.damp(lift.high, base < .5 ? this.height(foot.x, foot.z) : 0, 13, dt);
    if (lift.high < .002) lift.high = 0;
    foot.y = lift.given = base + lift.high;
    lift.base = base;
  }

  private flower(x: number, z: number, far: number): Spot | undefined {
    const { lawn } = this.stage, tiles = lawn ? [...lawn.grid.tiles.values()] : [];
    if (!tiles.length || springAt(x, z) < .5) return undefined;
    for (let i = 0; i < 40; i++) {
      const tile = tiles[floor(Math.random() * tiles.length)], k = floor(Math.random() * tile.count);
      if (!tile.count || hypot(tile.x * 4 + 2 - x, tile.z * 4 + 2 - z) > far + 3) continue;
      const { plant, bloom, track } = tile, px = plant.getX(k), pz = plant.getY(k);
      if (bloom.getW(k) > 0 && !track.getW(k) && hypot(px - x, pz - z) < far) return { x: px, y: .82 * plant.getZ(k), z: pz };
    }
    return undefined;
  }
  private thicket(x: number, z: number, far: number): Spot | undefined {
    const tiles = this.stage.meadow?.grid.tiles ?? [];
    for (let i = 0; i < 24 && tiles.length; i++) {
      const { geometry, plant, track } = tiles[floor(Math.random() * tiles.length)], k = floor(Math.random() * geometry.instanceCount);
      if (!geometry.instanceCount) continue;
      const px = plant.getX(k), pz = plant.getY(k);
      if (plant.getZ(k) > .95 && track.getW(k) > .9 && hypot(px - x, pz - z) < far) return { x: px, y: 0, z: pz };
    }
    return undefined;
  }

  // `feet` are the places of all who walk here, the player's own first. They
  // are raised a little where there are stones below them.
  update(dt: number, clock: number, camera: T.PerspectiveCamera, feet: readonly (Foot & { y: number })[], foes: readonly Foot[]) {
    if (!this.root.visible) return;
    const [at] = feet, light = dayNight.uniform.value;
    this.uniforms.time.value = clock;
    this.stream(at.x, at.z, camera);
    this.gore.update(this.stage.renderer, at.x, at.z);
    this.layRims(at.x, at.z);
    const walkers: Walker[] = [];
    for (const foot of new Set([...feet, ...foes])) {
      const last = this.last.get(foot) ?? { x: foot.x, z: foot.z, pace: 0 };
      // A jump of many metres is no walk.
      if (dt) { const run = hypot(foot.x - last.x, foot.z - last.z) / dt; last.pace = T.MathUtils.damp(last.pace, run > 40 ? 0 : run, 14, dt); }
      last.x = foot.x; last.z = foot.z;
      this.last.set(foot, last);
      walkers.push({ x: foot.x, z: foot.z, speed: last.pace });
    }
    for (const foot of feet) this.raise(foot, dt);
    const { animals } = this, { look } = year, cold = snowLies(at.x, at.z), { hour } = dayNight;
    const fight = foes.some(({ x, z }) => hypot(x - at.x, z - at.z) < 14);
    animals.update(Math.min(dt, .1), walkers[0], walkers, { spring: springAt(at.x, at.z), autumn: look.value.y, winter: cold, hour, foul: light.rain > .1 || light.gale > .4, rain: light.rain > .1 }, fight);
    // Warm nights belong to the fireflies.
    const night = 1 - T.MathUtils.smoothstep(light.solar.y, -.22, .02), summer = cold || light.rain > .1 ? 0 : Math.max(0, 1 - 1.6 * look.value.x - 2 * look.value.y);
    this.fright = T.MathUtils.damp(this.fright, Number(animals.alarmed), 1.4, dt);
    this.creatures.show(animals, groundY, at, night * summer, this.fright > .99 ? 1 : this.fright);
    this.mirror.visible = this.batches.blades.count > 0;
    this.uniforms.surface.value = this.stage.ponds?.heightOf(at.x, at.z) ?? 0;
  }
  private fright = 0;

  // How much there is to draw.
  get tally() { return Object.fromEntries(sorts.map(sort => [sort, this.batches[sort].count])); }

  dispose() {
    this.root.removeFromParent();
    this.casts.removeFromParent();
    this.mirror.removeFromParent();
    this.gore.dispose();
    this.creatures.dispose();
    for (const sort of sorts) this.batches[sort].dispose();
    for (const model of this.rims.models.values()) model.dispose();
    this.rims.look.dispose();
    for (const look of Object.values(this.looks)) look.dispose();
  }
}
