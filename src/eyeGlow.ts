import * as T from "three";
import { bestiary, bullForm, jackalForm, ramFolk, wolfFolk } from "./bestiary";
import { dayNight } from "./dayNight";
import { cyclopsTempo } from "./rules/cyclops";
import type { Entity } from "./rules/ecs";
import { attacksWith, isState } from "./rules/chimera";
import { hasHead } from "./rules/chimeraPose";
import { Attacking, chimera, Cyclops, cyclops, Enemy, Lion, Mind, Ram, Reeling, Temper } from "./rules/schema";
import { actOf, actShare } from "./rules/temper";

// Golden eyes give off a little light of their own, as an animal's do when they
// catch a fire. It tells what their owner is about to do:
//
//   calm ──► angrier ──► draws back to strike: flares ──► strikes ──► calm
//                        dazed, stumbling: nearly out       dead, blind: out
//
// There are two parts of it. The iris adds `eyeGlow` after the daylight has been
// taken into account, and around each eye hangs a small soft halo. By day hardly
// any of it shows.

// 0 leaves the eyes as they were. `flared` shows them as they are before a blow,
// for the study of eyes.
export const eyeShine = { value: 0, flared: false };

const { clamp, lerp, smoothstep } = T.MathUtils;
const gold = (hex: number) => new T.Color(hex);
// `halo` is how many times as wide as the eye its halo is.
interface Ember { readonly tint: T.Color; readonly calm: number; readonly halo: number }
// How bright each is while nothing stirs it. The ram keeps its sad old face.
const embers: Partial<Record<number, Ember>> = {
  [ramFolk]: { tint: gold(0xffa030), calm: .30, halo: 4.6 },
  [wolfFolk]: { tint: gold(0xffc838), calm: .50, halo: 4.6 },
  [jackalForm]: { tint: gold(0xffb02c), calm: .50, halo: 2.5 },
  [bullForm]: { tint: gold(0xff9226), calm: .42, halo: 2.5 },
};
export const emberOf = (form: number) => embers[form];
const giant: Ember = { tint: gold(0xff8a22), calm: .45, halo: 2.1 };
const heads: Partial<Record<number, Ember>> = { [Ram]: { tint: gold(0xffa030), calm: .40, halo: 1.9 }, [Lion]: { tint: gold(0xffb648), calm: .30, halo: 1.6 } };
export const giantEmber = giant, headEmber = (head: number) => heads[head];

const flare = 1.2, dull = .06;
// It rises over the whole of a windup, and fastest at its end.
const gathering = (calm: number, t: number) => lerp(calm, flare, clamp(t, 0, 1) ** 1.6);

export function beastHeat(e: Entity) {
  const form = Enemy.form[e], ember = embers[form];
  if (!ember) return 0;
  if (eyeShine.flared) return flare;
  const act = actOf(e), t = act ? actShare(e) : 0;
  if (act === "daze" || act === "stumble") return dull;
  if (Reeling.has(e)) return .4 * ember.calm;
  const calm = ember.calm + (Temper.has(e) ? .30 * Temper.grudge[e] + .35 * Temper.rage[e] : 0);
  if (Attacking.has(e)) {
    const { contactAt } = bestiary[form], cycle = Attacking.cycle[e];
    return cycle < contactAt ? gathering(calm, cycle / contactAt) : lerp(flare, calm, smoothstep(cycle, contactAt, 1));
  }
  if (act === "paw") return gathering(calm, t);
  if (act === "charge") return flare;
  if (act === "bellow" || act === "glare" || act === "howl") return lerp(calm, flare, .6 * Math.sin(Math.PI * t));
  return calm;
}
export function giantHeat() {
  if (!Cyclops.left[cyclops] || Cyclops.blind[cyclops]) return 0;
  if (eyeShine.flared) return flare;
  const state = Cyclops.state.of(cyclops), age = Cyclops.age[cyclops];
  if (state === "stunned" || state === "reel" || state === "clutch") return dull;
  if (state !== "attack") return giant.calm;
  const { windup, strike, recover } = cyclopsTempo[Cyclops.move.of(cyclops)];
  return age < windup ? gathering(giant.calm, age / windup) : lerp(flare, giant.calm, smoothstep(age, windup + strike, windup + strike + recover));
}
export function headHeat(head: number) {
  const ember = heads[head];
  if (!ember || !hasHead(head)) return 0;
  if (eyeShine.flared) return flare;
  return Mind.has(chimera) && attacksWith(head) && (isState("wind") || isState("rush")) ? flare : ember.calm;
}
// How much of it shows. Even at night it is a glint and no lamp, and daylight
// drowns most of that.
export const darkness = () => lerp(.07, .20, 1 - smoothstep(dayNight.uniform.value.solar.y, -.20, .34));

// How brightly one of them burns now. It catches quickly and dies down slowly.
export class EyeFire {
  private heat = 0;
  update(heat: number, dt: number) {
    const now = this.heat = T.MathUtils.damp(this.heat, heat, heat > this.heat ? 9 : 4, dt);
    return eyeShine.value * now * darkness();
  }
}

// All the halos on the field, in one draw.
const most = 64;
export class EyeHalos {
  readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;
  private readonly seats = new T.InstancedBufferAttribute(new Float32Array(4 * most), 4).setUsage(T.DynamicDrawUsage);
  private readonly tints = new T.InstancedBufferAttribute(new Float32Array(3 * most), 3).setUsage(T.DynamicDrawUsage);
  private readonly view = new T.Vector3();
  private count = 0;
  constructor() {
    const geometry = new T.InstancedBufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    geometry.setAttribute("seat", this.seats);
    geometry.setAttribute("tint", this.tints);
    geometry.instanceCount = 0;
    this.mesh = new T.Mesh(geometry, new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      vertexShader: /* glsl */`
        attribute vec4 seat;
        attribute vec3 tint;
        varying vec2 offset;
        varying vec3 color;
        void main(){
          offset=position.xy; color=tint;
          vec4 eye=viewMatrix*vec4(seat.xyz,1.);
          // In front of the brow and the cheek, which would cut it off.
          eye.xyz-=normalize(eye.xyz)*seat.w*1.1;
          eye.xy+=offset*seat.w;
          gl_Position=projectionMatrix*eye;
        }`,
      fragmentShader: /* glsl */`
        varying vec2 offset;
        varying vec3 color;
        void main(){
          float r2=dot(offset,offset);
          float glow=(.11*exp(-16.*r2)+.030*exp(-4.5*r2))*(1.-smoothstep(.45,1.,r2));
          gl_FragColor=vec4(color*glow,1.);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }
  begin() { this.count = 0; }
  // An eye at `at` that looks along `way`. From behind nothing of it is seen.
  add(at: T.Vector3, way: T.Vector3, radius: number, tint: T.Color, strength: number, camera: T.Vector3) {
    const facing = smoothstep(this.view.subVectors(camera, at).normalize().dot(way), -.05, .55), seen = strength * facing;
    if (seen < .004 || this.count === most) return;
    this.seats.setXYZW(this.count, at.x, at.y, at.z, radius);
    this.tints.setXYZ(this.count++, tint.r * seen, tint.g * seen, tint.b * seen);
  }
  end() {
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    this.seats.needsUpdate = this.tints.needsUpdate = this.count > 0;
  }
}
