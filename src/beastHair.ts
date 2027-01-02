import { trial } from "./finer";
import * as T from "three";
import { bullForm, isFolk, jackalForm } from "./bestiary";
import { bodyShade, castShadeShader } from "./bodyShade";
import { cloudShader, cloudUniforms } from "./cloudLight";
import { folkCoats } from "./folkCoats";
import { dayNight, daylightShader } from "./dayNight";
import { slashes, woundCapacity } from "./enemyWounds";

// A coat of real hairs for the furred animals, over the painted locks of their
// skin. As on the Mistaken Cyclops each hair is a ribbon that turns to face the
// camera, bends under its own weight and thins to nothing, and one that would be
// thinner than a pixel is drawn a pixel wide and fades instead. An animal's coat
// is denser than his, so here the hairs also gather into tufts at their tips,
// and the roots lie in the shade of the rest.
const { sin, cos, abs, exp, max, min, hypot, sign, sqrt } = Math;
const smooth = (x: number, from: number, to: number) => { const t = min(1, max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t); };
const segments = 4;
// Beyond this many metres some hairs are left out, and the rest are wider.
const fullHair = 7;

export const newCoats = { worn: true };
// How much of the painted locks is left on the body and on the tail.
const bodyLocks = { value: .55 }, tailLocks = { value: 0 }, sleekLocks = { value: 1 };
// The locks of the jackal are fine enough already, but for its tail.
export const locksOn = (kind: string, form: number) => kind === "tail" ? tailLocks : form === jackalForm ? sleekLocks : bodyLocks;
export function wearNewCoats(worn: boolean) {
  newCoats.worn = worn;
  bodyLocks.value = worn ? .55 : 1;
  tailLocks.value = worn ? 0 : 1;
}

let seed = 1;
const chance = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ seed >>> 15, seed | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };

export interface PartOf { readonly key: string; readonly kind: string; readonly index: number; readonly form: number; readonly last: boolean }
export interface Growth {
  // The chance that a hair grows here, and which way it lies.
  many: number; lie: readonly [number, number, number];
  long: number; lift: number; droop: number; wide?: number; dye?: readonly number[];
  // How far the tips of a tuft come together.
  clump?: number;
}
export interface Coat { dyes: readonly number[]; hairs: Readonly<Record<string, number>>; grow(part: PartOf, p: T.Vector3, n: T.Vector3): Growth | undefined }

// Patches of a coat, never quite the same twice.
const patches = (p: T.Vector3) => .5 + .5 * sin(p.x * 13 + 2 * sin(p.y * 9)) * cos(p.y * 11 + p.z * 8);
// The body stands up, with its back along +z and its face along -z. Limbs hang
// down from their joint and a tail runs back along +z.
const coats: Partial<Record<number, Coat>> = {
  ...folkCoats,
  // The Minotaur: heavy matted shag on his legs, and a bull's mane down his nape.
  [bullForm]: {
    dyes: [0x140f0e, 0x271b18, 0x40302a, 0x5d483c, 0x7a6353],
    hairs: { head: 1700, spine: 2600, hip: 1900, tail: 900, arm: 600, thigh: 2900, shin: 1900 },
    grow({ kind, last }, p, n) {
      const out = .35 * sign(p.x), mat = { droop: .9, clump: .85, wide: 1.25 };
      if (kind === "tail") return last ? { many: 1, lie: [0, -.5, 1], long: .30, lift: .35, ...mat } : undefined;
      if (kind === "head") {
        if (abs(p.x) > .26 || p.y > .60) return undefined;
        // A curly poll between the horns, and the mane behind it.
        const nape = smooth(p.z, -.10, .10), poll = smooth(n.y, .3, .8) * smooth(p.z, -.3, -.15) * smooth(p.y, .3, .4);
        return { many: max(nape, poll), lie: poll > nape ? [out, .2, -1] : [out, -1, .5], long: poll > nape ? .09 : .19, lift: .7, ...mat };
      }
      if (kind === "spine") {
        const nape = smooth(n.z + .5 * n.y, .1, .7) * smooth(p.y, .45, .95) * exp(-((p.x / .36) ** 4));
        return { many: nape, lie: [.8 * out, -1, .2], long: .10 + .12 * smooth(p.y, .6, 1), lift: .5, ...mat };
      }
      if (kind === "arm") return { many: .5 * smooth(n.z, -.2, .7) * smooth(p.y, -.5, -.1), lie: [0, -1, .3], long: .07, lift: .5, droop: .6, clump: .6 };
      if (kind === "hip") return { many: 1 - .8 * smooth(p.y, .10, .20), lie: [.3 * out, -1, .1], long: .14, lift: .4, ...mat };
      if (kind === "thigh") return { many: 1, lie: [.2 * out, -1, .1], long: .15, lift: .45, ...mat };
      // Feathers over the hoof.
      const low = smooth(-p.y, .30, .55);
      return { many: .55 + .45 * low, lie: [.3 * out * low, -1, .15], long: .10 + .08 * low, lift: .45, ...mat };
    },
  },
  // The jackal: sleek and short, a low ridge along its spine and a full brush.
  [jackalForm]: {
    dyes: [0x121216, 0x1f1f25, 0x303038, 0x4a4a50, 0x77757a],
    hairs: { head: 380, neck: 650, spine: 2200, hip: 900, tail: 760, arm: 500, forearm: 220, thigh: 800, shin: 150 },
    grow({ kind, index, last }, p, n) {
      const out = .35 * sign(p.x), sleek = { lift: .22, droop: .2, clump: .4, wide: .9 }, behind = smooth(n.z, -.2, .6);
      if (kind === "tail") return { many: 1, lie: [0, -.1, 1], long: last ? .22 : .13 + .025 * index, lift: .45, droop: .5, clump: .5 };
      if (kind === "head") return { many: smooth(p.z, -.05, .1) * (1 - smooth(p.y, .36, .44)), lie: [.5 * out, -.8, .8], long: .06, ...sleek };
      const ridge = exp(-((p.x / .07) ** 2)) * smooth(n.z, .2, .7);
      if (kind === "neck" || kind === "spine") return { many: .3 + .7 * max(ridge, behind), lie: [.7 * out * (1 - ridge), -1, .12], long: .05 + .06 * ridge, ...sleek, lift: .22 + .45 * ridge };
      // The pale flash on its rump.
      const rump = kind === "hip" && behind > .45 && abs(p.x) < .19;
      if (kind === "hip") return { many: 1, lie: [.4 * out, -1, .1], long: rump ? .10 : .06, ...sleek, lift: rump ? .4 : .25, dye: rump ? [0x6b6152, 0xa3967c, 0xc9bc9d] : undefined };
      const low = kind === "forearm" || kind === "shin";
      return { many: low ? behind * smooth(p.y, -.55, -.1) : .35 + .65 * behind, lie: [.1 * out, -1, .25 * behind], long: low ? .045 : .05 + .05 * behind, ...sleek };
    },
  },
};
export const hasHair = (form: number) => form in coats;

export interface Hair { follow: number; root: T.Vector3; lie: T.Vector3; out: T.Vector3; grown: Growth; long: number; lift: number; seed: number; dye: T.Color; tuft: T.Vector3 }
const shapes = new Map<string, T.InstancedBufferGeometry | undefined>();
// The hairs of one part, the same for every animal of a kind. They grow from
// the splats of its skin.
function shape(part: PartOf, skin: T.BufferGeometry) {
  if (shapes.has(part.key)) return shapes.get(part.key);
  const coat = coats[part.form]!, wanted = coat.hairs[part.kind] ?? 0, hairs: Hair[] = [];
  const center = skin.getAttribute("center"), radii = skin.getAttribute("radii"), turn = skin.getAttribute("rotation"), finish = skin.getAttribute("finish"), bind = skin.getAttribute("parentBind") as T.BufferAttribute | undefined;
  // On those with a person's skin what shines is horn.
  const folk = isFolk(part.form), bare: number[] = [], sums: number[] = [];
  let sum = 0;
  // Locks are no skin, and neither are eyes, teeth and horns.
  for (let i = 0; i < center.count; i++) if ((finish.getX(i) === 0 || finish.getX(i) === -3) && !(folk && finish.getY(i) < .4)) { bare.push(i); sums.push(sum += radii.getX(i) * radii.getY(i)); }
  seed = 7411 + part.form * 977 + part.kind.length * 131 + part.index * 37;
  const p = new T.Vector3(), n = new T.Vector3(), q = new T.Quaternion(), off = new T.Vector3(), lie = new T.Vector3(), dye = new T.Color();
  if (wanted && bare.length) for (let tries = 0; tries < wanted * 6 && hairs.length < wanted; tries++) {
    const at = chance() * sum;
    let lo = 0, hi = sums.length - 1;
    while (lo < hi) { const mid = lo + hi >> 1; if (sums[mid] < at) lo = mid + 1; else hi = mid; }
    const i = bare[lo];
    q.set(turn.getX(i), turn.getY(i), turn.getZ(i), turn.getW(i));
    n.set(0, 0, 1).applyQuaternion(q);
    p.set(center.getX(i), center.getY(i), center.getZ(i)).add(off.set(radii.getX(i) * (chance() - .5) * 1.5, radii.getY(i) * (chance() - .5) * 1.5, 0).applyQuaternion(q));
    // Skin can be modelled from either side. Hair grows away from the middle.
    const aside = part.kind === "tail" ? n.x * p.x + n.y * p.y : part.kind === "head" || part.kind === "jaw" ? n.x * p.x + n.y * (p.y - .18) + n.z * (p.z + .12) : n.x * p.x + n.z * p.z;
    if (aside < 0) n.negate();
    const grown = coat.grow(part, p, n);
    if (!grown || chance() > grown.many) continue;
    lie.fromArray(grown.lie).normalize().add(off.set(chance() - .5, chance() - .5, chance() - .5).multiplyScalar(.75));
    lie.addScaledVector(n, -lie.dot(n));
    if (lie.lengthSq() < 1e-4) continue;
    const dyes = grown.dye ?? coat.dyes, shade = min(.999, max(0, .5 + .46 * (chance() - .5) + .34 * (patches(p) - .5)));
    hairs.push({ follow: bind?.getX(i) ?? 0, root: p.clone().addScaledVector(n, -.004), lie: lie.normalize().clone(), out: n.clone(), grown, long: grown.long * (.5 + .65 * chance() + .45 * chance() ** 4), lift: grown.lift * (.6 + .8 * chance()),
      seed: chance(), dye: dye.setHex(dyes[Math.floor(shade * dyes.length)]).clone(), tuft: new T.Vector3() });
  }
  const geometry = geometryOf(hairs, !!bind, chance);
  shapes.set(part.key, geometry);
  return geometry;
}
export function geometryOf(hairs: Hair[], follows: boolean, chance: () => number) {
  // The tips of neighbours come together around a few of them.
  // Whoever is near enough stands in the same cell or the next.
  const cell = .11, cells = new Map<number, Hair[]>(), cellAt = ({ root: { x, y, z } }: Hair, i = 0, j = 0, k = 0) => ((Math.floor(x / cell) + i + 64) * 128 + Math.floor(y / cell) + j + 64) * 128 + Math.floor(z / cell) + k + 64;
  hairs.forEach((hair, i) => { if (i % 13) return; const key = cellAt(hair), there = cells.get(key); if (there) there.push(hair); else cells.set(key, [hair]); });
  for (const hair of hairs) {
    let near = Infinity, lead = hair;
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) for (const other of cells.get(cellAt(hair, i, j, k)) ?? []) { const d = other.root.distanceToSquared(hair.root) + .02 * (1 - other.out.dot(hair.out)); if (d < near) { near = d; lead = other; } }
    if (near < .012) hair.tuft.subVectors(lead.root, hair.root).multiplyScalar(hair.grown.clump ?? .4);
  }
  // In no order, so that the first few are spread as evenly as all of them.
  for (let i = hairs.length - 1; i > 0; i--) { const j = Math.floor(chance() * (i + 1)); [hairs[i], hairs[j]] = [hairs[j], hairs[i]]; }
  let geometry: T.InstancedBufferGeometry | undefined;
  if (hairs.length) {
    geometry = new T.InstancedBufferGeometry();
    const strip: number[] = [], index: number[] = [];
    for (let i = 0; i <= segments; i++) strip.push(-1, i / segments, 0, 1, i / segments, 0);
    for (let i = 0; i < segments * 2; i += 2) index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    geometry.setAttribute("position", new T.Float32BufferAttribute(strip, 3));
    geometry.setIndex(index);
    const add = (name: string, size: number, of: (h: Hair) => number[]) => geometry!.setAttribute(name, new T.InstancedBufferAttribute(Float32Array.from(hairs.flatMap(of)), size));
    add("root", 4, h => [...h.root.toArray(), h.long]);
    add("lie", 4, h => [...h.lie.toArray(), h.seed]);
    add("outward", 4, h => [...h.out.toArray(), h.grown.wide ?? 1]);
    if (follows) add("follow", 1, h => [h.follow]);
    add("tuft", 4, h => [...h.tuft.toArray(), h.lift]);
    add("dye", 4, h => [...h.dye.toArray(), h.grown.droop]);
    geometry.boundingSphere = new T.Sphere().setFromPoints(hairs.map(({ root }) => root));
    geometry.boundingSphere.radius += max(...hairs.map(({ long }) => long));
    geometry.instanceCount = geometry.userData.hairs = hairs.length;
  }
  return geometry;
}

const vertexShader = /* glsl */`
${daylightShader}
${cloudShader}
${castShadeShader}
#include <fog_pars_vertex>
attribute vec4 root;       // and how long the hair is
attribute vec4 lie;        // the way it lies, and a number of its own
attribute vec4 outward;    // and its width
attribute vec4 tuft;       // towards the middle of its tuft, and how far it stands off
attribute vec4 dye;        // and how it droops
#ifdef FOLLOWING
// Near a joint the skin takes a share of the turn, and its hair goes with it.
attribute float follow;
uniform vec4 garmentTurn;
vec3 followed(vec3 v) { vec4 q=vec4(-garmentTurn.xyz,garmentTurn.w); return mix(v,v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v),follow); }
#else
#define followed(v) (v)
#endif
uniform vec3 limp, stiff;  // how far two springs have swung, in the frame of the part
uniform vec3 hairDown;
uniform vec4 cutPlane;     // what a cut has left of the part
uniform float viewportHeight, decay, thicker, breeze;
#ifdef LIVING_FAT
// The skin of the bear, as in splats.ts.
uniform vec3 coatOffset,fatSag[LIVING_FAT],fatFlow[LIVING_FAT];
uniform vec4 fatPads[LIVING_FAT];
uniform int fatCount;
#endif
#ifdef BENDING_BACK
uniform vec4 backJoint[2],backShift[2];
uniform vec3 backTurn[2];
#endif
#ifdef WOUNDS
uniform vec4 cutCenters[WOUNDS],cutAxes[WOUNDS],cutWidths[WOUNDS];
#endif
vec3 spun(vec4 q,vec3 v) { return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
varying vec4 strand;
varying float across;
void main() {
  if(dot(vec4(root.xyz,1.),cutPlane)<0.) { gl_Position=vec4(2.,2.,2.,1.); return; }
  float t=position.y, seed=lie.w, long_=root.w;
  vec3 off=normalize(followed(outward.xyz)), lies=normalize(followed(lie.xyz)), foot=followed(root.xyz), gather=tuft.xyz;
  float bloody=0.;
  #ifdef WOUNDS
    for(int i=0;i<WOUNDS;i++){
      if(cutCenters[i].w<=0.)continue;
      vec3 gone=root.xyz-cutCenters[i].xyz;
      float u=dot(gone,cutAxes[i].xyz)/cutAxes[i].w, v=dot(gone,cutWidths[i].xyz)/cutWidths[i].w, wide=1.-u*u;
      if(wide<=0. || abs(dot(gone,cross(cutAxes[i].xyz,cutWidths[i].xyz)))>max(1.9*cutCenters[i].w,1.6*cutWidths[i].w))continue;
      if(abs(v)<1.15*wide){gl_Position=vec4(2.,2.,2.,1.);return;}
      bloody=max(bloody,smoothstep(3.4,1.2,abs(v)+1.2*seed)*smoothstep(0.,.3,wide));
    }
  #endif
  #ifdef LIVING_FAT
    for(int i=0;i<LIVING_FAT;i++){
      if(i>=fatCount)break;
      vec3 offPad=root.xyz+coatOffset-fatPads[i].xyz;
      float d2=dot(offPad,offPad), near=1.-d2*fatPads[i].w;
      if(near<=0.)continue;
      float late=4.2*sqrt(d2);
      foot+=near*near*(cos(late)*fatSag[i]-sin(late)*fatFlow[i]);
    }
  #endif
  #ifdef BENDING_BACK
    for(int i=0;i<2;i++){
      if(backJoint[i].w<=0.)continue;
      float share=smoothstep(-1.,1.,(backJoint[i].z-root.z)/backJoint[i].w)-backShift[i].w, angle=length(backTurn[i])*share;
      vec4 turned=vec4(backTurn[i]/max(1e-5,length(backTurn[i]))*sin(.5*angle),cos(.5*angle));
      foot=backJoint[i].xyz+spun(turned,foot-backJoint[i].xyz)+backShift[i].xyz*share;
      off=spun(turned,off); lies=spun(turned,lies); gather=spun(turned,gather);
    }
  #endif
  // It leaves the skin at a slant, and bends towards where it lies, its own
  // weight and the pull of the springs. A short hair is a stiff one.
  float slack=smoothstep(.02,.20,long_);
  vec3 sway=mix(stiff,limp,fract(seed*7.31))*(3.+13.*slack);
  // However hard it is thrown about, it is never blown straight off the skin.
  sway*=min(1.,1.15/max(length(sway),.001));
  #ifdef LIVING_FAT
    // So heavy a coat parts and streams, but does not stand on end.
    sway-=off*.75*max(0.,dot(sway,off));
  #endif
  vec3 stir=vec3(sin(breeze*1.7+root.y*5.+seed),0.,cos(breeze*1.3+root.x*6.+seed*2.))*.10*slack;
  vec3 base=normalize(lies+tuft.w*off);
  vec3 tip=normalize(lies+.30*tuft.w*off+dye.w*hairDown+sway+stir);
  // Skin is in the way below.
  tip=normalize(tip-off*min(0.,dot(tip,off)-.10));
  vec3 side=normalize(cross(base,off)+vec3(1e-4));
  float curl=(fract(seed*17.3)-.5)*.30;
  vec3 point=foot+long_*t*mix(base,tip,.5*t)+side*long_*curl*.24*(sin(t*4.2+seed*40.)-sin(seed*40.))+gather*t*t;
  vec3 bent=mix(base,tip,t)+side*curl*cos(t*4.2+seed*40.)+gather*(2.*t/long_);
  vec4 worldAt=modelMatrix*vec4(point,1.);
  vec4 mvPosition=viewMatrix*worldAt;
  vec3 tangent=normalize(mat3(modelMatrix)*bent), axis=mat3(viewMatrix)*tangent, ray=normalize(mvPosition.xyz);
  vec3 width=cross(ray,axis);
  float pixel=-2.*mvPosition.z/(projectionMatrix[1][1]*viewportHeight);
  float radius=.0019*thicker*outward.w*(.7+.6*seed)*(1.-.88*t*t)*length(modelMatrix[1].xyz);
  // Never thinner than a pixel. What it gains in width it loses in strength.
  float drawn=max(radius,.62*pixel);
  mvPosition.xyz+=width*(position.x*drawn/max(length(width),.05));
  gl_Position=projectionMatrix*mvPosition;
  across=position.x;
  vec3 normal=normalize(mat3(modelMatrix)*off);
  vec2 shade=castShadeOnHair(worldAt.xyz,normal);
  float cloud=cloudSun(worldAt.xyz)*shade.x;
  float sun=cloud*skyDiffuse(dot(normal,daylight.direction));
  // The hairs around it have taken most of the blue out of the light of the sky.
  vec3 fill=mix(vec3(dot(daylight.ambient,vec3(.35,.45,.2))),daylight.ambient,.45)*(.59+.68*smoothstep(-.8,.9,normal.y));
  ${trial(`if(bodyShade.litAt.w>0.){
    float even=.59+.68*smoothstep(-.8,.9,normal.y), above=.22+1.05*smoothstep(-.8,.9,normal.y);
    fill=fill*above/even+.7*1.6*(.5-.5*normal.y)*groundGlow(worldAt.xyz,normal);
  }`)}
  fill*=shade.y;
  // Kajiya and Kay, as on the Cyclops: light runs along a hair as along a wire.
  vec3 eye=normalize(cameraPosition-worldAt.xyz), halfway=normalize(eye+daylight.direction);
  float d1=dot(normalize(tangent+.10*normal),halfway), d2=dot(normalize(tangent-.16*normal),halfway);
  float gloss=pow(sqrt(max(0.,1.-d1*d1)),70.), glow=pow(sqrt(max(0.,1.-d2*d2)),18.);
  // The roots are in the shade of the coat, and the tips have bleached.
  vec3 tint=dye.rgb*mix(.42,1.12,smoothstep(0.,.75,t))*(.8+.4*fract(seed*3.7));
  tint=mix(tint,vec3(.055,.003,.002),.85*bloody);
  vec3 color=tint*(1.05*fill+.62*sun*daylight.direct)+(tint*glow*.40+vec3(.014,.013,.012)*gloss)*sun*daylight.direct;
  // Only the hairs along its outline glow with the sun behind them.
  color+=tint*vec3(1.35,1.,.72)*daylight.direct*cloud*.55*pow(max(0.,dot(-eye,daylight.direction)),4.)*smoothstep(.45,.05,dot(normal,eye));
  float cover=min(1.,radius/drawn);
  strand=vec4(color,.95*cover*smoothstep(0.,.08,t)*(1.-.7*smoothstep(.6,1.,t))*smoothstep(.45,.05,decay));
  #include <fog_vertex>
}`;
const fragmentShader = /* glsl */`
#include <fog_pars_fragment>
varying vec4 strand;
varying float across;
void main() {
  gl_FragColor=vec4(strand.rgb,strand.a*(1.-across*across));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

const unhurt = Array.from({ length: woundCapacity }, () => new T.Vector4(0, 0, 0, 0));
const viewport = new T.Vector4(), at = new T.Vector3(), eye = new T.Vector3(), scale = new T.Vector3(), pull = new T.Vector3();
// Two weights on springs, a limp one and a stiff one, that follow the same
// place. They are as damped as the fur of the others.
class Sway {
  readonly lags = [new T.Vector3(), new T.Vector3()] as const;
  // Down, in the frame of the part.
  readonly down = new T.Vector3(0, -1, 0);
  private readonly weights = [11, 22].map(pace => ({ pace, tip: new T.Vector3(), speed: new T.Vector3() }));
  private readonly anchor = new T.Vector3();
  private readonly last = new T.Vector3();
  private readonly turn = new T.Quaternion();
  private clock = NaN;
  constructor(private readonly probe: T.Vector3, private readonly size: number) {}
  update(time: number, matrix: T.Matrix4) {
    const { anchor, last, turn } = this, dt = time - this.clock;
    this.clock = time;
    matrix.decompose(at, turn, scale);
    turn.invert();
    this.down.set(0, -1, 0).applyQuaternion(turn);
    anchor.copy(this.probe).applyMatrix4(matrix);
    const fresh = !(dt >= 0 && dt <= .12) || last.distanceToSquared(anchor) > 2 * this.size, steps = Math.ceil(dt * 90), h = dt / steps;
    this.weights.forEach(({ pace, tip, speed }, k) => {
      if (fresh) { tip.copy(anchor); speed.set(0, 0, 0); }
      else for (let i = 1; i <= steps; i++) {
        pull.lerpVectors(last, anchor, i / steps).sub(tip);
        speed.multiplyScalar(exp(-1.48 * pace * h)).addScaledVector(pull, pace * pace * h);
        tip.addScaledVector(speed, h);
      }
      this.lags[k].subVectors(tip, anchor).applyQuaternion(turn).divideScalar(this.size).clampLength(0, .32);
    });
    last.copy(anchor);
  }
}
// What an animal with a skin of its own brings along: how much bigger it is than
// the others, and what moves its skin.
// From how much further off all of its hair is drawn.
interface Wearer { size: number; near: number; uniforms: Record<string, T.IUniform>; defines: Record<string, number> }
// The hair on one part of one animal, or on one half of it.
export class BeastHair extends T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial> {
  private readonly sway: Sway;
  // Nothing at all grows on some parts.
  static on(surface: T.Object3D, part: PartOf, tip: T.Vector3) {
    const geometry = shape(part, (surface as T.Mesh).geometry);
    if (!geometry) return undefined;
    const probe = tip.clone().multiplyScalar(.7);
    if (part.kind === "spine") probe.z += .2;
    if (part.kind === "head") probe.set(0, .25, .12);
    return new BeastHair(geometry, probe).growOn(surface);
  }
  static wearing(surface: T.Object3D, geometry: T.InstancedBufferGeometry, probe: T.Vector3, wearer: Wearer) { return new BeastHair(geometry, probe, wearer).growOn(surface); }
  static of(surface: T.Object3D) { return surface.children.find(child => child instanceof BeastHair) as BeastHair | undefined; }

  private constructor(geometry: T.InstancedBufferGeometry, private readonly probe: T.Vector3, private readonly wearer?: Wearer) {
    super(geometry, new T.ShaderMaterial({
      uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), daylight: dayNight.uniform, ...cloudUniforms, bodyShade, viewportHeight: { value: 1 }, thicker: { value: 1 }, breeze: { value: 0 }, decay: { value: 0 },
        limp: { value: undefined }, stiff: { value: undefined }, hairDown: { value: undefined }, cutPlane: { value: new T.Vector4(0, 0, 0, 1) },
        ...Object.fromEntries(slashes.map(name => [name, { value: unhurt }])), ...wearer?.uniforms },
      defines: { WOUNDS: woundCapacity, ...wearer?.defines },
      vertexShader, fragmentShader, transparent: true, depthWrite: false, fog: true, side: T.DoubleSide, forceSinglePass: true,
    }));
    this.name = "hair";
    // Hair costs most where nobody sees it, as a pack is mostly off the screen.
    this.frustumCulled = !wearer;
    this.renderOrder = 1;
    const { uniforms } = this.material, sway = this.sway = new Sway(probe, wearer?.size ?? 1), full = fullHair * (wearer?.near ?? 1);
    [uniforms.limp.value, uniforms.stiff.value] = sway.lags;
    uniforms.hairDown.value = sway.down;
    this.onBeforeRender = (renderer, _scene, camera) => {
      uniforms.viewportHeight.value = renderer.getCurrentViewport(viewport).w;
      const away = at.setFromMatrixPosition(this.matrixWorld).distanceTo(eye.setFromMatrixPosition(camera.matrixWorld)), kept = min(1, max(.07, (full / away) ** 1.6));
      geometry.instanceCount = Math.ceil(geometry.userData.hairs * kept);
      // Fewer hairs cover as much of the animal, up to a point.
      uniforms.thicker.value = 1 / sqrt(kept) ** 1.5;
    };
  }
  private growOn(surface: T.Object3D) {
    surface.add(this);
    const turn = ((surface as T.Mesh).material as T.ShaderMaterial).uniforms?.garmentTurn;
    if (turn && this.geometry.hasAttribute("follow")) {
      this.material.uniforms.garmentTurn = turn;
      this.material.defines.FOLLOWING = "";
    }
    return this;
  }
  // The same hair on what a cut has left. What grew on the other side is gone.
  half(surface: T.Object3D, plane: T.Vector4) {
    const half = new BeastHair(this.geometry, this.probe, this.wearer).growOn(surface);
    for (const name of slashes) half.material.uniforms[name] = this.material.uniforms[name];
    half.material.uniforms.cutPlane.value.copy(plane);
    return half;
  }
  // Whoever moves the animal has worked out where each part of it is.
  update(time: number) {
    this.sway.update(time, this.matrixWorld);
    this.material.uniforms.breeze.value = time;
  }
  dispose() { this.removeFromParent(); this.material.dispose(); }
}
