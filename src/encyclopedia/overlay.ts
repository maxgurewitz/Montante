import type { Scheme } from "./entries";
import { type HandRow, keysFor, type Track } from "./track";

const ink = "#fff2da", line = "#e9cfaacc", lit = "#e2a860", dark = "#1b1416b8";
const tau = 2 * Math.PI;

// Draws the player's hands over a recording: keys and a mouse, or two sticks
// and a button. They look like the game's own controls.
export class Overlay {
  private readonly ctx: CanvasRenderingContext2D;
  constructor(private readonly canvas: HTMLCanvasElement) { this.ctx = canvas.getContext("2d")!; }
  clear() { this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height); }

  draw({ rows, fps }: Track, seconds: number, scheme: Scheme) {
    const { canvas, ctx } = this, w = canvas.clientWidth, h = canvas.clientHeight, sharp = Math.min(2, devicePixelRatio);
    if (!w || !rows.length) return;
    if (canvas.width !== Math.round(w * sharp)) { canvas.width = Math.round(w * sharp); canvas.height = Math.round(h * sharp); }
    this.clear();
    ctx.save();
    ctx.scale(sharp, sharp);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const i = Math.min(rows.length - 1, Math.max(0, Math.floor(seconds * fps)));
    if (scheme === "desktop") {
      this.keys(rows[i], w, h);
      this.mouse(rows, i, fps, w, h);
    } else this.thumbs(rows, i, fps, w, h);
    ctx.restore();
  }

  private keys([x, y, , , , , , leap]: HandRow, w: number, h: number) {
    const size = Math.max(20, Math.min(34, w * .055)), gap = size * .16, left = w * .035, bottom = h - w * .03;
    const held = keysFor(x, y), row = (n: number) => bottom - n * (size + gap) - size;
    this.key("W", held.KeyW, left + size + gap, row(2), size, size);
    for (const [n, name] of (["A", "S", "D"] as const).entries()) this.key(name, held[`Key${name}`], left + n * (size + gap), row(1), size, size);
    this.key("Space", !!leap, left, row(0), 3 * size + 2 * gap, size);
  }
  private key(name: string, down: boolean, x: number, y: number, width: number, height: number) {
    const { ctx } = this, sink = down ? 1.5 : 0;
    ctx.beginPath();
    ctx.roundRect(x, y + sink, width, height, 4);
    ctx.fillStyle = down ? lit : dark;
    ctx.strokeStyle = line;
    ctx.lineWidth = 1;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = down ? "#24140c" : ink;
    ctx.font = `600 ${height * .46}px system-ui, sans-serif`;
    ctx.fillText(name, x + width / 2, y + sink + height / 2);
  }

  private mouse(rows: HandRow[], i: number, fps: number, w: number, h: number) {
    const { ctx } = this, [, , x, y, attack] = rows[i], size = Math.max(15, w * .034);
    // Where it has been while the button was down.
    this.trail(rows, i, fps, row => [row[2] * w, row[3] * h]);
    ctx.save();
    ctx.translate(x * w, y * h);
    if (attack) this.ring(0, 0, size * .8, lit, 3);
    const pressed = pressedFor(rows, i) / fps;
    if (attack && pressed < .3) { ctx.globalAlpha = 1 - pressed / .3; this.ring(0, 0, size * (.8 + 3 * pressed), lit, 2); ctx.globalAlpha = 1; }
    ctx.scale(size / 16, size / 16);
    ctx.beginPath();
    for (const [px, py] of [[0, 0], [0, 17], [4, 13.4], [6.7, 19.4], [9.4, 18.2], [6.8, 12.4], [12, 12.2]]) ctx.lineTo(px, py);
    ctx.closePath();
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#1b1416";
    ctx.lineWidth = 1.4;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private thumbs(rows: HandRow[], i: number, fps: number, w: number, h: number) {
    const { ctx } = this, [mx, my, , , attack, tx, ty, leap] = rows[i], radius = Math.max(27, Math.min(48, w * .075));
    const left = w * .035 + radius, right = w - left, y = h - w * .03 - radius, reach = radius * .74;
    this.stick(left, y, radius, mx * reach, my * reach, !!(mx || my));
    this.trail(rows, i, fps, row => [right + row[5] * reach, y + row[6] * reach]);
    this.stick(right, y, radius, tx * reach, ty * reach, !!attack);
    const bx = right - radius * 1.75, by = y + radius * .42, r = radius * .5;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, tau);
    ctx.fillStyle = leap ? lit : dark;
    ctx.fill();
    this.ring(bx, by, r, line, 1);
    ctx.fillStyle = leap ? "#24140c" : ink;
    ctx.font = `600 ${r * .56}px Georgia, serif`;
    ctx.fillText("LEAP", bx, by + 1);
  }
  private stick(x: number, y: number, radius: number, dx: number, dy: number, held: boolean) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, tau);
    ctx.fillStyle = "#1b141680";
    ctx.fill();
    this.ring(x, y, radius, line, 1);
    ctx.beginPath();
    ctx.arc(x + dx, y + dy, radius * .36, 0, tau);
    ctx.fillStyle = held ? lit : "#a6947799";
    ctx.fill();
    this.ring(x + dx, y + dy, radius * .36, line, 1);
  }

  private ring(x: number, y: number, radius: number, color: string, width: number) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, tau);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  // The path of the last half second, while attack is held.
  private trail(rows: HandRow[], i: number, fps: number, at: (row: HandRow) => readonly [number, number]) {
    const { ctx } = this, most = Math.round(fps * .5);
    ctx.strokeStyle = lit;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    for (let back = 1; back < most && i - back >= 0 && rows[i - back][4]; back++) {
      ctx.globalAlpha = .8 * (1 - back / most);
      ctx.beginPath();
      ctx.moveTo(...at(rows[i - back]));
      ctx.lineTo(...at(rows[i - back + 1]));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

function pressedFor(rows: HandRow[], i: number) {
  let since = 0;
  while (i - since > 0 && rows[i - since - 1][4]) since++;
  return since;
}
