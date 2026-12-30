import { MathUtils, Vector3, type Camera, type Object3D } from "three";
import { fairyWords, type FairyText } from "./fairyScript";
import type { GameSound } from "./gameSound";

interface Line {
  text: FairyText;
  tutorial?: boolean;
}

const invitation: Line = {text: fairyWords.invitation};

// Hang a caption over whoever speaks it. `anchor` is where, and is used up.
export function placeBubble(bubble: HTMLElement, anchor: Vector3, camera: Camera, width: number, height: number) {
  camera.updateMatrixWorld();
  // The keeper can hold the camera while the fairy follows a distant fighter.
  // Pin the caption at the near edge if she passes behind the camera.
  anchor.applyMatrix4(camera.matrixWorldInverse);
  const behind = anchor.z >= 0;
  anchor.z = -Math.max(.001, Math.abs(anchor.z));
  anchor.applyMatrix4(camera.projectionMatrix);
  if (behind) anchor.y = -1;
  const x = (1 + MathUtils.clamp(anchor.x, -1, 1)) * width * .5;
  const y = (1 - MathUtils.clamp(anchor.y, -1, 1)) * height * .5;
  const box = bubble.offsetWidth, h = bubble.offsetHeight;
  const left = MathUtils.clamp(x - box * .5, 10, width - box - 10);
  const below = y - h - 10 < 8;
  const top = MathUtils.clamp(below ? y + 10 : y - h - 10, 8, height - h - 8);
  bubble.classList.toggle("below", below);
  bubble.style.left = left + "px";
  bubble.style.top = top + "px";
  bubble.style.setProperty("--tail", MathUtils.clamp(x - left, 8, box - 8) + "px");
}

export class FairyDialogue {
  private readonly anchor = new Vector3();
  private pending: Line[] = [];
  private prompt?: Line;
  private promptSpoken = false;
  private current?: Line;
  private explanation?: Line;
  private remaining = 0;
  private invitationSpoken = false;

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

  update(dt: number, fairy: Object3D, camera: Camera, width: number, height: number, inviting: boolean) {
    if (!inviting) this.invitationSpoken = false;
    if (this.current === invitation) {
      if (!inviting) this.finishLine();
    } else if (this.current && this.current !== this.prompt) {
      this.remaining -= dt;
      if (this.remaining <= 0) this.finishLine();
    }
    if (!this.current && !this.explanation && !this.pending.length && !this.prompt && (!inviting || this.invitationSpoken)) return;

    fairy.getWorldPosition(this.anchor);
    this.anchor.y += .16;

    if (!this.current) {
      const next = this.explanation ?? this.pending.shift() ?? this.prompt ?? invitation;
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

    placeBubble(this.bubble, this.anchor, camera, width, height);
  }
}
