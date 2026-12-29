import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, PerspectiveCamera, Vector2, Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

let rules, Fairy, FairyHealing, refillPhase;
before(async () => {
  rules = await openRules();
  ({ Fairy } = await rules.load("/src/fairy.ts"));
  ({ FairyHealing } = await rules.load("/src/fairyHealing.ts"));
  ({ refillPhase } = await rules.load("/src/fairyRefill.ts"));
  const gradient = () => ({ addColorStop() { } });
  const context = {
    createRadialGradient: gradient, createLinearGradient: gradient, save() { }, clip() { },
    translate() { }, scale() { }, fill() { }, fillRect() { }, stroke() { }, beginPath() { }, ellipse() { }, fill() { }, restore() { }
  };
  // Pictures never finish loading here.
  const picture = { addEventListener() { } };
  globalThis.document = { createElement: () => ({ getContext: () => context }), createElementNS: () => picture };
  globalThis.Path2D = class { };
});
after(async () => { delete globalThis.document; delete globalThis.Path2D; await rules?.close(); });

function rig() {
  const root = new Group(), torso = new Group(), fairy = new Fairy();
  root.add(torso);
  for (const name of ["head", "spine", "hip", "cape", "arm-left", "arm-right", "forearm-left", "forearm-right",
    "thigh-left", "thigh-right", "shin-left", "shin-right"]) {
    const joint = new Group();
    joint.name = name;
    torso.add(joint);
    if (name.startsWith("arm-")) {
      const side = name === "arm-left" ? -1 : 1;
      joint.position.set(side * .22, 1.5, 0);
      const geometry = new BufferGeometry();
      geometry.setAttribute("center", new Float32BufferAttribute([side * .12, .05, 0], 3));
      joint.add(new Mesh(geometry));
    }
  }
  fairy.reset(root.position);
  const healing = new FairyHealing(fairy, root);
  return { root, torso, fairy, healing };
}
// The fighter whose health the rules refill.
function patient() {
  const { Game, setInputs, idle, layRun, fighterAt } = rules;
  new Game().enter();
  setInputs([idle()]);
  layRun({ seed: 3, players: 1 });
  return fighterAt(0);
}
// What a player's screen is told about the refill.
const refilling = f => rules.Refill.has(f), phaseOf = f => refilling(f) ? refillPhase(rules.Refill, f) : 0;

test("the close and gameplay fairy share a continuous posed mesh and valid joint bindings", () => {
  const {fairy}=rig();
  const mesh=fairy.figure.mesh, geometry=mesh.geometry;
  const joints=mesh.material.uniforms.joints.value;
  const binding=geometry.getAttribute("binding");
  const bends=new Set();
  for (let i=0;i<binding.count;i++) {
    const bone=binding.getX(i), weight=binding.getZ(i);
    assert.ok(joints[bone] && weight>=0 && weight<=1);
    if (weight>0) assert.ok(joints[bone+1]);
    if (weight>0 && weight<1) bends.add(bone);
  }
  assert.equal(bends.size,4,"both elbows and knees have blended vertices");
  const camera=new PerspectiveCamera(46);
  fairy.root.updateMatrixWorld();
  function triangles(distance) {
    camera.position.copy(fairy.root.position);
    camera.position.z+=distance;
    camera.updateMatrixWorld();
    mesh.onBeforeRender(null,null,camera);
    const {start,count}=geometry.drawRange;
    assert.ok(count>0 && start+count<=geometry.index.count);
    return count/3;
  }
  const close=triangles(.45), field=triangles(14);
  assert.ok(field<close/4);
  assert.equal(triangles(.45),close);
});

test("the fairy heals 36 before each boss and 12 after other regular waves, capped at full health", async () => {
  const { waveHealTarget } = await rules.load("/src/waves.ts");
  for (const wave of [4, 9, 14, 19]) {
    assert.equal(waveHealTarget(wave, 38, 100), 74);
    assert.equal(waveHealTarget(wave, 85, 100), 100);
  }
  for (const wave of [1, 2, 3, 6, 8, 11]) {
    assert.equal(waveHealTarget(wave, 38, 100), 50);
  }
});

test("wave and boss refills begin at fingertip contact and stay attached to a turning, moving fighter", () => {
  for (const [encounter, hp, target, duration, hz] of [
    ["wave", 38, 50, 2.125, 30], ["wave", 38, 74, 2.125, 60], ["wave", 96, 100, 2.125, 60],
    ["boss", 35, 100, 2.5, 60], ["boss", 25, 100, 2.5, 15],
  ]) {
    const { root, torso, fairy, healing } = rig(), f = patient();
    rules.Health.left[f] = hp;
    rules.startRefill(f, encounter, target);
    const dt = 1 / hz, travel = new Vector2(6, 1), tip = new Vector3();
    let current = hp, approach = 0, contact = 0, frames = 0, peakLight = 0;
    while (refilling(f) && frames++ < 5 * hz) {
      root.position.x += travel.x * dt; root.position.z += travel.y * dt;
      root.rotation.y += 1.7 * dt; torso.rotation.z = .19 * Math.sin(frames * dt * 9);
      // As in the game, a frame is drawn from what the rules have just done.
      rules.stepRefill(f, dt);
      healing.send(refilling(f));
      // On the last step the refill is over before she is drawn.
      const seconds = fairy.update(dt, root.position, travel, false) || (refilling(f) ? 0 : dt), next = rules.Health.left[f];
      healing.show(phaseOf(f));
      if (!seconds) {
        approach += dt;
        assert.equal(next, hp);
        assert.ok(!healing.sparks.visible && healing.sparks.material.uniforms.light.value === 0);
      } else {
        if (refilling(f)) {
          assert.ok(fairy.figure.fingertips(tip).distanceTo(fairy.contactPoint) < 1e-7);
          // The first glint burns in her hand, not where it was a frame ago.
          const glint = new Vector3().fromBufferAttribute(healing.sparks.geometry.getAttribute("center"), 0);
          assert.ok(glint.distanceTo(tip.setY(tip.y + .015)) < 1e-6);
        }
        contact += seconds;
        assert.ok(next > current && next <= target);
        assert.equal(healing.sparks.visible, next < target);
        current = next;
        peakLight = Math.max(peakLight, healing.sparks.material.uniforms.light.value);
      }
    }
    assert.ok(Math.abs(approach - 1.45) < dt + .01);
    // Adding up sixtieths of a second is only right to the last few digits.
    contact = Number(contact.toFixed(9));
    assert.ok(contact >= duration && contact < duration + dt);
    assert.equal(current, target);
    assert.equal(peakLight, 1);
    assert.equal(healing.sparks.material.uniforms.light.value, 0);
    assert.equal(fairy.update(dt, root.position, travel, false), 0);
  }
});

test("full vitality, death, and interrupted healing leave no pending refill or light", () => {
  const { root, fairy, healing } = rig(), f = patient(), travel = new Vector2();
  const step = seconds => {
    rules.stepRefill(f, seconds);
    healing.send(refilling(f));
    const touch = fairy.update(seconds, root.position, travel, false);
    healing.show(phaseOf(f));
    return touch;
  };
  for (const hp of [0, 100]) {
    rules.Health.left[f] = hp;
    rules.startRefill(f, "boss", 100);
    assert.equal(refilling(f), false);
  }
  rules.Health.left[f] = 40;
  rules.startRefill(f, "wave", 52);
  for (let i = 0; i < 20; i++) step(.09);
  assert.equal(healing.sparks.visible, true);
  rules.finishRefill(f);
  const health = rules.Health.left[f];
  assert.equal(step(.15), 0);
  assert.equal(rules.Health.left[f], health);
  assert.equal(healing.sparks.visible, false);
  assert.equal(healing.sparks.material.uniforms.light.value, 0);
});
