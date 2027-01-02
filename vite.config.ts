import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { basename, dirname, join, posix, relative, resolve } from "node:path";
import { build, defineConfig, normalizePath, type Rollup } from "vite";
import { cyclopsScript } from "./src/cyclopsScript";
import { armbandWords, fairyScript } from "./src/fairyScript";
import { grizzlyScript } from "./src/grizzlyScript";
import { bakeVoice } from "./tools/bake_fairy_voice.mjs";
import { strayClips } from "./tools/encyclopedia/source.mjs";
import { cutUp } from "./tools/file_sizes.mjs";
import { bringHearing, hearingFiles } from "./tools/hearing.mjs";
import { formats, unbundle } from "./tools/model_pack.mjs";
import { groundPath, modelPath, shadePath } from "./tools/model_path.mjs";

const speeches = new Map<string, readonly [name: string, script: ReadonlyMap<string, string>]>([
  ["virtual:fairy-speech", ["fairy", fairyScript]], ["virtual:cyclops-speech", ["cyclops", cyclopsScript]],
  ["virtual:grizzly-speech", ["grizzly", grizzlyScript]],
]);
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
const rulesOf = { __EDITION__: edition() };
// A build bakes the models if nobody has yet. The dev server takes a file that
// matches the sources, and otherwise the page carves its models itself.
let building = false;
const modelFile = () => {
  const root = import.meta.dirname, path = modelPath(root);
  if (building && !existsSync(path)) execFileSync(process.execPath, [root + "/tools/bake_models.mjs"], { cwd: root, stdio: "inherit", env: { ...process.env, NODE_ENV: "" } });
  return existsSync(path) ? path : undefined;
};
// Only a build has to match the sources to the last bit. Otherwise the newest file
// will do, as a part that has changed since goes without.
const newest = (path: string, like: RegExp) => {
  const folder = dirname(path);
  if (building || existsSync(path) || !existsSync(folder)) return path;
  return readdirSync(folder).filter(name => like.test(name)).map(name => join(folder, name)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] ?? path;
};
// What is baked lies in the cache under a hash of all sources. The game must not
// see that name, or every release would look like new models. So the files that
// go into a build lie in a folder that has it instead.
const named = (path: string) => join(dirname(path), "parts", basename(path, ".bin"));
// The QA page is published in a folder of the game itself. There it takes all
// that is large (models, music, pictures) from the game, whose build this names:
//   SHARES_WITH=dist vite build --mode qa --base=./ --outDir dist/qa
// A name holds a hash of what is in the file, so the same name is the same file.
const game = process.env.SHARES_WITH && resolve(import.meta.dirname, process.env.SHARES_WITH);
if (game && !existsSync(game + "/index.html")) throw Error("SHARES_WITH names no finished build: " + game);
const shared = (file: string) => !!game && !/\.(js|css|html)$/.test(file) && existsSync(game + "/" + file);
let toGame = "";
const transport = process.env.VITE_ROOMS_TRANSPORT;
if (transport && !["webtransport", "websocket"].includes(transport)) throw Error(`VITE_ROOMS_TRANSPORT is webtransport or websocket, not ${transport}`);
// The ear's engine shares memory with its own thread, which browsers only allow
// to a page that says it takes nothing from elsewhere. Cloudflare says it in
// public/_headers, and this while developing.
const isolated = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };
export default defineConfig(({ mode }) => ({
  // Where the files of public/ are, seen from the page.
  define: { ...rulesOf, __PUBLIC__: JSON.stringify(game ? "../" : "./") },
  build: { copyPublicDir: !game, rollupOptions: { input: ["index.html", ...mode === "qa" ? ["hearing.html"] : []].map(page => resolve(import.meta.dirname, page)) } },
  worker: { format: "es" },
  server: { headers: isolated },
  preview: { headers: isolated },
  experimental: game ? {
    renderBuiltUrl(file, { type, hostType, hostId }) {
      // The page itself asks for no more than its icons. Code goes by __PUBLIC__.
      if (type === "public" && !(hostType === "html" && shared(file))) throw Error(`${hostId} asks for ${file}, which is not shared yet.`);
      if (!shared(file)) return { relative: true };
      // Vite names a stylesheet by where it came from, not by where it goes.
      const host = hostType === "css" ? "assets/" + posix.basename(hostId) : hostId;
      const path = posix.relative(posix.dirname(posix.join(toGame, host)), file);
      return hostType === "js" ? { runtime: `new URL(${JSON.stringify(path)},import.meta.url).href` } : path;
    },
  } : undefined,
  esbuild: { supported },
  optimizeDeps: { esbuildOptions: { supported } },
  plugins: [{
    name: "share-with-the-game",
    configResolved({ root, build }) {
      if (!game) return;
      toGame = normalizePath(relative(game, resolve(root, build.outDir)));
      if (!toGame || toGame.startsWith("..")) throw Error("Only a page inside the game's folder can share with it.");
    },
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        for (const [file, part] of Object.entries(bundle)) {
          if (part.type !== "asset" || !shared(file)) continue;
          if (!readFileSync(game + "/" + file).equals(Buffer.from(part.source))) throw Error(`${file} is not the same as the game's.`);
          delete bundle[file];
        }
        // A picture that a stylesheet can't find is only missed by whoever looks.
        if (game) for (const [file, part] of Object.entries(bundle)) if (part.type === "asset" && file.endsWith(".css"))
          for (const [, url] of String(part.source).matchAll(/url\((?!["']?(?:data|https?):|["']?#)["']?([^"')]+)/g)) {
            const path = posix.join(toGame, posix.dirname(file), url);
            if (!bundle[posix.relative(toGame, path)] && !existsSync(game + "/" + path)) throw Error(`${file} asks for ${url}, which isn't there.`);
          }
      },
    },
  }, {
    name: "bake-models",
    configResolved({ command }) { building = command === "build"; },
    resolveId(source) { if (source === "virtual:models") return "\0" + source; },
    load(source) {
      if (source !== "\0virtual:models") return;
      const path = modelFile();
      if (!path) return "export const packs = {};";
      const imports: string[] = [], packs: Record<string, string> = {}, all = [...unbundle(readFileSync(path))];
      for (const format of formats) {
        const mine = all.filter(([name]) => name.endsWith("-" + format));
        packs[format] = mine.map(([name, bytes]) => `${JSON.stringify(name.slice(0, -format.length - 1))}:{size:${bytes.length},parts:[${cutUp(bytes, named(path), "models-" + name).map(part => {
          imports.push(`import part${imports.length} from ${JSON.stringify(normalizePath(part) + "?url")};`);
          return "part" + (imports.length - 1);
        })}]}`).join();
      }
      return `${imports.join("\n")}
        export const packs = {${formats.map(format => `${format}:{${packs[format]}}`)}};`;
    },
  }, {
    // Draws the seed in the head of the page, as its first picture depends on it.
    name: "opening",
    transformIndexHtml: {
      order: "pre",
      async handler(html, { path }) {
        if (!path.endsWith("/index.html")) return html;
        const made = await build({ configFile: false, logLevel: "error", publicDir: false, define: rulesOf,
          build: { write: false, lib: { entry: import.meta.dirname + "/src/openingPage.ts", formats: ["iife"], name: "opening" } } }) as Rollup.RollupOutput[];
        return [{ tag: "script", children: made[0].output[0].code.trim(), injectTo: "head" }];
      },
    },
  }, {
    name: "encyclopedia-clips",
    writeBundle({ dir }) { for (const file of strayClips(`${dir}/encyclopedia`)) rmSync(`${dir}/encyclopedia/${file}`, { force: true }); },
  }, {
    // The samples of the fighter's face. A build has it among its models.
    name: "hero-face",
    resolveId(source) { if (source === "virtual:hero-face") return "\0" + source; },
    load(source) {
      if (source === "\0virtual:hero-face") return `export default "${building ? "" : readFileSync(import.meta.dirname + "/src/heroFace.bin", "base64")}";`;
    },
  }, {
    // How much of the ground each bit of a body sees. Only the fixture asks for it.
    name: "body-ground",
    resolveId(source) { if (source === "virtual:body-ground") return "\0" + source; },
    load(source) {
      if (source !== "\0virtual:body-ground") return;
      const root = import.meta.dirname, path = newest(groundPath(root), /^ground-\w+\.bin$/);
      if (!existsSync(path)) execFileSync(process.execPath, [root + "/tools/bake_ground.mjs"], { cwd: root, stdio: "inherit", env: { ...process.env, NODE_ENV: "" } });
      const [file] = cutUp(readFileSync(path), named(path), "ground", Infinity);
      return `import url from ${JSON.stringify(normalizePath(file) + "?url")}; export { url };`;
    },
  }, {
    // How bodies shade themselves.
    name: "body-shade",
    resolveId(source) { if (source === "virtual:body-shade") return "\0" + source; },
    load(source) {
      if (source !== "\0virtual:body-shade") return;
      const root = import.meta.dirname, path = newest(shadePath(root), /^shade-\w+\.bin$/);
      if (!existsSync(path)) execFileSync(process.execPath, [root + "/tools/bake_shade.mjs"], { cwd: root, stdio: "inherit", env: { ...process.env, NODE_ENV: "" } });
      const [file] = cutUp(readFileSync(path), named(path), "shade", Infinity);
      return `import url from ${JSON.stringify(normalizePath(file) + "?url")}; export { url };`;
    },
  }, {
    // What speech is heard with (src/hearing). Nobody's page asks for these files
    // before its player turns the microphone on.
    name: "hearing",
    resolveId(source) { if (source === "virtual:hearing") return "\0" + source; },
    async load(source) {
      if (source !== "\0virtual:hearing") return;
      const folder = await bringHearing(import.meta.dirname), imports: string[] = [];
      const files = Object.keys(hearingFiles).map(name => {
        const bytes = readFileSync(join(folder, name));
        return `${JSON.stringify(name)}:{size:${bytes.length},parts:[${cutUp(bytes, join(folder, "parts"), name.replace(/\..*/, "")).map(part => {
          imports.push(`import part${imports.length} from ${JSON.stringify(normalizePath(part) + "?url&no-inline")};`);
          return "part" + (imports.length - 1);
        })}]}`;
      });
      return `${imports.join("\n")}
        import engine from "@moonshine-ai/moonshine-wasm/moonshine.mjs?url&no-inline";
        import wasm from "@moonshine-ai/moonshine-wasm/moonshine.wasm?url&no-inline";
        export const files = { engine, wasm, wasmSize: ${statSync(import.meta.dirname + "/node_modules/@moonshine-ai/moonshine-wasm/dist/moonshine.wasm").size}, model: {${files}} };`;
    },
  }, {
    name: "bake-speech",
    resolveId(source) { if (speeches.has(source)) return "\0" + source; },
    load(source) {
      const speech = source.startsWith("\0") ? speeches.get(source.slice(1)) : undefined;
      if (!speech) return;
      // Nobody says these in a build (see src/armbands.ts).
      if (!building) armbandWords();
      const [name, script] = speech, { path, cues } = bakeVoice(import.meta.dirname, script, name);
      return `import url from ${JSON.stringify(normalizePath(path) + "?url")};
        export { url };
        export const cues = ${JSON.stringify(cues)};`;
    },
  }],
}));
