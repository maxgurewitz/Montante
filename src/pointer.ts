import { Vector2, Vector3 } from "three";
import { CursorTurn } from "./cursorTurn";
import type { Hands } from "./hands";
import type { Controls } from "./input";
import type { Cameraman } from "./view/cameraman";

const game = document.getElementById("game")!;
const primaryTouch = matchMedia("(pointer: coarse)");

interface Host {
  // Whether the field takes presses at all, and whether it can be turned.
  open(): boolean;
  locked(): boolean;
  // Where the fighter stands on the screen.
  at(): Vector3;
  resized(): void;
}
// The mouse and the fingers on the picture itself: the left button draws the
// blade's path around the fighter, a finger or the right button turns the view.
// While both buttons are down, the left one has the mouse to itself.
export class Pointer {
  private looking = -1;
  private lookX = 0;
  private striking = -1;
  private readonly aim = new Vector2();
  private readonly stand = new Vector2();
  private readonly stick = new Vector2();
  private readonly turn = new CursorTurn();
  private readonly cursor = new Vector2();
  private readonly half = new Vector2();
  private readonly feet = new Vector3();
  constructor(private readonly canvas: HTMLCanvasElement, private readonly controls: Controls, private readonly hands: Hands,
    private readonly cameraman: Cameraman, private readonly host: Host) {
    hands.pointing = () => this.striking === -1 ? undefined : this.offset();
    game.dataset.controls = primaryTouch.matches ? "touch" : "desktop";
    primaryTouch.addEventListener("change", e => { this.select(e.matches); host.resized(); });
    game.addEventListener("pointerdown", e => this.select(e.pointerType !== "mouse"), true);
    window.addEventListener("keydown", e => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches("input,textarea,select"))) return;
      if (e.key.toLowerCase() === "r") {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (/^(Key[WASD]|Arrow(Up|Down|Left|Right)|Space)$/.test(e.code)) this.select(false);
    }, true);
    canvas.oncontextmenu = e => e.preventDefault();
    canvas.onpointerdown = e => {
      if (!host.open()) return;
      if (e.pointerType === "mouse" && e.button === 0) this.begin(e);
      // The newest finger turns the view, in case the end of the last one never came.
      else if (!host.locked() && (e.pointerType !== "mouse" || e.button === 2)) this.look(e);
    };
    canvas.onpointermove = e => {
      if (!host.open()) return;
      // While one button is down, the browser tells of the others here.
      if (e.pointerType === "mouse" && e.button === 0) {
        if (!(e.buttons & 1)) this.end(e);
        else if (this.striking === -1) this.begin(e);
      } else if (e.pointerType === "mouse" && e.button === 2) {
        if (!(e.buttons & 2)) this.looking = -1;
        else if (!host.locked()) this.look(e);
      }
      if (e.pointerId === this.striking && (e.buttons & 1)) {
        this.drag(e);
        this.lookX = e.clientX;
      } else if (e.pointerId === this.looking) {
        if (!host.locked()) cameraman.yaw -= (e.clientX - this.lookX) * (window.visualViewport?.scale ?? 1) * .008;
        this.lookX = e.clientX;
      }
    };
    canvas.onpointerup = e => {
      if (this.looking === e.pointerId) this.looking = -1;
      if (e.button === 0) this.end(e);
    };
    canvas.onpointercancel = canvas.onlostpointercapture = e => {
      // Letting go of one button may end the capture while the other is still down.
      const held = this.striking === e.pointerId ? 1 : 2;
      if (e.type === "lostpointercapture" && e.pointerType === "mouse" && (e.buttons & held)) {
        canvas.setPointerCapture(e.pointerId);
        return;
      }
      if (this.looking === e.pointerId) this.looking = -1;
      if (this.striking === e.pointerId) { this.striking = -1; hands.lift(false); }
    };
  }
  // Let go of everything, as when a menu opens.
  release() {
    // Forget first, so that the rules still hear of the thumbs coming up.
    this.hands.forget();
    this.controls.reset();
    this.looking = this.striking = -1;
  }
  private select(touch: boolean) {
    const scheme = touch ? "touch" : "desktop";
    if (scheme === game.dataset.controls) return;
    this.release();
    game.dataset.controls = scheme;
  }

  // The pointer's distance from the fighter, in pixels.
  private offset(e?: PointerEvent) {
    const { cursor, half, feet, aim, canvas } = this;
    if (e) {
      const { left, top, width, height } = canvas.getBoundingClientRect();
      half.set(width * .5, height * .5);
      cursor.set(e.clientX - left, e.clientY - top).sub(half);
    }
    this.cameraman.project(feet.copy(this.host.at()));
    this.stand.set(feet.x * half.x, -feet.y * half.y);
    return aim.copy(cursor).sub(this.stand);
  }
  private trace(e: PointerEvent) {
    const at = this.offset(e), { x, y } = this.turn.move(this.cursor, this.stand, this.stick);
    this.hands.trace(x / 40, y / 40, e.timeStamp, at);
    return at;
  }
  private look(e: PointerEvent) {
    this.looking = e.pointerId;
    this.lookX = e.clientX;
    this.canvas.setPointerCapture(e.pointerId);
  }
  private begin(e: PointerEvent) {
    const { hands, canvas } = this;
    hands.startCircle();
    hands.press();
    this.offset(e);
    this.turn.begin(this.cursor, this.stand);
    const { x, y } = this.trace(e).normalize();
    hands.strike(x, y);
    this.striking = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
  }
  private end(e: PointerEvent) {
    if (e.pointerId !== this.striking) return;
    this.trace(e);
    this.striking = -1;
    this.hands.lift(true);
  }
  private drag(e: PointerEvent) {
    for (const sample of e.getCoalescedEvents?.() ?? []) this.trace(sample);
    const at = this.trace(e).normalize();
    if (at.lengthSq() > 0) this.hands.refineAim(at.x, at.y);
  }
}
