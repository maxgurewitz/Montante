import * as T from "three";
import type { Figure } from "./figures";
import type { HoundModel } from "./houndModel";
import { braid } from "./panedSleeve";

// The two fighters are the same man in the same clothes. Only the colors of the
// second are his own: light blond hair with brown streaks, fair skin, an undyed
// cloak for the midnight blue one, green cloth for black, and bronzed plates.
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
// Fair skin is more even than tanned skin, so some of the unevenness goes. It
// stays dark enough here for the sun to leave the features of the face.
const fair = new T.Color(0xc4a493), even = new T.Color();
const skin: Dye = color => {
  even.copy(fair).multiplyScalar(light(color) / .15);
  color.setRGB(2.4 * color.r, 2.85 * color.g, 3.6 * color.b).lerp(even, .4);
};
// From the hollow between two strands to the light along the brightest one.
const strand = (hollow: number, crest: number, brightest: number): Dye => {
  const from = new T.Color(hollow), to = new T.Color(crest);
  return color => { color.lerpColors(from, to, Math.min(1, Math.sqrt(light(color) / brightest))); };
};
const blond = strand(0x93805a, 0xdccba4, .075), brown = strand(0x33231a, 0x6f5139, .50);
// Streaks of brown run where the first fighter goes grey. Grey is the cooler of his two.
const hair: Dye = (color, metal, rough) => (color.g > color.r ? brown : blond)(color, metal, rough);
const wool: Dye = color => { const shade = light(color); color.setRGB(.37, .335, .27).multiplyScalar(.40 + Math.min(1.05, 11 * shade)); };
const plate = tone(0x9a6a3c, 2.1), velvet = tone(0x2c5238, 7), cloth = tone(0x3a4a30, 3.2), linen = tone(0xd8bd88, .80);
const leather = tone(0x5a3f35, .62);
// The lining of the riding cape is crimson on the first, and amber like the second one's fairy.
const satin = tone(0xc27a18, 2.3);
// The outfit tells its materials apart by their finish, and so does this.
const outfit: Dye = (color, metal, rough) => {
  // The braid stays gold.
  if (metal > .1) { if (rough !== braid.rough) plate(color, metal, rough); return; }
  (rough > .985 ? linen : rough > .955 ? velvet : rough > .92 ? cloth : rough < .4 ? satin : leather)(color, metal, rough);
};

const dyes: Record<string, Dye> = {
  cape: wool,
  hair: (color, metal, rough) => (rough > .8 ? hair : skin)(color, metal, rough),
  // The brows are cloth among the skin.
  head: (color, metal, rough) => (rough > .9 ? brown : skin)(color, metal, rough),
  hip: outfit, spine: outfit, arm: outfit, forearm: outfit, thigh: outfit, shin: outfit, foot: outfit,
};

// Every sample keeps its place and its finish, on the same buffers. Only the
// pigment is another one.
function recolor(mesh: T.Object3D, dye: (...paint: [...Parameters<Dye>, i: number]) => void) {
  const done = new Map<T.BufferGeometry, T.BufferGeometry>(), color = new T.Color();
  mesh.traverse(part => {
    if (!(part instanceof T.Mesh)) return;
    const from = part.geometry as T.InstancedBufferGeometry;
    let geometry = done.get(from);
    if (!geometry) {
      const pigment = (from.getAttribute("pigment") as T.InstancedBufferAttribute).clone(), finish = from.getAttribute("finish");
      for (let i = 0; i < pigment.count; i++) {
        dye(color.fromBufferAttribute(pigment, i), finish.getX(i), finish.getY(i), i);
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
// The eyes in it are the same man's.
export function dressFace(head: T.Object3D, livery: Livery) {
  if (livery === "bone") recolor(head, (color, metal, rough) => {
    if (rough < .5) return;
    dyes.head(color, metal, rough);
    // This skin catches more of the light than the old one did.
    if (rough < .9) color.multiplyScalar(.76);
  });
}
export function dressCape(parts: readonly T.Mesh[], livery: Livery) {
  if (livery === "bone") for (const part of parts) recolor(part, outfit);
}
// The Feather cloak hides the woolen one, so it has to be as pale.
export function bleach(cloak: T.Mesh) { recolor(cloak, wool); }

// The second fighter's dog is as blond as he is, and darker along its back and
// on its ears. What is white on the black one stays white, and so do nose, eyes
// and claws keep their color.
const honey = new T.Color(0xb98d57), ginger = new T.Color(0x74502c), coat = new T.Color();
export function dressHound(model: HoundModel, livery: Livery) {
  if (livery === "midnight") return;
  const center = model.mesh.geometry.getAttribute("center");
  recolor(model.mesh, (color, metal, rough, i) => {
    if (metal < -1 || rough < .8) return;
    const shade = light(color), z = center.getZ(i), dark = 1 - T.MathUtils.smoothstep(shade, .014, .045);
    const ear = z < -.27 && Math.abs(center.getX(i)) > .046 ? .75 : 0, back = .6 * T.MathUtils.smoothstep(center.getY(i), .27, .325) * T.MathUtils.smoothstep(z, -.22, -.12);
    color.lerp(coat.copy(honey).lerp(ginger, Math.max(ear, back)).multiplyScalar(Math.min(1.25, shade / .0098)), dark);
  });
  model.tint = 0x8a6a42;
}
