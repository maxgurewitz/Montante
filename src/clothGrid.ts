import * as T from "three";

type Link = { a: number; b: number; length: number; strength: number };

// Both garments keep their sculpted folds on a sparse grid. The top row is
// stitched to the moving body; stretch, shear and bend links carry the hem.
export class ClothGrid {
  readonly bones: T.Matrix4[] = [];
  readonly rest: T.Vector3[] = [];
  readonly pos: T.Vector3[] = [];
  readonly prev: T.Vector3[] = [];
  private readonly local: T.Vector3[] = [];
  private readonly links: Link[] = [];
  private readonly restRotation: T.Quaternion[] = [];
  private readonly scratch = new T.Vector3();
  private readonly rotation = new T.Quaternion();
  private readonly scale = new T.Vector3(1,1,1);

  constructor(readonly columns:number, readonly rows:number, surface:(u:number,t:number)=>T.Vector3) {
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < columns; x++) {
        const p = surface(x/(columns-1),y/(rows-1));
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
  }

  reset(matrix:T.Matrix4, shape: readonly T.Vector3[] = this.rest) {
    for(let i=0;i<this.pos.length;i++) {
      this.pos[i].copy(shape[i]).applyMatrix4(matrix);
      this.prev[i].copy(this.pos[i]);
    }
  }

  setLinkLengths(shape: readonly T.Vector3[]) {
    for (const link of this.links) link.length = shape[link.a].distanceTo(shape[link.b]);
  }

  constrain() {
    const {columns} = this;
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
  }

  private vx = new T.Vector3();
  private vy = new T.Vector3();
  private vz = new T.Vector3();
  private basis = new T.Matrix4();
  private frame(points: T.Vector3[], i: number, q: T.Quaternion) {
    const {columns,rows} = this;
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

  updateBones(inverse:T.Matrix4, opened = 0) {
    for (let i = 0; i < this.pos.length; i++)
      this.local[i].copy(this.pos[i]).applyMatrix4(inverse);
    for (let i = 0; i < this.columns; i++) this.local[i].copy(this.rest[i]);
    for (let i = 0; i < this.pos.length; i++) {
      // As pleats open the skinned surface between columns widens. Scale the
      // splat footprints with their spacing so the cloth stays continuous.
      if (opened) {
        const a = i % this.columns === 0 ? i : i-1;
        const b = i % this.columns === this.columns-1 ? i : i+1;
        const stretch = this.local[a].distanceTo(this.local[b])/this.rest[a].distanceTo(this.rest[b]);
        this.scale.x = T.MathUtils.lerp(1,stretch,opened);
      } else this.scale.x = 1;
      const q = this.frame(this.local, i, this.rotation).multiply(
        this.restRotation[i],
      );
      const translation = this.scratch
        .copy(this.rest[i]).multiply(this.scale)
        .applyQuaternion(q)
        .negate()
        .add(this.local[i]);
      this.bones[i].compose(translation, q, this.scale);
    }
  }
}
