import { Color, Vector3 } from "three";
import { abs, bump, clamp01, cloudy, max, step } from "./carve";

// Somebody is caught inside the beasts, and their own skin shows in two places:
// around the eyes and on the hands.

const shades = new Map<number, Color>();
export const shadeOf = (c: number) => { let s = shades.get(c); if (!s) shades.set(c, s = new Color(c)); return s; };
export const ink = (out: Color, c: number, t: number) => { if (t > 0) out.lerp(shadeOf(c), clamp01(t)); return out; };

export interface EyeSocket { place: number[]; normal: number[]; radius: number }
// The eyes have a bare ring of it, plainest at the lids, that fades little by little
// into the hide. From 0 to 1. `seed` is for its ragged edge.
export function ringAround({ place: [cx, cy, cz], normal: [nx, ny, nz], radius: r }: EyeSocket, seed: number, x: number, y: number, z: number) {
  const a = abs(x) - cx, b = y - cy, c = z - cz, n = Math.hypot(nx, ny, nz), deep = (a * nx + b * ny + c * nz) / n;
  if (deep < -1.3 * r || abs(a) > 4 * r || abs(b) > 4 * r) return 0;
  const away = Math.sqrt(max(0, a * a + b * b * 1.25 + c * c - deep * deep)) / r;
  return (1 - step(away + .6 * (cloudy(x * 55, y * 55, z * 55 + seed) - .5), 1.0, 2.9)) * step(deep / r, -1.3, -.8);
}
export function skinAroundEyes(out: Color, socket: EyeSocket, seed: number, p: Vector3, strength = 1) {
  const ring = strength * ringAround(socket, seed, p.x, p.y, p.z);
  if (!ring) return;
  const { place: [cx, cy], radius: r } = socket, down = (p.y - cy) / r, across = (abs(p.x) - cx) / r;
  ink(out, 0xc4977a, .62 * ring);
  // Blood under it, a tired shadow below the eye, and red along the lids.
  ink(out, 0xb98062, ring * .18 * step(cloudy(p.x * 40, p.y * 40, p.z * 40), .45, .8));
  ink(out, 0x94605a, ring * .32 * bump(down + 1.35, .40) * bump(across, 1.3)); ink(out, 0xa04c40, ring * .28 * bump(Math.hypot(across, down * 1.5) - 1, .22));
}
// The hands have it from the fingertips up, and lose it over the wrist. `down` is
// how far below the wrist it is.
export function skinOfHand(out: Color, p: Vector3, down: number, dark: boolean) {
  const bare = step(down + .07 * (cloudy(p.x * 34, p.y * 34, p.z * 34) - .5), -.045, .085);
  if (!bare) return;
  // Against a dark hide a little of it goes a long way.
  ink(out, 0xc4977a, (dark ? .38 : .54) * bare);
  // Raw over the knuckles and at the tips, and grimy in between.
  ink(out, 0xa65f4c, bare * (dark ? .6 : 1) * (.24 * step(cloudy(p.x * 48 + 4, p.y * 48, p.z * 48), .50, .82) + .20 * step(down, .10, .17)));
  ink(out, 0x4a352a, bare * .30 * step(cloudy(p.x * 27, p.y * 27 + 8, p.z * 27), .55, .85));
}
