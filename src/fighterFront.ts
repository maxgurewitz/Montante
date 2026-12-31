import * as T from "three";
import { reveal } from "./rehearsal";

// A fighter is made of tens of thousands of splats that overlap many times, and
// each writes a depth of its own, so the card can't skip what is covered. Their
// depth is therefore drawn first, without any light. The picture then shades
// only what is not behind it.
//
// Only solid splats count as cover. Whatever lies behind one of those would
// have been painted over anyway, so the picture stays the same.
export const frontUniforms = () => ({ frontDepth: { value: null }, frontKnown: { value: false } });

export const frontShader = /* glsl */`
#if defined(FRONT_ONLY) || defined(BAKED_FIGHTER)
#define FRONT_SOLID .995
#endif
#if defined(BAKED_FIGHTER) && !defined(FRONT_ONLY)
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
const paint = ["BAKED_FIGHTER", "FIGHTER_BLOOD", "BLADE_BLOOD", "FIGHTER_INJURY", "EYE_BLOOD", "FAIRY_HEAL", "LIFT_OCCUPANT", "RIDING_OUTFIT"];

type Surface = T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
const isSplat = (object: T.Object3D): object is Surface => {
  const material = (object as Partial<T.Mesh>).material;
  // Someone who is fading away covers nothing.
  return material instanceof T.ShaderMaterial && !!material.defines.BAKED_FIGHTER && !!material.uniforms.frontKnown && !material.uniforms.presence;
};

export class FighterFront {
  private readonly target = new T.WebGLRenderTarget(1, 1, {
    minFilter: T.NearestFilter, magFilter: T.NearestFilter, depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  });
  private readonly depth = { value: this.target.depthTexture };
  private readonly known = { value: false };
  private readonly fronts = new WeakMap<T.ShaderMaterial, T.ShaderMaterial>();

  private front(source: T.ShaderMaterial) {
    let front = this.fronts.get(source);
    if (front) return front;
    const defines = { ...source.defines, FRONT_ONLY: 1 };
    for (const name of paint) delete (defines as Record<string, unknown>)[name];
    front = new T.ShaderMaterial({
      name: "Front of a fighter", defines, uniforms: source.uniforms, side: source.side,
      vertexShader: source.vertexShader, fragmentShader: source.fragmentShader, colorWrite: false, blending: T.NoBlending,
    });
    this.fronts.set(source, front);
    source.addEventListener("dispose", () => front.dispose());
    return front;
  }

  // Draw how near they are. Until `forget`, their surfaces go by that.
  draw(renderer: T.WebGLRenderer, camera: T.Camera, size: T.Vector2, fighters: readonly T.Object3D[]) {
    const undo: (() => void)[] = [], shown = fighters.filter(({ visible }) => visible);
    if (!shown.length) return;
    for (const root of shown) root.traverse(object => {
      if (isSplat(object)) {
        const { material } = object;
        // A copy of a material has copies of these.
        material.uniforms.frontDepth = this.depth;
        material.uniforms.frontKnown = this.known;
        object.material = this.front(material);
        undo.push(() => { object.material = material; });
      } else if ((object as Partial<T.Mesh>).geometry) {
        const { mask } = object.layers;
        object.layers.mask = 0;
        undo.push(() => { object.layers.mask = mask; });
      }
    });
    const previous = renderer.getRenderTarget(), { autoClear } = renderer;
    this.target.setSize(size.x, size.y);
    renderer.setRenderTarget(this.target);
    try {
      renderer.autoClear = false;
      renderer.clear();
      for (const root of shown) renderer.render(root, camera);
      this.known.value = true;
    } finally {
      renderer.autoClear = autoClear;
      renderer.setRenderTarget(previous);
      for (const step of undo) step();
    }
  }
  // Link what these surfaces need for it while the game loads, and draw it once.
  private readonly kept = new T.Group();
  prepare(renderer: T.WebGLRenderer, camera: T.Camera, fighters: readonly T.Object3D[]) {
    const known = new Set<string>();
    for (const root of fighters) root.traverse(object => {
      if (!isSplat(object)) return;
      const material = this.front(object.material), key = JSON.stringify(material.defines) + material.side;
      if (known.has(key)) return;
      known.add(key);
      // Three releases a program along with its last material, so these stay.
      this.kept.add(new T.Mesh(object.geometry, material.clone()));
    });
    return this.onTarget(renderer, () => renderer.compileAsync(this.kept, camera));
  }
  rehearse(renderer: T.WebGLRenderer, camera: T.Camera) {
    const hide = reveal(this.kept);
    try { this.onTarget(renderer, () => renderer.render(this.kept, camera)); } finally { hide(); }
  }
  private onTarget<R>(renderer: T.WebGLRenderer, draw: () => R) {
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    try { return draw(); } finally { renderer.setRenderTarget(previous); }
  }
  forget() { this.known.value = false; }
}
