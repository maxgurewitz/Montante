import * as T from "three";

// Four guide points run down each lock. Keep the free points in world space
// so turning the head moves the roots but doesn't rotate gravity or the tips.
export class HairDynamics {
  readonly offsets: T.Vector3[] = [];
  private readonly rest: T.Vector3[] = [];
  private readonly points: T.Vector3[] = [];
  private readonly speeds: T.Vector3[] = [];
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
      this.speeds.push(new T.Vector3());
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
        this.speeds[i].set(0,0,0);
        this.offsets[i].set(0,0,0);
      });
      this.previous.copy(matrix);
      return;
    }
    if (dt === 0) return;
    this.shoulders.forEach((p,i) => this.chest.localToWorld(p.set(i ? .197 : -.197,.405,-.043)));
    const steps = Math.ceil(dt*120), h = dt/steps;
    for (let step=1;step<=steps;step++) {
      for (let i=0;i<this.rest.length;i++) {
        const segment = i%4, p = this.points[i], speed = this.speeds[i];
        if (!segment) {
          p.copy(this.rest[i]).applyMatrix4(this.previous)
            .lerp(this.target.copy(this.rest[i]).applyMatrix4(matrix),step/steps);
          continue;
        }
        const parent = this.points[i-1], length = this.lengths[i];
        const stiffness = (segment===1 ? 85 : 27) + 10*Math.sin(Math.floor(i/4)*2.4);
        this.target.subVectors(this.rest[i],this.rest[i-1]).transformDirection(matrix)
          .multiplyScalar(length).add(parent).sub(p);
        speed.multiplyScalar(Math.exp(-h*(5.8+segment))).addScaledVector(this.target,h*stiffness);
        speed.y -= 9.81*h;
        this.anchor.copy(p);
        p.addScaledVector(speed,h);
        this.delta.subVectors(p,parent).setLength(length);
        p.copy(parent).add(this.delta);
        // Slide strands around the skull and shoulder armor as the torso folds.
        this.local.copy(p).applyMatrix4(this.inverse);
        this.delta.set(this.local.x/.103,(this.local.y-.119)/.128,this.local.z/.114);
        if (this.delta.lengthSq()<1) {
          this.delta.normalize();
          p.set(this.delta.x*.103,.119+this.delta.y*.128,this.delta.z*.114).applyMatrix4(matrix);
        }
        for (const shoulder of this.shoulders) {
          this.delta.subVectors(p,shoulder);
          if (this.delta.lengthSq()<.092**2) p.copy(shoulder).add(this.delta.setLength(.092));
        }
        speed.subVectors(p,this.anchor).multiplyScalar(1/h).clampLength(0,16);
      }
    }
    this.points.forEach((p,i) => this.offsets[i].copy(p).applyMatrix4(this.inverse).sub(this.rest[i]));
    this.previous.copy(matrix);
  }
}
