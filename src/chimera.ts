import * as T from "three";
import { cloud, type Splat } from "./splats";
import { bladeContact, type Blow } from "./sever";

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const up = v(0, 1, 0),
  tau = Math.PI * 2,
  ease = T.MathUtils.smootherstep;
type Part = { node: T.Group; mesh: T.Mesh };
const phases = [
  {
    name: "Lion",
    hp: 11,
    wind: 0.85,
    rush: 0.54,
    rest: 1.2,
    speed: 8.4,
    damage: 21,
  },
  {
    name: "Ram",
    hp: 13,
    wind: 1.05,
    rush: 0.8,
    rest: 1.45,
    speed: 9.8,
    damage: 28,
  },
  {
    name: "Serpent",
    hp: 8,
    wind: 0.95,
    rush: 0.34,
    rest: 1.6,
    speed: 0,
    damage: 25,
  },
];

// Lay tangent splats over curved skins, then comb individual mane locks through them.
class Sculpt {
  samples: Splat[] = [];
  seed = 48271;
  rand() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  sheet(
    fn: (a: number, t: number) => T.Vector3,
    color: number,
    cols: number,
    rows: number,
    rough = 0.8,
  ) {
    const base = new T.Color(color);
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const a = (tau * (i + 0.5 + 0.24 * (j % 2))) / cols,
          t = (j + 0.5) / rows;
        const p = fn(a, t),
          du = fn(a + (tau * 0.45) / cols, t).sub(
            fn(a - (tau * 0.45) / cols, t),
          );
        const dv = fn(a, t + 0.45 / rows).sub(fn(a, t - 0.45 / rows));
        const w = du.length(),
          h = dv.length();
        if (w < 0.00001 || h < 0.00001) continue;
        du.normalize();
        const normal = du.clone().cross(dv).normalize();
        const q = new T.Quaternion().setFromRotationMatrix(
          new T.Matrix4().makeBasis(du, normal.clone().cross(du), normal),
        );
        this.samples.push({
          p: p.toArray(),
          s: [w * 0.85, h * 0.85, 0.008],
          q,
          c: base.clone().multiplyScalar(0.76 + 0.42 * this.rand()),
          rough,
        });
      }
  }
  oval(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: number,
    n = 20,
  ) {
    this.sheet(
      (a, t) => {
        const b = Math.PI * t;
        return v(
          x + w * Math.sin(b) * Math.cos(a),
          y + h * Math.cos(b),
          z + d * Math.sin(b) * Math.sin(a),
        );
      },
      c,
      n,
      Math.ceil(n * 0.64),
    );
  }
  tube(
    points: T.Vector3[],
    radius: (t: number) => number,
    c: number,
    rows = 15,
    cols = 12,
    ridged = false,
  ) {
    const curve = new T.CatmullRomCurve3(points);
    this.sheet(
      (a, t) => {
        const p = curve.getPoint(t),
          dir = curve.getTangent(t);
        const axis = v(1, 0, 0);
        if (Math.abs(dir.x) > 0.9) axis.set(0, 0, 1);
        axis.addScaledVector(dir, -axis.dot(dir)).normalize();
        const r = radius(t) * (ridged ? 1 + 0.055 * Math.cos(t * 74) : 1);
        return p
          .addScaledVector(axis, r * Math.cos(a))
          .addScaledVector(dir.clone().cross(axis), r * Math.sin(a));
      },
      c,
      cols,
      rows,
    );
  }
  lock(start: T.Vector3, end: T.Vector3, width: number, c: number) {
    const d = end.clone().sub(start);
    this.samples.push({
      p: start.clone().lerp(end, 0.5).toArray(),
      s: [width, d.length() * 0.58, width * 0.54],
      q: new T.Quaternion().setFromUnitVectors(up, d.normalize()),
      c,
      rough: 0.88,
    });
  }
}

export class Chimera {
  root = new T.Group();
  bones: { node: T.Group }[] = [];
  phase = 0;
  hp = phases[0].hp;
  get name() {
    return phases[this.phase]?.name ?? "";
  }
  get maximum() {
    return phases[this.phase]?.hp ?? 1;
  }
  private body: T.Group;
  private legs: {
    hip: T.Group;
    knee: T.Group;
    rear: boolean;
    offset: number;
  }[] = [];
  private heads: Part[] = [];
  private necks: Part[] = [];
  private tail: Part[] = [];
  activeHeadPosition(target: T.Vector3) {
    return this.phase < 3
      ? this.heads[this.phase].node.getWorldPosition(target)
      : undefined;
  }
  private gaits = 0;
  private timer = 0;
  private state: "stalk" | "wind" | "rush" | "rest" = "stalk";
  private hit = false;
  private time = 0;
  private sink = 0;
  private recoil = 0;
  private debris: {
    part: Part;
    velocity: T.Vector3;
    spin: T.Vector3;
    floor: number;
  }[] = [];
  private part(
    parent: T.Object3D,
    p: T.Vector3,
    draw: (s: Sculpt) => void,
  ): Part {
    const s = new Sculpt();
    draw(s);
    const mesh = cloud(s.samples),
      node = new T.Group();
    node.position.copy(p);
    node.add(mesh);
    parent.add(node);
    this.bones.push({ node });
    return { node, mesh };
  }
  constructor() {
    const pelt = 0x705747,
      mane = 0x352d2a,
      ivory = 0xc9ad83,
      hide = 0x504138;
    this.body = this.part(this.root, v(0, 1.2, 0), (s) => {
      s.oval(0, 0.05, 0.0, 0.56, 0.59, 1.22, pelt, 34);
      s.oval(0, 0.2, -0.59, 0.64, 0.7, 0.77, hide, 32);
      s.oval(0, 0.22, 0.8, 0.5, 0.56, 0.65, 0x615346, 28);
      for (const d of [-1, 1])
        s.oval(d * 0.39, 0.22, -0.54, 0.31, 0.53, 0.52, pelt);
      for (let i = 0; i < 520; i++) {
        const a = s.rand() * tau,
          z = s.rand() * 2.1 - 1.0;
        const r = Math.sqrt(Math.max(0.02, 1 - (z / 1.32) ** 2));
        const start = v(
          0.56 * r * Math.cos(a),
          0.09 + 0.6 * r * Math.sin(a),
          z,
        );
        s.lock(
          start,
          start
            .clone()
            .add(v(0.025 * Math.cos(a), -0.06, 0.09 + s.rand() * 0.1)),
          0.015,
          s.rand() < 0.5 ? 0x665044 : 0x796352,
        );
      }
    }).node;
    for (const rear of [false, true])
      for (const d of [-1, 1]) {
        const hip = this.part(
          this.body,
          v(d * (rear ? 0.36 : 0.45), rear ? 0.18 : 0.1, rear ? 0.81 : -0.63),
          (s) => {
            s.tube(
              [
                v(),
                v(d * 0.035, -0.3, rear ? -0.09 : 0.05),
                v(d * 0.06, -0.6, rear ? -0.22 : 0.12),
              ],
              (t) => 0.22 - 0.11 * t,
              pelt,
            );
          },
        ).node;
        const knee = this.part(
          hip,
          v(d * 0.06, -0.6, rear ? -0.22 : 0.12),
          (s) => {
            s.tube(
              [
                v(),
                v(0, -0.29, rear ? 0.27 : 0.02),
                v(0, -0.61, rear ? 0.13 : -0.02),
              ],
              (t) => 0.12 - 0.044 * t,
              hide,
            );
            for (const toe of rear ? [-1, 1] : [-1, 0, 1]) {
              s.oval(
                toe * 0.069,
                -0.62,
                rear ? 0.08 : -0.12,
                0.079,
                0.078,
                rear ? 0.125 : 0.17,
                rear ? 0x322c2b : pelt,
                12,
              );
              if (!rear)
                s.lock(
                  v(toe * 0.07, -0.63, -0.2),
                  v(toe * 0.08, -0.68, -0.32),
                  0.022,
                  ivory,
                );
            }
          },
        ).node;
        this.legs.push({
          hip,
          knee,
          rear,
          offset: (Number(rear) + (d > 0 ? 1 : 0)) * Math.PI,
        });
      }
    for (let head = 0; head < 2; head++) {
      const goat = head === 1;
      const neck = this.part(
        this.body,
        goat ? v(-0.38, 0.46, -0.24) : v(0.1, 0.23, -0.83),
        (s) => {
          s.tube(
            [v(), v(0, 0.09, -0.18), v(0, 0.2, -0.42)],
            (t) => (goat ? 0.24 : 0.37) * (1 - 0.18 * t),
            goat ? 0x423a32 : mane,
          );
        },
      );
      this.necks.push(neck);
      const face = this.part(neck.node, v(0, 0.2, -0.42), (s) => {
        const c = goat ? 0x665c4d : 0x997553;
        s.oval(
          0,
          0.04,
          -0.03,
          goat ? 0.24 : 0.35,
          goat ? 0.31 : 0.34,
          0.35,
          c,
          30,
        );
        s.oval(0, -0.095, -0.29, goat ? 0.14 : 0.24, 0.16, 0.25, c);
        s.oval(
          0,
          -0.11,
          -0.505,
          goat ? 0.1 : 0.135,
          0.065,
          0.056,
          0x2a201f,
          14,
        );
        s.oval(0, -0.225, -0.27, goat ? 0.13 : 0.2, 0.065, 0.225, 0x652e2c);
        for (const d of [-1, 1]) {
          s.oval(
            d * (goat ? 0.205 : 0.265),
            0.1,
            -0.295,
            0.01,
            0.019,
            0.012,
            0x1e1615,
            8,
          );
          s.oval(
            d * (goat ? 0.28 : 0.25),
            0.24,
            -0.005,
            0.09,
            goat ? 0.065 : 0.12,
            0.068,
            c,
          );
          // Set the brow above the socket and drag the cheek fur down past
          // the jaw. The bridge, whisker pads and recessed eyes read from above.
          const eyeX = goat ? 0.148 : 0.193;
          s.oval(d * eyeX, 0.097, -0.309, 0.065, 0.038, 0.036, 0x292322, 14);
          s.oval(d * eyeX, 0.095, -0.336, 0.035, 0.017, 0.018, 0xc29b57, 12);
          s.oval(d * eyeX, 0.095, -0.348, 0.009, 0.013, 0.01, 0x201818, 8);
          s.tube(
            [
              v(d * 0.078, 0.125, -0.323),
              v(d * eyeX, 0.157, -0.311),
              v(d * (goat ? 0.215 : 0.277), 0.139, -0.233),
            ],
            (t) => 0.031 + 0.014 * Math.sin(Math.PI * t),
            goat ? 0x514737 : 0x79583b,
            8,
            10,
          );
          if (!goat) {
            for (let tuft = 0; tuft < 56; tuft++) {
              const y = s.rand() * 0.28 - 0.07,
                z = -0.24 + s.rand() * 0.17;
              const anchor = v(d * (0.29 + 0.035 * s.rand()), y, z);
              s.lock(
                anchor,
                anchor.clone().add(v(d * 0.094, -0.14 - s.rand() * 0.08, 0.03)),
                0.016,
                tuft % 3 ? 0x634b36 : 0x93765a,
              );
            }
            for (let k = 0; k < 9; k++) {
              const pad = v(
                d * (0.17 + s.rand() * 0.067),
                -0.1 + s.rand() * 0.035,
                -0.498 + s.rand() * 0.025,
              );
              s.lock(
                pad,
                pad.clone().add(v(d * (0.08 + s.rand() * 0.09), -0.014, 0.025)),
                0.0035,
                0xd8bc90,
              );
            }
          }
          if (goat) {
            s.tube(
              [
                v(d * 0.13, 0.25, 0),
                v(d * 0.32, 0.48, 0.02),
                v(d * 0.54, 0.53, 0.15),
                v(d * 0.64, 0.3, 0.23),
                v(d * 0.57, 0.1, 0.12),
                v(d * 0.47, 0.18, -0.04),
              ],
              (t) => 0.118 * (1 - 0.93 * t),
              ivory,
              30,
              14,
              true,
            );
          } else {
            s.oval(d * 0.145, -0.095, -0.4, 0.134, 0.087, 0.131, 0xb29674);
            s.tube(
              [
                v(d * 0.16, -0.14, -0.39),
                v(d * 0.16, -0.22, -0.38),
                v(d * 0.15, -0.3, -0.35),
              ],
              (t) => 0.035 * (1 - 0.96 * t),
              ivory,
              8,
              8,
            );
          }
        }
        for (let i = 0; i < (goat ? 110 : 680); i++) {
          const a = s.rand() * tau,
            band = s.rand();
          const start = goat
            ? v((s.rand() - 0.5) * 0.18, -0.17, -0.26 + s.rand() * 0.13)
            : v(
                0.31 * Math.cos(a),
                0.03 + 0.3 * Math.sin(a),
                -0.25 + 0.55 * band,
              );
          const end = start
            .clone()
            .add(
              goat
                ? v(0.015, -0.26 - 0.16 * band, 0.07)
                : v(
                    0.19 * Math.cos(a),
                    0.17 * Math.sin(a) - 0.22,
                    0.09 + 0.17 * band,
                  ),
            );
          s.lock(
            start,
            end,
            goat ? 0.015 : 0.022 + 0.021 * s.rand(),
            [mane, 0x493831, 0x5d4537, 0x302929][i % 4],
          );
        }
      });
      this.heads.push(face);
    }
    for (let i = 0; i < 12; i++)
      this.tail.push(
        this.part(this.root, v(), (s) => {
          const r = 0.153 - 0.004 * i;
          s.oval(0, 0, 0, r, r, 0.18, i % 3 ? 0x4d5042 : 0x66644d, 14);
          s.oval(0, -r * 0.65, 0, r * 0.67, r * 0.42, 0.15, 0xa99870, 10);
        }),
      );
    this.heads.push(
      this.part(this.root, v(), (s) => {
        s.oval(0, 0, 0, 0.235, 0.134, 0.32, 0x6e684d, 26);
        for (let i = 0; i < 13; i++) {
          const t = i / 12,
            z = -0.26 + 0.48 * t;
          const h = 0.126 * Math.sqrt(Math.max(0.05, 1 - (z / 0.32) ** 2));
          for (const d of [-1, 1])
            s.lock(
              v(d * 0.006, h + 0.007, z),
              v(d * 0.115, h * 0.81 + 0.012, z + 0.044),
              0.011,
              0x373d31,
            );
        }
        s.lock(v(0, -0.081, -0.27), v(0, -0.1, -0.4), 0.012, 0x702d3e);
        for (const d of [-1, 1])
          s.lock(
            v(0, -0.1, -0.39),
            v(d * 0.033, -0.093, -0.46),
            0.006,
            0x943d44,
          );
        s.oval(0, -0.087, -0.09, 0.15, 0.069, 0.215, 0xa79972);
        for (const d of [-1, 1]) {
          s.oval(d * 0.13, 0.06, -0.13, 0.048, 0.032, 0.045, 0xdfa53f, 12);
          s.oval(d * 0.145, 0.066, -0.151, 0.011, 0.026, 0.015, 0x201b15, 8);
          s.lock(
            v(d * 0.095, -0.077, -0.233),
            v(d * 0.092, -0.19, -0.215),
            0.023,
            ivory,
          );
        }
      }),
    );
    this.pose(0, 0, 0, 0);
  }
  private pose(dt: number, pace: number, wind: number, rush: number) {
    this.gaits += dt * pace * 2.9;
    const final = this.phase >= 2;
    this.sink = T.MathUtils.damp(
      this.sink,
      final ? 0.68 : this.phase === 1 ? 0.17 : 0,
      4,
      dt,
    );
    const caught = this.state === "rest" ? 1 - ease(this.timer, 0.45, 1.25) : 0;
    const leap = this.phase === 0 ? Math.sin(Math.PI * rush) : 0;
    this.body.position.y =
      1.2 -
      this.sink +
      0.72 * leap +
      0.055 * Math.sin(this.gaits * 2) * Math.min(1, pace) -
      0.12 * wind -
      0.13 * caught;
    this.body.rotation.x =
      (final ? -0.25 : -0.08) * this.sink - 0.18 * wind + 0.15 * leap;
    this.body.rotation.z =
      0.045 * Math.sin(this.gaits) * Math.min(1, pace) + 0.12 * this.recoil;
    for (const l of this.legs) {
      const gait = Math.sin(this.gaits + l.offset) * Math.min(1, pace);
      const claw =
        this.phase === 0 && !l.rear
          ? Math.sin(
              Math.PI *
                ease(
                  rush,
                  l.offset === 0 ? 0.1 : 0.3,
                  l.offset === 0 ? 0.72 : 1,
                ),
            )
          : 0;
      l.hip.rotation.x =
        (final ? (l.rear ? -0.68 : 0.79) : 0) +
        0.51 * gait -
        0.24 * wind +
        1.12 * claw;
      l.knee.rotation.x =
        (final ? (l.rear ? 1.55 : -1.5) : 0) +
        0.43 * Math.max(0, -gait) +
        0.28 * wind;
    }
    this.necks[0].node.rotation.x =
      -0.18 - 0.34 * wind - 0.34 * rush - 0.32 * caught;
    this.necks[1].node.rotation.x =
      this.phase === 0
        ? 0.38
        : -0.15 - 0.82 * wind - 0.52 * rush - 0.62 * caught;
    // The tail starts at the rump, arches off the right hip, then unfolds toward the player.
    const strike = final
      ? this.state === "rush"
        ? ease(rush, 0, 0.68)
        : this.state === "rest"
          ? 1 - ease(this.timer, 0.4, 1.55)
          : 0
      : 0;
    const coil = final ? wind : 0,
      sway = Math.sin(this.time * 2.4) * 0.13;
    const base = v(0, this.body.position.y + 0.18, 1.22);
    const curve = new T.CatmullRomCurve3([
      base,
      v(0.55, 0.98, 1.93),
      v(1.12 + 0.2 * coil, 1.24, 0.99 - 0.59 * strike),
      v(0.86 + sway + 0.21 * coil, 1.52 - 0.77 * strike, 0.15 - 1.07 * strike),
      v(
        1.04 + sway - 0.74 * strike,
        1.45 + 0.3 * coil - 0.83 * strike,
        -0.4 - 1.96 * strike,
      ),
    ]);
    curve.arcLengthDivisions = 24;
    const facing = v(0, 0, -1);
    for (let i = 0; i < this.tail.length; i++) {
      const node = this.tail[i].node,
        t = (i + 0.5) / this.tail.length;
      node.position.copy(curve.getPointAt(t));
      const diff = curve.getPointAt((i + 1) / 12).sub(curve.getPointAt(i / 12));
      node.scale.z = diff.length() / 0.32;
      node.quaternion.setFromUnitVectors(facing, diff.normalize());
    }
    if (this.phase < 3) {
      const serpent = this.heads[2].node;
      serpent.position.copy(curve.getPointAt(1));
      serpent.quaternion.setFromUnitVectors(facing, curve.getTangentAt(1));
    }
  }

  update(dt: number, player: T.Vector3) {
    this.time += dt;
    this.timer += dt;
    this.recoil = Math.max(0, this.recoil - dt * 2.2);
    for (const d of this.debris) {
      const p = d.part.node.position;
      if (p.y > d.floor || d.velocity.y > 0) {
        d.velocity.y -= 15 * dt;
        p.addScaledVector(d.velocity, dt);
        d.part.node.rotateX(d.spin.x * dt);
        d.part.node.rotateZ(d.spin.z * dt);
        if (p.y <= d.floor) {
          p.y = d.floor;
          d.velocity.set(0, 0, 0);
        }
      }
    }
    if (this.phase === 3) return;
    const def = phases[this.phase],
      p = this.root.position;
    const dx = player.x - p.x,
      dz = player.z - p.z,
      dist = Math.hypot(dx, dz);
    let pace = 0;
    if (this.state === "stalk") {
      const target = Math.atan2(-dx, -dz),
        diff = target - this.root.rotation.y;
      this.root.rotation.y +=
        Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-dt * 3));
      pace =
        dist > (this.phase === 2 ? 2.9 : 3.5)
          ? this.phase === 2
            ? 1.65
            : 2.5
          : 0.3;
      if (dist > 1e-4) {
        p.x += (dx / dist) * pace * dt;
        p.z += (dz / dist) * pace * dt;
      }
      if (dist < (this.phase === 2 ? 3.7 : 5.8) && this.timer > 0.75) {
        this.state = "wind";
        this.timer = 0;
        this.hit = false;
      }
    } else if (this.state === "wind" && this.timer >= def.wind) {
      this.state = "rush";
      this.timer = 0;
    } else if (this.state === "rush") {
      pace = def.speed;
      p.x -= Math.sin(this.root.rotation.y) * pace * dt;
      p.z -= Math.cos(this.root.rotation.y) * pace * dt;
      if (this.timer >= def.rush) {
        this.state = "rest";
        this.timer = 0;
      }
    } else if (this.state === "rest" && this.timer >= def.rest) {
      this.state = "stalk";
      this.timer = 0;
    }
    const rush = this.state === "rush" ? Math.min(1, this.timer / def.rush) : 0;
    const load =
      this.state === "wind"
        ? ease(this.timer, 0, def.wind)
        : this.state === "rush"
          ? 1 - ease(rush, 0, 0.35)
          : 0;
    this.pose(dt, pace, load, rush);
    if (this.state === "rush" && !this.hit) {
      const pos = this.heads[this.phase].node.getWorldPosition(v());
      if (
        Math.hypot(player.x - pos.x, player.z - pos.z) <
          (this.phase === 2 ? 0.9 : 1.15) &&
        Math.abs(pos.y - player.y - 0.9) < 1.3
      ) {
        this.hit = true;
        return def.damage;
      }
    }
  }

  contact(a: T.Triangle, b: T.Triangle) {
    if (this.phase >= 3) return;
    this.root.updateWorldMatrix(true, true);
    const mesh = this.heads[this.phase].mesh;
    const hit = bladeContact(mesh, a, b);
    if (hit) return { point: hit.point, head: true, mesh };
    const neck =
      this.phase < 2 ? this.necks[this.phase].mesh : this.tail[11].mesh;
    const neckHit = bladeContact(neck, a, b);
    if (neckHit) return { point: neckHit.point, head: true, mesh: neck };
    const bodyHit = bladeContact(this.body.children[0] as T.Mesh, a, b);
    if (bodyHit)
      return {
        point: bodyHit.point,
        head: false,
        mesh: this.body.children[0] as T.Mesh,
      };
  }
  markCut(mesh: T.Mesh, blow: Blow) {
    const local = mesh.worldToLocal(blow.point.clone());
    const plane = blow.plane
      .clone()
      .applyMatrix4(mesh.matrixWorld.clone().invert());
    const points = mesh.geometry.getAttribute("center"),
      colors = mesh.geometry.getAttribute("pigment");
    const point = v();
    for (let i = 0; i < points.count; i++) {
      point.fromBufferAttribute(points, i);
      if (
        point.distanceToSquared(local) < 0.12 &&
        Math.abs(plane.distanceToPoint(point)) < 0.048
      )
        colors.setXYZ(i, 0.16, 0.007, 0.014);
    }
    colors.needsUpdate = true;
  }
  wound(head: boolean, damage: number, blow: Blow) {
    this.recoil = 1;
    if (!head) {
      if (this.state === "stalk") this.timer = -0.25;
      return false;
    }
    this.hp = Math.max(0, this.hp - damage);
    if (this.hp > 0) return false;
    const part = this.heads[this.phase];
    // Store loose heads in world space so the next charge cannot carry them along.
    this.root.parent!.attach(part.node);
    this.debris.push({
      part,
      velocity: blow.travel
        .clone()
        .multiplyScalar(2)
        .add(v(0, 2, 0)),
      spin: v(3, 0, 2),
      floor: 0.19,
    });
    if (this.phase < 2) {
      const neck = this.necks[this.phase];
      this.part(neck.node, v(0, 0.2, -0.42), (s) =>
        s.oval(0, 0, 0, this.phase === 0 ? 0.3 : 0.2, 0.18, 0.08, 0x6c2529, 16),
      );
    }
    this.phase++;
    this.hp = phases[this.phase]?.hp ?? 0;
    this.state = "rest";
    this.timer = 0;
    this.hit = true;
    return true;
  }
  dispose() {
    for (const { node } of this.bones) {
      const m = node.children[0] as T.Mesh;
      m.geometry.dispose();
      (m.material as T.Material).dispose();
    }
    for (const { part } of this.debris) part.node.removeFromParent();
    this.root.removeFromParent();
  }
}
