import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Texture, TextureLoader, Vector3 } from "three";
import { createServer } from "vite";

let server, Figure;
before(async () => {
  server = await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({Figure} = await server.ssrLoadModule("/src/figures.ts"));
});
after(async () => { await server?.close(); });

test("the sprint carry keeps the right elbow below the shoulder and both hands on the hilt", t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const figure=new Figure(false,0);
  const world=bone=>bone.node.getWorldPosition(new Vector3());
  try {
    for (const side of [-1,1]) for (let i=0;i<32;i++) {
      const phase=i*Math.PI/16;
      figure.animate(i/60,1,-1,side,0,{phase,lean:.42,bank:0,travelAngle:0,carry:0,brace:0});
      const elbow=world(figure.forearms[1]), shoulder=world(figure.arms[1]);
      assert.ok(shoulder.y-elbow.y>.16);
      assert.ok(Math.abs(shoulder.x-elbow.x)<.13);
      const lead=world(figure.weapon);
      const support=figure.forearms[0].node.localToWorld(figure.weapon.node.position.clone());
      const pommel=figure.weapon.node.localToWorld(new Vector3(0,-.181,0));
      assert.ok(lead.distanceTo(support)>.16 && support.distanceTo(pommel)<.008);
    }
  } finally {figure.dispose();}
});

test("the cloak overlaps the back collar and its hem can swing independently during a turn", t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const figure=new Figure(false,0), cloth=figure.cloth;
  try {
    const geometry=cloth.node.children[0].geometry;
    const centers=geometry.getAttribute("center"), collar=[];
    for(let i=0;i<centers.count;i++){
      const p=new Vector3().fromBufferAttribute(centers,i);
      if(Math.abs(p.x)<.05 && p.y>.065) collar.push(p);
    }
    assert.ok(collar.length>5);
    // The rear collar projects 10.6 cm behind the cloak socket at this height.
    assert.ok(collar.every(p=>p.z>.11));
    let hemTravel=0;
    for(let i=1;i<=75;i++){
      figure.root.position.z-=.09;
      figure.root.rotation.y=.8*Math.sin(i/15);
      figure.animate(i/60,1,-1,1,0,{phase:i/4,lean:.42,bank:.15,travelAngle:0,carry:0,brace:0});
      for(const p of collar) assert.ok(cloth.sample(p.clone()).distanceTo(p)<.0001);
      const hem=new Vector3(0,-.92,.38);
      hemTravel=Math.max(hemTravel,cloth.sample(hem.clone()).distanceTo(hem));
    }
    assert.ok(hemTravel>.12);
  } finally {figure.dispose();}
});

test("gliding fans out the cloak beneath its fixed collar and releasing it gathers the hem", t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const figure=new Figure(false,0), cloth=figure.cloth;
  const collar=new Vector3(.13,.018,.10);
  const hem=()=>cloth.sample(new Vector3(-.49,-1.12,.47)).distanceTo(cloth.sample(new Vector3(.27,-1.12,.47)));
  try {
    for(const hz of [30,60,120]){
      let time=0;
      figure.root.position.set(0,3,0);
      const pose={phase:0,lean:.24,bank:0,travelAngle:0,glide:0};
      figure.animate(time,.7,-1,1,0,pose);
      const fly=(seconds,glide)=>{
        pose.glide=glide;
        for(let i=0;i<Math.round(seconds*hz);i++){
          time+=1/hz;
          figure.root.position.z-=6/hz;
          figure.animate(time,.7,-1,1,0,pose);
        }
      };
      fly(.30,0);
      const folded=hem();assert.ok(folded<.9);
      fly(.65,1);
      assert.ok(hem()>1.9 && hem()>2.4*folded);
      assert.ok(cloth.sample(collar.clone()).distanceTo(collar)<1e-6);
      fly(.65,0);
      assert.ok(Math.abs(hem()-folded)<.13);
    }
  } finally {figure.dispose();}
});

test("either foot can lead a low glide and meet the ground on its heel", async t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {LeapArc} = await server.ssrLoadModule("/src/leapArc.ts");
  const {humanFit} = await server.ssrLoadModule("/src/humanFit.ts");
  const figure = new Figure(false,0);
  try {
    for (const pushFoot of [0,1]) {
      const lead = 1 - pushFoot;
      const arc = new LeapArc(3.7,true);
      const gait = {phase:lead*Math.PI,lean:.42,bank:0,travelAngle:0,
        launchPose:{pushFoot,weight:1,drive:0},glide:0,landingReach:0};
      arc.advance(arc.duration / 2,true);
      do {
        arc.advance(1/60,true);
        gait.glide = arc.glide;
        gait.landingReach = arc.landingReach;
        figure.root.position.y = arc.height;
        figure.animate(arc.age,1,-1,1,0,gait);
        if (arc.height > 1.15) continue;
        const boots = figure.feet.map(foot => foot.node.getWorldPosition(new Vector3()));
        assert.ok(boots[lead].z < boots[pushFoot].z);
        if (arc.height === 0) {
          assert.ok(Math.abs(boots[lead].y - humanFit.ankleY) < .004);
          assert.ok(boots[pushFoot].y > boots[lead].y + .2);
        }
      } while (arc.height > 0);
    }
  } finally { figure.dispose(); }
});

test("loose locks clear the moving mantle and trail sustained running wind", () => {
  const figure=new Figure(false,0), hair=figure.hair;
  let time=0;
  function advance(speed) {
    for(let i=0;i<72;i++) {
      figure.root.position.z-=speed/60;
      time+=1/60;
      figure.animate(time,speed/7.5,-1,1,0,{phase:time*13,lean:.41*speed/7.5,bank:0,travelAngle:0,carry:0,brace:0});
    }
    const tips=hair.offsets.filter((_,i)=>i%4===3);
    for(let i=0;i<hair.offsets.length;i++){
      const offset=hair.offsets[i];
      if(i%4===0) assert.equal(offset.lengthSq(),0);
      else if(hair.rest[i].z>.06) {
        const p=hair.rest[i].clone().add(offset), projected=p.clone();
        hair.cape.project(projected);
        assert.ok(p.distanceTo(projected)<.001);
      }
    }
    return tips.reduce((n,v)=>n+v.z,0)/tips.length;
  }
  try {
    const rest=advance(0), sprint=advance(7.5), stopped=advance(0);
    assert.ok(sprint>rest+.060);
    assert.ok(Math.abs(stopped-rest)<.018);
  } finally {figure.dispose();}
});

test("the pickup plants the feet and brings the free hand to the item", t => {
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const figure = new Figure(false,0);
  try {
    const pose = {phase:0, lean:0, bank:0, travelAngle:0};
    figure.animate(0,0,-1,1,0,pose);
    const feet = figure.feet.map(foot=>foot.node.getWorldPosition(new Vector3()));
    const target = new Vector3(-.04,.115,-.44);
    figure.animate(1,0,-1,1,0,{...pose,pickup:{target,weight:1}});
    assert.ok(figure.supportPalm(new Vector3()).distanceTo(target)<.015);
    for(const [i,foot] of figure.feet.entries()){
      assert.ok(foot.node.getWorldPosition(new Vector3()).distanceTo(feet[i])<.035);
    }
  } finally {figure.dispose();}
});
