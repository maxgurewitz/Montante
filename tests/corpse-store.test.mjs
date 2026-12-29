import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Plane, Scene, Texture, TextureLoader, Triangle, Vector3 } from "three";
import { createServer } from "vite";

let server, Figure, DeathFX, CorpseStore;
before(async () => {
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  ({ Figure, DeathFX } = await server.ssrLoadModule("/src/figures.ts"));
  ({ CorpseStore } = await server.ssrLoadModule("/src/corpseStore.ts"));
});
after(async () => { mock.restoreAll(); await server?.close(); });

// Cut someone in two at this height of the spine. `slashed` has met the blade before.
function fell(scene, store, { form = 0, height = .5, slashed = false, tilt = 0 } = {}) {
  const rig = new Figure(true, form);
  scene.add(rig.root);
  rig.animate(0, 0, -1, 1, 0);
  rig.root.updateMatrixWorld(true);
  const point = rig.spine.node.localToWorld(new Vector3(0, height, 0)), normal = new Vector3(tilt, 1, 0).normalize();
  const plane = new Plane().setFromNormalAndCoplanarPoint(normal, point);
  const side = new Vector3(0, 0, 1), across = normal.clone().cross(side);
  const at = (x, z) => point.clone().addScaledVector(across, x).addScaledVector(side, z);
  const a = new Triangle(at(-2, -2), at(2, -2), at(2, 2)), b = new Triangle(a.a, a.c, at(-2, 2));
  const blow = { point, plane, sweep: [a, b], travel: new Vector3(1, 0, 0), speed: 25, edgeFraction: .6, edgeSide: 1 };
  if (slashed) rig.wounds.slash(rig.spine.node.children[0], blow, a, b, 1);
  return new DeathFX(rig, scene, blow, new Vector3(), undefined, undefined, undefined, store);
}
const plain = value => value?.toArray?.() ?? (ArrayBuffer.isView(value) ? [...value] : Array.isArray(value) ? value.map(plain) : value);
// What the cut parts would look like on the screen.
const look = body => ({
  skins: body.skins.map(({ defines, uniforms }) => ({ defines,
    ...Object.fromEntries(Object.entries(uniforms).filter(([, { value }]) => !value?.isTexture).map(([name, { value }]) => [name, plain(value)])) })),
  outlines: body.caps.map(({ cap }) => { const face = cap.getAttribute("position"); return [...face.array.slice(0, 3 * face.count)]; }),
  stumps: body.fractures.map(mesh => [mesh.name, ...mesh.position, ...mesh.quaternion, mesh.scale.x, ...mesh.material.uniforms.boneGrain.value]),
  organs: body.organs.map(({ type, mesh }) => [type, ...["center", "radii", "rotation"].map(name => [...mesh.geometry.getAttribute(name).array])]),
});

test("a body made of used parts looks like one made of new ones", () => {
  for (const next of [{ form: 0, height: .3 }, { form: 4 }]) {
    const scene = new Scene(), store = new CorpseStore(scene);
    const first = fell(scene, store, { form: next.form, slashed: true, tilt: .4 });
    assert.ok(first.skins.length && first.organs.length && first.blood.outlets.length);
    const used = { skins: [...first.skins], caps: [...first.caps], organs: [...first.organs], blood: first.blood };
    assert.ok(used.skins.some(skin => skin.uniforms.cutCenters.value.some(cut => cut.w > 0)));
    // All the way to a skeleton in the wind.
    for (let i = 0; i < 600; i++) assert.ok(first.update(1 / 60));
    const bones = first.remains.getObjectByName("Settled bones"), dust = first.remains.getObjectByName("Bone dust");
    let released = 0;
    for (const item of [...used.skins, ...used.caps.map(({ cap }) => cap), bones.material, dust.material]) item.addEventListener("dispose", () => released++);
    first.dispose();
    assert.equal(released, 0);
    assert.equal(scene.children.length, 0);

    const second = fell(scene, store, next), fresh = fell(scene, undefined, next);
    assert.ok(second.skins.some(skin => used.skins.includes(skin)));
    assert.ok(second.caps.some(cap => used.caps.includes(cap)));
    assert.ok(second.organs.every(organ => used.organs.includes(organ)));
    assert.equal(second.blood, used.blood);
    assert.deepEqual(look(second), look(fresh));
    assert.ok(second.skins.every(skin => skin.uniforms.cutCenters.value.every(cut => cut.w === 0)));
    // The old body no longer has a hand in how they are drawn.
    for (const { sides } of second.caps) for (const side of sides) assert.ok(!Object.hasOwn(side, "onBeforeRender") || side.onBeforeRender.length === 0);
    for (let i = 0; i < 360; i++) { second.update(1 / 60); fresh.update(1 / 60); }
    const skeleton = second.remains.getObjectByName("Settled bones"), expected = fresh.remains.getObjectByName("Settled bones");
    assert.equal(skeleton, bones);
    assert.equal(skeleton.geometry.instanceCount, expected.geometry.instanceCount);
    const count = 3 * skeleton.geometry.instanceCount;
    assert.deepEqual(skeleton.geometry.getAttribute("rest").array.slice(0, count), expected.geometry.getAttribute("rest").array.slice(0, count));
    second.dispose(); fresh.dispose(); store.dispose();
    assert.equal(released, used.skins.length + used.caps.length + 2);
    assert.equal(scene.children.length, 0);
  }
});

test("bodies that lie side by side never share a part", () => {
  const scene = new Scene(), store = new CorpseStore(scene);
  store.stock();
  const bodies = [0, 1, 2, 3].map(() => fell(scene, store));
  for (const parts of [bodies.flatMap(b => b.skins), bodies.flatMap(b => b.caps), bodies.flatMap(b => b.organs), bodies.flatMap(b => b.fractures), bodies.map(b => b.blood)])
    assert.equal(new Set(parts).size, parts.length);
  for (const body of bodies) body.dispose();
  store.dispose();
});
