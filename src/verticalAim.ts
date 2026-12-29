import { MathUtils, type Vector3 } from "three";

const outer = Math.cos(MathUtils.degToRad(32));
const inner = Math.cos(MathUtils.degToRad(16));

// A fighter picks one of three cuts: level, low or very low. The very low cut
// is also the limit. A skull beneath it is missed.
export const lowCut = .6, veryLowCut = 1.05;
// Where a level falling cut passes at some distance. It climbs away from the
// hands at the same slope with or without a grafted point.
const levelCutHeight = (distance: number) => .95 + .12 * distance;

// How far a level cut should dip to meet the skull of whoever it is aimed at.
// Choose by bearing and reach *before* considering height. A short enemy
// beside the intended target shouldn't pull a chest-high cut down.
export function verticalAim(origin: Vector3, heading: number, reach: number, enemies: Iterable<number>, at: (e: number) => Vector3,
    skullHeight: (e: number) => number) {
  const x = -Math.sin(heading), z = -Math.cos(heading);
  let best = Infinity, target: number | undefined, weight = 0, away = 0;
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
    away = distance;
    weight = MathUtils.smoothstep(alignment, outer, inner)
      * (1 - MathUtils.smoothstep(distance, reach - .55, reach));
  }
  if (target === undefined) return 0;
  // Sample the posed skull, including the dip to pick up a stone.
  const clearance = levelCutHeight(away) - (skullHeight(target) - origin.y);
  // The edge has to pass well below the crown to bite at full stretch.
  if (clearance < -.16) return 0;
  return weight * (clearance < .15 ? lowCut : veryLowCut);
}
