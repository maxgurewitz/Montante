import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";
import { Vector2, Vector3 } from "three";

let server, Figure, RidingCape, RidingOutfit, capeLine, breastAt, dressCape;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  const load = path => server.ssrLoadModule(path);
  ({ Figure } = await load("/src/figures.ts"));
  ({ RidingCape } = await load("/src/ridingCape.ts"));
  ({ RidingOutfit } = await load("/src/ridingOutfit.ts"));
  ({ capeLine } = await load("/src/capeCut.ts"));
  ({ dressCape } = await load("/src/livery.ts"));
  ({ breastAt } = await load("/src/cuirassierCut.ts"));
});
after(() => server?.close());

const dressed = () => {
  const figure = new Figure(false, 0);
  figure.outfit = new RidingOutfit(figure);
  const cape = new RidingCape(figure);
  figure.wearCape(cape);
  return { figure, cape, node: figure.root.getObjectByName("cape") };
};

test("the cape hangs from the left shoulder and leaves the right one bare", () => {
  let right = -Infinity, left = Infinity, low = Infinity;
  for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) {
    const p = capeLine(i / 20, j / 20);
    right = Math.max(right, p.x); left = Math.min(left, p.x); low = Math.min(low, p.y);
  }
  assert.ok(right < .09, "it ends beside the spine, at " + right);
  assert.ok(left < -.45, "it opens past the arm, to " + left);
  // From 1.556 m up, the hem reaches the cuffs of the boots.
  assert.ok(low + 1.556 > .35 && low + 1.556 < .50, "hem at " + (low + 1.556));
  // The cord lies on the breastplate and not in it.
  assert.ok(breastAt(0, .3) < breastAt(.15, .3), "the breast is deepest down its middle");
});

test("it takes the place of the cloak and gives it back", () => {
  const { figure, cape, node } = dressed(), { surface, cloth } = figure.cloak;
  assert.equal(node.children[0], cape.mesh);
  assert.equal(cape.mesh.parent, node);
  assert.equal(surface.parent, null);
  assert.equal(figure.cloth, cape.hang);
  assert.ok(cape.trimmings.every(part => part.visible));
  figure.wearCape(undefined);
  assert.equal(node.children[0], surface);
  assert.equal(surface.parent, node);
  assert.equal(figure.cloth, cloth);
  assert.ok(cape.trimmings.every(part => !part.visible));
  figure.dispose();
});

test("the partner's lining is amber where the first fighter's is crimson, and dyeing one leaves the other", () => {
  const lining = mesh => {
    const { pigment, finish } = mesh.geometry.attributes, sum = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < finish.count; i++) if (finish.getX(i) === 0 && finish.getY(i) < .4) { n++; [0, 1, 2].forEach(k => { sum[k] += pigment.getComponent(i, k); }); }
    assert.ok(n > 1000);
    return sum.map(v => v / n);
  };
  const first = dressed(), second = dressed();
  dressCape([first.cape.mesh], "midnight");
  dressCape([second.cape.mesh], "bone");
  const [r, g] = lining(first.cape.mesh), [r2, g2, b2] = lining(second.cape.mesh);
  assert.ok(r > 12 * g, "crimson");
  assert.ok(g2 > .25 * r2 && g2 > 5 * b2 && r2 > g2, "amber");
  first.figure.dispose(); second.figure.dispose();
});

test("every sample is sewn to the cloth, and the cloth at rest leaves it in place", () => {
  const { figure, cape } = dressed(), { geometry } = cape.mesh, center = geometry.getAttribute("center"), chart = geometry.getAttribute("rewardChart");
  assert.equal(chart.count, center.count);
  for (let i = 0; i < chart.count; i += 97) {
    assert.ok(chart.getX(i) >= 0 && chart.getX(i) <= 1 && chart.getY(i) >= 0 && chart.getY(i) <= 1);
    const p = new Vector3().fromBufferAttribute(center, i), at = cape.hang.sample(p.clone(), new Vector2(chart.getX(i), chart.getY(i)));
    assert.ok(at.distanceTo(p) < 1e-5);
  }
  figure.dispose();
});

test("cuts to either side, a run and a sudden stop never throw it over his head or through the ground", () => {
  const { figure, cape, node } = dressed(), p = new Vector3(), top = new Vector3(), last = new Vector3();
  let time = 0;
  const frame = (speed, swing, side) => {
    time += 1 / 60;
    figure.root.position.z -= speed * 7 / 60;
    figure.animate(time, speed, swing, side, 0);
    figure.root.updateMatrixWorld(true);
    top.setFromMatrixPosition(figure.root.getObjectByName("head").matrixWorld);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 5; i++) {
      const bone = cape.hang.bones[j * 5 + i];
      p.copy(capeLine(i / 4, j / 7)).applyMatrix4(bone).applyMatrix4(node.matrixWorld);
      assert.ok(p.toArray().every(Number.isFinite));
      assert.ok(p.y > 0, "through the ground");
      // A raised arm lifts the shoulder of it to his cheek, and nothing goes higher.
      if (j) assert.ok(p.y < top.y + .13, `over his chin at ${p.y - top.y} in row ${j}`);
    }
    last.copy(p);
  };
  for (let i = 0; i < 40; i++) frame(0, -1, 1);
  for (const side of [1, -1, 1, -1]) for (let i = 0; i < 36; i++) frame(0, i / 36, side);
  for (let i = 0; i < 60; i++) frame(1, -1, 1);
  for (let i = 0; i < 150; i++) frame(0, -1, 1);
  // It comes to rest hanging behind the left arm again.
  node.worldToLocal(last);
  assert.ok(last.distanceTo(capeLine(1, 1)) < .35, "front corner is off by " + last.distanceTo(capeLine(1, 1)));
  figure.dispose();
});

// How many patches of the cloth show their lining where the velvet should be.
const wrongPatches = (cape, node) => {
  const rest = [], now = [], P = (list, i, j) => list[j * 5 + i];
  for (let j = 0; j < 8; j++) for (let i = 0; i < 5; i++) {
    const p = capeLine(i / 4, j / 7);
    rest.push(p); now.push(p.clone().applyMatrix4(cape.hang.bones[j * 5 + i]));
  }
  const facing = (list, i, j) => {
    const a = P(list, i, j), b = P(list, i + 1, j), c = P(list, i, j + 1), d = P(list, i + 1, j + 1);
    return d.clone().sub(a).cross(c.clone().sub(b)).normalize().dot(a.clone().add(b).add(c).add(d).setY(0).normalize());
  };
  let wrong = 0;
  for (let j = 1; j < 7; j++) for (let i = 0; i < 4; i++) if (facing(now, i, j) * Math.sign(facing(rest, i, j)) < -.35) wrong++;
  return wrong;
};

test("quick turns with the sword don't leave it inside out or upside down", () => {
  const { figure, cape, node } = dressed(), at = new Vector3(), hem = new Vector3();
  let time = 0, longest = 0, inside = 0;
  for (let turn = 0; turn < 24; turn++) for (let i = 0; i < 24; i++) {
    time += 1 / 60;
    const side = turn % 3 ? 1 : -1, angle = [2.6, -3, 1.9, -2.2][turn % 4];
    if (i < 6) figure.root.rotation.y += angle / 6;
    figure.root.position.x += Math.sin(turn) * 5 / 60;
    figure.animate(time, turn % 2, i / 24, side, 0);
    figure.root.updateMatrixWorld(true);
    inside = wrongPatches(cape, node) >= 6 ? inside + 1 : 0;
    longest = Math.max(longest, inside);
    at.copy(capeLine(.5, 2 / 7)).applyMatrix4(cape.hang.bones[12]);
    hem.copy(capeLine(.5, 1)).applyMatrix4(cape.hang.bones[37]);
    assert.ok(hem.y < at.y, "upside down in turn " + turn);
  }
  assert.ok(longest <= 8, `inside out for ${longest} frames`);
  figure.dispose();
});

test("a cape that has turned inside out comes round again by itself", () => {
  const { figure, cape, node } = dressed(), p = new Vector3();
  let time = 0;
  const frame = () => { time += 1 / 60; figure.animate(time, 0, -1, 1, 0); figure.root.updateMatrixWorld(true); };
  for (let i = 0; i < 30; i++) frame();
  // Pull the hem round to his other side, so that the lining is out.
  const { pos, prev } = cape.hang.grid;
  for (let j = 1; j < 8; j++) for (let i = 0; i < 5; i++) {
    p.copy(capeLine((4 - i) / 4, j / 7)).applyMatrix4(node.matrixWorld);
    pos[j * 5 + i].copy(p); prev[j * 5 + i].copy(p);
  }
  let frames = 0;
  do { frame(); frames++; } while (wrongPatches(cape, node) && frames < 200);
  assert.ok(frames < 40, `it took ${frames} frames`);
  // And then it hangs freely again.
  for (let i = 0; i < 60; i++) frame();
  assert.equal(cape.hang.drawn, 0);
  figure.dispose();
});

test("the sun is gold and the moon is silver, and both lie on the back between the collar and the braid", () => {
  for (const kind of ["sun", "moon"]) {
    const { figure, cape } = dressed(), plain = cape.mesh.children.length;
    cape.embroider(undefined);
    assert.equal(cape.mesh.children.length, plain, "nobody has a crest unless they ask for one");
    cape.embroider(kind);
    const crest = cape.mesh.children.at(-1), { rewardChart: chart, pigment } = crest.geometry.attributes;
    assert.equal(crest.material, cape.mesh.material, "it moves with the cloth");
    let s = Infinity, across = 0, t = Infinity, down = 0, red = 0, blue = 0;
    for (let i = 0; i < chart.count; i++) {
      s = Math.min(s, chart.getX(i)); across = Math.max(across, chart.getX(i));
      t = Math.min(t, chart.getY(i)); down = Math.max(down, chart.getY(i));
      red += pigment.getX(i); blue += pigment.getZ(i);
    }
    assert.ok(s > .015 && across < .48, `${kind} across ${s} to ${across}`);
    assert.ok(t > .22 && down < .58, `${kind} down ${t} to ${down}`);
    if (kind === "sun") assert.ok(red > 3 * blue); else assert.ok(red < 1.6 * blue);
    cape.embroider(undefined);
    assert.equal(crest.visible, false);
    figure.dispose();
  }
});
