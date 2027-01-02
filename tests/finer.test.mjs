import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

test("how much ground each splat sees comes out of the file as it went in", async () => {
  const server = await createServer({ configFile: false, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, watch: null, ws: false } });
  try {
    const { unpackGround } = await server.ssrLoadModule("/src/bodyShade.ts");
    const parts = { "fighter/head/0/0": [1, 2, 255], "beast3/jaw/0/1": [7, 9] }, list = new TextEncoder().encode(JSON.stringify(Object.entries(parts).map(([key, { length }]) => [key, length])));
    const file = Buffer.concat([new Uint8Array(new Uint32Array([list.length]).buffer), list, ...Object.values(parts).map(part => Uint8Array.from(part))]);
    assert.deepEqual(Object.fromEntries(Object.entries(unpackGround(file)).map(([key, part]) => [key, [...part]])), parts);
  } finally { await server.close(); }
});
