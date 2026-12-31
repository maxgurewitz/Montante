import { type Object3D, Quaternion, Vector3, Vector4 } from "three";
import { chestAt, type GrizzlyParts, neckAt } from "./grizzlyRig";

// The hips, the ribs and the neck are three stiff parts. Their skin bends from
// one to the next, so that the back curves instead of folding at a hinge.
// See BENDING_BACK in splats.ts.
interface Joint { readonly at: Vector3; readonly turn: Vector3; readonly shift: Vector3 }
const joint = (at: Vector3): Joint => ({ at, turn: new Vector3(), shift: new Vector3() });
const reaches = { loin: .42, nape: .30 };

export class GrizzlyBack {
  private readonly loin = joint(chestAt);
  private readonly nape = joint(neckAt);
  private readonly skins: { turn: Vector3; shift: Vector4; from: Joint; before: boolean }[] = [];

  // The uniforms of a skin. `before` a joint is whatever the joint carries, and
  // that is seen from the joint itself.
  bind(name: "pelvis" | "chest" | "neck") {
    const { loin, nape, skins } = this, places: Vector4[] = [], turns: Vector3[] = [], shifts: Vector4[] = [];
    for (const [from, before, reach] of name === "pelvis" ? [[loin, false, reaches.loin]] as const : name === "neck" ? [[nape, true, reaches.nape]] as const : [[nape, false, reaches.nape], [loin, true, reaches.loin]] as const) {
      const turn = new Vector3(), shift = new Vector4(0, 0, 0, Number(before)), at = before ? new Vector3() : from.at;
      places.push(new Vector4(at.x, at.y, at.z, reach));
      turns.push(turn);
      shifts.push(shift);
      skins.push({ turn, shift, from, before });
    }
    while (places.length < 2) { places.push(new Vector4(0, 0, 0, 0)); turns.push(new Vector3()); shifts.push(new Vector4()); }
    return { backJoint: { value: places }, backTurn: { value: turns }, backShift: { value: shifts } };
  }
  update({ chest, neck }: GrizzlyParts<Object3D>) {
    for (const [{ at, turn, shift }, { quaternion, position }] of [[this.loin, chest], [this.nape, neck]] as const) {
      angles(quaternion, turn);
      shift.subVectors(position, at);
    }
    this.write(chest, neck);
  }
  still() {
    for (const { turn, shift } of [this.loin, this.nape]) { turn.set(0, 0, 0); shift.set(0, 0, 0); }
    for (const { turn, shift } of this.skins) { turn.set(0, 0, 0); shift.set(0, 0, 0, shift.w); }
  }
  private write(chest: Object3D, neck: Object3D) {
    for (const { turn, shift, from, before } of this.skins) {
      // The axis of a turn is the same from both sides of it.
      turn.copy(from.turn);
      moved.copy(from.shift);
      if (before) moved.applyQuaternion(back.copy((from === this.loin ? chest : neck).quaternion).invert());
      shift.set(moved.x, moved.y, moved.z, shift.w);
    }
  }
}
const moved = new Vector3(), back = new Quaternion();
function angles({ x, y, z, w }: Quaternion, out: Vector3) {
  const flip = w < 0 ? -1 : 1, s = Math.hypot(x, y, z), angle = 2 * Math.atan2(s, flip * w);
  return s < 1e-6 ? out.set(0, 0, 0) : out.set(x, y, z).multiplyScalar(flip * angle / s);
}
