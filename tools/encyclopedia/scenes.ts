import type { GiftId } from "../../src/rules/schema";
import type { Hand, Seen, Sight } from "./performer";

// How each entry of the encyclopedia is played for its recording. The player
// here sees the game and says what they want. performer.ts turns that into
// presses and drags, for a mouse and for thumbs, so one scene shows both.
export interface Scene {
  seed: number;
  // How much nearer than in the game it is filmed.
  lens: number;
  gifts?: readonly GiftId[];
  // Who is there, and how far to the right of the fighter and ahead of them.
  foes: readonly (readonly [species: string, right: number, ahead: number])[];
  play(sight: Sight): Generator<Hand, void>;
  // What is missing from this take, if anything. A recording that no longer
  // shows its subject must never be published.
  missing(seen: Seen): string | undefined;
}

function* wait(seconds: number, hand: Hand = {}) { for (let t = 0; t < seconds * 60; t++) yield hand; }
// Bring the mouse there, press, and let go.
function* strike(aim: () => readonly [number, number], also: Hand = {}) {
  for (let t = 0; t < 8; t++) yield { ...also, aim: aim() };
  for (let t = 0; t < 12; t++) yield { ...also, aim: aim(), attack: true };
}
// Run at the nearest one, leap, and come down on it.
function* slam(sight: Sight, from = 5) {
  const ahead = () => sight.toward(sight.foes[0]);
  while (sight.foes[0]?.distance > from) yield { move: ahead(), aim: ahead() };
  const move = ahead();
  yield* wait(.12, { move, aim: move, leap: true });
  yield* strike(() => move, { move });
}
const alive = ({ hurt }: Seen) => hurt ? "the fighter was hit" : undefined;

export const scenes: Record<string, Scene> = {
  "gale-gloves": {
    seed: 7, lens: 1.4, gifts: ["gale-gloves"],
    foes: [["wolf", 0, 5], ["wolf", 4, 3.5], ["crocodile", -4.5, 3], ["wolf", -2.5, -4], ["wolf", 3, -4.5]],
    *play() {
      const start = -Math.PI / 2;
      yield* wait(.7, { aim: [0, -1] });
      for (let t = 0; t < 4 * 60; t++) {
        const angle = start + 2 * Math.PI * 1.7 * t / 60;
        yield { aim: [Math.cos(angle), Math.sin(angle)], attack: true };
      }
      yield* wait(1.1);
    },
    missing: seen => !seen.whirled ? "no whirlwind" : seen.kills < 3 ? "fewer than three kills" : undefined,
  },
  "jumping-slam": {
    seed: 7, lens: 1.9, foes: [["crocodile", 1.2, 7]],
    *play(sight) {
      yield* wait(.6, { aim: sight.toward(sight.foes[0]) });
      yield* slam(sight);
      yield* wait(1.5);
    },
    missing: seen => !seen.slammed ? "no slam" : !seen.kills ? "the slam did not kill" : alive(seen),
  },
  jackal: {
    seed: 3, lens: 1, foes: [["jackal", 0, 8.5]],
    *play(sight) {
      const foe = () => sight.foes[0], aside = () => { const [x, y] = sight.toward(foe()); return [-y, x] as const; };
      while (foe() && !foe().attacking) yield { aim: sight.toward(foe()), unfilmed: true };
      // Watch the string for a while, then run across its aim.
      yield* wait(1.5, { aim: sight.toward(foe()) });
      while (foe() && !sight.arrows) yield { move: aside(), aim: sight.toward(foe()) };
      const move = aside();
      yield* wait(.15, { move, leap: true });
      while (sight.arrows) yield { move };
      // In, down on it, and out again before it strikes back.
      while (foe()) {
        yield* slam(sight, 4.4);
        yield* wait(.47);
        while (foe()?.distance < 4.6) { const [x, y] = sight.toward(foe()); yield { move: [-x, -y], aim: [x, y] }; }
      }
      yield* wait(1);
    },
    missing: seen => !seen.arrows ? "no arrow" : !seen.kills ? "the jackal lived" : alive(seen),
  },
};
