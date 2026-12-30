import { MathUtils, Quaternion, Vector3 } from "three";
import type { Figure } from "./figures";
import { heroJoints } from "./humanFit";
import type { HoundModel } from "./houndModel";
import type { RunPose } from "./motion";
import { DressingPose } from "./rewardFitting";
import type { HeroRig } from "./swordsmanPose";

const { smootherstep: ease, smoothstep } = MathUtils;
// What a hand can do for a dog, and for how long at a time.
const touches = { stroke: 2.1, pat: 1.2, crown: 1.7, ear: 2.0, neck: 2.0, chin: 1.7 } as const;
export type Touch = keyof typeof touches;
const kinds = Object.keys(touches) as Touch[];
// How the dog takes it: how far it raises its nose, tips its head into the
// hand, and how hard a hind leg thumps along.
export interface Bliss { nod: number; tip: number; thump: number }

const { sin, cos, PI, floor } = Math;
// Seconds from one spot to the next.
const across = .30;

// The free hand of a fighter who has gone down to their dog. The head is where
// the dog holds it just now, so the hand stays on it however it leans.
export class Petting {
  touch: Touch = "stroke";
  // The ear, or the side of the neck, that it is about: -1 is the dog's left.
  side = -1;
  private since = 0;
  private before = 0;
  private bag: Touch[] = [];
  private readonly pose: DressingPose;
  private readonly head = new Vector3();
  private readonly nape = new Vector3();
  private readonly toward = new Vector3();
  private readonly aside = new Vector3();
  private readonly above = new Vector3(0, .16, 0);
  private readonly spot = new Vector3();
  private readonly from = new Vector3();
  private readonly turn = new Quaternion();
  private readonly last = Array.from({ length: heroJoints }, () => ({ at: new Vector3(), turn: new Quaternion() }));
  constructor(private readonly hero: Figure, private readonly dog: HoundModel, private readonly random: () => number = Math.random) {
    this.pose = new DressingPose("dog-collar", hero.bones[0].node, new Vector3());
  }
  // It begins with a stroke. After that everything gets its turn, in any order.
  private next() {
    if (!this.bag.length) {
      this.bag = [...kinds];
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = floor(this.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
      if (this.bag.at(-1) === this.touch) this.bag.unshift(this.bag.pop()!);
    }
    this.touch = this.bag.pop()!;
    this.side = this.random() < .5 ? -1 : 1;
  }
  // From the middle of the head to where the palm is, `t` seconds into a touch.
  private place(t: number) {
    const { spot, toward, aside, side, head, nape } = this, rub = t * 29;
    switch (this.touch) {
      // From the brow down to the nape, and through the air back to the brow.
      case "stroke": {
        const u = t % 1.05 / 1.05, back = smoothstep(u, 0, .66) * (1 - smoothstep(u, .70, 1));
        spot.copy(toward).multiplyScalar(.07).setY(.150);
        spot.lerp(nape.sub(head).add(this.above), .8 * back);
        spot.y += .07 * sin(PI * smoothstep(u, .66, 1));
        return;
      }
      case "pat": spot.copy(toward).multiplyScalar(.03).setY(.150 + .055 * Math.abs(sin(t * PI / .3))); return;
      // Fingers in the fur between the ears.
      case "crown": spot.copy(toward).multiplyScalar(.01 + .026 * sin(rub)).addScaledVector(aside, .022 * cos(rub * .5)).setY(.146 + .006 * sin(rub)); return;
      case "ear": spot.copy(aside).multiplyScalar(.085 * side).addScaledVector(toward, .022 * sin(rub + 1.2)).setY(.075 + .013 * sin(rub)); return;
      // Down the side, just above the collar.
      case "neck": spot.copy(nape.sub(head)).multiplyScalar(.62).addScaledVector(aside, .105 * side).addScaledVector(toward, .020 * sin(rub));
        spot.y += .050 + .020 * cos(rub) + .025 * sin(t * 2.4); return;
      // Up from below, along the throat.
      case "chin": spot.copy(toward).multiplyScalar(.075 + .024 * sin(rub * .8)).setY(-.075 + .008 * cos(rub * .8)); return;
      default: this.touch satisfies never;
    }
  }
  // `weight` is how far down they are, and `t` how long they have been at it.
  sample(t: number, weight: number): NonNullable<RunPose["pickup"]> {
    const { pose, hero, dog, head, nape, toward, aside, spot, from, turn } = this, down = ease(weight, 0, 1);
    pose.engage = ease(weight, 0, .7);
    pose.reach = ease(weight, .15, 1);
    pose.crouch = .86 * down;
    pose.stretch = pose.reach;
    if (t < this.before) { this.touch = "stroke"; this.since = 0; this.bag.length = 0; }
    this.before = t;
    if (t - this.since > touches[this.touch]) { from.copy(spot); this.since = t; this.next(); }
    dog.head.getWorldPosition(head);
    dog.collar.getWorldPosition(nape);
    toward.copy(hero.root.position).sub(head).setY(0).normalize();
    aside.set(1, 0, 0).applyQuaternion(dog.head.getWorldQuaternion(turn)).setY(0).normalize();
    const age = t - this.since, over = this.since ? ease(age, 0, across) : 1;
    this.place(age);
    // It lifts off on the way, so as not to go through the ears.
    if (over < 1) spot.lerpVectors(from, spot, over).addScaledVector(toward, .05 * sin(PI * over)).setY(spot.y + .05 * sin(PI * over));
    pose.target.copy(head).add(spot);
    return { target: pose.target, weight: pose.crouch, dressing: pose };
  }
  bliss(): Bliss {
    const { touch, side } = this, sided = touch === "ear" || touch === "neck";
    return { nod: touch === "chin" ? .30 : touch === "neck" ? .10 : touch === "stroke" || touch === "crown" ? .06 : 0,
      tip: sided ? -.30 * side : 0, thump: sided ? 1 : 0 };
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
