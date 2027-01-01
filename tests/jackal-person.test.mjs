import assert from "node:assert/strict";
import { after, test } from "node:test";
import { Color } from "three";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
after(() => server.close());

test("the jackal has a person's skin on its hands and around its eyes, and nowhere on its feet", async () => {
  const { buildEnemyPart } = await server.ssrLoadModule("/src/enemySurface.ts");
  const { jackalForm } = await server.ssrLoadModule("/src/bestiary.ts");
  const { jackalOrbit } = await server.ssrLoadModule("/src/jackalSculpt.ts");
  // Skin is warm: it has more red in it than blue. The hide is a bluish black.
  const warmth = splats => splats.reduce((sum, { c }) => { const { r, b } = new Color(c); return sum + r - b; }, 0) / splats.length;
  const part = name => buildEnemyPart(name, jackalForm, 0, 1).filter(splat => !splat.fiber && !splat.skin);
  const foot = warmth(part("foot"));
  for (const name of ["hand", "thumb", "fingers", "fingertips"]) assert.ok(warmth(part(name)) > foot + .05, `${name}: ${warmth(part(name))}, foot: ${foot}`);
  const { place: [x, y, z], radius } = jackalOrbit, head = part("head");
  const away = ({ p }) => Math.hypot(Math.abs(p[0]) - x, p[1] - y, p[2] - z) / radius;
  assert.ok(warmth(head.filter(splat => away(splat) < 1.5)) > warmth(head.filter(splat => away(splat) > 4)) + .08);
});
