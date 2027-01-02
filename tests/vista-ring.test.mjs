import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// The far land goes all the way round. Noise that does not fit a whole number
// of times into the ring leaves an upright line behind the fighter.
test("all that is laid over the far land meets itself", () => {
  const source = readFileSync(new URL("../src/vista/vista.ts", import.meta.url), "utf8");
  const laid = [...source.matchAll(/textureLod\(ripple,vec2\((az|side|turn)\*([^-+,]+)/g)];
  assert.ok(laid.length > 20);
  for (const [, name, times] of laid) assert.match(times, name === "turn" ? /^\d+\.(\/tau)?$/ : /^\d+\.\/tau$/);
});
