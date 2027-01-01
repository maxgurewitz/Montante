import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Box3, Frustum, Matrix4, PerspectiveCamera, Plane, Scene, Sphere, Texture, TextureLoader, Triangle, Vector2, Vector3 } from "three";
import { columnsOf, openColumns } from "./columns.support.mjs";
import { openRules } from "./rules.support.mjs";

let rules, open, readRow, Chimera, PoseTrack, chimeraParts, headAtJoint, peltAtJoint, boundDirection;
before(async () => {
  // Load the actual actor, including its skeleton and contact solver.
  // These tests advance combat without drawing or reading texture pixels.
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  rules = await openRules();
  open = await openColumns(rules.load);
  ({ readRow } = await rules.load("/src/rules/columns.ts"));
  ({ Chimera } = await rules.load("/src/chimera.ts"));
  ({ chimeraParts, headAtJoint, peltAtJoint } = await rules.load("/src/chimeraRig.ts"));
  ({ boundDirection } = await rules.load("/src/chimeraTactics.ts"));
  ({ PoseTrack } = await rules.load("/src/view/poses.ts"));
});
after(async () => { mock.restoreAll(); await rules?.close(); });

let ticks = 0;
const wait = seconds => rules.setTime(ticks += seconds * rules.ticksPerSecond);
function newGame() {
  ticks = 0;
  new rules.Game().enter();
  rules.setInputs([rules.idle()]);
  rules.layRun({ seed: 1, players: 1, fixture: "chimera" });
}

// The Chimera of a new game, standing at the origin. The rules pose a skeleton
// from its columns, and these are the names that the tests know them by.
// `hears` has a listener for each cue a test cares about.
const swings = { idle: -1, windup: .1, cut: .5, recovery: .9 };
function beast(hears = {}, { entrance = false } = {}) {
  newGame();
  rules.raiseChimera(new Vector3(), 0);
  const { chimera, Mind, Position, Facing, ChimeraEntrance, Bounding, Flinching, Health, Sword, HeroHits } = rules;
  const rig = rules.chimeraRig(), { parts, bones, bend } = rig, f = rules.fighterAt(0);
  // Most of these fights are already under way.
  if (!entrance) ChimeraEntrance.remove(chimera);
  rules.listen((name, args) => hears[name]?.(...args));
  let bound, timer;
  const boss = {
    bones, bend, solid: rig.solid, heads: parts.heads, necks: parts.necks, jaws: parts.jaws, legs: parts.legs, tail: parts.tail, body: parts.body,
    get at() { return Position.at(chimera); },
    get yaw() { return Facing.yaw[chimera]; },
    // Somewhere else in the field, without a step.
    stand(x, y, z, yaw = Facing.yaw[chimera]) {
      Position.at(chimera).set(x, y, z);
      Facing.yaw[chimera] = yaw;
      rules.recallChimera();
    },
    get state() { return Mind.state.of(chimera); },
    set state(state) { Mind.state.set(chimera, state); },
    get lionMove() { return Mind.move.of(chimera); },
    set lionMove(move) { Mind.move.set(chimera, move); },
    get headHp() { return [0, 1, 2].map(i => Health.has(rules.headAt(i)) ? Health.left[rules.headAt(i)] : 0); },
    get hp() { return Mind.left[chimera]; },
    get dead() { return !rules.chimeraLives(); },
    get entrance() { return ChimeraEntrance.has(chimera) ? readRow(ChimeraEntrance, chimera) : undefined; },
    get flinches() { return readRow(Flinching, chimera).map(({ joint }) => bones.joints[joint]); },
    // Every bound is written in the same row. Give each one an object of its
    // own, so a test can tell the next from the last, and look back at it.
    get leap() {
      if (!Bounding.has(chimera)) return bound = undefined;
      const { kind, start, end, yaw, landingYaw } = readRow(Bounding, chimera);
      if (!bound || Mind.timer[chimera] < timer || bound.kind !== kind || !bound.start.equals(start) || !bound.end.equals(end) ||
        bound.yaw !== yaw || bound.landingYaw !== landingYaw)
        bound = { kind, start, end, yaw, landingYaw, direction: boundDirection(Bounding, chimera) };
      timer = Mind.timer[chimera];
      return bound;
    },
    pose(...how) { rules.poseChimera(...how); },
    // One tick, of any length, against a fighter who is wherever the test says
    // and has the sword wherever `posture` has it. Returns what it struck them with.
    update(dt, prey, posture, yaw) {
      wait(dt);
      Position.at(f).copy(prey);
      if (posture) rules.setSwing(f, swings[posture]);
      if (yaw !== undefined) rules.setYaw(f, yaw);
      rules.clearHits();
      rules.recallChimera();
      rules.stepChimera(dt);
      const [hit] = readRow(HeroHits, 0);
      rules.clearHits();
      rules.recallChimera();
      return hit && { damage: hit.damage, direction: new Vector2(hit.direction.x, hit.direction.y), impact: hit.weight };
    },
    // What a blade meets in a stroke that has met some of it already.
    contacts(a, b, bodyHit, headsHit) {
      Sword.bossHit[f] = Number(bodyHit);
      Sword.headsHit.clear(f);
      for (const head of headsHit) Sword.headsHit.add(f, rules.headAt(head));
      return rules.cutChimera(a, b, () => true, undefined, f)
        .map(hit => ({ ...hit, head: hit.who === chimera ? undefined : hit.who - rules.headAt(0) }));
    },
    // Lands one blow. Returns the head that fell to it.
    wound({ who, joint }, damage, blow, a, b, first = true, source = "sword") {
      let fallen;
      rules.listen((name, args) => {
        if (name === "chimeraWound") ({ fallen } = args[1]);
        hears[name]?.(...args);
      });
      rules.clearHits();
      rules.strike(who, f, damage, blow, { source, strike: rules.nextStrike(), joint, again: !first, patch: [a, b] });
      rules.woundChimera();
      rules.clearHits();
      return fallen;
    },
    dispose() { rules.listen(undefined); rules.dismissChimera(); },
  };
  for (const name of ["timer", "attackHead", "lead", "stagger", "landingStagger", "movingSpeed"])
    Object.defineProperty(boss, name, { get: () => Mind[name][chimera], set(value) { Mind[name][chimera] = value; } });
  return boss;
}

// The Chimera on the screen takes the pose, and adds what only a player sees.
function dress(shown, boss, dt = 0, prey, onBreath) {
  const track = new PoseTrack(shown.nodes.length);
  track.take(boss.bones);
  shown.show(track.lay(1));
  shown.dress(dt, prey, onBreath);
}
const skinOf = node => node.children[0];

test("boss lock frames the fighter and animated heads through flanks, leaps and retreats", async () => {
  const {BossCamera,bossZoom}=await rules.load("/src/bossCamera.ts");
  const boss=beast(), shown=new Chimera(), lock=new BossCamera(), player=new Vector3(8,0,-3);
  const torso=new Vector3(), heads=[new Vector3(),new Vector3(),new Vector3()];
  dress(shown,boss);
  try {
    for(const aspect of [844/390,390/844,16/9]){
      const camera=new PerspectiveCamera(46,aspect,.12,200);
      camera.zoom=bossZoom(Math.max(1,aspect));camera.updateProjectionMatrix();
      const target=player.clone().add(new Vector3(0,.5,-1.1));
      camera.position.copy(player).add(new Vector3(0,12.5,8.4));
      let yaw=0;
      for (const [x,y,z] of [[0,0,-28],[4,0,1],[-4,2.8,3],[0,0,21]]) {
        shown.root.position.set(player.x+x,y,player.z+z);
        for(let i=0;i<180;i++){
          const next=lock.follow(camera,target,player,shown,0,0,0,1/60);
          const turn=Math.atan2(Math.sin(next-yaw),Math.cos(next-yaw));
          assert.ok(Math.abs(turn)<=3.1/60+1e-8);
          yaw=next;
        }
        shown.cameraLandmarks(torso,heads);
        const aim=Math.atan2(player.x-torso.x,player.z-torso.z);
        assert.ok(Math.cos(yaw-aim)>.999);
        assert.ok(camera.position.distanceTo(target)>19);
        camera.updateMatrixWorld();
        for(const point of [player,player.clone().add(new Vector3(0,2,0)),torso,...heads]){
          const ndc=point.clone().project(camera);
          assert.ok(Math.abs(ndc.x)<.85 && Math.abs(ndc.y)<.76 && Math.abs(ndc.z)<1,
            `landmark at ${ndc.toArray()} for aspect ${aspect}, boss offset ${[x,y,z]}`);
        }
      }
    }
  } finally {boss.dispose();shown.dispose();}
});

test("boss lock keeps a sprinting fighter readable as the gap grows and the phone rotates", async () => {
  const {BossCamera,bossZoom}=await rules.load("/src/bossCamera.ts");
  const boss=beast(), shown=new Chimera(), lock=new BossCamera(), player=new Vector3(480,0,-260);
  const camera=new PerspectiveCamera(46,390/678,.12,200);
  const target=player.clone().add(new Vector3(0,.5,-1.1));
  camera.position.copy(player).add(new Vector3(0,12.5,8.4));
  dress(shown,boss);
  shown.root.position.copy(player).z-=55;
  try {
    for (let i=0;i<600;i++) {
      const dt=i%3===0 ? 1/30 : 1/60;
      if (i===200) camera.aspect=844/390;
      if (i===400) camera.aspect=390/844;
      camera.zoom=bossZoom(Math.max(1,camera.aspect)*.84);camera.updateProjectionMatrix();
      player.x+=15.75*dt;
      lock.follow(camera,target,player,shown,1.9,0,0,dt);
      camera.updateMatrixWorld();
      const feet=player.clone().project(camera);
      const head=player.clone().add(new Vector3(0,1.9,0)).project(camera);
      for(const p of [feet,head]) assert.ok(Math.abs(p.x)<.82 && Math.abs(p.y)<.82 && Math.abs(p.z)<1);
      const height=Math.hypot((head.x-feet.x)*camera.aspect,head.y-feet.y)/2;
      assert.ok(height>.033,"fighter should occupy at least 3.3% of the viewport height");
      assert.ok(camera.position.distanceTo(target)<=26.001);
    }
  } finally {boss.dispose();shown.dispose();}
});

// What a player's screen tells the rules about its camera.
const seenBy = (camera, look, yaw) => ({ ...rules.idle(), view: rules.viewFrom({ eye: camera.position.toArray(), look: look.toArray(),
  fov: camera.getEffectiveFOV(), aspect: camera.aspect, yaw }, rules.Position.at(rules.fighterAt(0))) });

test("a boss enters just outside the view when a sprint opens up the ground ahead", async () => {
  const {bossEntrance}=await rules.load("/src/rules/entrance.ts");
  const player=new Vector3(480,0,-260), entry=new Vector3(), radius=7.2;
  newGame();
  rules.Position.at(rules.fighterAt(0)).copy(player);
  for(const aspect of [390/678,844/390,16/9]){
    const camera=new PerspectiveCamera(46,aspect,.12,200);
    camera.zoom=Math.max(1,aspect)*.84;camera.updateProjectionMatrix();
    for(const yaw of [0,1.63,-2.1]){
      const behind=new Vector3(Math.sin(yaw),0,Math.cos(yaw));
      camera.position.copy(player).addScaledVector(behind,11).y=12;
      const look=player.clone().addScaledVector(behind,-4);
      camera.lookAt(look);camera.updateMatrixWorld();
      const frustum=new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
      rules.setInputs([seenBy(camera,look,yaw)]);
      const facing=bossEntrance(entry,radius,12,false);
      assert.ok(!frustum.intersectsSphere(new Sphere(entry,radius)));
      assert.ok(entry.distanceTo(player)<=30);
      const toPlayer=player.clone().sub(entry).normalize();
      assert.ok(toPlayer.dot(new Vector3(-Math.sin(facing),0,-Math.cos(facing)))>.999);
    }
  }
});

test("a Chimera prefers an unobstructed walk-in while staying offscreen",async t=>{
  const {bossEntrance}=await rules.load("/src/rules/entrance.ts");
  const camera=new PerspectiveCamera(46,390/844,.12,200);
  camera.position.set(0,12.5,8.4);
  const look=new Vector3(0,.5,-1.1);
  camera.lookAt(look);
  camera.updateMatrixWorld();
  const frustum=new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  const entry=new Vector3(),tree={x:-3.65,z:-1.35,scale:.88};
  newGame();
  rules.Position.at(rules.fighterAt(0)).set(0,0,0);
  rules.setInputs([seenBy(camera,look,0)]);
  const wood=t.mock.method(rules.wood,"standing",()=>[tree]);
  // Dice decide which flank it looks at first. The open lane wins either way.
  for(let seed=0;seed<8;seed++){
    rules.giveLuck(rules.arena,seed,0);
    bossEntrance(entry,7.2,rules.chimeraEntryDistance);
    assert.ok(entry.x>=0 && entry.length()>=rules.chimeraEntryDistance-.001);
    assert.ok(!frustum.intersectsSphere(new Sphere(entry,7.2)));
  }
  assert.ok(wood.mock.callCount());
});

for(const hz of [24,60])test("the Chimera walks, watches, roars once and only then attacks at "+hz+" Hz",()=>{
  const cues=[],steps=[],roars=[];
  const boss=beast({
    chimeraPaw:(p,kind)=>steps.push(kind),
    chimeraAttack:(name,stage)=>cues.push([name,stage]),
    chimeraRoar(point,skin){
      const joint=boss.bones.joints[skin];
      assert.equal(joint,boss.heads[0]);
      assert.ok(point.distanceTo(joint.getWorldPosition(new Vector3()))<1e-6);
      roars.push(boss.entrance.still);
    },
  },{entrance:true});
  const player=new Vector3(0,0,-rules.chimeraEntryDistance);
  let stop, muzzleHeight, lifted=false, opened=false, firstHit;
  try {
    for(let tick=0;tick<12*hz;tick++){
      const hit=boss.update(1/hz,player);
      if(hit){firstHit=hit;break;}
      if(!boss.entrance)continue;
      assert.equal(cues.length,0);
      assert.equal(boss.state,"stalk");
      assert.ok(boss.movingSpeed<2.3);
      if(!boss.entrance.still)continue;
      stop??=boss.at.clone();
      assert.ok(stop.distanceTo(player)>10 && stop.distanceTo(player)<11);
      assert.ok(stop.equals(boss.at));
      if(boss.entrance.still<.6)continue;
      const head=boss.heads[0].getWorldPosition(new Vector3());
      muzzleHeight??=head.y;
      if(roars.length) {
        lifted ||= head.y>muzzleHeight+.45;
        opened ||= boss.jaws[0].rotation.x<-.65;
      }
    }
    assert.ok(steps.length>=4 && stop && lifted && opened);
    assert.equal(roars.length,1);
    assert.ok(roars[0]>1 && roars[0]<1.4);
    assert.deepEqual(cues.slice(0,2),[["charge","windup"],["charge","release"]]);
    assert.ok(firstHit);
  } finally {boss.dispose();}
});

test("striking during the Chimera's stare interrupts it without restarting the entrance",()=>{
  let roars=0;
  const boss=beast({chimeraRoar:()=>roars++},{entrance:true}), player=new Vector3(0,0,-10);
  try{
    for(let i=0;i<45;i++){
      player.x+=.07;
      boss.update(1/60,player);
    }
    assert.ok(boss.entrance.still>.7 && boss.necks[0].rotation.y<-.18);
    assert.equal(boss.at.length(),0);
    cut(boss, boss.heads[0]);
    assert.equal(boss.entrance,undefined);
    for(let i=0;i<120;i++)boss.update(1/60,player);
    assert.equal(roars,0);
    assert.equal(boss.state,"wind");
  }finally{boss.dispose();}
});

function duel(range, seconds) {
  const boss = beast();
  const player = new Vector3(0, 0, -range);
  const radial = new Vector3(), impulse = new Vector3();
  const hits = [], bounds = [];
  const dt = 1 / 45;
  let previousLeap;
  try {
    for (let frame = 0; frame < seconds / dt; frame++) {
      // Hold ground and swing. Keep the displacement from each real contact,
      // since that displacement used to set up the next retreat and charge.
      player.addScaledVector(impulse, -Math.expm1(-5 * dt) / 5);
      impulse.multiplyScalar(Math.exp(-5 * dt));
      radial.subVectors(player, boss.at).normalize();
      const beat = (frame * dt) % 1.4;
      const posture = beat < .57 ? "windup" : beat < .77 ? "cut" : beat < .99 ? "recovery" : "idle";
      const hit = boss.update(dt, player, posture, Math.atan2(radial.x, radial.z));
      const leap = boss.leap;
      if (leap && leap !== previousLeap) {
        bounds.push({ kind: leap.kind, sideways: leap.direction.x * radial.z - leap.direction.z * radial.x });
      }
      previousLeap = leap;
      if (hit) {
        const head = boss.attackHead;
        hits.push(head === 0 ? boss.lionMove : head === 1 ? "charge" : "serpent");
        impulse.set(hit.direction.x, 0, hit.direction.y)
          .multiplyScalar(5 * hit.impact.knockback);
      }
    }
    return { hits, bounds };
  } finally { boss.dispose(); }
}

test("a swordsman holding ground gets lion contacts and lateral bounds in both directions", () => {
  const { hits, bounds } = duel(4.2, 48);
  assert.ok(hits.includes("bite"), hits.join(", "));
  assert.ok(hits.includes("swipe") || hits.includes("sweep"), hits.join(", "));
  const lateral = bounds.filter(b => b.kind === "sidestep");
  assert.ok(lateral.some(b => b.sideways < -.65));
  assert.ok(lateral.some(b => b.sideways > .65));
});

test("the lion's upper and lower canines occupy separate volumes and occlude on the bite", () => {
  const boss = beast();
  try {
    const skull = boss.heads[0], mandible = boss.jaws[0];
    function canine({skin}, upper) {
      const {finish} = skin.geometry.attributes;
      const bounds = new Box3();
      const tip = new Vector3();
      for (let i = 0; i < skin.count; i++) {
        const point = skin.point(i, new Vector3());
        if (finish.getX(i) !== -8 || finish.getY(i) >= .20 || point.x < 0) continue;
        if (bounds.isEmpty() || (upper ? point.y < tip.y : point.y > tip.y)) tip.copy(point);
        bounds.expandByPoint(point);
      }
      const size = bounds.getSize(new Vector3());
      assert.ok(size.x > .02 && size.y > .07 && size.z > .035, "a canine has depth around a long crown");
      return tip;
    }
    const upper = canine(skull,true), lower = canine(mandible,false);
    const lowerInSkull = () => skull.worldToLocal(mandible.localToWorld(lower.clone()));
    boss.attackHead = 0;
    boss.lionMove = "bite";
    boss.state = "wind";
    boss.pose(1/60,0,1,0);
    const open = lowerInSkull();
    boss.state = "rush";
    boss.pose(1/60,0,0,.69);
    const shut = lowerInSkull();
    assert.ok(open.y < upper.y-.11 && shut.y > upper.y, "the fangs pass each other during the snap");
    assert.ok(Math.abs(shut.x-upper.x) > .014, "the lower fang passes inside the upper fang");
  } finally { boss.dispose(); }
});

test("the ram can open at range and the lion fights after the gap closes", () => {
  const { hits } = duel(10, 32);
  assert.equal(hits[0], "charge");
  assert.ok(hits.slice(1).some(hit => ["swipe", "sweep", "bite"].includes(hit)), hits.join(", "));
});

test("every chimera contact carries its stagger tier and a world-space attack direction", async () => {
  const { bossStagger, heavyAttacks } = await rules.load("/src/heavyAttack.ts");
  const { Figure } = await rules.load("/src/figures.ts");
  const { PlayerKnockdown } = open;
  for (const [move, side, range, expected] of [
    ["charge", 0, 10, heavyAttacks.charge], ["bite", 0, 6.3, heavyAttacks.pounce],
    ["swipe", 0, 1.55, bossStagger], ["sweep", 1.7, 3, bossStagger], ["serpent", 0, -3, bossStagger],
  ]) {
    const cues = [];
    const boss = beast({ chimeraAttack(attack, stage, point) {
      const head = boss.heads[boss.attackHead].getWorldPosition(new Vector3());
      assert.ok(head.distanceTo(point)<1e-5);
      cues.push([attack, stage]);
    } });
    const player = new Vector3(side, 0, -range);
    try {
      // Rotate the entire encounter to catch impulses accidentally expressed in local space.
      boss.stand(0, 0, 0, .81);
      player.applyAxisAngle(new Vector3(0, 1, 0), boss.yaw);
      boss.timer = .8;
      if (move === "serpent") for (const head of [0, 1]) behead(head);
      let contact;
      for (let tick = 0; !contact && tick < 300; tick++) contact = boss.update(1/60, player);
      assert.ok(contact, move);
      assert.equal(boss.attackHead === 0 ? boss.lionMove : boss.attackHead === 1 ? "charge" : "serpent", move);
      const cue = move === "serpent" ? "fang" : move;
      assert.deepEqual(cues, [[cue, "windup"], [cue, "release"]]);
      const { knockback, recovery, launch } = expected;
      assert.deepEqual(contact.impact, { knockback, recovery, launch }, move);
      assert.ok(Math.abs(contact.direction.length() - 1) < 1e-5, move);
      if (!expected.launch) continue;
      const forward = new Vector2(-Math.sin(boss.yaw), -Math.cos(boss.yaw));
      assert.ok(contact.direction.dot(forward) > .97, move);
      for (const hz of [30, 60, 120]) {
        const hero = new Figure(false);
        try {
          hero.root.position.copy(player);
          hero.root.rotation.y = boss.yaw + Math.PI;
          const fall = new PlayerKnockdown(hero, contact.direction, contact.impact.launch, new Vector2(), 0,
            contact.impact.recovery, 1);
          let apex = 0, lowestHead = Infinity, landed = 0, rising = 0, finished = 0;
          const head = hero.root.getObjectByName("head"), sample = new Vector3();
          for (let frame = 1; frame <= 5 * hz; frame++) {
            const t = frame / hz, done = fall.update(1 / hz, t);
            apex = Math.max(apex, hero.root.position.y);
            lowestHead = Math.min(lowestHead, head.getWorldPosition(sample).y);
            if (!landed && fall.landed) landed = t;
            if (!rising && fall.gettingUp) rising = t;
            if (done) { finished = t; break; }
          }
          const travel = new Vector2(hero.root.position.x - player.x, hero.root.position.z - player.z);
          assert.ok(apex > .5 && travel.dot(forward) > 4, move);
          assert.ok(landed > .4 && rising - landed >= .38 && lowestHead < .45, move);
          assert.ok(finished - rising >= expected.recovery - 1/hz, move);
          assert.ok(hero.root.position.y === 0 && head.getWorldPosition(sample).y > 1.45, move);
        } finally { hero.dispose(); }
      }
    } finally { boss.dispose(); }
  }
});

// Take a head out of the fight without a blow.
const behead = head => rules.Health.remove(rules.headAt(head));

// A cut across the middle of whatever hangs from this joint. A head that is
// gone belongs to the body.
function cut(boss, joint, damage = 1, newSwing = true, source = "sword") {
  const point = joint.getWorldPosition(new Vector3()), head = headAtJoint[joint.index];
  const triangle = new Triangle(point, point.clone().add(new Vector3(.12, 0, 0)), point.clone().add(new Vector3(0, .12, .03)));
  const blow = { point, plane: new Plane(new Vector3(0, 1, 0), -point.y), travel: new Vector3(0, 0, 1), speed: 14 };
  const who = head >= 0 && rules.hasHead(head) ? rules.headAt(head) : rules.chimera;
  boss.wound({ who, joint: joint.index }, damage, blow, triangle, triangle, newSwing, source);
}

test("later Chimeras reuse the uploaded skin and start with their own intact rig", () => {
  const first = new Chimera();
  const boss = beast({ chimeraWound: (_by, { skin, cut, blow, damage }) => first.slash(skin, cut, blow, damage) });
  dress(first, boss);
  const surfaces = first.bones.map(({node}) => node.children[0]);
  const disposed = [];
  const observe = event => disposed.push(event.target);
  for (const mesh of surfaces) mesh.geometry.addEventListener("dispose", observe);
  try {
    cut(boss, boss.heads[0], boss.headHp[0]);
    assert.equal(boss.headHp[0], 0);
    assert.ok(first.meshAt(boss.heads[0].index).material.defines.ENEMY_WOUNDS);
    rules.listen(undefined);
    rules.raiseChimera(new Vector3(), 0);
    const second = new Chimera();
    dress(second, boss);
    try {
      for (const [i, {node}] of second.bones.entries()) {
        assert.equal(node.children[0].geometry, surfaces[i].geometry);
        assert.notEqual(node.children[0].material, surfaces[i].material);
      }
      assert.equal(rules.chimeraHealth(), rules.chimeraMaximum());
      assert.equal(second.meshAt(boss.heads[0].index).material.defines.ENEMY_WOUNDS, undefined);
      assert.notEqual(second.splays[0], first.splays[0]);
      assert.notEqual(second.mane.offsets[0], first.mane.offsets[0]);
    } finally { second.dispose(); }
  } finally {
    boss.dispose();
    first.dispose();
    for (const mesh of surfaces) mesh.geometry.removeEventListener("dispose", observe);
  }
  assert.equal(disposed.length, 0, "retiring either rig must leave the GPU buffers resident");
});

test("the ram tracks across a stationary shoulder, keeps its poll seated and yields to a landing", async () => {
  const { ramJoint, ramHeadCenter, ramLip } = await rules.load("/src/chimeraRam.ts");
  for (const hz of [30,120]) {
    const boss = beast();
    try {
      assert.equal(rules.chimeraVitality,44.8);
      assert.deepEqual(boss.headHp,[15.4,18.2,11.2]);
      const neck=boss.necks[1], skull=boss.heads[1];
      const at=new Vector3(-5,0,-4), socket=ramJoint.clone().sub(ramHeadCenter);
      const pose=()=>{
        wait(1/hz);
        boss.pose(1/hz,0,0,0,at);
        assert.ok(neck.localToWorld(ramJoint.clone()).distanceTo(skull.localToWorld(socket.clone()))<1e-6);
      };
      for(let i=0;i<hz;i++)pose();
      const from=skull.localToWorld(ramLip.clone()), yaw=neck.rotation.y;
      at.x=5;
      for(let i=0;i<hz;i++)pose();
      assert.ok(skull.localToWorld(ramLip.clone()).x-from.x>1.1);
      assert.ok(yaw-neck.rotation.y>.5);

      // The target and shoulder translate together, so only inertia changes this pose.
      const before=neck.rotation.x;
      for(let i=0;i<Math.round(hz*.12);i++) {
        rules.Position.y[rules.chimera]-=4/hz;
        at.y-=4/hz;
        pose();
      }
      const falling=neck.rotation.x;
      for(let i=0;i<Math.round(hz*.14);i++)pose();
      assert.ok(falling>before+.025 && neck.rotation.x<falling-.035);
      cut(boss, boss.heads[1],18.2);
      assert.ok(rules.hangs(1) && !boss.dead);
      assert.equal(boss.headHp[1],0);
    } finally { boss.dispose(); }
  }
});

test("left and right bounds keep their landing and paw contacts when the target reverses", () => {
  for (const hz of [30, 60, 120]) for (const side of [-1, 1]) {
    const contacts = [];
    const boss = beast({ chimeraPaw: (_p, kind) => contacts.push(kind) });
    const target = new Vector3(0, 0, -5.1);
    try {
      let leap, crossing, landed = false;
      for (let i = 0; i < 3 * hz; i++) {
        target.x += (leap ? -side : side) * 3.6 / hz;
        assert.equal(boss.update(1 / hz, target), undefined);
        if (!leap && boss.leap) {
          leap = boss.leap;
          crossing = leap.direction.x * side;
          assert.equal(leap.kind, "sidestep");
          assert.ok(boss.at.distanceTo(leap.start) < .01);
        } else if (leap && !boss.leap) {
          assert.ok(boss.at.distanceTo(leap.end) < .001);
          landed = true;
          break;
        }
      }
      assert.ok(landed && crossing < -.7);
      assert.equal(contacts.filter(k => k === "push").length, 2);
      assert.equal(contacts.filter(k => k === "land").length, 2);
    } finally { boss.dispose(); }
  }
});

test("repeated blows still force a retreat, and losing the lion changes the available follow-up", () => {
  for (const disableLion of [false, true]) {
    const boss = beast(), player = new Vector3(0, 0, -3.7);
    try {
      boss.update(1 / 60, player);
      if (disableLion) cut(boss, boss.heads[0], boss.headHp[0]);
      cut(boss, boss.body);
      cut(boss, boss.body);
      let leap, follow;
      for (let i = 0; i < 600; i++) {
        boss.update(1 / 60, player);
        if (boss.leap) leap = boss.leap;
        if (leap && boss.state === "rush") { follow = boss.attackHead; break; }
      }
      assert.equal(leap?.kind, "retreat");
      assert.ok(leap.end.distanceTo(player) > (disableLion ? 7.5 : 5));
      assert.equal(follow, disableLion ? 1 : 0);
    } finally { boss.dispose(); }
  }
});

const attackTargets = [
  ["swipe", 0, -1.55], ["sweep", 1.7, -3], ["bite", 0, -6.3],
  ["charge", 0, -10], ["fang", 0, 3],
];

test("a Chimera with a dead serpent bounds away from rear pressure and lands facing its attacker",()=>{
  for(const hz of [30,120]) for(const ramOnly of [false,true]){
    const boss=beast(), player=new Vector3(.4,0,3.3);
    try {
      boss.update(1/hz,player);
      if(ramOnly)cut(boss, boss.heads[0],boss.headHp[0]);
      cut(boss, boss.heads[2],boss.headHp[2]);
      let bound, landed=false, counter;
      for(let i=0;i<6*hz;i++){
        // Strike repeatedly while the rump remains in reach, including the gather.
        if(!landed && i%Math.round(hz*.18)===0 && boss.at.distanceTo(player)<4.3)
          cut(boss, boss.body,.15);
        boss.update(1/hz,player,"cut");
        if(boss.leap) {
          bound??=boss.leap;
          assert.equal(boss.leap,bound);
          assert.equal(bound.kind,"turnaround");
        } else if(bound && !landed){
          landed=true;
          assert.ok(boss.at.distanceTo(bound.end)<.02);
          assert.ok(bound.end.distanceTo(player)>bound.start.distanceTo(player)+1.7);
          const yaw=boss.yaw, toPlayer=player.clone().sub(boss.at).normalize();
          assert.ok(new Vector3(-Math.sin(yaw),0,-Math.cos(yaw)).dot(toPlayer)>.95);
        }
        if(landed && boss.state==="rush"){counter=boss.attackHead;break;}
      }
      assert.ok(landed);
      assert.equal(counter,ramOnly?1:0);
    } finally {boss.dispose();}
  }
});

test("sword hits recoil and wound the Chimera while each attack winds up and strikes", () => {
  for (const [move, x, z] of attackTargets) {
    const cues = [], boss = beast({ chimeraAttack: (name, stage) => cues.push([name, stage]) });
    const player = new Vector3(x, 0, z), phases = [];
    try {
      boss.timer = .8;
      let playerHit;
      for (let i = 0; i < 220 && !playerHit; i++) {
        playerHit = boss.update(1/60, player);
        const phase = boss.state;
        if ((phase !== "wind" && phase !== "rush") || phases.includes(phase)) continue;
        phases.push(phase);
        const hp = boss.hp, age = boss.timer, head = boss.attackHead;
        const paw = boss.legs.find(l => !l.rear && Math.sign(l.hip.position.x) === boss.lead).paw;
        cut(boss, paw, 3);
        assert.ok(boss.flinches.includes(paw));
        const headHp = boss.headHp[head];
        cut(boss, boss.heads[head], 1, false);
        assert.equal(boss.headHp[head], headHp - 1);
        assert.equal(boss.hp, hp - 3);
        assert.equal(boss.state, phase);
        assert.equal(boss.timer, age);
        assert.equal(boss.stagger, 0);
        assert.equal(boss.landingStagger, 0);
      }
      assert.deepEqual(phases, ["wind", "rush"], move);
      assert.deepEqual(cues, [[move, "windup"], [move, "release"]]);
      assert.ok(playerHit, move);
    } finally { boss.dispose(); }
  }
});

test("a jump slam interrupts a tell or released attack, even during the lion's pounce", () => {
  for (const [move, x, z] of attackTargets) for (const phase of ["wind", "rush"]) {
    const boss = beast(), player = new Vector3(x, 0, z);
    try {
      boss.timer = .8;
      for (let i = 0; i < 220 && boss.state !== phase; i++) boss.update(1/60, player);
      assert.equal(boss.state, phase);
      cut(boss, boss.body, 1, true, "slam");
      if (move === "bite" && phase === "rush") {
        assert.ok(boss.landingStagger > 0);
        cut(boss, boss.body);
        for (let i = 0; i < 120 && boss.state === "rush"; i++)
          assert.equal(boss.update(1/60, player), undefined);
        assert.equal(boss.state, "rest");
      } else assert.equal(boss.state, "stalk", move);
      assert.ok(boss.stagger > 0, move);
    } finally { boss.dispose(); }
  }
});

test("a sword cut can disable the attacking head while losing another head leaves its attack live", () => {
  const boss = beast(), player = new Vector3(0, 0, -1.55);
  try {
    boss.timer = .8;
    boss.update(1/60, player);
    assert.equal(boss.state, "wind");
    assert.equal(boss.attackHead, 0);
    cut(boss, boss.heads[1], boss.headHp[1]);
    assert.equal(boss.state, "wind");
    cut(boss, boss.heads[0], boss.headHp[0]);
    assert.equal(boss.state, "stalk");
    assert.ok(!boss.dead && boss.stagger > 0);
  } finally { boss.dispose(); }
});

function firstLionAttack(range, side, move, motion, hz) {
  const boss = beast(), player = new Vector3(side, 0, -range);
  const dt = 1 / hz, hits = [];
  let yawAtTakeoff, committed = false;
  try {
    boss.timer = .8;
    for (let frame = 0; frame < hz * 4; frame++) {
      if (committed) motion(player, dt, boss.state);
      const hit = boss.update(dt, player);
      if (boss.state === "wind") {
        assert.equal(boss.attackHead, 0);
        assert.equal(boss.lionMove, move);
        committed = true;
      }
      if (boss.state === "rush") {
        yawAtTakeoff ??= boss.yaw;
        assert.equal(boss.yaw, yawAtTakeoff, "changed lane after release");
      }
      if (hit) {
        assert.equal(boss.state, "rush");
        hits.push(hit.damage);
      }
      if (committed && boss.state === "rest") break;
    }
    assert.ok(yawAtTakeoff !== undefined, "attack never released");
    return hits;
  } finally { boss.dispose(); }
}

test("a severed head swings from the shoulder and settles, while the beast fights on", () => {
  const prey = new Vector3(0, 0, -5), place = new Vector3();
  for (const i of [0, 1]) {
    const boss = beast(), skull = boss.heads[i], height = () => skull.getWorldPosition(place).y;
    try {
      for (let t = 0; t < 30; t++) boss.update(1/60, prey);
      const held = height();
      cut(boss, skull, boss.headHp[i]);
      assert.equal(boss.headHp[i], 0);
      let travelled = 0, last = skull.getWorldPosition(new Vector3());
      for (let t = 0; t < 180; t++) {
        boss.update(1/60, prey);
        for (const joint of boss.bones.joints) assert.ok(joint.matrixWorld.elements.every(Number.isFinite), `head ${i}, joint ${joint.index}, tick ${t}`);
        travelled += last.distanceTo(skull.getWorldPosition(place));
        last.copy(place);
      }
      assert.ok(height() < held - .3, `head ${i} hangs at ${height()}, and was held at ${held}`);
      assert.ok(travelled > .5 && travelled < 60, `head ${i} travelled ${travelled}`);
      assert.ok(!boss.dead);
    } finally { boss.dispose(); }
  }
});

test("the lion places its short swipe under its chest and leads walking targets with either paw and its jaws", () => {
  const hold = () => {};
  assert.deepEqual(firstLionAttack(1.55, 0, "swipe", hold, 60), [21]);
  for (const hz of [30, 60, 120]) for (const side of [-1, 1]) {
    const walk = (p, dt) => { p.x += side * 1.45 * dt; };
    assert.deepEqual(firstLionAttack(4.25, side * .6, "swipe", walk, hz), [21]);
    assert.deepEqual(firstLionAttack(3, side * 1.7, "sweep", walk, hz), [26]);
    assert.deepEqual(firstLionAttack(6.3, side * 1.3, "bite", walk, hz), [21]);
  }
});

test("pounces adapt to approach and retreat, and a late sidestep can clear all three releases", () => {
  for (const speed of [-1.5, 1.2]) {
    assert.deepEqual(firstLionAttack(6.3, 0, "bite", (p, dt) => { p.z += speed * dt; }, 60), [21]);
  }
  const dodge = (p, dt, state) => { if (state === "rush") p.x += 8 * dt; };
  for (const [range, side, move] of [[4.25, 0, "swipe"], [3, 1.7, "sweep"], [6.3, 0, "bite"]]) {
    assert.deepEqual(firstLionAttack(range, side, move, dodge, 60), []);
  }
});

test("contacts between frames require a live attack and overlap with the player's capsule", async () => {
  const { lionContact, resetClaw, advanceClaw } = await rules.load("/src/chimeraSweep.ts");
  const LionContact = open.oneRow(lionContact, undefined, { methods: { reset: resetClaw, advance: advanceClaw } });
  const contact = new LionContact(), player = new Vector3();
  const jaw = new Vector3(0, 1.25, 0), other = new Vector3(0, 3, -4);
  function cross(from, to, height) {
    contact.reset();
    player.set(-1.2, height, 0);
    assert.equal(contact.advance("bite", jaw, other, player, from), false);
    player.x = 1.2;
    return contact.advance("bite", jaw, other, player, to);
  }
  assert.equal(cross(.55, .60, 0), true);
  assert.equal(cross(.30, .44, 0), false, "crossed before the jaws closed");
  assert.equal(cross(.83, .98, 0), false, "crossed during recovery");
  assert.equal(cross(.55, .60, 2), false, "cleared the upper jaw");
});

test("the full serpent shares one head pool, including neck seams and follow-through hits", () => {
  const boss = beast();
  const serpent = 2;
  function sweep(joint, x, z) {
    const at = (dx, dy) => joint.localToWorld(new Vector3(x + dx, dy, z));
    const a = new Triangle(at(-.045, -.036), at(.045, -.036), at(.045, .036));
    const b = new Triangle(a.a, a.c, at(-.045, .036));
    const contacts = (bodyHit, heads) => boss.contacts(a, b, bodyHit, heads);
    return { a, b, contacts };
  }
  try {
    boss.update(1 / 60, new Vector3(2, 0, 3));
    const hp = boss.hp, heads = [...boss.headHp];
    const headsHit = new Set();
    for (const [i, part] of boss.tail.entries()) {
      const radius = .185 - i * .006;
      for (const z of [0, -.153]) {
        const { a, b, contacts } = sweep(part, .85 * radius, z);
        const hits = contacts(false, new Set());
        const serpents = hits.filter(h => h.head === serpent);
        assert.equal(serpents.length, 1, `link ${i} at z=${z}`);
        const hit = serpents[0];
        const blow = { point: hit.point, plane: a.getPlane(new Plane()), travel: new Vector3(1, 0, 0), speed: 15 };
        if (!headsHit.has(serpent)) {
          boss.wound(hit, 2, blow, a, b, true);
          headsHit.add(serpent);
        }
        assert.equal(contacts(true, headsHit).some(h => h.head === serpent), false);
        assert.equal(contacts(true, new Set()).some(h => h.head === serpent), true, "a prior torso hit swallowed a neck contact");
      }
    }
    assert.equal(boss.hp, hp - 2);
    assert.deepEqual(boss.headHp, [heads[0], heads[1], heads[2] - 2]);
    const { a, b, contacts } = sweep(boss.tail[4], 0, 0);
    const hit = contacts(false, new Set()).find(h => h.head === serpent);
    const blow = { point: hit.point, plane: a.getPlane(new Plane()), travel: new Vector3(0, -1, 0), speed: 25 };
    const damage = boss.headHp[serpent];
    assert.equal(boss.wound(hit, damage, blow, a, b, true), serpent);
    assert.deepEqual(boss.headHp, [heads[0], heads[1], 0]);
    assert.equal(boss.hp, hp - heads[2]);
    assert.equal(boss.dead, false);
    assert.ok(contacts(false, new Set()).some(h => h.head === undefined), "a limp tail still belongs to the body");
    assert.ok(contacts(false, new Set()).every(h => h.head !== serpent));
  } finally { boss.dispose(); }
});

test("a physical bend travels both ways from the cut and settles with its root planted", async () => {
  const { SerpentSpine, serpentSpine } = await rules.load("/src/chimeraDynamics.ts"), Chain = open.oneRow(serpentSpine);
  for (const hz of [30, 60, 120]) for (const sign of [-1, 1]) {
    const spine = new SerpentSpine(.6, columnsOf(new Chain()), 0);
    spine.goals.forEach((p, i) => p.set(i * .6, 2, 0));
    spine.reset();
    spine.strike(5, new Vector3(3.54, 2, 0), new Vector3(0, 0, sign), .85);
    const arrival = spine.points.map(() => Infinity);
    let peak = 0;
    for (let frame = 1; frame <= hz * 2; frame++) {
      spine.advance(1 / hz, 48, 5.4, 0);
      for (let i = 1; i < spine.points.length; i++) {
        const displacement = spine.points[i].z * sign;
        if (displacement > .05) arrival[i] = Math.min(arrival[i], frame / hz);
        peak = Math.max(peak, displacement);
        assert.ok(Math.abs(spine.points[i].distanceTo(spine.points[i - 1]) - .6) < .012);
      }
    }
    assert.ok(peak > .20 && peak < .85, `peak displacement ${peak}`);
    for (const i of [2, 10]) {
      assert.ok(arrival[6] < .08 && arrival[i] - arrival[6] > .10 && arrival[i] < .36,
        `at ${hz}Hz, center reached ${arrival[6]} and joint ${i} reached ${arrival[i]}`);
    }
    assert.deepEqual(spine.points[0].toArray(), [0, 2, 0]);
    assert.ok(spine.points.every((p, i) => p.distanceTo(spine.goals[i]) < .02));
  }
});

test("a lethal Chimera cut reveals a three-headed skeleton in the fallen pose before it blows away", () => {
  for (const target of ["tail", "torso", "jaw", "leg", "ram"]) {
    const scene = new Scene(), shown = new Chimera();
    scene.add(shown.root);
    let corpse;
    const actor = beast({
      chimeraWound: (_by, { skin, cut, blow, damage }) => shown.slash(skin, cut, blow, damage),
      // The skeleton still stands in its last pose while this is heard.
      chimeraFell(_by, struck, skin, velocity) {
        dress(shown, actor);
        corpse = shown.createCorpse(scene, { ...struck, sweep: [a, b] }, velocity, shown.meshAt(skin));
      },
    });
    actor.stand(23, 0, -6);
    actor.update(1 / 60, new Vector3(25, 0, -4));
    const joint = target === "tail" ? actor.tail[5] : target === "jaw" ? actor.jaws[0] :
      target === "leg" ? actor.legs[2].hip : target === "ram" ? actor.heads[1] : actor.body;
    const { geometry, offset, box } = joint.skin;
    const at = (x, y, z) => joint.localToWorld(new Vector3(x, y, z).add(offset));
    const point = joint.localToWorld(box.getCenter(new Vector3()));
    const normal = new Vector3(0, 0, 1).transformDirection(joint.matrixWorld);
    const a = new Triangle(at(-.30, -.28, 0), at(.30, -.28, 0), at(.30, .28, 0));
    const b = new Triangle(a.a, a.c, at(-.30, .28, 0));
    const blow = { point, plane: new Plane().setFromNormalAndCoplanarPoint(normal, point), sweep:[a,b],
      travel:new Vector3(1, -.16, 0).normalize(), speed:24, edgeSide:1, edgeFraction:.7 };
    actor.wound({ who: rules.chimera, joint: joint.index }, actor.hp, blow, a, b, true);
    assert.ok(actor.dead);
    // The blade's follow-through has already ended.
    rules.stepChimera(1 / 60);
    try {
      assert.ok(corpse.caps.length > 0, target);
      assert.ok(corpse.blood.outlets.length >= 2);
      const halves = corpse.fragments.filter(f => f.side && f.node.children[0].geometry === geometry);
      assert.equal(halves.length, 2, target);
      const first = halves.map(f => f.start.p.clone());
      for (let i=0; i<240; i++) assert.ok(corpse.update(1/60));
      assert.ok(halves.some((f,i) => f.start.p.distanceTo(first[i])>.2), target);
      assert.ok(corpse.points.every(p=>p.p.y>=0 && Number.isFinite(p.p.lengthSq())));
      assert.equal(corpse.remains.parent, scene);
      corpse.update(.1);
      assert.equal(corpse.caster, undefined);
      assert.equal(corpse.blood.outlets.length, 0);
      const bones = corpse.remains.getObjectByName("Settled bones");
      const dust = corpse.remains.getObjectByName("Bone dust");
      assert.equal(bones.geometry, dust.geometry);
      assert.ok(!bones.visible && !dust.visible);
      const rest = bones.geometry.getAttribute("rest");
      const settled = rest.array.slice();
      assert.ok(settled.every(Number.isFinite));
      const centers = Array.from({length:rest.count}, (_,i)=>new Vector3().fromBufferAttribute(rest,i));
      for (const part of ["lion", "ram", "serpent", "barrel", "paw", "tail"]) {
        const pieces = corpse.fragments.filter(f=>f.skeleton===part);
        assert.ok(pieces.length, part);
        for (const f of pieces) {
          const pivot = f.node.getWorldPosition(new Vector3());
          const clearance = f.skeleton==="tail" ? .18 : .6;
          assert.ok(centers.some(c=>c.distanceTo(pivot)<clearance), target+" cut detached "+part);
        }
      }
      corpse.update(1.45);
      assert.ok(bones.visible && !dust.visible);
      for (const f of halves) {
        const surface = f.node.children[0];
        surface.onBeforeRender();
        assert.ok(surface.material.uniforms.decay.value>0 && surface.material.uniforms.decay.value<1);
        surface.onAfterRender();
        assert.equal(surface.material.uniforms.decay.value, 0);
      }
      corpse.update(1.4);
      assert.ok(corpse.fragments.every(f=>!f.node.visible));
      assert.ok(corpse.organs.every(o=>!o.mesh.visible));
      corpse.update(1.5);
      assert.ok(bones.visible && dust.visible);
      corpse.update(2.5);
      assert.ok(!bones.visible && dust.visible);
      assert.deepEqual(rest.array, settled);
      assert.equal(corpse.remains.position.y, 0);
      assert.equal(corpse.update(1.2), false);
    } finally { corpse.dispose(); actor.dispose(); }
    assert.equal(scene.children.length, 0);
  }
});

test("ordinary enemy remains still use the finite sword sweep and release their scene objects", async () => {
  const {Figure, DeathFX} = await rules.load("/src/figures.ts");
  const scene = new Scene(), wolf = new Figure(true, 3);
  scene.add(wolf.root);
  wolf.root.updateWorldMatrix(true, true);
  const mesh = wolf.head.node.children[0], {drawnShape} = await rules.load("/src/folkSplats.ts");
  const center = mesh.geometry.boundingBox.getCenter(new Vector3());
  const at = (x,y) => mesh.localToWorld(center.clone().add(new Vector3(x,y,0)));
  const a = new Triangle(at(-.85,-.85), at(.85,-.85), at(.85,.85));
  const b = new Triangle(a.a,a.c,at(-.85,.85));
  const point = mesh.localToWorld(center),plane = a.getPlane(new Plane());
  const corpse = new DeathFX(wolf, scene, {point,plane,sweep:[a,b],travel:new Vector3(1,0,0),speed:18});
  try {
    assert.equal(corpse.caster, undefined);
    assert.ok(corpse.fragments.some(f=>f.side && f.node.children[0].geometry===drawnShape(mesh)));
    for(let i=0;i<120;i++) assert.ok(corpse.update(1/60));
    assert.ok(corpse.points.every(p=>Number.isFinite(p.p.lengthSq())));
  } finally {corpse.dispose();}
  assert.equal(scene.children.length,0);
});

test("the posed chimera blocks a swept fighter at both flanks and lets a leap clear its body", () => {
  const boss = beast();
  try {
    for (const yaw of [0, .78, Math.PI]) {
      boss.stand(37, 0, -65, yaw);
      const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      const rear = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      for (const side of [-1, 1]) {
        const start = boss.at.clone().addScaledVector(right, 5 * side);
        const motion = right.clone().multiplyScalar(-10 * side).addScaledVector(rear, 1.8);
        const hit = boss.solid.firstImpact(start, motion.x, motion.z);
        assert.ok(hit && hit.fraction > .24 && hit.fraction < .48);
        assert.ok((right.x * hit.normal.x + right.z * hit.normal.y) * side > .65);
        const at = start.clone().addScaledVector(motion, hit.fraction);
        assert.equal(boss.solid.separate(at.clone()), undefined);
        assert.ok(boss.solid.separate(at.clone().addScaledVector(motion, .01)));
        const step = motion.clone().multiplyScalar(.02);
        let crossing;
        for (let i = 0; i < 50 && !crossing; i++) {
          const p = start.clone().addScaledVector(step, i);
          const part = boss.solid.firstImpact(p, step.x, step.z);
          if (part) crossing = p.addScaledVector(step, part.fraction);
        }
        assert.ok(crossing && crossing.distanceTo(at) < .00001);
        start.y = 8;
        assert.equal(boss.solid.firstImpact(start, motion.x, motion.z), undefined);
      }
    }

    // With the torso overhead, a player can pass beneath it. Crouching or
    // landing restores contact at the actual pose, including an initial overlap.
    boss.stand(0, 4, 0);
    const p = new Vector3(-.35, 0, 0);
    assert.equal(boss.solid.separate(p), undefined);
    boss.stand(0, 0, 0);
    const contact = boss.solid.separate(p);
    assert.ok(contact && contact.distance > .5 && Number.isFinite(contact.radius));
    assert.equal(boss.solid.separate(p), undefined);
  } finally { boss.dispose(); }
});

test("each living eye follows the fighter in skull space, and a killed head holds its last gaze", () => {
  const shown = new Chimera(), boss = beast({ chimeraWound: (_by, { skin, cut, blow, damage }) => shown.slash(skin, cut, blow, damage) });
  boss.stand(14,0,-31,1.25);
  const faces = chimeraParts(shown.nodes).heads.map(skinOf);
  const snapshot = i => faces[i].material.uniforms.eyeRotation.value.map(q=>q.toArray());
  const looks = i => faces[i].material.uniforms.eyeRotation.value.map(q=>new Vector3(0,0,1).applyQuaternion(q));
  for(const {geometry} of faces){
    const {finish,radii}=geometry.attributes;
    const globes=Array.from({length:finish.count},(_,i)=>i).filter(i=>finish.getX(i)===-6);
    assert.equal(globes.length,2);
    for(const i of globes)assert.ok(radii.getZ(i)>=radii.getX(i)*.98 && radii.getZ(i)>.055);
  }
  function approach(i, side) {
    const skull = boss.heads[i];
    for(let j=0;j<24;j++) {
      const target=skull.localToWorld(new Vector3(side*3,.15,-2.3));
      target.y-=1.36;
      boss.update(1/60,target);
      dress(shown,boss,1/60,target);
    }
  }
  try {
    for (let head=0;head<3;head++) {
      approach(head,-1);
      assert.ok(looks(head).every(dir=>dir.x<-.11));
      approach(head,1);
      assert.ok(looks(head).every(dir=>dir.x>.11));
    }
    const head=1, joint=boss.heads[head], point=joint.getWorldPosition(new Vector3());
    const tri=new Triangle(point,point.clone().add(new Vector3(.15,0,0)),point.clone().add(new Vector3(0,.18,0)));
    boss.wound({who:rules.headAt(head),joint:joint.index},boss.headHp[head],{point,plane:tri.getPlane(new Plane()),
      travel:new Vector3(1,0,0),speed:12},tri,tri,true);
    const last=snapshot(head), other=snapshot(0);
    approach(0,-1);
    assert.deepEqual(snapshot(head),last);
    assert.equal(faces[head].material.uniforms.eyeLife.value,0);
    assert.notDeepEqual(snapshot(0),other);
  } finally { boss.dispose(); shown.dispose(); }
});

test("the upper legs and torso share one deforming coat through a stride", async () => {
  const boss=beast(), target=new Vector3(-4,0,-8);
  const {lionMounts:bind}=await rules.load("/src/lionSkin.ts");
  try {
    for(let i=0;i<36;i++)boss.update(1/60,target);
    for(const [i,leg] of boss.legs.entries()){
      const point=bind[i].clone().add(new Vector3(Math.sign(bind[i].x)*.05,-.18,.015));
      const legPoint=point.clone().sub(bind[i]);
      const world=(joint,p)=>joint.localToWorld(p.clone().applyMatrix4(boss.bend.pelt.deformation(peltAtJoint[joint.index],p)));
      assert.ok(world(leg.hip,legPoint).distanceTo(world(boss.body,point))<.00001);
    }
    const samples=boss.body.skin.geometry.attributes.center;
    const widthAt=z=>{
      let w=0;
      for(let i=0;i<samples.count;i++)if(Math.abs(samples.getZ(i)-z)<.045)w=Math.max(w,Math.abs(samples.getX(i)));
      return w;
    };
    assert.ok(widthAt(.90)<.72*widthAt(-.64));
  } finally {boss.dispose();}
});

test("the ram's flared neck root follows the same shoulder and rib poses as the lion coat", async () => {
  const {ramShoulder,ramCollarFrame}=await rules.load("/src/chimeraRam.ts");
  const boss=beast(),collar=boss.necks[1],frame=new Matrix4();
  const mesh=collar.skin.geometry.attributes.center,torso=boss.body.skin.geometry.attributes.center;
  const roots=[], local=new Vector3(), point=new Vector3();
  // The first ring is the edge that meets the surrounding pelt.
  for(let i=0;i<62;i+=3){
    const p=local.fromBufferAttribute(mesh,i).clone(),bind=p.clone().add(ramShoulder);
    let gap=Infinity;
    for(let j=0;j<torso.count;j++)gap=Math.min(gap,bind.distanceTo(point.fromBufferAttribute(torso,j)));
    assert.ok(gap<.065,`exposed rim is ${gap} from the torso`);
    roots.push(p);
  }
  try {
    const bounds=new Box3().setFromPoints(roots);
    assert.ok(bounds.max.z-bounds.min.z>1.32 && bounds.max.x-bounds.min.x>.69);
    for(const posture of ["stalk","wind","rush"]){
      boss.state=posture;boss.attackHead=1;
      for(let i=0;i<24;i++){
        boss.timer=.75*rules.profileOf().wind;
        wait(1/60);boss.pose(1/60,0,0,0,new Vector3(4,0,-3));
      }
      rules.placeSkin();
      for(const p of roots){
        const body=p.clone().add(ramShoulder);
        const reference=boss.body.localToWorld(body.clone().applyMatrix4(boss.bend.pelt.deformation(0,body)));
        const actual=collar.localToWorld(p.clone().applyMatrix4(ramCollarFrame(p,boss.bend.collar,frame)));
        assert.ok(reference.distanceTo(actual)<.025,`collar drifted from the ${posture} pose`);
      }
    }
  }finally{boss.dispose();}
});

test("quiet chimera calls rotate between surviving mouths",()=>{
  const calls=[];
  const shown=new Chimera(),boss=beast();
  const onBreath=(head,at,skin)=>{
    const node=shown.meshAt(skin).parent;
    assert.equal(node,chimeraParts(shown.nodes).heads[head]);
    assert.ok(at.distanceTo(node.getWorldPosition(new Vector3()))<1e-6);
    calls.push(head);
  };
  try{
    const target=new Vector3(0,0,-24);
    const breathe=()=>{
      boss.state="stalk";boss.timer=0;shown.breath.wait=0;
      boss.update(1/60,target);dress(shown,boss,1/60,target,onBreath);
    };
    breathe();breathe();breathe();assert.deepEqual(calls,[0,1,2]);
    behead(0);breathe();breathe();assert.deepEqual(calls.slice(3),[1,2]);
    behead(1);behead(2);breathe();assert.equal(calls.length,5);
  }finally{boss.dispose();shown.dispose();}
});
