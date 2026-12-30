import type { Object3D, Vector3 } from "three";
import { FairyDialogue } from "../fairyDialogue";
import { fairyWords, fallenHeadLines } from "../fairyScript";
import { GrizzlyDialogue } from "../grizzlyDialogue";
import { grizzlyWords, type Moment } from "../grizzlyScript";
import { FairyTutorial } from "../fairyTutorial";
import type { GameSound } from "../gameSound";
import { liftSelectable } from "../keeperVisit";
import { centipedeLives } from "../rules/centipede";
import { chimeraLives } from "../rules/chimera";
import { grizzlyLives } from "../rules/grizzly";
import type { Entity } from "../rules/ecs";
import { liftOf } from "../rules/fighter";
import { arena, GiftWalk, Knocked, Leaping, Lift, Runner, Staggered, Wave } from "../rules/schema";
import { fixture } from "../rules/waves";
import type { FighterView } from "./fighterView";
import type { LiftView } from "./liftView";
import type { Stage } from "./stage";

const el = (id: string) => document.getElementById(id)!, game = el("game");
const touch = () => game.dataset.controls === "touch";
const heads = ["Lion", "Ram", "Serpent"] as const;

// The fairy speaks to this player alone, about what they have just seen.
export class Guide {
  readonly dialogue: FairyDialogue;
  readonly grizzly: GrizzlyDialogue;
  // The fairy lets it finish before they speak of it.
  private lastWords = false;
  private readonly tutorial = new FairyTutorial();
  private readonly toggle = el("tutorial-enabled") as HTMLInputElement;
  constructor(sound: GameSound) {
    this.dialogue = new FairyDialogue(el("fairy-speech"), sound);
    this.grizzly = new GrizzlyDialogue(el("grizzly-speech"), sound);
    this.toggle.checked = this.tutorial.enabled;
    this.toggle.onchange = () => {
      this.tutorial.setEnabled(this.toggle.checked);
      this.dialogue.clearTutorial();
      this.teach();
    };
  }
  reset() { this.dialogue.clear(); this.grizzly.clear(); this.lastWords = false; this.tutorial.reset(); }

  private teach() {
    const lesson = this.tutorial.waveLesson(touch());
    if (!lesson) return false;
    this.dialogue.say(lesson, true);
    this.dialogue.queueTutorialPrompt(this.tutorial.movementPrompt(touch()));
    return true;
  }
  wave(number: number) {
    this.tutorial.enterWave(number, !!fixture().campaign);
    const elder = centipedeLives();
    if (grizzlyLives()) {
      // It introduces itself, and the fairy lets it finish.
      this.dialogue.clear();
    } else if (elder || chimeraLives()) {
      this.dialogue.clear();
      this.dialogue.say(elder ? fairyWords.centipede : fairyWords.boss);
    } else if (!this.teach()) this.dialogue.say(number === 1 ? fairyWords.firstPack : fairyWords.moreEnemies);
  }

  // ---- What just happened
  attacked() { this.dialogue.queueTutorialPrompt(this.tutorial.attacked(touch())); }
  headFell(head: number) { this.dialogue.say(fallenHeadLines[heads[head]]); }
  chimeraFell() {
    this.tutorial.bossDefeated();
    this.toggle.checked = this.tutorial.enabled;
    this.dialogue.clear();
    this.dialogue.say(fairyWords.victory);
  }
  hunger(moment: Moment, pick: number, from: Vector3, mouth?: Object3D) {
    this.grizzly.say(grizzlyWords[moment][pick], from, mouth);
    this.lastWords = moment === "death";
  }
  grizzlyRose() { this.dialogue.say(fairyWords.grizzly); }
  grizzlyFell() {
    this.tutorial.bossDefeated();
    this.toggle.checked = this.tutorial.enabled;
    this.dialogue.clear();
  }
  hush() { this.dialogue.clear(); }
  elderSplit() { this.dialogue.say(fairyWords.split); }
  elderBurst() { this.dialogue.say(fairyWords.elderVictory); }
  partnerDown() { this.dialogue.say(fairyWords.partnerDown); }
  revived() { this.dialogue.say(fairyWords.revived); }

  // `listening` is false while the fairy has no lessons to give.
  draw(me: Entity, view: FighterView, lift: LiftView, stage: Stage, dt: number, listening: boolean) {
    const { dialogue, tutorial } = this, { camera, canvas } = stage, visit = liftOf(me), collecting = GiftWalk.has(me);
    if (Runner.velocity.at(me).lengthSq() > .5 && !collecting && !Leaping.has(me) && !Staggered.has(me) && !Knocked.has(me)) tutorial.moved();
    dialogue.setTutorialPrompt(listening && Wave.has(arena) ? tutorial.prompt(touch(), Lift.has(visit) && liftSelectable(Lift, visit)) : undefined);
    this.grizzly.update(dt, camera, canvas.clientWidth, canvas.clientHeight);
    if (this.lastWords && !this.grizzly.speaking) {
      this.lastWords = false;
      dialogue.say(fairyWords.grizzlyVictory);
    }
    dialogue.update(dt, view.fairy.root, camera, canvas.clientWidth, canvas.clientHeight,
      !tutorial.enabled && !!lift.keeper?.fairySpeaking && !collecting);
  }
}
