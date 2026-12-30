import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Group, Object3D, Quaternion, Texture, TextureLoader, Vector2, Vector3 } from "three";
import { createServer } from "vite";
import { moving, openColumns, surfaceOf } from "./columns.support.mjs";

let server, Figure, BladeTurn, SwingRedirect, StrokeAim, SlashSteps, WheelingStroke, GaleGloves, Whirlwind, LeapArc;
before(async () => {
  server = await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({Figure} = await server.ssrLoadModule("/src/figures.ts"));
  ({BladeTurn,SwingRedirect,StrokeAim,SlashSteps,WheelingStroke,GaleGloves,Whirlwind,LeapArc} = await openColumns(path => server.ssrLoadModule(path)));
});
after(async () => { await server?.close(); });

test("the sprint carry keeps the right elbow below the shoulder and both hands on the hilt", async t => {
  const {gloveBindYaw}=await server.ssrLoadModule("/src/humanFit.ts");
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
      const bladeAxis=new Vector3(0,1,0).applyQuaternion(figure.weapon.node.getWorldQuaternion(new Quaternion()));
      for(const [i,forearm] of figure.forearms.entries()){
        const grip=forearm.node.children[0].material.uniforms.gripTurn.value;
        const along=new Vector3(i?1:-1,0,0).applyAxisAngle(new Vector3(0,1,0),gloveBindYaw(i?1:-1)).applyQuaternion(grip)
          .applyQuaternion(forearm.node.getWorldQuaternion(new Quaternion()));
        assert.ok(along.dot(bladeAxis)>.999,"the hilt must pass through both curled hands");
      }
      const lead=world(figure.weapon);
      const support=figure.forearms[0].node.localToWorld(figure.weapon.node.position.clone());
      const pommel=figure.weapon.node.localToWorld(new Vector3(0,-.181,0));
      assert.ok(lead.distanceTo(support)>.16 && support.distanceTo(pommel)<.008);
    }
  } finally {figure.dispose();}
});

test("both arms go around the chest in either guard, at any pace", async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const { cuirassierCut } = await server.ssrLoadModule("/src/cuirassierCut.ts");
  const figure=new Figure(false,0);
  t.after(()=>figure.dispose());
  // How far forward the breastplate stands, sampled over its face.
  const plate=[];
  for(const side of [-1,1])for(let u=0;u<=1;u+=.05)for(let h=0;h<=1;h+=.05)plate.push(cuirassierCut.half(side,false,u,h));
  const chest=figure.bones.find(({node})=>node.name==="spine").node;
  for(const side of [-1,1])for(const speed of [0,.25,.5,.75,1])for(let i=0;i<4;i++){
    const phase=i*Math.PI/2;
    // Give the elbows time to swing around.
    for(let k=0;k<60;k++)figure.animate(k/60,speed,-1,side,0,{phase,lean:.42*speed,bank:0,travelAngle:0,carry:speed,brace:0});
    figure.root.updateMatrixWorld(true);
    for(const j of [0,1]){
      const at=p=>chest.worldToLocal(p), shoulder=at(figure.arms[j].node.getWorldPosition(new Vector3()));
      const elbow=at(figure.forearms[j].node.getWorldPosition(new Vector3())), palm=at(figure.palmAt(j,new Vector3()));
      for(const [from,to,start] of [[shoulder,elbow,.5],[elbow,palm,0]])for(let s=start;s<=1;s+=.125){
        const p=from.clone().lerp(to,s);
        const near=plate.reduce((a,b)=>Math.hypot(a.x-p.x,a.y-p.y)<Math.hypot(b.x-p.x,b.y-p.y)?a:b);
        if(Math.hypot(near.x-p.x,near.y-p.y)<.03)assert.ok(p.z<near.z+.015,`arm ${j} is ${(p.z-near.z).toFixed(2)} m inside the chest, side ${side}, speed ${speed}`);
      }
    }
  }
});

test("the arms stay untangled and the wrists natural between a cut and the left guard", async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {swingPhase,swingTiming}=await server.ssrLoadModule("/src/motion.ts");
  const figure=new Figure(false,0), dt=1/60, up=new Vector3(0,1,0);
  t.after(()=>figure.dispose());
  const limits={wrist:0,forearms:9,head:9};
  // A cut from the right ends in the left guard. One from the left starts there.
  for(const side of [1,-1])for(const speed of [0,.5,1]){
    const turn=new BladeTurn(), timing=swingTiming(speed,1), slash=new SlashSteps();
    const gait={phase:0,lean:.42*speed,bank:0,travelAngle:0,carry:speed,brace:0};
    for(let k=0;k<30;k++)figure.animate(k*dt,speed,-1,side,0,moving(gait));
    gait.bladeTurn=turn; gait.slash=slash;
    slash.begin(figure.feet.map(foot=>foot.node),0,speed,side);
    for(let i=1,rest=0;rest<20;i++){
      const phase=swingPhase(i*dt,timing);
      if(phase===1){rest++;delete gait.slash;}
      figure.bladeHeel.updateWorldMatrix(true,false);
      turn.begin(figure.bladeHeel.matrixWorld,dt,0);
      gait.phase+=.2*speed;
      figure.animate(i*dt,speed,rest?-1:phase,rest?-side:side,0,moving(gait));
      if(side>0 ? phase<.68 : phase>.32)continue;
      figure.root.updateMatrixWorld(true);
      const shaft=up.clone().applyQuaternion(figure.weapon.node.getWorldQuaternion(new Quaternion()));
      const heel=figure.bladeHeel.getWorldPosition(new Vector3());
      const skull=figure.head.node.localToWorld(new Vector3(0,.132,-.015));
      const reach=Math.max(0,skull.clone().sub(heel).dot(shaft));
      limits.head=Math.min(limits.head,heel.addScaledVector(shaft,reach).distanceTo(skull));
      const arms=[0,1].map(j=>{
        const elbow=figure.forearms[j].node.getWorldPosition(new Vector3()), palm=figure.palmAt(j,new Vector3());
        const bend=Math.asin(Math.abs(palm.clone().sub(elbow).normalize().dot(shaft)))*180/Math.PI;
        limits.wrist=Math.max(limits.wrist,bend);
        return [elbow,palm];
      });
      // The hands meet on the grip, so compare the sleeves only.
      for(let m=0;m<=.75;m+=.075)for(let n=0;n<=.75;n+=.075)
        limits.forearms=Math.min(limits.forearms,arms[0][0].clone().lerp(arms[0][1],m).distanceTo(arms[1][0].clone().lerp(arms[1][1],n)));
    }
  }
  t.diagnostic(JSON.stringify(limits));
  assert.ok(limits.wrist<54,`a wrist folded ${limits.wrist.toFixed(0)} degrees`);
  assert.ok(limits.forearms>.065,`the forearms came within ${limits.forearms.toFixed(3)} m`);
  assert.ok(limits.head>.125,`the blade passed ${limits.head.toFixed(3)} m from the head`);
});

test("the standing and moving guards bend at the elbows and keep the wrists in line with the grip", async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const figure=new Figure(false,0);
  t.after(()=>figure.dispose());
  const up=new Vector3(0,1,0),hinge=new Vector3(1,0,0);
  for(const side of [-1,1])for(const speed of [0,.25,.5,.75,1])for(let i=0;i<12;i++){
    const phase=i*Math.PI/6;
    figure.animate(i/60,speed,-1,side,0,{phase,lean:.42*speed,bank:0,travelAngle:0,carry:speed,brace:0});
    const shaft=up.clone().applyQuaternion(figure.weapon.node.getWorldQuaternion(new Quaternion()));
    for(const [j,forearm] of figure.forearms.entries()){
      const joint=forearm.node;
      assert.ok(hinge.clone().applyQuaternion(joint.quaternion).dot(hinge)>.999,
        "the elbow twisted about the length of the upper arm");
      const fore=figure.palmAt(j,new Vector3()).sub(joint.getWorldPosition(new Vector3())).normalize();
      assert.ok(Math.abs(fore.dot(shaft))<.57,"the hilt forced a wrist to fold back");
    }
  }
});

test("elbows and gloved hands stay continuous through cuts, reversals and circling aim",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {swingPhase,swingTiming}=await server.ssrLoadModule("/src/motion.ts");
  const {gloveBindYaw}=await server.ssrLoadModule("/src/humanFit.ts");
  const hero=new Figure(false,0), dt=1/120, up=new Vector3(0,1,0);
  t.after(()=>hero.dispose());
  for(const side of [-1,1])for(const speed of [0,1])for(const steer of [false,true]){
    const turn=new BladeTurn(), timing=swingTiming(speed,1);
    const gait={phase:0,lean:.42*speed,bank:0,travelAngle:0,carry:speed,brace:0};
    hero.root.rotation.y=0;
    hero.animate(0,speed,-1,side,0,moving(gait));
    gait.bladeTurn=turn;
    let last;
    for(let i=1;i<360;i++){
      const time=i*dt, phase=swingPhase(time,timing);
      if(!steer && phase===1)break;
      hero.bladeHeel.updateWorldMatrix(true,false);
      turn.begin(hero.bladeHeel.matrixWorld,dt,hero.root.rotation.y);
      if(steer && i>=46){
        gait.redirect??=new SwingRedirect(hero.bladeHeel.matrixWorld,turn.velocity,turn.bodyRate);
        if(i===46 || i%12===0)gait.redirect.aim(i<120 ? -.75*side : side*(time-1)*5,side);
        hero.root.rotation.y=gait.redirect.advance(dt,hero.root.rotation.y,phase,1,turn.rightGuard);
      }
      gait.phase+=12*dt;
      hero.animate(time,speed,phase,side,0,moving(gait));
      const shaft=up.clone().applyQuaternion(hero.weapon.node.getWorldQuaternion(new Quaternion()));
      const frame=hero.forearms.map((forearm,j)=>{
        const shader=forearm.node.children[0].material.uniforms;
        const arm=hero.arms[j].node.getWorldQuaternion(new Quaternion());
        const hand=forearm.node.getWorldQuaternion(new Quaternion()).multiply(shader.gripTurn.value);
        const roll=shader.gripRoll.value;
        const opening=new Vector3(j?1:-1,0,0).applyAxisAngle(up,gloveBindYaw(j?1:-1)).applyQuaternion(hand);
        assert.ok(opening.angleTo(shaft)<=14*Math.PI/180+1e-6,"handle slipped across the fist");
        const flex=up.angleTo(up.clone().applyQuaternion(shader.gripTurn.value));
        if(flex<77*Math.PI/180)assert.ok(opening.dot(shaft)>.999);
        assert.ok(flex<100*Math.PI/180, `palm folded back onto the cuff at frame ${i}, side ${side}, speed ${speed}, steer ${steer}, flex ${flex*180/Math.PI}`);
        assert.ok(hero.palmAt(j,new Vector3()).distanceTo(hero.weapon.node.localToWorld(new Vector3(0,j?0:-.181,0)))<.008);
        assert.ok(Math.abs(roll)<=80*Math.PI/180+1e-6);
        if(last){
          assert.ok(arm.angleTo(last[j].arm)<.35 && hand.angleTo(last[j].hand)<.50,"arm or glove flipped mid-swing");
          assert.ok(Math.abs(roll-last[j].roll)<=9*dt+1e-6,"forearm skin twisted across the angle seam");
        }
        return {arm,hand,roll};
      });
      last=frame;
    }
  }
});

test("both pairs of gloves curl in the anatomical direction for their wrist", async () => {
  const {gloveSurface}=await server.ssrLoadModule("/src/fittedAnatomy.ts");
  const {default:pattern}=await server.ssrLoadModule("/src/gloveFit.json");
  for(const gale of [false,true])for(const side of [-1,1]){
    const seams=gloveSurface(side,gale).filter(s=>s.s[0]===.00095 && s.s[2]===.00095);
    let start=0;
    const paths=pattern.seams.map(path=>{
      const end=start+path.length-1;
      const points=seams.slice(start,end).map(s=>new Vector3(...s.p));
      start=end;
      return points;
    });
    assert.equal(start,seams.length);
    // Average the two side seams of each finger. The index's curl about
    // the line across the knuckles changes sign only if a hand is mirrored.
    const joint=(finger,t)=>{
      const a=paths[2*finger], b=paths[2*finger+1], j=Math.round(t*(a.length-1));
      return a[j].clone().lerp(b[j],.5);
    };
    const knuckle=joint(1,0), across=knuckle.clone().sub(joint(4,0));
    const bend=joint(1,.5).sub(knuckle).cross(joint(1,1).sub(knuckle));
    assert.ok(side*bend.dot(across)>.000025,"finger curl is reversed on its wrist");
  }
});

test("the neck stays seated inside the steel lip during guards, sprints and low cuts", async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {gorgetLip:lip}=await server.ssrLoadModule("/src/humanFit.ts");
  const hero=new Figure(false,0), head=hero.head.node, mesh=head.children[0];
  t.after(()=>hero.dispose());
  const centers=mesh.geometry.getAttribute("center"), weights=mesh.geometry.getAttribute("parentBind");
  const p=new Vector3(),rest=new Vector3();
  for(const [speed,swing,special] of [[0,-1],[1,-1],[.9,.70],[.4,.80,"slam"]]){
    for(let i=0;i<12;i++){
      hero.animate(i*.06,speed,swing,i%4<2?-1:1,0,{phase:i*.45,lean:.42*speed,bank:.08,travelAngle:0,carry:speed,brace:0,special});
      let seated=0;
      for(let j=0;j<centers.count;j++){
        rest.fromBufferAttribute(centers,j);
        p.copy(rest).applyQuaternion(head.quaternion).lerp(rest,weights.getX(j)).add(head.position);
        const z=p.z-lip.z;
        if(p.y>=lip.y+z*lip.rise/lip.depth-.002)continue;
        seated++;
        assert.ok(Math.hypot(p.x/lip.width,z/lip.depth)<.95,"neck protruded through the collar");
      }
      assert.ok(seated>100,"neck lifted out of the armor");
    }
  }
});

test("the front of the cuirass bows continuously from the low keel to the collar", async () => {
  const {buildHeroPart}=await server.ssrLoadModule("/src/heroSurface.ts");
  const keel=buildHeroPart("spine",0).filter(s=>s.c===0x645f55 && s.p[0]>0 && s.p[0]<.009)
    .map(s=>s.p).sort((a,b)=>a[1]-b[1]);
  const lower=keel[2], collar=keel.at(-1);
  const middle=keel.filter(p=>p[1]>.20 && p[1]<.32);
  assert.ok(middle.length>=5);
  for(const p of middle){
    const t=(p[1]-lower[1])/(collar[1]-lower[1]);
    assert.ok(p[2]<lower[2]+t*(collar[2]-lower[2])-.002,"a hollow formed in the breastplate profile");
  }
});

test("the shoulder plates follow the deltoids and leave the upper arms on the silhouette", async () => {
  const {buildHeroPart} = await server.ssrLoadModule("/src/heroSurface.ts");
  const {bodySurface} = await server.ssrLoadModule("/src/fittedAnatomy.ts");
  const {humanFit: fit} = await server.ssrLoadModule("/src/humanFit.ts");
  const chest = buildHeroPart("spine", 0);
  for (const side of [-1, 1]) {
    const socket = new Vector3(side*fit.shoulderHalfWidth, fit.shoulderY-fit.spineY, fit.shoulderZ-fit.spineZ);
    const skin = bodySurface("arm", side).map(sample => new Vector3(...sample.p).add(socket))
      .filter(p => p.y > socket.y-.035);
    const lateral = chest.filter(p => p.c === 0x635f56).map(({p}) => side*p[0]);
    assert.ok(Math.max(...skin.map(p => side*p.x)) - Math.max(...lateral) > .020);
    const lip = chest.filter(({c, p}) => c === 0x302c25 && side*p[0] > fit.shoulderHalfWidth+.005 && p[1] > socket.y+.015);
    assert.ok(lip.length > 20);
    for (const sample of lip) {
      const p = new Vector3(...sample.p);
      assert.ok(skin.some(q => p.distanceToSquared(q) < .020**2), "armhole stands away from the shoulder cap");
    }
  }
});

test("tassets follow the fitted trousers and meet the waist as the hips and spine turn", async t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {buildHeroPart}=await server.ssrLoadModule("/src/heroSurface.ts");
  const {trouserSurface}=await server.ssrLoadModule("/src/fittedAnatomy.ts");
  const figure=new Figure(false,0);
  t.after(()=>figure.dispose());
  const rim=buildHeroPart("spine",0).filter(p=>p.plate && p.parentWeight>.996);
  function inPose(bone,sample){
    const mesh=bone.node.children[0],turn=mesh.material.uniforms.garmentTurn.value;
    const p=new Vector3(...sample.p);
    return bone.node.localToWorld(p.clone().lerp(p.applyQuaternion(turn.clone().invert()),sample.parentWeight));
  }
  for(const [index,leg] of figure.thighs.entries()){
    const side=index===0?-1:1, plates=buildHeroPart("thigh",side).filter(p=>p.plate);
    const faces=plates.filter(p=>p.m===.69 && p.p[1]<-.105);
    assert.ok(faces.length>500);
    for(const sample of faces.filter((_,i)=>i%13===0)){
      const p=new Vector3(...sample.p);
      let clearance=Infinity;
      for(let j=0;j<100;j++){
        const cloth=trouserSurface(side,p.y,Math.PI*j/50,0);
        clearance=Math.min(clearance,p.distanceTo(cloth));
      }
      assert.ok(clearance>.004 && clearance<.018,`plate is ${clearance} from the trousers`);
    }
    const top=plates.filter(p=>p.parentWeight>.9999 && p.p[1]>.04);
    assert.ok(top.length>=20 && rim.length>=40);
    for(let k=0;k<12;k++){
      figure.animate(k*.05,1,k<7?-1:.7,1,0,{phase:k*.54,lean:.42,bank:.09,travelAngle:0,carry:1,brace:0});
      figure.root.updateMatrixWorld(true);
      const hem=rim.map(p=>inPose(figure.spine,p));
      for(const sample of top){
        const p=inPose(leg,sample);
        assert.ok(hem.some(h=>h.distanceTo(p)<.020),"upper plate separated from the waist");
      }
    }
  }
});

test("each tasset tapers from the high thigh to the knee in front, side and oblique views", async () => {
  const {buildHeroPart} = await server.ssrLoadModule("/src/heroSurface.ts");
  for (const side of [-1, 1]) {
    const steel = buildHeroPart("thigh", side).filter(p => p.plate && p.m === .69);
    const slices = Array.from({length: 17}, (_, i) => {
      const height = -.07 - i * .0195;
      const slice = steel.filter(p => Math.abs(p.p[1] - height) < .010);
      assert.ok(slice.length > 0);
      return slice;
    });
    for (const degrees of [-65, -45, 0, 25, 45, 65, 90]) {
      const a = degrees * Math.PI / 180;
      const outline = slices.map(slice => Math.max(...slice.map(({p: [x, , z]}) =>
        side * x * Math.sin(a) - z * Math.cos(a))));
      let narrowest = outline[0];
      for (const extent of outline) {
        // Allow a rolled lip; a second swell in the plate faces is visible in profile.
        assert.ok(extent < narrowest + .002, `mid-thigh bulge at ${degrees} degrees`);
        narrowest = Math.min(narrowest, extent);
      }
      assert.ok(outline[0] - outline.at(-1) > .012);
    }
  }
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

test("the running cloak's folds stay behind the fitted backplate through a straight sprint and a bank", t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const figure=new Figure(false,0), cloth=figure.cloth, p=new Vector3();
  t.after(()=>figure.dispose());
  const back=new Map(), cell=v=>Math.round(v.x*40)+","+Math.round(v.y*40);
  const armor=figure.spine.node.children[0].geometry.getAttribute("center");
  for(let i=0;i<armor.count;i++){
    p.fromBufferAttribute(armor,i).sub(cloth.node.position);
    if(p.z>.005) back.set(cell(p),Math.max(back.get(cell(p)) ?? -Infinity,p.z));
  }
  const folds=cloth.node.children[0].geometry.getAttribute("center");
  for(const [hz,speed,turn] of [[30,7.5,0],[60,11,.8],[120,7.5,.6]]){
    figure.root.position.set(0,0,0);
    let contacts=0;
    for(let i=0;i<=hz;i++){
      const time=i/hz, yaw=turn*Math.sin(2*time);
      figure.root.rotation.y=yaw;
      figure.root.position.x-=speed*Math.sin(yaw)/hz;
      figure.root.position.z-=speed*Math.cos(yaw)/hz;
      figure.animate(time,1,-1,1,0,{phase:time*15.6,lean:.44,bank:.09*turn,travelAngle:0,carry:0,brace:0});
      if(i%Math.round(hz/10))continue;
      for(let j=0;j<folds.count;j++){
        cloth.sample(p.fromBufferAttribute(folds,j));
        const depth=back.get(cell(p));
        if(depth===undefined)continue;
        contacts++;
        assert.ok(p.z>=depth-.003,`cloak crossed the backplate at ${speed} m/s, ${hz} Hz`);
      }
    }
    assert.ok(contacts>100);
  }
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
        figure.animate(arc.age,1,-1,1,0,moving(gait));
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

test("both cuffs travel from the cloth in the opposite hand before seating on the upper arms", async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {PairedFitting}=await server.ssrLoadModule("/src/rewardFitting.ts");
  const hero=new Figure(false,0), model=new Group();
  t.after(()=>hero.dispose());
  model.position.set(-.02,.12,-.43);
  const worn=[-1,1].map((side,i)=>{
    const cloth=new Object3D();cloth.position.set(side*.115,.134,side*.024);model.add(cloth);
    const band=new Object3D();band.visible=false;hero.arms[i].node.add(band);return band;
  });
  const fit=new PairedFitting({model},worn,"berserker-armbands");
  const pos=new Vector3(), wrist=new Vector3(), blade=new Vector3(), last=new Vector3();
  for(let i=0;i<=Math.ceil(fit.doneAt*90);i++){
    const time=i/90, p=fit.sample(time), age=time-(p.holder===0 ? 1.8 : 0);
    hero.animate(time,0,-1,1,0,{phase:0,lean:0,bank:0,travelAngle:0,
      pickup:{weight:p.crouch,target:p.target,dressing:p}});
    fit.update(time,hero);
    hero.bladeHeel.getWorldPosition(blade);
    if(i)assert.ok(blade.distanceTo(last)<.14,"sword jumped between hands");
    last.copy(blade);
    if(age>.66 && age<1.33){
      assert.ok(worn[p.holder].visible && !model.children[p.holder].visible);
      const clasp=worn[p.holder].localToWorld(pos.copy(p.grip));
      assert.ok(hero.palmAt(1-p.holder,wrist).distanceTo(clasp)<.025);
    }
    if(time>1.4 && time<1.8)assert.ok(worn[1].visible&&!worn[0].visible&&model.children[0].visible);
  }
  assert.ok(worn.every(b=>b.visible && b.position.length()===0));
  assert.equal(hero.weapon.node.parent.name,"forearm-right");
  fit.finish(false);
  assert.ok(worn.every(b=>!b.visible) && model.children.every(b=>b.visible));
});

test("both gloves slide on with the blade planted, and each moccasin goes onto a raised foot", async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {PairedFitting}=await server.ssrLoadModule("/src/rewardFitting.ts");
  const {rewards}=await server.ssrLoadModule("/src/bossRewards.ts");
  const hero=new Figure(false,0);
  t.after(()=>hero.dispose());
  // Exercise translated and turned rigs. The canvas and the worn items use different frames.
  const world=new Group();world.position.set(8,.1,4);world.rotation.y=.68;world.add(hero.root);
  for(const kind of ["gale-gloves","feathered-moccasins"]){
    const shoes=kind==="feathered-moccasins", model=rewards.find(r=>r.id===kind).model();
    world.add(model);model.position.set(-.05,.14,-.43);
    const limbs=shoes ? hero.feet : hero.forearms;
    const worn=limbs.map(b=>{const m=new Object3D();b.node.add(m);m.visible=false;return m;});
    const slot={model,inHand:false},fit=new PairedFitting(slot,worn,kind);
    const blade=new Vector3(),planted=new Vector3(),palm=new Vector3(),point=new Vector3();
    let heldSamples=0,onOneFoot=0;
    for(let i=0;i<=Math.ceil(fit.doneAt*60);i++){
      const time=i/60,p=fit.sample(time);
      hero.animate(time,0,-1,1,0,{phase:0,lean:0,bank:0,travelAngle:0,pickup:{target:p.target,weight:p.crouch,dressing:p}});
      fit.update(time,hero);
      if(!shoes && p.parkSword===1){
        hero.bladeTip.getWorldPosition(blade);
        if(heldSamples++===0)planted.copy(blade);
        assert.ok(planted.distanceTo(blade)<.004,"the planted tip moved while a glove was being fitted");
      }
      if(shoes && p.footLift>.94){
        const raised=limbs[p.holder].node.getWorldPosition(point).y;
        const support=limbs[1-p.holder].node.getWorldPosition(point).y;
        assert.ok(raised-support>.35);
        onOneFoot++;
      }
      if(p.lift>.30 && p.lift<.92 && p.reach>.98){
        assert.ok(worn[p.holder].visible && !model.children[p.holder].visible);
        worn[p.holder].localToWorld(point.copy(p.grip));
        assert.ok(hero.palmAt(1-p.holder,palm).distanceTo(point)<.034);
      }
    }
    assert.ok(shoes ? onOneFoot>20 : heldSamples>120);
    assert.ok(worn.every(m=>m.visible && m.position.length()===0));
    fit.finish(false);
    assert.ok(worn.every(m=>!m.visible) && model.children.every(m=>m.visible) && !slot.inHand);
    if(shoes)assert.ok(limbs.every(b=>b.node.children[0].visible));
    // Its own hand takes the sword again.
    hero.animate(fit.doneAt+1,0,-1,1,0);
    assert.equal(hero.weapon.node.parent,hero.forearms[1].node);
    assert.ok(hero.palmAt(1,palm).distanceTo(hero.weapon.node.getWorldPosition(point))<.008);
  }
});

test("the feather collar follows the lifting palm and its feather rows settle onto the live cape", async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {CloakFitting}=await server.ssrLoadModule("/src/rewardFitting.ts");
  const {featherCloak,foldedFeatherCloak}=await server.ssrLoadModule("/src/featherCloak.ts");
  const hero=new Figure(false,0),worn=featherCloak(false),model=foldedFeatherCloak();
  t.after(()=>hero.dispose());
  hero.cloth.node.add(worn);worn.visible=false;
  model.position.set(-.04,.14,-.43);
  const slot={model,inHand:false};
  for(const complete of [false,true]){
    const fit=new CloakFitting(slot,worn);
    const folded=model.children[0], uniforms=worn.material.uniforms;
    assert.equal(worn.geometry.getAttribute("center").count,folded.geometry.getAttribute("center").count);
    for(const time of [.51,.83,1.06,1.6,fit.claimAt]){
      const p=fit.sample(time);
      hero.animate(time,0,-1,1,0,{phase:0,lean:0,bank:0,travelAngle:0,pickup:{target:p.target,weight:p.crouch,dressing:p}});
      fit.update(time,hero);
      assert.ok(!folded.visible && worn.visible && slot.inHand);
      if(time===1.06){
        const clasp=new Vector3(-.11,.055,-.285).applyMatrix4(uniforms.heldCloth.value);
        assert.ok(worn.localToWorld(clasp).distanceTo(hero.supportPalm(new Vector3()))<1e-5);
        assert.equal(uniforms.draped.value,0);
        if(!complete)break;
      }
      if(time===1.6)assert.ok(uniforms.draped.value>0 && uniforms.draped.value<1);
      if(time===fit.claimAt)assert.equal(uniforms.draped.value,1);
    }
    fit.finish(complete);
    assert.ok(folded.visible && !slot.inHand);
    assert.equal(worn.visible,complete);
    assert.equal(worn.material.defines.FITTING_CLOAK,undefined);
  }
});

test("the four pots gather on their cords before transferring to the swinging hip bundle", async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {BeltFitting}=await server.ssrLoadModule("/src/rewardFitting.ts");
  const {CinderBombs,displayCinderBombs}=await server.ssrLoadModule("/src/cinderBombs.ts");
  const hero=new Figure(false,0), kit=new CinderBombs(), belt=kit.belt, model=displayCinderBombs();
  t.after(()=>hero.dispose());
  hero.bones[0].node.add(belt);belt.reset();model.position.set(-.04,.14,-.43);
  const home=model.children.map(m=>m.position.clone()), slot={model,inHand:false};
  for(const complete of [false,true]){
    const fit=new BeltFitting(slot,belt);
    for(const time of [.51,.89,1.58,fit.claimAt-.001,fit.claimAt]){
      const p=fit.sample(time);
      hero.animate(time,0,-1,1,0,{phase:0,lean:0,bank:0,travelAngle:0,pickup:{target:p.target,weight:p.crouch,dressing:p}});
      fit.update(time,hero);
      if(time===.89){
        assert.ok(belt.visible && !belt.loop.visible && belt.pots.every(m=>!m.visible));
        assert.ok(belt.cords.scale.x>0 && belt.cords.scale.x<1);
        if(!complete)break;
      }
      if(time===1.58)assert.ok(model.children.every((pot,i)=>pot.position.distanceTo(home[i])>.2));
      if(time===fit.claimAt-.001){
        for(const [i,pot] of model.children.entries()){
          assert.ok(pot.getWorldPosition(new Vector3()).distanceTo(belt.pots[i].getWorldPosition(new Vector3()))<.002);
        }
      }
    }
    fit.finish(complete);
    assert.ok(belt.pots.every(m=>m.visible) && belt.loop.visible);
    assert.equal(belt.visible,complete);
    assert.ok(!slot.inHand && model.children.every((pot,i)=>pot.position.distanceTo(home[i])===0));
    assert.equal(belt.cords.position.length(),0);
  }
});

test("Whirlwind inherits the moving cut and boot contact before either direction of pivot", async t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const hero=new Figure(false,0);
  const bones=["hip","spine","head","arm-left","arm-right","forearm-left","forearm-right",
    "shin-left","shin-right","foot-left","foot-right","weapon"].map(name=>hero.root.getObjectByName(name));
  const positions=()=>[...bones,hero.bladeTip].map(node=>node.getWorldPosition(new Vector3()));
  const dt=1/120;
  try {
    for(const phase of [.18,.43,.79])for(const side of [-1,1])for(const direction of [-1,1]){
      const {entry:entryPose}=new GaleGloves();
      const gait={phase:1.1,lean:.19,bank:.05,travelAngle:.2,carry:.65,brace:.12,spin:.28,galeEntry:entryPose};
      const phaseSpeed=phase<.3 ? .42 : 1.2;
      const facingSpeed=direction===side ? 3.2 : -4;
      hero.root.rotation.y=.41-facingSpeed*dt;
      hero.animate(1-dt,.56,phase-phaseSpeed*dt,side,0,moving(gait));
      const before=positions();
      hero.root.rotation.y=.41;
      hero.animate(1,.56,phase,side,0,moving(gait));
      const outgoing=positions();
      const blade=hero.weapon.node.getWorldQuaternion(hero.weapon.node.quaternion.clone());
      const whirl=new Whirlwind(entryPose,direction,hero.root);
      Object.assign(gait,{whirl,carry:0,brace:0,spin:0});
      hero.animate(1,.56,-1,whirl.flank,0,moving(gait));
      const entry=positions();
      assert.ok(entry.every((p,i)=>p.distanceTo(outgoing[i])<.0001),"a joint snapped on recognition");
      assert.ok(blade.angleTo(hero.weapon.node.getWorldQuaternion(blade.clone()))<1e-5,"blade roll snapped");
      const incoming=outgoing.at(-1).clone().sub(before.at(-1));
      const boot=hero.feet[whirl.supportFoot].node;
      const origin=boot.getWorldPosition(new Vector3());
      let previousBlade=blade;
      for(let i=1;i<=48;i++){
        whirl.sustain();
        hero.root.rotation.y+=whirl.advance(dt);
        hero.animate(1+i*dt,.56,-1,whirl.flank,0,moving(gait));
        if(i===1){
          const first=hero.bladeTip.getWorldPosition(new Vector3()).sub(entry.at(-1));
          assert.ok(first.angleTo(incoming)<.2 && Math.abs(first.length()/incoming.length()-1)<.20,`lost the tip's incoming momentum at phase ${phase}`);
        }
        if(i<=5 && origin.y<.104)
          assert.ok(boot.getWorldPosition(new Vector3()).distanceTo(origin)<.012,"planted boot slid");
        const orientation=hero.weapon.node.getWorldQuaternion(blade.clone());
        assert.ok(orientation.angleTo(previousBlade)<.29,`blade flipped during takeover at ${phase}/${side}/${direction} frame ${i}`);
        previousBlade=orientation;
        const pommel=hero.weapon.node.localToWorld(new Vector3(0,-.181,0));
        assert.ok(hero.supportPalm(new Vector3()).distanceTo(pommel)<.009,"support hand lost the hilt");
      }
      assert.ok(whirl.angle>2 && whirl.weight===1);
    }
  } finally {hero.dispose();}
});

test("the sustained Whirlwind extends both arms and counterbalances over alternating toe pivots", async t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {groundY}=await server.ssrLoadModule("/src/world.ts");
  const hero=new Figure(false,0), dt=1/90;
  const world=bone=>bone.node.getWorldPosition(new Vector3());
  try {
    for(const direction of [-1,1])for(const flank of [-1,1])for(const speed of [0,5,8.9]){
      const {entry}=new GaleGloves();
      const gait={phase:.4,lean:.2,bank:0,travelAngle:0,carry:0,brace:0,galeEntry:entry};
      hero.root.position.set(0,0,0);hero.root.rotation.y=0;
      hero.animate(0,.6,.15,flank,0,moving(gait));
      const whirl=gait.whirl=new Whirlwind(entry,direction,hero.root);
      const catches=[],anchor=new Vector3();
      let last=-1,highest=0;
      for(let i=1;i<=210;i++){
        // Steer through a curve during the moving trials.
        hero.root.position.x+=Math.cos(i*dt)*speed*dt;
        hero.root.position.z+=Math.sin(i*dt)*speed*dt;
        whirl.sustain();hero.root.rotation.y+=whirl.advance(dt);
        hero.animate(i*dt,speed/7.5,-1,whirl.flank,0,moving(gait));
        if(i*dt<.8)continue;
        const shoulders=hero.arms.map(world),hands=[hero.supportPalm(new Vector3()),world(hero.weapon)];
        for(let j=0;j<2;j++)assert.ok(hands[j].distanceTo(shoulders[j])>.595,"elbow folded during the turn");
        assert.ok(hands[0].distanceTo(hero.weapon.node.localToWorld(new Vector3(0,-.181,0)))<.009);
        const radial=world(hero.weapon).sub(world(hero.bones[0])).setY(0).normalize();
        const trunk=shoulders[0].clone().lerp(shoulders[1],.5).sub(world(hero.bones[0]));
        assert.ok(-trunk.dot(radial)>.34*trunk.y,"shoulders did not counter the sword");
        assert.ok(world(hero.bones[0]).y>.6,"stride pulled the pelvis toward the ground");
        const feet=hero.feet.map(f=>f.node.localToWorld(new Vector3(0,-.0786,-.13)));
        const support=whirl.feet.support;
        highest=Math.max(highest,feet[1-support].y-groundY);
        if(support!==last){
          if(last!==-1)assert.equal(whirl.feet.landed,support);
          catches.push(support);anchor.copy(feet[support]);last=support;
        }
        if(whirl.feet.phase<whirl.feet.contactEnd){
          assert.ok(Math.abs(feet[support].y-groundY)<.006);
          assert.ok(anchor.distanceTo(feet[support])<.012,"support toe skated on the ground");
        }
      }
      assert.ok(catches.length>=5 && highest>.11);
    }
  } finally {hero.dispose();}
});

test("enemy spray catches on the fitted breastplate, shoulder wings and moving tassets",async t=>{
  const {FighterBlood}=await server.ssrLoadModule("/src/spatter.ts");
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const hero=new Figure(false,0), blood=new FighterBlood(hero);
  t.after(()=>{blood.reset();hero.dispose();});
  let seed=1719;
  t.mock.method(Math,"random",()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296));
  const plates=[hero.spine,...hero.thighs].map(bone=>bone.node.children[0]);
  const clean=plates.map(mesh=>mesh.material);
  for(let i=0;i<12;i++){
    hero.animate(i*.02,.3,-1,1,0,{phase:i*.55,lean:.13,bank:0,travelAngle:0,carry:.3,brace:0});
    const point=hero.root.localToWorld(new Vector3((i%3-1)*.46,.62+(i%4)*.29,-1.28));
    blood.hit({point,travel:new Vector3(-.6,.15,-.72),speed:12,edgeFraction:.65,edgeSide:1},i%3===0);
  }
  for(const [j,mesh] of plates.entries()){
    const uniforms=mesh.material.uniforms, marks=uniforms.bloodMarks.value.filter(p=>p.w>0);
    assert.equal(uniforms.garmentTurn,clean[j].uniforms.garmentTurn);
    assert.equal(uniforms.steelFinish,clean[j].uniforms.steelFinish);
    assert.ok(mesh.material.defines.FIGHTER_BLOOD && mesh.material.defines.FITTED_STEEL);
    const centers=mesh.geometry.getAttribute("center"), finish=mesh.geometry.getAttribute("finish");
    const metal=marks.filter(mark=>{
      for(let i=0;i<centers.count;i+=2){
        if(finish.getX(i)>.35 && Math.hypot(centers.getX(i)-mark.x,centers.getY(i)-mark.y,centers.getZ(i)-mark.z)<.003)return true;
      }
      return false;
    });
    if(j===0){
      assert.ok(metal.some(p=>Math.abs(p.x)<.09 && p.y<.40),"no breastplate stain");
      assert.ok(metal.some(p=>Math.abs(p.x)>.11 && p.y>.36),"no shoulder stain");
    }else assert.ok(metal.some(p=>p.y<-.08),"no stain on thigh lames");
    mesh.traverse(n=>{if(n.isMesh)assert.equal(n.material,mesh.material);});
  }
  blood.reset();
  plates.forEach((m,i)=>assert.equal(m.material,clean[i]));
});

test("a standing cut passes on one foot, then gathers the rear boot after contact", async t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {cutProgress}=await server.ssrLoadModule("/src/motion.ts");
  const hero=new Figure(false,0);
  t.after(()=>hero.dispose());
  const boots=["foot-left","foot-right"].map(name=>hero.root.getObjectByName(name));
  const toe=i=>boots[i].localToWorld(new Vector3(0,-.0786,-.13));
  for(const side of [-1,1]){
    hero.root.position.set(0,0,0);
    const gait={phase:0,lean:0,bank:0,travelAngle:0,carry:0,brace:0};
    hero.animate(0,0,-1,side,0,moving(gait));
    const steps=new SlashSteps(), start=boots.map((_,i)=>toe(i));
    steps.begin(boots,gait.phase,0,side);gait.slash=steps;
    const rear=1-steps.lead, contacts=[], lifts=[0,0];
    for(let frame=0;frame<=100;frame++){
      const a=frame/100;
      hero.root.position.z=-steps.passDistance(0)*cutProgress(a);
      hero.animate(a,0,a,side,0,moving(gait));
      if(steps.landed!==undefined)contacts.push(steps.landed);
      if(a<.60)assert.ok(Math.abs(toe(rear).z-start[rear].z)<.006,"rear toe slid before push-off");
      for(let i=0;i<2;i++)lifts[i]=Math.max(lifts[i],toe(i).y-start[i].y);
    }
    assert.deepEqual(contacts,[steps.lead,rear]);
    for(let i=0;i<2;i++){
      assert.ok(lifts[i]>.07,"boot never cleared the floor");
      assert.ok(Math.abs(start[i].z-toe(i).z-.48)<.015,"both feet must finish under the advanced pelvis");
    }
  }
});

test("walking and sprinting slashes retain alternating planted toes while the chest turns across travel", async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {stepFrequency,stanceFraction,swingTiming,swingPhase}=await server.ssrLoadModule("/src/motion.ts");
  const hero=new Figure(false,0);
  t.after(()=>hero.dispose());
  const boots=["foot-left","foot-right"].map(name=>hero.root.getObjectByName(name));
  const toe=i=>boots[i].localToWorld(new Vector3(0,-.0786,-.13));
  const peaks=[];
  for(const pace of [.4,1])for(const direction of [-1,1]){
    const speed=7.5*pace,dt=1/60, yaw=direction*Math.PI/2, steps=new SlashSteps();
    const gait={phase:.31,lean:.42*pace,bank:0,travelAngle:-yaw,carry:0,brace:pace};
    hero.root.position.set(0,0,0);hero.root.rotation.y=yaw;
    hero.animate(0,pace,-1,1,0,moving(gait));
    steps.begin(boots,gait.phase,speed,1);gait.slash=steps;
    assert.equal(steps.passDistance(speed),0);
    const timing=swingTiming(pace,0), anchors=[], contacts=[];
    let peak=0, held=0;
    for(let n=1;;n++){
      const time=n*dt, a=swingPhase(time,timing);
      if(a>.83)break;
      gait.phase=(gait.phase+dt*stepFrequency(pace))%(2*Math.PI);
      hero.root.position.z-=speed*dt;hero.animate(time,pace,a,1,0,moving(gait));
      if(steps.landed!==undefined)contacts.push(steps.landed);
      for(let i=0;i<2;i++){
        const p=toe(i), grounded=(gait.phase/(2*Math.PI)+i*.5)%1 < stanceFraction(pace);
        if(grounded && anchors[i]){
          assert.ok(Math.hypot(p.x-anchors[i].x,p.z-anchors[i].z)<.012,"boot skated during stance");
          held++;
        }
        anchors[i]=grounded?p:undefined;peak=Math.max(peak,p.y);
      }
      if(a>.35 && a<.6){
        const hip=hero.bones[0].node.getWorldQuaternion(new Quaternion());
        const forward=new Vector3(0,0,-1).applyQuaternion(hip);
        assert.ok(-forward.z>.5,"hips failed to follow the runner's path");
      }
    }
    assert.ok(held>15 && contacts.length>=2);
    assert.ok(contacts.every((f,i)=>!i||contacts[i-1]!==f));
    peaks.push(peak);
  }
  assert.ok(Math.min(...peaks.slice(2))>Math.max(...peaks.slice(0,2))+.15,"the sprint must drive the recovery knee higher");
});

test("mid-cut footfall timing nudges cadence smoothly across frame rates",async()=>{
  for(const dt of [1/30,1/60,1/144])for(const startPhase of [.3,1.55,2.7]){
    const steps=new SlashSteps(),cadence=13.8,duration=.37,begin=.3;
    steps.timeFootfall(startPhase,cadence,begin,duration);
    let correction=0;
    for(let now=dt;now<1;now+=dt){
      const adjust=steps.beatCorrection(now,dt);
      assert.ok(Math.abs(adjust)<=cadence*dt*.201);
      correction+=adjust;
    }
    const error=phase=>Math.abs(Math.asin(Math.sin(phase-.28)));
    const predicted=startPhase+cadence*duration;
    assert.ok(error(predicted+correction)<error(predicted));
  }
});

test("a completed cut holds its finishing flank through the stride and opens the next cut there", async t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const hero=new Figure(false,0);
  t.after(()=>hero.dispose());
  const axis=()=>new Vector3(0,1,0).applyQuaternion(hero.weapon.node.getWorldQuaternion(new Quaternion()));
  for(const speed of [0,.45,1])for(const side of [-1,1]){
    const gait={phase:1,lean:.42*speed,bank:0,travelAngle:0,carry:speed,brace:0};
    hero.animate(0,speed,.998,side,0,moving(gait));
    const finish=axis();
    for(let i=0;i<24;i++){
      gait.phase+=.18;
      hero.animate(i/60,speed,-1,-side,0,moving(gait));
      const held=axis();
      assert.ok(-side*held.x>.48,"the blade returned in front of the runner");
      assert.ok(held.angleTo(finish)<.08,"the settled guard left its follow-through");
    }
    const held=axis();
    hero.animate(.5,speed,.01,-side,0,moving(gait));
    assert.ok(held.angleTo(axis())<.035,"the next windup jumped to a new guard");
  }
});

test("ground cuts change the hips and knees even when a straight walk or sprint continues", async t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {sprintSpeed}=await server.ssrLoadModule("/src/motion.ts");
  const hero=new Figure(false,0);
  t.after(()=>hero.dispose());
  const pose=()=>({
    hip:hero.bones[0].node.quaternion.clone(),
    knees:hero.shins.map(k=>k.node.getWorldPosition(new Vector3())),
  });
  const boots=hero.feet.map(f=>f.node);
  for(const speed of [.17,.5,1])for(const side of [-1,1]){
    const gait={phase:1.81,lean:.42*speed,bank:0,travelAngle:0,carry:speed,brace:0};
    hero.animate(0,speed,-1,side,0,moving(gait));
    const base=pose(), slash=new SlashSteps();
    slash.begin(boots,gait.phase,speed*sprintSpeed,side);
    for(const phase of [.28,.60]){
      hero.animate(0,speed,phase,side,0,moving({...gait,slash}));
      const action=pose();
      assert.ok(base.hip.angleTo(action.hip)>.25,"pelvis ran through the cut");
      assert.ok(Math.max(...base.knees.map((p,i)=>p.distanceTo(action.knees[i])))>.09,
        "both knees retained the unarmed stride");
      assert.equal(slash.passDistance(speed*sprintSpeed),0);
    }
  }
});

test("the free leg counters an airborne slam or bomb throw in the direction of the leap", async t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const hero=new Figure(false,0);
  t.after(()=>hero.dispose());
  for(const forward of [false,true]){
    const gait={phase:.7,lean:.25,bank:0,travelAngle:0,carry:.7,brace:0,air:forward ? .85 : -.85,
      launchPose:forward ? {weight:1,pushFoot:0,drive:.8,overhead:.9,crouch:0,contactWeight:0} : undefined,
      evadePose:forward ? undefined : {phase:.5,lead:1,weight:1,settle:0}};
    const ankles=()=>hero.feet.map(f=>f.node.getWorldPosition(new Vector3()));
    hero.animate(0,.7,-1,1,0,moving(gait));
    const ordinary=ankles();
    const attacks=[{special:forward?"slam":"backSlam"}];
    if(!forward)attacks.push({bombCast:{draw:0,reach:1,aim:0}});
    for(const move of attacks){
      hero.animate(.2,.7,move.special ? .28 : -1,1,0,{...gait,...move});
      const strike=ankles();
      assert.ok(strike.every((foot,i)=>foot.distanceTo(ordinary[i])>.075),
        "the airborne feet kept their ordinary jumping pose");
      assert.ok((strike[0].z-ordinary[0].z)*(strike[1].z-ordinary[1].z)<0,
        "the boots moved together instead of counterbalancing");
    }
  }
});

test("world-space blade speed stays within the swing budget while a sprinting fighter pivots",async t=>{
  const {swingTiming,swingPhase}=await server.ssrLoadModule("/src/motion.ts");
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const figure=new Figure(false,0);
  t.after(()=>figure.dispose());
  const direction=()=>figure.bladeTip.getWorldPosition(new Vector3())
    .sub(figure.bladeHeel.getWorldPosition(new Vector3())).normalize();
  const yaw=v=>Math.atan2(v.x,-v.z);
  const timing=swingTiming(1,1);
  for(const dt of [1/30,1/120])for(const side of [-1,1]){
    const limiter=new BladeTurn();
    const gait={phase:0,lean:.42,bank:0,travelAngle:0,carry:1,brace:0};
    figure.root.rotation.y=Math.PI-.1;
    figure.animate(0,1,-1,side,0,moving(gait));
    gait.bladeTurn=limiter;
    let previous=direction(), limited=false, elapsed=0, peak=0, nearPeakTime=0;
    // Include a fast rate bonus, changing facing, the opposite guard and recovery.
    for(let frame=0;frame<2/dt;frame++){
      figure.bladeHeel.updateWorldMatrix(true,false);
      limiter.begin(figure.bladeHeel.matrixWorld,dt);
      elapsed+=dt;
      gait.phase+=12*dt;
      if(elapsed<.35)figure.root.rotation.y+=side*8*dt;
      const phase=swingPhase(elapsed*1.3,timing);
      figure.animate(elapsed,1,phase>=1 ? -1 : phase,phase>=1 ? -side : side,0,moving(gait));
      const blade=direction(), turn=yaw(blade)-yaw(previous);
      const degreesPerSecond=180/(Math.PI*dt);
      const edgeSpeed=previous.angleTo(blade)*degreesPerSecond;
      const yawSpeed=Math.abs(Math.atan2(Math.sin(turn),Math.cos(turn)))*degreesPerSecond;
      const speed=Math.max(edgeSpeed,yawSpeed);
      assert.ok(speed<=1400.001);
      if(phase<.425 || phase>.535) assert.ok(speed<=1000.001,"the boost escaped the strike window");
      peak=Math.max(peak,speed);
      if(speed>1330) nearPeakTime+=dt;
      previous=blade;
      limited ||= limiter.limited;
    }
    assert.ok(limited);
    assert.ok(peak>1300 && nearPeakTime<=.05,"the strongest part of the cut should be brief");
    assert.equal(limiter.limited,false,"the blade caught the opposite guard");
  }
});

test("redirects inherit angular momentum, brake harder reversals for longer and settle on the requested flank",async()=>{
  const {Matrix4,Vector2}=await import("three");
  const heel=new Matrix4().makeRotationX(-Math.PI/2);
  const guard=new Vector2(2.18,.94);
  function redirect(speed,hz){
    const dt=1/hz, swing=new SwingRedirect(heel,new Vector2(speed,0),0);
    swing.aim(1.25,1);
    let facing=0,firstReverse,coast=0,through=false;
    for(let i=1;i<2*hz;i++){
      const lastYaw=swing.yaw,previous=swing.velocity.clone();
      facing=swing.advance(dt,facing,.5,1,guard);
      if(previous.x>0) assert.ok(swing.velocity.distanceTo(previous)<=13000*Math.PI/180*dt+1e-8);
      assert.ok(swing.velocity.length()<=1400*Math.PI/180+1e-8);
      coast=Math.max(coast,swing.yaw);
      if(swing.velocity.x<0)firstReverse??=i*dt;
      if(lastYaw> -1.25 && swing.yaw<= -1.25)through=true;
      if(swing.done)break;
    }
    assert.ok(swing.done && through && firstReverse!==undefined);
    assert.equal(swing.flank,-1);
    assert.ok(Math.abs(facing-1.25)<.04);
    return {firstReverse,coast};
  }
  for(const hz of [30,60,120]){
    const slow=redirect(2,hz),fast=redirect(14,hz),peak=redirect(1400*Math.PI/180,hz);
    assert.ok(fast.firstReverse>=.30 && peak.firstReverse<=.40+1e-8);
    assert.ok(slow.firstReverse<=.11 && fast.firstReverse-slow.firstReverse>.24);
    assert.ok(peak.firstReverse>fast.firstReverse && fast.coast>slow.coast+1.8);
    assert.ok(peak.coast>fast.coast && peak.coast<Math.PI,"even the peak-speed catch stays within half a turn");
  }
  // At peak speed the blade is also pitching down. The grip must arrest
  // that descent while it brakes the horizontal sweep.
  const falling=new SwingRedirect(new Matrix4().makeRotationX(.124-Math.PI/2),new Vector2(-12.7,-5.6),0);
  falling.aim(-1,1);
  let pivot=0;
  for(let i=0;i<48;i++){
    pivot=falling.advance(1/120,pivot,.5,1,guard);
    assert.ok(falling.pitch>-.20,"a horizontal reversal drove the tip into the ground");
  }
  // Replacing a command during braking carries position and speed through
  // the input event and takes the shortest arc across the yaw seam.
  const swing=new SwingRedirect(heel,new Vector2(-12,0),0);
  swing.yaw=-3.09;
  swing.aim(-2.75,1);
  assert.equal(swing.flank,-1);
  let facing=swing.advance(.025,3.1,.95,1,guard);
  const yaw=swing.yaw, before=swing.velocity.clone();
  swing.aim(1.9,1);
  assert.equal(swing.yaw,yaw);
  assert.deepEqual(swing.velocity.toArray(),before.toArray());
  assert.equal(swing.flank,1);
  for(let i=0;i<200 && !swing.done;i++)facing=swing.advance(1/120,facing,.99,1,guard);
  assert.ok(swing.done);
  assert.ok(Math.abs(Math.sin(facing-1.9))<.04);
});

test("a directed swing accelerates through its aim and releases the burst on the far side",async()=>{
  const {Matrix4,Vector2}=await import("three");
  for(const hz of [30,60,120]){
    const swing=new SwingRedirect(new Matrix4().makeRotationX(-Math.PI/2),new Vector2(13,0),0);
    const guard=new Vector2(2.18,.94);
    swing.aim(-2,1);
    let facing=-2,peak=0,timeNearPeak=0,peakYaw=0;
    for(let i=0;i<2*hz && !swing.done;i++){
      facing=swing.advance(1/hz,facing,.5,1,guard);
      const speed=swing.velocity.length()*180/Math.PI;
      if(speed>peak){peak=speed;peakYaw=swing.yaw;}
      if(speed>1330)timeNearPeak+=1/hz;
    }
    assert.ok(peak>1330 && peak<=1400.001);
    assert.ok(timeNearPeak<=.05 && Math.abs(peakYaw-2)<.65,"burst missed the aimed bearing");
    assert.ok(swing.done);
  }
});

test("each deliberate backhand rearms damage once after the edge actually reverses",async()=>{
  const {returnArc}=await server.ssrLoadModule("/src/swingRedirect.ts");
  const {Matrix4,Vector2}=await import("three");
  const heel=new Matrix4().makeRotationX(-Math.PI/2), guard=new Vector2(2.18,.94);
  for (const hz of [30,60,120]) {
    const swing=new SwingRedirect(heel,new Vector2(10,0),0);
    swing.aim(-.1,-1);
    let facing=0;
    const step=()=>{facing=swing.advance(1/hz,facing,1,1,guard);};
    for(let frame=0;frame<2*hz && !swing.canReturn();frame++) step();
    assert.ok(swing.canReturn());
    for (let stroke=1;stroke<=6;stroke++) {
      const wasMoving=swing.flank;
      swing.aim(-.1,-1);
      assert.equal(swing.flank,-wasMoving);
      let extreme=swing.yaw, cameBack=false;
      for (let i=0;i<hz*3;i++) {
        step();
        if ((swing.yaw-extreme)*wasMoving>0) extreme=swing.yaw;
        if ((extreme-swing.yaw)*wasMoving<returnArc-1e-8) {
          assert.equal(swing.pass,stroke-1,"coasting or tiny changes rearmed damage");
        } else {
          cameBack=true;
          assert.equal(swing.pass,stroke,"the return stroke should rearm damage exactly once");
        }
        if (swing.canReturn()) break;
      }
      assert.ok(cameBack && swing.canReturn());
    }
  }
});

test("holding a circle bends one stroke and settles at the far guard",async()=>{
  const {Matrix4,Vector2}=await import("three");
  const heel=new Matrix4().makeRotationX(-Math.PI/2), guard=new Vector2(2.18,.94);
  for (const hz of [30,60,120]) for (const sign of [-1,1]) {
    const swing=new SwingRedirect(heel,new Vector2(sign*4,0),0);
    const drag=new StrokeAim(), bearing=-sign*.8;
    drag.begin(bearing);
    swing.aim(bearing,-sign);
    let facing=bearing, crossed=false;
    for(let frame=0;frame<4*hz;frame++) {
      const cursor=bearing-sign*frame/hz*2*Math.PI;
      const heading=drag.steer(Math.atan2(Math.sin(cursor),Math.cos(cursor)));
      assert.ok(Math.abs(bearing-heading)<=40*Math.PI/180+1e-8);
      if (!swing.steer(heading)) crossed=true;
      facing=swing.advance(1/hz,facing,1,1,guard);
      assert.equal(swing.pass,0);
      assert.ok(Math.abs(swing.yaw)<Math.PI*1.4);
    }
    assert.ok(crossed && swing.done);
    assert.equal(swing.guardAt(facing),sign);
  }
});

test("successive presses leading the blade around must catch its weight between cuts",async()=>{
  const {Matrix4,Vector2}=await import("three");
  const guard=new Vector2(2.18,.94);
  for (const hz of [30,60,120]) {
    const swing=new SwingRedirect(new Matrix4().makeRotationX(-Math.PI/2),new Vector2(4,0),0);
    swing.aim(-.8,-1);
    let facing=0, catches=0;
    for (let frame=0;frame<4*hz;frame++) {
      if (frame % Math.round(.08*hz) === 0) swing.aim(-(swing.yaw+.8),-1);
      const waiting=swing.awaitingCatch;
      facing=swing.advance(1/hz,facing,1,1,guard);
      if (waiting && !swing.awaitingCatch) {
        catches++;
        assert.ok(swing.velocity.length()<.55,"another cut started while the blade was still flying");
      }
      assert.ok(swing.pass<=catches);
    }
    assert.ok(swing.pass>1);
  }
});

test("a wide held sweep commits one body turn and releases the sword across the front",async()=>{
  const {Matrix4,Vector2}=await import("three");
  for(const hz of [30,60,120])for(const direction of [-1,1])for(const fullCircle of [false,true]){
    const grip=direction*1.95, heel=new Matrix4().makeRotationY(-grip).multiply(new Matrix4().makeRotationX(-Math.PI/2));
    const cut=new SwingRedirect(heel,new Vector2(-direction*2,0),0);
    const control=new StrokeAim();control.begin(0);
    let facing=0,turns=0,most=0,through=false,loaded=false;
    const guard=new Vector2(2.18,.94);
    for(let i=1;i<4*hz;i++){
      const inputTravel=i/hz*2*Math.PI;
      const raw=direction*(fullCircle ? inputTravel : Math.min(inputTravel,Math.PI));
      control.steer(Math.atan2(Math.sin(raw),Math.cos(raw)));
      if(control.takeTurn()){
        turns++;cut.turnWithBody(facing,control.bodyHeading-facing,true);
      }else if(control.turning)cut.guideTurn(control.bodyHeading);
      if(!turns)continue;
      const last=facing;
      facing=cut.advance(1/hz,facing,.55,1,guard);
      most+=Math.abs(facing-last);
      if(Math.abs(facing)>.5 && Math.abs(facing)<1.05 && Math.abs(cut.yaw+facing-grip)<.3)loaded=true;
      if(direction*(cut.yaw+facing)<-.3)through=true;
      assert.equal(cut.pass,0,"holding the control rearmed the blade");
    }
    assert.equal(turns,1);
    assert.ok(loaded && through,"the blade should ride with the turn before crossing the body");
    const expected = fullCircle ? 2*Math.PI : Math.PI;
    assert.ok(Math.abs(facing-direction*expected)<.04 && most<expected+.07);
    assert.ok(cut.done && cut.guardAt(facing)===-direction);
  }
});

test("turning cut steps lift the crossing boot and transfer weight off the planted toe",async()=>{
  const {humanFit}=await server.ssrLoadModule("/src/humanFit.ts");
  const {Group}=await import("three"), ball=new Vector3(0,-humanFit.ankleY,-.13);
  for(const direction of [-1,1]){
    const root=new Group(), boots=[new Group(),new Group()];
    boots.forEach((boot,i)=>{boot.position.set(i?.16:-.16,humanFit.ankleY,0);root.add(boot);});
    const steps=new SlashSteps();steps.begin(boots,0,0,direction);
    steps.beginPivot(root,boots,direction);
    let transfers=0,lift=0,anchored=0,previousToe,previousSupport;
    for(let i=1;i<=90;i++){
      root.rotation.y=direction*Math.PI*i/90;
      steps.updatePivot(root,1/120,true);
      const feet=steps.pivotFeet, support=feet.support;
      const toe=root.localToWorld(ball.clone().applyQuaternion(feet.soles[support]).add(feet.ankles[support]));
      if(previousToe && previousSupport===support && steps.pivotWeight>.75){
        assert.ok(toe.distanceTo(previousToe)<.002);anchored++;
      }
      previousToe=toe;previousSupport=support;
      if(feet.landed!==undefined)transfers++;
      lift=Math.max(lift,feet.ankles[1-support].y-humanFit.ankleY);
    }
    assert.ok(transfers>=1 && anchored>30 && lift>.12);
  }
});

test("attack sectors are symmetric around the player's facing, including across the yaw seam", async () => {
  const { directionalAttack } = await server.ssrLoadModule("/src/wheelingStroke.ts");
  for (const facing of [0, -2.96, 3.12, 4 * Math.PI + .27]) for (const direction of [-1, 1]) {
    for (const [degrees, expected] of [[0,"falling"], [34.9,"falling"], [35,"rising"], [45,"rising"], [90,"rising"],
        [120,"rising"], [124.9,"rising"], [125,"spinning"], [170,"spinning"], [180,"spinning"]]) {
      const world = facing + direction * degrees * Math.PI / 180;
      assert.equal(directionalAttack(facing, Math.atan2(Math.sin(world),Math.cos(world))), expected);
    }
  }
});

test("forward falls and either side rises from both guards, with either blade", async t => {
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const hero = new Figure(false, 0);
  t.after(() => hero.dispose());
  for (const graft of [false, true]) for (const side of [-1, 1]) for (const turn of [0, -.7, .7, -Math.PI / 3, Math.PI / 3, -2.1, 2.1]) {
    const gait = { phase: 0, lean: 0, bank: 0, carry: 0, brace: 0, wheelGuard: true };
    hero.setSwordPoint(graft);
    hero.root.rotation.y = 2.9;
    hero.animate(0, 0, -1, side, 0,moving(gait));
    const heading = hero.root.rotation.y + turn;
    const wheel = gait.wheel = new WheelingStroke(hero.root.rotation.y, heading, side);
    assert.equal(wheel.rising, turn !== 0);
    assert.equal(wheel.turnArc, 0);
    const heights = [];
    for (let tick = 1; tick < 120 && wheel.phase < .67; tick++) {
      wheel.advance(1/60, 0, 0);
      hero.root.rotation.y = wheel.facing;
      hero.animate(tick/60, 0, wheel.phase, side, 0,moving(gait));
      const guard = hero.bladeHeel.getWorldPosition(new Vector3());
      const tip = hero.bladeTip.getWorldPosition(new Vector3());
      const skull = hero.head.node.localToWorld(new Vector3(0, .132, -.015));
      const axis = tip.clone().sub(guard).normalize();
      const along = Math.max(0, Math.min(guard.distanceTo(tip), skull.clone().sub(guard).dot(axis)));
      assert.ok(guard.addScaledVector(axis, along).distanceTo(skull) > .125, "blade crossed the head");
      assert.ok(tip.y > 0, "tip went through the ground");
      if (wheel.phase > .45 && wheel.phase < .64) heights.push(tip.y);
    }
    const rise = heights.at(-1) - heights[0];
    assert.ok(turn ? rise > 1 : rise < -1, `turn ${turn} from ${side} changed height by ${rise}`);
  }
});

test("linked inputs use the planted stance for a step-through and current facing otherwise", async () => {
  const { directionalAttack } = await server.ssrLoadModule("/src/wheelingStroke.ts");
  for (const side of [-1, 1]) for (const hz of [30, 60, 120]) for (const request of [.24,.52,.83]) {
    for (const turn of [0, -1.2, 1.2, -2.45, 2.45]) {
      const wheel = new WheelingStroke(2.8, 2.8, side);
      for (let i=0; i<2; i++) {
        while (wheel.phase < request) wheel.advance(1/hz, 0, 0);
        const current = wheel.rising;
        const heading = wheel.facing + turn;
        const expected = directionalAttack(wheel.stepHeading, heading);
        wheel.link(heading);
        const pass = wheel.pass;
        let pivot = 0;
        for (let tick=0; tick<2*hz && wheel.pass === pass; tick++) {
          assert.equal(wheel.rising, current, "queued swing replaced the current one");
          wheel.advance(1/hz, 0, 0);
          pivot = Math.max(pivot, wheel.turnArc);
        }
        assert.equal(wheel.pass, pass + 1);
        assert.equal(wheel.rising, expected === "rising");
        assert.equal(wheel.spinning, expected === "spinning");
        if (!i) assert.equal(pivot > 0, Math.abs(turn) > 2);
      }
    }
  }
});

test("the initial flick can change sectors before commitment without the turn reclassifying itself", async () => {
  const wheel = new WheelingStroke(0, 0, 1);
  wheel.steer(.8);
  assert.ok(wheel.rising);
  for (let i=0;i<6;i++) { wheel.advance(1/60,0,0); wheel.steer(0); }
  assert.ok(wheel.rising, "a stationary finger must not select a new attack as the body turns");
  while (wheel.phase < .3) wheel.advance(1/60,0,0);
  wheel.steer(-.8);
  assert.ok(wheel.rising, "late steering changes aim only");
  wheel.link(wheel.facing);
  wheel.steer(Math.PI/2);
  while (!wheel.pass && wheel.phase < 1) wheel.advance(1/60,0,0);
  assert.ok(wheel.rising, "the linked flick should use its corrected bearing");
});

test("the Footwork comparison never winds extra turns into either full spin", async () => {
  const { directionalAttack } = await server.ssrLoadModule("/src/wheelingStroke.ts");
  for (const side of [-1, 1]) for (const aim of [-2.4, 2.4, Math.PI]) for (const request of [4, 27, 52]) {
    const wheel = new WheelingStroke(0, aim, side, false);
    const travel = [0,0];
    let next;
    for (let tick=0; tick<300 && wheel.phase<1; tick++) {
      if (tick >= request && tick < request + 3) {
        next = directionalAttack(wheel.facing, aim);
        wheel.link(aim);
      }
      const before = wheel.facing;
      wheel.advance(1/60, 0, 0);
      travel[wheel.pass] += Math.abs(wheel.facing - before);
    }
    assert.equal(wheel.pass, 1);
    assert.ok(Math.abs(travel[0]-2*Math.PI) < .001, "the first spin must finish through the target");
    assert.equal(wheel.spinning, next === "spinning");
    if (wheel.spinning) assert.ok(Math.abs(travel[1]-2*Math.PI) < .001);
    else {
      assert.ok(travel[1] <= Math.PI + .03);
      assert.ok(Math.cos(wheel.facing - aim) > .999);
    }
  }
});

test("wheeling cuts carry blade velocity through each shoulder and settle after the last input", async () => {
  const aims = [0, 1, Math.PI];
  for (const side of [-1, 1]) for (const aim of aims) for (const next of aims) {
    const sample = (phase, flank) => {
      const wheel = new WheelingStroke(0, flank === side ? aim : next, flank);
      wheel.phase = phase;
      return wheel.blade(new Vector3(), flank, 2.16, .94);
    };
    const endpoint = sample(1, side);
    assert.ok(endpoint.distanceTo(sample(0, -side)) < 1e-8);
    const before = endpoint.clone().sub(sample(.999, side)).multiplyScalar(1000);
    const after = sample(.001, -side).sub(endpoint).multiplyScalar(1000);
    assert.ok(before.length() > 1 && before.angleTo(after) < .07);
    if (aim === Math.PI) assert.ok(sample(.23, side).y > .4, "raise the blade clear during the step");
    else assert.ok(sample(.23, side).z > .6);
    assert.ok(sample(.58, side).z < -.85);
  }
  for (const hz of [30, 60, 120]) {
    const wheel = new WheelingStroke(0, 0, 1);
    let time = 0;
    while (wheel.phase < 1 && time < 5) {
      if (time > .5 && time < .8) wheel.link(0);
      wheel.advance(1/hz, 0, 0);
      time += 1/hz;
    }
    assert.equal(wheel.pass, 1, "repeated requests before one crossing get one follow-up");
    assert.equal(wheel.phase, 1);
    assert.ok(time > 2.4 && time < 2.7);
  }
});

test("all four wheels build speed into contact without rushing the whole pass", async () => {
  for (const side of [-1, 1]) for (const arc of ["rising", "falling"]) for (const hz of [30, 60, 120]) {
    const wheel = new WheelingStroke(0, arc === "rising" ? 1 : 0, side);
    const blade = () => wheel.blade(new Vector3(), side, 2.16, .94);
    let last = blade(), time = 0, approach = 0, peak = 0, peakAt = 0;
    while (wheel.phase < 1 && time < 2) {
      const start = wheel.phase;
      wheel.advance(1/hz, 0, 0);
      assert.ok(wheel.phase >= start);
      const axis = blade(), speed = axis.angleTo(last) * hz;
      const phase = .5 * (start + wheel.phase);
      if (phase > .35 && phase < .43) approach = Math.max(approach, speed);
      if (speed > peak) { peak = speed; peakAt = phase; }
      last = axis;
      time += 1/hz;
    }
    assert.ok(peakAt > .50 && peakAt < .61, `peak at ${peakAt} on side ${side}`);
    assert.ok(approach > 0 && peak > 2 * approach);
    assert.ok(time > 1.30 && time < 1.45);
  }
});

const spinEdge = 125 * Math.PI / 180;
const rearAims = [-spinEdge, Math.PI, spinEdge];
test("default rear strikes turn onto the aim and repeated presses return from that stance",async()=>{
  for(const side of [-1,1])for(const offset of rearAims)for(const hz of [30,60,120]){
    const start=-side*2.6, target=start+offset;
    const wheel=new WheelingStroke(start,target,side);
    const turn=wheel.turnArc;
    assert.ok(wheel.passing && turn<=2*Math.PI-spinEdge+.001);
    let linked=false, distance=0;
    for(let i=0;i<4*hz;i++){
      const prev=wheel.facing;
      wheel.advance(1/hz,0,0);
      distance+=Math.abs(wheel.facing-prev);
      if(!linked && wheel.phase>.22){
        wheel.link(target);wheel.link(target);linked=true;
      }
      if(wheel.pass===1)assert.equal(wheel.spinning,false);
      if(wheel.phase===1)break;
    }
    assert.equal(wheel.pass,1);
    assert.ok(Math.abs(distance-turn)<.001);
    assert.ok(Math.cos(wheel.facing-target)>.99999);
  }
});

test("default rear strikes sweep the posed blade through the target only after the passing step",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const { cutProgress, swordContactInterval }=await server.ssrLoadModule("/src/motion.ts");
  const { BladeSweepPath, SwordHitbox }=await server.ssrLoadModule("/src/swordHitbox.ts");
  const hero=new Figure(false,0), boots=hero.feet.map(f=>f.node);
  t.after(()=>hero.dispose());
  const path=new BladeSweepPath(),box=new SwordHitbox(),interval=new Vector2();
  for(const side of [-1,1])for(const aim of rearAims){
    const wheel=new WheelingStroke(0,aim,side),slash=new SlashSteps(),bladeTurn=new BladeTurn();
    const gait={phase:0,lean:0,carry:0,brace:0,wheelGuard:true};
    const dt=1/60,forward=new Vector3(-Math.sin(aim),0,-Math.cos(aim));
    hero.root.rotation.y=0;
    hero.root.position.set(0,0,0);
    hero.animate(0,0,-1,side,0,moving(gait));
    slash.begin(boots,0,0,side);
    Object.assign(gait,{wheel,slash,bladeTurn});
    let hit=false,opening=0,turning=false;
    let chamber=0, brace=0, finish=0;
    const target=forward.clone().multiplyScalar(2.3).setY(1.16);
    for(let i=1;i<120 && wheel.phase<1;i++){
      hero.bladeHeel.updateWorldMatrix(true,false);
      const prev=wheel.phase,from=hero.bladeHeel.matrixWorld.clone();
      bladeTurn.begin(from,dt,wheel.facing);
      wheel.advance(dt,0,0,slash.pivotWeight*(2*slash.pivotFeet.supportLoad-1));
      if(Math.abs(wheel.yawRate)>1.15)slash.beginPivot(hero.root,boots,wheel.yawRate,wheel);
      hero.root.rotation.y=wheel.facing;
      hero.root.position.addScaledVector(forward,(cutProgress(wheel.phase)-cutProgress(prev))*slash.passDistance(0));
      slash.updatePivot(hero.root,dt,Math.abs(wheel.yawRate)>.3,wheel.handWeight,wheel);
      gait.spin=Math.max(-1,Math.min(1,wheel.yawRate/7));
      hero.animate(i*dt,0,wheel.phase,side,0,moving(gait));
      hero.bladeHeel.updateWorldMatrix(true,false);
      const grip=hero.palmAt(1,new Vector3()), support=hero.palmAt(0,new Vector3());
      const onHilt=hero.weapon.node.worldToLocal(support.clone());
      assert.ok(Math.hypot(onHilt.x,onHilt.z)<.008 && onHilt.y<-.17 && onHilt.y>-.26);
      const shoulder=hero.arms[1].node.getWorldPosition(new Vector3());
      assert.ok(grip.distanceTo(shoulder)<.585,"the sword arm locked out during the turn");
      const ribs=hero.spine.node.rotation.y*side;
      const belt=hero.bones[0].node.rotation.y*side;
      const brow=hero.head.node.localToWorld(new Vector3(0,.14,-.08));
      if (wheel.phase<.48 && Math.min(grip.y,support.y)>brow.y && belt>.16 && ribs<-.24 &&
          hero.head.node.rotation.y*side>.45) chamber+=dt;
      if (wheel.phase>.57 && wheel.phase<.71) {
        const stance=boots.map(b=>b.getWorldPosition(new Vector3()));
        const step=stance[Number(side>0)].sub(stance[Number(side<0)]);
        if (step.dot(forward)>.30 && step.length()>.60 && slash.pivotFeet.beat===2) brace+=dt;
      }
      if (wheel.phase>.62 && grip.y<shoulder.y-.20 && ribs>belt+.28) finish+=dt;
      if(!swordContactInterval(prev,wheel.phase,undefined,interval,wheel.passing))continue;
      assert.ok(slash.pivotFeet.beat>=1,"a foot must land before the blade goes live");
      turning ||= Math.abs(wheel.yawRate)>1;
      path.trace(from,hero.bladeHeel.matrixWorld,interval,dt,(a,b)=>{
        box.sweep(a,b);
        hit ||= box.closestPointToPoint(target,new Vector3()).distanceTo(target)<.22;
        for(const point of box.corners){
          const reach=point.clone().sub(hero.root.position).setY(0);
          if(reach.length()>1)opening=Math.max(opening,reach.normalize().angleTo(forward));
        }
      });
    }
    assert.ok(chamber>.08,"lift both hands over the brow as the hips lead the shoulders");
    assert.ok(brace>.06,"plant the passing foot forward in a wide stance through contact");
    assert.ok(finish>.06,"the shoulders should unwind over the plant into a low catch");
    assert.ok(hit && turning,"strike should land as the body finishes turning");
    assert.ok(opening<Math.PI/2,`blade hit outside the intended half-plane at ${opening}`);
    assert.ok(Math.cos(hero.root.rotation.y-aim)>.99999);
  }
});

test("the Footwork comparison transfers weight and completes one revolution", async () => {
  for (const side of [-1, 1]) for (const offset of rearAims) for (const hz of [30, 60, 120]) {
    const facing = -side * 2.6, target = facing + offset;
    const root = new Object3D(), boots = [new Object3D(), new Object3D()];
    root.rotation.y = facing;
    for (const [i, boot] of boots.entries()) {
      boot.position.set(i ? .2 : -.2, .08, 0);
      root.add(boot);
    }
    const corrected = new WheelingStroke(facing, target, side, false);
    corrected.steer(facing - target);
    assert.equal(corrected.turnArc, 0, "an immediate correction back to center must not add a lap");

    const wheel = new WheelingStroke(facing, target, side, false), steps = new SlashSteps();
    assert.ok(wheel.spinning && !wheel.rising);
    steps.begin(boots, 0, 0, side);
    const plants = [];
    let contact, peak = 0;
    for (let tick = 0; tick < 2 * hz && wheel.phase < 1; tick++) {
      const previous = wheel.facing;
      wheel.advance(1/hz, 0, 0, steps.pivotWeight * (2 * steps.pivotFeet.supportLoad - 1));
      assert.ok(side * (wheel.facing-previous) >= -1e-8, "the spin reversed");
      if (Math.abs(wheel.yawRate) > 1.15) steps.beginPivot(root, boots, wheel.yawRate, wheel);
      root.rotation.y = wheel.facing;
      steps.updatePivot(root, 1/hz, Math.abs(wheel.yawRate) > .3, wheel.handWeight, wheel);
      peak = Math.max(peak, Math.abs(wheel.yawRate));
      if (!contact && wheel.phase >= .5) {
        contact = {rate: Math.abs(wheel.yawRate), tick};
        assert.ok(Math.cos(wheel.facing - target) > .90, "the pivot missed the requested bearing");
        assert.ok(steps.pivotWeight > .85);
      }
      if (steps.pivotFeet.landed !== undefined && steps.pivotWeight > .6)
        plants.push({foot:steps.pivotFeet.landed, tick});
    }
    assert.ok(contact.rate > 7 && contact.rate > peak * .64, "turned before swinging");
    assert.deepEqual(plants.map(p=>p.foot), side > 0 ? [0, 1, 0] : [1, 0, 1]);
    // At the closest diagonal the blade reaches its target just before
    // the first foot lands. A straight rear strike passes between plants.
    assert.ok(plants[0].tick <= contact.tick + Math.ceil(.04 * hz));
    if (offset === Math.PI) assert.ok(plants[0].tick < contact.tick && plants[1].tick > contact.tick);
    assert.ok(plants[2].tick > contact.tick + .25 * hz);
    assert.ok(Math.abs(wheel.facing - facing - side * 2 * Math.PI) < .001);
    assert.ok(wheel.turnSettled);
  }
});

test("the Footwork comparison sweeps the target at belt height while spinning", async t => {
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const hero = new Figure(false, 0), boots = hero.feet.map(foot => foot.node), dt = 1/60;
  t.after(() => hero.dispose());
  for (const side of [-1, 1]) for (const aim of rearAims) for (const graft of [false, true]) {
    const wheel = new WheelingStroke(0, aim, side, false), slash = new SlashSteps(), bladeTurn = new BladeTurn();
    const gait = { phase: 0, lean: 0, carry: 0, brace: 0 };
    hero.setSwordPoint(graft);
    hero.root.rotation.y = 0;
    hero.animate(0, 0, -1, side, 0,moving(gait));
    slash.begin(boots, 0, 0, side);
    Object.assign(gait, { wheel, slash, bladeTurn });
    let closest = Infinity, crossingSpeed = 0;
    for (let i = 1; i <= 120 && wheel.phase < 1; i++) {
      hero.bladeHeel.updateWorldMatrix(true, false);
      bladeTurn.begin(hero.bladeHeel.matrixWorld, dt, wheel.facing);
      wheel.advance(dt, 0, 0, slash.pivotWeight * (2 * slash.pivotFeet.supportLoad - 1));
      if (Math.abs(wheel.yawRate) > 1.15) slash.beginPivot(hero.root, boots, wheel.yawRate, wheel);
      hero.root.rotation.y = wheel.facing;
      slash.updatePivot(hero.root, dt, Math.abs(wheel.yawRate) > .3, wheel.handWeight, wheel);
      gait.spin = wheel.yawRate / 7;
      hero.animate(i * dt, 0, wheel.phase, side, 0,moving(gait));
      const tip = hero.bladeTip.getWorldPosition(new Vector3());
      assert.ok(tip.y > 0, "the sweep clipped the ground");
      for (const hand of [0, 1]) {
        const grip = hero.weapon.node.worldToLocal(hero.palmAt(hand, new Vector3()));
        assert.ok(Math.hypot(grip.x, grip.z) < .008, "a hand separated from the grip");
      }
      if (wheel.phase < .36 || wheel.phase > .64) continue;
      assert.ok(tip.y > .7 && tip.y < 1.45, `sweep left belt height at ${tip.y}`);
      const error = Math.acos(Math.cos(Math.atan2(-tip.x, -tip.z) - aim));
      if (error < closest) {
        closest = error;
        crossingSpeed = side * wheel.yawRate;
      }
    }
    assert.ok(closest < .2 && crossingSpeed > 7, "the rig turned and then swung");
  }
});

test("the wheeling blade crosses the requested bearing from either guard, including after a drag", async t => {
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const hero = new Figure(false, 0);
  t.after(() => hero.dispose());
  const dt = 1/120;
  for (const side of [-1, 1]) for (const heading of [-1.57, 1.57, 2.7]) for (const drag of [false, true]) {
    const wheel = new WheelingStroke(.42, drag ? .42 : heading, side);
    const gait = { wheel, phase: 0, carry: 0, brace: 0, lean: 0 };
    let closest = Math.PI;
    for (let frame = 0; frame < 240 && wheel.phase < .61; frame++) {
      if (drag && frame === 32) wheel.steer(heading - .42);
      wheel.advance(dt, 0, 0);
      hero.root.rotation.y = wheel.facing;
      hero.animate(frame * dt, 0, wheel.phase, side, 0,moving(gait));
      if (wheel.phase >= .49 && wheel.phase <= .61) {
        const tip = hero.bladeTip.getWorldPosition(new Vector3()).sub(hero.root.position);
        const error = Math.atan2(-tip.x, -tip.z) - heading;
        closest = Math.min(closest, Math.abs(Math.atan2(Math.sin(error), Math.cos(error))));
      }
    }
    assert.ok(closest < .22, `tip missed bearing ${heading} from guard ${side} (drag=${drag})`);
  }
});

test("linked wheels reverse the visible sweep without resetting the body between passes", async t => {
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const { cutProgress } = await server.ssrLoadModule("/src/motion.ts");
  const hero = new Figure(false, 0), boots = hero.feet.map(foot => foot.node);
  t.after(() => hero.dispose());
  const wheel = new WheelingStroke(0, 0, 1);
  const slash = new SlashSteps(), bladeTurn = new BladeTurn();
  const gait = { phase: 0, lean: 0, carry: 0, brace: 0 };
  hero.animate(0, 0, -1, 1, 0,moving(gait));
  slash.begin(boots, 0, 0, 1);
  Object.assign(gait, { wheel, slash, bladeTurn });
  const crossings = [];
  let lastX, lastHands, links = 0, time = 0;
  const dt = 1 / 120;
  for (let i = 1; i < 600 && wheel.phase < 1; i++) {
    const pass = wheel.pass, phase = wheel.phase;
    if (phase > .56 && pass < 2) wheel.link(0);
    hero.bladeHeel.updateWorldMatrix(true, false);
    bladeTurn.begin(hero.bladeHeel.matrixWorld, dt);
    wheel.advance(dt, 0, 0);
    const side = wheel.pass % 2 ? -1 : 1;
    if (pass !== wheel.pass) slash.begin(boots, 0, 0, side, true);
    hero.root.position.z -= slash.passDistance(0) * (cutProgress(wheel.phase) - cutProgress(pass === wheel.pass ? phase : 0));
    time += dt;
    hero.animate(time, 0, wheel.phase, side, 0,moving(gait));
    const tip = hero.bladeTip.getWorldPosition(new Vector3()).sub(hero.root.position);
    if (tip.z < -1 && lastX * tip.x < 0) crossings.push(Math.sign(tip.x));
    lastX = tip.x;
    const hands = [0, 1].map(index => hero.palmAt(index, new Vector3()));
    const elbows = hero.forearms.map(bone => bone.node.getWorldPosition(new Vector3()));
    assert.ok(elbows[0].distanceTo(elbows[1]) > .24, "elbows collapsed across the chest");
    if (wheel.pass !== pass) {
      assert.ok(hero.bones[0].node.position.y < .95, "knees locked at the link");
      assert.ok(hands.every((hand, j) => hand.distanceTo(lastHands[j]) < .025), "hands popped back to rest");
      links++;
    }
    lastHands = hands;
  }
  assert.equal(links, 2);
  assert.deepEqual(crossings, [-1, 1, -1]);
  assert.equal(wheel.phase, 1);

  // Wait in the left guard long enough for the elbow swivel to settle.
  for (let frame = 0; frame < 60; frame++) {
    time += dt;
    hero.animate(time, 0, -1, -1, 0, { phase: 0, lean: 0, bank: 0, wheelGuard: true });
    const elbows = hero.forearms.map(bone => bone.node.getWorldPosition(new Vector3()));
    assert.ok(elbows[0].distanceTo(elbows[1]) > .24);
    const shaft = new Vector3(0, 1, 0).applyQuaternion(hero.weapon.node.getWorldQuaternion(new Quaternion()));
    for (const [index, joint] of elbows.entries()) {
      const forearm = hero.palmAt(index, new Vector3()).sub(joint).normalize();
      assert.ok(Math.abs(shaft.dot(forearm)) < .57, "wrist folded after the last wheel");
    }
  }
});

test("a slowing wheel finishes the airborne step after the cursor stops", async () => {
  const root = new Object3D(), boots = [new Object3D(), new Object3D()];
  for (const [i, boot] of boots.entries()) {
    boot.position.set(i ? .2 : -.2, .08, 0);
    root.add(boot);
  }
  for (const direction of [-1, 1]) {
    const steps = new SlashSteps();
    root.rotation.y = 0;
    steps.begin(boots, 0, 0, direction);
    steps.beginPivot(root, boots, direction, new WheelingStroke(0, 0, 1));
    let touchdown = false;
    for (let tick = 0; tick < 100; tick++) {
      if (tick < 25) root.rotation.y += direction * .04;
      steps.updatePivot(root, 1/120, tick < 25, 1);
      if (tick >= 25 && steps.pivotFeet.landed !== undefined) {
        assert.ok(steps.pivotWeight > .8, "step faded out in mid-air");
        touchdown = true;
      }
    }
    assert.ok(touchdown);
    assert.equal(steps.pivotWeight, 0);
  }
});

test("continuing to sprint after a wheel hands the feet back to the running stride", async () => {
  for (const hz of [30, 60, 120]) {
    const root = new Object3D(), boots = [new Object3D(), new Object3D()];
    root.add(...boots);
    const steps = new SlashSteps();
    steps.begin(boots, 0, 7.5, 1);
    steps.beginPivot(root, boots, 1, new WheelingStroke(0, 0, 1));
    for (let tick = 0; tick < hz; tick++) {
      const turning = tick < hz / 3;
      root.position.z -= 7.5 / hz;
      if (turning) root.rotation.y += 5 / hz;
      steps.updatePivot(root, 1/hz, turning, 1);
      if (tick === Math.floor(hz / 4)) assert.ok(steps.pivotWeight > .8);
    }
    assert.equal(steps.pivotWeight, 0, `running kept the attack open at ${hz} Hz`);
  }
});

test("the upward wheel inverts during a planted turn and rises clear of the ground with either blade", async t => {
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const { greatsword } = await server.ssrLoadModule("/src/greatsword.ts");
  const hero = new Figure(false, 0), boots = hero.feet.map(foot => foot.node), dt = 1/120;
  t.after(() => hero.dispose());
  for (const graft of [false, true]) for (const speed of [0, 1]) {
    hero.setSwordPoint(graft);
    hero.root.rotation.y = 0;
    const wheel = new WheelingStroke(0, -.56 * Math.PI, 1);
    const steps = new SlashSteps(), bladeTurn = new BladeTurn();
    const gait = { phase: 0, lean: .42 * speed, bank: 0, travelAngle: 0, carry: 0, brace: speed };
    hero.animate(0, speed, -1, 1, 0,moving(gait));
    Object.assign(gait, { wheel, slash: steps, bladeTurn });
    steps.begin(boots, 0, speed * 7.5, 1);
    let lastGrip, raisedDuringTurn = 0, low = Infinity, crossedHigh = -Infinity, transfers = 0;
    let overhead = 0, acrossHip = 0, hipsLeading = 0, chestFollowing = 0;
    for (let i = 1; i < 420 && wheel.phase < 1; i++) {
      if (i === 78) {
        wheel.link(-.74 * Math.PI);
      }
      const pass = wheel.pass;
      hero.bladeHeel.updateWorldMatrix(true, false);
      bladeTurn.begin(hero.bladeHeel.matrixWorld, dt, hero.root.rotation.y);
      wheel.advance(dt, gait.carry, gait.brace, steps.pivotWeight * (2 * steps.pivotFeet.supportLoad - 1));
      const side = wheel.pass ? -1 : 1;
      if (pass !== wheel.pass) steps.begin(boots, gait.phase, speed * 7.5, side, true);
      if (Math.abs(wheel.yawRate) > 1.15) steps.beginPivot(hero.root, boots, wheel.yawRate, wheel);
      hero.root.rotation.y = wheel.facing;
      steps.updatePivot(hero.root, dt, Math.abs(wheel.yawRate) > .3, wheel.handWeight, wheel);
      if (steps.pivotFeet.landed !== undefined && steps.pivotWeight > .6) transfers++;
      gait.spin = wheel.yawRate / 7;
      gait.phase += .09 * speed;
      gait.travelAngle = -wheel.facing;
      hero.animate(i * dt, speed, wheel.phase, side, 0,moving(gait));
      const grip = hero.palmAt(1, new Vector3()), tip = hero.bladeTip.getWorldPosition(new Vector3());
      const support = hero.palmAt(0, new Vector3());
      const pointOnHilt = y => hero.weapon.node.localToWorld(new Vector3(0, y, 0));
      const onHilt = hero.weapon.node.worldToLocal(support.clone());
      assert.ok(Math.hypot(onHilt.x, onHilt.z) < .008 && onHilt.y < -.17 && onHilt.y > -.26);
      assert.ok(tip.y > 0, "the grounded blade clipped through the terrain");
      if (lastGrip) assert.ok(lastGrip.distanceTo(grip) < .12, "hilt hopped between frames");
      lastGrip = grip;
      if (side > 0) {
        const pommel = pointOnHilt(greatsword.pommel);
        const brow = hero.head.node.localToWorld(new Vector3(0, .12, -.08));
        if (pommel.y > brow.y && pommel.y - tip.y > 1 && steps.pivotWeight > .65) raisedDuringTurn += dt;
        const belt = hero.bones[0].node.rotation.y, ribs = hero.spine.node.rotation.y;
        if (wheel.phase < .45 && belt > .20 && ribs < -.12) hipsLeading += dt;
        if (wheel.phase > .45 && wheel.phase < .75 && ribs > belt + .25) chestFollowing += dt;
        const crown = hero.head.node.localToWorld(new Vector3(0, .248, 0));
        const elbows = hero.forearms.map(bone => bone.node.getWorldPosition(new Vector3()));
        if (Math.min(grip.y, support.y) > crown.y + .01 && grip.y - tip.y > .75 &&
            onHilt.y < -.215 && elbows[0].distanceTo(elbows[1]) > .26) overhead += dt;
        const nearGuard = hero.root.worldToLocal(grip.clone()), nearPommel = hero.root.worldToLocal(support.clone());
        if (wheel.phase > .5 && onHilt.y < -.24 && nearGuard.x < -.16 && nearPommel.x > nearGuard.x + .07 &&
            nearPommel.y < nearGuard.y - .045 && nearPommel.y < hero.bones[0].node.position.y + .21) acrossHip += dt;
        const skull = hero.head.node.localToWorld(new Vector3(0, .132, -.015));
        const guard = pointOnHilt(greatsword.heel), axis = tip.clone().sub(guard).normalize();
        const along = Math.max(0, Math.min(guard.distanceTo(tip), skull.clone().sub(guard).dot(axis)));
        assert.ok(guard.addScaledVector(axis, along).distanceTo(skull) > .125, "blade crossed the head");
        if (wheel.phase < .46) low = Math.min(low, tip.y);
        if (wheel.phase > .54 && wheel.phase < .66) crossedHigh = Math.max(crossedHigh, tip.y);
      }
    }
    if (!speed) assert.ok(hipsLeading > .065 && chestFollowing > .065, "the belt leads the turn and the chest follows through");
    assert.ok(raisedDuringTurn > .14 && crossedHigh - low > 1.10);
    assert.ok(overhead > .12 && acrossHip > .05, "show both the overhead wheel and the crossed-body finish");
    assert.ok(transfers > 0 && wheel.pass === 1 && wheel.turnSettled);
  }
});

test("all four wheeling cuts present a cutting edge through the front of a moving turn", async t => {
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const hero = new Figure(false, 0);
  t.after(() => hero.dispose());
  for (const hz of [30, 60, 120]) for (const graft of [false, true]) for (const arc of ["rising", "falling"]) {
    hero.setSwordPoint(graft);
    const wheel = new WheelingStroke(0, arc === "rising" ? -.56 * Math.PI : -.6, 1);
    const gait = { wheel, phase: 0, lean: .33, bank: 0, carry: .65, brace: 0 };
    const frontSamples = [0, 0];
    let previous;
    for (let tick = 0; tick < 4 * hz && wheel.phase < 1; tick++) {
      if (tick === Math.round(.72 * hz)) {
        wheel.link(wheel.facing + (arc === "rising" ? .45 : 1.45));
      }
      wheel.advance(1 / hz, gait.carry, 0);
      hero.root.position.z -= 4 / hz;
      hero.root.rotation.y = wheel.facing;
      gait.phase += 8 / hz;
      hero.animate(tick / hz, .8, wheel.phase, wheel.pass ? -1 : 1, 0,moving(gait));
      const weapon = hero.weapon.node;
      const sample = weapon.localToWorld(new Vector3(0, .72 * hero.bladeTip.position.y, 0));
      const orientation = weapon.getWorldQuaternion(new Quaternion());
      const shaft = new Vector3(0, 1, 0).applyQuaternion(orientation);
      const forward = new Vector3(0, 0, -1).applyQuaternion(hero.root.quaternion);
      if (previous && shaft.dot(forward) > .35) {
        const motion = sample.clone().sub(previous).projectOnPlane(shaft);
        if (motion.length() * hz > 2) {
          const edge = new Vector3(1, 0, 0).applyQuaternion(orientation);
          assert.ok(Math.abs(edge.dot(motion.normalize())) > Math.cos(Math.PI / 8),
            `flat led the forward cut on pass ${wheel.pass} at ${hz} Hz`);
          frontSamples[wheel.pass]++;
        }
      }
      previous = sample;
    }
    assert.ok(frontSamples.every(count => count > hz * .12), "both cuts crossed in front");
  }
});

test("a moving guard can strafe and retreat without reversing the boots or crossing knees", async t => {
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const { combatCadence, recoverFacing, sprintSpeed, stepFrequency } = await server.ssrLoadModule("/src/motion.ts");
  const hero = new Figure(false, 0);
  t.after(() => hero.dispose());
  const boots = hero.feet.map(b => b.node), hip = hero.bones[0].node;
  const forward = node => new Vector3(0,0,-1).applyQuaternion(node.getWorldQuaternion(new Quaternion())).setY(0).normalize();
  const position = node => node.getWorldPosition(new Vector3());
  const dt = 1/60;
  for (const dir of [-1,1]) for (const angle of [Math.PI/2, .75*Math.PI, Math.PI-.001]) {
    const travel = dir*angle, move = new Vector3(-Math.sin(travel),0,-Math.cos(travel));
    const wheel = new WheelingStroke(0,0,dir), slash = new SlashSteps();
    const gait = {phase:dir>0 ? Math.PI : 0, lean:0, bank:0, brace:0, carry:0, wheel, slash};
    hero.root.rotation.y = 0;
    hero.root.position.set(0,0,0);
    hero.animate(0,0,-1,dir,0);
    slash.begin(boots,gait.phase,0,dir);
    const last = boots.map(forward), lifted = [false,false];
    for (let frame=1; frame<=125; frame++) {
      const speed = Math.min(.72, Math.max(0,frame-16)*.012);
      const active = wheel.phase < 1;
      if (active) wheel.advance(dt,0,0);
      else {
        gait.wheel = gait.slash = undefined;
        gait.wheelGuard = true;
        hero.root.rotation.y = recoverFacing(hero.root.rotation.y,travel,dt);
      }
      hero.root.position.addScaledVector(move, speed*sprintSpeed*dt);
      gait.travelAngle = travel - hero.root.rotation.y;
      const cadence = combatCadence(gait.travelAngle,speed);
      gait.strideScale = 1/cadence;
      gait.lean = .42*speed;
      if (speed) gait.phase += dt * cadence * stepFrequency(speed);
      hero.animate(frame*dt,speed,active ? wheel.phase : -1,active ? dir : -dir,0,moving(gait));
      const belt = forward(hip), right = new Vector3(-belt.z,0,belt.x);
      assert.ok(belt.angleTo(forward(hero.spine.node)) < 1, "waist over-rotated");
      for (const pair of [boots, hero.shins.map(b=>b.node)]) {
        assert.ok(position(pair[1]).sub(position(pair[0])).dot(right) > .035, "legs crossed");
      }
      for (const [i,boot] of boots.entries()) {
        const toe = forward(boot);
        assert.ok(belt.angleTo(toe) < 1.1, "boot faced away from the pelvis");
        assert.ok(toe.angleTo(last[i]) < .32, "boot snapped as facing unlocked");
        last[i] = toe;
        if (active && speed > .25 && position(boot).y > .15) lifted[i] = true;
      }
    }
    assert.ok(lifted.every(Boolean), "both feet must step while attacking");
    assert.ok(Math.abs(hero.root.rotation.y-travel) < .06, "return to the running direction");
  }
});

test("a short linked redirect lands its positioning step and carries the plant through the next pass", async t => {
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const { cutProgress } = await server.ssrLoadModule("/src/motion.ts");
  const hero = new Figure(false,0), boots = hero.feet.map(b => b.node);
  t.after(() => hero.dispose());
  const pose = boot => boot.getWorldPosition(new Vector3());
  for (const dir of [-1,1]) for (const hz of [30,60,120]) {
    const dt = 1/hz, wheel = new WheelingStroke(0,0,1), steps = new SlashSteps();
    const gait = {phase:0, lean:0, bank:0, carry:0, brace:0, wheel, slash:steps};
    hero.root.position.set(0,0,0);
    hero.root.rotation.y=0;
    hero.animate(0,0,-1,1,0);
    steps.begin(boots,0,0,1);
    let side=1, raised=false, planted=false, redirected=false;
    for (let i=1;i<=2*hz;i++) {
      if (!redirected && wheel.phase>.58) {
        wheel.link(.40*dir);
        redirected=true;
      }
      const prev = boots.map(pose), pass = wheel.pass, phase = wheel.phase;
      wheel.advance(dt,0,0,steps.pivotWeight*(2*steps.pivotFeet.supportLoad-1));
      if (wheel.pass!==pass) {
        side *= -1;
        steps.begin(boots,0,0,side,true);
      }
      if (Math.abs(wheel.yawRate)>1.15) steps.beginPivot(hero.root,boots,wheel.yawRate,wheel);
      hero.root.rotation.y = wheel.facing;
      const advance = steps.passDistance(0)*(cutProgress(wheel.phase)-cutProgress(wheel.pass===pass ? phase : 0));
      hero.root.translateZ(-advance);
      steps.updatePivot(hero.root,dt,Math.abs(wheel.yawRate)>.3,wheel.handWeight, wheel);
      gait.spin = wheel.yawRate / 7;
      hero.animate(i*dt,0,wheel.phase,side,0,moving(gait));
      if (steps.pivotWeight>.5) {
        const feet=steps.pivotFeet;
        if (pose(boots[1-feet.support]).y > .14) raised=true;
        if (raised && feet.landed!==undefined) planted=true;
      }
      if (pass!==wheel.pass) for (const [j,boot] of boots.entries())
        assert.ok(pose(boot).distanceTo(prev[j]) < 5*dt, "linked step jumped back to a stale contact");
    }
    assert.ok(planted && wheel.pass===1, "finish the step even when the angle is too small for a spin");
  }
});

test("vertical aim follows the intended target's posed head and ignores the flanks", async t => {
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const { lowCut, veryLowCut, verticalAim } = await server.ssrLoadModule("/src/verticalAim.ts");
  const { monkeyForm } = await server.ssrLoadModule("/src/bestiary.ts");
  const monkey = new Figure(true, monkeyForm), goat = new Figure(true, 2);
  t.after(() => { monkey.dispose(); goat.dispose(); });
  const { headCenter } = await server.ssrLoadModule("/src/beastPose.ts");
  const beasts = [monkey, goat], low = 0, tall = 1, origin = new Vector3();
  const place = i => beasts[i].root.position, skull = i => headCenter(beasts[i].animal, new Vector3()).y;
  const aim = (...targets) => verticalAim(origin, 0, 3.45, targets, place, skull);
  monkey.root.position.set(0, 0, -2);
  monkey.animate(0, 0, -1, 1, 0);
  assert.equal(aim(low), lowCut);
  monkey.act.throwPhase = .17;
  monkey.animate(0, 0, .17, 1, 0);
  assert.equal(aim(low), veryLowCut);
  goat.root.position.set(0, 0, -2.1);
  goat.animate(0, 0, -1, 1, 0);
  monkey.root.position.x = .6;
  assert.equal(aim(low, tall), 0);
  assert.equal(aim(tall, low), 0);
  monkey.root.position.set(0, 0, -4);
  assert.equal(aim(low), 0);
  monkey.root.position.set(0, 0, 2);
  assert.equal(aim(low), 0);
  assert.equal(verticalAim(origin, Math.PI, 3.45, [low], place, skull), veryLowCut);
});

test("vertical aim picks one of three heights and lets go at the edges", async () => {
  const { lowCut, veryLowCut, verticalAim } = await server.ssrLoadModule("/src/verticalAim.ts");
  const aim = (height, distance, bearing = 0, reach = 3.45) => verticalAim(new Vector3(), 0, reach, [1],
    () => new Vector3(-Math.sin(bearing) * distance, 0, -Math.cos(bearing) * distance), () => height);
  const heights = new Set();
  for (let height = 0; height < 4; height += .05) for (let distance = 1; distance < 2.9; distance += .1) heights.add(aim(height, distance));
  assert.deepEqual([...heights].sort(), [0, lowCut, veryLowCut]);
  assert.equal(aim(1.1, 3.8), 0, "out of reach of the original sword");
  assert.equal(aim(1.1, 3.8, 0, 4.5), veryLowCut, "within reach of the graft");
  assert.equal(aim(.84, 2, 33 * Math.PI / 180), 0, "too far to the side");
  const partial = aim(.84, 2, 24 * Math.PI / 180);
  assert.ok(partial > 0 && partial < veryLowCut);
});

// One falling cut at a beast, a monkey unless told otherwise, through the real aim, pose and steel.
async function fallingCuts(t, form) {
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const { verticalAim } = await server.ssrLoadModule("/src/verticalAim.ts");
  const { monkeyForm } = await server.ssrLoadModule("/src/bestiary.ts");
  const { cutProgress, swordContactInterval } = await server.ssrLoadModule("/src/motion.ts");
  const { BladeSweepPath, SwordHitbox } = await server.ssrLoadModule("/src/swordHitbox.ts");
  const { skinOf } = await server.ssrLoadModule("/src/skeleton.ts");
  const { headCenter } = await server.ssrLoadModule("/src/beastPose.ts");
  const hero = new Figure(false, 0), monkey = new Figure(true, form ?? monkeyForm);
  t.after(() => { hero.dispose(); monkey.dispose(); });
  const path = new BladeSweepPath(), box = new SwordHitbox(), interval = new Vector2();
  const dt = 1/60, place = () => monkey.root.position, skull = () => headCenter(monkey.animal, new Vector3()).y;
  return ({ side, distance = 2, bearing = 0, pose = -1, enabled = true, graft = false, afterLock }) => {
    hero.setSwordPoint(graft);
    monkey.root.position.set(-Math.sin(bearing) * distance, 0, -Math.cos(bearing) * distance);
    monkey.root.rotation.y = Math.PI;
    monkey.act.throwPhase = pose;
    monkey.animate(0, 0, pose, 1, 0);
    monkey.root.updateMatrixWorld(true);
    const wheel = new WheelingStroke(0, 0, side), slash = new SlashSteps(), bladeTurn = new BladeTurn();
    const gait = {phase: 0, lean: 0, carry: 0, brace: 0, wheelGuard: true};
    hero.root.position.set(0, 0, 0);
    hero.animate(0, 0, -1, side, 0,moving(gait));
    slash.begin(hero.feet.map(f => f.node), 0, 0, side);
    Object.assign(gait, {wheel, slash, bladeTurn});
    let hit = false, locked = false;
    for (let i = 1; i < 120 && wheel.phase < 1; i++) {
      hero.bladeHeel.updateWorldMatrix(true, false);
      const prev = wheel.phase, from = hero.bladeHeel.matrixWorld.clone();
      bladeTurn.begin(from, dt, 0);
      wheel.advance(dt, 0, 0, 0);
      if (!locked && !wheel.preparingCut) {
        locked = true;
        afterLock?.(monkey);
        monkey.root.updateMatrixWorld(true);
      }
      if (enabled) wheel.aimHeight(verticalAim(hero.root.position, wheel.aimHeading, hero.restingBladeLength + 1.35, [1], place, skull), dt);
      hero.root.position.z -= (cutProgress(wheel.phase) - cutProgress(prev)) * slash.passDistance(0);
      hero.animate(i * dt, 0, wheel.phase, side, 0,moving(gait));
      hero.bladeHeel.updateWorldMatrix(true, false);
      if (!swordContactInterval(prev, wheel.phase, undefined, interval)) continue;
      path.trace(from, hero.bladeHeel.matrixWorld, interval, dt, (a, b) => {
        box.sweep(a, b, graft);
        hit ||= monkey.bones.some(bone => box.skinContact(surfaceOf(skinOf, bone.node.children[0])));
      });
    }
    assert.ok(locked);
    assert.equal(wheel.lowCut, 0);
    return hit;
  };
}

test("both falling cuts lower the actual steel through standing and scooping monkeys", async t => {
  const cut = await fallingCuts(t);
  for (const side of [-1, 1]) for (const pose of [-1, .17]) for (const graft of [false, true]) {
    const about = `side ${side} pose ${pose} graft ${graft}`;
    assert.equal(cut({ side, pose, graft, enabled: false }), false, about);
    for (const distance of graft ? [1.4, 2, 2.3, 2.6, 2.9, 3.5, 3.8] : [1.4, 2, 2.3, 2.6, 2.9])
      assert.equal(cut({ side, pose, graft, distance }), true, `${about} distance ${distance}`);
  }
});

test("the grafted point reaches a beast of middling height at full stretch", async t => {
  const cut = await fallingCuts(t, 4);
  for (const side of [-1, 1]) for (const distance of [1.4, 2.3, 2.9, 3.2, 3.5, 3.8])
    assert.equal(cut({ side, distance, graft: true }), true, `side ${side} distance ${distance}`);
});

test("a badly judged falling cut still misses a short enemy", async t => {
  const cut = await fallingCuts(t);
  for (const side of [-1, 1]) for (const graft of [false, true]) {
    const about = `side ${side} graft ${graft}`;
    assert.equal(cut({ side, graft, distance: graft ? 5.2 : 4.1 }), false, `${about}: out of reach`);
    // The swing itself sweeps through one flank. The aim adds nothing to it.
    const flank = side * 40 * Math.PI / 180;
    assert.equal(cut({ side, graft, distance: 2.4, bearing: -flank }), false, `${about}: off to the side`);
    for (const distance of [2.4, 3.5, 3.8]) for (const bearing of [flank, -flank])
      assert.equal(cut({ side, graft, distance, bearing }), cut({ side, graft, distance, bearing, enabled: false }), `${about}: help on the flank`);
    assert.equal(cut({ side, graft, afterLock: monkey => { monkey.root.position.z -= graft ? 3.2 : 2.1; } }), false, `${about}: stepped back`);
  }
  // Committed to a level cut at open ground, the blade doesn't dip for whoever arrives late.
  for (const side of [-1, 1]) for (const graft of [false, true])
    assert.equal(cut({ side, graft, distance: 8, afterLock: monkey => { monkey.root.position.z = -2; } }), false, "arrived after the lock");
});

test("the cuirassier dress fits the moving bones and takes the place of the plain armor", async t => {
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const { RidingOutfit } = await server.ssrLoadModule("/src/ridingOutfit.ts");
  const { humanFit } = await server.ssrLoadModule("/src/humanFit.ts");
  const hero = new Figure(false, 0);
  t.after(() => hero.dispose());
  const stock = hero.bones.map(({ node }) => node.children[0]);
  const outfit = hero.outfit = new RidingOutfit(hero);
  const changed = [];
  for (const [i, { node }] of hero.bones.entries()) {
    const riding = node.children[0];
    if (!riding.material.defines.RIDING_OUTFIT) { assert.equal(riding, stock[i]); continue; }
    changed.push(node.name);
    assert.equal(stock[i].parent, null, "the plain surface is gone");
    assert.equal(riding.parent, node);
    assert.equal(!!riding.material.defines.FIGHTER_INJURY, /^(arm|forearm|spine)/.test(node.name), "wounds show on what is worn");
    const geo = riding.geometry;
    for (const attribute of Object.values(geo.attributes)) assert.ok(attribute.array.every(Number.isFinite));
    const { uniforms, defines } = riding.material;
    if (node.name.startsWith("arm")) {
      // One sleeve covers the whole arm, and bends with the live elbow.
      const forearm = hero.forearms[node.name.endsWith("left") ? 0 : 1].node;
      assert.ok(defines.PANED_SLEEVE);
      assert.equal(uniforms.garmentTurn.value, node.quaternion);
      assert.equal(uniforms.elbowTurn.value, forearm.quaternion);
      assert.equal(uniforms.gripTurn, forearm.children[0].material.uniforms.gripTurn);
      const heights = geo.getAttribute("center"), ys = Array.from({ length: heights.count }, (_, n) => heights.getY(n));
      assert.ok(Math.min(...ys) < -humanFit.upperArm - .155, "the sleeve reaches into the gauntlet");
      assert.ok(Math.max(...ys) > -.05, "the sleeve closes at the shoulder, under the cap");
    }
    if (node.name.startsWith("forearm")) {
      assert.ok(defines.FOREARM_SKIN);
      for (const name of ["garmentTurn", "elbowRest", "gripTurn", "gripRoll", "gripCenter"])
        assert.equal(uniforms[name], stock[i].material.uniforms[name], name);
    }
    if (node.name.startsWith("thigh")) {
      assert.ok(!geo.hasAttribute("parentBind"), "steel on the leg never flexes");
    }
    if (node.name.startsWith("foot")) {
      const positions = geo.getAttribute("center");
      const points = Array.from({length: positions.count}, (_, n) => new Vector3().fromBufferAttribute(positions,n));
      const floor = -humanFit.ankleY;
      assert.ok(points.every(p => p.y >= floor - .001));
      assert.ok(points.some(p => p.z > .02 && Math.abs(p.y-floor) < .001), "heel reaches ground");
      assert.ok(points.some(p => p.z < -.14 && Math.abs(p.y-floor) < .001), "ball reaches ground");
      assert.ok(points.some(p => p.z < -.23 && p.y > floor + .01), "toe clears ground");
    }
  }
  assert.deepEqual(changed.sort(), ["arm-left","arm-right","foot-left","foot-right","forearm-left","forearm-right","hip","shin-left","shin-right","spine","thigh-left","thigh-right"]);
  // The sleeves trail behind a swinging arm and settle once it rests.
  const sleeve = hero.arms[0].node.children.find(m => m.material?.defines?.PANED_SLEEVE), lag = () => outfit.drift[0].lag.length();
  hero.root.updateMatrixWorld(true);
  outfit.update(0);
  assert.equal(lag(), 0);
  hero.arms[0].node.rotation.x += .5;
  hero.root.updateMatrixWorld(true);
  outfit.update(1 / 60);
  assert.ok(lag() > .02);
  for (let i = 2; i < 90; i++) outfit.update(i / 60);
  assert.ok(lag() < .001);
  // The shoulder plates lie over the joints, still over a hanging arm, and
  // learn how far and which way a raised one has swung.
  const { swingPauldron } = await server.ssrLoadModule("/src/cuirassierCut.ts");
  assert.equal(outfit.caps.length, 2);
  for (const [i, { plate, swing }] of outfit.caps.entries()) {
    const at = plate.geometry.getAttribute("center"), arm = hero.arms[i].node, joint = arm.position;
    const over = Array.from({ length: at.count }, (_, n) => new Vector3().fromBufferAttribute(at, n))
      .filter(p => Math.hypot(p.x - joint.x, p.z - joint.z) < .008);
    assert.ok(over.length > 0, "the plate reaches over the joint");
    assert.ok(over.every(p => p.y > joint.y - .03), "the plate clears the sleeve");
    assert.equal(plate.material.uniforms.shoulderSwing.value, swing);
    arm.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), .8);
    outfit.update(1.5);
    assert.ok(swing.distanceTo(new Vector3(.8, 0, 0)) < 1e-6);
  }
  assert.equal(swingPauldron(new Quaternion(), new Vector3()).length(), 0);
  assert.equal(swingPauldron(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1), new Vector3()).length(), 0, "a twist moves nothing");
  // The skirt and the lames above the thighs are rigid too. A hanging leg's
  // first lame hinges on the hem; a raised thigh carries every lame along.
  const cut = await server.ssrLoadModule("/src/cuirassierCut.ts");
  assert.equal(outfit.plates.length, 2 + 1 + 2 * cut.slidingLames.length);
  for (const { geometry } of outfit.plates) assert.ok(!geometry.hasAttribute("parentBind"));
  const joint = name => hero.bones.find(b => b.node.name === name).node, ring = new Object3D(), lame = new Object3D();
  const spine = joint("spine"), thigh = joint("thigh-right");
  spine.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), .7);
  cut.seatSkirt(spine, ring);
  assert.ok(ring.quaternion.angleTo(new Quaternion()) < 1e-6, "the body twists freely inside the skirt");
  spine.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), -.6);
  cut.seatSkirt(spine, ring);
  const hem = cut.lamePivot(1, 0), onHem = hem.clone().add(thigh.position).sub(ring.position).applyQuaternion(ring.quaternion).add(ring.position);
  thigh.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), -.3);
  cut.seatLame(0, hem, ring, thigh, lame);
  assert.ok(hem.clone().applyQuaternion(lame.quaternion).add(lame.position).distanceTo(onHem) < 1e-6);
  thigh.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 1.2);
  for (const index of cut.slidingLames.keys()) {
    cut.seatLame(index, cut.lamePivot(1, index), ring, thigh, lame);
    assert.ok(lame.quaternion.angleTo(thigh.quaternion) < 1e-6 && lame.position.distanceTo(thigh.position) < 1e-6);
  }
  // Whatever poses the fighter settles the armor too.
  hero.animate(3, 0, -1, 1, 0);
  assert.ok(outfit.caps.every(({ swing }) => swing.length() > .1));
  // Blood lands on the plates without changing how they move.
  const { FighterBlood } = await server.ssrLoadModule("/src/spatter.ts");
  const blood = new FighterBlood(hero), plate = outfit.caps[0].plate, clean = plate.material, chest = spine.children[0].material;
  blood.mark(plate, new Vector3(), .1);
  blood.mark(spine.children[0], new Vector3(), .1);
  assert.ok(plate.material.defines.FIGHTER_BLOOD && plate.material.defines.PAULDRON);
  assert.equal(plate.material.uniforms.shoulderSwing.value, outfit.caps[0].swing);
  blood.reset();
  assert.equal(plate.material, clean);
  assert.equal(spine.children[0].material, chest);
  // A second fighter shares the shapes, and moves and bleeds alone.
  const mate = new Figure(false, 0), theirs = new RidingOutfit(mate);
  t.after(() => mate.dispose());
  for (const [i, { node }] of mate.bones.entries()) assert.equal(node.children[0].geometry, hero.bones[i].node.children[0].geometry);
  assert.equal(theirs.caps[0].plate.geometry, plate.geometry);
  assert.notEqual(theirs.caps[0].plate.material, plate.material);
  assert.notEqual(theirs.caps[0].swing, outfit.caps[0].swing);
  // Gale Gloves and moccasins take the place of the gauntlets and the boots,
  // and give it back. Armbands go over the sleeves.
  const { Kit } = await server.ssrLoadModule("/src/view/kit.ts");
  const kit = new Kit(hero, { scene: new Object3D() }, "midnight", () => {});
  const under = kind => ["left", "right"].map(side => joint(`${kind}-${side}`).children[0].visible);
  const own = (...gifts) => { kit.sync({ has: gift => gifts.includes(gift) }); outfit.update(4); };
  own("gale-gloves", "feathered-moccasins", "berserker-armbands");
  assert.deepEqual([under("forearm"), under("foot"), under("arm")], [[false, false], [false, false], [true, true]]);
  // The band draws the puff in, and goes around all of what is left of it.
  const { armband } = await server.ssrLoadModule("/src/sleeveBend.ts");
  const squeeze = ["left", "right"].map(side => joint("arm-" + side).children[0].material.uniforms.cinch);
  assert.deepEqual(squeeze.map(({ value }) => value), [1, 1]);
  for (const side of ["left", "right"]) {
    const arm = joint("arm-" + side), at = arm.children[0].geometry.getAttribute("center");
    const around = arm.getObjectByName("Berserker armband").geometry.getAttribute("center"), reach = new Map();
    const sector = p => Math.floor((Math.atan2(p.x, p.z) + Math.PI) / (Math.PI / 12));
    for (let i = 0; i < around.count; i++) {
      const p = new Vector3().fromBufferAttribute(around, i);
      assert.ok(-p.y > armband.top - .01 && -p.y < armband.bottom + .01);
      reach.set(sector(p), Math.max(reach.get(sector(p)) ?? 0, Math.hypot(p.x, p.z)));
    }
    assert.ok(reach.size >= 18);
    for (let i = 0; i < at.count; i++) {
      const p = new Vector3().fromBufferAttribute(at, i), over = reach.get(sector(p));
      if (over && -p.y > armband.top && -p.y < armband.bottom) assert.ok(armband.girth * Math.hypot(p.x, p.z) < over, "the sleeve stays under the band");
    }
  }
  own();
  assert.deepEqual(squeeze.map(({ value }) => value), [0, 0]);
  assert.deepEqual([under("forearm"), under("foot"), under("arm")], [[true, true], [true, true], [true, true]]);
});
