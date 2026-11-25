import * as THREE from "three";
import {
  cutProgress,
  cutStart,
  cutEnd,
  runningFoot,
  type RunPose,
} from "./motion";
import { CapeCloth } from "./cape";
import { groundY } from "./world";
import { BloodFilm, wetCutFace } from "./blood";
import { bloodDroplets, cloud, type Splat } from "./splats";
import { section, type Blow } from "./sever";
import { humanFit as body } from "./humanFit";
import { buildHeroPart, type HeroPart } from "./heroSurface";
import { buildEnemyPart, type EnemyPart } from "./enemySurface";

type V = [number, number, number];
const up = new THREE.Vector3(0, 1, 0);
const v = (a: V) => new THREE.Vector3(...a);
const clamp = THREE.MathUtils.clamp;

function disposeMesh(m: THREE.Mesh) {
  m.geometry.dispose();
  for (const material of Array.isArray(m.material) ? m.material : [m.material])
    material.dispose();
}
function generator(seed: number) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(1664525, x) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

interface Bone {
  node: THREE.Group;
  parent?: Bone;
  tip: V;
  geometryKey: string;
}
const parts = new Map<string, { mesh: THREE.Mesh; users: number }>();
function acquire(key: string, draw: () => Splat[]) {
  let part = parts.get(key);
  if (!part) {
    part = { mesh: cloud(draw(), true), users: 0 };
    parts.set(key, part);
  }
  part.users++;
  return part.mesh.clone();
}
function release(key: string) {
  const part = parts.get(key);
  if (part && --part.users === 0) {
    disposeMesh(part.mesh);
    parts.delete(key);
  }
}

// Solve in the joint parent's space. The pole determines which side the elbow
// or knee occupies; the two rest vectors retain each limb's authored lengths.
function solveLimb(
  upper: Bone,
  lower: Bone,
  end: THREE.Vector3,
  target: THREE.Vector3,
  pole: THREE.Vector3,
) {
  const base = upper.node.position,
    bindUpper = lower.node.position;
  const u = target.clone().sub(base);
  const a = bindUpper.length(),
    b = end.length();
  const distance = clamp(u.length(), Math.abs(a - b) + 0.0001, a + b - 0.0001);
  u.normalize();
  const along = (a * a - b * b + distance * distance) / (2 * distance);
  const height = Math.sqrt(Math.max(0, a * a - along * along));
  const transverse = pole.addScaledVector(u, -pole.dot(u)).normalize();
  const elbow = u
    .clone()
    .multiplyScalar(along)
    .addScaledVector(transverse, height);
  const fore = u.multiplyScalar(distance).sub(elbow);
  upper.node.quaternion.setFromUnitVectors(
    bindUpper.clone().normalize(),
    elbow.normalize(),
  );
  lower.node.quaternion
    .copy(upper.node.quaternion)
    .invert()
    .multiply(
      new THREE.Quaternion().setFromUnitVectors(
        end.clone().normalize(),
        fore.normalize(),
      ),
    );
}

export class Figure {
  readonly root = new THREE.Group();
  readonly bones: Bone[] = [];
  readonly bladeTip = new THREE.Object3D();
  readonly bladeHeel = new THREE.Object3D();
  readonly beast: boolean;
  private readonly phase: number;
  private readonly reptile: boolean;
  private readonly spine: Bone;
  private readonly head: Bone;
  cloth?: CapeCloth;
  private weapon?: Bone;
  private readonly arms: Bone[] = [];
  private readonly forearms: Bone[] = [];
  private readonly thighs: Bone[] = [];
  private readonly shins: Bone[] = [];
  private readonly tail: Bone[] = [];
  private readonly feet: Bone[] = [];
  private gone = false;

  constructor(beast: boolean, variant: number) {
    this.beast = beast;
    const form = Math.abs(Math.floor(variant)) % 3;
    this.reptile = beast && form === 1;
    this.phase = generator(Math.floor(variant) * 7919 + 975)() * 2 * Math.PI;
    const add = (
      kind: HeroPart | EnemyPart,
      side: number,
      parent: Bone | undefined,
      pos: V,
      tip: V,
      index = 0,
    ): Bone => {
      const node = new THREE.Group();
      node.position.set(...pos);
      node.name = kind + (side === 0 ? "" : side < 0 ? "-left" : "-right");
      const geometryKey = [
        beast ? "enemy" + form : "hero",
        kind,
        side,
        index,
      ].join("/");
      node.add(
        acquire(geometryKey, () =>
          beast
            ? buildEnemyPart(kind as EnemyPart, side, form, index)
            : buildHeroPart(kind as HeroPart, side),
        ),
      );
      (parent?.node ?? this.root).add(node);
      const bone = { node, parent, tip, geometryKey };
      this.bones.push(bone);
      return bone;
    };
    const hip = add(
      "hip",
      0,
      undefined,
      beast ? [0, 1.13, 0] : [0, body.pelvisY, body.pelvisZ],
      [0, 0.21, 0],
    );
    const spineSocket: V = beast
      ? [0, 0.12, 0]
      : [0, body.spineY - body.pelvisY, body.spineZ - body.pelvisZ];
    this.spine = add("spine", 0, hip, spineSocket, [
      0,
      beast ? 0.7 : body.chinY - body.spineY,
      0,
    ]);
    const chinSocket: V = beast
      ? [0, 0.64, -0.13]
      : [0, body.chinY - body.spineY, body.chinZ - body.spineZ];
    this.head = add("head", 0, this.spine, chinSocket, [
      0,
      beast ? 0.3 : body.skullY - body.chinY,
      -0.02,
    ]);
    if (this.reptile) {
      let parent = hip;
      for (let i = 0; i < 5; i++) {
        parent = add(
          "tail",
          0,
          parent,
          i === 0 ? [0, -0.049, 0.133] : [0, -0.042, 0.32],
          [0, -0.042, 0.32],
          i,
        );
        this.tail.push(parent);
      }
    }
    for (const side of [-1, 1]) {
      const upperLength = beast ? (this.reptile ? 0.5 : 0.38) : body.upperArm;
      const shoulder: V = beast
        ? [side * 0.345, 0.51, 0]
        : [
            side * body.shoulderHalfWidth,
            body.shoulderY - body.spineY,
            body.shoulderZ - body.spineZ,
          ];
      const elbow: V = [beast ? side * 0.06 : 0, -upperLength, 0];
      const grip: V = beast
        ? [0, this.reptile ? -0.53 : -0.43, -0.029]
        : [0, -body.gripBelowElbow, body.gripForward];
      const arm = add("arm", side, this.spine, shoulder, elbow);
      this.arms.push(arm);
      this.forearms.push(add("forearm", side, arm, elbow, grip));
      const knee: V = [0, beast ? -0.55 : -body.thigh, 0];
      const ankle: V = beast ? [0, -0.47, -0.046] : [0, -body.shin, 0];
      const thigh = add(
        "thigh",
        side,
        hip,
        [side * (beast ? 0.151 : body.hipHalfWidth), 0, 0],
        knee,
      );
      this.thighs.push(thigh);
      const shin = add("shin", side, thigh, knee, ankle);
      this.shins.push(shin);
      if (!beast) this.feet.push(add("foot", side, shin, ankle, [0, 0, -0.17]));
    }
    if (!beast) {
      const cape = add(
        "cape",
        0,
        this.spine,
        [0, 1.556 - body.spineY, 0.07 - body.spineZ],
        [0, -0.91, 0.27],
      );
      this.weapon = add(
        "weapon",
        0,
        this.forearms[1],
        [0, -body.gripBelowElbow, body.gripForward],
        [0, 2.4, 0],
      );
      this.cloth = new CapeCloth(cape.node, [
        [hip.node, this.head.node, 0.21],
        ...this.thighs.map(
          (thigh, i): [THREE.Object3D, THREE.Object3D, number] => [
            thigh.node,
            this.shins[i].node,
            0.115,
          ],
        ),
        [this.bladeHeel, this.bladeTip, 0.075],
      ]);
    }
    this.bladeHeel.position.y = 0.295;
    this.bladeTip.position.y = 2.4;
    (this.weapon?.node ?? this.root).add(this.bladeHeel, this.bladeTip);
    this.animate(0, 0, -1, 1, 0);
  }

  animate(
    time: number,
    speed: number,
    swing: number,
    side: number,
    hurt: number,
    gait?: RunPose,
  ) {
    speed = clamp(speed, 0, 1);
    const phase = gait?.phase ?? time * (this.beast ? 8.5 : 10) + this.phase,
      stride = Math.sin(phase) * speed;
    const a = clamp(swing, 0, 1),
      d = side < 0 ? -1 : 1;
    const cut = THREE.MathUtils.smootherstep(a, 0.17, 0.72);
    const load = swing < 0 ? 0 : Math.sin(Math.PI * a);
    if (!this.beast) {
      this.swordsmanPose(
        time,
        speed,
        phase,
        stride,
        a,
        d,
        cutProgress(a),
        load,
        hurt,
        gait,
      );
      this.cloth!.update(time);
      return;
    }
    const hip = this.bones[0].node;
    hip.position.y =
      (this.reptile ? 1.02 : 1.13) +
      Math.abs(stride) * 0.055 +
      Math.sin(time * 2 + this.phase) * 0.012;
    hip.rotation.z = 0.04 * stride;
    this.spine.node.rotation.set(
      (this.reptile ? -0.58 : -0.28) - speed * 0.13 + 0.2 * hurt,
      d * load * (0.8 - 1.75 * cut) + stride * 0.08,
      -d * load * 0.1,
    );
    this.head.node.rotation.set(
      this.reptile ? 0.48 : 0.13,
      0.09 * Math.sin(time * 0.83 + this.phase) -
        this.spine.node.rotation.y * 0.26,
      0,
    );
    for (let i = 0; i < this.tail.length; i++)
      this.tail[i].node.rotation.set(
        -0.035 + i * 0.013,
        0.16 +
          0.25 * Math.sin(time * 2.7 + this.phase - i * 0.57) +
          stride * 0.11,
        0,
      );
    for (let i = 0; i < 2; i++) {
      const sign = i === 0 ? -1 : 1,
        step = stride * sign;
      this.thighs[i].node.rotation.set(
        0.105 + step * 0.74 + (this.reptile ? 0.39 : 0),
        0,
        sign * 0.074,
      );
      this.shins[i].node.rotation.x = -(
        0.15 +
        Math.max(0, step) * 0.95 +
        (this.reptile ? 0.63 : 0)
      );
      this.arms[i].node.rotation.set(
        this.reptile
          ? -0.26 - step * 0.47 + load * 0.92
          : 0.39 - step * 0.46 + load * 0.65,
        -sign * 0.06,
        sign * (0.17 + load * 0.2),
      );
      this.forearms[i].node.rotation.set(
        this.reptile ? 1.15 + step * 0.2 - load * 0.68 : 0.31,
        0,
        -sign * 0.09,
      );
    }
  }
  private swordsmanPose(
    time: number,
    speed: number,
    phase: number,
    stride: number,
    a: number,
    d: number,
    cut: number,
    load: number,
    hurt: number,
    gait?: RunPose,
  ) {
    const carry = gait?.carry ?? 0,
      brace = gait?.brace ?? 0;
    const bank = gait?.bank ?? 0,
      lean = gait?.lean ?? speed * 0.32;
    const travel = gait?.travelAngle ?? 0;
    // Fold at both pelvis and rib cage; the neck counter-rotates to keep
    // the gaze downrange. Blend the run out as the sword takes the weight.
    const skid = gait?.skid ?? 0;
    const run =
      THREE.MathUtils.smoothstep(speed, 0.1, 0.92) *
      (1 - load) *
      (1 - 0.82 * skid);
    const forward = Math.max(0, Math.cos(travel));
    const drive = run * forward;
    const plantWeight = gait?.plant?.weight ?? 0;
    const hip = this.bones[0].node;
    hip.position.set(
      -0.006 - d * load * (0.09 - 0.18 * cut),
      body.pelvisY -
        load * (0.15 + 0.08 * brace) -
        run * 0.2 -
        0.16 * plantWeight -
        0.1 * skid +
        0.028 * speed * Math.cos(phase * 2),
      body.pelvisZ - drive * 0.052,
    );
    hip.rotation.set(
      0.006 - drive * 0.39 + 0.32 * skid,
      -0.052 + d * load * (0.23 - 0.5 * cut),
      -0.014 - d * load * 0.08 + 0.36 * bank + 0.023 * stride,
    );
    this.spine.node.rotation.set(
      -0.028 -
        lean * Math.cos(travel) -
        drive * 0.27 -
        load * (0.34 + 0.18 * carry) +
        hurt * 0.21,
      0.074 + d * load * (0.82 - 1.38 * cut) + stride * 0.075,
      0.014 +
        0.7 * bank +
        lean * Math.sin(travel) -
        d * load * (0.1 + 0.09 * brace),
    );
    this.head.node.rotation.set(
      0.021 + lean * 0.48 * Math.cos(travel) + drive * 0.43 + load * 0.2,
      -0.07 - this.spine.node.rotation.y * 0.27 - 0.025 * Math.sin(time * 1.8),
      -0.011,
    );
    const feet = this.thighs.map((_, i) =>
      runningFoot(phase / (Math.PI * 2) + i * 0.5, speed),
    );
    // Solve each leg against its own ground contact; in flight both knees
    // may fold. The lead and trailing feet pass under the body's midline.
    const ankleTargets = this.thighs.map((thigh, i) => {
      const sign = i === 0 ? -1 : 1;
      const { reach, lift } = feet[i];
      const plant = load * (0.07 + 0.08 * brace + 0.1 * carry);
      const track = THREE.MathUtils.lerp(
        0.202,
        0.056,
        THREE.MathUtils.smoothstep(speed, 0, 0.68) * (1 - load),
      );
      const target = new THREE.Vector3(
        sign * (track + load * (0.055 + 0.07 * brace)) -
          Math.sin(travel) * reach,
        body.ankleY + lift,
        -0.014 -
          sign * 0.041 * (1 - run) -
          Math.cos(travel) * reach +
          sign * d * plant,
      );
      const spin = gait?.spin ?? 0;
      if (spin) {
        const crossing = i === (spin > 0 ? 0 : 1);
        target.y += (crossing ? 0.21 : 0.025) * Math.abs(spin);
        target.z += (crossing ? -0.18 : 0.11) * Math.abs(spin);
        feet[i].pitch -= (crossing ? 0.35 : 0.58) * Math.abs(spin);
      }
      const pivot = gait?.plant;
      if (pivot && pivot.foot === i) {
        target.x = THREE.MathUtils.lerp(target.x, pivot.x, pivot.weight);
        target.z = THREE.MathUtils.lerp(target.z, pivot.z, pivot.weight);
        target.y = THREE.MathUtils.lerp(target.y, body.ankleY, pivot.weight);
        feet[i].pitch *= 1 - pivot.weight;
      } else if (pivot) {
        target.x += sign * 0.15 * skid;
        target.y = THREE.MathUtils.lerp(
          target.y + 0.14 * pivot.weight,
          body.ankleY + 0.025,
          skid,
        );
        feet[i].pitch *= 1 - skid;
        target.z += -0.16 * pivot.weight + 0.44 * skid;
      }
      const socket = thigh.node.position
        .clone()
        .applyQuaternion(hip.quaternion);
      const x = target.x - hip.position.x - socket.x,
        z = target.z - hip.position.z - socket.z;
      const extension = body.thigh + body.shin - 0.0007;
      const vertical = Math.sqrt(
        Math.max(0, extension * extension - x * x - z * z),
      );
      hip.position.y = Math.min(hip.position.y, target.y + vertical - socket.y);
      return target;
    });
    for (let i = 0; i < 2; i++) {
      const sign = i === 0 ? -1 : 1,
        target = ankleTargets[i];
      target.sub(hip.position).applyQuaternion(hip.quaternion.clone().invert());
      solveLimb(
        this.thighs[i],
        this.shins[i],
        this.feet[i].node.position,
        target,
        new THREE.Vector3(sign * (0.22 - 0.205 * run), 0, -1),
      );
      this.feet[i].node.quaternion
        .copy(hip.quaternion)
        .multiply(this.thighs[i].node.quaternion)
        .multiply(this.shins[i].node.quaternion)
        .invert()
        .multiply(
          new THREE.Quaternion().setFromEuler(
            new THREE.Euler(feet[i].pitch, -sign * 0.12 * (1 - run), 0, "YXZ"),
          ),
        );
    }
    // The slab clears the swordsman's head and lies over his outer right pauldron.
    // Its tip trails the hand as the hips turn through the walking cycle.
    const blade = new THREE.Vector3(
      0.61 - drive * 0.34 + 0.032 * stride,
      0.34 - drive * 0.25 + 0.022 * Math.abs(stride),
      0.72 + drive * 0.26 - 0.027 * stride,
    );
    const restYaw = Math.atan2(blade.x, -blade.z);
    const restPitch = Math.atan2(blade.y, Math.hypot(blade.x, blade.z));
    // A completed cut parks the blade on the far side. That guard is the
    // starting pose for the return cut, even after movement or a long pause.
    const wind = THREE.MathUtils.smootherstep(a, 0, cutStart);
    const settle = THREE.MathUtils.smootherstep(a, cutEnd, 1);
    const engagement = wind * (1 - settle);
    const guardSide = d * (1 - 2 * settle);
    // One continuous arc: coil beyond the shoulder, accelerate through
    // contact, then let the tip overshoot before settling in the far guard.
    const sweep = THREE.MathUtils.smootherstep(a, 0.11, 0.85);
    const coil = Math.sin(Math.PI * wind);
    const overshoot = Math.sin(Math.PI * settle);
    const yaw =
      d * (restYaw * (1 - 2 * sweep) + 0.24 * coil - 0.24 * overshoot);

    const attackPitch = Math.atan(
      0.53 + 0.21 * carry - (0.85 + 0.39 * carry) * cut + 0.08 * brace,
    );
    const pitch = THREE.MathUtils.lerp(restPitch, attackPitch, engagement);
    blade.set(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      -Math.cos(yaw) * Math.cos(pitch),
    );
    const width = new THREE.Vector3()
      .crossVectors(blade, new THREE.Vector3(0, 0.44, 1))
      .normalize();
    const face = new THREE.Vector3().crossVectors(width, blade);
    const swordBasis = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(width, blade, face),
    );
    const torso = hip.quaternion.clone().multiply(this.spine.node.quaternion);
    const inChest = torso.clone().invert();
    const bladeInChest = blade.clone().applyQuaternion(inChest);
    const grasp = THREE.MathUtils.smootherstep(load, 0.02, 0.63);
    const wrist = new THREE.Vector3(
      0.03 + guardSide * (body.shoulderHalfWidth + 0.002) + 0.014 * stride,
      body.shoulderY - body.spineY - 0.044 + 0.011 * Math.sin(phase) * speed,
      -0.217 + drive * 0.07 - 0.017 * stride,
    );
    wrist.lerp(
      new THREE.Vector3(
        0.012 + d * (0.138 - 0.235 * cut),
        0.24 + 0.074 * (1 - cut),
        -0.278 - 0.094 * cut,
      ),
      grasp,
    );
    // In a two-hand grip the hilt has to sit inside both arm reach spheres.
    const leftReach = this.arms[0].node.position
      .clone()
      .addScaledVector(bladeInChest, 0.181);
    const reach = body.upperArm + body.gripBelowElbow - 0.018;
    for (let i = 0; i < 3; i++) {
      const supportDelta = wrist.clone().sub(leftReach);
      if (supportDelta.length() > reach)
        wrist.copy(supportDelta.setLength(reach).add(leftReach));
      const leadDelta = wrist.clone().sub(this.arms[1].node.position);
      if (leadDelta.length() > reach)
        wrist.copy(leadDelta.setLength(reach).add(this.arms[1].node.position));
    }
    const hand = this.weapon!.node.position;
    const rightElbow = new THREE.Vector3(0.42, -0.94, 0.16).lerp(
      new THREE.Vector3(1, -0.38, 0.44),
      grasp,
    );
    solveLimb(this.arms[1], this.forearms[1], hand, wrist, rightElbow);
    const support = wrist.clone().addScaledVector(bladeInChest, -0.181);
    solveLimb(
      this.arms[0],
      this.forearms[0],
      hand,
      support,
      new THREE.Vector3(-1, -0.39, 0.3),
    );
    const native = torso
      .multiply(this.arms[1].node.quaternion)
      .multiply(this.forearms[1].node.quaternion);
    this.weapon!.node.quaternion.copy(native.invert().multiply(swordBasis));
  }
  dispose() {
    if (this.gone) return;
    this.gone = true;
    this.cloth?.dispose();
    for (const bone of this.bones) {
      release(bone.geometryKey);
      bone.node.removeFromParent();
    }
    this.root.removeFromParent();
  }
}

type Particle = { p: THREE.Vector3; previous: THREE.Vector3; radius: number };
type Link = { a: Particle; b: Particle; length: number };
type Fragment = {
  node: THREE.Group;
  offset: THREE.Vector3;
  side: number;
  start: Particle;
  end: Particle;
  axis: THREE.Vector3;
  rotation: THREE.Quaternion;
};

export class DeathFX {
  private age = 0;
  private accumulator = 0;
  private readonly points: Particle[] = [];
  private readonly links: Link[] = [];
  private readonly fragments: Fragment[] = [];
  private readonly spray: THREE.Mesh[] = [];
  private readonly velocities: THREE.Vector3[] = [];
  private stain: BloodFilm;
  private readonly poolCenter: THREE.Vector3;
  private readonly poolDelay: number;
  private spots = 0;
  private readonly floor: number;
  private readonly cutNodes: THREE.Group[] = [];
  private readonly caps: THREE.BufferGeometry[] = [];
  private readonly cutMaterials: THREE.Material[] = [];
  constructor(
    private fig: Figure,
    scene: THREE.Scene,
    blow: Blow,
  ) {
    fig.root.updateWorldMatrix(true, true);
    this.floor = fig.root.getWorldPosition(new THREE.Vector3()).y;
    const rng = generator(Math.floor(Math.random() * 0xffffffff));
    const push = blow.travel;
    const speed = clamp(blow.speed * 0.1, 0.7, 3.8);
    const byBone = new Map<Bone, Fragment[]>();
    const connect = (a: Particle, b: Particle) =>
      this.links.push({ a, b, length: a.p.distanceTo(b.p) });
    const particle = (
      p: THREE.Vector3,
      vel: THREE.Vector3,
      radius: number,
    ): Particle => {
      const pt = {
        p,
        previous: p.clone().addScaledVector(vel, -1 / 60),
        radius,
      };
      this.points.push(pt);
      return pt;
    };
    for (const bone of fig.bones) {
      const mesh = bone.node.children[0] as THREE.Mesh;
      const split = section(mesh, blow);
      const rotation = bone.node.getWorldQuaternion(new THREE.Quaternion());
      const origin = bone.node.getWorldPosition(new THREE.Vector3());
      const tip = bone.node.localToWorld(v(bone.tip));
      const axis = tip.clone().sub(origin).normalize();
      const pieces: Fragment[] = [];
      byBone.set(bone, pieces);
      if (split) this.caps.push(split.cap);
      for (const sign of split ? [-1, 1] : [0]) {
        let node = bone.node,
          startPos = origin.clone(),
          endPos = tip.clone();
        if (split) {
          node = new THREE.Group();
          node.name = bone.node.name + (sign < 0 ? "-below-cut" : "-above-cut");
          const mat = (mesh.material as THREE.ShaderMaterial).clone();
          mat.defines = { ...mat.defines, CUT_SECTION: 1 };
          mat.uniforms.cutPlane = {
            value: new THREE.Vector4(
              ...split.plane.normal.toArray(),
              split.plane.constant,
            ).multiplyScalar(sign),
          };
          mat.uniforms.brazierCenters = (
            mesh.material as THREE.ShaderMaterial
          ).uniforms.brazierCenters;
          const face = wetCutFace();
          this.cutMaterials.push(mat, face);
          node.add(
            new THREE.Mesh(mesh.geometry, mat),
            new THREE.Mesh(split.cap, face),
          );
          this.cutNodes.push(node);
          const center = bone.node.localToWorld(
            split.means[sign < 0 ? 0 : 1].clone(),
          );
          const halfLength = Math.max(0.045, origin.distanceTo(tip) * 0.16);
          startPos = center.clone().addScaledVector(axis, -halfLength);
          endPos = center.clone().addScaledVector(axis, halfLength);
        }
        const center = startPos.clone().lerp(endPos, 0.5);
        const distance = center.distanceTo(blow.point);
        const kick = speed / (1 + distance * distance * 2);
        const half = sign || Math.sign(blow.plane.distanceToPoint(center));
        const upper = half * (blow.plane.normal.y >= 0 ? 1 : -1) > 0;
        const vel = push
          .clone()
          .multiplyScalar(kick * (upper ? 1.65 : 0.42))
          .addScaledVector(blow.plane.normal, half * kick * 0.65);
        vel.y += 0.28;
        const start = particle(startPos, vel, 0.09),
          end = particle(
            endPos,
            vel.clone().addScaledVector(push, 0.22 * kick),
            0.07,
          );
        const f = {
          node,
          start,
          end,
          axis,
          rotation,
          side: sign,
          offset: origin
            .clone()
            .sub(startPos)
            .applyQuaternion(rotation.clone().invert()),
        };
        pieces.push(f);
        this.fragments.push(f);
        connect(start, end);
      }
      const parent = bone.parent && byBone.get(bone.parent);
      if (parent) {
        // Reattach each anatomical socket to the material that surrounds it.
        // Never bridge a wound with a joint from the opposite half.
        const d = blow.plane.distanceToPoint(origin);
        const sides =
          parent.length === 2 && pieces.length === 2 && Math.abs(d) < 0.08
            ? [-1, 1]
            : [d < 0 ? -1 : 1];
        for (const sign of sides) {
          const child = pieces.find((f) => f.side === sign) ?? pieces[0];
          const base = parent.find((f) => f.side === sign) ?? parent[0];
          connect(base.end, child.start);
          connect(base.start, child.start);
        }
      }
    }
    for (const f of this.fragments) scene.attach(f.node);
    fig.root.removeFromParent();
    // An uncut parent may already have been reparented into the scene.
    // Remove the original unsliced render nodes wherever they ended up.
    for (const [bone, pieces] of byBone)
      if (pieces.length === 2) bone.node.removeFromParent();
    const source = blow.point;
    for (let i = 0; i < 10; i++) {
      const drops: Splat[] = [];
      const radius = 0.011 + rng() * 0.013;
      // A filament trails into progressively smaller beads as it breaks up.
      for (let j = 0; j < 4; j++) {
        const size = radius * (1 - j * 0.2);
        drops.push({
          p: [(rng() - 0.5) * size, -j * (0.028 + radius), 0],
          s: [size, size * (j === 0 ? 2.5 : 1.2), size],
          c: 0x681322,
        });
      }
      const mesh = bloodDroplets(drops);
      mesh.position.copy(source);
      scene.add(mesh);
      this.spray.push(mesh);
      this.velocities.push(
        push
          .clone()
          .multiplyScalar(1 + rng() * 3.2)
          .add(
            new THREE.Vector3(rng() * 4 - 2, 1.2 + rng() * 3, rng() * 4 - 2),
          ),
      );
    }
    this.stain = new BloodFilm(this.spray.length + 1);
    this.poolCenter = new THREE.Vector3(source.x, groundY + 0.002, source.z);
    this.poolDelay = Math.sqrt((2 * Math.max(0, source.y - this.floor)) / 9.8);
    this.stain.spot(0, this.poolCenter, 0, 0, 0);
    scene.add(this.stain);
    this.update(0);
  }
  private simulate() {
    const h = 1 / 60;
    for (const pt of this.points) {
      const delta = pt.p
        .clone()
        .sub(pt.previous)
        .multiplyScalar(pt.p.y <= this.floor + pt.radius + 0.006 ? 0.69 : 0.99);
      pt.previous.copy(pt.p);
      pt.p.add(delta);
      pt.p.y -= 12 * h * h;
    }
    const delta = new THREE.Vector3();
    for (let i = 0; i < 5; i++) {
      for (const l of this.links) {
        delta.subVectors(l.b.p, l.a.p);
        const n = delta.length();
        if (n < 0.00001) continue;
        delta.multiplyScalar(((n - l.length) / n) * 0.5);
        l.a.p.add(delta);
        l.b.p.sub(delta);
      }
      for (const p of this.points)
        p.p.y = Math.max(this.floor + p.radius, p.p.y);
    }
  }
  update(dt: number): boolean {
    this.age += dt;
    if (this.age > 12) return false;
    this.accumulator += Math.min(dt, 0.08);
    while (this.accumulator >= 1 / 60) {
      if (this.age < 4) this.simulate();
      this.accumulator -= 1 / 60;
    }
    const axis = new THREE.Vector3(),
      sink = Math.max(0, this.age - 10) * 0.5;
    for (const f of this.fragments) {
      axis.subVectors(f.end.p, f.start.p).normalize();
      f.node.quaternion.setFromUnitVectors(f.axis, axis).multiply(f.rotation);
      f.node.position
        .copy(f.offset)
        .applyQuaternion(f.node.quaternion)
        .add(f.start.p);
      f.node.position.y -= sink;
    }
    this.stain.material.uniforms.age.value = this.age;
    const spread = 1 - Math.exp(-Math.max(0, this.age - this.poolDelay) * 2.2);
    this.stain.spot(0, this.poolCenter, 0.59 * spread, 0.4 * spread, 0.5);
    for (let i = 0; i < this.spray.length; i++) {
      const m = this.spray[i],
        vel = this.velocities[i];
      if (!m.visible) continue;
      vel.y -= dt * 9.8;
      m.position.addScaledVector(vel, dt);
      m.quaternion.setFromUnitVectors(up, vel.clone().normalize());
      m.scale.y = 0.55 + Math.min(1.4, vel.length() * 0.18);
      if (m.position.y <= groundY + 0.003) {
        m.visible = false;
        m.position.y = groundY + 0.003;
        const lateral = Math.hypot(vel.x, vel.z);
        this.stain.spot(
          ++this.spots,
          m.position,
          0.045 + 0.008 * lateral,
          0.06 + 0.023 * lateral,
          Math.atan2(vel.x, vel.z),
        );
      }
    }
    return true;
  }
  dispose() {
    for (const node of this.cutNodes) node.removeFromParent();
    for (const cap of this.caps) cap.dispose();
    for (const material of this.cutMaterials) material.dispose();
    this.fig.dispose();
    this.stain.dispose();
    for (const m of [...this.spray, this.stain]) {
      m.removeFromParent();
      disposeMesh(m);
    }
  }
}
