import * as T from "three";
import { Coat } from "./coatLayer";
import { enableInjury } from "./enemyWounds";
import { reveal } from "./rehearsal";

// A body is made of tens of thousands of splats that overlap many times, and
// each writes a depth of its own, so the card can't skip what is covered. Their
// depth is therefore drawn first, without any light. The picture then shades
// only what is not behind it.
//
// Only solid splats count as cover. Whatever lies behind one of those would
// have been painted over anyway, so the picture stays the same.
//
//   fighters       splats that are solid to the eye
//   beasts, alive  skin. Not hair, feathers, eyes, or what a wound has opened
//   or cut apart
//   the lion       nothing. Its soft mane is drawn along with the skin, and what
//                  shows through that depends on what was painted over
//
// Skin of triangles, and flat splats, take their depth from the card, which
// skips what is behind them by itself.
export const frontUniforms = () => ({ frontDepth: { value: null }, frontKnown: { value: false } });

export const frontShader = /* glsl */`
#define FRONT_SOLID .995
#if !defined(FRONT_ONLY) && (defined(BAKED_FIGHTER) || (defined(BEAST_SURFACE) && !defined(SOLID_SKIN) && !defined(FLAT_DEPTH)))
#define BEHIND_FRONT
uniform highp sampler2D frontDepth;
uniform bool frontKnown;
// Is this at least a millimetre behind something solid?
bool behindFront(float depth) {
  if(!frontKnown)return false;
  float ndc=2.*texelFetch(frontDepth,ivec2(gl_FragCoord.xy),0).r-1.;
  return depth>projectionMatrix[3][2]/(ndc+projectionMatrix[2][2])+.001;
}
#endif
`;

// These only change how a surface is painted. Without them, stained and clean
// surfaces share a program.
const paint = ["BAKED_FIGHTER", "FIGHTER_BLOOD", "BLADE_BLOOD", "FIGHTER_INJURY", "EYE_BLOOD", "FAIRY_HEAL", "LIFT_OCCUPANT", "RIDING_OUTFIT", "HORN_GRAIN", "BODY_SHADE"];

const lion = ["CHIMERA_STUDY", "CHIMERA_HIDE", "CHIMERA_RAM"];

type Surface = T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
const isSolid = (object: T.Object3D): object is Surface => {
  const material = (object as Partial<T.Mesh>).material;
  if (!(material instanceof T.ShaderMaterial) || object instanceof Coat) return false;
  const { defines, uniforms } = material;
  if (lion.some(name => name in defines)) return false;
  // Someone who is fading away covers nothing.
  return !!uniforms.frontKnown && !uniforms.presence && !!(defines.BAKED_FIGHTER || defines.BEAST_SURFACE && !defines.SOLID_SKIN && !defines.FLAT_DEPTH);
};

export class SolidFront {
  private readonly target = new T.WebGLRenderTarget(1, 1, {
    minFilter: T.NearestFilter, magFilter: T.NearestFilter, depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  });
  private readonly depth = { value: this.target.depthTexture };
  private readonly known = { value: false };
  private readonly fronts = new WeakMap<T.ShaderMaterial, { front: T.ShaderMaterial; version: number }>();
  // Everyone at once, wherever they hang.
  private readonly all = new T.Group();
  private readonly solid: [Surface, T.ShaderMaterial][] = [];
  private readonly rest: [T.Object3D, number][] = [];

  private front(source: T.ShaderMaterial) {
    const known = this.fronts.get(source);
    // The first wound gives a surface other uniforms, and another shader.
    if (known?.version === source.version && known.front.uniforms === source.uniforms) return known.front;
    known?.front.dispose();
    const defines = { ...source.defines, FRONT_ONLY: 1 };
    for (const name of paint) delete (defines as Record<string, unknown>)[name];
    const front = new T.ShaderMaterial({
      name: "Solid front", defines, uniforms: source.uniforms, side: source.side,
      vertexShader: source.vertexShader, fragmentShader: source.fragmentShader, colorWrite: false, blending: T.NoBlending,
    });
    // The constructor would take a copy of some of them.
    front.uniforms = source.uniforms;
    this.fronts.set(source, { front, version: source.version });
    if (!known) source.addEventListener("dispose", () => { this.fronts.get(source)?.front.dispose(); this.fronts.delete(source); });
    return front;
  }

  // Draw how near they are. Until `forget`, their surfaces go by that.
  draw(renderer: T.WebGLRenderer, camera: T.Camera, size: T.Vector2, bodies: Iterable<T.Object3D>) {
    const { all, solid, rest } = this;
    all.children = [...bodies].filter(({ visible }) => visible);
    if (!all.children.length) return;
    for (const root of all.children) root.traverse(object => {
      if (isSolid(object)) {
        const { material } = object;
        // A copy of a material has copies of these.
        material.uniforms.frontDepth = this.depth;
        material.uniforms.frontKnown = this.known;
        solid.push([object, material]);
        object.material = this.front(material);
      } else if ((object as Partial<T.Mesh>).geometry) {
        rest.push([object, object.layers.mask]);
        object.layers.mask = 0;
      }
    });
    const previous = renderer.getRenderTarget(), { autoClear } = renderer;
    this.target.setSize(size.x, size.y);
    renderer.setRenderTarget(this.target);
    try {
      renderer.autoClear = false;
      renderer.clear();
      renderer.render(all, camera);
      this.known.value = true;
    } finally {
      renderer.autoClear = autoClear;
      renderer.setRenderTarget(previous);
      for (const [object, material] of solid) object.material = material;
      for (const [object, mask] of rest) object.layers.mask = mask;
      solid.length = rest.length = all.children.length = 0;
    }
  }
  // Link what these surfaces need for it while the game loads, and draw it once.
  private readonly kept = new T.Group();
  private readonly linked = new Set<string>();
  // What has been linked, but never drawn.
  private readonly fresh = new T.Group();
  prepare(renderer: T.WebGLRenderer, camera: T.Camera, bodies: readonly T.Object3D[]) {
    const { linked, fresh } = this;
    const keep = (geometry: T.BufferGeometry, source: T.ShaderMaterial) => {
      const material = this.front(source), key = JSON.stringify(material.defines) + material.side;
      if (linked.has(key)) return;
      linked.add(key);
      // Three releases a program along with its last material, so these stay.
      fresh.add(new T.Mesh(geometry, material.clone()));
    };
    for (const root of bodies) root.traverse(object => {
      if (!isSolid(object)) return;
      const { geometry, material } = object;
      keep(geometry, material);
      if (!material.defines.BEAST_SURFACE) return;
      const hurt = material.clone();
      hurt.uniforms = { ...material.uniforms };
      enableInjury(hurt);
      keep(geometry, hurt);
    });
    return this.onTarget(renderer, () => renderer.compileAsync(fresh, camera));
  }
  rehearse(renderer: T.WebGLRenderer, camera: T.Camera) {
    const { fresh, kept } = this, hide = reveal(fresh);
    try { this.onTarget(renderer, () => renderer.render(fresh, camera)); } finally { hide(); }
    for (const mesh of [...fresh.children]) kept.add(mesh);
  }
  private onTarget<R>(renderer: T.WebGLRenderer, draw: () => R) {
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    try { return draw(); } finally { renderer.setRenderTarget(previous); }
  }
  forget() { this.known.value = false; }
}
