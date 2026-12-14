import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createServer } from "vite";

let server, lockGameViewport;
before(async () => {
  server = await createServer({ server: { middlewareMode:true, hmr:false, watch:null }, appType:"custom" });
  ({ lockGameViewport } = await server.ssrLoadModule("/src/viewport.ts"));
});
after(() => server?.close());

test("zoom gestures and shortcuts are canceled without eating pointer controls or browser reset", () => {
  const view = new EventTarget();
  lockGameViewport({}, view);
  const blocked = (name, props) => !view.dispatchEvent(Object.assign(new Event(name, {cancelable:true}), props));
  for (const name of ["gesturestart", "gesturechange", "gestureend", "dblclick"]) assert.ok(blocked(name));
  for (const name of ["touchstart", "touchmove"]) assert.ok(blocked(name, {touches:[{}, {}]}));
  for (const modifier of ["ctrlKey", "metaKey"]) {
    assert.ok(blocked("wheel", {[modifier]:true}));
    for (const key of ["+", "=", "-"]) assert.ok(blocked("keydown", {key, [modifier]:true}));
    assert.ok(!blocked("keydown", {key:"0", [modifier]:true}));
  }
  assert.ok(!blocked("wheel"));
  assert.ok(!blocked("touchmove", {touches:[{}]}));
  for (const name of ["pointerdown", "pointermove", "pointerup", "click"]) assert.ok(!blocked(name));
});

test("forced pinch, pan and rotation keep the entire game anchored in the visible viewport", () => {
  const viewport = Object.assign(new EventTarget(), {scale:2, offsetLeft:120, offsetTop:80});
  const view = Object.assign(new EventTarget(), {visualViewport:viewport});
  const vars = new Map();
  const game = {
    clientWidth:844, clientHeight:390,
    style:{setProperty:vars.set.bind(vars), removeProperty:vars.delete.bind(vars)},
  };
  lockGameViewport(game, view);
  const transform = () => vars.get("--viewport-correction");
  assert.equal(transform(), "translate(-91px, -17.5px) scale(0.5)");
  viewport.offsetLeft = 182;
  viewport.dispatchEvent(new Event("scroll"));
  assert.equal(transform(), "translate(-29px, -17.5px) scale(0.5)");
  Object.assign(game, {clientWidth:390, clientHeight:844});
  view.dispatchEvent(new Event("resize"));
  assert.equal(transform(), "translate(84.5px, -131px) scale(0.5)");
  viewport.scale = 1;
  viewport.dispatchEvent(new Event("resize"));
  assert.equal(transform(), undefined);
});
