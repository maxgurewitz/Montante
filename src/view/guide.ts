import { FairyDialogue } from "../fairyDialogue";
import { fairyWords, fallenHeadLines } from "../fairyScript";
import { FairyTutorial } from "../fairyTutorial";
import type { GameSound } from "../gameSound";
import { liftSelectable } from "../keeperVisit";
import { centipedeLives } from "../rules/centipede";
import { chimeraLives } from "../rules/chimera";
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
  private readonly tutorial = new FairyTutorial();
  private readonly toggle = el("tutorial-enabled") as HTMLInputElement;
  constructor(sound: GameSound) {
    this.dialogue = new FairyDialogue(el("fairy-speech"), sound);
    this.toggle.checked = this.tutorial.enabled;
    this.toggle.onchange = () => {
      this.tutorial.setEnabled(this.toggle.checked);
      this.dialogue.clearTutorial();
      this.teach();
    };
  }
  reset() { this.dialogue.clear(); this.tutorial.reset(); }

  private teach() {
    const lesson = this.tutorial.waveLesson(touch());
    if (!lesson) return false;
    this.dialogue.say(lesson, true);
    this.dialogue.queueTutorialPrompt(this.tutorial.movementPrompt(touch()));
    return true;
  }
  wave(number: number) {
    const { campaign, id, wave } = fixture();
    // Her speech would cover the ram, and its warning is what there is to see.
    if (id === "ram-headbutt") { this.dialogue.clear(); return; }
    this.tutorial.enterWave(number, !!campaign);
    // The wave lesson covers the whole cast in landscape on small screens.
    if (id === "turkey-vulture" && number === wave) return;
    const elder = centipedeLives();
    if (elder || chimeraLives()) {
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
    this.chimeraIsDead();
  }
  chimeraIsDead() {
    this.dialogue.clear();
    this.dialogue.say(fairyWords.victory);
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
    dialogue.update(dt, view.fairy.root, camera, canvas.clientWidth, canvas.clientHeight,
      !tutorial.enabled && !!lift.keeper?.fairySpeaking && !collecting);
  }
}
