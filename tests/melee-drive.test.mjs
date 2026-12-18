import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, bestiary, meleeAttacks, attackTravel, slowMeleeDrive, advanceAttack, heavyAttacks;
before(async()=>{
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({bestiary,meleeAttacks,attackTravel,slowMeleeDrive}=await server.ssrLoadModule("/src/bestiary.ts"));
  ({advanceAttack,heavyAttacks}=await server.ssrLoadModule("/src/heavyAttack.ts"));
});
after(()=>server?.close());

test("each advancing melee pose runs at two thirds speed, with stationary poses unchanged",()=>{
  for(const form of meleeAttacks.keys()){
    const {species}=bestiary[form];
    let rushes=0, moving=false;
    for(let i=0;i<1000;i++){
      const t=(i+.5)/1000, step=.00001;
      const advances=attackTravel(form,t+step)>attackTravel(form,t);
      if(advances && !moving)rushes++;
      moving=advances;
      const rate=(slowMeleeDrive(form,t,t+step)-t)/step;
      assert.ok(Math.abs(rate-(advances ? 2/3 : 1))<1e-8,`${species} at ${t}`);
    }
    assert.equal(rushes,species==="hyena" ? 3 : 1);
  }
});

test("ticks crossing a push or landing preserve the full lunge and heavy telegraph",()=>{
  for(const form of meleeAttacks.keys()){
    const {attackTime,releaseAt,species}=bestiary[form];
    const heavy=species==="bull" ? heavyAttacks.horn : species==="crocodile" ? heavyAttacks.jaws : undefined;
    const advance=(phase,dt)=>slowMeleeDrive(form,phase,advanceAttack(phase,dt,attackTime,releaseAt,heavy));
    if(heavy)assert.ok(Math.abs(advance(0,attackTime*releaseAt+heavy.windupExtra)-releaseAt)<1e-9);
    for(const hz of [24,60,120]){
      let phase=0;
      for(let tick=1;tick<=4*hz && phase<1;tick++){
        phase=advance(phase,1/hz);
        assert.ok(Math.abs(phase-advance(0,tick/hz))<1e-9,`${species} at ${hz} Hz`);
      }
      assert.ok(phase>=1 && Math.abs(attackTravel(form,phase)-1)<1e-9);
    }
  }
});
