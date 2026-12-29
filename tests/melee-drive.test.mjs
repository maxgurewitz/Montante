import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";
import { Texture, TextureLoader, Vector3 } from "three";

let server, bestiary, meleeAttacks, meleeTiming, strikeBeat, attackTravel, advanceMelee, heavyAttacks;
before(async()=>{
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({bestiary,meleeAttacks,meleeTiming,strikeBeat,attackTravel,advanceMelee}=await server.ssrLoadModule("/src/bestiary.ts"));
  ({heavyAttacks}=await server.ssrLoadModule("/src/heavyAttack.ts"));
});
after(()=>server?.close());

test("a planted warning precedes the first push and cannot deal damage",()=>{
  for(const form of meleeAttacks.keys()){
    const {attackTime,species}=bestiary[form], {plant,push}=meleeTiming[form];
    const hold=((push-plant)*attackTime+meleeAttacks[form].windup)*2/3;
    assert.ok(hold>.22 && hold<.47,species);
    const ready=(push*attackTime+meleeAttacks[form].windup)*2/3;
    assert.ok(Math.abs(advanceMelee(form,0,ready)-push)<1e-9,species);
    for(let i=0;i<=60;i++){
      const phase=advanceMelee(form,plant,hold*i/60);
      assert.ok(Math.abs(phase-(plant+(push-plant)*i/60))<1e-9,species);
      assert.ok(attackTravel(form,phase)<1e-10,species);
      assert.ok(strikeBeat(form,phase).phase<meleeAttacks[form].open,species);
    }
    assert.ok(attackTravel(form,advanceMelee(form,plant,hold+.01))>0,species);
  }
});

test("each advancing melee pose runs at two thirds speed, with normal recovery",()=>{
  for(const form of meleeAttacks.keys()){
    const {species,attackTime,contactAt}=bestiary[form],{plant,push,end}=meleeTiming[form];
    let rushes=0, moving=false;
    for(let i=0;i<1000;i++){
      const t=(i+.5)/1000, step=.00001;
      const advances=attackTravel(form,t+step)>attackTravel(form,t);
      if(advances && !moving)rushes++;
      moving=advances;
      // The ram stops dead on contact, and the blow itself is as slow as its rush.
      const slowBlow=species==="goat" && t>=contactAt && t<end;
      const rate=(advanceMelee(form,t,step*attackTime)-t)/step;
      if(t>=plant && t<push){assert.ok(rate<.6);continue;}
      assert.ok(Math.abs(rate-(t<plant ? 1.5 : advances || slowBlow ? 2/3 : 1))<1e-8,`${species} at ${t}`);
    }
    assert.equal(rushes,species==="hyena" ? 3 : 1);
  }
});

test("the shorter heavy windup preserves full lunges across push and landing ticks",()=>{
  for(const form of meleeAttacks.keys()){
    const {attackTime,releaseAt,species}=bestiary[form];
    const heavy=species==="bull" ? heavyAttacks.horn : species==="crocodile" ? heavyAttacks.jaws : undefined;
    const advance=(phase,dt)=>advanceMelee(form,phase,dt,heavy?.windupExtra);
    if(heavy)assert.ok(Math.abs(advance(0,(attackTime*releaseAt+heavy.windupExtra)*2/3)-releaseAt)<1e-9);
    for(const hz of [24,60,120]){
      let phase=0;
      for(let tick=1;tick<=5*hz && phase<1;tick++){
        phase=advance(phase,1/hz);
        assert.ok(Math.abs(phase-advance(0,tick/hz))<1e-9,`${species} at ${hz} Hz`);
      }
      assert.ok(phase>=1 && Math.abs(attackTravel(form,phase)-1)<1e-9);
    }
  }
});

test("the attack pose loads the hips over planted feet before launch",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  for(const form of meleeAttacks.keys()){
    const f=new Figure(true,form), {species}=bestiary[form], {plant,push}=meleeTiming[form];
    try{
      const hips=f.bones[0].node;
      const feet=()=>f.feet.map(foot=>foot.node.getWorldPosition(new Vector3()));
      f.animate(0,0,0,1,0);
      const rest=hips.position.clone();
      let phase=0, anchors, shift=0;
      for(let tick=1;phase<push;tick++){
        phase=advanceMelee(form,phase,1/60);
        f.advanceFeet(0,1/60);
        f.animate(tick/60,0,phase,1,0);
        if(phase<plant || phase>push)continue;
        const points=feet();
        anchors??=points;
        for(const [i,p] of points.entries())shift=Math.max(shift,p.distanceTo(anchors[i]));
      }
      assert.ok(shift<.025,`${species} drifts ${shift}`);
      assert.ok(hips.position.y<rest.y-.1 && hips.position.z>rest.z+.1,species);
    }finally{f.dispose();}
  }
});
