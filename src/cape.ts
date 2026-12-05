import * as T from "three";
import { groundY } from "./world";

const columns = 5,
  rows = 8,
  step = 1 / 120;
const clamp = T.MathUtils.clamp;
type Link = { a: number; b: number; length: number; strength: number };

// The fitted splats keep their authored folds. This smaller cloth carries
// them in world space, with only the collar row fixed to the animated body.
export class CapeCloth {
  readonly bones: T.Matrix4[] = [];
  private rest: T.Vector3[] = [];
  private pos: T.Vector3[] = [];
  private prev: T.Vector3[] = [];
  private local: T.Vector3[] = [];
  private links: Link[] = [];
  private restRotation: T.Quaternion[] = [];
  private previousTime = NaN;
  private remainder = 0;
  private anchor = new T.Vector3();
  private lastAnchor = new T.Vector3();
  private scratch = new T.Vector3();
  private inverse = new T.Matrix4();
  private material: T.ShaderMaterial;
  private readonly capsules: { a: T.Vector3; b: T.Vector3; r: number }[] = [];
  constructor(
    private node: T.Group,
    private ends: [T.Object3D, T.Object3D, number][],
  ) {
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < columns; x++) {
        const t = y / (rows - 1),
          u = (2 * x) / (columns - 1) - 1;
        const p = new T.Vector3(
          u * (0.18 + 0.2 * t) - 0.11 * t * t,
          0.018 - 1.14 * t,
          0.08 + 0.3 * t + 0.09 * t * t,
        );
        this.rest.push(p);
        this.pos.push(p.clone());
        this.prev.push(p.clone());
        this.local.push(p.clone());
        this.bones.push(new T.Matrix4());
        const i = y * columns + x;
        const link = (j: number, strength: number) =>
          this.links.push({
            a: i,
            b: j,
            length: p.distanceTo(this.rest[j]),
            strength,
          });
        if (x) link(i - 1, 1);
        if (y) link(i - columns, 1);
        if (x && y) link(i - columns - 1, 0.72);
        if (y && x + 1 < columns) link(i - columns + 1, 0.72);
        if (x > 1) link(i - 2, 0.24);
        if (y > 1) link(i - 2 * columns, 0.21);
      }
    const q = new T.Quaternion();
    for (let i = 0; i < this.rest.length; i++)
      this.restRotation.push(this.frame(this.rest, i, q).clone().invert());
    this.capsules = ends.map(() => ({
      a: new T.Vector3(),
      b: new T.Vector3(),
      r: 0,
    }));
    const mesh = node.children[0] as T.Mesh;
    const base = mesh.material as T.ShaderMaterial;
    this.material = base.clone();
    this.material.defines = { ...base.defines, CAPE_CLOTH: 1 };
    this.material.uniforms.brazierCenters = base.uniforms.brazierCenters;
    this.material.uniforms.capeBones = { value: this.bones };
    mesh.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.material = this.material;
        o.frustumCulled = false;
      }
    });
  }
  private vx = new T.Vector3();
  private vy = new T.Vector3();
  private vz = new T.Vector3();
  private basis = new T.Matrix4();
  private frame(points: T.Vector3[], i: number, q: T.Quaternion) {
    const x = i % columns,
      y = Math.floor(i / columns);
    this.vx
      .subVectors(points[x < columns - 1 ? i + 1 : i], points[x ? i - 1 : i])
      .normalize();
    this.vy.subVectors(
      points[y < rows - 1 ? i + columns : i],
      points[y ? i - columns : i],
    );
    this.vz.crossVectors(this.vx, this.vy).normalize();
    this.vy.crossVectors(this.vz, this.vx);
    return q.setFromRotationMatrix(
      this.basis.makeBasis(this.vx, this.vy, this.vz),
    );
  }
  private collide(p: T.Vector3) {
    for (const c of this.capsules) {
      const line = this.vx.subVectors(c.b, c.a),
        diff = this.vy.subVectors(p, c.a);
      diff.addScaledVector(
        line,
        -clamp(diff.dot(line) / Math.max(0.00001, line.lengthSq()), 0, 1),
      );
      const len = diff.length();
      if (len < c.r && len > 0.00001)
        p.addScaledVector(diff, (c.r - len) / len);
    }
    p.y = Math.max(p.y, groundY + 0.035);
  }
  private rotation = new T.Quaternion();
  private one = new T.Vector3(1, 1, 1);
  update(time: number, run = 0) {
    this.node.updateWorldMatrix(true, false);
    this.inverse.copy(this.node.matrixWorld).invert();
    this.anchor.setFromMatrixPosition(this.node.matrixWorld);
    const dt = time - this.previousTime;
    this.previousTime = time;
    if (
      !Number.isFinite(dt) ||
      dt < 0 ||
      time === 0 ||
      dt > 0.2 ||
      this.anchor.distanceToSquared(this.lastAnchor) > 4
    ) {
      for (let i = 0; i < this.rest.length; i++) {
        this.pos[i].copy(this.rest[i]).applyMatrix4(this.node.matrixWorld);
        this.prev[i].copy(this.pos[i]);
      }
      this.remainder = 0;
    } else {
      this.remainder += dt;
      for (let i = 0; i < this.ends.length; i++) {
        const [a, b, r] = this.ends[i],
          cap = this.capsules[i];
        a.getWorldPosition(cap.a);
        b.getWorldPosition(cap.b);
        cap.r = r;
      }
      const slipstream = T.MathUtils.smoothstep(run,.36,.94);
      const chin = this.capsules[0].b.y;
      while (this.remainder >= step) {
        this.remainder -= step;
        for (let i = 0; i < this.pos.length; i++) {
          const p = this.pos[i],
            previous = this.prev[i];
          const target = this.scratch
            .copy(this.rest[i])
            .applyMatrix4(this.node.matrixWorld);
          if (i < columns) {
            p.copy(target);
            previous.copy(p);
            continue;
          }
          // Air resistance slows the cloth in world space. The weak restoring
          // force represents bending stiffness in the folded heavy fabric.
          const vel = this.vx.subVectors(p, previous).multiplyScalar(0.978);
          previous.copy(p);
          p.add(vel);
          p.addScaledVector(target.sub(p), 9 * step * step);
          p.y -= 9.81 * step * step;
        }
        for (let pass = 0; pass < 5; pass++) {
          for (const l of this.links) {
            const a = this.pos[l.a],
              b = this.pos[l.b],
              v = this.scratch.subVectors(b, a);
            const len = v.length();
            if (len < 0.00001) continue;
            const fixedA = l.a < columns,
              fixedB = l.b < columns;
            v.multiplyScalar(
              ((len - l.length) / len) *
                l.strength *
                (fixedA || fixedB ? 1 : 0.5),
            );
            if (!fixedA) a.add(v);
            if (!fixedB) b.sub(v);
          }
          for (let i = columns; i < this.pos.length; i++) {
            this.collide(this.pos[i]);
            if (i < columns*3) {
              const p = this.pos[i], local = this.scratch.copy(p).applyMatrix4(this.inverse);
              const clearance = this.rest[i].z - .022;
              if (local.z < clearance) {
                local.z = clearance;
                p.copy(local).applyMatrix4(this.node.matrixWorld);
              }
            }
            // The collar is sewn to the shoulders. Once the fighter leans
            // into a sprint, the free fabric streams below the nape.
            const p = this.pos[i], lower = Math.floor(i/columns)/(rows-1);
            const ceiling = chin-.052-.12*lower;
            if (p.y>ceiling) p.y-=(p.y-ceiling)*slipstream;
          }
        }
      }
    }
    this.lastAnchor.copy(this.anchor);
    for (let i = 0; i < this.pos.length; i++)
      this.local[i].copy(this.pos[i]).applyMatrix4(this.inverse);
    for (let i = 0; i < columns; i++) this.local[i].copy(this.rest[i]);
    for (let i = 0; i < this.pos.length; i++) {
      const q = this.frame(this.local, i, this.rotation).multiply(
        this.restRotation[i],
      );
      const translation = this.scratch
        .copy(this.rest[i])
        .applyQuaternion(q)
        .negate()
        .add(this.local[i]);
      this.bones[i].compose(translation, q, this.one);
    }
  }
  sample(p: T.Vector3) {
    const freedom = T.MathUtils.smoothstep(-p.y,.025,.23);
    const t = clamp((0.018 - p.y) / 1.14, 0, 1),
      x = clamp(((p.x + 0.11 * t * t) / (0.18 + 0.2 * t) + 1) * 2, 0, 4),
      y = t * 7;
    const i = Math.min(3, Math.floor(x)),
      j = Math.min(6, Math.floor(y)),
      dx = x - i,
      dy = y - j;
    const src = this.vx.copy(p);
    p.set(0, 0, 0);
    for (let v = 0; v < 2; v++)
      for (let u = 0; u < 2; u++)
        p.addScaledVector(
          this.scratch.copy(src).applyMatrix4(this.bones[(j + v) * 5 + i + u]),
          (u ? dx : 1 - dx) * (v ? dy : 1 - dy),
        );
    return p.lerp(src,1-freedom);
  }
  dispose() {
    this.material.dispose();
  }
}
