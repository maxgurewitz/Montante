import { defineConfig, normalizePath } from "vite";
import { fairyScript } from "./src/fairyScript";
import { bakeFairyVoice } from "./tools/bake_fairy_voice.mjs";

const id = "virtual:fairy-speech";
// The rules bring their own arithmetic (src/rules/stableMath.ts), as a browser
// and the server must agree on every last bit. "a ** b" would go around it.
const supported = { "exponent-operator": false };
export default defineConfig({
  esbuild: { supported },
  optimizeDeps: { esbuildOptions: { supported } },
  plugins: [{
    name: "bake-fairy-speech",
    resolveId(source) { if (source === id) return "\0" + id; },
    load(source) {
      if (source !== "\0" + id) return;
      const { path, cues } = bakeFairyVoice(import.meta.dirname, fairyScript);
      return `import url from ${JSON.stringify(normalizePath(path) + "?url")};
        export { url };
        export const cues = ${JSON.stringify(cues)};`;
    },
  }],
});
