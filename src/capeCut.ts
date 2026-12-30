import * as T from "three";

// The shape of the riding cape, before its folds.
const vector = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
// Where the cape's bone sits in the frame of the spine, in which this is drawn.
const bone = vector(0, .4402, .0425);

// Rings around the shoulder: along the neck, over the pauldron, down past the
// arm and to the hem. Each runs from the back edge (s = 0) to the front one,
// which crosses the shoulder and falls behind the hanging arm.
type Ring = readonly (readonly [number, number, number])[];
const rings: readonly Ring[] = [
  [[.012, .402, .130], [-.066, .458, .092], [-.122, .492, -.010], [-.116, .464, -.112], [-.084, .404, -.204]],
  [[.014, .330, .152], [-.140, .425, .142], [-.225, .462, -.015], [-.205, .425, -.140], [-.137, .350, -.250]],
  [[.016, .190, .168], [-.195, .300, .190], [-.340, .310, .015], [-.330, .300, -.130], [-.225, .250, -.240]],
  [[.026, -.160, .190], [-.200, -.130, .275], [-.410, -.080, .175], [-.450, -.060, .030], [-.370, -.030, -.060]],
  [[.050, -.700, .240], [-.170, -.690, .380], [-.410, -.620, .370], [-.530, -.570, .220], [-.430, -.580, .100]],
];
const heights = [0, .11, .24, .55, 1];
const curves = rings.map(ring => ring.map(p => vector(...p)));
// A cubic through points that need not be evenly spaced.
function through(points: readonly T.Vector3[], knots: readonly number[], x: number) {
  let i = 0;
  while (i < knots.length - 2 && x > knots[i + 1]) i++;
  const slope = (k: number) => {
    const a = Math.max(0, k - 1), b = Math.min(knots.length - 1, k + 1);
    return points[b].clone().sub(points[a]).divideScalar(knots[b] - knots[a]);
  };
  const h = knots[i + 1] - knots[i], f = (x - knots[i]) / h, g = f * f, c = g * f;
  return points[i].clone().multiplyScalar(2 * c - 3 * g + 1).addScaledVector(slope(i), h * (c - 2 * g + f))
    .addScaledVector(points[i + 1], 3 * g - 2 * c).addScaledVector(slope(i + 1), h * (c - g));
}
const quarters = [0, .25, .5, .75, 1];
// The cape without its folds, in the frame of its bone. The cloth moves this.
export function capeLine(s: number, t: number) {
  return through(curves.map(ring => through(ring, quarters, s)), heights, t).sub(bone);
}
