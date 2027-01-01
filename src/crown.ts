import { galeAt } from "./gale";
import * as T from "three";
import { browShader } from "./brow";
import { cloudShader, cloudUniforms } from "./cloudLight";
import { dayNight, daylightShader } from "./dayNight";
import { fairyLight, fairyLightShader } from "./fairyLight";
import { gustShader } from "./meadowRender";
import { fallGust, fallGusts, leafFallAge, seasonShader, winter, yearShader, yearUniforms } from "./season";
import type { Splat } from "./splats";

// The crowns of the oaks. Each bough ends in a rounded cloud of foliage, and
// each cloud is made of sprigs: a few solid leaves around the end of a twig.
//
//   bough ──► clump ──► sprigs, close to its skin ──► four leaves each
//
// Nothing here is cut out or blended, so a leaf that is hidden costs no
// shading. Light is worked out at the corners of a leaf.

type Rand = () => number;
interface Clump { at: T.Vector3; size: T.Vector3; tone: number }
interface Sprig { at: T.Vector3; turn: T.Quaternion; size: number; normal: T.Vector3; tone: number }
interface Tools {
  rand: Rand; wood: Splat[]; shadow: Splat[]; scaffolds: readonly T.Curve<T.Vector3>[];
  limb(points: T.Vector3[], base: number, tip: number): T.Curve<T.Vector3>;
  stick(a: T.Vector3, b: T.Vector3, radius: number): Splat;
}
const tau = Math.PI * 2, golden = 2.39996323, up = new T.Vector3(0, 1, 0);
const { clamp, lerp, smoothstep } = T.MathUtils;

// ---- Growth
// Clumps are set out over a broad dome first. Then a bough grows to each of
// them, from the part of the stem that it would have sprung from.
export function growCrown({ rand, wood, shadow, scaffolds, limb, stick }: Tools): Sprig[] {
  const between = (lo: number, hi: number) => lo + (hi - lo) * rand();
  const heart = new T.Vector3(between(.05, .35), between(4.15, 4.4), between(-.2, .2));
  const phase = rand() * tau, lean = between(.10, .24), clumps: Clump[] = [], places = 23;
  const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
  for (let i = 0; i < places; i++) {
    const y = 1 - 1.40 * (i + .5) / places, a = phase + i * golden, r = Math.sqrt(1 - y * y);
    // No oak is round. One side reaches farther, and the low boughs are ragged.
    const wide = 2.86 * (1 + lean * Math.sin(a - phase) + .10 * Math.sin(3 * a)) * between(.86, 1.10);
    const at = v(Math.cos(a) * r * wide, y * 1.80 + between(-.26, .26), Math.sin(a) * r * wide).add(heart);
    const size = between(.62, .98) * (y < -.12 ? .84 : 1);
    clumps.push({ at, size: v(size * between(.95, 1.15), size * between(.56, .70), size * between(.95, 1.15)), tone: rand() });
  }
  // A few in the middle, so that no sky shows through from above.
  for (let i = 0; i < 5; i++) {
    const a = phase + i * tau / 5, size = between(.72, .92);
    clumps.push({ at: v(Math.cos(a) * 1.05, between(.35, .85), Math.sin(a) * 1.05).add(heart), size: v(size, size * .72, size), tone: rand() });
  }

  const inside = v(0, 0, 0), sprigs: Sprig[] = [], from = v(0, 0, 0), basis = new T.Matrix4();
  clumps.forEach((clump, c) => {
    const foot = clump.at.clone(); foot.y -= clump.size.y * .45;
    let best = Infinity, start = v(0, 0, 0);
    for (const [k, stem] of scaffolds.entries()) for (let t = k ? .25 : .36; t < .97; t += .03) {
      stem.getPointAt(t, from);
      const across = Math.hypot(foot.x - from.x, foot.z - from.z), rise = foot.y - from.y;
      // It likes to rise at a slant, and never hangs far below where it began.
      const cost = across + .7 * Math.abs(rise - .55 * across) + (rise < -.2 ? 2 : 0);
      if (cost < best) { best = cost; start = from.clone(); }
    }
    const span = foot.clone().sub(start), length = span.length(), side = v(-span.z, 0, span.x).normalize(), crook = between(-.17, .17) * length;
    const bough = limb([start,
      start.clone().addScaledVector(span, .28).addScaledVector(side, crook).add(v(0, -.07 * length, 0)),
      start.clone().addScaledVector(span, .62).addScaledVector(side, -.55 * crook).add(v(0, .05 * length, 0)),
      foot], clamp(.026 + .030 * length, .042, .112), .014);

    // Twigs fan out to the skin of the clump, and fork once.
    const twigs = 8;
    for (let i = 0; i < twigs; i++) {
      const a = c + i * golden, y = lerp(.95, -.25, (i + rand()) / twigs), r = Math.sqrt(1 - y * y);
      const end = v(Math.cos(a) * r, y, Math.sin(a) * r).multiply(clump.size).multiplyScalar(between(.82, 1)).add(clump.at);
      const root = bough.getPointAt(between(.60, .99)), way = end.clone().sub(root), bend = root.clone().addScaledVector(way, .5).add(v(between(-.1, .1), -.10 * way.length(), between(-.1, .1)));
      limb([root, bend, end], .020, .006);
      for (let k = 0; k < 4; k++) {
        const at = new T.QuadraticBezierCurve3(root, bend, end).getPoint(.40 + .17 * k), b = a + (k % 2 ? 1 : -1) * between(.5, 1.2);
        const tip = at.clone().add(v(Math.cos(b) * .30, between(.04, .24), Math.sin(b) * .30).multiplyScalar(between(.7, 1.25)));
        wood.push(stick(at, tip, .0062));
      }
    }

    // Leaves live where the light is: on the skin, thickest on top.
    const many = Math.round(188 * clump.size.x * clump.size.z / .72), wave = [rand() * tau, rand() * tau, rand() * tau];
    for (let i = 0; i < many; i++) {
      const y = 1 - 1.52 * (i + rand()) / many, a = i * golden + between(-.2, .2), r = Math.sqrt(Math.max(0, 1 - y * y));
      const d = v(Math.cos(a) * r, y, Math.sin(a) * r);
      const lump = 1 + .11 * Math.sin(3.4 * d.x + wave[0]) * Math.sin(3.9 * d.z + wave[1]) + .08 * Math.sin(7 * d.x + 5 * d.y + wave[2]);
      const stray = rand() < .10 ? between(1.05, 1.24) : 1;
      const at = d.clone().multiply(clump.size).multiplyScalar(stray * lump * (.70 + .33 * Math.sqrt(rand()))).add(clump.at);
      // Nobody would see it inside its neighbour, and it would get no light.
      if (clumps.some(other => other !== clump && inside.copy(at).sub(other.at).divide(other.size).lengthSq() < .42)) continue;
      const normal = d.clone().divide(clump.size).normalize();
      const axis = normal.clone().addScaledVector(up, y > 0 ? .25 : -.15).add(v(between(-.5, .5), between(-.4, .4), between(-.5, .5))).normalize();
      const x = v(Math.cos(i * 1.7), 0, Math.sin(i * 1.7)); x.addScaledVector(axis, -x.dot(axis)).normalize();
      const turn = new T.Quaternion().setFromRotationMatrix(basis.makeBasis(x, axis, x.clone().cross(axis)));
      sprigs.push({ at, turn, size: between(.150, .222), normal, tone: clump.tone });
    }
    // The shadow needs only the lumps, with gaps for the sun to come through.
    for (let i = 0; i < 38; i++) {
      const y = 1 - 1.5 * (i + .5) / 38, a = i * golden + c, r = Math.sqrt(1 - y * y);
      const at = v(Math.cos(a) * r, y, Math.sin(a) * r).multiply(clump.size).multiplyScalar(between(.55, 1.04)).add(clump.at);
      shadow.push({ p: at.toArray(), s: [between(.06, .17), between(.05, .12), between(.06, .17)], c: 0x726358, rough: .5,
        q: new T.Quaternion().setFromAxisAngle(up, rand() * tau) });
    }
  });
  // Any first part of the list is a thinner version of the whole crown.
  for (let i = sprigs.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [sprigs[i], sprigs[j]] = [sprigs[j], sprigs[i]]; }
  return sprigs;
}

// ---- Light inside the crown
// How much foliage and wood stands in every cell of the crown. A ray through it
// tells how much of the sun or of the sky reaches a place.
const cell = .20;
export class Thicket {
  private readonly low = new T.Vector3(Infinity, Infinity, Infinity);
  private readonly count: [number, number, number];
  private readonly grid: Float32Array;
  // `at` holds the place and the size of every sprig.
  constructor(at: ArrayLike<number>, wood: T.BufferGeometry) {
    const high = new T.Vector3(-Infinity, -Infinity, -Infinity), p = new T.Vector3();
    for (let i = 0; i < at.length; i += 4) { p.fromArray(at, i); this.low.min(p); high.max(p); }
    this.low.y = Math.min(this.low.y, 1);
    this.low.subScalar(2 * cell); high.addScalar(3 * cell);
    this.count = high.sub(this.low).toArray().map(n => Math.ceil(n / cell)) as [number, number, number];
    this.grid = new Float32Array(this.count[0] * this.count[1] * this.count[2]);
    for (let i = 0; i < at.length; i += 4) this.add(p.fromArray(at, i), .62 * at[i + 3] ** 2 / (cell * cell));
    const center = wood.getAttribute("center"), radii = wood.getAttribute("radii");
    for (let i = 0; i < center.count; i++) {
      const [, b, c] = [radii.getX(i), radii.getY(i), radii.getZ(i)].sort((a, b) => a - b);
      this.add(p.fromBufferAttribute(center, i), Math.min(.8, .9 * b * c / (cell * cell)));
    }
  }
  private add(p: T.Vector3, much: number) {
    const [nx, ny, nz] = this.count, x = (p.x - this.low.x) / cell - .5, y = (p.y - this.low.y) / cell - .5, z = (p.z - this.low.z) / cell - .5;
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
    if (i < 0 || j < 0 || k < 0 || i + 1 >= nx || j + 1 >= ny || k + 1 >= nz) return;
    for (let c = 0; c < 8; c++) {
      const a = c & 1, b = c >> 1 & 1, d = c >> 2;
      this.grid[i + a + nx * (j + b + ny * (k + d))] += much * (a ? x - i : 1 - x + i) * (b ? y - j : 1 - y + j) * (d ? z - k : 1 - z + k);
    }
  }
  private at(x: number, y: number, z: number) {
    const [nx, ny, nz] = this.count, i = (x - this.low.x) / cell | 0, j = (y - this.low.y) / cell | 0, k = (z - this.low.z) / cell | 0;
    return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? 0 : this.grid[i + nx * (j + ny * k)];
  }
  // How much light comes from there, from 0 to 1.
  seen(p: T.Vector3, d: T.Vector3, first = 1.1) {
    const [nx, ny, nz] = this.count, { low } = this;
    let thick = 0;
    for (let s = first * cell; thick < 5; s += cell) {
      const x = p.x + d.x * s, y = p.y + d.y * s, z = p.z + d.z * s;
      if (x < low.x || y < low.y || z < low.z || x > low.x + nx * cell || y > low.y + ny * cell || z > low.z + nz * cell) break;
      thick += this.at(x, y, z);
    }
    return Math.exp(-thick);
  }
  // Which way the foliage thins out.
  outward(p: T.Vector3, to: T.Vector3) {
    to.set(0, 0, 0);
    for (const h of [.3, .6]) {
      to.x += this.at(p.x - h, p.y, p.z) - this.at(p.x + h, p.y, p.z);
      to.y += this.at(p.x, p.y - h, p.z) - this.at(p.x, p.y + h, p.z);
      to.z += this.at(p.x, p.y, p.z - h) - this.at(p.x, p.y, p.z + h);
    }
    return to.lengthSq() > 1e-6 ? to.normalize() : to;
  }
  // The same light for the wood: the way it comes from in three numbers, and how
  // much in the fourth.
  transfer(wood: T.BufferGeometry) {
    const center = wood.getAttribute("center"), out = new Uint8Array(4 * center.count), known = new Map<number, readonly number[]>(), p = new T.Vector3();
    const rays = sphere(32);
    for (let i = 0; i < center.count; i++) {
      p.fromBufferAttribute(center, i);
      const id = Math.round(p.x / cell) + 100 + 200 * (Math.round(p.y / cell) + 100 + 200 * (Math.round(p.z / cell) + 100));
      let told = known.get(id);
      if (!told) {
        const sum = [0, 0, 0, 0];
        for (const ray of rays) {
          const light = this.seen(p, ray, 1.6) / rays.length;
          sum[0] += 3 * ray.x * light; sum[1] += 3 * ray.y * light; sum[2] += 3 * ray.z * light; sum[3] += light;
        }
        known.set(id, told = [...sum.slice(0, 3).map(n => (7 + 7 * n) / 15), sum[3]].map(n => Math.round(255 * clamp(n, 0, 1))));
      }
      out.set(told, 4 * i);
    }
    return new T.InstancedBufferAttribute(out, 4);
  }
}
const sphere = (many: number, lowest = -1) => Array.from({ length: many }, (_, i) => {
  const y = 1 - (1 - lowest) * (i + .5) / many, r = Math.sqrt(1 - y * y), a = i * golden;
  return new T.Vector3(r * Math.cos(a), y, r * Math.sin(a));
});

// ---- Shapes
// A leaf is widest near its tip, as an oak's is, and bows over. `across` is
// how far a corner is from the midrib, for light and flutter.
// Its edge goes in and out twice, which is enough to be taken for lobes.
type Outline = readonly (readonly [number, number])[];
const leafOutline: Outline = [[0, 0], [-.17, .27], [.17, .27], [-.105, .43], [.105, .43], [-.25, .66], [.25, .66], [-.13, .84], [.13, .84], [0, 1.06]];
const leafFaces = [0, 2, 1, 1, 2, 4, 1, 4, 3, 3, 4, 6, 3, 6, 5, 5, 6, 8, 5, 8, 7, 7, 8, 9];
// From where the game is seen a leaf covers ten pixels, and this will do.
const plainOutline: Outline = [[0, 0], [-.15, .32], [.15, .32], [-.225, .72], [.225, .72], [0, 1.05]];
const plainFaces = [0, 2, 1, 1, 2, 4, 1, 4, 3, 3, 4, 5];
const perSprig = 4, lobed = perSprig * leafFaces.length, plain = perSprig * plainFaces.length, lobedWithin = 11;
function sprigShape() {
  const position: number[] = [], normal: number[] = [], leaf: number[] = [], index: number[] = [];
  for (const [outline, faces] of [[leafOutline, leafFaces], [plainOutline, plainFaces]] as const) for (let k = 0; k < perSprig; k++) {
    const a = k * golden + .3, tilt = [1.02, .78, 1.12, .52][k], long = [1, .88, .92, 1.04][k], first = position.length / 3;
    const out = new T.Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt));
    const side = new T.Vector3(-Math.sin(a), 0, Math.cos(a)), face = side.clone().cross(out).normalize();
    if (face.y < 0) face.negate();
    for (const [x, y] of outline) {
      const p = out.clone().multiplyScalar(y * long).addScaledVector(side, x * long * 1.16).addScaledVector(face, .13 * y - .30 * y * y + .30 * Math.abs(x));
      position.push(...p.toArray());
      normal.push(...face.clone().addScaledVector(out, .55 * (y - .3)).normalize().toArray());
      leaf.push(x / .25, y, k);
    }
    index.push(...faces.map(i => first + i));
  }
  return { position: new T.Float32BufferAttribute(position, 3), normal: new T.Float32BufferAttribute(normal, 3), leaf: new T.Float32BufferAttribute(leaf, 3), index: new T.Uint16BufferAttribute(index, 1) };
}
export const oneLeaf = () => {
  const flat = leafOutline.map(([x, y]) => [x * 1.16, y - .5, .16 * Math.abs(x) - .22 * (y - .5) ** 2]);
  return { position: new T.Float32BufferAttribute(flat.flat(), 3), leaf: new T.Float32BufferAttribute(leafOutline.flatMap(([x, y]) => [x / .25, y, 0]), 3), index: new T.Uint16BufferAttribute(leafFaces, 1) };
};
export function instanced(shape: Record<string, T.BufferAttribute>) {
  const geometry = new T.InstancedBufferGeometry(), { index, ...rest } = shape;
  geometry.setIndex(index);
  for (const [name, attribute] of Object.entries(rest)) geometry.setAttribute(name, attribute);
  return geometry;
}

// The leaves of one kind of oak as they are kept in the pack, in whole bytes
// where that is enough. Bark gets its light in `transfer`.
export type Leafage = ReturnType<typeof leafage>;
export function leafage(sprigs: readonly Sprig[], wood: T.BufferGeometry) {
  const n = sprigs.length, at = new Float32Array(4 * n), turn = new Float32Array(4 * n), soft = new Uint8Array(4 * n), tone = new Uint8Array(4 * n);
  sprigs.forEach(({ at: p, size, turn: q }, i) => { at.set([p.x, p.y, p.z, size], 4 * i); turn.set(q.toArray(), 4 * i); });
  const thicket = new Thicket(at, wood), sky = sphere(20, .02), away = new T.Vector3(), heart = new T.Vector3(.2, 3.7, 0), out = new T.Vector3();
  let state = 5381;
  const rand = () => (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
  sprigs.forEach((sprig, i) => {
    const { at: p, normal } = sprig;
    // The clump, the crown around it and the whole tree each have a say in
    // which way this place faces.
    thicket.outward(p, away);
    out.copy(p).sub(heart).normalize();
    out.multiplyScalar(.34).addScaledVector(normal, 1).addScaledVector(away, .45).normalize();
    let open = 0;
    for (const ray of sky) open += thicket.seen(p, ray) * (.35 + ray.y);
    open /= sky.reduce((sum, ray) => sum + .35 + ray.y, 0);
    soft.set([.5 + .5 * out.x, .5 + .5 * out.y, .5 + .5 * out.z, clamp(open, 0, 1)].map(c => Math.round(255 * c)), 4 * i);
    tone.set([rand(), sprig.tone, smoothstep(p.y, 2.4, 6.2), rand()].map(c => Math.round(255 * c)), 4 * i);
  });
  const kept = (values: Float32Array | Uint8Array) => new T.InstancedBufferAttribute(values, 4);
  return { at: kept(at), turn: kept(turn), soft: kept(soft), tone: kept(tone), transfer: thicket.transfer(wood) };
}
// The same, ready to be drawn. `source` tells a falling leaf where it hung.
export type Foliage = ReturnType<typeof foliage>;
let shapes: ReturnType<typeof sprigShape> | undefined;
export function foliage({ at, turn, soft, tone }: Leafage, wood: T.BufferGeometry) {
  const n = at.count, geometry = instanced({ ...shapes ??= sprigShape(), at, turn, soft, tone });
  soft.normalized = tone.normalized = true;
  geometry.instanceCount = n;
  const box = new T.Box3(), p = new T.Vector3();
  const center = new Float32Array(3 * n), radii = new Float32Array(3 * n), pigment = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    box.expandByPoint(p.fromBufferAttribute(at, i));
    center.set(p.toArray(), 3 * i);
    radii.set([.05, .105, .005], 3 * i);
    pigment.set([tone.getX(i), tone.getY(i), tone.getZ(i)], 3 * i);
  }
  geometry.boundingSphere = box.expandByScalar(.6).getBoundingSphere(new T.Sphere());
  const source = new T.BufferGeometry().setAttribute("rotation", turn);
  for (const [name, array] of [["center", center], ["radii", radii], ["pigment", pigment]] as const) source.setAttribute(name, new T.InstancedBufferAttribute(array, 3));
  return { geometry, thicket: new Thicket(at.array, wood), source };
}

// ---- Color and light
export const leafShader = daylightShader + cloudShader + fairyLightShader + gustShader + seasonShader + yearShader + /* glsl */`
#include <fog_pars_vertex>
uniform float time;
uniform FairyLight companion;
varying vec3 shade;
varying vec2 blade;
float hash(float n) { return fract(sin(n)*43758.5453); }
vec3 turned(vec3 v, vec4 q) { return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
float treeOwn(vec2 p) { return fract(sin(dot(floor(p*4.),vec2(12.99,78.23)))*437.585); }
bool blossoms(vec2 p) { return treeOwn(p)<.34; }

// What a leaf is made of. X is its own shade, Y that of its clump, Z how high
// it hangs. No autumn leaf is red: that belongs to blood.
vec3 leafPigment(vec3 tone, float tree, vec2 year, bool petal) {
  float light=clamp(.52*tone.x+.33*tone.y+.22*tone.z-.05,0.,1.);
  vec3 young=mix(vec3(.050,.105,.022),vec3(.185,.255,.050),light);
  vec3 old=mix(vec3(.030,.085,.030),vec3(.110,.200,.052),light);
  vec3 leaf=mix(young,old,.25+.6*fract(tree*7.3));
  if(year.x>0.) {
    vec3 lime=mix(vec3(.080,.165,.026),vec3(.270,.370,.080),light);
    leaf=mix(leaf,petal ? moonlit(mix(vec3(.46,.24,.30),vec3(.72,.56,.59),smoothstep(.1,.8,light))) : lime,year.x);
  }
  if(year.y>0.) {
    // The top and the outer clumps turn first. Each oak has a color of its
    // own, from pale gold to deep amber, and keeps a little green low down.
    float ripe=clamp(.45+.75*tone.z+.55*(tone.y-.5)+.55*(tone.x-.5)+.5*(fract(tree*3.7)-.5),0.,1.35);
    float warm=clamp(fract(tree*5.1)*.9+.55*(tone.y-.45)+.25*(tone.x-.5),0.,1.);
    vec3 gold=mix(vec3(.46,.30,.040),vec3(.40,.165,.022),warm);
    vec3 turnedLeaf=mix(mix(vec3(.13,.18,.030),vec3(.38,.33,.045),smoothstep(0.,.42,ripe)),gold,smoothstep(.34,.80,ripe));
    turnedLeaf=mix(turnedLeaf,vec3(.20,.098,.032),smoothstep(1.02,1.34,ripe)*.8);
    leaf=mix(leaf,turnedLeaf*(.66+.62*light),year.y);
  }
  return leaf;
}
const vec3 witheredLeaf=vec3(.155,.085,.040);

// \`facing\` is the leaf's own side towards the eye, \`volume\` that of the crown.
vec3 leafLight(vec3 pigment, vec3 p, vec3 facing, vec3 volume, float sunSeen, float skySeen, float gust, float waxy) {
  vec3 key=daylight.direction, eye=normalize(cameraPosition-p);
  float cloud=cloudSun(p), sun=sunSeen*cloud;
  vec3 own=dot(facing,volume)<0. ? -facing : facing;
  vec3 n=normalize(mix(own,volume,.68));
  float direct=skyDiffuse(dot(n,key)*.92+.08);
  // Sunlight that has gone through a leaf comes out yellower, and brighter
  // than what is thrown back by its dull side.
  float through=clamp(-dot(facing,key)*1.15+.12,0.,1.)*(.35+.65*clamp(dot(volume,key)+.45,0.,1.));
  vec3 glow=pigment*vec3(1.55,1.42,.62)*through*.72;
  vec3 sky=daylight.ambient*(.16+1.16*skySeen)*(.70+.34*n.y);
  vec3 bounce=daylight.direct*vec3(.075,.058,.032)*(.5-.5*n.y)*(.4+.6*skySeen);
  vec3 h=normalize(eye+key);
  float sheen=pow(max(0.,dot(facing,h)),26.)*waxy*(.55+.9*gust)*(1.+2.6*daylight.wet);
  pigment*=1.-.20*daylight.wet;
  vec3 lit=pigment*(sky*1.18+bounce+daylight.direct*sun*direct)+glow*daylight.direct*sun
    +vec3(.95,1.,.86)*(daylight.direct*sun*sheen*.13+daylight.ambient*skySeen*pow(1.-abs(dot(facing,eye)),4.)*(.05+.16*daylight.wet));
  lit+=pigment*(fairyIrradiance(companion.position-p,own)+(companion.amber.y>-900. ? amberIrradiance(companion.amber-p,own) : vec3(0.)));
  return lit;
}
`;
const leafFragment = /* glsl */`
#include <fog_pars_fragment>
varying vec3 shade;
varying vec2 blade;
void main() {
  // A pale rib and a darker foot. Finer veins would be lost at this size.
  float rib=1.-smoothstep(.03,.20,abs(blade.x));
  gl_FragColor=vec4(shade*(.80+.26*blade.y+.14*rib),1.);
  #include <fog_fragment>
}`;
const sprigVertex = leafShader + browShader + /* glsl */`
uniform vec4 treeFlex, cutPlane;
uniform float releasedLeaves, sprigs, keep;
uniform vec3 treeViewers[2];
const vec2 downwind=vec2(.88,-.47);
attribute vec3 leaf;
attribute vec4 at, turn, soft, tone;
attribute vec4 sunlight;
void main() {
  gl_Position=vec4(2.,2.,2.,1.);
  shade=vec3(0.); blade=leaf.xy;
  #ifdef USE_FOG
  vFogDepth=1.;
  #endif
  float id=float(gl_InstanceID);
  if(id<releasedLeaves || dot(vec4(at.xyz,1.),cutPlane)<0.)return;
  // A thinner crown farther off has larger leaves, and is as full.
  float size=at.w*clamp((keep*sprigs-id)/(.08*sprigs),0.,1.)/sqrt(keep);
  if(size<=0.)return;
  vec2 tree=modelMatrix[3].xz;
  float own=hash(id*1.37+leaf.z*17.1), treeId=treeOwn(tree), withered=0.;
  yearAt(tree,.5*own);
  bool petal=yearLook.x>0. && blossoms(tree) && leaf.z<2.5;
  vec3 center=at.xyz;
  float loose=-1., squall=0., other=hash(own*91.7+.3);
  bool leaving=false;
  if(snowCover>0.) {
    float age=seasonTurn.w==0. ? 0. : seasonAge(tree)-.16*length(center-vec3(0.,.8,0.));
    // An oak holds on to a few withered sprays all winter, low and close to
    // the trunk. Everything else has long blown away.
    float spray=fract(sin(dot(floor(center*1.7),vec3(12.99,78.23,37.72)))*43758.55);
    if(spray<=mix(.30,.035,smoothstep(1.2,2.9,length(center-vec3(0.,3.2,0.)))) && own<.7){
      withered=winterPart(age,vec2(.2,2.4),vec2(1.5,2.4));
      size*=1.-.30*withered;   // dry leaves curl up
    }
    else if(seasonTurn.w>0.) {
      // Each gust runs through the crown and takes its share of every clump. One
      // clump may be stripped by the first, and its neighbour hold out.
      float clump=hash(dot(floor(center*1.25),vec3(1.7,9.2,4.3))), pick=.55*clump+.45*own;
      float at=pick<.32 ? ${fallGusts[0]} : pick<.55 ? ${fallGusts[1]} : ${fallGusts[2]};
      float front=.5+.5*clamp(dot(mat3(modelMatrix)*vec3(center.x,0.,center.z),vec3(downwind.x,0.,downwind.y))/3.2,-1.,1.);
      // Some hang on for a while after the gust, and some go in the lull between.
      loose=leafFallAge(tree)-(other<.26 ? .1+28.*other : at+.95*front+min(1.8,-.62*log(1.001-(other-.26)/.74)));
      squall=fallGust(leafFallAge(tree)-.6*(front-.5));
      // With all of them in the air there would be a curtain. Most curl up on
      // the twig, where nobody sees one go, and the crown thins.
      if(fract(own*3.17+clump*5.3)>.27) {
        if(loose>.5)return;
        size*=1.-smoothstep(-.7,.5,loose);
        withered=.6*smoothstep(-1.2,.2,loose);
        loose=-1.;
      }
      // It keeps the colours of autumn until it lies on the ground.
      yearLook=yearWas;
      leaving=true;
    }else if(seasonTurn.w<0.) {
      // They unfold from the trunk outward, a little too large at first.
      float grown=(age-1.8-.5*own)/.8;
      if(grown<=0.)return;
      float u=min(grown,1.)-1.;
      size*=1.+2.9*u*u*u+1.9*u*u;
    }else return;
  }
  // Young leaves are small. By autumn many have gone.
  size*=1.-yearLook.x*(petal ? .20 : .26);
  size*=1.-yearLook.y*step(hash(id*.71+leaf.z*5.3),.24);
  vec3 rooted=(modelMatrix*vec4(center,1.)).xyz;
  // Leaves between the eye and a fighter draw back.
  vec3 seen=(viewMatrix*vec4(rooted,1.)).xyz;
  for(int i=0;i<2;i++) {
    vec3 viewer=(viewMatrix*vec4(treeViewers[i],1.)).xyz;
    if(seen.z>viewer.z) {
      float gap=length(seen.xy/seen.z*viewer.z-viewer.xy);
      size*=smoothstep(.62+.5*own,1.05+.5*own,gap);
    }
  }
  // And so does a tree that the eye has come into, looking out over the land.
  size*=mix(1.,smoothstep(8.,8.8,-seen.z),daylight.brow.w);
  if(size<=0.)return;

  // The same gusts that cross the grass, some way up.
  vec2 wave=gustAt(rooted.xz,time);
  float gust=wave.y+1.1*squall, phase=tone.y*31.+dot(center,vec3(.7,.4,.9));
  float quiver=sin(time*(4.6+4.*own)+own*50.)*(.12+.46*gust+(leaving ? .5*smoothstep(-.8,0.,loose) : 0.))+.16*sin(time*1.7+phase);
  vec3 bent=position, face=normal, side=normalize(cross(normal,position+vec3(0.,.001,0.)));
  bent+=face*(blade.x*.27*quiver+.28*blade.y*blade.y*(quiver*.6-.35*gust));
  face=normalize(face-side*quiver*.75);
  vec3 p=center+turned(bent,turn)*size;
  // Each clump rides on its own bough.
  vec3 ride=vec3(sin(time*1.13+phase),.45*sin(time*1.9+phase*1.7),cos(time*.97+phase))*(.012+.030*gust);
  float high=max(0.,center.y-.35)*.17, reach=min(1.25,length(center.xz)*.49);
  vec2 flex=treeFlex.xy+treeFlex.zw*reach;
  p.xz+=flex*high*high;
  p.y-=dot(center.xz,flex)*.34*high;
  p+=ride*reach;
  mat3 axes=mat3(modelMatrix)/length(modelMatrix[0].xyz);
  vec3 world=(modelMatrix*vec4(p,1.)).xyz;
  // A felled crown is pressed flat where it lies.
  float ground=-fallAway(modelMatrix[3].xz);
  world.y=max(world.y,ground+.03+.10*own);
  vec3 facing=axes*turned(face,turn);
  float aloft=0., lying=0.;
  if(leaving && loose>0.) {
    // From here it is a leaf of its own, that rocks and wheels down the wind.
    float unit=length(modelMatrix[0].xyz), a=leaf.z*${golden}+.3;
    vec4 tilts=vec4(1.02,.78,1.12,.52), longs=vec4(1.,.88,.92,1.04);
    int k=int(leaf.z+.5);
    vec3 out_=vec3(cos(a)*sin(tilts[k]),cos(tilts[k]),sin(a)*sin(tilts[k]))*.5*longs[k];
    vec3 middle=(modelMatrix*vec4(center+turned(out_,turn)*size,1.)).xyz;
    middle.xz+=(world-(modelMatrix*vec4(center+turned(position,turn)*size,1.)).xyz).xz*step(loose,.3)*(1.-loose/.3);
    // Snow may lie there before the leaf does.
    float laid=winterPart(seasonAge(middle.xz),vec2(.8,2.7),vec2(0.,1.));
    float floor_=ground+.01+.05*own+.08*laid;
    // One in three tumbles over and over, and comes down faster and straighter.
    // The others rock like a cradle: they slide to one side, tip up, hang there
    // for a moment and slide back.
    float third=fract(own*7.31+other*3.7), fourth=fract(own*23.7+other*11.3);
    bool tumbles=third<.34;
    float drop=max(.1,middle.y-floor_), sink=max(tumbles ? 1.25+.8*fourth : .72+.75*fourth*fourth,drop/3.3), lands=drop/sink+.3;
    float t=min(loose,lands), settle=smoothstep(0.,.45,lands-t);
    float beat=t*(tumbles ? 6.+5.*fourth : 2.3+1.5*fourth)+other*40., yaw=own*50.+t*(third-.6)*(tumbles ? 5. : 1.8);
    aloft=smoothstep(0.,.35,loose); lying=1.-settle;
    // They make a carpet, and the snow covers it.
    float since=max(0.,loose-lands), buried=smoothstep(.5*third,1.+.5*third,min(since,seasonAge(middle.xz)-.8));
    if(buried>=1.)return;
    size*=mix(1.,.9*sqrt(keep),aloft)*(1.-.6*buried);
    float c=cos(yaw), s=sin(yaw), away=t-(1.-exp(-1.6*t))/1.6, swing=(tumbles ? .05 : .20+.30*other)*smoothstep(0.,.8,t);
    // The air itself turns, and leaves that are close together turn with it.
    vec2 eddy=vec2(sin(middle.z*1.3+t*1.1+tree.x)+.5*sin(middle.x*2.3-t*1.9),cos(middle.x*1.2-t*1.3+tree.y)+.5*sin(middle.y*2.1+t*1.6));
    middle.xz+=downwind*away*(.15+1.15*third*fourth+.30*own)+eddy*.24*min(1.,.5*t)+vec2(c,-s)*swing*sin(beat);
    middle.y-=sink*(t-.3*(1.-exp(-t/.3)));
    if(!tumbles)middle.y+=swing*.55*settle*sin(beat)*sin(beat);
    middle.y=max(floor_,middle.y)-.05*buried;
    float rock=settle*(tumbles ? beat : 1.15*sin(beat)+.2), pitch=settle*(tumbles ? .5 : .75*sin(beat*.63+own*9.));
    vec3 across=normalize(vec3(cos(rock),sin(rock),0.)), along=normalize(vec3(0.,sin(pitch)+.16*lying*(other-.5),cos(pitch)));
    mat3 spin=mat3(c,0.,-s, 0.,1.,0., s,0.,c);
    across=spin*across; along=spin*along;
    vec3 over=normalize(cross(along,across));
    vec3 flying=middle+(across*blade.x*.29+along*(blade.y-.5)+over*(.10*abs(blade.x)-.20*(blade.y-.5)*(blade.y-.5)+.04))*size*unit;
    world=mix(world,flying,aloft);
    facing=normalize(mix(facing,over,aloft)+vec3(0.,1e-3,0.));
  }
  vec3 volume=normalize(axes*(soft.xyz*2.-1.));
  if(dot(facing,cameraPosition-world)<0.)facing=-facing;
  vec3 pigment=leafPigment(vec3(own,tone.yz),treeId,yearLook,petal);
  pigment=mix(pigment,witheredLeaf*(.7+.6*own),withered);
  // It dries where it lies.
  pigment=mix(pigment,witheredLeaf*(.9+.7*own),.45*lying*step(.3,other));
  // A gust turns up the pale undersides.
  pigment=mix(pigment,vec3(dot(pigment,vec3(.4,.5,.1)))*vec3(1.10,1.18,.92)+.015,.30*gust*step(.45,own)*(1.-yearLook.y));
  // A thin crown lets more light in.
  float thin=1.-.35*yearLook.y-.30*yearLook.x;
  float sunSeen=pow(max(sunlight.x,.002),thin), skySeen=pow(max(soft.w,.01),thin);
  if(snowCover>0.){sunSeen=mix(sunSeen,1.,.7*withered);skySeen=mix(skySeen,1.,.7*withered);}
  volume=normalize(mix(volume,vec3(0.,1.,0.),.8*aloft));
  sunSeen=mix(sunSeen,mix(.85,.60,lying),aloft); skySeen=mix(skySeen,mix(.9,.7,lying),aloft);
  shade=leafLight(pigment,world,facing,volume,.03+.97*sunSeen,skySeen,gust,petal ? .25 : 1.-.6*withered);
  vec4 mvPosition=viewMatrix*vec4(world,1.);
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
}`;

const clock = { value: 0 };
const common = () => ({ ...T.UniformsUtils.clone(T.UniformsLib.fog), daylight: dayNight.uniform, ...cloudUniforms, companion: fairyLight,
  snowCover: winter.cover, seasonTurn: winter.turn, ...yearUniforms, time: clock });
export const leafPaint = (vertexShader: string, uniforms: Record<string, T.IUniform>) =>
  new T.ShaderMaterial({ vertexShader, fragmentShader: leafFragment, fog: true, side: T.DoubleSide, uniforms: { ...common(), ...uniforms } });

// The player's fighter and their ally, who are both seen through the trees.
// Somebody alone is both of them.
export type Viewers = readonly [T.Vector3, T.Vector3];
// The leaves of one standing oak. The shapes are shared by all of its kind, and
// only the sunlight in it is its own, because each is turned another way.
const whole = new T.Vector4(0, 0, 0, 1), atOnce = 900;
export class Canopy {
  readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;
  private kind?: Foliage;
  private sun?: T.InstancedBufferAttribute;
  // Where the sun stood when the work began, and the next sprig to be lit.
  private readonly litFrom = new T.Vector3();
  private next = Infinity;
  private readonly key = new T.Vector3();
  private readonly turn = new T.Quaternion();
  private readonly spot = new T.Vector3();
  private readonly size = new T.Vector3();
  constructor(flex: T.IUniform, released: T.IUniform, viewers: Viewers) {
    this.mesh = new T.Mesh(new T.InstancedBufferGeometry(), leafPaint(sprigVertex, {
      treeFlex: flex, releasedLeaves: released, cutPlane: { value: whole.clone() }, treeViewers: { value: viewers }, sprigs: { value: 1 }, keep: { value: 1 } }));
    this.mesh.name = "Oak leaves";
    this.mesh.matrixAutoUpdate = false;
  }
  // Another oak stands here now, of this kind.
  wear(kind: Foliage) {
    const { mesh } = this;
    this.litFrom.set(0, 0, 0);
    this.next = Infinity;
    if (this.kind === kind) return;
    this.kind = kind;
    // All that the old shape shares with other oaks has to stay on the card.
    const old = mesh.geometry;
    old.setIndex(null);
    for (const name of Object.keys(old.attributes)) if (name !== "sunlight") old.deleteAttribute(name);
    old.dispose();
    const { index, attributes, boundingSphere, instanceCount } = kind.geometry;
    const geometry = mesh.geometry = instanced({ index: index!, ...attributes as Record<string, T.BufferAttribute> });
    this.sun = new T.InstancedBufferAttribute(new Uint8Array(4 * instanceCount), 4, true).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute("sunlight", this.sun);
    geometry.boundingSphere = boundingSphere;
    geometry.instanceCount = instanceCount;
    mesh.material.uniforms.sprigs.value = instanceCount;
  }
  // Where the tree is cut through, all of its leaves go with the upper part.
  cutAt(plane?: T.Plane) { const { value } = this.mesh.material.uniforms.cutPlane; if (plane) value.set(...plane.normal.toArray(), plane.constant); else value.copy(whole); }
  thin(distance: number) {
    const { uniforms } = this.mesh.material, keep = uniforms.keep.value = clamp(1.22 - distance / 36, .40, 1);
    this.mesh.geometry.instanceCount = Math.ceil(keep * uniforms.sprigs.value);
    if (distance < lobedWithin) this.mesh.geometry.setDrawRange(0, lobed); else this.mesh.geometry.setDrawRange(lobed, plain);
  }
  // Follow the sun through the crown, all of it or a small part at a time. True
  // while there is something to do.
  light(all = false) {
    const { mesh, key, turn, kind, sun } = this;
    if (!kind || !sun) return false;
    const { at } = kind.geometry.attributes, many = at.count;
    if (all || this.next >= many) {
      mesh.updateWorldMatrix(true, false);
      mesh.matrixWorld.decompose(this.spot, turn, this.size);
      key.copy(dayNight.uniform.value.direction).applyQuaternion(turn.invert());
      if (!all && key.distanceToSquared(this.litFrom) < 1e-4) return false;
      this.litFrom.copy(key);
      this.next = 0;
    }
    const end = all ? many : Math.min(many, this.next + atOnce);
    sun.addUpdateRange(4 * this.next, 4 * (end - this.next));
    for (; this.next < end; this.next++) sun.array[4 * this.next] = 255 * kind.thicket.seen(this.spot.fromBufferAttribute(at, this.next), this.litFrom);
    sun.needsUpdate = true;
    return true;
  }
}
export const tellTime = (seconds: number) => { clock.value = seconds; };

// Whether a tree feels a storm as the grass does. Only where that is on trial.
export const treeWind = { gale: false };
// How hard the wind leans on a tree: the gust of the grass, in the tree's own axes.
export function leanInWind(to: T.Vector4, x: number, z: number, turn: number, time: number) {
  const squall = fallGust(leafFallAge(x, z)), gale = treeWind.gale ? galeAt(x, z) : 0;
  const wave = .71 * x - .38 * z - time * 1.81 + .74 * Math.sin(.87 * z + .53 * time), gust = smoothstep(Math.sin(wave) + .33 * Math.sin(2.43 * wave - z * .61), -.69, 1);
  const push = .035 + .075 * gust + .13 * squall + .15 * gale, swing = .020 * Math.sin(time * 1.31 + x) * (.4 + gust) + .030 * gale * Math.sin(time * 2.9 + 1.7 * x), c = Math.cos(turn), s = Math.sin(turn);
  const wx = push + swing, wz = -.45 * push + swing;
  return to.set(c * wx - s * wz, s * wx + c * wz, .45 * (c * wx - s * wz), .45 * (s * wx + c * wz));
}

// ---- What comes down
// Leaves in autumn and petals in spring drift from the crown, all worked out by
// the graphics card, and more of them lie on the ground already.
const drifting = 46, lying = 250;
export class Litter {
  readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;
  constructor(floor: number) {
    const geometry = instanced(oneLeaf()), many = drifting + lying, from = new Float32Array(4 * many);
    let state = 60493;
    const rand = () => (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
    for (let i = 0; i < many; i++) {
      const a = rand() * tau, flying = i < drifting, r = flying ? 3.1 * Math.sqrt(rand()) : .45 + 4.4 * rand() ** .72;
      from.set([Math.cos(a) * r, flying ? 3 + 1.9 * rand() : 0, Math.sin(a) * r, rand()], 4 * i);
    }
    geometry.setAttribute("from", new T.InstancedBufferAttribute(from, 4));
    geometry.instanceCount = many;
    geometry.boundingSphere = new T.Sphere(new T.Vector3(0, 2, 0), 8);
    this.mesh = new T.Mesh(geometry, leafPaint(leafShader + /* glsl */`
      attribute vec3 leaf;
      attribute vec4 from;
      uniform float standing;
      void main() {
        gl_Position=vec4(2.,2.,2.,1.);
        shade=vec3(0.); blade=leaf.xy;
        #ifdef USE_FOG
        vFogDepth=1.;
        #endif
        vec2 tree=modelMatrix[3].xz;
        float own=from.w, other=hash(own*91.7), third=hash(own*37.3), treeId=treeOwn(tree);
        bool flying=gl_InstanceID<${drifting};
        yearAt(tree,.5*own);
        bool petal=yearLook.x>.5 && blossoms(tree);
        float much=max(max(yearLook.y,petal ? yearLook.x : 0.),.05);
        if(snowCover>0.)much*=1.-winterPart(seasonAge(tree),vec2(.5,1.6),vec2(1.2,2.6));
        if(other>much)return;
        float size=(petal ? .075 : .135)*(.75+.6*third)/length(modelMatrix[0].xyz);
        vec3 world=(modelMatrix*vec4(from.xyz,1.)).xyz;
        float ground=${floor.toFixed(3)}+.02+.05*other;
        vec3 a=vec3(1.,0.,0.), b=vec3(0.,0.,1.);
        float yaw=own*50.;
        float lie=1.;
        if(flying) {
          if(standing<.5)return;
          float lasts=9.+6.*other, t=fract(time/lasts+third)*lasts, sink=petal ? .55 : .80, air=max(0.,world.y-ground)/sink;
          float fell=min(t,air), beat=fell*(1.7+1.2*other)+own*40.;
          float sway=smoothstep(0.,1.,fell);
          world.y-=sink*fell-.10*sway*sin(beat*2.);
          world.xz+=sway*(.42*vec2(cos(yaw),sin(yaw))*sin(beat)+vec2(.26,-.12)*fell);
          world.y=max(world.y,ground);
          lie=smoothstep(air-.1,air+.35,t);
          size*=smoothstep(0.,.5,t)*(1.-smoothstep(lasts-1.2,lasts,t));
          yaw+=fell*(other-.5)*4.;
          float rock=(1.-lie)*(.95*sin(beat)+.4);
          a=normalize(vec3(cos(rock),sin(rock),0.));
          b=normalize(vec3(0.,(1.-lie)*.7*cos(beat*1.3),1.));
        }else {
          world.y=ground;
          a=normalize(vec3(1.,.5*(third-.5),0.)); b=normalize(vec3(0.,.5*(other-.5),1.));
        }
        float c=cos(yaw), s=sin(yaw);
        mat3 spin=mat3(c,0.,-s, 0.,1.,0., s,0.,c);
        a=spin*a; b=spin*b;
        vec3 face=normalize(cross(b,a));
        world+=(a*position.x+b*position.y+face*(position.z+.05))*size*length(modelMatrix[0].xyz);
        if(dot(face,cameraPosition-world)<0.)face=-face;
        vec3 pigment=leafPigment(vec3(third,own,.25+.7*other),treeId,yearLook,petal);
        if(!petal)pigment=mix(pigment,witheredLeaf*(.8+.5*third),flying ? 0. : .35*step(.4,own));
        shade=leafLight(pigment,world,face,vec3(0.,1.,0.),flying ? .75 : .42,flying ? .9 : .62,0.,.4);
        vec4 mvPosition=viewMatrix*vec4(world,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`, { standing: { value: 1 } }));
    this.mesh.name = "Fallen leaves";
    this.mesh.matrixAutoUpdate = false;
  }
}

// The leaves that a blow brings down. These numbers say where each of them is.
export function blownLeaves(moving: T.InstancedBufferGeometry) {
  const geometry = instanced(oneLeaf());
  for (const name of ["center", "radii", "pigment", "rotation"]) geometry.setAttribute(name, moving.getAttribute(name));
  const mesh = new T.Mesh(geometry, leafPaint(leafShader + /* glsl */`
    attribute vec3 leaf, center, radii, pigment;
    attribute vec4 rotation;
    void main() {
      blade=leaf.xy;
      yearAt(center.xz,0.);
      bool petal=yearLook.x>.5 && pigment.y<.34;
      vec3 world=center+turned(position*radii.y*2.,rotation), face=turned(vec3(0.,0.,1.),rotation);
      if(dot(face,cameraPosition-world)<0.)face=-face;
      shade=leafLight(leafPigment(pigment,pigment.y,yearLook,petal),world,face,face,.8,.9,0.,1.);
      vec4 mvPosition=viewMatrix*vec4(world,1.);
      gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
    }`, {}));
  mesh.name = "Falling leaves";
  mesh.frustumCulled = false;
  return mesh;
}
