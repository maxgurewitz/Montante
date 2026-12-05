import * as THREE from "three";

export type Particle = {
  p: THREE.Vector3;
  previous: THREE.Vector3;
  mass: number;
  radius: number;
};
export type Link = { a: Particle; b: Particle; length: number; minimum?: number };
export const ragdollStep = 1 / 60;

export function stepRagdoll(points:Particle[], links:Link[], floor:number, iterations=5) {
  const h = ragdollStep;
  for (const pt of points) {
    const delta = pt.p.clone().sub(pt.previous).multiplyScalar(0.997);
    if (pt.p.y <= floor + pt.radius + 0.003) {
      const slip = Math.hypot(delta.x, delta.z);
      const friction = Math.max(
        0,
        1 -
          (0.75 * 15 * h * h + 0.44 * Math.max(0, -delta.y)) /
            Math.max(0.00001, slip),
      );
      delta.x *= friction;
      delta.z *= friction;
    }
    pt.previous.copy(pt.p);
    pt.p.add(delta);
    pt.p.y -= 15 * h * h;
  }
  const delta = new THREE.Vector3();
  for (let i = 0; i < iterations; i++) {
    for (const l of links) {
      delta.subVectors(l.b.p, l.a.p);
      const n = delta.length();
      const length = l.minimum === undefined ? l.length : THREE.MathUtils.clamp(n,l.minimum,l.length);
      if (n < 0.00001 || n === length) continue;
      delta.multiplyScalar((n - length) / (n * (l.a.mass + l.b.mass)));
      l.a.p.addScaledVector(delta, l.b.mass);
      l.b.p.addScaledVector(delta, -l.a.mass);
    }
    for (const p of points)
      p.p.y = Math.max(floor + p.radius, p.p.y);
  }
}
