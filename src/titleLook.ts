import { MathUtils } from "three";

const { clamp, damp } = MathUtils, tau = 2 * Math.PI;
// How far one can look up and down from the level view, in radians, and how fast the
// keys turn it.
export const reach = { up: .5, down: .6 } as const;
const pace = { yaw: 1.25, pitch: .6 } as const;
// A finger pulls the land along, a little faster than itself. So one gets all the way
// round in a few strokes, on a narrow phone too.
const pull = 2, slack = 4;

// Where somebody looks on the title: how far round the fighter, to the left, and up.
export class Glance {
  yaw = 0;
  pitch = 0;
  private spin = 0;
  private tip = 0;
  // `x` to the right and `y` up, from -1 to 1. It starts and ends softly.
  turn(x: number, y: number, dt: number) {
    this.spin = damp(this.spin, -x * pace.yaw, 6, dt);
    this.tip = damp(this.tip, y * pace.pitch, 6, dt);
    this.move(this.spin * dt, this.tip * dt);
  }
  // By this much. What is pulled goes on a little once it is let go.
  pulled(yaw: number, pitch: number, dt: number) {
    this.move(yaw, pitch);
    if (dt > 0) {
      this.spin = clamp(damp(this.spin, yaw / dt, 14, dt), -3, 3);
      this.tip = clamp(damp(this.tip, pitch / dt, 14, dt), -2, 2);
    }
  }
  // Back to the first view, the shorter way round.
  settle(dt: number) {
    this.spin = this.tip = 0;
    this.yaw = damp(this.yaw, 0, 3.2, dt);
    this.pitch = damp(this.pitch, 0, 3.2, dt);
  }
  rest() { this.yaw = this.pitch = this.spin = this.tip = 0; }
  private move(yaw: number, pitch: number) {
    const turned = this.yaw + yaw;
    this.yaw = turned - tau * Math.round(turned / tau);
    this.pitch = clamp(this.pitch + pitch, -reach.down, reach.up);
  }
}

const steers = "button,a,input,select,textarea,summary,label,dialog,#vista-tools";
// W, A, S and D look around on the title, and so does a drag with the mouse or a finger.
export class TitleLook {
  private readonly keys = new Set<string>();
  private held?: { id: number; x: number; y: number; moving: boolean };
  private x = 0;
  private y = 0;
  // `open` says whether one can look around now, and `scale` how many radians a pixel is.
  constructor(private readonly glance: Glance, game: HTMLElement, private readonly open: () => boolean, private readonly scale: () => number) {
    window.addEventListener("keydown", e => {
      if (e.ctrlKey || e.metaKey || e.altKey || !/^Key[WASD]$/.test(e.code) || !open()) return;
      if (e.target instanceof Element && e.target.matches("input,select,textarea")) return;
      e.preventDefault();
      this.keys.add(e.code);
    });
    window.addEventListener("keyup", e => this.keys.delete(e.code));
    window.addEventListener("blur", () => this.release());
    game.addEventListener("pointerdown", e => {
      if (this.held || e.button || !open() || e.target instanceof Element && e.target.closest(steers)) return;
      this.held = { id: e.pointerId, x: e.clientX, y: e.clientY, moving: false };
    });
    window.addEventListener("pointermove", e => {
      const { held } = this;
      if (held?.id !== e.pointerId) return;
      if (!e.buttons || !open()) { this.held = undefined; return; }
      const dx = e.clientX - held.x, dy = e.clientY - held.y;
      if (!held.moving && Math.hypot(dx, dy) < slack) return;
      held.moving = true;
      held.x = e.clientX;
      held.y = e.clientY;
      this.x += dx;
      this.y += dy;
    });
    const end = (e: PointerEvent) => { if (this.held?.id === e.pointerId) this.held = undefined; };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }
  private release() { this.keys.clear(); this.held = undefined; this.x = this.y = 0; }
  // Once for each picture.
  update(dt: number) {
    if (!this.open()) { this.release(); return; }
    const { keys, glance } = this, on = (key: string) => Number(keys.has(`Key${key}`));
    if (this.held?.moving || this.x || this.y) glance.pulled(this.x * this.scale() * pull, this.y * this.scale() * pull, dt);
    else glance.turn(on("D") - on("A"), on("W") - on("S"), dt);
    this.x = this.y = 0;
  }
}
