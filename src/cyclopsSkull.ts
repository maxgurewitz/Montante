import * as T from "three";
import { groundY } from "./world";

const gravity = 11, restitution = .26, bedded = .05;
const { damp } = T.MathUtils;

// The skull of the Mistaken Cyclops, once there is no flesh left to hold it up.
// It drops out of him, bounces, and rocks to a stop on the ground.
export class FallingSkull {
  private readonly points: readonly T.Vector3[];
  // Where the head was when it came loose, and how it goes on from there.
  private loose?: { at: T.Vector3; turn: T.Quaternion; rest: T.Quaternion; speed: number; drift: T.Vector3; age: number; landed: boolean };
  private readonly scale = new T.Vector3();
  private readonly world = new T.Matrix4();
  private readonly point = new T.Vector3();

  // `bones` are the skull and what is fixed to it. They all share the frame of the head.
  constructor(private readonly head: T.Object3D, private readonly bones: readonly T.Object3D[]) {
    this.points = bones.flatMap(bone => {
      // Every splat of it has its own middle.
      const at = (bone as T.Mesh).geometry.getAttribute("center"), step = Math.max(1, Math.floor(at.count / 700));
      return Array.from({ length: Math.floor(at.count / step) }, (_, i) => new T.Vector3().fromBufferAttribute(at, i * step));
    });
  }
  // How far the lowest point of it lies below the middle of the head.
  depth(turn: T.Quaternion) {
    let low = 0;
    for (const p of this.points) low = Math.min(low, this.point.copy(p).applyQuaternion(turn).y);
    return -low;
  }
  // Call this after he has taken his pose. Says how hard it hit the ground, if it did.
  update(dt: number, free: boolean): number {
    const { head, bones } = this;
    if (!free) {
      if (this.loose) for (const bone of bones) { bone.position.set(0, 0, 0); bone.quaternion.identity(); }
      this.loose = undefined;
      return 0;
    }
    if (!this.loose) {
      const at = new T.Vector3(), turn = new T.Quaternion(), ahead = new T.Vector3(0, 0, 1);
      head.matrixWorld.decompose(at, turn, this.scale);
      ahead.applyQuaternion(turn).setY(0);
      // It comes to rest looking the way that he fell, a little to one side.
      const rest = new T.Quaternion().setFromEuler(new T.Euler(.10, Math.atan2(ahead.x, ahead.z) + .35, .13, "YXZ"));
      this.loose = { at, turn, rest, speed: 0, drift: ahead.normalize().multiplyScalar(.55), age: 0, landed: false };
    }
    const it = this.loose;
    let thud = 0;
    it.age += dt;
    it.turn.slerp(it.rest, 1 - Math.exp(-(it.landed ? 7 : 2.2) * dt));
    it.speed -= gravity * dt;
    it.at.y += it.speed * dt;
    it.at.addScaledVector(it.drift, dt);
    const floor = groundY - bedded + this.depth(it.turn);
    if (it.at.y <= floor) {
      it.at.y = floor;
      if (!it.landed) thud = -it.speed;
      it.landed = true;
      it.speed = it.speed < -.9 ? -it.speed * restitution : 0;
    }
    if (it.landed) for (const axis of ["x", "z"] as const) it.drift[axis] = damp(it.drift[axis], 0, 4, dt);
    this.world.compose(it.at, it.turn, this.scale).premultiply(head.matrixWorld.clone().invert());
    for (const bone of bones) this.world.decompose(bone.position, bone.quaternion, this.point);
    return thud;
  }
  get at() { return this.loose?.at; }
}
