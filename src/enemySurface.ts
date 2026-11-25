import * as THREE from "three";
import type { Splat } from "./splats";

type V = [number, number, number];
type TubeRing = [number, number, number, number, number];
type Shade = (angle: number, t: number) => THREE.ColorRepresentation;
export type EnemyPart =
  | "hip"
  | "spine"
  | "head"
  | "arm"
  | "forearm"
  | "thigh"
  | "shin"
  | "tail";
const axisX = new THREE.Vector3(1, 0, 0);
const tau = 2 * Math.PI;

class Sculpt {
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
    const sample = (t: number, a: number) => {
      t = THREE.MathUtils.clamp(t, 0, 1);
      const center = centerline.getPoint(t),
        tangent = centerline.getTangent(t).normalize();
      const guide =
        Math.abs(tangent.x) > 0.92 ? new THREE.Vector3(0, 1, 0) : axisX;
      const u = guide
        .clone()
        .addScaledVector(tangent, -guide.dot(tangent))
        .normalize();
      const w = new THREE.Vector3().crossVectors(tangent, u);
      const r = contour.getPoint(t);
      return center
        .addScaledVector(u, Math.cos(a) * Math.max(0.002, r.x))
        .addScaledVector(w, Math.sin(a) * Math.max(0.002, r.y));
    };
    for (let j = 0; j <= along; j++) {
      const t = j / along;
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
            Math.max(0.002, Math.min(span, step) * 0.1),
          ],
          q,
          c: typeof tint === "function" ? tint(a, t) : tint,
        });
      }
    }
  }
  stroke(a: V, b: V, r: number, d: number, c: THREE.ColorRepresentation) {
    const start = new THREE.Vector3(...a),
      end = new THREE.Vector3(...b),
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
    this.splats.push({ p, s, c });
  }
}

export function buildEnemyPart(
  part: EnemyPart,
  d: number,
  form: number,
  index = 0,
): Splat[] {
  const p = new Sculpt(),
    reptile = form === 1,
    winged = form === 2;
  const flesh = reptile ? 0x606951 : 0x504944,
    light = reptile ? 0x91917b : 0x78665b;
  const fur = 0x28292f,
    tuft = 0x3b393d,
    horn = 0x9a8871,
    ivory = 0xd6c3a1;
  const muscle = (a: number, t: number) => {
    const groove = 0.5 + 0.5 * Math.cos(2 * a + 0.3 * Math.sin(t * 3.6));
    return new THREE.Color(flesh).lerp(new THREE.Color(light), 0.15 * groove);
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
    p.loft(
      [
        [0, -0.084, 0.018, 0.18, 0.141],
        [0, 0.034, 0, 0.239, 0.18],
        [0, 0.171, 0, 0.235, 0.172],
        [0, 0.313, -0.008, 0.307, 0.208],
        [0, 0.427, -0.022, 0.41, 0.256],
        [0, 0.512, 0.015, 0.422, 0.218],
        [0, 0.6, 0.008, 0.285, 0.173],
        [0, 0.692, -0.052, 0.153, 0.15],
      ],
      muscle,
      18,
      19,
    );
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
        for (let i = 0; i < 10; i++) {
          const u = i / 9,
            x = side * (0.07 + u * 0.245);
          const b = side * (0.16 + u * (winged ? 0.43 : 0.352));
          p.loft(
            [
              [x, 0.65 - 0.048 * u, 0.071, 0.064, 0.067],
              [x + side * 0.026, 0.607 - 0.074 * u, 0.115, 0.071, 0.073],
              [b - side * 0.035, 0.475 - 0.157 * u, 0.211, 0.032, 0.047],
              [b, 0.422 - 0.207 * u, 0.248, 0.003, 0.003],
            ],
            i % 3 ? fur : tuft,
            6,
            5,
          );
        }
        if (winged) {
          p.loft(
            [
              [side * 0.234, 0.53, 0.111, 0.1, 0.093],
              [side * 0.44, 0.719, 0.197, 0.09, 0.072],
              [side * 0.661, 0.834, 0.24, 0.038, 0.061],
              [side * 0.78, 0.494, 0.3, 0.029, 0.031],
              [side * 0.805, 0.258, 0.37, 0.003, 0.003],
            ],
            fur,
            7,
            9,
          );
          for (let i = 0; i < 7; i++) {
            const x = 0.4 + i * 0.042;
            p.stroke(
              [side * x, 0.65 + i * 0.026, 0.22],
              [side * (0.4 + 0.058 * i), 0.36 - 0.048 * i, 0.38],
              0.062,
              0.03,
              0x4d3c45,
            );
          }
        }
      }
    }
  } else if (part === "head") {
    if (reptile) {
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
      p.loft(
        [
          [0, -0.025, -0.114, 0.099, 0.093],
          [0, -0.067, -0.26, 0.137, 0.04],
          [0, -0.059, -0.39, 0.097, 0.03],
          [0, -0.042, -0.449, 0.02, 0.018],
        ],
        0x998d76,
        11,
      );
      for (const side of [-1, 1]) {
        p.stroke(
          [side * 0.122, -0.005, -0.22],
          [side * 0.104, -0.001, -0.424],
          0.018,
          0.02,
          0x422a2a,
        );
        p.dot([side * 0.167, 0.151, -0.209], [0.039, 0.022, 0.025], 0xe1a958);
        p.dot([side * 0.177, 0.15, -0.226], [0.008, 0.018, 0.009], 0x352828);
        p.stroke(
          [side * 0.095, 0.179, -0.286],
          [side * 0.201, 0.204, -0.128],
          0.034,
          0.039,
          flesh,
        );
        p.dot([side * 0.071, 0.102, -0.426], [0.014, 0.008, 0.019], 0x302e2d);
        for (let i = 0; i < 4; i++)
          p.loft(
            [
              [
                side * (0.135 - i * 0.009),
                0.006,
                -0.256 - i * 0.045,
                0.015,
                0.015,
              ],
              [
                side * (0.128 - i * 0.009),
                -(i === 2 ? 0.074 : 0.042),
                -0.25 - i * 0.045,
                0.002,
                0.002,
              ],
            ],
            ivory,
            6,
            3,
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
      p.loft(
        [
          [0, -0.032, -0.103, 0.11, 0.081],
          [0, -0.052, -0.218, 0.123, 0.075],
          [0, -0.058, -0.317, 0.094, 0.039],
        ],
        flesh,
        10,
      );
      p.dot([0, 0.083, -0.345], [0.083, 0.041, 0.035], 0x2e2929);
      for (const side of [-1, 1]) {
        p.stroke(
          [side * 0.068, -0.003, -0.336],
          [side * 0.141, 0.013, -0.254],
          0.026,
          0.028,
          0x3b2528,
        );
        p.dot([side * 0.121, 0.155, -0.228], [0.039, 0.026, 0.02], 0xffaa42);
        p.dot([side * 0.123, 0.157, -0.241], [0.013, 0.016, 0.007], 0xffda7c);
        p.stroke(
          [side * 0.053, 0.176, -0.251],
          [side * 0.18, 0.213, -0.159],
          0.048,
          0.039,
          0x4b423e,
        );
        p.loft(
          [
            [side * 0.096, 0.016, -0.326, 0.024, 0.024],
            [side * 0.09, -0.08, -0.32, 0.002, 0.002],
          ],
          ivory,
          7,
          4,
        );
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
        if (side === 1) {
          p.loft(
            [
              [side * 0.112, 0.258, -0.01, 0.143, 0.138],
              [side * 0.177, 0.408, 0.004, 0.128, 0.121],
              [side * 0.219, 0.572, 0.017, 0.096, 0.095],
              [side * 0.233, 0.736, 0.003, 0.064, 0.062],
              [side * 0.211, 0.878, -0.047, 0.029, 0.027],
              [side * 0.164, 0.998, -0.108, 0.003, 0.003],
            ],
            (_a, t) =>
              new THREE.Color(0x4b433b).lerp(new THREE.Color(horn), t * 0.92),
            15,
            17,
          );
        } else {
          p.loft(
            [
              [side * 0.112, 0.255, -0.009, 0.129, 0.132],
              [side * 0.139, 0.352, 0.008, 0.111, 0.115],
              [side * 0.163, 0.428, 0.017, 0.098, 0.098],
              [side * 0.164, 0.431, 0.017, 0.003, 0.003],
            ],
            (_a, t) => (t > 0.71 ? 0xcfb997 : 0x584b3e),
            13,
            9,
          );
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
          [x * 1.16, y - 0.106, -0.079, 0.021, 0.021],
          [x * 1.31, y - 0.145, -0.106, 0.016, 0.016],
          [x * 1.37, y - 0.163, -0.144, 0.002, 0.002],
        ],
        (_a, t) => (t > 0.64 ? horn : flesh),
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
    const w = 0.15 * (1 - index / 5),
      endW = 0.15 * (1 - (index + 1) / 5);
    p.loft(
      [
        [0, 0.007, -0.042, w * 0.98, w * 0.95],
        [0, -0.004, 0.009, w, w],
        [0, -0.018, 0.163, (w + endW) * 0.5, (w + endW) * 0.5],
        [0, -0.043, 0.341, Math.max(0.003, endW), Math.max(0.003, endW)],
      ],
      (a) => (Math.sin(a) > 0.4 ? 0x85836a : flesh),
      10,
      7,
    );
  }
  return p.splats;
}
