import { Vector2 } from "three";

const turnBetween = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

// How a held mouse has moved around the fighter. He walks across the screen
// while the cursor rests, and that turns the aim but is no gesture. So both ends
// of every movement are measured from where he stands at that moment, and only
// what the hand did adds up. Everything is in pixels.
export class CursorTurn {
  private readonly last = new Vector2();
  private angle = 0;
  begin(cursor: Vector2, fighter: Vector2) {
    this.last.copy(cursor);
    this.angle = Math.atan2(cursor.y - fighter.y, cursor.x - fighter.x);
  }
  // Where a stick would be that was turned as the mouse has been.
  move(cursor: Vector2, fighter: Vector2, out: Vector2) {
    const { last } = this, x = cursor.x - fighter.x, y = cursor.y - fighter.y;
    this.angle += turnBetween(Math.atan2(last.y - fighter.y, last.x - fighter.x), Math.atan2(y, x));
    last.copy(cursor);
    return out.set(Math.cos(this.angle), Math.sin(this.angle)).multiplyScalar(Math.hypot(x, y));
  }
}
