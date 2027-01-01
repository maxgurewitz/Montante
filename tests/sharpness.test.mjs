import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
const { Sharpness } = await server.ssrLoadModule("/src/view/sharpness.ts");
await server.close();

// A made-up device. The processor and the pixels work side by side, no frame
// comes before the screen or the browser wants one, and no two are quite alike.
// `fixed` is what the graphics card does before the pixels, at any sharpness.
function device({ beat = 1 / 60, cpu = .004, gpu = .006, fixed = 0 }) {
  const load = { beat, cpu, gpu, fixed }, sharpness = new Sharpness(), log = [];
  let time = 0, seed = 1;
  const noise = () => (seed = seed * 16807 % 2147483647) / 2147483647 * .06 - .03;
  return {
    load, log, sharpness,
    play(seconds) {
      const from = time, start = log.length;
      while (time < from + seconds) {
        const frame = Math.max(load.beat, load.cpu * (1 + noise()), (load.fixed + load.gpu * sharpness.scale ** 2) * (1 + noise()));
        time += frame;
        sharpness.frame(frame);
        log.push({ frame, scale: sharpness.scale });
      }
      const part = log.slice(start), total = part.reduce((sum, { frame }) => sum + frame, 0);
      return { scale: part.reduce((sum, { frame, scale }) => sum + frame * scale, 0) / total, fps: part.length / total };
    },
  };
}

test("a heavy moment costs sharpness, which comes back within 20 seconds", () => {
  const game = device({});
  assert.equal(game.play(20).scale, 1);
  game.load.gpu = .07;
  game.play(14);
  assert.ok(game.sharpness.scale < .7);
  game.load.gpu = .006;
  game.play(20);
  assert.equal(game.sharpness.scale, 1);
});

test("a picture that is as sharp as the device can bear stays put", () => {
  const { sharpness, ...game } = device({ gpu: .045 });
  game.play(30);
  const { scale, fps } = game.play(300);
  assert.ok(scale > .6 && scale < .9, `${scale}`);
  assert.ok(fps > 30, `${fps}`);
  const steps = game.log.slice(-6000).filter(({ scale }, i, all) => i && scale !== all[i - 1].scale).length;
  assert.ok(steps < 12, `${steps} changes`);
});

test("a screen of 50 or 40 beats a second gets its sharpness back", () => {
  for (const beat of [1 / 50, 1 / 40]) {
    const game = device({ beat });
    game.load.gpu = .07;
    game.play(14);
    assert.ok(game.sharpness.scale < .7);
    game.load.gpu = .006;
    game.play(60);
    assert.equal(game.sharpness.scale, 1, `${beat}`);
  }
});

test("frames that are late for another reason than the pixels keep the picture sharp", () => {
  for (const load of [{ beat: 1 / 30 }, { cpu: .045 }]) {
    const game = device(load);
    game.play(15);
    assert.equal(game.sharpness.scale, 1, JSON.stringify(load));
    assert.ok(game.play(600).scale > .97, JSON.stringify(load));
  }
});

test("a few percent are not worth a blurred picture", () => {
  for (const load of [{ fixed: .036, gpu: .003 }, { fixed: .034, gpu: .003 }, { fixed: .04, gpu: .006 }]) {
    const { scale } = device(load).play(600);
    assert.ok(scale > .97, `${JSON.stringify(load)} ${scale}`);
  }
});

test("a good deal faster is worth it, though much of the work stays", () => {
  const game = device({ fixed: .02, gpu: .025 });
  game.play(30);
  const { scale, fps } = game.play(300);
  assert.ok(scale < .9 && fps > 29, `${scale} ${fps}`);
});

test("a phone at 30 frames a second gives up pixels in a heavy moment and gets them back", () => {
  const game = device({ beat: 1 / 30 });
  game.play(20);
  game.load.gpu = .048;
  game.play(14);
  assert.ok(game.sharpness.scale < .7);
  game.load.gpu = .006;
  game.play(80);
  assert.equal(game.sharpness.scale, 1);
});

test("a slow processor with uneven work does not make the picture pulse", () => {
  const game = device({ cpu: .045 });
  for (let i = 0; i < 60; i++) { game.load.cpu = .045 * (1 + .4 * Math.sin(i * 2.4)); game.play(15); }
  const steps = game.log.filter(({ scale }, i, all) => i && scale !== all[i - 1].scale).length;
  assert.ok(steps < 80, `${steps} changes in 15 minutes`);
});

test("a long pause says nothing about the device", () => {
  const sharpness = new Sharpness();
  for (let i = 0; i < 20; i++) assert.equal(sharpness.frame(5), false);
  assert.equal(sharpness.scale, 1);
});
