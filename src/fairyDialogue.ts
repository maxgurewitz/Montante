import { Vector3, type Camera, type Object3D } from "three";
import { fairyWords, type FairyText } from "./fairyScript";
import type { GameSound } from "./gameSound";
import { placeBubble } from "./speechBubble";

interface Line {
  text: FairyText;
  tutorial?: boolean;
}

const invitation: Line = {text: fairyWords.invitation};
// A reminder has to hold this long before she speaks, and she lets this long go
// by before she says the same one again.
const settling = .3, patience = 12;

export class FairyDialogue {
  get speaking() { return !!this.current; }
  private readonly anchor = new Vector3();
  private pending: Line[] = [];
  private prompt?: Line;
  private promptSpoken = false;
  private current?: Line;
  private explanation?: Line;
  private remaining = 0;
  private invitationSpoken = false;
  private reminder?: Line;
  private clock = 0;
  private demanded = 0;
  private demandsAgain = 0;
  private reminderSince = 0;
  private readonly reminded = new Map<FairyText, number>();

  constructor(private readonly bubble: HTMLElement, private readonly sound: GameSound) {}

  say(text: FairyText, tutorial = false) {
    this.dismissInvitation();
    if (this.current && this.current === this.prompt) this.finishLine();
    this.pending.push({text, tutorial});
  }

  explain(text: FairyText) {
    if (this.current?.text === text) return;
    if (this.current) this.finishLine();
    this.explanation = {text};
  }

  // Over anything else, in other words each time, but not twice in one breath.
  demand(lines: readonly FairyText[]) {
    if (this.clock < this.demandsAgain) return;
    this.demandsAgain = this.clock + 5;
    this.explain(lines[this.demanded++ % lines.length]);
  }

  private finishLine() {
    this.current = undefined;
    this.bubble.hidden = true;
    this.sound.stopFairyVoice();
  }

  // Something that stays true for a while, such as a partner on the ground. It
  // comes before the queue and any lesson. Call this each frame with whatever
  // holds then. A line that no longer holds stops at once.
  remind(text?: FairyText) {
    if (text === this.reminder?.text) return;
    if (this.current && this.current === this.reminder) this.finishLine();
    this.reminder = text ? {text} : undefined;
    this.reminderSince = this.clock;
  }
  private get reminderDue() {
    const {reminder, clock} = this;
    return !!reminder && this.current !== reminder && clock - this.reminderSince >= settling &&
      clock - (this.reminded.get(reminder.text) ?? -Infinity) >= patience;
  }

  dismissInvitation() {
    if (this.current === invitation) this.finishLine();
  }

  queueTutorialPrompt(text?: FairyText) {
    if (text && !(text === this.prompt?.text && this.promptSpoken)) this.pending.push({text, tutorial: true});
  }

  setTutorialPrompt(text?: FairyText) {
    if (text === this.prompt?.text) return;
    if (this.current && (this.current === this.prompt || this.current === invitation)) this.finishLine();
    this.prompt = text ? {text, tutorial: true} : undefined;
    this.promptSpoken = false;
  }

  clearTutorial() {
    this.setTutorialPrompt(undefined);
    this.pending = this.pending.filter(line => !line.tutorial);
    if (this.current?.tutorial) this.finishLine();
  }

  clear() {
    this.prompt = undefined;
    this.promptSpoken = false;
    this.pending.length = 0;
    this.explanation = undefined;
    this.invitationSpoken = false;
    this.finishLine();
  }

  // Another run: nothing she was coming back to matters any more.
  reset() {
    this.clear();
    this.remind(undefined);
    this.reminded.clear();
  }

  update(dt: number, fairy: Object3D, camera: Camera, width: number, height: number, inviting: boolean) {
    this.clock += dt;
    if (!inviting) this.invitationSpoken = false;
    const reminding = this.reminderDue;
    if (reminding && this.current && (this.current === invitation || this.current.tutorial)) this.finishLine();
    if (this.current === invitation) {
      if (!inviting) this.finishLine();
    } else if (this.current && this.current !== this.prompt) {
      this.remaining -= dt;
      if (this.remaining <= 0) this.finishLine();
    }
    if (!this.current && !reminding && !this.explanation && !this.pending.length && !this.prompt && (!inviting || this.invitationSpoken)) return;

    if (!this.current) {
      const next = this.explanation ?? (reminding ? this.reminder! : this.pending.shift() ?? this.prompt ?? invitation);
      if (next === this.reminder) this.reminded.set(next.text, this.clock);
      // A queued control lesson stays pinned if the action is still outstanding.
      this.current = this.prompt && next.tutorial && next.text === this.prompt.text ? this.prompt : next;
      this.explanation = undefined;
      if (this.current === invitation) this.invitationSpoken = true;
      this.remaining = Math.max(2.25, .8 + this.current.text.length / 16);
      this.bubble.hidden = false;
      this.bubble.textContent = this.current.text;
      if (this.current !== this.prompt || !this.promptSpoken) {
        const duration = this.sound.fairyLine(this.current.text, fairy);
        this.remaining = Math.max(this.remaining, duration + .12);
      }
      if (this.current === this.prompt) this.promptSpoken = true;
    }

    fairy.getWorldPosition(this.anchor);
    this.anchor.y += .16;
    placeBubble(this.bubble, this.anchor, camera, width, height);
  }
}
