import * as T from "three";
import { Coat } from "./coatLayer";

// A damped world-space follower at the outer edge of a fur-bearing bone.
// Rotation moves the probe as well as translation (important for head shakes).
// Each draw binds its own lag while keeping geometry and materials shareable.
export class FurSpring {
  readonly lag = new T.Vector3();
  private readonly anchor = new T.Vector3();
  private readonly last = new T.Vector3();
  private readonly tip = new T.Vector3();
  private readonly velocity = new T.Vector3();
  private readonly target = new T.Vector3();
  private readonly orientation = new T.Quaternion();
  private clock = NaN;

  constructor(
    private node: T.Object3D,
    private probe: T.Vector3,
    private frequency: number,
    // A bigger animal's hair lags by more, but not for its size.
    private readonly size = 1,
  ) {
    const surface = (node as T.Mesh).isMesh ? node : node.children[0];
    surface.traverse((child) => {
      // Real hair has springs of its own.
      if (!(child as T.Mesh).isMesh || child.name === "hair") return;
      if (child instanceof Coat) { child.lag = this.lag; return; }
      child.onBeforeRender = (
        _renderer,
        _scene,
        _camera,
        _geometry,
        material,
      ) => {
        const shader = material as T.ShaderMaterial;
        if (shader.uniforms.furLag) {
          shader.uniforms.furLag.value.copy(this.lag);
          shader.uniformsNeedUpdate = true;
        }
      };
    });
  }

  update(time: number) {
    this.node.updateWorldMatrix(true, false);
    this.anchor.copy(this.probe).applyMatrix4(this.node.matrixWorld);
    const dt = time - this.clock;
    this.clock = time;
    if (
      !Number.isFinite(dt) ||
      dt < 0 ||
      dt > 0.12 ||
      this.last.distanceToSquared(this.anchor) > 2
    ) {
      this.last.copy(this.anchor);
      this.tip.copy(this.anchor);
      this.velocity.set(0, 0, 0);
    } else if (dt > 0) {
      const steps = Math.ceil(dt * 120),
        h = dt / steps;
      // Substep a moving attachment rather than teleporting it at low frame rates.
      for (let i = 1; i <= steps; i++) {
        this.target
          .lerpVectors(this.last, this.anchor, i / steps)
          .sub(this.tip);
        this.velocity
          .multiplyScalar(Math.exp(-1.48 * this.frequency * h))
          .addScaledVector(this.target, this.frequency * this.frequency * h);
        this.tip.addScaledVector(this.velocity, h);
      }
      this.last.copy(this.anchor);
    }
    this.node.getWorldQuaternion(this.orientation);
    this.lag
      .subVectors(this.tip, this.anchor)
      .applyQuaternion(this.orientation.invert())
      .divideScalar(this.size)
      .clampLength(0, 0.32);
  }
}
