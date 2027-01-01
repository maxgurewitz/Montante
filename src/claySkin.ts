import { BufferGeometry, Color, Float32BufferAttribute, Mesh, ShaderMaterial } from "three";
import { baked } from "./baked";
import { dressed, drawnAs } from "./folkSplats";
import { grainOf } from "./hornSurface";
import { splatGeometry, type Splat } from "./splats";

// The skin of a body part modelled in clay (carve.ts), carried by a single joint.
//
//   corners of the skin ──► the geometry, unseen: blades, wounds and hair measure it
//   all of them, pooled ──► the splats one sees (folkSplats.ts)
//   eyes, and other splats ► geometry.userData.loose, hung on it by wearLoose()
//   every few corners ────► geometry.userData.shadow, enough for a shadow
//
// The corners keep the names that splats have, so that a blade, a wound and the
// hair find the skin the same way on every animal.
function clayShape(splats: readonly Splat[]) {
  const skin = splats.filter(s => s.clay), loose = splats.filter(s => !s.clay), numbers = new Map(skin.map((s, i) => [s, i])), geometry = new BufferGeometry();
  const color = new Color(), add = (name: string, size: number, of: (s: Splat) => readonly number[]) => {
    const values = new Float32Array(skin.length * size);
    skin.forEach((s, i) => values.set(of(s), i * size));
    geometry.setAttribute(name, new Float32BufferAttribute(values, size));
  };
  add("center", 3, s => s.p);
  geometry.setAttribute("position", geometry.getAttribute("center"));
  add("rotation", 4, ({ q }) => [q!.x, q!.y, q!.z, q!.w]);
  add("radii", 3, s => s.s);
  add("pigment", 3, s => color.set(s.c).toArray() as number[]);
  add("finish", 2, s => [0, s.rough ?? .82]);
  add("studyAt", 4, s => s.clay!.study ?? [.5, .5, .5, 0]);
  add("open", 1, s => [s.clay!.open]);
  if (skin.some(s => s.parentWeight)) add("parentBind", 3, s => [s.parentWeight ?? 0, ...s.parentSlope ?? [0, 0]]);
  if (skin.some(s => s.horn)) geometry.setAttribute("hornGrain", new Float32BufferAttribute(grainOf(skin), 4));
  geometry.setIndex(skin.flatMap(s => s.clay!.fan?.map(corner => numbers.get(corner)!) ?? []));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const thin = 7, wide = Math.sqrt(thin) * 1.1;
  geometry.userData.shadow = splatGeometry(skin.filter((_, i) => i % thin === 0).map(s => ({ ...s, s: s.s.map(r => r * wide) as [number, number, number] })));
  if (loose.length) geometry.userData.loose = splatGeometry(loose);
  return geometry;
}
// The rules only measure it, so the splats are made with the first one to be seen.
export function clayPart(name: string, splats: () => readonly Splat[]) {
  let clay: BufferGeometry | undefined;
  const shape = () => clay ??= clayShape(splats());
  const geometry = baked(name, () => {
    const skin = shape().clone();
    skin.setAttribute("position", skin.getAttribute("center"));
    skin.setIndex(null);
    for (const name of ["pigment", "studyAt", "open", "hornGrain"]) skin.deleteAttribute(name);
    return skin;
  });
  return { geometry, dress: () => dressed(geometry, baked(name + "/drawn", () => drawnAs(shape()))) };
}
// What is not skin draws as splats, with whatever the skin's shader was told.
export function wearLoose(skin: Mesh) {
  const { loose } = skin.geometry.userData as { loose?: BufferGeometry };
  if (!loose) return;
  const { vertexShader, fragmentShader, fog, uniforms, defines: { FOLK_SPLAT, FLAT_DEPTH, PARENT_HINGE, HORN_GRAIN, ...defines } } = skin.material as ShaderMaterial;
  const material = new ShaderMaterial({ vertexShader, fragmentShader, fog, transparent: true, defines });
  material.uniforms = uniforms;
  const mesh = new Mesh(loose, material);
  mesh.name = "loose";
  skin.add(mesh);
  return material;
}
