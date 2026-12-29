import { MathUtils, type Vector3 } from "three";

const outer = Math.cos(MathUtils.degToRad(32));
const inner = Math.cos(MathUtils.degToRad(16));

// How far a level cut should dip to meet the skull of whoever it is aimed at.
// Choose by bearing and reach *before* considering height. A short enemy
// beside the intended target shouldn't pull a chest-high cut down.
export function verticalAim(origin: Vector3, heading: number, reach: number, enemies: Iterable<number>, at: (e: number) => Vector3,
    skullHeight: (e: number) => number) {
  const x = -Math.sin(heading), z = -Math.cos(heading);
  let best = Infinity, target: number | undefined, weight = 0;
  for (const enemy of enemies) {
    const place = at(enemy), dx = place.x - origin.x, dz = place.z - origin.z;
    const distance = Math.hypot(dx, dz);
    if (distance < .01 || distance >= reach) continue;
    const alignment = (dx * x + dz * z) / distance;
    if (alignment <= outer) continue;
    const score = 1 - alignment + .045 * distance / reach;
    if (score >= best) continue;
    best = score;
    target = enemy;
    weight = MathUtils.smoothstep(alignment, outer, inner)
      * (1 - MathUtils.smoothstep(distance, reach - .55, reach));
  }
  if (target === undefined) return 0;
  // Sample the posed skull, including the dip to pick up a stone.
  const height = skullHeight(target) - origin.y;
  return weight * (1 - MathUtils.smoothstep(height, 1.15, 1.62))
    * (1 + .32 * (1 - MathUtils.smoothstep(height, .8, 1.15)));
}
