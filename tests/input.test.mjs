import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, Controls;
before(async () => {
  server = await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({ Controls } = await server.ssrLoadModule("/src/input.ts"));
});
after(() => server?.close());

function setup(t, onPress=()=>{}, onEnd=()=>{}) {
  const view = new EventTarget(), frames = [], strikes = [];
  const pad = () => ({
    knob:{style:{}}, captured:new Set(), offsetWidth:100,
    querySelector(){ return this.knob; },
    getBoundingClientRect:()=>({left:0, top:0, width:100, height:100}),
    contains(target){ return target === this; },
    setPointerCapture(id){ this.captured.add(id); },
    hasPointerCapture(id){ return this.captured.has(id); },
    releasePointerCapture(id){ this.captured.delete(id); },
  });
  const pads = {move:pad(), blade:pad(), leap:pad()};
  globalThis.window = view;
  globalThis.document = {getElementById:id=>pads[id]};
  globalThis.requestAnimationFrame = fn=>frames.push(fn);
  t.after(()=>{delete globalThis.window; delete globalThis.document; delete globalThis.requestAnimationFrame;});
  const noop = ()=>{};
  const controls = new Controls(()=>true,noop,noop,(x,y)=>{strikes.push([x,y]); return true;},noop,noop,noop,onPress,onEnd);
  function send(type, pointerId, props={}) {
    const event = Object.assign(new Event(type,{cancelable:true}),
      {pointerId,pointerType:"touch",clientX:87,clientY:50,buttons:1},props);
    view.dispatchEvent(event);
    return event;
  }
  const down = (element,id,props)=>element.onpointerdown(send("pointerdown",id,props));
  return {...pads, controls, strikes, send, down, paint:()=>frames.splice(0).forEach(fn=>fn())};
}

test("holding the attack pad survives movement and re-centering, only a real release fires",t=>{
  const events=[];
  const {move,blade,down,send,controls}=setup(t,()=>events.push("press"),released=>events.push(released?"release":"cancel"));
  down(blade,1,{clientX:50});
  down(move,2);
  send("pointermove",1);
  send("pointermove",1,{clientX:50});
  send("pointerup",2);
  send("keydown",0,{code:"KeyA"});
  assert.deepEqual(events,["press"]);
  send("pointerup",1);
  send("lostpointercapture",1);
  assert.deepEqual(events,["press","release"]);
  down(blade,3);
  send("pointercancel",3);
  down(blade,4);
  controls.reset();
  send("pointerup",4);
  assert.deepEqual(events,["press","release","press","cancel","press","cancel"]);
});

test("a missing pointer release clears just the lifted thumb, even with Leap held", t=>{
  const {move,blade,leap,controls,down,send,paint,strikes}=setup(t);
  down(move,11); down(blade,12); down(leap,13);
  send("touchend",undefined,{touches:[{target:move,identifier:0},{target:leap,identifier:2}]});
  paint();
  assert.equal(controls.move.x,1);
  assert.ok(controls.jumpHeld);
  assert.equal(controls.blade.length(),0);
  assert.equal(blade.knob.style.transform,"");
  down(blade,14);
  assert.equal(strikes.length,2);
  send("touchcancel",undefined,{touches:[]});
  assert.equal(controls.move.length()+controls.blade.length(),0);
  assert.equal(controls.jumpHeld,false);
});

test("off-pad release preserves a final flick and a late touch fallback cannot cancel the next press", t=>{
  const {blade,controls,strikes,down,send,paint}=setup(t);
  blade.setPointerCapture=()=>{throw new Error("capture unavailable");};
  down(blade,3,{clientX:50});
  send("touchend",undefined,{touches:[]});
  send("pointerup",3);
  down(blade,3,{clientX:13});
  paint();
  assert.deepEqual(strikes,[[1,0],[-1,0]]);
  assert.equal(controls.blade.x,-1);
  send("pointermove",3,{buttons:0});
  assert.equal(controls.blade.length(),0);
});

test("lost capture, reused IDs and a fresh primary touch recover interrupted holds", t=>{
  const {move,blade,controls,down,send}=setup(t);
  down(move,4); down(move,5,{clientX:13});
  assert.equal(controls.move.x,1,"a second finger cannot take a captured stick");
  send("lostpointercapture",4);
  assert.equal(controls.move.length(),0);
  down(move,6); down(blade,6);
  assert.equal(controls.move.length(),0);
  assert.equal(controls.blade.x,1);
  down(move,7,{isPrimary:true});
  assert.equal(controls.blade.length(),0);
  send("pointercancel",6);
  assert.equal(controls.move.x,1);
  send("pagehide");
  assert.equal(controls.move.length(),0);
  assert.equal(move.captured.size,0);
});

// A phone, and a clock that only moves when it is told to.
function phone(t, ...hooks) {
  t.mock.timers.enable({apis:["setTimeout"]});
  const pads=setup(t,...hooks);
  Object.assign(globalThis.window,{innerWidth:400,innerHeight:200});
  let now=0;
  const at=(type,id,x,props={})=>{
    const event=Object.assign(new Event(type,{cancelable:true}),{pointerId:id,pointerType:"touch",clientX:x,clientY:50,buttons:1},props);
    Object.defineProperty(event,"timeStamp",{value:now});
    globalThis.window.dispatchEvent(event);
    return event;
  };
  const wait=ms=>{now+=ms;t.mock.timers.tick(ms);};
  return {...pads,at,wait,touch:(pad,id,x)=>pad.onpointerdown(at("pointerdown",id,x)),
    drag:(id,from,to,ms=16)=>{for(let i=1;i<=4;i++){wait(ms);at("pointermove",id,from+(to-from)*i/4);}}};
}

test("a thumb that slides off the glass without a word lets go", t=>{
  const events=[], {blade,controls,touch,drag,wait,at}=phone(t,()=>events.push("press"),released=>events.push(released?"release":"cancel"));
  touch(blade,1,50);
  drag(1,340,397);
  wait(60);
  assert.deepEqual(events,["press"]);
  wait(100);
  assert.deepEqual(events,["press","release"]);
  assert.equal(controls.blade.length(),0);
  // If it was still down, it takes hold again.
  at("pointermove",1,380);
  assert.deepEqual(events,["press","release","press"]);
  assert.equal(controls.blade.x,1);
  // The system may also take the finger away as it crosses the edge.
  drag(1,340,397);
  at("pointercancel",1,397);
  assert.equal(events.at(-1),"release");
});

test("a thumb at rest beside the edge keeps its hold", t=>{
  const events=[], {move,controls,blade,touch,drag,wait}=phone(t,()=>{},released=>events.push(released));
  touch(blade,1,50); touch(move,2,50);
  drag(1,340,397); drag(1,397,398,40);
  drag(2,60,87);
  wait(5000);
  assert.deepEqual(events,[]);
  assert.ok(controls.blade.length()>.99);
  assert.ok(controls.move.length()>.99);
});

test("a tap on a stuck stick takes it over while the other thumb is down", t=>{
  const {move,blade,controls,down,send}=setup(t);
  const finger=(target,identifier)=>({target,identifier});
  down(move,1); down(blade,2);
  // The end of the second finger never came. A real second finger changes nothing.
  down(blade,3,{clientX:13});
  send("touchstart",undefined,{touches:[finger(move,0),finger(blade,1),finger(blade,2)],changedTouches:[finger(blade,2)]});
  assert.equal(controls.blade.x,1);
  down(blade,4,{clientX:13});
  send("touchstart",undefined,{touches:[finger(move,0),finger(blade,3)],changedTouches:[finger(blade,3)]});
  assert.equal(controls.blade.x,-1);
  send("pointerup",4,{clientX:13});
  assert.equal(controls.blade.length(),0);
  assert.equal(controls.move.x,1);
  // A touch anywhere else also clears a stick that has no finger.
  send("touchstart",undefined,{touches:[finger({},5)],changedTouches:[finger({},5)]});
  assert.equal(controls.move.length(),0);
});
