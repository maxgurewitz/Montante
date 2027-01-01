import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { Group, MeshBasicMaterial, Object3D, PerspectiveCamera, Plane, Scene, Texture, TextureLoader, Triangle, Vector2, Vector3, UniformsUtils } from "three";
import { openColumns } from "./columns.support.mjs";
import { openRules } from "./rules.support.mjs";

let rules, motion, GroundDirt, KillFlash, BossRewards, rewards, visits, fittingTimes, groundY, VoiceDeck, groundSurface, hitsBySize, bestiary, BerserkerArmbands, SkidApproach;
before(async () => {
  rules = await openRules();
  ({VoiceDeck}=await rules.load("/src/gameSound.ts"));
  ({groundSurface}=await rules.load("/src/groundSurface.ts"));
  ({hitsBySize,bestiary}=await rules.load("/src/bestiary.ts"));
  motion = await rules.load("/src/motion.ts");
  const { oneRow } = await openColumns(rules.load);
  BerserkerArmbands = oneRow(motion.berserkerArmbands, undefined, { methods: { takeHit: motion.feedRage, attackRate: motion.rageAttackRate, takeTierCue: motion.takeRageCue } });
  SkidApproach = oneRow(motion.skidApproach, undefined, { methods: { update: motion.updateSkid } });
  ({ GroundDirt } = await rules.load("/src/groundDirt.ts"));
  ({ KillFlash } = await rules.load("/src/killFlash.ts"));
  ({ BossRewards, rewards } = await rules.load("/src/bossRewards.ts"));
  visits = await rules.load("/src/keeperVisit.ts");
  ({ fittingTimes } = visits);
  ({ groundY } = await rules.load("/src/world.ts"));
});
after(async () => { await rules?.close(); });

// Lays a new run, with other dice each time, for a fighter who owns these gifts.
let runs=0;
function newRun(owned,wanted){
  new rules.Game().enter();
  rules.setInputs([rules.idle()]);
  rules.layRun({seed:++runs,players:1,gifts:[...owned],study:{gift:wanted}});
  return rules.fighterAt(0);
}
const corpse=new Vector3(0,0,-30);
// What the keeper brings after a boss, one of which can be asked for.
function drawRewards(owned,wanted){
  const f=newRun(owned,wanted);
  rules.beginReward(f,corpse);
  const {offers}=rules.Lift, e=rules.liftOf(f);
  return Array.from({length:offers.count[e]},(_,k)=>({id:offers.gift.of(e*offers.room+k)}));
}

// The first fighter's lift. The rules know how far the keeper's visit has come,
// and after every step the screen draws it.
class LiftStage{
  constructor(owned,site,yaw,terrain,noise,wanted,lampUniforms){
    this.drawn=new BossRewards(terrain,noise,lampUniforms);
    this.open(owned,site,yaw,wanted);
  }
  get lifted(){return rules.liftOf(this.f);}
  is(state){return rules.Lift.has(this.lifted) && state(rules.Lift,this.lifted);}
  get waitingForOpeningLift(){return this.is(visits.holdingOpeningShot);}
  get selectable(){return this.is(visits.liftSelectable);}
  get guiding(){return this.is(visits.liftGuiding);}
  get claimedItem(){return rules.Lift.has(this.lifted) ? rules.Lift.claimed.of(this.lifted) : undefined;}
  draw(dt,collecting){
    if(rules.Lift.has(this.lifted))this.drawn.show(rules.Lift,this.lifted,dt,collecting);
    else this.drawn.close();
  }

  openAtGameStart(owned,player,facing){
    this.begin(owned);
    rules.Position.at(this.f).copy(player);
    rules.setYaw(this.f,facing);
    rules.beginReward(this.f);
    this.draw(0);
  }
  openAfterBoss(owned,site,yaw,wanted){
    this.begin(owned,wanted);
    rules.beginReward(this.f,corpse);
    // The rules would look for clear ground themselves.
    rules.Lift.at.at(this.lifted).set(site.x,groundY,site.z);
    rules.Lift.yaw[this.lifted]=yaw;
    this.draw(0);
  }
  // The same without the quiet moment before the lift stirs.
  open(owned,site,yaw,wanted){
    this.openAfterBoss(owned,site,yaw,wanted);
    rules.Lift.arrival.set(this.lifted,"sharing");
    this.draw(0);
  }
  begin(owned,wanted){
    this.drawn.close();
    this.f=newRun(owned,wanted);
  }
  update(dt,collecting=false,waitingForVictory=false){
    rules.setInputs([{...rules.idle(),score:{victory:waitingForVictory}}]);
    rules.stepGifts(dt);
    this.draw(dt,collecting);
  }
  // The fighter is at the cloth already and puts the gift on at once.
  select(gift,owned){
    const {f}=this, {GiftWalk}=rules;
    rules.walkToGift(f,gift);
    if(!GiftWalk.has(f))return false;
    const stand=GiftWalk.stand.at(f), mark=GiftWalk.mark.at(f);
    rules.Position.at(f).copy(stand);
    rules.setYaw(f,Math.atan2(stand.x-mark.x,stand.z-mark.z));
    rules.approachPickup(f,fittingTimes[gift].doneAt);
    if(!rules.owns(f,gift))return false;
    owned.add(gift);
    this.draw(0);
    return true;
  }
  close(){rules.closeLift(this.f);this.draw(0);}

  carry(slot,hand){this.drawn.carry(slot,hand);}
  cameraLandmarks(keeper,marks){this.drawn.cameraLandmarks(keeper,marks);}
  dispose(){this.drawn.dispose();}
}
for(const name of ["root","slots","keeper","opening","roll","cloth","lift","lamp","soilRise","groundFocus","canvasCoverage","fairySpeaking"])
  Object.defineProperty(LiftStage.prototype,name,{get(){return this.drawn[name];}});

test("each boss offers up to three distinct unclaimed rewards", () => {
  const ids = ["gale-gloves","cinder-bombs","feather-cloak","feathered-moccasins","grafted-point","sanguine-amethyst","wheellock","dog-collar"];
  for(const id of ids){
    const choices=drawRewards(new Set(),id).map(r=>r.id);
    assert.equal(choices.length,3);assert.equal(new Set(choices).size,3);
    assert.ok(choices.includes(id) && choices.every(item=>ids.includes(item)));
    const later=drawRewards(new Set([id]),id).map(r=>r.id);
    assert.equal(later.length,3);
    assert.equal(new Set(later).size,3);
    assert.ok(!later.includes(id));
  }
  assert.deepEqual(drawRewards(new Set(ids)),[]);
  // These are still being worked on. Only their fixture brings them.
  assert.ok(rewards.some(item=>item.id==="berserker-armbands"));
  assert.ok(!drawRewards(new Set(),"berserker-armbands").some(item=>item.id==="berserker-armbands"));
  assert.deepEqual(drawRewards(new Set(ids.slice(1)),"berserker-armbands").map(item=>item.id),[ids[0]]);
});

test("the opening canvas holds back the complex rewards until a boss has fallen", () => {
  const complex=["gale-gloves","wheellock","cinder-bombs"], opening=new Set(), later=new Set();
  const {offers}=rules.Lift, giftsFor=seat=>{
    const lift=rules.liftOf(rules.fighterAt(seat));
    return Array.from({length:offers.count[lift]},(_,k)=>offers.gift.of(lift*offers.room+k));
  };
  for(let seed=1;seed<=60;seed++)for(const players of [1,2]){
    new rules.Game().enter();
    rules.setInputs([rules.idle()]);
    rules.layRun({seed,players});
    rules.begin();
    const fighters=players===2 ? [0,1] : [0];
    for(const seat of fighters){
      const gifts=giftsFor(seat);
      assert.equal(new Set(gifts).size,3);
      assert.ok(gifts.includes("sanguine-amethyst"));
      for(const gift of gifts)opening.add(gift);
    }
    for(const seat of fighters){
      const f=rules.fighterAt(seat);
      rules.closeLift(f);
      rules.beginReward(f,corpse);
      for(const gift of giftsFor(seat))later.add(gift);
    }
  }
  assert.deepEqual([...opening].sort(),["dog-collar","feather-cloak","feathered-moccasins","grafted-point","sanguine-amethyst"]);
  assert.ok(complex.every(gift=>later.has(gift)));
});

test("reward descriptions for inspection and pickup use no specific numbers", () => {
  const quantities = [
    /[\p{N}%]/u,
    /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen)\b/i,
    /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?)\b/i,
    /\b(first|second|thirds?|fourths?|fifths?|sixths?|sevenths?|eighths?|ninths?|tenths?|twice|thrice|double|triple|half|halves|quarters?|dozens?)\b/i,
  ];
  for (const {name,effect,touchEffect} of rewards) {
    for (const description of new Set([effect, touchEffect ?? effect])) {
      for (const quantity of quantities) assert.doesNotMatch(description, quantity, name);
    }
  }
});

test("rage accumulates lost vitality in tiers and gives every crossed threshold its own cry", () => {
  const bands=new BerserkerArmbands();
  assert.equal(bands.attackRate(0),1.10);
  bands.takeHit(0,14.75);
  assert.equal(bands.takeTierCue(0),undefined);
  assert.equal(bands.attackRate(0),1.10);
  bands.takeHit(2,.25);
  assert.equal(bands.attackRate(2),1.16);
  assert.equal(bands.takeTierCue(2),1);
  bands.takeHit(3,15);
  assert.equal(bands.attackRate(3),1.23);
  assert.equal(bands.takeTierCue(3),2);
  bands.takeHit(4,17);
  assert.equal(bands.attackRate(4),1.30);
  assert.equal(bands.takeTierCue(4.5),3);
  bands.takeHit(8,4);
  assert.equal(bands.takeTierCue(9),undefined);
  bands.takeHit(16,0);
  assert.equal(bands.attackRate(17.999),1.30);
  assert.equal(bands.attackRate(18),1.10);
  bands.takeHit(19,46);
  assert.equal(bands.attackRate(19),1.30);
  assert.equal(bands.takeTierCue(19),1);
  assert.equal(bands.takeTierCue(19.1),undefined);
  assert.equal(bands.takeTierCue(20),2);
  assert.equal(bands.takeTierCue(22),3);
  bands.takeHit(30,2);
  assert.equal(bands.attackRate(30),1.10);
  assert.equal(bands.takeTierCue(30),undefined);
});

test("steam bursts from the posed head and leaves world-space vapor behind a turning fighter", async ()=>{
  const {RageSteam}=await rules.load("/src/rageSteam.ts");
  const skull=new Object3D(), steam=new RageSteam(skull), dt=1/60;
  skull.position.set(10,2,-3);
  steam.burst(3,0,new Vector2(8,0));
  const births=steam.mesh.geometry.getAttribute("birth"), impulses=steam.mesh.geometry.getAttribute("impulse");
  const initial=steam.count;
  const origin=new Vector3().fromBufferAttribute(births,0);
  assert.ok(initial>5 && origin.distanceTo(skull.position)<.25);
  for(let i=1;i<=30;i++){
    if(i<=15)skull.position.x+=8*dt;
    else skull.position.z-=8*dt;
    steam.update(dt,i*dt);
  }
  assert.equal(origin.distanceTo(new Vector3().fromBufferAttribute(births,0)),0);
  const latest=steam.count-1;
  assert.ok(Math.abs(births.getX(latest)-skull.position.x)<.08);
  assert.ok(births.getZ(latest)<origin.z-1.7 && impulses.getZ(latest)<-1);
  steam.update(dt,2);assert.ok(!steam.mesh.visible);
  steam.reset();assert.ok(births.getW(0)<0);
  steam.mesh.geometry.dispose();steam.mesh.material.dispose();
});

function mockEncounterArt(t){
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const context={
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    createRadialGradient:()=>({addColorStop(){}}),
    fillRect(){},strokeRect(){},setLineDash(){},save(){},translate(){},rotate(){},restore(){},putImageData(){},
  };
  globalThis.document={createElement:()=>({getContext:()=>context})};
  t.after(()=>{delete globalThis.document});
}

test("only the opening canvas guarantees the amethyst alongside two random alternatives", async t=>{
  mockEncounterArt(t);
  const terrain=new MeshBasicMaterial(),owned=new Set(),site=new Vector3();
  const stage=new LiftStage(owned,site,0,terrain,()=>{});
  t.after(()=>{stage.dispose();terrain.dispose()});
  const gem="sanguine-amethyst", alternatives=new Set(),later=new Set();
  for(let run=0;run<20;run++){
    stage.openAtGameStart(owned,site,0);
    const ids=stage.slots.map(slot=>slot.id);
    assert.equal(ids.length,3);
    assert.equal(new Set(ids).size,3);
    assert.ok(ids.includes(gem));
    alternatives.add(ids.filter(id=>id!==gem).sort().join(","));
    stage.open(owned,site,0);
    later.add(stage.slots.some(slot=>slot.id===gem));
  }
  assert.ok(alternatives.size>1);
  assert.equal(owned.size,0);
  assert.deepEqual(later,new Set([true,false]));
});

test("the opening canvas clears a stationary fighter and preserves the starting camera bearing", async t=>{
  mockEncounterArt(t);
  const {BossCamera}=await rules.load("/src/bossCamera.ts");
  const terrain=new MeshBasicMaterial(),owned=new Set(),player=new Vector3(12,0,-17);
  const stage=new LiftStage(owned,player,0,terrain,()=>{});
  t.after(()=>{stage.dispose();terrain.dispose()});
  for(const yaw of [0,1.15,-2.6]){
    stage.openAtGameStart(owned,player,yaw);
    const forward=new Vector3(-Math.sin(yaw),0,-Math.cos(yaw));
    const hatch=stage.opening.clone().setY(0);
    const offset=hatch.sub(player);
    assert.ok(offset.dot(forward)>0 && offset.angleTo(forward)<1e-7);
    stage.update(.30);
    assert.ok(stage.waitingForOpeningLift);
    for(let i=0;i<25 && stage.waitingForOpeningLift;i++)stage.update(1/60);
    assert.equal(stage.waitingForOpeningLift,false);
    assert.ok(stage.soilRise>0);
    const rig=new BossCamera(),camera=new PerspectiveCamera(46,390/844,.12,200);
    const target=player.clone().addScaledVector(forward,1.1).setY(.5);
    camera.position.copy(player).addScaledVector(forward,-8.4).y=12.5;
    for(let i=0;i<255;i++){
      stage.update(1/30);
      const bearing=rig.followKeeper(camera,target,player,stage,Math.hypot(12,9.5),1/30);
      assert.ok(Math.abs(bearing-yaw)<1e-8);
    }
    assert.ok(stage.selectable && stage.cloth.visible);
    const cloth=stage.cloth, vertices=cloth.geometry.getAttribute("position");
    cloth.updateWorldMatrix(true,false);
    let gap=Infinity;
    const point=new Vector3();
    for(let i=0;i<vertices.count;i++){
      point.fromBufferAttribute(vertices,i).applyMatrix4(cloth.matrixWorld);
      gap=Math.min(gap,point.sub(player).dot(forward));
    }
    assert.ok(Math.abs(gap-1.75)<1e-6);
    for(const slot of stage.slots)assert.ok(slot.mark.clone().sub(player).dot(forward)>gap);
  }
  stage.open(owned,new Vector3(-20,0,15),.8);
  assert.equal(stage.waitingForOpeningLift,false);
});

test("the post-boss camera settles on the quiet lift site before the winch starts",async t=>{
  mockEncounterArt(t);
  const {BossCamera}=await rules.load("/src/bossCamera.ts");
  const terrain=new MeshBasicMaterial(),owned=new Set(),site=new Vector3(2,0,-4),player=new Vector3(),sounds=[];
  const stage=new LiftStage(owned,site,0,terrain,cue=>sounds.push(cue));
  t.after(()=>{stage.dispose();terrain.dispose()});
  for(const musicLead of [0,2.6,Infinity]){
    const camera=new PerspectiveCamera(46,390/844,.12,200),target=new Vector3(-2,1,-2),rig=new BossCamera();
    camera.position.set(-9,14,12);
    sounds.length=0;
    stage.openAfterBoss(owned,site,.3);
    const opening=stage.opening.clone();
    const wait=Math.max(1.8,Math.min(musicLead,3.5));
    for(let frame=1;frame<=Math.round(wait*60);frame++){
      stage.update(1/60,false,frame/60<=musicLead);
      rig.followKeeper(camera,target,player,stage,15,1/60);
      assert.equal(stage.soilRise,0);
      assert.ok(!stage.keeper.root.visible && !stage.selectable && !stage.waitingForOpeningLift);
    }
    camera.updateMatrixWorld();
    const center=opening.clone().project(camera);
    assert.ok(Math.abs(center.x)<.15 && Math.abs(center.y)<.2);
    assert.ok(Math.abs(player.clone().project(camera).y)<.9);
    assert.deepEqual(sounds,[]);
    stage.update(.19,false,musicLead===Infinity);
    assert.deepEqual(sounds,["winch"]);
    stage.update(2.4);
    assert.ok(stage.soilRise>2 && stage.keeper.root.visible);
    assert.ok(stage.opening.equals(opening));
    assert.equal(stage.groundFocus,0);
  }
});

test("the keeper lock frames the moving player, lift and gifts and widens during a retreat", async t => {
  mockEncounterArt(t);
  const {BossCamera,bossZoom}=await rules.load("/src/bossCamera.ts");
  const terrain=new MeshBasicMaterial(), site=new Vector3(284,0,-97);
  const stage=new LiftStage(new Set(),site,.72,terrain,()=>{});
  t.after(()=>{stage.dispose();terrain.dispose()});
  stage.update(9.5);
  const keeper=new Vector3(), marks=[new Vector3(),new Vector3(),new Vector3()];
  stage.cameraLandmarks(keeper,marks);
  for(const aspect of [390/844,844/390,16/9]){
    const camera=new PerspectiveCamera(46,aspect,.12,200), rig=new BossCamera();
    const player=site.clone().add(new Vector3(-1,0,3)), target=player.clone().add(new Vector3(0,.5,-1.1));
    camera.position.copy(player).add(new Vector3(0,12.5,8.4));
    const height=new Vector3(0,1.9,0), base=Math.hypot(12,9.5);
    let near,wide;
    for(let frame=0;frame<810;frame++){
      // Walk across the canvas, sprint far to one side, then double back.
      if(frame>=90 && frame<360)player.x+=.22;
      if(frame>=390 && frame<660)player.x-=.22;
      const gap=player.distanceTo(site), widen=Math.min(1,Math.max(0,(gap-5)/11));
      const zoom=Math.max(1,aspect);
      camera.zoom=zoom+(bossZoom(zoom)-zoom)*widen;
      camera.updateProjectionMatrix();
      rig.followKeeper(camera,target,player,stage,base,1/60);
      camera.updateMatrixWorld();
      const range=camera.position.distanceTo(target);
      for(const landmark of [player,player.clone().add(height)]){
        const p=landmark.clone().project(camera);
        assert.ok(Math.abs(p.x)<.86 && Math.abs(p.y)<.84 && Math.abs(p.z)<1,`lost fighter at frame ${frame}, aspect ${aspect}`);
      }
      if(frame===89 || frame===809){
        for(const landmark of [keeper,...marks]){
          const p=landmark.clone().project(camera);
          assert.ok(Math.abs(p.x)<.85 && Math.abs(p.y)<.76);
        }
        if(frame===89){near=range;assert.ok(near>=base-.01);}
        else assert.ok(Math.abs(range-near)<.25,`did not recover close framing at aspect ${aspect}`);
      }
      if(frame===385)wide=range;
      assert.ok(range<=26.001);
    }
    assert.ok(wide>near+2,`range stayed at ${near} on retreat to ${wide}`);
  }
});

test("the partner's cloth and gifts stay nearly solid while the rest of their lift is ghostly", async t => {
  mockEncounterArt(t);
  const {haunt}=await rules.load("/src/apparition.ts");
  const terrain=new MeshBasicMaterial(), partners=new BossRewards(terrain,()=>{});
  t.after(()=>{partners.dispose();terrain.dispose()});
  haunt(partners);
  // How much of a surface is left is written into its shader.
  const opacity=material=>{
    const shader={uniforms:{},vertexShader:"",fragmentShader:"void main(){\n#include <tonemapping_fragment>\n}"};
    material.onBeforeCompile(shader,undefined);
    return Number(shader.fragmentShader.match(/gl_FragColor\.a\*=([\d.]+);/)?.[1]);
  };
  const materials=root=>{const found=[];root.traverse(part=>{if(part.isMesh)found.push(part.material)});return found.flat();};
  const offering=new Set(partners.offering.flatMap(materials));
  assert.ok(offering.has(partners.cloth.material) && offering.size>1);
  for(const material of offering)assert.ok(opacity(material)>.8);
  for(const material of materials(partners.root))if(!offering.has(material))assert.ok(opacity(material)<.5);
});

test("the roller uncovers stationary moccasins on the canvas until pickup", async t => {
  mockEncounterArt(t);
  const terrain=new MeshBasicMaterial(), owned=new Set(["grafted-point","cinder-bombs","gale-gloves","berserker-armbands","wheellock","dog-collar"]);
  const stage=new LiftStage(owned,new Vector3(12,0,-7),.84,terrain,()=>{});
  t.after(()=>{stage.dispose();terrain.dispose()});
  const slot=stage.slots.find(item=>item.id==="feathered-moccasins"), {model,shadow}=slot;
  // Track both shoes in a translated and rotated encounter. The plane seen
  // by each shoe's splats must follow the roller in the canvas frame.
  const rest=model.children.map(shoe=>shoe.getWorldPosition(new Vector3()));
  let partial=false;
  for (let i=0;i<9.5*90;i++) {
    stage.update(1/90);
    if (!model.visible) continue;
    const signs=[];
    model.children.forEach((shoe,j)=>{
      assert.ok(shoe.getWorldPosition(new Vector3()).distanceTo(rest[j])<1e-6);
      const cut=shoe.material.uniforms.cutPlane.value;
      for (const x of [-.04,.04]) {
        const p=new Vector3(x,-.045,-.12);
        const side=cut.x*p.x+cut.y*p.y+cut.z*p.z+cut.w;
        const canvasX=stage.root.worldToLocal(shoe.localToWorld(p)).x;
        assert.ok(Math.abs(side-(stage.roll.position.x-canvasX))<1e-6);
        signs.push(side>=0);
      }
    });
    partial ||= signs.includes(true) && signs.includes(false);
    if (shadow.scale.x>0)
      assert.ok(shadow.position.x+shadow.geometry.parameters.width*shadow.scale.x/2<=stage.roll.position.x+1e-6);
  }
  assert.ok(partial && stage.selectable);
  assert.equal(shadow.scale.x,1);
  assert.ok(slot.mark.distanceTo(model.getWorldPosition(new Vector3()))<1e-6);
  const hand=slot.mark.clone().add(new Vector3(.12,.45,.06));
  stage.carry(slot,hand);stage.update(1/30);
  assert.ok(model.getWorldPosition(new Vector3()).distanceTo(hand)<1e-6);
  assert.equal(shadow.visible,false);
  assert.ok(stage.select(slot.id,owned));stage.update(1/30);
  assert.equal(model.visible,false);
  const cloak=stage.slots.find(item=>item.id==="feather-cloak");
  assert.ok(cloak.model.visible && !stage.select(cloak.id,owned));
  for (let i=0;i<160;i++)stage.update(1/60);
  assert.equal(cloak.model.visible,false);
  assert.deepEqual(drawRewards(owned).map(r=>r.id).sort(),["feather-cloak","sanguine-amethyst"]);
});

test("the grass footprint follows the roller independently of the raised lift",async t=>{
  mockEncounterArt(t);
  const {clothWidth,clothCenterZ}=await rules.load("/src/rewardCanvas.ts");
  const terrain=new MeshBasicMaterial(), owned=new Set();
  const stage=new LiftStage(owned,new Vector3(9,0,-3),.85,terrain,()=>{});
  t.after(()=>{stage.dispose();terrain.dispose()});
  const advance=seconds=>{
    for(let elapsed=0;elapsed<seconds;elapsed+=1/60)stage.update(Math.min(1/60,seconds-elapsed));
  };
  const checkRoll=()=>{
    const pos=stage.root.localToWorld(new Vector3((stage.canvasCoverage-.5)*clothWidth,0,clothCenterZ));
    const roller=stage.roll.getWorldPosition(new Vector3()).setY(pos.y);
    assert.ok(pos.distanceTo(roller)<1e-6);
  };
  advance(6.94);
  assert.ok(stage.soilRise>1);
  assert.equal(stage.canvasCoverage,0);
  advance(.715);
  assert.ok(Math.abs(stage.canvasCoverage-.5)<.001);
  checkRoll();
  advance(1);
  assert.equal(stage.canvasCoverage,1);
  assert.ok(stage.select(stage.slots[0].id,owned));
  advance(1.19);
  assert.ok(Math.abs(stage.canvasCoverage-.5)<.001);
  checkRoll();
  advance(.7);
  assert.equal(stage.canvasCoverage,0);
  assert.ok(stage.soilRise>1);
});

test("the keeper sounds the draw from his jacket, ground contact, gathering roll and jacket tuck once per visit", async t => {
  mockEncounterArt(t);
  const terrain=new MeshBasicMaterial(), owned=new Set(), cues=[];
  const stage=new LiftStage(owned,new Vector3(9,0,-3),.85,terrain,(name,at)=>{
    if(name.startsWith("canvas")) cues.push({name,at:at.clone()});
  });
  t.after(()=>{stage.dispose();terrain.dispose()});
  for(const step of [1/60,.22]){
    const advance=duration=>{
      for(let elapsed=0;elapsed<duration;elapsed+=step)stage.update(Math.min(step,duration-elapsed));
    };
    advance(5.33);
    assert.equal(cues.length,0);
    advance(.06);
    assert.deepEqual(cues.map(c=>c.name),["canvasStow"]);
    assert.ok(cues[0].at.distanceTo(stage.keeper.coatPocket(new Vector3()))<.01);
    cues.length=0;
    advance(1.58);
    assert.equal(cues.length,0);
    advance(.10);
    assert.deepEqual(cues.map(c=>c.name),["canvasPlace"]);
    assert.ok(stage.root.worldToLocal(cues[0].at.clone()).distanceTo(new Vector3(-1.30,.06,.98))<.001);
    advance(6);
    assert.ok(stage.select(stage.slots[0].id,owned));
    advance(1.90);
    assert.equal(stage.canvasCoverage,0);
    assert.deepEqual(cues.map(c=>c.name),["canvasPlace","canvas"]);
    advance(.95);
    assert.deepEqual(cues.map(c=>c.name),["canvasPlace","canvas","canvasStow"]);
    assert.ok(cues[2].at.distanceTo(stage.keeper.coatPocket(new Vector3()))<.01);
    advance(6);
    assert.equal(cues.length,3);
    cues.length=0;
    stage.open(owned,new Vector3(-5,0,11),-.76);
  }
});

test("the keeper carries the roll to his coat, feeds it through both hands and only then backs away",async t=>{
  mockEncounterArt(t);
  const terrain=new MeshBasicMaterial(),owned=new Set();
  const stage=new LiftStage(owned,new Vector3(-7,0,13),1.24,terrain,()=>{});
  t.after(()=>{stage.dispose();terrain.dispose()});
  stage.update(9.5);
  assert.ok(stage.select(stage.slots[0].id,owned));
  const {keeper,roll}=stage, start=keeper.root.position.clone();
  const near=()=>roll.localToWorld(new Vector3(0,0,-.605));
  const palm=side=>keeper.root.getObjectByName(side+" upper hand").localToWorld(new Vector3(0,-.033,.080));
  let last,extent=1;
  for(let frame=1;frame<=240;frame++){
    stage.update(1/60);
    const t=frame/60;
    if(t<1.83)continue;
    if(t<3.48){
      assert.ok(roll.visible && keeper.root.position.distanceTo(start)<1e-5);
      const point=near();
      assert.ok(palm("left").distanceTo(point)<.16);
      if(last)assert.ok(point.distanceTo(last)<.075);
      last=point;
      if(t<2.82)assert.equal(roll.scale.z,1);
      else {
        assert.ok(point.distanceTo(keeper.coatPocket(new Vector3()))<.001);
        assert.ok(palm("right").distanceTo(roll.localToWorld(new Vector3(0,0,.40)))<.16);
        assert.ok(roll.scale.z<=extent);
        extent=roll.scale.z;
      }
    }else assert.equal(roll.visible,false);
  }
  assert.ok(extent<.005 && keeper.root.position.z<start.z);
});

test("the keeper draws the roll from his coat and lowers it before unrolling",async t=>{
  mockEncounterArt(t);
  const terrain=new MeshBasicMaterial(),owned=new Set();
  const stage=new LiftStage(owned,new Vector3(-7,0,13),1.24,terrain,()=>{});
  t.after(()=>{stage.dispose();terrain.dispose()});
  const {keeper,roll}=stage;
  const hand=side=>keeper.root.getObjectByName(side+" upper hand");
  const palm=side=>hand(side).localToWorld(new Vector3(0,-.033,.080));
  const wrists=()=>["left","right"].map(side=>stage.root.worldToLocal(hand(side).getWorldPosition(new Vector3())));
  let last,held,extent=0,drawn=false,placed=false;
  for(let frame=1;frame<=9*60;frame++){
    stage.update(1/60);
    const t=frame/60;
    stage.root.updateMatrixWorld(true);
    // Neither hand may jump as it takes the roll or lets it go.
    const now=wrists();
    if(held && t>4.5)now.forEach((p,i)=>assert.ok(p.distanceTo(held[i])<.12,`hand ${i} jumped at ${t}`));
    held=now;
    if(t<5.36){assert.equal(roll.visible,false);continue;}
    if(t<5.38)continue;
    assert.ok(roll.visible);
    const point=roll.localToWorld(new Vector3(0,0,-.605));
    if(last)assert.ok(point.distanceTo(last)<.075,`roll jumped at ${t}`);
    last=point;
    if(t<6.09){
      assert.ok(point.distanceTo(keeper.coatPocket(new Vector3()))<.001);
      assert.ok(palm("right").distanceTo(roll.localToWorld(new Vector3(0,0,.40)))<.16);
      assert.ok(roll.scale.z>=extent);
      extent=roll.scale.z;drawn=true;
    }else if(t>6.11 && t<6.99){
      assert.equal(roll.scale.z,1);
      assert.ok(palm("left").distanceTo(point)<.16);
    }
    if(t<7)assert.equal(stage.canvasCoverage,0);
    else if(!placed){placed=true;assert.ok(Math.abs(roll.position.y-.192)<.01);}
  }
  assert.ok(drawn && placed && stage.selectable);
  assert.equal(stage.canvasCoverage,1);
});

test("rewards pulse on the open canvas, dim during pickup and relight after a cancelled approach", async t => {
  mockEncounterArt(t);
  const terrain=new MeshBasicMaterial(), owned=new Set();
  const stage=new LiftStage(owned,new Vector3(),0,terrain,()=>{});
  t.after(()=>{stage.dispose();terrain.dispose()});
  const [first]=stage.slots, light=first.model.children[0].material.uniforms.offerGlow;
  for(const slot of stage.slots){
    assert.equal(slot.shadow.material.uniforms.offerGlow,light);
    slot.model.traverse(part=>{if(part.isMesh)assert.equal(part.material.uniforms.offerGlow,light);});
  }
  stage.update(4);
  assert.equal(light.value,0);
  stage.update(4.54);
  const dim=light.value;
  stage.update(1);
  assert.ok(light.value>dim);
  stage.update(.8,true);
  assert.equal(light.value,0);
  stage.update(.8);
  assert.ok(light.value>0);
  assert.ok(stage.select(first.id,owned));
  stage.update(.8);
  assert.equal(light.value,0);
});

test("the fairy invites a choice once, after thirty playable seconds with the canvas open", async t => {
  mockEncounterArt(t);
  const terrain=new MeshBasicMaterial(), stage=new LiftStage(new Set(),new Vector3(),0,terrain,()=>{});
  t.after(()=>{stage.dispose();terrain.dispose()});
  stage.update(8.54);
  assert.ok(stage.selectable);
  stage.update(29.97);
  assert.equal(stage.fairySpeaking,false);
  stage.update(.03);
  assert.ok(stage.fairySpeaking);
  stage.update(4);
  assert.ok(stage.fairySpeaking);
  stage.update(.6);
  assert.equal(stage.fairySpeaking,false);
  stage.update(35);
  assert.equal(stage.fairySpeaking,false);
});

test("an interrupted pickup starts a fresh wait and a claimed reward dismisses the fairy", async t => {
  mockEncounterArt(t);
  const terrain=new MeshBasicMaterial(), owned=new Set(), stage=new LiftStage(owned,new Vector3(),0,terrain,()=>{});
  t.after(()=>{stage.dispose();terrain.dispose()});
  stage.update(38.34);
  stage.update(4,true);
  assert.equal(stage.fairySpeaking,false);
  stage.update(29.99);
  assert.equal(stage.fairySpeaking,false);
  stage.update(.02);
  assert.ok(stage.fairySpeaking);
  assert.ok(stage.select(stage.slots[0].id,owned));
  assert.equal(stage.fairySpeaking,false);
});

test("the canopy spotlight switches at full extension and covers the reward slots in world space", async t => {
  mockEncounterArt(t);
  const {material,lampUniforms}=groundSurface(109);
  const owned=new Set(),stage=new LiftStage(owned,new Vector3(-11,0,22),2.17,material,()=>{},undefined,lampUniforms);
  t.after(()=>{stage.dispose();material.dispose()});
  const {root,light}=stage.lamp;
  // Another number of lights would build every shader again.
  stage.root.traverse(part=>assert.ok(!part.isLight));
  stage.update(2.50);
  assert.equal(light.intensity,0);
  assert.equal(lampUniforms.lampSource.value.w,0);
  stage.update(.02);
  const origin=light.getWorldPosition(new Vector3());
  const direction=light.target.getWorldPosition(new Vector3()).sub(origin).normalize();
  assert.ok(root.parent===stage.lift.root && direction.y<-.7);
  assert.ok(origin.distanceTo(new Vector3().copy(lampUniforms.lampSource.value))<1e-6);
  assert.ok(direction.distanceTo(lampUniforms.lampAxis.value)<1e-6);
  assert.equal(lampUniforms.lampSource.value.w,light.intensity);
  assert.ok(light.intensity>0 && !stage.cloth.visible);
  for(const slot of stage.slots){
    const ray=slot.mark.clone().sub(origin);
    assert.ok(ray.length()<light.distance && ray.normalize().dot(direction)>Math.cos(light.angle));
    slot.model.traverse(part=>{
      if(!part.isMesh)return;
      assert.equal(part.material.defines.REWARD_LAMP,1);
      assert.equal(part.material.uniforms.lampSource,lampUniforms.lampSource);
    });
  }
  stage.update(6.44);
  assert.ok(stage.select(stage.slots[0].id,owned));
  stage.update(6.3);assert.ok(light.intensity>0);
  stage.update(.2);assert.equal(light.intensity,0);
  assert.equal(lampUniforms.lampSource.value.w,0);
});

test("the four-armed keeper carries weight on the lower hands and passes the roller between the upper hands", async t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {LiftKeeper,keeperTravel}=await rules.load("/src/rewardModels.ts");
  const keeper=new LiftKeeper(), {root}=keeper;
  try{
    const sides=["left","right"];
    const get=name=>root.getObjectByName(name);
    const contacts=sides.flatMap(side=>[get(side+" lower hand"),get(side+" keeper boot")]);
    const shoulders=sides.map(side=>get(side+" upper shoulder")), raised=sides.map(side=>get(side+" upper hand"));
    const hands=[];root.traverse(node=>{if(node.name.endsWith(" hand"))hands.push(node)});
    assert.equal(hands.length,4);
    const chains=sides.flatMap(side=>["upper","lower"].map(pair=>{
      const links=["shoulder","elbow","second elbow","hand"].map(j=>get(side+" "+pair+" "+j));
      return {links,lengths:pair==="upper"?[.455,.495,.525]:[.41,.435,.462],min:[Infinity,Infinity],max:[0,0]};
    }));
    const last=contacts.map(()=>undefined), lifts=contacts.map(()=>0);
    for(let frame=0;frame<=480;frame++){
      const walk=1-Math.abs(frame/240-1), distance=keeperTravel*walk;
      root.position.set(0,0,distance);
      keeper.pose(frame/60,distance,0,0,0,()=>0,frame>240);
      root.updateMatrixWorld(true);
      assert.ok(shoulders.every(mesh=>mesh.position.y>.74));
      assert.ok(raised.every(mesh=>mesh.position.y>.60));
      for(const chain of chains){
        const axes=chain.links.slice(1).map((node,i)=>node.position.clone().sub(chain.links[i].position));
        axes.forEach((axis,i)=>assert.ok(Math.abs(axis.length()-chain.lengths[i])<1e-5));
        for(const i of [0,1]){
          const bend=axes[i].angleTo(axes[i+1]);chain.min[i]=Math.min(chain.min[i],bend);chain.max[i]=Math.max(chain.max[i],bend);
        }
      }
      let count=0;
      for(const [i,contact] of contacts.entries()){
        const point=contact.getWorldPosition(new Vector3()),gap=point.y-(i%2?-.005:.024);
        assert.ok(gap>=-.0001);
        if(gap<.0001){
          if(last[i])assert.ok(point.distanceTo(last[i])<.001);
          count++;last[i]=point;
        }else{
          if(last[i])lifts[i]++;
          last[i]=undefined;
        }
      }
      assert.ok(count>=2);
    }
    assert.ok(lifts.every(n=>n===4));
    for(const chain of chains)assert.ok(chain.min.every((min,i)=>chain.max[i]-min>.25));

    for(const [work,roll,present] of [[1,0,0],[1,.5,0],[1,1,0],[1,1,1]]){
      keeper.pose(10,keeperTravel,work,roll,present,()=>0);
      for(const [i,contact] of contacts.entries())assert.ok(Math.abs(contact.position.y-(i%2?-.005:.024))<.001);
      if(present)assert.ok(raised.every(hand=>hand.position.y>.47));
      else{
        const spindle=new Vector3((roll-.5)*2.60,.175+.057*(1-roll),.364);
        assert.ok(raised.some(hand=>hand.position.distanceTo(spindle)<.05));
      }
    }
  }finally{
    root.traverse(obj=>{if(obj.isMesh){obj.geometry.dispose();obj.material.dispose();}});
  }
});

test("the lift carries the original terrain footprint and seats it flush at both ends of travel", async () => {
  const { KeeperLift, liftRadius, liftRoof }=await rules.load("/src/keeperLift.ts");
  const { groundY }=await rules.load("/src/world.ts");
  const { Vector4, ShaderLib }=await import("three");
  const opening=new Vector4(-17,8,liftRadius,0), {material}=groundSurface(109,undefined,opening);
  const lift=new KeeperLift(material), well=new Group();
  well.position.set(opening.x,groundY,opening.y);well.rotation.y=1.47;well.add(lift.root);
  try{
    const roof=lift.root.getObjectByName("Lifted terrain"), rim=roof.geometry.getAttribute("position");
    const shaderFor=mat=>{
      const shader={uniforms:{},vertexShader:ShaderLib.basic.vertexShader,fragmentShader:ShaderLib.basic.fragmentShader};
      mat.onBeforeCompile(shader);return shader;
    };
    const field=shaderFor(material), patch=shaderFor(roof.material);
    for(const key of ["groundCover","groundPatches","groundBed","groundSlopes","groundShale","fairyPosition"])
      assert.equal(patch.uniforms[key].value,field.uniforms[key].value);
    assert.equal(field.uniforms.liftOpening.value,opening);
    assert.equal(patch.uniforms.liftOpening.value.w,0);
    assert.equal(patch.vertexShader,field.vertexShader);
    assert.equal(patch.fragmentShader,field.fragmentShader);
    const fixed=new Vector3().fromBufferAttribute(rim,17).applyQuaternion(well.quaternion).add(well.position);
    for(const [travel,rattle] of [[0,0],[.16,.005],[1,0],[.37,-.008],[0,0]]){
      lift.pose(travel,0,rattle,false);
      const sample=roof.localToWorld(new Vector3().fromBufferAttribute(rim,17));
      assert.ok(Math.abs(sample.x-fixed.x)<1e-8 && Math.abs(sample.z-fixed.z)<1e-8);
      assert.ok(Math.abs(sample.y-groundY-lift.soilRise)<1e-6);
      assert.equal(lift.soilRise,liftRoof*travel+rattle);
      assert.equal(lift.root.visible,lift.soilRise>0);
    }
    const edge=new Vector3().fromBufferAttribute(rim,1).lerp(new Vector3().fromBufferAttribute(rim,2),.5);
    assert.ok(Math.abs(edge.length()-liftRadius)<1e-6);
    assert.ok(roof.children[0].geometry.getAttribute("position").getY(4)<-.12);
  } finally {
    const materials=new Set();
    lift.root.traverse(o=>{if(o.isMesh){o.geometry.dispose();materials.add(o.material);}});
    for(const m of materials)m.dispose();
    material.dispose();
  }
});

test("the keeper fits through the ironwork on the way out and back", async t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const { KeeperLift } = await rules.load("/src/keeperLift.ts");
  const { LiftKeeper, keeperCabinZ, keeperTravel } = await rules.load("/src/rewardModels.ts");
  const lift = new KeeperLift(new MeshBasicMaterial()), keeper = new LiftKeeper();
  // Index the actual car and door triangles in their own frames. Keep the
  // walking deck out of the wall check so hands and boots can bear weight.
  const cell = n => Math.floor(n / .20);
  const parts = [lift.root, ...lift.leaves].map(parent => {
    const cells = new Map();
    for (const mesh of parent.children.filter(o => o.isMesh && o !== lift.roofSoil)) {
      const pos = mesh.geometry.getAttribute("position");
      for (let i=0; i<pos.count; i+=3) {
        const points = [0,1,2].map(j => new Vector3().fromBufferAttribute(pos,i+j));
        if (Math.max(...points.map(p=>p.y)) <= .14 || Math.min(...points.map(p=>p.y)) > 1.8) continue;
        const face = new Triangle(...points);
        const xs = points.map(p=>p.x), zs = points.map(p=>p.z);
        for (let x=cell(Math.min(...xs)-.11); x<=cell(Math.max(...xs)+.11); x++)
          for (let z=cell(Math.min(...zs)-.11); z<=cell(Math.max(...zs)+.11); z++) {
            const key=x+","+z;
            if (!cells.has(key)) cells.set(key,[]);
            cells.get(key).push(face);
          }
      }
    }
    return {parent,cells};
  });
  const local=new Vector3(), nearest=new Vector3();
  function clear(point,radius,label) {
    for (const {parent,cells} of parts) {
      parent.worldToLocal(local.copy(point));
      for (const face of cells.get(cell(local.x)+","+cell(local.z)) ?? []) {
        face.closestPointToPoint(local,nearest);
        assert.ok(local.distanceToSquared(nearest)>radius**2,label+" touched the ironwork");
      }
    }
  }
  try {
    for (let frame=0; frame<=240; frame++) {
      const progress=1-Math.abs(frame/120-1), distance=keeperTravel*progress;
      lift.pose(1,Math.min(1,progress*12),0,true);
      keeper.root.position.set(0,.136,keeperCabinZ+distance);
      keeper.pose(frame/30,distance,0,0,0,()=>0,frame>120);
      for (const {working,support,leg} of keeper.sides) {
        for (const arm of [working,support]) {
          const chain=[...arm.links,arm.hand].map(j=>j.getWorldPosition(new Vector3()));
          for (let i=0; i<3; i++) for (let j=0; j<=8; j++)
            clear(new Vector3().lerpVectors(chain[i],chain[i+1],j/8),[.10,.084,.059][i],arm.links[i].name);
          clear(arm.hand.localToWorld(new Vector3(0,0,.17)),.045,arm.hand.name);
        }
        clear(leg.lower.getWorldPosition(new Vector3()),.085,"trouser knee");
        clear(leg.end.localToWorld(new Vector3(0,.02,-.055)),.055,leg.end.name);
      }
      for (const {grid,mesh} of keeper.cloth.panels) for (const point of grid.pos) clear(point,.02,mesh.name);
    }
  } finally {
    for (const root of [keeper.root,lift.root]) root.traverse(o=>{
      if(o.isMesh){o.geometry.dispose();o.material.dispose();}
    });
  }
});

test("the keeper's woven coat stays sewn at the seams while its hems swing and settle", async t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {LiftKeeper,keeperTravel}=await rules.load("/src/rewardModels.ts");
  for(const hz of [30,120]){
    const keeper=new LiftKeeper(), floor=()=>0;
    try {
      keeper.pose(0,keeperTravel,0,1,1,floor);
      const panels=keeper.cloth.panels;
      assert.equal(panels.length,3);
      const hem=()=>panels.map(({grid})=>grid.rest.slice(-grid.columns).map((p,j)=>
        p.clone().applyMatrix4(grid.bones[grid.rest.length-grid.columns+j]).sub(p)));
      const apart=(a,b)=>a.map((row,i)=>Math.max(...row.map((p,j)=>p.distanceTo(b[i][j]))));
      let still, advancing, reversing;
      for(let frame=1;frame<=4*hz;frame++){
        const time=frame/hz;
        // Keep the underlying pose fixed to isolate inertia from the gait.
        keeper.root.position.z=1.4*(Math.min(Math.max(time-.8,0),.65)-Math.min(Math.max(time-2.6,0),.65));
        keeper.cloth.update(time,keeper.root,keeper.trunk,floor);
        if(frame===Math.round(.8*hz))still=hem();
        if(frame===Math.round(1.35*hz))advancing=hem();
        if(frame===Math.round(3.16*hz))reversing=hem();
        for(const {grid} of panels){
          for(let j=0;j<grid.columns;j++){
            const pin=grid.rest[j];
            assert.ok(pin.distanceTo(pin.clone().applyMatrix4(grid.bones[j]))<1e-5);
          }
          assert.ok(grid.pos.every(p=>p.y>=0 && Number.isFinite(p.lengthSq())));
        }
      }
      assert.ok(apart(advancing,reversing).every(d=>d>.005),"each panel changes direction");
      assert.ok(apart(still,hem()).every(d=>d<.005),"heavy cloth settles after the return");
      for(const {mesh} of panels){
        const chart=mesh.geometry.getAttribute("clothFootprint");
        assert.equal(chart.count,mesh.geometry.getAttribute("center").count);
        assert.ok(chart.getX(0)>0 && chart.getY(0)>0);
      }
    } finally {
      keeper.root.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();}});
    }
  }
});

test("the winged sprint accelerates quicker, widens the camera beyond a normal sprint and carves steeper turns", () => {
  const direction = new Vector2(0,1);
  const base = new Vector2(), winged = new Vector2();
  const run = () => {
    motion.steer(base, direction, motion.sprintSpeed, 1/60);
    motion.steer(winged, direction, motion.wingedSprintSpeed, 1/60, 0, true);
  };
  for(let i=0;i<30;i++)run();
  assert.ok(winged.length() > base.length()*1.4);
  for(let i=0;i<300;i++)run();
  assert.equal(base.length(),7.5);
  assert.equal(winged.length(),13.125);
  assert.ok(motion.sprintCameraEffort(winged.length(),true)>1.8);
  assert.equal(motion.sprintCameraEffort(base.length(),true),motion.sprintCameraEffort(base.length(),false));
  assert.ok(motion.turnSkid(7.5,Math.PI/2));
  assert.equal(motion.turnSkid(base.length(),Math.PI/2,true),undefined);
  assert.ok(motion.turnSkid(winged.length(),Math.PI/2,true));
  assert.ok(motion.turnSkid(winged.length(),Math.PI*.85,true));
});

test("each quarter of sprint speed takes longer to gain, especially near the moccasin cap", () => {
  const forward = new Vector2(0, 1);
  for(const hz of [30,60,120]){
    const totals=[];
    for(const winged of [false,true]){
      const v=new Vector2(), cap=winged ? motion.wingedSprintSpeed : motion.sprintSpeed;
      const marks=[0];
      for(let i=1;i<=6*hz && marks.length<5;i++){
        motion.steer(v,forward,cap,1/hz,0,winged);
        if(v.y>=cap*marks.length/4)marks.push(i/hz);
      }
      assert.equal(v.y,cap);
      const quarters=marks.slice(1).map((time,i)=>time-marks[i]);
      assert.ok(quarters.every((time,i)=>!i || time>quarters[i-1]));
      assert.ok(marks[4]-marks[2]>marks[2]*(winged ? 2.8 : 1.8));
      totals.push(marks[4]);
    }
    assert.ok(totals[1]>totals[0]+1);
  }
});

test("turn radii grow with road speed while moccasins retain better grip at equal speed",()=>{
  function radius(speed,winged){
    const v=new Vector2(0,speed), input=new Vector2(.5,Math.sqrt(.75)), dt=1/120;
    motion.steer(v,input,speed,dt,0,winged);
    return speed*dt/Math.atan2(v.x,v.y);
  }
  const normal=radius(7.5,false);
  assert.ok(radius(4,false)<normal*.45);
  assert.ok(radius(7.5,true)<normal);
  assert.ok(radius(13.125,true)>normal*2);
  assert.ok(radius(10,true)>radius(7.5,true));
  const turn=150*Math.PI/180;
  assert.ok(motion.turnSkid(13.125,turn,true).duration > motion.turnSkid(7.5,turn).duration*1.5);
});

test("moccasins hardly skid up to an ordinary sprint, and lose that again with the speed they add",()=>{
  const from=(speed,winged)=>{ for(let a=1;a<=180;a++)if(motion.turnSkid(speed,a*Math.PI/180,winged))return a; return 181; };
  const radius=(speed,winged)=>{
    const v=new Vector2(0,speed), dt=1/600;
    motion.steer(v,new Vector2(Math.sqrt(.75),.5),speed,dt,0,winged);
    return speed*dt/Math.atan2(v.x,v.y);
  };
  for(const speed of [5,6,7,7.5]){
    assert.ok(from(speed,true)>=150);
    assert.ok(radius(speed,true)<radius(speed,false)*.56);
  }
  // No step anywhere on the way up: it gets easier to slip, and turns get wider.
  for(let speed=7.5;speed<13;speed+=.1){
    const angle=from(speed,true), next=from(speed+.1,true);
    assert.ok(next<=angle && next>angle-6);
    const wide=radius(speed+.1,true)/radius(speed,true);
    assert.ok(wide>1 && wide<1.07);
  }
  // As it was before at the speeds beyond, and for everyone in ordinary boots.
  const near=(a,b,by)=>assert.ok(Math.abs(a-b)<=by,a+" is not "+b);
  for(const [speed,angle,wide] of [[11,73,14.35],[13.125,62,20.43]]){ near(from(speed,true),angle,1); near(radius(speed,true),wide,.02); }
  for(const [speed,angle,wide] of [[5,122,1.23],[6,100,2.73],[7,75,6.38],[7.5,70,8.27]]){ near(from(speed,false),angle,1); near(radius(speed,false),wide,.01); }
  const skid=motion.turnSkid(7.5,Math.PI);
  near(skid.duration,.72,.001);near(skid.exitSpeed,.1875,.001);
});
test("skids keep their full moccasin sprint timing and regain traction sooner at lower road speeds", () => {
  const top = motion.wingedSprintSpeed;
  for (const [degrees, seconds] of [[150, 1.9665], [180, 2.205]]) {
    const skid = motion.turnSkid(top, degrees * Math.PI / 180, true);
    assert.ok(Math.abs(skid.duration - seconds) < .001);
  }
  const reversal = (speed, winged) => motion.turnSkid(speed, Math.PI, winged).duration;
  const normal = motion.sprintSpeed;
  const peak = reversal(top, true);
  const medium = reversal(normal, true);
  // At an ordinary sprint the moccasins catch a reversal in half the time.
  assert.ok(Math.abs(medium - reversal(normal, false) / 2) < 1e-9);
  assert.ok(Math.abs(reversal(normal, false) / peak - (normal / top) ** 2) < .001);
  // A lighter plant catches even sooner than a full-load reversal on the same curve.
  for (const winged of [false, true]) {
    assert.ok(reversal(normal * .7, winged) < reversal(normal, winged) * .2);
  }
});

test("sharp sprint turns keep their approach momentum through a thumb sweep or a key change", () => {
  function turn(hz, degrees, duration, { chord = false, gap = 0, winged = false, speed } = {}) {
    const top = winged ? motion.wingedSprintSpeed : motion.sprintSpeed;
    const velocity = new Vector2(0, -(speed ?? top));
    const input = new Vector2(0, -1);
    const approach = new SkidApproach();
    approach.update(0, velocity, input, winged);
    const dt = 1 / hz, angle = degrees * Math.PI / 180;
    for (let frame = 1; frame <= Math.ceil((gap + duration + 0.5) * hz); frame++) {
      const now = frame * dt;
      const t = Math.min(1, Math.max(0, (now - gap) / duration));
      if (now <= gap) input.set(0, 0);
      else if (chord) input.set(t * Math.sin(angle), -1 + t * (1 - Math.cos(angle)));
      else input.set(Math.sin(t * angle), -Math.cos(t * angle));
      const skid = approach.update(now, velocity, input, winged);
      if (skid) return skid;
      motion.steer(velocity, input, top, dt, 0, winged);
    }
  }
  for (const hz of [30, 60, 120]) {
    for (const sign of [-1, 1]) {
      for (const skid of [
        turn(hz, sign * 90, 0.2),
        turn(hz, sign * 110, 0.27, { chord: true }),
        turn(hz, sign * 90, 0.01, { gap: 0.1 }),
      ]) {
        assert.ok(skid && skid.load > 0.95 && skid.entrySpeed > 0.95 * motion.sprintSpeed);
        assert.equal(skid.sign, -sign);
      }
    }
    assert.ok(turn(hz, 180, 0.3, { chord: true })?.load > 0.95);
    assert.ok(turn(hz, 145, 0.3, { winged: true })?.entrySpeed > motion.sprintSpeed);
    assert.ok(turn(hz, 90, 0.2, { winged: true }));
    assert.equal(turn(hz, 45, 0.2, { winged: true }), undefined);
    assert.equal(turn(hz, 45, 0.1), undefined);
    assert.equal(turn(hz, 140, 1.42), undefined);
    assert.equal(turn(hz, 180, 0.1, { speed: 2.2 }), undefined);
    assert.equal(turn(hz, 90, 0.01, { gap: 0.4 }), undefined);
  }
});

test("each planted step throws progressively more soil through the winged top speed", () => {
  const root=new Group();
  for(const name of ["foot-left","foot-right"]){
    const foot=new Object3D();foot.name=name;foot.position.y=.07;root.add(foot);
  }
  const dirt=new GroundDirt(root);
  function particles(speed,grounded){
    dirt.reset();
    const v=new Vector2(0,speed),input=new Vector2(0,1);
    for(let i=0;i<60;i++)dirt.update(1/60,v,input,{phase:Math.PI*2*i/60},grounded);
    return dirt.index;
  }
  const walk=particles(2,true),sprint=particles(7.5,true),overdrive=particles(10.5,true);
  assert.ok(walk>0 && sprint>2*walk && overdrive>sprint*1.3);
  assert.equal(particles(10.5,false),0);
});

test("a kill sweeps the blade once and fades on long and short render frames", () => {
  for (const dt of [1/120, 1/60, 1/30, .15]) {
    const flash=new KillFlash();
    const copy=UniformsUtils.clone({killPulse:flash.uniform});
    flash.trigger(1,0);flash.update(dt);
    assert.equal(copy.killPulse.value,flash.uniform.value);
    assert.ok(flash.uniform.value.x>0 && flash.uniform.value.x<=1);
    let progress=flash.uniform.value.y,previous=flash.uniform.value.x,falling=false;
    flash.trigger(1,dt); // Another death in the same cleave shares the flash.
    for (let i=0;i<75 && flash.uniform.value.x>0;i++) {
      flash.update(dt);
      const {x,y}=flash.uniform.value;
      if(x>0)assert.ok(y>=progress);
      if(falling)assert.ok(x<=previous);
      if(x<previous)falling=true;
      progress=y;previous=x;
    }
    assert.ok(falling);assert.equal(flash.uniform.value.x,0);
  }
});


test("kill framing follows the fighter through camera movement and a screen rotation", () => {
  const flash = new KillFlash();
  const copy = UniformsUtils.clone({ killFrame: flash.frame });
  const camera = new PerspectiveCamera(90, 2, .1, 50);
  const root = new Group(), torso = new Object3D();
  root.add(torso);
  root.position.set(2, 0, -4);
  torso.position.y = 1;
  flash.trigger(1,0);
  flash.update(.035);
  flash.project(torso, camera, new Vector2(800, 400));
  const near = (a,b) => assert.ok(Math.abs(a-b)<1e-6, a+" vs "+b);
  const frame = copy.killFrame.value;
  near(frame.x, 500); near(frame.y, 250); near(frame.z, 1/400);

  camera.position.x = 1;
  camera.aspect = .5;
  camera.updateProjectionMatrix();
  root.position.y = -1;
  flash.project(torso, camera, new Vector2(400, 800));
  near(frame.x, 300); near(frame.y, 400); near(frame.z, 1/400);
});

test("the kill flash lasts 255 ms and the blade sheen crosses in 240 ms",()=>{
  const flash=new KillFlash(),pulse=flash.trigger(1,0);
  flash.update(.030);assert.equal(pulse.value.x,.5);
  flash.update(.030);assert.equal(pulse.value.x,1);
  flash.update(.060);assert.equal(pulse.value.y,.5);
  flash.update(.025);assert.equal(pulse.value.x,1);
  flash.update(.055);assert.ok(Math.abs(pulse.value.x-.5)<.001);
  flash.update(.040);assert.equal(pulse.value.y,1);assert.ok(pulse.value.x>0);
  flash.update(.016);assert.equal(pulse.value.x,0);
});
test("kills share one 1.5-second flash cooldown and skipped kills do not extend or queue it",()=>{
  const flash=new KillFlash(), first=flash.trigger(1,10);
  flash.update(.03);
  assert.equal(flash.trigger(1,10.03),first);
  const skipped=flash.trigger(2,10.03);
  flash.update(.03);
  assert.equal(first.value.x,1);
  assert.deepEqual(skipped.value,{x:0,y:0});
  flash.update(.2);
  assert.equal(first.value.x,0);
  assert.equal(flash.trigger(1,10.26),skipped);
  assert.equal(flash.trigger(3,11.499),skipped);
  flash.update(1.24);
  assert.deepEqual(flash.uniform.value,{x:0,y:0});
  const next=flash.trigger(4,11.5);
  assert.notEqual(next,skipped);
  assert.equal(flash.trigger(5,11.5),skipped);
  flash.update(.06);
  assert.equal(next.value.x,1);
  assert.equal(skipped.value.x,0);
  flash.reset();
  assert.equal(next.value.x,0);
  const freshRun=flash.trigger(1,0);
  flash.update(.06);
  assert.equal(freshRun.value.x,1);
});

test("only spills belonging to victims of the current strike receive its pigment boost", async () => {
  const {EnemyWounds}=await rules.load("/src/enemyWounds.ts");
  const {BloodSpill}=await rules.load("/src/blood.ts");
  const scene=new Scene(), flash=new KillFlash();
  const blow={point:new Vector3(0,.8,0),travel:new Vector3(1,0,0),plane:new Plane(new Vector3(0,0,1),0),speed:8};
  const actors=Array.from({length:3},()=>new EnemyWounds());
  const spills=actors.map(owner=>new BloodSpill(scene,blow,false,owner.blood));
  const strengths=spill=>[spill.film,spill.spray,spill.mist].map(mesh=>mesh.material.uniforms.killPulse.value.x);
  try{
    actors[0].highlight(flash.trigger(1,0));flash.update(.060);
    assert.deepEqual(strengths(spills[0]),[1,1,1]);
    flash.update(1.44);
    actors[1].highlight(flash.trigger(2,1.5));flash.update(.060);
    assert.deepEqual(spills.map(strengths),[[0,0,0],[1,1,1],[0,0,0]]);
    actors[2].highlight(flash.trigger(2,1.56));
    assert.deepEqual(strengths(spills[2]),[1,1,1]);
    flash.update(.2);
    assert.deepEqual(spills.map(strengths),[[0,0,0],[0,0,0],[0,0,0]]);
  } finally {for(const spill of spills)spill.dispose();}
});

test("every creature and head cycles through its vocal takes, including across refills",async()=>{
  const {readFile}=await import("node:fs/promises");
  const read=async bank=>JSON.parse(await readFile(new URL(`../src/${bank}.json`,import.meta.url)));
  const clips=await read("combat-foley"),recorded=await read("creature-voices");
  const decks=new VoiceDeck(),offsets=new Set();
  let total=0;
  for(const voice of [...bestiary.map(s=>s.species),"lionHead","ramHead","serpentHead"]){
    const families=voice==="turkey-vulture" ? ["Stalk","Attack","Hurt","Death"] :
      voice==="jackal" ? ["Stalk","Strain","Attack","Stomp","Hurt","Death"] :
      voice==="bull" ? ["Stalk","Snort","Warning","Attack","Gore","Charge","Rush","Hurt","Death"] :
      voice==="crocodile" ? ["Prowl","Snap","Warning","Lunge"] :
      voice.endsWith("Head") ? ["Stalk","Warning","Attack"] : ["Stalk","Prowl","Attack"];
    for(const family of families){
      const count=Object.keys({...clips,...recorded}).filter(key=>key.replace(/\d$/,"")===voice+family).length;
      assert.ok(count>1,voice+family);total+=count;
      const actors=[{},{}],last=[],picks=[new Set(),new Set()];
      for(let n=0;n<count*4;n++){
        for(const [i,actor] of actors.entries()){
          const cue=decks.pick(actor,voice,family);
          assert.ok(cue.startsWith(voice+family));assert.notEqual(cue in clips,cue in recorded);assert.ok((clips[cue] ?? recorded[cue])[1]>.25);
          assert.notEqual(cue,last[i]);last[i]=cue;picks[i].add(cue);offsets.add(clips[cue]?.[0] ?? `recorded ${recorded[cue][0]}`);
          if(n%count===count-1){assert.equal(picks[i].size,count);picks[i].clear();}
        }
      }
    }
  }
  assert.equal(offsets.size,total);
});

test("ground contact weights follow the same patch when the terrain window moves",()=>{
  const {material,cover,sampleSurface}=groundSurface(109);
  const peaks={dirt:0,grass:0,rock:0};
  const at=(x,z)=>sampleSurface(x,z,{dirt:0,grass:0,rock:0});
  cover.update(-60,22);
  for(let x=-90;x<-30;x+=.87)for(let z=0;z<45;z+=.96){
    const mix=at(x,z);
    assert.ok(Math.abs(mix.grass+mix.dirt+mix.rock-1)<1e-8);
    for(const surface of Object.keys(peaks))peaks[surface]=Math.max(peaks[surface],mix[surface]);
  }
  for(const peak of Object.values(peaks))assert.ok(peak>.54);
  const local=at(-46.35,18.8);cover.update(234,318);
  assert.deepEqual(at(-46.35,18.8),local);
  material.dispose();
});

test("an equipped top-speed runner lifts a continuous plume and keeps the entry speed in a skid",()=>{
  const root=new Group();
  for(const name of ["foot-left","foot-right"]){
    const foot=new Object3D();foot.name=name;foot.position.y=.07;root.add(foot);
  }
  function run(speed,powered){
    const dirt=new GroundDirt(root),v=new Vector2(0,speed),input=new Vector2(0,1);
    for(let i=0;i<20;i++)dirt.update(1/60,v,input,{phase:0},true,powered);
    const running=dirt.index;
    input.y=-1;
    let distance=0;
    for(let i=0;i<15;i++){
      v.y=speed*(1-i/18);
      distance+=v.y/60;
      dirt.update(1/60,v,input,{phase:0,skid:1,plant:{foot:0,load:1,weight:1,entrySpeed:speed,distance}},true,powered);
    }
    return {running,skid:(dirt.index-running+384)%384};
  }
  assert.equal(run(7.5,true).running,0);assert.equal(run(10.5,false).running,0);
  const top=run(10.5,true);
  assert.ok(top.running>20);assert.ok(top.skid>run(7.5,false).skid*1.8);
});

test("a faster slide and a longer scrape each throw more dirt higher",t=>{
  t.mock.method(Math,"random",()=>.5);
  const root=new Group();
  for(const name of ["foot-left","foot-right"]){
    const foot=new Object3D();foot.name=name;foot.position.y=.07;root.add(foot);
  }
  function scrape(speed,distance){
    const dirt=new GroundDirt(root),v=new Vector2(0,speed),input=new Vector2(0,-1);
    const plant={foot:0,load:1,weight:1,entrySpeed:speed,distance:0};
    const gait={phase:0,skid:1,plant};
    dirt.update(1/60,v,input,gait);
    const start=dirt.index;
    plant.distance=distance;
    dirt.update(1/60,v,input,gait);
    const velocities=Array.from({length:dirt.index-start},(_,i)=>dirt.velocity.getY(start+i));
    dirt.mesh.geometry.dispose();dirt.mesh.material.dispose();
    assert.ok(velocities.length>0);
    return {count:velocities.length,vertical:Math.max(...velocities)};
  }
  const short=scrape(7.5,.4), long=scrape(7.5,5), fast=scrape(13.125,5);
  assert.ok(long.count>short.count && long.vertical>short.vertical);
  assert.ok(fast.count>long.count && fast.vertical>long.vertical);
});

test("common enemy durability follows size",()=>{
  assert.deepEqual(Object.fromEntries(bestiary.map(s=>[s.species,hitsBySize[s.sizeClass]])),
    {bull:3,crocodile:3,goat:2,wolf:1,hyena:1,monkey:1,jackal:3,"turkey-vulture":2});
});

test("four returning blood jets restore three vitality in total as they reach the moving fighter", async () => {
  const { BloodSpill } = await rules.load("/src/blood.ts");
  const blow = { point: new Vector3(1, 1, -.5), travel: new Vector3(1, 0, 0), plane: new Plane(new Vector3(0, 0, 1), 0), speed: 10 };
  for (const hz of [30, 120]) {
    const torso = new Group(), earnt = [];
    const spill = new BloodSpill(new Scene(), blow, true);
    try {
      spill.recall({ torso, alive: () => true, absorb: amount => earnt.push(amount) });
      const jets = spill.drops.filter(drop => drop.arc);
      const leading = jets.filter(drop => drop.arc.heal);
      assert.equal(leading.length, 4);
      assert.ok(jets.length < spill.drops.length);
      const reach = () => leading.reduce((sum, drop) => sum + drop.p.x, 0) / leading.length, outward = reach();
      const at = new Vector3();
      for (let i = 1; i <= hz * 1.3; i++) {
        torso.position.set(-i / hz * 6, .45 * Math.sin(i / hz * 4), i / hz * 3);
        const last = earnt.length;
        spill.update(1 / hz);
        if (i === Math.round(.1 * hz)) assert.ok(reach() > outward + .04, "no two sprays are alike, but together they fly out first");
        if (i / hz < .65) assert.equal(earnt.length, 0);
        if (earnt.length > last) {
          torso.localToWorld(at.set(0, .16, -.025));
          assert.ok(leading.some(drop => drop.p.distanceTo(at) < 1e-7));
        }
      }
      assert.deepEqual(earnt, [.75, .75, .75, .75]);
      assert.ok(spill.spots > 0);
      assert.ok(jets.every(d => !spill.drops.includes(d)));
    } finally { spill.dispose(); }
  }
});

test("ordinary wounds and an interrupted return cannot award vitality", async () => {
  const { BloodSpill } = await rules.load("/src/blood.ts");
  const blow = { point: new Vector3(1, 1, 0), travel: new Vector3(1, 0, 0), plane: new Plane(new Vector3(0, 0, 1), 0), speed: 10 };
  for (const lethal of [false, true]) {
    let alive = true;
    const spill = new BloodSpill(new Scene(), blow, lethal);
    try {
      spill.recall({ torso: new Group(), alive: () => alive, absorb: () => assert.fail("unexpected healing") });
      assert.equal(spill.drops.some(d => d.arc), lethal);
      spill.update(.1);
      alive = false;
      for (let i = 0; i < 100; i++)spill.update(1 / 60);
      assert.ok(spill.drops.every(d => !d.arc));
    } finally { spill.dispose(); }
  }
});

test("a recycled hit spray keeps its GPU resources and starts clean for the next target", async () => {
  const { BloodSpill } = await rules.load("/src/blood.ts");
  const scene=new Scene(), spill=new BloodSpill(scene);
  const blow={point:new Vector3(0,.25,0),travel:new Vector3(1,0,0),plane:new Plane(new Vector3(0,0,1)),speed:18};
  const flash=new KillFlash(), first=flash.trigger(1,0), next=flash.trigger(2,1.5);
  const resources=spill.meshes.map(m=>[m.geometry,m.material]);
  try {
    spill.begin(blow,true,first);
    spill.recall({torso:new Group(),alive:()=>true,absorb:()=>{}});
    for(let i=0;i<65;i++) spill.update(1/60);
    assert.ok(spill.film.count>0);
    assert.equal(spill.mist.visible,false);
    spill.detach();
    assert.equal(scene.children.length,0);
    blow.point.set(15,2,3);
    spill.begin(blow,false,next);
    assert.equal(scene.children.length,3);
    assert.equal(spill.mist.visible,true);
    assert.deepEqual(spill.mist.position,blow.point);
    assert.equal(spill.mist.geometry.instanceCount,10);
    assert.equal(spill.spray.geometry.instanceCount,30);
    assert.equal(spill.film.count,0);
    assert.ok(spill.drops.every(d=>!d.arc && d.p.distanceTo(blow.point)<.08));
    for(const [i,m] of spill.meshes.entries()) {
      assert.equal(m.geometry,resources[i][0]); assert.equal(m.material,resources[i][1]);
      assert.equal(m.material.uniforms.killPulse,next);
    }
  } finally { spill.dispose(); }
});

test("the prepared lift reopens at the new boss with a fresh offer and pickup pose", async t => {
  mockEncounterArt(t);
  const terrain=new MeshBasicMaterial(), owned=new Set();
  const stage=new LiftStage(owned,new Vector3(),0,terrain,()=>{},"sanguine-amethyst");
  t.after(()=>{stage.dispose();terrain.dispose()});
  const gem=stage.slots.find(s=>s.id==="sanguine-amethyst"), keeper=stage.keeper;
  const initialRotation=gem.model.children[0].quaternion.clone();
  stage.update(9.5); stage.carry(gem,new Vector3(2,2,1));
  gem.model.children[0].rotateZ(.9);
  assert.ok(stage.select(gem.id,owned));
  stage.close();
  const nextSite=new Vector3(18,0,-20);
  stage.open(owned,nextSite,.7);
  assert.equal(stage.keeper,keeper);
  assert.ok(!stage.guiding && !stage.selectable && !stage.claimedItem && !gem.model.visible);
  assert.ok(stage.slots.every(s=>!owned.has(s.id)));
  stage.open(new Set(rewards.filter(r=>r.id!==gem.id).map(r=>r.id)),nextSite,-1);
  assert.deepEqual(stage.slots,[gem]);
  assert.equal(gem.offset,0); assert.ok(!gem.inHand);
  assert.ok(gem.mark.distanceTo(gem.model.getWorldPosition(new Vector3()))<1e-6);
  assert.ok(gem.model.children[0].quaternion.equals(initialRotation));
  stage.update(9.5);
  assert.ok(gem.model.visible && gem.shadow.visible && stage.selectable);
});
