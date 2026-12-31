import { CatmullRomCurve3, Euler, MathUtils, Matrix4, Quaternion, Vector2, Vector3 } from "three";
import type { SolidBody } from "./chimeraBody";
import type { StaggerImpact } from "./heavyAttack";
import { heroJoints, humanFit } from "./humanFit";
import { type Link, type Particle, type Pin, ragdollStep, stepRagdoll } from "./ragdollPhysics";
import { groundY } from "./world";
import { type Columns, fixed, flag, group, list, maybe, missing, num, optional, push, putRow, quat, sign, tiny, vec2, vec3 } from "./rules/columns";
import { HeroRig, plantGetUpLimbs, standingGuard } from "./swordsmanPose";
import { Joint } from "./skeleton";

const v=(x=0,y=0,z=0)=>new Vector3(x,y,z);
const q=()=>new Quaternion();
const ease=MathUtils.smootherstep;
export const rollWindow=.35;
export const rollDuration=.68;
export const rollPlants=[.56,.60] as const;
type Launch=NonNullable<StaggerImpact["launch"]>;

function frame(across:Vector3, up:Vector3) {
  across.normalize();
  const back=across.clone().cross(up).normalize();
  return q().setFromRotationMatrix(new Matrix4().makeBasis(across,back.clone().cross(across),back));
}

// +Z follows the throw. Sample the backward jump into shoulder support,
// then the floor roll through toe contact and the push back up to guard.
// Each knot spans a tenth of the protected recovery.
const rollToe=v(0,-.065,-.178), rollEnd=1.65;
const track=(...points:Vector3[])=>new CatmullRomCurve3(points,false,"catmullrom");
const poses=(count:number)=>fixed(group({pos:vec3(),rot:quat()}),count);
const jointCount=heroJoints;
const backRoll = {
  fallen:poses(jointCount), guard:poses(jointCount), armPoles:fixed(vec3(),2), ankles:fixed(vec3(),2), wrists:fixed(vec3(),2),
  catches:fixed(vec3(),2), carriedBlade:quat(), guardBlade:quat(), guardSoles:fixed(quat(),2), fallenSoles:fixed(quat(),2),
  toePlants:fixed(vec3(),2), start:num(), finish:num(), travel:num(), direction:vec2(),
};
type BackRoll = Columns<typeof backRoll>;

function beginRoll(roll: BackRoll, e: number, hero:HeroRig, time:number, side:number, direction:Vector2) {
  roll.direction.at(e).copy(direction);
  const {root,hip,weapon:sword,feet,forearms:arms}=hero;
  // Rebase the ragdoll without snapping its orientation to the attack.
  const origin=hip.getWorldPosition(v()), rotation=hip.getWorldQuaternion(q());
  root.rotation.y=Math.atan2(direction.x,direction.y);
  root.position.y=0;
  hip.position.copy(root.worldToLocal(origin));
  const inverse=root.getWorldQuaternion(q()).invert();
  hip.quaternion.copy(inverse).multiply(rotation);
  const capture=(into:BackRoll["fallen"])=>{
    for(let i=0;i<jointCount;i++){
      into.pos.at(e*jointCount+i).copy(hero.bones.joints[i+1].position);
      into.rot.at(e*jointCount+i).copy(hero.bones.joints[i+1].quaternion);
    }
  };
  capture(roll.fallen);
  const local=(node:Joint,offset=v())=>root.worldToLocal(node.localToWorld(offset));
  const orient=(node:Joint)=>inverse.clone().multiply(node.getWorldQuaternion(q()));
  feet.forEach((n,i)=>{roll.ankles.at(e * 2 + i).copy(local(n));roll.fallenSoles.at(e * 2 + i).copy(orient(n));});
  arms.forEach((n,i)=>{
    roll.wrists.at(e * 2 + i).copy(local(n,hero.hold.clone()));
    roll.armPoles.at(e * 2 + i).copy(local(n).sub(local(n.parent!)).normalize());
  });
  roll.carriedBlade.at(e).copy(orient(sword));
  roll.start[e] = hip.position.y;
  standingGuard(hero,time,side);
  capture(roll.guard);
  roll.guardBlade.at(e).copy(orient(sword));
  roll.finish[e] = hip.position.y;
  const finish=(p:Vector3)=>p.add(v(0,0,rollEnd));
  feet.forEach((foot,i)=>{
    roll.guardSoles.at(e * 2 + i).copy(orient(foot));
    roll.toePlants.at(e * 2 + i).copy(finish(local(foot,rollToe.clone())));
  });
  arms.forEach((n,i)=>roll.catches.at(e * 2 + i).copy(finish(local(n,hero.hold.clone()))));
  poseRoll(roll, e, hero, 0);
}
// Keep the back low as the legs fold in. The pelvis crests *after*
// the feet pass the face, and stays high until both toes take weight.
// Unwrapped pitch avoids taking a quaternion shortcut across inversion.
function rollHips(roll: BackRoll, e: number) {
  return track(v(0,roll.start[e],1.36),v(.24,.255,2.10),v(.42,.442,2.87),
    v(.60,.658,3.54),v(.82,.75,4.04),v(1.065,.768,4.51),v(1.28,.707,4.96),
    v(1.43,.59,5.29),v(1.56,.663,5.73),v(1.635,.873,6.04),v(rollEnd,roll.finish[e],2*Math.PI));
}
function rollBootPath(roll: BackRoll, e: number, i:number) {
  const sign=i ? 1 : -1;
  // The free leg trails the shoulder-side leg into the catch.
  return track(roll.ankles.at(e * 2 + i),v(.18*sign,.74,-.34),v(.225*sign,1.01,.53),
    v(.225*sign,.88,1.235),v(.20*sign,.654,1.53),v(.18*sign,.405,1.686),
    v(.17*sign,.16,1.69));
}
// The empty palm stays on the dirt until after the toes catch.
// Carry the sword outboard in the other hand throughout the tuck.
function rollHandPath(roll: BackRoll, e: number, i:number) {
  const brace=v(-.365,.036,.955);
  return i===0 ? track(roll.wrists.at(e * 2 + 0),v(-.32,.285,.91),brace,brace,brace,brace,brace,
      v(-.365,.073,.941),v(-.28,.42,.83),v(-.13,.94,.95),roll.catches.at(e * 2 + 0))
    : track(roll.wrists.at(e * 2 + 1),v(.49,.29,1.05),v(.61,.29,1.12),v(.665,.27,1.115),
      v(.70,.25,1.05),v(.69,.23,.925),v(.63,.25,.77),v(.50,.32,.64),
      v(.37,.61,.73),v(.23,1.04,.935),roll.catches.at(e * 2 + 1));
}
function blend(hero:HeroRig, {pos,rot}:BackRoll["fallen"], e:number, weight:number) {
  for(let i=0;i<jointCount;i++){
    hero.bones.joints[i+1].position.lerp(pos.at(e*jointCount+i),weight);
    hero.bones.joints[i+1].quaternion.slerp(rot.at(e*jointCount+i),weight);
  }
}
function poseRoll(roll: BackRoll, e: number, hero:HeroRig, t:number) {
  const {x:distance,y:height,z:pitch}=rollHips(roll, e).getPoint(t);
  const {root,hip,spine,head}=hero;
  root.position.x+=(distance-roll.travel[e])*roll.direction.x[e];
  root.position.z+=(distance-roll.travel[e])*roll.direction.y[e];
  roll.travel[e] = distance;
  const curl=ease(t,0,.215)*(1-ease(t,.59,1));
  const bank=ease(t,.025,.265)*(1-ease(t,.46,.735));
  hip.position.set(-.075*bank,height,0);
  hip.quaternion.setFromEuler(new Euler(pitch,.10*bank,.35*bank,"ZXY"));
  spine.rotation.set(-.91*curl,.17*bank,.10*bank);
  head.rotation.set(-1.15*curl+.49*ease(t,.51,.775),-.31*bank,.24*bank);
  const gather=1-ease(t,0,.16);
  if(gather)blend(hero,roll.fallen,e,gather);
  if(t===0)return;
  const relative=(path:CatmullRomCurve3)=>path.getPoint(t).sub(v(0,0,distance));
  const soles:Quaternion[]=[];
  const boots=[0,1].map(i=>{
    const path=rollBootPath(roll, e, i);
    const plant=rollPlants[i];
    const phase=t/plant;
    // Point the toes past the head, then pivot on the ball of the
    // planted foot. The heel comes down as the knee drives forward.
    const angle=1.37+1.79*ease(phase,.04,.55)+2.38*ease(phase,.48,1.12);
    const sole=q().setFromAxisAngle(v(1,0,0),angle)
      .slerp(roll.fallenSoles.at(e * 2 + i),1-ease(t,0,.11))
      .slerp(roll.guardSoles.at(e * 2 + i),ease(t,plant-.03,.753));
    soles.push(sole);
    const planted=roll.toePlants.at(e * 2 + i).clone().sub(rollToe.clone().applyQuaternion(sole));
    const swing=path.getPoint(Math.min(1,phase)).lerp(planted,ease(phase,.78,1));
    swing.z-=distance;
    // Begin from the thrown leg's actual extension. Pulling the ankle
    // inward at full speed would pop the nearly straight knee into flexion.
    return swing.lerp(path.points[0],(1-Math.min(1,t/.10))**3);
  });
  const sweep=MathUtils.lerp(.52,2.16,ease(t,0,.71));
  const blade=q().setFromUnitVectors(v(0,1,0),v(Math.sin(sweep),.13,Math.cos(sweep)).normalize())
    .slerp(roll.carriedBlade.at(e),gather).slerp(roll.guardBlade.at(e),ease(t,.665,1));
  const hands=[0,1].map(i=>relative(rollHandPath(roll, e, i)));
  // The weapon must clear the dirt even when a sideways fall leaves its
  // edge inverted. Correct the arc in world space, independently of the wrist.
  const axis=v(0,1,0).applyQuaternion(blade);
  if(axis.y<0)blade.premultiply(q().setFromUnitVectors(axis,v(axis.x,0,axis.z).normalize()));
  const poles=roll.armPoles.each(e, 2).map((start,i)=>{
    const sign=i ? 1 : -1;
    const pole=start.clone().lerp(v(sign,.72,-.21),MathUtils.smoothstep(t,0,.132));
    // Sweep outwards around the shoulder-to-wrist line as the arm
    // folds back, so an extended elbow never flips to the other side.
    pole.x+=sign*.53*Math.sin(Math.PI*Math.min(1,t/.132));
    return pole.lerp(v(sign,-.26,.52),ease(t,.63,.88));
  });
  plantGetUpLimbs(hero,boots,soles,hands,blade,poles);
  const rise=ease(t,.875,1);
  if(rise)blend(hero,roll.guard,e,rise);
}


// Recover in the orientation in which the torso actually came to rest. A
// supine fighter rolls up over a hip; a prone fighter pushes from his palm.
const between=()=>({a:vec3(),b:vec3(),c:vec3()});
const turning=()=>({a:quat(),b:quat(),c:quat()});
const getUp = {
  joints:fixed(group({start:vec3(),low:vec3(),end:vec3(),...turning()}),3), ankles:fixed(group(between()),2),
  soles:fixed(group(turning()),2), wrists:fixed(group(between()),2), blade:group(turning()), supine:flag(),
};
type GetUp = Columns<typeof getUp>;

function beginGetUp(rise: GetUp, e: number, hero:HeroRig, time:number, side:number) {
  const {root,hip,spine,head,feet,forearms:arms,weapon}=hero;
  const hipWorld=hip.getWorldPosition(v()),hipRotation=hip.getWorldQuaternion(q());
  const forward=v(0,0,-1).applyQuaternion(spine.getWorldQuaternion(q()));
  const supine=forward.y>0;
  const along=head.getWorldPosition(v()).sub(hipWorld);
  if(supine)along.negate();
  if(Math.hypot(along.x,along.z)>.22)root.rotation.y=Math.atan2(-along.x,-along.z);
  root.position.y=0;
  hip.position.copy(root.worldToLocal(hipWorld));
  hip.quaternion.copy(root.getWorldQuaternion(q()).invert()).multiply(hipRotation);
  const joints=[hip,spine,head], rootInv=root.getWorldQuaternion(q()).invert();
  const pos=(node:Joint,offset=v())=>root.worldToLocal(node.localToWorld(offset));
  const rot=(node:Joint)=>rootInv.clone().multiply(node.getWorldQuaternion(q()));
  const capture=()=>({pos:joints.map(n=>n.position.clone()),rot:joints.map(n=>n.quaternion.clone()),
    ankles:feet.map(n=>pos(n)),soles:feet.map(rot),wrists:arms.map(n=>pos(n,hero.hold.clone())),blade:rot(weapon)});
  const fallen=capture();
  // Sample the same standing guard normal gameplay will resume from.
  standingGuard(hero,time,side);
  const guard=capture();
  // Keep the pelvis loaded over the trailing knee before the leading boot extends.
  const crouch=[v(-.035,.43,.065),guard.pos[1],guard.pos[2]];
  const rotations=[q().setFromEuler(new Euler(-.58,-.09,-.14)),q().setFromEuler(new Euler(-.46,.09,-.10)),q().setFromEuler(new Euler(.40,.08,.07))];
  const bootTargets=[v(-.16,.083,-.29),v(.16,.103,.46)];
  putRow(rise,e,{
    supine,
    joints:joints.map((_,i)=>({start:fallen.pos[i],low:crouch[i],end:guard.pos[i],a:fallen.rot[i],b:rotations[i],c:guard.rot[i]})),
    ankles:fallen.ankles.map((a,i)=>({a,b:bootTargets[i],c:guard.ankles[i]})),
    soles:fallen.soles.map((a,i)=>({a,b:q().setFromEuler(new Euler(i?-.95:.04,0,0)),c:guard.soles[i]})),
    wrists:fallen.wrists.map((a,i)=>({a,b:i?v(.33,.44,-.18):v(-.31,.068,-.43),c:guard.wrists[i]})),
    blade:{a:fallen.blade,b:q().setFromUnitVectors(v(0,1,0),v(.84,.08,-.52).normalize()),c:guard.blade},
  });
  poseGetUp(rise, e, hero, 0);
}
function poseGetUp(low: GetUp, e: number, hero:HeroRig, t:number) {
  const gather=ease(t,0,.51),rise=ease(t,.48,1);
  const {joints,ankles,soles,wrists,blade:sword}=low;
  const rotation=(p:GetUp["blade"],k:number)=>p.a.at(k).clone().slerp(p.b.at(k),gather).slerp(p.c.at(k),rise);
  for(const [i,node] of [hero.hip,hero.spine,hero.head].entries()){
    const k=e*3+i;
    node.position.lerpVectors(joints.start.at(k),joints.low.at(k),gather).lerp(joints.end.at(k),rise);
    node.quaternion.slerpQuaternions(joints.a.at(k),joints.b.at(k),gather).slerp(joints.c.at(k),rise);
    // Curl from the shoulders first, then shift the pelvis over the knees.
    const roll=Math.sin(Math.PI*gather);
    if(i===0){node.rotateZ(-.38*roll);node.position.y+=.06*roll;}
    if(i===1)node.rotateX((low.supine[e]?-.46:.24)*roll);
  }
  const boots=[0,1].map(i=>{
    const tuck=ease(t,i?.09:.02,i?.51:.39), step=ease(t,i?.60:.80,i?.96:1);
    const foot=ankles.a.at(e*2+i).clone().lerp(ankles.b.at(e*2+i),tuck).lerp(ankles.c.at(e*2+i),step);
    foot.y+=.10*Math.sin(Math.PI*tuck)+.095*Math.sin(Math.PI*step);
    return foot;
  });
  const hands=[0,1].map(i=>wrists.a.at(e*2+i).clone().lerp(wrists.b.at(e*2+i),ease(t,0,i?.50:.34)).lerp(wrists.c.at(e*2+i),rise));
  const blade=rotation(sword,e);
  // Rotate the sword clear of the floor even when the shortest quaternion
  // arc from the fallen pose takes the tip through the ground.
  const axis=v(0,1,0).applyQuaternion(blade);
  const slope=MathUtils.clamp((groundY+.07-hands[1].y)/hero.bladeTip.position.y,-1,1);
  if(axis.y<slope){
    const flat=Math.hypot(axis.x,axis.z)||1,span=Math.sqrt(1-slope*slope);
    blade.premultiply(q().setFromUnitVectors(axis,v(axis.x/flat*span,slope,axis.z/flat*span)));
  }
  const support=hands[1].clone().addScaledVector(v(0,1,0).applyQuaternion(blade),-.181);
  hands[0].lerp(support,ease(t,.62,.96));
  plantGetUpLimbs(hero,boots,[0,1].map(i=>rotation(soles,e*2+i)),hands,blade);
}


// The joints that follow a segment of the falling body, in its order.
const segmentsOf=({head,arms,forearms,thighs,shins,feet}:HeroRig)=>
  [head,...[0,1].flatMap(i=>[arms[i],forearms[i],thighs[i],shins[i],feet[i]])];
const body = { p:vec3(), previous:vec3(), mass:num(), radius:num() };


// The solver works on ordinary vectors, loaded for the steps of one update.
const bodies:Particle[]=Array.from({length:21},()=>({p:v(),previous:v(),mass:0,radius:0}));
const joints:(Link & {minimum:number|undefined})[]=Array.from({length:48},()=>({a:bodies[0],b:bodies[0],length:0,minimum:undefined}));
const pinned:Pin={point:bodies[0],target:v()};

export const playerKnockdown = {
  points:list(body,21), links:list({a:tiny(),b:tiny(),length:num(),minimum:maybe()},48),
  torso:list({at:tiny()},7), ankles:fixed(tiny(),2), shoulders:fixed(tiny(),2),
  pin:optional({point:tiny(),target:vec3()}),
  segments:list({start:tiny(),end:tiny(),axis:vec3(),bind:quat()},11),
  pelvis:tiny(), grip:tiny(), bladeTip:tiny(), bladeEdge:tiny(), trunkBind:quat(), hipBind:quat(), swordBind:quat(),
  accumulator:num(), groundedFor:num(), quietFor:num(), settled:flag(),
  // Keeps a downed fighter on the ground until their partner has revived them.
  held:flag(),
  rise:optional(getUp), riseTime:num(), elapsed:num(), contactTime:maybe(), jumpTime:maybe(),
  roll:optional(backRoll), rollTime:num(), landingPoint:vec3(), landed:flag(),
  direction:vec2(), recovery:num(), guardSide:sign(), fatal:flag(),
};
export type PlayerKnockdown = Columns<typeof playerKnockdown>;

export function fallGettingUp(fall: PlayerKnockdown, e: number) {return !!fall.rise.on[e] || fallRolling(fall, e);}
export function fallRolling(fall: PlayerKnockdown, e: number) {return !!fall.roll.on[e] && fall.rollTime[e]<rollDuration;}
export function fallRollProgress(fall: PlayerKnockdown, e: number) {return fall.rollTime[e]/rollDuration;}
export function fallTimeSinceContact(fall: PlayerKnockdown, e: number) {return missing(fall.contactTime[e]) ? undefined : fall.elapsed[e]-fall.contactTime[e];}
export function fallJumpOffset(fall: PlayerKnockdown, e: number) {
  if(!missing(fall.jumpTime[e]) && !missing(fall.contactTime[e]))return fall.jumpTime[e]-fall.contactTime[e];
}

// A fresh press may buffer before actual torso contact. Neither holding
// jump nor a weapon or toe touching down can start the protected phase.
export function requestRoll(fall: PlayerKnockdown, e: number, hero:HeroRig, time:number) {
  if(fall.fatal[e] || fall.held[e] || fall.rise.on[e] || fall.roll.on[e])return;
  fall.jumpTime[e] = fall.elapsed[e];
  if(fall.landed[e])tryRoll(fall, e, hero, time);
}
function tryRoll(fall: PlayerKnockdown, e: number, hero:HeroRig, time:number) {
  const offset=fallJumpOffset(fall, e);
  if(offset!==undefined && Math.abs(offset)<=rollWindow+1e-9){
    putRow(fall.roll, e, {});
    beginRoll(fall.roll, e, hero, time, fall.guardSide[e], fall.direction.at(e));
    return true;
  }
  return false;
}
export function torsoAtRest(fall: PlayerKnockdown, e: number) {
  if(fall.settled[e])return true;
  if(!(fall.groundedFor[e] > .15))return false;
  const {torso,points}=fall;
  for(let k=0;k<torso.count[e];k++){
    const i=e*points.room+torso.at[e*torso.room+k];
    if(!(points.p.at(i).distanceToSquared(points.previous.at(i))<(.44*ragdollStep)**2))return false;
  }
  return true;
}
export function fallKneeling(fall: PlayerKnockdown, e: number) {return !!fall.rise.on[e] && fall.riseTime[e]>=fall.recovery[e]*.54;}

// Where one point of the body is.
const bodyAt=({points}: PlayerKnockdown, e: number, i:number)=>points.p.at(e*points.room+i);

export function beginFall(fall: PlayerKnockdown, e: number, hero:HeroRig, direction:Vector2, launch:Launch, incoming:Vector2, verticalSpeed:number, recovery:number, guardSide:number, fatal=false, fallingVelocity?:Vector3) {
  fall.direction.at(e).copy(direction);
  fall.recovery[e] = recovery;fall.guardSide[e] = guardSide;fall.fatal[e] = Number(fatal);
  const at=(i:number)=>bodyAt(fall, e, i);
  const point=(node:Joint,offset:Vector3,mass:number,radius:number)=>{
    const p=node.localToWorld(offset);
    push(fall.points, e, {p,previous:p,mass,radius});
    return fall.points.count[e]-1;
  };
  const link=(a:number,b:number)=>push(fall.links, e, {a,b,length:at(a).distanceTo(at(b))});
  const socket=(node:Joint,offset:Vector3,mass:number,radius:number)=>{
    const p=point(node,offset,mass,radius);
    for (let k = 0; k < fall.torso.count[e]; k++) link(fall.torso.at[e * 7 + k],p);
    push(fall.torso, e, {at:p});
    return p;
  };
  const segment=(node:Joint,a:number,b:number)=>{
    link(a,b);
    const axis=at(b).clone().sub(at(a)).normalize().applyQuaternion(node.getWorldQuaternion(q()).invert());
    push(fall.segments, e, {start:a,end:b,axis,bind:node.quaternion});
  };
  const {hip,spine,head,arms,forearms,thighs,shins,feet,weapon:sword}=hero;
  fall.hipBind.at(e).copy(hip.getWorldQuaternion(q()));
  fall.pelvis[e] = socket(hip,v(),10,.16);
  socket(spine,v(0,.19,.09),12,.17);
  arms.forEach((arm,i)=>{fall.shoulders[e * 2 + i] = socket(arm,v(),3,.127);});
  const chin=socket(head,v(),2,.103);
  const crown=point(head,v(0,.16,-.02),4,.107);
  segment(head,chin,crown);
  const nod=at(fall.pelvis[e]).distanceTo(at(crown));
  push(fall.links, e, {a:fall.pelvis[e],b:crown,length:nod+.02,minimum:nod-.065});
  fall.trunkBind.at(e).copy(trunkFrame(fall, e).invert());
  fall.grip[e] = point(sword,v(),1.9,.065);
  fall.bladeTip[e] = point(hero.bladeTip,v(),2.1,.084);
  fall.bladeEdge[e] = point(sword,v(.15,1.44,0),1.1,.09);
  link(fall.grip[e],fall.bladeTip[e]);link(fall.grip[e],fall.bladeEdge[e]);link(fall.bladeEdge[e],fall.bladeTip[e]);
  fall.swordBind.at(e).copy(fallBladeFrame(fall, e).invert().multiply(sword.getWorldQuaternion(q())));
  for(let i=0;i<2;i++){
    const arm=arms[i],fore=forearms[i],thigh=thighs[i],shin=shins[i],foot=feet[i];
    const shoulder=fall.shoulders[e * 2 + i], elbow=point(fore,v(),2,.082);
    const hand=i===1 && !fatal ? fall.grip[e] : point(fore,hero.hold.clone(),1,.065);
    segment(arm,shoulder,elbow);segment(fore,elbow,hand);
    if(!i && !fatal){link(hand,fall.grip[e]);link(hand,fall.bladeTip[e]);}
    push(fall.links, e, {a:shoulder,b:hand,minimum:.20,length:humanFit.upperArm+humanFit.gripBelowElbow-.002});
    const hipSocket=socket(thigh,v(),3,.10),knee=point(shin,v(),4,.092),ankle=point(foot,v(),2,.068);
    const toe=point(foot,v(0,-.032,-.17),.8,.046);
    fall.ankles[e * 2 + i] = ankle;
    segment(thigh,hipSocket,knee);segment(shin,knee,ankle);segment(foot,ankle,toe);
    push(fall.links, e, {a:hipSocket,b:ankle,minimum:.28,length:humanFit.thigh+humanFit.shin-.004});
    // The pelvis prevents a knee from folding through the opposite hip.
    push(fall.links, e, {a:fall.shoulders[e * 2 + (1-i)],b:knee,minimum:.49,length:1.24});
  }
  const center=v(),axis=v(direction.y,0,-direction.x).multiplyScalar(launch.spin);
  let totalMass=0;
  for (let k = 0; k < fall.points.count[e]; k++) {center.addScaledVector(fall.points.p.at(e * 21 + k),fall.points.mass[e * 21 + k]);totalMass+=fall.points.mass[e * 21 + k];}
  center.divideScalar(totalMass);
  const carried=incoming.clone().multiplyScalar(.32).clampLength(0,2.1);
  // A hit during an existing fall adds to the velocity of the airborne body.
  const momentum=fallingVelocity ?? v(carried.x,MathUtils.clamp(verticalSpeed*.25,-.9,1),carried.y);
  const impulse=v(direction.x*launch.speed,launch.lift,direction.y*launch.speed).add(momentum);
  for(let i=0;i<fall.points.count[e];i++) {
    const p=at(i), velocity=axis.clone().cross(p.clone().sub(center)).add(impulse);
    if(fatal && isBladePoint(fall, e, i)) {
      // Opening hands transfer only part of the blow to the blade.
      velocity.multiplyScalar(.35).addScaledVector(momentum,.65);
    }
    fall.points.previous.at(e*fall.points.room+i).copy(p).addScaledVector(velocity,-ragdollStep);
  }
}

export function nearestAnkle(fall: PlayerKnockdown, e: number, from:Vector3) {
  const a=fall.ankles[e*2], b=fall.ankles[e*2+1];
  return bodyAt(fall, e, a).distanceToSquared(from)<bodyAt(fall, e, b).distanceToSquared(from) ? a : b;
}
export function ankleAt(fall: PlayerKnockdown, e: number, ankle:number) { return bodyAt(fall, e, ankle); }

export function pullAnkle(fall: PlayerKnockdown, e: number, ankle:number, target:Vector3) {
  if(!fall.fatal[e])return;
  putRow(fall.pin, e, {point:(fall.pin.on[e] ? fall.pin.point[e] : ankle),target});
  fall.settled[e] = 0;
}

// Somebody alive hangs from a pair of jaws. They cannot land, roll or get up
// until they are let go, with the speed that they are thrown at.
export function carryFall(fall: PlayerKnockdown, e: number, target:Vector3) {
  putRow(fall.pin, e, {point:fall.pelvis[e],target});
  fall.landed[e] = fall.groundedFor[e] = 0;
  fall.contactTime[e] = fall.jumpTime[e] = NaN;
}
export const fallenPelvis = (fall: PlayerKnockdown, e: number) => fall.points.p.at(e*fall.points.room+fall.pelvis[e]);
export const fallCarried = (fall: PlayerKnockdown, e: number) => !!fall.pin.on[e] && !fall.fatal[e];
export function dropFall(fall: PlayerKnockdown, e: number, velocity:Vector3) {
  fall.pin.on[e] = 0;
  const {p,previous,room,count}=fall.points;
  for(let i=e*room;i<e*room+count[e];i++)previous.at(i).copy(p.at(i)).addScaledVector(velocity,-ragdollStep);
}

function isBladePoint(fall: PlayerKnockdown, e: number, i:number) {
  return i===fall.grip[e] || i===fall.bladeTip[e] || i===fall.bladeEdge[e];
}
function dropSword(fall: PlayerKnockdown, e: number, {weapon:sword}:HeroRig) {
  sword.position.copy(sword.parent!.worldToLocal(bodyAt(fall, e, fall.grip[e]).clone()));
}

export function separateFall(fall: PlayerKnockdown, e: number, hero: HeroRig, body: SolidBody) {
  // Shift the whole constrained pose, including its Verlet history, so a
  // passing shoulder cannot stretch limbs or inject a second launch impulse.
  const pivot = hero.hip.getWorldPosition(v());
  pivot.y -= .28;
  const hit = body.separate(pivot, .28, .76);
  if (!hit) return;
  const shift = v(hit.normal.x * hit.distance, 0, hit.normal.y * hit.distance);
  hero.root.position.add(shift);
  for (let i = 0; i < fall.points.count[e]; i++) {
    if (fall.fatal[e] && isBladePoint(fall, e, i)) continue;
    bodyAt(fall, e, i).add(shift);
    fall.points.previous.at(e * fall.points.room + i).add(shift);
  }
  if (fall.fatal[e]) dropSword(fall, e, hero);
}

export function pelvisVelocity(fall: PlayerKnockdown, e: number) {
  if (fall.rise.on[e] || fall.roll.on[e]) return v();
  const i=e*fall.points.room+fall.pelvis[e];
  return fall.points.p.at(i).clone().sub(fall.points.previous.at(i)).divideScalar(ragdollStep);
}

function trunkFrame(fall: PlayerKnockdown, e: number) {
  const l=bodyAt(fall, e, fall.shoulders[e * 2 + 0]),r=bodyAt(fall, e, fall.shoulders[e * 2 + 1]);
  return frame(r.clone().sub(l),l.clone().lerp(r,.5).sub(bodyAt(fall, e, fall.pelvis[e])));
}
function fallBladeFrame(fall: PlayerKnockdown, e: number) {
  const grip=bodyAt(fall, e, fall.grip[e]);
  const up=bodyAt(fall, e, fall.bladeTip[e]).clone().sub(grip).normalize();
  const across=bodyAt(fall, e, fall.bladeEdge[e]).clone().sub(grip);
  return frame(across.addScaledVector(up,-across.dot(up)),up);
}
// Where the sword lies that a dying hand has let go of. It belongs to nobody then.
export function droppedBlade(fall: PlayerKnockdown, e: number, at: Vector3, turn: Quaternion) {
  at.copy(bodyAt(fall, e, fall.grip[e]));
  turn.copy(fallBladeFrame(fall, e)).multiply(fall.swordBind.at(e));
}
function poseFallen(fall: PlayerKnockdown, e: number, hero:HeroRig) {
  const {root,hip,weapon:sword}=hero, pelvis=bodyAt(fall, e, fall.pelvis[e]);
  root.position.set(pelvis.x,Math.max(0,pelvis.y-humanFit.pelvisY),pelvis.z);
  hip.position.copy(root.worldToLocal(pelvis.clone()));
  hip.quaternion.copy(root.getWorldQuaternion(q()).invert()).multiply(trunkFrame(fall, e))
    .multiply(fall.trunkBind.at(e)).multiply(fall.hipBind.at(e));
  const parent=q(),desired=v(),axis=v(),swing=q();
  const {segments}=fall;
  for(const [i,node] of segmentsOf(hero).entries()){
    const s=e*segments.room+i;
    node.parent!.getWorldQuaternion(parent).invert();
    desired.subVectors(bodyAt(fall, e, segments.end[s]),bodyAt(fall, e, segments.start[s])).normalize().applyQuaternion(parent);
    axis.copy(segments.axis.at(s)).applyQuaternion(segments.bind.at(s));
    node.quaternion.copy(swing.setFromUnitVectors(axis,desired)).multiply(segments.bind.at(s));
  }
  if (fall.fatal[e]) dropSword(fall, e, hero);
  sword.quaternion.copy(sword.parent!.getWorldQuaternion(parent).invert()).multiply(fallBladeFrame(fall, e)).multiply(fall.swordBind.at(e));
}
function wakeFall(fall: PlayerKnockdown, e: number) {
  const points=bodies.slice(0,fall.points.count[e]);
  points.forEach((body,k)=>{
    const {p,previous,mass,radius,room}=fall.points, i=e*room+k;
    body.p.copy(p.at(i));body.previous.copy(previous.at(i));body.mass=mass[i];body.radius=radius[i];
  });
  const links=joints.slice(0,fall.links.count[e]);
  links.forEach((link,k)=>{
    const {a,b,length,minimum,room}=fall.links, i=e*room+k;
    link.a=points[a[i]];link.b=points[b[i]];link.length=length[i];link.minimum=missing(minimum[i]) ? undefined : minimum[i];
  });
  if(fall.pin.on[e]){pinned.point=points[fall.pin.point[e]];pinned.target.copy(fall.pin.target.at(e));}
  return {points,links,pin:fall.pin.on[e] ? pinned : undefined};
}
function restFall(fall: PlayerKnockdown, e: number, points:Particle[]) {
  const {p,previous,room}=fall.points;
  points.forEach((body,k)=>{p.at(e*room+k).copy(body.p);previous.at(e*room+k).copy(body.previous);});
}
export function updateFall(fall: PlayerKnockdown, e: number, hero:HeroRig, dt:number, time:number) {
  fall.elapsed[e] += dt;
  let finished = false;
  if(fall.roll.on[e]){
    fall.rollTime[e] = Math.min(rollDuration,fall.rollTime[e]+dt);
    poseRoll(fall.roll, e, hero, fallRollProgress(fall, e));
    finished=!fallRolling(fall, e);
  }else if(fall.rise.on[e]){
    fall.riseTime[e] += dt;
    poseGetUp(fall.rise, e, hero, Math.min(1,fall.riseTime[e]/fall.recovery[e]));
    finished = fall.riseTime[e] >= fall.recovery[e];
  }else if (!fall.settled[e]){
    fall.accumulator[e] += dt;
    const {points,links,pin}=wakeFall(fall, e);
    while(fall.accumulator[e]+1e-9>=ragdollStep){
      fall.accumulator[e] -= ragdollStep;
      stepRagdoll(points,links,groundY,pin ? 30 : 10,pin);
      if(!fall.landed[e] && !fallCarried(fall, e)){
        const {torso}=fall, parts=Array.from({length:torso.count[e]},(_,k)=>torso.at[e*torso.room+k]);
        const contact=parts.find(at=>points[at].p.y<=groundY+points[at].radius+.009);
        if(contact!==undefined){
          fall.landed[e] = 1;
          fall.contactTime[e] = fall.elapsed[e]-fall.accumulator[e];
          fall.landingPoint.at(e).copy(points[contact].p);
          if(!missing(fall.jumpTime[e])){
            restFall(fall, e, points);
            poseFallen(fall, e, hero);
            if(tryRoll(fall, e, hero, time)){
              fall.rollTime[e] = Math.min(rollDuration,fall.accumulator[e]);
              poseRoll(fall.roll, e, hero, fallRollProgress(fall, e));
              break;
            }
          }
        }
      }
      if(fall.landed[e]){
        fall.groundedFor[e] += ragdollStep;
        if(fall.fatal[e]){
          const quiet=points.every(p=>p.p.distanceToSquared(p.previous)<(.20*ragdollStep)**2);
          fall.quietFor[e] = quiet ? fall.quietFor[e]+ragdollStep : 0;
          if(fall.quietFor[e]>=.22){fall.settled[e] = 1;break;}
        }
      }
    }
    restFall(fall, e, points);
    if(!fall.roll.on[e]){
      poseFallen(fall, e, hero);
      const speed=pelvisVelocity(fall, e).length();
      if(!fall.fatal[e] && !fall.held[e] && fall.groundedFor[e]>.40 && (speed<.85 || fall.groundedFor[e]>1.2))
        beginGetUp(fall.rise, e, hero, time, fall.guardSide[e]);
    }
  }
  return finished;
}


