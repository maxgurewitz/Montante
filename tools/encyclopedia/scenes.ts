import type { GiftId } from "../../src/rules/schema";
import type { Feat, Foe, Hand, Seen, Sight } from "./performer";

// How each entry of the encyclopedia is played for its recording. The player
// here sees the game and says what they want. performer.ts turns that into
// presses and drags, for a mouse and for thumbs, so one scene shows both.
export interface Scene {
  // Where it is played. If that fails one day, the recorder looks for other ground.
  seed: number;
  // How much nearer than in the game it is filmed.
  lens: number;
  gifts?: readonly GiftId[];
  // Of 100, at the start.
  vitality?: number;
  // Who is there, and how far to the right of the fighter and ahead of them.
  foes: readonly (readonly [species: string, right: number, ahead: number])[];
  play(sight: Sight): Generator<Hand, void>;
  // What is missing from this take, if anything. A recording that no longer
  // shows its subject must never be published.
  missing(seen: Seen): string | undefined;
}

type Way = readonly [x: number, y: number];
const up: Way = [0, -1], right: Way = [1, 0];
const nearest = (sight: Sight): Foe | undefined => sight.foes[0];
const ahead = (sight: Sight) => sight.toward(nearest(sight));
const away = (sight: Sight): Way => { const [x, y] = ahead(sight); return [-x, -y]; };
const aside = (sight: Sight, way = 1): Way => { const [x, y] = ahead(sight); return [-y * way, x * way]; };

function* wait(seconds: number, hand: Hand = {}) { for (let t = 0; t < seconds * 60; t++) yield hand; }
// Bring the mouse there, press, and let go.
function* strike(aim: () => Way, also: Hand = {}) {
  for (let t = 0; t < 8; t++) yield { ...also, aim: aim() };
  for (let t = 0; t < 12; t++) yield { ...also, aim: aim(), attack: true };
}
// Run at the nearest one, leap, and come down on it.
function* slam(sight: Sight, from = 5) {
  while (nearest(sight)!?.distance > from) yield { move: ahead(sight), aim: ahead(sight) };
  const move = ahead(sight);
  yield* wait(.12, { move, aim: move, leap: true });
  yield* strike(() => move, { move });
}
const danger = (sight: Sight) => sight.foes.find(foe => foe.due < .36 && foe.distance < 6);
// Fight until nobody is left. Whoever is about to land a blow is dodged, and
// answered while they recover. With `meet`, once they have been dodged, the
// blade goes out this many seconds ahead of the next blow, to get there first.
function* fight(sight: Sight, { reach = 2.5, patient = false, meet = 0 } = {}) {
  let dodged = !patient;
  // Let them show their attack first.
  while (patient && nearest(sight) && !sight.foes.some(foe => foe.attacking)) yield { aim: ahead(sight), unfilmed: nearest(sight)!.distance > 6 };
  while (nearest(sight)) {
    const threat = danger(sight), { distance, attacking, due } = nearest(sight)!;
    if (sight.helpless || sight.leaping) yield {};
    else if (threat) {
      const [x, y] = sight.toward(threat), move: Way = [-y, x];
      yield* wait(.08, { move, leap: true });
      while (sight.leaping) yield { move };
      dodged = nearest(sight)?.due === Infinity;
    }
    else if (meet && dodged) {
      if (attacking && due < meet && distance < 5) {
        // Off the spot, or the step of the stroke carries them into the blow.
        yield* wait(.2, { move: away(sight), aim: ahead(sight) });
        yield* strike(() => ahead(sight));
        while (sight.swinging) yield { aim: ahead(sight) };
      } else yield { aim: ahead(sight) };
    }
    // A blow stops most attacks, if there is time for one.
    else if (attacking && due > .8 && distance < reach && dodged) yield* strike(() => ahead(sight));
    // It has begun, or has another blow to come. Stay clear of it.
    else if (attacking && due < Infinity) yield distance < 3 && due > .6 && patient ? { move: away(sight), aim: ahead(sight) } : { aim: ahead(sight) };
    else if (distance > 3.4 && distance < 4.8) yield* slam(sight);
    else if (distance > reach) yield { move: ahead(sight), aim: ahead(sight) };
    else {
      yield* strike(() => ahead(sight));
      while (sight.swinging && !danger(sight)) yield { aim: ahead(sight) };
    }
  }
  yield* wait(.9);
}

// Step up and cut down whoever is there, with nothing but the sword.
function* cutDown(sight: Sight, reach = 4) {
  while (nearest(sight)) {
    while (nearest(sight)!?.distance > reach) yield { move: ahead(sight) };
    if (nearest(sight)) yield* strike(() => ahead(sight));
    while (sight.swinging) yield {};
  }
  yield* wait(.9);
}

const plain = (seen: Seen) => seen.feats.slam || seen.feats["back slam"] ? "it was a slam" : undefined;
const needs = (seen: Seen, feats: readonly Feat[], kills = 0) => {
  const absent = feats.filter(feat => !seen.feats[feat]);
  return absent.length ? "no " + absent.join(", no ") : seen.kills < kills ? `${seen.kills} of ${kills} kills` : undefined;
};
const unhurt = (seen: Seen) => seen.hurt ? "the fighter was hit" : undefined;

export const scenes: Record<string, Scene> = {
  // ---- Items
  "feathered-moccasins": {
    seed: 7, lens: 1.25, gifts: ["feathered-moccasins"], foes: [],
    *play() {
      yield* wait(.3);
      yield* wait(1.7, { move: [1, 0] });
      // Around in a tight circle at full speed, and off the other way.
      for (let t = 0; t < 72; t++) yield { move: [Math.cos(t / 72 * 2 * Math.PI), -Math.sin(t / 72 * 2 * Math.PI)] };
      yield* wait(.5, { move: [1, 0] });
      yield* wait(1.4, { move: [-1, 0] });
      yield* wait(.6);
    },
    missing: seen => seen.speed < 7.6 ? "no faster than without them" : undefined,
  },
  "feather-cloak": {
    seed: 7, lens: 1.15, gifts: ["feather-cloak"], foes: [],
    *play(sight) {
      yield* wait(.3);
      yield* wait(.8, { move: [1, 0] });
      yield* wait(.2, { move: [1, 0], leap: true });
      while (sight.leaping && !sight.falling) yield { move: [1, 0] };
      yield* wait(.12, { move: [1, 0], leap: true });
      // Hold on for the way down, and lean into a wide curve.
      for (let t = 0; sight.leaping; t++) yield { move: [Math.cos(t / 60), -Math.sin(t / 60)], leap: true };
      yield* wait(.8);
    },
    missing: seen => needs(seen, ["second leap", "glide"]),
  },
  "sanguine-amethyst": {
    seed: 5, lens: 1.6, gifts: ["sanguine-amethyst"], vitality: 35, foes: [["wolf", .6, 4], ["wolf", 3.6, 4.5]],
    *play(sight) {
      yield* wait(.3, { aim: ahead(sight) });
      yield* fight(sight, { reach: 2.7 });
      yield* wait(.7);
    },
    missing: seen => needs(seen, ["healed"], 2),
  },
  "gale-gloves": {
    seed: 7, lens: 1.4, gifts: ["gale-gloves"],
    foes: [["wolf", 0, 5], ["wolf", 4, 3.5], ["crocodile", -4.5, 3], ["wolf", -2.5, -4], ["wolf", 3, -4.5]],
    *play() {
      const start = -Math.PI / 2;
      yield* wait(.7, { aim: up });
      // One circle, and then the stick is only held.
      for (let t = 0; t < 4 * 60; t++) {
        const angle = start + 2 * Math.PI * Math.min(1.1, 1.7 * t / 60);
        yield { aim: [Math.cos(angle), Math.sin(angle)], attack: true };
      }
      yield* wait(1.1);
    },
    missing: seen => needs(seen, ["whirl"], 3),
  },
  wheellock: {
    seed: 5, lens: 1.1, gifts: ["wheellock"], foes: [["wolf", 9.5, 0], ["wolf", 11.5, .2], ["wolf", 13.5, 0]],
    *play(sight) {
      yield* wait(.3, { aim: right });
      yield* wait(2.35, { aim: right, attack: true });
      yield* wait(.15, { aim: ahead(sight), attack: true });
      yield* wait(1.7);
    },
    missing: seen => needs(seen, ["shot"], 2),
  },
  "cinder-bombs": {
    seed: 7, lens: 1.3, gifts: ["cinder-bombs"], foes: [["wolf", 4.6, 1], ["wolf", 4.8, -.9], ["hyena", 6, 0]],
    *play(sight) {
      yield* wait(.35, { aim: ahead(sight) });
      yield* wait(.12, { aim: ahead(sight), leap: true });
      yield* wait(.2, { aim: ahead(sight), attack: true });
      yield* wait(2);
    },
    missing: seen => needs(seen, ["bombs"], 2),
  },
  "berserker-armbands": {
    seed: 5, lens: 1.5, gifts: ["berserker-armbands"], vitality: 40, foes: [["crocodile", 0, 3.6], ["wolf", 3.4, 3.4], ["wolf", -3.6, 3]],
    *play(sight) {
      yield* wait(.3, { aim: ahead(sight) });
      yield* fight(sight, { reach: 2.8 });
    },
    missing: seen => needs(seen, ["rage"], 3),
  },
  "grafted-point": {
    seed: 3, lens: 1.6, gifts: ["grafted-point"], foes: [["wolf", .5, 5.5], ["wolf", 9, 8]],
    *play(sight) {
      yield* wait(.3, { aim: ahead(sight) });
      yield* fight(sight, { reach: 3.5 });
    },
    missing: seen => needs(seen, [], 2) ?? unhurt(seen),
  },
  "dog-collar": {
    seed: 5, lens: 1.25, gifts: ["dog-collar"], foes: [["wolf", 14, .5]],
    *play(sight) {
      while (sight.hound > 2.5) yield { unfilmed: true };
      while (nearest(sight)) yield { aim: ahead(sight) };
      yield* wait(2);
    },
    missing: seen => needs(seen, ["bite"], 1) ?? unhurt(seen),
  },

  // ---- Moves
  "aimed-cuts": {
    seed: 5, lens: 1.7, foes: [["hyena", 0, 5], ["hyena", 6.5, 1]],
    *play(sight) {
      yield* wait(.3, { aim: ahead(sight) });
      yield* cutDown(sight);
    },
    missing: seen => needs(seen, ["cut"], 2) ?? unhurt(seen) ?? plain(seen),
  },
  "full-turn": {
    seed: 3, lens: 1.6, foes: [["wolf", -5.5, 0]],
    *play(sight) {
      // It runs after them, and they turn on it.
      yield* wait(.8, { move: [1, 0] });
      while (nearest(sight)) {
        yield* strike(() => ahead(sight));
        while (sight.swinging) yield {};
        while (nearest(sight) && !sight.swinging && nearest(sight)!.distance > 3) yield { move: away(sight) };
      }
      yield* wait(.9);
    },
    missing: seen => needs(seen, ["turn"], 1) ?? unhurt(seen) ?? plain(seen),
  },
  "chained-strikes": {
    seed: 5, lens: 1.5, foes: [["bull", 0, 4.2]],
    *play(sight) {
      yield* wait(.3, { aim: ahead(sight) });
      while (nearest(sight)!?.distance > 2.8) yield { move: ahead(sight), aim: ahead(sight) };
      while (nearest(sight)) {
        yield* strike(() => ahead(sight));
        yield* wait(.25, { aim: ahead(sight) });
      }
      yield* wait(1);
    },
    missing: seen => needs(seen, [], 1) ?? unhurt(seen),
  },
  sprint: {
    seed: 7, lens: 1.3, foes: [["wolf", 14, 0]],
    *play(sight) {
      yield* wait(.3);
      yield* wait(2.2, { move: [-1, 0] });
      while (nearest(sight)!?.distance > 4.6) yield { move: ahead(sight), aim: ahead(sight) };
      yield* strike(() => ahead(sight), { move: ahead(sight) });
      yield* wait(.4, { move: [1, 0] });
      yield* wait(1);
    },
    missing: seen => seen.speed < 7 ? "never reached a sprint" : needs(seen, [], 1),
  },
  leap: {
    seed: 3, lens: 1.6, foes: [["wolf", 0, 6]],
    *play(sight) { yield* fight(sight, { patient: true }); },
    missing: seen => needs(seen, ["attacked"], 1) ?? unhurt(seen),
  },
  "jumping-slam": {
    seed: 7, lens: 1.9, foes: [["hyena", 1.2, 7]],
    *play(sight) {
      yield* wait(.6, { aim: ahead(sight) });
      yield* slam(sight);
      yield* wait(1.5);
    },
    missing: seen => needs(seen, ["slam"], 1) ?? unhurt(seen),
  },
  "back-slam": {
    seed: 8, lens: 1.8, foes: [["wolf", 0, 5]],
    *play(sight) {
      while (!danger(sight)) yield { aim: ahead(sight) };
      yield* wait(.1, { aim: ahead(sight), leap: true });
      yield* strike(() => ahead(sight));
      yield* wait(1.5);
    },
    missing: seen => needs(seen, ["back slam"], 1) ?? unhurt(seen),
  },
  "recovery-roll": {
    seed: 7, lens: 1.4, foes: [["turkey-vulture", 0, 6]],
    *play(sight) {
      while (!sight.acid) yield { aim: ahead(sight), unfilmed: !nearest(sight)?.attacking };
      while (sight.thrown === undefined) yield { aim: ahead(sight) };
      while (sight.thrown !== undefined && sight.thrown < .5) yield {};
      yield* wait(.12, { leap: true });
      yield* wait(1.6);
    },
    missing: seen => needs(seen, ["thrown", "roll"]),
  },

  // ---- Enemies
  minotaur: {
    seed: 7, lens: 1.2, foes: [["bull", 0, 7.5]],
    *play(sight) { yield* fight(sight, { patient: true }); },
    missing: seen => needs(seen, ["attacked"], 1) ?? unhurt(seen),
  },
  crocodile: {
    seed: 8, lens: 1.5, foes: [["crocodile", 0, 6]],
    *play(sight) { yield* fight(sight, { patient: true }); },
    missing: seen => needs(seen, ["attacked"], 1) ?? unhurt(seen),
  },
  ram: {
    seed: 7, lens: 1.5, foes: [["goat", 0, 6]],
    *play(sight) { yield* fight(sight, { patient: true }); },
    missing: seen => needs(seen, ["attacked"], 1) ?? unhurt(seen),
  },
  wolf: {
    seed: 11, lens: 1.5, foes: [["wolf", 0, 7], ["wolf", 3, 9]],
    *play(sight) { yield* fight(sight, { patient: true }); },
    missing: seen => needs(seen, ["attacked"], 2) ?? unhurt(seen),
  },
  hyena: {
    seed: 7, lens: 1.6, foes: [["hyena", 6, 0]],
    *play(sight) { yield* fight(sight, { patient: true, meet: .8 }); },
    missing: seen => needs(seen, ["attacked"], 1) ?? unhurt(seen),
  },
  monkey: {
    seed: 5, lens: 1.4, foes: [["monkey", 0, 7]],
    *play(sight) {
      while (!sight.shots) yield { aim: ahead(sight), unfilmed: !nearest(sight)?.attacking };
      while (sight.shots) yield { move: aside(sight), aim: ahead(sight) };
      yield* fight(sight);
    },
    missing: seen => needs(seen, ["missile"], 1),
  },
  jackal: {
    seed: 3, lens: 1, foes: [["jackal", 0, 8.5]],
    *play(sight) {
      while (!nearest(sight)?.attacking) yield { aim: ahead(sight), unfilmed: true };
      // Watch the string for a while, then run across its aim.
      yield* wait(1.5, { aim: ahead(sight) });
      while (nearest(sight) && !sight.shots) yield { move: aside(sight), aim: ahead(sight) };
      const move = aside(sight);
      yield* wait(.15, { move, leap: true });
      while (sight.shots) yield { move };
      // In, down on it, and out again before it strikes back.
      while (nearest(sight)) {
        yield* slam(sight, 4.4);
        yield* wait(.47);
        while (nearest(sight)!?.distance < 4.6) yield { move: away(sight), aim: ahead(sight) };
      }
      yield* wait(1);
    },
    missing: seen => needs(seen, ["missile"], 1) ?? unhurt(seen),
  },
  "turkey-vulture": {
    seed: 5, lens: 1.3, foes: [["turkey-vulture", 0, 6]],
    *play(sight) {
      while (!sight.acid) yield { aim: ahead(sight), unfilmed: !nearest(sight)?.attacking };
      while (sight.acid && nearest(sight)?.attacking) yield { move: aside(sight), aim: ahead(sight) };
      yield* slam(sight);
      yield* fight(sight);
    },
    missing: seen => needs(seen, ["acid"], 1),
  },
  chimera: {
    seed: 7, lens: 1.25, foes: [["chimera", 0, 11]],
    *play(sight) {
      while (sight.entering) yield { aim: ahead(sight), unfilmed: true };
      yield* boss(sight, 3.4);
    },
    missing: seen => needs(seen, ["attacked"]) ?? (seen.wounded < 2 ? "it was barely hurt" : undefined),
  },
  centipede: {
    seed: 7, lens: 1, foes: [["centipede", 0, 12]],
    *play(sight) {
      while (sight.entering) yield { aim: ahead(sight), unfilmed: true };
      yield* boss(sight, 2.4);
    },
    missing: seen => needs(seen, ["split"]),
  },
  cyclops: {
    seed: 7, lens: 1.35, foes: [["cyclops", 0, 12]],
    *play(sight) {
      while (sight.entering) yield { aim: ahead(sight), unfilmed: true };
      yield* boss(sight, 3.4);
    },
    missing: seen => needs(seen, ["attacked"]) ?? (seen.wounded < 2 ? "it was barely hurt" : undefined),
  },
  grizzly: {
    seed: 7, lens: 1.35, foes: [["grizzly", 0, 14]],
    *play(sight) {
      while (sight.entering) yield { aim: ahead(sight), unfilmed: true };
      yield* boss(sight, 3.4);
    },
    missing: seen => needs(seen, ["attacked"]) ?? (seen.wounded < 2 ? "it was barely hurt" : undefined),
  },
};

// Eleven seconds of a longer fight: get out of the way of each attack, and
// come back in behind it.
function* boss(sight: Sight, reach: number) {
  const until = sight.seconds + 11;
  while (sight.seconds < until && nearest(sight)) {
    const foe = nearest(sight)!;
    if (sight.helpless) yield {};
    else if (foe.species !== "centipede" && foe.attacking) {
      yield* wait(.3, { move: aside(sight), aim: ahead(sight) });
      yield* wait(.1, { move: aside(sight), leap: true });
      while (sight.leaping) yield { move: aside(sight) };
      yield* strike(() => ahead(sight), { move: ahead(sight) });
    } else if (foe.distance > reach + 2.5) yield* slam(sight, reach + 2.4);
    else if (foe.distance > reach) yield { move: ahead(sight), aim: ahead(sight) };
    else yield* strike(() => ahead(sight), { move: aside(sight) });
  }
  yield* wait(.4);
}
