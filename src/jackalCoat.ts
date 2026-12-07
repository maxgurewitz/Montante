import { MathUtils, Vector3 } from "three";
import type { EnemyPart } from "./enemySurface";

const smooth = MathUtils.smoothstep;

// Sample the posterior side of each cross section in the sculpture's atlas.
// The elbow and hamstring curve away from the center of their plates.
export function jackalCoatCoverage(part: EnemyPart, y: number, depth: number, normal: Vector3) {
  const rear = smooth(depth, -.13, .12) * smooth(normal.z, -.53, .42);
  switch (part) {
    case "head":
      return rear * smooth(y, .31, .43);
    case "spine":
    case "hip":
      return rear * (1 - smooth(y, .79, 1));
    case "arm": {
      const shoulder = (1 - smooth(y, .13, .29)) * smooth(normal.y, -.25, .7);
      return Math.max(shoulder, rear);
    }
    case "forearm":
      return rear * (1 - smooth(y, .53, .68));
    case "thigh":
      return rear * (1 - smooth(y, .31, .405));
    default:
      return 0;
  }
}

// The nape parts around the skull, the mantle fans over the scapulae, and
// the limb hair follows the muscle towards the elbow or knee.
export function jackalCoatFlow(out: Vector3, part: EnemyPart, point: Vector3, normal: Vector3) {
  const crown = part === "head", mantle = part === "spine" || part === "hip";
  const spread = Math.tanh(point.x * (mantle ? 5 : 9));
  const outward = crown ? .44 : mantle ? .57 * smooth(point.y, .10, .72) : .16;
  out.set(spread * outward, crown ? -.65 : -1, crown ? .84 : mantle ? .32 : .20);
  out.addScaledVector(normal, -out.dot(normal));
  if (out.lengthSq() < .018) out.set(0, 0, 1).addScaledVector(normal, -normal.z);
  return out.normalize();
}
