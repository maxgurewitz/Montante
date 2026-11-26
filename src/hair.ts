import * as T from "three";

// Four guide points per lock. Filter head motion before bending the guides;
// collision corrections must never become velocity on the following frame.
export class HairDynamics {
  readonly offsets: T.Vector3[] = [];
  private readonly rest: T.Vector3[] = [];
  private readonly points: T.Vector3[] = [];
  private readonly lag: T.Vector3[] = [];
  private gravity = new T.Vector3();
  private readonly lengths: number[] = [];
  private previous = new T.Matrix4();
  private inverse = new T.Matrix4();
  private target = new T.Vector3();
  private delta = new T.Vector3();
  private anchor = new T.Vector3();
  private local = new T.Vector3();
  private shoulders = [new T.Vector3(), new T.Vector3()];
  private time = NaN;

  constructor(private node: T.Object3D, geometry: T.BufferGeometry, private chest: T.Object3D) {
    const guides = geometry.getAttribute("hairGuide");
    const centers = geometry.getAttribute("center");
    const best: number[] = [];
    for (let i=0; i<guides.count; i++) {
      const id = guides.getX(i), along = guides.getY(i);
      if (along < 0) continue;
      for (let j=0; j<4; j++) {
        const k = id*4+j, distance = Math.abs(along-j/3);
        if (distance >= (best[k] ?? Infinity)) continue;
        best[k] = distance;
        (this.rest[k] ??= new T.Vector3()).fromBufferAttribute(centers,i);
      }
    }
    this.rest.forEach((p,i) => {
      this.points.push(p.clone());
      this.lag.push(new T.Vector3());
      this.offsets.push(new T.Vector3());
      this.lengths.push(i%4 ? p.distanceTo(this.rest[i-1]) : 0);
    });
  }

  update(time: number) {
    this.node.updateWorldMatrix(true,false);
    const matrix = this.node.matrixWorld;
    this.inverse.copy(matrix).invert();
    const dt = time-this.time;
    this.time = time;
    const moved = this.anchor.setFromMatrixPosition(matrix)
      .distanceToSquared(this.target.setFromMatrixPosition(this.previous));
    if (!Number.isFinite(dt) || dt < 0 || dt > .24 || moved > 4) {
      this.rest.forEach((p,i) => {
        this.points[i].copy(p).applyMatrix4(matrix);
        this.lag[i].set(0,0,0);
        this.offsets[i].set(0,0,0);
      });
      this.previous.copy(matrix);
      return;
    }
    if (dt === 0) return;
    this.shoulders.forEach((p,i) => this.chest.localToWorld(p.set(i ? .197 : -.197,.405,-.043)));
    this.gravity.set(0,-1,0).transformDirection(this.inverse);
    for (let i=0; i<this.rest.length; i++) {
      const segment = i%4, rest = this.rest[i], point = this.points[i];
      if (!segment) {
        point.copy(rest).applyMatrix4(matrix);
        continue;
      }

      // Measure how the resting lock moved, independent of its simulated pose.
      // Saturating drag keeps a sprint or a sudden reversal from tossing the tips.
      this.anchor.copy(rest).applyMatrix4(matrix);
      this.delta.copy(rest).applyMatrix4(this.previous).sub(this.anchor)
        .multiplyScalar(1/dt).clampLength(0,9);
      this.target.copy(this.anchor).add(this.delta).applyMatrix4(this.inverse).sub(rest);
      this.lag[i].lerp(this.target,1-Math.exp(-dt*(15-segment*2)));

      const length = this.lengths[i];
      this.target.subVectors(rest,this.rest[i-1]).normalize();
      // Gravity bends the loose lengths progressively as the head pitches.
      // Preserve the authored spread of the locks when standing upright.
      this.target.addScaledVector(this.gravity,.49+.15*segment);
      this.target.y += .49+.15*segment;
      this.target.addScaledVector(this.lag[i],.034+.010*segment);
      this.target.y = Math.min(this.target.y,.1);
      this.delta.subVectors(rest,this.rest[i-1]).normalize();
      this.target.lerp(this.delta,.12).setLength(length);
      this.local.copy(this.rest[i-1]).add(this.offsets[i-1]).add(this.target);

      // Keep guides outside the cheek and shoulder. Resolve contact in the
      // desired pose and ease into it, without adding energy to the next step.
      this.delta.set(this.local.x/.103,(this.local.y-.119)/.128,this.local.z/.114);
      if (this.delta.lengthSq()<1) {
        this.delta.normalize();
        this.local.set(this.delta.x*.103,.119+this.delta.y*.128,this.delta.z*.114);
      }
      point.copy(this.local).applyMatrix4(matrix);
      for (const shoulder of this.shoulders) {
        this.delta.subVectors(point,shoulder);
        if (this.delta.lengthSq()<.092**2) point.copy(shoulder).add(this.delta.setLength(.092));
      }
      this.target.copy(point).applyMatrix4(this.inverse).sub(rest);
      this.offsets[i].lerp(this.target,1-Math.exp(-dt*(33-3*segment)));
    }
    // Neighbouring locks brush against one another. Share excess sideways
    // displacement within each side of the part while leaving small differences.
    const sideSize = this.rest.length/2;
    const cohesion = .5*(1-Math.exp(-32*dt));
    for (let i=4; i<this.offsets.length; i++) {
      if (i%sideSize < 4 || i%4 === 0) continue;
      const left = this.offsets[i-4], right = this.offsets[i];
      this.delta.subVectors(right,left);
      const gap = this.delta.length();
      if (gap <= .018) continue;
      this.delta.multiplyScalar(cohesion*(gap-.018)/gap);
      left.add(this.delta);
      right.sub(this.delta);
    }
    this.points.forEach((p,i) => p.copy(this.rest[i]).add(this.offsets[i]).applyMatrix4(matrix));
    this.previous.copy(matrix);
  }
}
