import { MathUtils, Vector3, type Camera, type Object3D } from "three";
import { fairyWords, type FairyText } from "./fairyScript";
import type { GameSound } from "./gameSound";

interface Line {
  text: FairyText;
  tutorial?: boolean;
}

const invitation: Line = {text: fairyWords.invitation};
// A reminder has to hold this long before she speaks, and she lets this long go
// by before she says the same one again.
const settling = .3, patience = 12;

export class FairyDialogue {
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

    camera.updateMatrixWorld();
    fairy.getWorldPosition(this.anchor);
    this.anchor.y += .16;
    // The keeper can hold the camera while the fairy follows a distant fighter.
    // Pin the caption at the near edge if she passes behind the camera.
    this.anchor.applyMatrix4(camera.matrixWorldInverse);
    const behind = this.anchor.z >= 0;
    this.anchor.z = -Math.max(.001, Math.abs(this.anchor.z));
    this.anchor.applyMatrix4(camera.projectionMatrix);
    if (behind) this.anchor.y = -1;
    const screenX = MathUtils.clamp(this.anchor.x, -1, 1);
    const x = (1 + screenX) * width * .5;
    const y = (1 - MathUtils.clamp(this.anchor.y, -1, 1)) * height * .5;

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

    const box = this.bubble.offsetWidth, h = this.bubble.offsetHeight;
    const left = MathUtils.clamp(x - box * .5, 10, width - box - 10);
    const below = y - h - 10 < 8;
    const top = MathUtils.clamp(below ? y + 10 : y - h - 10, 8, height - h - 8);
    this.bubble.classList.toggle("below", below);
    this.bubble.style.left = left + "px";
    this.bubble.style.top = top + "px";
    this.bubble.style.setProperty("--tail", MathUtils.clamp(x - left, 8, box - 8) + "px");
  }
}
