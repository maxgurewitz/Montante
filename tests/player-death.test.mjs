import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Matrix4, PerspectiveCamera, Scene, Vector2, Vector3 } from "three";
import { createServer } from "vite";

let server, Figure, PlayerKnockdown, DeathScene, heavyAttacks, bossStagger, lethalLaunch;
before(async () => {
  server = await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({Figure} = await server.ssrLoadModule("/src/figures.ts"));
  ({PlayerKnockdown} = await server.ssrLoadModule("/src/playerKnockdown.ts"));
  ({DeathScene} = await server.ssrLoadModule("/src/deathScene.ts"));
  ({heavyAttacks,bossStagger,lethalLaunch} = await server.ssrLoadModule("/src/heavyAttack.ts"));
});
after(async () => { await server?.close(); });

test("lethal hits throw the fighter by tier, release the blade and leave a pool under the final pose", () => {
  const direction = new Vector2(.8,-.6), distances = [], heights = [];
  for (const attack of [undefined,heavyAttacks.horn,bossStagger,heavyAttacks.charge]) {
    const scene = new Scene(), hero = new Figure(false,0);
    hero.root.position.set(17,0,-13);
    scene.add(hero.root);
    const origin = hero.root.position.clone(), blade = hero.bladeTip.parent, hand = blade.parent;
    const grip = blade.position.clone(), camera = new PerspectiveCamera(46,1.2,.12,200);
    const aim = origin.clone().add(new Vector3(1,.55,-2));
    camera.position.copy(origin).add(new Vector3(-4,12,7));
    camera.zoom = 1.18;
    camera.lookAt(aim);
    const rotation = camera.quaternion.clone(), height = camera.position.y;
    const fall = new PlayerKnockdown(hero,direction,lethalLaunch(.9,attack),new Vector2(),0,0,1,true);
    const death = new DeathScene(hero,scene);
    try {
      const film = scene.getObjectByName("player-blood-pool");
      let radius = 0, apex = 0, poolAnchor;
      for (let tick=1; tick<=450; tick++) {
        const dt = 1/60;
        fall.update(dt,tick*dt);
        death.update(dt,fall.torsoAtRest);
        death.follow(camera,aim,dt);
        assert.equal(fall.gettingUp,false);
        apex = Math.max(apex,hero.root.position.y);
        if (!film.count) { assert.equal(death.showReplay,false); continue; }
        assert.ok(fall.landed);
        const matrix = new Matrix4();
        film.getMatrixAt(0,matrix);
        const center = new Vector3().setFromMatrixPosition(matrix);
        poolAnchor ??= center;
        assert.ok(center.distanceTo(poolAnchor)<1e-5);
        const scale = new Vector3().setFromMatrixScale(matrix);
        assert.ok(scale.x>=radius-1e-6);
        radius=scale.x;
      }
      assert.ok(fall.settled && death.showReplay);
      assert.ok(poolAnchor.distanceTo(hero.root.position)<.85 && radius>.9);
      assert.equal(camera.zoom,1.18);
      assert.equal(camera.position.y,height);
      assert.ok(camera.quaternion.angleTo(rotation)<1e-6);
      const delta = hero.root.position.clone().sub(origin);
      distances.push(delta.x*direction.x+delta.z*direction.y);
      heights.push(apex);
      assert.ok(blade.getWorldPosition(new Vector3()).distanceTo(hand.localToWorld(grip.clone()))>.18);
    } finally {
      death.dispose();
      assert.equal(blade.parent,hand);
      assert.ok(blade.position.distanceTo(grip)<1e-6);
      assert.equal(scene.getObjectByName("player-blood-pool"),undefined);
      hero.dispose();
    }
  }
  for (const i of [1,2]) {
    assert.ok(distances[i]>distances[0]+1 && distances[3]>distances[i]+2, String(distances));
    assert.ok(heights[i]>heights[0]+.1 && heights[3]>heights[i]+.4, String(heights));
  }
});

test("injuries follow vitality through splatter, healing, death and a new run", async () => {
  const { FighterBlood } = await server.ssrLoadModule("/src/spatter.ts");
  const hero = new Figure(false,0), other = new Figure(false,0), scene = new Scene();
  scene.add(hero.root);
  const face = hero.root.getObjectByName("head").children[0];
  const arm = hero.root.getObjectByName("arm-left").children[0];
  const enemy = other.root;
  enemy.position.set(-2,0,-1);
  const blood = new FighterBlood(hero);
  try {
    hero.injuries.setHealth(82,enemy);
    const state=face.material.uniforms.injuryState;
    assert.equal(state.value.y,-1);
    assert.equal(arm.material.uniforms.injuryState,state);
    blood.mark(face,new Vector3(0,.11,-.06),.04);
    assert.equal(face.material.uniforms.injuryState,state);
    hero.injuries.setHealth(25,enemy);
    assert.equal(state.value.x,.75);
    hero.injuries.setHealth(37);
    assert.equal(state.value.x,.63);
    hero.injuries.setHealth(0,enemy);
    const death=new DeathScene(hero,scene);
    assert.equal(face.material.uniforms.injuryState.value.x,1);
    death.dispose();
    blood.reset();
    hero.injuries.setHealth(100);
    assert.equal(face.material.uniforms.injuryState.value.x,0);
    assert.equal(other.root.getObjectByName("head").children[0].material.uniforms.injuryState.value.x,0);
  } finally { hero.dispose();other.dispose(); }
});
