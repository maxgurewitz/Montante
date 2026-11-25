import { Vector2 } from "three";

const size = 35;
const half = Math.floor(size / 2);
const spacing = 1;

// Enemies of the same size share a local distance field. Terrain outside its window
// can stream freely while enemies take the shortest available route around ruins.
export class Navigation {
  private readonly distance = new Int16Array(size * size);
  private readonly queue = new Int16Array(size * size);
  private originX = Infinity;
  private originZ = Infinity;
  private readonly result = new Vector2();

  constructor(
    private readonly clear: (x: number, z: number, r: number) => boolean,
    private readonly radius: number,
  ) {}

  private rebuild(cx: number, cz: number) {
    this.originX = cx - half;
    this.originZ = cz - half;
    for (let z = 0; z < size; z++)
      for (let x = 0; x < size; x++)
        this.distance[z * size + x] = this.clear(
          (this.originX + x) * spacing,
          (this.originZ + z) * spacing,
          this.radius,
        )
          ? -1
          : -2;
    const center = half * size + half;
    this.distance[center] = 0;
    this.queue[0] = center;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
      const cell = this.queue[head],
        x = cell % size,
        z = Math.floor(cell / size);
      for (const [dx, dz] of neighbors) {
        const nx = x + dx,
          nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
        const index = nz * size + nx;
        if (this.distance[index] !== -1) continue;
        this.distance[index] = this.distance[cell] + 1;
        this.queue[tail++] = index;
      }
    }
  }

  direction(x: number, z: number, tx: number, tz: number): Vector2 {
    const dx = tx - x,
      dz = tz - z,
      length = Math.hypot(dx, dz);
    this.result.set(dx, dz).normalize();
    if (length < 2) return this.result;
    const cx = Math.round(tx / spacing),
      cz = Math.round(tz / spacing);
    if (this.originX !== cx - half || this.originZ !== cz - half)
      this.rebuild(cx, cz);
    const ix = Math.round(x / spacing) - this.originX,
      iz = Math.round(z / spacing) - this.originZ;
    if (ix < 1 || iz < 1 || ix >= size - 1 || iz >= size - 1)
      return this.result;
    let blocked = false;
    const steps = Math.ceil((length / spacing) * 1.6);
    for (let i = 1; i < steps; i++) {
      const sx = Math.round((x + (dx * i) / steps) / spacing) - this.originX;
      const sz = Math.round((z + (dz * i) / steps) / spacing) - this.originZ;
      if (this.distance[sz * size + sx] < 0) {
        blocked = true;
        break;
      }
    }
    if (!blocked) return this.result;
    let cost = Infinity;
    for (const [ox, oz] of neighbors) {
      const nx = ix + ox,
        nz = iz + oz,
        dist = this.distance[nz * size + nx];
      if (dist < 0) continue;
      const vx = (nx + this.originX) * spacing - x,
        vz = (nz + this.originZ) * spacing - z;
      const score = dist + Math.hypot(vx, vz) * 0.2;
      if (score < cost) {
        this.result.set(vx, vz).normalize();
        cost = score;
      }
    }
    return this.result;
  }
}
const neighbors = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
