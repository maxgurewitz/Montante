import { MathUtils, Vector3 } from "three";
import type { Figure } from "./figures";

const head = new Vector3();
const outer = Math.cos(MathUtils.degToRad(32));
const inner = Math.cos(MathUtils.degToRad(16));

// Choose by bearing and reach *before* considering height. A short enemy
// beside the intended target shouldn't pull a chest-high cut down.
export function verticalAim(
  origin: Vector3, heading: number, reach: number,
  enemies: readonly { fig: Figure; hp: number }[],
) {
  const x = -Math.sin(heading), z = -Math.cos(heading);
  let best = Infinity, target: Figure | undefined, weight = 0;
  for (const { fig, hp } of enemies) {
    if (hp <= 0) continue;
    const dx = fig.root.position.x - origin.x, dz = fig.root.position.z - origin.z;
    const distance = Math.hypot(dx, dz);
    if (distance < .01 || distance >= reach) continue;
    const alignment = (dx * x + dz * z) / distance;
    if (alignment <= outer) continue;
    const score = 1 - alignment + .045 * distance / reach;
    if (score >= best) continue;
    best = score;
    target = fig;
    weight = MathUtils.smoothstep(alignment, outer, inner)
      * (1 - MathUtils.smoothstep(distance, reach - .55, reach));
  }
  if (!target) return 0;
  // Sample the posed skull, including the dip to pick up a stone.
  const height = target.headCenter(head).y - origin.y;
  return weight * (1 - MathUtils.smoothstep(height, 1.15, 1.62))
    * (1 + .32 * (1 - MathUtils.smoothstep(height, .8, 1.15)));
}
