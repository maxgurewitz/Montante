import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";
import * as T from "three";

const server = await createServer({ appType: "custom", logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false } });
after(() => server.close());
const { SolidFront, frontUniforms } = await server.ssrLoadModule("/src/solidFront.ts");

const { Coat } = await server.ssrLoadModule("/src/coatLayer.ts");
const { enableInjury } = await server.ssrLoadModule("/src/enemyWounds.ts");
const { CorpseStore } = await server.ssrLoadModule("/src/corpseStore.ts");

const splat = (defines, uniforms = {}) => new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial({ defines, uniforms: { ...frontUniforms(), ...uniforms } }));
// Notes what would be drawn, and with what.
function stub() {
  const drawn = [];
  let target = null;
  return { drawn, autoClear: true, getRenderTarget: () => target, setRenderTarget(next) { target = next; }, clear() {},
    render(root) { root.traverse(part => { if (part.geometry && part.layers.mask) drawn.push([part, part.material]); }); } };
}

test("the depth of a fighter comes first, and everything is put back", () => {
  const front = new SolidFront(), renderer = stub(), size = new T.Vector2(40, 30), root = new T.Group();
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
  const front = new SolidFront(), renderer = stub(), root = new T.Group().add(splat({ BAKED_FIGHTER: 1 }));
  root.visible = false;
  front.draw(renderer, new T.Camera(), new T.Vector2(4, 4), [root]);
  assert.equal(renderer.drawn.length, 0);
  assert.equal(root.children[0].material.uniforms.frontKnown.value, false);
});

test("a used skin never empties what all bodies go by", () => {
  const front = new SolidFront(), store = new CorpseStore(new T.Scene()), beast = () => splat({ BEAST_SURFACE: 1 });
  const body = new T.Mesh(new T.BufferGeometry(), store.skin(beast().material));
  const draw = (...meshes) => front.draw(stub(), new T.Camera(), new T.Vector2(4, 4), [new T.Group().add(...meshes)]);
  draw(body);
  const { frontDepth, frontKnown } = body.material.uniforms, depth = frontDepth.value;
  assert.ok(depth.isDepthTexture);
  store.giveSkin(body.material);
  // This one has never been in a picture.
  assert.equal(store.skin(beast().material), body.material);
  assert.equal(frontDepth.value, depth);
  assert.equal(frontKnown.value, true);
  store.dispose();
});

test("skin covers, and what gives way or sorts itself does not", () => {
  const front = new SolidFront(), renderer = stub();
  const skin = splat({ BEAST_SURFACE: 1, HORN_GRAIN: 1 }), clay = splat({ BEAST_SURFACE: 1, SOLID_SKIN: 1 }), flat = splat({ BEAST_SURFACE: 1, FLAT_DEPTH: 1 }), mane = splat({ BEAST_SURFACE: 1, CHIMERA_STUDY: 1 }), hair = new Coat(skin, skin.geometry);
  const draw = () => { renderer.drawn.length = 0; front.draw(renderer, new T.Camera(), new T.Vector2(4, 4), [new T.Group().add(skin, clay, flat, mane, hair)]); };
  draw();
  assert.deepEqual(renderer.drawn.map(([part]) => part), [skin]);
  const [[, whole]] = renderer.drawn;
  assert.deepEqual(whole.defines, { BEAST_SURFACE: 1, FRONT_ONLY: 1 });
  // The first wound dresses the same material anew.
  skin.material.uniforms = { ...skin.material.uniforms };
  enableInjury(skin.material);
  draw();
  const [[, hurt]] = renderer.drawn;
  assert.notEqual(hurt, whole);
  assert.equal(hurt.uniforms, skin.material.uniforms);
  assert.equal(hurt.defines.ENEMY_WOUNDS, 1);
  draw();
  assert.equal(renderer.drawn[0][1], hurt, "and is then kept");
});
