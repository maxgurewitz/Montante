import { Object3D } from "three";
import type { Entity } from "./ecs";

// The rules pose one bare skeleton of each kind, for whichever game and
// whichever creature needs it. Nothing may be remembered on it: a later tick
// can belong to another game.
//
// The screen has a dressed copy of every creature. The joints of both were
// built in the same order, so a pose is a list of the joints' own transforms.
export function jointsOf(root: Object3D, stop: (node: Object3D) => boolean = () => false) {
  const joints: Object3D[] = [];
  const visit = (node: Object3D) => {
    if (stop(node)) return;
    joints.push(node);
    for (const child of node.children) visit(child);
  };
  visit(root);
  return joints;
}
export const poseSize = 11;
export function readPose(joints: readonly Object3D[], out: Float64Array) {
  let k = 0;
  for (const { position, quaternion, scale, visible } of joints) {
    out[k++] = position.x; out[k++] = position.y; out[k++] = position.z;
    out[k++] = quaternion.x; out[k++] = quaternion.y; out[k++] = quaternion.z; out[k++] = quaternion.w;
    out[k++] = scale.x; out[k++] = scale.y; out[k++] = scale.z;
    out[k++] = Number(visible);
  }
  return out;
}
// Put the joints back the way they were read. A turn past a right angle comes
// back as other angles than it was given in, so set a root's yaw again before
// anyone reads it.
export function takePose(joints: readonly Object3D[], from: Float64Array) {
  let k = 0;
  for (const joint of joints) {
    joint.position.set(from[k++], from[k++], from[k++]);
    joint.quaternion.set(from[k++], from[k++], from[k++], from[k++]);
    joint.scale.set(from[k++], from[k++], from[k++]);
    joint.visible = from[k++] === 1;
  }
}

// Called when a creature has been posed for the last time in a tick. The
// screen listens during the newest tick only.
let watcher: ((e: Entity, joints: readonly Object3D[]) => void) | undefined;
export function watchPoses(to: typeof watcher) { watcher = to; }
export const posed = (e: Entity, joints: readonly Object3D[]) => watcher?.(e, joints);
export const watched = () => watcher !== undefined;
