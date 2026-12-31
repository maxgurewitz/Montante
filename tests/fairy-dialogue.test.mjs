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

function scene(voiceDuration=.9) {
  const calls=[], bubble={hidden:true,textContent:"",offsetWidth:150,offsetHeight:32,
    classList:{toggle(){}}, style:{setProperty(){}}};
  const dialogue=new FairyDialogue(bubble,{fairyLine:text=>{calls.push(text);return voiceDuration;},stopFairyVoice(){}});
  const camera=new PerspectiveCamera(50,2,.1,100);
  const fairy=new Object3D();
  fairy.position.set(0,0,-8);
  return {dialogue, bubble, calls, fairy, tick:(dt,inviting=false)=>dialogue.update(dt,fairy,camera,800,400,inviting)};
}

test("spoken events retain their reading time, follow the fairy and play their voices once",()=>{
  const {dialogue,bubble,calls,fairy,tick}=scene();
  dialogue.say("I hear more of them coming!");
  dialogue.say("The ram head has fallen limp!");
  tick(.016);
  const left=bubble.style.left;
  fairy.position.x=1;
  tick(1);
  assert.ok(parseFloat(bubble.style.left)>parseFloat(left));
  assert.equal(bubble.textContent,"I hear more of them coming!");
  assert.deepEqual(calls,["I hear more of them coming!"]);
  tick(3);
  assert.equal(bubble.textContent,"The ram head has fallen limp!");
  assert.deepEqual(calls,["I hear more of them coming!","The ram head has fallen limp!"]);
  tick(4);
  assert.ok(bubble.hidden);
});

test("a queued caption waits for the current spoken take to finish",()=>{
  const {dialogue,bubble,calls,tick}=scene(4);
  dialogue.say("Listen."); dialogue.say("Come closer.");
  tick(.01); tick(3);
  assert.equal(bubble.textContent,"Listen.");
  assert.deepEqual(calls,["Listen."]);
  tick(1.2);
  assert.equal(bubble.textContent,"Come closer.");
});

test("picking an item dismisses the invitation without silencing its explanation",()=>{
  const {dialogue,bubble,calls,tick}=scene();
  tick(.1,true);
  assert.equal(bubble.textContent,"Go on, choose a gift!");
  dialogue.dismissInvitation();
  assert.ok(bubble.hidden);
  dialogue.say("Cinder bombs! Strike during a back leap.");
  tick(.1);
  dialogue.dismissInvitation();
  assert.equal(bubble.hidden,false);
  assert.deepEqual(calls,["Go on, choose a gift!","Cinder bombs! Strike during a back leap."]);
  dialogue.say("Listen. Something’s coming.");
  dialogue.clear();
  tick(.1);
  assert.ok(bubble.hidden);
  assert.equal(calls.length,2);
});

test("a nearby announcement can take over a reminder without replaying its voice",()=>{
  const {dialogue,bubble,calls,fairy,tick}=scene();
  tick(.1,true);
  dialogue.say("There’s the keeper.");
  fairy.position.set(2,0,4);
  tick(.1,true);
  assert.ok(parseFloat(bubble.style.top)+bubble.offsetHeight<=400);
  tick(3,true);
  assert.ok(bubble.hidden);
  assert.deepEqual(calls,["Go on, choose a gift!","There’s the keeper."]);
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
  assert.deepEqual(calls,["Go on, choose a gift!","Feather cloak! You can leap higher.","Grafted point! It extends your blade’s reach."]);
  dialogue.explain("Gale gloves!");
  dialogue.clear();
  tick(.1);
  assert.ok(bubble.hidden);
});

test("pinned lessons survive reading time and inspection without repeating their voice",()=>{
  const {dialogue,bubble,calls,tick}=scene();
  dialogue.setTutorialPrompt("Push the left stick to move.");
  tick(.016); tick(60);
  assert.match(bubble.textContent,/left stick/);
  dialogue.setTutorialPrompt("Tap a gift on the cloth to take it.");
  tick(.016);
  dialogue.explain("Feather cloak! Leap again in midair.");
  tick(.016);assert.match(bubble.textContent,/Feather cloak/);
  tick(8);tick(60);
  assert.match(bubble.textContent,/Tap a gift/);
  assert.equal(calls.length,3);
  dialogue.setTutorialPrompt(undefined);tick(.016);
  assert.ok(bubble.hidden);
});

test("disabling the tutorial removes its current, queued and pinned lines while preserving normal speech",()=>{
  const {dialogue,bubble,tick}=scene();
  dialogue.say("They hunt in packs.",true);
  dialogue.setTutorialPrompt("Aim and swing.");
  tick(.016);
  assert.match(bubble.textContent,/packs/);
  dialogue.say("Keep moving.",true);
  dialogue.say("Look out!");
  dialogue.clearTutorial();tick(.016);
  assert.equal(bubble.textContent,"Look out!");
  tick(20);assert.ok(bubble.hidden);
  tick(.016,true);assert.match(bubble.textContent,/choose a gift/);
});

test("the pack introduction queues movement once, even if the player acts while the fairy speaks",async()=>{
  const {fairyWords,prompts}=await server.ssrLoadModule("/src/fairyScript.ts");
  for(const controls of Object.values(prompts)) for(const movesEarly of [false,true]){
    const {dialogue,bubble,calls,tick}=scene();
    dialogue.say(fairyWords.packLesson,true);
    dialogue.queueTutorialPrompt(controls.move);
    dialogue.setTutorialPrompt(controls.move);
    tick(.01);
    if(movesEarly) {
      dialogue.setTutorialPrompt(controls.attack);
      dialogue.queueTutorialPrompt(controls.attack);
      dialogue.setTutorialPrompt(undefined);
    }
    tick(10);
    assert.equal(bubble.textContent,controls.move);
    if(!movesEarly) {
      tick(60);
      assert.equal(bubble.textContent,controls.move);
      dialogue.setTutorialPrompt(controls.attack);
    }
    tick(10);
    assert.equal(bubble.textContent,controls.attack);
    if(!movesEarly) {
      dialogue.queueTutorialPrompt(controls.attack);
      dialogue.setTutorialPrompt(undefined);
    }
    tick(10);
    assert.ok(bubble.hidden);
    assert.deepEqual(calls,[fairyWords.packLesson,controls.move,controls.attack]);
  }
});

test("fairy lessons follow the opening actions and the first three packs on both controls", async()=>{
  const {FairyTutorial}=await server.ssrLoadModule("/src/fairyTutorial.ts");
  for(const touch of [false,true]){
    const tutorial=new FairyTutorial({getItem:()=>null,setItem(){}});
    tutorial.reset();
    const move=touch?/left stick/:/WASD/, gift=touch?/Tap a gift/:/Click a gift/;
    assert.equal(tutorial.prompt(touch,false),undefined);
    assert.match(tutorial.prompt(touch,true),gift);
    assert.doesNotMatch(tutorial.prompt(touch,true),move);
    tutorial.moved();
    assert.match(tutorial.prompt(touch,true),gift);
    assert.equal(tutorial.prompt(touch,false),undefined);
    assert.equal(tutorial.attacked(touch),undefined);
    tutorial.enterWave(1,true);
    assert.match(tutorial.waveLesson(touch),/whole pack.*heal/i);
    assert.match(tutorial.prompt(touch,false),move);
    tutorial.moved();
    const attack=tutorial.prompt(touch,false);
    assert.match(attack,touch?/right stick/:/left-click/);
    assert.equal(tutorial.attacked(touch),attack);
    assert.equal(tutorial.attacked(touch),undefined);
    assert.equal(tutorial.prompt(touch,false),undefined);
    tutorial.enterWave(2,true);
    assert.match(tutorial.waveLesson(touch),/moving as you swing/);
    tutorial.enterWave(3,true);
    assert.match(tutorial.waveLesson(touch),touch?/Tap Leap.*right stick/:/Space.*left-click/);
    assert.equal(tutorial.prompt(touch,false),undefined);
    tutorial.enterWave(4,true);
    assert.equal(tutorial.waveLesson(touch),undefined);
    tutorial.reset();
    tutorial.enterWave(1,false);
    assert.equal(tutorial.movementPrompt(touch),undefined);
  }
});

test("tutorial preferences survive reloads and only the first boss victory switches them off",async()=>{
  const {FairyTutorial}=await server.ssrLoadModule("/src/fairyTutorial.ts");
  let value=null;
  const store={getItem:()=>value,setItem:(_key,data)=>{value=data;}};
  let tutorial=new FairyTutorial(store);
  assert.ok(tutorial.enabled);
  tutorial.setEnabled(false);
  tutorial=new FairyTutorial(store);
  assert.equal(tutorial.enabled,false);
  tutorial.reset();tutorial.enterWave(1,true);
  assert.equal(tutorial.waveLesson(false),undefined);
  assert.equal(tutorial.prompt(false,true),undefined);
  tutorial.setEnabled(true);assert.match(tutorial.prompt(false,true),/gift/);
  tutorial.bossDefeated();
  tutorial=new FairyTutorial(store);assert.equal(tutorial.enabled,false);
  tutorial.setEnabled(true);tutorial.reset();tutorial.enterWave(5,true);tutorial.bossDefeated();
  assert.equal(new FairyTutorial(store).enabled,true);
});

test("a reminder is spoken as soon as it holds, comes back while it holds, and stops when it no longer does",async()=>{
  const {reminders}=await server.ssrLoadModule("/src/fairyScript.ts");
  const {dialogue,bubble,calls,tick}=scene();
  const hold=(text,seconds)=>{for(let i=0;i<seconds*20;i++){dialogue.remind(text);tick(.05);}};
  // It goes ahead of a lesson and of whatever is waiting to be said.
  dialogue.setTutorialPrompt("Push the left stick to move.");
  tick(.05);
  dialogue.say("I hear more of them coming!");
  dialogue.say("The ram head has fallen limp!");
  tick(.05);
  assert.equal(bubble.textContent,"I hear more of them coming!");
  hold(reminders.partnerDown,3);
  assert.equal(bubble.textContent,reminders.partnerDown);
  hold(reminders.partnerDown,8);
  assert.equal(calls.filter(text=>text===reminders.partnerDown).length,1);
  hold(reminders.partnerDown,30);
  const said=calls.filter(text=>text===reminders.partnerDown).length;
  assert.ok(said===3||said===4,"about every twelve seconds, not "+said);
  // Nothing written is left on the screen once they are up.
  hold(reminders.wakingThem,1);
  assert.equal(bubble.textContent,reminders.wakingThem);
  dialogue.setTutorialPrompt(undefined);
  dialogue.remind(undefined);tick(.05);
  assert.ok(bubble.hidden||bubble.textContent!==reminders.wakingThem);
});

test("a state that flickers is not announced, and clearing the queue does not make her repeat herself",async()=>{
  const {reminders}=await server.ssrLoadModule("/src/fairyScript.ts");
  const {dialogue,bubble,calls,tick}=scene();
  for(let i=0;i<20;i++){dialogue.remind(i%2?reminders.down:undefined);tick(.1);}
  assert.deepEqual(calls,[]);
  dialogue.remind(reminders.down);tick(.4);tick(.05);
  assert.deepEqual(calls,[reminders.down]);
  dialogue.clear();
  assert.ok(bubble.hidden);
  tick(1);dialogue.remind(reminders.down);tick(1);
  assert.deepEqual(calls,[reminders.down]);
  // The next run has its own.
  dialogue.reset();
  dialogue.remind(reminders.down);tick(.4);tick(.05);
  assert.deepEqual(calls,[reminders.down,reminders.down]);
});

test("everything the page tells a player about their partner is a line she can speak",async()=>{
  const {fairyScript,reminders}=await server.ssrLoadModule("/src/fairyScript.ts");
  for(const text of Object.values(reminders)) assert.ok(fairyScript.has(text),text);
  const {readFile}=await import("node:fs/promises"), page=await readFile(new URL("../index.html",import.meta.url),"utf8");
  assert.doesNotMatch(page,/coop-notice/);
});

test("the fairy never speaks of anything outside her world",async()=>{
  const {fairyScript}=await server.ssrLoadModule("/src/fairyScript.ts");
  const outside=/\b(connect\w*|disconnect\w*|network|internet|server|online|offline|lag\w*|browser|page|reload|tab|game|player|partner|wave|level|save|menu|settings)s?\b/i;
  assert.ok(fairyScript.size>40);
  for(const text of fairyScript.keys())assert.doesNotMatch(text,outside);
});
