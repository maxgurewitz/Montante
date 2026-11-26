import * as THREE from "three";
import { bestiary } from "./bestiary";
import type { Splat } from "./splats";

type V = [number, number, number];
type TubeRing = [number, number, number, number, number];
type Shade = (angle: number, t: number) => THREE.ColorRepresentation;
export type EnemyPart =
  | "hip"
  | "spine"
  | "head"
  | "neck"
  | "jaw"
  | "arm"
  | "forearm"
  | "thigh"
  | "shin"
  | "foot"
  | "tail";
const axisX = new THREE.Vector3(1, 0, 0);
const tau = 2 * Math.PI;

// Scale each bone in its own rest space. Geometry, sockets and ragdoll
// endpoints use the same dimensions, without scaling a child hierarchy.
export function beastDimensions(part: EnemyPart, form: number): V {
  const brute = form === 0,
    goat = form === 2;
  if (form === 3 || form === 4) {
    const wolf = form === 3;
    switch (part) {
      case "head":
      case "jaw":
        return wolf ? [1.02, 1.04, 1.49] : [1.28, 1.03, 1.12];
      case "spine":
        return wolf ? [1.05, 1.66, 0.97] : [1.12, 1.34, 0.93];
      case "hip":
        return wolf ? [0.69, 1, 0.76] : [0.71, 0.9, 0.7];
      case "arm":
      case "forearm":
        return wolf ? [0.85, 1.91, 0.79] : [0.94, 1.53, 0.84];
      case "thigh":
      case "shin":
        return wolf ? [0.79, 1.46, 0.78] : [0.78, 1.13, 0.78];
      case "foot":
        return [0.86, 1, 1.13];
      case "tail":
        return wolf ? [0.8, 0.84, 0.7] : [0.76, 0.76, 0.73];
      default:
        return [1, 1, 1];
    }
  }
  switch (part) {
    case "tail":
      return brute ? [1, 1, 0.69] : goat ? [0.87, 0.87, 0.52] : [1, 1, 1];
    case "head":
    case "jaw":
      return brute
        ? [1.23, 1.08, 1.34]
        : goat
          ? [0.86, 1.13, 1.22]
          : [1.22, 0.9, 1.72];
    case "spine":
      return [
        brute ? 1.48 : goat ? 0.85 : 1.14,
        goat ? 1.57 : 1.38,
        brute ? 1.25 : goat ? 0.85 : 0.95,
      ];
    case "hip":
      return [brute ? 0.9 : 0.74, 1, 0.78];
    case "arm":
      return [brute ? 1 : 0.72, goat ? 1.69 : 1.39, 0.82];
    case "forearm":
      return [brute ? 1.14 : 0.72, goat ? 1.68 : 1.46, 0.79];
    case "thigh":
      return [brute ? 0.88 : 0.72, goat ? 1.48 : 1.3, 0.85];
    case "shin":
      return [0.74, goat ? 1.45 : 1.32, 0.73];
    case "foot":
      return [0.8, 1, 1.28];
    default:
      return [1, 1, 1];
  }
}
class Sculpt {
  constructor(private scale: THREE.Vector3) {}
  readonly splats: Splat[] = [];
  // Sections contain the center and two cross-sectional radii. Their swept surface
  // carries thin oriented Gaussian footprints; the normals follow the anatomy.
  loft(
    rings: TubeRing[],
    tint: THREE.ColorRepresentation | Shade,
    around = 12,
    along = rings.length * 2,
  ) {
    const centerline = new THREE.CatmullRomCurve3(
      rings.map((r) => new THREE.Vector3(r[0], r[1], r[2])),
      false,
      "catmullrom",
      0.35,
    );
    const contour = new THREE.CatmullRomCurve3(
      rings.map((r) => new THREE.Vector3(r[3], r[4], 0)),
      false,
      "catmullrom",
      0.26,
    );
    // Transport the section basis along the curve. Switching guide axes
    // mid-horn rotates the ring abruptly and stretches a surfel across it.
    const steps = along * 2;
    const frames: THREE.Vector3[] = [];
    const turn = new THREE.Quaternion();
    let previous = centerline.getTangent(0).normalize();
    const guide =
      Math.abs(previous.x) > 0.8 ? new THREE.Vector3(0, 1, 0) : axisX;
    let widthAxis = guide
      .clone()
      .addScaledVector(previous, -guide.dot(previous))
      .normalize();
    for (let i = 0; i <= steps; i++) {
      const tangent = centerline.getTangent(i / steps).normalize();
      widthAxis = widthAxis
        .clone()
        .applyQuaternion(turn.setFromUnitVectors(previous, tangent));
      frames.push(widthAxis);
      previous = tangent;
    }
    const sample = (t: number, a: number) => {
      t = THREE.MathUtils.clamp(t, 0, 1);
      const center = centerline.getPoint(t),
        tangent = centerline.getTangent(t).normalize();
      const u = frames[Math.round(t * steps)];
      const w = new THREE.Vector3().crossVectors(tangent, u);
      const r = contour.getPoint(t);
      return center
        .addScaledVector(u, Math.cos(a) * Math.max(0.002, r.x))
        .addScaledVector(w, Math.sin(a) * Math.max(0.002, r.y))
        .multiply(this.scale);
    };
    for (let j = 0; j <= along; j++) {
      const t = j / along;
      // Back the thin skin with recessed solid sections. Oblique fur, teeth
      // and surface samples may cover less than a pixel at the gameplay zoom.
      if (around >= 10 && j > 0 && j < along && j % 2 === 1) {
        const center = centerline.getPoint(t).multiply(this.scale);
        const u = sample(t, 0).sub(center);
        const v = sample(t, Math.PI / 2).sub(center);
        const width = u.length(),
          depth = v.length();
        const axis = centerline.getTangent(t).multiply(this.scale).normalize();
        u.addScaledVector(axis, -u.dot(axis)).normalize();
        v.crossVectors(axis, u).normalize();
        const step = centerline
          .getPoint(Math.min(1, t + 1 / along))
          .sub(centerline.getPoint(Math.max(0, t - 1 / along)))
          .multiply(this.scale)
          .length();
        this.splats.push({
          p: center.toArray(),
          s: [width * 0.88, depth * 0.88, Math.max(0.004, step * 0.87)],
          q: new THREE.Quaternion().setFromRotationMatrix(
            new THREE.Matrix4().makeBasis(u, v, axis),
          ),
          c: typeof tint === "function" ? tint(0, t) : tint,
        });
      }
      for (let i = 0; i < around; i++) {
        const a = ((i + (j % 2) * 0.32) * tau) / around;
        const p = sample(t, a);
        const across = sample(t, a + (0.5 * tau) / around).sub(
          sample(t, a - (0.5 * tau) / around),
        );
        const down = sample(Math.min(1, t + 0.5 / along), a).sub(
          sample(Math.max(0, t - 0.5 / along), a),
        );
        const span = across.length(),
          step = down.length() * (j === 0 || j === along ? 2 : 1);
        across.normalize();
        down.addScaledVector(across, -across.dot(down)).normalize();
        const normal = new THREE.Vector3()
          .crossVectors(across, down)
          .normalize();
        const q = new THREE.Quaternion().setFromRotationMatrix(
          new THREE.Matrix4().makeBasis(across, down, normal),
        );
        this.splats.push({
          p: p.toArray(),
          s: [
            Math.max(0.003, span * 0.92),
            Math.max(0.003, step * 0.99),
            Math.max(0.002, Math.min(span, step) * 0.16),
          ],
          q,
          c: typeof tint === "function" ? tint(a, t) : tint,
        });
      }
    }
  }
  // Sample the authored skin to keep the coat rooted to moving anatomy.
  // Long locks lie over a dense, shorter coat; their axes carry the groom
  // direction into the strand shader and remain intact on a severed piece.
  groom(part: EnemyPart, form: number) {
    const skin = this.splats.slice(),
      head = part === "head",
      wolf = form === 3,
      hyena = form === 4;
    let seed = 196613 + form * 7919 + part.length * 977;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const furred = (s: Splat) => {
      if (!s.q || s.s[2] > 0.24 * Math.min(s.s[0], s.s[1])) return false;
      const [x, y, z] = s.p;
      if (!head) return true;
      // Leave the nose leather, orbital skin, ears' rims and horn sheaths bare.
      return (
        !!s.skin &&
        z > -0.135 * this.scale.z &&
        y < 0.32 * this.scale.y &&
        Math.abs(x) < 0.28 * this.scale.x
      );
    };
    const roots = skin.filter(furred);
    for (const root of roots) if (!root.skin) root.skin = "undercoat";
    if (!roots.length) return;
    const n = new THREE.Vector3(),
      flow = new THREE.Vector3(),
      cross = new THREE.Vector3(),
      out = new THREE.Vector3(),
      base = new THREE.Vector3(),
      matrix = new THREE.Matrix4();
    const colors = wolf
      ? [0x22272a, 0x424548, 0x676666, 0x817c70]
      : hyena
        ? [0x372a24, 0x66503a, 0x98784e, 0xb59a70]
        : form === 2
          ? [0x362e28, 0x57493b, 0x847766, 0xa0957f]
          : [0x201a19, 0x3e302c, 0x60504a, 0x837065];
    const mane = part === "spine" || head;
    const count = head
      ? 345
      : part === "spine"
        ? 500
        : part === "forearm"
          ? 120
          : 95;
    for (let i = 0; i < count; i++) {
      const root = roots[Math.floor(random() * roots.length)];
      base.fromArray(root.p);
      const u = (random() - 0.5) * 1.35,
        v = (random() - 0.5) * 1.35;
      base.add(
        out.set(root.s[0] * u, root.s[1] * v, 0).applyQuaternion(root.q!),
      );
      n.set(0, 0, 1).applyQuaternion(root.q!);
      // Loft rings can run from either end; choose the outward side.
      if (n.x * base.x + n.z * (base.z + (head ? 0.03 : 0)) < 0) n.negate();
      base.addScaledVector(n, 0.008 + random() * 0.012);
      const sweep = head ? 0.85 : mane ? 0.46 : 0.19;
      flow.set(
        0.26 * Math.sign(base.x) + 0.21 * (random() - 0.5),
        -1,
        sweep + 0.23 * random(),
      );
      flow
        .addScaledVector(n, -flow.dot(n))
        .addScaledVector(n, 0.3 + 0.32 * random())
        .normalize();
      cross.crossVectors(flow, n);
      if (cross.lengthSq() < 0.001) continue;
      cross.normalize();
      out.crossVectors(cross, flow).normalize();
      const long =
        0.57 *
        (mane ? 0.12 : 0.068) *
        (wolf ? 1.45 : hyena ? 0.94 : 1) *
        (0.65 + random());
      const width = (mane ? 0.013 : 0.009) * (0.62 + 0.72 * random());
      const band =
        Math.sin(21 * base.x + Math.sin(base.y * 11)) *
        Math.cos(15 * base.y + base.z * 10);
      const shade = random() + (hyena && band > 0.18 ? -0.42 : 0);
      const color =
        colors[shade < 0.16 ? 0 : shade < 0.56 ? 1 : shade < 0.91 ? 2 : 3];
      this.splats.push({
        p: base.addScaledVector(flow, long * 0.33).toArray(),
        s: [width, long * 0.68, 0.006],
        q: new THREE.Quaternion().setFromRotationMatrix(
          matrix.makeBasis(cross, flow, out),
        ),
        c: color,
        fiber: true,
      });
    }
  }
  tooth(x: number, y: number, z: number, height: number, width: number) {
    // Overlapping solid volumes keep the canines rounded even in profile.
    for (let i = 0; i < 4; i++) {
      const t = i / 4,
        r = width * (1 - 0.86 * t);
      this.dot(
        [
          x * (1 - 0.035 * t),
          y + height * t,
          z + Math.abs(height) * 0.14 * t * t,
        ],
        [r, Math.abs(height) * (0.32 - 0.13 * t), r * 0.88],
        i === 0 ? 0xa1977d : 0xc7bca2,
      );
    }
  }
  stroke(a: V, b: V, r: number, d: number, c: THREE.ColorRepresentation) {
    const start = new THREE.Vector3(...a).multiply(this.scale),
      end = new THREE.Vector3(...b).multiply(this.scale),
      axis = end.clone().sub(start);
    this.splats.push({
      p: start.lerp(end, 0.5).toArray(),
      s: [r, axis.length() * 0.64, d],
      q: new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        axis.normalize(),
      ),
      c,
    });
  }
  dot(p: V, s: V, c: THREE.ColorRepresentation) {
    this.splats.push({
      p: new THREE.Vector3(...p).multiply(this.scale).toArray(),
      s: new THREE.Vector3(...s).multiply(this.scale).toArray(),
      c,
    });
  }
}

export function buildEnemyPart(
  part: EnemyPart,
  d: number,
  form: number,
  index = 0,
): Splat[] {
  const scale = new THREE.Vector3(...beastDimensions(part, form));
  const p = new Sculpt(scale),
    reptile = form === 1,
    goat = form === 2;
  const wolf = form === 3,
    hyena = form === 4;
  const flesh = wolf
      ? 0x323843
      : hyena
        ? 0x926e43
        : reptile
          ? 0x354c4a
          : goat
            ? 0x563637
            : 0x302b30,
    light = wolf
      ? 0xa2a8ab
      : hyena
        ? 0xb99765
        : reptile
          ? 0x939879
          : goat
            ? 0xb48572
            : 0x84695a;
  const fur = 0x28292f,
    tuft = 0x3b393d,
    horn = 0x9a8871,
    ivory = 0xc5b89f;
  const muscle = (a: number, t: number) => {
    if (
      hyena &&
      Math.cos(8 * a + Math.sin(t * 15)) * Math.cos(t * 22 + Math.sin(5 * a)) >
        0.42
    )
      return 0x392e2c;
    const ridge = Math.cos(a * (reptile ? 11 : 7) + 2.1 * Math.sin(t * 4 + a));
    const grain = reptile
      ? Math.cos(t * 45 + 2.8 * Math.sin(a * 9))
      : Math.cos(3 * a + t * 9);
    return new THREE.Color(flesh).lerp(
      new THREE.Color(light),
      0.11 + 0.13 * Math.max(0, ridge) + 0.075 * Math.max(0, grain),
    );
  };
  if (part === "hip") {
    p.loft(
      [
        [0, -0.146, 0.03, 0.091, 0.11],
        [0, -0.077, 0.022, 0.219, 0.154],
        [0, 0.061, 0.022, 0.261, 0.177],
        [0, 0.186, 0, 0.215, 0.166],
      ],
      reptile ? flesh : fur,
      14,
    );
  } else if (part === "spine") {
    // Width, depth and center of the rib cage in transverse sections from
    // pelvis to nape. The shoulder socket sits at the penultimate wide section.
    const sections = [
      [
        [0.19, 0.16, 0.02],
        [0.23, 0.22, 0.03],
        [0.32, 0.27, 0.02],
        [0.39, 0.32, 0.03],
        [0.44, 0.35, 0.03],
        [0.43, 0.33, 0.06],
        [0.38, 0.3, 0.06],
        [0.24, 0.23, -0.03],
      ],
      [
        [0.19, 0.15, 0.01],
        [0.27, 0.17, 0.02],
        [0.32, 0.19, 0.04],
        [0.36, 0.2, 0.04],
        [0.39, 0.21, 0.03],
        [0.37, 0.19, 0.02],
        [0.27, 0.16, -0.01],
        [0.18, 0.15, -0.07],
      ],
      [
        [0.16, 0.13, 0.04],
        [0.17, 0.12, 0.05],
        [0.18, 0.13, 0.03],
        [0.27, 0.2, 0.01],
        [0.36, 0.24, -0.01],
        [0.4, 0.2, 0.01],
        [0.23, 0.13, 0.03],
        [0.12, 0.11, -0.06],
      ],
      [
        [0.15, 0.11, 0.04],
        [0.16, 0.13, 0.06],
        [0.19, 0.17, 0.04],
        [0.28, 0.23, 0.01],
        [0.4, 0.25, 0.01],
        [0.43, 0.21, 0.04],
        [0.31, 0.18, 0.07],
        [0.16, 0.13, -0.04],
      ],
      [
        [0.14, 0.13, 0.04],
        [0.18, 0.15, 0.04],
        [0.24, 0.18, 0.05],
        [0.29, 0.24, 0.08],
        [0.37, 0.29, 0.09],
        [0.38, 0.26, 0.09],
        [0.3, 0.21, 0.08],
        [0.17, 0.16, -0.03],
      ],
    ][form];
    const levels = [-0.084, 0.034, 0.171, 0.313, 0.427, 0.512, 0.6, 0.692];
    p.loft(
      sections.map(
        ([width, depth, z], i) => [0, levels[i], z, width, depth] as TubeRing,
      ),
      muscle,
      18,
      19,
    );
    if (reptile) {
      // Paired osteoderms catch grazing light over the entire armored back.
      for (const side of [-1, 1]) {
        for (let i = 0; i < 6; i++) {
          const y = 0.07 + i * 0.095,
            x = side * (0.09 + 0.018 * i);
          p.loft(
            [
              [x, y - 0.06, 0.18, 0.043, 0.035],
              [x, y, 0.235, 0.082, 0.056],
              [x, y + 0.055, 0.275, 0.039, 0.034],
              [x, y + 0.08, 0.29, 0.006, 0.008],
            ],
            i % 2 ? 0x666856 : 0x78765f,
            8,
            5,
          );
        }
      }
    }
    if (reptile) {
      // Broad ventral scutes fold over the abdomen in graduated intervals.
      for (let i = 0; i < 7; i++) {
        const y = 0.015 + 0.077 * i,
          x = 0.135 + (0.079 * i) / 6,
          z = -0.179 - (0.075 * i) / 6;
        p.stroke(
          [-x, y + 0.016, z + 0.056],
          [0, y - 0.009, z - 0.008],
          0.03,
          0.025,
          0x998d70,
        );
        p.stroke(
          [0, y - 0.009, z - 0.008],
          [x, y + 0.016, z + 0.056],
          0.03,
          0.025,
          0x998d70,
        );
      }
      for (let i = 0; i < 7; i++) {
        const y = 0.091 + i * 0.075,
          z = 0.17 + 0.063 * Math.sin(i * 0.5);
        p.loft(
          [
            [0, y, z, 0.053, 0.041],
            [0, y + 0.038, z + 0.058, 0.039, 0.03],
            [0, y + 0.069, z + 0.092, 0.003, 0.002],
          ],
          0x4b5548,
          7,
          3,
        );
      }
    } else {
      // Pectoral planes and abdominal furrows follow the surface of the rib cage.
      for (const side of [-1, 1]) {
        p.stroke(
          [side * 0.041, 0.465, -0.228],
          [side * 0.239, 0.406, -0.204],
          0.071,
          0.032,
          light,
        );
        for (let i = 0; i < 3; i++)
          p.stroke(
            [side * 0.08, 0.15 + i * 0.065, -0.154],
            [side * 0.213, 0.17 + i * 0.069, -0.15],
            0.021,
            0.021,
            0x61534c,
          );
        if (goat) {
          // Exposed ribs wrap from the breastbone around the hollow flanks.
          for (let i = 0; i < 5; i++) {
            const h = i / 4,
              y = 0.17 + h * 0.26,
              w = 0.23 + h * 0.15;
            p.loft(
              [
                [side * 0.035, y + 0.028, -0.19 - h * 0.06, 0.018, 0.022],
                [side * w * 0.64, y - 0.028, -0.16 - h * 0.055, 0.024, 0.026],
                [side * w, y + 0.008, -0.045, 0.029, 0.029],
                [side * w * 0.88, y + 0.09, 0.116, 0.014, 0.022],
              ],
              0xbba38a,
              7,
              6,
            );
          }
        }
      }
    }
    // Build each dorsal silhouette in large planes that survive the overhead camera.
    for (const side of [-1, 1]) {
      if (form === 0) {
        p.loft(
          [
            [side * 0.14, 0.28, 0.13, 0.08, 0.08],
            [side * 0.24, 0.47, 0.16, 0.19, 0.19],
            [side * 0.22, 0.65, 0.065, 0.17, 0.16],
            [side * 0.09, 0.77, -0.09, 0.09, 0.09],
            [side * 0.065, 0.71, -0.17, 0.035, 0.05],
          ],
          muscle,
          12,
          10,
        );
      } else if (wolf || hyena) {
        const count = wolf ? 7 : 5;
        for (let i = 0; i < count; i++) {
          const t = i / (count - 1);
          const x = side * (wolf ? 0.16 + 0.27 * t : 0.04 + 0.13 * t);
          const height = hyena
            ? 0.94 + 0.025 * side - 0.22 * t
            : 0.72 - 0.12 * t;
          p.loft(
            [
              [x * 0.74, height - 0.16, 0.02, 0.065, 0.075],
              [x, height, 0.12, 0.07, 0.065],
              [
                x + side * 0.045,
                height - (wolf ? 0.14 : 0.06),
                0.25,
                0.05,
                0.045,
              ],
              [
                x + side * (wolf ? 0.11 : 0.04),
                height - (wolf ? 0.36 : 0.14),
                (wolf ? 0.48 : 0.32) - 0.04 * t,
                0.004,
                0.004,
              ],
            ],
            i % 3 === 0 ? (wolf ? 0x666672 : 0x634838) : fur,
            7,
            5,
          );
        }
      } else if (goat) {
        // Hanging fleece tapers below the bony shoulder blades.
        for (let i = 0; i < 4; i++) {
          const x = side * (0.24 + i * 0.035),
            y = 0.54 - 0.025 * i;
          p.loft(
            [
              [x, y, 0.12, 0.065, 0.075],
              [x + side * 0.032, y - 0.14, 0.16, 0.063, 0.05],
              [x + side * 0.04, y - 0.32 - 0.04 * (i % 2), 0.19, 0.004, 0.004],
            ],
            i % 2 ? 0x594742 : 0x806554,
            7,
            5,
          );
        }
      }
    }
  } else if (part === "neck") {
    p.loft(
      [
        [0, -0.08, 0.035, 0.16, 0.14],
        [0, 0.07, 0.018, 0.146, 0.145],
        [0, 0.23, -0.03, 0.116, 0.13],
        [0, 0.34, -0.12, 0.125, 0.115],
      ],
      (angle, t) =>
        Math.sin(angle) > 0.13
          ? Math.cos(t * 34) > 0.54
            ? 0x80765e
            : 0xb9a480
          : muscle(angle, t),
      16,
      20,
    );
    for (let i = 0; i < 3; i++) {
      const y = 0.05 + i * 0.09,
        z = 0.14 - i * 0.034;
      p.loft(
        [
          [0, y, z, 0.05, 0.04],
          [0, y + 0.035, z + 0.048, 0.039, 0.03],
          [0, y + 0.071, z + 0.082, 0.004, 0.004],
        ],
        0x535d51,
        7,
        4,
      );
    }
  } else if (part === "head") {
    const facialSurface = () => {
      for (const sample of p.splats) sample.skin = "face";
    };
    if (goat || wolf || hyena) {
      const length = goat ? 0.36 : wolf ? 0.43 : 0.34;
      p.loft(
        [
          [0, 0.16, 0.1, 0.11, 0.12],
          [0, 0.17, 0.016, 0.19, 0.165],
          [0, 0.15, -0.09, 0.194, 0.15],
          [0, 0.116, -0.17, 0.153, 0.108],
          [0, 0.092, -length * 0.77, 0.105, 0.074],
          [0, 0.062, -length, 0.078, 0.052],
        ],
        goat
          ? (a, t) =>
              new THREE.Color(0x726457).lerp(
                new THREE.Color(0xb8ad94),
                0.32 + 0.3 * Math.cos(a) + 0.16 * t,
              )
          : muscle,
        16,
        14,
      );
      facialSurface();
      p.dot([0, 0.07, -length - 0.014], [0.065, 0.033, 0.031], 0x393231);
      for (const side of [-1, 1]) {
        p.loft(
          [
            [side * 0.148, 0.22, 0.017, 0.086, 0.055],
            [side * (hyena ? 0.202 : 0.182), 0.32, 0.034, 0.08, 0.044],
            [
              side * (hyena ? 0.228 : 0.204),
              hyena ? 0.39 : 0.46,
              0.065,
              hyena ? 0.055 : 0.006,
              hyena ? 0.037 : 0.004,
            ],
            [
              side * (hyena ? 0.212 : 0.205),
              hyena ? 0.415 : 0.47,
              0.084,
              0.006,
              0.005,
            ],
          ],
          goat ? 0x706052 : muscle,
          8,
          7,
        );
        for (let i = 0; i < 5; i++) {
          const z = -length * (0.45 + i * 0.111),
            w = 0.122 - i * 0.009;
          p.tooth(
            side * w,
            0.047,
            z,
            goat ? -0.036 : i === 3 ? -0.115 : -0.065,
            goat ? 0.014 : 0.017,
          );
        }
        if (goat) {
          p.loft(
            [
              [side * 0.113, 0.233, 0.021, 0.072, 0.08],
              [side * 0.145, 0.414, 0.07, 0.071, 0.069],
              [side * 0.29, 0.58, 0.218, 0.054, 0.058],
              [side * 0.38, 0.565, 0.355, 0.036, 0.039],
              [side * 0.4, 0.46, 0.485, 0.014, 0.017],
              [side * 0.365, 0.37, 0.515, 0.003, 0.003],
            ],
            (_a, t) =>
              new THREE.Color(0x65584c).lerp(
                new THREE.Color(ivory),
                0.24 + 0.36 * t + 0.22 * Math.cos(t * 69),
              ),
            16,
            32,
          );
          for (let i = 0; i < 6; i++)
            p.loft(
              [
                [side * (0.018 + i * 0.015), -0.004, -0.247, 0.035, 0.035],
                [side * (0.026 + i * 0.014), -0.14, -0.209, 0.035, 0.033],
                [
                  side * (0.043 + i * 0.013),
                  -0.37 + i * 0.024,
                  -0.153,
                  0.002,
                  0.003,
                ],
              ],
              i % 2 ? fur : tuft,
              6,
              5,
            );
        } else {
          for (let i = 0; i < 5; i++)
            p.loft(
              [
                [side * 0.137, 0.205 - i * 0.03, -0.052, 0.055, 0.056],
                [side * 0.205, 0.168 - i * 0.027, 0.018, 0.048, 0.048],
                [
                  side * (0.3 - i * 0.009),
                  0.11 - i * 0.046,
                  0.107,
                  0.003,
                  0.004,
                ],
              ],
              wolf ? (i % 2 ? 0x777e81 : 0x535d65) : flesh,
              6,
              5,
            );
        }
      }
    } else if (reptile) {
      p.loft(
        [
          [0, 0.075, 0.16, 0.1, 0.115],
          [0, 0.12, 0.064, 0.213, 0.17],
          [0, 0.126, -0.061, 0.252, 0.172],
          [0, 0.103, -0.174, 0.209, 0.135],
          [0, 0.085, -0.286, 0.155, 0.096],
          [0, 0.068, -0.411, 0.128, 0.061],
          [0, 0.061, -0.468, 0.035, 0.025],
        ],
        muscle,
        16,
        14,
      );
      facialSurface();
      // A low saw-toothed casque follows the brow back into the nape.
      for (const side of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const z = -0.15 + i * 0.084,
            x = side * (0.12 + 0.017 * i),
            h = 0.2 - i * 0.012;
          p.loft(
            [
              [x, h - 0.05, z, 0.055, 0.06],
              [x + side * 0.035, h + 0.02, z + 0.012, 0.046, 0.05],
              [x + side * 0.062, h + 0.078, z + 0.046, 0.031, 0.033],
              [x + side * 0.083, h + 0.111, z + 0.11, 0.002, 0.003],
            ],
            (_a, t) => (t > 0.62 ? 0x98886e : 0x45514b),
            7,
            6,
          );
        }
      }
      for (const side of [-1, 1]) {
        p.stroke(
          [side * 0.122, -0.005, -0.22],
          [side * 0.104, -0.001, -0.424],
          0.018,
          0.02,
          0x422a2a,
        );
        for (let i = 0; i < 6; i++)
          p.tooth(
            side * (0.134 - i * 0.009),
            0.009,
            -0.225 - i * 0.039,
            i === 3 ? -0.093 : -0.055,
            0.014,
          );
      }
    } else {
      p.loft(
        [
          [0, -0.082, -0.103, 0.089, 0.092],
          [0, -0.012, -0.097, 0.149, 0.179],
          [0, 0.095, -0.075, 0.217, 0.216],
          [0, 0.21, -0.035, 0.224, 0.196],
          [0, 0.279, -0.009, 0.19, 0.165],
          [0, 0.329, 0.016, 0.092, 0.084],
        ],
        muscle,
        16,
        12,
      );
      p.loft(
        [
          [0, 0.091, -0.114, 0.133, 0.108],
          [0, 0.096, -0.209, 0.159, 0.102],
          [0, 0.063, -0.287, 0.142, 0.077],
          [0, 0.065, -0.353, 0.081, 0.046],
        ],
        muscle,
        13,
        9,
      );
      facialSurface();
      p.dot([0, 0.083, -0.345], [0.083, 0.041, 0.035], 0x2e2929);
      for (const side of [-1, 1]) {
        p.stroke(
          [side * 0.068, -0.003, -0.336],
          [side * 0.141, 0.013, -0.254],
          0.026,
          0.028,
          0x3b2528,
        );
        p.tooth(side * 0.096, 0.018, -0.3, -0.075, 0.02);
        p.loft(
          [
            [side * 0.139, 0.173, -0.016, 0.083, 0.065],
            [side * 0.23, 0.23, 0.011, 0.068, 0.05],
            [side * 0.321, 0.299, 0.042, 0.041, 0.026],
            [side * 0.396, 0.346, 0.073, 0.004, 0.003],
          ],
          fur,
          9,
          7,
        );
        for (let i = 0; i < 6; i++) {
          const f = i / 5;
          p.loft(
            [
              [
                side * (0.132 + 0.054 * f),
                0.218 - 0.163 * f,
                -0.075,
                0.066,
                0.056,
              ],
              [
                side * (0.213 + 0.046 * f),
                0.166 - 0.182 * f,
                -0.025,
                0.059,
                0.061,
              ],
              [
                side * (0.277 + 0.055 * f),
                0.132 - 0.262 * f,
                0.029,
                0.004,
                0.005,
              ],
            ],
            i % 2 ? fur : tuft,
            6,
            5,
          );
        }
        // Wide ox horns travel sideways before their tips hook forward.
        p.loft(
          [
            [side * 0.13, 0.23, 0.022, 0.101, 0.109],
            [side * 0.26, 0.275, 0.004, 0.096, 0.087],
            [side * 0.44, 0.267, -0.006, 0.073, 0.066],
            [side * 0.565, 0.327, -0.03, 0.047, 0.046],
            [side * 0.595, 0.435, -0.084, 0.024, 0.021],
            [side * 0.561, 0.512, -0.165, 0.003, 0.003],
          ],
          (_a, t) =>
            new THREE.Color(0x716251).lerp(
              new THREE.Color(ivory),
              0.2 + 0.67 * t,
            ),
          18,
          32,
        );
      }
    }
    const muzzle = reptile
      ? 0.465
      : goat
        ? 0.36
        : wolf
          ? 0.43
          : hyena
            ? 0.34
            : 0.355;
    for (const side of [-1, 1]) {
      const eyeX = reptile ? 0.178 : form === 0 ? 0.151 : 0.149;
      const eyeY = reptile ? 0.202 : form === 0 ? 0.184 : 0.182;
      const eyeZ = reptile ? -0.203 : form === 0 ? -0.219 : -0.188;
      const x = side * eyeX;
      const cheekStart = p.splats.length;
      p.loft(
        [
          [side * 0.16, 0.115, -0.07, 0.064, 0.071],
          [side * (form === 0 ? 0.21 : 0.184), 0.091, -0.118, 0.059, 0.069],
          [side * 0.157, 0.076, -0.168, 0.041, 0.044],
          [side * 0.111, 0.058, -muzzle * 0.71, 0.025, 0.029],
        ],
        reptile
          ? 0x465248
          : goat
            ? 0x877b69
            : wolf
              ? 0x443e3b
              : hyena
                ? 0x6d533e
                : 0x453532,
        12,
        9,
      );
      // Raised zygomatic arch beneath the eye casts a narrow changing shadow.

      p.loft(
        [
          [x - side * 0.018, eyeY - 0.032, eyeZ - 0.024, 0.017, 0.018],
          [x + side * 0.026, eyeY - 0.042, eyeZ + 0.018, 0.022, 0.023],
          [x + side * 0.04, eyeY - 0.019, eyeZ + 0.082, 0.027, 0.022],
          [x + side * 0.025, eyeY + 0.014, eyeZ + 0.111, 0.011, 0.011],
        ],
        flesh,
        10,
        8,
      );

      // Swollen whisker pad, rolled lip and a recessed nostril in the nasal wing.
      const width = reptile ? 0.103 : form === 0 ? 0.112 : 0.087;
      p.loft(
        [
          [side * (width + 0.026), 0.079, -muzzle * 0.65, 0.047, 0.041],
          [side * width, 0.069, -muzzle * 0.83, 0.055, 0.049],
          [side * width * 0.7, 0.061, -muzzle * 0.98, 0.036, 0.034],
        ],
        reptile
          ? 0x626952
          : goat
            ? 0x8a7965
            : wolf
              ? 0x72665a
              : hyena
                ? 0x816947
                : 0x63514a,
        12,
        9,
      );
      for (const sample of p.splats.slice(cheekStart)) sample.skin = "face";
      p.stroke(
        [side * width * 0.7, 0.039, -muzzle],
        [side * (width + 0.032), 0.028, -muzzle * 0.7],
        0.012,
        0.013,
        0x322023,
      );
      // The nasal pad bridges both wings. Sink the two dark openings into
      // its face rather than putting round lobes on the end of the snout.
      const nx = side * (reptile ? 0.065 : 0.039),
        ny = reptile ? 0.109 : 0.083;
      const nz = reptile ? -0.422 : -muzzle - 0.038;
      p.dot([nx, ny, nz], [0.015, 0.006, 0.009], 0x201b1b);
      if (!reptile) {
        // A projecting brow shades a recessed lid; expose the glint on the
        // side as well as the front when the skull turns away from the camera.
        p.dot([x, eyeY, eyeZ], [0.042, 0.028, 0.037], 0x211d1c);
        p.dot(
          [x + side * 0.011, eyeY, eyeZ - 0.019],
          [0.026, 0.015, 0.023],
          goat ? 0xb4a377 : 0xc09353,
        );
        p.dot(
          [x + side * 0.018, eyeY, eyeZ - 0.034],
          [goat ? 0.014 : 0.008, 0.007, 0.008],
          0x1e1918,
        );
        p.loft(
          [
            [x - side * 0.073, eyeY + 0.018, eyeZ - 0.014, 0.021, 0.023],
            [x, eyeY + 0.034, eyeZ + 0.002, 0.038, 0.033],
            [x + side * 0.047, eyeY + 0.026, eyeZ + 0.055, 0.032, 0.035],
            [x + side * 0.034, eyeY + 0.008, eyeZ + 0.105, 0.011, 0.016],
          ],
          goat ? 0xc2b69f : flesh,
          8,
          6,
        );
      }
      if (reptile) {
        const orbitalX = side * 0.183;
        p.dot([orbitalX, 0.193, -0.194], [0.038, 0.025, 0.029], 0x464334);
        p.dot(
          [orbitalX + side * 0.014, 0.199, -0.205],
          [0.021, 0.014, 0.019],
          0xb59a57,
        );
        p.dot(
          [orbitalX + side * 0.022, 0.2, -0.219],
          [0.005, 0.012, 0.006],
          0x211e19,
        );
        p.dot(
          [orbitalX + side * 0.025, 0.206, -0.222],
          [0.003, 0.003, 0.004],
          0xe7d3ae,
        );
      }
      for (let j = 0; j < 9; j++) {
        const t = (j % 3) / 3,
          row = Math.floor(j / 3);
        const z = -muzzle * (0.73 + 0.22 * t);
        p.dot(
          [
            side * (width + 0.038 - 0.029 * t),
            0.055 + row * 0.013,
            z + 0.006 * (row % 2),
          ],
          [0.005, 0.004, 0.006],
          reptile ? 0x42483b : 0x342d29,
        );
      }
    }
  } else if (part === "jaw") {
    const length = reptile ? 0.48 : wolf ? 0.43 : hyena ? 0.34 : 0.36;
    const width = goat ? 0.085 : 0.116;
    p.loft(
      [
        [0, 0.022, 0.015, 0.086, 0.065],
        [0, -0.021, -length * 0.36, width, 0.066],
        [0, -0.032, -length * 0.76, width * 0.92, 0.046],
        [0, -0.008, -length, width * 0.51, 0.022],
      ],
      (_a, t) =>
        t > 0.85 ? 0x483336 : goat ? 0xa29483 : reptile ? 0x625e50 : 0x403335,
      10,
      9,
    );
    for (const sample of p.splats) sample.skin = "chin";
    p.loft(
      [
        [0, 0.027, -0.04, 0.046, 0.031],
        [0, 0.029, -length * 0.54, width * 0.86, 0.033],
        [0, 0.018, -length * 0.86, width * 0.66, 0.021],
        [0, 0.014, -length * 0.96, 0.02, 0.009],
      ],
      0x463039,
      9,
      6,
    );
    for (const sign of [-1, 1])
      for (let i = 0; i < 5; i++) {
        const t = i / 4,
          z = -length * (0.34 + 0.52 * t),
          x = sign * width * (0.9 - 0.19 * t);
        p.tooth(x, 0.022, z, i === 3 && !goat ? 0.081 : 0.043, 0.012);
        if (i === 1 || (i === 4 && sign === 1)) {
          const drop = i === 1 ? (sign === 1 ? 0.145 : 0.093) : 0.072;
          const start = p.splats.length;
          p.loft(
            [
              [x, -0.012, z, 0.009, 0.009],
              [x, -drop * 0.48, z + 0.009, 0.003, 0.004],
              [x + 0.005, -drop, z + 0.022, 0.007, 0.008],
              [x + 0.004, -drop - 0.009, z + 0.022, 0.002, 0.002],
            ],
            0xafa59a,
            5,
            5,
          );
          for (let j = start; j < p.splats.length; j++) {
            p.splats[j].m = 0.51;
            p.splats[j].rough = 0.09;
          }
        }
      }
  } else if (part === "arm") {
    const length = reptile ? 0.5 : 0.38;
    p.loft(
      [
        [0, 0.098, 0.004, 0.042, 0.061],
        [d * 0.006, 0.061, 0.001, 0.119, 0.13],
        [
          d * 0.015,
          -0.024,
          0.01,
          reptile ? 0.12 : 0.173,
          reptile ? 0.125 : 0.168,
        ],
        [
          d * 0.032,
          -0.15,
          0.017,
          reptile ? 0.098 : 0.142,
          reptile ? 0.099 : 0.15,
        ],
        [
          d * 0.047,
          -length * 0.74,
          0.009,
          reptile ? 0.08 : 0.112,
          reptile ? 0.075 : 0.115,
        ],
        [d * 0.06, -length - 0.033, 0, 0.075, 0.079],
      ],
      muscle,
      13,
      12,
    );
  } else if (part === "forearm") {
    const y = reptile ? -0.447 : -0.349;
    p.loft(
      [
        [0, 0.052, 0.015, 0.056, 0.068],
        [0, 0.006, 0.012, 0.085, 0.088],
        [0, -0.079, 0.006, reptile ? 0.098 : 0.136, reptile ? 0.091 : 0.121],
        [0, y * 0.57, -0.012, reptile ? 0.077 : 0.104, reptile ? 0.082 : 0.104],
        [d * 0.014, y * 0.83, -0.03, 0.061, 0.065],
        [d * 0.021, y, -0.043, 0.09, 0.053],
        [d * 0.023, y - 0.059, -0.061, 0.082, 0.048],
      ],
      muscle,
      12,
      11,
    );
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 0.041;
      p.loft(
        [
          [x, y - 0.025, -0.064, 0.023, 0.024],
          [x * 1.49, y - 0.116, -0.082, 0.021, 0.021],
          [x * 1.75, y - (goat ? 0.232 : 0.17), -0.118, 0.016, 0.016],
          [x * 1.66, y - (goat ? 0.276 : 0.212), -0.199, 0.002, 0.002],
        ],
        (_a, t) => (t > 0.64 ? ivory : flesh),
        6,
        5,
      );
    }
  } else if (part === "thigh") {
    p.loft(
      [
        [0, 0.077, 0.008, 0.082, 0.1],
        [d * 0.012, 0.006, 0, 0.151, 0.16],
        [d * 0.019, -0.142, -0.009, 0.168, 0.178],
        [d * 0.025, -0.308, -0.008, 0.136, 0.15],
        [d * 0.009, -0.504, 0.003, 0.088, 0.1],
        [0, -0.584, 0, 0.075, 0.08],
      ],
      muscle,
      14,
      12,
    );
  } else if (part === "shin") {
    p.loft(
      [
        [0, 0.063, -0.001, 0.077, 0.083],
        [0, -0.012, -0.018, 0.101, 0.107],
        [0, -0.102, 0.029, 0.116, 0.119],
        [0, -0.232, 0.06, 0.091, 0.093],
        [0, -0.415, 0.045, 0.066, 0.07],
        [0, -0.467, 0.012, 0.069, 0.071],
      ],
      reptile ? muscle : fur,
      12,
      10,
    );
  } else if (part === "foot") {
    p.loft(
      [
        [0, -0.468, 0.095, 0.055, 0.054],
        [0, -0.466, -0.012, 0.09, 0.081],
        [0, -0.472, -0.105, 0.112, 0.065],
        [0, -0.48, -0.186, 0.073, 0.042],
      ],
      muscle,
      11,
      8,
    );
    if (form === 0 || goat) {
      for (const side of [-1, 1])
        p.loft(
          [
            [side * 0.049, -0.452, -0.114, 0.048, 0.052],
            [side * 0.054, -0.474, -0.19, 0.058, 0.055],
            [side * 0.064, -0.504, -0.245, 0.046, 0.043],
            [side * 0.071, -0.506, -0.274, 0.028, 0.029],
          ],
          0x393334,
          8,
          5,
        );
    } else
      for (let i = -1; i <= 1; i++) {
        const x = i * 0.058;
        p.loft(
          [
            [x, -0.476, -0.132, 0.043, 0.039],
            [x * 1.15, -0.494, -0.195, 0.032, 0.027],
            [x * 1.33, -0.506, -0.272, 0.003, 0.002],
          ],
          (_a, t) => (t > 0.48 ? horn : flesh),
          6,
          4,
        );
      }
  } else if (part === "tail") {
    const count = bestiary[form].tailSegments,
      t = index / count;
    const width = (u: number) =>
      Math.max(
        0.005,
        (form === 0
          ? 0.045
          : goat
            ? 0.092
            : hyena
              ? 0.093
              : reptile
                ? 0.215
                : 0.13) *
          (1 - u) ** 0.76,
      );
    const w = width(t),
      end = width((index + 1) / count);
    const tuft = form === 0 && index === count - 1;
    p.loft(
      [
        [0, 0.005, -0.018, w, w],
        [0, -0.006, 0.04, w * (tuft ? 1.8 : 1), w],
        [
          0,
          -0.021,
          0.177,
          tuft ? 0.06 : (w + end) * 0.5,
          tuft ? 0.055 : (w + end) * 0.5,
        ],
        [0, -0.042, 0.333, end, end],
      ],
      reptile ? muscle : tuft ? fur : flesh,
      10,
      7,
    );
    if (reptile) {
      for (const side of [-1, 1])
        p.loft(
          [
            [side * w * 0.5, w * 0.6, 0.06, w * 0.23, w * 0.27],
            [side * w * 0.54, w * 1.22, 0.12, w * 0.16, w * 0.18],
            [side * w * 0.55, w * 1.38, 0.17, 0.002, 0.003],
          ],
          0x596354,
          6,
          3,
        );
    }
  }
  if (part === "tail" && (wolf || hyena)) {
    const width = (wolf ? 0.15 : 0.105) * (1 - index / (wolf ? 5 : 3));
    for (let i = 0; i < 7; i++) {
      const a = (i * tau) / 7,
        x = width * Math.cos(a),
        y = width * Math.sin(a);
      p.loft(
        [
          [x * 0.5, y * 0.5, 0.015, 0.069, 0.066],
          [x, y, 0.15, 0.072, 0.067],
          [x * 1.08, y * 1.08, 0.29, 0.045, 0.041],
          [x * 0.91, y * 0.92, 0.4, 0.003, 0.004],
        ],
        index >= 2 ? fur : wolf ? 0x686e75 : 0x785d44,
        6,
        5,
      );
    }
  }
  if (hyena && part === "spine") {
    for (let i = 0; i < 12; i++) {
      const y = 0.07 + i * 0.05,
        z = 0.15 + 0.06 * Math.sin(i * 0.23);
      p.loft(
        [
          [0, y, z, 0.09, 0.062],
          [0, y + 0.042, z + 0.08, 0.073, 0.053],
          [0, y + 0.055, z + 0.22 + 0.056 * Math.sin(i * 0.24), 0.004, 0.003],
        ],
        i % 3 ? 0x392f2e : 0x63503b,
        7,
        6,
      );
    }
  }
  if (part === "foot") {
    for (const sample of p.splats) {
      sample.p[1] += 0.47;
      sample.p[2] += 0.046 * scale.z;
      const toe = THREE.MathUtils.smoothstep(-sample.p[2], -0.04, 0.2);
      sample.p[1] -= toe * 0.16;
    }
  }
  if (
    !reptile &&
    [
      "head",
      "spine",
      "hip",
      "arm",
      "forearm",
      "thigh",
      "shin",
      "tail",
    ].includes(part)
  ) {
    if (
      part !== "tail" ||
      form !== 0 ||
      index === bestiary[form].tailSegments - 1
    )
      p.groom(part, form);
    if (part !== "head")
      for (const sample of p.splats)
        if (!sample.fiber && !sample.skin && sample.c !== ivory)
          sample.skin = "undercoat";
  }
  if (reptile && part !== "jaw" && part !== "foot")
    for (const sample of p.splats)
      if (!sample.skin && sample.q) sample.skin = "scales";
  return p.splats;
}
