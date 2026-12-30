import type { Object3D, Vector3 } from "three";
import { nextBoss } from "../bestiary";
import type { Cyclops as Giant } from "../cyclops";
import { CyclopsSpeech } from "../cyclopsSpeech";
import { FairyDialogue } from "../fairyDialogue";
import { fairyWords, fallenHeadLines, type FairyText, reminders } from "../fairyScript";
import { GrizzlyDialogue } from "../grizzlyDialogue";
import { grizzlyWords, type Moment } from "../grizzlyScript";
import { FairyTutorial } from "../fairyTutorial";
import type { GameSound } from "../gameSound";
import { liftSelectable } from "../keeperVisit";
import { cyclopsLives } from "../rules/cyclops";
import { centipedeLives } from "../rules/centipede";
import { chimeraLives } from "../rules/chimera";
import { grizzlyLives } from "../rules/grizzly";
import { missing } from "../rules/columns";
import type { Entity } from "../rules/ecs";
import { isHere, liftOf } from "../rules/fighter";
import { reviveReach } from "../rules/harm";
import { held } from "../rules/presence";
import { arena, Away, BossStory, Downed, GiftWalk, Knocked, Leaping, Lift, Position, Run, Runner, Staggered, Wave } from "../rules/schema";
import { now } from "../rules/time";
import { fixture } from "../rules/waves";
import { isBossWave } from "../waves";
import type { FighterView } from "./fighterView";
import type { LiftView } from "./liftView";
import type { Stage } from "./stage";

const el = (id: string) => document.getElementById(id)!, game = el("game");
const touch = () => game.dataset.controls === "touch";
const heads = ["Lion", "Ram", "Serpent"] as const;
// The keeper packs up this many seconds after she first mentions the time.
const hurrySeconds = 25;

// How things stand between this player and the room.
export interface Company {
  // Both are still in the clearing, before the run.
  gathering: boolean;
  // This browser has lost the room.
  offline: boolean;
}

// The fairy speaks to this player alone, about what they have just seen.
export class Guide {
  readonly dialogue: FairyDialogue;
  readonly grizzly: GrizzlyDialogue;
  // The fairy lets it finish before they speak of it.
  private lastWords = false;
  private readonly giant: CyclopsSpeech;
  private readonly tutorial = new FairyTutorial();
  private readonly toggle = el("tutorial-enabled") as HTMLInputElement;
  constructor(private readonly sound: GameSound) {
    this.dialogue = new FairyDialogue(el("fairy-speech"), sound);
    this.grizzly = new GrizzlyDialogue(el("grizzly-speech"), sound);
    this.giant = new CyclopsSpeech(el("giant-speech"), sound);
    this.toggle.checked = this.tutorial.enabled;
    this.toggle.onchange = () => {
      this.tutorial.setEnabled(this.toggle.checked);
      this.dialogue.clearTutorial();
      this.teach();
    };
  }
  reset() {
    this.dialogue.reset();
    this.giant.clear();
    this.grizzly.clear();
    this.lastWords = false;
    this.tutorial.reset();
    this.together = false;
  }

  private teach() {
    const lesson = this.tutorial.waveLesson(touch());
    if (!lesson) return false;
    this.dialogue.say(lesson, true);
    this.dialogue.queueTutorialPrompt(this.tutorial.movementPrompt(touch()));
    return true;
  }
  wave(number: number) {
    this.tutorial.enterWave(number, !!fixture().campaign);
    const elder = centipedeLives(), giant = cyclopsLives();
    // The bear speaks as soon as it comes, so its voice is fetched a wave early.
    if (isBossWave(number + 1) && nextBoss(BossStory.last.of(arena)) === "grizzly") this.sound.prepareGrizzly();
    if (grizzlyLives()) {
      // It introduces itself, and the fairy lets it finish.
      this.dialogue.clear();
    } else if (elder || giant || chimeraLives()) {
      this.dialogue.clear();
      this.dialogue.say(elder ? fairyWords.centipede : giant ? fairyWords.cyclops : fairyWords.boss);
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
  hunger(moment: Moment, pick: number, from: Vector3, speaker: () => Object3D | undefined) {
    this.grizzly.say(grizzlyWords[moment][pick], from, moment === "death" ? undefined : speaker, moment === "lure");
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
  giantBlinded() { this.dialogue.say(fairyWords.blinded); }
  giantFell() { this.dialogue.say(fairyWords.giantVictory); }
  revived() { this.dialogue.say(fairyWords.revived); }

  // ---- What the player should know about the other one
  // The partner was in the fight a moment ago.
  private together = false;
  private company(me: Entity, mate: Entity | undefined, { gathering, offline }: Company): FairyText | undefined {
    if (gathering) return;
    if (offline) return reminders.offline;
    if (!mate || Run.stage.of(arena) !== "playing") return;
    const both = isHere(mate);
    if (this.together && !both) this.dialogue.say(fairyWords.partnerLeft);
    this.together = both;
    if (!isHere(me)) return reminders.nextWave;
    if (held()) return reminders.standstill;
    if (!both) return;
    if (Downed.has(me)) return Downed.revival[me] > .02 ? reminders.wakingYou : reminders.down;
    if (Away.has(mate)) return reminders.partnerAway;
    if (Downed.has(mate)) return Downed.revival[mate] > .02 || Position.at(me).distanceTo(Position.at(mate)) < reviveReach
      ? reminders.wakingThem : reminders.partnerDown;
    const hurryAt = Wave.hurryAt[arena], visit = liftOf(me);
    if (missing(hurryAt) || hurryAt - now > hurrySeconds) return;
    return Lift.has(visit) && liftSelectable(Lift, visit) && !GiftWalk.has(me) ? reminders.partnerChose : reminders.partnerChoosing;
  }

  draw(me: Entity, view: FighterView, mate: { f: Entity; view: FighterView } | undefined, company: Company, lift: LiftView, stage: Stage, dt: number, giant?: Giant) {
    const { dialogue, tutorial } = this, { camera, canvas } = stage, visit = liftOf(me), collecting = GiftWalk.has(me);
    // There are no lessons before a run, or while somebody is on the ground.
    const listening = !company.gathering && !Downed.has(me) && !(mate && Downed.has(mate.f));
    dialogue.remind(this.company(me, mate?.f, company));
    if (Runner.velocity.at(me).lengthSq() > .5 && !collecting && !Leaping.has(me) && !Staggered.has(me) && !Knocked.has(me)) tutorial.moved();
    dialogue.setTutorialPrompt(listening && !collecting && Wave.has(arena) ? tutorial.prompt(touch(), Lift.has(visit) && liftSelectable(Lift, visit)) : undefined);
    this.grizzly.update(dt, camera, canvas.clientWidth, canvas.clientHeight);
    if (this.lastWords && !this.grizzly.speaking) {
      this.lastWords = false;
      dialogue.say(fairyWords.grizzlyVictory);
    }
    // The partner's fairy speaks to somebody who has none in the fight.
    dialogue.update(dt, (isHere(me) || !mate ? view : mate.view).fairy.root, camera, canvas.clientWidth, canvas.clientHeight,
      !tutorial.enabled && !!lift.keeper?.fairySpeaking && !collecting);
    this.giant.update(dt, giant, camera, canvas.clientWidth, canvas.clientHeight, dialogue.speaking);
  }
}
