import type * as THREE from "three";
import { isFolk, jackalForm, vultureForm } from "./bestiary";
import { sculptLayout } from "./creatureSculpt";
import { beastDimensions, buildEnemyPart, type EnemyPart } from "./enemySurface";
import { featherCloak } from "./featherCloak";
import { heroFace } from "./heroFace";
import { buildHeroPart, type HeroPart } from "./heroSurface";
import { prepareSkinCells } from "./skinCells";
import { bakedCloud, bakedPair } from "./splats";
import { clayPart } from "./claySkin";

export type V = [number, number, number];
// One body part, the same for every creature of a kind.
export interface PartShape {
  readonly kind: HeroPart | EnemyPart;
  readonly side: number;
  readonly index: number;
  // Which animal of the bestiary, or -1 for a fighter.
  readonly form: number;
  readonly key: string;
}

const parts = new Map<string, { geometry: THREE.BufferGeometry; mesh(): THREE.Mesh; users: number }>();
function make({ kind, side, index, form, key }: PartShape) {
  let part = parts.get(key);
  if (part) return part;
  const beast = form >= 0;
  // Keep guard rings and eyelids distinct, and the Minotaur's jaw on the same
  // hinged surface at every viewing distance.
  const detailedFace = beast && (
    (kind === "head" && (form === vultureForm || form === jackalForm || form === 0)) ||
    (kind === "jaw" && form === 0)
  );
  const face = !beast && kind === "head", name = "part/" + key;
  const clay = isFolk(form) ? clayPart(name, () => buildEnemyPart(kind as EnemyPart, form, index, side)) : undefined;
  let mesh: THREE.Mesh | undefined = clay ? undefined
    : kind === "cape" ? featherCloak(false)
    : face ? bakedPair(name, heroFace, () => heroFace(5))!
    : bakedCloud(name, () => beast ? buildEnemyPart(kind as EnemyPart, form, index, side, layoutOf({ kind, side, form }))
      : buildHeroPart(kind as "hair" | "weapon"), kind !== "weapon" && !detailedFace, beast);
  if (face) (mesh!.material as THREE.ShaderMaterial).defines.FINE_FACE = 1;
  const { geometry } = clay ?? mesh!;
  if (beast) prepareSkinCells(geometry);
  // Reserve one reference for each loaded bestiary part. The keys only depend
  // on species and anatomy, never on the random spawn variant.
  part = { geometry, mesh: () => mesh ??= clay!.dress(), users: beast ? 1 : 0 };
  parts.set(key, part);
  return part;
}
export function layoutOf({ kind, side, form }: Pick<PartShape, "kind" | "side" | "form">) {
  return form < 0 ? undefined : sculptLayout(form, kind as EnemyPart, side, beastDimensions(kind as EnemyPart, form));
}
export const partGeometry = (shape: PartShape) => make(shape).geometry;
export function acquirePart(shape: PartShape) {
  const part = make(shape);
  part.users++;
  return part.mesh().clone();
}
export function releasePart(key: string) {
  const part = parts.get(key);
  if (part && --part.users === 0) {
    disposeMesh(part.mesh());
    parts.delete(key);
  }
}
export function disposeMesh(mesh: THREE.Mesh) {
  mesh.geometry.dispose();
  for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
}
