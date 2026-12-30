import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { defineConfig, normalizePath } from "vite";
import { fairyScript } from "./src/fairyScript";
import { grizzlyScript } from "./src/grizzlyScript";
import { bakeFairyVoice } from "./tools/bake_fairy_voice.mjs";

const speech = { "virtual:fairy-speech": fairyScript, "virtual:grizzly-speech": grizzlyScript };
// The rules bring their own arithmetic (src/rules/stableMath.ts), as a browser
// and the server must agree on every last bit. "a ** b" would go around it.
const supported = { "exponent-operator": false };
// Two players need the very same rules. This number says which ones a page has.
const edition = () => {
  const hash = createHash("sha256"), src = import.meta.dirname + "/src/";
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter(name => name.endsWith(".ts")).map(normalizePath).sort();
  for (const name of files) hash.update(name).update(readFileSync(src + name));
  return hash.digest().readUInt32BE();
};
export default defineConfig({
  define: { __EDITION__: edition() },
  esbuild: { supported },
  optimizeDeps: { esbuildOptions: { supported } },
  plugins: [{
    name: "bake-fairy-speech",
    resolveId(source) { if (source in speech) return "\0" + source; },
    load(source) {
      const script = speech[source.slice(1) as keyof typeof speech];
      if (source[0] !== "\0" || !script) return;
      const { path, cues } = bakeFairyVoice(import.meta.dirname, script);
      return `import url from ${JSON.stringify(normalizePath(path) + "?url")};
        export { url };
        export const cues = ${JSON.stringify(cues)};`;
    },
  }],
});
