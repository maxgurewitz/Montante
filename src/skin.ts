import { Box3, type BufferGeometry, Matrix4, Sphere, Triangle, Vector3 } from "three";
import { prepareSkinCells, skinCells } from "./skinCells";
import type { BladeVolume } from "./swordHitbox";

// The points of one piece of skin, as it was modelled. They never change, and
// everything that wears this shape reads the same array.
//
//   points | x y z | x y z | x y z |
//   order  | the points of the first cell | of the second | …
export class Skin {
  readonly points: Float32Array;
  readonly count: number;
  readonly box: Box3;
  readonly sphere: Sphere;
  // Small boxes around some fifty points each: minimum, then maximum. A blade
  // is only compared with the points of the boxes it enters.
  readonly boxes: Float64Array;
  readonly starts: Uint32Array;
  readonly order: Uint32Array;
  // `offset` is where the geometry hangs from its joint, if it was modelled
  // around another point.
  constructor(readonly geometry: BufferGeometry, readonly offset = new Vector3()) {
    const centers = geometry.getAttribute("center"), { x, y, z } = offset;
    this.count = centers.count;
    this.points = new Float32Array(centers.count * 3);
    for (let i = 0; i < centers.count; i++) {
      this.points[i * 3] = centers.getX(i) + x;
      this.points[i * 3 + 1] = centers.getY(i) + y;
      this.points[i * 3 + 2] = centers.getZ(i) + z;
    }
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    prepareSkinCells(geometry);
    this.box = geometry.boundingBox!.clone().translate(offset);
    this.sphere = geometry.boundingSphere!.clone().translate(offset);
    const cells = skinCells(geometry) ?? [{ bounds: geometry.boundingBox!, indices: Array.from({ length: this.count }, (_, i) => i) }];
    this.boxes = new Float64Array(cells.length * 6);
    this.starts = new Uint32Array(cells.length + 1);
    this.order = new Uint32Array(this.count);
    let at = 0;
    for (const [i, { bounds: { min, max }, indices }] of cells.entries()) {
      this.boxes.set([min.x + x, min.y + y, min.z + z, max.x + x, max.y + y, max.z + z], i * 6);
      this.starts[i] = at;
      for (const index of indices) this.order[at++] = index;
    }
    this.starts[cells.length] = at;
  }
  get cells() { return this.starts.length - 1; }
  point(i: number, out: Vector3) { return out.fromArray(this.points, i * 3); }
  touches(cell: number, { min, max }: Box3) {
    const { boxes } = this, i = cell * 6;
    return boxes[i] <= max.x && boxes[i + 3] >= min.x && boxes[i + 1] <= max.y && boxes[i + 4] >= min.y &&
      boxes[i + 2] <= max.z && boxes[i + 5] >= min.z;
  }
}

// A skin where it is now. Breath swells it around its joint.
export interface Surface { readonly skin?: Skin; readonly matrixWorld: Matrix4; readonly swell?: Vector3 }
export interface SkinHit { point: Vector3; depth: number }
const swollen = new Matrix4();
export function skinFrame({ matrixWorld, swell }: Surface) {
  if (!swell || (swell.x === 1 && swell.y === 1 && swell.z === 1)) return matrixWorld;
  return swollen.copy(matrixWorld).scale(swell);
}

// Test the swept blade against one piece of skin. The blade is brought into the
// skin's own space once. Then its points can be read straight off the array.
export function bladeContact(surface: Surface, a: Triangle, b: Triangle, volume?: BladeVolume): SkinHit | undefined {
  if (!surface.skin) return;
  return centerlineContact(surface.skin, skinFrame(surface), a, b) ?? volume?.skinContact(surface);
}

const sphere = new Sphere(), nearest = new Vector3(), toSkin = new Matrix4(), center = new Vector3(), radius = new Vector3(), p = new Vector3();
const local = new Triangle(), scaled = new Triangle(), reach = new Box3(), origin = new Vector3();
function centerlineContact(skin: Skin, world: Matrix4, a: Triangle, b: Triangle): SkinHit | undefined {
  sphere.copy(skin.sphere).applyMatrix4(world);
  const limit = sphere.radius ** 2;
  if (a.closestPointToPoint(sphere.center, nearest).distanceToSquared(sphere.center) > limit &&
    b.closestPointToPoint(sphere.center, nearest).distanceToSquared(sphere.center) > limit) return;
  skin.box.getCenter(center);
  skin.box.getSize(radius).multiplyScalar(.5);
  toSkin.copy(world).invert();
  for (let half = 0; half < 2; half++) {
    const patch = half ? b : a;
    local.a.copy(patch.a).applyMatrix4(toSkin);
    local.b.copy(patch.b).applyMatrix4(toSkin);
    local.c.copy(patch.c).applyMatrix4(toSkin);
    scaled.a.copy(local.a).sub(center).divide(radius);
    scaled.b.copy(local.b).sub(center).divide(radius);
    scaled.c.copy(local.c).sub(center).divide(radius);
    scaled.closestPointToPoint(origin, nearest);
    const depth = 1 - nearest.length();
    if (depth <= 0) continue;
    // Reject contacts in the empty corners of a horn, tapered limb or tail.
    // A deep internal contact may already lie beneath the sampled skin.
    if (depth > .58 || nearSkin(skin, local)) return { point: nearest.clone().multiply(radius).add(center).applyMatrix4(world), depth };
  }
}
const near = .055, onBlade = new Vector3();
// Does any point of the skin lie on the patch? Every other one is enough.
function nearSkin(skin: Skin, patch: Triangle) {
  reach.makeEmpty().expandByPoint(patch.a).expandByPoint(patch.b).expandByPoint(patch.c).expandByScalar(near);
  const { points, starts, order } = skin, { min, max } = reach;
  for (let cell = 0; cell < skin.cells; cell++) {
    if (!skin.touches(cell, reach)) continue;
    for (let k = starts[cell]; k < starts[cell + 1]; k++) {
      const i = order[k];
      if (i & 1) continue;
      const x = points[i * 3], y = points[i * 3 + 1], z = points[i * 3 + 2];
      if (x < min.x || x > max.x || y < min.y || y > max.y || z < min.z || z > max.z) continue;
      if (patch.closestPointToPoint(p.set(x, y, z), onBlade).distanceToSquared(p) < near ** 2) return true;
    }
  }
  return false;
}
