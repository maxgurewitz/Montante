import { type InstancedBufferAttribute, MathUtils } from "three";

// How blades go down. Without this they are flat in the picture after the one
// where something touched them. With it each goes from where it is seen to be to
// its new place. Under something heavy the blades close by go first and the
// others follow as the shock reaches them, and all go a little too far.
export const grassFall = { on: false };

// `rate` is how fast, and `sway` how much they swing about their new place.
// Long stalks take their time, and short stiff blades snap down.
export interface Give { rate: number; sway: number }
export const tallGive: Give = { rate: 16, sway: 18 }, shortGive: Give = { rate: 20, sway: 24 };

// How a stalk rises again, seconds after the last touch.
export const risen = (fold: number, since: number) => 1 - MathUtils.smoothstep(since, .4, 2.1 + 5.8 * fold);

const down = ({ rate, sway }: Give, shock: number, t: number) =>
  t <= 0 ? 0 : 1 - Math.exp(-(shock ? rate : 2 * rate) * t) * Math.cos(sway * shock * t);

// `track` is where a stalk is bound for: its bend and when it was touched.
// `fall` is where it was seen to be then, when it goes and under what shock.
export function bentNow(track: InstancedBufferAttribute, fall: InstancedBufferAttribute, k: number, now: number, give: Give) {
  const x = track.getX(k), z = track.getY(k), up = risen(Math.hypot(x, z), now - track.getZ(k)), s = down(give, fall.getW(k), now - fall.getZ(k));
  const u = fall.getX(k), v = fall.getY(k), bx = u + (x * up - u) * s, bz = v + (z * up - v) * s, most = Math.min(1, .99 / Math.max(.001, Math.hypot(bx, bz)));
  return [bx * most, bz * most] as const;
}
// Call this before the track is set. `far` is how far it stands from the blow,
// under which the first of them give way at once.
export function letFall(track: InstancedBufferAttribute, fall: InstancedBufferAttribute, k: number, now: number, give: Give, shock = 0, far = 0, phase = 0) {
  if (grassFall.on) {
    const [x, z] = bentNow(track, fall, k, now, give);
    fall.setXYZW(k, x, z, now + (shock ? Math.max(0, far - .2) / (4 + 8 * shock) * (1 + .15 * Math.sin(phase)) : 0), shock);
  } else if (fall.getZ(k)) fall.setXYZW(k, 0, 0, 0, 0);
  else return;
  fall.needsUpdate = true;
}

// The same for the shaders. The tip of a long stalk trails by `lag` seconds.
export const grassFallShader = /* glsl */`
  attribute vec4 fall; // bend that it falls from, when it goes, under what shock
  vec2 bentNow(vec2 goal,float now,float lag,vec2 give) {
    float t=max(0.,now-fall.z-lag*min(1.,fall.w));
    float s=1.-exp(-give.x*(fall.w>0. ? 1. : 2.)*t)*cos(give.y*fall.w*t);
    vec2 bend=mix(fall.xy,goal,s);
    return bend*min(1.,.99/max(.001,length(bend)));
  }
`;
export const giveShader = ({ rate, sway }: Give) => `vec2(${rate.toFixed(1)},${sway.toFixed(1)})`;
