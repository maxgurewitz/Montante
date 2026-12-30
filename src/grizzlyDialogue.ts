import { type Camera, type Object3D, Vector3 } from "three";
import { placeBubble } from "./fairyDialogue";
import type { GameSound } from "./gameSound";

// The grizzly's captions. It interrupts itself, and nobody else.
export class GrizzlyDialogue {
  private remaining = 0;
  private readonly from = new Vector3();
  private readonly anchor = new Vector3();
  private mouth?: Object3D;
  constructor(private readonly bubble: HTMLElement, private readonly sound: GameSound) {}

  get speaking() { return this.remaining > 0; }
  // From its mouth, or from a place where it only seems to be.
  say(text: string, from: Vector3, mouth?: Object3D) {
    this.from.copy(from);
    this.mouth = mouth;
    this.bubble.textContent = text;
    this.bubble.hidden = false;
    this.remaining = Math.max(1.9, .5 + this.sound.grizzlyLine(text, from, mouth));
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
    if (this.mouth?.parent) this.mouth.getWorldPosition(this.from);
    placeBubble(this.bubble, this.anchor.copy(this.from).setY(this.from.y + 2.6), camera, width, height);
  }
}
