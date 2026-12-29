import { MathUtils, Vector3 } from "three";
import { StumbleSteps, stumbleSteps } from "./stumble";
import { carryEntry, WhirlwindEntry, whirlwindEntry } from "./whirlwindEntry";
import { PivotSteps, pivotSteps, startFeet } from "./pivotSteps";
import { type Columns, flag, group, num, sign, tiny, vec3 } from "./rules/columns";
import { Joint } from "./skeleton";

const turn = 2*Math.PI;
export const whirlwindDuration = 7.5;
export const whirlwindCooldown = 5;
export const whirlwindBladeScale = new Vector3(1, 1.25, 1);
const gather = .22, brake = .22, inputGrace = .27;
const angularSpeed = 1.7 * turn;

// Count signed travel in a sliding time window. Opposite arcs undo each other.
// A center crossing, pointer lift or long gap starts a fresh gesture.
export class AttackCircle {
  private angle?:number;
  private lastTime=-Infinity;
  private travel=0;
  private samples:{time:number; travel:number}[]=[];
  reset() {
    this.samples.length=0;
    this.angle=undefined;
    this.lastTime=-Infinity;
    this.travel=0;
  }
  sample(x:number,y:number,time:number, sustainingDirection = 0) {
    if(Math.hypot(x,y)<.42){this.reset();return 0;}
    if(time<this.lastTime)return 0;
    const angle=Math.atan2(y,x);
    const delta=this.angle===undefined ? 0 : Math.atan2(Math.sin(angle-this.angle),Math.cos(angle-this.angle));
    if(time-this.lastTime>180 || Math.abs(delta)>Math.PI*.59)this.reset();
    if(this.angle!==undefined)this.travel+=delta;
    this.angle=angle;
    this.lastTime=time;
    if (sustainingDirection) {
      // Require new angular progress. A held stick or a small back-and-forth
      // motion cannot keep extending the attack.
      if (this.travel * sustainingDirection < turn / 10) return 0;
      this.travel = 0;
      return sustainingDirection;
    }
    this.samples.push({time,travel:this.travel});
    while(this.samples[0].time<time-640)this.samples.shift();
    const total=this.travel-this.samples[0].travel;
    if(Math.abs(total)<turn*.92)return 0;
    this.travel=0;
    this.samples.length=0;
    return Math.sign(total);
  }
}

// What a fighter with gale gloves carries at all times: where the limbs and
// the sword were last heading, so a spin can start from any stroke.
export const galeGloves = { entry: group(whirlwindEntry), readyAt: num(-Infinity) };
export type GaleGloves = Columns<typeof galeGloves>;

export function glovesRemaining(gloves: GaleGloves, e: number, now:number) { return Math.max(0,gloves.readyAt[e]-now); }


export const whirlwind = {
  feet: group(pivotSteps), flank: sign(), bearing: num(1.25), supportFoot: tiny(1), plant: vec3(),
  carryStep: num(), incomingYawSpeed: num(), direction: sign(), age: num(), angle: num(),
  brakeAt: num(inputGrace), released: flag(), entryRate: num(1),
};
export type Whirlwind = Columns<typeof whirlwind>;

function whirlGatherTime(whirl: Whirlwind, e: number) { return gather/whirl.entryRate[e]; }
function whirlBrakeTime(whirl: Whirlwind, e: number) { return brake/whirl.entryRate[e]; }
export function whirlEntryAge(whirl: Whirlwind, e: number) { return whirl.age[e]*whirl.entryRate[e]; }
export function whirlFinished(whirl: Whirlwind, e: number) { return whirl.age[e] >= whirl.brakeAt[e] + whirlBrakeTime(whirl, e); }
export function whirlWeight(whirl: Whirlwind, e: number) {
  return MathUtils.smoothstep(Math.min(whirl.age[e],whirl.brakeAt[e]),0,whirlGatherTime(whirl, e)) * whirlStance(whirl, e);
}
export function whirlStance(whirl: Whirlwind, e: number) { return 1-MathUtils.smoothstep(whirl.age[e],whirl.brakeAt[e],whirl.brakeAt[e]+whirlBrakeTime(whirl, e)); }
export function whirlPass(whirl: Whirlwind, e: number) { return Math.floor(whirl.angle[e]/turn); }
export function beginWhirl(whirl: Whirlwind, e: number, entry: WhirlwindEntry, direction:number, root?: Joint, attackRate=1) {
  whirl.entryRate[e] = attackRate;
  whirl.direction[e] = direction;
  const blade = new Vector3(0,1,0).applyQuaternion(entry.sword.last.at(e));
  const bladeBearing = Math.atan2(blade.x,-blade.z);
  // Extend along the flank already carrying the blade. A reversed circle
  // changes the pivot direction without hauling the sword across the chest.
  whirl.flank[e] = Math.abs(Math.sin(bladeBearing)) > .10 ? Math.sign(bladeBearing) : -direction;
  whirl.bearing[e] = whirl.flank[e] * MathUtils.clamp(Math.abs(bladeBearing), .90, 1.65);
  whirl.incomingYawSpeed[e] = MathUtils.clamp(entry.yawSpeed[e],-14,14);
  const left = entry.ankles.last.y[e * 2], right = entry.ankles.last.y[e * 2 + 1];
  whirl.supportFoot[e] = Math.abs(left-right) > .015 ? Number(right < left) : Number(direction > 0);
  whirl.plant.at(e).copy(entry.ankles.last.at(e * 2 + whirl.supportFoot[e]));
  root?.localToWorld(whirl.plant.at(e));
  if (root) startFeet(whirl.feet, e, root, entry, whirl.supportFoot[e]);
}
export function sustainWhirl(whirl: Whirlwind, e: number) {
  if (!whirl.released[e] && whirl.age[e] < whirl.brakeAt[e])
    whirl.brakeAt[e] = Math.min(whirlwindDuration - whirlBrakeTime(whirl, e), whirl.age[e] + inputGrace);
}
export function releaseWhirl(whirl: Whirlwind, e: number) {
  if (whirl.released[e]) return;
  whirl.released[e] = 1;
  // Even a circle completed on pointer-up carries the blade out of its guard.
  whirl.brakeAt[e] = Math.min(whirl.brakeAt[e], Math.max(whirl.age[e], whirlGatherTime(whirl, e) * .6));
}
function whirlTravelAt(whirl: Whirlwind, e: number, age:number) {
  const driving=Math.min(age,whirl.brakeAt[e]), ramp=Math.min(driving,whirlGatherTime(whirl, e));
  const drive=.5*ramp*ramp/whirlGatherTime(whirl, e) + driving-ramp;
  const coast=age-driving, exitSpeed=Math.min(1,whirl.brakeAt[e]/whirlGatherTime(whirl, e));
  return angularSpeed*(drive + exitSpeed*coast*(1-.5*coast/whirlBrakeTime(whirl, e)));
}
export function advanceWhirl(whirl: Whirlwind, e: number, dt:number, attackRate=whirl.entryRate[e]) {
  const previousAge=whirl.age[e];
  whirl.age[e] = Math.min(whirl.brakeAt[e]+whirlBrakeTime(whirl, e),whirl.age[e]+dt);
  // Integrate only the new travel at the current rate. Expiring rage must
  // neither rewind the blade nor shorten the real-time input window.
  const travel=(whirlTravelAt(whirl, e, whirl.age[e])-whirlTravelAt(whirl, e, previousAge))*attackRate;
  whirl.angle[e] += travel;
  whirl.carryStep[e] = carryEntry(whirl.age[e]) - carryEntry(previousAge);
  return whirl.direction[e]*travel + whirl.incomingYawSpeed[e] * whirl.carryStep[e];
}


export const dizzyContacts = [.34,.77], dizzyStepHeight = .14;
export const dizzySteps = { ...stumbleSteps, drift: num() };
export type DizzySteps = Columns<typeof dizzySteps>;
export const dizzyDistance = (steps: DizzySteps, e: number, t:number) => steps.drift[e]*(1-(1-t)**2);
