import { Box3, Matrix4, Mesh, Triangle, Vector3 } from "three";
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import { greatsword } from "./greatsword";

// Sweep the padded cross-sections from one animated heel pose to the next.
const edgeAllowance = .08, tipAllowance = .18;
const profile: Vector3[] = [];
for (const [height, center, halfWidth, thickness] of [
  [0, 0, greatsword.heelHalfWidth, .05],
  [greatsword.taperStart - greatsword.heel, 0, greatsword.taperHalfWidth, .05],
  [greatsword.tip - greatsword.heel + tipAllowance, greatsword.tipOffset, greatsword.tipHalfWidth, .025],
]) {
  for (const side of [-1, 1]) for (const face of [-1, 1])
    profile.push(new Vector3(center + side * (halfWidth + edgeAllowance), height, face * thickness));
}

export class BladeVolume {
  readonly bounds = new Box3();
  protected readonly corners = Array.from({ length: profile.length * 2 }, () => new Vector3());
  private readonly hull = new ConvexHull();
  private readonly targetBounds = new Box3();
  private readonly sample = new Vector3();
  private readonly face = new Triangle();

  protected build() {
    this.bounds.setFromPoints(this.corners);
    this.hull.setFromPoints(this.corners);
  }

  mapFrom(source: BladeVolume, transform: (p: Vector3) => Vector3) {
    this.corners.forEach((p, i) => p.copy(transform(source.corners[i])));
    this.build();
    return this;
  }

  contains(p: Vector3) {
    return this.bounds.containsPoint(p) && this.hull.containsPoint(p);
  }

  closestPointToPoint(p: Vector3, out: Vector3) {
    if (this.contains(p)) return out.copy(p);
    let best = Infinity;
    for (const {edge} of this.hull.faces) {
      this.face.set(edge.vertex.point, edge.next.vertex.point, edge.prev.vertex.point);
      this.face.closestPointToPoint(p, this.sample);
      const d = this.sample.distanceToSquared(p);
      if (d < best) { best = d; out.copy(this.sample); }
    }
    return out;
  }

  skinContact(mesh: Mesh) {
    this.targetBounds.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
    if (!this.bounds.intersectsBox(this.targetBounds)) return;
    const skin = mesh.geometry.getAttribute("center");
    for (let i = 0; i < skin.count; i++) {
      this.sample.fromBufferAttribute(skin, i).applyMatrix4(mesh.matrixWorld);
      if (this.contains(this.sample)) return { point: this.sample.clone(), depth: 0 };
    }
  }
}

export class SwordHitbox extends BladeVolume {
  sweep(previousHeel: Matrix4, currentHeel: Matrix4) {
    profile.forEach((p, i) => {
      this.corners[i].copy(p).applyMatrix4(previousHeel);
      this.corners[i + profile.length].copy(p).applyMatrix4(currentHeel);
    });
    this.build();
  }
}
