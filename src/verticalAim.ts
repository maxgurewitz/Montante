import { MathUtils, Vector3 } from "three";
import type { Figure } from "./figures";

const head = new Vector3();
const outer = Math.cos(MathUtils.degToRad(32));
const inner = Math.cos(MathUtils.degToRad(16));

// Choose by bearing and reach *before* considering height. A short enemy
// beside the intended target shouldn't pull a chest-high cut down.
export function verticalAim(
  origin: Vector3, heading: number, reach: number,
  enemies: Iterable<{ at: Vector3; pose(): Figure }>,
) {
  const x = -Math.sin(heading), z = -Math.cos(heading);
  let best = Infinity, target: { pose(): Figure } | undefined, weight = 0;
  for (const enemy of enemies) {
    const dx = enemy.at.x - origin.x, dz = enemy.at.z - origin.z;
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
  if (!target) return 0;
  // Sample the posed skull, including the dip to pick up a stone.
  const height = target.pose().headCenter(head).y - origin.y;
  return weight * (1 - MathUtils.smoothstep(height, 1.15, 1.62))
    * (1 + .32 * (1 - MathUtils.smoothstep(height, .8, 1.15)));
}
