import * as T from "three";
import { shadowProjection } from "./cloudLight";
import type { Figure } from "./figures";

// Shade on bodies. It comes in two parts, as no single way is both fine and able
// to follow everything that moves:
//
//   baked   how each part of a body shades itself: a nose on a cheek, a brow on
//           an eye. It never changes, so tools/bake_shade.mjs works it out.
//   live    what moves by itself: trees, other bodies, an arm before a chest.
//           Bosses, hair and bare bones have only this one.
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
      let n = 0, near = true;
      const meshes: T.Mesh[] = [];
      surface.traverse(part => { if (part instanceof T.Mesh) meshes.push(part); });
      for (const mesh of meshes) {
        const { geometry, material } = mesh;
        // The sheet of the near surface can be listed under its own level as well.
        // The folk have only that one: what it hangs on is the clay, unseen.
        const key = `${kind}/${bone}/${i}/${n++}`;
        if (!(geometry instanceof T.InstancedBufferGeometry) || !geometry.hasAttribute("center") || !geometry.hasAttribute("finish")) continue;
        if (!(material instanceof T.ShaderMaterial) || !material.uniforms.weather || material.defines.SOLID_SKIN) continue;
        yield { key, mesh: mesh as ShadedPart["mesh"], group, near };
        near = false;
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
  mask: null as T.Texture | null, origin: new T.Vector2(), sun: new T.Vector3(0, 1, 0), span: 64,
  // How soft the sun is.
  diffusion: 0,
  // The very slant that the picture is drawn with, which is another one once the
  // sky has loaded. Otherwise a body drifts in and out of its own shadow at dusk.
  get slope() { return shadowProjection.value; },
};
// Clones of a material go on sharing it.
export const bodyShade = { value: look };

// The live part, for anything that has a place in the world. `facing` is where
// its surface looks. Gives how much of the sun gets here, and how much of the sky.
export const castShadeShader = /* glsl */`
struct BodyShade { highp sampler2D mask; vec2 origin,slope; vec3 sun; float span,diffusion; };
uniform BodyShade bodyShade;
vec2 gradeShade(float sunny,float open){
  // Less light comes back from ground that lies in the shade.
  open*=.72+.28*sunny;
  // And the sun counts for more against the sky, as a painter would have it.
  return vec2(1.154*sunny,max(.17,.762*mix(1.,open,.7)));
}
vec2 castOn(vec3 place,vec3 facing){
  // Step off the body first, or it would stand in its own way.
  vec3 p=place+.065*facing+.05*bodyShade.sun;
  vec2 uv=(p.xz+p.y*bodyShade.slope-bodyShade.origin)/bodyShade.span+.5;
  float edge=smoothstep(0.,.025,min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y)));
  float spread=(.55+2.2*bodyShade.diffusion)/1024.,cover=0.,roof=0.;
  for(int i=0;i<4;i++){
    vec2 corner=vec2(i%2,i/2)*2.-1., turned=vec2(corner.x+.5*corner.y,corner.y-.5*corner.x);
    vec2 near=textureLod(bodyShade.mask,uv+turned*spread,0.).rg, wide=textureLod(bodyShade.mask,uv+turned*.0065,0.).rg;
    // The edge of a shadow is thin, but as high as the rest of it.
    cover+=near.r*smoothstep(.05,.17,12.*near.g/max(near.r,.01)-p.y);
    roof+=wide.r*smoothstep(.9,1.8,12.*wide.g/max(wide.r,.01)-p.y);
  }
  // Leaves above take some of the sky as well as the sun.
  return vec2(1.-.96*.25*cover*edge,1.-.45*.25*roof*edge);
}
vec2 castShade(vec3 place,vec3 facing){ vec2 live=castOn(place,facing); return gradeShade(live.x,live.y); }
// The same with a single look, for hair, of which there is a great deal.
vec2 castShadeOnHair(vec3 place,vec3 facing){
  vec3 p=place+.065*facing+.05*bodyShade.sun;
  vec2 uv=(p.xz+p.y*bodyShade.slope-bodyShade.origin)/bodyShade.span+.5, here=textureLod(bodyShade.mask,uv,0.).rg;
  float above=12.*here.g/max(here.r,.01)-p.y, edge=smoothstep(0.,.025,min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y)));
  return gradeShade(1.-.96*here.r*smoothstep(.05,.17,above)*edge,1.-.45*here.r*smoothstep(.9,1.8,above)*edge);
}
`;
// Two numbers and not a pair: they fit beside others where there is little room.
// Skin of triangles blends them from corner to corner.
export const bodyShadeVaryings = /* glsl */`
#if defined(BODY_SHADE) && !defined(PLANAR_SHADOW)
#ifdef SOLID_SKIN
varying float sunOnBody,skyOnBody;
#else
flat varying float sunOnBody,skyOnBody;
#endif
#endif
`;
export const bodyShadeVertex = /* glsl */`
${bodyShadeVaryings}
#if defined(BODY_SHADE) && !defined(PLANAR_SHADOW)
${castShadeShader}
#ifndef SOLID_SKIN
attribute vec2 shadeFacing;
// Eight heights, two in each number. Some skins leave room for no more than this.
attribute vec4 shadeAround;
vec2 shadeBody(vec3 place,vec3 outward,mat3 toWorld){
  float sunny=1.,open=1.;
  vec3 facing=outward;
  // Nothing was baked for a splat without numbers.
  if(any(greaterThan(shadeFacing,vec2(0.)))){
    vec4 pairs=floor(shadeAround*65535.+.5), odd=floor(pairs/256.), even=pairs-256.*odd;
    vec4 shadeLow=vec4(even.x,odd.x,even.y,odd.y)/255., shadeHigh=vec4(even.z,odd.z,even.w,odd.w)/255.;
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
    sunny=blocked<.02 ? 1. : smoothstep(blocked-soft,blocked+soft,dot(n,sun));
    open=1.-.125*(dot(shadeLow,shadeLow)+dot(shadeHigh,shadeHigh));
  }
  vec2 live=castOn(place,facing);
  return gradeShade(sunny*live.x,open*live.y);
}
#endif
#endif
`;

// The live part has to tell heights apart better than the soil does.
export interface ShadowSource { mask: T.Texture; origin: T.Vector2; span: number; sun: T.Vector3 }
export function castOnBodies({ mask, origin, span, sun }: ShadowSource) {
  Object.assign(look, { mask, origin, span, sun });
}

function shadeMaterial(material: T.ShaderMaterial) {
  material.defines.BODY_SHADE = 1;
  material.uniforms.bodyShade = bodyShade;
  return material;
}
// Shade a figure from now on. Whatever was baked for it lies on shapes that it
// shares with others of its kind.
const shaded = new WeakSet<object>();
export function wearShade(fig: Figure, bake: ShadeBake) {
  if (shaded.has(fig)) return;
  for (const { key, mesh } of shadedParts(fig)) {
    const { geometry } = mesh, shade = bake[key];
    if (!shade || geometry.hasAttribute("shadeFacing") || shade.facing.length !== 2 * geometry.attributes.center.count) continue;
    const around = Uint16Array.from({ length: shade.low.length }, (_, i) => {
      const { low, high } = shade, k = i & 3, from = k < 2 ? low : high, at = (i & ~3) + 2 * (k & 1);
      return from[at] + 256 * from[at + 1];
    });
    geometry.setAttribute("shadeFacing", new T.InstancedBufferAttribute(shade.facing, 2, true));
    geometry.setAttribute("shadeAround", new T.InstancedBufferAttribute(around, 4, true));
  }
  wearCast(fig);
  // The Feather cloak may hang nowhere for now.
  fig.cloak?.surface.traverse(dress);
}
// Only the live part, which needs nothing but a place in the world. A boss is so
// large that this is fine enough for what its own limbs throw on it as well.
export function wearCast(body: { readonly root: T.Object3D }) {
  if (shaded.has(body)) return;
  shaded.add(body);
  body.root.traverse(dress);
}
function dress(part: T.Object3D) {
  if (!(part instanceof T.Mesh) || !(part.material instanceof T.ShaderMaterial)) return;
  const { material } = part;
  if (!material.uniforms.weather || material.defines.BODY_SHADE || !part.geometry.hasAttribute("finish")) return;
  shadeMaterial(material).needsUpdate = true;
}
