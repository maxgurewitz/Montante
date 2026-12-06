import { MathUtils, Vector3, type Camera, type Object3D } from "three";
import type { FairyVoice, GameSound } from "./gameSound";

interface Line {
  text: string;
  voice: FairyVoice;
}

const invitation: Line = {text: "Go on, choose a gift!", voice: "fairyInvite"};

export class FairyDialogue {
  private readonly anchor = new Vector3();
  private readonly pending: Line[] = [];
  private current?: Line;
  private explanation?: Line;
  private remaining = 0;
  private invitationSpoken = false;

  constructor(private readonly bubble: HTMLElement, private readonly sound: GameSound) {}

  say(text: string, voice: FairyVoice) {
    this.dismissInvitation();
    this.pending.push({text, voice});
  }

  explain(text: string) {
    if (this.current?.voice === "fairyExplain" && this.current.text === text) return;
    if (this.current) this.finishLine();
    this.explanation = {text, voice: "fairyExplain"};
  }

  private finishLine() {
    this.current = undefined;
    this.bubble.hidden = true;
    this.sound.stopFairyVoice();
  }

  dismissInvitation() {
    if (this.current === invitation) this.finishLine();
  }

  clear() {
    this.pending.length = 0;
    this.explanation = undefined;
    this.invitationSpoken = false;
    this.finishLine();
  }

  update(dt: number, fairy: Object3D, camera: Camera, width: number, height: number, inviting: boolean) {
    if (!inviting) this.invitationSpoken = false;
    if (this.current === invitation) {
      if (!inviting) this.finishLine();
    } else if (this.current) {
      this.remaining -= dt;
      if (this.remaining <= 0) this.finishLine();
    }
    if (!this.current && !this.explanation && !this.pending.length && (!inviting || this.invitationSpoken)) return;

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
      this.current = this.explanation ?? this.pending.shift() ?? invitation;
      this.explanation = undefined;
      if (this.current === invitation) this.invitationSpoken = true;
      this.remaining = Math.max(2.25, .8 + this.current.text.length / 16);
      this.bubble.hidden = false;
      this.bubble.textContent = this.current.text;
      this.sound.fairyLine(this.current.voice, screenX);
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
