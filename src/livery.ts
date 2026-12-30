import * as T from "three";
import type { Figure } from "./figures";
import { braid } from "./panedSleeve";

// The two fighters are the same man in the same clothes. Only the colors of the
// second are his own: copper hair, dark skin, an undyed cloak for the midnight
// blue one, green cloth for black, and bronzed plates.
export type Livery = "midnight" | "bone";
// Changes a color in place. The finish says what it is painted on.
type Dye = (color: T.Color, metal: number, rough: number) => void;

const light = ({ r, g, b }: T.Color) => .3 * r + .5 * g + .2 * b;
// Keeps the shading that was painted in, and trades the color for another.
const tone = (hex: number, gain: number): Dye => {
  const hue = new T.Color(hex);
  hue.multiplyScalar(gain / light(hue));
  return color => { const shade = light(color); color.copy(hue).multiplyScalar(shade); };
};
const skin: Dye = color => { color.r *= .40; color.g *= .345; color.b *= .34; };
const dark = new T.Color(0x3a170d), copper = new T.Color(0xa6603b);
const hair: Dye = color => { color.lerpColors(dark, copper, Math.min(1, Math.sqrt(light(color) / .42))); };
const wool: Dye = color => { const shade = light(color); color.setRGB(.37, .335, .27).multiplyScalar(.40 + Math.min(1.05, 11 * shade)); };
const plate = tone(0x9a6a3c, 2.1), velvet = tone(0x2c5238, 7), cloth = tone(0x3a4a30, 3.2), linen = tone(0xd8bd88, .80);
const leather = tone(0x5a3f35, .62);
// The outfit tells its materials apart by their finish, and so does this.
const outfit: Dye = (color, metal, rough) => {
  // The braid stays gold.
  if (metal > .1) { if (rough !== braid.rough) plate(color, metal, rough); return; }
  (rough > .985 ? linen : rough > .955 ? velvet : rough > .92 ? cloth : leather)(color, metal, rough);
};

const dyes: Record<string, Dye> = {
  cape: wool,
  hair: (color, metal, rough) => (rough > .8 ? hair : skin)(color, metal, rough),
  // The brows are cloth among the skin.
  head: (color, metal, rough) => (rough > .9 ? hair : skin)(color, metal, rough),
  hip: outfit, spine: outfit, arm: outfit, forearm: outfit, thigh: outfit, shin: outfit, foot: outfit,
};

// Every sample keeps its place and its finish, on the same buffers. Only the
// pigment is another one.
function recolor(mesh: T.Object3D, dye: Dye) {
  const done = new Map<T.BufferGeometry, T.BufferGeometry>(), color = new T.Color();
  mesh.traverse(part => {
    if (!(part instanceof T.Mesh)) return;
    const from = part.geometry as T.InstancedBufferGeometry;
    let geometry = done.get(from);
    if (!geometry) {
      const pigment = (from.getAttribute("pigment") as T.InstancedBufferAttribute).clone(), finish = from.getAttribute("finish");
      for (let i = 0; i < pigment.count; i++) {
        dye(color.fromBufferAttribute(pigment, i), finish.getX(i), finish.getY(i));
        pigment.setXYZ(i, color.r, color.g, color.b);
      }
      const own = geometry = new T.InstancedBufferGeometry();
      own.instanceCount = from.instanceCount;
      own.setIndex(from.getIndex());
      for (const [name, attribute] of Object.entries(from.attributes)) own.setAttribute(name, attribute);
      own.setAttribute("pigment", pigment);
      own.boundingBox = from.boundingBox;
      own.boundingSphere = from.boundingSphere;
      done.set(from, own);
    }
    part.geometry = geometry;
  });
}

// Do this as soon as the outfit is on: blood, shadows and light all look at what is worn.
export function dress(fighter: Figure, livery: Livery) {
  if (livery === "midnight") return;
  for (const { node } of fighter.bones) {
    const dye = dyes[node.name.split("-")[0]];
    if (dye) recolor(node.children[0], dye);
  }
  for (const steel of fighter.outfit?.plates ?? []) recolor(steel, outfit);
}
// The Feather cloak hides the woolen one, so it has to be as pale.
export function bleach(cloak: T.Mesh) { recolor(cloak, wool); }
