import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";
import * as T from "three";

const server = await createServer({ appType: "custom", logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false } });
after(() => server.close());
const { FighterFront, frontUniforms } = await server.ssrLoadModule("/src/fighterFront.ts");

const splat = (defines, uniforms = {}) => new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial({ defines, uniforms: { ...frontUniforms(), ...uniforms } }));
// Notes what would be drawn, and with what.
function stub() {
  const drawn = [];
  let target = null;
  return { drawn, autoClear: true, getRenderTarget: () => target, setRenderTarget(next) { target = next; }, clear() {},
    render(root) { root.traverse(part => { if (part.geometry && part.layers.mask) drawn.push([part, part.material]); }); } };
}

test("the depth of a fighter comes first, and everything is put back", () => {
  const front = new FighterFront(), renderer = stub(), size = new T.Vector2(40, 30), root = new T.Group();
  const clean = splat({ BAKED_FIGHTER: 1, FITTED_STEEL: 1 }), stained = splat({ BAKED_FIGHTER: 1, FITTED_STEEL: 1, FIGHTER_BLOOD: 1 });
  const fading = splat({ BAKED_FIGHTER: 1 }, { presence: { value: .4 } }), glow = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial());
  root.add(clean, stained, fading, glow);
  const own = root.children.map(({ material }) => material);
  front.draw(renderer, new T.Camera(), size, [root]);
  assert.deepEqual(renderer.drawn.map(([part]) => part), [clean, stained], "only solid splats of a fighter cover anything");
  const [[, a], [, b]] = renderer.drawn;
  assert.deepEqual(a.defines, { FITTED_STEEL: 1, FRONT_ONLY: 1 });
  assert.deepEqual(b.defines, a.defines, "blood needs no program of its own");
  assert.equal(a.uniforms, own[0].uniforms, "it moves with whatever moves the surface");
  assert.deepEqual(root.children.map(({ material }) => material), own);
  assert.ok(root.children.every(({ layers }) => layers.mask === 1));
  assert.equal(renderer.getRenderTarget(), null);
  assert.equal(renderer.autoClear, true);
  assert.equal(own[0].uniforms.frontKnown.value, true);
  assert.equal(own[1].uniforms.frontKnown, own[0].uniforms.frontKnown);
  front.forget();
  assert.equal(own[0].uniforms.frontKnown.value, false, "other pictures don't go by it");
});

test("nobody in the picture hides nothing", () => {
  const front = new FighterFront(), renderer = stub(), root = new T.Group().add(splat({ BAKED_FIGHTER: 1 }));
  root.visible = false;
  front.draw(renderer, new T.Camera(), new T.Vector2(4, 4), [root]);
  assert.equal(renderer.drawn.length, 0);
  assert.equal(root.children[0].material.uniforms.frontKnown.value, false);
});
