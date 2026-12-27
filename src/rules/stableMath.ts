// Browsers may round the last digit of a sine differently. Two copies of the
// game would then drift apart, slowly at first. These versions only use
// operations every machine must round the same way (+ - * / and square root),
// and replace the built-in ones for the whole page, three.js included. Import
// this before anything that computes. The method is the classic fdlibm one.
const { abs, floor, round, sqrt } = Math;
const double = new Float64Array(1), words = new Uint32Array(double.buffer);
const halfPi = 1.5707963267948966, piLow = 1.2246467991473532e-16;

function sinKernel(x: number, y: number) {
  const z = x * x, v = z * x;
  const r = 8.33333333332248946124e-03 + z * (-1.98412698298579493134e-04 + z * (2.75573137070700676789e-06 +
    z * (-2.50507602534068634195e-08 + z * 1.58969099521155010221e-10)));
  return x - ((z * (.5 * y - v * r) - y) - v * -1.66666666666666324348e-01);
}
function cosKernel(x: number, y: number) {
  const z = x * x, w = z * z;
  const r = z * (4.16666666666666019037e-02 + z * (-1.38888888888741095749e-03 + z * 2.48015872894767294178e-05)) +
    w * w * (-2.75573143513906633035e-07 + z * (2.08757232129817482790e-09 + z * -1.13596475577881948265e-11));
  const half = .5 * z, rest = 1 - half;
  return rest + (((1 - rest) - half) + (z * r - x * y));
}

// Subtract whole quarter turns in three pieces, keeping what rounding loses.
let near = 0, tail = 0;
function reduce(x: number) {
  if (abs(x) > 1e6) x %= 2 * Math.PI;
  const n = round(x * .636619772367581343076);
  const first = x - n * 1.57079632673412561417, step = n * 6.07710050630396597660e-11;
  const rest = first - step;
  const lost = n * 2.02226624879595063154e-21 - ((first - rest) - step);
  near = rest - lost;
  tail = (rest - near) - lost;
  return n & 3;
}
function sin(x: number) {
  if (abs(x) < .785) return abs(x) < 1e-8 ? x : sinKernel(x, 0);
  if (!Number.isFinite(x)) return NaN;
  switch (reduce(x)) {
    case 0: return sinKernel(near, tail);
    case 1: return cosKernel(near, tail);
    case 2: return -sinKernel(near, tail);
    default: return -cosKernel(near, tail);
  }
}
function cos(x: number) {
  if (abs(x) < .785) return cosKernel(x, 0);
  if (!Number.isFinite(x)) return NaN;
  switch (reduce(x)) {
    case 0: return cosKernel(near, tail);
    case 1: return -sinKernel(near, tail);
    case 2: return -cosKernel(near, tail);
    default: return sinKernel(near, tail);
  }
}
function tan(x: number) {
  if (abs(x) < 1e-8) return x;
  return sin(x) / cos(x);
}

function atanOf(x: number) {
  const z = x * x, w = z * z;
  return x * (z * (3.33333333333329318027e-01 + w * (1.42857142725034663711e-01 + w * (9.09088713343650656196e-02 +
    w * (6.66107313738753120669e-02 + w * (4.97687799461593236017e-02 + w * 1.62858201153657823623e-02))))) +
    w * (-1.99999999998764832476e-01 + w * (-1.11111104054623557880e-01 + w * (-7.69187620504482999495e-02 +
    w * (-5.83357013379057348645e-02 + w * -3.65315727442169155270e-02)))));
}
function atan(x: number) {
  if (x !== x) return NaN;
  const a = abs(x);
  let angle: number;
  if (a < .4375) return a < 1e-8 ? x : x - atanOf(x);
  if (a > 1e19) angle = halfPi;
  else if (a < .6875) { const t = (2 * a - 1) / (2 + a); angle = 4.63647609000806093515e-01 - ((atanOf(t) - 2.26987774529616870924e-17) - t); }
  else if (a < 1.1875) { const t = (a - 1) / (a + 1); angle = 7.85398163397448278999e-01 - ((atanOf(t) - 3.06161699786838301793e-17) - t); }
  else if (a < 2.4375) { const t = (a - 1.5) / (1 + 1.5 * a); angle = 9.82793723247329054082e-01 - ((atanOf(t) - 1.39033110312309984516e-17) - t); }
  else { const t = -1 / a; angle = halfPi - ((atanOf(t) - 6.12323399573676603587e-17) - t); }
  return x < 0 ? -angle : angle;
}
const negative = (x: number) => x < 0 || (x === 0 && 1 / x < 0);
function atan2(y: number, x: number) {
  if (x !== x || y !== y) return NaN;
  const down = negative(y), back = negative(x);
  if (y === 0) return back ? (down ? -Math.PI : Math.PI) : y;
  if (x === 0) return down ? -halfPi : halfPi;
  const angle = abs(y) === Infinity ? (abs(x) === Infinity ? halfPi / 2 : halfPi) : atan(abs(y / x));
  const turned = back ? Math.PI - (angle - piLow) : angle;
  return down ? -turned : turned;
}
function asin(x: number) { return abs(x) > 1 ? NaN : x === 0 ? x : atan2(x, sqrt((1 - x) * (1 + x))); }
function acos(x: number) { return abs(x) > 1 ? NaN : 2 * atan2(sqrt(1 - x), sqrt(1 + x)); }

function scale(x: number, k: number) {
  while (k > 1023) { x *= 8.98846567431158e307; k -= 1023; }
  while (k < -1022) { x *= 2.2250738585072014e-308; k += 1022; }
  words[0] = 0;
  words[1] = (k + 1023) << 20;
  return x * double[0];
}
function expRest(x: number) {
  const t = x * x;
  return x - t * (1.66666666666666019037e-01 + t * (-2.77777777770155933842e-03 + t * (6.61375632143793436117e-05 +
    t * (-1.65339022054652515390e-06 + t * 4.13813679705723846039e-08))));
}
function exp(x: number) {
  if (x !== x) return NaN;
  if (x > 709.782712893384) return Infinity;
  if (x < -745.1332191019411) return 0;
  const k = round(x * 1.44269504088896338700);
  const high = x - k * 6.93147180369123816490e-01, low = k * 1.90821492927058770002e-10;
  const r = high - low, c = expRest(r);
  return scale(1 - ((low - (r * c) / (2 - c)) - high), k);
}
function expm1(x: number) {
  if (abs(x) > .34) return exp(x) - 1;
  if (abs(x) < 1e-9) return x;
  const c = expRest(x);
  return x + x * c / (2 - c);
}
function log(x: number) {
  if (x !== x || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return x;
  let k = 0;
  if (x < 2.2250738585072014e-308) { x *= 18014398509481984; k = -54; }
  double[0] = x;
  const high = words[1] + (0x3ff00000 - 0x3fe6a09e);
  k += (high >>> 20) - 0x3ff;
  words[1] = (high & 0xfffff) + 0x3fe6a09e;
  const f = double[0] - 1, half = .5 * f * f, s = f / (2 + f), z = s * s, w = z * z;
  const r = z * (6.666666666666735130e-01 + w * (2.857142874366239149e-01 + w * (1.818357216161805012e-01 + w * 1.479819860511658591e-01))) +
    w * (3.999999999940941908e-01 + w * (2.222219843214978396e-01 + w * 1.531383769920937332e-01));
  return s * (half + r) + k * 1.90821492927058770002e-10 - half + f + k * 6.93147180369123816490e-01;
}
function log1p(x: number) {
  if (abs(x) > 1e-4) return log(1 + x);
  return x - x * x * (.5 - x * (1 / 3 - x * .25));
}
function pow(x: number, y: number) {
  if (y === 2) return x * x;
  if (y === .5) return sqrt(x);
  if (y === 0) return 1;
  if (x !== x || y !== y) return NaN;
  if (floor(y) === y && abs(y) <= 1024) {
    let result = 1;
    for (let n = abs(y), square = x; n; n = floor(n / 2), square *= square) if (n % 2) result *= square;
    return y < 0 ? 1 / result : result;
  }
  if (x === 0) return y > 0 ? 0 : Infinity;
  if (x < 0) return NaN;
  return exp(y * log(x));
}
function cbrt(x: number) {
  if (!x || !Number.isFinite(x)) return x;
  const a = abs(x);
  let root = exp(log(a) / 3);
  root -= (root * root * root - a) / (3 * root * root);
  return x < 0 ? -root : root;
}
function hypot(...sides: number[]) {
  let sum = 0;
  for (const side of sides) sum += side * side;
  return sqrt(sum);
}
function tanh(x: number) {
  if (abs(x) > 22) return x < 0 ? -1 : 1;
  const t = expm1(2 * abs(x)), size = t / (t + 2);
  return x < 0 ? -size : size;
}
const sinh = (x: number) => { const t = expm1(abs(x)), s = .5 * (t + t / (t + 1)); return x < 0 ? -s : s; };
const cosh = (x: number) => { const t = exp(abs(x)); return .5 * (t + 1 / t); };
const log2 = (x: number) => log(x) * 1.4426950408889634, log10 = (x: number) => log(x) * .4342944819032518;

export const stable = { sin, cos, tan, asin, acos, atan, atan2, exp, expm1, log, log1p, log2, log10, pow, cbrt,
  hypot: (a: number, b = 0, c = 0, ...more: number[]) => more.length ? hypot(a, b, c, ...more) : sqrt(a * a + b * b + c * c),
  sinh, cosh, tanh };
Object.assign(Math, stable);
