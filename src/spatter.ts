import * as T from "three";
import type { Figure } from "./figures";
import type { Blow } from "./sever";

// A bounded set of bone-local marks follows the actual splat surface,
// including switches between the near and far character geometry.
export class FighterBlood {
  private patches = new Map<
    T.Mesh,
    {
      material: T.ShaderMaterial;
      original: T.Material;
      marks: T.Vector4[];
      next: number;
    }
  >();
  private clothPoints = new Float32Array(0);
  private readonly clothBounds = new T.Box3();
  constructor(private figure: Figure) {}
  private mark(mesh: T.Mesh, p: T.Vector3, r: number, blade = false) {
    let patch = this.patches.get(mesh);
    if (!patch) {
      const original = mesh.material as T.ShaderMaterial;
      const material = original.clone();
      const marks = Array.from({ length: 8 }, () => new T.Vector4(0, 0, 0, 0));
      material.defines = {
        ...material.defines,
        FIGHTER_BLOOD: 1,
        ...(blade ? { BLADE_BLOOD: 1 } : {}),
      };
      if (blade) material.uniforms.cuttingLength = original.uniforms.cuttingLength;
      material.uniforms.brazierCenters = original.uniforms.brazierCenters;
      if (original.uniforms.fairyHealing) {
        material.uniforms.fairyHealing = original.uniforms.fairyHealing;
        material.uniforms.fairyContact = original.uniforms.fairyContact;
      }
      if (original.uniforms.injuryState) material.uniforms.injuryState = original.uniforms.injuryState;
      if (original.uniforms.hairOffsets) {
        material.uniforms.hairOffsets = original.uniforms.hairOffsets;
        material.uniforms.hairMantleDepth = original.uniforms.hairMantleDepth;
      }
      if (original.uniforms.capeBones)
        material.uniforms.capeBones = original.uniforms.capeBones;
      material.uniforms.bloodMarks = { value: marks };
      mesh.traverse((n) => {
        if (n instanceof T.Mesh) n.material = material;
      });
      patch = { original, material, marks, next: 0 };
      this.patches.set(mesh, patch);
    }
    patch.marks[patch.next].set(p.x, p.y, p.z, r);
    patch.next = (patch.next + 1) % patch.marks.length;
  }
  hit(blow: Blow, lethal: boolean) {
    const g = this.figure;
    g.root.updateWorldMatrix(true, true);
    const weapon = g.bladeHeel.parent!;
    const blade = weapon.children[0] as T.Mesh;
    const height = T.MathUtils.lerp(
      g.bladeHeel.position.y,
      g.bladeTip.position.y,
      blow.edgeFraction,
    );
    const x = Math.min(0.14, (g.bladeTip.position.y - height) * 0.36) * (blow.edgeSide || 1);
    const rand = Math.random;
    this.mark(blade, new T.Vector3(x, height, 0), lethal ? 0.17 : 0.13, true);
    this.mark(
      blade,
      new T.Vector3(x * 0.65, Math.max(0.36, height - 0.17 - rand() * 0.18), 0),
      0.06 + rand() * 0.04,
      true,
    );

    const target = g.root
      .getObjectByName("spine")!
      .localToWorld(new T.Vector3(0, 0.23, 0));
    const distance = blow.point.distanceTo(target);
    const reach = 2.7 + Math.min(0.5, blow.speed * 0.012);
    if (distance > reach) return;
    // Trace a fan of returning drops. The first skin, cloth or plate along
    // each ray catches the drop and shields the surfaces behind it.
    const p = new T.Vector3();
    const parts = g.bones
      .filter((b) => b.node !== weapon)
      .map((b) => {
        const mesh = b.node.children[0] as T.Mesh;
        const cloth = b.node.name === "cape" ? g.cloth : undefined;
        if (cloth) {
          // All returning drops see the same cloth pose for this impact.
          const samples = mesh.geometry.getAttribute("center");
          if (this.clothPoints.length < 3*samples.count) this.clothPoints = new Float32Array(3*samples.count);
          this.clothBounds.makeEmpty();
          for (let j=0;j<samples.count;j+=2) {
            cloth.sample(p.fromBufferAttribute(samples,j));
            p.toArray(this.clothPoints,3*j);
            this.clothBounds.expandByPoint(p);
          }
          this.clothBounds.expandByScalar(.05);
        }
        return { mesh, inverse: mesh.matrixWorld.clone().invert(), cloth };
      });
    const sprayCount = Math.ceil(
      (lethal ? 11 : 6) * (1 - (0.5 * distance) / reach),
    );
    const point = new T.Vector3(),
      localRay = new T.Ray();
    for (let i = 0; i < sprayCount; i++) {
      const direction = target
        .clone()
        .sub(blow.point)
        .addScaledVector(blow.travel, 0.1);
      direction.x += (rand() - 0.5) * 1.05;
      direction.y += (rand() - 0.45) * 1.27;
      direction.z += (rand() - 0.5) * 0.85;
      const end = blow.point
        .clone()
        .addScaledVector(
          direction.normalize(),
          Math.min(reach, distance + 0.45),
        );
      const apex = blow.point.clone().lerp(end, 0.55);
      apex.y += i % 3 === 0 ? 0.55 + rand() * 0.32 : 0.08;
      const ray = new T.Ray(blow.point.clone());
      let receiver: T.Mesh | undefined;
      const width = 0.025 + rand() * 0.025;
      for (const stop of [apex, end]) {
        ray.direction.subVectors(stop, ray.origin);
        let nearest = ray.direction.length();
        ray.direction.normalize();
        for (const { mesh, inverse, cloth } of parts) {
          localRay.copy(ray).applyMatrix4(inverse);
          if (!localRay.intersectsBox(cloth ? this.clothBounds : mesh.geometry.boundingBox!))
            continue;
          const samples = mesh.geometry.getAttribute("center");
          for (let j = 0; j < samples.count; j += 2) {
            if (cloth) p.fromArray(this.clothPoints,3*j);
            else p.fromBufferAttribute(samples,j);
            if (localRay.distanceSqToPoint(p) > width * width) continue;
            const along = p.sub(localRay.origin).dot(localRay.direction);
            if (along > 0 && along < nearest) {
              nearest = along;
              receiver = mesh;
              point.fromBufferAttribute(samples, j);
            }
          }
        }
        if (receiver) break;
        ray.origin.copy(stop);
      }
      if (receiver)
        this.mark(receiver, point, 0.036 + rand() * (lethal ? 0.1 : 0.07));
    }
  }
  reset() {
    for (const [mesh, patch] of this.patches) {
      mesh.traverse((n) => {
        if (n instanceof T.Mesh) n.material = patch.original;
      });
      patch.material.dispose();
    }
    this.patches.clear();
  }
}
