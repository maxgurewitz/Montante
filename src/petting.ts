import { MathUtils, Quaternion, Vector3 } from "three";
import type { Figure } from "./figures";
import { heroJoints } from "./humanFit";
import type { HoundModel } from "./houndModel";
import type { RunPose } from "./motion";
import { DressingPose } from "./rewardFitting";
import type { HeroRig } from "./swordsmanPose";

const { smootherstep: ease, smoothstep, lerp } = MathUtils;
// Three long strokes from the brow down to the nape, then a scratch behind the ear.
const stroke = 1.05, strokes = 3, scratch = 1.7, round = strokes * stroke + scratch;

// The free hand of a fighter who has gone down to their dog. The head is where
// the dog holds it just now, so the hand stays on it however it leans.
export class Petting {
  private readonly pose: DressingPose;
  private readonly crown = new Vector3();
  private readonly nape = new Vector3();
  private readonly ear = new Vector3();
  private readonly toward = new Vector3();
  private readonly turn = new Quaternion();
  private readonly last = Array.from({ length: heroJoints }, () => ({ at: new Vector3(), turn: new Quaternion() }));
  constructor(private readonly hero: Figure, private readonly dog: HoundModel) {
    this.pose = new DressingPose("dog-collar", hero.bones[0].node, new Vector3());
  }
  // `weight` is how far down they are, and `t` how long they have been at it.
  sample(t: number, weight: number): NonNullable<RunPose["pickup"]> {
    const { pose, hero, dog, crown, nape, ear, toward, turn } = this, down = ease(weight, 0, 1);
    pose.engage = ease(weight, 0, .7);
    pose.reach = ease(weight, .15, 1);
    pose.crouch = .86 * down;
    dog.head.getWorldPosition(crown);
    dog.collar.getWorldPosition(nape);
    toward.copy(hero.root.position).sub(crown).setY(0).normalize();
    ear.set(-1, 0, 0).applyQuaternion(dog.head.getWorldQuaternion(turn)).multiplyScalar(.085).add(crown);
    ear.y += .075 + .012 * Math.sin(t * 31);
    ear.addScaledVector(toward, .022 * Math.sin(t * 31 + 1.2));
    nape.y += .16;
    crown.addScaledVector(toward, .07).setY(crown.y + .150);
    const age = t % round, u = age % stroke / stroke, back = smoothstep(u, 0, .66) * (1 - smoothstep(u, .70, 1));
    // The palm lifts off for the way back to the brow.
    crown.lerp(nape, .8 * back).setY(crown.y + .07 * Math.sin(Math.PI * smoothstep(u, .66, 1)));
    const behind = smoothstep(age, strokes * stroke - .1, strokes * stroke + .2) * (1 - smoothstep(age, round - .25, round));
    pose.target.copy(crown).lerp(ear, behind);
    pose.target.y += lerp(0, .05, Math.sin(Math.PI * behind));
    return { target: pose.target, weight: pose.crouch, dressing: pose };
  }
  // They may be off in the middle of it. Whatever they do next grows out of
  // how they were seen last.
  remember() {
    const { joints } = this.hero.hero!.bones;
    this.last.forEach(({ at, turn }, i) => { at.copy(joints[i + 1].position); turn.copy(joints[i + 1].quaternion); });
  }
  leave({ bones: { joints } }: HeroRig, weight: number) {
    this.last.forEach(({ at, turn }, i) => {
      joints[i + 1].position.lerp(at, weight);
      joints[i + 1].quaternion.slerp(turn, weight);
      joints[i + 1].rotation.forget();
    });
  }
}
