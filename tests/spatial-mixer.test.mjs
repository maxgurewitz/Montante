import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { Object3D } from "three";
import { createServer } from "vite";

let server, SpatialMixer;
before(async () => {
  server = await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({SpatialMixer} = await server.ssrLoadModule("/src/spatialMixer.ts"));
});
after(() => server.close());

function setup() {
  const node = () => ({ outputs: [], connect(to) { this.output = to; this.outputs.push(to); return to; }, disconnect() { this.outputs.length = 0; } });
  const param = () => ({ value: 1, setTargetAtTime(value, now, seconds) { this.value = value; this.seconds = seconds; } });
  const ctx = { currentTime: 1, sampleRate: 48000,
    createAnalyser: () => ({ ...node(), amplitude: 0, getFloatTimeDomainData(data) { data.fill(this.amplitude); } }),
    createGain: () => ({ ...node(), gain: param() }),
    createStereoPanner: () => ({ ...node(), pan: param() }),
    createBiquadFilter: () => ({ ...node(), frequency: param(), Q: param(), gain: param() }),
    createDelay: () => ({ ...node(), delayTime: param() }),
    createBufferSource: () => ({ ...node(), playbackRate: param(), start() {}, stop(at) { this.stopsAt = at; } }),
  };
  const listener = {x:0,z:0}, view = {yaw:0};
  const mixer = new SpatialMixer(ctx, node(), listener, () => view.yaw);
  const play = (group, at, volume = 1, follow) => mixer.play(group, {}, 0, 2, at, volume, 1, 0, {follow});
  return {ctx, listener, view, mixer, play};
}

test("a sound can wait, swell and die away, and be let go of slowly", () => {
  const { ctx, mixer } = setup(), events = [], createGain = ctx.createGain;
  ctx.createGain = () => { const node = createGain(); node.gain.setValueAtTime = (v, at) => events.push(["set", v, at]); node.gain.linearRampToValueAtTime = (v, at) => events.push(["ramp", v, at]); return node; };
  const source = mixer.play("combat", {}, 0, 1, { x: 1, z: 0 }, 1, 1, 0, { swell: .1, fade: .2, after: .5 });
  assert.deepEqual(events.map(([kind, v, at]) => [kind, v, +at.toFixed(3)]), [["set", 0, 1.5], ["ramp", 1, 1.6], ["set", 1, 2.3], ["ramp", 0, 2.5]]);
  mixer.stop(source, .14);
  assert.ok(Math.abs(source.stopsAt - 1.14) < 1e-9);
});

test("landings stay in world space while attached voices track their actors, the player and the view", () => {
  const {ctx, listener, view, mixer, play} = setup();
  const scratch = {x:4,z:0}, actor = new Object3D();
  actor.position.x = 4; actor.updateMatrixWorld();
  const landing = play("combat",scratch).output, growl = play("threat",scratch,1,actor).output;
  const original = landing.output.gain.value;
  assert.equal(original,growl.output.gain.value);
  assert.ok(landing.output.output.pan.value > .7);
  scratch.x = -90;
  actor.position.x = -16; actor.updateMatrixWorld();
  mixer.update();
  assert.equal(landing.output.gain.value,original);
  assert.ok(growl.output.gain.value < original*.35);
  assert.ok(growl.frequency.value < landing.frequency.value*.55);
  assert.ok(growl.output.output.pan.value < -.7);
  ctx.currentTime += .1;
  listener.x = -15; view.yaw = Math.PI;
  mixer.update();
  assert.ok(growl.output.gain.value > original && growl.output.output.pan.value > 0);
  assert.ok(landing.output.output.pan.value < -.7);
});

test("a nearby warning can fade a distant sound from a full mix; a distant warning cannot evict a nearby one", () => {
  const {ctx, mixer, play} = setup();
  const near = {x:2,z:0}, far = {x:25,z:0}, all = [];
  for (let i=0;i<8;i++) all.push(play("ambient",far,.45));
  for (let i=0;i<12;i++) all.push(play("combat",near,.65));
  for (let i=0;i<4;i++) all.push(play("movement",near,.35));
  assert.ok(all.every(Boolean));
  const warning = play("threat",near,.8);
  assert.ok(warning);
  assert.equal(all.filter(s => s.stopsAt).length,1);
  assert.ok(all[0].stopsAt > ctx.currentTime && all[0].stopsAt < ctx.currentTime+.06);
  assert.equal(play("threat",far,.1),undefined);
  assert.equal(warning.stopsAt,undefined);
  mixer.stopAll();
  assert.ok(all.every(s => s.stopsAt));
  assert.ok(warning.stopsAt);
});

test("foreground energy gently lowers background layers and silence lets them recover", () => {
  const {ctx, mixer} = setup();
  const threat = mixer.input("threat"), ambient = mixer.input("ambient"), combat = mixer.input("combat");
  threat.amplitude = .05;
  mixer.update();
  assert.equal(ambient.output.gain.value,1);
  ctx.currentTime += .1; threat.amplitude = .42;
  mixer.update();
  const ducked = ambient.output.gain.value, attackTime = ambient.output.gain.seconds;
  assert.ok(ducked > .45 && ducked < .7);
  assert.ok(combat.output.gain.value > ducked && threat.output.gain.value > ducked);
  ctx.currentTime += .1; threat.amplitude = 0;
  mixer.update();
  assert.equal(ambient.output.gain.value,1);
  assert.ok(ambient.output.gain.seconds > attackTime);
});

test("monster calls share the gust, reflect from the ground and can return to the dry spatial mix mid-call", () => {
  const {ctx, mixer, play} = setup();
  const at={x:10,z:2};
  const unprocessed=play("threat",at).output;
  const src=mixer.play("threat",{},0,2,at,1,1,0,{creature:true});
  const shelf=src.output, [direct,ground]=shelf.outputs, reflection=ground.output.output;
  const wind=ctx.createAnalyser();
  assert.equal(shelf.type,"lowshelf");
  assert.ok(shelf.gain.value < -3);
  assert.ok(ground.delayTime.value > 0 && ground.delayTime.value < .012);
  assert.ok(reflection.gain.value > .1);
  assert.equal(reflection.output,direct);
  for(let i=0;i<15;i++){ctx.currentTime+=.1;mixer.update(wind);}
  const calm=direct.frequency.value;
  wind.amplitude=.28;
  for(let i=0;i<15;i++){ctx.currentTime+=.1;mixer.update(wind);}
  assert.ok(direct.frequency.value<.8*calm);
  assert.ok(direct.output.gain.value<unprocessed.output.gain.value);
  assert.equal(direct.output.output.pan.value,unprocessed.output.output.pan.value);
  mixer.setCreatureAir(false);
  mixer.update(wind);
  assert.equal(shelf.gain.value,0);
  assert.equal(reflection.gain.value,0);
  assert.equal(direct.frequency.value,unprocessed.frequency.value);
  assert.equal(direct.output.gain.value,unprocessed.output.gain.value);
  mixer.setCreatureAir(true);
  mixer.update(wind);
  assert.ok(reflection.gain.value>.1);
  src.onended();
  assert.equal(shelf.outputs.length,0);
  assert.equal(ground.outputs.length,0);
  assert.equal(reflection.outputs.length,0);
});
