import { CatmullRomCurve3, MathUtils, Matrix4, Ray, Sphere, type Triangle, Vector2, Vector3, type Curve } from "three";
import { treeSeeds } from "./lightingBake";
import type { BladeVolume } from "./swordHitbox";
import { groundY } from "./world";
import { openingLayout, referenceSeed } from "./worldSeed";

// Where each oak stands, and the wood a blade or a body can meet. The bark,
// boughs and leaves that are drawn around it grow in trees.ts.
export function seeded(seed: number) {
  return () => { seed = (Math.imul(1664525, seed) + 1013904223) >>> 0; return seed / 4294967296; };
}

export type TrunkRing = { center: Vector3; radius: number };
export const trunkStem = (rand: () => number) => {
  const between = (lo: number, hi: number) => lo + (hi - lo) * rand();
  const lean = between(.52, .95), twist = between(-.7, .7), bend = between(-.38, .38);
  const points = [[0, -.10, 0], [-.025, .48, .02], [.04, 1.27, -.03], [-.16, 2.14, .10], [-.42, 2.89, .19], [-.34, 3.59, bend],
    [.06, 4.19, bend - .12], [lean, 4.94, .09], [lean + .22, 5.91, .17]].map(([x, y, z]) => new Vector3(x, y, z));
  return { twist, points };
};
export function trunkRings(spine: Curve<Vector3>) {
  const rings: TrunkRing[] = [];
  for (let i = 0; i <= 80; i++) {
    const t = i / 80, center = spine.getPointAt(t);
    if (center.y < .26) continue;
    rings.push({ center, radius: (.035 + .315 * (1 - t) ** .76) * (1 + .45 * Math.exp(-t * 15)) * 1.04 });
  }
  return rings;
}
let stems: (readonly TrunkRing[])[] | undefined;
const stemOf = (model: number) =>
  (stems ??= treeSeeds.map(seed => trunkRings(new CatmullRomCurve3(trunkStem(seeded(seed)).points))))[model];

export const treeSpacing = 24;

export class Oak {
  readonly position = new Vector3();
  readonly model: number;
  readonly turn: number;
  readonly scale: number;
  readonly matrix = new Matrix4();
  readonly inverse = new Matrix4();
  // One to a cell of the planting grid. The first keeps clear of the keeper.
  constructor(readonly column: number, readonly row: number, seed: number, varied: boolean, drySite?: (point: Vector3) => void) {
    // Vary placement and choice among the baked oak models, never their geometry.
    const rand = seeded(Math.imul(column, 73856093) ^ Math.imul(row, 19349663) ^ 0x97ab343 ^ referenceSeed ^ seed);
    rand();
    this.model = Math.floor(rand() * treeSeeds.length);
    const offX = (rand() - .5) * treeSpacing * .55, offZ = (rand() - .5) * treeSpacing * .55;
    const opening = column === 0 && row === 0 ? openingLayout(varied ? seed : referenceSeed).oak : undefined;
    this.position.set(opening?.x ?? column * treeSpacing + offX, groundY, opening?.z ?? row * treeSpacing + offZ);
    drySite?.(this.position);
    this.turn = rand() * Math.PI * 2;
    this.scale = opening?.scale ?? .76 + .39 * rand();
    this.matrix.makeRotationY(this.turn).scale(sized.setScalar(this.scale)).setPosition(this.position);
    this.inverse.copy(this.matrix).invert();
  }
  get x() { return this.position.x; }
  get z() { return this.position.z; }
  get rings() { return stemOf(this.model); }
  // The part of the trunk that stops a body.
  get radius() { return .34 * this.scale; }
}
const sized = new Vector3();

// Sample only the load-bearing stem, using the same finite heel-to-tip sweep
// as a creature hit. Leaves and the empty space under the crown can't take damage.
export function trunkContact(rings: readonly TrunkRing[], a: Triangle, b: Triangle, volume?: BladeVolume) {
  const closest = new Vector3(), radial = new Vector3();
  const surfaces = volume ? [volume] : [a, b];
  let best = 1, hit: { point: Vector3; ring: TrunkRing } | undefined;
  for (const ring of rings) {
    if (volume && volume.bounds.distanceToPoint(ring.center) >= ring.radius) continue;
    for (const surface of surfaces) {
      surface.closestPointToPoint(ring.center, closest);
      const gap = closest.distanceToSquared(ring.center) / (ring.radius ** 2);
      if (!(gap < best)) continue;
      best = gap;
      radial.subVectors(closest, ring.center).y = 0;
      if (radial.lengthSq() < .0001) radial.subVectors(a.a, ring.center).y = 0;
      if (radial.lengthSq() < .0001) radial.set(0, 0, 1);
      const point = ring.center.clone().addScaledVector(radial.normalize(), ring.radius);
      point.y = closest.y;
      hit = { point, ring };
    }
  }
  return hit;
}

// How long a severed crown takes to reach the ground.
export const fallSeconds = (speed: number) => 1.52 - .30 * MathUtils.clamp(speed / 24, 0, 1);

// How far along a flight the shot meets a trunk, from 0 to 1. Infinity is a clear path.
const ray = new Ray(), sphere = new Sphere(), end = new Vector3(), contact = new Vector3();
export function trunkFlight(oaks: Iterable<Oak>, from: Vector3, to: Vector3, radius: number) {
  let earliest = Infinity;
  for (const { position, scale, inverse, rings } of oaks) {
    const margin = 2 * scale + radius;
    if (position.x < Math.min(from.x, to.x) - margin || position.x > Math.max(from.x, to.x) + margin ||
        position.z < Math.min(from.z, to.z) - margin || position.z > Math.max(from.z, to.z) + margin) continue;
    ray.origin.copy(from).applyMatrix4(inverse);
    end.copy(to).applyMatrix4(inverse);
    ray.direction.subVectors(end, ray.origin);
    const length = ray.direction.length();
    if (!length) continue;
    ray.direction.multiplyScalar(1 / length);
    for (const ring of rings) {
      sphere.center.copy(ring.center);
      sphere.radius = ring.radius + radius / scale;
      if (sphere.containsPoint(ray.origin)) return 0;
      if (!ray.intersectSphere(sphere, contact)) continue;
      const t = ray.origin.distanceTo(contact) / length;
      if (t <= 1 && t < earliest) earliest = t;
    }
  }
  return earliest;
}

export interface TrunkImpact { fraction: number; normal: Vector2; radius: number; oak: Oak }
// The first trunk that a body meets on its way.
export function trunkImpact(oaks: Iterable<Oak>, position: Vector3, dx: number, dz: number, bodyRadius: number): TrunkImpact | undefined {
  const span = dx * dx + dz * dz;
  if (span < 1e-14) return;
  let earliest = Infinity, nx = 0, nz = 0, contactRadius = 0, struck: Oak | undefined;
  for (const oak of oaks) {
    const x = position.x - oak.position.x, z = position.z - oak.position.z;
    const inward = -(x * dx + z * dz), radius = bodyRadius + oak.radius;
    if (inward <= 0) continue;
    const gap = x * x + z * z - radius * radius, disc = inward * inward - span * gap;
    if (disc <= 0) continue;
    const t = Math.max(0, gap / (inward + Math.sqrt(disc)));
    if (t > 1 || t >= earliest) continue;
    earliest = t; nx = x + t * dx; nz = z + t * dz; contactRadius = radius; struck = oak;
  }
  if (struck) return { fraction: earliest, normal: new Vector2(nx, nz).normalize(), radius: contactRadius, oak: struck };
}

// Put a body that overlaps a trunk back beside it.
export function slideOffTrunks(oaks: Iterable<Oak>, position: Vector3, bodyRadius: number) {
  for (const oak of oaks) {
    const dx = position.x - oak.position.x, dz = position.z - oak.position.z;
    const limit = bodyRadius + oak.radius, distance = Math.hypot(dx, dz);
    if (distance >= limit) continue;
    position.x = oak.position.x + (distance > 1e-6 ? dx / distance : 1) * limit;
    position.z = oak.position.z + (distance > 1e-6 ? dz / distance : 0) * limit;
  }
}
