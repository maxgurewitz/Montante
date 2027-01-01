import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3, Matrix4, Texture, TextureLoader, Vector3 } from "three";
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import { createServer } from "vite";

function skinPoints(mesh, stride) {
  const centers = mesh.geometry.getAttribute("center"), points = [];
  for (let i = 0; i < centers.count; i += stride) points.push(new Vector3().fromBufferAttribute(centers, i));
  return points;
}

for (const kind of ["wood", "horn"]) test(`the jackal carries, draws and lowers its greatbow of ${kind} clear of its moving body`, async t => {
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  t.after(() => server.close());
  const { Figure } = await server.ssrLoadModule("/src/figures.ts");
  const { greatbow, jackalForm, jackalMelee } = await server.ssrLoadModule("/src/bestiary.ts");
  const { groundY } = await server.ssrLoadModule("/src/world.ts");
  const { hornBow } = await server.ssrLoadModule("/src/greatbow.ts");
  hornBow.value = kind === "horn";
  const f = new Figure(true, jackalForm);
  t.after(() => f.dispose());

  // The bow is made of joints of the skeleton, each with its model.
  const named = name => f.nodes.filter(node => node.name === name);
  const [bow] = named("bow"), [nocked] = named("nocked"), [gripContact] = named("grip-contact");

  // Use the posed render geometry so a clear wrist or grip cannot hide a
  // fingertip, curved limb or taut string crossing the coat farther away.
  const body = [], moving = [];
  for (const { node } of f.bones) {
    const mesh = node.children[0], [part] = node.name.split("-");
    if (["hand","thumb","fingers","fingertips"].includes(part)) {
      moving.push({ name: node.name, mesh, points: skinPoints(mesh, 19), hand: true });
    } else {
      const points = skinPoints(mesh, 5);
      body.push({ name: node.name, arm: part==="arm" || part==="forearm", mesh,
        bounds: new Box3().setFromPoints(points), hull: new ConvexHull().setFromPoints(points), inverse: new Matrix4() });
    }
  }
  for (const limb of [...named("bow-limb"), ...named("bow-tip")]) {
    moving.push({ name: "stave", mesh: limb, points: skinPoints(limb, 2) });
  }
  for (const mesh of named("bow-string")) moving.push({ name: "string", mesh,
    points: Array.from({length: 33}, (_,i) => new Vector3(0, i/32-.5, 0)) });
  moving.push({ name: "nocked arrow", mesh: nocked, points: skinPoints(nocked, 1) });

  const matrix = new Matrix4(), point = new Vector3(), worldGrip = new Vector3();
  let time = 0;
  function check(label) {
    f.root.updateMatrixWorld(true);
    for (const part of body) part.inverse.copy(part.mesh.matrixWorld).invert();
    for (const item of moving) {
      if (!item.mesh.visible) continue;
      for (const part of body) {
        if (item.hand && part.arm) continue; // The hand is joined to its forearm.
        matrix.multiplyMatrices(part.inverse, item.mesh.matrixWorld);
        for (const sample of item.points) {
          point.copy(sample).applyMatrix4(matrix);
          if (part.bounds.containsPoint(point) && part.hull.containsPoint(point))
            assert.fail(`${label}: ${item.name} inside ${part.name}`);
        }
      }
      if (item.name === "stave") for (const sample of item.points)
        assert.ok(point.copy(sample).applyMatrix4(item.mesh.matrixWorld).y > groundY, label+" bow below ground");
    }
    gripContact.getWorldPosition(worldGrip);
    assert.ok(worldGrip.distanceTo(bow.getWorldPosition(point)) < .005, label+" lost grip");
  }
  for (const [move, aimX, cut, voiced=false] of [["walk",0], ["bow",-3], ["bow",3], ["bow",2,.69], ["bow",3,.90],
    ["stomp",0], ["backhand",0], ["walk",0,0,true], ["bow",1,0,true], ["stomp",0,0,true]]) {
    time += 1;
    const duration = move === "bow" ? greatbow.duration : jackalMelee[move]?.duration ?? 2;
    f.act.aim = voiced ? new Vector3(aimX, 0, -4) : new Vector3(aimX, 1.1, -9);
    f.act.move = move === "walk" ? undefined : move;
    for (let i = 0; i <= 100; i++) {
      const phase = i/100, dt = duration/100;
      if (cut && phase > cut) {
        f.act.move = undefined;
        f.act.recoil = { x: .77, z: -.6, strength: 1.4, drop: .1, phase: Math.min(1,5*(phase-cut)), air: 0 };
      } else f.act.recoil = undefined;
      const step = move === "walk" ? 2.7*dt : 0;
      f.root.position.z -= step;
      f.advanceFeet(step, dt);
      f.callGape=voiced ? .83 : 0;
      f.animate(time+duration*phase, 0, f.act.move ? phase : -1, 1, 0);
      check(`${move} ${aimX} at ${phase}`);
    }
    f.root.position.z = 0;
    time += duration;
  }
});
