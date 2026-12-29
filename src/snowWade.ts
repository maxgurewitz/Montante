import { Quaternion, Vector3 } from "three";
import { humanFit as body } from "./humanFit";
import { solveLimb } from "./limbs";
import type { HeroRig } from "./swordsmanPose";

const up = new Vector3(0, 1, 0), ahead = new Vector3(), pole = new Vector3(), joint = new Vector3();
const ankles = [new Vector3(), new Vector3()], soles = [new Quaternion(), new Quaternion()];
const root = new Quaternion(), flat = new Quaternion(), above = new Quaternion();

// In deep snow nobody lifts their boots clear at every step. The one that
// swings stays low and is pushed through, its toe hanging less far down. The
// boot on the ground, the hips and the sword stay where the rules have them,
// so this is only for the eye. `weight` runs from none to all the way.
export function dragBoots(rig: HeroRig, weight: number) {
  if (weight < .01) return;
  rig.root.getWorldQuaternion(root);
  for (let i = 0; i < 2; i++) {
    const foot = rig.feet[i], shin = rig.shins[i], thigh = rig.thighs[i];
    const ankle = rig.root.worldToLocal(foot.localToWorld(ankles[i].set(0, 0, 0))), lift = ankle.y - body.ankleY;
    if (lift < .012) continue;
    const kept = 1 / (1 + weight * lift / .13);
    // A leg that is stretched out behind only reaches so far down.
    const hip = rig.root.worldToLocal(rig.hip.localToWorld(joint.copy(thigh.position))), leg = .985 * (shin.position.length() + foot.position.length());
    const lowest = hip.y - Math.sqrt(Math.max(0, leg ** 2 - (hip.x - ankle.x) ** 2 - (hip.z - ankle.z) ** 2));
    ankle.y = Math.min(ankle.y, Math.max(lowest, body.ankleY + lift * kept));
    foot.getWorldQuaternion(soles[i]).premultiply(above.copy(root).invert());
    ahead.set(0, 0, -1).applyQuaternion(soles[i]).setY(0);
    if (ahead.lengthSq() > 1e-4) soles[i].slerp(flat.setFromAxisAngle(up, Math.atan2(-ahead.x, -ahead.z)), .8 * (1 - kept));
    // The knee keeps to the side it was already bent to.
    rig.hip.worldToLocal(shin.localToWorld(pole.set(0, 0, 0))).sub(thigh.position).z -= .04;
    solveLimb(thigh, shin, foot.position, rig.hip.worldToLocal(rig.root.localToWorld(ankle)), pole);
    foot.quaternion.copy(shin.getWorldQuaternion(above).invert()).multiply(root).multiply(soles[i]);
  }
}
