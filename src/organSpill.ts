import { jackalForm, vultureForm } from "./bestiary";
import { unaccented } from "./killFlash";
import * as T from "three";
import { cloud, type Splat } from "./splats";

export type Organ = "brain" | "gut";
export function openedOrgan(
  kind: string,
  mesh: T.Mesh,
  cap: T.BufferGeometry,
  plane: T.Plane,
  form: number,
) {
  if (kind !== "head" && kind !== "spine" && kind !== "hip") return;
  const brain = kind === "head";
  let toPlate: T.Matrix4, center: T.Vector3, radii: T.Vector3;
  if (form === vultureForm) {
    // The vulture is sculpted in joint space. Its cranium lies behind the
    // bill and its body cavity straddles the spine and hip joints.
    toPlate = new T.Matrix4();
    center = brain ? new T.Vector3(0,.15,-.014) : kind==="spine"
      ? new T.Vector3(0,.21,.043) : new T.Vector3(0,.058,.065);
    radii = brain ? new T.Vector3(.11,.09,.095) : kind==="spine"
      ? new T.Vector3(.19,.24,.16) : new T.Vector3(.16,.12,.12);
  } else if (form === jackalForm && kind !== "hip") {
    // The jackal's skull and chest use joint space. Its hips still use the atlas.
    toPlate = new T.Matrix4();
    center = brain ? new T.Vector3(0,.197,-.05) : new T.Vector3(0,.21,.01);
    radii = brain ? new T.Vector3(.15,.145,.13) : new T.Vector3(.18,.26,.145);
  } else if (!(mesh.material as T.ShaderMaterial).uniforms.partToPlate) {
    // A trunk carved without a plate, like the grizzly's, is full of gut.
    const box = mesh.geometry.boundingBox!;
    toPlate = new T.Matrix4();
    center = box.getCenter(new T.Vector3());
    radii = box.getSize(new T.Vector3()).multiplyScalar(.27);
  } else {
    toPlate = (mesh.material as T.ShaderMaterial).uniforms.partToPlate.value;
    center = brain
      ? new T.Vector3(.5, form === 1 ? .43 : .39, form === 1 ? .72 : .58)
      : new T.Vector3(.5,.68,.46);
    radii = brain ? new T.Vector3(.17,.17,.16) : new T.Vector3(.24,.26,.23);
  }
  const local = toPlate.clone().invert();
  const attr = cap.getAttribute("position"),
    tri = new T.Triangle(),
    nearest = new T.Vector3(),
    anchor = new T.Vector3();
  let best = 1;
  for (let i = 0; i < attr.count; i += 3) {
    for (const [j, p] of [tri.a, tri.b, tri.c].entries())
      p.fromBufferAttribute(attr, i + j)
        .applyMatrix4(toPlate)
        .sub(center)
        .divide(radii);
    tri.closestPointToPoint(new T.Vector3(), nearest);
    const d = nearest.lengthSq();
    if (d < best) {
      best = d;
      anchor.copy(nearest);
    }
  }
  if (best === 1) return;
  anchor.multiply(radii).add(center).applyMatrix4(local);
  return {
    type: (brain ? "brain" : "gut") as Organ,
    anchor,
    side: plane.distanceToPoint(center.applyMatrix4(local)) < 0 ? -1 : 1,
  };
}

const up = new T.Vector3(0, 1, 0);
// One of these goes from body to body. Its splats never change in number or
// colour, and `spill` lays them out for a new wound.
export class OrganSpill {
  private readonly points: T.Vector3[];
  private readonly last: T.Vector3[];
  private readonly spans: number[] = [];
  readonly mesh: T.Mesh;
  private readonly origin = new T.Vector3();
  private node?: T.Object3D;
  private readonly anchor = new T.Vector3();
  private floor = 0;
  private age = 0;
  private accumulator = 0;
  private delta = new T.Vector3();
  private axis = new T.Vector3();
  private turn = new T.Quaternion();
  private radius = 0;
  constructor(readonly type: Organ) {
    const gut = type === "gut", count = gut ? 25 : 5;
    this.points = Array.from({ length: count }, () => new T.Vector3());
    this.last = this.points.map(() => new T.Vector3());
    const samples: Splat[] = [], p: Splat["p"] = [0, 0, 0], s: Splat["s"] = [0, 0, 0];
    for (let i = 0; i < count; i++) {
      if (!gut) {
        samples.push({ p, s, c: 0x5a1620, m: 0, rough: .3 });
        for (let j = 0; j < 7; j++) samples.push({ p, s, c: j % 3 ? 0x9b4543 : 0x853137, m: 0, rough: .24 });
      } else if (i) samples.push({ p, s, c: i % 7 === 0 ? 0x42141c : 0x601c25, m: .065, rough: .23 });
    }
    this.mesh = cloud(samples);
    for (const name of ["center", "radii", "rotation"])
      (this.mesh.geometry.getAttribute(name) as T.BufferAttribute).setUsage(T.DynamicDrawUsage);
    (this.mesh.material as T.ShaderMaterial).defines[gut ? "EXPOSED_ORGAN" : "BLOODIED_TISSUE"] = 1;
    this.mesh.name = gut ? "intestinal-coil" : "brain-fragments";
    this.mesh.frustumCulled = false;
  }
  spill(
    scene: T.Scene,
    node: T.Object3D,
    anchor: T.Vector3,
    matrix: T.Matrix4,
    normal: T.Vector3,
    velocity: T.Vector3,
    scale: number,
    floor: number,
    pulse=unaccented,
  ) {
    this.node = node;
    this.anchor.copy(anchor);
    this.floor = floor;
    this.age = this.accumulator = 0;
    this.origin.copy(anchor).applyMatrix4(matrix);
    const gut = this.type === "gut", count = this.points.length;
    this.radius = (gut ? 0.052 : 0.083) * scale;
    const lateral = new T.Vector3()
      .crossVectors(
        normal,
        Math.abs(normal.y) > 0.9 ? new T.Vector3(1, 0, 0) : up,
      )
      .normalize();
    const cross = new T.Vector3().crossVectors(normal, lateral);
    const radii = this.mesh.geometry.getAttribute("radii");
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1),
        angle = t * (gut ? Math.PI * 4.6 : Math.PI * 2);
      const p = this.points[i].copy(this.origin)
        .addScaledVector(normal, (0.025 + t * (gut ? 0.4 : 0.12)) * scale)
        .addScaledVector(
          lateral,
          (gut ? 0.125 : 0.09) * scale * (Math.cos(angle) - 1),
        )
        .addScaledVector(cross, (gut ? 0.12 : 0.09) * scale * Math.sin(angle));
      this.last[i].copy(p)
        .addScaledVector(velocity, -(0.5 + 0.45 * t) / 60)
        .addScaledVector(normal, (-(0.35 + t * 0.9) * scale) / 60)
        .addScaledVector(lateral, (-Math.sin(angle) * scale * 0.55) / 60);
      if (i) this.spans[i - 1] = p.distanceTo(this.points[i - 1]);
      if (gut) continue;
      const r = this.radius * (1.25 - 0.42 * t);
      radii.setXYZ(i * 8, r * 1.23, r, r * 0.91);
      for (let j = 1; j < 8; j++) radii.setXYZ(i * 8 + j, r * 0.33, r * 0.61, r * 0.41);
    }
    radii.needsUpdate = true;
    (this.mesh.material as T.ShaderMaterial).uniforms.killPulse=pulse;
    this.mesh.position.copy(this.origin);
    this.mesh.visible = true;
    scene.add(this.mesh);
    this.pose();
  }
  update(dt: number) {
    this.age += dt;
    this.accumulator += Math.min(0.08, dt);
    while (this.accumulator >= 1 / 60) {
      this.accumulator -= 1 / 60;
      if (this.age < 5) this.step();
    }
    this.pose();
    this.mesh.position.y = this.origin.y - Math.max(0, this.age - 10) * 0.5;
  }
  private step() {
    const gut = this.type === "gut";
    if (gut) this.points[0].copy(this.node!.localToWorld(this.anchor.clone()));
    for (let i = gut ? 1 : 0; i < this.points.length; i++) {
      const p = this.points[i],
        last = this.last[i];
      this.delta
        .subVectors(p, last)
        .multiplyScalar(p.y <= this.floor + this.radius + 0.002 ? 0.72 : 0.99);
      last.copy(p);
      p.add(this.delta);
      p.y = Math.max(this.floor + this.radius, p.y - 14 / 3600);
    }
    if (!gut) return;
    for (let k = 0; k < 7; k++)
      for (let i = 1; i < this.points.length; i++) {
        const a = this.points[i - 1],
          b = this.points[i];
        this.delta.subVectors(b, a);
        const len = this.delta.length();
        this.delta.multiplyScalar(
          (len - this.spans[i - 1]) / Math.max(0.0001, len),
        );
        if (i > 1) a.addScaledVector(this.delta, 0.5);
        b.addScaledVector(this.delta, i === 1 ? -1 : -0.5);
        b.y = Math.max(this.floor + this.radius, b.y);
      }
  }
  private pose() {
    const geom = this.mesh.geometry,
      centers = geom.getAttribute("center"),
      radii = geom.getAttribute("radii"),
      rot = geom.getAttribute("rotation");
    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i];
      this.delta.subVectors(p, this.origin);
      if (this.type === "gut") {
        if (!i) continue;
        this.axis.subVectors(this.points[i - 1], p);
        const length = this.axis.length();
        this.delta.addScaledVector(this.axis, 0.5);
        this.turn.setFromUnitVectors(up, this.axis.normalize());
        centers.setXYZ(i - 1, this.delta.x, this.delta.y, this.delta.z);
        radii.setXYZ(
          i - 1,
          this.radius,
          length * 0.53 + this.radius * 0.83,
          this.radius * 0.93,
        );
        rot.setXYZW(i - 1, this.turn.x, this.turn.y, this.turn.z, this.turn.w);
      } else {
        const r = radii.getY(i * 8);
        centers.setXYZ(i * 8, this.delta.x, this.delta.y, this.delta.z);
        const phase = i * 1.7 + Math.min(0.8, this.age) * 2.7;
        for (let j = 0; j < 7; j++) {
          const a = phase + (j * 2 * Math.PI) / 7;
          centers.setXYZ(
            i * 8 + j + 1,
            this.delta.x + r * 0.88 * Math.cos(a),
            this.delta.y + r * (0.29 + 0.18 * Math.sin(2 * a)),
            this.delta.z + r * 0.68 * Math.sin(a),
          );
          this.turn.setFromAxisAngle(up, -a);
          rot.setXYZW(
            i * 8 + j + 1,
            this.turn.x,
            this.turn.y,
            this.turn.z,
            this.turn.w,
          );
        }
      }
    }
    centers.needsUpdate = rot.needsUpdate = true;
    if (this.type === "gut") radii.needsUpdate = true;
  }
  detach() {
    this.mesh.removeFromParent();
    this.node = undefined;
  }
  dispose() {
    this.detach();
    this.mesh.geometry.dispose();
    (this.mesh.material as T.Material).dispose();
  }
}
