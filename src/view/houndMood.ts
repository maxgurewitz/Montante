import { MathUtils } from "three";
import type { HoundNoise } from "../gameSound";

// What the dog makes of it all. It greets its fighter, growls at whoever comes
// close, frets when they are hurt, and dances when the field is won. Left alone
// it finds something to do. None of it touches the rules: it only shows and sounds.

const { damp } = MathUtils;
// How long each of its little scenes takes.
export const houndActs = { yawn: 1.5, scratch: 1.7, shake: .95, sniff: 1.9, drink: 2.7, bow: 1.5, chase: 3.2, howl: 2.5, beg: 3.1, tilt: 1.8 } as const;
export type HoundAct = keyof typeof houndActs;

export interface HoundScene {
  state: "heel" | "hunt" | "leap" | "come" | "leave" | "pet";
  // Its fighter is down beside it with a hand on its head.
  petted: boolean;
  // Its fighter kneels in front of it with the collar.
  collaring: boolean;
  speed: number;
  // How far away its fighter is, how fast they go, and what is left of them.
  apart: number; pace: number; health: number;
  downed: boolean; over: boolean;
  // It has just bitten somebody.
  bitten: boolean;
  // Whether anybody it would bite is close, and whether the field is won.
  danger: boolean; won: boolean;
  wet: boolean;
  // The keeper has laid out his gifts.
  gifts: boolean;
}
export interface HoundPose { act?: HoundAct; age: number; weight: number; sad: number; alert: number; lie: number; pant: number; joy: number; wag: number }

export class HoundMood {
  readonly pose: HoundPose = { age: 0, weight: 0, sad: 0, alert: 0, lie: 0, pant: 0, joy: 0, wag: 0 };
  // How long it has been left in peace.
  rest = 0;
  private act?: HoundAct;
  private soaked = false;
  // Water flies off as it shakes.
  drips = false;
  private winded = 0;
  private met = false;
  private asked = false;
  private settled = false;
  private sat = false;
  private last?: HoundScene;
  private glee = 0;
  // How long it stays proud of a bite.
  private proud = 0;
  // And of a field that is won.
  private happy = 0;
  // Left to itself the tail stirs for a moment, now and then.
  private stir = 0;
  private calm = 2;
  private tension = 0;
  private boredom = 3;
  private readonly wait = new Map<string, number>();
  private readonly due: { in: number; noise: HoundNoise; level: number }[] = [];

  constructor(private readonly say: (noise: HoundNoise, level: number) => void, private readonly random: () => number = Math.random) {}

  private play(act: HoundAct) {
    this.act = act;
    const { pose, due } = this;
    pose.act = act; pose.age = 0;
    const hear = (noise: HoundNoise, ...times: number[]) => { for (const time of times) due.push({ in: time, noise, level: 1 }); };
    const some = (chance: number) => this.random() < chance;
    switch (act) {
      case "yawn": hear("yawn", .15); return;
      case "scratch": if (some(.6)) hear("grumble", .3); if (some(.5)) hear("grumble", 1.55); return;
      case "bow": hear("yap", .35); hear(some(.5) ? "boof" : "talk", 1.05); return;
      case "chase": hear("yap", .1); hear("grumble", .9); hear("talk", 2.2); return;
      // Head up and mouth open, it cries for them.
      case "howl": hear("whine", .3); hear("yawn", 1.1); return;
      case "beg": hear(some(.25) ? "whine" : "talk", .8); hear(some(.5) ? "boof" : "grumble", 1.9); return;
      case "tilt": hear(some(.2) ? "whine" : "talk", .3); return;
      case "shake": if (some(.6)) hear(some(.5) ? "talk" : "grumble", .9); return;
      // These it does in silence, until there is a recording to go by.
      case "sniff": case "drink": return;
      default: act satisfies never;
    }
  }
  // Now and then, but not on top of the last time.
  private often(what: string, seconds: number) {
    if ((this.wait.get(what) ?? 0) > 0) return false;
    this.wait.set(what, seconds * (.75 + .5 * this.random()));
    return true;
  }
  private stop() { this.act = undefined; this.due.length = 0; }

  update(dt: number, scene: HoundScene) {
    const { pose, last, due } = this, { state, speed, danger, downed, over } = scene, still = speed < .5 && (state === "heel" || state === "come" || state === "pet");
    for (const [what, left] of this.wait) this.wait.set(what, left - dt);
    if (this.act && (pose.age += dt) > houndActs[this.act]) this.act = undefined;
    if (this.act !== "shake") this.drips = false;
    // If it is called away before it has shaken itself, it does so later.
    else if (this.drips && pose.age > .5) this.soaked = false;
    // Whatever it was up to, it drops when there is somewhere to be.
    // On its way to a hand it swallows the yap it had coming, too.
    if (state === "pet" || (this.act && !still)) this.stop();
    for (let i = due.length; i--;) if ((due[i].in -= dt) <= 0) this.say(due[i].noise, due.splice(i, 1)[0].level);

    this.rest = still && !danger ? this.rest + dt : 0;
    this.winded = Math.min(6, Math.max(0, this.winded + (speed > 4 ? 1.6 : -1) * dt));
    this.tension = danger ? 1.5 : Math.max(0, this.tension - dt);
    this.glee = Math.max(0, this.glee - dt);
    if (scene.wet) this.soaked = true;
    if (last && scene.won && !last.won) { this.glee = 9; this.happy = 7; }
    this.happy = danger ? 0 : Math.max(0, this.happy - dt);
    this.proud = last && scene.bitten && !last.bitten ? 3 : Math.max(0, this.proud - dt);
    if (last && !downed && !over && scene.health < last.health - 4 && this.often("fret", 3.5)) this.say("whine", .9);
    // Sometimes once is not enough. The first comes with the hunt itself.
    if (last && state === "hunt" && last.state !== "hunt" && this.random() < .35) {
      const again = .26 + .16 * this.random();
      due.push({ in: again, noise: this.random() < .7 ? "boof" : "bark", level: .9 });
      if (this.random() < .25) due.push({ in: again * 2.1, noise: "boof", level: .8 });
    }
    this.last = { ...scene };

    if (over || downed) this.fret(over, still);
    else if (danger) {
      if (state === "heel" && this.often("growl", 3.2)) {
        const mind = this.random();
        if (mind < .26) this.say("growl", .85); else if (mind < .37) this.say("boof", .9); else if (mind < .59) this.say("talk", .9); else this.say("grumble", 1);
      }
    } else if (still && !this.act) { if (pose.weight < .05 || scene.petted) this.amuse(scene); }
    else if (!still && state === "heel" && scene.pace > 4 && speed > 4 && this.often("gallop", 9)) {
      const mind = this.random();
      if (mind < .2) this.say("yap", .7); else if (mind < .4) this.say("boof", .75); else if (mind < .7) this.say("talk", .8); else this.say("grumble", .8);
    }

    const ease = (now: number, to: number, quickness: number) => damp(now, to, quickness, dt);
    pose.weight = ease(pose.weight, this.act ? 1 : 0, 9);
    pose.sad = ease(pose.sad, over || downed ? 1 : scene.health < 25 && !danger ? .5 : 0, 5);
    pose.alert = ease(pose.alert, this.tension > 0 && state !== "leap" ? 1 : 0, 8);
    pose.lie = ease(pose.lie, !this.act && !scene.petted && !scene.wet && (this.rest > 15 || (over && this.rest > 4)) ? 1 : 0, 4);
    pose.pant = ease(pose.pant, (this.winded > 1 || scene.petted) && !danger && still ? 1 : 0, 6);
    pose.joy = ease(pose.joy, this.glee > 0 || scene.collaring || scene.petted ? 1 : 0, 6);
    const wag = this.wagging(dt, scene);
    // It is quick to be glad and slow to get over it.
    pose.wag = ease(pose.wag, wag, wag > pose.wag ? 9 : 2.2);
    if (pose.weight < .02 && !this.act) pose.act = undefined;
  }
  // How hard its tail goes, from not at all to with the whole hind end.
  private wagging(dt: number, { state, speed, pace, apart, danger, health, downed, over, petted, collaring }: HoundScene) {
    if (downed || over) return 0;
    if (state === "leap") return .1;
    if (petted || this.proud > 0) return 1;
    if (this.happy > 0) return .9;
    if (!danger && (this.act === "bow" || this.act === "chase")) return .95;
    // Stiff and barely moving while it watches somebody.
    if (state === "hunt" || this.tension > 0) return .1;
    if (collaring) return .85;
    if (health < 25) return .08;
    if (this.act === "beg") return .7;
    if (state === "pet" || state === "come") return .65;
    if (this.act === "tilt") return .45;
    // They come over to it.
    if (speed < .5 && pace > .4 && apart < 3) return .55;
    if (speed > .5) return .32;
    if (this.stir > 0) this.stir -= dt;
    else if ((this.calm -= dt) < 0) { this.stir = .8 + 1.2 * this.random(); this.calm = 3 + 4 * this.random(); }
    return this.stir > 0 ? .42 : this.rest > 22 ? 0 : .07;
  }
  private fret(over: boolean, still: boolean) {
    if (this.act && this.act !== "howl") this.stop();
    if (this.act) return;
    // It cries after them as they are dragged away.
    if (!still) { if (over && this.often("cry", 2.2)) this.say("whine", .9); return; }
    if (over && this.often("howl", 7)) this.play("howl");
    else if (this.often("fret", 2.4)) this.say(this.random() < .6 ? "whine" : "talk", 1);
  }
  private amuse({ apart, pace, gifts, collaring, petted, wet, state }: HoundScene) {
    const { rest } = this;
    // Nothing is better than this. It says so now and then, low and content.
    // Its talk has barks in it.
    if (petted) {
      if (this.often("enjoy", 4)) this.say("grumble", .75);
      return;
    }
    // It has seen them stop for it.
    if (state === "pet") return;
    // It holds still for the collar, after a curious look at it.
    if (collaring) {
      if (state === "come" && !this.asked && rest > .25) { this.asked = true; this.play("tilt"); }
      return;
    }
    if (!this.met && apart < 4) { this.met = true; return this.play("bow"); }
    // It drinks where it stands, and shakes itself once it is out again.
    if (wet) { if (rest > .7 && this.often("drink", 8)) this.play("drink"); return; }
    if (this.soaked) { this.drips = true; return this.play("shake"); }
    // It sits down beside them and has something to say about it.
    if (rest > 1.2 && !this.sat) { this.sat = true; if (this.random() < .6) this.say(this.random() < .5 ? "talk" : "grumble", .85); }
    if (this.glee > 0) {
      this.glee = 0;
      return this.play(this.random() < .6 ? "chase" : "bow");
    }
    // Somebody who stands still is about to pet it.
    if (gifts && pace > .2 && rest > .3 && this.often("beg", 9)) return this.play("beg");
    if (rest > 15) { if (!this.settled) { this.settled = true; this.say("grumble", .8); this.wait.set("snore", 7); }
      else if (this.often("snore", 3.4)) this.say("snore", .8);
      return;
    }
    if (rest < this.boredom) return;
    this.boredom = rest + 2.6 + 2.6 * this.random();
    if (rest < 3.2) this.boredom = Math.max(this.boredom, 5);
    const choices: HoundAct[] = rest > 9 ? ["yawn", "yawn", "scratch", "tilt"] : ["tilt", "sniff", "scratch", "shake", "beg", "yawn"];
    this.play(choices[Math.floor(this.random() * choices.length)]);
  }
  // It has somewhere to be.
  roused() { this.settled = this.sat = false; this.boredom = 2.2 + 2 * this.random(); }
}
