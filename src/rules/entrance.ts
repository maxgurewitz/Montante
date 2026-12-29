import { Frustum, MathUtils, Matrix4, type PerspectiveCamera, Vector3 } from "three";
import { everyFighter, isStanding } from "./fighter";
import { cameraOf, viewOf } from "./input";
import { roll } from "./luck";
import { arena, Position, seatOf } from "./schema";
import { wood } from "./wood";

const combined = new Matrix4(), view = new Frustum();
export const readView = (camera: PerspectiveCamera, out = view) =>
  out.setFromProjectionMatrix(combined.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));

// Where a boss walks in from: just outside every player's view, down an open
// lane if there is one. Returns the way it faces.
export function bossEntrance(entry: Vector3, radius: number, minDistance: number, lanes = true) {
  const fighters = everyFighter(), lead = fighters.find(isStanding) ?? fighters[0];
  const origin = Position.at(lead).clone().setY(0), { yaw } = viewOf(seatOf(lead));
  const views = fighters.map(f => readView(cameraOf(seatOf(f)), new Frustum()));
  const flank = roll(arena) < .5 ? 1 : -1, direction = new Vector3();
  let nearest = Infinity, bestCost = Infinity, heading = yaw;
  // Find where the entire boss clears a frustum plane on each approach.
  // Sprinting or gliding can expose much more ground ahead than to the sides.
  for (const bearing of [0, flank * Math.PI / 4, -flank * Math.PI / 4, flank * Math.PI / 2, -flank * Math.PI / 2]) {
    const candidate = yaw + bearing;
    direction.set(-Math.sin(candidate), 0, -Math.cos(candidate));
    let distance = 0;
    for (const { planes } of views) {
      let exit = Infinity;
      for (const plane of planes) {
        const outward = -plane.normal.dot(direction);
        if (outward > 0) exit = Math.min(exit, Math.max(minDistance, (plane.distanceToPoint(origin) + radius + .25) / outward));
      }
      distance = Math.max(distance, exit);
    }
    // Prefer an open lane so the approach and the lion's face stay visible
    // above the fighter when the camera swings behind them.
    let cost = distance;
    if (lanes) for (const { x, z, scale } of wood.standing()) {
      const dx = x - origin.x, dz = z - origin.z;
      const along = MathUtils.clamp(dx * direction.x + dz * direction.z, -2, distance);
      cost += 4 * Math.max(0, 3.5 * scale - Math.hypot(dx - along * direction.x, dz - along * direction.z));
    }
    if (cost < bestCost) {
      bestCost = cost;
      nearest = distance;
      heading = candidate;
    }
  }
  entry.set(origin.x - Math.sin(heading) * nearest, 0, origin.z - Math.cos(heading) * nearest);
  return heading + Math.PI;
}
