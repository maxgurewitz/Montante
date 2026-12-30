import * as T from "three";
import type { Figure } from "./figures";

// The two fighters are the same man. Only the colors of the second are his own:
// undyed wool for midnight blue, copper hair, dark skin, and gilt harness.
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
const linen = tone(0x6b3a2a, 1.9), leather = tone(0x4b2f2b, .46), gilt = tone(0xb08a52, 1.06);
// The fauld and the straps, the breeches and the plates share their bones.
const harness: Dye = (color, metal, rough) => (metal > .1 ? gilt : rough > .9 ? linen : leather)(color, metal, rough);

const dyes: Record<string, Dye> = {
  cape: wool,
  hair: (color, metal, rough) => (rough > .8 ? hair : skin)(color, metal, rough),
  // The brows are cloth among the skin.
  head: (color, metal, rough) => (rough > .9 ? hair : skin)(color, metal, rough),
  arm: skin,
  // A bare forearm goes into a leather glove.
  forearm: (color, metal, rough) => (Math.abs(rough - .83) < .005 ? skin : leather)(color, metal, rough),
  hip: harness, spine: harness, thigh: harness, shin: harness, foot: harness,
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

// Do this first: blood, shadows and light all look at what is worn.
export function dress(fighter: Figure, livery: Livery) {
  if (livery === "midnight") return;
  for (const { node } of fighter.bones) {
    const dye = dyes[node.name.split("-")[0]];
    if (dye) recolor(node.children[0], dye);
  }
}
// The Feather cloak hides the woolen one, so it has to be as pale.
export function bleach(cloak: T.Mesh) { recolor(cloak, wool); }
