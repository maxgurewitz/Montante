import { Vector3, type PerspectiveCamera } from "three";
import type { Cyclops as Giant } from "./cyclops";
import { giantWords, type GiantOccasion, type GiantText } from "./cyclopsScript";
import type { GameSound } from "./gameSound";
import { Cyclops, cyclops, living } from "./rules/schema";
import { placeBubble } from "./speechBubble";

const mouthRate = 15;
// He is a creature of few words. After a line he keeps quiet for at least this
// long, unless something happens to him, and longer before he talks to himself.
const silence = 7, musing = [16, 12] as const;

// The Mistaken Cyclops talks to himself about whoever he is trying to squash.
// This watches what he does, and picks something for him to say about it.
export class CyclopsSpeech {
  private readonly anchor = new Vector3();
  private readonly bags = new Map<GiantOccasion, GiantText[]>();
  private current?: { mouth: string; age: number; length: number };
  private state = "";
  private wince = 0;
  private quiet = 0;
  private chatter: number = musing[0];
  private won = false;

  constructor(private readonly bubble: HTMLElement, private readonly sound: GameSound) {}

  clear() {
    this.finish();
    this.state = "";
    this.wince = this.quiet = 0;
    this.chatter = musing[0];
    this.won = false;
  }
  private finish() {
    if (this.current) this.sound.stopGiantVoice();
    this.current = undefined;
    this.bubble.hidden = true;
  }

  // Say every line for an occasion once before any of them comes round again.
  private pick(occasion: GiantOccasion) {
    let bag = this.bags.get(occasion);
    if (!bag?.length) this.bags.set(occasion, bag = [...giantWords[occasion]]);
    return bag.splice(Math.floor(Math.random() * bag.length), 1)[0];
  }
  // What happens to him cuts in on whatever he was saying. The rest waits for
  // a gap, and is dropped if there isn't one.
  private say(giant: Giant, occasion: GiantOccasion, chance: number, sudden = false) {
    if (Math.random() > chance || !sudden && (this.current || this.quiet > 0)) return;
    this.finish();
    const text = this.pick(occasion), [duration, mouth] = this.sound.giantLine(text, giant.head);
    this.current = { mouth, age: 0, length: Math.max(duration + .15, 1.2 + text.length / 18) };
    this.bubble.textContent = text;
    this.bubble.hidden = false;
    this.chatter = musing[0] + musing[1] * Math.random();
  }

  private notice(giant: Giant, dt: number) {
    const c = cyclops, state = Cyclops.state.of(c), move = Cyclops.move.of(c), was = this.state, blind = Cyclops.blind[c] === 1;
    const wince = Cyclops.wince[c], smarts = wince > this.wince + .3;
    this.wince = wince;
    this.state = state;
    if (state === "dying") {
      if (was !== state) this.say(giant, "dies", 1, true);
      return;
    }
    if (!living.standing.count) {
      if (!this.won && state === "roam") {
        this.won = true;
        this.say(giant, "wins", 1, true);
      }
      return;
    }
    if (state !== was) {
      if (was === "rise") this.say(giant, "wakes", 1, true);
      else if (state === "attack") this.say(giant, move === "rush" ? "grab" : move, .25);
      else if (state === "hold") this.say(giant, "holds", .6);
      else if (state === "throw") this.say(giant, "throws", .4);
      else if (state === "recoil") this.say(giant, "pried", 1, true);
      else if (state === "clutch") this.say(giant, "blinded", 1, true);
      else if (state === "stunned") this.say(giant, "stunned", 1, true);
      else if (was === "attack") {
        if (living.fighters.first && [...living.fighters].some(who => Cyclops.struck.has(c, who))) this.say(giant, "hits", .4);
        else this.say(giant, "misses", .15);
      }
    } else if (smarts) this.say(giant, "hurt", .08);
    if (state !== "roam") return;
    this.chatter -= dt;
    if (this.chatter <= 0) this.say(giant, blind ? "blind" : "hunts", 1);
  }

  // `hushed` while the fairy is speaking: he only talks over her if it hurts.
  update(dt: number, giant: Giant | undefined, camera: PerspectiveCamera, width: number, height: number, hushed: boolean) {
    if (!giant || !Cyclops.has(cyclops)) {
      if (this.state) this.clear();
      return;
    }
    this.sound.expectGiant();
    this.quiet = Math.max(hushed ? .4 : 0, this.quiet - dt);
    this.notice(giant, dt);
    const { current } = this;
    giant.speech = current ? Number(current.mouth[Math.floor(current.age * mouthRate)] ?? 0) / 9 : 0;
    if (!current) return;
    current.age += dt;
    if (current.age >= current.length) {
      this.finish();
      this.quiet = silence;
      return;
    }
    giant.head.localToWorld(this.anchor.set(0, 1.75, 0));
    const away = Math.max(1, this.anchor.distanceTo(camera.position)), metre = height * camera.zoom / (2 * Math.tan(camera.fov * Math.PI / 360) * away);
    placeBubble(this.bubble, this.anchor, camera, width, height, 1.05 * metre);
  }
}
