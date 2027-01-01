import { Box3, type BufferAttribute, type BufferGeometry, type InterleavedBufferAttribute, Vector3 } from "three";

type Cell = {
  bounds: Box3; indices: number[]; sum: Vector3;
  // A few samples that stand for all of them, as far from each other as can be,
  // and how many each of them stands for.
  few: number[]; many: number[];
};
const fewest = 8, oneIn = 3;
const byGeometry = new WeakMap<BufferGeometry, Cell[]>();

// Rigs share immutable rest-pose geometry. Index it during preparation so
// narrow blade sweeps and spatter rays visit only the cells they overlap.
export function prepareSkinCells(geometry: BufferGeometry) {
  const centers = geometry.getAttribute("center");
  if (centers.count < 256 || byGeometry.has(geometry)) return;
  const bounds = geometry.boundingBox!;
  const size = bounds.getSize(new Vector3()), p = new Vector3();
  // Aim for roughly 48 samples per cell and keep every axis below 64 bins.
  const width = Math.max(1e-6, size.length() / 32, Math.cbrt(size.x * size.y * size.z * 48 / centers.count));
  const cells = new Map<number, Cell>();
  for (let i = 0; i < centers.count; i++) {
    p.fromBufferAttribute(centers, i);
    const key = Math.floor((p.x - bounds.min.x) / width) +
      64 * Math.floor((p.y - bounds.min.y) / width) +
      4096 * Math.floor((p.z - bounds.min.z) / width);
    let cell = cells.get(key);
    if (!cell) {
      cell = {bounds: new Box3(), indices: [], sum: new Vector3(), few: [], many: []};
      cells.set(key, cell);
    }
    cell.indices.push(i);
    cell.bounds.expandByPoint(p);
    cell.sum.add(p);
  }
  const middle = bounds.getCenter(new Vector3());
  for (const cell of cells.values()) spread(cell, centers, middle);
  byGeometry.set(geometry, [...cells.values()]);
}
// The sample farthest from the middle of the part comes first, so that an
// outline keeps its width. Each of the others is the farthest from all before it.
function spread(cell: Cell, centers: BufferAttribute | InterleavedBufferAttribute, middle: Vector3) {
  const { indices, few, many } = cell, wanted = Math.max(fewest, Math.ceil(indices.length / oneIn));
  if (indices.length <= wanted) { cell.few = indices; cell.many = indices.map(() => 1); return; }
  const points = indices.map(i => new Vector3().fromBufferAttribute(centers, i)), gaps = points.map(() => Infinity), nearest = points.map(() => 0);
  let next = 0;
  for (const [i, p] of points.entries()) if (p.distanceToSquared(middle) > points[next].distanceToSquared(middle)) next = i;
  while (few.length < wanted) {
    const taken = points[next];
    const order = few.push(indices[next]) - 1;
    many.push(0);
    for (const [i, p] of points.entries()) {
      const gap = p.distanceToSquared(taken);
      if (gap < gaps[i]) { gaps[i] = gap; nearest[i] = order; }
      if (gaps[i] > gaps[next]) next = i;
    }
  }
  for (const order of nearest) many[order]++;
}

export function skinCells(geometry: BufferGeometry) {
  return byGeometry.get(geometry);
}
