import { type Camera, type Object3D, Vector3 } from "three";
import { placeBubble } from "./speechBubble";
import type { GameSound } from "./gameSound";

// The grizzly's captions. It interrupts itself, and nobody else.
export class GrizzlyDialogue {
  private remaining = 0;
  private readonly from = new Vector3();
  private readonly anchor = new Vector3();
  private speaker?: () => Object3D | undefined;
  constructor(private readonly bubble: HTMLElement, private readonly sound: GameSound) {}

  get speaking() { return this.remaining > 0; }
  // The caption stays over the speaker as it moves, and over the last place it
  // was seen once it's gone. A thrown voice sounds from `from` all the same.
  say(text: string, from: Vector3, speaker?: () => Object3D | undefined, thrown = false) {
    this.from.copy(from);
    this.speaker = speaker;
    this.bubble.textContent = text;
    const show = (duration: number) => {
      this.bubble.hidden = false;
      this.remaining = Math.max(1.9, .5 + duration);
    };
    show(this.sound.grizzlyLine(text, from, thrown ? undefined : speaker, show));
  }
  clear() {
    this.remaining = 0;
    this.bubble.hidden = true;
    this.sound.stopGrizzlyVoice();
  }
  update(dt: number, camera: Camera, width: number, height: number) {
    if (!this.remaining) return;
    this.remaining = Math.max(0, this.remaining - dt);
    if (!this.remaining) { this.bubble.hidden = true; return; }
    this.speaker?.()?.getWorldPosition(this.from);
    placeBubble(this.bubble, this.anchor.copy(this.from).setY(this.from.y + 2.6), camera, width, height);
  }
}
