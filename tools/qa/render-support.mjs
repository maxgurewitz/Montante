// What the rendering tools share: a watch on every WebGL call that the game
// makes, and a reading of Chromium's CPU profile.
// See docs/rendering-performance.md.

// Runs in the page before the game loads. `rasterize` can be turned off, since
// the software renderer takes most of the time and says nothing about a phone.
export function watchDrawing() {
  const gl = WebGL2RenderingContext.prototype, seen = new Set();
  const fresh = () => ({ draws: 0, links: 0, buffers: 0, bytes: 0, layouts: 0, first: [] });
  const watch = window.qaWatch = { rasterize: true, now: fresh(), drawing: "", take() { const past = this.now; this.now = fresh(); return past; } };
  const around = (name, before) => {
    const original = gl[name];
    gl[name] = function (...args) { before.call(this, ...args); return original.apply(this, args); };
  };
  // What the driver builds a pipeline from.
  const layouts = new WeakMap(), noLayout = {}, state = {}, bound = {}, ids = new WeakMap(), defines = new WeakMap();
  let program, layout = noLayout, target, count = 0;
  const id = object => ids.get(object) ?? (ids.set(object, ++count), count);
  const shape = () => layouts.get(layout) ?? (layouts.set(layout, {}), layouts.get(layout));
  around("shaderSource", (shader, source) => { ids.set(shader, source); });
  around("attachShader", (program, shader) => {
    const names = (ids.get(shader).match(/^#define [A-Z][A-Z_]{4,} 1\s*$/gm) ?? []).map(line => line.split(" ")[1]);
    defines.set(program, new Set([...defines.get(program) ?? [], ...names]));
  });
  around("linkProgram", () => { watch.now.links++; });
  around("useProgram", next => { program = next; });
  around("createVertexArray", () => { watch.now.layouts++; });
  around("bindVertexArray", next => { layout = next ?? noLayout; });
  around("vertexAttribPointer", (slot, ...how) => { shape()[slot] = how.join(); });
  around("vertexAttribDivisor", (slot, divisor) => { shape()["every" + slot] = divisor; });
  for (const name of ["enable", "disable"]) around(name, what => { if (what === gl.BLEND || what === gl.CULL_FACE) state[what] = name; });
  for (const name of ["blendFunc", "blendFuncSeparate", "blendEquation", "blendEquationSeparate", "colorMask"])
    around(name, (...how) => { state[name.replace("Separate", "")] = how.join(); });
  // A resized target is a new framebuffer, but not a new pipeline. Only the
  // formats count.
  const formats = new WeakMap(), targets = new WeakMap();
  around("bindTexture", (kind, texture) => { bound[kind] = texture; });
  for (const name of ["texStorage2D", "texImage2D"]) around(name, (kind, _level, format) => { if (bound[kind]) formats.set(bound[kind], format); });
  around("bindFramebuffer", (kind, next) => { if (kind !== gl.READ_FRAMEBUFFER) target = next ?? undefined; });
  const attach = (slot, format) => { if (target) targets.set(target, { ...targets.get(target), [slot]: format }); };
  around("framebufferTexture2D", (_kind, slot, _face, texture) => attach(slot, texture ? formats.get(texture) : undefined));
  around("framebufferRenderbuffer", (_kind, slot) => attach(slot, "renderbuffer"));

  around("createBuffer", () => { watch.now.buffers++; });
  around("bufferData", (_kind, data) => { watch.now.bytes += data?.byteLength ?? 0; });
  around("bufferSubData", (_kind, _offset, data) => { watch.now.bytes += data?.byteLength ?? 0; });

  for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
    const original = gl[name];
    gl[name] = function (...args) {
      watch.now.draws++;
      const into = target ? JSON.stringify(targets.get(target)) : "screen";
      const blending = state[gl.BLEND] === "enable" ? state.blendFunc + state.blendEquation : "none";
      const pipeline = [id(program), JSON.stringify(shape()), blending, state[gl.CULL_FACE], state.colorMask, into].join("|");
      if (!seen.has(pipeline)) {
        // The program may be known from another target, layout or blending.
        const known = seen.has(id(program) + into);
        seen.add(pipeline).add(id(program) + into);
        watch.now.first.push({ kind: known ? "variant" : "new", into, defines: [...defines.get(program) ?? []].join(), object: watch.drawing });
      }
      if (watch.rasterize) return original.apply(this, args);
    };
  }
}

// Appended to the game's main module: tells the watch what is being drawn.
export const nameDrawings = `
;{ const { renderer } = stage, draw = renderer.renderBufferDirect;
  renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    window.qaWatch.drawing = [object.parent?.name || object.parent?.type, object.name || object.type, material.type].join("/");
    return draw.call(this, camera, scene, geometry, material, object, group);
  }; }
`;

// Records the CPU while something happens.
export async function profile(page, act) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
  await cdp.send("Profiler.start");
  const result = await act(), { profile } = await cdp.send("Profiler.stop");
  await cdp.detach();
  return { result, profile };
}
// The time that each function took together with all that it called, counted
// only below functions of the name `root`.
export function inclusive(profile, root) {
  const nodes = new Map(profile.nodes.map(node => [node.id, { ...node, self: 0 }])), times = new Map();
  profile.samples.forEach((id, i) => { nodes.get(id).self += profile.timeDeltas[i] / 1000; });
  let total = 0;
  const visit = (node, above, inside) => {
    const { functionName, url } = node.callFrame, name = `${functionName || "(anonymous)"} ${url.split("/").pop().split("?")[0]}`;
    const starts = !inside && functionName === root;
    inside ||= starts;
    let time = node.self;
    for (const child of node.children ?? []) time += visit(nodes.get(child), inside ? new Set(above).add(name) : above, inside);
    if (starts) total += time;
    // A function that calls itself counts once.
    if (inside && !above.has(name)) times.set(name, (times.get(name) ?? 0) + time);
    return time;
  };
  visit(nodes.get(profile.nodes[0].id), new Set(), false);
  return { total, times: [...times].sort((a, b) => b[1] - a[1]) };
}
export function printInclusive(recorded, root, rows = 20) {
  const { total, times } = inclusive(recorded, root);
  console.log(`\nInside ${root}, with everything that it calls:`);
  for (const [name, time] of times.slice(0, rows)) console.log(`${(100 * time / total).toFixed(1).padStart(6)}%  ${name}`);
}
export const quantile = (values, q = .5) => [...values].sort((a, b) => a - b)[Math.floor(q * (values.length - 1))];
