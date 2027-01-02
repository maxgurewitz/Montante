import * as T from "three";
import { dayNight } from "./dayNight";
import { finerLook, tellFiner } from "./finer";

type Proxy = { slot: { mesh: T.Object3D }; top: boolean; proxy: T.Mesh };
interface Place { shadowOrigin: { value: T.Vector2 }; shadowSpan: { value: number }; shadowSlope: { value: T.Vector2 } }

// Shadows with more where it counts, on trial (see finer.ts).
//
//   trees ──► a wide map that is kept, and drawn anew only now and then ─┬─► the map of all shadows
//   bodies ─► each picture anew ─────────────────────────────────────────┤
//                                                                        └─► a near map, 12 mm to a texel
//
// Trees are most of what is drawn there, and hardly move. What that saves pays
// for the near map.
const wide = 96, wideSize = 1536, nearSpan = 18, nearSize = 1536;
// The wind moves the crowns. Nobody sees a shadow that is this many pictures late.
const lag = 6;

export class FinerShadows {
  private readonly kept = new T.WebGLRenderTarget(wideSize, wideSize, { depthBuffer: false, type: T.HalfFloatType, format: T.RGFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter });
  private readonly near = new T.WebGLRenderTarget(nearSize, nearSize, { depthBuffer: false, type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter });
  private readonly view = new T.Camera();
  private readonly woods = new T.Scene();
  private readonly paste = new T.Scene();
  private readonly middle = new T.Vector2(Infinity, Infinity);
  private readonly slope = new T.Vector2();
  private readonly window = { kept: { value: this.kept.texture }, from: { value: new T.Vector4() }, into: { value: 0 } };
  private age = 0;
  private stand = NaN;
  constructor(private readonly mask: T.WebGLRenderTarget, private readonly casters: T.Scene, private readonly place: Place) {
    const shape = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const sheet = new T.Mesh(shape, new T.ShaderMaterial({
      uniforms: this.window, depthTest: false, depthWrite: false, blending: T.CustomBlending, blendEquation: T.MaxEquation,
      vertexShader: "varying vec2 at;void main(){at=position.xy*.5;gl_Position=vec4(position.xy,0.,1.);}",
      // Into the near map they go beside the bodies, as they need another softness.
      fragmentShader: `uniform sampler2D kept;uniform vec4 from;uniform float into;varying vec2 at;
        void main(){vec2 c=texture2D(kept,at*from.z+from.xy).rg;gl_FragColor=into>0. ? vec4(0.,0.,c) : vec4(c,0.,0.);}`,
    }));
    sheet.frustumCulled = false;
    this.paste.add(sheet);
  }
  // Something happened to a tree: it was cut, or another one stands there.
  private standing(trees: readonly Proxy[]) {
    let sum = 0;
    trees.forEach(({ proxy: { visible, geometry, matrix: { elements: e } } }, i) => { if (visible) sum += (i + 1) * (geometry.id + e[0] * 3.1 + e[4] * 5.3 + e[5] * 7.9 + e[12] * 11.3 + e[13] * 13.1 + e[14] * 17.7); });
    return sum;
  }
  draw(renderer: T.WebGLRenderer, trees: readonly Proxy[]) {
    const { kept, near, woods, casters, paste, place, view, middle, window, mask } = this, { shadowOrigin: { value: origin }, shadowSpan, shadowSlope: { value: slope } } = place;
    const previous = renderer.getRenderTarget(), { autoClear } = renderer, { background } = casters, hero = origin.clone(), span = shadowSpan.value, alpha = renderer.getClearAlpha(), tint = renderer.getClearColor(new T.Color());
    renderer.setClearColor(0, 0);
    casters.background = null;
    const parts = trees.map(({ proxy }) => proxy);
    casters.remove(...parts);
    try {
      const stand = this.standing(trees), still = stand === this.stand && ++this.age < lag && Math.max(Math.abs(hero.x - middle.x), Math.abs(hero.y - middle.y)) < (wide - span) / 2 - 1 && this.slope.distanceToSquared(slope) < 1e-5;
      if (!still) {
        this.age = 0; this.stand = stand; this.slope.copy(slope);
        middle.copy(hero);
        shadowSpan.value = wide;
        woods.add(...parts);
        renderer.setRenderTarget(kept);
        renderer.render(woods, view);
        woods.remove(...parts);
        origin.copy(hero);
      }
      const sheet = (size: number, into: number) => {
        window.from.value.set((origin.x - middle.x) / wide + .5, (origin.y - middle.y) / wide + .5, size / wide, 0);
        window.into.value = into;
        renderer.autoClear = false;
        renderer.render(paste, view);
        renderer.autoClear = autoClear;
      };
      shadowSpan.value = span;
      renderer.setRenderTarget(mask);
      renderer.render(casters, view);
      sheet(span, 0);
      // The near map keeps to its own texels, or the edges would crawl as he walks.
      const cell = nearSpan / nearSize;
      origin.set(Math.round(hero.x / cell) * cell, Math.round(hero.y / cell) * cell);
      shadowSpan.value = nearSpan;
      renderer.setRenderTarget(near);
      renderer.render(casters, view);
      sheet(nearSpan, 1);
      const { diffusion, direction } = dayNight.uniform.value;
      finerLook.nearAt.set(origin.x, origin.y, nearSpan, 1);
      finerLook.nearSlope.copy(slope);
      tellFiner({ near: near.texture, sunSize: (.016 + .10 * diffusion) / Math.max(.3, direction.y) });
    } finally {
      origin.copy(hero);
      shadowSpan.value = span;
      casters.add(...parts);
      casters.background = background;
      renderer.autoClear = autoClear;
      renderer.setClearColor(tint, alpha);
      renderer.setRenderTarget(previous);
    }
  }
}
