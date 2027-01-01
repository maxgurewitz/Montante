import { Box3, Matrix4, Quaternion, Triangle, type Vector2, Vector3 } from "three";
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import { skinFrame, type SkinHit, type Surface } from "./skin";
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
  // The faces of the hull, four numbers each. A point is inside when it is
  // behind all of them. The second list has them in the space of one skin.
  private planes = new Float64Array(0);
  private inSkin = new Float64Array(0);

  protected sizeCorners(count: number) {
    while (this.corners.length < count) this.corners.push(new Vector3());
    this.corners.length = count;
  }

  protected build() {
    this.bounds.setFromPoints(this.corners);
    this.hull.setFromPoints(this.corners);
    const { faces } = this.hull;
    if (this.planes.length !== faces.length * 4) {
      this.planes = new Float64Array(faces.length * 4);
      this.inSkin = new Float64Array(faces.length * 4);
    }
    faces.forEach(({ normal, constant }, i) => this.planes.set([normal.x, normal.y, normal.z, -constant], i * 4));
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

  // The first point of the skin that is inside. Bringing the faces of the hull
  // into the skin's space keeps every distance as it was in the world.
  //
  //   n·(M p) + c  =  (Mᵀ n)·p + (n·t + c)
  skinContact(surface: Surface): SkinHit | undefined {
    const { skin } = surface, world = skinFrame(surface);
    if (!skin || !this.bounds.intersectsBox(this.targetBounds.copy(skin.box).applyMatrix4(world))) return;
    const { planes, inSkin } = this, m = world.elements, { tolerance } = this.hull;
    for (let k = 0; k < planes.length; k += 4) {
      const x = planes[k], y = planes[k + 1], z = planes[k + 2];
      inSkin[k] = m[0] * x + m[1] * y + m[2] * z;
      inSkin[k + 1] = m[4] * x + m[5] * y + m[6] * z;
      inSkin[k + 2] = m[8] * x + m[9] * y + m[10] * z;
      inSkin[k + 3] = m[12] * x + m[13] * y + m[14] * z + planes[k + 3];
    }
    this.targetBounds.copy(this.bounds).applyMatrix4(this.localFromWorld.copy(world).invert());
    const { points, starts, order } = skin;
    let first = skin.count;
    for (let cell = 0; cell < skin.cells; cell++) {
      if (!skin.touches(cell, this.targetBounds)) continue;
      // A cell has its points in order, so the first one inside is its lowest.
      search: for (let k = starts[cell]; k < starts[cell + 1]; k++) {
        const i = order[k];
        if (i >= first) break;
        const x = points[i * 3], y = points[i * 3 + 1], z = points[i * 3 + 2];
        for (let f = 0; f < inSkin.length; f += 4)
          if (inSkin[f] * x + inSkin[f + 1] * y + inSkin[f + 2] * z + inSkin[f + 3] > tolerance) continue search;
        first = i;
        break;
      }
    }
    if (first < skin.count) return { point: skin.point(first, new Vector3()).applyMatrix4(world), depth: 0 };
  }
}

// A chord between distant tip positions cuts inside the arc. Bound the arc per
// contact test so even the extended whirlwind blade follows the rotating edge.
export class BladeSweepPath {
  private readonly startPosition = new Vector3();
  private readonly endPosition = new Vector3();
  private readonly startRotation = new Quaternion();
  private readonly endRotation = new Quaternion();
  private readonly startScale = new Vector3();
  private readonly endScale = new Vector3();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3();
  private readonly from = new Matrix4();
  private readonly to = new Matrix4();

  private sample(time: number, out: Matrix4) {
    return out.compose(
      this.position.lerpVectors(this.startPosition, this.endPosition, time),
      this.rotation.slerpQuaternions(this.startRotation, this.endRotation, time),
      this.scale.lerpVectors(this.startScale, this.endScale, time),
    );
  }

  trace(start: Matrix4, end: Matrix4, interval: Vector2, dt: number,
    visit: (from: Matrix4, to: Matrix4, stepTime: number) => void) {
    start.decompose(this.startPosition, this.startRotation, this.startScale);
    end.decompose(this.endPosition, this.endRotation, this.endScale);
    const span = interval.y - interval.x;
    const radians = this.startRotation.angleTo(this.endRotation) * span;
    const steps = Math.max(1, Math.ceil(radians / (Math.PI / 9)));
    const stepTime = dt * span / steps;
    if (interval.x === 0) this.from.copy(start);
    else this.sample(interval.x, this.from);
    for (let i = 1; i <= steps; i++) {
      const t = i === steps ? interval.y : interval.x + span * i / steps;
      if (t === 1) this.to.copy(end);
      else this.sample(t, this.to);
      visit(this.from, this.to, stepTime);
      this.from.copy(this.to);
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

// The other end. In the frame of the heel of the blade, like the sword's.
const knobSize = .17, knobY = greatsword.pommel - greatsword.heel;
export class PommelHitbox extends BladeVolume {
  readonly grip = new Vector3(0, knobY + .22, 0);
  readonly end = new Vector3(0, knobY - .06, 0);
  private readonly knob = [-1, 1].flatMap(x => [-1, 1].flatMap(z => [.10, -.16].map(y => new Vector3(x * knobSize, knobY + y, z * knobSize))));
  sweep(from: Matrix4, to: Matrix4) {
    this.sizeCorners(2 * this.knob.length);
    this.knob.forEach((p, i) => {
      this.corners[i].copy(p).applyMatrix4(from);
      this.corners[i + this.knob.length].copy(p).applyMatrix4(to);
    });
    this.build();
  }
}
