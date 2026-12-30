import * as T from "three";
import type { Bliss } from "./petting";
import { ChimeraEyes } from "./chimeraEyes";
import { footings, houndSize, type Foot, type HoundFeet } from "./houndFeet";
import { boneIndex, houndBones, houndEye, sculptHound, type BoneName, type PairedBone } from "./houndSculpt";
import type { HoundPose } from "./view/houndMood";
import { cloud, splatMesh, type Splat } from "./splats";

// A black dachshund with a thin white strip down its chest and white paws, and
// the collar that it answers to. It faces -Z, like everybody else.

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const unmoved: Bliss = { nod: 0, tip: 0, thump: 0 };
const { smootherstep, smoothstep, lerp, clamp } = T.MathUtils, { sin, cos, atan2, hypot, max, min, PI } = Math, tau = 2 * PI;

class Leather {
  readonly splats: Splat[] = [];
  oval(p: T.Vector3, s: T.Vector3, c: T.ColorRepresentation, rough: number, m: number) { this.splats.push({ p: p.toArray(), s: s.toArray(), c, rough, m }); }
  sheet(point: (u: number, t: number) => T.Vector3, cols: number, rows: number, dye: (p: T.Vector3, u: number, t: number) => T.Color, rough: number, m = 0) {
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const u = (i + .5) / cols, t = (j + .5) / rows, p = point(u, t);
      const du = point(u + .5 / cols, t).sub(point(u - .5 / cols, t)), dv = point(u, t + .5 / rows).sub(point(u, t - .5 / rows));
      const w = du.length(), h = dv.length(), n = du.clone().cross(dv);
      if (n.lengthSq() < 1e-16) continue;
      du.normalize(); n.normalize();
      const q = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(du, n.clone().cross(du), n));
      this.splats.push({ p: p.toArray(), s: [.92 * w, .92 * h, max(.001, .12 * min(w, h))], q, c: dye(p, u, t).getHex(), rough, m });
    }
  }
  mesh(name: string) { const mesh = cloud(this.splats); mesh.name = name; return mesh; }
}

// ---- The collar
function band(radius: number, width: number, depth = 1) {
  const s = new Leather(), hide = new T.Color(0x8f2a22), edge = new T.Color(0x5a1a17), brass = 0xc79a4b;
  const ring = (u: number, y: number, out = 0) => v(Math.sin(tau * u) * (radius + out), y, -Math.cos(tau * u) * (radius * depth + out));
  s.sheet((u, t) => ring(u, (t - .5) * width, .004 * Math.sin(Math.PI * t)), 44, 5, (_p, _u, t) => t < .2 || t > .8 ? edge : hide, .62);
  s.sheet((u, t) => ring(u, (.5 - t) * width, -.004), 40, 4, () => edge, .8);
  for (let i = 0; i < 12; i++) if (i) s.oval(ring(i / 12, 0, .007), v(.0055, .0055, .0055), brass, .35, .65);
  // The name plate hangs from the front.
  s.sheet((u, t) => ring(0, -.5 * width - .016, .020).add(v(.021 * t * Math.cos(tau * u), .021 * t * Math.sin(tau * u), -.003)), 16, 4, () => new T.Color(0xd8ae5c), .32, .7);
  s.oval(ring(0, -.5 * width + .004, .013), v(.007, .008, .008), 0xb88a3e, .35, .7);
  return s;
}
export function displayDogCollar() {
  // It lies with its wide edge down, so that the leather, the studs and the
  // name plate all face whoever looks down at the cloth.
  const s = new Leather(), hide = new T.Color(0x64170f), edge = new T.Color(0x360d09), brass = 0x9a7434, low = -.0605;
  const ring = (u: number, t: number, out = 0) => v(Math.sin(tau * u) * (.215 - .070 * t + out), low + .052 * t + .6 * out, Math.cos(tau * u) * (.215 - .070 * t + out));
  s.sheet((u, t) => ring(u, t, .008 * Math.sin(Math.PI * t)), 64, 8, (_p, _u, t) => t < .14 || t > .86 ? edge : hide, .55);
  s.sheet((u, t) => ring(u, 1 - t, -.006), 56, 4, () => edge, .8);
  for (let i = 1; i < 14; i++) s.oval(ring(i / 14, .5, .012), v(.0125, .009, .0125), brass, .32, .6);
  s.oval(v(0, low + .012, .236), v(.011, .007, .016), brass, .32, .6);
  s.sheet((u, t) => v(.046 * t * Math.sin(tau * u), low + .010, .292 + .046 * t * Math.cos(tau * u)), 28, 7, (_p, _u, t) => new T.Color(t > .82 ? 0x553a14 : 0x7d5c26), .30, .55);
  const group = new T.Group();
  group.add(s.mesh("Dog collar"));
  return group;
}

// ---- The dog
export interface Stride {
  // Where its feet are and how it goes. Without any it stands.
  gait?: Pick<HoundFeet, "phase" | "run" | "go" | "speed" | "turn" | "bend"> & { readonly feet: readonly Foot[] };
  // How far a leap has come, or -1.
  leap: number;
  // How far it has settled on its haunches, and crouched to spring.
  sit: number;
  crouch: number;
  time: number;
  mood?: HoundPose;
  // How far round it is after its own tail, and which way its fighter is, from
  // straight ahead.
  spin?: number;
  gaze?: number;
  // How far it leans into a hand on its head.
  petted?: number;
  bliss?: Bliss;
}
const standing = { phase: 0, run: 0, go: 0, speed: 0, turn: 0, bend: 0, feet: footings.map(({ x, z }): Foot => ({ x, z, yaw: 0, lift: 0, tip: 0, down: true })) };
const calm: HoundPose = { age: 0, weight: 0, sad: 0, alert: 0, lie: 0, pant: 0, joy: 0 };
const at = Object.fromEntries(houndBones.map(({ name, at: [x, y, z] }) => [name, v(x, y, z)])) as Record<BoneName, T.Vector3>;
// A limb in profile: its two long bones, the foot below them, and the spot on
// the ground that it stands on.
const limb = (upper: BoneName, lower: BoneName, foot: BoneName, ball: T.Vector3, bend: number) => {
  const thigh = at[lower].clone().sub(at[upper]), shank = at[foot].clone().sub(at[lower]), heel = at[foot].clone().sub(ball.setX(at[foot].x));
  return { root: at[upper], aside: at[foot].x - at[upper].x, ball, heel, bend, a: hypot(thigh.y, thigh.z), b: hypot(shank.y, shank.z), thigh: atan2(thigh.z, thigh.y), shank: atan2(shank.z, shank.y) };
};
const turned = new T.Euler(0, 0, 0, "YXZ"), turnBetween = (from: number, to: number) => atan2(sin(to - from), cos(to - from));
const front = limb("upperL", "foreL", "pawL", v(0, .012, -.222), -1), hind = limb("thighL", "shinL", "hockL", v(0, .020, .262), 1);
const spine = at.chest;
let skin: T.InstancedBufferGeometry | undefined;

export class HoundModel {
  readonly root = new T.Group();
  // The skin and the collar, for the shadows.
  readonly bones: { node: T.Object3D }[] = [];
  readonly mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  // Around its neck, once somebody has put it on.
  readonly collar = new T.Group();
  private readonly rig = new T.Group();
  private readonly joints: T.Object3D[] = [];
  private readonly toRest: T.Matrix4[] = [];
  private readonly pose4 = houndBones.map(() => new T.Matrix4());
  private readonly eyes: ChimeraEyes;
  private readonly undo = new T.Matrix4();
  private readonly skull = new T.Object3D();
  private readonly seen = v();
  readonly nose = new T.Object3D();
  // Its limbs in outline and their color, for its image in the water.
  readonly outline: { from: T.Object3D; to: T.Object3D; wide: number }[];
  tint = 0x17140f;

  constructor() {
    this.root.name = "Hound";
    this.root.rotation.order = "YXZ";
    this.root.add(this.rig);
    this.rig.scale.setScalar(houndSize);
    const body = new T.Group();
    this.mesh = splatMesh(skin ??= sculptHound(), true);
    this.mesh.name = "Hound skin";
    this.mesh.material.defines.HOUND_SKIN = 1;
    this.mesh.material.uniforms.houndPose = { value: this.pose4 };
    body.add(this.mesh);
    this.rig.add(body);
    this.bones.push({ node: body });
    for (const { name, parent, at: place } of houndBones) {
      const joint = new T.Group(), over = parent === undefined ? undefined : houndBones[boneIndex[parent]].at;
      joint.name = name;
      joint.position.set(place[0] - (over?.[0] ?? 0), place[1] - (over?.[1] ?? 0), place[2] - (over?.[2] ?? 0));
      (parent === undefined ? this.rig : this.joints[boneIndex[parent]]).add(joint);
      // A leg swings aside as a whole, and bends within its own plane.
      if (/^(upper|thigh)/.test(name)) joint.rotation.order = "ZYX";
      this.joints.push(joint);
      this.toRest.push(new T.Matrix4().makeTranslation(-place[0], -place[1], -place[2]));
    }
    const { collar } = this;
    collar.add(band(.0690, .0215, 1.24).mesh("Hound collar"));
    collar.position.set(0, .322, -.270).sub(at.neck);
    collar.rotation.x = -.74;
    this.joint("neck").add(collar);
    this.bones.push({ node: collar });
    // The eyes were set in the skin where it rests.
    const { skull } = this;
    skull.position.copy(at.head).negate();
    this.joint("head").add(skull);
    this.joint("head").scale.setScalar(1.09);
    this.nose.position.set(0, .400, -.492).sub(at.head);
    this.head.add(this.nose);
    const line = (wide: number, ...names: BoneName[]) => names.slice(1).map((name, i) => ({ from: this.joint(names[i]), to: this.joint(name), wide: wide * houndSize }));
    this.outline = [...line(.085, "neck", "tail"), ...line(.050, "neck", "head"), { from: this.head, to: this.nose, wide: .036 * houndSize }, ...line(.013, "tail", "tail2", "tail3"),
      ...(["L", "R"] as const).flatMap(side => [...line(.024, `upper${side}`, `fore${side}`, `paw${side}`), ...line(.024, `thigh${side}`, `shin${side}`, `hock${side}`, `toes${side}`), ...line(.028, `ear${side}`, `earTip${side}`)])];
    this.eyes = new ChimeraEyes(skull, this.mesh, houndEye);
  }
  get head(): T.Object3D { return this.joint("head"); }
  private joint(name: BoneName) { return this.joints[boneIndex[name]]; }

  // It keeps an eye on somebody.
  watch(who: T.Vector3, dt: number) {
    const { skull, seen } = this;
    skull.worldToLocal(seen.copy(who).setY(who.y + 1.36)).sub(at.head);
    // Its eyes turn only so far. Whoever is behind it, it just listens for.
    if (seen.z > -.15) seen.set(0, .3, -2);
    seen.x = clamp(seen.x, .55 * seen.z, -.55 * seen.z);
    seen.y = clamp(seen.y, .25 * seen.z, -.60 * seen.z);
    skull.localToWorld(seen.add(at.head));
    seen.y -= 1.36;
    this.eyes.track(seen, dt);
  }

  private readonly goal = v();
  private readonly held = new T.Quaternion();
  private readonly bone = new T.Quaternion();
  // Bend one limb so that its foot stands at x and z, `lift` above the ground,
  // tipped forward onto its toes by `tip` and turned aside by `yaw`. The leg
  // hangs from the chest or the pelvis, however that is turned.
  private stand(leg: typeof front, names: readonly [PairedBone, PairedBone, PairedBone], side: number, from: T.Object3D, x: number, z: number, yaw: number, lift: number, tip: number) {
    const { goal, held, bone } = this, { heel, ball, root, a, b, bend } = leg, letter = side < 0 ? "L" : "R";
    const [thigh, shin, paw] = names.map(name => this.joint(`${name}${letter}`)), aside = -leg.aside * side;
    paw.quaternion.setFromEuler(turned.set(-tip, yaw, 0));
    goal.copy(heel).setX(0).applyQuaternion(paw.quaternion);
    goal.x += x; goal.y += ball.y + lift; goal.z += z;
    held.copy(from.quaternion).invert();
    goal.sub(from.position).applyQuaternion(held);
    goal.x += root.x * side; goal.y -= root.y - spine.y; goal.z -= root.z - spine.z;
    // First out to the side, then the rest in profile.
    const down = -Math.sqrt(max(1e-6, goal.x * goal.x + goal.y * goal.y - aside * aside)), out = clamp(turnBetween(atan2(down, aside), atan2(goal.y, goal.x)), -.75, .75);
    const d = clamp(hypot(down, goal.z), Math.abs(a - b) + .004, a + b - .0005), toward = atan2(goal.z, down);
    const open = Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1)), first = toward + bend * open;
    const second = atan2(d * sin(toward) - a * sin(first), d * cos(toward) - a * cos(first));
    const t1 = first - leg.thigh, t2 = second - leg.shank;
    thigh.rotation.set(t1, 0, out);
    shin.rotation.x = t2 - t1;
    // The foot keeps to the ground, whatever the leg above it does.
    bone.copy(from.quaternion).multiply(thigh.quaternion).multiply(shin.quaternion).invert();
    paw.quaternion.premultiply(bone);
  }

  pose({ gait = standing, leap, sit, crouch, time, mood = calm, spin = 0, gaze = 0, petted = 0, bliss = unmoved }: Stride) {
    const { phase, run, go, bend } = gait;
    const { act, age, sad, alert, joy } = mood, doing = (which: HoundPose["act"]) => act === which ? mood.weight : 0;
    const yawn = doing("yawn") * sin(PI * clamp(age / 1.35, 0, 1)) ** 1.5, scratch = doing("scratch"), drink = doing("drink"), sniff = doing("sniff") + drink, howl = doing("howl"), tilt = doing("tilt");
    const shake = doing("shake") * sin(PI * clamp(age / .95, 0, 1)), up = doing("beg"),
      // It gathers itself, heaves its front up over its haunches, sways there and lets itself down again.
      beg = up * smootherstep(age, .22, .84) * (1 - smootherstep(age, 2.35, 2.95)), gather = up * sin(PI * clamp(age / .36, 0, 1)), teeter = beg * sin(age * 5.2),
      heave = up * sin(PI * clamp((age - .74) / .42, 0, 1)) * (1 - clamp((age - .74) / .42, 0, 1)),  chase = doing("chase"), lie = mood.lie;
    // Down in front with its tail in the air, and a hop at each yip.
    const hop = doing("bow") * max(0, sin(age * 4.2 * PI)) * (age > .45 ? 1 : 0), bow = doing("bow") * (1 - .55 * hop);
    if (scratch || howl || up) sit = max(sit, scratch, howl, up * smoothstep(age, 0, .3));
    sit *= (1 - lie) * (1 - bow) * (1 - sniff) * (1 - chase) * (1 - .9 * shake);
    crouch = max(crouch, .35 * alert * (1 - sit));
    // Round and round after its own tail.
    this.rig.rotation.y = spin;
    const still = 1 - go;
    const air = leap < 0 ? 0 : sin(PI * clamp(leap, 0, 1)) ** .7, ground = 1 - air;
    // At a run the back closes and opens with every bound.
    const flex = run * ground * sin(phase + .6), breath = still * sin(time * 2.9);
    let pitch = run * ground * .085 * sin(phase - .9) + .33 * sit - .07 * crouch, height = spine.y;
    height += go * ground * (.007 * sin(2 * phase + .8) * (1 - run) + run * (.016 * sin(phase + 2.2) - .026)) - .052 * sit - .045 * crouch + .0011 * breath;
    pitch += .62 * beg + .10 * heave - .13 * gather + .025 * teeter - .30 * bow - .03 * alert;
    height += .135 * beg - .016 * gather - .050 * bow + .045 * hop - .118 * lie - .012 * sad * (1 - lie) + .010 * joy * Math.abs(sin(time * 9)) * (1 - sit) * ground;
    if (leap >= 0) pitch += lerp(.46, -.40, smoothstep(leap, .08, .92));
    const chestBend = -.17 * flex + .10 * air * (leap < .5 ? 1 : -1) + .004 * breath, pelvisBend = .30 * flex + .10 * sit + .10 * crouch - .16 * air;
    const chest = this.joint("chest"), pelvis = this.joint("pelvis"), sway = go * (1 - run) * sin(phase);
    // It leans off a foot that lifts, and into a bend at speed.
    const [fl, fr, hl, hr] = gait.feet.map(foot => foot.lift * ground), lean = clamp(.011 * gait.speed * gait.turn, -.17, .17) * ground;
    chest.position.set(.16 * (fl - fr), height - .10 * max(fl, fr), spine.z);
    pelvis.position.set(.16 * (hl - hr), height - .08 * max(hl, hr), at.pelvis.z);
    // The shake starts at the ears and runs down the back. A happy tail wags the dog.
    const roll = (lag: number) => .42 * shake * sin(age * 34 - lag), wiggle = joy * .11 * sin(this.beat + .5);
    chest.rotation.set(pitch + chestBend, .045 * sway + bend + .24 * chase - wiggle * .5, .8 * (fr - fl) + lean + roll(.9) + .16 * scratch + .22 * bliss.tip + .03 * petted * sin(time * 1.3));
    pelvis.rotation.set(pitch + pelvisBend, -.045 * sway - bend - .24 * chase + wiggle, .8 * (hr - hl) + .8 * lean + roll(1.9) + .10 * scratch);

    // Hardly ever still. It is quick and wide with joy, short and stiff at a
    // threat, low when it frets, and thumps the ground when it lies down.
    const cheer = clamp(.45 + .55 * joy + .5 * bow + .3 * beg + .2 * still, 0, 1);
    const wag = (.30 + .42 * cheer) * ground * (1 - .55 * alert) * (1 - .8 * sad) * (1 - .45 * lie) * (1 - .5 * run);
    this.beat += clamp(time - this.clock, 0, .1) * lerp(lerp(19, 29, cheer), 11, max(sad, .6 * lie));
    this.clock = time;
    const { beat } = this;
    // The whole hind end goes with it.
    pelvis.rotation.y += .16 * wag * still * (1 - sit) * sin(beat + .5);

    footings.forEach(({ rear, side, x: restX, z: restZ }, i) => {
      const foot = gait.feet[i];
      // How far it stands ahead of where it would rest, and out to the side.
      let ahead = (restZ - foot.z) * ground + run * (rear ? .02 : .025), { lift, tip } = foot;
      const aside = (foot.x - restX) * ground * (1 - (rear ? scratch : beg)), yaw = foot.yaw * ground * (1 - lie);
      if (rear) {
        ahead += .115 * sit + .035 * crouch; tip -= 1.22 * sit;
        lift = lerp(lift, -.004 + .02 * sin(leap * PI), air); ahead = lerp(ahead, -.175, air); tip = lerp(tip, 1.45, air);
      } else {
        ahead += .010 * sit + .03 * crouch;
        const fall = smoothstep(leap, .55, 1);
        ahead = lerp(ahead, .125, air); lift = lerp(lift, lerp(.125, -.01, fall), air); tip = lerp(tip, lerp(.75, -.15, fall), air);
      }
      if (rear) {
        ahead += .085 * lie + .065 * beg; tip = lerp(tip, -1.25, lie);
        // Scratched in the right place, a hind leg can't keep still.
        if (side * bliss.tip < 0 && !scratch) lift += .030 * bliss.thump * sit * max(0, sin(time * 34));
        // The right hind foot goes at the ear.
        if (side > 0 && scratch) {
          const busy = scratch * smoothstep(age, .1, .3) * (1 - smoothstep(age, 1.45, 1.65));
          ahead = lerp(ahead, .285, busy); lift = lerp(lift, .165 + .030 * sin(age * 52), busy); tip = lerp(tip, -.5, busy);
        }
      } else {
        ahead += .115 * lie + .085 * bow; lift = lerp(lift, .003, lie); tip = lerp(tip, 0, max(lie, bow));
        // Paws up, and a little wave.
        ahead = lerp(ahead, .062, beg); lift = lerp(lift, .315 + .020 * sin(age * 11 + side), beg); tip = lerp(tip, 1.05, beg);
      }
      if (rear) this.stand(hind, ["thigh", "shin", "hock"], side, pelvis, restX + aside, restZ - ahead, yaw, lift, tip);
      else this.stand(front, ["upper", "fore", "paw"], side, chest, restX + aside, restZ - ahead, yaw, lift, tip);
      // The toes stay flat while the heel comes up, and trail in the air.
      if (rear) this.joint(side < 0 ? "toesL" : "toesR").rotation.x = foot.down || !go ? tip * ground : tip * .35 * ground;
    });

    const over = pitch + chestBend, neck = this.joint("neck"), head = this.joint("head"), look = still * (1 - crouch) * ground;
    // It looks about, cocks its head now and then, and looks up at its fighter.
    const glance = look * (1 - petted) * (.34 * sin(time * .37) + .16 * sin(time * .83 + 1)), cocked = look * (1 - petted) * .30 * (smoothstep(sin(time * .47), .55, .8) - smoothstep(sin(time * .39 + 2), .7, .9));
    const side = look * gaze * (1 - lie * .5) * (1 - howl) * (1 - scratch) * (1 - sniff);
    // Nose to the ground, or to the sky.
    const nod = .05 * sin(age * 38) * sniff;
    neck.rotation.set(-.95 * sniff - .11 * drink + .55 * howl + .22 * yawn - .34 * sad * (1 - howl) - .24 * alert - .42 * lie - .10 * tilt + .20 * bow -.62 * over - .46 * run * ground - .20 * crouch - .34 * air + go * .035 * sin(2 * phase), .45 * (glance * .4 * (1 - alert) + side) + .9 * bend + .5 * chase - .30 * scratch, roll(.3) * .6);
    head.rotation.set(-.10 * sniff + nod + .50 * howl + .30 * yawn - .22 * sad * (1 - howl) + .20 * alert + .30 * lie + .16 * tilt + .16 * bow + .22 * beg - .38 * over + .40 * run * ground + .24 * crouch + .30 * air + .06 * look + bliss.nod + petted * (.08 + .05 * sin(time * 5.6)) - go * .03 * sin(2 * phase + .5), .45 * (glance * .4 * (1 - alert) + side) + .8 * bend + .6 * chase, cocked * (1 - lie) + roll(0) * 1.5 + bliss.tip + petted * .06 * sin(time * 1.3) + .48 * tilt * smoothstep(sin(age * 3.4 + .4), -.1, .3) - .42 * scratch);
    // The jaws open on the way up, and shut on whoever it went for. At rest it
    // pants for a while after a run.
    const gape = leap < 0 ? 0 : smoothstep(leap, .10, .34) * (1 - smoothstep(leap, .50, .56)), pant = look * smoothstep(sin(time * .29 + .4), .1, .5);
    this.joint("jaw").rotation.x = -.62 * gape - .10 * run * ground - max(.35 * pant, mood.pant) * ground * (1 - alert) * (.15 + .06 * sin(time * 17.5)) - .80 * yawn - (.30 + .03 * sin(age * 40)) * howl * smoothstep(age, .2, .45) * (1 - smoothstep(age, 2.1, 2.4))
      - .16 * hop - .035 * alert * (1 + sin(time * 41));

    const headPitch = over + neck.rotation.x + head.rotation.x;
    for (const side of [-1, 1]) {
      const letter = side < 0 ? "L" : "R", flap = run * ground * (.40 + .36 * sin(phase + .5)) + .95 * air + (1 - run) * go * .10 * (1 + sin(2 * phase));
      this.joint(`ear${letter}`).rotation.set(-.8 * headPitch - .62 * flap + .14 * alert - .30 * sad - .25 * yawn, 0, side * (.62 * flap + 1.15 * shake * max(0, sin(age * 34 * side)) + .10 * alert - .06 * sad) - .75 * cocked - .4 * tilt);
      this.joint(`earTip${letter}`).rotation.set(-.45 * flap - .10 * run * sin(phase - .4), 0, side * (.30 * run * sin(phase - .5) + .16 * air + .8 * shake * sin(age * 34 * side - .8)));
    }
    this.joint("tail").rotation.set(-.34 + .30 * sit - .22 * alert - .35 * bow + .95 * sad * (1 - .6 * sit) + .30 * lie - .7 * (pitch + pelvisBend) + .22 * run, wag * sin(beat), 0);
    this.joint("tail2").rotation.set(-.14 * (1 - sit), .80 * wag * sin(beat - .7), 0);
    this.joint("tail3").rotation.set(-.16, .90 * wag * sin(beat - 1.5), 0);
    this.settle();
  }
  // How far the tail has wagged.
  private beat = 0;
  private clock = 0;
  // Hand the skeleton to the skin.
  private settle() {
    this.root.updateMatrixWorld(true);
    this.undo.copy(this.rig.matrixWorld).invert();
    this.joints.forEach((joint, i) => this.pose4[i].multiplyMatrices(this.undo, joint.matrixWorld).multiply(this.toRest[i]));
  }
}
