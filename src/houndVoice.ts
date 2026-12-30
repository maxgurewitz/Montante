// Everything a small dog has to say, made from scratch: a buzzing throat and
// breath through a short muzzle, the tag on its collar, and its ears and feet.

export const houndNoises = ["bark", "yip", "growl", "whine", "howl", "yawn", "pant", "sniff", "sigh", "jingle", "flap", "scratch", "patter"] as const;
export type HoundNoise = typeof houndNoises[number];
export const houndHz = 24000;
const { sin, cos, exp, PI, max, min, abs, tanh } = Math, tau = 2 * PI;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
// Through these points, evenly spread over the sound.
const line = (...points: number[]) => (u: number) => {
  const x = min(.99999, max(0, u)) * (points.length - 1), i = Math.floor(x), t = x - i;
  return mix(points[i], points[i + 1], t * t * (3 - 2 * t));
};
const flat = () => 0;

interface Call {
  seconds: number;
  // In hertz, and how loud the throat and the breath are, from start to end.
  pitch(u: number): number;
  throat?(u: number): number;
  breath?(u: number): number;
  // How hoarse it is, and how much the pitch wavers.
  rough?: number;
  waver?: number;
  // The hollows of the mouth: [hertz, width, loudness].
  mouth: readonly (readonly [number, number, number])[];
}
const muzzle = [[760, 130, 1], [1720, 220, .7], [3100, 380, .35]] as const, open = [[980, 170, 1], [2050, 260, .8], [3700, 450, .45]] as const;
const closed = [[430, 90, 1], [1250, 220, .28], [2600, 420, .10]] as const, nose = [[1500, 900, .6], [3900, 1600, 1]] as const;

const calls: Partial<Record<HoundNoise, (v: number) => Call>> = {
  bark: v => ({ seconds: .17 + .02 * v, pitch: line(360 - 25 * v, 690 - 60 * v, 520, 300), throat: line(0, 1, .9, .35, 0), breath: line(.5, .5, .3, .2, 0), rough: .5, mouth: open }),
  yip: v => ({ seconds: .12 + .02 * v, pitch: line(720, 1290 + 120 * v, 1060, 760), throat: line(0, 1, .7, 0), breath: line(.1, .12, .05, 0), rough: .10, mouth: open }),
  growl: v => ({ seconds: 1.05 + .2 * v, pitch: line(92, 112 + 8 * v, 104, 88), throat: line(0, .8, 1, .8, 0), breath: line(0, .4, .5, .3, 0), rough: .85, mouth: closed }),
  whine: v => ({ seconds: .62 + .22 * v, pitch: line(640, 980 + 90 * v, 900, 1040, 690), throat: line(0, .7, 1, .6, 0), breath: line(0, .06, .05, .06, 0), waver: .025, mouth: closed }),
  howl: v => ({ seconds: 2.0, pitch: line(300, 520, 590 + 30 * v, 575, 560, 380), throat: line(0, .8, 1, 1, .7, 0), breath: line(0, .08, .06, .06, .1, 0), rough: .06, waver: .016, mouth: muzzle }),
  // In with the breath, up into a squeak, and out.
  yawn: v => ({ seconds: 1.05, pitch: line(480, 640, 1220 + 130 * v, 840, 420), throat: line(0, .12, .85, .35, 0), breath: line(.12, .5, .25, .6, 0), waver: .012, mouth: open }),
  pant: v => ({ seconds: .27, pitch: () => 200, throat: flat, breath: u => (u < .45 ? sin(PI * u / .45) * .8 : u > .52 ? sin(PI * (u - .52) / .48) * (.55 + .1 * v) : 0), mouth: muzzle }),
  sniff: v => ({ seconds: .44, pitch: () => 200, throat: flat, breath: u => max(0, sin(PI * (3 + v) * u)) ** 2 * (1 - .4 * u) * (Math.floor((3 + v) * u) % 2 && v < 0 ? 0 : 1), mouth: nose }),
  sigh: () => ({ seconds: .85, pitch: line(260, 210, 170), throat: line(0, .10, .05, 0), breath: line(0, .9, .5, .2, 0), mouth: closed }),
};

export function houndNoise(noise: HoundNoise, variant = 0): Float32Array<ArrayBuffer> {
  let seed = 9001 + variant * 7919 + houndNoises.indexOf(noise) * 104729;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1);
  const call = calls[noise]?.(variant);
  const out = call ? speak(call, random) : knock(noise, variant, random);
  // All of them peak alike. How loud they come out is up to the game.
  let peak = 0;
  const middle = out.reduce((sum, x) => sum + x, 0) / out.length;
  for (let i = 0; i < out.length; i++) out[i] -= middle;
  for (const x of out) peak = max(peak, abs(x));
  for (let i = 0; i < out.length; i++) out[i] *= .8 / (peak || 1) * min(1, (out.length - i) / 120, i / 24);
  return out;
}

function speak({ seconds, pitch, throat = flat, breath = flat, rough = 0, waver = 0, mouth }: Call, random: () => number) {
  const out = new Float32Array(Math.ceil(seconds * houndHz));
  const hollows = mouth.map(([hz, width, level]) => {
    const r = exp(-PI * width / houndHz);
    return { a: 2 * r * cos(tau * hz / houndHz), b: -r * r, gain: level * (1 - r), x: 0, y: 0 };
  });
  let phase = 0, jitter = 0, last = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / houndHz, u = i / out.length;
    jitter += .02 * (random() - jitter);
    phase += pitch(u) * (1 + waver * sin(tau * 6.4 * t) + rough * 1.2 * jitter) / houndHz;
    const p = phase % 1;
    // The folds part slowly and snap shut. A hoarse throat skips beats.
    const pulse = (p < .62 ? sin(PI * p / .62) ** 2 : 0) - .31, beat = 1 - rough * .55 * (Math.floor(phase) % 2);
    const air = random(), source = 2.4 * pulse * throat(u) * beat + breath(u) * (.55 + .45 * rough * (p < .5 ? 1 : 0)) * (air - .4 * last);
    last = air;
    let sum = 0;
    for (const f of hollows) {
      const y = source * f.gain + f.a * f.x + f.b * f.y;
      f.y = f.x; f.x = y;
      sum += y;
    }
    out[i] = tanh(1.6 * sum);
  }
  return out;
}

function knock(noise: HoundNoise, variant: number, random: () => number) {
  const out = new Float32Array(Math.ceil(houndHz * ({ jingle: .42, flap: .80, scratch: .75, patter: .035 }[noise as "jingle"] ?? .1)));
  const strike = (at: number, seconds: number, sound: (t: number) => number) => {
    const from = Math.floor(at * houndHz), count = min(out.length - from, Math.ceil(seconds * houndHz));
    for (let i = 0; i < count; i++) out[from + i] += sound(i / houndHz) * min(1, i / 12);
  };
  if (noise === "jingle") {
    // A brass tag against its ring.
    for (let k = 0; k < 4; k++) {
      const lift = 1 + .035 * random() + .02 * variant, level = [1, .55, .7, .3][k] * (.85 + .15 * random());
      strike([0, .055, .12, .20][k] + .012 * abs(random()), .2, t => level * (sin(tau * 3270 * lift * t) * exp(-26 * t) + .7 * sin(tau * 5130 * lift * t) * exp(-34 * t)
        + .45 * sin(tau * 7480 * lift * t) * exp(-48 * t)));
    }
  } else if (noise === "patter") {
    // One small claw and pad.
    let low = 0;
    strike(0, .035, t => { low += .35 * (random() - low); return low * exp(-150 * t) + .16 * sin(tau * (1900 + 240 * variant) * t) * exp(-420 * t); });
  } else {
    // Ears against the skull, or a hind foot in the fur behind them.
    const ears = noise === "flap", beats = ears ? 9 : 7, soft = ears ? .10 : .42;
    for (let k = 0; k < beats; k++) {
      let low = 0;
      const level = (ears ? sin(PI * (k + .7) / beats) : 1) * (.8 + .2 * random());
      strike(k * out.length / houndHz / beats, .075, t => { low += soft * (random() - low); return level * low * sin(PI * min(1, t / .07)) * (ears ? exp(-22 * t) * 2 : 1); });
    }
  }
  return out;
}
