import * as T from "three";
import { daylightShader, dayNight } from "./dayNight";
import { noise } from "./soil";
import { groundY } from "./world";

// The flowers of spring. The seed divides the land into drifts, each with one
// main colour and an accent, and leaves about half of the grass without any.
// None of them is red, which belongs to blood.
const violet = [.19, .055, .42], blue = [.050, .090, .42], pink = [.40, .060, .21], yellow = [.62, .37, .035], white = [.60, .58, .50];
const drifts = [[violet, yellow], [pink, white], [blue, white], [yellow, violet], [white, blue], [violet, pink]];
const across = 15;
const hash = (i: number, j: number, seed: number) => {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ h >>> 15, 0x85ebca6b);
  return ((h ^ h >>> 13) >>> 0) / 4294967296;
};

// How thickly flowers stand here, from none to one.
export function flowering(seed: number, x: number, z: number) {
  return T.MathUtils.smoothstep(.86 * noise(x * .095, z * .095, seed + 5101) + .14 * noise(x * .7, z * .7, seed + 5209), .47, .62);
}
// The colour of the one that `chance` picks here, from 0 to 1 each.
export function flowerColor(seed: number, x: number, z: number, chance: number, out: T.Color) {
  // Ragged borders, so that no drift ends in a line.
  const px = (x + 5 * noise(x * .5, z * .5, seed + 77)) / across, pz = (z + 5 * noise(x * .5, z * .5, seed + 78)) / across;
  let nearest = Infinity, own = 0;
  for (let j = Math.floor(pz) - 1; j <= Math.floor(pz) + 1; j++) for (let i = Math.floor(px) - 1; i <= Math.floor(px) + 1; i++) {
    const d = (i + hash(i, j, seed) - px) ** 2 + (j + hash(i, j, seed + 1) - pz) ** 2;
    if (d < nearest) { nearest = d; own = hash(i, j, seed + 2); }
  }
  const [main, accent] = drifts[Math.floor(own * drifts.length)], [r, g, b] = chance < .84 ? main : accent;
  return out.setRGB(r, g, b).multiplyScalar(.78 + .44 * (chance * 13.7 % 1));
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
      vertexShader: daylightShader + /* glsl */`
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
        lit=tint.rgb*(daylight.ambient+daylight.direct*(.30+.55*abs(dot(n,daylight.direction))));
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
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
