import * as T from "three";
import { capeLine } from "./capeCut";
import { CapeHang } from "./capeHang";
import { braid } from "./panedSleeve";
import { breastAt } from "./cuirassierCut";
import type { Figure } from "./figures";
import { coarser, Surface } from "./heroSurface";
import { enemyAtlas } from "./enemyAtlases";
import { moonCrest, sunCrest } from "./capeCrests";
import { cloudPair, type Splat } from "./splats";

// A cavalryman's cape for one shoulder, after docs/reference/riding-cape-*.png.
// Black velvet over crimson satin hangs from the left shoulder, from beside the
// spine round to the breast. A gold knot fastens it there, and a twisted cord
// holds it from under the other arm.
const { lerp, smoothstep, clamp } = T.MathUtils;
const vector = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
const tau = Math.PI * 2;

// ---- The cape
// As it is sewn: folds open from the shoulder down. `lift` goes outward.
function capeFace(s: number, t: number, lift = 0) {
  const p = capeLine(s, t), e = .004;
  const across = capeLine(s + e, t).sub(capeLine(s - e, t)), along = capeLine(s, t + e).sub(capeLine(s, t - e));
  const out = across.cross(along).normalize();
  return p.addScaledVector(out, .035 * open(s, t) * ridge(s, t) + lift);
}
const open = (s: number, t: number) => smoothstep(t, .13, 1) * (1 - .72 * smoothstep(s, .66, .86));
// From -1 in the hollow of a fold to 1 along its back.
function ridge(s: number, t: number) {
  const phase = tau * (5.6 * s + .10 * Math.sin(3.1 * t + 4 * s)) + .5;
  return .72 * Math.cos(phase) + .28 * Math.cos(2 * phase + .8 + 2 * t);
}
const wide = (t: number) => capeLine(.03, t).distanceTo(capeLine(0, t)) / .03;

const velvet = { m: 0, rough: .97 }, satin = { m: 0, rough: .34 };
const hollow = new T.Color(0x070605), back = new T.Color(0x2b2624), ink = new T.Color();
// The pile takes the light on the back of a fold and swallows it in the hollow.
const pile = (s: number, t: number) => ink.lerpColors(hollow, back, .45 + .52 * Math.sqrt(open(s, t)) * ridge(s, t)).getHex();
const jet = 0x151210, crimson = 0x8f0f20, gold = 0x9c6d22, paleGold = 0xc99640, shade = 0x4a3010;
// A plaited band: two pale strands cross over a darker ground.
const plait = (along: number, across: number) => {
  const a = (along + across * .5) % 1, b = (along - across * .5 + 1) % 1;
  return Math.min(Math.abs(a - .5), Math.abs(b - .5)) < .17 ? paleGold : Math.abs(across - .5) > .42 ? shade : gold;
};

// Every sample remembers which part of the cloth it is sewn to.
const onCloth = (s: Surface) => (at: (u: number, v: number) => [number, number, number, number?], nu: number, nv: number,
  color: (u: number, v: number) => number, finish: { m: number; rough: number }, thickness = .0016) => {
  const first = s.items.length, charts: [number, number, number][] = [];
  s.sheet((u, v) => {
    const [a, t, lift, rise = 0] = at(u, v), p = capeFace(a, t, lift);
    p.y += rise;
    return p;
  }, nu, nv, (u, v) => {
    const [a, t] = at(u, v);
    charts.push([clamp(a, 0, 1), clamp(t, 0, 1), 0]);
    return color(u, v);
  }, finish, thickness);
  charts.forEach((chart, i) => { s.items[first + i].rewardChart = chart; });
};

function cape(): Splat[] {
  const s = new Surface(), lay = onCloth(s);
  lay((u, v) => [.985 * u, v, .003], 96, 64, pile, velvet, .0014);
  const dim = new T.Color(), red = (gain: number) => dim.set(crimson).multiplyScalar(gain).getHex();
  // The lining, in the shade of the cape.
  lay((u, v) => [u, .02 + .975 * v, -.011], 88, 50, (u, v) => red(.62 - .26 * open(u, v) * ridge(u, v)), satin);
  // The front edge turns back on itself and shows the lining all the way down.
  const turned = (t: number) => .035 + .30 * smoothstep(t, .03, .50);
  // It starts inside the cape and comes round the edge.
  lay((x, v) => {
    const t = .012 + .985 * v, u = lerp(-.16, 1, x), over = Math.max(0, u);
    const soft = .0045 * Math.sin(26 * over + 5 * t + 3 * Math.sin(4 * t)) * smoothstep(t, .1, .4) * Math.sin(Math.PI * over);
    return [1 - turned(t) * Math.abs(u), t, u < 0 ? lerp(.004, -.013, Math.sqrt(-u / .16)) : .004 + .017 * Math.sin(Math.PI * over ** .8) + soft];
  }, 46, 70, (x, v) => red(.95 + .16 * Math.sin(17 * x + 6 * v) - .35 * smoothstep(x, .88, 1)), satin);
  // Braid down the back edge and along the hem.
  const width = .013;
  lay((u, v) => [(width / wide(v)) * u - .002, v, .0075], 5, 190, (u, v) => plait(v * 78, u), braid, .0012);
  lay((u, v) => [u * .985, .988 + .012 * v, .0075], 170, 4, (u, v) => plait(u * 62, v), braid, .0012);
  // A broad collar falls over the shoulder, to a point beside the spine and to
  // another in front. It stands a little off the cape beneath it.
  const fall = (a: number) => .150 + .085 * (1 - smoothstep(a, 0, .26)) + .030 * smoothstep(a, .70, .97);
  const collar = (a: number, v: number, lift = 0): [number, number, number, number] =>
    [a, fall(a) * v, .012 + .012 * v + lift, .013 * Math.sin(Math.PI * Math.min(1, v * 2.4)) * (1 - v)];
  lay((u, v) => collar(u, v), 54, 17, () => jet, velvet, .002);
  lay((u, v) => collar(u, v, -.006), 40, 10, () => 0x0b0908, velvet, .002);
  // The braid follows its three free edges.
  lay((u, v) => collar(u, .925 + .075 * v, .0045), 120, 4, (u, v) => plait(u * 40, v), braid, .0012);
  lay((u, v) => collar((width / wide(fall(0) * v)) * u - .003, v, .0045), 5, 40, (u, v) => plait(v * 16, u), braid, .0012);
  lay((u, v) => collar(1.003 - (width / wide(fall(1) * v)) * u, v, .0045), 5, 28, (u, v) => plait(v * 11, u), braid, .0012);
  return s.items;
}

// ---- The cord, the knot and the tassels
const cord = { m: 0, rough: .97 };
type Path = (t: number) => T.Vector3;
// Black and gold strands laid round each other.
function twist(s: Surface, path: Path, radius: number, length: number, taper = 0) {
  const turns = length / (radius * 5.2), from = vector(0, 0, 1);
  const face = (u: number, v: number) => {
    const p = path(u), along = path(Math.min(1, u + .004)).sub(path(Math.max(0, u - .004))).normalize();
    const x = from.clone().cross(along).normalize(), y = along.clone().cross(x), a = tau * v;
    const strand = Math.abs(Math.cos(1.5 * a - Math.PI * 3 * turns * u)), r = radius * (.80 + .27 * strand) * (1 - taper * u);
    return p.addScaledVector(x, r * Math.cos(a)).addScaledVector(y, r * Math.sin(a));
  };
  const pattern = (u: number, v: number) => Math.floor(((1.5 * v * 2 - 3 * turns * u + .5) % 3 + 3) % 3);
  const golden = (u: number, v: number) => pattern(u, v) === 1;
  // Split by strand, since gold and black silk shine differently.
  const count = s.items.length, marks: boolean[] = [];
  s.sheet(face, Math.round(length / .0034), 12, (u, v) => { const on = golden(u, v); marks.push(on); return on ? gold : 0x17120d; }, cord, .001);
  marks.forEach((on, i) => { if (on) Object.assign(s.items[count + i], braid); });
}
export const capeKnot = vector(-.080, .392, -.226);
const smooth = (points: readonly T.Vector3[]): Path => { const curve = new T.CatmullRomCurve3([...points]); return t => curve.getPointAt(clamp(t, 0, 1)); };
function fastening(): Splat[] {
  const s = new Surface(), on = (x: number, y: number, off = .013) => vector(x, y, breastAt(x, y) - off);
  // Across the breast and beneath the lobe of the other pauldron, to a ring on the side of the cuirass.
  const across = smooth([capeKnot.clone().add(vector(.008, -.004, .006)), on(-.030, .349), on(.030, .297), on(.085, .243), on(.135, .195, .014), on(.180, .162, .015), vector(.224, .142, -.075), vector(.231, .136, -.030)]);
  twist(s, across, .0092, .46);
  // A rosette: a boss, with coils of the cord laid round it.
  s.sheet((u, v) => {
    const a = tau * u, r = .021 * Math.sin(Math.PI * .5 * v);
    return capeKnot.clone().add(vector(r * Math.cos(a), r * Math.sin(a), -.013 * Math.cos(Math.PI * .5 * v)));
  }, 20, 7, (u, v) => (u * 10 + v * 2) % 1 < .3 ? shade : gold, braid);
  for (const [r, z] of [[.0215, -.003], [.013, -.0115]]) {
    const beads = Math.round(r * 1150);
    for (let i = 0; i < beads; i++) s.stud(capeKnot.clone().add(vector(r * Math.cos(tau * i / beads), r * Math.sin(tau * i / beads), z)), .0036, i % 2 ? gold : paleGold, braid);
  }
  s.stud(capeKnot.clone().add(vector(0, 0, -.015)), .0055, paleGold, braid);
  s.sheet((u, v) => vector(.231 + .003 * Math.cos(tau * v), .136, -.030).add(vector(0, (.011 + .003 * Math.sin(tau * v)) * Math.cos(tau * u), (.011 + .003 * Math.sin(tau * v)) * Math.sin(tau * u))), 20, 6, 0x9c825b, { m: .7, rough: .37 });
  return s.items;
}
// Hangs from the origin, straight down.
function tassel(length: number): Splat[] {
  const s = new Surface();
  twist(s, t => vector(0, -length * t, -.004 * Math.sin(Math.PI * t)), .0050, length);
  const top = -length, ring = (y: number, r: number): [number, number, number] => [top - y, r, r];
  // The head, bound under its cap, and a skirt of bullion.
  s.loft([ring(-.005, .004), ring(.001, .0105), ring(.010, .0128), ring(.019, .0112), ring(.023, .0095)], (u, v) => (u * 8 + v) % 1 < .35 ? shade : gold, braid, 18, 9, 1);
  for (const y of [.021, .025]) s.loft([ring(y - .0016, .0108), ring(y, .0122), ring(y + .0016, .0108)], paleGold, braid, 18, 3, 1);
  const strands = 22;
  for (const inner of [0, 1]) for (let i = 0; i < strands; i++) {
    const a = tau * (i + inner * .5) / strands, end = .080 + .003 * Math.sin(i * 5.1), path = (t: number) => {
      const r = lerp(.0092, .0172 - .003 * inner, smoothstep(t, 0, .8)) - .001 * inner;
      return vector(r * Math.cos(a), top - lerp(.026, end, t), r * Math.sin(a));
    };
    s.seam(Array.from({ length: 9 }, (_, k) => path(k / 8).toArray()), .0017, inner ? shade : i % 3 ? gold : paleGold, braid);
  }
  return s.items;
}

// What can be embroidered on the back of it.
export type Crest = "sun" | "moon";
const crest = (kind: Crest) => (): Splat[] => {
  const s = new Surface();
  (kind === "sun" ? sunCrest : moonCrest)(onCloth(s));
  return s.items;
};

const cuts = new Map<string, T.Mesh>();
function cut(name: string, samples: () => Splat[]) {
  let shape = cuts.get(name);
  if (!shape) cuts.set(name, shape = cloudPair(samples(), coarser(.6, samples)));
  const mesh = shape.clone(), source = shape.material as T.ShaderMaterial, material = source.clone();
  Object.assign(material.defines, { RIDING_OUTFIT: 1, BAKED_FIGHTER: 1 });
  material.uniforms = { ...source.uniforms, ridingAtlas: enemyAtlas("./tailor-materials.webp") };
  mesh.traverse(part => { if (part instanceof T.Mesh) { part.material = material; part.frustumCulled = false; } });
  mesh.name = name;
  return mesh;
}

// A tassel swings about the knot. The breast slopes, so it can't hang any
// farther in than it does at rest.
class Tassel {
  readonly mesh: T.Mesh;
  private readonly tip = new T.Vector3();
  private readonly last = new T.Vector3();
  private readonly pivot = new T.Vector3();
  private readonly local = new T.Vector3();
  private readonly turn = new T.Quaternion();
  private readonly down = vector(0, -1, 0);
  private clock = NaN;
  constructor(private readonly length: number, x: number, private readonly lean: number) {
    this.mesh = cut("Tassel " + length, () => tassel(length));
    this.mesh.position.copy(capeKnot).add(vector(x, -.012, -.008));
  }
  update(time: number) {
    const { mesh, tip, last, pivot, local, turn } = this, chest = mesh.parent!, reach = this.length + .05;
    chest.updateWorldMatrix(true, false);
    pivot.copy(mesh.position).applyMatrix4(chest.matrixWorld);
    chest.getWorldQuaternion(turn);
    const dt = time - this.clock;
    this.clock = time;
    if (!(dt >= 0 && dt < .2) || pivot.distanceToSquared(tip) > 1) last.copy(tip.copy(pivot).add(local.set(0, -reach, 0)));
    else for (let left = dt, step = 1 / 120; left > 1e-6; left -= step) {
      const h = Math.min(step, left);
      local.subVectors(tip, last).multiplyScalar(.965);
      last.copy(tip);
      tip.add(local);
      tip.y -= 9.81 * h * h;
      tip.sub(pivot).setLength(reach).add(pivot);
    }
    local.subVectors(tip, pivot).applyQuaternion(turn.invert()).normalize();
    const slope = this.lean * Math.max(0, -local.y);
    if (local.z > -slope || local.y > .3) {
      local.z = Math.min(local.z, -slope);
      local.y = Math.min(local.y, .3);
      local.normalize();
      tip.copy(local).multiplyScalar(reach).applyQuaternion(turn.invert()).add(pivot);
    }
    mesh.quaternion.setFromUnitVectors(this.down, local);
  }
}

// Takes the place of the cloak on its bone, so that whatever stains or wounds
// that bone, or casts its shadow, finds the cape there.
export class RidingCape {
  readonly mesh = cut("Riding cape", cape);
  readonly trimmings: readonly T.Mesh[];
  readonly hang: CapeHang;
  private readonly tassels = [new Tassel(.105, -.004, .34), new Tassel(.086, -.026, .30)];
  constructor(figure: Figure) {
    const joint = (name: string) => figure.root.getObjectByName(name)!;
    this.hang = new CapeHang(joint("cape"), joint("arm-left"), joint("forearm-left"), joint("hip"), joint("head"),
      ["left", "right"].map(side => [joint("thigh-" + side), joint("shin-" + side)] as const));
    const material = this.mesh.material as T.ShaderMaterial;
    material.defines.CAPE_CLOTH = material.defines.CHARTED_CLOTH = 1;
    material.uniforms.capeBones = { value: this.hang.bones };
    this.trimmings = [cut("Cape cord", fastening), ...this.tassels.map(t => t.mesh)];
    joint("spine").add(...this.trimmings);
  }
  // The crest goes wherever the cape does, and is stained and lit along with it.
  private crest?: T.Mesh;
  embroider(kind: Crest | undefined) {
    if (kind && !this.crest) {
      this.mesh.add(this.crest = cut(`Cape ${kind}`, crest(kind)));
      this.crest.traverse(part => { if (part instanceof T.Mesh) part.material = this.mesh.material; });
    }
    if (this.crest) this.crest.visible = !!kind;
  }
  show(on: boolean) { for (const part of this.trimmings) part.visible = on; }
  update(time: number) { for (const tassel of this.tassels) tassel.update(time); }
}
