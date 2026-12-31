import * as T from "three";
import type { PondLayout } from "../pondField";

// The strip of soil around a pond that its water keeps wet, in the measure of
// the pond. Only the squares that the shore runs through are kept, so that no
// work goes into the rest of the land.
const squares = 56, edge = 1.12;
export function rimModel(layout: PondLayout, { x, z, rx, rz, c, s }: ReturnType<PondLayout["site"]>) {
  const depth: number[] = [], position: number[] = [], index: number[] = [], place = new Map<number, number>(), row = squares + 1;
  const at = (i: number) => (2 * i / squares - 1) * edge;
  for (let j = 0; j < row; j++) for (let i = 0; i < row; i++) {
    const u = at(i) * rx, v = at(j) * rz;
    depth.push(layout.depth(x + u * c + v * s, z - u * s + v * c) / rz);
  }
  const corner = (k: number) => {
    let found = place.get(k);
    if (found === undefined) { place.set(k, found = position.length / 3); position.push(at(k % row), depth[k], at(Math.floor(k / row))); }
    return found;
  };
  for (let j = 0; j < squares; j++) for (let i = 0; i < squares; i++) {
    const k = j * row + i, four = [k, k + 1, k + row, k + row + 1], deep = four.map(n => depth[n]);
    if (Math.max(...deep) < -.13 || Math.min(...deep) > .04) continue;
    const [a, b, d, e] = four.map(corner);
    index.push(a, d, b, b, d, e);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.boundingSphere = new T.Sphere(new T.Vector3(), 1.7);
  return geometry;
}
