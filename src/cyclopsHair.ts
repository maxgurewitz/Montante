import * as T from "three";
import { bodyShade, castShadeShader } from "./bodyShade";
import { baked } from "./baked";
import { bindOf, cyclopsFlesh, cyclopsLimbs, navelAt, rise as smooth, type Follow } from "./cyclopsBody";
import { cloudShader, cloudUniforms } from "./cloudLight";
import { looseFlesh } from "./cyclopsSurface";
import { dayNight, daylightShader } from "./dayNight";

// The body hair of the Mistaken Cyclops: over his back and shoulders, under his
// chin, in the pits of his arms, in a line up his stomach, and on the inside of
// his thighs. His lashes are hairs too, only thicker. Each hair is a ribbon of its own that turns to face the camera and
// thins to nothing. One that would be thinner than a pixel is drawn a pixel wide
// and fades instead, so the skin shows through. The hairs blend over the skin
// and hide nothing, and take the light of the skin that they grow from.
const { sin, cos, abs, exp, max, hypot, sign } = Math;

// Where his hair swings: his upper back, lower back, either armpit, belly
// and either thigh.
export const hairPlaces: readonly (readonly [number, number, number])[] = [[0, 3.75, -.70], [0, 2.85, -.60], [1.15, 3.15, 0], [-1.15, 3.15, 0], [0, 2.75, 1.05], [.36, 1.5, 0], [-.36, 1.5, 0]];
const segments = 4;

let seed = 1;
const chance = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ seed >>> 15, seed | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
interface Hair { root: T.Vector3; lie: T.Vector3; out: T.Vector3; long: number; lift: number; droop: number; wide: number; at: T.Vector3; follow?: Follow; seed?: number }

// How much grows at a place, and which way it lies while he stands.
function growth(x: number, y: number, z: number, n: T.Vector3, lie: T.Vector3) {
  const ax = abs(x);
  const pit = (1 - smooth(hypot((ax - 1.17) / .25, (y - 3.20) / .29, (z + .02) / .28), .60, 1.1)) * smooth(-n.y, -.45, .1);
  // Over his shoulders it covers whatever faces up as well as back, and thins
  // out down his arms, up his nape and over the top to the front.
  const high = smooth(y, 3.3, 3.75), reach = .8 * high;
  const back = smooth(-n.z + high * max(0, n.y), .05, .6) * smooth(y, 2.35, 3.05) * (1 - smooth(y, 4.32, 4.62)) * (1 - smooth(ax, .65 + reach, 1.15 + reach))
    * (1 - high * smooth(z, .0, .22)) * (.55 + .45 * max(exp(-((ax / .5) ** 2)), .6 * high));
  // Under his chin and down his throat, and never up over the jaw.
  const beard = smooth(z, -.14, .10) * smooth(y, 3.93, 4.16) * (1 - smooth(y, 4.38, 4.46)) * (1 - smooth(ax, .40, .52)) * max(smooth(-n.y, .1, .4), 1 - smooth(y, 4.34, 4.42));
  // Up from the belt, wider around the navel, and out over the breastbone.
  const wide = .075 + .13 * exp(-(((y - navelAt) / .24) ** 2)) + .16 * smooth(y, 3.15, 3.6);
  const line = smooth(n.z, .1, .6) * exp(-((ax / wide) ** 2)) * (1 - smooth(y, 3.45, 3.85));
  // The inside of either thigh, thinning out above the knee and round the front.
  const thigh = smooth(-n.x * sign(x), .05, .65) * smooth(y, 1.02, 1.42) * (1 - smooth(y, 1.95, 2.10)) * (1 - smooth(ax, .52, .70));
  const drift = .5 * sin(x * 6.1 + 1.7 * sin(y * 4.3)) + .35 * sin(y * 9.7 + x * 5);
  if (y < 2.05 && thigh > 0) {
    lie.set(.3 * drift, -1, -.45 + .5 * drift);
    return { many: thigh * 8, long: .16, lift: .55, droop: .5, wide: 1 };
  }
  if (beard > max(back, line)) {
    lie.set(.5 * drift, -1, .35 + .3 * drift);
    return { many: beard * 13, long: .20, lift: .75, droop: .8, wide: 1.05 };
  }
  if (pit > max(back, line)) {
    lie.set(-sign(x) * .1 + .3 * drift, -1, .25 * drift);
    return { many: pit * 14, long: .30, lift: .9, droop: 1.2, wide: 1.15 };
  }
  if (back > line) {
    lie.set(sign(x) * (.6 * high * smooth(ax, .6, 1.1) - .35 * smooth(ax, .05, .5)) + .45 * drift, -1, -.1 - .5 * high);
    return { many: back * 9, long: .17, lift: .55, droop: .45, wide: 1 };
  }
  lie.set(-sign(x) * .65 * smooth(ax, .02, .2) + .45 * drift, y < 3.1 ? .9 : .4, 0);
  return { many: line * 17, long: .14, lift: .6, droop: .35, wide: .95 };
}
function hairsOn(part: string) {
  const hairs: Hair[] = [], bind = bindOf(part), undo = bind.turn.clone().invert(), n = new T.Vector3(), lie = new T.Vector3(), off = new T.Vector3(), other = new T.Vector3();
  for (const sample of cyclopsFlesh().get(part) ?? []) {
    const [x, y, z] = sample.at;
    n.copy(sample.n).applyQuaternion(bind.turn);
    const { many, long, lift, droop, wide } = growth(x, y, z, n, lie);
    for (let left = many; left > 0; left--) {
      if (chance() > left) break;
      // No two lie quite alike, and a few are longer.
      other.copy(lie).normalize().add(off.set(chance() - .5, chance() - .5, chance() - .5).multiplyScalar(1.1));
      other.addScaledVector(n, -other.dot(n)).normalize().applyQuaternion(undo);
      off.set(chance() - .5, chance() - .5, chance() - .5).multiplyScalar(.06);
      off.addScaledVector(n, .010 - off.dot(n)).applyQuaternion(undo);
      hairs.push({ root: sample.p.clone().add(off), lie: other.clone(), out: sample.n, long: long * (.45 + .75 * chance() + .5 * chance() ** 4), lift: lift * (.5 + chance()), droop, wide,
        at: new T.Vector3(x, y, z), follow: sample.follow });
    }
  }
  return hairs;
}
// The brush at the end of his tail, from the tip of its last link.
function tuft(long: number) {
  const hairs: Hair[] = [];
  for (let i = 0; i < 900; i++) {
    const a = i * 2.39996, down = -long * (.48 + .55 * chance()), out = new T.Vector3(cos(a), 0, sin(a));
    hairs.push({ root: new T.Vector3(cos(a) * .030, down, sin(a) * .030), lie: new T.Vector3((chance() - .5) * .3, -1, (chance() - .5) * .3).normalize(), out,
      long: .22 + .24 * chance(), lift: .35 * chance(), droop: .3, wide: 1.5, at: new T.Vector3() });
  }
  return hairs;
}
// Lashes along the edge of a lid, in the frame of that lid. They grow in small
// tufts that come together at the tip, longest above and towards the corners,
// and fan out sideways. They leave the lid straight and then curl away from the eye.
function lashes(upper: boolean) {
  const hairs: Hair[] = [], tufts = upper ? 35 : 23, each = upper ? 8 : 5, r = cyclopsLimbs.eye + .046, away = upper ? 1 : -1;
  for (let i = 0; i < tufts; i++) {
    const u = (i + .5) / tufts * 2 - 1, long = (upper ? .38 + .10 * u * u : .17 + .05 * u * u) * (1 - .3 * smooth(abs(u), .86, 1)) * (.9 + .2 * chance()), lean = (chance() - .5) * .10;
    for (let k = 0; k < each; k++) {
      const spread = (k + .5) / each - .5, a = (u + spread * 1.9 / tufts) * Math.PI * .455, out = new T.Vector3(sin(a), 0, cos(a));
      const lie = new T.Vector3(.62 * u + lean - spread * .16, upper ? -1.05 : .25, .85).normalize();
      hairs.push({ root: out.clone().multiplyScalar(r).setY(-away * (.004 + .012 * chance())), lie, out: new T.Vector3(.45 * sin(a), 0, 1).normalize(), long: long * (1 - .5 * abs(spread) * chance()), lift: .60, droop: upper ? -2.5 : 1.0, wide: upper ? 4.8 : 3.2,
        at: new T.Vector3(0, 1.5, 0), seed: (Math.floor(chance() * 4) + .5 + .16 * (chance() - .5)) / 17.3 });
    }
  }
  return hairs;
}

const vertexShader = (loose: boolean) => /* glsl */`
${daylightShader}
${cloudShader}
${castShadeShader}
#include <fog_pars_vertex>
attribute vec4 root;       // and how long the hair is
attribute vec4 lie;        // the way it lies, and a number of its own
attribute vec3 outward;
attribute vec4 habit;      // how far it stands off, how it droops, its width, the joint that pulls it
attribute vec4 rest;       // where it was on him before he moved, and how much that joint pulls
${loose ? looseFlesh : ""}
uniform vec4 jointTurns[4];
uniform vec3 jointPivots[4];
uniform vec3 hairSway[${hairPlaces.length}];
uniform vec3 hairDown;     // which way is down, for this part of him
uniform float viewportHeight, decay, thicker;
varying vec4 strand;
varying float across;
vec3 turn(vec4 q, vec3 v) { return v + 2.*cross(q.xyz, cross(q.xyz, v) + q.w*v); }
void main() {
  float t=position.y, seed=lie.w, long_=root.w;
  vec3 from=root.xyz, along=lie.xyz, off=outward;
  if(rest.w>0.) {
    int slot=int(habit.w+.5);
    vec4 share=normalize(mix(vec4(0.,0.,0.,1.),jointTurns[slot],rest.w));
    from=jointPivots[slot]+turn(share,from-jointPivots[slot]);
    along=turn(share,along); off=turn(share,off);
  }
  ${loose ? "from+=loosened(root.xyz);" : ""}
  // Springs near the hair say how far it has swung.
  vec3 sway=vec3(0.); float sum=.0001;
  ${hairPlaces.map((p, i) => `{ vec3 d=rest.xyz-vec3(${p.map(n => n.toFixed(3)).join(",")}); float w=exp(-2.4*dot(d,d)); sway+=w*hairSway[${i}]; sum+=w; }`).join("\n  ")}
  sway/=sum;
  // It leaves the skin at a slant, and bends towards where it lies, its own
  // weight and the pull of the spring.
  vec3 base=normalize(along+habit.x*off);
  vec3 tip=normalize(along+.25*habit.x*off+habit.y*hairDown+sway*(7.+5.*seed));
  // Skin is in the way below.
  tip=normalize(tip-off*min(0.,dot(tip,off)-.06));
  vec3 side=normalize(cross(base,off));
  float curl=(fract(seed*17.3)-.5)*.34;
  vec3 bent=mix(base,tip,t)+side*curl*cos(t*4.2+seed*40.);
  vec3 point=from+long_*t*mix(base,tip,.5*t)+side*long_*curl*.24*(sin(t*4.2+seed*40.)-sin(seed*40.));
  vec4 worldAt=modelMatrix*vec4(point,1.);
  vec4 mvPosition=viewMatrix*worldAt;
  vec3 tangent=normalize(mat3(modelMatrix)*bent), axis=mat3(viewMatrix)*tangent, ray=normalize(mvPosition.xyz);
  vec3 width=cross(ray,axis);
  float pixel=-2.*mvPosition.z/(projectionMatrix[1][1]*viewportHeight);
  float taper=1.-.90*t*t;
  float radius=.0022*thicker*habit.z*(.7+.6*seed)*taper;
  // Never thinner than a pixel. What it gains in width it loses in strength.
  float drawn=max(radius,.62*pixel);
  mvPosition.xyz+=width*(position.x*drawn/max(length(width),.05));
  gl_Position=projectionMatrix*mvPosition;
  across=position.x;
  vec3 normal=normalize(mat3(modelMatrix)*off);
  vec2 shade=castShadeOnHair(worldAt.xyz,normal);
  float cloud=cloudSun(worldAt.xyz)*shade.x;
  float sun=cloud*skyDiffuse(dot(normal,daylight.direction));
  vec3 fill=daylight.ambient*(.59+.68*smoothstep(-.8,.9,normal.y));
  fill*=shade.y;
  // Kajiya and Kay: light runs along a hair as it does along a wire. One faint
  // band is the colour of the sun, and a wider one the colour of the hair.
  vec3 eye=normalize(cameraPosition-worldAt.xyz), halfway=normalize(eye+daylight.direction);
  float d1=dot(normalize(tangent+.10*normal),halfway), d2=dot(normalize(tangent-.16*normal),halfway);
  float gloss=pow(sqrt(max(0.,1.-d1*d1)),70.), glow=pow(sqrt(max(0.,1.-d2*d2)),18.);
  vec3 dye=mix(vec3(.016,.011,.009),vec3(.066,.047,.034),seed*seed);
  vec3 color=dye*(1.25*fill+.62*sun*daylight.direct)+(dye*glow*.55+vec3(.012,.010,.008)*gloss)*sun*daylight.direct;
  // Light comes through a hair with the sun behind it, but not through him, so
  // only the hairs along his outline glow.
  color+=dye*vec3(1.5,1.,.65)*daylight.direct*cloud*.09*pow(max(0.,dot(-eye,daylight.direction)),4.)*smoothstep(.45,.05,dot(normal,eye));
  float cover=min(1.,radius/drawn);
  strand=vec4(color,.88*cover*smoothstep(0.,.10,t)*(1.-.75*smoothstep(.55,1.,t))*smoothstep(.45,.05,decay));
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

// Beyond this many metres some hairs are left out, and the rest are wider.
const fullHair = 7;
const shapes = new Map<string, T.InstancedBufferGeometry>();
function shape(part: string, tailLink: number) {
  let geometry = shapes.get(part);
  if (!geometry) shapes.set(part, geometry = baked("cyclops/hair/" + part, () => grow(part, tailLink)));
  return geometry;
}
function grow(part: string, tailLink: number) {
  seed = 9127 + part.length * 131;
  const hairs = part === "tuft" ? tuft(tailLink) : part.endsWith("Lid") ? lashes(part === "upperLid") : hairsOn(part);
  // In no order, so that the first few are spread as evenly as all of them.
  for (let i = hairs.length - 1; i > 0; i--) { const j = Math.floor(chance() * (i + 1)); [hairs[i], hairs[j]] = [hairs[j], hairs[i]]; }
  const geometry = new T.InstancedBufferGeometry();
  const strip: number[] = [], index: number[] = [];
  for (let i = 0; i <= segments; i++) strip.push(-1, i / segments, 0, 1, i / segments, 0);
  for (let i = 0; i < segments * 2; i += 2) index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
  geometry.setAttribute("position", new T.Float32BufferAttribute(strip, 3));
  geometry.setIndex(index);
  const add = (name: string, size: number, of: (h: Hair) => number[]) => geometry.setAttribute(name, new T.InstancedBufferAttribute(Float32Array.from(hairs.flatMap(of)), size));
  add("root", 4, h => [...h.root.toArray(), h.long]);
  add("lie", 4, h => [...h.lie.toArray(), h.seed ?? chance()]);
  add("outward", 3, h => h.out.toArray());
  add("habit", 4, h => [h.lift, h.droop, h.wide, h.follow?.slot ?? 0]);
  add("rest", 4, h => [...h.at.toArray(), h.follow?.weight ?? 0]);
  geometry.instanceCount = geometry.userData.hairs = hairs.length;
  return geometry;
}

// The hair on one part of him. It shares the turns of the joints with the skin.
export class CyclopsHair {
  readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;
  readonly sway = hairPlaces.map(() => new T.Vector3());
  readonly down = new T.Vector3(0, -1, 0);
  constructor(part: string, joints: Record<string, T.IUniform>, decay: T.IUniform<number>, tailLink = 0) {
    const material = new T.ShaderMaterial({
      uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), daylight: dayNight.uniform, ...cloudUniforms, bodyShade, viewportHeight: { value: 1 }, thicker: { value: 1 }, decay,
        hairSway: { value: this.sway }, hairDown: { value: this.down }, jointTurns: joints.jointTurns, jointPivots: joints.jointPivots,
        ...joints.fleshAt && { fleshAt: joints.fleshAt, fleshSway: joints.fleshSway } },
      vertexShader: vertexShader(!!joints.fleshAt), fragmentShader, transparent: true, depthWrite: false, fog: true, side: T.DoubleSide, forceSinglePass: true,
    });
    this.mesh = new T.Mesh(shape(part, tailLink), material);
    this.mesh.name = `cyclops hair ${part}`;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    const viewport = new T.Vector4(), at = new T.Vector3(), eye = new T.Vector3(), { geometry } = this.mesh;
    this.mesh.onBeforeRender = (renderer, _scene, camera) => {
      material.uniforms.viewportHeight.value = renderer.getCurrentViewport(viewport).w;
      const away = at.setFromMatrixPosition(this.mesh.matrixWorld).distanceTo(eye.setFromMatrixPosition(camera.matrixWorld)), kept = part.endsWith("Lid") ? 1 : Math.min(1, Math.max(.12, (fullHair / away) ** 1.6));
      geometry.instanceCount = Math.ceil(geometry.userData.hairs * kept);
      material.uniforms.thicker.value = 1 / kept;
    };
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.material.dispose(); }
}
