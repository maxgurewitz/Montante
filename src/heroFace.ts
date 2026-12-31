import * as T from "three";
import { fitClothing } from "./fittedAnatomy";
import type { Splat } from "./splats";
import encoded from "virtual:hero-face";

// The fighter's face, sculpted from a head scan by tools/bake_hero_face.py.
// Infinite, 3D Head Scan by Lee Perry-Smith, CC BY 3.0. The derivative reshapes
// the face, opens the eyes and grows the brows and the beard.
const bytes = 16, low = [-.15, -.05, -.19], span = [.30, .33, .34];
const finishes = [
  { rough: .76, thin: .00030 },
  // The dye of the second fighter tells hair from skin by this.
  { rough: .95, thin: .00028 },
  { rough: .30, thin: .00016 },
];
// Up close all of it, and from afar only one sample of `every`.
export function heroFace(every = 1): Splat[] {
  const file = new DataView(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)).buffer);
  const splats: Splat[] = [];
  for (let at = 0, i = 0; at < file.byteLength; at += bytes, i++) {
    const kind = file.getUint8(at + 15), { rough, thin } = finishes[kind];
    // From afar one of a few stands for its neighbours.
    if (every > 1 && i % every) continue;
    const place = (k: number) => low[k] + span[k] * file.getUint16(at + 2 * k, true) / 65535;
    const turn = (k: number) => file.getInt8(at + 6 + k) / 127, wide = Math.sqrt(every);
    const x = place(0), y = place(1), z = place(2), a = Math.atan2(x, -z);
    // The hair covers the crown.
    if (y > .144 + .068 * Math.cos(a) + .008 * Math.cos(3 * a)) continue;
    splats.push({
      p: [x, y, z],
      s: [file.getUint8(at + 13) * 4e-5 * (kind === 1 ? every : wide), file.getUint8(at + 14) * 4e-5 * (kind === 1 ? 1 : wide), thin],
      q: new T.Quaternion(turn(0), turn(1), turn(2), turn(3)).normalize(),
      c: file.getUint8(at + 10) << 16 | file.getUint8(at + 11) << 8 | file.getUint8(at + 12),
      m: 0, rough,
    });
  }
  fitClothing("head", 1, splats);
  return splats;
}
