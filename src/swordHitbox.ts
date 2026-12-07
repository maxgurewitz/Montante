import { Box3, Matrix4, Mesh, Triangle, Vector3 } from "three";
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import { skinCells } from "./skinCells";
import { greatsword, swordPoint } from "./greatsword";

// Sweep the padded cross-sections from one animated heel pose to the next.
const edgeAllowance = .08, tipAllowance = .18;
function bladeProfile(extended: boolean) {
  const sections = [
    [greatsword.heel, 0, greatsword.heelHalfWidth, .05],
    [greatsword.taperStart, 0, greatsword.taperHalfWidth, .05],
  ];
  if (extended) sections.push([swordPoint.taperStart, .011, swordPoint.halfWidth, .05]);
  sections.push([(extended ? swordPoint.tip : greatsword.tip) + tipAllowance,
    greatsword.tipOffset, greatsword.tipHalfWidth, .025]);
  const points: Vector3[] = [];
  for (const [height, center, halfWidth, thickness] of sections)
    for (const side of [-1, 1]) for (const face of [-1, 1])
      points.push(new Vector3(center + side*(halfWidth+edgeAllowance), height-greatsword.heel, face*thickness));
  return points;
}
const ordinary = bladeProfile(false), extended = bladeProfile(true);
// Horizontal pressure around the falling edge. Keeping these rings in world
// space lets the blow pass over a target until the steel actually drops to it.
const pressureRim = Array.from({length:16}, (_, i) => {
  const angle = i * Math.PI / 8;
  return new Vector3(Math.cos(angle), 0, Math.sin(angle));
});

export class BladeVolume {
  readonly bounds = new Box3();
  protected readonly corners: Vector3[] = [];
  private readonly hull = new ConvexHull();
  private readonly targetBounds = new Box3();
  private readonly localFromWorld = new Matrix4();
  private readonly sample = new Vector3();
  private readonly face = new Triangle();

  protected sizeCorners(count: number) {
    while (this.corners.length < count) this.corners.push(new Vector3());
    this.corners.length = count;
  }

  protected build() {
    this.bounds.setFromPoints(this.corners);
    this.hull.setFromPoints(this.corners);
  }

  mapFrom(source: BladeVolume, transform: (p: Vector3) => Vector3) {
    this.sizeCorners(source.corners.length);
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
    const inside = (i: number) => this.contains(this.sample.fromBufferAttribute(skin, i).applyMatrix4(mesh.matrixWorld));
    const cells = skinCells(mesh.geometry);
    if (cells) {
      this.targetBounds.copy(this.bounds).applyMatrix4(this.localFromWorld.copy(mesh.matrixWorld).invert());
      let first = Infinity;
      for (const cell of cells) {
        if (cell.indices[0] >= first || !cell.bounds.intersectsBox(this.targetBounds)) continue;
        for (const i of cell.indices) {
          if (i >= first) break;
          if (inside(i)) { first = i; break; }
        }
      }
      if (Number.isFinite(first)) return {point: new Vector3().fromBufferAttribute(skin, first).applyMatrix4(mesh.matrixWorld), depth: 0};
    } else {
      for (let i = 0; i < skin.count; i++) if (inside(i)) return {point: this.sample.clone(), depth: 0};
    }
  }
}

export class SwordHitbox extends BladeVolume {
  private readonly tip = new Vector3();

  sweep(previousHeel: Matrix4, currentHeel: Matrix4, hasPoint = false, slamReach = 0, groundContact?: Vector3) {
    const profile = hasPoint ? extended : ordinary;
    let index = 2 * profile.length;
    this.sizeCorners(index + (slamReach > 0 ? 2 * pressureRim.length : 0));
    profile.forEach((p, i) => {
      this.corners[i].copy(p).applyMatrix4(previousHeel);
      this.corners[i + profile.length].copy(p).applyMatrix4(currentHeel);
    });
    if (slamReach > 0) {
      const length = (hasPoint ? swordPoint.tip : greatsword.tip) - greatsword.heel;
      for (let pose = 0; pose < 2; pose++) {
        if (pose === 1 && groundContact) this.tip.copy(groundContact);
        else this.tip.set(0,length,0).applyMatrix4(pose === 0 ? previousHeel : currentHeel);
        for (const offset of pressureRim)
          this.corners[index++].copy(this.tip).addScaledVector(offset,slamReach);
      }
    }
    this.build();
  }
}
