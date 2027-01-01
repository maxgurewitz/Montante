import * as T from "three";
import type { Figure } from "./figures";

// Shade on bodies. It comes in two parts, as no single way is both fine and able
// to follow everything that moves:
//
//   baked   how each part of a body shades itself: a nose on a cheek, a brow on
//           an eye. It never changes, so tools/bake_shade.mjs works it out.
//   live    what moves by itself: trees, other bodies, an arm before a chest.
//           Each splat looks itself up in the picture of the shadows on the
//           ground, which also knows how high each of them starts.
//
// Both are worked out once for each splat, and not for each pixel.

// ---- The baked part
// For a splat, `facing` is where it looks, and `low` and `high` say how high the
// part itself stands in the way in eight directions around that: 0 is level
// with the splat and 255 straight ahead of it. Everything is in the part's own space.
export const shadeSides = 8;
export interface PartShade { facing: Uint8Array; low: Uint8Array; high: Uint8Array }
export type ShadeBake = Record<string, PartShade>;
export const shadeRow = 2 + shadeSides;

// The shader reads the numbers in the very same way.
export function readFacing(a: number, b: number, out: T.Vector3) {
  const x = a / 127.5 - 1, y = b / 127.5 - 1, z = 1 - Math.abs(x) - Math.abs(y), fold = Math.max(0, -z);
  return out.set(x + (x < 0 ? fold : -fold), y + (y < 0 ? fold : -fold), z).normalize();
}
export function writeFacing({ x, y, z }: T.Vector3): [number, number] {
  const sum = Math.abs(x) + Math.abs(y) + Math.abs(z), u = x / sum, v = y / sum;
  const code = (n: number) => Math.round((T.MathUtils.clamp(n, -1, 1) + 1) * 127.5);
  return z >= 0 ? [code(u), code(v)] : [code((1 - Math.abs(v)) * (u < 0 ? -1 : 1)), code((1 - Math.abs(u)) * (v < 0 ? -1 : 1))];
}
// Two directions across it.
export function across({ x, y, z }: T.Vector3, u: T.Vector3, v: T.Vector3) {
  const s = z < 0 ? -1 : 1, a = -1 / (s + z), b = x * y * a;
  u.set(1 + s * x * x * a, s * b, -s * x);
  v.set(b, s + y * y * a, -y);
}

// Everything on a figure that can be shaded, with a name that stays the same.
// What hangs on one bone and never moves against it shades each other.
export interface ShadedPart { key: string; mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>; group: string; near: boolean }
export function* shadedParts(fig: Figure): Generator<ShadedPart> {
  const kind = fig.beast ? `beast${fig.form}` : "fighter", loose = fig.outfit?.plates ?? [];
  const named = new Map<string, number>();
  for (const { node } of fig.bones) {
    // A tail is a row of bones with one name.
    const again = named.get(node.name) ?? 0, bone = node.name + (again || "");
    named.set(node.name, again + 1);
    if (node.name === "weapon" || node.name === "cape") continue;
    for (const [i, surface] of node.children.entries()) {
      if (!(surface instanceof T.Mesh) || (fig.bones as readonly { node: T.Object3D }[]).some(bone => bone.node === surface)) continue;
      const group = loose.includes(surface) ? `${bone}/${i}` : node.name === "hair" || node.name === "jaw" ? "head" : bone;
      let n = 0;
      const meshes: T.Mesh[] = [];
      surface.traverse(part => { if (part instanceof T.Mesh) meshes.push(part); });
      for (const mesh of meshes) {
        const { geometry, material } = mesh;
        // The sheet of the near surface is listed under its own level as well.
        const key = `${kind}/${bone}/${i}/${n++}`;
        if (!(geometry instanceof T.InstancedBufferGeometry) || !geometry.hasAttribute("center") || !geometry.hasAttribute("finish")) continue;
        if (!(material instanceof T.ShaderMaterial) || !material.uniforms.weather || material.defines.SOLID_SKIN || material.defines.FOLK_SPLAT) continue;
        yield { key, mesh: mesh as ShadedPart["mesh"], group, near: mesh === surface };
      }
    }
  }
}

//   4 bytes   length of the list
//   list      JSON: how many splats each part has
//   the rest  for each part one column after the other, which packs best
export function packShade(bake: ShadeBake) {
  const list = new TextEncoder().encode(JSON.stringify(Object.entries(bake).map(([key, { facing }]) => [key, facing.length / 2])));
  const rows = Object.values(bake), file = new Uint8Array(4 + list.length + rows.reduce((sum, { facing }) => sum + facing.length / 2 * shadeRow, 0));
  new DataView(file.buffer).setUint32(0, list.length, true);
  file.set(list, 4);
  let at = 4 + list.length;
  for (const { facing, low, high } of rows) for (const [values, size] of [[facing, 2], [low, 4], [high, 4]] as const)
    for (let c = 0; c < size; c++) for (let i = c; i < values.length; i += size) file[at++] = values[i];
  return file;
}
export function unpackShade(file: Uint8Array): ShadeBake {
  let at = 4 + new DataView(file.buffer, file.byteOffset).getUint32(0, true);
  const list = JSON.parse(new TextDecoder().decode(file.subarray(4, at))) as [string, number][];
  const column = (count: number, size: number) => {
    const values = new Uint8Array(count * size);
    for (let c = 0; c < size; c++) for (let i = c; i < values.length; i += size) values[i] = file[at++];
    return values;
  };
  return Object.fromEntries(list.map(([key, count]) => [key, { facing: column(count, 2), low: column(count, 4), high: column(count, 4) }]));
}

// ---- On the screen
const look = {
  mask: null as T.Texture | null, origin: new T.Vector2(), slope: new T.Vector2(), sun: new T.Vector3(0, 1, 0), span: 64,
  // How much of the baked and of the live part shows, how far the sky's light
  // goes with it, and how soft the sun is.
  baked: 1, live: 1, depth: .7, diffusion: 0,
};
// Clones of a material go on sharing it.
export const bodyShade = { value: look };

export const bodyShadeVertex = /* glsl */`
#if defined(BODY_SHADE) && !defined(PLANAR_SHADOW)
struct BodyShade { highp sampler2D mask; vec2 origin,slope; vec3 sun; float span,baked,live,depth,diffusion; };
uniform BodyShade bodyShade;
attribute vec2 shadeFacing;
attribute vec4 shadeLow,shadeHigh;
// How much of the sun gets here, and how much of the sky.
flat varying vec2 bodyLight;
vec2 shadeBody(vec3 place,vec3 outward,mat3 toWorld){
  float sunny=1.,open=1.;
  vec3 facing=outward;
  // Nothing was baked for a splat without numbers.
  if(bodyShade.baked>0. && any(greaterThan(shadeFacing,vec2(0.)))){
    vec2 e=shadeFacing*2.-1.;
    vec3 n=vec3(e,1.-abs(e.x)-abs(e.y));
    float fold=max(0.,-n.z);
    n.x+=n.x<0. ? fold : -fold; n.y+=n.y<0. ? fold : -fold;
    n=normalize(n);
    facing=normalize(toWorld*n);
    float s=n.z<0. ? -1. : 1., a=-1./(s+n.z), b=n.x*n.y*a;
    vec3 sun=normalize(bodyShade.sun*toWorld);
    vec2 around=vec2(dot(sun,vec3(1.+s*n.x*n.x*a,s*b,-s*n.x)),dot(sun,vec3(b,s+n.y*n.y*a,-n.y)));
    float side=fract(atan(around.y,around.x)/6.2831853+1.)*8.;
    int first=int(side)%8, next=(first+1)%8;
    float blocked=mix(first<4 ? shadeLow[first] : shadeHigh[first-4],next<4 ? shadeLow[next] : shadeHigh[next-4],fract(side));
    float soft=.07+.30*bodyShade.diffusion;
    // Skin that turns away is dark by itself, so that edge is left alone.
    float here=blocked<.02 ? 1. : smoothstep(blocked-soft,blocked+soft,dot(n,sun));
    sunny=mix(1.,here,bodyShade.baked);
    open=mix(1.,1.-.125*(dot(shadeLow,shadeLow)+dot(shadeHigh,shadeHigh)),bodyShade.baked);
  }
  if(bodyShade.live>0.){
  // Step off the body first, or it would stand in its own way.
  vec3 p=place+.065*facing+.05*bodyShade.sun;
  vec2 uv=(p.xz+p.y*bodyShade.slope-bodyShade.origin)/bodyShade.span+.5;
  float edge=smoothstep(0.,.025,min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y)))*bodyShade.live;
  float spread=(.55+2.2*bodyShade.diffusion)/1024.,cover=0.,roof=0.;
  for(int i=0;i<4;i++){
    vec2 corner=vec2(i%2,i/2)*2.-1., turned=vec2(corner.x+.5*corner.y,corner.y-.5*corner.x);
    vec2 near=textureLod(bodyShade.mask,uv+turned*spread,0.).rg, wide=textureLod(bodyShade.mask,uv+turned*.0065,0.).rg;
    // The edge of a shadow is thin, but as high as the rest of it.
    cover+=near.r*smoothstep(.05,.17,12.*near.g/max(near.r,.01)-p.y);
    roof+=wide.r*smoothstep(.9,1.8,12.*wide.g/max(wide.r,.01)-p.y);
  }
  sunny*=1.-.96*.25*cover*edge;
  // Leaves above take some of the sky as well as the sun.
  open*=1.-.45*.25*roof*edge;
  }
  // Less light comes back from ground that lies in the shade.
  open*=.72+.28*sunny;
  // And the sun counts for more against the sky, as a painter would have it.
  float drama=bodyShade.depth*max(bodyShade.baked,bodyShade.live);
  return vec2(sunny*(1.+.22*drama),max(.17,mix(1.,open,bodyShade.depth)*(1.-.34*drama)));
}
#endif
`;

// The live part has to tell heights apart better than the soil does.
export interface ShadowSource { mask: T.Texture; origin: T.Vector2; slope: T.Vector2; span: number; sun: T.Vector3 }
export function castOnBodies({ mask, origin, slope, span, sun }: ShadowSource) {
  Object.assign(look, { mask, origin, slope, span, sun });
}

function shadeMaterial(material: T.ShaderMaterial) {
  material.defines.BODY_SHADE = 1;
  material.uniforms.bodyShade = bodyShade;
  return material;
}
// Shade a figure from now on. Whatever was baked for it lies on shapes that it
// shares with others of its kind.
const shaded = new WeakSet<Figure>();
export function wearShade(fig: Figure, bake: ShadeBake) {
  if (shaded.has(fig)) return;
  shaded.add(fig);
  const done = new Set<T.Material>();
  for (const { key, mesh } of shadedParts(fig)) {
    const { geometry } = mesh, shade = bake[key];
    if (shade && !geometry.hasAttribute("shadeFacing") && shade.facing.length === 2 * geometry.attributes.center.count)
      for (const [name, values, size] of [["shadeFacing", shade.facing, 2], ["shadeLow", shade.low, 4], ["shadeHigh", shade.high, 4]] as const)
        geometry.setAttribute(name, new T.InstancedBufferAttribute(values, size, true));
  }
  fig.root.traverse(part => {
    if (!(part instanceof T.Mesh) || !(part.material instanceof T.ShaderMaterial) || done.has(part.material)) return;
    const { material } = part;
    if (!material.uniforms.weather || material.defines.BODY_SHADE || material.defines.SOLID_SKIN || material.defines.FOLK_SPLAT || !part.geometry.hasAttribute("finish")) return;
    done.add(shadeMaterial(material));
    material.needsUpdate = true;
  });
}
