import * as T from "three";
import type { Figure } from "./figures";
import { Surface } from "./heroSurface";
import { cloud } from "./splats";

// The second fighter wears undyed wool: the shared cloak bleached to bone, a
// hood and a sash. No reward covers the hood, so the two never look alike.
const wool = { m: 0, rough: .95 };
const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
const mix = T.MathUtils.lerp;
const bone = new T.Color(0xa09379), shade = new T.Color(0x564d3e);

function hood() {
  const s = new Surface();
  // u runs from cheek to cheek around the back of the head, v from the peak
  // of the hood to the shoulders. The face looks along negative Z.
  const opening = 1.02;
  const point = (u: number, t: number) => {
    const a = mix(opening, 2 * Math.PI - opening, u);
    const over = Math.min(1, t / .5), drop = Math.max(0, (t - .5) / .5);
    const back = .5 - .5 * Math.cos(a);
    const round = Math.sin(over * Math.PI / 2);
    const width = .186 * round + .070 * drop * drop, depth = .196 * round + .085 * drop * drop * back;
    const fold = .008 * Math.sin(a * 5 + t * 3) * (.3 + drop);
    // The rim leans forward over the brow, and the peak falls back behind it.
    const reach = -.052 * (1 - back) * Math.sin(Math.PI * Math.min(1, t * 1.25));
    return v(Math.sin(a) * (width + fold),
      mix(.338, .118, 1 - Math.cos(over * Math.PI / 2)) - .255 * drop + .018 * back * (1 - over),
      -Math.cos(a) * (depth + fold) + reach + .020 + .030 * back * (1 - over));
  };
  const dye = (u: number, t: number) => {
    const crease = .5 + .5 * Math.sin(u * 31 + Math.sin(t * 9) * 1.7);
    return bone.clone().lerp(shade, .13 + .36 * crease * (.35 + .65 * t)).getHex();
  };
  s.sheet(point, 58, 34, dye, wool, .0022);
  for (const edge of [.004, .996]) {
    const rim = Array.from({ length: 30 }, (_, i) => point(edge, .06 + .92 * i / 29).toArray() as [number, number, number]);
    s.seam(rim, .0062, 0x72674f, wool);
  }
  return cloud(s.items);
}

function sash() {
  const s = new Surface();
  const wrap = (u: number, t: number) => {
    const a = 2 * Math.PI * u;
    const y = .115 - .085 * t + .018 * Math.sin(a - .7) + .006 * Math.sin(a * 3 + t * 5);
    return v(Math.sin(a) * (.196 + .006 * Math.sin(t * Math.PI)), y, -Math.cos(a) * (.157 + .006 * Math.sin(t * Math.PI)));
  };
  const dye = (u: number, t: number) => bone.clone().lerp(shade, .14 + .30 * (.5 + .5 * Math.sin(t * 17 + u * 6))).getHex();
  s.sheet(wrap, 52, 7, dye, wool, .0022);
  // Two loose ends hang from the knot over the left hip.
  for (const [lean, length] of [[-.05, .36], [.035, .30]] as const)
    s.sheet((u, t) => v(-.172 - .035 * Math.sin(t * 2.4) + (u - .5) * .018, .070 - length * t,
      -.060 + lean * t + (u - .5) * (.062 + .026 * t)), 5, 15, dye, wool, .0022);
  return cloud(s.items);
}

export type Livery = "midnight" | "bone";
// Dyes a cloak pale or back. Call it between fights. Fresh blood copies the
// cloth's current dye.
export function bleach(cloak: T.Mesh, pale: boolean) {
  const material = cloak.material as T.ShaderMaterial;
  if (!!material.defines.PALE_CLOTH === pale) return;
  if (pale) material.defines.PALE_CLOTH = 1;
  else delete material.defines.PALE_CLOTH;
  material.needsUpdate = true;
}
export class Wardrobe {
  private readonly hood = hood();
  private readonly sash = sash();
  private readonly hair: T.Object3D;
  private readonly cape: T.Mesh;
  constructor(fighter: Figure, bind: (mesh: T.Mesh) => void) {
    this.hood.name = "Bone hood";
    this.sash.name = "Bone sash";
    const joint = (name: string) => fighter.root.getObjectByName(name)!;
    this.hair = joint("hair");
    this.cape = joint("cape").children[0] as T.Mesh;
    joint("head").add(this.hood);
    joint("hip").add(this.sash);
    for (const mesh of [this.hood, this.sash]) { mesh.frustumCulled = false; bind(mesh); }
  }
  wear(livery: Livery) {
    const pale = livery === "bone";
    this.hood.visible = this.sash.visible = pale;
    this.hair.visible = !pale;
    bleach(this.cape, pale);
  }
}
