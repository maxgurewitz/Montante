// Everything a small dog has to say, made from scratch: folds that buzz and
// break, breath, and a mouth that opens and shuts around both, and its ears and
// feet. The pitches, hollows and timings are those of a real miniature dachshund.

// How many different takes there are of each noise.
export const houndTakes = {
  bark: 7, boof: 4, yip: 5, growl: 5, grumble: 4, talk: 5, whine: 5, howl: 3, yawn: 3, groan: 3, snore: 3,
  pant: 6, sniff: 4, snort: 3, lick: 4, sigh: 3, flap: 3, scratch: 3, claw: 8, pad: 6,
} as const;
export type HoundNoise = keyof typeof houndTakes;
export const houndNoises = Object.keys(houndTakes) as HoundNoise[];
export const houndHz = 24000;

const { sin, cos, exp, PI, max, min, abs, tanh, sqrt, floor, ceil } = Math, tau = 2 * PI;
// The folds are reckoned finer than the sound is kept, or a high cry whistles.
const fine = 2, hz = houndHz * fine;
type Curve = (u: number) => number;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
// Through these points, evenly spread over the sound.
const line = (...points: number[]): Curve => u => {
  const x = min(.99999, max(0, u)) * (points.length - 1), i = floor(x), t = x - i;
  return mix(points[i], points[i + 1], t * t * (3 - 2 * t));
};
// Through [when, what], for what happens at a certain moment.
const path = (...points: (readonly [number, number])[]): Curve => u => {
  let i = 0;
  while (i < points.length - 2 && u > points[i + 1][0]) i++;
  const [a, x] = points[i], [b, y] = points[i + 1], t = min(1, max(0, (u - a) / (b - a)));
  return mix(x, y, t * t * (3 - 2 * t));
};
const flat = () => 0;

// One hollow of the mouth: hertz, width, loudness.
type Hollow = readonly [Curve | number, number, Curve | number];
interface Call {
  seconds: number;
  // In hertz, and how loud the folds and the breath are.
  pitch: Curve;
  throat?: Curve;
  breath?: Curve;
  // How far the folds have lost their beat: hoarse at .3, a bark's blast at 1.
  break?: Curve;
  // How sharply they snap shut. A soft throat hums.
  edge?: number;
  waver?: readonly [rate: number, depth: number];
  mouth: readonly Hollow[];
  // How hard it is driven, and what comes back from the ground around it.
  drive?: number;
  echo?: number;
}
type Dice = (from: number, to: number) => number;

const calls: Partial<Record<HoundNoise, (dice: Dice, take: number) => Call>> = {
  // It begins as a growl behind shut teeth and bursts when the mouth opens.
  bark: (d, take) => {
    const big = take % 3 === 2 ? .62 : 1, top = d(590, 710) * mix(1, big, .85), open = d(.17, .25), seconds = d(.185, .25);
    return {
      seconds, pitch: path([0, d(170, 230)], [open * .8, d(400, 470) * big], [open + .04, top], [.72, top * d(.92, 1)], [1, top * d(.60, .75)]),
      throat: path([0, 0], [.05, .26], [open, .40], [open + .05, 1], [.52, .85], [.75, .22], [1, 0]),
      breath: path([0, .05], [open, .12], [open + .05, .95], [.5, .60], [.8, .16], [1, 0]),
      break: path([0, .30], [open, .40], [open + .04, d(.95, 1.25)], [.6, d(.8, 1.05)], [1, .5]),
      mouth: [[line(420, top * 1.06, top * 1.10, 560), 130, 1], [line(1050, d(1330, 1530), 1450, 1150), 190, path([0, .08], [open, .2], [open + .04, 1.15 * big], [1, .25])],
        [line(1900, d(2150, 2420), 2200), 260, path([0, .02], [open, .08], [open + .04, .95 * big], [1, .1])], [d(3500, 3900), 500, path([open, 0], [open + .04, .17 * big], [.6, .05], [1, 0])], [7300, 800, path([open, 0], [open + .06, .04], [.5, .01], [1, 0])]],
      edge: .9, drive: 2.1, echo: .16,
    };
  },
  // Under its breath, with the lips shut.
  boof: d => {
    const p = d(225, 300);
    return {
      seconds: d(.13, .18), pitch: path([0, p * .7], [.25, p], [1, p * .72]), throat: path([0, 0], [.16, 1], [.45, .55], [1, 0]),
      breath: path([0, .15], [.15, .45], [.5, .12], [1, 0]), break: line(.3, .55, .3), edge: .45,
      mouth: [[d(300, 360), 120, 1], [line(700, 880, 640), 200, .30], [1900, 400, .035]], drive: 1.6, echo: .12,
    };
  },
  yip: d => {
    const p = d(860, 1150);
    return {
      seconds: d(.10, .16), pitch: path([0, p * .55], [.28, p], [.55, p * d(.9, 1.05)], [1, p * .58]), throat: path([0, 0], [.14, .8], [.35, 1], [.7, .4], [1, 0]),
      breath: path([0, .1], [.2, .25], [.7, .10], [1, .02]), break: path([0, .3], [.3, .12], [1, .4]), edge: .7,
      mouth: [[p * 1.05, 210, 1], [d(2100, 2400), 260, .50], [3700, 420, .16], [6900, 800, .04]], drive: 1.6, echo: .14,
    };
  },
  // A rattle low in the throat that comes and goes with its lips.
  growl: (d, take) => {
    // Every third time it shows its teeth.
    const snarl = take % 3 === 1, p = d(78, 104), lips = d(.8, 1.2);
    return {
      seconds: d(.75, 1.25), pitch: line(p * .85, p, p * d(1.05, 1.25), p * d(.95, 1.1), p * .8), throat: line(0, d(.6, .9), 1, d(.7, 1), .6, 0),
      breath: line(0, .30, .45, .42, .20, 0), break: line(.45, .6, .75, .6, .5), edge: 1,
      mouth: [[line(280, 330, 370, 310), 100, 1], [d(640, 760), 160, .30], [line(1430, 1560, 1480), 190, snarl ? line(1.9, 2.3, 1.1, .5, .9, .2) : line(.35, .95 * lips, .45, 1.0 * lips, .60 * lips, .15)], [line(2150, 2330, 2200), 230, snarl ? line(1.8, 2.6, 1.3, .5, 1.0, .2) : line(.20, .70 * lips, .95 * lips, .40, .75 * lips, .10)], [3400, 420, snarl ? line(.7, .8, .3, .2) : .13]],
      waver: [d(17, 24), .05], drive: 2.0, echo: .07,
    };
  },
  // It has an opinion, and keeps its mouth shut.
  grumble: d => {
    const p = d(72, 96);
    return {
      seconds: d(.5, 1.1), pitch: line(p * 1.15, p, p * d(.95, 1.2), p * .85), throat: line(0, 1, d(.7, .95), .75, 0), breath: line(0, .12, .10, 0), break: line(.35, .5, .3), edge: .6,
      mouth: [[line(330, d(340, 420), 300), 75, 1], [860, 200, .06], [2400, 400, .012]], drive: 1.5, echo: .05,
    };
  },
  // Long vowels that swoop down and up again, like somebody complaining.
  talk: (d, take) => {
    // Or one great open-mouthed complaint, half yawn and half yell.
    if (take % 3 === 2) {
      const p = d(200, 235);
      return {
        seconds: d(.7, .95), pitch: line(p * 1.3, p * .95, p, p * 1.03, p * 1.06, p * 1.25, p * 1.6), throat: path([0, .3], [.12, .3], [.22, 1], [.6, .95], [.82, .55], [1, 0]), breath: path([0, .1], [.2, .30], [.6, .22], [1, .02]),
        break: path([0, .4], [.2, .6], [.5, .38], [.8, .45], [1, .1]), edge: 1, waver: [d(9, 12), .015],
        mouth: [[line(430, 720, 830, 800, 760), 130, 1], [line(1100, 1460, 1500, 1350), 190, .75], [line(2000, 2280, 2250, 2150), 220, line(.3, .8, .6, .3)], [4300, 500, .05]], drive: 1.8, echo: .12,
      };
    }
    const p = d(.92, 1.08), long = take % 2;
    return {
      seconds: long ? d(.75, 1.0) : d(.36, .5), pitch: long ? path([0, 840 * p], [.22, 670 * p], [.45, 520 * p], [.56, 335 * p], [.75, 355 * p], [1, 430 * p]) : path([0, 510 * p], [.2, 370 * p], [.45, 245 * p], [.7, 240 * p], [1, d(330, 420)]),
      throat: long ? line(0, .85, .9, .8, 1, .9, .6, 0) : line(0, 1, .9, .75, .6, 0), breath: line(.02, .10, .06, .14, .05, 0), break: long ? path([0, .06], [.48, .08], [.58, .6], [.74, .15], [1, .1]) : line(.12, .08, .25, .1),
      mouth: [[line(...(long ? [860, 780, 640, 430, 520, 460] : [560, 480, 380, 420, 440])), 130, 1], [line(1500, 1400, 1150, 950), 200, line(.16, .20, .08, .05)], [line(2180, 2100, 2240, 2120), 170, line(.60, .46, .26, .40, .06)], [3300, 350, .10], [5800, 700, .08]],
      edge: .75, waver: [d(8, 11), .012], drive: 1.5, echo: .08,
    };
  },
  // Through the nose, thin, and never quite steady.
  whine: (d, take) => {
    const p = d(720, 980), up = take % 2 ? 1 : -1;
    return {
      seconds: d(.45, .95), pitch: line(p * .86, p * (1 + .10 * up), p, p * (1 + .16 * up), p * (1 + .05 * up), p * .78), throat: line(0, .6, d(.7, 1), d(.5, .8), 1, .5, 0), breath: line(.02, .07, .05, .08, .05, 0),
      break: line(.05, .10, .04, .10, .2), edge: .3, waver: [d(7, 10), .018], mouth: [[p * 1.02, 240, 1], [1850, 260, .22], [2700, 300, .16], [4300, 600, .03]], drive: 1.2, echo: .06,
    };
  },
  // Up through a yodel's break, held with the lips drawn round, and let fall.
  howl: d => {
    const p = d(560, 640);
    return {
      seconds: d(1.7, 2.0), pitch: path([0, p * .48], [.10, p * .66], [.16, p * .96], [.36, p * 1.04], [.68, p], [.84, p * .93], [1, p * .55]), throat: path([0, 0], [.08, .7], [.2, 1], [.7, .9], [.88, .5], [1, 0]),
      breath: line(.03, .10, .06, .06, .09, .02), break: path([0, .3], [.14, .45], [.2, .06], [.8, .08], [1, .4]), edge: .6, waver: [d(5, 6.2), .013],
      mouth: [[line(520, 640, 620, 600, 480), 130, 1], [line(1000, 1250, 1180, 1050), 170, line(.2, .5, .32, .26, .1)], [2250, 280, line(.12, .26, .14, .10)], [3600, 500, .04]], drive: 1.5, echo: .22,
    };
  },
  // In with the breath, up into a squeak as the jaw opens, and out.
  yawn: d => {
    const p = d(780, 1080);
    return {
      seconds: d(.95, 1.2), pitch: path([0, p * .6], [.35, p * .8], [.58, p * 1.12], [.74, p * .7], [1, 260]), throat: path([0, 0], [.28, .05], [.5, .8], [.62, .7], [.78, .22], [1, 0]), breath: path([0, .05], [.2, .42], [.42, .22], [.6, .12], [.76, .5], [1, 0]),
      break: line(.1, .1, .18, .5, .7), edge: .45, waver: [9, .012], mouth: [[line(500, 780, 1080, 820, 480), 190, 1], [line(1500, 1900, 2300, 1500), 260, .40], [3600, 500, .14]], drive: 1.3, echo: .06,
    };
  },
  // Comfortable at last.
  groan: d => {
    const p = d(88, 120);
    return {
      seconds: d(.9, 1.4), pitch: line(p * 1.5, p * 1.15, p, p * .8), throat: line(0, .9, 1, .7, .4, 0), breath: line(0, .2, .16, .25, .3, 0), break: line(.2, .3, .5, .7), edge: .6,
      mouth: [[line(520, 680, 560, 380), 120, 1], [line(980, 1130, 1050, 900), 160, line(.2, .5, .4, .1)], [4100, 500, .03]], drive: 1.4, echo: .04,
    };
  },
  snore: d => {
    const p = d(70, 82);
    return {
      seconds: d(.8, 1.05), pitch: line(p, p * 1.03, p * .97, p * .92), throat: line(0, .9, 1, .85, .5, 0), breath: line(0, .5, .6, .4, .2, 0), break: line(.25, .15, .3), edge: .9,
      mouth: [[300, 90, 1], [line(560, 640, 520), 140, .30], [4700, 600, .05], [6100, 700, .06]], drive: 1.4, echo: .03,
    };
  },
  // In through the nose and out over the tongue.
  pant: d => {
    const turn = d(.40, .48), out = d(.7, 1);
    return {
      seconds: d(.24, .31), pitch: () => 200, breath: u => u < turn ? .55 * sin(PI * u / turn) ** 1.5 : out * sin(PI * min(1, (u - turn) / (1 - turn))) ** 1.3,
      mouth: [[path([0, 1500], [turn, 1700], [turn + .1, 780], [1, 620]), 320, 1], [path([0, 3300], [turn, 3500], [turn + .1, 1900], [1, 1700]), 520, .55], [5200, 1300, path([0, .5], [turn, .4], [turn + .1, .18], [1, .1])]],
    };
  },
  // Small quick draughts, each a little different.
  sniff: d => {
    const count = floor(d(3, 6)), size = Array.from({ length: count }, () => d(.45, 1)), at = size.map(() => d(-.12, .12));
    return {
      seconds: count * d(.115, .145), pitch: () => 200,
      breath: u => { const i = min(count - 1, floor(u * count)), v = (u * count - i - .5 - at[i]) / .36; return abs(v) < 1 ? size[i] * (1 - v * v) ** 2 * (v < 0 ? 1 : .8) : 0; },
      mouth: [[d(1500, 2100), 700, .55], [d(3600, 4600), 1400, 1], [7400, 2000, .6]],
    };
  },
  // It clears its nose.
  snort: d => ({
    seconds: d(.20, .28), pitch: path([0, d(150, 210)], [1, 75]), throat: path([0, 0], [.1, .30], [.5, .14], [1, 0]), breath: path([0, 0], [.05, 1], [.3, .5], [1, 0]), break: () => 1, edge: .8,
    mouth: [[520, 260, .7], [1700, 520, 1], [3900, 1100, .8], [7000, 1600, .3]], drive: 1.6, echo: .05,
  }),
  sigh: d => ({
    seconds: d(.8, 1.1), pitch: line(260, 200, 150), throat: line(0, .12, .05, 0, 0), breath: path([0, 0], [.10, 1], [.35, .55], [.7, .16], [1, 0]), break: () => .4, edge: .4,
    mouth: [[line(1300, 900, 600), 420, .8], [line(2700, 2100, 1700), 700, .7], [5200, 1500, .25]],
  }),
};

export function houndNoise(noise: HoundNoise, take = 0): Float32Array<ArrayBuffer> {
  let seed = (9001 + take * 7919 + houndNoises.indexOf(noise) * 104729) >>> 0;
  // From −1 to 1, and well stirred: a plain congruence hums in the breath.
  const random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 2147483648 - 1;
  };
  const dice: Dice = (from, to) => mix(from, to, .5 + .5 * random());
  const call = calls[noise]?.(dice, take);
  const out = call ? speak(call, random) : strike(noise, random, dice);
  // All of them peak alike. How loud they come out is up to the game.
  let peak = 0, slow = 0;
  for (let i = 0; i < out.length; i++) { slow += .008 * (out[i] - slow); out[i] = (out[i] - slow) * min(1, (out.length - 1 - i) / 160, i / (call ? 40 : 5)); }
  for (const x of out) peak = max(peak, abs(x));
  for (let i = 0; i < out.length; i++) out[i] *= .8 / (peak || 1);
  return out;
}

function speak(call: Call, random: () => number) {
  const { pitch, throat = flat, breath = flat, break: broken = flat, edge = .6, waver = [0, 0], drive = 1, echo = 0 } = call;
  const count = ceil(call.seconds * houndHz), out = new Float32Array(count + (echo ? ceil(.16 * houndHz) : 0));
  const hollows = call.mouth.map(([at, width, level], i) => ({ at, width, level, sign: i % 2 ? -1 : 1, a: 0, b: 0, gain: 0, x: 0, y: 0 }));
  const of = (value: Curve | number, u: number) => typeof value === "number" ? value : value(u);
  // One beat of the folds, each a little unlike the last.
  let phase = 1, beats = 0, stretch = 1, size = 1, wander = 0, drift = 0, last = 0, hoarse = 0, hum = 0;
  let loud = 0, air = 0, tone = 0, strain = 0;
  for (let i = 0; i < count * fine; i++) {
    const u = i / (count * fine);
    if (i % 32 === 0) {
      loud = throat(u); air = breath(u); hoarse = broken(u);
      strain += .10 * (random() - strain);
      loud *= max(.2, 1 + (.35 + .9 * hoarse) * strain);
      wander += .06 * (random() - wander);
      tone = pitch(u) * (1 + waver[1] * sin(tau * waver[0] * i / hz) + .05 * wander);
      for (const h of hollows) {
        const r = exp(-PI * h.width * (1 + .5 * hoarse) / hz), w = tau * of(h.at, u) / hz;
        h.a = 2 * r * cos(w); h.b = -r * r;
        h.gain = h.sign * of(h.level, u) * (1 - r) * sqrt(1 - 2 * r * cos(2 * w) + r * r);
      }
    }
    phase += tone * stretch / hz;
    if (phase >= 1) {
      phase %= 1; beats++;
      // Past a certain strain every other beat falls short, and then none is alike.
      drift = .6 * drift + .4 * random();
      stretch = 1 + .012 * random() + hoarse * hoarse * (.26 * random() + .22 * drift);
      size = 1 + .06 * random() - hoarse * (.42 * (beats % 2) + .28 * abs(random()));
    }
    // Air passes while they are apart, and stops at once when they meet.
    const shut = .66, flow = phase < shut ? sin(PI * (phase / shut) ** (1 + .9 * edge)) : 0;
    const pulse = flow - .42;
    // What the ear hears of it is the change, mixed with the hum of the chest.
    const snap = (pulse - hum) * (5 + 16 * edge) * 300 / (tone + 150);
    hum = pulse;
    const noise = random(), hiss = noise - .55 * last;
    last = noise;
    const source = loud * size * (.30 * (1 - .5 * edge) * pulse + 1.6 * snap) + .55 * (air * (1 - .55 * min(1, loud)) + air * min(1, loud) * 1.3 * flow + hoarse * loud * .9 * (.3 + flow)) * hiss;
    let sum = 0;
    for (const h of hollows) {
      const y = source * h.gain + h.a * h.x + h.b * h.y;
      h.y = h.x; h.x = y;
      sum += y;
    }
    out[floor(i / fine)] += sum / fine;
  }
  // Pressed as hard as the loudest moment allows.
  let peak = 1e-6;
  for (let i = 0; i < count; i++) peak = max(peak, abs(out[i]));
  for (let i = 0; i < count; i++) out[i] = tanh(drive * out[i] / peak);
  if (echo) {
    // The ground and whatever stands about give a little of it back.
    const dry = out.slice(0, count), taps = [.0071, .0113, .0191, .0277, .0393, .0531, .0697, .0887, .1093, .1317];
    let dull = 0;
    for (let i = 0; i < out.length; i++) {
      let back = 0;
      for (let k = 0; k < taps.length; k++) { const j = i - floor(taps[k] * houndHz); if (j >= 0 && j < count) back += dry[j] * exp(-22 * taps[k]) * (k % 3 === 1 ? -1 : 1); }
      dull += .38 * (back - dull);
      out[i] += echo * dull;
    }
  }
  return out;
}

// What it does with its ears, tongue and feet.
function strike(noise: HoundNoise, random: () => number, dice: Dice) {
  const seconds = { flap: dice(.72, .86), scratch: dice(.62, .74), lick: .17, claw: .06, pad: .075 }[noise as "flap"];
  const out = new Float32Array(ceil(houndHz * seconds));
  // Struck noise that rings at one pitch: `ring` is how long it lasts.
  const hit = (at: number, level: number, pitch: number, width: number, ring: number, rise = .0006) => {
    const from = max(0, floor(at * houndHz)), r = exp(-PI * width / houndHz), w = tau * min(pitch, 11000) / houndHz, a = 2 * r * cos(w), b = -r * r, gain = (1 - r) * sqrt(1 - 2 * r * cos(2 * w) + r * r) * sqrt(houndHz / width) * .5;
    let x = 0, y = 0;
    for (let i = 0; from + i < out.length; i++) {
      const t = i / houndHz, strength = (1 - exp(-t / rise)) * exp(-t / ring);
      if (t > rise * 4 && strength < .001) break;
      const next = random() * strength * gain + a * x + b * y;
      y = x; x = next;
      out[from + i] += level * next;
    }
  };
  if (noise === "claw") {
    // Two or three nails, hardly apart. Each is a hard little tick.
    const nails = floor(dice(2, 4)), body = dice(3300, 4700);
    for (let k = 0, at = 0; k < nails; k++, at += dice(.0015, .009)) {
      const level = k ? dice(.25, .75) : 1;
      hit(at, level, body * dice(.92, 1.1), 420, .0035, .0001);
      hit(at, level * .55, body * dice(1.5, 1.8), 900, .0020, .0001);
      hit(at, level * .14, dice(1500, 2100), 500, .004, .0002);
    }
  } else if (noise === "pad") {
    // The sole, soft and round, and the grit under it.
    hit(0, 1, dice(150, 230), 130, .016, .0016);
    hit(.001, .50, dice(420, 640), 330, .012, .001);
    hit(.002, .16, dice(1500, 2600), 1400, .011, .001);
    if (random() > 0) hit(dice(.014, .03), .07, dice(2600, 4200), 1500, .006, .001);
  } else if (noise === "lick") {
    // The tongue leaves the nose with a small wet smack.
    hit(0, .35, dice(900, 1300), 700, .035, .018);
    hit(dice(.075, .10), 1, dice(1900, 2600), 500, .006, .0002);
    hit(dice(.085, .11), .5, dice(3300, 4300), 900, .009, .0004);
  } else if (noise === "flap") {
    // Two long ears against the skull, one just after the other, fast and then slower.
    const beats = floor(dice(9, 12));
    for (let k = 0; k < beats; k++) {
      const at = seconds * .92 * (k / beats) ** 1.12, level = .35 + .65 * sin(PI * min(1, (k + 1) / beats * .9)) * dice(.8, 1.1);
      for (const [late, side] of [[0, 1], [dice(.014, .024), .7]]) {
        hit(at + late, level * side, dice(270, 380), 190, .013, .001);
        hit(at + late, level * side * .60, dice(1000, 1500), 700, .009, .0004);
        hit(at + late, level * side * .22, dice(3000, 4200), 1800, .006, .0003);
      }
      // The air they push.
      hit(at + .01, level * .10, 900, 900, .03, .012);
    }
  } else {
    // A hind foot at the ear: fur rakes, and the leg thumps the ground.
    const beats = floor(dice(7, 10));
    for (let k = 0; k < beats; k++) {
      const at = seconds * .9 * k / beats + dice(0, .008), level = dice(.65, 1);
      hit(at, .30 * level, dice(2100, 3300), 1700, .018, .008);
      hit(at + .022, .16 * level, dice(4300, 6000), 2300, .010, .005);
      hit(at + .034, .55 * level, dice(120, 170), 110, .014, .002);
    }
  }
  return out;
}
