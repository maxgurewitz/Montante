import assert from "node:assert/strict";
import { test } from "node:test";
import jsqr from "jsqr";
import { createServer } from "vite";

// What is in an <svg> with one path of whole squares, as a camera would see it.
function photograph({ viewBox, d }, scale = 4) {
  const [, , size] = viewBox.split(" ").map(Number), side = size * scale, pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  for (const [, x, y, long] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    for (let row = y * scale; row < (+y + 1) * scale; row++) for (let at = x * scale; at < (+x + +long) * scale; at++) pixels.fill(0, 4 * (row * side + at), 4 * (row * side + at) + 3);
  }
  return [pixels, side, side];
}
const paper = () => {
  const drawn = {}, put = (name, value) => { drawn[name] = value; };
  return { drawn, setAttribute: put, querySelector: () => ({ setAttribute: put }) };
};

test("somebody else's camera reads the address of an invite", async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "silent" });
  try {
    const { drawScanCode } = await vite.ssrLoadModule("/src/scanCode.ts"), sides = [];
    for (const address of ["https://montante.maxgurewitz.com/?join=HORSE", "https://montante.maxgurewitz.com/qa/?fixture=co-op&server=rooms.example%3A443&transport=websocket&join=RAVEN"]) {
      const picture = paper();
      drawScanCode(picture, address);
      assert.equal(jsqr(...photograph(picture.drawn))?.data, address);
      sides.push(Number(picture.drawn.viewBox.split(" ")[2]));
    }
    // style.css gives the game's own address whole pixels for its squares.
    assert.equal(sides[0], 37);
  } finally { await vite.close(); }
});
