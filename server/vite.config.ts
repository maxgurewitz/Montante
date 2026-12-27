import { defineConfig, mergeConfig } from "vite";
import game from "../vite.config";

// Bundles the shared rules and the lobby for the room server. Images and
// audio are left out.
const media = /\.(webp|mp3|bin|png)(\?.*)?$/;
export default mergeConfig(game, defineConfig({
  root: import.meta.dirname + "/..",
  mode: "qa",
  plugins: [{
    name: "no-media", enforce: "pre",
    load(id) { if (media.test(id) && !id.includes("inline")) return "export default ''"; },
  }],
  ssr: { noExternal: true, target: "webworker" },
  build: { ssr: "server/lobby.ts", outDir: "dist-server", emptyOutDir: true, target: "esnext", minify: false, copyPublicDir: false,
    rollupOptions: { output: { entryFileNames: "lobby.js", chunkFileNames: "[name].js" } } },
}));
