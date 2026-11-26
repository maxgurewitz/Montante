import * as T from "three";
import type { Blow } from "./sever";

const capacity = 6;

export class EnemyWounds {
  private readonly patches = new Map<
    T.Mesh,
    { material: T.ShaderMaterial; next: number }
  >();

  slash(mesh: T.Mesh, blow: Blow, a: T.Triangle, b: T.Triangle, power: number) {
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
    for (let i = 0; i < centers.count; i++) {
      if (finish.getX(i) === -1) continue;
      sample.fromBufferAttribute(centers, i);
      const near = sample.distanceToSquared(point);
      if (near >= best) continue;
      const gap = Math.min(
        ...sweep.map((t) =>
          t.closestPointToPoint(sample, nearest).distanceToSquared(sample),
        ),
      );
      const score = near + gap * 12;
      if (score < best) {
        best = score;
        index = i;
        anchor.copy(sample);
      }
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
      const material = original.clone();
      // Share atlas/light uniforms, while each injured part owns its cuts.
      material.uniforms = { ...original.uniforms };
      for (const name of ["cutCenters", "cutAxes", "cutWidths"])
        material.uniforms[name] = {
          value: Array.from({ length: capacity }, () => new T.Vector4(0, 0, 0, 0)),
        };
      material.defines = { ...original.defines, ENEMY_WOUNDS: 1 };
      mesh.traverse((node) => {
        if ((node as T.Mesh).isMesh) (node as T.Mesh).material = material;
      });
      patch = { material, next: 0 };
      this.patches.set(mesh, patch);
    }
    const u = patch.material.uniforms,
      i = patch.next;
    const force = T.MathUtils.clamp(blow.speed / 32 + power * 0.12, 0, 1);
    u.cutCenters.value[i].set(
      anchor.x,
      anchor.y,
      anchor.z,
      0.15 + 0.12 * force,
    );
    u.cutAxes.value[i].set(axis.x, axis.y, axis.z, 0.28 + 0.26 * force);
    u.cutWidths.value[i].set(
      across.x,
      across.y,
      across.z,
      0.033 + 0.028 * force,
    );
    patch.next = (i + 1) % capacity;
  }
  dispose() {
    for (const p of this.patches.values()) p.material.dispose();
    this.patches.clear();
  }
}
