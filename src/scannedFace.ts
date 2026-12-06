import * as THREE from "three";
import encoded from "./face.b64?raw";
import type { Splat } from "./splats";

// Infinite, 3D Head Scan by Lee Perry-Smith, CC BY 3.0. The local derivative
// reshapes the face, changes the albedo and eyes, and samples it as surfels.
type FaceSample = Splat & { c: number };

export function scannedFace(): FaceSample[] {
  const bytes = atob(encoded.trim());
  const samples: FaceSample[] = [];
  const n = new THREE.Vector3();
  const axis = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < bytes.length; i += 8) {
    const x = bytes.charCodeAt(i + 3) / 127.5 - 1;
    const y = bytes.charCodeAt(i + 4) / 127.5 - 1;
    const z = 1 - Math.abs(x) - Math.abs(y);
    n.set(
      z < 0 ? (1 - Math.abs(y)) * Math.sign(x) : x,
      z < 0 ? (1 - Math.abs(x)) * Math.sign(y) : y,
      z,
    ).normalize();
    samples.push({
      p: [
        (bytes.charCodeAt(i) * 0.3) / 255 - 0.15,
        (bytes.charCodeAt(i + 1) * 0.33) / 255 - 0.05,
        (bytes.charCodeAt(i + 2) * 0.34) / 255 - 0.19,
      ],
      s: [0.0065, 0.0061, 0.00043],
      q: new THREE.Quaternion().setFromUnitVectors(axis, n),
      c:
        (bytes.charCodeAt(i + 5) << 16) |
        (bytes.charCodeAt(i + 6) << 8) |
        bytes.charCodeAt(i + 7),
      rough: 0.76,
    });
  }
  return samples;
}
