import { Box3, BufferGeometry, Vector3 } from "three";

type Cell = { bounds: Box3; indices: number[]; sum: Vector3 };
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
      cell = {bounds: new Box3(), indices: [], sum: new Vector3()};
      cells.set(key, cell);
    }
    cell.indices.push(i);
    cell.bounds.expandByPoint(p);
    cell.sum.add(p);
  }
  byGeometry.set(geometry, [...cells.values()]);
}

export function skinCells(geometry: BufferGeometry) {
  return byGeometry.get(geometry);
}
