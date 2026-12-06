import assert from "node:assert/strict";
import {after, before, test} from "node:test";
import {Object3D, PerspectiveCamera} from "three";
import {createServer} from "vite";

let server, FairyDialogue;
before(async () => {
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({FairyDialogue}=await server.ssrLoadModule("/src/fairyDialogue.ts"));
});
after(()=>server?.close());

function scene() {
  const calls=[], bubble={hidden:true,textContent:"",offsetWidth:150,offsetHeight:32,
    classList:{toggle(){}}, style:{setProperty(){}}};
  const dialogue=new FairyDialogue(bubble,{fairyLine:voice=>calls.push(voice),stopFairyVoice(){}});
  const camera=new PerspectiveCamera(50,2,.1,100);
  const fairy=new Object3D();
  fairy.position.set(0,0,-8);
  return {dialogue, bubble, calls, fairy, tick:(dt,inviting=false)=>dialogue.update(dt,fairy,camera,800,400,inviting)};
}

test("spoken events retain their reading time, follow the fairy and play their voices once",()=>{
  const {dialogue,bubble,calls,fairy,tick}=scene();
  dialogue.say("I hear more of them coming!","fairyAlert");
  dialogue.say("The ram head has fallen limp!","fairyRelief");
  tick(.016);
  const left=bubble.style.left;
  fairy.position.x=1;
  tick(1);
  assert.ok(parseFloat(bubble.style.left)>parseFloat(left));
  assert.equal(bubble.textContent,"I hear more of them coming!");
  assert.deepEqual(calls,["fairyAlert"]);
  tick(3);
  assert.equal(bubble.textContent,"The ram head has fallen limp!");
  assert.deepEqual(calls,["fairyAlert","fairyRelief"]);
  tick(4);
  assert.ok(bubble.hidden);
});

test("picking an item dismisses the invitation without silencing its explanation",()=>{
  const {dialogue,bubble,calls,tick}=scene();
  tick(.1,true);
  assert.equal(bubble.textContent,"Go on, choose a gift!");
  dialogue.dismissInvitation();
  assert.ok(bubble.hidden);
  dialogue.say("Cinder bombs! Strike during a back leap.","fairyExplain");
  tick(.1);
  dialogue.dismissInvitation();
  assert.equal(bubble.hidden,false);
  assert.deepEqual(calls,["fairyInvite","fairyExplain"]);
  dialogue.say("Listen. Something’s coming.","fairyAlert");
  dialogue.clear();
  tick(.1);
  assert.ok(bubble.hidden);
  assert.equal(calls.length,2);
});

test("a nearby announcement can take over a reminder without replaying its voice",()=>{
  const {dialogue,bubble,calls,fairy,tick}=scene();
  tick(.1,true);
  dialogue.say("There’s the keeper.","fairyRelief");
  fairy.position.set(2,0,4);
  tick(.1,true);
  assert.ok(parseFloat(bubble.style.top)+bubble.offsetHeight<=400);
  tick(3,true);
  assert.ok(bubble.hidden);
  assert.deepEqual(calls,["fairyInvite","fairyRelief"]);
});

test("inspecting another gift immediately replaces the fairy’s description",()=>{
  const {dialogue,bubble,calls,tick}=scene();
  tick(.1,true);
  dialogue.explain("Feather cloak! You can leap higher.");
  tick(.1,true);
  assert.match(bubble.textContent,/Feather cloak/);
  dialogue.explain("Grafted point! It extends your blade’s reach.");
  tick(.1,true);
  assert.match(bubble.textContent,/Grafted point/);
  dialogue.explain(bubble.textContent);
  tick(.1);
  assert.deepEqual(calls,["fairyInvite","fairyExplain","fairyExplain"]);
  dialogue.explain("Gale gloves!");
  dialogue.clear();
  tick(.1);
  assert.ok(bubble.hidden);
});
