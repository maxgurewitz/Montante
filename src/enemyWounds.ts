import * as T from "three";
import { unaccented, type KillPulse } from "./killFlash";
import { skinCells } from "./skinCells";
import type { Blow } from "./sever";

export const woundCapacity = 6;
// Where the cuts are, for everything that is cut along with the skin.
export const slashes = ["cutCenters", "cutAxes", "cutWidths"] as const;
export type BloodPigment = "red" | "teal";

// A single linked program handles the first wound, a severed surface and a
// wounded part that is subsequently severed. The neutral plane keeps it whole.
export const injuryDefines = { ENEMY_WOUNDS: 1, CUT_SECTION: 1 };

export function enableInjury(material: T.ShaderMaterial, pigment:BloodPigment="red") {
  Object.assign(material.defines, injuryDefines);
  material.uniforms.tealBlood = {value:pigment==="teal"};
  material.uniforms.cutPlane ??= {value:new T.Vector4(0,0,0,1)};
  for (const name of slashes)
    material.uniforms[name] ??= { value: Array.from({length:woundCapacity}, () => new T.Vector4(0,0,0,0)) };
  material.uniforms.cutSlopes ??= {value:new Float32Array(woundCapacity)};
  material.needsUpdate = true;
}

export class EnemyWounds {
  constructor(private readonly exclusiveMaterials = false, readonly pigment:BloodPigment="red") {}

  // Wounded skin and still-visible spills keep this actor's uniform throughout
  // their lifetime. The fatal strike supplies the envelope they should follow.
  readonly blood: KillPulse = { value: unaccented.value };

  highlight(pulse: KillPulse) {
    this.blood.value = pulse.value;
  }

  private readonly patches = new Map<
    T.Mesh,
    { material: T.ShaderMaterial; next: number }
  >();

  slash(mesh: T.Mesh, blow: Blow, a: T.Triangle, b: T.Triangle, power: number,
        region?: {accepts: (point: T.Vector3) => boolean; size: number}) {
    const inverse = mesh.matrixWorld.clone().invert();
    const plane = blow.plane.clone().applyMatrix4(inverse);
    const travel = blow.travel.clone().transformDirection(inverse);
    const point = blow.point.clone().applyMatrix4(inverse);
    const sweep = [a, b].map(
      (t) =>
        new T.Triangle(
          ...([t.a, t.b, t.c].map((v) => v.clone().applyMatrix4(inverse)) as [
            T.Vector3,
            T.Vector3,
            T.Vector3,
          ]),
        ),
    );
    const centers = mesh.geometry.getAttribute("center"),
      rotations = mesh.geometry.getAttribute("rotation");
    const sample = new T.Vector3(),
      nearest = new T.Vector3(),
      anchor = new T.Vector3();
    let best = Infinity,
      index = 0;
    // The broad-phase contact can be under the hide. Pick the skin sample on
    // the swept blade nearest that contact, excluding projecting guard hairs.
    const finish = mesh.geometry.getAttribute("finish");
    const consider = (i: number) => {
      if (finish.getX(i) === -1) return;
      sample.fromBufferAttribute(centers, i);
      if (region && !region.accepts(sample)) return;
      const near = sample.distanceToSquared(point);
      if (near > best) return;
      const gap = Math.min(
        sweep[0].closestPointToPoint(sample, nearest).distanceToSquared(sample),
        sweep[1].closestPointToPoint(sample, nearest).distanceToSquared(sample),
      );
      const score = near + gap * 12;
      if (score < best || (score === best && i < index)) {
        best = score;
        index = i;
        anchor.copy(sample);
      }
    };
    const cells = skinCells(mesh.geometry);
    if (cells) {
      // Start on the contact, then use the best score as an exact lower-bound
      // rejection. A better anchor must be within that distance of the blow.
      let closest = cells[0], distance = Infinity;
      for (const cell of cells) {
        const d = cell.bounds.distanceToPoint(point);
        if (d < distance) { closest = cell; distance = d; }
      }
      for (const i of closest.indices) consider(i);
      for (const cell of cells) {
        if (cell === closest || cell.bounds.distanceToPoint(point) ** 2 > best) continue;
        for (const i of cell.indices) consider(i);
      }
    } else {
      for (let i = 0; i < centers.count; i++) consider(i);
    }
    if (!Number.isFinite(best)) return;
    const orient = new T.Quaternion(
      rotations.getX(index),
      rotations.getY(index),
      rotations.getZ(index),
      rotations.getW(index),
    );
    const normal = new T.Vector3(0, 0, 1).applyQuaternion(orient);
    const axis = new T.Vector3().crossVectors(normal, plane.normal);
    if (axis.lengthSq() < 0.025)
      axis.copy(travel).addScaledVector(normal, -travel.dot(normal));
    if (axis.lengthSq() < 0.001) axis.set(1, 0, 0).applyQuaternion(orient);
    axis.normalize();
    const across = new T.Vector3().crossVectors(normal, axis).normalize();
    let patch = this.patches.get(mesh);
    if (!patch) {
      const original = mesh.material as T.ShaderMaterial;
      const material = this.exclusiveMaterials ? original : original.clone();
      // Share atlas/light uniforms, while each injured part owns its cuts.
      material.uniforms = { ...original.uniforms, killPulse: this.blood };
      enableInjury(material,this.pigment);
      // Only what shares this skin, such as how it looks from far away. Other
      // parts can hang from the same joint, and theirs bends in another way.
      mesh.traverse((node) => {
        if ((node as T.Mesh).material === original) (node as T.Mesh).material = material;
      });
      // Hair parts around a cut, and is bloody beside it.
      for (const { name, material: hair } of mesh.children as T.Mesh<T.BufferGeometry, T.ShaderMaterial>[])
        if (name === "hair") for (const cut of slashes) hair.uniforms[cut].value = material.uniforms[cut].value;
      patch = { material, next: 0 };
      this.patches.set(mesh, patch);
    }
    const u = patch.material.uniforms,
      i = patch.next;
    const force = T.MathUtils.clamp(
      0.64 * (1 - Math.exp(-Math.max(0, blow.speed) / 16)) + 0.09 * power, 0, 1,
    );
    // A blade can open the flank more deeply than a thin wrist or snout.
    const size = mesh.geometry.boundingBox!.getSize(new T.Vector3());
    const thickness = Math.abs(normal.x) * size.x + Math.abs(normal.y) * size.y + Math.abs(normal.z) * size.z;
    const depth = Math.min(0.026 + 0.102 * force, thickness * 0.28);
    u.cutCenters.value[i].set(anchor.x, anchor.y, anchor.z, depth);
    const scale = region?.size ?? 1;
    u.cutAxes.value[i].set(axis.x, axis.y, axis.z, (0.24 + 0.31 * force) * scale);
    u.cutWidths.value[i].set(across.x, across.y, across.z, (0.032 + 0.068 * force) * scale);
    const lateral = plane.normal.dot(across);
    u.cutSlopes.value[i] = Math.abs(lateral) > 0.18
      ? T.MathUtils.clamp(plane.normal.dot(normal) / lateral, -0.75, 0.75)
      : 0;
    patch.next = (i + 1) % woundCapacity;
  }
  dispose() {
    if (!this.exclusiveMaterials) for (const p of this.patches.values()) p.material.dispose();
    this.patches.clear();
  }
}
