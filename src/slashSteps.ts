import { Euler, MathUtils, Quaternion, Vector3 } from "three";
import { feetTravelling, pivotSteps, startFeetFromContacts, updateFeet } from "./pivotSteps";
import { humanFit } from "./humanFit";
import { cutProgress, sprintSpeed, stanceFraction } from "./motion";
import { groundY } from "./world";
import { wheelAdjustmentArc, type WheelingStroke, wheelPassing, wheelStepHeading, wheelTurnArc } from "./wheelingStroke";
import { type Columns, fixed, flag, group, name, num, optional, putRow, sign, tiny, vec3, which } from "./rules/columns";
import { Joint } from "./skeleton";

const ball = new Vector3(0, -humanFit.ankleY, -.13);
const tau = Math.PI * 2;
const passLength = .48;
// A driving step sets off sooner than the cut and arrives with it.
const lunge = (stroke: number) => MathUtils.smootherstep(stroke, .22, .62);
// A lunge. Someone further off first brings the rear boot up to the front one.
// Then the front boot shoots out and lands with the point, while the rear boot
// holds its ground and only its heel comes up. The hips stop short of the front
// boot, and come up over it once the thrust is spent.
export const lungeStance = .30;
const splits = .46;
const gathered = (far: number) => Math.max(0, far - lungeStance - splits);
const recover = (stroke: number) => MathUtils.smootherstep(stroke, .68, .94);
function thrustTravel(stroke: number, far: number) {
  const walked = .75 * gathered(far);
  return walked * MathUtils.smootherstep(stroke, .03, .36) + (far - lungeStance - walked) * MathUtils.smootherstep(stroke, .22, .60) + lungeStance * recover(stroke);
}
function thrustStep(stroke: number, far: number, front: boolean): [gone: number, lift: number] {
  const g = gathered(far);
  if (front) { const t = MathUtils.smoothstep(stroke, g ? .20 : .22, .56); return [far * t, Math.sin(Math.PI * t)]; }
  const t = g ? MathUtils.smoothstep(stroke, .03, .29) : 0, last = MathUtils.smoothstep(stroke, .68, .92);
  return [g * t + (far - g) * last, Math.sin(Math.PI * t) + Math.sin(Math.PI * last)];
}
// The cut from overhead throws the body past the front boot. The rear boot
// leaves the ground behind it, swings through and catches him well in front.
// Someone further off first gets a short advance of both boots.
const past = .42, caught = .50;
// Behind a target within reach it shrinks to an ordinary step.
export const shortestDive = past, closestDive = past / 2;
const fullness = (dive: number) => Math.min(1, dive / past);
const advanced = (dive: number) => Math.max(0, dive - past);
const trailing = (dive: number) => Math.max(0, advanced(dive) - .10);
function diveTravel(stroke: number, dive: number) {
  return advanced(dive) * MathUtils.smootherstep(stroke, .04, .36) + fullness(dive) * (past * MathUtils.smoothstep(stroke, .28, .62) + caught * MathUtils.smoothstep(stroke, .52, .95));
}
function diveStep(stroke: number, dive: number, front: boolean): [gone: number, lift: number] {
  const a = advanced(dive), whole = a + fullness(dive) * (past + caught);
  const first = front ? a : trailing(dive);
  const t = first ? front ? MathUtils.smoothstep(stroke, .03, .28) : MathUtils.smoothstep(stroke, .20, .42) : 0;
  const last = front ? MathUtils.smoothstep(stroke, .72, .95) : MathUtils.smoothstep(stroke, .49, .72);
  return [first * t + (whole - first) * last, Math.min(1, first / .3) * Math.sin(Math.PI * t) + Math.sin(Math.PI * last)];
}
const up = new Vector3(0,1,0);

const plan = { toes: [new Vector3(), new Vector3()], steps: 0, weight: 0 };
const point = new Vector3(), sole = new Quaternion(), angles = new Euler(0, 0, 0, "YXZ");

export const slashSteps = {
  lead: tiny(), braceFoot: tiny(), coil: num(), drive: num(), catch: num(), landed: which(),
  pivotFeet: group(pivotSteps), pivotWeight: num(), pivotAge: num(), pivotTravel: num(), stepScale: num(1.9),
  adjustment: num(), pivotYaw: num(), pivotDirection: sign(0), pivotState: name("turning", "landing", "landed"),
  beatStart: num(), beatEnd: num(), beatOffset: num(), entrySpeed: num(), standingPass: flag(),
  // How far a driving step goes, or none.
  lunge: num(),
  // A lunge has footwork of its own, and so has the dive behind a cut from
  // overhead. Then this is how far the body has gone when the edge arrives.
  thrust: flag(), dives: flag(),
  // He turns round in the middle of his run, and every boot has to stay where it lands.
  turns: flag(),
  pass: optional({ phase: num(), stepHeading: num() }),
  toes: fixed(vec3(), 2), strideToes: fixed(vec3(), 2), planted: fixed(flag(), 2), lastContact: fixed(num(-Infinity), 2),
  time: num(), drift: fixed(vec3(), 2), applied: fixed(vec3(), 2),
};
export type SlashSteps = Columns<typeof slashSteps>;

export function beginSteps(steps: SlashSteps, e: number, boots: readonly Joint[], phase: number, speed: number, side: number, continuing = false) {
  steps.entrySpeed[e] = speed;
  steps.standingPass[e] = Number(speed < .025);
  steps.pass.on[e] = 0;
  steps.lunge[e] = steps.thrust[e] = steps.dives[e] = steps.turns[e] = 0;
  if (!continuing) steps.pivotWeight[e] = steps.pivotDirection[e] = 0;
  steps.beatOffset[e] = 0;
  const support = phase % tau < Math.PI ? 0 : 1;
  steps.lead[e] = speed > .2 ? 1 - support : Number(side > 0);
  steps.braceFoot[e] = steps.lead[e];
  steps.landed[e] = -1;
  // In a linked turn the visible ankle is already a blend. Sampling it as
  // a new contact here would apply the same pivot displacement twice.
  for (const [i, boot] of boots.entries()) {
    if (continuing && steps.pivotWeight[e] > .05) steps.toes.at(e * 2 + i).copy(steps.strideToes.at(e * 2 + i));
    else boot.localToWorld(steps.toes.at(e * 2 + i).copy(ball));
    steps.planted[e * 2 + i] = Number(speed < .2 || (phase / tau + i * .5) % 1 < stanceFraction(Math.min(1, speed / sprintSpeed)));
    steps.lastContact[e * 2 + i] = -Infinity;
    steps.drift.at(e * 2 + i).set(0,0,0);
    steps.applied.at(e * 2 + i).set(0,0,0);
  }
}

export function beginPivot(steps: SlashSteps, e: number, root:Joint, boots:readonly Joint[], turn:number, wheel?: WheelingStroke) {
  const direction=Math.sign(turn);
  if(steps.pivotDirection[e]===direction && steps.pivotWeight[e]>.05)return;
  steps.pivotDirection[e] = direction;
  const passing = !!wheel && wheelPassing(wheel, e), turnArc = wheel ? wheelTurnArc(wheel, e) : 0;
  putRow(steps.pass, e, passing ? {phase:wheel.phase[e],stepHeading:wheelStepHeading(wheel, e)} : undefined);
  // The full spin needs a drive, a transfer and a braking plant. Two
  // contacts would leave the same toe planted for over half a revolution.
  // The rear step changes facing in two contacts. Leave the last part
  // of the catch to the landing solver as angular travel falls away.
  steps.stepScale[e] = passing ? 1.90 * Math.PI / turnArc : turnArc ? 3.12 * Math.PI / (turnArc + .12) : 1.9;
  // Open the free foot towards a new bearing, then finish the transfer
  // as the torso brakes. Small redirects need a shorter, lower step.
  const arc = wheel ? wheelAdjustmentArc(wheel, e) : 0;
  steps.adjustment[e] = arc >= .14 && arc < 1.6 ? arc : 0;
  if (steps.adjustment[e]) steps.stepScale[e] = Math.min(7, .92 * Math.PI / arc);
  steps.pivotState.set(e, "turning");
  steps.pivotAge[e] = steps.pivotTravel[e] = 0;
  steps.pivotYaw[e] = root.rotation.y;
  for(const [i,boot] of boots.entries())boot.localToWorld(steps.toes.at(e * 2 + i).copy(ball));
  const height=steps.toes.y[e * 2 + 1]-steps.toes.y[e * 2 + 0];
  const support=Math.abs(height)>.035 ? Number(height<0) : Number(turn>0);
  startFeetFromContacts(steps.pivotFeet, e, root, steps.toes.each(e, 2), support);
  if (!wheel) releaseContacts(steps, e);
}

export function updatePivot(steps: SlashSteps, e: number, root:Joint, dt:number, active:boolean, openStance = 0, wheel?: WheelingStroke) {
  if(steps.pass.on[e] && wheel && wheelPassing(wheel, e))putRow(steps.pass, e, {phase:wheel.phase[e],stepHeading:wheelStepHeading(wheel, e)});
  if(!steps.pivotDirection[e] || dt<=0)return;
  const delta=root.rotation.y-steps.pivotYaw[e];
  const travel=Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta)));
  steps.pivotYaw[e] = root.rotation.y;
  steps.pivotAge[e] += dt;
  steps.pivotTravel[e] += travel;
  const rate = travel / dt;
  
  // Travelling already advances the feet. Only complete a stationary
  // pivot on the clock, once per turn, then give the next step to gait.
  if (rate > 2.65) steps.pivotState.set(e, "turning");
  const ready = steps.adjustment[e]
    ? steps.pivotWeight[e] > .45 && rate < 1.8 && steps.pivotTravel[e] > .48 * steps.adjustment[e]
    : steps.pivotWeight[e] > .8 && rate < 2.65 && steps.pivotTravel[e] > .35;
  if (openStance && steps.pivotState.of(e) === "turning" && !feetTravelling(steps.pivotFeet, e) && ready && steps.pivotFeet.phase[e] > .035)
    steps.pivotState.set(e, "landing");
  const landing = steps.pivotState.of(e) === "landing";
  const load = landing ? 1 : active ? MathUtils.smoothstep(rate,.2,2.2) : 0;
  steps.pivotWeight[e] = MathUtils.damp(steps.pivotWeight[e],load,active ? 16 : 22,dt);
  if(!active && steps.pivotWeight[e]<.005){steps.pivotWeight[e] = steps.pivotDirection[e] = 0;return;}
  // An ordinary turn catches its weight in roughly a quarter revolution.
  // A sustained whirlwind spends longer rolling over each support foot.
  const sweep = steps.adjustment[e] ? .28 + .72 * MathUtils.smoothstep(steps.adjustment[e], .2, 1.6) : 1;
  const opening=steps.pass.on[e] ? .73*openStance : openStance;
  // If movement starts mid-step, give the receiving boot to the running
  // gait gradually, without replacing a planted toe or snapping the knee.
  const planned = steps.standingPass[e] && steps.entrySpeed[e] < 1.8 ? steps.pass.on[e] : 0;
  if (planned) {
    // Step out to open the old stance, then pass the other boot forward.
    // Predict from remaining travel, not the brief burst of root velocity
    // at contact, which otherwise pulls the landing back under the body.
    const remaining=passLength*(1-cutProgress(steps.pass.phase[e]));
    for (let i=0;i<2;i++) {
      const sign=i ? 1 : -1;
      const leading=sign===steps.pivotDirection[e];
      plan.toes[i].set(sign*(leading ? .31 : .26),0,(leading ? -.365 : .095)-remaining)
        .applyAxisAngle(up,steps.pass.stepHeading[e]).add(root.position).setY(groundY);
    }
    plan.steps=MathUtils.clamp((steps.pass.phase[e]-.15)/.21,0,2);
    plan.weight=1-MathUtils.smoothstep(steps.entrySpeed[e],0,1.8);
  }
  updateFeet(steps.pivotFeet, e, root, steps.pivotAge[e], steps.stepScale[e]*steps.pivotTravel[e], steps.pivotDirection[e], opening, landing,
    planned ? 1-.28*plan.weight : sweep, planned ? plan : undefined);
  if (planned && plan.steps===2) steps.pivotState.set(e, "landed");
  // The stance underneath a fully committed pivot must forget its old
  // world anchors. Reusing a toe from before the turn stretches the knee
  // as the gait regains control of the ankle.
  // After a long step the anchor is further off, so more of it has to fade first.
  if (openStance && steps.pivotWeight[e] > (steps.thrust[e] || steps.dives[e] ? .985 : .93)) releaseContacts(steps, e);
  if (landing && (steps.pivotFeet.landed[e] >= 0 || feetTravelling(steps.pivotFeet, e))) {
    steps.pivotState.set(e, "landed");
    if (feetTravelling(steps.pivotFeet, e)) return;
    // Hand the contact back to the standing gait in world space.
    for (let i = 0; i < 2; i++) {
      root.localToWorld(steps.toes.at(e * 2 + i).copy(ball).applyQuaternion(steps.pivotFeet.soles.at(e * 2 + i)).add(steps.pivotFeet.ankles.at(e * 2 + i)));
      steps.planted[e * 2 + i] = 1;
    }
  }
}

export function releaseContacts(steps: SlashSteps, e: number) {
  for (let i = 0; i < 2; i++) {
    steps.planted[e * 2 + i] = 0;
    steps.lastContact[e * 2 + i] = -Infinity;
    steps.drift.at(e * 2 + i).set(0,0,0);
    steps.applied.at(e * 2 + i).set(0,0,0);
  }
}

export function passDistance(steps: SlashSteps, e: number, speed: number) {
  // Locomotion supplies all travel once the runner has taken a step.
  steps.entrySpeed[e] = Math.max(steps.entrySpeed[e], speed);
  return steps.entrySpeed[e] < .025 ? passLength : 0;
}
// How far the body goes along with this part of a cut.
export function passTravel(steps: SlashSteps, e: number, speed: number, previous: number, next: number) {
  const standing = (cutProgress(next) - cutProgress(previous)) * passDistance(steps, e, speed);
  if (steps.thrust[e]) return thrustTravel(next, steps.lunge[e]) - thrustTravel(previous, steps.lunge[e]);
  if (steps.dives[e]) return diveTravel(next, steps.lunge[e]) - diveTravel(previous, steps.lunge[e]);
  return steps.lunge[e] ? (lunge(next) - lunge(previous)) * steps.lunge[e] : standing;
}
export function timeFootfall(steps: SlashSteps, e: number, phase: number, cadence: number, now: number, untilCut: number) {
  // Aim to be bearing weight just after the nearest touchdown at mid-cut.
  // Ease a small adjustment into the current stride without restarting it.
  steps.beatStart[e] = now;
  steps.beatEnd[e] = now + untilCut;
  const projected = phase + cadence * untilCut;
  const landing = Math.round((projected - .28) / Math.PI);
  steps.braceFoot[e] = landing & 1;
  const desired = landing * Math.PI + .28;
  const limit = .20 * cadence * untilCut / 1.5;
  steps.beatOffset[e] = MathUtils.clamp(desired - projected, -limit, limit);
}

export function beatCorrection(steps: SlashSteps, e: number, now: number, dt: number) {
  if (!steps.beatOffset[e] || now <= steps.beatStart[e] || now-dt >= steps.beatEnd[e]) return 0;
  return steps.beatOffset[e] * (MathUtils.smoothstep(now,steps.beatStart[e],steps.beatEnd[e]) -
    MathUtils.smoothstep(now-dt,steps.beatStart[e],steps.beatEnd[e]));
}

export function poseSteps(steps: SlashSteps, e: number, stroke: number, cut: number, time: number) {
  steps.time[e] = time;
  steps.landed[e] = steps.pivotWeight[e]>.5 ? steps.pivotFeet.landed[e] : -1;
  steps.coil[e] = MathUtils.smootherstep(stroke,.015,.25) * (1-cut);
  steps.drive[e] = cut * (1-MathUtils.smootherstep(stroke,.57,.82));
  steps.catch[e] = MathUtils.smootherstep(stroke,.51,.69) * (1-MathUtils.smootherstep(stroke,.73,1));
}

// Place the free foot, then pin the ball of each supporting boot in world
// space. The correction dies away during its next swing, including on turns.
export function placeStep(steps: SlashSteps, e: number, i: number, root: Joint, target: Vector3, foot: {pitch: number}, soleYaw: number, phase: number, speed: number, stroke: number, cut: number, travel: number, lockSole: boolean, openStance = 0, trackYaw = travel) {
  const sign = i ? 1 : -1;
  const cycle = (phase / tau + .5 * i) % 1;
  const stance = stanceFraction(speed);
  const still = 1 - MathUtils.smoothstep(speed * sprintSpeed, .15, 2.6);
  const moving = 1 - still;
  const leading = i === steps.lead[e];
  const driving = steps.lunge[e] > 0, far = steps.lunge[e];
  const own = steps.thrust[e] || steps.dives[e];
  const [gone, high] = steps.thrust[e] ? thrustStep(stroke, far, leading) : steps.dives[e] ? diveStep(stroke, far, leading) : [0, 0];
  const step = own ? Math.min(1, gone / far) : driving ? MathUtils.smoothstep(stroke, leading ? .12 : .38, leading ? .50 : .72)
    : MathUtils.smoothstep(stroke, leading ? .15 : .60, leading ? .53 : .95);
  const lift = own ? high : Math.sin(Math.PI * step);
  const load = Math.sin(Math.PI * stroke);
  const airborne = Math.max(0, (cycle - stance) / (1 - stance));
  const swingLift = Math.sin(Math.PI * airborne);
  const cross = Math.abs(Math.sin(travel));
  // Open the landing track across a sideways cut. At walking speed the
  // passing boot also reaches further along the line of travel.
  const reach = moving * load * (.125 * (1-speed) + .025) *
    (cycle < stance ? 1-MathUtils.smoothstep(cycle,0,stance) : MathUtils.smoothstep(cycle,stance,1));
  const brace = i === steps.braceFoot[e];
  // The receiving leg opens a diagonal track and catches the weight. The
  // other heel folds high behind the pelvis, then passes through to recover.
  const plantReach = (brace ? .20 : -.13) * (steps.coil[e] + .75*steps.drive[e]);
  const through = (reach + moving * (plantReach + (brace ? -.08 : .19)*steps.catch[e])) *
    (1 - .55 * cross * cross);
  const width = moving * (load*(.03+.07*cross) +
    (brace ? .145*steps.coil[e]+.12*steps.drive[e] : .10*steps.catch[e]+.065*steps.coil[e]));
  target.x += (sign * width * Math.cos(trackYaw) - through * Math.sin(travel));
  target.z += (-sign * width * Math.sin(trackYaw) - through * Math.cos(travel));
  const tuck = brace ? .105*steps.coil[e] + .12*steps.catch[e] : .19*steps.drive[e] + .12*steps.coil[e];
  target.y += moving * (.035*load + tuck*(.7+.55*speed)) * swingLift;
  foot.pitch -= moving * swingLift * (brace ? .28*steps.coil[e] : .48*steps.drive[e]);
  // Turned round he comes down on the toe. It stays clear of the ground until it lands.
  if (steps.turns[e]) target.y += .06 * moving * MathUtils.smoothstep(airborne, 0, .2) * (1 - MathUtils.smoothstep(airborne, .88, 1));
  if (!lockSole) return;
  if (steps.pass.on[e] && steps.standingPass[e] && still===1 && stroke>.53) {
    // Both boots have already passed through in the pivot. Hold the
    // catch as it blends out instead of playing a third travelling step.
    if(steps.pivotState.of(e)==="landed"){
      const leading=i===steps.pivotFeet.support[e];
      const settle=leading ? MathUtils.smootherstep(stroke,.83,.985) : MathUtils.smootherstep(stroke,.71,.86);
      target.lerp(steps.pivotFeet.ankles.at(e * 2 + i),1-settle);
      target.y+=.065*Math.sin(Math.PI*settle);
    }
    return;
  }
  // During a standing cut the front foot passes as the edge comes through.
  // The rear foot pushes from its original spot and gathers on recovery.
  // Moving cancels the forward translation immediately, but the passing
  // foot needs to finish gathering from its current position.
  if (steps.standingPass[e]) target.z -= still * (own ? gone - (steps.thrust[e] ? thrustTravel(stroke, far) : diveTravel(stroke, far)) : driving ? far * (step - lunge(stroke)) : passLength * (step - cut));
  target.x += sign * (.065 * lift + .18 * openStance * step) * still;
  target.y += (.135 + .035 * Number(leading)) * lift * still;
  foot.pitch += still * lift * (leading ? -.30 : -.42);
  if (leading && own) {
    // The front boot rolls up onto its ball before it leaves, too.
    const peel = still * (steps.dives[e] ? .85 * MathUtils.smootherstep(stroke, .46, .68) * (1 - MathUtils.smootherstep(stroke, .76, .92))
      : .70 * MathUtils.smootherstep(stroke, .06, .18) * (1 - MathUtils.smootherstep(stroke, .24, .42)));
    foot.pitch -= peel;
    target.y += .13 * Math.sin(peel) - humanFit.ankleY * (1 - Math.cos(peel));
  }
  if (!leading && own) {
    // The heel peels away while the ball of the boot stays where it is.
    // Behind a dive the boot then leaves the ground and trails.
    const peel = still * (steps.thrust[e] ? .62 * MathUtils.smootherstep(stroke, .40, .58) * (1 - MathUtils.smootherstep(stroke, .66, .82))
      : .80 * MathUtils.smootherstep(stroke, .42, .54) * (1 - MathUtils.smootherstep(stroke, .58, .72)));
    if (steps.dives[e]) target.y += .16 * still * MathUtils.smoothstep(stroke, .44, .57) * (1 - MathUtils.smootherstep(stroke, .58, .72));
    foot.pitch -= peel;
    target.y += .13 * Math.sin(peel) - humanFit.ankleY * (1 - Math.cos(peel));
  }
  const grounded = MathUtils.lerp(Number(cycle < stance), Number(own ? lift < 1e-6 && !(steps.dives[e] && !leading && stroke > .47 && stroke < .72) : step === 0 || step === 1), still) >= .5;
  const toe = point.copy(ball).applyQuaternion(sole.setFromEuler(angles.set(foot.pitch,soleYaw,0)))
    .add(target);
  root.localToWorld(toe);
  if (grounded) {
    steps.lastContact[e * 2 + i] = steps.time[e];
    if (!steps.planted[e * 2 + i]) {
      // Braking mid-cut may plant a foot before its old offset has gone.
      // Catch the visible boot, including the part still being blended out.
      steps.toes.at(e * 2 + i).copy(toe).add(steps.applied.at(e * 2 + i));
      if(steps.pivotWeight[e]<=.5)steps.landed[e] = i;
    }
    steps.drift.at(e * 2 + i).subVectors(steps.toes.at(e * 2 + i),toe).setY(0);
  }
  steps.planted[e * 2 + i] = Number(grounded);
  // A cut that rotates through a full turn must let a loaded foot pivot.
  // The standing and moving gaits can disagree about which boot is down.
  // Ease off its old anchor even if the new stride is already in flight.
  const release = 1 - MathUtils.smoothstep(steps.time[e] - steps.lastContact[e * 2 + i], 0, .10);
  const weight = (1-MathUtils.smootherstep(stroke,steps.turns[e] ? .94 : .85,1)) *
    Math.max(release, MathUtils.lerp(1-MathUtils.smoothstep(airborne,0,.50),steps.dives[e] ? Number(lift < 1e-6) : 1-step,still));
  const correction = steps.applied.at(e * 2 + i).copy(steps.drift.at(e * 2 + i)).clampLength(0,.52).multiplyScalar(weight);
  steps.strideToes.at(e * 2 + i).addVectors(toe, correction);
  const yaw = root.rotation.y;
  target.x += correction.x*Math.cos(yaw) - correction.z*Math.sin(yaw);
  target.z += correction.x*Math.sin(yaw) + correction.z*Math.cos(yaw);
}

