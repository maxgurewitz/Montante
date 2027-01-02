import { trial } from "./looks";
import { giveShader, grassFallShader, letFall, risen, shortGive } from "./grassFall";
import * as T from "three";
import type { BloodPigment } from "./enemyWounds";
import { flowerColor, flowering, paintFlower, readFlower, type Flower } from "./blossoms";
import { cloudShader } from "./cloudLight";
import { dayNight, daylightShader } from "./dayNight";
import { browShader } from "./brow";
import { fairyLight, fairyLightShader } from "./fairyLight";
import { grassPigmentShader, springTurf } from "./groundSurface";
import { bakedBytes, canopySize, horizonShader } from "./lightingBake";
import { gustShader } from "./meadowRender";
import { canvasPressShader } from "./rewardCanvas";
import type { FigureShadows } from "./shadows";
import { lawnRange, meadowDensity, noise, turfCover } from "./soil";
import type { Clearing } from "./worldSeed";
import { seasonShader, springAt, winter, year, yearUniforms } from "./season";
import { groundY, type createGround } from "./world";

// The short grass, planted the way the tall stands are: tiles of rooted
// clumps that stream with the player, lean in the same gusts and fold under a
// boot. The ground beneath it is shaded to thatch, so the blades stand out.
type Land = Pick<ReturnType<typeof createGround>, "cover" | "samplePatches">;
const span = 4, rows = 22, cells = rows * rows, pitch = span / rows;
const near = 3, reach = Math.ceil(lawnRange.end / span), tallest = .50;
export { pitch as lawnPitch, tallest as lawnHeight };
const { clamp, lerp, smoothstep } = T.MathUtils;
const key = (i: number, j: number) => (i + 32768) * 65536 + j + 32768;
// What stood in each cell of a tile before the land changed, if anything.
type Kept = Map<number, { plant: number[]; site: number[] } | null>;

// Blades arch out from a shared crown. The vertex shader turns each ribbon
// towards the eye, so a clump is as full from above as it is from the side.
// Two of the blades can end in a flower, a small square that the shader cuts
// round. These come first, so that they are left out when nothing is in bloom.
const coreBlades = 4, blades = 7, heads = [0, 2], headIndices = 6 * heads.length;
function clump() {
  const ribbon: number[] = [], shape: number[] = [], index: number[] = [];
  for (let i = 0; i < blades; i++) {
    const angle = i * 2.39996, height = 1 - .09 * ((i * 3) % 5), arch = .20 + .10 * ((i * 2) % 4), crown = .018 + .034 * Math.sqrt(i / blades);
    const first = ribbon.length / 3;
    // Across, along, and whether the blade belongs to the outer ring.
    for (const [side, along] of [[-1, 0], [1, 0], [-.88, .5], [.88, .5], [0, 1]]) {
      ribbon.push(side, along, i < coreBlades ? 0 : 1);
      shape.push(angle, height, arch, crown);
    }
    index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3, first + 2, first + 3, first + 4);
  }
  const flowers: number[] = [];
  for (const i of heads) {
    const first = ribbon.length / 3, own = shape.slice(20 * i, 20 * i + 4);
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { ribbon.push(u, v, 2 + i); shape.push(...own); }
    flowers.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
  }
  index.unshift(...flowers);
  return { position: new T.Float32BufferAttribute(ribbon, 3), shape: new T.Float32BufferAttribute(shape, 4), index: new T.Uint16BufferAttribute(index, 1) };
}

// The same clumps in metres, as triangles, for the offline light bake. They
// stand in a full lawn: lush, a mix of tussock heights, in a mean breeze.
export function lawnPlants() {
  const { position, shape, index } = clump();
  return Array.from({ length: 12 }, (_, growth) => {
    const height = tallest * (.56 + .44 * (.25 + .5 * (growth % 4) / 3)) * (.72 + .28 * (growth + .5) / 12);
    const at = (i: number) => {
      const angle = shape.getX(i), out = new T.Vector3(Math.cos(angle), 0, Math.sin(angle)), h = position.getY(i), size = height * shape.getY(i) * .96;
      const curve = out.clone().multiplyScalar(1.15 * shape.getZ(i)).add(new T.Vector3(.32, 0, -.10)).multiplyScalar(h);
      const p = curve.clone().setY(Math.sqrt(Math.max(.03, 1 - Math.min(.97, curve.lengthSq())))).multiplyScalar(size * h);
      return p.addScaledVector(out, shape.getW(i)).addScaledVector(new T.Vector3(-out.z, 0, out.x), position.getX(i) * .0155);
    };
    return Array.from({ length: (index.count - headIndices) / 3 }, (_, t) => [0, 1, 2].map(c => at(index.getX(headIndices + 3 * t + c))));
  });
}

class LawnTile {
  readonly roots = new Int16Array(cells);
  readonly plant = new T.InstancedBufferAttribute(new Float32Array(4 * cells), 4);
  readonly track = new T.InstancedBufferAttribute(new Float32Array(4 * cells), 4).setUsage(T.DynamicDrawUsage);
  readonly fall = new T.InstancedBufferAttribute(new Float32Array(4 * cells), 4).setUsage(T.DynamicDrawUsage);
  // Vigour and family, how much taller it is in spring, and whether it is there
  // for spring alone.
  readonly site = new T.InstancedBufferAttribute(new Float32Array(4 * cells), 4);
  // How thickly its neighbours stand, for the baked light. Then the same in spring.
  readonly shelter = new T.InstancedBufferAttribute(new Uint8Array(4 * cells), 4, true);
  readonly thicket = new T.InstancedBufferAttribute(new Uint8Array(4 * cells), 4, true);
  readonly blood = new T.InstancedBufferAttribute(new Float32Array(4 * cells), 4).setUsage(T.DynamicDrawUsage);
  // The color of its flowers, and their size. None where that is zero.
  readonly bloom = new T.InstancedBufferAttribute(new Uint8Array(4 * cells), 4, true);
  readonly geometry = new T.InstancedBufferGeometry();
  mesh?: T.Mesh;
  // The clumps in the tile. Those of the present season can come first, so that
  // no work goes into the others: "snow" for winter, "guests" for the rest of the
  // year. `lasting` is how many are not left out.
  count = 0;
  order: "" | "snow" | "guests" = "";
  lasting = 0;

  constructor(model: ReturnType<typeof clump>, public x: number, public z: number) {
    const g = this.geometry;
    g.setAttribute("position", model.position);
    g.setAttribute("shape", model.shape);
    g.setIndex(model.index);
    g.setAttribute("plant", this.plant);
    g.setAttribute("track", this.track);
    g.setAttribute("fall", this.fall);
    g.setAttribute("site", this.site);
    g.setAttribute("blood", this.blood);
    g.setAttribute("shelter", this.shelter);
    g.setAttribute("thicket", this.thicket);
    g.setAttribute("bloom", this.bloom);
  }

  // Ragged at the border, so that the old patch cannot end in a circle.
  keep(area: Clearing) {
    const kept: Kept = new Map(), { plant, site } = this;
    for (let i = 0; i < cells; i++) {
      const k = this.roots[i];
      const px = k < 0 ? this.x * span + (i % rows + .5) * pitch : plant.getX(k), pz = k < 0 ? this.z * span + (Math.floor(i / rows) + .5) * pitch : plant.getY(k);
      if (Math.hypot(px - area.x, pz - area.z) > area.radius + 1.2 * noise(px * 1.4, pz * 1.4, 217)) continue;
      kept.set(i, k < 0 ? null : { plant: [px, pz, plant.getZ(k), plant.getW(k)], site: [site.getX(k), site.getY(k), 1, 0] });
    }
    return kept;
  }

  arrange(by: "snow" | "guests", snow?: SnowDepth) {
    this.order = by;
    const { plant, site, count } = this, order = Array.from({ length: count }, (_, k) => k);
    const out = order.map(k => !!site.getW(k) || by === "snow" && !shows(plant.getX(k), plant.getY(k), plant.getZ(k), plant.getW(k), snow!));
    this.lasting = out.filter(own => !own).length;
    order.sort((a, b) => Number(out[a]) - Number(out[b]));
    for (const { array, itemSize } of [plant, site, this.shelter, this.thicket, this.track, this.fall, this.blood, this.bloom]) {
      const was = array.slice(0, itemSize * count);
      order.forEach((from, to) => array.set(was.subarray(itemSize * from, itemSize * (from + 1)), itemSize * to));
    }
    const place = new Int16Array(count);
    order.forEach((from, to) => { place[from] = to; });
    this.roots.forEach((k, i) => { if (k >= 0) this.roots[i] = place[k]; });
    this.bloom.needsUpdate = this.thicket.needsUpdate = this.plant.needsUpdate = this.fall.needsUpdate = this.track.needsUpdate = this.site.needsUpdate = this.blood.needsUpdate = this.shelter.needsUpdate = true;
  }

  grow(x: number, z: number, seed: number, land: Land, stands: boolean, kept?: Kept, allYear = false) {
    this.x = x; this.z = z;
    let state = Math.imul(x, 73856093) ^ Math.imul(z, 19349663) ^ seed ^ 0x51ac3;
    const rand = () => ((state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296);
    const field = new T.Vector4(), stand = new T.Vector3();
    // How thickly either grass stands, every half metre and one step beyond
    // the border. It leaves the tall stands their room, and tells each clump
    // from which sides its neighbours shade it.
    const stride = 2 * span + 3, tall = new Float32Array(stride * stride), thick = new Float32Array(stride * stride), rich = allYear ? new Float32Array(stride * stride) : undefined;
    for (let j = 0; j < stride; j++) for (let i = 0; i < stride; i++) {
      const px = x * span + (i - 1) / 2, pz = z * span + (j - 1) / 2, c = j * stride + i;
      land.cover.sample(px, pz, field);
      land.samplePatches(px, pz, field, stand);
      tall[c] = stands ? meadowDensity(seed, field, stand, px, pz) : 0;
      thick[c] = Math.min(1, turfCover(field, stand) * (.38 + .62 * smoothstep(stand.x, .3, .72)) + tall[c]);
      if (!rich) continue;
      field.x += springTurf;
      rich[c] = Math.min(1, turfCover(field, stand) * lerp(.38 + .62 * smoothstep(stand.x, .3, .72), 1, .35) + tall[c]);
    }
    const mix = (values: Float32Array, c: number, u: number, v: number) =>
      lerp(lerp(values[c], values[c + 1], u), lerp(values[c + stride], values[c + stride + 1], u), v);
    let count = 0;
    this.roots.fill(-1);
    for (let i = 0; i < cells; i++) {
      let u = (i % rows + .05 + .9 * rand()) * pitch, v = (Math.floor(i / rows) + .05 + .9 * rand()) * pitch;
      const chance = rand(), growth = rand(), phase = rand() * Math.PI * 2, old = kept?.get(i);
      if (old === null) continue;
      if (old) { u = old.plant[0] - x * span; v = old.plant[1] - z * span; }
      const px = x * span + u, pz = z * span + v;
      // Wet feet drown it. The bank of a pond is bare.
      if (land.cover.pondDepth && land.cover.pondDepth(px, pz) > -.85) continue;
      if (land.cover.stone?.(px, pz)) continue;
      land.cover.sample(px, pz, field);
      land.samplePatches(px, pz, field, stand);
      const usual = turfCover(field, stand);
      if (allYear) field.x += springTurf;
      const cover = allYear ? turfCover(field, stand) : usual;
      if (!old && cover <= .02) continue;
      const a = clamp(Math.floor(2 * u), 0, 2 * span - 1), b = clamp(Math.floor(2 * v), 0, 2 * span - 1), c = (b + 1) * stride + a + 1, s = 2 * u - a, t = 2 * v - b;
      const shade = mix(tall, c, s, t);
      // Tussocks half a metre across, on ground that is lush or worn. A patch
      // thins out and shrinks at its edge instead of ending in a wall.
      const tussock = noise(px * 1.9, pz * 1.9, seed + 811), lush = smoothstep(stand.x, .3, .72);
      const lasts = !!old || chance < usual * (.38 + .62 * lush) * (1 - .8 * shade);
      // The guests of spring grow in and shrink away with it.
      if (!lasts && !(allYear && chance < cover * lerp(.38 + .62 * lush, 1, .35) * (1 - .8 * shade))) continue;
      const full = lerp(.42 + .58 * lush, 1, .225) * (.5 + .5 * cover), plain = (.42 + .58 * lush) * (.5 + .5 * usual);
      const height = tallest * (lasts ? plain : full) * (.56 + .44 * tussock) * (.72 + .28 * growth);
      this.roots[i] = count;
      if (old) this.plant.set(old.plant, 4 * count); else this.plant.setXYZW(count, px, pz, height, phase);
      this.track.setXYZW(count, 0, 0, 0, 0);
      this.fall.setXYZW(count, 0, 0, 0, 0);
      this.blood.setXYZW(count, 0, 0, 0, 0);
      this.shelter.setXYZW(count, mix(thick, c + 1, s, t), mix(thick, c + stride, s, t), mix(thick, c - 1, s, t), mix(thick, c - stride, s, t));
      if (rich) this.thicket.setXYZW(count, mix(rich, c + 1, s, t), mix(rich, c + stride, s, t), mix(rich, c - 1, s, t), mix(rich, c - stride, s, t));
      if (old) this.site.set(old.site, 4 * count); else this.site.setXYZW(count, stand.x, clamp(stand.y + .16 * (tussock - .5), 0, 1), lasts && allYear ? full / plain : 1, Number(!lasts));
      // Its phase picks, so that the grass itself stands as in every season.
      const pick = phase * 23.17 % 1, blooms = allYear && pick < .84 * flowering(seed, px, pz);
      paintFlower(this.bloom, count, blooms ? flowerColor(seed, px, pz, phase * 51.7 % 1, false, tint) : tint.setRGB(0, 0, 0), blooms ? .62 + .38 * growth : 0);
      count++;
    }
    this.bloom.needsUpdate = this.thicket.needsUpdate = true;
    this.count = count;
    this.order = "";
    this.geometry.instanceCount = count;
    this.plant.needsUpdate = this.fall.needsUpdate = this.track.needsUpdate = this.site.needsUpdate = this.blood.needsUpdate = this.shelter.needsUpdate = true;
  }
}

const tint = new T.Color();
type SnowDepth = (x: number, z: number) => number;
// Does any blade of this clump show in the middle of winter? Most lie flat then,
// and many end below the snow.
const shows = (x: number, z: number, height: number, phase: number, snow: SnowDepth) =>
  phase * 7.31 % 1 > .599 && .72 * 1.14 * height > .9 * snow(x, z);

export class LawnGrid {
  private snow?: SnowDepth;
  // How deep the snow is laid here in winter, where there is one.
  bury(snow?: SnowDepth) {
    this.snow = snow;
    for (const tile of this.tiles.values()) if (tile.order === "snow") tile.order = "";
  }
  readonly tiles = new Map<number, LawnTile>();
  private readonly spare: LawnTile[] = [];
  private readonly model = clump();
  private readonly box = new T.Box3();
  private kept?: Map<number, Kept>;
  // `stands` is false where no tall grass grows for it to make room for.
  constructor(private seed: number, private readonly land: Land, private readonly stands = true) {}

  // Prepare each tile, as it is laid out, for all that the year brings: flowers,
  // and the thicker grass of spring with its shade. Then no season has to grow
  // or work out anything when it comes.
  private allYear = false;
  wear(allYear: boolean) {
    if (allYear === this.allYear) return;
    this.allYear = allYear;
    for (const [name, tile] of this.tiles) this.retire(name, tile);
  }

  // Lay out every tile again, once something else has come to stand here.
  relay() { for (const [name, tile] of this.tiles) this.retire(name, tile); }

  // What was stripped of its flowers has new ones in a new spring.
  renew() {
    for (const { track, count } of this.tiles.values()) {
      for (let k = 0; k < count; k++) track.setW(k, 0);
      track.needsUpdate = true;
    }
  }

  // New land, except for one clearing. The tiles grow again when next needed.
  reseed(seed: number, area: Clearing) {
    this.seed = seed;
    this.kept = new Map();
    for (const [name, tile] of this.tiles) {
      if (this.distance(tile.x, tile.z, area.x, area.z) <= area.radius + 1.2) this.kept.set(name, tile.keep(area));
      this.retire(name, tile);
    }
  }
  private retire(name: number, tile: LawnTile) {
    this.tiles.delete(name);
    tile.count = tile.geometry.instanceCount = 0;
    if (tile.mesh) tile.mesh.visible = false;
    this.spare.push(tile);
  }

  private bounds(i: number, j: number, pad: number) {
    this.box.min.set(i * span - pad, groundY, j * span - pad);
    this.box.max.set((i + 1) * span + pad, groundY + .4, (j + 1) * span + pad);
    return this.box;
  }
  private distance(i: number, j: number, x: number, z: number) {
    return Math.hypot(Math.max(0, Math.abs((i + .5) * span - x) - span / 2), Math.max(0, Math.abs((j + .5) * span - z) - span / 2));
  }

  // Tiles close by stay behind the camera too, so their tracks survive a turn.
  stream(x: number, z: number, view?: T.Frustum) {
    const cx = Math.floor(x / span), cz = Math.floor(z / span);
    const wanted = (i: number, j: number) => Math.max(Math.abs(i - cx), Math.abs(j - cz)) <= near ||
      (!!view && this.distance(i, j, x, z) < lawnRange.end && view.intersectsBox(this.bounds(i, j, 3)));
    for (const [name, tile] of this.tiles) if (!wanted(tile.x, tile.z)) this.retire(name, tile);
    // As the view lifts over the brow of a hill, many come into sight at once.
    let few = dayNight.uniform.value.brow.w > 0 ? 3 : Infinity;
    for (let j = cz - reach; j <= cz + reach; j++) for (let i = cx - reach; i <= cx + reach; i++) {
      if (this.tiles.has(key(i, j)) || !wanted(i, j)) continue;
      if (Math.max(Math.abs(i - cx), Math.abs(j - cz)) > near && few-- <= 0) continue;
      const tile = this.spare.pop() ?? new LawnTile(this.model, i, j);
      tile.grow(i, j, this.seed, this.land, this.stands, this.kept?.get(key(i, j)), this.allYear);
      this.tiles.set(key(i, j), tile);
    }
  }

  draw(root: T.Group, material: T.Material, x: number, z: number, view: T.Frustum) {
    const settled = !winter.turn.value.w && !year.turn.value.w, spring = year.look.value.x;
    const by = !settled || spring ? "" : winter.cover.value > 0 ? this.snow ? "snow" : "" : this.allYear ? "guests" : "";
    // One tile in each picture is sorted, so that none of them takes long.
    let left = 1;
    for (const tile of this.tiles.values()) {
      if (by && tile.order !== by && left) { tile.arrange(by, this.snow); left--; }
      const { geometry } = tile, wanted = by && tile.order === by ? tile.lasting : tile.count, d = this.distance(tile.x, tile.z, x, z);
      const seen = wanted > 0 && d < lawnRange.end && view.intersectsBox(this.bounds(tile.x, tile.z, .4));
      if (tile.mesh) tile.mesh.visible = seen;
      if (!seen) continue;
      geometry.instanceCount = wanted;
      if (!tile.mesh) {
        tile.mesh = new T.Mesh(geometry, material);
        tile.mesh.frustumCulled = false;
        root.add(tile.mesh);
      }
      const green = 9 * (d < lawnRange.outer ? blades : coreBlades);
      if (this.allYear && spring > 0) geometry.setDrawRange(0, headIndices + green);
      else geometry.setDrawRange(headIndices, green);
    }
  }

  private within(at: T.Vector3, radius: number, visit: (tile: LawnTile, k: number, dx: number, dz: number, d2: number) => void) {
    for (let b = Math.floor((at.z - radius) / span); b <= Math.floor((at.z + radius) / span); b++)
      for (let a = Math.floor((at.x - radius) / span); a <= Math.floor((at.x + radius) / span); a++) {
        const tile = this.tiles.get(key(a, b));
        if (!tile?.count) continue;
        const u = at.x - a * span, v = at.z - b * span, { roots, plant } = tile;
        const low = (d: number) => Math.max(0, Math.floor((d - radius) / pitch)), high = (d: number) => Math.min(rows - 1, Math.floor((d + radius) / pitch));
        for (let j = low(v); j <= high(v); j++) for (let i = low(u); i <= high(u); i++) {
          const k = roots[j * rows + i];
          if (k < 0) continue;
          const dx = plant.getX(k) - at.x, dz = plant.getY(k) - at.z, d2 = dx * dx + dz * dz;
          if (d2 < radius * radius) visit(tile, k, dx, dz, d2);
        }
      }
  }

  // Fold the clumps under a foot away from it, and along with its movement. A
  // `shock` runs out over the ground from something heavy.
  press(at: T.Vector3, vx: number, vz: number, radius: number, weight: number, now: number, shock = 0) {
    const speed = Math.hypot(vx, vz), drift = Math.min(.7, .19 * speed) / Math.max(.01, speed);
    this.within(at, radius, ({ track, fall, plant }, k, dx, dz, d2) => {
      const amount = Math.min(.97, weight * (1 - smoothstep(d2 / (radius * radius), .1, 1)));
      // A lighter touch must not pull flattened blades upright.
      const was = Math.hypot(track.getX(k), track.getY(k)), flat = was * risen(was, now - track.getZ(k));
      if (amount <= flat) return;
      const away = 1 / Math.max(.005, Math.sqrt(d2)), x = dx * away + vx * drift, z = dz * away + vz * drift;
      const scale = amount / Math.max(.001, Math.hypot(x, z));
      letFall(track, fall, k, now, shortGive, shock, Math.sqrt(d2), plant.getW(k));
      track.setXYZ(k, x * scale, z * scale, now);
      track.needsUpdate = true;
    });
  }

  // Something heavy comes down and strips the flowers here. Says which they were.
  strip(at: T.Vector3, radius: number, stripped: Flower[]) {
    if (!this.allYear || springAt(at.x, at.z) < .5) return;
    this.within(at, radius, ({ track, plant, bloom }, k, _dx, _dz, d2) => {
      if (!bloom.getW(k) || track.getW(k) || plant.getW(k) * 9.7 % 1 < smoothstep(Math.sqrt(d2) / radius, .6, 1)) return;
      track.setW(k, 1);
      track.needsUpdate = true;
      stripped.push({ x: plant.getX(k), y: groundY + .8 * plant.getZ(k), z: plant.getY(k), color: readFlower(bloom, k, new T.Color()) });
    });
  }

  // Part the blades along a sword that lies or stands in them.
  private readonly along = new T.Vector3();
  bedBlade(grip: T.Vector3, tip: T.Vector3, weight: number, now: number) {
    for (let i = 0; i <= 6; i++) this.press(this.along.lerpVectors(grip, tip, i / 6), 0, 0, .42, .9 * weight, now);
  }

  // Blood reaches the ground here. A flying drop speckles the blades it falls
  // through. A drip adds its deposit to a pool, which soaks them from below.
  bleed(at: T.Vector3, radius: number, deposit: number, now: number, pigment: BloodPigment = "red") {
    const pool = deposit > 0, reach = pool ? Math.min(2.4, .16 + 1.15 * Math.sqrt(deposit)) : .13 + 4 * radius;
    this.within(at, reach, ({ blood }, k, _dx, _dz, d2) => {
      const near = 1 - smoothstep(Math.sqrt(d2) / reach, .25, 1);
      if (near < .02) return;
      if (pool) blood.setY(k, Math.min(1, blood.getY(k) + near * Math.min(.9, .95 * Math.sqrt(deposit))));
      else blood.setX(k, Math.min(1, blood.getX(k) + near * Math.min(.75, .18 + 11 * radius)));
      blood.setZ(k, now);
      blood.setW(k, Number(pigment === "teal"));
      blood.needsUpdate = true;
    });
  }
  dispose() { for (const tile of [...this.tiles.values(), ...this.spare]) tile.geometry.dispose(); }
}

function lawnMaterial(shadows: FigureShadows, hatch: T.Vector4, canvasClearing: T.Vector3, partnerCanvas: T.Vector4, canopyLight: T.Texture) {
  return new T.ShaderMaterial({
    defines: { OUTER_END: lawnRange.outer.toFixed(1), FADE: lawnRange.fade.toFixed(1), FIELD_END: lawnRange.end.toFixed(1), LAWN_HEIGHT: tallest.toFixed(3), CANOPY_MAX: (canopySize - 1).toFixed(1) },
    fog: true, side: T.DoubleSide,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), ...shadows.receiverUniforms,
      liftOpening: { value: hatch }, canvasClearing: { value: canvasClearing }, partnerCanvas: { value: partnerCanvas }, fairy: fairyLight, canopyLight: { value: canopyLight }, time: { value: 0 }, stainOpacity: { value: 1 }, ...yearUniforms, snowCover: winter.cover, seasonTurn: winter.turn, focus: { value: new T.Vector2() } },
    vertexShader: daylightShader + browShader + cloudShader + fairyLightShader + horizonShader + seasonShader + grassPigmentShader + gustShader + canvasPressShader + grassFallShader + /* glsl */`
    #include <fog_pars_vertex>
    uniform float time, shadowSpan, stainOpacity;
    uniform vec2 focus, shadowOrigin, shadowSlope;
    uniform sampler2D figureMask, canopyLight;
    uniform FairyLight fairy;
    attribute vec4 shape; // angle, relative height, arch, distance from the crown
    attribute vec4 plant; // world x,z, height, phase
    attribute vec4 track; // horizontal bend, contact time, flowers gone
    attribute vec4 bloom; // color of the flowers, size
    attribute vec4 shelter; // neighbouring grass toward +X, +Z, -X, -Z
    attribute vec4 thicket; // the same in spring
    attribute vec4 site;  // vigour and family, as in the ground, growth in spring, there for spring alone
    attribute vec4 blood; // speckled, soaked, time of the last drop, ichor
    varying vec3 light, ink;
    varying vec4 gore;    // place on the blade, centre and size of its splash, soaked height
    varying vec3 petal;   // place on a flower, whether it is one, and from 1 to 2 how far closed
    void main() {
      vec2 root=plant.xy;
      // A flower sits at the tip of its blade.
      bool head=position.z>1.5;
      petal=vec3(head ? position.xy : vec2(0.),float(head));
      float h=head ? 1. : position.y, phase=plant.w, range=distance(root,focus);
      float coverage=1.-smoothstep(FADE,FIELD_END,range+1.5*sin(phase));
      if(position.z>0. && !head) coverage*=1.-smoothstep(OUTER_END-5.,OUTER_END,range);
      // Two blades of one clump never match, nor do two clumps.
      float own=fract(sin(phase*37.+shape.x*11.)*43.7);
      float size=plant.z*shape.y*(.78+.36*own);
      yearAt(root,.5*own);
      size*=mix(1.,site.z,yearLook.x);
      if(site.w>0.)size*=yearLook.x;
      // Under snow most of it lies flat. Dry tips stand out here and there.
      float season=0., laid=0.;
      if(snowCover>0.) {
        season=seasonTurn.w==0. ? 0. : seasonAge(root)-.25*own;
        laid=winterPart(season,vec2(.5,1.7),vec2(.9,1.6));
        // LawnGrid knows which, and leaves out the others.
        size*=mix(1.,.72*step(.60,fract(phase*7.31)),laid);
        // Blades that the snow lets go spring up past their height and settle.
        if(seasonTurn.w<0. && season>1.6)size*=1.+.38*sin(9.*(season-1.6))*exp(-3.4*(season-1.6));
      }
      vec2 outward=vec2(cos(shape.x+phase),sin(shape.x+phase));
      float age=max(0.,time-track.z);
      vec2 pressed=bentNow(track.xy*(1.-smoothstep(.4,2.1+5.8*length(track.xy),age)),time,0.,${giveShader(shortGive)});
      float fold=length(pressed);
      // The gusts that cross the tall stands comb the lawn as well, but
      // stiff short blades give way only a little.
      vec2 gust=gustAt(root,time);
      float flutter=.05*sin(phase+shape.x+5.3*time);
      vec2 breeze=vec2(.17+.30*gust.y,-.10+.07*cos(gust.x))+outward*flutter;
      if(snowCover>0.)breeze+=seasonGust(root,season);
      // Flattened blades keep some of their own direction, or a footprint would
      // comb whole clumps into a star around it.
      vec2 curve=(outward*shape.z*(.8+.7*own)+breeze)*h*(1.-fold)+pressed*(.52+.40*own)+outward*.46*fold;
      float upright=sqrt(max(.03,1.-min(.97,dot(curve,curve))));
      vec3 p=vec3(root.x,0.,root.y)+vec3(outward.x,0.,outward.y)*shape.w+size*h*vec3(curve.x,upright,curve.y);
      vec3 eye=normalize(cameraPosition-p);
      vec3 tangent=normalize(vec3(curve.x*(2.-fold),upright,curve.y*(2.-fold))+vec3(0.,.001,0.));
      vec3 across=cross(eye,tangent);
      across*=inversesqrt(max(.08,dot(across,across)));
      float above=p.y;
      if(head) {
        float open=bloom.a*yearLook.x*(snowCover>0. ? 1.-winterPart(season,vec2(0.,.3),vec2(1.7,3.4)) : 1.)*(1.-min(1.,track.w))*step(position.z,2.5+9.*step(.80,bloom.a));
        // Most of them close for the night, each in its own time.
        float shut=smoothstep(.5*own,.5*own+.5,nightFall());
        open*=1.-.30*shut;
        petal.z+=shut;
        vec3 n=normalize(tangent+.55*eye), u=normalize(cross(n,vec3(.31,.12,.94))), v=cross(n,u);
        p+=(u*position.x+v*position.y)*open*(.047+.024*own)*coverage+vec3(0.,.014,0.);
      } else p+=across*position.x*(.0125+.006*own)*(.62+.45*site.x)*(site.w>0. ? yearLook.x : 1.)*coverage;
      p.y+=modelMatrix[3].y-fallAway(root);
      if(liftOpening.w>0. && distance(root,liftOpening.xy)<liftOpening.z){
        p.y+=liftOpening.w;
      }else if(canvasLies()){
        p=mix(p,vec3(root.x,modelMatrix[3].y-.04,root.y),canvasPress(root,.12+size));
      }
      vec2 shadowUV=(p.xz+p.y*shadowSlope-shadowOrigin)/shadowSpan+.5;
      float opacity=weather.enabled ? weather.shadow.z : .94-.32*daylight.diffusion;
      float sun=cloudSun(p)*(1.-texture2D(figureMask,shadowUV).r*opacity);
      // Older outer blades bleach first, above all where the turf is worn.
      vec2 leaf=vec2(site.x-(1.-smoothstep(.26,.80,site.x))*.3*own,site.y);
      vec3 tone=grassPigment(leaf,clamp(.25+.6*own+.3*h,0.,1.))*mix(.34,mix(1.9,.95,fold),h*h);
      // The colour climbs from the root to the tip, both ways.
      if(snowCover>0.) tone=mix(tone,vec3(.215,.160,.090)*mix(.55,1.25,own),.86*winterPart(season-.5*h,vec2(0.,.7),vec2(1.3,2.1)));
      if(head)tone=bloom.rgb*bloom.rgb*(.85+.3*own);
      ${trial("if(head&&daylight.calm.w>0.){float c=daylight.calm.w*(1.-smoothstep(.30,1.,(distance(root,daylight.calm.xy)+.5*sin(5.*phase))/daylight.calm.z));tone=mix(tone,dot(tone,vec3(.30,.50,.20))*vec3(.74,.92,.56),.68*c)*(1.-.42*c);}")}
      float back=pow(max(0.,dot(-eye,daylight.direction)),3.);
      float diffuse=.46+.26*abs(dot(tangent,daylight.direction))+.10*gust.y+(.12+.3*back)*h;
      // Crowns sit in their neighbours' shade. A trodden patch lies open.
      float open=mix(mix(.22,1.,h),.62+.2*h,fold);
      // Baked: how much sun and sky reach this height in a full lawn. Low
      // light enters from the open side of a patch and rakes its tips.
      float up=daylight.direction.y;
      vec2 through=texture2D(canopyLight,(vec2(up,above/LAWN_HEIGHT)*CANOPY_MAX+.5)/(CANOPY_MAX+1.)).rg;
      vec4 around=mix(shelter,thicket,yearLook.x);
      float sky=dot(around,vec4(.25));
      float toward=mix(dot(around,horizonWeights(daylight.direction.xz)),sky,up*up);
      vec2 scatter=vec2(.12+.22*daylight.diffusion,.30);
      vec2 visibility=mix(vec2(1.),mix(scatter,vec2(1.),through),(1.-.6*fold)*vec2(toward,sky));
      visibility*=mix(.62,1.,h);
      vec3 heaven=visibility.y*daylight.ambient+visibility.x*daylight.direct*sun*diffuse;
      vec3 lamps=open*(fairyIrradiance(fairy.position-p,vec3(0.,1.,0.))+amberIrradiance(fairy.amber-p,vec3(0.,1.,0.))
        +haloIrradiance(fairy.halo,fairy.bend,p.xz-fairy.halo.xy,p.y)
        +beaconIrradiance(fairy.beacon,fairy.course,p.xz-fairy.beacon.xy,p.y));
      vec3 irradiance=heaven+lamps;
      light=head ? moonlit(tone)*heaven+tone*lamps : tone*irradiance;
      light=rained(light,tangent,eye,sun*visibility.x,h*visibility.y,fract(own*91.3+3.*shape.y));
      ${trial(/* glsl */`if(head)light+=daylight.through*tone*daylight.direct*sun*visibility.x*(.22+1.9*back)*vec3(1.08,1.,.82);
      // A drop hangs at some of the tips. It only flashes from a few sides.
      if(daylight.dew>0. && !head){
        float one=fract(own*71.3+phase*3.1), turn=fract(own*57.+dot(eye.xz,vec2(23.,31.))+.05*sin(1.7*time+phase));
        light+=daylight.dew*step(.86,one)*smoothstep(.93,.99,turn)*h*h*(1.-fold)*(daylight.direct*sun*3.2+daylight.zenith*.5)*(1.-smoothstep(9.,17.,range));
      }`)}
      // A drop catches some blades of a clump and misses others. More of
      // them are hit, and over more of their length, as the blood builds up.
      float luck=fract(own*17.31), dried=max(0.,time-blood.z);
      float hit=smoothstep(luck*.92,luck*.92+.12,blood.x*stainOpacity);
      gore=vec4(h,.42+.5*fract(own*53.7),hit*(.20+.50*blood.x),stainOpacity*blood.y*(.45+.75*luck));
      if(head)gore.xy=vec2(1.,1.-.55*position.x);
      // It glistens at first, then darkens as it dries.
      float wet=1.-smoothstep(1.,14.,dried);
      vec3 pigment=blood.w>.5 ? mix(vec3(.003,.050,.046),vec3(.006,.20,.18),.25+.75*wet)
        : mix(vec3(.040,.004,.004),vec3(.165,.0025,.007),wet);
      ink=irradiance*pigment*(.75+.5*h)+wet*.045*daylight.direct*sun*pow(1.-abs(dot(tangent,eye)),2.)*h;
      vec4 mvPosition=viewMatrix*vec4(p,1.);
      gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
    }`,
    fragmentShader: daylightShader + /* glsl */`
    #include <fog_pars_fragment>
    varying vec3 light, ink;
    varying vec4 gore;
    varying vec3 petal;
    void main() {
      vec3 tone=light;
      if(petal.z>.5) {
        // Five petals around a pale heart.
        float r=length(petal.xy);
        if(r>.70+.30*cos(5.*atan(petal.y,petal.x)))discard;
        tone*=.74+.42*r;
        tone=mix(vec3(1.25,.95,.28)*max(light.r,max(light.g,light.b)),tone,max(smoothstep(.20,.34,r),.85*(petal.z-1.)));
        // Rain leaves a round drop on some of its petals.
        if(daylight.wet>0.){
          float which=fract(gore.y*57.), blur=.5*fwidth(petal.x);
          vec2 from=petal.xy-(which<.33 ? vec2(.60,0.) : which<.66 ? vec2(.19,.57) : vec2(-.49,-.35));
          float bead=1.-smoothstep(.13,.19,length(from)), glint=(1.-smoothstep(.04,.09+blur,length(from-vec2(-.05,.05))))*.085/(.085+.6*blur);
          tone=mix(tone,tone*.62+.10*daylight.zenith,daylight.wet*bead)+daylight.wet*glint*(1.1*daylight.direct+.5*daylight.ambient);
        }
      }
      float splash=gore.z>.01 ? 1.-smoothstep(gore.z*.7,gore.z,abs(gore.x-gore.y)) : 0.;
      float soaked=gore.w>.01 ? 1.-smoothstep(gore.w-.12,gore.w+.04,gore.x) : 0.;
      gl_FragColor=vec4(mix(tone,ink,.94*max(splash,soaked)),1.);
      #include <fog_fragment>
    }`,
  });
}

export class Lawn {
  readonly root = new T.Group();
  readonly grid: LawnGrid;
  private readonly material: T.ShaderMaterial;
  private readonly light = bakedBytes("lawn", 2 * canopySize ** 2);
  private readonly canopyLight = new T.DataTexture(this.light, canopySize, canopySize, T.RGFormat);
  private readonly view = new T.Frustum();
  private readonly projection = new T.Matrix4();

  constructor(private readonly ground: ReturnType<typeof createGround>, seed: number, shadows: FigureShadows, stands: boolean) {
    this.canopyLight.minFilter = this.canopyLight.magFilter = T.LinearFilter;
    this.canopyLight.needsUpdate = true;
    this.material = lawnMaterial(shadows, ground.hatch, ground.canvasClearing, ground.partnerCanvas, this.canopyLight);
    this.grid = new LawnGrid(seed, ground, stands);
    this.root.name = "Short grass";
    this.root.position.y = groundY;
  }
  // The night after a death washes it clean.
  fadeBlood(amount: number) {
    const opacity = this.material.uniforms.stainOpacity;
    if (amount === 1 && opacity.value > 0) for (const { blood } of this.grid.tiles.values()) {
      blood.array.fill(0);
      blood.needsUpdate = true;
    }
    opacity.value = 1 - amount;
  }
  update(player: T.Vector3, time: number, camera: T.PerspectiveCamera) {
    camera.updateMatrixWorld();
    this.view.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.grid.stream(player.x, player.z, this.view);
    this.grid.draw(this.root, this.material, player.x, player.z, this.view);
    const { undergrowth, understory } = this.ground, { light } = this;
    undergrowth.set(player.x, player.z);
    // The bottom row of the bake is what filters through to the soil.
    const up = clamp(dayNight.uniform.value.direction.y, 0, 1) * (canopySize - 1), cell = Math.min(canopySize - 2, Math.floor(up));
    understory.set(lerp(light[2 * cell], light[2 * cell + 2], up - cell), light[1]).divideScalar(255);
    this.material.uniforms.focus.value.set(player.x, player.z);
    this.material.uniforms.time.value = time;
  }
  dispose() {
    this.root.removeFromParent();
    this.grid.dispose();
    this.material.dispose();
    this.canopyLight.dispose();
  }
}
