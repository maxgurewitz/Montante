import { type BufferGeometry, Color, type IUniform, type Mesh, Quaternion, type ShaderMaterial, Vector3 } from "three";
import { baked } from "./baked";
import { BeastHair, geometryOf, type Hair } from "./beastHair";
import { woundCapacity } from "./enemyWounds";
import { mostPads } from "./grizzlyFlesh";
import { grizzlySize } from "./grizzlyRig";

// The coat of The Hungry Bear: real hairs, which stand off its skin, swing and
// let light through at their tips. The tufts it was carved with say where they
// grow, how long they are and which way they are combed, so its bare flanks, its
// face and its hands stay bare. The tufts themselves are no longer drawn.
//
// The skin slides over the fat and bends along the back (see LIVING_FAT and
// BENDING_BACK in splats.ts). Every hair moves with the skin that it grows on.
// How many hairs grow in place of one of the tufts' strands.
const many = { trunk: 5, limb: 4, head: 2.2 };
const guard = [0x7a6148, 0x977b5c, 0xb09473].map(hex => new Color(hex));

const hairs = new Map<BufferGeometry, ReturnType<typeof geometryOf>>();
function grow(name: string, skin: BufferGeometry) {
  if (hairs.has(skin)) return hairs.get(skin);
  const order = hairs.size, geometry = baked(`grizzly/hair/${order}/${name}`, () => plant(name, skin, order));
  hairs.set(skin, geometry);
  return geometry;
}
function plant(name: string, skin: BufferGeometry, order: number) {
  let seed = 7001 + 131 * order;
  const chance = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ seed >>> 15, seed | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const [center, radii, turn, finish, tint] = ["center", "radii", "rotation", "finish", "pigment"].map(key => skin.getAttribute(key));
  const all: Hair[] = [], q = new Quaternion(), share = name === "head" ? many.head : /upper|lower|paw/.test(name) ? many.limb : many.trunk;
  for (let i = 0; i < center.count; i++) {
    if (finish.getX(i) !== -1) continue;
    q.set(turn.getX(i), turn.getY(i), turn.getZ(i), turn.getW(i));
    const along = new Vector3(0, 1, 0).applyQuaternion(q), out = new Vector3(0, 0, 1).applyQuaternion(q), aside = new Vector3(1, 0, 0).applyQuaternion(q);
    const length = 2 * radii.getY(i), foot = new Vector3().fromBufferAttribute(center, i).addScaledVector(along, -.5 * length);
    if (name === "head" && out.dot(foot) < 0) out.negate();
    // Whole tufts are lighter or darker, which still shows from far away.
    const tone = .55 + 1.15 * chance() ** 1.5, pale = chance() < .28;
    for (let n = Math.floor(share + chance()); n > 0; n--) {
      const root = foot.clone().addScaledVector(aside, (chance() - .5) * .055).addScaledVector(along, (chance() - .5) * .055);
      // Under the long guard hairs is a shorter and woollier coat.
      const wool = chance() < .45, dye = new Color(tint.getX(i), tint.getY(i), tint.getZ(i)).multiplyScalar(tone * (.8 + .5 * chance()));
      if (!wool && chance() < (pale ? .85 : .12)) dye.lerp(guard[Math.floor(3 * chance())], .35 + .45 * chance());
      const lie = along.clone().addScaledVector(aside, (chance() - .5) * .7);
      lie.addScaledVector(out, -lie.dot(out)).normalize();
      all.push({ follow: 0, root, lie, out: out.clone(), long: length * (wool ? .40 + .3 * chance() : .80 + .55 * chance()), lift: (wool ? .7 : .46) * (.6 + .8 * chance()), seed: chance(), dye, tuft: new Vector3(),
        grown: { many: 1, lie: [0, 0, 1], long: length, lift: 0, droop: wool ? .2 : .5, wide: wool ? 1.0 : 1.2, clump: wool ? .3 : .75 } });
    }
  }
  return geometryOf(all, false, chance);
}

const slashes = ["cutCenters", "cutAxes", "cutWidths"] as const;
// `rides` are the uniforms that move the skin.
export function growHair(name: string, mesh: Mesh, bending: boolean) {
  const geometry = grow(name, mesh.geometry), { uniforms } = mesh.material as ShaderMaterial;
  uniforms.paintedLocks = { value: 0 };
  if (!geometry) return undefined;
  const riding: Record<string, IUniform> = {}, defines: Record<string, number> = { WOUNDS: woundCapacity };
  if (uniforms.fatPads) {
    defines.LIVING_FAT = mostPads;
    for (const key of ["fatCount", "fatPads", "fatSag", "fatFlow", "coatOffset"]) riding[key] = uniforms[key];
  }
  if (bending) {
    defines.BENDING_BACK = 1;
    for (const key of ["backJoint", "backTurn", "backShift"]) riding[key] = uniforms[key];
  }
  const probe = mesh.geometry.boundingSphere!.center.clone().multiplyScalar(1.5);
  const hair = BeastHair.wearing(mesh, geometry, probe, { size: grizzlySize, near: 1.5, uniforms: riding, defines });
  partHair(mesh);
  return hair;
}
// No hair is left standing in a wound, and what grows around it is wet with blood.
export function partHair(mesh: Mesh) {
  const hair = BeastHair.of(mesh), { uniforms } = mesh.material as ShaderMaterial;
  if (hair) for (const key of slashes) if (uniforms[key]) hair.material.uniforms[key] = uniforms[key];
}
