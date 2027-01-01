import assert from "node:assert/strict";
import { test } from "node:test";
import { BufferGeometry, Mesh, Plane, Scene, Triangle, Vector3 } from "three";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom", optimizeDeps: { noDiscovery: true } });
const { nearPatch, section, capCorners } = await server.ssrLoadModule("/src/sever.ts");
const { skinCells } = await server.ssrLoadModule("/src/skinCells.ts");
const { bestiary } = await server.ssrLoadModule("/src/bestiary.ts");
const { Figure } = await server.ssrLoadModule("/src/figures.ts");
const { FighterBlood } = await server.ssrLoadModule("/src/spatter.ts");
const { BufferAttribute } = await server.ssrLoadModule("three");
await server.close();

test("the quick answer to what a blade has reached is the right one", () => {
  let seed = 5;
  const any = (size = 1) => ((seed = seed * 16807 % 2147483647) / 2147483647 - .5) * 2 * size, spot = size => new Vector3(any(size), any(size), any(size));
  const closest = new Vector3(), told = [0, 0];
  for (let i = 0; i < 300; i++) {
    const patch = new Triangle(spot(1), spot(1), spot(1));
    // A blade that hardly moves sweeps almost nothing.
    if (i % 10 === 0) patch.c.copy(patch.a).lerp(patch.b, .5);
    if (i % 30 === 0) patch.b.copy(patch.a);
    const near = nearPatch(patch, .14);
    for (let j = 0; j < 200; j++) {
      const p = spot(1.2), expected = patch.closestPointToPoint(p, closest).distanceTo(p) < .14;
      assert.equal(near(p), expected, `${i} ${j}`);
      told[+expected]++;
    }
  }
  assert.ok(told.every(n => n > 1000), `${told}`);
});

test("a cut from a few samples is the cut that all of them would give", () => {
  let seed = 11;
  const any = () => (seed = seed * 16807 % 2147483647) / 2147483647 - .5;
  const blank = () => new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(3 * capCorners), 3));
  const tally = { both: 0, one: 0, none: 0 }, off = { width: [], center: [], share: [], mean: [] };
  const width = ({ cap }) => {
    const at = cap.getAttribute("position"), center = new Vector3().fromBufferAttribute(at, 0), p = new Vector3();
    let sum = 0;
    for (let i = 1; i < at.count; i += 3) sum += p.fromBufferAttribute(at, i).distanceTo(center);
    return { center, size: sum / (at.count / 3) };
  };
  for (const form of bestiary.keys()) {
    const fig = new Figure(true, form);
    new Scene().add(fig.root);
    fig.root.updateMatrixWorld(true);
    for (const { node } of fig.bones) {
      const mesh = node.children[0], cells = skinCells(mesh.geometry);
      if (!cells) continue;
      // Without its cells, every sample of a part is looked at.
      const bare = new BufferGeometry();
      for (const name of ["center", "parentBind"]) if (mesh.geometry.hasAttribute(name)) bare.setAttribute(name, mesh.geometry.getAttribute(name));
      bare.boundingBox = mesh.geometry.boundingBox;
      const whole = new Mesh(bare, mesh.material);
      whole.matrixWorld.copy(mesh.matrixWorld);
      const box = bare.boundingBox, size = box.getSize(new Vector3());
      for (let i = 0; i < 12; i++) {
        const point = mesh.localToWorld(box.getCenter(new Vector3()).add(new Vector3(any(), any(), any()).multiply(size).multiplyScalar(.8)));
        const normal = new Vector3(any(), any() * 2, any()).normalize(), along = new Vector3(any(), any(), any()).cross(normal).normalize(), across = along.clone().cross(normal);
        const corner = (a, b) => point.clone().addScaledVector(along, a).addScaledVector(across, b);
        const blow = { point, plane: new Plane().setFromNormalAndCoplanarPoint(normal, point),
          sweep: [new Triangle(corner(-2, -2), corner(2, -2), corner(2, 2)), new Triangle(corner(-2, -2), corner(2, 2), corner(-2, 2))] };
        const few = section(mesh, blow, i % 4 === 0, blank), all = section(whole, blow, i % 4 === 0, blank);
        tally[few && all ? "both" : few || all ? "one" : "none"]++;
        if (!few || !all) continue;
        const a = width(few), b = width(all);
        off.width.push(Math.abs(a.size / b.size - 1));
        off.center.push(a.center.distanceTo(b.center) / b.size);
        off.share.push(Math.abs(few.fractions[0] - all.fractions[0]));
        off.mean.push(few.means[0].distanceTo(all.means[0]) / size.length());
      }
    }
    fig.dispose();
  }
  const at = (list, share) => list.sort((a, b) => a - b)[Math.floor(share * (list.length - 1))];
  const said = JSON.stringify({ tally, ...Object.fromEntries(Object.entries(off).map(([name, list]) => [name, [.5, .95, 1].map(s => +at(list, s).toFixed(3))])) });
  assert.ok(tally.both > 300 && tally.one < .02 * tally.both, said);
  assert.ok(at(off.width, .5) < .05 && at(off.width, .95) < .15 && at(off.center, .95) < .15 && at(off.share, .95) < .03 && at(off.mean, .95) < .03, said);
});

test("blood in the air lands a frame after the blow, one blow at a time", () => {
  const hero = new Figure(false, 0), blood = new FighterBlood(hero), blade = hero.bladeHeel.parent.children[0];
  new Scene().add(hero.root);
  hero.root.updateMatrixWorld(true);
  const landed = () => [...blood.patches].filter(([mesh]) => mesh !== blade).reduce((sum, [, { marks }]) => sum + marks.filter(mark => mark.w).length, 0);
  const point = hero.root.getObjectByName("spine").getWorldPosition(new Vector3()).add(new Vector3(0, 0, 1));
  const blow = { point, travel: new Vector3(1, 0, 0), speed: 20, edgeFraction: .6, edgeSide: 1 };
  blood.hitSoon(blow, true);
  blood.hitSoon(blow, true);
  assert.ok(blood.patches.has(blade), "the steel is bloody at once");
  // What the blow was told with may be used again.
  point.set(99, 99, 99);
  blood.land();
  assert.equal(landed(), 0);
  blood.land();
  const first = landed();
  assert.ok(first > 0);
  blood.land();
  assert.ok(landed() > first);
  blood.hitSoon({ ...blow, point: new Vector3() }, true);
  blood.reset();
  blood.land();
  blood.land();
  assert.equal(blood.patches.size, 0);
});
