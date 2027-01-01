import * as T from "three";
import { browShader } from "./brow";
import { daylightShader, dayNight } from "./dayNight";
import { noise } from "./soil";
import { groundY } from "./world";

// The flowers of spring, after the fields of the Sierra Nevada: poppies, lupine
// and goldfields from the foothills, shooting stars, penstemon and mule's ears
// from the high meadows. The colors are linear. Paintbrush is coral here and
// nothing is scarlet, because red belongs to blood.
const flora = {
  poppy: [.74, .245, .012], goldfields: [.72, .46, .025], creamCups: [.66, .60, .36], babyBlueEyes: [.150, .300, .620], owlsClover: [.36, .085, .34],
  shootingStar: [.50, .085, .27], aster: [.32, .22, .54], skyLupine: [.075, .105, .47], yarrow: [.62, .61, .55],
  lupine: [.150, .075, .44], penstemon: [.035, .070, .40], larkspur: [.24, .050, .40], mulesEars: [.68, .40, .022], alpineLily: [.72, .25, .025],
  paintbrush: [.62, .185, .085], fireweed: [.44, .070, .26], cornLily: [.58, .60, .46],
} as const;
type Species = keyof typeof flora;
// What grows together, the commonest first: in the short grass, and in the tall.
const fields: readonly (readonly [short: readonly Species[], tall: readonly Species[]])[] = [
  [["poppy", "skyLupine", "goldfields", "creamCups", "owlsClover"], ["lupine", "alpineLily", "mulesEars", "cornLily", "larkspur"]],
  [["babyBlueEyes", "goldfields", "aster", "yarrow", "poppy"], ["penstemon", "mulesEars", "larkspur", "paintbrush", "cornLily"]],
  [["shootingStar", "aster", "creamCups", "skyLupine", "goldfields"], ["paintbrush", "lupine", "fireweed", "mulesEars", "penstemon"]],
  [["goldfields", "owlsClover", "babyBlueEyes", "poppy", "yarrow"], ["mulesEars", "penstemon", "alpineLily", "larkspur", "cornLily"]],
  [["skyLupine", "poppy", "yarrow", "shootingStar", "goldfields"], ["larkspur", "alpineLily", "cornLily", "lupine", "mulesEars"]],
  [["owlsClover", "creamCups", "poppy", "babyBlueEyes", "aster"], ["lupine", "paintbrush", "mulesEars", "penstemon", "fireweed"]],
];
const share = [.34, .60, .78, .90, 1], across = 10;
const hash = (i: number, j: number, seed: number) => {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ h >>> 15, 0x85ebca6b);
  return ((h ^ h >>> 13) >>> 0) / 4294967296;
};

// How thickly flowers stand here, from none to one.
export function flowering(seed: number, x: number, z: number) {
  return T.MathUtils.smoothstep(.86 * noise(x * .095, z * .095, seed + 5101) + .14 * noise(x * .7, z * .7, seed + 5209), .47, .62);
}
// The color of the one that `chance` picks here, from 0 to 1 each. Each kind
// keeps to clumps, with a few of the others scattered among them.
export function flowerColor(seed: number, x: number, z: number, chance: number, tall: boolean, out: T.Color) {
  // Ragged borders, so that no field ends in a line.
  const [i, j] = cellAt((x + 5 * noise(x * .5, z * .5, seed + 77)) / across, (z + 5 * noise(x * .5, z * .5, seed + 78)) / across, seed);
  // Counted off this way, no two neighbors are alike.
  const kinds = fields[(((i + 2 * j + seed) % fields.length) + fields.length) % fields.length][Number(tall)];
  // Small flowers need more of their own kind around them to show from afar.
  const clump = tall ? 1.6 : 2.5, stray = tall ? .28 : .14;
  const [u, v] = cellAt(x / clump + .5 * noise(x * 1.3, z * 1.3, seed + 79), z / clump + .5 * noise(x * 1.3, z * 1.3, seed + 80), seed + 11);
  const pick = chance < stray ? chance / stray : hash(u, v, seed + 13);
  const [r, g, b] = flora[kinds[share.findIndex(most => pick <= most)]];
  return out.setRGB(r, g, b).multiplyScalar(.80 + .40 * (chance * 13.7 % 1));
}
// The cell of an uneven grid that a point belongs to.
const cell: [number, number] = [0, 0];
function cellAt(x: number, z: number, seed: number): readonly [number, number] {
  let nearest = Infinity;
  for (let j = Math.floor(z) - 1; j <= Math.floor(z) + 1; j++) for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; i++) {
    const d = (i + hash(i, j, seed) - x) ** 2 + (j + hash(i, j, seed + 1) - z) ** 2;
    if (d < nearest) { nearest = d; cell[0] = i; cell[1] = j; }
  }
  return cell;
}
// Bytes hold the square root, which keeps the dark tones apart.
export function paintFlower(to: T.InstancedBufferAttribute, i: number, { r, g, b }: T.Color, size: number) {
  to.setXYZW(i, Math.sqrt(r), Math.sqrt(g), Math.sqrt(b), size);
}
export function readFlower(from: T.InstancedBufferAttribute, i: number, out: T.Color) {
  return out.setRGB(from.getX(i) ** 2, from.getY(i) ** 2, from.getZ(i) ** 2);
}

export type Flower = { x: number; y: number; z: number; color: T.Color };
const capacity = 512, drag = 3.2, sink = 1.9, rest = 2.4;

// Petals fly only where something came down on flowers. They slow down at once,
// flutter to the ground and fade. All of it is worked out on the graphics card.
export class Petals {
  private readonly from = new T.InstancedBufferAttribute(new Float32Array(4 * capacity), 4).setUsage(T.DynamicDrawUsage);
  private readonly push = new T.InstancedBufferAttribute(new Float32Array(4 * capacity), 4).setUsage(T.DynamicDrawUsage);
  private readonly tint = new T.InstancedBufferAttribute(new Float32Array(4 * capacity), 4).setUsage(T.DynamicDrawUsage);
  private next = 0;
  private expires = 0;
  private readonly time = { value: 0 };
  readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;

  constructor() {
    const geometry = new T.InstancedBufferGeometry();
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    geometry.setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    geometry.setAttribute("from", this.from);
    geometry.setAttribute("push", this.push);
    geometry.setAttribute("tint", this.tint);
    geometry.instanceCount = 0;
    this.mesh = new T.Mesh(geometry, new T.ShaderMaterial({
      side: T.DoubleSide, uniforms: { daylight: dayNight.uniform, time: this.time },
      vertexShader: daylightShader + browShader + /* glsl */`
      attribute vec4 from; // where, and when
      attribute vec4 push; // how fast it is thrown, and seconds until it lands
      attribute vec4 tint;
      uniform float time;
      varying vec2 at;
      varying vec3 lit;
      void main() {
        float age=time-from.w, t=clamp(age,0.,push.w), own=tint.a, flown=(1.-exp(-${drag}*t))/${drag};
        vec3 p=from.xyz+vec3(push.x,push.y+${sink},push.z)*flown-vec3(0.,${sink}*t,0.);
        float loose=1.-exp(-3.*t);
        p.xz+=.13*loose*vec2(sin(4.1*t+own*40.),cos(3.4*t+own*61.))+vec2(.10,-.05)*t;
        float lies=smoothstep(push.w-.16,push.w,age);
        float a=own*50.+(5.+4.*fract(own*7.))*t, b=own*91.+(3.+5.*fract(own*13.))*t;
        vec3 n=normalize(mix(vec3(sin(a)*cos(b),cos(a),sin(a)*sin(b)),vec3(0.,1.,0.),lies)+vec3(0.,.001,0.));
        vec3 u=normalize(cross(n,vec3(cos(own*30.),.2,sin(own*30.)))), v=cross(n,u);
        float size=(.042+.032*fract(own*29.))*step(0.,age)*(1.-smoothstep(push.w+${rest}-.8,push.w+${rest},age));
        p+=(u*position.x*.72+v*position.y)*size+vec3(0.,.004*lies,0.);
        at=position.xy;
        lit=moonlit(tint.rgb)*(daylight.ambient+daylight.direct*(.30+.55*abs(dot(n,daylight.direction))));
        gl_Position=projectionMatrix*viewMatrix*vec4(p.x,p.y-fallAway(p.xz),p.z,1.);
      }`,
      fragmentShader: /* glsl */`
      varying vec2 at;
      varying vec3 lit;
      void main() {
        // Round at one end, drawn in to a point at the other.
        if(abs(at.x)>sqrt(max(0.,1.-at.y*at.y))*(.72+.28*at.y))discard;
        gl_FragColor=vec4(lit*(.80+.25*at.y),1.);
      }`,
    }));
    this.mesh.name = "Petals";
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  // Throw petals out of these flowers, away from the spot. `force` is 1 for a
  // sword slammed down, more for whatever is heavier.
  burst(at: { x: number; z: number }, flowers: readonly Flower[], force: number, time: number) {
    if (!flowers.length) return 0;
    const count = Math.min(Math.round(210 * Math.min(1.5, force)), 3 * flowers.length);
    for (let k = 0; k < count; k++) {
      const { x, y, z, color } = flowers[Math.floor(k * flowers.length / count)], i = this.next;
      this.next = (i + 1) % capacity;
      const angle = Math.atan2(z - at.z, x - at.x) + .9 * (Math.random() - .5), pace = force * (1.8 + 6 * Math.random()), up = force * (3.4 + 6.6 * Math.random());
      // When it comes down, by halving.
      let early = 0, late = 9;
      for (let n = 0; n < 16; n++) {
        const t = (early + late) / 2, height = y - groundY + (up + sink) * (1 - Math.exp(-drag * t)) / drag - sink * t;
        if (height > .015) early = t; else late = t;
      }
      this.from.setXYZW(i, x, y, z, time);
      this.push.setXYZW(i, pace * Math.cos(angle), up, pace * Math.sin(angle), late);
      this.tint.setXYZW(i, color.r, color.g, color.b, Math.random());
      this.expires = Math.max(this.expires, time + late + rest);
      this.mesh.geometry.instanceCount = Math.max(this.mesh.geometry.instanceCount, i + 1);
    }
    this.from.needsUpdate = this.push.needsUpdate = this.tint.needsUpdate = true;
    return count;
  }
  update(time: number) {
    this.time.value = time;
    this.mesh.visible = time < this.expires;
  }
}
