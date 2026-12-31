import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { Group, Plane, Quaternion, Scene, Triangle, Texture, TextureLoader, Vector2, Vector3 } from "three";
import { boneOf, bonesOf, columnsOf, openColumns } from "./columns.support.mjs";
import { openRules } from "./rules.support.mjs";

let r, server, LeapArc, PlayerKnockdown, EnemyProjectiles, fighterContact, monkeyAttack, steer, sprintSpeed;
let jackalForm, waveSpawnBag, jackalAttack, jackalMelee, greatbow, bestiary, cast;
let throwRock, shootArrow, stepShots, shotViews, openStream, emitDrop, stepAcid, acidViews, incomingDamageScale;
before(async () => {
  r=await openRules();
  server={ssrLoadModule:r.load};
  ({LeapArc,PlayerKnockdown}=await openColumns(r.load));
  ({throwRock,shootArrow,stepShots,shotViews}=await r.load("/src/rules/shots.ts"));
  ({openStream,emitDrop,stepAcid,acidViews}=await r.load("/src/rules/acid.ts"));
  ({incomingDamageScale}=await r.load("/src/rules/fighter.ts"));
  ({EnemyProjectiles,fighterContact}=await server.ssrLoadModule("/src/enemyProjectiles.ts"));
  ({monkeyAttack,jackalForm,waveSpawnBag,jackalAttack,jackalMelee,greatbow,bestiary,cast}=await server.ssrLoadModule("/src/bestiary.ts"));
  ({steer,sprintSpeed}=await server.ssrLoadModule("/src/motion.ts"));
});
after(()=>r?.close());

// One fighter in the open. Shots fly in whatever steps a test asks for, and
// `block` stands in for the oaks.
function field(block=()=>Infinity) {
  new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({seed:3,players:1,fixture:"monkey",study:{alone:true}});
  r.wood.projectileContact=block;
  const {Health,Position,Runner}=r, f=r.fighterAt(0), at=Position.at(f), landed=[], splashed=[], emitted=[];
  let ticks=0, health=Health.left[f]=100;
  r.setTime(0);
  Runner.invincibleUntil[f]=0;
  r.listen((name,args)=>{
    if(name==="shotLanded"){const [shot,kind,surface,at,travel]=args;landed.push({shot,kind,surface,at:at.clone(),travel:travel.clone()});}
    if(name==="acidEmitted")emitted.push(args);
    if(name==="acidSplashed")splashed.push({velocity:args[2].clone(),show:acid=>acid.splashed(...args)});
  });
  return {
    f, at, landed, splashed, emitted,
    get active(){return r.flying.shots.count>0;},
    get surfaces(){return landed.map(({surface})=>surface);},
    // What the last blows took, before the fighter's own toughness.
    wounds(){const lost=(health-Health.left[f])/incomingDamageScale;health=Health.left[f];return Math.round(lost*1e6)/1e6;},
    // The fighter goes where the test says, whatever hit them.
    step(dt,to=at,rule=stepShots){
      Runner.before.at(f).copy(at);
      at.copy(to);
      // Whatever struck is a row until everything has moved, as in a real tick.
      r.clearHits();
      rule(dt);
      r.hurtFighters();
      at.copy(to);
      r.setTime(ticks+=60*dt);
    },
  };
}
const upright=()=>new Quaternion();
// A vulture in the middle of its breath, which is where a stream comes from.
function breathe(form) {
  const bird=r.addEnemy(form,0,-40), stream=openStream(8);
  r.Attacking.add(bird);
  r.Spit.add(bird,{stream});
  // While the stream still has a row, it says when a drop last met the fighter.
  return {bird,stream,met:last=>r.AcidStream.has(stream) ? r.AcidStream.nextHit[stream] : last,stop(){r.dropAttack(bird);}};
}

test("the monkey chooses a swipe up close, a stone at medium range, and approaches from afar",()=>{
  assert.equal(monkeyAttack(1.5),"melee");
  assert.equal(monkeyAttack(3.1),"throw");
  assert.equal(monkeyAttack(7.5),"throw");
  assert.equal(monkeyAttack(13),undefined);
});

test("a released stone hits a stationary fighter once and a normal sidestep can evade it",()=>{
  for (const hz of [30,60,120]) for (const range of [3.1,6.5,9.4]) for (const dodge of [false,true]) {
    const world=field(), dt=1/hz, player=new Vector3(0,0,range), speed=new Vector2();
    world.at.copy(player);
    const aim=player.clone();aim.y=.95;
    throwRock(new Vector3(0,1.35,0),aim,9,upright());
    // The original aim vector can move or disappear once the thrower lets go.
    aim.x=20;
    for(let i=0;i<2*hz;i++) {
      if(dodge) {
        steer(speed,new Vector2(1,0),sprintSpeed,dt);
        player.x+=speed.x*dt;
      }
      world.step(dt,player);
    }
    assert.deepEqual(world.surfaces,[dodge?"ground":"fighter"],JSON.stringify({range,hz,dodge}));
    assert.equal(world.wounds(),dodge?0:9);assert.ok(world.landed[0].travel.z>0);
    assert.equal(world.active,false);
  }
});

test("swept collisions respect jump height and an intervening trunk",()=>{
  const vec=(x,y,z)=>new Vector3(x,y,z), from=vec(0,1,0),to=vec(0,1,5);
  assert.equal(fighterContact(from,to,vec(-1,3,2.5),vec(1,3,2.5)),Infinity);
  const hit=fighterContact(from,to,vec(-1,0,2.5),vec(1,0,2.5));
  assert.ok(hit>0&&hit<1);
  const world=field((p,q)=>p.z<=2&&q.z>=2?(2-p.z)/(q.z-p.z):Infinity);
  world.at.copy(vec(0,0,5));
  throwRock(from,vec(0,1,5),8,upright());
  for(let n=0;n<60;n++)world.step(1/60);
  assert.deepEqual(world.surfaces,["tree"]);
  assert.equal(world.wounds(),0);
  // Nothing of it is left to draw either.
  throwRock(from,to,8,upright());
  const shots=new EnemyProjectiles(), shown=()=>shots.root.children.filter(mesh=>mesh.visible).length;
  shots.draw(1/60,shotViews());
  assert.equal(shown(),2);
  shots.clear();
  assert.equal(shown(),0);
  assert.equal(field().active,false);
});

test("the first Chimera unlocks large enemies and the Centipede unlocks vultures at their normal frequency",()=>{
  const before=waveSpawnBag(new Set()), afterChimera=waveSpawnBag(new Set(["chimera"]));
  const afterCentipede=waveSpawnBag(new Set(["chimera","centipede"]));
  const locked = new Set(["bull","jackal","turkey-vulture","folk-crocodile"]);
  for (const [form,{species,frequency}] of bestiary.entries()) {
    assert.equal(before.filter(id=>id===form).length,locked.has(species) ? 0 : frequency,species);
    assert.equal(afterChimera.filter(id=>id===form).length,species==="turkey-vulture" ? 0 : frequency,species);
    assert.equal(afterCentipede.filter(id=>id===form).length,frequency,species);
  }
  // The plain animals are only what the others take after.
  assert.deepEqual([...new Set(afterCentipede)],[...cast]);
});

test("whoever takes after the hyena strikes three times, whichever number is asked",async()=>{
  const {kin,strikeBeat}=await server.ssrLoadModule("/src/bestiary.ts");
  for (const [form,{species}] of bestiary.entries()) assert.equal(strikeBeat(form,.5).count,kin[form]===4 ? 3 : 1,species);
});

test("one vulture, one jackal and three monkeys can coexist and each frees its own slot",async()=>{
  const {waveSpawnSlot,monkeyForm,vultureForm}=await server.ssrLoadModule("/src/bestiary.ts");
  const defeated=new Set(["chimera","centipede"]);
  const full=[vultureForm,jackalForm,monkeyForm,monkeyForm,monkeyForm];
  const bag=[...full], live=[];
  while(live.length<5) {
    const slot=waveSpawnSlot(bag,defeated,live,Math.random);
    live.push(bag.splice(slot,1)[0]);
  }
  assert.deepEqual(live.sort(),[...full].sort());
  for(const form of new Set(full)) {
    const remaining=[...full];
    remaining.splice(remaining.indexOf(form),1);
    const choices=[vultureForm,jackalForm,monkeyForm];
    assert.equal(choices[waveSpawnSlot(choices,defeated,remaining,Math.random)],form);
  }
});

test("capped ranged enemies cannot stall a wave or bypass either boss unlock",async()=>{
  const {waveSpawnSlot,monkeyForm,vultureForm}=await server.ssrLoadModule("/src/bestiary.ts");
  for(const defeated of [new Set(),new Set(["chimera"]),new Set(["chimera","centipede"])]) {
    const live=[monkeyForm,monkeyForm,monkeyForm];
    if(defeated.has("chimera"))live.push(jackalForm);
    if(defeated.has("centipede"))live.push(vultureForm);
    const bag=[...live];
    const expected=waveSpawnBag(defeated).filter(form=>!live.includes(form));
    const drawn=[];
    for(let i=0;i<expected.length;i++) {
      const slot=waveSpawnSlot(bag,defeated,live,Math.random);
      drawn.push(bag.splice(slot,1)[0]);
    }
    assert.deepEqual(drawn.sort(),expected.sort());
  }
});

test("the jackal braces on its lead paw and draws a taut greatbow to its cheek before release",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  const {greatArrowLength}=await server.ssrLoadModule("/src/greatbow.ts");
  const f=new Figure(true,jackalForm), {act}=f, a=f.animal.bow;
  const [nocked]=f.nodes.filter(node=>node.name==="nocked"), [bow]=f.nodes.filter(node=>node.name==="bow");
  try {
    const contact=marker=>marker.getWorldPosition(new Vector3());
    act.aim=new Vector3(1,1,-9); act.move="bow";
    let cordLength, startingPaw, planted, atDraw, fingerAtDraw;
    const fingertips=f.root.getObjectByName("fingertips-right"), palm=f.root.getObjectByName("hand-right");
    const fingerReach=()=>palm.worldToLocal(fingertips.localToWorld(new Vector3(-.074,-.012,.06))).length();
    for(let i=0;i<=100;i++){
      const phase=i/100;
      f.animate(phase*greatbow.duration,0,phase,1,0);
      startingPaw??=f.feet[0].node.getWorldPosition(new Vector3());
      assert.ok(contact(a.gripContact).distanceTo(f.root.localToWorld(a.hand.clone()))<.005);
      for(const string of a.strings){
        cordLength??=string.scale.y;
        assert.ok(Math.abs(string.scale.y-cordLength)<.0001,"string stretched");
      }
      if(phase>=.37 && phase<greatbow.release){
        const notch=a.nocked.localToWorld(new Vector3(0,0,greatArrowLength));
        assert.ok(contact(a.fist).distanceTo(notch)<.008,"drawing fingers left the arrow");
        const foot=f.feet[0].node.getWorldPosition(new Vector3());
        planted??=foot;
        assert.ok(foot.distanceTo(startingPaw)>.32,"lead paw never stepped out to brace");
        assert.ok(foot.distanceTo(planted)<.035,"lead paw slid during the pull");
        atDraw=a.drawHand.distanceTo(a.hand);
        fingerAtDraw=fingerReach();
      }
      if(i===82){
        assert.ok(!nocked.visible);
        assert.ok(a.drawHand.distanceTo(a.hand)>atDraw+.15,"release hand followed the string forward");
        assert.ok(fingerReach()>fingerAtDraw+.08,"the fingers stayed hooked after release");
      }
    }
    const cutTime=greatbow.duration*1.7;
    for(let i=0;i<=70;i++)f.animate(greatbow.duration*(1+i/100),0,i/100,1,0);
    const grip=a.hand.clone(), fingers=a.drawHand.clone(), angle=bow.quaternion.clone();
    act.move=undefined;
    f.animate(cutTime+.016,0,-1,1,0);
    assert.ok(!nocked.visible);
    assert.ok(a.hand.distanceTo(grip)<.01 && a.drawHand.distanceTo(fingers)<.01);
    assert.ok(bow.quaternion.angleTo(angle)<.02,"an interrupted draw snapped the bow around");
    f.animate(cutTime+.23,0,-1,1,0);
    assert.ok(a.drawHand.distanceTo(fingers)>.2,"the cancelled draw stayed pinned to the cheek");
  } finally { f.dispose(); }
});

test("the jackal’s neck, ears and jaw respond to its voice while the shoulders hold the draw",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  const f=new Figure(true,jackalForm);
  t.after(()=>f.dispose());
  const jaw=boneOf(f,"jaw").node, ear=boneOf(f,"ear-left").node, neck=boneOf(f,"neck").node;
  const pose=(phase,voice)=>{
    f.callGape=voice;
    f.animate(phase*greatbow.duration,0,phase,1,0);
    return {jaw:jaw.rotation.x,ear:ear.rotation.x,neck:neck.rotation.x,
      throat:neck.children[0].scale.z,back:f.spine.node.rotation.y};
  };
  const quiet=pose(-1,0), calling=pose(-1,1);
  assert.ok(calling.jaw<quiet.jaw-.4 && calling.throat>quiet.throat+.07);
  assert.ok(calling.ear>quiet.ear+.2);
  f.act.aim=new Vector3(0,0,-8); f.act.move="bow";
  const pull=pose(.37,0), hold=pose(.76,0), loose=pose(greatbow.release+.018,0);
  assert.ok(Math.abs(pull.neck-hold.neck)>.2);
  assert.ok(Math.abs(loose.back-hold.back)<.12,"shoulders snapped forward with the string");
  assert.ok(Math.abs(pose(.915,0).back-hold.back)>.42,"the shoulder never released");
});

test("the jackal gathers its feet without crossing them when circling",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  const f=new Figure(true,jackalForm);
  t.after(()=>f.dispose());
  for(let i=0;i<300;i++){
    const dx=(i<150?1:-1)*1.9/60;
    f.root.position.x+=dx;
    f.advanceFeet(Math.abs(dx),1/60,Math.sign(dx),0);
    f.animate(i/60,0,-1,1,0);
    const [left,right]=f.feet.map(({node})=>node.getWorldPosition(new Vector3()));
    assert.ok(right.x-left.x>.09,"hind paws crossed at frame "+i);
  }
});

test("the jackal's brush lags a turn on either side and settles behind the hips",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  for(const hz of [30,120])for(const sign of [-1,1]){
    const f=new Figure(true,jackalForm);
    try{
      f.act.move="bow";f.act.aim=new Vector3(0,1,-8);
      const last=bonesOf(f,"tail").at(-1);
      const tip=()=>f.root.worldToLocal(last.node.localToWorld(new Vector3(...last.tip)));
      for(let i=0;i<=2*hz;i++){
        const time=i/hz;
        f.root.rotation.y=sign*Math.min(1,Math.max(0,(time-1)*4));
        f.animate(time,0,.72,1,0);
        if(i===Math.round(1.25*hz))assert.ok(sign*tip().x<-.45,"the tip spun with the pelvis");
      }
      const settled=tip();
      assert.ok(Math.abs(settled.x)<.20 && settled.z>.95,"the brush failed to settle");
    }finally{f.dispose();}
  }
});

test("jackals have a long bow draw and can switch to two distinct melee attacks",()=>{
  assert.equal(jackalAttack(15),undefined);
  assert.equal(jackalAttack(10),"bow");
  assert.equal(jackalAttack(3),"backhand");
  assert.equal(jackalAttack(1.6),"stomp");
  assert.equal(jackalAttack(1.6,"stomp"),"backhand");
  assert.equal(jackalAttack(1.6,"backhand"),"stomp");
  assert.ok(greatbow.meleeCancelUntil<greatbow.release);
});

test("stones, arrows and jackal melee load in two thirds of the time and resume normal speed at release",async()=>{
  const {monkeyThrow}=await server.ssrLoadModule("/src/bestiary.ts");
  const {advanceAttack}=await server.ssrLoadModule("/src/heavyAttack.ts");
  for(const {duration,release} of [monkeyThrow,greatbow,jackalMelee.stomp,jackalMelee.backhand]){
    const windup=duration*release*2/3;
    for(const hz of [24,60,120]){
      let phase=0;
      for(let tick=1;phase<1;tick++){
        phase=advanceAttack(phase,1/hz,duration,release);
        const time=tick/hz;
        const expected=time<windup ? release*time/windup : release+(time-windup)/duration;
        assert.ok(Math.abs(phase-expected)<1e-9);
      }
    }
  }
});

test("the jackal steps through a pivot and catches its weight after the stomping paw lands",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  const f=new Figure(true,jackalForm), hip=f.bones[0].node;
  const at=bone=>bone.getWorldPosition(new Vector3());
  try{
    f.act.move="stomp";
    const pose=phase=>{
      f.animate(phase*jackalMelee.stomp.duration,0,phase,1,0);
      return {foot:at(f.animal.bow.stampingFoot),support:at(f.feet[0].node),pelvis:at(hip)};
    };
    const base=pose(0), loaded=pose(.20), raised=pose(.49), descending=pose(.615);
    const landing=pose(jackalMelee.stomp.contact), catchWeight=pose(.745);
    assert.ok(loaded.pelvis.x<base.pelvis.x-.15 && loaded.pelvis.y<base.pelvis.y-.1);
    assert.ok(raised.foot.y>base.foot.y+1 && descending.foot.y>landing.foot.y+.3);
    assert.ok(Math.abs(landing.foot.y-base.foot.y)<.025);
    assert.ok(landing.support.distanceTo(loaded.support)<.035);
    assert.ok(catchWeight.pelvis.y<landing.pelvis.y-.17 && catchWeight.foot.distanceTo(landing.foot)<.04);
    pose(1);f.act.move=undefined;
    const high=[0,0],low=[Infinity,Infinity];
    for(let i=0;i<150;i++){
      f.root.rotation.y+=2/60;
      f.advanceFeet(0,1/60);
      f.animate(3+i/60,0,-1,1,0);
      f.feet.forEach((paw,side)=>{
        const y=at(paw.node).y;high[side]=Math.max(high[side],y);low[side]=Math.min(low[side],y);
      });
    }
    assert.ok(high.every((y,side)=>y-low[side]>.14),"turning rotated both paws flat on the ground");
  }finally{f.dispose();}
});

test("greatarrows fly 30% slower than the previous speed along the same arc and a moving fighter can evade an unled shot",async()=>{
  const {arrowFlightTime,arrowGravity}=await server.ssrLoadModule("/src/greatbow.ts");
  for (const range of [3.6,8.5,14]) {
    const formerTime=Math.max(.3125,range/25.6), time=arrowFlightTime(range);
    assert.ok(Math.abs(formerTime/time-.70)<1e-10);
    // Height above the straight line between release and target at mid-flight.
    assert.ok(Math.abs(arrowGravity*time*time/8 - 15.36*formerTime*formerTime/8)<1e-10);
  }
  for (const hz of [30,60,120]) for (const range of [3.6,8.5,14]) for (const dodge of [false,true]) {
    const world=field(),dt=1/hz,feet=new Vector3(0,0,range),speed=new Vector2(dodge ? 4.5 : 0,0);
    world.at.copy(feet);
    const target=feet.clone();target.y=.95;
    shootArrow(new Vector3(0,2.45,0),target,51);
    target.x=20;
    for(let i=0;i<2*hz;i++) {
      if(dodge){steer(speed,new Vector2(1,0),sprintSpeed,dt);feet.x+=speed.x*dt;}
      world.step(dt,feet);
    }
    assert.deepEqual(world.surfaces,[dodge?"ground":"fighter"],JSON.stringify({range,hz,dodge}));
    assert.equal(world.landed[0].kind,"greatarrow");assert.ok(world.landed[0].travel.z>0);
    if(!dodge)assert.equal(world.wounds(),51);
    assert.equal(world.active,false);
  }
});

test("only an airborne greatarrow hit drives the fighter down and requires a get-up",async t=>{
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  const {greatarrowImpact}=await server.ssrLoadModule("/src/heavyAttack.ts");
  assert.equal(greatarrowImpact(false).launch,undefined);
  const impact=greatarrowImpact(true);
  const direction=new Vector2(.6,.8);
  for(const vy of [8,-1.9]){
    const hero=new Figure(false,0);
    t.after(()=>hero.dispose());
    hero.root.position.y=3;
    const fall=new PlayerKnockdown(hero,direction,impact.launch,new Vector2(3,0),vy,impact.recovery,1);
    assert.ok(fall.pelvisVelocity().y<0);
    let down=false, rising=false, stood=false;
    for(let i=1;i<=240 && !stood;i++){
      stood=fall.update(1/60,i/60);
      if(fall.landed && !fall.gettingUp)down=true;
      if(fall.gettingUp)rising=true;
    }
    assert.ok(down && rising && stood);
    assert.ok(fall.landingPoint.x*direction.x+fall.landingPoint.z*direction.y>1);
    assert.equal(hero.root.position.y,0);
  }
});

test("a greatarrow catches a grazing fighter within its .184 radius",()=>{
  for (const [offset,expected] of [[.50,"fighter"],[.51,"ground"]]) {
    const world=field((_from,_to,radius)=>{
      assert.equal(radius,.184);
      return Infinity;
    });
    world.at.set(offset,0,8);
    shootArrow(new Vector3(0,2.4,0),new Vector3(0,.95,8),51);
    for(let i=0;i<60 && world.active;i++)world.step(1/30);
    assert.deepEqual(world.surfaces,[expected]);
  }
});

test("a greatarrow bursts once at soil contact with weaker splash toward the edge",async()=>{
  const {groundY}=await server.ssrLoadModule("/src/world.ts");
  for(const hz of [30,120]){
    const fire=(x,y,blocked=false)=>{
      const world=field((a,b)=>blocked && a.z<7 && b.z>=7 ? (7-a.z)/(b.z-a.z) : Infinity);
      world.at.set(x,y,8);
      shootArrow(new Vector3(0,1.9,0),new Vector3(0,groundY,8),50);
      for(let i=0;i<2*hz;i++)world.step(1/hz);
      assert.equal(world.landed.length,1);
      return {kind:world.surfaces[0],damage:world.wounds()};
    };
    assert.deepEqual(fire(0,0),{kind:"fighter",damage:50});
    const near=fire(.55,0), edge=fire(greatbow.blastRadius-.02,0);
    assert.equal(near.kind,"ground");
    assert.ok(near.damage>edge.damage && edge.damage>0 && near.damage<50);
    assert.equal(fire(greatbow.blastRadius+.03,0).damage,0);
    assert.equal(fire(0,1.4).damage,0);
    assert.deepEqual(fire(.55,0,true),{kind:"tree",damage:0});
  }
});

test("greatbow lead intercepts steady movement and a reversal after release evades the arrow",async()=>{
  const {trackGreatarrow}=await server.ssrLoadModule("/src/greatbow.ts");
  const from=new Vector3(0,2.4,0);
  for(const hz of [30,120]) for(const speed of [new Vector2(3,0),new Vector2(-2,2)]){
    for(const [lead,reverse,expected] of [[0,false,"ground"],[greatbow.aimLead,false,"fighter"],[1,false,"fighter"],[1,true,"ground"]]){
      const fighter=new Vector3(0,0,10),aim=new Vector3();
      trackGreatarrow(aim,from,fighter,speed,greatbow.release,lead);
      const travel=new Vector3(speed.x,0,speed.y).multiplyScalar(reverse ? -1 : 1);
      const world=field();
      world.at.copy(fighter);
      shootArrow(from,aim,45);
      for(let i=0;i<hz*2 && world.active;i++)world.step(1/hz,fighter.addScaledVector(travel,1/hz));
      assert.deepEqual(world.surfaces,[expected],JSON.stringify({hz,lead,reverse,speed}));
    }
  }
});

test("a led shot follows observable leap and glide arcs without changing the player",async()=>{
  const {trackGreatarrow,arrowFlightTime}=await server.ssrLoadModule("/src/greatbow.ts");
  const from=new Vector3(0,2.4,0),feet=new Vector3(0,0,10),aim=new Vector3(),still=new Vector2();
  const horizon=arrowFlightTime(10);
  for(const [age,hold] of [[.14,false],[.70,true]]){
    const arc=new LeapArc(4,true);
    arc.advance(age,hold);
    feet.y=arc.height;
    trackGreatarrow(aim,from,feet,still,greatbow.release,0,columnsOf(arc),0);
    assert.equal(aim.y,feet.y);
    trackGreatarrow(aim,from,feet,still,greatbow.release,1,columnsOf(arc),0);
    assert.equal(arc.height,feet.y);
    arc.advance(horizon,hold);
    assert.ok(Math.abs(aim.y-arc.height)<1e-6);
  }
});

test("grounded greatarrows stay planted, fade independently and return to the pool fully visible",async()=>{
  const {greatArrowModel}=await server.ssrLoadModule("/src/greatbow.ts");
  const shots=new EnemyProjectiles(), world=field(), landed=[];
  world.at.set(20,0,8);
  const fire=x=>{shootArrow(new Vector3(x,2.4,0),new Vector3(x,0,6),42);shots.draw(0,shotViews());};
  const step=dt=>{
    world.step(dt);
    shots.draw(dt,shotViews());
    const {surface,at}=world.landed[landed.length] ?? {};
    if(!surface)return;
    assert.equal(surface,"ground");
    landed.push(shots.root.children.find(mesh=>mesh.visible && mesh.position.distanceTo(at)<.2 && mesh.onBeforeRender.length===0 && mesh.material.uniforms?.arrowVisibility));
  };
  const alpha=mesh=>{mesh.onBeforeRender();return mesh.material.uniforms.arrowVisibility.value;};
  fire(0);
  while(world.active)step(1/60);
  const first=landed[0], point=first.position.clone();
  step(5);
  fire(2);
  while(world.active)step(1/60);
  const second=landed[1];
  assert.equal(alpha(first),1);
  step(2);
  const fading=alpha(first);
  assert.ok(fading>0 && fading<1);
  assert.equal(alpha(second),1);assert.equal(alpha(greatArrowModel()),1);
  step(.4);
  assert.ok(alpha(first)<fading && first.position.equals(point));
  assert.equal(world.active,false);
  step(2);
  assert.ok(!first.visible && second.visible);
  fire(4);
  assert.ok(first.visible && alpha(first)===1);
});

test("a tree stops a greatarrow, which stays embedded briefly without holding up the wave",()=>{
  const shots=new EnemyProjectiles(),world=field((a,b)=>a.z<3 && b.z>=3 ? (3-a.z)/(b.z-a.z) : Infinity);
  world.at.set(0,0,8);
  const fire=()=>shootArrow(new Vector3(0,2.4,0),new Vector3(0,.95,8),51);
  const step=()=>{world.step(1/60);shots.draw(1/60,shotViews());};
  fire();step();
  const arrow=shots.root.children.find(mesh=>mesh.visible && mesh.material.uniforms?.arrowVisibility);
  for(let i=1;i<60;i++)step();
  assert.deepEqual(world.surfaces,["tree"]);assert.equal(world.active,false);assert.ok(arrow.visible);
  const stopped=arrow.position.clone();
  for(let i=0;i<120;i++)step();
  assert.equal(arrow.visible,false);assert.ok(arrow.position.equals(stopped));
  fire();step();assert.equal(world.active,true);assert.ok(arrow.visible);
  shots.clear();assert.equal(arrow.visible,false);
});

test("greatarrow wakes stop at contact and each low pass lifts dirt along its own path",async()=>{
  const {GroundDirt}=await server.ssrLoadModule("/src/groundDirt.ts");
  const counts=[];
  for(const hz of [30,120]){
    const dirt=new GroundDirt(new Group()), shots=new EnemyProjectiles(dirt);
    const world=field((a,b)=>a.z<5 && b.z>=5 ? (5-a.z)/(b.z-a.z) : Infinity);
    world.at.set(-30,0,0);
    const show=dt=>shots.draw(dt,shotViews()), advance=()=>{world.step(1/hz);show(1/hz);};
    shootArrow(new Vector3(2,.8,0),new Vector3(2,.8,8),30);
    shootArrow(new Vector3(-2,5,0),new Vector3(-2,5,8),30);
    show(0);
    for(let i=0;i<hz*.2;i++)advance();
    assert.equal(shots.arrowWakes.length,2);
    assert.ok(shots.arrowWakes.every(w=>w.visible));
    for(let i=0;i<hz && world.active;i++)advance();
    assert.deepEqual(world.surfaces,["tree","tree"]);
    assert.ok(dirt.index>12);
    counts.push(dirt.index);
    for(let i=0;i<dirt.index;i++){
      assert.ok(Math.abs(dirt.launch.getX(i)-2)<.25,"the high shot disturbed the ground");
      assert.ok(dirt.launch.getZ(i)>0 && dirt.launch.getZ(i)<=5,"dust crossed the blocker");
    }
    for(let i=0;i<hz*3;i++)advance();
    assert.ok(shots.arrowWakes.every(w=>!w.visible));
    assert.equal(dirt.index,counts.at(-1),"embedded arrows kept stirring up dirt");
    shootArrow(new Vector3(0,2,0),new Vector3(0,0,10),30);
    for(let i=0;i<hz*.1;i++)advance();
    assert.ok(shots.arrowWakes[0].visible);
    shots.clear();
    assert.ok(shots.arrowWakes.every(w=>!w.visible));
  }
  assert.equal(counts[0],counts[1]);
});

test("the jackal's travelling lope gathers, suspends both paws, and loads the next landing",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  for(const hz of [30,120]){
    const f=new Figure(true,jackalForm);
    t.after(()=>f.dispose());
    const paw=new Vector3(), lows=[Infinity,Infinity], highs=[-Infinity,-Infinity];
    let lowestHip=Infinity, highestHip=-Infinity, airborne=0;
    for(let frame=0;frame<4*hz;frame++){
      const distance=2.1/hz;
      f.root.position.z-=distance;
      f.advanceFeet(distance,1/hz);
      f.animate(frame/hz,0,-1,1,0);
      if(frame<hz)continue;
      lowestHip=Math.min(lowestHip,f.bones[0].node.position.y);
      highestHip=Math.max(highestHip,f.bones[0].node.position.y);
      const heights=f.feet.map(({node},i)=>{
        const y=node.localToWorld(paw.set(0,-.11,-.10)).y;
        lows[i]=Math.min(lows[i],y);highs[i]=Math.max(highs[i],y);
        return y;
      });
      if(heights.every(y=>y>.13))airborne++;
    }
    assert.ok(lows.every(y=>y<.045) && highs.every(y=>y>.48),"each paw plants and folds on recovery");
    assert.ok(airborne>hz*.12 && highestHip-lowestHip>.25,"the pelvis needs to load and leave the ground");
  }
});

test("a greatarrow throws a fan of clods and a raised dust column from its ground contact",async()=>{
  const {GroundDirt}=await server.ssrLoadModule("/src/groundDirt.ts");
  const dirt=new GroundDirt(new Group()), impact=new Vector3(4,0,-8);
  dirt.projectileImpact(impact,new Vector3(0,-13,32),true);
  let clods=0,dust=0,outerDust=0,forward=0,high=0;
  for(let i=0;i<dirt.index;i++){
    const radius=Math.hypot(dirt.launch.getX(i)-impact.x,dirt.launch.getZ(i)-impact.z);
    assert.ok(radius<greatbow.blastRadius);
    if(dirt.shape.getZ(i)===0){clods++;assert.ok(radius<.18);}
    else {dust++;if(radius>=.18)outerDust++;}
    forward+=dirt.velocity.getZ(i);high=Math.max(high,dirt.velocity.getY(i));
  }
  assert.ok(clods>=18 && dust>=32 && outerDust>=16 && high>3.8 && forward/dirt.index>.6);
});

test("vultures stay unlocked through later Chimeras until the run resets",async()=>{
  const {vultureForm}=await server.ssrLoadModule("/src/bestiary.ts");
  const defeated=new Set(["chimera"]);
  assert.ok(!waveSpawnBag(defeated).includes(vultureForm));
  defeated.add("centipede");
  assert.equal(waveSpawnBag(defeated).filter(form=>form===vultureForm).length,2);
  defeated.add("chimera");
  assert.ok(waveSpawnBag(defeated).includes(vultureForm));
  defeated.clear();
  assert.ok(!waveSpawnBag(defeated).includes(vultureForm));
});

test("the vulture emits a finite, dodgeable stream with bounded damage across frame rates",async()=>{
  const {vultureForm,vultureSpit,acidReleased,hitsBySize}=await server.ssrLoadModule("/src/bestiary.ts");
  const {advanceAttack,heavyAttacks}=await server.ssrLoadModule("/src/heavyAttack.ts");
  const {VultureAcid}=await server.ssrLoadModule("/src/vultureAcid.ts");
  const {duration,release,interval}=vultureSpit;
  const windup=(duration*release+heavyAttacks.acid.windupExtra)*2/3;
  assert.ok(windup>1 && windup<1.05);
  assert.equal(hitsBySize[bestiary[vultureForm].sizeClass],2);
  for(const hz of [30,60,120])for(const situation of ["stand","dodge","cover","invincible-start","pushed"]){
    const splashes=[];
    const acid=new VultureAcid((at,first)=>splashes.push({at:at.clone(),first}));
    const world=field((a,b)=>situation==="cover" && a.z<3 && b.z>=3 ? (3-a.z)/(b.z-a.z) : Infinity), {f}=world;
    const cast=breathe(vultureForm);
    const origin=new Vector3(0,1.75,0), aim=new Vector3(0,.86,6);
    const player=new Vector3(0,0,6);
    world.at.copy(player);
    if(situation==="invincible-start")r.Runner.invincibleUntil[f]=Infinity;
    let phase=0, emitted=0, hits=0, contacts=0, staggers=0, firstHit, nextHit=cast.met();
    for(let frame=1;frame<5*hz;frame++){
      const time=frame/hz;
      phase=advanceAttack(phase,1/hz,duration,release,heavyAttacks.acid);
      const count=acidReleased(phase);
      while(emitted<count){
        const expected=windup+emitted*interval;
        assert.ok(time>=expected-1e-8 && time<=expected+1/hz+1e-8);
        emitDrop(cast.stream,origin,aim,emitted++);
        acid.emitted(...world.emitted.pop().slice(1));
      }
      if(emitted===vultureSpit.count)cast.stop();
      if(situation==="dodge" && phase>=vultureSpit.release)player.x+=4/hz;
      if(situation==="pushed" && firstHit!==undefined)
        player.z=6+.88*(1-Math.exp(-8*Math.min(time-firstHit,.48)));
      world.step(1/hz,player,stepAcid);
      for(const {velocity,show} of world.splashed.splice(0)){assert.ok(velocity.z>0);show(acid);}
      acid.draw(1/hz,acidViews(()=>undefined));
      const damage=world.wounds(), staggersOnHit=r.Knocked.has(f);
      r.Knocked.remove(f);
      const met=cast.met(nextHit);
      if(met!==nextHit){
        contacts++;nextHit=met;
        r.Runner.invincibleUntil[f]=0;
        if(situation==="invincible-start" && contacts===1){assert.equal(damage,0);continue;}
      }
      if(!damage)continue;
      assert.equal(damage,8);
      assert.equal(staggersOnHit,hits===0);
      if(staggersOnHit){staggers++;firstHit=time;}
      hits++;
    }
    assert.equal(emitted,vultureSpit.count);
    assert.ok(splashes.length>=3 && splashes.length<=5,"a stream must group its splashes");
    assert.equal(splashes[0].first,true);
    assert.ok(splashes.slice(1).every(s=>!s.first));
    if(situation==="cover")assert.ok(splashes.every(s=>Math.abs(s.at.z-3)<1e-5));
    if(situation==="dodge")assert.ok(splashes.every(s=>s.at.y<.15));
    assert.equal(hits,{stand:3,dodge:0,cover:0,"invincible-start":2,pushed:3}[situation]);
    assert.equal(staggers,hits>0 ? 1 : 0);
    assert.equal(r.flying.drops.count+r.flying.streams.count,0);
    assert.equal(acid.mesh.count,0);
    const pools=acid.mesh.getObjectByName("Settled vulture acid");
    assert.ok(pools.count>0,"both direct impacts and runoff should reach the dirt");
    emitDrop(openStream(8),origin,aim,0);
    acid.draw(1/hz,acidViews(()=>undefined));
    assert.ok(acid.mesh.count>0);
    acid.clear();
    assert.equal(acid.mesh.count,0);
    assert.equal(pools.count,0);
  }
});

test("acid collects at ground impacts, stays harmless as the player crosses it, then dries",async()=>{
  const {VultureAcid}=await server.ssrLoadModule("/src/vultureAcid.ts");
  const {groundY}=await server.ssrLoadModule("/src/world.ts");
  const acid=new VultureAcid(), pools=acid.mesh.getObjectByName("Settled vulture acid");
  const player=new Vector3(5,0,5), origin=new Vector3(0,1.5,0), aim=new Vector3(0,groundY,5);
  const world=field();
  world.at.copy(player);
  const step=()=>{
    world.step(1/60,player,stepAcid);
    for(const {show} of world.splashed.splice(0))show(acid);
    acid.draw(1/60,acidViews(()=>undefined));
    assert.equal(world.wounds(),0,"pool did damage");
  };
  const breath=(from,to)=>{const stream=openStream(8);for(let i=from;i<=to;i++)emitDrop(stream,origin,aim,i);};
  const radius=()=>Math.hypot(pools.instanceMatrix.array[0],pools.instanceMatrix.array[2]);
  breath(0,0);
  for(let i=0;i<60;i++)step();
  assert.equal(pools.count,1);
  const first=radius();
  breath(1,6);
  for(let i=0;i<90;i++)step();
  assert.equal(pools.count,1);
  assert.ok(radius()>first*1.5);
  const center=new Vector3().fromArray(pools.instanceMatrix.array,12);
  assert.ok(center.distanceTo(aim)<.2 && Math.abs(center.y-groundY)<.01);
  assert.equal(r.flying.drops.count+r.flying.streams.count,0,"a lingering pool must not block wave completion");
  for(let i=0;i<300;i++){
    player.x-=1/30;
    step();
  }
  assert.ok(player.distanceTo(new Vector3(-5,0,5))<1e-6);
  assert.equal(pools.count,1);
  for(let i=0;i<300;i++)step();
  assert.equal(pools.count,0);
});

test("down is rooted in the feather vanes and stays off the exposed neck, digits and feet",async()=>{
  const {buildEnemyPart}=await server.ssrLoadModule("/src/enemySurface.ts");
  const {vultureForm}=await server.ssrLoadModule("/src/bestiary.ts");
  for(const part of ["spine","head","arm","forearm","hand","tail","thigh","shin"]){
    const samples=buildEnemyPart(part,vultureForm);
    const tufts=samples.filter(s=>s.fiber);
    const shafts=new Set(samples.filter(s=>s.skin==="plume").map(s=>s.plume));
    assert.ok(tufts.every(s=>s.plume && shafts.has(s.plume)),part+" down must move with its quill");
    const vanes=samples.filter(s=>s.skin==="plume").map(s=>({
      center:new Vector3(...s.p), inverse:s.q.clone().invert(), radii:new Vector3(...s.s),
    }));
    assert.ok(vanes.length>0 && tufts.length>=vanes.length*2,part);
    const local=new Vector3();
    for(const tuft of tufts){
      const root=new Vector3(0,-tuft.s[1],0).applyQuaternion(tuft.q).add(new Vector3(...tuft.p));
      assert.ok(vanes.some(v=>local.subVectors(root,v.center).applyQuaternion(v.inverse)
        .divide(v.radii).lengthSq()<1),part+" has detached down");
    }
  }
  for(const part of ["neck","thumb","fingers","fingertips","foot"])
    assert.ok(!buildEnemyPart(part,vultureForm).some(s=>s.fiber));
});

test("the vulture sweeps after a walker but a lateral run clears the stream",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  const {vultureForm,vultureSpit,acidReleased}=await server.ssrLoadModule("/src/bestiary.ts");
  const {trackAcid}=await server.ssrLoadModule("/src/vultureAcid.ts");
  const bird=new Figure(true,vultureForm);
  t.after(()=>bird.dispose());
  for(const hz of [30,60,120])for(const range of [3.5,vultureSpit.preferredRange,vultureSpit.range]){
    for(const pace of [2,-2,4,-sprintSpeed]){
      const world=field(), cast=breathe(vultureForm), mouth=new Vector3(), motion=new Vector2(pace,0);
      const aim=new Vector3(0,.86,-range),player=new Vector3(0,0,-range);
      world.at.copy(player);
      let emitted=0,hits=0;
      for(let tick=0;tick<2*hz;tick++){
        const t=tick/hz;
        player.x=t*pace;
        if(emitted<vultureSpit.count){
          if(tick)trackAcid(aim,bird.root.position,mouth,player,motion,1/hz);
          bird.act.spitYaw=Math.atan2(-aim.x,-aim.z);
          bird.act.throwPhase=vultureSpit.release+t/vultureSpit.duration;
          bird.animate(2+t,0,bird.act.throwPhase,1,0);
          bird.acidMouth.getWorldPosition(mouth);
          const count=acidReleased(bird.act.throwPhase);
          while(emitted<count)emitDrop(cast.stream,mouth,aim,emitted++);
        }
        world.step(1/hz,player,stepAcid);
        if(world.wounds()>0)hits++;
      }
      const label=JSON.stringify({hz,range,pace});
      assert.ok(aim.x*Math.sign(pace)>1 && mouth.x*Math.sign(pace)>.1,label);
      assert.equal(hits>0,Math.abs(pace)===2,label);
    }
  }
});

test("the vulture's heavy spray throws the fighter to the ground before a full get-up",async t=>{
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  const {heavyAttacks:{acid}}=await server.ssrLoadModule("/src/heavyAttack.ts");
  const hero=new Figure(false,0), direction=new Vector2(.6,.8);
  t.after(()=>hero.dispose());
  const fall=new PlayerKnockdown(hero,direction,acid.launch,new Vector2(),0,acid.recovery,1);
  const head=new Vector3();
  let apex=0, lowest=Infinity, prone=false, knelt=false, stood=false;
  for(let tick=1;tick<=240 && !stood;tick++){
    stood=fall.update(1/60,tick/60);
    apex=Math.max(apex,hero.root.position.y);
    if(fall.landed && !fall.gettingUp){
      prone=true;
      lowest=Math.min(lowest,hero.head.node.getWorldPosition(head).y);
    }
    if(fall.kneeling)knelt=true;
  }
  const at=hero.root.position;
  assert.ok(at.x*direction.x+at.z*direction.y>2.5 && apex>.25);
  assert.ok(prone && lowest<.6 && knelt && stood);
  assert.ok(hero.head.node.getWorldPosition(head).y>1.4);
});

test("vulture feet have five textured toes with the hallux inside and a planted toe-off",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  const {vultureForm}=await server.ssrLoadModule("/src/bestiary.ts");
  const {groundY}=await server.ssrLoadModule("/src/world.ts");
  const {buildEnemyPart}=await server.ssrLoadModule("/src/enemySurface.ts");
  const bird=new Figure(true,vultureForm);
  t.after(()=>bird.dispose());
  bird.rhythm=0;
  for(const [i,side] of [-1,1].entries()){
    const foot=bird.feet[i].node, toes=boneOf(bird,i ? "toes-right" : "toes-left").node, pastern=boneOf(bird,i ? "pastern-right" : "pastern-left").node;
    assert.equal(toes.parent,foot);
    const skin=foot.children[0].material;
    for(const node of [pastern,foot,toes]){
      const {uniforms,defines}=node.children[0].material;
      assert.equal(defines.VULTURE_FOOT,1);
      assert.equal(uniforms.creaturePlate,bird.head.node.children[0].material.uniforms.creaturePlate);
      assert.ok(uniforms.humanPlate && uniforms.humanPlate===skin.uniforms.humanPlate);
    }
    const pads=buildEnemyPart("toes",vultureForm,0,side);
    const nails=pads.filter(sample=>sample.rough<.5).map(({p})=>side*p[0]).sort((a,b)=>a-b);
    const groups=nails.filter((x,j)=>!j || x-nails[j-1]>.009);
    assert.equal(groups.length,5);
    assert.ok(groups[0]<-.07 && groups[4]>.09);
    const tip=pads.reduce((a,b)=>a.p[2]<b.p[2]?a:b);
    assert.ok(side*tip.p[0]<-.065);
    const pose=(beat,walk,cast=-1)=>{
      const {stride}=bird.memory;
      stride.step[0]=beat;stride.weight[0]=walk;bird.act.throwPhase=cast;
      bird.animate(1,walk,cast,1,0);
      bird.root.updateMatrixWorld(true);
      return Math.min(...pads.map(({p})=>new Vector3(...p).applyMatrix4(toes.matrixWorld).y))-groundY;
    };
    assert.ok(Math.abs(pose(0,0))<.005);
    assert.ok(Math.abs(pose(.57-i*.5,1))<.005);
    assert.ok(toes.rotation.x>.25 && foot.getWorldPosition(new Vector3()).y>groundY+.11);
    assert.ok(pose(.79-i*.5,1)>.035);
    assert.ok(Math.abs(pose(0,0,.43))<.005);
  }
});

test("the vulture braces on both feet, extends the wing hands and lunges from the loaded pose",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  const {vultureForm,vultureSpit}=await server.ssrLoadModule("/src/bestiary.ts");
  const bird=new Figure(true,vultureForm);
  t.after(()=>bird.dispose());
  const position=obj=>obj.getWorldPosition(new Vector3());
  const jaw=boneOf(bird,"jaw"), hands=bonesOf(bird,"hand-left","hand-right"), fingertips=bonesOf(bird,"fingertips-left","fingertips-right");
  const pose=phase=>{
    bird.act.throwPhase=phase;
    bird.animate(1+phase*vultureSpit.duration,0,phase,1,0);
    return {
      mouth:position(bird.acidMouth),
      jaw:jaw.node.rotation.x,
      warning:bird.roarMouth.worldCenter(new Vector3()),
      feet:bird.feet.map(foot=>position(foot.node)),
      hands:hands.map(hand=>position(hand.node)),
      curl:fingertips.map(tip=>Math.abs(tip.node.rotation.z))
    };
  };
  const rest=pose(-1), load=pose(.28), spit=pose(.43);
  bird.callGape=1;
  assert.ok(pose(-1).jaw<rest.jaw-.35);
  assert.equal(pose(.43).jaw,spit.jaw);
  bird.callGape=0;
  assert.ok(load.mouth.y-spit.mouth.y>.5 && load.mouth.z-spit.mouth.z>.5);
  for(const frame of [rest,load,spit])assert.ok(frame.warning.distanceTo(frame.mouth)<.16);
  for(let i=0;i<2;i++){
    assert.ok(load.feet[i].distanceTo(spit.feet[i])<.01);
    assert.ok(Math.abs(spit.hands[i].x)>Math.abs(rest.hands[i].x)+.27);
    assert.ok(rest.curl[i]>spit.curl[i]+.25);
  }
  bird.act.recoil={phase:0,strength:1,x:1,z:0,drop:0,air:0,interruptedSpit:.43};
  bird.act.throwPhase=-1;
  bird.animate(1+.43*vultureSpit.duration,0,-1,1,0);
  assert.ok(position(bird.acidMouth).distanceTo(spit.mouth)<.001);
  bird.act.recoil.phase=.5;
  bird.animate(1.3+.43*vultureSpit.duration,0,-1,1,0);
  assert.ok(position(bird.acidMouth).distanceTo(spit.mouth)>.3);
});

test("the Minotaur's skin crosses the jaw and elbows in bind pose and its lower teeth move with the roar",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  const {enemyAtlas}=await server.ssrLoadModule("/src/enemyAtlases.ts");
  const bull=new Figure(true,0);
  t.after(()=>bull.dispose());
  const jawBone=boneOf(bull,"jaw");
  for(const bone of [bull.head,jawBone,bull.spine,...bull.arms,...bull.forearms]){
    const {material}=bone.node.children[0];
    assert.equal(material.defines.MINOTAUR,1);
    assert.equal(material.uniforms.creaturePlate,enemyAtlas("./creatures/bull.webp"));
    assert.equal(material.uniforms.humanPlate,enemyAtlas("./creatures/centipede.webp"));
  }
  for(const {node} of [jawBone,...bull.forearms]){
    const {material,geometry}=node.children[0];
    assert.ok(node.position.equals(material.uniforms.hideOffset.value));
    assert.equal(material.uniforms.garmentTurn.value,node.quaternion);
    assert.ok(geometry.getAttribute("parentBind").array.some((v,i)=>i%3===0 && v>0 && v<1));
  }
  const jaw=jawBone.node, finish=jaw.children[0].geometry.getAttribute("finish");
  const centers=jaw.children[0].geometry.getAttribute("center");
  let lipWidth=0;
  for(let i=0;i<finish.count;i++)if(finish.getX(i)===-8)
    lipWidth=Math.max(lipWidth,2*Math.abs(centers.getX(i)));
  assert.ok(lipWidth>.24 && lipWidth<.29);
  const chin=()=>bull.head.node.worldToLocal(jaw.localToWorld(new Vector3(0,0,-.49)));
  bull.animate(1,0,-1,1,0);
  const rest=chin();
  bull.callGape=1;
  bull.animate(1,0,-1,1,0);
  const drop=rest.y-chin().y;
  assert.ok(drop>.2 && drop<.24);
});

for(const species of ["vulture","jackal","minotaur"])
test(species+"s share a skull sculpt but track the player independently, including after a wound",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  const {vultureForm}=await server.ssrLoadModule("/src/bestiary.ts");
  const form=species==="vulture" ? vultureForm : species==="minotaur" ? 0 : jackalForm;
  const a=new Figure(true,form), b=new Figure(true,form);
  t.after(()=>{a.dispose();b.dispose();});
  const skull=a.head.node.children[0], other=b.head.node.children[0];
  assert.equal(skull.geometry,other.geometry);
  const eyes=mesh=>mesh.material.uniforms.eyeRotation.value;
  const rest=eyes(other).map(q=>q.clone());
  const point=skull.localToWorld(new Vector3(0,.15,-.014));
  const plane=new Plane().setFromNormalAndCoplanarPoint(new Vector3(1,0,0),point);
  const sweep=new Triangle(point,point.clone().add(new Vector3(0,1,0)),point.clone().add(new Vector3(0,0,-1)));
  a.wounds.slash(skull,{point,plane,travel:new Vector3(0,0,1),speed:8},sweep,sweep,1);
  assert.ok(skull.material.defines.ENEMY_WOUNDS);
  a.gaze.track(new Vector3(5,0,-3),.2);
  for(let i=0;i<2;i++){
    assert.ok(eyes(skull)[i].angleTo(rest[i])>.23);
    assert.ok(eyes(other)[i].angleTo(rest[i])<1e-6);
  }
});

test("simultaneous acid casts attach to their own moving mouths and clear all spray on reset",async()=>{
  const {VultureAcid}=await server.ssrLoadModule("/src/vultureAcid.ts");
  const {vultureForm}=await server.ssrLoadModule("/src/bestiary.ts");
  const acid=new VultureAcid(), world=field();
  world.at.set(0,0,10);
  const casts=[-3,3].map(x=>{
    const mouth=new Group();
    mouth.position.set(x,1.5,0);
    return {mouth,...breathe(vultureForm)};
  });
  const advance=()=>{
    world.step(1/60,world.at,stepAcid);
    acid.draw(1/60,acidViews(bird=>casts.find(cast=>cast.bird===bird).mouth));
    assert.equal(world.wounds(),0,"unexpected hit");
  };
  for(let n=0;n<3;n++){
    for(const cast of casts){
      const p=cast.mouth.position;
      emitDrop(cast.stream,p,new Vector3(p.x,.86,5),n);
      acid.emitted(...world.emitted.pop().slice(1));
      p.y+=.18;
    }
    advance();advance();
  }
  const surface=acid.mesh.getObjectByName("Vulture bile").geometry;
  const mist=acid.mesh.getObjectByName("Atomized bile");
  const vertices=surface.getAttribute("position"), indices=surface.index.array;
  const tops=[-Infinity,-Infinity];
  for(let i=0;i<surface.drawRange.count;i+=3){
    const x=vertices.getX(indices[i]);
    for(let j=i;j<i+3;j++){
      const k=indices[j],side=x>0?1:0;
      assert.ok(vertices.getX(k)*x>0);
      tops[side]=Math.max(tops[side],vertices.getY(k));
    }
  }
  assert.ok(tops.every(y=>y>2) && mist.count>0 && acid.mesh.count>0);
  acid.clear();
  assert.equal(surface.drawRange.count+mist.count+acid.mesh.count,0);
});

for(const species of ["vulture","jackal","minotaur"])
test("a cut through the "+species+"'s head or chest produces a functioning ragdoll",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure,DeathFX}=await server.ssrLoadModule("/src/figures.ts");
  const {vultureForm}=await server.ssrLoadModule("/src/bestiary.ts");
  for(const [part,center] of [["head",[0,.15,-.014]],["spine",[0,.21,.043]]]){
    const actor=new Figure(true,species==="vulture" ? vultureForm : species==="minotaur" ? 0 : jackalForm), scene=new Scene();
    scene.add(actor.root);
    const mesh=actor.root.getObjectByName(part).children[0];
    const point=mesh.localToWorld(new Vector3(...center));
    const offset=(y,z)=>point.clone().add(new Vector3(0,y,z));
    const plane=new Plane().setFromNormalAndCoplanarPoint(new Vector3(1,0,0),point);
    const blow={point,plane,sweep:[new Triangle(offset(1,0),offset(-1,1),offset(-1,-1))],
      travel:new Vector3(0,0,1),speed:8,edgeFraction:.6,edgeSide:1};
    const death=new DeathFX(actor,scene,blow,new Vector3(),mesh);
    try{
      assert.ok(death.organs.length>0);
      death.update(1/60);
      assert.ok(death.fragments.every(f=>Number.isFinite(f.node.position.y)));
    } finally {death.dispose();}
  }
});

test("vulture skin stays registered through the jaw and wing joints during a cast",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  const {vultureForm,vultureSpit}=await server.ssrLoadModule("/src/bestiary.ts");
  const {vultureLip,vultureHinge}=await server.ssrLoadModule("/src/creatureSculpt.ts");
  const bird=new Figure(true,vultureForm);
  t.after(()=>bird.dispose());
  const surface=bone=>bone.node.children[0], jawBone=boneOf(bird,"jaw");
  const skull=surface(bird.head), jaw=surface(jawBone);
  const atlas=skull.material.uniforms.creaturePlate;
  const plate=(mesh,p)=>p.applyMatrix4(mesh.material.uniforms.partToPlate.value);
  for(const [bone,row] of [[bird.head,0],[jawBone,0],[bird.spine,1],[bird.arms[0],2],
    [bird.forearms[1],2],[bird.thighs[0],3],[bird.shins[1],3]]){
    const {uniforms,defines}=surface(bone).material;
    assert.equal(defines.REBUILT_CREATURE,1);
    assert.equal(uniforms.creaturePlate,atlas);
    assert.equal(uniforms.plateRow.value,row);
  }
  const upper=new Vector3(...vultureLip), lower=upper.clone().sub(new Vector3(...vultureHinge));
  assert.ok(plate(skull,upper.clone()).distanceTo(plate(jaw,lower.clone()))<1e-6);
  for(const bone of [boneOf(bird,"neck"),bird.arms[0],bird.forearms[0],boneOf(bird,"hand-left"),bird.shins[0]]){
    const {geometry,material}=surface(bone);
    assert.equal(material.uniforms.garmentTurn.value,bone.node.quaternion);
    const weights=geometry.getAttribute("parentBind");
    assert.ok(weights.array.some((value,i)=>i%3===0 && value>0 && value<1));
  }
  for(const phase of [0,.27,.43,.69,.89,1]){
    bird.act.throwPhase=phase;
    bird.animate(phase*vultureSpit.duration,0,phase,1,0);
    const a=bird.head.node.localToWorld(upper.clone());
    const b=jawBone.node.localToWorld(lower.clone());
    if(phase===.43)assert.ok(a.distanceTo(b)>.1);
    assert.ok(bird.acidMouth.getWorldPosition(new Vector3()).distanceTo(a.lerp(b,.5))<1e-6);
  }
});
