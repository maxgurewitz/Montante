import { MathUtils, Vector3, type Object3D } from "three";
import { StumbleSteps } from "./stumble";
import { WhirlwindEntry } from "./whirlwindEntry";
import { WhirlwindSteps } from "./whirlwindSteps";

const turn = 2*Math.PI;
export const whirlwindDuration = 10;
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

export class Whirlwind {
  readonly entryPose = new WhirlwindEntry();
  readonly feet = new WhirlwindSteps();
  flank = 1;
  bearing = 1.25;
  supportFoot = 1;
  readonly plant = new Vector3();
  carryStep = 0;
  private incomingYawSpeed = 0;
  active=false;
  direction=1;
  age=0;
  angle=0;
  private readyAt=-Infinity;
  private brakeAt=0;
  private released=false;
  private entryRate=1;
  private get gatherTime() { return gather/this.entryRate; }
  private get brakeTime() { return brake/this.entryRate; }
  get entryAge() { return this.age*this.entryRate; }
  get finished() { return this.age >= this.brakeAt + this.brakeTime; }
  get weight() {
    return MathUtils.smoothstep(Math.min(this.age,this.brakeAt),0,this.gatherTime) * this.stance;
  }
  get stance() { return 1-MathUtils.smoothstep(this.age,this.brakeAt,this.brakeAt+this.brakeTime); }
  get pass() { return Math.floor(this.angle/turn); }
  remaining(now:number) { return Math.max(0,this.readyAt-now); }
  start(now:number, direction:number, root?: Object3D, attackRate=1) {
    if(this.active || this.remaining(now)>0)return false;
    this.active=true;
    this.entryRate=attackRate;
    this.direction=direction;
    const blade = new Vector3(0,1,0).applyQuaternion(this.entryPose.sword.last);
    const bladeBearing = Math.atan2(blade.x,-blade.z);
    // Extend along the flank already carrying the blade. A reversed circle
    // changes the pivot direction without hauling the sword across the chest.
    this.flank = Math.abs(Math.sin(bladeBearing)) > .10 ? Math.sign(bladeBearing) : -direction;
    this.bearing = this.flank * MathUtils.clamp(Math.abs(bladeBearing), .90, 1.65);
    this.incomingYawSpeed = MathUtils.clamp(this.entryPose.yawSpeed,-14,14);
    const [left,right] = this.entryPose.ankles;
    this.supportFoot = Math.abs(left.last.y-right.last.y) > .015
      ? Number(right.last.y < left.last.y) : Number(direction > 0);
    this.plant.copy(this.entryPose.ankles[this.supportFoot].last);
    root?.localToWorld(this.plant);
    if (root) this.feet.start(root,this.entryPose,this.supportFoot);
    this.age=this.angle=0;
    this.released=false;
    this.brakeAt=inputGrace;
    return true;
  }
  sustain() {
    if (this.active && !this.released && this.age < this.brakeAt)
      this.brakeAt = Math.min(whirlwindDuration - this.brakeTime, this.age + inputGrace);
  }
  release() {
    if (!this.active || this.released) return;
    this.released=true;
    // Even a circle completed on pointer-up carries the blade out of its guard.
    this.brakeAt=Math.min(this.brakeAt, Math.max(this.age, this.gatherTime * .6));
  }
  private travelAt(age:number) {
    const driving=Math.min(age,this.brakeAt), ramp=Math.min(driving,this.gatherTime);
    const drive=.5*ramp*ramp/this.gatherTime + driving-ramp;
    const coast=age-driving, exitSpeed=Math.min(1,this.brakeAt/this.gatherTime);
    return angularSpeed*(drive + exitSpeed*coast*(1-.5*coast/this.brakeTime));
  }
  advance(dt:number, attackRate=this.entryRate) {
    const previousAge=this.age;
    this.age=Math.min(this.brakeAt+this.brakeTime,this.age+dt);
    // Integrate only the new travel at the current rate. Expiring rage must
    // neither rewind the blade nor shorten the ten-second input window.
    const travel=(this.travelAt(this.age)-this.travelAt(previousAge))*attackRate;
    this.angle+=travel;
    this.carryStep = WhirlwindEntry.carry(this.age) - WhirlwindEntry.carry(previousAge);
    return this.direction*travel + this.incomingYawSpeed * this.carryStep;
  }
  stop(now:number) {
    if(!this.active)return;
    this.active=false;
    this.readyAt=now+whirlwindCooldown;
  }
  reset() { this.active=false;this.age=this.angle=0;this.readyAt=-Infinity;this.entryPose.reset(); }
}

export class DizzySteps extends StumbleSteps {
  constructor(private readonly drift:number){super([.34,.77],.14);}
  distance(t:number){return this.drift*(1-(1-t)**2);}
}
