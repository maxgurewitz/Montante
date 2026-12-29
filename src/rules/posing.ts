import type { Bones } from "../skeleton";
import type { Entity } from "./ecs";

// Called when a creature has been posed for the last time in a tick. The
// screen listens during the newest tick only, and copies the joints.
let watcher: ((e: Entity, bones: Bones) => void) | undefined;
export function watchPoses(to: typeof watcher) { watcher = to; }
export const posed = (e: Entity, bones: Bones) => watcher?.(e, bones);
export const watched = () => watcher !== undefined;
